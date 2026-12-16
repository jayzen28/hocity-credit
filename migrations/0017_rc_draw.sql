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
