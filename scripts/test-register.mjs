// 推薦註冊接口測試（只對本機 8788；本機大股東 jay／Boss12345x）
const B = 'http://localhost:8788/api';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
function client(ip) {
  let ck = '';
  return async (path, body) => {
    const r = await fetch(B + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie: ck, 'cf-connecting-ip': ip || '9.9.9.9' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
    return r.json();
  };
}
const rnd = () => Math.random().toString(36).slice(2, 6);
const rates = (v) => ({ slot: v, scratch: v, casino: v, race: v, mini: v });
const boss = client('1.1.1.1');
let r = await boss('/login', { username: 'jay', password: 'Boss12345x' }); ok(r.ok, 'boss login ' + JSON.stringify(r));
let codeUse;
for (let k = 0; k < 30; k++) { codeUse = rnd().slice(0, 2); r = await boss('/account', { username: codeUse + 'sh' + rnd(), password: 'Pass1234', share_pct: 100, rates: rates(1), credit: 100000, unit_value: 1, code: codeUse, currency: 'TWD', ip_lock: false }); if (r.ok) break; }
ok(r.ok, 'sh ' + JSON.stringify(r)); const sh = r.id;
const ge = codeUse + 'ge' + rnd(), ag = codeUse + 'ag' + rnd();
r = await boss('/account', { parent_id: sh, username: ge, password: 'Pass1234', share_pct: 100, rates: rates(1), credit: 50000 }); ok(r.ok, 'ge'); const geId = r.id;
r = await boss('/account', { parent_id: geId, username: ag, password: 'Pass1234', share_pct: 100, rates: rates(1), credit: 20000 }); ok(r.ok, 'ag'); const agId = r.id;
// ref lookup
const pub = client('5.5.5.' + Math.floor(Math.random() * 250));
r = await pub('/register/ref?u=' + ag.toUpperCase()); ok(r.ok && r.level_name === '會員' && r.code === codeUse, 'ref agent ' + JSON.stringify(r));
r = await pub('/register/ref?u=' + ge); ok(!r.ok && r.code === 'bad_ref', '總代不能推薦');
r = await pub('/register/ref?u=nobody_x'); ok(!r.ok, '找不到');
// register member under agent (without prefix)
const m1 = 'mem' + rnd();
r = await pub('/register', { ref: ag, username: m1, password: 'Pass1234', nickname: '小明' });
ok(r.ok && r.username === codeUse + m1 && r.level_name === '會員', 'register ' + JSON.stringify(r));
const mUser = r.username;
r = await pub('/register', { ref: ag, username: m1, password: 'Pass1234' }); ok(!r.ok && /已經有人用/.test(r.message), '重複帳號');
r = await pub('/register', { ref: ag, username: 'x' + rnd(), password: 'short' }); ok(!r.ok, '密碼太短');
r = await pub('/register', { ref: '', username: 'x' + rnd(), password: 'Pass1234' }); ok(!r.ok, '沒推薦帳號');
// login pending
const mc = client('6.6.6.6');
r = await mc('/login', { username: mUser, password: 'Pass1234' }); ok(!r.ok && r.code === 'pending', 'pending login blocked ' + JSON.stringify(r));
// agent sees pending
const agc = client('7.7.7.7');
r = await agc('/login', { username: ag, password: 'Pass1234' }); ok(r.ok, 'ag login'); await agc('/me/password', { old_password: 'Pass1234', new_password: 'Pass12345' });
r = await agc('/me'); ok(r.pending === 1 && r.can_refer, 'me.pending ' + r.pending);
r = await agc('/pending'); ok(r.items.length === 1 && r.items[0].username === mUser && r.items[0].ref === ag, 'pending list');
const mId = r.items[0].id;
r = await agc('/account/' + mId + '/status', { status: 'active' }); ok(!r.ok, 'status route blocked for pending');
r = await agc('/account/' + mId + '/status', { status: 'pending' }); ok(!r.ok, 'cannot set pending');
// 總代 also sees and approves
const gec = client('8.8.8.8');
r = await gec('/login', { username: ge, password: 'Pass1234' }); ok(r.ok, 'ge login'); await gec('/me/password', { old_password: 'Pass1234', new_password: 'Pass12345' });
r = await gec('/me'); ok(r.pending === 1 && !r.can_refer, 'ge pending count');
r = await gec('/account/' + mId + '/approve', {}); ok(r.ok, 'approve by 總代 ' + JSON.stringify(r));
r = await gec('/account/' + mId + '/approve', {}); ok(!r.ok, 'approve twice');
r = await mc('/login', { username: mUser, password: 'Pass1234' }); ok(r.ok, 'member login after approve');
r = await mc('/me'); ok(!r.must_change_pw && r.account.balance === 0 && r.account.level_name === '會員' && r.can_refer, 'member 0 balance can refer');
// member refers friend
const pub2 = client('5.5.6.' + Math.floor(Math.random() * 250));
r = await pub2('/register/ref?u=' + mUser); ok(r.ok && r.level_name === '好友', 'member ref → 好友');
const f1 = codeUse + 'fr' + rnd();
r = await pub2('/register', { ref: mUser, username: f1, password: 'Pass1234' }); ok(r.ok && r.username === f1 && r.level_name === '好友', 'friend register keeps prefix');
const fc = client('6.6.6.7');
r = await fc('/login', { username: f1, password: 'Pass1234' }); ok(r.code === 'pending', 'friend pending');
r = await mc('/pending'); const fId = r.items[0] && r.items[0].id; ok(fId, 'member sees friend pending');
r = await pub2('/register/ref?u=' + f1); ok(!r.ok, '好友不能推薦（待審核也不行）');
// reject → deleted
r = await mc('/account/' + fId + '/reject', {}); ok(r.ok, 'reject');
r = await fc('/login', { username: f1, password: 'Pass1234' }); ok(!r.ok && r.code === 'bad_login', 'deleted after reject ' + JSON.stringify(r));
r = await pub2('/register', { ref: mUser, username: f1, password: 'Pass1234' }); ok(r.ok, 'name reusable after reject');
// rate limit per IP: pub2 has done 2 registrations; third ok, fourth blocked
// 每個推薦人最多 10 個待審核：用不同 IP 灌到 10 個，第 11 個擋
for (let i = 0; i < 9; i++) { r = await client('5.6.' + i + '.' + Math.floor(Math.random() * 250))('/register', { ref: mUser, username: 'z' + rnd() + i, password: 'Pass1234' }); ok(r.ok, 'pending #' + (i + 2) + ' ' + JSON.stringify(r)); }
r = await client('5.6.99.' + Math.floor(Math.random() * 250))('/register', { ref: mUser, username: 'z' + rnd(), password: 'Pass1234' }); ok(!r.ok && /待審核的人太多/.test(r.message), 'pending cap 10 ' + JSON.stringify(r));
// 同 IP 一小時 10 個：換一個推薦人（代理）繼續用 pub2 註冊，pub2 已經 2 個，再 8 個 OK、第 11 個擋
for (let i = 0; i < 8; i++) { r = await pub2('/register', { ref: ag, username: 'y' + rnd() + i, password: 'Pass1234' }); ok(r.ok, 'ip reg #' + (i + 3) + ' ' + JSON.stringify(r)); }
r = await pub2('/register', { ref: ag, username: 'y' + rnd(), password: 'Pass1234' }); ok(!r.ok && r.code === 'too_many', 'ip limit ' + JSON.stringify(r));
// ref enumeration guard
const pub3 = client('5.5.7.' + Math.floor(Math.random() * 250));
for (let i = 0; i < 10; i++) await pub3('/register/ref?u=nope' + i);
r = await pub3('/register/ref?u=' + ag); ok(!r.ok && r.code === 'too_many', 'ref guard');
// op log
r = await agc('/op-log'); ok(r.items.some((x) => x.action === 'approve_account') && r.items.some((x) => x.action === 'register'), 'op log entries');
// frozen agent cannot refer
r = await gec('/account/' + agId + '/status', { status: 'frozen' }); ok(r.ok, 'freeze ag');
const pub4 = client('5.5.8.' + Math.floor(Math.random() * 250));
r = await pub4('/register/ref?u=' + ag); ok(!r.ok, 'frozen agent cannot refer');
console.log(`pass ${pass} fail ${fail}`);
