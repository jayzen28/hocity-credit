-- 匯率表：1 單位外幣＝多少台幣。限紅以台幣為基準，其他幣別照這張表換算。沒有填的幣別用程式內建的預設值
CREATE TABLE IF NOT EXISTS fx_rates (
  currency   TEXT PRIMARY KEY,
  twd        REAL    NOT NULL,
  updated_at INTEGER NOT NULL
);
