-- 豪彩城 信用盤 資料庫（Cloudflare D1 / SQLite）
-- 金額單位：點（整數）。幣值（1 點 = 多少錢）由大股東替每個股東設定，整條線沿用。
-- 層級 level：0 大股東、1 股東、2 總代、3 代理、4 會員、5 好友。只能開「下一層」，不能跳級。
-- 能下注：代理、會員、好友（level >= 3）。

CREATE TABLE IF NOT EXISTS accounts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id   INTEGER REFERENCES accounts(id),
  level       INTEGER NOT NULL CHECK (level BETWEEN 0 AND 5),
  path        TEXT    NOT NULL DEFAULT '',          -- 祖先鏈，例：/1/5/23/（含自己）
  username    TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  nickname    TEXT    NOT NULL DEFAULT '',
  pass_hash   TEXT    NOT NULL,
  pass_salt   TEXT    NOT NULL,
  must_change_pw INTEGER NOT NULL DEFAULT 1,
  status      TEXT    NOT NULL DEFAULT 'active',    -- active 正常 | nobet 停押 | frozen 凍結 | disabled 停用
  balance     INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0), -- 手上的額度（還沒分給下線、還沒輸掉的）
  rebate_debt REAL    NOT NULL DEFAULT 0,           -- 股東發退水點數不夠時欠的（migrations/0016；新建的庫不用再套 0016）
  share_pct   REAL    NOT NULL DEFAULT 0 CHECK (share_pct BETWEEN 0 AND 100), -- 累計占成（上線設）
  unit_value  REAL,                                 -- 幣值：只設在股東上，下線沿用
  code        TEXT    UNIQUE COLLATE NOCASE,        -- 股東代號（2 碼英數），線下帳號一律以此開頭
  currency    TEXT,                                 -- 幣別：只設在股東上
  ip_lock     INTEGER NOT NULL DEFAULT 0,           -- 1 = 線下只能從 ip_countries 的國家登入（只設在股東上）
  ip_countries TEXT  NOT NULL DEFAULT '',           -- 例：TW,HK
  note        TEXT    NOT NULL DEFAULT '',
  created_by  INTEGER,
  created_at  INTEGER NOT NULL,
  last_login_at INTEGER,
  last_ip     TEXT
);
CREATE INDEX IF NOT EXISTS idx_accounts_parent ON accounts(parent_id);
CREATE INDEX IF NOT EXISTS idx_accounts_path ON accounts(path);

-- 退水：每個帳號 × 遊戲類別的 %（上線設，不能高於上線自己的）
CREATE TABLE IF NOT EXISTS rebate_rates (
  account_id  INTEGER NOT NULL,
  cat         TEXT    NOT NULL,
  pct         REAL    NOT NULL DEFAULT 0 CHECK (pct >= 0 AND pct <= 100),
  PRIMARY KEY (account_id, cat)
);

-- 額度帳本：每一筆額度變動都要寫。type = system 系統加（只有開發端）| give 給下線 | take 收回 | receive 上線給 | return 被收回 | bet | win | refund | adjust
CREATE TABLE IF NOT EXISTS credit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  INTEGER NOT NULL,
  type        TEXT    NOT NULL,
  amount      INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  counterpart INTEGER,           -- 對方帳號
  operator_id INTEGER,           -- 操作人
  memo        TEXT    NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_log_acc ON credit_log(account_id, id);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT    PRIMARY KEY,
  account_id  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_acc ON sessions(account_id);

CREATE TABLE IF NOT EXISTS login_fail (
  key    TEXT PRIMARY KEY,
  count  INTEGER NOT NULL,
  until  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  INTEGER NOT NULL,
  ip          TEXT,
  ua          TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_log_acc ON login_log(account_id, id);

-- 操作日誌：誰對哪個帳號做了什麼
CREATE TABLE IF NOT EXISTS op_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  operator_id INTEGER NOT NULL,
  target_id   INTEGER,
  action      TEXT    NOT NULL,
  detail      TEXT    NOT NULL DEFAULT '{}',
  ip          TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_op_log_target ON op_log(target_id, id);
-- 注單：每一局一筆。下注當下把上線鏈的占成、退水存成快照，之後改設定不影響已下的注。
-- a1..a5 = 這筆注單在第 1～5 層（股東/總代/代理/會員/好友）的帳號 id（含下注者自己），報表用來分組。
-- s1..s3 = 股東/總代/代理的「累計占成」快照（下注者自己那層以下記 0）；大股東實拿 100 − s1，第 k 層實拿 s_k − s_(k+1)。
-- r1..r5 = 各層在這個遊戲類別的退水 %（下注者以下記 0）。
CREATE TABLE IF NOT EXISTS bets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  round_id    TEXT    NOT NULL UNIQUE,
  account_id  INTEGER NOT NULL,
  level       INTEGER NOT NULL,
  a1 INTEGER, a2 INTEGER, a3 INTEGER, a4 INTEGER, a5 INTEGER,
  s1 REAL NOT NULL DEFAULT 0, s2 REAL NOT NULL DEFAULT 0, s3 REAL NOT NULL DEFAULT 0,
  r1 REAL NOT NULL DEFAULT 0, r2 REAL NOT NULL DEFAULT 0, r3 REAL NOT NULL DEFAULT 0, r4 REAL NOT NULL DEFAULT 0, r5 REAL NOT NULL DEFAULT 0,
  provider    TEXT    NOT NULL,
  game_id     TEXT    NOT NULL,
  game_name   TEXT    NOT NULL DEFAULT '',
  cat         TEXT    NOT NULL,
  stake       INTEGER NOT NULL CHECK (stake > 0),
  payout      INTEGER NOT NULL DEFAULT 0 CHECK (payout >= 0),
  status      TEXT    NOT NULL DEFAULT 'settled',
  detail      TEXT    NOT NULL DEFAULT '{}',
  created_at  INTEGER NOT NULL,
  settled_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_bets_acc ON bets(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_bets_a1 ON bets(a1, created_at);
CREATE INDEX IF NOT EXISTS idx_bets_a2 ON bets(a2, created_at);
CREATE INDEX IF NOT EXISTS idx_bets_a3 ON bets(a3, created_at);
CREATE INDEX IF NOT EXISTS idx_bets_a4 ON bets(a4, created_at);
CREATE INDEX IF NOT EXISTS idx_bets_created ON bets(created_at);
-- 遊戲連線：大廳開遊戲時發一張 token，遊戲（如 NEON CITY）用 Stake RGS 格式的接口拿結果、動額度
CREATE TABLE IF NOT EXISTS game_sessions (
  token       TEXT PRIMARY KEY,
  account_id  INTEGER NOT NULL,
  game_id     TEXT    NOT NULL,
  round_id    TEXT,
  pending_win INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_sessions_acc ON game_sessions(account_id);
-- 注單號（股東代號＋日期＋當日流水號）、下注前後餘額、IP／裝置、完整結果（盤面每一步，查帳與重播用）
ALTER TABLE bets ADD COLUMN bet_no TEXT;
ALTER TABLE bets ADD COLUMN bal_before REAL;
ALTER TABLE bets ADD COLUMN bal_after REAL;
ALTER TABLE bets ADD COLUMN ip TEXT;
ALTER TABLE bets ADD COLUMN ua TEXT;
ALTER TABLE bets ADD COLUMN result TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_bets_no ON bets(bet_no);
CREATE INDEX IF NOT EXISTS idx_bets_game ON bets(account_id, game_id, created_at);
-- 每天的注單流水號
CREATE TABLE IF NOT EXISTS bet_seq (
  day TEXT PRIMARY KEY,
  n   INTEGER NOT NULL
);
-- 遊戲憑證：閒置時間、下注間隔、重送保護（同一轉重送不會重複下注）
ALTER TABLE game_sessions ADD COLUMN last_at INTEGER;
ALTER TABLE game_sessions ADD COLUMN last_play_ms INTEGER;
ALTER TABLE game_sessions ADD COLUMN last_rid TEXT;
ALTER TABLE game_sessions ADD COLUMN last_resp TEXT;
-- 匯率表：1 單位外幣＝多少台幣。限紅以台幣為基準，其他幣別照這張表換算。沒有填的幣別用程式內建的預設值
CREATE TABLE IF NOT EXISTS fx_rates (
  currency   TEXT PRIMARY KEY,
  twd        REAL    NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 遊戲開關：大股東可以單獨把某一款遊戲關掉維護；game_id = '*' 代表全部遊戲
CREATE TABLE IF NOT EXISTS game_switch (
  game_id    TEXT PRIMARY KEY,
  off        INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  updated_by INTEGER
);

-- 舊盤面封存：超過 30 天的注單，盤面過程（result）搬到 R2（綁定名 ARCHIVE），主庫只留金額與摘要。arch_key＝盤面放在哪個封存檔
ALTER TABLE bets ADD COLUMN arch_key TEXT;
-- 小型設定／進度表（封存做到哪一筆、下次什麼時候做）
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
-- 額度紀錄只看上下線之間的轉入／轉出（不含每一注的下注、派彩）：部分索引，玩家下注再多也只掃轉帳那幾筆
CREATE INDEX IF NOT EXISTS idx_credit_log_xfer ON credit_log(account_id, id) WHERE type NOT IN ('bet', 'win', 'refund');
-- 每天中午 12 點（台北）自動發放前一天的退水（Jay 2026-12-14）：每個帳號每天一筆，主鍵擋重發
CREATE TABLE IF NOT EXISTS rebate_pay (
  day        TEXT    NOT NULL,          -- 台北日期 YYYY-MM-DD（退水是哪一天的下注）
  account_id INTEGER NOT NULL,
  stake      REAL    NOT NULL,          -- 那一天的下注額
  amount     REAL    NOT NULL,          -- 發了多少退水
  created_at INTEGER NOT NULL,          -- 發放時間
  PRIMARY KEY (day, account_id)
);


-- 賽馬、賽艇、賽車每一場開哪個結果（Jay 2026-12-16：停止下注後參考本月實際 RTP 對比目標挑結果）。一場一列，第一個寫進去的算數
CREATE TABLE IF NOT EXISTS rc_draw (
  game       TEXT    NOT NULL,          -- 遊戲 id（dope-derby / dope-boat / dope-racing）
  h          INTEGER NOT NULL,          -- 小時（Unix 時間 ÷ 3600）
  i          INTEGER NOT NULL,          -- 這個小時第幾場（0～11）
  cand       INTEGER NOT NULL,          -- 開了第幾組候選賽果（0＝自然／沒人下注）
  seed       TEXT    NOT NULL,          -- 那一組的種子（交給遊戲畫面播比賽）
  stake      REAL    NOT NULL,          -- 這場所有人下注合計（換成台幣）
  payout     REAL    NOT NULL,          -- 這場所有人派彩合計（換成台幣）
  nat        REAL    NOT NULL DEFAULT 0, -- 照自然機率這場平均會派多少（候選賽果派彩的平均，換成台幣）
  at         INTEGER NOT NULL,          -- 停止下注的時間（毫秒）
  n          INTEGER NOT NULL,          -- 準備了幾組候選
  why        TEXT    NOT NULL,          -- nobet / natural / tilt / flat / cap
  created_at INTEGER NOT NULL,
  PRIMARY KEY (game, h, i)
);
CREATE INDEX IF NOT EXISTS idx_rc_draw_at ON rc_draw(game, at);

-- 每款遊戲每個月（台北時間）的下注、派彩合計，依股東分開記（點數；算 RTP 時再照各股東的幣值換成台幣）。
-- 每一張注單寫入時順便累加（settleRound），伺服器開獎時用來看「本月實際 RTP」往目標拉（Jay 2026-12-16：每款遊戲每個月都要安全）
CREATE TABLE IF NOT EXISTS rtp_month (
  game_id TEXT    NOT NULL,
  ym      TEXT    NOT NULL,          -- 台北時間 YYYY-MM
  sh      INTEGER NOT NULL,          -- 股東帳號 id（0＝沒有）
  stake   REAL    NOT NULL DEFAULT 0,
  payout  REAL    NOT NULL DEFAULT 0,
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game_id, ym, sh)
);
