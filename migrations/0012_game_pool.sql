-- 開獎型彩票的水庫：獎金只從下注累積的池子付。scope_id＝股東 id（每個股東一個水庫）；0＝全站共用
CREATE TABLE IF NOT EXISTS game_pool (
  scope_id INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (scope_id, game_id)
);
