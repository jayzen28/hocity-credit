// 21 點（Blackjack 21點、Free Bet 21點、西班牙 21點）：伺服器發牌、記住這一局打到哪裡，玩家每個動作（要牌、停牌、加倍、分牌、投降、保險）都送上來。
// 規則在 lib/engines/bj_engine.js（跟官網同一份）。每一局用一副剛洗好的牌靴（不沿用上一局剩下的牌，算牌沒有用）。
// 這裡的函式都是同步的：一進來先切到這一局的玩法與水位，中間不會被別的請求插進來。
import * as E from './engines/bj_engine.js';

export const bjBad = (m) => Object.assign(new Error(m), { bj: true });
const r2 = (x) => Math.round(x * 100) / 100;
export const BJ_VARIANT = { blackjack: 'classic', 'free-bet-blackjack': 'freebet', 'spanish-21': 'spanish' };
const DECK_N = 96; // 一局最多用到的張數（4 手牌＋荷官，遠遠用不完）

function use(st, rand) { E.setVariant(st.v); E.HOUSE.k = st.k || 0; E.HOUSE.rand = rand || Math.random; }
const shoeOf = (st) => ({ cards: st.deck, pos: st.pos });
const plain = (st) => E.draw(shoeOf(st)); // 發牌、分牌後補第二張：照牌靴順序
function take(st, fn) { const sh = shoeOf(st); const c = fn(sh); st.pos = sh.pos; if (st.pos > st.deck.length - 2) throw new Error('bj deck exhausted'); return c; }
const draw = (st) => take(st, (sh) => E.draw(sh));
const hit = (st, cards, side) => take(st, (sh) => E.drawHit(sh, cards, side));

// 玩法在這條線上的設定（給遊戲畫面用）
export function bjRules(v) { E.setVariant(v); return { variant: v, sides: !!E.V.sides, surrender: !!E.V.surrender, free: !!E.V.free, pp_pay: E.PP_PAY, t3_pay: E.T3_PAY, bj_pay: E.CFG.BJ_PAY, max_hands: E.CFG.MAX_HANDS }; }
// 把返還率（例 94）換成補牌偏向的程度 k；k＝0 就是完全照牌靴順序發
export function bjK(v, pct) { E.setVariant(v); if (!(pct > 0) || pct >= E.V.tiers[0][0]) { E.HOUSE.k = 0; return 0; } const k = E.setRTP(pct); E.HOUSE.k = 0; return k; }

// 開一局：扣 main＋pp＋t3，發玩家兩張、荷官一明一暗
export function bjDeal(v, k, bet, rand, id, t) {
  const st = { open: 1, v, k, id, t, u: t, n: 0, deck: null, pos: 0, dealer: [], hands: [], cur: 0, main: bet.main, pp: bet.pp || 0, t3: bet.t3 || 0, side: {}, ins: 0, insDone: false, phase: 'play', held: r2(bet.main + (bet.pp || 0) + (bet.t3 || 0)), log: [] };
  use(st, rand);
  if ((st.pp || st.t3) && !E.V.sides) throw bjBad('這個玩法沒有邊注');
  st.deck = E.newShoe(rand).cards.slice(0, DECK_N);
  const h = E.newHand(st.main); st.hands = [h];
  h.cards.push(draw(st)); st.dealer.push(draw(st)); h.cards.push(draw(st)); st.dealer.push(draw(st));
  if (st.pp) { const kind = E.perfectPairs(h.cards); st.side.pp = { kind, w: kind ? r2(st.pp * (1 + E.PP_PAY[kind])) : 0 }; }
  if (st.t3) { const kind = E.twentyOnePlus3([h.cards[0], h.cards[1], st.dealer[0]]); st.side.t3 = { kind, w: kind ? r2(st.t3 * (1 + E.T3_PAY[kind])) : 0 }; }
  if (st.dealer[0].r === 0) st.phase = 'ins'; // 明牌是 A：先問保險
  else peek(st);
  return st;
}
// 荷官看暗牌（明牌是 A 或 10 點牌）：是 Blackjack 就直接結束，不是才輪到玩家
function peek(st) {
  const up = st.dealer[0];
  if ((up.r === 0 || E.cardVal(up) === 10) && E.isBJ(st.dealer)) return finish(st);
  st.phase = 'play'; st.cur = 0; advance(st);
}
// 往下走到「需要玩家決定」的那一手；都不用決定了就結束
function advance(st) {
  for (;;) {
    if (st.cur >= st.hands.length) return finish(st);
    const h = st.hands[st.cur];
    if (h.cards.length === 1) h.cards.push(draw(st)); // 分牌後補第二張
    if (!h.stood && !h.surrendered && E.options(h, st.hands.length).hit) return;
    st.cur++;
  }
}
function finish(st) {
  const d = st.dealer;
  // 荷官不是 Blackjack 就一律補到停牌（就算玩家都爆了也照補：畫面上同桌還有其他人，注單上的牌也跟畫面一樣）
  if (!E.isBJ(d)) while (E.dealerMustHit(d)) d.push(hit(st, d, 'dealer'));
  st.res = st.hands.map((h) => { const R = E.result(h, d); return { code: R.code, w: r2(R.w), ...(R.bonus ? { bonus: R.bonus } : {}), ...(R.p22 ? { p22: true } : {}) }; });
  st.insWin = st.ins ? (E.isBJ(d) ? r2(st.ins * 3) : 0) : 0;
  st.stake = r2(st.hands.reduce((a, h) => a + h.bet, 0) + st.pp + st.t3 + st.ins);
  st.win = r2(st.res.reduce((a, x) => a + x.w, 0) + st.insWin + ((st.side.pp || {}).w || 0) + ((st.side.t3 || {}).w || 0));
  st.phase = 'done'; st.open = 0;
}
// 現在這一手能做什麼
export function bjOptions(st) { if (st.phase !== 'play') return null; use(st); return E.options(st.hands[st.cur], st.hands.length); }
// 玩家的一個動作。回這個動作要再扣多少（加倍、分牌、保險）。balance＝目前可用額度（不夠就不能加倍／分牌／保險）
export function bjAct(st, m, yes, rand, t) {
  use(st, rand);
  let cost = 0;
  if (st.phase === 'ins') {
    if (m !== 'I') throw bjBad('請先決定要不要買保險');
    if (yes) { st.ins = r2(st.main / 2); cost = st.ins; }
    st.insDone = true; st.log.push(yes ? 'I1' : 'I0'); st.n++; st.u = t; st.held = r2(st.held + cost);
    peek(st);
    return cost;
  }
  if (st.phase !== 'play') throw bjBad('這一局已經結束');
  const h = st.hands[st.cur], o = E.options(h, st.hands.length);
  if (m === 'H' && o.hit) { h.cards.push(hit(st, h.cards, 'player')); }
  else if (m === 'S' && o.stand) { h.stood = true; }
  else if (m === 'R' && o.surrender) { h.surrendered = true; }
  else if (m === 'D' && o.double) {
    const u = h.bet + h.free;
    if (o.freeDouble) { h.free = r2(h.free + u); h.fd = 1; } else { cost = u; h.bet = r2(h.bet + u); }
    h.doubled = true; h.cards.push(hit(st, h.cards, 'player')); h.stood = true;
  } else if (m === 'P' && o.split) {
    const aces = h.cards[0].r === 0, u = h.bet + h.free, fr = !!o.freeSplit;
    const n2 = E.newHand(fr ? 0 : u, { free: fr ? u : 0, fromSplit: true, splitAces: aces, ...(fr ? { fs: 1 } : {}) });
    n2.cards.push(h.cards.pop()); h.fromSplit = true; h.splitAces = aces; if (!fr) cost = u;
    st.hands.splice(st.cur + 1, 0, n2);
    h.cards.push(draw(st));
    if (aces) { h.done = true; n2.done = true; } // 分 A：每手只補一張
  } else throw bjBad('現在不能這樣做');
  st.log.push(m); st.n++; st.u = t; st.held = r2(st.held + cost);
  advance(st);
  return cost;
}
// 太久沒回來：剩下的手一律停牌（保險當作不買），把這一局結束
export function bjAuto(st, rand, t) {
  use(st, rand);
  if (st.phase === 'ins') { st.insDone = true; st.log.push('I0'); peek(st); }
  let guard = 0;
  while (st.phase === 'play' && guard++ < 20) { st.hands[st.cur].stood = true; st.log.push('S'); advance(st); }
  st.auto = 1; st.u = t; st.n++;
}
// 給遊戲畫面看的內容：暗牌與牌靴在結束前不會出去
export function bjPublic(st) {
  const done = st.phase === 'done';
  const hands = st.hands.map((h) => ({ cards: h.cards, bet: h.bet, free: h.free, doubled: !!h.doubled, fromSplit: !!h.fromSplit, splitAces: !!h.splitAces, done: !!h.done, stood: !!h.stood, surrendered: !!h.surrendered }));
  return { id: st.id, n: st.n, phase: st.phase, cur: st.cur, hands, up: st.dealer[0], main: st.main, pp: st.pp, t3: st.t3, side: st.side, ins: st.ins, opt: done ? null : bjOptions(st), held: st.held,
    ...(done ? { dealer: st.dealer, res: st.res, ins_win: st.insWin, stake: st.stake, win: st.win, ...(st.auto ? { auto: 1 } : {}) } : {}) };
}
// 寫進注單的完整結果
export function bjResult(st) { return { v: st.v, main: st.main, pp: st.pp, t3: st.t3, ins: st.ins, ins_win: st.insWin, side: st.side, dealer: st.dealer, hands: st.hands.map((h, i) => ({ cards: h.cards, bet: h.bet, free: h.free, doubled: !!h.doubled, split: !!h.fromSplit, surrendered: !!h.surrendered, ...(h.fd ? { fd: 1 } : {}), ...(h.fs ? { fs: 1 } : {}), ...st.res[i] })), log: st.log, ...(st.auto ? { auto: 1 } : {}) }; }
export { E as BJ_E };
