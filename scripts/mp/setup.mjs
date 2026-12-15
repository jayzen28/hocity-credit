// 建測試帳號：股東→總代→代理 A、代理 B（都能下注），回傳 cookie client
const BASE = process.env.BASE || 'http://localhost:8788';
export function client() {
  let cookie = '';
  return async (path, body) => {
    const r = await fetch(BASE + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return r.json();
  };
}
export async function login(u, p, np) { const c = client(); const r = await c('/login', { username: u, password: p }); if (r.must_change_pw && np) await c('/me/password', { old_password: p, new_password: np }); return c; }
export async function setup() {
  let boss = await login('jay', 'Boss12345', 'Boss12345x'); if (!(await boss('/me')).ok) boss = await login('jay', 'Boss12345x');
  const sfx = Date.now().toString(36).slice(-4);
  const rates = (v) => ({ slot: v, scratch: v, casino: v, race: v, mini: v, multi: v });
  let r, code;
  for (let i = 0; i < 40; i++) { // 股東代號 2 碼，測試多跑幾次會撞號：撞了換一個
    code = Math.random().toString(36).slice(2, 4).replace(/[^a-z0-9]/g, 'q');
    r = await boss('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(1), credit: 100000, unit_value: 1, code, currency: 'TWD', ip_lock: false });
    if (r.ok || !/代號/.test(r.message || '')) break;
  }
  if (!r.ok) throw new Error('sh ' + JSON.stringify(r));
  const sh = await login(code + 'sh' + sfx, 'Pass1234', 'Pass1234x');
  r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 50, rates: rates(0.8), credit: 50000 }); if (!r.ok) throw new Error('ge ' + JSON.stringify(r));
  const ge = await login(code + 'ge' + sfx, 'Pass1234', 'Pass1234x');
  for (const x of ['aa', 'ab']) { r = await ge('/account', { username: code + x + sfx, password: 'Pass1234', share_pct: 20, rates: rates(0.5), credit: 5000 }); if (!r.ok) throw new Error(x + JSON.stringify(r)); }
  const A = await login(code + 'aa' + sfx, 'Pass1234', 'Pass1234x'), B = await login(code + 'ab' + sfx, 'Pass1234', 'Pass1234x');
  return { boss, sh, ge, A, B, code, sfx };
}
