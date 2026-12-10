// 大股東帳號與總額度：只能由開發端用這支腳本產生 SQL，再用 wrangler 執行。後台沒有任何加總額度的功能。
//   建立大股東：node scripts/root.mjs create <帳號> <密碼>  | npx wrangler d1 execute hocity-credit --remote --command "$(cat)"
//   加總額度：  node scripts/root.mjs credit <帳號> <點數> [備註]
import { webcrypto as crypto } from 'node:crypto';

const enc = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

async function hash(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256));
}

const [cmd, user, arg, memo = '系統加額度'] = process.argv.slice(2);
const t = Math.floor(Date.now() / 1000);
if (cmd === 'create' && user && arg) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const h = await hash(arg, salt);
  console.log(`INSERT INTO accounts (parent_id, level, path, username, nickname, pass_hash, pass_salt, must_change_pw, share_pct, created_at)
VALUES (NULL, 0, '', ${q(user)}, '大股東', ${q(h)}, ${q(salt)}, 1, 100, ${t});
UPDATE accounts SET path = '/' || id || '/' WHERE username = ${q(user)} AND level = 0;`);
} else if (cmd === 'credit' && user && /^-?\d+$/.test(arg || '')) {
  console.log(`UPDATE accounts SET balance = balance + ${Number(arg)} WHERE username = ${q(user)} AND level = 0;
INSERT INTO credit_log (account_id, type, amount, balance_after, memo, created_at)
SELECT id, 'system', ${Number(arg)}, balance, ${q(memo)}, ${t} FROM accounts WHERE username = ${q(user)} AND level = 0;`);
} else {
  console.error('用法：node scripts/root.mjs create <帳號> <密碼> | credit <帳號> <點數> [備註]');
  process.exit(1);
}
