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
