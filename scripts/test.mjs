// 本機流程測試：npm run dev 起來後執行 node scripts/test.mjs（需先建立 jay / Boss12345 並加 1000 萬額度）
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
const rates = (v) => ({ slot: v, live: v, table: v, fish: v, lottery: v, sport: v });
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
let r = await bossOk('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(2), credit: 5000000, code, currency: 'TWD' });
ok(!r.ok && /幣值/.test(r.message), '沒設幣值擋下', r);
r = await bossOk('/account', { username: 'zz' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(2), unit_value: 1, code, currency: 'TWD' });
ok(!r.ok && /開頭/.test(r.message), '股東帳號要代號開頭', r);
r = await bossOk('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(2), credit: 5000000, unit_value: 1, code, currency: 'TWD', ip_lock: false });
ok(r.ok, '開股東', r);
const shId = r.id;
ok((await bossOk('/me')).account.balance === startBal - 5000000, '大股東額度扣 500 萬');

const sh = await loginAs(code + 'sh' + sfx, 'Pass1234', 'Pass12345');
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 90, rates: rates(1.8) });
ok(!r.ok && /占成/.test(r.message), '總代占成不能超過股東', r);
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(2.5) });
ok(!r.ok && /退水/.test(r.message), '退水不能超過股東', r);
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(1.8), credit: 6000000 });
ok(!r.ok && /額度/.test(r.message), '額度不能超過自己', r);
r = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(1.8), credit: 2000000 });
ok(r.ok, '開總代', r);
const geId = r.id;

const ge = await loginAs(code + 'ge' + sfx, 'Pass1234', 'Pass12345');
r = await ge('/account', { username: code + 'ag' + sfx, password: 'Pass1234', share_pct: 30, rates: rates(1.5), credit: 500000 });
ok(r.ok, '開代理', r);
const agId = r.id;
const ag = await loginAs(code + 'ag' + sfx, 'Pass1234', 'Pass12345');
const agMe = await ag('/me');
ok(agMe.account.can_bet && agMe.account.can_have_children, '代理能下注也能開會員');
ok(agMe.line.unit_value === 1 && agMe.line.code === code && agMe.line.currency === 'TWD', '代號、幣別、幣值沿用股東', agMe.line);
r = await ag('/account', { username: 'nocode' + sfx, password: 'Pass1234', rates: rates(1) });
ok(!r.ok && /開頭/.test(r.message), '線下帳號沒用代號開頭擋下', r);
r = await ag('/account', { username: code + 'mb' + sfx, password: 'Pass1234', share_pct: 10, rates: rates(1), credit: 100000 });
ok(r.ok, '開會員', r);
const mbId = r.id;
const mbAcc = await ag('/account/' + mbId);
ok(mbAcc.account.share_pct === 0, '會員不占成', mbAcc.account);
const mb = await loginAs(code + 'mb' + sfx, 'Pass1234', 'Pass12345');
r = await mb('/account', { username: code + 'fr' + sfx, password: 'Pass1234', rates: rates(0.5), credit: 20000 });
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
r = await bossOk('/account', { parent_id: mbId, username: code + 'f2' + sfx, password: 'Pass1234', rates: rates(0.5), credit: 500 });
ok(r.ok, '大股東替會員代開好友', r);
r = await bossOk('/account', { parent_id: mbId, username: code + 'f3' + sfx, password: 'Pass1234', rates: rates(5) });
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
ok(r.ok && r.line.currency === 'HKD' && r.line.unit_value === 0.25 && r.line.ip_countries === 'HK,TW', '關掉綁定後可登入，線下沿用新幣別', r.line || r);
r = await ag('/account/' + shId);
ok(!r.ok, '看不到上線', r);
r = await ge('/account/' + mbId + '/status', { status: 'nobet' });
ok(r.ok, '上線可停押線下會員', r);
r = await sh('/account/' + geId + '/settings', { share_pct: 20 });
ok(!r.ok && /下線占成/.test(r.message), '不能把總代占成調低到比代理低', r);
r = await sh('/account/' + geId + '/settings', { share_pct: 70, rates: { slot: 1.9 } });
ok(r.ok, '調總代占成/退水', r);

// 凍結整條線
r = await bossOk('/account/' + shId + '/status', { status: 'frozen' });
ok(r.ok, '凍結股東');
r = await mb('/me');
ok(!r.ok && r.code === 'locked', '股東凍結後線下會員不能用', r);
await bossOk('/account/' + shId + '/status', { status: 'active' });

// 下線列表、紀錄
const dl = await bossOk('/downline?parent=' + geId);
ok(dl.ok && dl.items.length === 1 && dl.crumbs.length === 3, '往下點下線與麵包屑', dl.crumbs);
const cl = await bossOk('/credit-log');
ok(cl.ok && cl.items.some((x) => x.type === 'system'), '大股東額度紀錄有系統加額度');
const ol = await ge('/op-log');
ok(ol.ok && ol.items.length > 0, '操作日誌');

console.log(`通過 ${pass}，失敗 ${failN}`);
process.exit(failN ? 1 : 0);
