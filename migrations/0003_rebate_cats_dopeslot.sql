-- 退水類別改成 DopeSlot 大廳分類：slot 老虎機 / scratch 刮刮樂 / casino 賭場遊戲 / race 賽馬賽艇 / mini 小遊戲
-- 新類別沿用各帳號原本的「老虎機」退水，所以上下線的大小關係不變。
INSERT OR IGNORE INTO rebate_rates (account_id, cat, pct)
  SELECT account_id, c.cat, pct FROM rebate_rates
  CROSS JOIN (SELECT 'scratch' AS cat UNION ALL SELECT 'casino' UNION ALL SELECT 'race' UNION ALL SELECT 'mini') c
  WHERE rebate_rates.cat = 'slot';
DELETE FROM rebate_rates WHERE cat IN ('live','table','fish','lottery','sport');
