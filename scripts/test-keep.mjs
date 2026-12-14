// 注單保留 3 個月＋各層可查天數的測試（只能對本機跑：會直接改本機 D1 的時間來模擬「很久以前的注單」）
// 會員、好友看 14 天；股東、總代、代理看 45 天；大股東看 3 個月；超過 3 個月（94 天）的注單刪除。
import { execFileSync } from 'node:child_process';
const BASE = process.env.BASE || 'http://localhost:8788'; const out = []; let bad = 0; const ok = (c, n, x) => { if (!c) bad++; out.push((c ? '✓ ' : '✗ ') + n + (c ? '' : ' ' + JSON.stringify(x ?? ''))); };
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('只能對本機跑'); process.exit(2); }
function sql(q) {
  const f = execFileSync('bash', ['-c', 'ls .wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite | grep -v metadata | head -1']).toString().trim();
  return JSON.parse(execFileSync('python3', ['-c', 'import sqlite3,sys,json\nc=sqlite3.connect(sys.argv[1],timeout=10)\nr=c.execute(sys.argv[2]).fetchall()\nc.commit()\nprint(json.dumps(r))', f, q]).toString());
}
function client() { let cookie = ''; return async (path, body) => { const r = await fetch(BASE + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return r.json(); }; }
async function loginAs(u, p, np) { const c = client(); const r = await c('/login', { username: u, password: p }); if (r.must_change_pw && np) await c('/me/password', { old_password: p, new_password: np }); return c; }
const rates = (v) => ({ slot: v, scratch: v, casino: v, race: v, mini: v });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400, nowS = () => Math.floor(Date.now() / 1000);
const dstr = (n) => new Date(Date.now() + 8 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
const sfx = Date.now().toString(36).slice(-4);
let boss = await loginAs('jay', 'Boss12345', 'Boss12345x'); if (!(await boss('/me')).ok) boss = await loginAs('jay', 'Boss12345x');
let code, r;
for (let i = 0; i < 30; i++) { code = 'k' + Math.random().toString(36).slice(2, 3).replace(/[^a-z0-9]/, 'z'); r = await boss('/account', { username: code + 'sh' + sfx, password: 'Pass1234', share_pct: 80, rates: rates(2), credit: 30000, unit_value: 1, code, currency: 'TWD', ip_lock: false }); if (r.ok) break; }
const shId = r.id;
const sh = await loginAs(code + 'sh' + sfx, 'Pass1234', 'Pass12345');
await sh('/account', { username: code + 'ge' + sfx, password: 'Pass1234', share_pct: 60, rates: rates(1.8), credit: 20000 });
const ge = await loginAs(code + 'ge' + sfx, 'Pass1234', 'Pass12345');
await ge('/account', { username: code + 'ag' + sfx, password: 'Pass1234', share_pct: 30, rates: rates(1.5), credit: 8000 });
const ag = await loginAs(code + 'ag' + sfx, 'Pass1234', 'Pass12345');
r = await ag('/account', { username: code + 'me' + sfx, password: 'Pass1234', rates: rates(1), credit: 3000 });
ok(r.ok, '開好 股東→總代→代理→會員', r);
const me = await loginAs(code + 'me' + sfx, 'Pass1234', 'Pass12345');
ok((await me('/me')).view_days === 14 && (await ag('/me')).view_days === 45 && (await ge('/me')).view_days === 45 && (await sh('/me')).view_days === 45 && (await boss('/me')).view_days === 92, '可查天數：會員 14、代理／總代／股東 45、大股東 92');

// 會員下 6 注，每注隔 1 秒多（時間各不相同），再把時間改成 100、60、40、20、14 天前（差 1 分鐘滿 14 天）與現在
const ages = [100 * DAY, 60 * DAY, 40 * DAY, 20 * DAY, 14 * DAY - 60, 0];
const bets = [];
for (let i = 0; i < ages.length; i++) { const s = await me('/game/demo-slot/spin', { stake: 10 }); if (!s.ok) { ok(false, '下注', s); break; } await wait(1100); }
const rows = sql(`SELECT b.id, b.bet_no, b.created_at FROM bets b JOIN accounts a ON a.id = b.account_id WHERE a.username = '${code}me${sfx}' ORDER BY b.id`);
ok(rows.length === 6 && new Set(rows.map((x) => x[2])).size === 6, '會員下了 6 注，時間都不同', rows);
// 本機測試庫裡更早的注單（其他測試留下的）一律當成 101 天前，這樣「最舊的在最前面」才成立
sql(`UPDATE bets SET created_at = ${nowS() - 101 * DAY}, settled_at = ${nowS() - 101 * DAY} WHERE id < ${rows[0][0]} AND created_at > ${nowS() - 101 * DAY}`);
// 額度紀錄也一樣：比這 6 注更早的紀錄當成 101 天前
sql(`UPDATE credit_log SET created_at = ${nowS() - 101 * DAY} WHERE id < (SELECT MIN(l.id) FROM credit_log l JOIN accounts a ON a.id = l.account_id WHERE a.username = '${code}me${sfx}' AND l.type IN ('bet','win')) AND created_at > ${nowS() - 101 * DAY}`);
const grant = sql(`SELECT l.id FROM credit_log l JOIN accounts a ON a.id = l.account_id WHERE a.username = '${code}me${sfx}' AND l.type NOT IN ('bet','win') ORDER BY l.id LIMIT 1`)[0][0];
for (let i = 0; i < 6; i++) {
  const [id, no, t] = rows[i]; const nt = t - ages[i];
  sql(`UPDATE credit_log SET created_at = ${nt} WHERE created_at = ${t} AND type IN ('bet','win') AND account_id = (SELECT account_id FROM bets WHERE id = ${id})`);
  sql(`UPDATE bets SET created_at = ${nt}, settled_at = ${nt} WHERE id = ${id}`);
  bets.push({ id, no, age: ages[i] });
}
sql(`UPDATE credit_log SET created_at = ${nowS() - 100 * DAY} WHERE id = ${grant}`); // 上線給額度的紀錄也改成 100 天前：這種不該被刪
const [b100, b60, b40, b20, b14, b0] = bets;
const same = (x, y) => { const f = (o) => { const c = { ...o }; delete c.archived; return JSON.stringify(c); }; return f(x) === f(y); };
const ids = (d) => (d.items || []).map((x) => x.id).sort((a, b) => a - b).join(',');

// ---- 會員：14 天 ----
r = await me(`/bets?from=${dstr(70)}&to=${dstr(0)}`);
ok(r.ok && ids(r) === [b14.id, b0.id].join(',') && r.from === dstr(14) && r.min_date === dstr(14) && r.view_days === 14 && r.summary.n === 2, '會員查 70 天：只看得到 14 天內的 2 筆，起日自動變成 14 天前', { ids: ids(r), from: r.from, n: r.summary && r.summary.n, m: r.message });
r = await me(`/bets?from=${dstr(40)}&to=${dstr(40)}`);
ok(!r.ok && r.code === 'too_old' && /14 天/.test(r.message), '會員查 40 天前那一天：擋下，說只能查 14 天內', r);
r = await me(`/bets?no=${b20.no}`); const r2 = await me(`/bets?no=${b14.no}`);
ok(r.ok && r.items.length === 0 && r2.items.length === 1, '會員用注單號找：20 天前的找不到、14 天內的找得到', [r.items && r.items.length, r2.items && r2.items.length]);
r = await me('/bet/' + b20.id); const r3 = await me('/bet/' + b14.id);
ok(!r.ok && r3.ok && r3.bet.result, '會員開注單明細：20 天前的打不開、14 天內的可以', [r.message, r3.ok]);
r = await me(`/bets?mine=1&from=${dstr(13)}&to=${dstr(0)}`);
ok(r.ok && r.items.length >= 1, '遊戲裡的注單面板「近 14 天」查得到', r.message);

// ---- 代理、總代、股東：45 天 ----
for (const [nm, c] of [['代理', ag], ['總代', ge], ['股東', sh]]) {
  r = await c(`/bets?from=${dstr(90)}&to=${dstr(0)}&user=${code}me${sfx}`);
  const rp = await c(`/report?from=${dstr(90)}&to=${dstr(0)}`);
  const d1 = await c('/bet/' + b60.id), d2 = await c('/bet/' + b40.id), n1 = await c(`/bets?no=${b60.no}`), n2 = await c(`/bets?no=${b40.no}`);
  ok(r.ok && ids(r) === [b40.id, b20.id, b14.id, b0.id].join(',') && r.from === dstr(45) && r.view_days === 45, nm + '查 90 天的注單：只看得到 45 天內的 4 筆', { ids: ids(r), from: r.from, m: r.message });
  ok(rp.ok && rp.total.n === 4 && rp.total.stake === 40 && rp.from === dstr(45) && rp.min_date === dstr(45), nm + '的下線報表：只算 45 天內的 4 筆', { t: rp.total, from: rp.from, m: rp.message });
  ok(!d1.ok && d2.ok && n1.items.length === 0 && n2.items.length === 1, nm + '：60 天前的明細與注單號查不到、40 天前的查得到', [d1.message, d2.ok, n1.items.length, n2.items.length]);
  const e = await c(`/report?from=${dstr(60)}&to=${dstr(50)}`);
  ok(!e.ok && e.code === 'too_old' && /45 天/.test(e.message), nm + '查 50～60 天前的報表：擋下', e);
}

// ---- 大股東：3 個月 ----
r = await boss(`/bets?account=${shId}&from=${dstr(92)}&to=${dstr(0)}`);
ok(r.ok && ids(r) === [b60.id, b40.id, b20.id, b14.id, b0.id].join(',') && r.view_days === 92, '大股東一次查滿 3 個月（92 天前到今天）：看得到 5 筆（100 天前那筆不在）', { ids: ids(r), m: r.message });
r = await boss(`/report?parent=${shId}&from=${dstr(120)}&to=${dstr(0)}`);
ok(r.ok && r.total.n === 5 && r.from === dstr(92), '大股東報表查 120 天：起日變成 92 天前，5 筆', { t: r.total, from: r.from, m: r.message });
r = await boss('/bet/' + b100.id);
ok(!r.ok, '大股東：100 天前的注單明細查不到', r.ok);

// ---- 超過 3 個月的刪除 ----
ok((await ag('/archive/run', {})).code === 'forbidden', '清理只有大股東能手動執行');
const before60 = (await boss('/bet/' + b60.id)).bet;
let run, purged = 0, moved = 0, files = 0, logs = 0;
for (let i = 0; i < 200; i++) { run = await boss('/archive/run', {}); if (!run.ok) break; purged += run.purged; moved += run.moved; files += run.purged_files; logs += run.purged_logs; if (!run.more) break; }
ok(run.ok && purged >= 1 && moved >= 2, '跑清理：超過 3 個月的注單刪掉了、30 天以上的盤面搬去封存', { run, purged, moved });
const left = sql(`SELECT id FROM bets WHERE id <= ${b0.id} ORDER BY id`).map((x) => x[0]);
ok(left.join(',') === [b60.id, b40.id, b20.id, b14.id, b0.id].join(','), '主庫只剩 3 個月內的 5 筆（100 天前那筆和更舊的都刪了）', left);
const cl = sql(`SELECT type, COUNT(*) FROM credit_log WHERE created_at < ${nowS() - 94 * DAY} GROUP BY type`);
ok(logs >= 1 && cl.length >= 1 && cl.every((x) => x[0] !== 'bet' && x[0] !== 'win') && sql(`SELECT COUNT(*) FROM credit_log WHERE id = ${grant}`)[0][0] === 1, '額度紀錄：超過 3 個月的下注／派彩明細刪了，上線給額度的紀錄還在', { cl, logs });
const after60 = (await boss('/bet/' + b60.id)).bet;
ok(after60 && after60.archived && after60.result && same(after60, before60), '60 天前的注單還在，盤面從封存拿得回來，內容一樣', after60);
r = await boss(`/report?parent=${shId}&from=${dstr(92)}&to=${dstr(0)}`);
ok(r.ok && r.total.n === 5 && r.total.stake === 50, '清理後報表數字不變（3 個月內的 5 筆）', r.total);
const balMe = (await me('/me')).account.balance, lastBal = sql(`SELECT bal_after FROM bets WHERE id = ${b0.id}`)[0][0];
ok(balMe === lastBal, '玩家額度不受清理影響', [balMe, lastBal]);
// 再把 60、40 天前的也改成 100 天前：整個封存檔的注單都過期了，封存檔要一起刪
sql(`UPDATE bets SET created_at = ${nowS() - 100 * DAY} WHERE id IN (${b60.id}, ${b40.id})`);
run = await boss('/archive/run', {});
ok(run.ok && run.purged === 2 && run.purged_files >= 1, '同一個封存檔裡的注單都過期：注單刪掉、封存檔也刪掉', run);
run = await boss('/archive/run', {});
ok(run.ok && run.purged === 0 && run.moved === 0 && !run.more, '再跑一次：沒有東西要清', run);
r = await me(`/bets?from=${dstr(14)}&to=${dstr(0)}`);
ok(r.ok && ids(r) === [b14.id, b0.id].join(','), '會員 14 天內的注單照常看得到', ids(r));
console.log(out.join('\n')); console.log(bad ? `失敗 ${bad}` : 'ALL PASS'); process.exit(bad ? 1 : 0);
