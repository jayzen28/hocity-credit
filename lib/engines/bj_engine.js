// 由 dopeslot/blackjack/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// Dope Blackjack 引擎：8 副牌、荷官 17 點（含軟 17）停牌、Blackjack 賠 3:2、
// 加倍（任意兩張，分牌後可加倍）、分牌（最多 4 手；分 A 各補一張）、保險 2:1、投降（輸一半）、邊注：完美對子、21+3
export const CFG = { DECKS: 8, CUT: .25, BJ_PAY: 1.5, MAX_HANDS: 4, MIN_BET: 10, MAX_BET: 5000, SIDE_MAX: 1000 };   // ★ 限紅為暫定
// 玩法：classic = Blackjack 21點；freebet = Free Bet Blackjack；spanish = Spanish 21
export const VARIANTS = {
  classic: { id: 'classic', decks: 8, surrender: true, sides: true, tiers: [[99.66, 0], [98.04, .05], [96.19, .1], [94.35, .15], [92.58, .2], [89.04, .3], [85.53, .4], [82.05, .5], [78.41, .6], [74.62, .7]] },
  freebet: { id: 'freebet', decks: 6, h17: true, push22: true, free: true, tiers: [[98.66, 0], [97.06, .05], [95.26, .1], [93.67, .15], [91.88, .2], [88.70, .3], [85.12, .4], [81.71, .5], [78.23, .6], [74.46, .7]] },
  spanish: { id: 'spanish', decks: 8, noTens: true, h17: true, p21wins: true, bonus: true, anyDouble: true, surrender: true, tiers: [[98.19, 0], [96.21, .05], [94.14, .1], [92.18, .15], [90.08, .2], [86.06, .3], [82.09, .4], [77.88, .5], [73.74, .6]] } };
export let V = VARIANTS.classic;
export function setVariant(id) { V = VARIANTS[id] || VARIANTS.classic; CFG.DECKS = V.decks; return V; }
export const SUITS = ['S', 'H', 'D', 'C'], RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const isRed = c => c.s === 'H' || c.s === 'D';
export const cardVal = c => c.r === 0 ? 11 : Math.min(10, c.r + 1);
// ★ 邊注賠率（暫定，採常見賭場賠率表；賠率為「1 賠 N」）
export const PP_PAY = { perfect: 25, colored: 12, mixed: 6 };
export const T3_PAY = { suitedTrips: 100, straightFlush: 40, trips: 30, straight: 10, flush: 5 };
export function newShoe(rand = Math.random) {
  const cards = []; for (let d = 0; d < CFG.DECKS; d++) for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) if (!(V.noTens && r === 9)) cards.push({ r, s: SUITS[s] });
  for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  return { cards, pos: 0, cut: Math.floor(cards.length * (1 - CFG.CUT)) };
}
export const needShuffle = shoe => shoe.pos >= shoe.cut;
export const draw = shoe => shoe.cards[shoe.pos++];
// ── 水位（返還率檔位）：補牌時以機率 k 在牌靴最上面兩張之間擇一，牌靴組成不變。k 固定，不隨輸贏變動。
export const HOUSE = { k: 0, rtp: 99.7, rand: Math.random };
const rankFor = (cards, c, side) => { const t = total([...cards, c]).t; return side === 'dealer' ? (t > 21 ? -1 : t >= 17 ? t : 0) : (t > 21 ? 100 : -t); };   // 數值越大對莊家越有利
export function drawHit(shoe, cards, side) {
  if (HOUSE.k > 0 && shoe.pos + 1 < shoe.cards.length && HOUSE.rand() < HOUSE.k) { const a = shoe.cards[shoe.pos], b = shoe.cards[shoe.pos + 1]; if (rankFor(cards, b, side) > rankFor(cards, a, side)) { shoe.cards[shoe.pos] = b; shoe.cards[shoe.pos + 1] = a; } }
  return shoe.cards[shoe.pos++]; }
export function setRTP(pct) { const T = V.tiers; let k = T[T.length - 1][1]; if (pct >= T[0][0]) k = 0; else for (let i = 1; i < T.length; i++) if (pct >= T[i][0]) { const [r0, k0] = T[i - 1], [r1, k1] = T[i]; k = k0 + (k1 - k0) * (r0 - pct) / (r0 - r1); break; }
  HOUSE.k = k; HOUSE.rtp = pct; return k; }
export function total(cards) { let t = 0, aces = 0; for (const c of cards) { t += cardVal(c); if (c.r === 0) aces++; } while (t > 21 && aces) { t -= 10; aces--; } return { t, soft: aces > 0 }; }
export const isBJ = cards => cards.length === 2 && total(cards).t === 21;
export const dealerMustHit = cards => { const v = total(cards); return v.t < 17 || (!!V.h17 && v.t === 17 && v.soft); };
// 一手牌：{cards, bet, doubled, fromSplit, splitAces, done, surrendered}
export const newHand = (bet, o = {}) => ({ cards: [], bet, free: 0, doubled: false, fromSplit: false, splitAces: false, done: false, surrendered: false, ...o });
export function options(hand, nHands, dealerPeeked = true) {
  const { t, soft } = total(hand.cards), two = hand.cards.length === 2;
  if (hand.done || t >= 21) return {};
  const split = two && nHands < CFG.MAX_HANDS && cardVal(hand.cards[0]) === cardVal(hand.cards[1]) && !hand.splitAces, double = V.anyDouble ? !hand.doubled : two;
  return { hit: true, stand: true, double, split, surrender: !!V.surrender && two && !hand.fromSplit && dealerPeeked,
    freeDouble: !!V.free && two && !soft && t >= 9 && t <= 11, freeSplit: !!V.free && split && cardVal(hand.cards[0]) !== 10 };
}
// Spanish 21 的 21 點加碼（加倍後無效）：回傳「1 賠 N」
const bonus21 = h => { if (!V.bonus || h.doubled) return 1; const c = h.cards, n = c.length; if (n >= 7) return 3; if (n === 6) return 2; if (n === 5) return 1.5;
  if (n === 3) { const r = c.map(x => x.r).sort((a, b) => a - b); if ((r[0] === 5 && r[1] === 6 && r[2] === 7) || (r[0] === 6 && r[2] === 6)) { const suited = c[0].s === c[1].s && c[1].s === c[2].s; return suited ? (c[0].s === 'S' ? 3 : 2) : 1.5; } } return 1; };
// 結算一手：w = 派彩（含玩家自付本金 bet；free 為莊家代墊的免費注，贏才計入）
export function result(hand, dealer) { const u = hand.bet + hand.free;
  if (hand.surrendered) return { code: 'surrender', w: hand.bet / 2 };
  const p = total(hand.cards).t, d = total(dealer).t, pbj = isBJ(hand.cards) && !hand.fromSplit, dbj = isBJ(dealer);
  if (p > 21) return { code: 'bust', w: 0 };
  if (pbj && (V.p21wins || !dbj)) return { code: 'bj', w: hand.bet + u * CFG.BJ_PAY };
  if (pbj) return { code: 'push', w: hand.bet };
  if (V.p21wins && p === 21) { const m = bonus21(hand); return { code: 'win', w: hand.bet + u * m, bonus: m > 1 ? m : 0 }; }
  if (dbj) return { code: 'lose', w: 0 };
  if (d === 22 && V.push22) return { code: 'push', w: hand.bet, p22: true };
  if (d > 21 || p > d) return { code: 'win', w: hand.bet + u }; if (p === d) return { code: 'push', w: hand.bet }; return { code: 'lose', w: 0 };
}
export const settle = (h, d) => result(h, d).w, outcome = (h, d) => result(h, d).code;
// 完美對子：玩家前兩張
export function perfectPairs(c) { if (c[0].r !== c[1].r) return null; if (c[0].s === c[1].s) return 'perfect'; return isRed(c[0]) === isRed(c[1]) ? 'colored' : 'mixed'; }
// 21+3：玩家前兩張 + 荷官明牌
export function twentyOnePlus3(c) {
  const rs = c.map(x => x.r).sort((a, b) => a - b), flush = c[0].s === c[1].s && c[1].s === c[2].s, trips = rs[0] === rs[1] && rs[1] === rs[2];
  const straight = !trips && rs[0] !== rs[1] && rs[1] !== rs[2] && ((rs[2] - rs[0] === 2) || (rs[0] === 0 && rs[1] === 11 && rs[2] === 12));
  if (trips && flush) return 'suitedTrips'; if (straight && flush) return 'straightFlush'; if (trips) return 'trips'; if (straight) return 'straight'; if (flush) return 'flush'; return null;
}
// 基本策略（模擬玩家與自動代打用）：回傳 'H' 'S' 'D' 'P' 'R'
export function basic(hand, up, opt) {
  const { t, soft } = total(hand.cards), u = cardVal(up), c0 = cardVal(hand.cards[0]);
  if (opt.freeSplit) return 'P'; if (opt.freeDouble) return 'D';
  if (V.anyDouble && hand.cards.length > 2 && opt.double && !soft && (t === 11 || (t === 10 && u <= 8))) return 'D';
  if (opt.surrender && !soft && ((t === 16 && u >= 9 && c0 !== 8) || (t === 15 && u === 10))) return 'R';
  if (opt.split) { const v = c0;
    if (v === 11 || v === 8) return 'P'; if (v === 9 && u !== 7 && u < 10) return 'P'; if (v === 7 && u <= 7) return 'P'; if (v === 6 && u <= 6) return 'P';
    if ((v === 2 || v === 3) && u <= 7) return 'P'; if (v === 4 && (u === 5 || u === 6)) return 'P'; }
  const D = alt => opt.double ? 'D' : alt;
  if (soft) { if (t >= 19) return t === 19 && u === 6 ? D('S') : 'S'; if (t === 18) return u <= 6 ? D('S') : u <= 8 ? 'S' : 'H';
    if (t === 17) return u >= 3 && u <= 6 ? D('H') : 'H'; if (t >= 15) return u >= 4 && u <= 6 ? D('H') : 'H'; return u >= 5 && u <= 6 ? D('H') : 'H'; }
  if (t >= 17) return 'S'; if (t >= 13) return u <= 6 ? 'S' : 'H'; if (t === 12) return u >= 4 && u <= 6 ? 'S' : 'H';
  if (t === 11) return u === 11 ? 'H' : D('H'); if (t === 10) return u <= 9 ? D('H') : 'H'; if (t === 9) return u >= 3 && u <= 6 ? D('H') : 'H'; return 'H';
}
