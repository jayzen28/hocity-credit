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
