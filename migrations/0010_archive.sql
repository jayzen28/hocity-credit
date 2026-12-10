-- 舊盤面封存：超過 30 天的注單，盤面過程（result）搬到 R2（綁定名 ARCHIVE），主庫只留金額與摘要。arch_key＝盤面放在哪個封存檔
ALTER TABLE bets ADD COLUMN arch_key TEXT;
-- 小型設定／進度表（封存做到哪一筆、下次什麼時候做）
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
