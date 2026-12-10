-- 遊戲開關：大股東可以單獨把某一款遊戲關掉維護；game_id = '*' 代表全部遊戲
CREATE TABLE IF NOT EXISTS game_switch (
  game_id    TEXT PRIMARY KEY,
  off        INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  updated_by INTEGER
);
