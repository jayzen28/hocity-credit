# 豪彩城 信用版（DEMO）

信用盤：會員不儲值，上線一層一層分額度，輸贏記帳，線下回帳後上線手動補額度。
規格：https://claude.ai/artifact/1ATdKyASycQzWqmazScX3R

- 部署：Cloudflare Pages 專案 `hocity-credit`，D1 資料庫 `hocity-credit`（wrangler.toml 已綁 `DB`）。
- 層級：大股東 → 股東 → 總代 → 代理 → 會員 → 好友。只能開下一層。代理、會員、好友能下注。
- 大股東的總額度只能由開發端用 `scripts/root.mjs credit` 產生 SQL 後執行，後台沒有加總額度的功能。

## 本機
```
npm i
npm run db:init:local
node scripts/root.mjs create jay Boss12345 > /tmp/r1.sql && npx wrangler d1 execute hocity-credit --local --file=/tmp/r1.sql
node scripts/root.mjs credit jay 10000000 > /tmp/r2.sql && npx wrangler d1 execute hocity-credit --local --file=/tmp/r2.sql
npm run dev        # http://localhost:8788
node scripts/test.mjs
```
