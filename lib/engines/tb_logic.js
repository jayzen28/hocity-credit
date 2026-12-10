// 由 dopeslot/casino/logic.js 照抄（scripts/sync-engines.mjs），不要手改
// DopeSlot 賭場桌遊規則（百家樂、龍虎、輪盤、魚蝦蟹）。純函式，瀏覽器與 Node 共用。
// 每款：draw(rand) 產生一局結果；pay(key, stake, out, tier) 回傳派彩（含本金）；tier 為水位參數（賠率／和局處理），固定不隨輸贏變動。
export const SUITS = ['S', 'H', 'D', 'C'], RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const isRed = c => c.s === 'H' || c.s === 'D';
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const hash = s => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const card = rand => ({ r: Math.floor(rand() * 13), s: SUITS[Math.floor(rand() * 4)] });

// ── 百家樂 ★ 賠率與 94% 檔位為暫定
const bv = c => c.r >= 9 ? 0 : c.r + 1, bt = cs => cs.reduce((a, c) => a + bv(c), 0) % 10;
export const BAC = { id: 'bac',
  tiers: { 99: { p: 1, b: .95, t: 8, pair: 11, tieKeep: 1, s6: 12, big: .5, small: 1.5, anyp: 5, perf: 20 }, 94: { p: 1, b: .95, t: 8, pair: 11, tieKeep: .5, s6: 12, big: .5, small: 1.5, anyp: 5, perf: 20 }, 90: { p: .95, b: .9, t: 8, pair: 10, tieKeep: .5, s6: 15, big: .5, small: 1.4, anyp: 5, perf: 20 } },
  draw(rand) { const p = [card(rand), card(rand)], b = [card(rand), card(rand)]; let pt = bt(p), bk = bt(b);
    if (pt < 8 && bk < 8) { let p3 = null; if (pt <= 5) { p3 = card(rand); p.push(p3); }
      if (!p3) { if (bk <= 5) b.push(card(rand)); } else { const v = bv(p3); if (bk <= 2 || (bk === 3 && v !== 8) || (bk === 4 && v >= 2 && v <= 7) || (bk === 5 && v >= 4 && v <= 7) || (bk === 6 && (v === 6 || v === 7))) b.push(card(rand)); } }
    pt = bt(p); bk = bt(b); return { p, b, pt, bt: bk, win: pt > bk ? 'P' : bk > pt ? 'B' : 'T', pp: p[0].r === p[1].r, bp: b[0].r === b[1].r, perf: (p[0].r === p[1].r && p[0].s === p[1].s) || (b[0].r === b[1].r && b[0].s === b[1].s) }; },
  pay(k, s, o, T) { if (k === 'P') return o.win === 'P' ? s * (1 + T.p) : o.win === 'T' ? s * T.tieKeep : 0; if (k === 'B') return o.win === 'B' ? s * (1 + (T.nc ? (o.bt === 6 ? .5 : 1) : T.b)) : o.win === 'T' ? s * T.tieKeep : 0;
    if (k === 'AP') return o.pp || o.bp ? s * (1 + T.anyp) : 0; if (k === 'PFP') return o.perf ? s * (1 + T.perf) : 0;
    if (k === 'S6') return o.win === 'B' && o.bt === 6 ? s * (1 + T.s6) : 0; if (k === 'BIG') return o.p.length + o.b.length > 4 ? s * (1 + T.big) : 0; if (k === 'SMALL') return o.p.length + o.b.length === 4 ? s * (1 + T.small) : 0;
    if (k === 'T') return o.win === 'T' ? s * (1 + T.t) : 0; if (k === 'PP') return o.pp ? s * (1 + T.pair) : 0; if (k === 'BP') return o.bp ? s * (1 + T.pair) : 0; return 0; },
  keys: ['P', 'B', 'T', 'PP', 'BP', 'S6', 'BIG', 'SMALL', 'AP', 'PFP'] };
// 免佣百家樂：莊贏 1 賠 1，莊以 6 點贏只賠一半
export const BACNC = { ...BAC, id: 'bacnc', tiers: Object.fromEntries(Object.entries(BAC.tiers).map(([k, v]) => [k, { ...v, nc: true }])) };

// ── 龍虎：各一張比大小，A 最小、K 最大
export const DT = { id: 'dt',
  tiers: { 96: { m: 1, t: 8, tieKeep: .5 }, 94: { m: .95, t: 8, tieKeep: .5 }, 90: { m: .9, t: 10, tieKeep: .4 } },
  draw(rand) { const d = card(rand), t = card(rand); return { d, t, win: d.r > t.r ? 'D' : t.r > d.r ? 'G' : 'T' }; },
  pay(k, s, o, T) { if (k === 'T') return o.win === 'T' ? s * (1 + T.t) : 0; return o.win === k ? s * (1 + T.m) : o.win === 'T' ? s * T.tieKeep : 0; },
  keys: ['D', 'G', 'T'] };

// ── 輪盤：雙零（0、00、1–36）
export const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const WHEEL = ['0', '28', '9', '26', '30', '11', '7', '20', '32', '17', '5', '22', '34', '15', '3', '24', '36', '13', '1', '00', '27', '10', '25', '29', '12', '8', '19', '31', '18', '6', '21', '33', '16', '4', '23', '35', '14', '2'];
export const ROU = { id: 'rou',
  tiers: { 94: { zeros: 2, n: 35, sp: 17, st: 11, co: 8, even: 1, doz: 2 } },   // 只做 0 + 00 美式輪盤（38 格），全部標準整數賠率，每種注回收 94.7%；不隨水位調整
  // 內圍組合注：s=分注（2 個相鄰號碼，如 s1-2）、t=街注（一行 3 個，t1 = 1–3）、q=角注（4 個，q1 = 1、2、4、5）
  nums(k) { const n = +k.slice(1); return k[0] === 's' ? k.slice(1).split('-').map(Number) : k[0] === 't' ? [n, n + 1, n + 2] : k[0] === 'q' ? [n, n + 1, n + 3, n + 4] : null; },
  draw(rand, T) { const pockets = T && T.zeros === 1 ? WHEEL.filter(x => x !== '00') : WHEEL; const s = pockets[Math.floor(rand() * pockets.length)], n = s === '00' ? -1 : +s; return { s, n, zero: n <= 0, red: REDS.has(n) }; },
  hit(k, o) { const n = o.n; if (k[0] === 'n') return k.slice(1) === o.s; if (o.zero) return false; if ('stq'.includes(k[0])) return this.nums(k).includes(n);
    return k === 'red' ? o.red : k === 'black' ? !o.red : k === 'odd' ? n % 2 === 1 : k === 'even' ? n % 2 === 0 : k === 'low' ? n <= 18 : k === 'high' ? n >= 19 : k[0] === 'd' ? Math.ceil(n / 12) === +k[1] : k[0] === 'c' ? ((n - 1) % 3) + 1 === +k[1] : false; },
  odds(k, T) { return k[0] === 'n' ? T.n : k[0] === 's' ? T.sp : k[0] === 't' ? T.st : k[0] === 'q' ? T.co : (k[0] === 'd' || k[0] === 'c') && k.length === 2 ? T.doz : T.even; },
  pay(k, s, o, T) { return this.hit(k, o) ? s * (1 + this.odds(k, T)) : 0; } };

// ── 魚蝦蟹：三顆骰，六種圖案
export const FPC_SYM = ['fish', 'prawn', 'crab', 'rooster', 'gourd', 'coin'];
export const FPC = { id: 'fpc',
  tiers: { 97: { one: 1, two: 2, three: 12, any: 32, combo: 5, combo2: 7 }, 94: { one: 1, two: 2, three: 7, any: 33, combo: 5, combo2: 7 }, 92: { one: 1, two: 2, three: 3, any: 30, combo: 5, combo2: 7 } },   // 92 = 線上賭場標準賠率
  draw(rand) { const d = [0, 1, 2].map(() => Math.floor(rand() * 6)); return { d, triple: d[0] === d[1] && d[1] === d[2] }; },
  pay(k, s, o, T) { if (k === 'any') return o.triple ? s * (1 + T.any) : 0; if (k[0] === '+') { const [a, b] = k.slice(1).split('+'); return o.d.some(x => FPC_SYM[x] === a) && o.d.some(x => FPC_SYM[x] === b) ? s * (1 + (o.d.filter(x => FPC_SYM[x] === a).length + o.d.filter(x => FPC_SYM[x] === b).length === 3 ? T.combo2 : T.combo)) : 0; } const n = o.d.filter(x => FPC_SYM[x] === k).length; return n === 0 ? 0 : s * (1 + (n === 1 ? T.one : n === 2 ? T.two : T.three)); },
  keys: [...FPC_SYM, 'any'] };
export const tierOf = (G, pct) => { const ks = Object.keys(G.tiers).map(Number).sort((a, b) => b - a); let best = ks[0]; for (const k of ks) if (Math.abs(k - pct) < Math.abs(best - pct)) best = k; return { pct: best, T: G.tiers[best] }; };
