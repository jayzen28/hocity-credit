// 退水自動發放測試（只對本機，.dev.vars 要有 RC_TEST=1；會直接改本機 D1 的時間）
import { execFileSync } from 'node:child_process';
const BASE = process.env.BASE || 'http://localhost:8788'; const out = []; let bad = 0; const ok = (c, n, x) => { if (!c) bad++; out.push((c ? '✓ ' : '✗ ') + n + (c ? '' : ' ' + JSON.stringify(x ?? '').slice(0, 700))); };
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('只能對本機跑'); process.exit(2); }
function sql(q) { const f = execFileSync('bash', ['-c', 'ls .wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite | grep -v metadata | head -1']).toString().trim(); return JSON.parse(execFileSync('python3', ['-c', 'import sqlite3,sys,json\nc=sqlite3.connect(sys.argv[1],timeout=10)\nr=c.execute(sys.argv[2]).fetchall()\nc.commit()\nprint(json.dumps(r))', f, q]).toString()); }
function client() { let cookie = ''; return async (path, body) => { const r = await fetch(BASE + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return r.json(); }; }
async function loginAs(u, p, np) { const c = client(); const r = await c('/login', { username: u, password: p }); if (r.must_change_pw && np) await c('/me/password', { old_password: p, new_password: np }); return c; }
const rates = (v) => ({ slot: v, scratch: v, casino: v, race: v, mini: v });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TZ = 8 * 3600, DAY = 86400, nowS = () => Math.floor(Date.now() / 1000);
const tday = (sec) => new Date((sec + TZ) * 1000).toISOString().slice(0, 10);
const dstart = (d) => Date.parse(d + 'T00:00:00Z') / 1000 - TZ;
const today = tday(nowS()), dN = (n) => tday(dstart(today) - n * DAY + 3600);
const at = (d, h, m = 0) => dstart(d) + h * 3600 + m * 60; // 某天台北幾點
const r2 = (x) => Math.round(x * 100) / 100;
const sfx = Date.now().toString(36).slice(-4);
let boss = await loginAs('jay', 'Boss12345', 'Boss12345x'); if (!(await boss('/me')).ok) boss = await loginAs('jay', 'Boss12345x');
let code, r;
for (let i = 0; i < 40; i++) { code = 'w' + Math.random().toString(36).slice(2, 3).replace(/[^a-z0-9]/, 'z'); r = await boss('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(1), credit: 30000, unit_value: 1, code, currency: 'TWD', ip_lock: false }); if (r.ok) break; }
const SH = r.id;
const sh = await loginAs(code + 'sh' + sfx, 'Pass1234', 'Pass12345');
const gr = await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(0.8), credit: 20000 });
const ge = await loginAs(code + 'ge' + sfx, 'Pass1234', 'Pass12345');
const ar = await ge('/account', { username: code + 'ag' + sfx, password: 'Pass1234', share_pct: 30, rates: rates(0.5), credit: 8000 });
const ag = await loginAs(code + 'ag' + sfx, 'Pass1234', 'Pass12345');
const mr = await ag('/account', { username: code + 'me' + sfx, password: 'Pass1234', rates: rates(0.3), credit: 3000 });
const me = await loginAs(code + 'me' + sfx, 'Pass1234', 'Pass12345');
ok(ar.ok && mr.ok, '開好 股東(1%)→總代(0.8%)→代理(0.5%)→會員(0.3%)', [ar, mr]);
const AG = ar.id, ME = mr.id, GE = gr.id;
// 下注：代理 2 注、會員 5 注（測試老虎機、每注 100），再把時間改到不同天
const spin = async (c, n, stake) => { for (let i = 0; i < n; i++) { const s = await c('/game/demo-slot/spin', { stake }); if (!s.ok) throw new Error(JSON.stringify(s)); } };
await spin(ag, 2, 100); await spin(me, 5, 100);
const bets = sql(`SELECT id, account_id FROM bets WHERE account_id IN (${AG}, ${ME}) ORDER BY id`);
ok(bets.length === 7, '下了 7 注', bets.length);
const meB = bets.filter((b) => b[1] === ME).map((b) => b[0]), agB = bets.filter((b) => b[1] === AG).map((b) => b[0]);
const setT = (id, t) => sql(`UPDATE bets SET created_at = ${t}, settled_at = ${t} WHERE id = ${id}`);
setT(agB[0], at(dN(3), 10)); setT(agB[1], at(dN(3), 23, 59));     // 代理：3 天前 2 注
setT(meB[0], at(dN(3), 0, 1)); setT(meB[1], at(dN(2), 15));         // 會員：3 天前 1 注、前天 1 注
setT(meB[2], at(dN(1), 0)); setT(meB[3], at(dN(1), 23, 59));        // 會員：昨天 2 注
// meB[4] 留在今天
// 下注之後才把會員退水改成 0.1%：發放要照下注當時的 0.3%
await ag(`/account/${ME}/settings`, { rates: rates(0.1) });
// 本機庫裡其他測試的舊注單很多：從 4 天前開始算
sql(`INSERT INTO kv (k, v) VALUES ('rebate_upto', '${dN(4)}') ON CONFLICT(k) DO UPDATE SET v = excluded.v`);
sql(`INSERT INTO kv (k, v) VALUES ('rebate_lock', '0') ON CONFLICT(k) DO UPDATE SET v = excluded.v`);
const bal = (id) => sql(`SELECT balance FROM accounts WHERE id = ${id}`)[0][0];
const b0 = { ag: bal(AG), me: bal(ME), ge: bal(GE), sh: bal(SH) };

// 1) 今天 11:59：只能發到前天
ok((await ag('/rebate/run', { now: at(today, 11, 59) })).code === 'forbidden', '只有大股東能手動發');
let run = await boss('/rebate/run', { now: at(today, 11, 59) });
ok(run.ok && run.due === dN(2) && run.days.map((d) => d.day).join(',') === [dN(3), dN(2)].join(','), '中午 12 點前：發 3 天前和前天，昨天還不發', run);
let b1 = { ag: bal(AG), me: bal(ME), ge: bal(GE), sh: bal(SH) };
// 代理自己 200×0.5%＝1，加會員 200×(0.5−0.3)%＝0.4；會員 200×0.3%＝0.6（照下注當時的 %，不是後來改的 0.1%）
// 總代 (0.8−0.5)%×(代理 200＋會員 200)＝1.2；股東不拿，反而要出全部 1.4＋0.6＋1.2＝3.2（＝總代的 0.8%×400）
const dd = (k) => r2(b1[k] - b0[k]);
ok(dd('ag') === 1.4 && dd('me') === 0.6 && dd('ge') === 1.2 && dd('sh') === -3.2, '下注的人拿自己的 %，總代以下各層拿退水差，股東出錢', { ag: dd('ag'), me: dd('me'), ge: dd('ge'), sh: dd('sh') });
ok(r2(dd('ag') + dd('me') + dd('ge') + dd('sh')) === 0, '整條線加起來＝0（大股東不出、系統不加點）');
const shLog = sql(`SELECT amount, memo FROM credit_log WHERE account_id = ${SH} AND type = 'rebate_out' ORDER BY id`);
ok(shLog.length === 2 && r2(shLog[0][0] + shLog[1][0]) === -3.2 && shLog[0][1].includes('發退水給線下'), '股東額度紀錄有「發退水」扣款', shLog);
const pay = sql(`SELECT day, account_id, stake, amount FROM rebate_pay WHERE account_id IN (${SH}, ${GE}, ${AG}, ${ME}) ORDER BY day, account_id`);
const want = [[dN(3), GE, 300, 0.9], [dN(3), AG, 300, 1.2], [dN(3), ME, 100, 0.3], [dN(2), GE, 100, 0.3], [dN(2), AG, 100, 0.2], [dN(2), ME, 100, 0.3]].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
ok(JSON.stringify(pay) === JSON.stringify(want), '每人每天一筆發放紀錄', pay);
const agMemo = sql(`SELECT memo FROM credit_log WHERE account_id = ${AG} AND type = 'rebate' ORDER BY id LIMIT 1`)[0][0];
ok(agMemo.includes('自己下注 200') && agMemo.includes('下線下注 100'), '代理的備註分自己下注、下線下注', agMemo);

// 2) 再跑一次：沒有東西要發
run = await boss('/rebate/run', { now: at(today, 11, 59) });
ok(run.ok && run.days.length === 0 && bal(AG) === b1.ag && bal(ME) === b1.me, '同一時間再跑：不會重發', run);

// 3) 12:01：發昨天。股東只剩 0.1 點：照樣全發，扣到 0，欠 1.5（會員 0.6＋代理 0.4＋總代 0.6）
sql(`UPDATE accounts SET balance = 0.1 WHERE id = ${SH}`);
run = await boss('/rebate/run', { now: at(today, 12, 1) });
const b2 = { ag: bal(AG), me: bal(ME) };
const debt = () => sql(`SELECT balance, rebate_debt FROM accounts WHERE id = ${SH}`)[0];
ok(JSON.stringify(debt()) === '[0,1.5]', '股東點數不夠：扣到 0、記欠 1.5', debt());
ok(sql(`SELECT memo FROM credit_log WHERE account_id = ${SH} AND type = 'rebate_out' ORDER BY id DESC LIMIT 1`)[0][0].includes('欠 1.50'), '股東額度紀錄寫欠多少');
ok(run.ok && run.days.length === 1 && run.days[0].day === dN(1) && r2(b2.me - b1.me) === 0.6 && r2(b2.ag - b1.ag) === 0.4, '中午 12 點後：發昨天（會員昨天 2 注 → 會員 0.6、代理 0.4），今天的不發', { run, d: b2.me - b1.me, a: b2.ag - b1.ag });

// 4) 有人把 rebate_upto 往回撥（或兩台同時發）：主鍵擋住，不會重發
sql(`UPDATE kv SET v = '${dN(4)}' WHERE k = 'rebate_upto'`);
const [p1, p2] = await Promise.all([boss('/rebate/run', { now: at(today, 12, 1) }), boss('/rebate/run', { now: at(today, 12, 1) })]);
ok(p1.ok && p2.ok && bal(AG) === b2.ag && bal(ME) === b2.me, '進度被撥回去、兩個同時跑：額度都不變（不會重發）', [p1, p2]);
// 4b) 股東有點數了：下次發退水先補扣欠的
sql(`UPDATE accounts SET balance = 10 WHERE id = ${SH}`);
sql(`UPDATE kv SET v = '${dN(2)}' WHERE k = 'rebate_upto'`);
const [q1, q2] = await Promise.all([boss('/rebate/run', { now: at(today, 12, 1) }), boss('/rebate/run', { now: at(today, 12, 1) })]);
ok(q1.ok && q2.ok && JSON.stringify(debt()) === '[8.5,0]', '補扣欠的 1.5（兩個同時跑也只扣一次）', debt());

// 5) 額度紀錄：玩家看得到「退水」轉入
const cl = await me('/credit-log?dir=in');
const rb = (cl.items || []).filter((x) => x.type === 'rebate');
ok(rb.length === 3 && rb.every((x) => x.amount > 0 && x.memo.includes('退水')) && rb.some((x) => x.memo.startsWith(dN(1))), '會員額度紀錄（轉入）有 3 筆退水，備註寫哪一天', rb.map((x) => [x.amount, x.memo]));
const days = await boss('/rebate/days');
ok(days.ok && days.upto === dN(1) && days.items.some((x) => x.day === dN(3)), '大股東查得到每天發了多少', { upto: days.upto });

// 6) 沒有人按：中午 12 點後有請求進來就自動發（真的時間）
const realDue = tday(nowS() - DAY - 12 * 3600);
sql(`DELETE FROM rebate_pay WHERE account_id = ${ME} AND day = '${dN(1)}'`); // 假裝昨天還沒發（自動那次要補上）
sql(`UPDATE kv SET v = '${tday(dstart(realDue) - DAY + 3600)}' WHERE k = 'rebate_upto'`);
const b3 = bal(ME);
await wait(61000); await me('/me'); await wait(3000);
const auto = sql(`SELECT v FROM kv WHERE k = 'rebate_upto'`)[0][0];
const again = sql(`SELECT COUNT(*) FROM rebate_pay WHERE account_id = ${ME} AND day = '${dN(1)}'`)[0][0];
ok(auto === realDue && (realDue === dN(1) ? again === 1 && r2(bal(ME) - b3) === 0.6 : true), '有請求進來就自動發到該發的那一天', { auto, realDue, again, d: bal(ME) - b3 });
console.log(out.join('\n')); console.log(bad ? `失敗 ${bad}` : 'ALL PASS'); process.exit(bad ? 1 : 0);
