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
