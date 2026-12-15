-- 每天中午 12 點（台北）自動發放前一天的退水（Jay 2026-12-14）：每個帳號每天一筆，主鍵擋重發
CREATE TABLE IF NOT EXISTS rebate_pay (
  day        TEXT    NOT NULL,          -- 台北日期 YYYY-MM-DD（退水是哪一天的下注）
  account_id INTEGER NOT NULL,
  stake      REAL    NOT NULL,          -- 那一天的下注額
  amount     REAL    NOT NULL,          -- 發了多少退水
  created_at INTEGER NOT NULL,          -- 發放時間
  PRIMARY KEY (day, account_id)
);
