// 封存測試：本機另外開一台「馬上就算舊」的伺服器再跑：npx wrangler pages dev public --port 8789 --inspector-port 9340 --binding ARCHIVE_AFTER_SEC=0
const BASE = process.env.BASE || 'http://localhost:8789'; const out = []; let bad = 0; const ok = (c, n, x) => { if (!c) bad++; out.push((c ? '✓ ' : '✗ ') + n + (c ? '' : ' ' + JSON.stringify(x ?? ''))); };
function client() { let cookie = ''; return async (path, body) => { const r = await fetch(BASE + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return r.json(); }; }
async function loginAs(u, p, np) { const c = client(); const r = await c('/login', { username: u, password: p }); if (r.must_change_pw && np) await c('/me/password', { old_password: p, new_password: np }); return c; }
const rgs = async (p, body, method = 'POST') => { const x = await fetch(BASE + '/api/rgs' + p, method === 'GET' ? { headers: { origin: 'https://dopeslot.net' } } : { method, headers: { 'content-type': 'application/json', origin: 'https://dopeslot.net' }, body: JSON.stringify(body) }); return { status: x.status, j: await x.json() }; };
const rates = (v) => ({ slot: v, scratch: v, casino: v, race: v, mini: v });
const sfx = Date.now().toString(36).slice(-4), code = 'r' + Math.random().toString(36).slice(2, 3).replace(/[^a-z0-9]/, 'z');
const boss = await loginAs('jay', 'Boss12345x');
await boss('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(2), credit: 30000, unit_value: 1, code, currency: 'TWD', ip_lock: false });
const sh = await loginAs(code + 'sh' + sfx, 'Pass1234', 'Pass12345');
await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(1.8), credit: 20000 });
const ge = await loginAs(code + 'ge' + sfx, 'Pass1234', 'Pass12345');
await ge('/account', { username: code + 'ag' + sfx, password: 'Pass1234', share_pct: 30, rates: rates(1.5), credit: 8000 });
const ag = await loginAs(code + 'ag' + sfx, 'Pass1234', 'Pass12345');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 下幾注：NEON 一般＋購買、夜市大亨、財神補庫、測試老虎機
const Ln = await ag('/game/launch', { game_id: 'neon-city' });
const p1 = await rgs('/wallet/play', { sessionID: Ln.token, amount: 10e6, mode: 'base' }); await rgs('/wallet/end-round', { sessionID: Ln.token }); await wait(300);
const p2 = await rgs('/wallet/play', { sessionID: Ln.token, amount: 10e6, mode: 'buy5' }); await rgs('/wallet/end-round', { sessionID: Ln.token });
const Lg = await ag('/game/launch', { game_id: 'night-market-tycoon' }); const p3 = await rgs('/ds/play', { sessionID: Lg.token, bet: 10, rid: 'a' + Date.now() });
const Lf = await ag('/game/launch', { game_id: 'fortune-gods-vault' }); const p4 = await rgs('/ds/play', { sessionID: Lf.token, bet: 10, buy: 0, rid: 'b' + Date.now() });
await ag('/game/demo-slot/spin', { stake: 10 });
ok(p1.status === 200 && p2.status === 200 && p3.status === 200 && p4.status === 200, '下了 5 注', [p1.status, p2.status, p3.status, p4.status, p4.j]);
const list = (await ag('/bets?mine=1')).items.filter((x) => x.id > 0).slice(0, 5);
ok(list.length === 5, '注單列表 5 筆', list.length);
const before = {}; for (const x of list) before[x.id] = (await boss('/bet/' + x.id)).bet;
const balBefore = (await ge('/downline')).items;
const rep0 = await ge('/report');
ok(Object.values(before).every((b) => b.result), '封存前每一筆都有盤面');
const rp0 = await rgs('/bet/replay/neon-city/1/base/' + p1.j.round.betID, null, 'GET');
await wait(1500); // 等到「夠舊」（這台伺服器設成 0 秒就算舊）
const run = await boss('/archive/run', {});
ok(run.ok, '大股東手動跑封存', run);
ok((await ge('/archive/run', {})).code === 'forbidden', '其他人不能跑');
let same = true, arch = 0; const diff = [];
for (const x of list) { const a = (await boss('/bet/' + x.id)).bet; if (a.archived) arch++; const b0 = { ...before[x.id] }; const a0 = { ...a }; delete a0.archived; delete b0.archived; if (JSON.stringify(a0) !== JSON.stringify(b0)) { same = false; diff.push(x.id); } }
ok(arch === 5, '5 筆都已封存（主庫盤面已清掉）', arch);
ok(same, '封存後查注單明細：內容和封存前一模一樣', diff);
const pl = (await ag('/bet/' + list[0].id)).bet;
ok(pl.result && pl.archived === undefined, '玩家自己也查得到，而且看不到「已封存」這種內部資訊');
const rp1 = await rgs('/bet/replay/neon-city/1/base/' + p1.j.round.betID, null, 'GET');
ok(rp1.status === 200 && JSON.stringify(rp1.j) === JSON.stringify(rp0.j) && rp0.j.state.length > 0, 'NEON 重播：封存後拿到的過程一樣');
const rep1 = await ge('/report');
ok(JSON.stringify(rep1) === JSON.stringify(rep0), '報表數字不變');
const again = await boss('/archive/run', {});
ok(again.ok && again.moved === 0, '再跑一次：沒有東西要搬', again);
const l2 = (await ag('/bets?mine=1')).items.filter((x) => x.id > 0).slice(0, 5);
ok(JSON.stringify(l2.map((x) => [x.id, x.bet_no, x.stake, x.payout])) === JSON.stringify(list.map((x) => [x.id, x.bet_no, x.stake, x.payout])), '注單列表（注單號、金額）不變');
console.log(out.join('\n')); process.exit(bad ? 1 : 0);
