// 射龍門改版（Jay 12/16）：選桌 8 桌、中途上桌（1/4、1/2、3/4 上限）、排隊直接上桌、5 次沒操作請下桌、剩一人系統玩家中途進來、每 10 圈先結帳。
// 執行：先開 pages dev（8788）與 room/ 的 wrangler dev（8787，加 --var MP_FAST:1 --var MP_AI:1，並清掉 room/.wrangler/state），再 node scripts/mp/slv2.mjs
import { execSync } from 'node:child_process';
import { setup, login } from './setup.mjs';
const BASE = 'http://localhost:8788';
let pass = 0, failN = 0; const ok = (c, n, x) => { if (c) { pass++; console.log('✓', n); } else { failN++; console.log('✗', n, x !== undefined ? JSON.stringify(x).slice(0, 600) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, step = 150) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(step); } return false; };
const { ge, code, sfx } = await setup();
async function mkUser(tag, credit) {
  const r = await ge('/account', { username: code + tag + sfx, password: 'Pass1234', share_pct: 20, rates: { slot: 0.5, scratch: 0.5, casino: 0.5, race: 0.5, mini: 0.5, multi: 0.5 }, credit });
  if (!r.ok) throw new Error(tag + JSON.stringify(r));
  return { id: r.id, api: await login(code + tag + sfx, 'Pass1234', 'Pass1234x') };
}
async function ticketOf(u) {
  const la = await u.api('/game/launch', { game_id: 'mp-shelongmen' });
  const q = new URL(la.url, BASE).searchParams;
  return (await fetch(q.get('op_url').replace(/^https?:\/\/[^/]+/, BASE) + '/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: q.get('sessionID') }) })).json();
}
async function tables(u, tier) { const info = await ticketOf(u); return (await fetch(info.ws.replace(/^ws/, 'http').replace(/\/$/, '') + '/tables?ticket=' + encodeURIComponent(info.ticket) + '&tier=' + tier)).json(); }
// strat(h, me, b) → { amt } | { pass:true } | null（null＝不動作，讓時間到）
async function bot(u, name, strat, tier, table) {
  const info = await ticketOf(u);
  const b = { name, S: null, left: null, notes: [], strat, maxSeen: [], lateSeen: [] };
  const ws = new WebSocket(info.ws.replace(/\/$/, '') + '/ws?ticket=' + encodeURIComponent(info.ticket) + '&tier=' + tier + (table ? '&table=' + table : ''));
  b.ws = ws; b.send = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
  ws.onopen = () => b.send({ t: 'hello' });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') {
      b.S = m; const me = m.seats.find((x) => x.me), h = m.hand;
      if (h && h.my && m.phase === 'turn' && h.cur && h.cur.sid === (me || {}).id) {
        const key = m.round + ':' + h.lap + ':' + h.cur.posts.join();
        if (b.acted !== key) {
          b.acted = key; b.maxSeen.push({ max: h.my.max, pot: h.pot, late: h.my.late, kind: h.cur.kind });
          const d = b.strat(h, me, b);
          if (d) setTimeout(() => b.send(d.pass ? { t: 'pass' } : { t: 'shoot', amt: d.amt, side: h.cur.sides ? h.cur.sides[0] : undefined }), 30);
        }
      }
      if (m.phase === 'squeeze' && h && h.cur && h.cur.sid === (me || {}).id) b.send({ t: 'flip' });
    } else if (m.t === 'left') b.left = m;
    else if (m.t === 'note' || m.t === 'err') b.notes.push(m.msg);
  };
  await new Promise((r, j) => { ws.onerror = j; setTimeout(r, 1200); });
  return b;
}
const mine = (b) => b.S && b.S.seats.find((x) => x.me);
const minBet = (h) => ({ amt: h.my.min });
const passAll = () => ({ pass: true });
const idle = () => null;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null; const run = (n) => !ONLY || ONLY.includes(String(n));
const leaveAll = async (...bs) => { for (const b of bs) if (!b.left) { b.send({ t: 'leave' }); await until(() => b.left, 30000); } };

// ── 1. 選桌：每個底注 8 桌
if (run(1)) {
  const U = await mkUser('v1', 5000);
  const d = await tables(U, 0);
  ok(d.ok && d.tables.length >= 8 && d.tables.slice(0, 8).every((t, i) => t.no === i + 1 && t.max === 5), '每個底注有 8 桌可選', d);
}

// ── 2. 中途上桌：A、B 打到一半，C 選同一桌直接加入；C 前 3 次輪到最多 1/4、1/2、3/4 底池
if (run(2)) {
  const A = await mkUser('a2', 3000), B = await mkUser('b2', 3000), C = await mkUser('c2', 3000);
  const ba = await bot(A, 'A', minBet, 0, 2), bb = await bot(B, 'B', minBet, 0, 2);
  await until(() => ba.S && ba.S.hand && ba.S.hand.lap >= 2, 60000);
  const pot0 = ba.S.hand.pot;
  const bc = await bot(C, 'C', minBet, 0, 2);
  await until(() => mine(bc), 5000);
  ok(bc.S && bc.S.hand && bc.S.hand.order.includes(mine(bc).id), 'C 中途上桌，馬上加入這個底池（排在順序裡）', bc.S && bc.S.hand && bc.S.hand.order);
  const tl = await tables(A, 0); const t2 = tl.tables.find((t) => t.no === 2);
  ok(t2 && t2.humans === 3 && t2.pot > 0, '選桌畫面看得到第 2 桌 3 人、底池', t2);
  await until(() => bc.maxSeen.length >= 4, 90000);
  const ms = bc.maxSeen;
  const capOk = ms.slice(0, 3).every((x, i) => x.late === [0.25, 0.5, 0.75][i] && x.max <= Math.max(50, Math.floor(x.pot * [0.25, 0.5, 0.75][i] * 100) / 100) + 1e-6) && ms[3] && !ms[3].late;
  ok(capOk, 'C 第 1／2／3 次輪到最多押 1/4、1/2、3/4 底池，第 4 次起不限', ms.slice(0, 4));
  ok(pot0 > 0, '（參考）C 上桌前底池', pot0);
  await leaveAll(ba, bb, bc);
}

// ── 3. 排隊：第 3 桌坐滿 5 人，第 6 人排隊；有人離桌就直接上桌
if (run(3)) {
  const us = []; for (let i = 0; i < 6; i++) us.push(await mkUser('q' + i, 2000));
  const bs = []; for (let i = 0; i < 5; i++) bs.push(await bot(us[i], 'Q' + i, passAll, 0, 3));
  await until(() => bs.every((b) => mine(b)), 8000);
  const q = await bot(us[5], 'Q5', passAll, 0, 3);
  await until(() => q.S, 5000);
  ok(q.S && !mine(q) && q.S.myQueue === 1, '第 6 人排隊（第 1 位），可以先看這一桌', q.S && { myQueue: q.S.myQueue, seats: q.S.seats.length });
  const tl = await tables(us[0], 0); const t3 = tl.tables.find((t) => t.no === 3);
  ok(t3 && t3.humans === 5 && t3.queue === 1, '選桌畫面：第 3 桌 5 人、排隊 1', t3);
  bs[0].send({ t: 'leave' });
  ok(await until(() => mine(q), 30000), '有人離桌，排隊的人直接上桌', q.notes);
  ok(q.notes.some((x) => /輪到您了/.test(x)), '上桌時有提示', q.notes);
  await leaveAll(...bs.slice(1), q);
}

// ── 4. 5 次沒操作請下桌
if (run(4)) {
  const A = await mkUser('i4', 2000), B = await mkUser('j4', 2000);
  const ba = await bot(A, 'I', idle, 0, 4), bb = await bot(B, 'J', passAll, 0, 4);
  ok(await until(() => ba.left, 120000), '連續沒操作的人被請下桌', ba.notes);
  ok(ba.left && /連續 5 次未操作/.test(ba.left.msg), '顯示「連續 5 次未操作，已請您離桌」', ba.left);
  ok(ba.notes.some((x) => /若連續 5 次未操作，將請您離桌/.test(x)), '第 4 次沒操作時先提醒「若連續 5 次未操作，將請您離桌」', ba.notes);
  await leaveAll(bb);
}

// ── 5. 剩一人：系統玩家中途進來陪打（不用等底池打完）
if (run(5)) {
  const A = await mkUser('s5', 3000), B = await mkUser('t5', 3000);
  const ba = await bot(A, 'S', passAll, 0, 5), bb = await bot(B, 'T', passAll, 0, 5);
  await until(() => ba.S && ba.S.hand && ba.S.hand.lap >= 2, 60000);
  const round = ba.S.round;
  bb.send({ t: 'leave' }); await until(() => bb.left, 20000);
  ok(await until(() => ba.S && ba.S.round === round && ba.S.hand && ba.S.seats.length >= 2 && ba.S.hand.order.length >= 2, 60000), '同一個底池裡系統玩家就進來陪打', ba.S && { round: ba.S.round, seats: ba.S.seats.length });
  ok(await until(() => ba.S && ba.S.seats.length >= 3, 90000), '之後陸續再進來（2～3 個）', ba.S && ba.S.seats.length);
  await leaveAll(ba);
}

// ── 6. 每 10 圈先結一次帳（大家都不射，底池一直沒清空）
if (run(6)) {
  const A = await mkUser('k6', 2000), B = await mkUser('l6', 2000);
  const ba = await bot(A, 'K', passAll, 1, 6), bb = await bot(B, 'L', passAll, 1, 6);
  ok(await until(() => ba.S && ba.S.hand && ba.S.hand.lap >= 12, 240000), '繞超過 10 圈', ba.S && ba.S.hand && ba.S.hand.lap);
  await leaveAll(ba, bb);
}

// ── 全部：每筆結算錢對得上（放進去－拿回來＝抽水＋系統玩家輸贏＋留在池裡的變化）
{
  await sleep(2000);
  const q = (sql) => JSON.parse(execSync(`npx wrangler d1 execute hocity-credit --local --json --command "${sql}"`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
  const rounds = q("SELECT substr(b.round_id,1,length(b.round_id)-length(b.account_id)-1) r, SUM(b.stake-b.payout) loss, SUM(b.house) house, SUM(COALESCE(json_extract(b.detail,'$.rake'),0)+COALESCE(json_extract(b.detail,'$.side.house'),0)) rs, MAX(json_extract(b.result,'$.carry_in')) ci, MAX(json_extract(b.result,'$.carry_out')) co, MAX(json_extract(b.result,'$.checkpoint')) cp FROM bets b WHERE b.game_id='mp-shelongmen' GROUP BY r");
  const aiNet = Object.fromEntries(q("SELECT round_id, SUM(net) n FROM mp_ai_log WHERE game_id='mp-shelongmen' GROUP BY round_id").map((x) => [x.round_id, x.n]));
  const byBase = {}; for (const x of rounds) { const k = x.r.replace(/L[0-9a-f]+$/, ''); const o = byBase[k] || (byBase[k] = { r: k, loss: 0, house: 0, rs: 0, ci: 0, co: 0, cp: 0 }); o.loss += x.loss; o.house += x.house; o.rs += x.rs; o.ci = Math.max(o.ci, x.ci || 0); o.co = Math.max(o.co, x.co || 0); o.cp = o.cp || x.cp; }
  const all = Object.values(byBase), bad = all.filter((x) => Math.abs(x.loss - x.rs - (aiNet[x.r] || 0) - x.co + x.ci) > 0.05);
  ok(all.length > 0 && !bad.length, `每筆結算：真人輸的＝抽水＋系統玩家輸贏＋池子增減（${all.length} 筆）`, bad.slice(0, 3));
  if (run(6)) ok(all.some((x) => x.cp), '有「每 10 圈先結」的注單', all.length);
}
console.log(`pass ${pass} fail ${failN}`);
process.exit(0);
