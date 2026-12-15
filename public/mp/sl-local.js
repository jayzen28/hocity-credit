// 射龍門 單機試玩（官網 dopeslot.net 用，Jay 12/15：官網多人遊戲先只跟系統玩家玩，前端自己跑，不連牌桌伺服器、不扣真錢）。
// 規則跟牌桌伺服器同一份（sl-rules.js 是 room/src/games/shelongmen.js 的複本，改規則兩邊要一起改）。
// 這裡模擬一張桌子，產生跟伺服器一樣格式的畫面資料，交給 sl.js 畫。
import { SL, SIDES, shuffled, postKind, pairSides, lossMult, betRange, judge, aiDecide, settleSide, POST_ONLY } from './sl-rules.js';

const r2 = (x) => Math.round(x * 100) / 100;
const rnd = () => { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] / 2 ** 32; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const AI_CH = 'abcdefghjkmnpqrstuvwxyz23456789';
const aiName = () => { const p = (n) => Array.from({ length: n }, () => AI_CH[Math.floor(rnd() * AI_CH.length)]).join(''); return p(2) + '***' + p(1); };
let seq = 0;

export function createLocalTable(ante, buyin, onState, onNote) {
  const st = { ante, seats: [{ sid: 'me', name: '我', chips: buyin, me: true }], phase: 'wait', phaseEnd: Date.now() + 2500, round: 0, h: null, last: null, aiMax: ri(3, 4), aiPlan: null };
  let timer = null;
  const anteC = Math.round(ante * 100);
  const seat = (sid) => st.seats.find((x) => x.sid === sid);
  const addAi = () => st.seats.push({ sid: 'ai' + ++seq, name: aiName(), chips: r2(ante * 20), ai: true });
  function view() {
    const h = st.h;
    let hand = null;
    if (h) {
      const c = h.cur;
      let my = null;
      if (c && st.phase === 'turn' && c.sid === 'me') { const r = betRange(h.pot, anteC, Math.round(seat('me').chips * 100), c.kind); my = { min: r.min / 100, max: r.max / 100, mult: lossMult(c.kind), rake: SL.rakePct }; }
      const sb = (o) => o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v / 100])) : null, sr = c && c.sideRes && c.sideRes.me;
      const side = h.parts.me ? { next: sb(h.sideNext.me), cur: sb(c && c.side && c.side.me), open: true,
        res: sr && st.phase !== 'side' ? { stake: sr.stake / 100, pay: sr.pay / 100, items: sr.items.map((x) => ({ ...x, amt: x.amt / 100, pay: x.pay / 100 })) } : null } : null;
      hand = { pot: h.pot / 100, lap: h.lap, maxLaps: SL.maxLaps, order: h.order, my, side, sides: SIDES, sideUnit: st.ante, sideMax: SL.sideMax,
        next: st.phase === 'side' && c ? { sid: c.sid, deadline: st.phaseEnd } : null,
        cur: c && c.posts && st.phase !== 'side' ? { sid: c.sid, posts: c.posts, kind: c.kind, sides: c.kind === 'pair' ? pairSides(c.posts[0]) : null, deadline: st.phase === 'turn' || st.phase === 'squeeze' ? st.phaseEnd : 0, act: c.act,
          third: st.phase === 'reveal' || (st.phase === 'squeeze' && c.act && c.act.bet) ? c.third : null, peel: null, res: st.phase === 'reveal' ? c.res : null, delta: st.phase === 'reveal' && c.delta != null ? c.delta / 100 : null } : null,
        nets: Object.fromEntries(h.order.map((k) => { const p = h.parts[k]; return [k, (p.out - p.rake - p.inn) / 100]; })) };
    }
    return { t: 'state', now: Date.now(), game: 'sl', ante: st.ante, phase: st.phase, phaseEnd: st.phaseEnd, round: st.round, rake: SL.rakePct,
      seats: st.seats.map((x) => ({ id: x.sid, name: x.name, chips: x.chips, away: false, me: !!x.me, leaving: false })), last: st.last, hand };
  }
  const emit = () => onState(view());
  function arm() { clearTimeout(timer); timer = setTimeout(step, Math.max(30, st.phaseEnd - Date.now())); }

  function churn() { // 系統玩家陸續進出（跟伺服器同一套節奏：至少 2 個，偶爾有人走、有人來）
    const ais = st.seats.filter((x) => x.ai);
    if (ais.length < 2) { addAi(); st.aiPlan = null; return; }
    if (!st.aiPlan) st.aiPlan = ais.length < st.aiMax ? { add: true, in: ri(1, 3) } : { add: false, in: ri(5, 12) };
    if (--st.aiPlan.in > 0) return;
    if (st.aiPlan.add && ais.length < st.aiMax) addAi();
    else if (!st.aiPlan.add && ais.length > 2) { const x = ais[Math.floor(rnd() * ais.length)]; st.seats = st.seats.filter((y) => y !== x); }
    const n = st.seats.filter((x) => x.ai).length;
    st.aiPlan = n < st.aiMax && rnd() < 0.6 ? { add: true, in: ri(1, 3) } : n > 2 ? { add: false, in: ri(5, 12) } : { add: true, in: ri(1, 3) };
  }
  function startHand() {
    for (const x of st.seats) if (x.ai && x.chips < ante * 3) x.chips = r2(ante * 20);
    const parts = st.seats.filter((x) => Math.round(x.chips * 100) >= anteC);
    if (!parts.some((x) => x.me)) { onNote('籌碼不足，請重新選桌'); st.phase = 'broke'; return; }
    st.round += 1;
    const k = st.round % parts.length, order = [...parts.slice(k), ...parts.slice(0, k)].map((x) => x.sid);
    for (const x of parts) x.chips = r2(x.chips - ante);
    st.h = { order, pot: anteC * parts.length, lap: 1, idx: -1, cur: null, sideNext: {}, parts: Object.fromEntries(order.map((s) => [s, { inn: anteC, out: 0, rake: 0, sIn: 0, sOut: 0 }])) };
    nextTurn();
  }
  function nextTurn() {
    const h = st.h, now = Date.now();
    h.idx += 1; if (h.idx >= h.order.length) { h.idx = 0; h.lap += 1; }
    if (h.lap > SL.maxLaps) return endHand();
    h.cur = { sid: h.order[h.idx], posts: null }; st.phase = 'side'; st.phaseEnd = now + SL.sideMs; // 先押旁注，再發門柱
  }
  function dealTurn() {
    const h = st.h, now = Date.now();
    const sid = h.cur.sid, x = seat(sid), deck = shuffled(rnd), posts = [deck[0], deck[1]], kind = postKind(posts[0], posts[1]);
    h.cur = { sid, posts, third: deck[2], kind, act: null, res: null, delta: null, side: h.sideNext, sideRes: null, sideDone: 0 }; h.sideNext = {}; settleSides(1);
    const r = betRange(h.pot, anteC, Math.round(x.chips * 100), kind);
    if (kind === 'adj' || r.max < r.min || r.max <= 0) { h.cur.act = { pass: true, auto: kind === 'adj' ? 'adj' : 'poor' }; settleSides(2); st.phase = 'reveal'; st.phaseEnd = now + SL.dealMs + SL.passMs + (kind === 'adj' ? 600 : 0); return; }
    st.phase = 'turn'; st.phaseEnd = now + SL.dealMs + (x.ai ? SL.aiMs + Math.floor(rnd() * 1200) : SL.turnMs);
  }
  function apply(x, d) {
    const h = st.h, c = h.cur, part = h.parts[c.sid], now = Date.now();
    if (d.pass) { c.act = { pass: true, timeout: !!d.timeout }; settleSides(2); st.phase = 'reveal'; st.phaseEnd = now + SL.passMs; return null; }
    const { min, max } = betRange(h.pot, anteC, Math.round(x.chips * 100), c.kind), amt = Math.round(Number(d.amt) * 100);
    if (!(amt >= min && amt <= max)) return '押注金額不對';
    const side = c.kind === 'pair' ? d.side : null;
    if (c.kind === 'pair' && !pairSides(c.posts[0]).includes(side)) return '請選猜大或猜小';
    const j = judge(c.posts, c.third, side);
    c.act = { bet: amt / 100, side }; c.pend = { amt, j };
    st.phase = 'squeeze'; st.phaseEnd = now + (x.ai ? SL.aiSqueezeMs + Math.floor(rnd() * 600) : SL.squeezeMs);
    return null;
  }
  function commit() { // 第三張翻開：算錢
    const h = st.h, c = h.cur, x = seat(c.sid), part = h.parts[c.sid], { amt, j } = c.pend;
    let delta;
    if (j.res === 'win') { const rake = x.ai ? 0 : Math.round(amt * SL.rakePct / 100); h.pot -= amt; part.out += amt; part.rake += rake; delta = amt - rake; }
    else { const loss = amt * j.mult; h.pot += loss; part.inn += loss; delta = -loss; }
    x.chips = r2(x.chips + delta / 100);
    c.res = j.res; c.delta = delta; c.pend = null; settleSides(2);
    st.phase = 'reveal'; st.phaseEnd = Date.now() + SL.revealMs;
  }
  function settleSides(stage) { // 旁注：1＝門柱翻開（門柱對子、柱和大小），2＝第三張翻開（牌型）
    const h = st.h, c = h.cur; if ((c.sideDone || 0) >= stage) return; c.sideDone = stage; c.sideRes = c.sideRes || {};
    for (const [sid, bets] of Object.entries(c.side || {})) { const r = settleSide(bets, c.posts, c.third, stage === 1 ? POST_ONLY : ['hand']); if (!r.stake) continue;
      const o = c.sideRes[sid] || (c.sideRes[sid] = { stake: 0, pay: 0, items: [] }); o.stake += r.stake; o.pay += r.pay; o.items.push(...r.items); h.parts[sid].sIn += r.stake; h.parts[sid].sOut += r.pay; seat(sid).chips = r2(seat(sid).chips + r.pay / 100); }
  }
  function endHand() {
    const h = st.h, refund = h.pot;
    for (const [sid, bets] of Object.entries(h.sideNext)) { const back = Object.values(bets).reduce((a, b) => a + b, 0); if (back && seat(sid)) seat(sid).chips = r2(seat(sid).chips + back / 100); }
    if (refund > 0) { const n = h.order.length, each = Math.floor(refund / n), rem = refund - each * n; h.order.forEach((s, i) => { const sh = each + (i < rem ? 1 : 0); h.parts[s].out += sh; seat(s).chips = r2(seat(s).chips + sh / 100); }); }
    st.last = { round: st.round, sl: true, refund: refund / 100, laps: Math.min(h.lap, SL.maxLaps), nets: h.order.map((s) => { const p = h.parts[s]; return { id: s, net: r2((p.out + p.sOut - p.rake - p.inn - p.sIn) / 100), side: r2((p.sOut - p.sIn) / 100) }; }) };
    st.h = null; st.phase = 'show'; st.phaseEnd = Date.now() + SL.showMs;
  }
  function step() {
    const now = Date.now();
    if (now < st.phaseEnd - 5) return arm();
    if (st.phase === 'wait') { churn(); st.phase = 'bet'; st.phaseEnd = now + SL.betMs; }
    else if (st.phase === 'bet') startHand();
    else if (st.phase === 'turn') { const c = st.h.cur, x = seat(c.sid); if (x.ai) { const d = aiDecide(c.posts, st.h.pot, anteC, Math.round(x.chips * 100), SL.rakePct); if (apply(x, d.pass ? d : { ...d, amt: d.amt / 100 })) apply(x, { pass: true }); } else apply(x, { pass: true, timeout: true }); }
    else if (st.phase === 'side') dealTurn();
    else if (st.phase === 'squeeze') commit();
    else if (st.phase === 'reveal') { if (st.h.pot <= 0) endHand(); else nextTurn(); }
    else if (st.phase === 'show') { churn(); st.phase = 'bet'; st.phaseEnd = now + SL.betMs; }
    if (st.phase === 'broke') { emit(); return; }
    emit(); arm();
  }
  emit(); arm();
  return {
    send(m) {
      if (m.t === 'leave') { clearTimeout(timer); return { left: seat('me').chips }; } // 試玩：隨時可以走，桌上的籌碼直接帶回
      if ((m.t === 'shoot' || m.t === 'pass') && st.phase === 'turn' && st.h && st.h.cur.sid === 'me' && !st.h.cur.act) {
        const err = apply(seat('me'), m.t === 'pass' ? { pass: true } : { amt: m.amt, side: m.side });
        if (err) onNote(err); emit(); arm();
      }
      if (m.t === 'flip' && st.phase === 'squeeze' && st.h && st.h.cur.sid === 'me') { commit(); emit(); arm(); }
      if (m.t === 'side') {
        const h = st.h, me = seat('me'), unit = anteC;
        if (!h || !h.parts.me) { onNote('這一局開始後才能押旁注'); return; }
        const mine = (h.sideNext.me = h.sideNext.me || {});
        if (m.n === 'clear') { me.chips = r2(me.chips + Object.values(mine).reduce((a, b) => a + b, 0) / 100); h.sideNext.me = {}; }
        else if (SIDES.some((x) => x.id === m.k)) {
          if ((mine[m.k] || 0) + unit > unit * SL.sideMax) onNote(`每種旁注每手最多 ${SL.sideMax} 份`);
          else if (Math.round(me.chips * 100) < unit) onNote('籌碼不夠');
          else { mine[m.k] = (mine[m.k] || 0) + unit; me.chips = r2(me.chips - unit / 100); }
        }
        emit(); return;
      }
      if (m.t === 'emo') return { emo: m.k };
    },
    chips: () => seat('me').chips,
    inHand: () => !!st.h,
    stop() { clearTimeout(timer); },
  };
}
