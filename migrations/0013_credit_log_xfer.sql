-- 額度紀錄只看上下線之間的轉入／轉出（不含每一注的下注、派彩）：部分索引，玩家下注再多也只掃轉帳那幾筆
CREATE INDEX IF NOT EXISTS idx_credit_log_xfer ON credit_log(account_id, id) WHERE type NOT IN ('bet', 'win', 'refund');
