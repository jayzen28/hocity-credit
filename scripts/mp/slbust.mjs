// 射龍門：額度上桌、輸光、中途離桌、沒人射得起（Jay 12/16 兩人桌卡住的情境）。
// 執行：先開 pages dev（8788）與 room/ 的 wrangler dev（8787，加 --var MP_FAST:1 --var MP_AI:0），再 node scripts/mp/slbust.mjs
import { setup, login } from './setup.mjs';
const BASE = 'http://localhost:8788';
let pass = 0, failN = 0; const ok = (c, n, x) => { if (c) { pass++; console.log('✓', n); } else { failN++; console.log('✗', n, x !== undefined ? JSON.stringify(x) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { ge, code, sfx, boss } = await setup();
const ANTE = 50;

async function mkUser(tag, credit) {
  const r = await ge('/account', { username: code + tag + sfx, password: 'Pass1234', share_pct: 20, rates: { slot: 0.5, scratch: 0.5, casino: 0.5, race: 0.5, mini: 0.5, multi: 0.5 }, credit });
  if (!r.ok) throw new Error(tag + JSON.stringify(r));
  return { id: r.id, api: await login(code + tag + sfx, 'Pass1234', 'Pass1234x') };
}
async function bot(u, name, strat, tier = 0) {
  const la = await u.api('/game/launch', { game_id: 'mp-shelongmen' });
  const q = new URL(la.url, BASE).searchParams;
  const info = await (await fetch(q.get('op_url').replace(/^https?:\/\/[^/]+/, BASE) + '/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: q.get('sessionID') }) })).json();
  if (!info.ok) throw new Error(name + ' ticket ' + JSON.stringify(info));
  const b = { name, S: null, left: null, notes: [], strat, info, chipsSeen: [] };
  const ws = new WebSocket(info.ws.replace(/\/$/, '') + '/ws?ticket=' + encodeURIComponent(info.ticket) + '&tier=' + tier);
  b.ws = ws; b.send = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
  ws.onopen = () => b.send({ t: 'hello' });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') {
      b.S = m; const me = m.seats.find((x) => x.me); if (me) b.chipsSeen.push(me.chips);
      if (b.carry0 == null) b.carry0 = m.carry || 0; b.carryNow = m.carry || 0;
      const h = m.hand;
      if (h && h.my && m.phase === 'turn' && h.cur && h.cur.sid === (me || {}).id && b.acted !== h.cur.posts.join()) {
        b.acted = h.cur.posts.join();
        const d = b.strat(h, me);
        if (d) setTimeout(() => b.send(d.pass ? { t: 'shoot', pass: true, ...{ t: 'pass' } } : { t: 'shoot', amt: d.amt, side: h.cur.sides ? h.cur.sides[0] : undefined }), 50);
      }
      if (m.phase === 'squeeze' && h && h.cur && h.cur.sid === (me || {}).id) b.send({ t: 'flip' });
    } else if (m.t === 'left') b.left = m;
    else if (m.t === 'note' || m.t === 'err') b.notes.push(m.msg);
  };
  await new Promise((r, j) => { ws.onerror = j; setTimeout(r, 1500); });
  return b;
}
const carryD = (...bs) => Math.max(...bs.map((b) => b.carryNow || 0)) - (bs[0].carry0 || 0); // 這一桌滾存底池的變化
const mine = (b) => b.S && b.S.seats.find((x) => x.me);
const until = async (fn, ms, step = 200) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(step); } return false; };
const bal = async (u) => (await u.api('/me')).account.balance;
const maxBet = (h) => ({ amt: h.my.max });
const minBet = (h) => ({ amt: h.my.min });
const passAll = () => ({ pass: true });
const rakeOf = async () => { const d = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); const r = await boss(`/mp-report?from=${d}&to=${d}`); return r.days.filter((x) => x.game_id === 'mp-shelongmen').reduce((t, x) => t + x.rake, 0); };

const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null; const run = (n) => !ONLY || ONLY.includes(String(n));
// ── 0. 坐下：額度整筆上桌、底注 50、至少 3 倍底注
if (run(0)) {
  const P = await mkUser('p0', 100);
  const t = await P.api('/game/launch', { game_id: 'mp-shelongmen' }); const q = new URL(t.url, BASE).searchParams;
  const info = await (await fetch(q.get('op_url').replace(/^https?:\/\/[^/]+/, BASE) + '/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: q.get('sessionID') }) })).json();
  ok(JSON.stringify(info.tiers) === '[50,100,500,2000,5000]', '五種底注 50/100/500/2000/5000', info.tiers);
  const b = await bot(P, 'p0', passAll);
  await sleep(1500);
  ok(b.notes.concat(b.left ? [b.left.msg] : []).some((x) => /至少要 150/.test(x)), '額度 100 坐不下底注 50 的桌（至少 3 倍＝150）', b.notes);
  b.ws.close();
}

// ── 1. 兩人桌：C 輸光 → 中途離桌；D 繼續搶池；不會卡住
if (run(1)) {
  const rake0 = await rakeOf();
  const C = await mkUser('c1', 160), D = await mkUser('d1', 1000);
  const bc = await bot(C, 'C', maxBet), bd = await bot(D, 'D', passAll);
  await until(() => mine(bc) && mine(bd), 5000);
  ok(Math.abs(bc.chipsSeen[0] - 160) < 1e-6 && (await bal(C)) === 0, '額度整筆上桌（160 → 桌上 160、額度 0）', { chips: bc.chipsSeen[0], bal: await bal(C) });
  ok(Math.abs(bd.chipsSeen[0] - 1000) < 1e-6, 'D 也整筆上桌 1000', bd.chipsSeen[0]);
  // C 一直押最大，等到他射不起
  const broke = await until(() => { const me = mine(bc), h = bc.S && bc.S.hand; return bc.left || (me && h && Math.floor(me.chips * 100 / 2) < Math.min(ANTE * 100, Math.round(h.pot * 100))); }, 240000);
  ok(broke, 'C 輸到射不起', { chips: mine(bc) && mine(bc).chips });
  if (!bc.left) {
    const t0 = Date.now(); bc.send({ t: 'leave' });
    await until(() => bc.left, 30000);
    ok(!!bc.left, '一局中途按離桌，這一手翻完就離開', bc.notes.slice(-3));
    ok(bc.left && Date.now() - t0 < 20000, '離開不用等整局結束（快速模式 20 秒內）', Date.now() - t0);
    const inHand = bd.S && bd.S.hand; ok(!bd.S || inHand || ['show', 'settling', 'wait', 'bet'].includes(bd.S.phase), 'D 那邊照常進行');
  } else ok(true, 'C 在局與局之間因額度不足自動離桌（也算正常）');
  await sleep(1500);
  const cb = await bal(C); ok(Math.abs(cb - (bc.left ? bc.left.returned : 0)) < 0.01, 'C 剩下的籌碼退回額度', { cb, ret: bc.left && bc.left.returned });
  // D 改成押最小，把這一局打完（剩他一個人也要能結束：射光或沒人射得起）
  bd.strat = minBet;
  const ended = await until(() => bd.S && !bd.S.hand && ['show', 'wait', 'bet', 'settling'].includes(bd.S.phase), 240000);
  ok(ended, '剩 D 一個人也能把這一局打完，底池沒卡住', bd.S && { phase: bd.S.phase, pot: bd.S.hand && bd.S.hand.pot });
  bd.send({ t: 'leave' }); await until(() => bd.left, 20000);
  ok(!!bd.left, 'D 離桌');
  await sleep(1500);
  const rake = (await rakeOf()) - rake0, tot = (await bal(C)) + (await bal(D));
  const cd = carryD(bc, bd); ok(Math.abs(tot + rake + cd - 1160) < 0.05, '兩人額度＋抽水＋留在桌上的底池＝原本 1160（錢沒有不見、沒有多出來）', { tot, rake, cd });
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const bets = await C.api(`/bets?from=${today}&to=${today}&game=mp-shelongmen`);
  ok(bets.summary && bets.summary.n >= 1 && Math.abs((await bal(C)) - (160 + bets.summary.payout - bets.summary.stake)) < 0.01, 'C 的注單加總對得上額度', bets.summary);
}

// ── 2. 兩人都輸到射不起：這一局結束、底池照比例退回，不會繞 50 圈
if (run(2)) {
  const rake0 = await rakeOf();
  const E = await mkUser('e2', 400), F = await mkUser('f2', 400);
  const be = await bot(E, 'E', maxBet, 1), bf = await bot(F, 'F', maxBet, 1); // 底注 100 的桌（各情境用不同桌，免得滾存底池互相影響）
  await until(() => mine(be) && mine(bf), 5000); const r0 = be.S ? be.S.round : 0;
  const done = await until(() => (be.left && bf.left) || (be.S && be.S.round > r0 && be.S.last && be.S.last.round > r0 && be.S.last.carry > 0) || (be.S && be.S.hand == null && be.S.round > r0 && !mine(be)), 300000);
  ok(done, '兩人都射不起時這一局會結束（底池退回或兩人都因額度不足離桌）', { e: mine(be), f: mine(bf), last: be.S && be.S.last });
  const lap = Math.max(0, ...[be.S, bf.S].map((S) => (S && S.hand ? S.hand.lap : 0)));
  ok(lap < 50, '沒有空繞到 50 圈', lap);
  for (const b of [be, bf]) if (!b.left) { b.send({ t: 'leave' }); await until(() => b.left, 20000); }
  await sleep(1500);
  const rake = (await rakeOf()) - rake0, tot = (await bal(E)) + (await bal(F));
  const cd = carryD(be, bf); ok(Math.abs(tot + rake + cd - 800) < 0.05, '兩人額度＋抽水＋留在桌上的底池＝原本 800', { tot, rake, cd });
  ok(cd >= 0, '沒人射得起時底池留在桌上（不退）', cd);
}

// ── 3. 坐著的時候上線補額度：下一次輪到他自動帶上桌
if (run(3)) {
  const G = await mkUser('g3', 1600), H = await mkUser('h3', 3000);
  const bg = await bot(G, 'G', minBet, 2), bh = await bot(H, 'H', passAll, 2);
  await until(() => mine(bg) && bg.S.hand, 10000);
  bg.strat = passAll; await sleep(300); const before = mine(bg).chips; // 補額度後不再押，免得輸掉看不出有補上
  const r = await ge(`/account/${G.id}/credit`, { amount: 2000, memo: '測試補額度' });
  ok(r.ok, '上線給 G 2000', r);
  const got = await until(() => mine(bg) && mine(bg).chips > before + 1500, 120000);
  ok(got, '新額度自動帶上桌（不用離桌重進）', { seen: bg.chipsSeen.slice(-5), n: bg.chipsSeen.length, phase: bg.S && bg.S.phase });
  ok((await bal(G)) === 0, 'G 的額度都在桌上（額度 0）', await bal(G));
  for (const b of [bg, bh]) { b.send({ t: 'leave' }); await until(() => b.left, 30000); }
  await sleep(1500);
  ok((await bal(G)) > 1500, 'G 離桌後籌碼全部退回', await bal(G));
}
// ── 4. 兩人一開局就先後離桌（一局中途）：錢不能不見
if (run(4)) {
  const rake0 = await rakeOf();
  const I = await mkUser('i4', 6500), J = await mkUser('j4', 6500);
  const bi = await bot(I, 'I', passAll, 3), bj = await bot(J, 'J', passAll, 3);
  await until(() => bi.S && bi.S.hand, 15000);
  bi.send({ t: 'leave' }); await until(() => bi.left, 30000);
  await sleep(800); bj.send({ t: 'leave' }); await until(() => bj.left, 30000);
  ok(bi.left && bj.left, '兩人都離開了', [bi.notes, bj.notes, bj.S && { phase: bj.S.phase, end: bj.S.phaseEnd - bj.S.now, seats: bj.S.seats, hand: bj.S.hand && { order: bj.S.hand.order, pot: bj.S.hand.pot, lap: bj.S.hand.lap, cur: bj.S.hand.cur, next: bj.S.hand.next } }]);
  await sleep(2000);
  const rake = (await rakeOf()) - rake0, tot = (await bal(I)) + (await bal(J));
  const cd = carryD(bi, bj); ok(Math.abs(tot + rake + cd - 13000) < 0.05, '先後中途離桌：兩人額度＋抽水＋留在桌上的底池＝原本 13000', { tot, rake, cd });
  ok(cd >= 4000 - 1e-6, '兩人的底注留在桌上滾到下一局', cd);
}
// ── 5. 留在桌上的底池：下一批人坐下會滾進他們的底池
if (run(5)) {
  const K = await mkUser('k5', 6500), L = await mkUser('l5', 6500);
  const bk = await bot(K, 'K', passAll, 3), bl = await bot(L, 'L', passAll, 3);
  await until(() => bk.S && bk.S.hand, 15000);
  const c0 = bk.carry0 || 0;
  ok(c0 > 0 && bk.S.hand.pot >= c0 + 4000 - 1e-6, '新的一局底池＝上一局留下的＋兩份底注', { c0, pot: bk.S.hand.pot });
  for (const b of [bk, bl]) { b.send({ t: 'leave' }); await until(() => b.left, 30000); }
}
console.log(`pass ${pass} fail ${failN}`);
process.exit(failN ? 1 : 0);
