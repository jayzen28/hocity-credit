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
