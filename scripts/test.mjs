// 本機流程測試：npm run dev 起來後執行 node scripts/test.mjs（需先建立 jay / Boss12345 並加 1000 萬額度；.dev.vars 要有 DEMO_SLOT=1 才能用測試老虎機）
const BASE = process.env.BASE || 'http://localhost:8788';
let pass = 0, failN = 0;
function client() {
  let cookie = '';
  return async (path, body) => {
    const r = await fetch(BASE + '/api' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return r.json();
  };
}
function ok(cond, name, extra) { if (cond) pass++; else { failN++; console.log('✗', name, extra ? JSON.stringify(extra) : ''); } }
const rates = (v) => ({ slot: v, scratch: v, casino: v, race: v, mini: v });
const sfx = Date.now().toString(36).slice(-4);
const code = Math.random().toString(36).slice(2, 4).replace(/[^a-z0-9]/g, 'z').padEnd(2, 'q');

async function loginAs(u, p, newP) {
  const c = client();
  const r = await c('/login', { username: u, password: p });
  if (r.must_change_pw && newP) await c('/me/password', { old_password: p, new_password: newP });
  return c;
}

const boss = await loginAs('jay', 'Boss12345', 'Boss12345x');
const bossOk = (await boss('/me')).ok ? boss : await loginAs('jay', 'Boss12345x');
const me0 = await bossOk('/me');
ok(me0.account.level === 0, '大股東登入', me0);
const startBal = me0.account.balance;

// 股東
let r = await bossOk('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(1), credit: 5000000, code, currency: 'TWD' });
ok(!r.ok && /幣值/.test(r.message), '沒設幣值擋下', r);
r = await bossOk('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(1.5), credit: 5000000, unit_value: 1, code, currency: 'TWD', ip_lock: false });
ok(!r.ok && /最多 1%/.test(r.message), '股東退水最多 1%（大股東也不能給更多）', r);
r = await bossOk('/account', { username: 'zz' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(1), unit_value: 1, code, currency: 'TWD' });
ok(!r.ok && /開頭/.test(r.message), '股東帳號要代號開頭', r);
r = await bossOk('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(1), credit: 5000000, unit_value: 1, code, currency: 'TWD', ip_lock: false });
ok(r.ok, '開股東', r);
const shId = r.id;
ok((await bossOk('/me')).account.balance === startBal - 5000000, '大股東額度扣 500 萬');

const sh = await loginAs(code + 'sh' + sfx, 'Pass1234', 'Pass12345');
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 90, rates: rates(0.9) });
ok(!r.ok && /占成/.test(r.message), '總代占成不能超過股東', r);
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(1.25) });
ok(!r.ok && /退水/.test(r.message), '退水不能超過股東', r);
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(0.9), credit: 6000000 });
ok(!r.ok && /額度/.test(r.message), '額度不能超過自己', r);
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(0.9), credit: 2000000 });
ok(r.ok, '開總代', r);
const geId = r.id;

const ge = await loginAs(code + 'ge' + sfx, 'Pass1234', 'Pass12345');
r = await ge('/account', { username: code + 'ag' + sfx, password: 'Pass1234', share_pct: 30, rates: rates(0.75), credit: 500000 });
ok(r.ok, '開代理', r);
const agId = r.id;
const ag = await loginAs(code + 'ag' + sfx, 'Pass1234', 'Pass12345');
const agMe = await ag('/me');
ok(agMe.account.can_bet && agMe.account.can_have_children, '代理能下注也能開會員');
const agByGe = (await ge('/account/' + agId)).line;
ok(agMe.line.code === code && agByGe.unit_value === 1 && agByGe.currency === 'TWD', '代號、幣別、幣值沿用股東（總代看代理）', agByGe);
ok(agMe.line.currency === undefined && agMe.line.currency_name === undefined && agMe.line.unit_value === undefined, '代理（能下注）看不到自己的幣別、幣值', agMe.line);
r = await ag('/account', { username: 'nocode' + sfx, password: 'Pass1234', rates: rates(0.5) });
ok(!r.ok && /開頭/.test(r.message), '線下帳號沒用代號開頭擋下', r);
r = await ag('/account', { username: code + 'mb' + sfx, password: 'Pass1234', share_pct: 10, rates: rates(0.5), credit: 100000 });
ok(r.ok, '開會員', r);
const mbId = r.id;
const mbAcc = await ag('/account/' + mbId);
ok(mbAcc.account.share_pct === 0, '會員不占成', mbAcc.account);
const mb = await loginAs(code + 'mb' + sfx, 'Pass1234', 'Pass12345');
r = await mb('/account', { username: code + 'fr' + sfx, password: 'Pass1234', rates: rates(0.25), credit: 20000 });
ok(r.ok, '會員開好友', r);
const fr = await loginAs(code + 'fr' + sfx, 'Pass1234', 'Pass12345');
r = await fr('/account', { username: code + 'xx' + sfx, password: 'Pass1234' });
ok(!r.ok, '好友不能再開下線', r);

// 額度
r = await sh('/account/' + geId + '/credit', { amount: -2500000 });
ok(!r.ok, '收回不能超過下線手上', r);
r = await sh('/account/' + geId + '/credit', { amount: -500000, memo: '收回測試' });
ok(r.ok && r.balance === 1000000, '收回額度（總代手上 150 萬分出 50 萬，剩 150 萬，收 50 萬）', r);
r = await ge('/account/' + agId + '/credit', { amount: 100000, memo: '回帳後補額度' });
ok(r.ok && r.balance === 500000, '補額度給代理（50 萬分 10 萬給會員剩 40 萬，再補 10 萬）', r);

// 權限
r = await ge('/account/' + mbId + '/credit', { amount: 1000 });
ok(r.ok && r.parent_balance === 499000, '總代替線下會員補額度（從代理手上撥）', r);
r = await bossOk('/account', { parent_id: mbId, username: code + 'f2' + sfx, password: 'Pass1234', rates: rates(0.25), credit: 500 });
ok(r.ok, '大股東替會員代開好友', r);
r = await bossOk('/account', { parent_id: mbId, username: code + 'f3' + sfx, password: 'Pass1234', rates: rates(2.5) });
ok(!r.ok && /退水/.test(r.message), '代開也受上線退水上限限制', r);
r = await bossOk('/account/' + mbId + '/preview');
ok(r.ok && r.preview && r.games.length > 10, '大股東預覽會員前台', r.message);
r = await bossOk('/account/' + geId + '/preview');
ok(!r.ok, '總代沒有前台', r);
r = await bossOk('/account/' + shId + '/settings', { currency: 'HKD', unit_value: 0.25, ip_lock: true, ip_countries: 'HK,TW' });
ok(r.ok, '改股東幣別幣值與 IP 綁定', r);
r = await ag('/me');
ok(!r.ok && r.code === 'country_blocked', 'IP 綁定 HK,TW 時，本機（模擬 US）被擋', r);
await bossOk('/account/' + shId + '/settings', { ip_lock: false });
r = await ag('/me');
const agL2 = (await ge('/account/' + agId)).line;
ok(r.ok && r.line.currency === undefined && agL2.currency === 'HKD' && agL2.unit_value === 0.25 && r.line.ip_countries === 'HK,TW', '關掉綁定後可登入，線下沿用新幣別（代理自己仍看不到幣別）', [r.line || r, agL2]);
r = await ag('/account/' + shId);
ok(!r.ok, '看不到上線', r);
r = await ge('/account/' + mbId + '/status', { status: 'nobet' });
ok(r.ok, '上線可停押線下會員', r);
r = await sh('/account/' + geId + '/settings', { share_pct: 20 });
ok(!r.ok && /下線占成/.test(r.message), '不能把總代占成調低到比代理低', r);
r = await sh('/account/' + geId + '/settings', { share_pct: 70, rates: { slot: 0.95 } });
ok(r.ok, '調總代占成/退水', r);

// 下注（測試老虎機）、注單、報表
r = await ge('/game/demo-slot/spin', { stake: 100 });
ok(!r.ok, '總代不能下注', r);
r = await fr('/game/demo-slot/spin', { stake: 100 });
ok(!r.ok && /停押/.test(r.message), '上線停押時好友不能下注', r);
const agBal0 = (await ag('/me')).account.balance;
let paid = 0, spins = 0;
for (let i = 0; i < 20; i++) { const s1 = await ag('/game/demo-slot/spin', { stake: 100 }); if (s1.ok) { paid += s1.payout; spins++; } }
ok(spins === 20, '代理下注 20 次', spins);
ok((await ag('/me')).account.balance === agBal0 - 2000 + paid, '額度＝原本 − 下注 + 派彩');
r = await ag('/game/demo-slot/spin', { stake: 1001 });
ok(!r.ok && /1,000/.test(r.message), '測試老虎機也受一注 1,000 上限', r);
const bl = await ag('/bets');
ok(bl.ok && bl.summary.n === 20 && bl.summary.stake === 2000 && bl.summary.payout === paid, '注單筆數與金額', bl.summary);
const house = 2000 - paid;
const rb = await bossOk('/report');
const rbRow = rb.items.find((x) => x.id === shId);
ok(rbRow && rbRow.stake === 2000 && Math.abs(rbRow.my_share - house * 0.2) < 0.01 && Math.abs(rbRow.rebate - 20) < 0.01, '大股東報表：占成 20%、退水 1%', rbRow);
const rg = await ge('/report');
const rgRow = rg.items.find((x) => x.id === agId);
ok(rgRow && Math.abs(rgRow.my_share - house * 0.7) < 0.01, '總代報表：代理自己下注，代理那份給總代（70%）', rgRow);
const ra = await ag('/report');
ok(ra.items.length === 1 && ra.items[0].self && ra.total.my_share === 0, '代理報表：自己下注列、自己不占成', ra.items);
const rx = await bossOk('/report?parent=' + geId);
ok(rx.ok && rx.crumbs.length === 3 && rx.items[0].id === agId, '報表往下鑽', rx.crumbs);
r = await mb('/report?parent=' + shId);
ok(!r.ok, '看不到上線的報表', r);

// NEON CITY（RGS 接口，伺服器算結果）
r = await ag('/game/launch', { game_id: 'no-such-game' });
ok(!r.ok, '沒有的遊戲不能開', r);
r = await ge('/game/launch', { game_id: 'neon-city' });
ok(!r.ok, '總代不能開遊戲', r);
r = await ag('/game/launch', { game_id: 'neon-city' });
ok(r.ok && /sessionID=/.test(r.url) && /rgs_url=/.test(r.url), '代理開 NEON CITY 拿到遊戲網址', r);
const sid = new URL(r.url).searchParams.get('sessionID');
const rgs = async (p, body, origin = 'https://dopeslot.net') => { const x = await fetch(BASE + '/api/rgs' + p, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) }); return { status: x.status, cors: x.headers.get('access-control-allow-origin'), j: await x.json() }; };
let g = await rgs('/wallet/authenticate', { sessionID: sid });
ok(g.status === 200 && g.cors === 'https://dopeslot.net' && g.j.balance.amount === (await ag('/me')).account.balance * 1e6, 'RGS authenticate：餘額＋CORS', g);
const nb0 = (await ag('/me')).account.balance;
g = await rgs('/wallet/play', { sessionID: sid, amount: 10e6, mode: 'base' });
ok(g.status === 200 && g.j.round && Array.isArray(g.j.round.state) && g.j.balance.amount === (nb0 - 10) * 1e6, 'RGS play：扣押注、回事件', { s: g.status, b: g.j.balance });
const neonPay = Math.floor(10 * g.j.round.payoutMultiplier / 100);
g = await rgs('/wallet/end-round', { sessionID: sid });
ok(g.j.balance.amount === (nb0 - 10 + neonPay) * 1e6, 'RGS end-round：含派彩', g.j);
// 限紅：一注最高 1,000 點；購買免費遊戲一次最高 10,000 點
g = await rgs('/wallet/authenticate', { sessionID: sid });
ok(Math.max(...g.j.config.betLevels) === 1000e6 && g.j.config.betLevels.includes(1e6), 'NEON 押注級距最高 1,000', g.j.config);
g = await rgs('/wallet/play', { sessionID: sid, amount: 2000e6, mode: 'base' });
ok(g.status === 400 && g.j.error === 'ERR_VAL', '超過一注上限（2,000）擋下', g.j);
g = await rgs('/wallet/play', { sessionID: sid, amount: 5000e6, mode: 'buy6' });
ok(g.status === 400 && g.j.error === 'ERR_VAL', '舊的最高押注 5,000 不能再用', g.j);
g = await rgs('/wallet/play', { sessionID: sid, amount: 50e6, mode: 'buy6' });
ok(g.status === 400 && g.j.error === 'ERR_GLE' && /10,000/.test(g.j.message), '購買花費 25,000 超過 10,000 上限擋下', g.j);
const nb1 = (await ag('/me')).account.balance;
g = await rgs('/wallet/play', { sessionID: sid, amount: 100e6, mode: 'buy5' });
ok(g.status === 200 && g.j.round.mode === 'buy5', '購買花費剛好 10,000 可以買', g.j.error);
await rgs('/wallet/end-round', { sessionID: sid });
ok(Math.abs((await ag('/me')).account.balance - (nb1 - 10000 + Math.round(100 * g.j.round.payoutMultiplier) / 100)) < 0.001, '購買 10,000 點扣款與派彩正確');
// 額度不夠：開一個只有 5 點的會員
r = await ag('/account', { username: code + 'm9' + sfx, password: 'Pass1234', rates: rates(0), credit: 5 });
const m9 = await loginAs(code + 'm9' + sfx, 'Pass1234', 'Pass12345');
const Lm = await m9('/game/launch', { game_id: 'neon-city' });
g = await rgs('/wallet/play', { sessionID: Lm.token, amount: 10e6, mode: 'base' });
ok(g.status === 400 && g.j.error === 'ERR_IPB', '額度不夠回 ERR_IPB', g.j);
g = await rgs('/wallet/play', { sessionID: sid, amount: 7e6, mode: 'base' });
ok(g.j.error === 'ERR_VAL', '不在級距的押注擋下', g.j);
g = await rgs('/wallet/authenticate', { sessionID: 'nope' });
ok(g.j.error === 'ERR_IS', '假 token 回 ERR_IS', g.j);
const nbl = await ag('/bets');
ok(nbl.items.some((x) => x.game_name === 'NEON CITY'), 'NEON CITY 進注單');

// 財神補庫（DopeSlot 自家格式，伺服器跑同一份引擎）
r = await ag('/game/launch', { game_id: 'fortune-gods-vault' });
ok(r.ok && /op_url=/.test(r.url), '開財神補庫拿到 op_url', r);
const sid2 = new URL(r.url).searchParams.get('sessionID');
const ds = async (p, body) => { const x = await fetch(BASE + '/api/rgs/ds' + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://dopeslot.net' }, body: JSON.stringify({ sessionID: sid2, ...body }) }); return x.json(); };
let d1 = await ds('/auth', {});
ok(d1.ok && d1.bets.join() === '1,2,3,5,8,10,12,15,20,25,30,50,100,200,300,500,1000' && d1.max_buy === 10000 && d1.balance === (await ag('/me')).account.balance, 'ds auth（級距 1～1,000、購買上限 10,000）', d1);
const g1b0 = d1.balance; let g1paid = 0, g1n = 0;
for (let i = 0; i < 15; i++) { const z = await ds('/play', { bet: 30 }); if (z.ok) { g1paid += z.win; g1n++; ok(Array.isArray(z.round.steps), 'ds play 回 steps'); } }
const g1bal = (await ag('/me')).account.balance;
ok(g1n === 15 && Math.abs(g1bal - (g1b0 - 450 + g1paid)) < 0.001, '財神補庫 15 轉額度正確（含小數）', { g1bal, g1b0, g1paid });
// 小押注（每線 0.075 點）：贏分捨去到 0.01 點，額度對得起來
let sp = 0, sn = 0; const sb0 = (await ag('/me')).account.balance;
for (let i = 0; i < 25; i++) { const z = await ds('/play', { bet: 3 }); if (z.ok) { sn++; sp += z.win; ok(Math.abs(z.win * 100 - Math.round(z.win * 100)) < 1e-6 && z.win <= z.round.total * 3 / 40 + 1e-9 && z.win > z.round.total * 3 / 40 - 0.01, '財神補庫押 3 點：贏分到 0.01 點且不多派', { w: z.win, t: z.round.total }); } }
ok(sn === 25 && Math.abs((await ag('/me')).account.balance - (sb0 - 75 + sp)) < 0.001, '財神補庫押 3 點 25 轉額度正確');
d1 = await ds('/play', { bet: 30, buy: 0 });
ok(d1.ok && d1.cost === 3000 && d1.round.steps.some((x) => x.type === 'free'), '購買財神補庫（免費遊戲）', { c: d1.cost });
d1 = await ds('/play', { bet: 41 });
ok(d1.error === 'ERR_VAL', '不在級距擋下', d1);
d1 = await ds('/play', { bet: 8000, buy: 2 });
ok(d1.error === 'ERR_VAL', '舊的最高押注 8,000 不能再用', d1);
d1 = await ds('/play', { bet: 200, buy: 0 });
ok(d1.error === 'ERR_GLE' && /10,000/.test(d1.message), '財神補庫購買 20,000 超過上限擋下', d1);
d1 = await ds('/play', { bet: 100, buy: 0 });
ok(d1.ok && d1.cost === 10000, '財神補庫購買 10,000 可以買', d1.error);
// 小數額度可以收回乾淨
const agNow = (await ge('/account/' + agId)).account.balance;
r = await ge('/account/' + agId + '/credit', { amount: -(agNow % 1 || 0.5) });
ok(r.ok, '收回小數額度', r);

// 凍結整條線
r = await bossOk('/account/' + shId + '/status', { status: 'frozen' });
ok(r.ok, '凍結股東');
r = await mb('/me');
ok(!r.ok && r.code === 'locked', '股東凍結後線下會員不能用', r);
await bossOk('/account/' + shId + '/status', { status: 'active' });

// 開新分頁：同一款遊戲再開一次，舊憑證作廢；不同遊戲可以同時開；遊戲內注單只列自己、可只看一款
const L1 = await ag('/game/launch', { game_id: 'neon-city' });
const L2 = await ag('/game/launch', { game_id: 'neon-city' });
ok(L1.ok && L2.ok && L1.token && L2.token && L1.token !== L2.token && L2.name === 'NEON CITY', '同款遊戲開兩次拿到兩個憑證', L2);
let al = await ag('/game/alive', { token: L1.token });
ok(al.ok && al.alive === false, '同款遊戲重開後，舊視窗失效', al);
al = await ag('/game/alive', { token: L2.token });
ok(al.ok && al.alive === true, '新視窗有效', al);
g = await rgs('/wallet/authenticate', { sessionID: L1.token });
ok(g.status === 400 && g.j.error === 'ERR_IS', '舊視窗的憑證不能再下注', g.j);
const L3 = await ag('/game/launch', { game_id: 'night-market-tycoon' });
al = await ag('/game/alive', { token: L2.token });
ok(L3.ok && al.alive === true, '開另一款遊戲不影響原本那款', al);
al = await ge('/game/alive', { token: L2.token });
ok(al.ok && al.alive === false, '別人拿我的憑證問，回無效', al);
let myb = await ag('/bets?mine=1&game=neon-city');
ok(myb.ok && myb.items.length > 0 && myb.items.every((x) => x.game_id === 'neon-city' && x.username === agMe.account.username), '遊戲內注單：只列自己在這款遊戲的注單', myb.summary);
const mbAll = await ag('/bets?mine=1');
ok(mbAll.ok && mbAll.summary.n > myb.summary.n && mbAll.items.every((x) => x.username === agMe.account.username), '遊戲內注單：全部遊戲只列自己的', mbAll.summary);
myb = await ag('/bets?mine=1&game=super-777');
ok(myb.ok && myb.summary.n === 0, '沒玩過的遊戲注單是空的', myb.summary);

// 注單號、完整結果、明細、重播
const nbl2 = await ag('/bets?mine=1&game=neon-city');
const bet0 = nbl2.items[0];
ok(new RegExp('^' + code.toUpperCase() + '\\d{6}-\\d{6}$').test(bet0.bet_no), '注單號＝股東代號＋日期＋流水號', bet0.bet_no);
const nos = (await ag('/bets?mine=1')).items.map((x) => x.bet_no);
ok(new Set(nos).size === nos.length && nos.every(Boolean), '注單號不重複', nos.slice(0, 3));
let bdt = await ag('/bet/' + bet0.id);
ok(bdt.ok && bdt.bet.bet_no === bet0.bet_no && Array.isArray(bdt.bet.result.events) && bdt.bet.result.seed === undefined && bdt.bet.result.events.some((e) => e.type === 'final'), '明細帶完整事件（不外流種子）', bdt.bet && Object.keys(bdt.bet));
ok(Math.abs(bdt.bet.bal_after - (bdt.bet.bal_before - bdt.bet.stake + bdt.bet.payout)) < 0.001, '明細有下注前後餘額且對得起來', { a: bdt.bet.bal_before, b: bdt.bet.bal_after });
ok(bdt.bet.ip === undefined && /replay=true/.test(bdt.bet.replay) && bdt.bet.replay.includes('event=' + bet0.round_id), '玩家看自己的明細沒有 IP，有重播網址', bdt.bet.replay);
const upv = await ge('/bet/' + bet0.id);
ok(upv.ok && upv.bet.ip !== undefined && upv.bet.username === agMe.account.username, '上線看得到下線注單明細與 IP', upv.bet && upv.bet.ip);
ok(!(await fr('/bet/' + bet0.id)).ok, '不相干的帳號看不到這筆注單');
const byNo = await ge('/bets?no=' + bet0.bet_no.toLowerCase());
ok(byNo.ok && byNo.items.length === 1 && byNo.items[0].id === bet0.id, '上線用注單號搜尋', byNo.summary);
ok((await fr('/bets?no=' + bet0.bet_no)).items.length === 0, '別條線用注單號搜不到');
const rpl = await fetch(BASE + '/api/rgs/bet/replay/neon-city/1/base/' + bet0.round_id, { headers: { origin: 'https://dopeslot.net' } });
const rpj = await rpl.json();
ok(rpl.status === 200 && rpl.headers.get('access-control-allow-origin') === 'https://dopeslot.net' && JSON.stringify(rpj.state) === JSON.stringify(bdt.bet.result.events), '重播接口回同一局的事件', rpl.status);
ok((await fetch(BASE + '/api/rgs/bet/replay/neon-city/1/base/neon-000000000000', { headers: { origin: 'https://dopeslot.net' } })).status === 404, '亂猜的局號重播不到');
const g1row = (await ag('/bets?mine=1&game=fortune-gods-vault')).items[0];
bdt = await ag('/bet/' + g1row.id);
ok(bdt.ok && Array.isArray(bdt.bet.result.round.steps) && bdt.bet.replay === null, '財神補庫明細帶每一步盤面', bdt.bet && bdt.bet.result && Object.keys(bdt.bet.result));

// 單一登入：同帳號在別處登入，舊登入和舊的遊戲憑證都失效；登出也讓遊戲憑證失效
// 其他幣別的限紅換算（匯率表）
{
  let c2 = '', sf = Date.now().toString(36).slice(-4);
  let fx = await bossOk('/fx');
  const usd0 = fx.items.find((x) => x.id === 'USD'), twd = fx.items.find((x) => x.id === 'TWD');
  ok(fx.ok && twd.max_bet === 1000 && twd.max_buy === 10000 && twd.bets.length === 17 && usd0.twd === 33 && usd0.max_bet === 30 && usd0.max_buy === 300 && usd0.min_bet === 0.1, '匯率表：台幣照原本，美元一注 0.1～30、購買最高 300', usd0);
  ok((await ge('/fx')).code === 'forbidden', '只有大股東能看匯率表');
  // 股東代號 2 碼不能重複：本機測試庫越跑越多，撞到就換一個
  for (let i = 0; i < 60; i++) { c2 = Math.random().toString(36).slice(2, 4).replace(/[^a-z0-9]/g, 'x').padEnd(2, 'y'); const cr2 = await bossOk('/account', { username: c2 + 'sh' + sf, password: 'Pass1234', share_pct: 80, rates: rates(1), credit: 100000, unit_value: 1, code: c2, currency: 'USD', ip_lock: false }); if (cr2.ok) break; }
  const s2 = await loginAs(c2 + 'sh' + sf, 'Pass1234', 'Pass12345');
  await s2('/account', { username: c2 + 'ge' + sf, password: 'Pass1234', share_pct: 60, rates: rates(0.9), credit: 50000 });
  const g2c = await loginAs(c2 + 'ge' + sf, 'Pass1234', 'Pass12345');
  await g2c('/account', { username: c2 + 'ag' + sf, password: 'Pass1234', share_pct: 30, rates: rates(0.75), credit: 20000 });
  const a2 = await loginAs(c2 + 'ag' + sf, 'Pass1234', 'Pass12345');
  { const lb = await a2('/lobby'), ls = await a2('/game/launch', { game_id: 'lucky-cat' });
    ok(lb.games.find((x) => x.id === 'lucky-cat').live === false && lb.games.find((x) => x.id === 'neon-city').live === true && !ls.ok && ls.code === 'not_live', '美元線：彩票（票價照台幣訂）先不開，大廳顯示還沒開', ls); }
  let L = await a2('/game/launch', { game_id: 'night-market-tycoon' });
  let au = await rgs('/ds/auth', { sessionID: L.token });
  ok(au.j.bets.join() === '0.1,0.15,0.25,0.3,0.5,0.8,1,1.5,3,5,10,15,30' && au.j.max_buy === 300, '美元線（1 點＝1 美元）的押注級距換成接近的數字', au.j.bets);
  let pl = await rgs('/ds/play', { sessionID: L.token, bet: 0.15 });
  ok(pl.status === 200 && pl.j.cost === 0.15, '美元線押 0.15 點可以下注', pl.j.error || pl.j.cost);
  pl = await rgs('/ds/play', { sessionID: L.token, bet: 50 });
  ok(pl.j.error === 'ERR_VAL', '美元線押 50 點（超過 30）被擋', pl.j);
  pl = await rgs('/ds/play', { sessionID: L.token, bet: 5, buy: 0 });
  ok(pl.j.error === 'ERR_GLE' && /最高 300 點/.test(pl.j.message), '美元線購買花費 500 超過 300 被擋', pl.j);
  L = await a2('/game/launch', { game_id: 'neon-city' });
  au = await rgs('/wallet/authenticate', { sessionID: L.token });
  ok(au.j.config.betLevels[0] === 100000 && au.j.config.betLevels.at(-1) === 30e6, 'NEON 美元線的級距 0.1～30', au.j.config.betLevels);
  pl = await rgs('/wallet/play', { sessionID: L.token, amount: 150000, mode: 'base' }); await rgs('/wallet/end-round', { sessionID: L.token });
  ok(pl.status === 200 && pl.j.round.amount === 150000, 'NEON 美元線押 0.15 點可以下注', pl.j.error);
  let sv = await bossOk('/fx', { rates: { USD: 16.5 } });
  L = await a2('/game/launch', { game_id: 'night-market-tycoon' }); au = await rgs('/ds/auth', { sessionID: L.token });
  ok(sv.ok && sv.changed === 1 && au.j.bets.at(-1) === 50 && au.j.max_buy === 500, '大股東把美元匯率改成 16.5：上限跟著變成 50／500', [au.j.bets.at(-1), au.j.max_buy]);
  sv = await bossOk('/fx', { rates: { USD: 33 } });
  ok((await bossOk('/fx')).items.find((x) => x.id === 'USD').max_bet === 30 && !(await bossOk('/fx', { rates: { USD: 0 } })).ok, '改回 33；匯率不能是 0');
}

// 第 1 批新上架的老虎機：荷魯斯之眼、金喜羊羊、火辣貓娘、龍宮寶藏（跟財神補庫同一種接法）
for (const [gid, gname] of [['eye-of-horus', '荷魯斯之眼'], ['golden-lucky-lamb', '金喜羊羊'], ['hot-cat-girls', '火辣貓娘'], ['dragon-palace-treasure', '龍宮寶藏']]) {
  const L = await ag('/game/launch', { game_id: gid });
  ok(L.ok && /op_url=/.test(L.url) && L.name === gname, gname + '：可以進遊戲', L);
  const au = await rgs('/ds/auth', { sessionID: L.token });
  ok(au.j.ok && au.j.bets.length === 17 && au.j.max_buy === 10000, gname + '：級距與購買上限', au.j);
  const b0 = (await ge('/account/' + agId)).account.balance; let paid = 0, n = 0, shape = true;
  for (let i = 0; i < 8; i++) { const z = await rgs('/ds/play', { sessionID: L.token, bet: 10, rid: gid + i + Date.now() }); if (z.status === 200 && z.j.ok) { n++; paid += z.j.win; if (!Array.isArray(z.j.round.spins) || !(z.j.win >= 0) || Math.abs(z.j.win - Math.round(z.j.round.total * 10 * 100) / 100) > 1e-9) shape = false; } }
  const zb = await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 0, rid: gid + 'b' + Date.now() });
  const b1 = (await ge('/account/' + agId)).account.balance;
  ok(n === 8 && shape && zb.status === 200 && Math.abs(b1 - (b0 - 80 - 1000 + paid + zb.j.win)) < 0.001 && Math.abs(zb.j.balance - b1) < 0.001, gname + '：8 轉＋購買一次，額度對得起來', { n, shape, b0, b1, paid, buy: zb.j.win, err: zb.j.error });
  const over = await rgs('/ds/play', { sessionID: L.token, bet: 50, buy: 2, rid: gid + 'o' + Date.now() });
  ok(over.j.error === 'ERR_GLE' && (await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 9 })).j.error === 'ERR_VAL', gname + '：購買超過上限、不存在的購買選項都拒絕', over.j);
  const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0);
  const bd = (await ag('/bet/' + last[0].id)).bet;
  ok(last.length === 9 && bd.bet_no && bd.result && bd.result.round && bd.result.round.spins.length >= 1 && bd.detail.buy === 0 && bd.stake === 1000, gname + '：注單有注單號與完整盤面', { n: last.length, d: bd.detail });
}
// Gummie Party：7×7 三消連鎖、免費遊戲倍數格；只有一種購買（100 倍）；round.ev 給遊戲頁重跑出一樣的盤面
{
  const gid = 'gummie-party', gname = '軟糖派對', L = await ag('/game/launch', { game_id: gid });
  ok(L.ok && /op_url=.*rgs%2Fds/.test(L.url) && L.name === gname, gname + '：可以進遊戲', L);
  const au = await rgs('/ds/auth', { sessionID: L.token });
  ok(au.j.ok && au.j.bets.length === 17 && au.j.max_buy === 10000, gname + '：級距與購買上限', au.j);
  const b0 = (await ge('/account/' + agId)).account.balance; let paid = 0, n = 0, shape = true;
  for (let i = 0; i < 12; i++) { const z = await rgs('/ds/play', { sessionID: L.token, bet: 10, rid: gid + i + Date.now() }); if (z.status === 200 && z.j.ok) { n++; paid += z.j.win; const r = z.j.round; if (!r.ev || typeof r.ev.b !== 'string' || r.ev.b.length < 49 || !Array.isArray(r.spins) || r.spins[0].type !== 'base' || r.spins.length !== 1 + r.ev.f.length || Math.abs(z.j.win - Math.round(r.total * 10 * 100) / 100) > 1e-9) shape = false; } }
  const zb = await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 0, rid: gid + 'b' + Date.now() });
  const b1 = (await ge('/account/' + agId)).account.balance;
  ok(n === 12 && shape && zb.j.ok && zb.j.cost === 1000 && zb.j.round.ev.b === null && zb.j.round.ev.f.length >= 10 && Math.abs(b1 - (b0 - 120 - 1000 + paid + zb.j.win)) < 0.001, gname + '：12 轉＋購買一次，額度對得起來', { n, shape, b0, b1, paid, buy: zb.j.win, err: zb.j.error });
  ok((await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 1 })).j.error === 'ERR_VAL' && (await rgs('/ds/play', { sessionID: L.token, bet: 200, buy: 0, rid: gid + 'o' + Date.now() })).j.error === 'ERR_GLE', gname + '：不存在的購買選項、購買超過上限都拒絕');
  const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0), bd = (await ag('/bet/' + last[0].id)).bet;
  ok(last.length === 13 && bd.bet_no && bd.result.round.ev.f.length === bd.result.round.spins.length && bd.detail.buy === 0 && bd.stake === 1000, gname + '：注單有注單號與每一轉的盤面', { n: last.length, d: bd.detail });
}
// 雷神鍛造廠：鐵砧 29 格相連消除＋重鑄；只有一種購買（100 倍）；round.ev 給遊戲頁重跑出一樣的盤面
{
  const gid = 'thunder-forge', gname = '雷神鍛造廠', L = await ag('/game/launch', { game_id: gid });
  ok(L.ok && /op_url=.*rgs%2Fds/.test(L.url) && L.name === gname, gname + '：可以進遊戲', L);
  const au = await rgs('/ds/auth', { sessionID: L.token });
  ok(au.j.ok && au.j.bets.length === 17 && au.j.max_buy === 10000, gname + '：級距與購買上限', au.j);
  const { replay } = await import('../lib/engines/forge.js');
  const b0 = (await ge('/account/' + agId)).account.balance; let paid = 0, n = 0, shape = true;
  for (let i = 0; i < 12; i++) { const z = await rgs('/ds/play', { sessionID: L.token, bet: 10, rid: gid + i + Date.now() }); if (z.status === 200 && z.j.ok) { n++; paid += z.j.win; const r = z.j.round; if (!r.ev || typeof r.ev.b !== 'string' || !Array.isArray(r.spins) || r.spins[0].type !== 'base' || r.spins.length !== 1 + r.ev.f.length || Math.abs(replay(r.ev).total - r.total) > 1e-9 || Math.abs(z.j.win - Math.round(r.total * 10 * 100) / 100) > 1e-9) shape = false; } }
  const zb = await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 0, rid: gid + 'b' + Date.now() });
  const b1 = (await ge('/account/' + agId)).account.balance;
  ok(n === 12 && shape && zb.j.ok && zb.j.cost === 1000 && zb.j.round.ev.b === null && zb.j.round.ev.f.length >= 10 && Math.abs(replay(zb.j.round.ev).total - zb.j.round.total) < 1e-9 && Math.abs(b1 - (b0 - 120 - 1000 + paid + zb.j.win)) < 0.001, gname + '：12 轉＋購買一次，額度對得起來、遊戲頁重播結果一樣', { n, shape, b0, b1, paid, buy: zb.j.win, err: zb.j.error });
  ok((await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 1 })).j.error === 'ERR_VAL' && (await rgs('/ds/play', { sessionID: L.token, bet: 200, buy: 0, rid: gid + 'o' + Date.now() })).j.error === 'ERR_GLE', gname + '：不存在的購買選項、購買超過上限都拒絕');
  const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0), bd = (await ag('/bet/' + last[0].id)).bet;
  ok(last.length === 13 && bd.bet_no && bd.result.round.ev.f.length === bd.result.round.spins.length && bd.detail.buy === 0 && bd.stake === 1000, gname + '：注單有注單號與每一轉的盤面', { n: last.length, d: bd.detail });
}
// 雷神鍛造廠：雷神降雷（劈碎 n×n 區塊補符號）要記在 ev 裡，遊戲頁重播一樣；注單明細有 st
{
  const { DS_DRAW } = await import('../lib/ds-engines.js'), { replay } = await import('../lib/engines/forge.js');
  let x = 9; const rng = () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; };
  let st = 0, bad = 0, sizes = new Set();
  for (let i = 0; i < 3000; i++) { const d = DS_DRAW.forge(rng, i % 100 === 0); for (const sp of d.round.spins) if (sp.st) { st++; sizes.add(sp.st); } if (Math.abs(replay(d.round.ev).total - d.round.total) > 1e-9) bad++; }
  ok(st > 250 && bad === 0 && sizes.size === 3, '雷神鍛造廠：雷神降雷有記在注單、2×2／3×3／4×4 都會出現、重播一樣', { st, bad, sizes: [...sizes] });
}
// 皇冠水果盤：20 條線、沒有購買免費遊戲
{
  const gid = 'royal-crown-777', gname = '皇冠水果盤';
  const L = await ag('/game/launch', { game_id: gid });
  ok(L.ok && /op_url=/.test(L.url) && L.name === gname, gname + '：可以進遊戲', L);
  const au = await rgs('/ds/auth', { sessionID: L.token });
  ok(au.j.ok && au.j.bets.length === 17, gname + '：級距', au.j);
  const b0 = (await ge('/account/' + agId)).account.balance; let paid = 0, n = 0, shape = true, lastBal = 0;
  for (let i = 0; i < 30; i++) { const z = await rgs('/ds/play', { sessionID: L.token, bet: 3, rid: gid + i + Date.now() }); if (z.status === 200 && z.j.ok) { n++; paid += z.j.win; lastBal = z.j.balance; const r = z.j.round; if (!Array.isArray(r.stops) || r.stops.length !== 5 || r.g.length !== 5 || Math.abs(z.j.win - Math.floor(r.total * 3 * 100 + 1e-6) / 100) > 1e-9) shape = false; } }
  const b1 = (await ge('/account/' + agId)).account.balance;
  ok(n === 30 && shape && Math.abs(b1 - (b0 - 90 + paid)) < 0.001 && Math.abs(lastBal - b1) < 0.001, gname + '：30 轉，額度對得起來', { n, shape, b0, b1, paid });
  ok((await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 0 })).j.error === 'ERR_VAL' && (await rgs('/ds/play', { sessionID: L.token, bet: 7 })).j.error === 'ERR_VAL', gname + '：沒有購買、不在級距的押注都拒絕');
  const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0);
  const bd = (await ag('/bet/' + last[0].id)).bet;
  ok(last.length === 30 && bd.bet_no && bd.result.round.g.length === 5 && bd.stake === 3, gname + '：注單有注單號與盤面', { n: last.length, d: bd.detail });
}
// 超7水果：FEVER 計數存在伺服器，每個押注各一份
{
  const gid = 'super-777', gname = '超7水果';
  const L = await ag('/game/launch', { game_id: gid });
  const au = await rgs('/ds/auth', { sessionID: L.token });
  ok(L.ok && au.j.ok && au.j.bets.length === 17 && au.j.state && Object.keys(au.j.state).length === 0, gname + '：可以進遊戲，一開始沒有計數紀錄', au.j);
  const b0 = (await ge('/account/' + agId)).account.balance; let paid = 0, n = 0, shape = true, trig = 0, st = { fc: 15, fb: 7 }, lastBal = 0;
  for (let i = 0; i < 400; i++) { const z = await rgs('/ds/play', { sessionID: L.token, bet: 2, rid: gid + i + Date.now() }); if (z.status === 200 && z.j.ok) { n++; paid += z.j.win; lastBal = z.j.balance; const r = z.j.round;
    // 自己照規則推一次計數，跟伺服器回的要一樣
    const has = (g, ch) => [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [6, 4, 2]].some((l) => l.every((k) => g.join('')[k] === ch));
    let t = null; if (has(r.g, 'C') && --st.fc <= 0) { t = 'C'; st.fc = 15; } if (has(r.g, 'B') && --st.fb <= 0) { t = t || 'B'; st.fb = 7; }
    if (t) trig++;
    if (r.trig !== t || !!r.free !== !!t || z.j.state.fc !== st.fc || z.j.state.fb !== st.fb || Math.abs(z.j.win - Math.floor(r.total * 2 * 100 + 1e-6) / 100) > 1e-9) { shape = false; console.log('  super7 不一致', JSON.stringify({ r, st, t, s: z.j.state })); } } }
  const b1 = (await ge('/account/' + agId)).account.balance;
  ok(n === 400 && shape && Math.abs(b1 - (b0 - 800 + paid)) < 0.001 && Math.abs(lastBal - b1) < 0.001, gname + `：400 轉，計數與送局（${trig} 次）都照規則，額度對得起來`, { n, shape, b0, b1, paid });
  const z5 = await rgs('/ds/play', { sessionID: L.token, bet: 5, rid: gid + 'x' + Date.now() });
  const au2 = await rgs('/ds/auth', { sessionID: (await ag('/game/launch', { game_id: gid })).token });
  const s2 = au2.j.state[2] || { fc: 15, fb: 7 }, s5 = au2.j.state[5] || { fc: 15, fb: 7 };
  ok(z5.j.ok && s2.fc === st.fc && s2.fb === st.fb && s5.fc === z5.j.state.fc && s5.fc >= 14 && s5.fb >= 6, gname + '：重新進遊戲計數還在，押 5 點的計數跟押 2 點分開', { s2, s5, st });
  const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0);
  const bd = (await ag('/bet/' + last[0].id)).bet;
  ok(bd.bet_no && bd.result.round.g.length === 3 && bd.stake === 5, gname + '：注單有注單號與盤面', { d: bd.detail });
}
// 夜上海：密電進度存在伺服器（每個押注各一份）；每一轉各自進位到 0.01 點
{
  const gid = 'shanghai-nights', gname = '夜上海';
  const L = await ag('/game/launch', { game_id: gid });
  const au = await rgs('/ds/auth', { sessionID: L.token });
  ok(L.ok && au.j.ok && au.j.bets.length === 17 && au.j.state && Object.keys(au.j.state).length === 0, gname + '：可以進遊戲，一開始沒有密電紀錄', au.j);
  const payOf = (r, B) => { const c = (x) => Math.round(x * B * 100); let s = 0; if (r.base) s += c(r.base.win); if (r.feat) for (const x of r.feat.spins) { s += c(x.win); if (x.jack) s += c(x.jack[1]); } return s / 100; };
  const b0 = (await ge('/account/' + agId)).account.balance; let paid = 0, n = 0, shape = true, feats = 0, cipN = 0, cip = 0, lastBal = 0;
  for (let i = 0; i < 300; i++) { const z = await rgs('/ds/play', { sessionID: L.token, bet: 3, rid: gid + i + Date.now() }); if (z.status === 200 && z.j.ok) { n++; paid += z.j.win; lastBal = z.j.balance; const r = z.j.round;
    let f = false; if (r.base.cipher) { cipN++; if (++cip >= 4) { cip = 0; f = true; } } if (f) feats++;
    if (!!r.feat !== f || z.j.state.cip !== cip || r.cip !== cip || Math.abs(z.j.win - payOf(r, 3)) > 1e-9) { shape = false; console.log('  夜上海不一致', JSON.stringify({ cip, f, st: z.j.state, win: z.j.win, pay: payOf(r, 3) })); } } }
  const zb = await rgs('/ds/play', { sessionID: L.token, bet: 10, buy: 0, rid: gid + 'b' + Date.now() });
  const b1 = (await ge('/account/' + agId)).account.balance;
  ok(n === 300 && shape && zb.j.ok && zb.j.cost === 1000 && zb.j.round.feat.spins.length >= 3 && !zb.j.round.base && Math.abs(zb.j.win - payOf(zb.j.round, 10)) < 1e-9 && Math.abs(b1 - (b0 - 900 - 1000 + paid + zb.j.win)) < 0.001, gname + `：300 轉（收到密電 ${cipN} 次、進潛入行動 ${feats} 次）＋購買一次，額度對得起來`, { n, shape, b0, b1, paid, buy: zb.j });
  const over = await rgs('/ds/play', { sessionID: L.token, bet: 50, buy: 1, rid: gid + 'o' + Date.now() });
  const au2 = await rgs('/ds/auth', { sessionID: (await ag('/game/launch', { game_id: gid })).token });
  ok(over.j.error === 'ERR_GLE' && ((au2.j.state[3] || {}).cip || 0) === cip && !au2.j.state[10], gname + '：購買超過上限拒絕；重新進遊戲密電進度還在，購買不動進度', { over: over.j, st: au2.j.state, cip });
  const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0);
  const bd = (await ag('/bet/' + last[0].id)).bet;
  ok(bd.bet_no && bd.result.round.feat.spins.length >= 3 && bd.stake === 1000 && bd.detail.buy === 0, gname + '：注單有注單號與完整過程', { d: bd.detail });
}
// 彩票（刮刮樂）7 款：買的當下伺服器出票、扣款、派彩；沒刮的票留著；一次購買一張注單
{
  await ge('/account/' + agId + '/credit', { amount: 20000, memo: '測彩票' });
  const bal = async () => (await ge('/account/' + agId)).account.balance;
  for (const [gid, name, price] of [['golden-ingot', '財神金元寶', 200], ['lucky-cat', '招財貓', 100], ['dragon-vs-tiger', '龍虎鬥', 300], ['mahjong-fortune', '麻將大四喜', 500], ['jack-en-poy', '剪刀石頭布', 100], ['4d-instant', '4D 即開', 200], ['lucky-crossword', '幸運填字', 500]]) {
    const L = await ag('/game/launch', { game_id: gid });
    const au = await rgs('/sc/auth', { sessionID: L.token });
    ok(L.ok && /op_url=.*rgs%2Fsc/.test(L.url) && au.j.ok && au.j.price === price && au.j.max_n === Math.min(100, Math.floor(10000 / price)) && au.j.pending.length === 0, name + '：可以進遊戲，票價與一次最多張數', { L, au: au.j });
    const b0 = await bal();
    const z = await rgs('/sc/buy', { sessionID: L.token, n: 5, book: 'A123456', serials: [3, 7, 20, 55, 99], rid: 'r' + gid + Date.now() });
    const sum = z.j.ok ? z.j.tickets.reduce((a, T) => a + T.total * au.j.unit, 0) : -1, b1 = await bal();
    ok(z.j.ok && z.j.tickets.length === 5 && z.j.cost === 5 * price && z.j.win === sum && z.j.tickets[1].serial === 'A123456-007' && z.j.tickets.every((T) => T.id && T.done === false) && Math.abs(b1 - (b0 - 5 * price + sum)) < 0.001 && Math.abs(z.j.balance - b1) < 0.001, name + '：買 5 張，照選的本號序號出票，額度＝扣票價＋獎金', { z: z.j, b0, b1 });
    const au2 = await rgs('/sc/auth', { sessionID: L.token });
    const seen = await rgs('/sc/seen', { sessionID: L.token, ids: z.j.tickets.slice(0, 2).map((T) => T.id) });
    const L2 = await ag('/game/launch', { game_id: gid });
    const au3 = await rgs('/sc/auth', { sessionID: L2.token });
    ok(au2.j.pending.length === 5 && seen.j.left === 3 && au3.j.pending.length === 3 && au3.j.pending[0].serial === 'A123456-020', name + '：沒刮的票重新進遊戲還在，刮過的會消掉', { a2: au2.j.pending.length, seen: seen.j, a3: au3.j.pending.length });
    const over = await rgs('/sc/buy', { sessionID: L2.token, n: Math.floor(10000 / price) + 1 }), zero = await rgs('/sc/buy', { sessionID: L2.token, n: 0 }), frac = await rgs('/sc/buy', { sessionID: L2.token, n: 1.5 });
    ok(over.j.error === 'ERR_GLE' && zero.j.error === 'ERR_GLE' && frac.j.error === 'ERR_GLE', name + '：超過一次上限、0 張、小數張數都拒絕', { over: over.j, zero: zero.j });
    const rid = 'same' + gid + Date.now(); const d1 = await rgs('/sc/buy', { sessionID: L2.token, n: 1, rid }); const d2 = await rgs('/sc/buy', { sessionID: L2.token, n: 1, rid }); const b2 = await bal();
    ok(d1.j.ok && d2.j.ok && d1.j.id === d2.j.id && d1.j.tickets[0].id === d2.j.tickets[0].id && Math.abs(b2 - d1.j.balance) < 0.001, name + '：同一筆重送不會買第二次', { d1: d1.j, d2: d2.j });
    const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0);
    const bd = (await ag('/bet/' + last[last.length - 1].id)).bet;
    ok(last.length === 2 && bd.bet_no && bd.stake === 5 * price && bd.result.tickets.length === 5 && bd.detail.tickets === 5 && bd.game_name === name + '（5 張）', name + '：一次購買一張注單，裡面有每一張票', { n: last.length, bd });
  }
  // 整本 100 張：只有 100 點那兩款買得起（100×100＝10,000）；手上太多沒刮的不能再買
  const Lb = await ag('/game/launch', { game_id: 'jack-en-poy' });
  const bk = await rgs('/sc/buy', { sessionID: Lb.token, n: 100, book: 'B765432', serials: Array.from({ length: 100 }, (_, k) => k), rid: 'book' + Date.now() });
  const more = await rgs('/sc/buy', { sessionID: Lb.token, n: 30 });
  ok(bk.j.ok && bk.j.tickets.length === 100 && bk.j.cost === 10000 && bk.j.tickets[99].serial === 'B765432-099' && more.j.error === 'ERR_GLE' && /沒刮/.test(more.j.message), '剪刀石頭布：整本 100 張買得到；手上太多沒刮的票時不能再買', { bk: bk.j.error || bk.j.cost, more: more.j });
}
// 開獎型彩票 3 款（賓果、超多彩、越南建設彩）：送出投注單，伺服器開獎；水庫的做法看環境變數 POOL_SCOPE
{
  await ge('/account/' + agId + '/credit', { amount: 20000, memo: '測開獎型彩票' });
  const bal = async () => (await ge('/account/' + agId)).account.balance;
  const pools = async () => (await bossOk('/game-pool')).items.filter((x) => x.code === code);
  const poolScope = (await bossOk('/game-pool')).scope; // 水庫做法：none＝不做（預設）、sh＝每個股東一個（本機可用 --binding POOL_SCOPE=sh 測）
  const CASES = [
    ['bingo-80', '賓果', { mode: 'basic', stars: 3, nums: [5, 12, 33], multA: 2, big: true, periods: 2 }, 150, (R) => R.periods.length === 2 && R.periods.every((x) => x.d.length === 20 && new Set(x.d).size === 20), { mode: 'basic', stars: 3, nums: [5, 12], multA: 2 }, 0.75],
    ['super-lotto', '超多彩', { type: 'O', draws: 2, boards: [{ nums: [1, 2, 3, 4, 5, 6] }, { nums: [7, 8, 9, 10, 11, 12] }] }, 400, (R) => R.draws.length === 2 && R.draws.every((d) => d.draw.win.length === 6 && d.res.length === 2 && d.res.every((x) => x.m < 6)), { type: 'S10', boards: [{ nums: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }] }, 0.70],
    ['vietnam-lottery', '越南建設彩', { items: [{ num: '123456', q: 1 }, { num: '654321', q: 10 }] }, 220, (R) => R.fin.length === 2 && R.pays.length === 2 && Object.values(R.B).flat().length === 18, { items: [{ num: '123456', q: 51 }] }, 0.75],
  ];
  for (const [gid, name, slip, cost, shape, badSlip, feed] of CASES) {
    const L = await ag('/game/launch', { game_id: gid });
    const au = await rgs('/lt/auth', { sessionID: L.token });
    const b0 = await bal();
    const z = await rgs('/lt/play', { sessionID: L.token, slip, rid: 'r' + gid + Date.now() });
    const b1 = await bal();
    ok(L.ok && /op_url=.*rgs%2Flt/.test(L.url) && au.j.ok && au.j.max_buy === 10000 && z.j.ok && z.j.cost === cost && shape(z.j.result) && z.j.win <= 850000 && Math.abs(b1 - (b0 - cost + z.j.win)) < 0.001 && z.j.balance === b1, name + `：可以進遊戲，送出投注單（${cost} 點）伺服器開獎，額度＝扣注金＋派彩`, { L, au: au.j, z: z.j, b0, b1 });
    const pl = (await pools()).find((x) => x.game_id === gid), tot = pl ? Object.entries(pl.pool).filter(([k]) => !['v', 'armed', 'grand'].includes(k)).reduce((a, [, v]) => a + v, 0) : NaN;
    if (poolScope === 'none') ok(!pl, name + '：沒開水庫時照機率開，不會有水庫紀錄', pl);
    else ok(pl && tot >= 0 && Math.abs(tot - (cost * feed - z.j.win)) < cost * 0.02 + 1, name + '：這個股東的水庫＝流進去的注金 − 派彩', { pl, win: z.j.win });
    const bad = await rgs('/lt/play', { sessionID: L.token, slip: badSlip }), empty = await rgs('/lt/play', { sessionID: L.token, slip: {} });
    const d2 = await rgs('/lt/play', { sessionID: L.token, slip, rid: 'same-' + gid }), d3 = await rgs('/lt/play', { sessionID: L.token, slip, rid: 'same-' + gid });
    ok(['ERR_VAL', 'ERR_GLE'].includes(bad.j.error) && empty.j.error === 'ERR_VAL' && d2.j.ok && d3.j.ok && d2.j.id === d3.j.id && Math.abs((await bal()) - d2.j.balance) < 0.001, name + '：不合格的投注單拒絕；同一筆重送不會買第二次', { bad: bad.j, empty: empty.j, d2: d2.j.error, d3: d3.j.error });
    const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0);
    const bd = (await ag('/bet/' + last[last.length - 1].id)).bet;
    ok(last.length === 2 && bd.bet_no && bd.stake === cost && bd.detail.lt && bd.result.slip && bd.game_name === name, name + '：一次購買一張注單，裡面有投注單與開獎結果', { n: last.length, bd });
  }
  ok((await ge('/game-pool')).code === 'forbidden', '水庫水位只有大股東看得到');
}
// 賭場桌遊 5 款（百家樂、免佣百家樂、龍虎、輪盤、魚蝦蟹）：一局押的每一門一次送上來，伺服器開牌、派彩
{
  await ge('/account/' + agId + '/credit', { amount: 20000, memo: '測賭場桌遊' });
  const bal = async () => (await ge('/account/' + agId)).account.balance;
  const CASES = [
    ['baccarat', '百家樂', 99, { P: 100, T: 10, PP: 10 }, (o) => o.p.length >= 2 && o.b.length >= 2 && 'PBT'.includes(o.win), { P: 100, B: 100 }],
    ['no-commission-baccarat', '免佣百家樂', 99, { B: 100, S6: 10 }, (o) => o.p.length >= 2 && 'PBT'.includes(o.win), { P: 10, B: 10 }],
    ['dragon-tiger', '龍虎', 96, { D: 100, T: 10 }, (o) => o.d && o.t && 'DGT'.includes(o.win), { D: 10, G: 10 }],
    ['roulette', '輪盤', 94, { n7: 10, 's1-2': 20, q1: 30, red: 100, d1: 50 }, (o) => typeof o.s === 'string', { n7: 501 }],
    ['fish-prawn-crab', '魚蝦蟹', 92, { fish: 100, any: 10, '+fish+prawn': 20 }, (o) => o.d.length === 3, { tiger: 10 }],
  ];
  for (const [gid, name, tier, bets, shape, badBets] of CASES) {
    const L = await ag('/game/launch', { game_id: gid });
    const au = await rgs('/tb/auth', { sessionID: L.token });
    const stake = Object.values(bets).reduce((a, x) => a + x, 0), b0 = await bal();
    const z = await rgs('/tb/play', { sessionID: L.token, bets, rid: 'r' + gid + Date.now() });
    const b1 = await bal(), sum = z.j.ok ? Object.values(z.j.pays).reduce((a, x) => a + x, 0) : NaN;
    ok(L.ok && /op_url=.*rgs%2Ftb/.test(L.url) && au.j.ok && au.j.tier === tier && au.j.chips.join() === '10,50,100,500,1000' && au.j.max_box === 1000 && au.j.max_in === 500 && au.j.max_round === 10000 && z.j.ok && z.j.stake === stake && shape(z.j.o) && Math.abs(sum - z.j.win) < 0.001 && Math.abs(b1 - (b0 - stake + z.j.win)) < 0.001 && z.j.balance === b1, name + `：可以進遊戲，一局押 ${stake} 點伺服器開牌，額度＝扣注金＋每一門的派彩`, { L, au: au.j, z: z.j, b0, b1 });
    const bad = await rgs('/tb/play', { sessionID: L.token, bets: badBets }), empty = await rgs('/tb/play', { sessionID: L.token, bets: {} }), over = await rgs('/tb/play', { sessionID: L.token, bets: { [Object.keys(bets)[0]]: 1001 } });
    const d2 = await rgs('/tb/play', { sessionID: L.token, bets, rid: 'same-' + gid }), d3 = await rgs('/tb/play', { sessionID: L.token, bets, rid: 'same-' + gid });
    ok(bad.j.error === 'ERR_VAL' && empty.j.error === 'ERR_VAL' && over.j.error === 'ERR_VAL' && d2.j.ok && d3.j.ok && d2.j.id === d3.j.id && Math.abs((await bal()) - d2.j.balance) < 0.001, name + '：兩邊都押／超過上限／沒有的下注區／空單都拒絕；同一局重送不會押第二次', { bad: bad.j, empty: empty.j, over: over.j, d2: d2.j.error, d3: d3.j.error });
    const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0);
    const bd = (await ag('/bet/' + last[last.length - 1].id)).bet;
    ok(last.length === 2 && bd.bet_no && bd.stake === stake && bd.detail.tb && bd.detail.n === Object.keys(bets).length && bd.result.o && bd.result.pays && bd.game_name === name, name + '：一局一張注單，裡面有每一門押多少、開牌結果、派彩', { n: last.length, bd });
  }
}
// 21 點 3 款（Blackjack、Free Bet、西班牙）：發牌先扣注金，每個動作送伺服器，結束才派彩並寫一張注單
{
  await ge('/account/' + agId + '/credit', { amount: 5000, memo: '測 21 點' });
  const bal = async () => (await ge('/account/' + agId)).account.balance;
  for (const [gid, name, v, sides] of [['blackjack', 'Blackjack 21點', 'classic', true], ['free-bet-blackjack', 'Free Bet 21點', 'freebet', false], ['spanish-21', '西班牙 21點', 'spanish', false]]) {
    const L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token };
    const au = await rgs('/bj/auth', S), b0 = await bal();
    const noRound = await rgs('/bj/act', { ...S, m: 'S' }), over = await rgs('/bj/deal', { ...S, main: 1001 }), sideBad = await rgs('/bj/deal', { ...S, main: 100, pp: sides ? 201 : 10 }), none = await rgs('/bj/deal', { ...S, pp: 10 });
    ok(L.ok && /op_url=.*rgs%2Fbj/.test(L.url) && au.j.ok && au.j.variant === v && au.j.sides === sides && au.j.chips.join() === '10,50,100,500,1000' && au.j.min === 10 && au.j.max === 1000 && au.j.side_max === 200 && au.j.round === null && au.j.balance === b0
      && noRound.j.error === 'ERR_VAL' && over.j.error === 'ERR_VAL' && sideBad.j.error === 'ERR_VAL' && none.j.error === 'ERR_VAL' && (await bal()) === b0, name + '：可以進遊戲；主注 10～1,000、邊注最多 200；沒有牌局就動作、超過上限、只押邊注都拒絕', { L, au: au.j, noRound: noRound.j, over: over.j, sideBad: sideBad.j, none: none.j });
    // 打幾局：發牌後額度先少掉注金；牌局沒結束前拿不到暗牌；一律停牌打完
    let good = true, bad = null, held = false, hidden = true, twice = true, n = 0;
    for (let i = 0; i < 6; i++) {
      const before = await bal(), bet = { main: 100, ...(sides && i % 2 ? { pp: 50, t3: 50 } : {}) }, cost = 100 + (bet.pp || 0) + (bet.t3 || 0);
      let z = await rgs('/bj/deal', { ...S, ...bet, rid: 'deal-' + gid + i + '-' + Date.now() }); if (!z.j.ok) { good = false; bad = z.j; break; } n++;
      let guard = 0;
      while (z.j.round.phase !== 'done' && guard++ < 12) {
        if (Math.abs((await bal()) - (before - z.j.round.held)) > 0.001) { good = false; bad = { why: 'held', r: z.j.round, before }; } else held = true;
        if (z.j.round.dealer || JSON.stringify(z.j).includes('"deck"')) hidden = false;
        if (i === 0 && guard === 1) { const again = await rgs('/bj/deal', { ...S, main: 100 }); if (again.j.error !== 'ERR_VAL') twice = false; }
        z = z.j.round.phase === 'ins' ? await rgs('/bj/act', { ...S, m: 'I', yes: false, rid: 'i' + i + guard + Date.now() }) : await rgs('/bj/act', { ...S, m: 'S', rid: 's' + i + guard + Date.now() });
        if (!z.j.ok) { good = false; bad = z.j; break; }
      }
      if (!z.j.ok) break;
      const R = z.j.round, after = await bal();
      if (!(R.phase === 'done' && R.dealer.length >= 2 && R.stake === cost && Math.abs(after - (before - R.stake + R.win)) < 0.001 && z.j.balance === after)) { good = false; bad = { why: 'end', R, before, after }; }
    }
    const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0), bd = last.length ? (await ag('/bet/' + last[0].id)).bet : null;
    ok(good && held && hidden && twice && n === 6 && last.length === 6 && bd.bet_no && bd.detail.bj === v && bd.result.dealer.length >= 2 && bd.result.hands.length >= 1 && bd.result.hands[0].cards.length >= 2 && Array.isArray(bd.result.log) && bd.game_name === name && (await rgs('/bj/auth', S)).j.round === null,
      name + '：打 6 局，發牌先扣注金、結束前看不到暗牌、上一局沒打完不能再發；結束後額度＝扣注金＋派彩，一局一張注單（有荷官與每一手的牌）', { good, held, hidden, twice, n, len: last.length, bad, bd });
  }
  ok((await ge('/bj/sweep', { idle: 0 })).code === 'forbidden', '代為停牌結算只有大股東能手動執行');
  // 21 點的水位：預設跟官網同一檔，大股東可以在後台改，範圍 75～98
  {
    const set = (id, target) => bossOk('/game-rtp', { game_id: id, target });
    const hi = await set('blackjack', 98.1), lo = await set('blackjack', 74.9), okSet = await set('blackjack', 90), li = (await bossOk('/game-rtp')).items.find((x) => x.id === 'blackjack');
    const L = await ag('/game/launch', { game_id: 'blackjack' }), S = { sessionID: L.token }; let z = await rgs('/bj/deal', { ...S, main: 10, rid: 'rtp-' + Date.now() }), g = 0;
    while (z.j.ok && z.j.round.phase !== 'done' && g++ < 12) z = z.j.round.phase === 'ins' ? await rgs('/bj/act', { ...S, m: 'I', yes: false, rid: 'ri' + g + Date.now() }) : await rgs('/bj/act', { ...S, m: 'S', rid: 'rs' + g + Date.now() });
    const last = (await ag('/bets?mine=1&game=blackjack')).items.filter((x) => x.id > 0), mine = (await ag('/bet/' + last[0].id)).bet, seen = (await bossOk('/bet/' + last[0].id)).bet;
    const clr = await set('blackjack', null), li2 = (await bossOk('/game-rtp')).items.find((x) => x.id === 'blackjack');
    ok(hi.code === 'rtp_max' && lo.code === 'rtp_range' && okSet.ok && li.target === 90 && li.max === 98 && li.min === 75 && li.modes[0].rtp === 94 && z.j.ok && mine.detail.rtp === undefined && seen.detail.rtp === 90 && clr.ok && li2.target === null, '21 點水位：後台可設 75～98（98.1、74.9 被拒絕），設定只有大股東在注單上看得到，清掉回到原本', { hi, lo, okSet, li, mine: mine.detail, seen: seen.detail, clr, li2 });
  }
}
// 賽馬、賽艇、賽車：每 5 分鐘一場、所有人同一場。下注先扣注金，停止下注後才公布這一場的結果，跑完才派彩（一人一場一張注單）
// 本機要在 .dev.vars 加 RC_TEST=1 才能把賽事時鐘往後撥
{
  await ge('/account/' + agId + '/credit', { amount: 5000, memo: '測賽馬賽艇' });
  const bal = async () => (await ge('/account/' + agId)).account.balance;
  let shift = 0; const clock = async (t) => { const c = await bossOk('/rc/clock', { shift_ms: shift }); if (t == null || !c.ok) return c; shift += Math.round(t - c.now); return bossOk('/rc/clock', { shift_ms: shift }); };
  const c0 = await clock();
  ok(c0.ok, '賽馬賽艇：本機可以撥賽事時鐘（.dev.vars 要有 RC_TEST=1）', c0);
  for (const [gid, name, k, file] of c0.ok ? [['dope-derby', 'DOPE DERBY 賽馬', 'horse', 'rc_horse'], ['dope-boat', '極速賽艇', 'boat', 'rc_boat'], ['dope-racing', '俠盜賽車手', 'car', 'rc_car']] : []) {
    const E = await import(`../lib/engines/${file}.js`), seeds = {}; E.OP.seed = (h, i) => seeds[h + ':' + i] || null; // 跟遊戲畫面一樣：只知道伺服器公布過的結果
    const take = (j) => { let n = 0; for (const [key, v] of Object.entries(j.seeds || {})) if (seeds[key] !== v) { seeds[key] = v; n++; } if (n) E.resetPlans(); };
    const S0 = Math.ceil(((await clock()).now + 1000) / 300e3) * 300e3; await clock(S0 + 5000);
    const h = Math.floor(S0 / 3600e3), i = Math.round((S0 - h * 3600e3) / 300e3), KEY = h + ':' + i;
    const L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/rc/auth', S), b0 = await bal(); take(au.j);
    ok(L.ok && /op_url=.*rgs%2Frc/.test(L.url) && au.j.ok && au.j.game === k && au.j.min === 10 && au.j.max === 1000 && au.j.max_round === 10000 && au.j.max_pay === 30000 && au.j.balance === b0 && !(KEY in au.j.seeds) && Object.keys(au.j.seeds).length >= 84,
      name + '：可以進遊戲；一注 10～1,000、一場最多 10,000；正在下注的這一場拿不到結果', { L, au: { ...au.j, seeds: Object.keys(au.j.seeds || {}).length } });
    const race = () => E.hourPlan(h).races[i], R0 = race();
    const picks = k === 'car' ? [['S', [0, 'B']], ['N', [2, 7]], ['GS', ['O']]] : [['W', [0]], ['Q', [0, 2]], ['E', [1, 0]]];
    const bets = picks.map(([type, sel], n) => ({ type, sel, stake: [100, 50, 20][n], odds: E.betOdds(R0, type, sel) }));
    const e1 = await rgs('/rc/bet', { ...S, h, i, bets: [{ ...bets[0], stake: 5 }] }), e2 = await rgs('/rc/bet', { ...S, h, i, bets: [{ ...bets[0], stake: 1001 }] }), e3 = await rgs('/rc/bet', { ...S, h, i, bets: [{ ...bets[0], odds: bets[0].odds + 1 }] }), e4 = await rgs('/rc/bet', { ...S, h, i: (i + 1) % 12, bets: [bets[0]] }), e5 = await rgs('/rc/bet', { ...S, h, i, bets: [bets[0], { ...bets[1], stake: 3 }] });
    const rid = 'rc-' + gid + Date.now(), z = await rgs('/rc/bet', { ...S, h, i, bets, rid }), z2 = await rgs('/rc/bet', { ...S, h, i, bets, rid }), b1 = await bal();
    ok([e1, e2, e3, e4, e5].every((x) => x.j.error === 'ERR_VAL') && z.j.ok && z.j.added.length === 3 && JSON.stringify(z2.j) === JSON.stringify(z.j) && b1 === b0 - 170 && z.j.balance === b1, name + '：不合規定的注都拒絕；一次下 3 注，當下扣 170；同一筆重送不會多扣', { e: [e1, e2, e3, e4, e5].map((x) => x.j.error + ':' + x.j.message), z: z.j, b0, b1 });
    await clock(S0 + 185000 - 1000); const late = await rgs('/rc/bet', { ...S, h, i, bets: [bets[0]] }), s1 = await rgs('/rc/state', S);
    await clock(S0 + 185000 + 1000); const s2 = await rgs('/rc/state', S); take(s2.j); const RR = race();
    ok(late.j.error === 'ERR_VAL' && !(KEY in s1.j.seeds) && /^[0-9a-f]{32}$/.test(s2.j.seeds[KEY] || '') && !RR.pending && s2.j.settled.length === 0 && s2.j.balance === b1 && bets.every((b) => Math.abs(E.betOdds(RR, b.type, b.sel) - b.odds) < 1e-9), name + '：停止下注前 1 秒就不收；停止下注後才拿得到這一場的結果，比賽中不派彩', { late: late.j, s2: { ...s2.j, seeds: s2.j.seeds[KEY] } });
    await clock(S0 + 270000 + 1500); const s3 = await rgs('/rc/state', S), s4 = await rgs('/rc/state', S), b2 = await bal();
    const exp = Math.round(bets.reduce((a, b) => a + (E.betWins(RR, b.type, b.sel) ? Math.round(b.stake * b.odds * 100) / 100 : 0), 0) * 100) / 100;
    const last = (await ag('/bets?mine=1&game=' + gid)).items.filter((x) => x.id > 0), bd = (await ag('/bet/' + last[0].id)).bet;
    ok(s3.j.settled.length === 1 && Math.abs(s3.j.settled[0].payout - exp) < 0.001 && Math.abs(b2 - (b1 + exp)) < 0.001 && s4.j.settled.length === 0 && s4.j.tickets.length === 0 && last.length === 1 && bd.stake === 170 && Math.abs(bd.payout - exp) < 0.001 && bd.game_name === name && bd.detail.rc === k && bd.detail.n === 3 && bd.bet_no && bd.result.rank.length === (k === 'car' ? 10 : RR.entrants.length) && bd.result.tickets.length === 3 && bd.result.tickets.every((t) => t.lab && t.od >= 1),
      name + `：跑完才派彩（押 170、派 ${exp}），照賽果自己算一次對得上；一場一張注單，有名次與每一注`, { s3: { ...s3.j, seeds: 0 }, exp, b1, b2, bd });
  }
  if (c0.ok) await bossOk('/rc/clock', { shift_ms: 0 });
}
// 賽馬、賽艇、賽車依本月 RTP 挑賽果（2026-12-16）：後台 RTP 清單看得到本月實際 RTP、可以設 75～98
{
  const li = await bossOk('/game-rtp'), it = li.items.filter((x) => ['dope-derby', 'dope-boat', 'dope-racing'].includes(x.id));
  ok(it.length === 3 && it.every((x) => x.min === 75 && x.max === 98 && x.month && x.month.stake > 0 && x.modes[0].name === '畫面賠率'), '賽馬賽艇賽車在後台 RTP 清單、有本月實際 RTP', it);
  const s1 = await bossOk('/game-rtp', { game_id: 'dope-derby', target: 92 }), s2 = await bossOk('/game-rtp', { game_id: 'dope-derby', target: 98.5 }), s3 = await bossOk('/game-rtp', { game_id: 'dope-derby', target: null });
  ok(s1.ok && s1.target === 92 && !s2.ok && s3.ok, '賽馬 RTP 可設 92、98.5 被拒、可清掉', { s1, s2, s3 });
}
// 小遊戲：小瑪莉（押水果、有中先掛著贏分，可比倍或收分，一局一張注單）、夜市小鋼珠（按白鈕當下開）、戳戳樂（每格獨立開，連戳是一張注單）
{
  await ge('/account/' + agId + '/credit', { amount: 20000, memo: '測小遊戲' });
  const bal = async () => (await ge('/account/' + agId)).account.balance, r2 = (x) => Math.round(x * 100) / 100;
  const mine = async (gid) => (await ag('/bets?mine=1&game=' + gid)).items.map((x) => ({ ...x, detail: JSON.parse(x.detail || '{}') }));
  let rn = 0; const rid = () => 'mnsuite' + Date.now().toString(36) + (rn++).toString().padStart(4, '0');
  { // 小瑪莉
    const MARY = (await import('../lib/engines/mn_mary.js')).make(), gid = 'little-mary';
    const L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/mn/auth', S), b0 = await bal();
    ok(L.ok && /op_url=.*rgs%2Fmn/.test(L.url) && au.j.ok && au.j.game === 'mary' && au.j.unit === 10 && au.j.max_c === 99 && au.j.cap === undefined && au.j.round === null && au.j.balance === b0, '小瑪莉：可以進遊戲；每分 10 點、每種水果最多 99 分', { L, au: au.j });
    const e = [await rgs('/mn/play', { ...S, bets: {} }), await rgs('/mn/play', { ...S, bets: { A: 100 } }), await rgs('/mn/play', { ...S, bets: { A: 1.5 } }), await rgs('/mn/play', { ...S, bets: { Z: 1 } }), await rgs('/mn/double', { ...S, pick: 'big' })];
    ok(e.every((x) => x.j.error === 'ERR_VAL') && (await bal()) === b0, '小瑪莉：沒押、超過 99 分、小數、沒有的水果、沒贏分卻比倍都拒絕', e.map((x) => x.j.error + ':' + x.j.message));
    const B = { A: 3, O: 2, M: 2, B: 1, W: 1, S: 1, 7: 1, R: 1 }; let exp = b0, good = true, why = null, n = 0, rounds = [], seen = { take: 0, auto: 0, dw: 0, dl: 0 };
    for (; n < 200 && !(seen.take >= 2 && seen.auto >= 2 && seen.dw >= 2 && seen.dl >= 2); n++) {
      const id = rid(), z = await rgs('/mn/play', { ...S, bets: B, rid: id }); if (!z.j.ok) { good = false; why = z.j; break; }
      const R = z.j.round; exp = r2(exp - 120);
      if (R.base !== r2(MARY.pay(R.r, B) * 10) || z.j.balance !== exp || (R.base > 0) !== z.j.pending) { good = false; why = why || { R, z: z.j, exp }; }
      if (n % 5 === 0 && JSON.stringify((await rgs('/mn/play', { ...S, bets: B, rid: id })).j) !== JSON.stringify(z.j)) { good = false; why = why || 'replay'; }
      if (!z.j.pending) { rounds.push([R.id, 0]); continue; }
      if (n % 3 === 0) { const t = await rgs('/mn/take', S); exp = r2(exp + R.base); seen.take++; rounds.push([R.id, R.base]); if (t.j.balance !== exp || t.j.win !== R.base) { good = false; why = why || { t: t.j, exp }; } }
      else if (n % 3 === 1) { exp = r2(exp + R.base); seen.auto++; rounds.push([R.id, R.base]); } // 不收：下一局開始時系統先幫他收
      else { const d = await rgs('/mn/double', { ...S, pick: 'big', rid: rid() }), want = d.j.n === 5 ? R.base : d.j.n >= 6 ? R.base * 2 : 0;
        if (!d.j.ok || d.j.win !== want) { good = false; why = why || { d: d.j, want }; }
        if (want > R.base) seen.dw++; else if (!want) seen.dl++;
        if (want) { const t = await rgs('/mn/take', S); if (t.j.win !== want) { good = false; why = why || { t: t.j, want }; } }
        exp = r2(exp + want); rounds.push([R.id, want]); }
    }
    await rgs('/mn/take', S);
    const list = await mine(gid), by = Object.fromEntries((await (async () => { const all = [...list]; for (let pg = 2; all.length < rounds.length; pg++) { const it = (await ag('/bets?mine=1&game=' + gid + '&page=' + pg)).items; if (!it.length) break; all.push(...it); } return all; })()).map((x) => [x.round_id, x]));
    const bad = rounds.filter(([id, pay]) => !by[id] || by[id].stake !== 120 || Math.abs(by[id].payout - pay) > 0.001);
    ok(good && (await bal()) === exp && Object.keys(by).length === rounds.length && !bad.length, `小瑪莉：玩 ${n} 局（收分、下一局自動收、比倍贏、比倍輸都有）額度每一步都對；一局含比倍只有一張注單`, why || { bal: await bal(), exp, n: Object.keys(by).length, want: rounds.length, bad: bad.slice(0, 2) });
    let R = null; for (let i = 0; i < 80 && !R; i++) { const z = await rgs('/mn/play', { ...S, bets: { A: 5, O: 5 }, rid: rid() }); if (z.j.pending) R = z.j.round; }
    const bm = await bal(), L2 = await ag('/game/launch', { game_id: gid }), au2 = await rgs('/mn/auth', { sessionID: L2.token });
    const sw0 = await bossOk('/mn/sweep', {}), bSame = await bal(), sw = await bossOk('/mn/sweep', { idle: 0 }), ba = await bal(), last = (await mine(gid))[0], bd = (await ag('/bet/' + last.id)).bet;
    ok(R && au2.j.round && au2.j.round.id === R.id && au2.j.round.win === R.base && bSame === bm && sw.settled >= 1 && ba === r2(bm + R.base) && last.round_id === R.id && last.detail.auto === 1 && bd.result.mn === 'mary' && bd.result.r.stop === R.r.stop && (await ge('/mn/sweep', {})).code === 'forbidden',
      '小瑪莉：贏分沒收就離開，重新進來接得回來；放太久系統代為收分（注單有標記）', { R, au2: au2.j, sw0, sw, bm, ba, last });
  }
  { // 夜市小鋼珠
    const gid = 'night-market-pin-ball', L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/mn/auth', S), b0 = await bal();
    const e = [await rgs('/mn/play', { ...S, coins: 0 }), await rgs('/mn/play', { ...S, coins: 100 }), await rgs('/mn/play', { ...S, coins: 1.5 }), await rgs('/mn/take', S)];
    let exp = b0, good = true, why = null, wins = 0;
    for (let i = 0; i < 40; i++) { const c = 1 + (i % 9), id = rid(), z = await rgs('/mn/play', { ...S, coins: c, rid: id }); if (!z.j.ok) { good = false; why = z.j; break; } const r = z.j.round, pay = r.win ? c * 10 * r.m : 0; if (r.win) wins++; exp = r2(exp - c * 10 + pay);
      if (r.pay !== pay || ![2, 4, 6, 8, 10].includes(r.m) || !Array.isArray(r.red) || z.j.balance !== exp) { good = false; why = why || { z: z.j, exp }; }
      if (i % 8 === 0 && JSON.stringify((await rgs('/mn/play', { ...S, coins: c, rid: id })).j) !== JSON.stringify(z.j)) { good = false; why = why || 'replay'; } }
    const list = await mine(gid), bd = (await ag('/bet/' + list[0].id)).bet;
    ok(L.ok && au.j.game === 'pin' && au.j.unit === 10 && au.j.max_c === 99 && e.every((x) => x.j.error === 'ERR_VAL') && good && (await bal()) === exp && list.length === 40 && bd.result.mn === 'pin' && bd.result.coins === list[0].detail.coins && bd.result.m === list[0].detail.m,
      `夜市小鋼珠：一枚 10 點、最多 99 枚；玩 40 次（中 ${wins} 次）額度與注單都對，重送不會多扣`, why || { e: e.map((x) => x.j.error), bal: await bal(), exp, n: list.length });
  }
  { // 戳戳樂
    const gid = 'poke-and-win', L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/mn/auth', S), b0 = await bal();
    const e = [await rgs('/mn/play', { ...S, bet: 30 }), await rgs('/mn/play', { ...S, bet: 10, n: 6 }), await rgs('/mn/play', { ...S, bet: '10' })];
    const PM = { p0: 0, p1: 500, p2: 100, p3: 50, p4: 20, p5: 10, p6: 5, p7: 2, p8: 1, p9: 0.5 }; let exp = b0, good = true, why = null;
    for (let i = 0; i < 40; i++) { const bet = [10, 20, 50, 100][i % 4], n = i % 2 ? 5 : 1, holes = n === 5 ? [0, 8, 16, 24, 32] : [i % 35], id = rid(), z = await rgs('/mn/play', { ...S, bet, n, holes, rid: id }); if (!z.j.ok) { good = false; why = z.j; break; }
      const pay = r2(z.j.picks.reduce((a, x) => a + bet * PM[x.key], 0)); exp = r2(exp - bet * n + pay);
      if (z.j.picks.length !== n || z.j.pay !== pay || z.j.balance !== exp || z.j.picks.some((x, k) => x.m !== PM[x.key] || x.h !== holes[k])) { good = false; why = why || { z: z.j, exp, pay }; }
      if (i % 8 === 0 && JSON.stringify((await rgs('/mn/play', { ...S, bet, n, holes, rid: id })).j) !== JSON.stringify(z.j)) { good = false; why = why || 'replay'; } }
    const list = await mine(gid), five = list.find((x) => x.detail.n === 5), bd = (await ag('/bet/' + five.id)).bet;
    ok(L.ok && au.j.game === 'poke' && au.j.bets.join() === '10,20,50,100' && au.j.max_n === 5 && e.every((x) => x.j.error === 'ERR_VAL') && good && (await bal()) === exp && list.length === 40 && five.stake === five.detail.per * 5 && bd.result.picks.length === 5 && bd.result.picks[4].h === 32,
      '戳戳樂：每格 10／20／50／100 點、一次最多 5 格；戳 40 次額度與注單都對，連戳 5 格是一張注單', why || { e: e.map((x) => x.j.error), bal: await bal(), exp, n: list.length });
  }
  { // 3D 骰寶：一局押很多門、一張注單；派彩照賠率表；每門最多 1,000、一局最多 10,000
    const { settle } = await import('../lib/engines/mn_sicbo.js');
    const gid = 'sicbo-3d', L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/mn/auth', S), b0 = await bal();
    const e = [await rgs('/mn/play', { ...S, bets: {} }), await rgs('/mn/play', { ...S, bets: { big: 15 } }), await rgs('/mn/play', { ...S, bets: { big: 1010 } }), await rgs('/mn/play', { ...S, bets: { nope: 10 } }), await rgs('/mn/play', { ...S, bets: { big: '10' } }),
      await rgs('/mn/play', { ...S, bets: Object.fromEntries(['t4', 't5', 't6', 't7', 't8', 't9', 't10', 't11', 't12', 't13', 't14'].map((k) => [k, 1000])) })];
    let exp = b0, good = true, why = null;
    const sets = [{ big: 100 }, { small: 50, t10: 10, c12: 10 }, { tr3: 10, any3: 10, d6: 50 }, { s1: 100, s2: 100, s3: 100, s4: 100, s5: 100, s6: 100 }, { odd: 1000, even: 1000, t4: 10 }];
    for (let i = 0; i < 40; i++) { const bets = sets[i % sets.length], st = Object.values(bets).reduce((a, x) => a + x, 0), id = rid(), z = await rgs('/mn/play', { ...S, bets, rid: id }); if (!z.j.ok) { good = false; why = z.j; break; }
      const sv = settle(bets, z.j.dice); exp = r2(exp - st + sv.pay);
      if (z.j.dice.length !== 3 || z.j.dice.some((x) => !(x >= 1 && x <= 6)) || z.j.pay !== sv.pay || z.j.balance !== exp || JSON.stringify(z.j.wins) !== JSON.stringify(sv.wins)) { good = false; why = why || { z: z.j, exp, sv }; }
      if (i % 9 === 0 && JSON.stringify((await rgs('/mn/play', { ...S, bets, rid: id })).j) !== JSON.stringify(z.j)) { good = false; why = why || 'replay'; } }
    const list = await mine(gid), bd = (await ag('/bet/' + list[0].id)).bet;
    ok(L.ok && au.j.game === 'sicbo' && au.j.chips.join() === '10,50,100,500,1000' && au.j.max_area === 1000 && au.j.max_total === 10000 && e.every((x) => x.j.error === 'ERR_VAL') && good && (await bal()) === exp && list.length === 40 && bd.result.mn === 'sicbo' && bd.result.dice.join() === list[0].detail.dice.join(),
      '3D 骰寶：籌碼 10～1,000、每門最多 1,000、一局最多 10,000；開 40 局額度與注單都對，重送不會多扣', why || { e: e.map((x) => x.j.error), au: au.j, bal: await bal(), exp, n: list.length });
  }
  { // 雷電 Plinko：一球一張注單；路線一定落在開出的那一格
    const { PAY } = await import('../lib/engines/mn_plinko.js');
    const gid = 'thunder-plinko', L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/mn/auth', S), b0 = await bal();
    const e = [await rgs('/mn/play', { ...S, bet: 30, rows: 16, risk: 'mid' }), await rgs('/mn/play', { ...S, bet: 10, rows: 17, risk: 'mid' }), await rgs('/mn/play', { ...S, bet: 10, rows: 12, risk: 'max' }), await rgs('/mn/play', { ...S, bet: '10', rows: 12, risk: 'low' }), await rgs('/mn/double', { ...S, pick: 'big' })];
    let exp = b0, good = true, why = null;
    for (let i = 0; i < 45; i++) { const bet = [10, 20, 50, 100, 1000][i % 5], rows = 8 + (i % 9), risk = ['low', 'mid', 'high'][i % 3], id = rid(), z = await rgs('/mn/play', { ...S, bet, rows, risk, rid: id }); if (!z.j.ok) { good = false; why = z.j; break; }
      const pay = r2(bet * PAY[rows][risk][z.j.k]); exp = r2(exp - bet + pay);
      if (z.j.m !== PAY[rows][risk][z.j.k] || z.j.pay !== pay || z.j.balance !== exp || z.j.path.length !== rows || z.j.path.reduce((a, x) => a + x, 0) !== z.j.k) { good = false; why = why || { z: z.j, exp, pay }; }
      if (i % 9 === 0 && JSON.stringify((await rgs('/mn/play', { ...S, bet, rows, risk, rid: id })).j) !== JSON.stringify(z.j)) { good = false; why = why || 'replay'; } }
    const list = await mine(gid), bd = (await ag('/bet/' + list[0].id)).bet;
    ok(L.ok && au.j.game === 'plinko' && au.j.bets.join() === '10,20,50,100,200,500,1000' && e.every((x) => x.j.error === 'ERR_VAL') && good && (await bal()) === exp && list.length === 45 && bd.result.mn === 'plinko' && bd.result.path.length === bd.result.rows && list[0].detail.m === bd.result.m,
      'Plinko：押注 10～1,000 點、8～16 排、三種風險；投 45 球額度與注單都對，路線落在開出的格子，重送不會多扣', why || { e: e.map((x) => x.j.error), bets: au.j.bets, bal: await bal(), exp, n: list.length });
  }
  { // 平溪天燈（飆倍數）：放天燈先扣押注，收手／自動收手／燒毀由伺服器照自己的時間結算，一局一張注單
    const gid = 'sky-lantern', L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/mn/auth', S), b0 = await bal(), nap = (ms) => new Promise((k) => setTimeout(k, ms));
    const e = [await rgs('/mn/start', { ...S, bet: 30 }), await rgs('/mn/start', { ...S, bet: 10, auto: 1.005 }), await rgs('/mn/start', { ...S, bet: 10, auto: 2000 }), await rgs('/mn/start', { ...S, bet: '10' }), await rgs('/mn/play', { ...S, bet: 10 })];
    const none = await rgs('/mn/cash', { ...S, m: 5 });
    let exp = b0, good = true, why = null, cashed = 0, burned = 0; const bad = (x) => { good = false; why = why || x; };
    // 自動收手 1.01 倍：不是 1.01 收手，就是 1.00 燒掉
    for (let i = 0; i < 8; i++) {
      const bet = [10, 20, 50, 1000][i % 4], id = rid(), z = await rgs('/mn/start', { ...S, bet, auto: 1.01, rid: id });
      if (!z.j.ok) { bad(z.j); break; }
      exp = r2(exp - bet); if (z.j.balance !== exp || z.j.round.bet !== bet || z.j.round.auto !== 1.01 || 'C' in z.j.round || 'crash' in z.j.round) bad({ start: z.j, exp });
      if (i === 0) { const again = await rgs('/mn/start', { ...S, bet, auto: 1.01, rid: id }), busy = await rgs('/mn/start', { ...S, bet, rid: rid() }); if (JSON.stringify(again.j) !== JSON.stringify(z.j) || (busy.j.ok && busy.j.round.id !== z.j.round.id) || (await bal()) !== exp) bad({ replay: again.j, busy: busy.j }); }
      const w = await rgs('/mn/wait', { ...S, round: z.j.round.id });
      if (w.j.state === 'cashed') { cashed++; exp = r2(exp + r2(bet * 1.01)); if (w.j.m !== 1.01 || w.j.win !== r2(bet * 1.01) || w.j.balance !== exp) bad({ wait: w.j, exp }); }
      else if (w.j.state === 'crashed') { burned++; if (w.j.m !== 0 || w.j.win !== 0 || w.j.crash !== 1 || w.j.balance !== exp) bad({ wait: w.j, exp }); }
      else bad({ wait: w.j });
    }
    // 手動收手：太早按不算；畫面倍數不能比伺服器現在的高
    const z1 = await rgs('/mn/start', { ...S, bet: 100, rid: rid() }); exp = r2(exp - 100);
    const fly2 = await rgs('/mn/start', { ...S, bet: 10, rid: rid() }), early = await rgs('/mn/cash', { ...S, round: z1.j.round.id, m: 1.5 });
    await nap(2000);
    const c1 = await rgs('/mn/cash', { ...S, round: z1.j.round.id, m: 50 });
    if (c1.j.state === 'cashed') { exp = r2(exp + c1.j.win); if (!(c1.j.m >= 1.05 && c1.j.m <= 1.2) || c1.j.win !== r2(100 * c1.j.m) || c1.j.balance !== exp) bad({ cash: c1.j, exp }); }
    else if (!(c1.j.state === 'crashed' && c1.j.crash < 1.2 && c1.j.balance === exp)) bad({ cash: c1.j, exp });
    const c2 = await rgs('/mn/cash', { ...S, round: z1.j.round.id, m: 1.1 }); // 已經結束的局再收手：回同一個結果，不會多派
    if (c2.j.state !== c1.j.state || c2.j.win !== c1.j.win || (await bal()) !== exp) bad({ again: c2.j });
    // 玩家離開：重新進遊戲時結算；放著不管由掃描結算
    const z2 = await rgs('/mn/start', { ...S, bet: 20, auto: 1.02, rid: rid() }); exp = r2(exp - 20); await nap(1400);
    const au2 = await rgs('/mn/auth', S); if (!au2.j.settled || au2.j.round) bad({ au2: au2.j }); else { exp = r2(exp + au2.j.settled.win); if (au2.j.balance !== exp || (au2.j.settled.m && au2.j.settled.m !== 1.02)) bad({ au2: au2.j, exp }); }
    const z3 = await rgs('/mn/start', { ...S, bet: 10, auto: 1.01, rid: rid() }); exp = r2(exp - 10); await nap(1400);
    const sw = await bossOk('/mn/sweep', { idle: 0 }), l3 = (await mine(gid))[0]; exp = r2(exp + l3.payout);
    const list = await mine(gid), bd = (await ag('/bet/' + list[0].id)).bet, n = 8 + 3;
    ok(L.ok && au.j.game === 'lantern' && au.j.bets.join() === '10,20,50,100,200,500,1000' && au.j.max_mult === 1000 && e.every((x) => x.j.error === 'ERR_VAL') && none.j.state === 'none' && good && cashed >= 1 && fly2.j.error === 'ERR_VAL' && early.j.error === 'ERR_VAL'
      && sw.settled >= 1 && l3.round_id === z3.j.round.id && l3.detail.auto === 1 && (await bal()) === exp && list.length === n && list.every((x) => x.detail.mn === 'lantern' && x.payout === r2(x.stake * x.detail.m)) && bd.result.mn === 'lantern' && bd.result.crash >= 1,
      '平溪天燈：押注 10～1,000 點；自動收手、手動收手、太早按、重送、離開後結算、掃描結算，額度與注單都對，燒毀倍數不會先送到畫面', why || { e: e.map((x) => x.j.error), au: au.j, none: none.j, cashed, burned, fly2: fly2.j, early: early.j, sw, bal: await bal(), exp, n: list.length });
  }
  { // 黃金推幣機：一枚一張注單；倍數只會是表上的數字，演出方式跟倍數對得上
    const { TABLE } = await import('../lib/engines/mn_pusher.js');
    const SHOW = Object.fromEntries(TABLE.map((r) => [r.m, r.show]));
    const gid = 'gold-pusher', L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/mn/auth', S), b0 = await bal();
    const e = [await rgs('/mn/play', { ...S, bet: 30 }), await rgs('/mn/play', { ...S, bet: '10' }), await rgs('/mn/play', { ...S }), await rgs('/mn/double', { ...S, pick: 'big' })];
    let exp = b0, good = true, why = null;
    for (let i = 0; i < 45; i++) { const bet = [10, 20, 50, 100, 1000][i % 5], id = rid(), z = await rgs('/mn/play', { ...S, bet, rid: id }); if (!z.j.ok) { good = false; why = z.j; break; }
      const pay = r2(bet * z.j.m); exp = r2(exp - bet + pay);
      if ((z.j.m && SHOW[z.j.m] !== z.j.show) || (!z.j.m && z.j.show !== 'none') || z.j.pay !== pay || z.j.balance !== exp) { good = false; why = why || { z: z.j, exp, pay }; }
      if (i % 9 === 0 && JSON.stringify((await rgs('/mn/play', { ...S, bet, rid: id })).j) !== JSON.stringify(z.j)) { good = false; why = why || 'replay'; } }
    const list = await mine(gid), bd = (await ag('/bet/' + list[0].id)).bet;
    ok(L.ok && au.j.game === 'pusher' && au.j.bets.join() === '10,20,50,100,200,500,1000' && e.every((x) => x.j.error === 'ERR_VAL') && good && (await bal()) === exp && list.length === 45 && bd.result.mn === 'pusher' && list[0].detail.m === bd.result.m,
      '推幣機：押注 10～1,000 點；投 45 枚額度與注單都對、演出方式跟倍數一致，重送不會多扣', why || { e: e.map((x) => x.j.error), bets: au.j.bets, bal: await bal(), exp, n: list.length });
  }
}
// 夢幻娃娃機：一般下爪一爪一張注單；保夾（付費、免費）先扣住、結束才派彩，一場一張；獎池、關卡、連續沒中都在伺服器
{
  await ge('/account/' + agId + '/credit', { amount: 20000, memo: '測娃娃機' });
  const { CL } = await import('../lib/cl-engines.js'), KM = Object.fromEntries(CL.KINDS.map((k) => [k.id, k.m]));
  const bal = async () => (await ge('/account/' + agId)).account.balance, r2 = (x) => Math.round(x * 100) / 100;
  const mine = async (gid) => { const all = []; for (let pg = 1; ; pg++) { const it = (await ag('/bets?mine=1&game=' + gid + '&page=' + pg)).items || []; all.push(...it.map((x) => ({ ...x, detail: JSON.parse(x.detail || '{}') }))); if (it.length < 50) break; } return all; };
  let rn = 0; const rid = () => 'clsuite' + Date.now().toString(36) + (rn++).toString().padStart(4, '0');
  const gid = 'dreamy-claw', L = await ag('/game/launch', { game_id: gid }), S = { sessionID: L.token }, au = await rgs('/cl/auth', S), b0 = await bal();
  const G = (o) => rgs('/cl/grab', { ...S, rid: rid(), ...o });
  ok(L.ok && /op_url=.*rgs%2Fcl/.test(L.url) && au.j.ok && au.j.bets.join() === '10,50,100,200,300,500,1000' && au.j.buy_bets.join() === '10,50,100' && au.j.round === null && au.j.balance === b0 && !/pool|miss|"cap"|"mx"/.test(JSON.stringify(au.j)), '娃娃機：可以進遊戲；押注 10～1000，保夾只有 10／50／100 買得到；獎池與上限的數字不送到畫面', { L, au: au.j });
  const e = [await G({ bet: 15, kind: 'bunny', dist: 0 }), await G({ bet: 2000, kind: 'bunny', dist: 0 }), await G({ bet: 10, kind: 'lion', dist: 0 }), await rgs('/cl/buy', { ...S, bet: 200, rid: rid() })], ov = await G({ buy: true, kind: 'bunny', dist: 0 });
  ok(e.every((x) => x.j.error === 'ERR_VAL') && ov.j.over === 1 && (await bal()) === b0, '娃娃機：沒有的押注、這一關沒有的娃娃、買不了的保夾都拒絕；沒開保夾時送保夾的一爪不成立', e.map((x) => x.j.error + ':' + x.j.message));
  let exp = b0, good = true, why = null, stage = 0, pts = 0, wins = 0, rows = 0, buys = [];
  const endFree = async (z) => { const en = await rgs('/cl/end', S); exp = r2(exp + z.j.pay + en.j.total); buys.push([z.j.round.id, 10, r2(z.j.pay + en.j.total)]); if (!en.j.ok || en.j.balance !== exp || en.j.stage !== stage || en.j.pts !== pts) { good = false; why = why || { en: en.j, exp, stage, pts }; } };
  for (let n = 0; n < 160; n++) {
    const ks = [...new Set(CL.STAGES[stage].rows.join(' ').split(' '))], kind = ks[ks.length - 1], o = { ...S, bet: 10, kind, dist: 0, auto: n % 4 === 0, rid: rid() }, z = await rgs('/cl/grab', o);
    if (!z.j.ok) { good = false; why = why || z.j; break; }
    if (z.j.out === 'win') { wins++; if (z.j.pay !== KM[kind] * 10 * z.j.hk) { good = false; why = why || { pay: z.j }; } pts += Math.round(z.j.pay / 10); if (pts >= CL.STAGES[stage].goal) { pts = 0; stage = stage === 5 ? 0 : stage + 1; } }
    if (z.j.stage !== stage || z.j.pts !== pts) { good = false; why = why || { prog: z.j, stage, pts }; stage = z.j.stage; pts = z.j.pts; }
    if (n % 9 === 0 && JSON.stringify((await rgs('/cl/grab', o)).j) !== JSON.stringify(z.j)) { good = false; why = why || 'replay'; }
    if (z.j.free) { exp = r2(exp - 10); if (z.j.balance !== exp) { good = false; why = why || { held: z.j, exp }; } await endFree(z); } else { exp = r2(exp - 10 + z.j.pay); rows++; if (z.j.balance !== exp) { good = false; why = why || { z: z.j, exp }; } }
  }
  ok(good && (await bal()) === exp && wins > 5, `娃娃機：下爪 160 次（夾中 ${wins} 次）額度每一步都對，關卡與分數跟伺服器一致，重送不會多扣`, why || { bal: await bal(), exp });
  // 故意夾空到進免費保夾
  { let z = null, k = 0; for (; k < 40; k++) { z = await G({ bet: 10, kind: null, dist: 9 }); if (!z.j.ok || z.j.free) break; exp = r2(exp - 10); rows++; }
    exp = r2(exp - 10); const held = z.j.balance, g1 = await G({ buy: true, kind: 'bunny', dist: 0 }), blocked = await G({ bet: 10, kind: 'bunny', dist: 0 }), en = await rgs('/cl/end', S), tot = en.j.total; exp = r2(exp + tot); buys.push([z.j.round.id, 10, tot]);
    ok(z.j.free === 'miss' && k + 1 <= 30 && held === r2(exp - tot) && g1.j.ok && blocked.j.error === 'ERR_VAL' && en.j.ok && tot > 0 && en.j.balance === exp && en.j.stage === stage && en.j.pts === pts && (await rgs('/cl/end', S)).j.total === tot && (await bal()) === exp, `娃娃機：連續沒夾中（故意夾空 ${k + 1} 次）送免費保夾，押注先扣住，結束一起派彩（${tot}），關卡不變；重複結算不會多派`, { z: z.j, en: en.j, exp, k }); }
  // 付費保夾、放著沒回來
  { const z = await rgs('/cl/buy', { ...S, bet: 10, rid: rid() }); exp = r2(exp - 1000); let tot = 0, okG = true; for (let i = 0; i < 20; i++) { const g = await G({ buy: true, kind: ['bunny', 'penguin', 'kitten', 'bear', 'unicorn'][i % 5], dist: 0 }); if (!g.j.ok || g.j.balance !== exp) okG = false; tot = r2(tot + g.j.pay); if (g.j.total !== tot) okG = false; }
    const a2 = await rgs('/cl/auth', S), en = await rgs('/cl/end', S); exp = r2(exp + en.j.total); buys.push([z.j.round.id, 1000, en.j.total]); stage = 0; pts = 0;
    ok(z.j.ok && okG && a2.j.round && a2.j.round.pay === tot && a2.j.balance === r2(exp - en.j.total) && en.j.total === (tot || en.j.total) && (tot ? !en.j.gift : !!en.j.gift) && en.j.total <= 3000 && en.j.balance === exp && en.j.stage === 0 && en.j.pts === 0, `娃娃機：付費保夾先扣 1,000，20 爪累積 ${tot}，中途重新進來接得回來，結束派彩並回到第 1 關`, { z: z.j, a2: a2.j, en: en.j, tot });
    const z2 = await rgs('/cl/buy', { ...S, bet: 10, rid: rid() }), bm = await bal(), sw0 = await bossOk('/cl/sweep', {}), bs = await bal(), sw = await bossOk('/cl/sweep', { all: true }), last = (await mine(gid))[0], ba = await bal(), bd = (await ag('/bet/' + last.id)).bet; exp = ba; buys.push([z2.j.round.id, 1000, last.payout]);
    ok(z2.j.ok && sw0.settled === 0 && bs === bm && sw.settled >= 1 && last.round_id === z2.j.round.id && last.detail.auto === 1 && last.payout > 0 && ba === r2(bm + last.payout) && bd.result.cl === 'buy' && bd.result.gift && (await rgs('/cl/auth', S)).j.round === null && (await ge('/cl/sweep', {})).code === 'forbidden', '娃娃機：保夾放著沒回來，系統代為結算並送安慰獎（注單有標記）；時間還沒到的不會被結掉', { z2: z2.j, sw0, sw, last, bm, ba }); }
  const all = await mine(gid), by = Object.fromEntries(all.map((x) => [x.round_id, x])), badBuy = buys.filter(([id, st, pay]) => !by[id] || by[id].stake !== st || by[id].payout !== pay || by[id].detail.cl !== 'buy');
  ok(all.length === rows + buys.length && !badBuy.length && r2(b0 - all.reduce((a, x) => a + x.stake, 0) + all.reduce((a, x) => a + x.payout, 0)) === (await bal()), `娃娃機：注單 ${all.length} 張（一爪一張、一場保夾一張），下注與派彩合計跟額度變化一致`, { n: all.length, rows, buys: buys.length, badBuy });
}
{ const lg = (await ag('/lobby')).games, n = lg.filter((x) => x.live && !x.id.startsWith('mp-')).length; ok(n === 41, '大廳有 41 款單人遊戲可以玩（多人遊戲看股東代號另外開）', { n, ids: lg.filter((x) => !x.live).map((x) => x.id) }); }


// 遊戲開關（維護）
{
  const sw = async (id, off) => bossOk('/game-switch', { game_id: id, off });
  ok((await ge('/game-switch')).code === 'forbidden' && (await ge('/game-switch', { game_id: 'neon-city', off: true })).code === 'forbidden', '只有大股東能開關遊戲');
  let li = await bossOk('/game-switch');
  ok(li.ok && li.items.length === 44 && li.items[0].id === '*' && li.items.every((x) => !x.off), '開關清單：全部遊戲＋43 款，預設都開', li.items && li.items.map((x) => x.id));
  ok(!(await sw('no-such-game', true)).ok, '不存在的遊戲不能設');
  const Lg = await ag('/game/launch', { game_id: 'night-market-tycoon' });
  const Ln = await ag('/game/launch', { game_id: 'neon-city' });
  const pn = await rgs('/wallet/play', { sessionID: Ln.token, amount: 10e6, mode: 'base' });
  ok(pn.status === 200, '關閉前 NEON 可以下注');
  ok((await sw('night-market-tycoon', true)).off === true && (await sw('neon-city', true)).off === true, '關閉夜市大亨、NEON CITY');
  let lb = await ag('/lobby');
  const gm = (id) => lb.games.find((x) => x.id === id);
  ok(gm('night-market-tycoon').maint && gm('neon-city').maint && !gm('fortune-gods-vault').maint && !lb.demo_maint, '大廳：關掉的兩款顯示維護中，其他不受影響');
  let r1 = await ag('/game/launch', { game_id: 'night-market-tycoon' });
  ok(!r1.ok && r1.code === 'maintenance' && /維護中/.test(r1.error || r1.message || ''), '維護中不能進遊戲', r1);
  let p1 = await rgs('/ds/play', { sessionID: Lg.token, bet: 10, rid: 'mt' + Date.now() });
  ok(p1.status === 400 && p1.j.error === 'ERR_MAINT' && /維護中/.test(p1.j.message), '已經開著的視窗也不能下新的一注（不是 5xx，遊戲不會自動重送）', p1.j);
  const al = await ag('/game/alive', { token: Lg.token });
  ok(al.maint === true, '遊戲分頁問得到「維護中」');
  let pm = await rgs('/wallet/play', { sessionID: Ln.token, amount: 10e6, mode: 'base' });
  let am = await rgs('/wallet/authenticate', { sessionID: Ln.token });
  ok(pm.j.error === 'ERR_MAINT' && am.j.error === 'ERR_MAINT', 'NEON 維護中：不能下注、不能進遊戲');
  const er = await rgs('/wallet/end-round', { sessionID: Ln.token });
  ok(er.status === 200 && er.j.balance, '維護前已成立的那一局照常結束（end-round）', er.j);
  const Lf = await ag('/game/launch', { game_id: 'fortune-gods-vault' });
  ok(Lf.ok && (await rgs('/ds/play', { sessionID: Lf.token, bet: 10 })).status === 200, '沒關的財神補庫照常玩');
  await sw('night-market-tycoon', false); await sw('neon-city', false);
  p1 = await rgs('/ds/play', { sessionID: Lg.token, bet: 10, rid: 'mt2' + Date.now() });
  ok(p1.status === 200 && (await ag('/game/launch', { game_id: 'neon-city' })).ok, '重新開放後馬上可以玩', p1.j && p1.j.error);
  await sw('*', true);
  lb = await ag('/lobby');
  const d1 = await ag('/game/demo-slot/spin', { stake: 10 });
  r1 = await ag('/game/launch', { game_id: 'fortune-gods-vault' });
  ok(lb.demo_maint && lb.games.filter((x) => x.live).every((x) => x.maint) && d1.code === 'maintenance' && r1.code === 'maintenance', '全部遊戲關閉：每一款和測試老虎機都不能玩');
  await sw('*', false);
  ok((await ag('/game/demo-slot/spin', { stake: 10 })).ok && (await bossOk('/game-switch')).items.every((x) => !x.off), '全部重新開放');
}


// 後台設定 RTP（範圍 75～98% 寫死）
{
  const set = async (id, target) => bossOk('/game-rtp', { game_id: id, target });
  ok((await ge('/game-rtp')).code === 'forbidden' && (await ge('/game-rtp', { game_id: 'neon-city', target: 90 })).code === 'forbidden', '只有大股東能設定 RTP');
  for (const id of ['neon-city', 'fortune-gods-vault', 'night-market-tycoon']) await set(id, null);
  let li = await bossOk('/game-rtp');
  ok(li.ok && li.max === 98 && li.min === 75 && li.items.length === 33 && li.items.every((x) => x.target === null && x.max === 98 && x.min === (x.id === 'dreamy-claw' ? 80 : 75) && x.modes.length >= 1 && 'month' in x && x.modes.every((m) => m.rtp > 78 && m.rtp < 97)), 'RTP 清單：33 款（雷神鍛造廠、Gummie Party、含 21 點 3 款、小遊戲 6 款、骰寶、賽馬賽艇賽車 3 款、娃娃機），每款都有本月實際 RTP、預設都是原本的數字、範圍 75～98（娃娃機 80～98）', li.items);
  ok((await set('neon-city', 98.1)).code === 'rtp_max' && (await set('neon-city', 99)).code === 'rtp_max' && (await set('neon-city', 500)).code === 'rtp_max', '超過 98% 一律拒絕');
  ok((await set('neon-city', 74.9)).code === 'rtp_range' && (await set('dreamy-claw', 79.9)).code === 'rtp_range', '低於 75%（娃娃機 80%）拒絕');
  ok((await set('neon-city', 50)).code === 'rtp_range' && !(await set('neon-city', 'abc')).ok && !(await set('neon-city', -5)).ok && !(await set('no-such', 90)).ok, '太低、亂填、不存在的遊戲都拒絕');
  ok((await bossOk('/game-rtp')).items.every((x) => x.target === null), '被拒絕的設定沒有存進去');
  ok((await set('night-market-tycoon', 75)).target === 75 && (await set('night-market-tycoon', 90)).target === 90 && (await set('neon-city', 98)).target === 98 && (await set('dreamy-claw', 80)).target === 80 && (await set('dreamy-claw', null)).target === null, '邊界值 75、98、娃娃機 80 都存得進去；夜市大亨設 90%、NEON 設 98%');
  li = await bossOk('/game-rtp');
  ok(li.items.find((x) => x.id === 'night-market-tycoon').target === 90 && li.items.find((x) => x.id === 'neon-city').target === 98 && li.items.find((x) => x.id === 'fortune-gods-vault').target === null, '設定值讀得回來');
  const Lg = await ag('/game/launch', { game_id: 'night-market-tycoon' });
  const p1 = await rgs('/ds/play', { sessionID: Lg.token, bet: 10, rid: 'rt' + Date.now() });
  const Ln = await ag('/game/launch', { game_id: 'neon-city' });
  const p2 = await rgs('/wallet/play', { sessionID: Ln.token, amount: 10e6, mode: 'base' }); await rgs('/wallet/end-round', { sessionID: Ln.token });
  const Lf = await ag('/game/launch', { game_id: 'fortune-gods-vault' });
  const p3 = await rgs('/ds/play', { sessionID: Lf.token, bet: 10, rid: 'rf' + Date.now() });
  ok(p1.status === 200 && p2.status === 200 && p3.status === 200, '設定後三款都能正常下注', [p1.j, p2.status, p3.j && p3.j.error]);
  const mine = (await ag('/bets?mine=1')).items.filter((x) => x.id > 0).slice(0, 3);
  const byGame = (g) => mine.find((x) => x.game_id === g);
  const bd = async (who, g) => (await who('/bet/' + byGame(g).id)).bet.detail;
  ok((await bd(bossOk, 'night-market-tycoon')).rtp === 90 && (await bd(bossOk, 'neon-city')).rtp === 98 && (await bd(bossOk, 'fortune-gods-vault')).rtp === undefined, '大股東看注單：看得到這一局的 RTP 設定（沒設定的遊戲沒有）');
  ok((await bd(ag, 'night-market-tycoon')).rtp === undefined && (await bd(ge, 'neon-city')).rtp === undefined && !JSON.stringify((await ag('/bets?mine=1')).items.slice(0, 3)).includes('"rtp'), '玩家和其他上線看不到 RTP 設定');
  ok((await set('night-market-tycoon', '')).target === null && (await set('neon-city', null)).target === null, '清空＝改回原本的數字');
  const p4 = await rgs('/ds/play', { sessionID: Lg.token, bet: 10, rid: 'rt2' + Date.now() });
  const last = (await ag('/bets?mine=1&game=night-market-tycoon')).items.filter((x) => x.id > 0)[0];
  ok(p4.status === 200 && (await bossOk('/bet/' + last.id)).bet.detail.rtp === undefined, '改回後的注單沒有 RTP 設定');
}


// 重送保護、斷線續玩
{
  const Ld = await ag('/game/launch', { game_id: 'night-market-tycoon' });
  const cnt = async () => (await ag('/bets?mine=1&game=night-market-tycoon')).items.filter((x) => x.id > 0).length; const n0 = await cnt();
  const rid = 'test-rid-' + Date.now();
  const p1 = await rgs('/ds/play', { sessionID: Ld.token, bet: 10, rid });
  const p2 = await rgs('/ds/play', { sessionID: Ld.token, bet: 10, rid });
  const n1 = await cnt();
  ok(p1.status === 200 && p2.status === 200 && p1.j.id === p2.j.id && p2.j.balance === p1.j.balance && n1 === n0 + 1, '同一轉重送（同 rid）：回同一個結果，只下一注', { a: p1.j.id, b: p2.j.id, n0, n1 });
  const p3 = await rgs('/ds/play', { sessionID: Ld.token, bet: 10, rid: rid + 'b' });
  ok(p3.status === 200 && p3.j.id !== p1.j.id, '換新的 rid 是新的一注', p3.j.id);
  // NEON：下注後沒播完就斷線 → 重新進遊戲會拿到那一局
  const Ln = await ag('/game/launch', { game_id: 'neon-city' });
  const pl = await rgs('/wallet/play', { sessionID: Ln.token, amount: 10e6, mode: 'base' });
  let au = await rgs('/wallet/authenticate', { sessionID: Ln.token });
  ok(au.j.round && au.j.round.active && au.j.round.betID === pl.j.round.betID && JSON.stringify(au.j.round.state) === JSON.stringify(pl.j.round.state) && au.j.balance.amount === pl.j.balance.amount, 'NEON 斷線後重新連線：帶回還沒播完的那一局，餘額先不含派彩', { has: !!au.j.round });
  const Ln2 = await ag('/game/launch', { game_id: 'neon-city' });
  au = await rgs('/wallet/authenticate', { sessionID: Ln2.token });
  ok(au.j.round && au.j.round.betID === pl.j.round.betID && au.j.round.amount === 10e6 && au.j.round.payoutMultiplier === pl.j.round.payoutMultiplier, 'NEON 從大廳重新進遊戲：一樣帶回那一局', au.j.round && au.j.round.betID);
  const er = await rgs('/wallet/end-round', { sessionID: Ln2.token });
  au = await rgs('/wallet/authenticate', { sessionID: Ln2.token });
  ok(!au.j.round && au.j.balance.amount === er.j.balance.amount, '播完（end-round）後不再重播，餘額含派彩', au.j);
}

const Lk = await ag('/game/launch', { game_id: 'neon-city' });
const ag2 = await loginAs(agMe.account.username, 'Pass12345');
ok((await ag2('/me')).ok, '同帳號第二個裝置登入成功');
r = await ag('/me');
ok(!r.ok && r.code === 'unauthorized', '舊裝置被踢出（要重新登入）', r);
g = await rgs('/wallet/authenticate', { sessionID: Lk.token });
ok(g.j.error === 'ERR_IS', '舊裝置開著的遊戲不能再下注', g.j);
const Lk2 = await ag2('/game/launch', { game_id: 'neon-city' });
g = await rgs('/wallet/authenticate', { sessionID: Lk2.token });
ok(g.status === 200, '新裝置可以開遊戲', g.j);
await ag2('/logout', {});
g = await rgs('/wallet/authenticate', { sessionID: Lk2.token });
ok(g.j.error === 'ERR_IS', '登出後遊戲憑證失效', g.j);
ok((await bossOk('/me')).ok && (await ge('/me')).ok, '別的帳號不受影響');

// 下線列表、紀錄
const dl = await bossOk('/downline?parent=' + geId);
ok(dl.ok && dl.items.length === 1 && dl.crumbs.length === 3, '往下點下線與麵包屑', dl.crumbs);
const cl = await bossOk('/credit-log');
ok(cl.ok && cl.items.some((x) => x.type === 'system'), '大股東額度紀錄有系統加額度');
const ol = await ge('/op-log');
ok(ol.ok && ol.items.length > 0, '操作日誌');
// 額度紀錄只列轉入／轉出（Jay 12/14）；會員、好友看不到操作日誌
const agL = await loginAs(code + 'ag' + sfx, 'Pass12345'); // 前面的代理連線可能已經被單一登入踢掉，重新登入
const agCl = await agL('/credit-log'), agIn = await agL('/credit-log?dir=in'), agOut = await agL('/credit-log?dir=out');
ok(agCl.ok && agCl.items.length > 0 && agCl.items.every((x) => !['bet', 'win', 'refund'].includes(x.type)), '代理下過注，額度紀錄裡沒有下注／派彩', agCl.items && agCl.items.map((x) => x.type));
ok(agIn.ok && agIn.items.length > 0 && agIn.items.every((x) => x.amount > 0) && agOut.ok && agOut.items.every((x) => x.amount < 0) && agIn.items.length + agOut.items.length === agCl.items.length, '轉入只有正的、轉出只有負的，加起來等於全部', [agIn.items.length, agOut.items.length, agCl.items.length]);
const mm = await agL('/account', { username: code + 'lg' + sfx, password: 'Pass1234', rates: rates(0.25), credit: 100 });
const mmc = await loginAs(code + 'lg' + sfx, 'Pass1234', 'Pass12345');
const mmOl = await mmc('/op-log'), mmCl = await mmc('/credit-log?dir=in');
ok(mm.ok && !mmOl.ok && mmOl.code === 'forbidden' && mmCl.ok && mmCl.items.length === 1 && mmCl.items[0].amount === 100, '會員：看不到操作日誌，額度紀錄有上線給的 100', [mm, mmOl, mmCl.items]);
const agOl = await agL('/op-log');
ok(agOl.ok && agOl.items.some((x) => x.action === 'create_account' && x.target_name === code + 'lg' + sfx), '代理看得到自己開會員的操作日誌');

console.log(`通過 ${pass}，失敗 ${failN}`);
process.exit(failN ? 1 : 0);
