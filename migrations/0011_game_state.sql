-- 有「集滿送免費」這種跨局進度的遊戲（超7水果的 FEVER 計數、夜上海的密碼）：進度存在伺服器，每個帳號、每款遊戲、每個押注各一份
CREATE TABLE IF NOT EXISTS game_state (
  account_id INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  bet REAL NOT NULL,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, game_id, bet)
);
