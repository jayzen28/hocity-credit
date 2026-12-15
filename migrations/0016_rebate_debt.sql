-- 退水由股東出（Jay 2026-12-15）：股東點數不夠發退水時，不夠的部分記在這裡，之後有點數時每天中午發退水前先補扣
ALTER TABLE accounts ADD COLUMN rebate_debt REAL NOT NULL DEFAULT 0;
