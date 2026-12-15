-- 多人遊戲（2026-12-15）
-- bets.house：這一注算「莊家」（照占成分）的金額，正數＝莊家贏。NULL＝跟以前一樣用 stake - payout。
--   多人遊戲：真人之間的輸贏不算莊家（各層只是轉交），只有抽水和跟 AI 的輸贏算莊家。
ALTER TABLE bets ADD COLUMN house REAL;
-- 坐在多人牌桌上的帳號：坐下時把帶入的籌碼從額度移到這裡，離桌再還回去。一個帳號同時只能坐一桌。
CREATE TABLE IF NOT EXISTS mp_seats (
  account_id  INTEGER PRIMARY KEY,
  game_id     TEXT    NOT NULL,
  table_id    TEXT    NOT NULL,
  pool        TEXT    NOT NULL,
  chips       REAL    NOT NULL DEFAULT 0 CHECK (chips >= 0),
  buyin       REAL    NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
-- AI 補位的輸贏（大股東看）：一局一列，net＝AI 這局淨贏（正數＝平台贏）
CREATE TABLE IF NOT EXISTS mp_ai_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id     TEXT    NOT NULL,
  table_id    TEXT    NOT NULL,
  round_id    TEXT    NOT NULL,
  pool        TEXT    NOT NULL,
  net         REAL    NOT NULL,
  rake        REAL    NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mp_ai_created ON mp_ai_log(created_at);
-- 一局只能結算一次（牌桌重送時不會重複寫）
CREATE TABLE IF NOT EXISTS mp_rounds (
  round_id    TEXT    PRIMARY KEY,
  game_id     TEXT    NOT NULL,
  created_at  INTEGER NOT NULL
);
-- 新退水類別「多人遊戲」：先全部 0%
INSERT OR IGNORE INTO rebate_rates (account_id, cat, pct) SELECT id, 'multi', 0 FROM accounts;
