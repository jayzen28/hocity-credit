// 開獎型彩票（賓果、超多彩、越南建設彩）：玩家送出投注單，伺服器開獎、算派彩。伺服器與模擬共用這一份。
// 每款提供：
//   minStake        這款最小的一注（點）。比這條線的一注上限還大，這條線就先不開
//   config(lim)     給遊戲頁的設定（可用的倍數、一次購買上限…）
//   parse(slip,lim) 檢查並整理投注單，回 { slip, cost }；不合格丟 ltBad
//   pool0()         空的水庫
//   play(slip, pool, rng, usePool)  開獎。pool 會被直接改（注水、扣派彩）；回 { result, win }
import * as BG from './engines/lt_bingo.js';
import { ENGINE as SL } from './engines/lt_superlotto.js';
import * as VN from './engines/lt_vnlottery.js';

const isInt = Number.isInteger;
export function ltBad(msg) { const e = new Error(msg); e.lt = true; return e; }
const r2 = (v) => Math.round(v * 100) / 100;
const shuffled = (n, rng) => { const a = Array.from({ length: n }, (_, i) => i + 1); for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---- 賓果：01～80 每期開 20 個，第 20 個是超級獎號。每注 25 點×倍數；可以一次買多期 ----
const BINGO_FEED = 0.75; // 每期注金的 75% 流進水庫
const bingo = {
  minStake: BG.UNIT,
  pool0: () => ({ w: 0 }),
  config(lim) { return { unit: BG.UNIT, mults: BG.MULTS.filter((m) => BG.UNIT * m <= lim.maxBet), periods: BG.PERIODS, max_buy: lim.maxBuy }; },
  parse(s, lim) {
    s = s && typeof s === 'object' ? s : {};
    const mults = this.config(lim).mults;
    const mode = s.mode === 'super' ? 'super' : 'basic';
    const nums = Array.isArray(s.nums) ? s.nums.map(Number) : [];
    if (nums.length > 20 || new Set(nums).size !== nums.length || !nums.every((n) => isInt(n) && n >= 1 && n <= 80)) throw ltBad('號碼不正確');
    const stars = mode === 'basic' ? Number(s.stars) || 0 : 0;
    if (mode === 'basic' && (!isInt(stars) || stars < 0 || stars > 10 || nums.length !== stars)) throw ltBad('星數與號碼數不符');
    const m = (v) => { v = v == null ? 1 : Number(v); if (!mults.includes(v)) throw ltBad('倍數不正確'); return v; };
    const tk = { mode, stars, nums, multA: m(s.multA), big: !!s.big, small: !!s.small, multB: m(s.multB), odd: !!s.odd, even: !!s.even, multC: m(s.multC), periods: s.periods == null ? 1 : Number(s.periods) };
    if (!BG.PERIODS.includes(tk.periods)) throw ltBad('期數不正確');
    const per = BG.costOf(tk);
    if (!(per > 0)) throw ltBad('請至少選擇一種玩法');
    return { slip: tk, cost: per * tk.periods };
  },
  // 每期各自開獎（真實機率）。有水庫時：這一期的派彩超過水庫就重開（最多 60 次，都付不起就取派彩最少的一組）
  play(tk, pool, rng, usePool) {
    const per = BG.costOf(tk), periods = []; let win = 0;
    for (let p = 0; p < tk.periods; p++) {
      if (usePool) pool.w += per * BINGO_FEED;
      let best = null;
      for (let i = 0; i < (usePool ? 60 : 1); i++) {
        const d = shuffled(80, rng).slice(0, 20), r = BG.settle(tk, d);
        if (!usePool || r.total <= pool.w) { best = { d, r }; break; }
        if (!best || r.total < best.r.total) best = { d, r };
      }
      if (usePool) pool.w = r2(pool.w - best.r.total);
      periods.push({ d: best.d, lines: best.r.lines, total: best.r.total }); win += best.r.total;
    }
    return { result: { slip: tk, periods }, win: r2(win) };
  },
  // 注單摘要用：幾期
  count: (tk) => tk.periods,
};

// ---- 超多彩：1～49 選 6 個，每期開 6 個號碼＋1 個附加號碼。每注 100 點；普通注、系統 7～12、系統滾動；可以連買 2、4 期 ----
// 固定獎（二～七獎）每個獎項各自一個水庫，付不起就往少中一個號碼降級。GRAND（6 個全中）是彩金池，還沒開放：不會開出。
const SL_DRAWS = [1, 2, 4];
const slPrepared = new WeakMap(); // 同一張投注單的事前計算只做一次（超過上限重開時重複用）
const superlotto = {
  minStake: SL.PRICE,
  pool0: () => { const p = { v: 3, grand: 0, armed: 0 }; for (const k in SL.PRIZE) p[k] = 0; return p; },
  config(lim) { return { price: SL.PRICE, draws: SL_DRAWS, max_buy: lim.maxBuy }; },
  parse(s) {
    s = s && typeof s === 'object' ? s : {};
    const T = Object.prototype.hasOwnProperty.call(SL.TYPES, s.type) ? SL.TYPES[s.type] : null;
    if (!T) throw ltBad('投注方式不正確');
    const draws = s.draws == null ? 1 : Number(s.draws);
    if (!SL_DRAWS.includes(draws)) throw ltBad('期數不正確');
    const bs = Array.isArray(s.boards) ? s.boards : [];
    if (bs.length < 1 || bs.length > 6) throw ltBad('請選 1～6 格');
    const boards = bs.map((b) => { const nums = Array.isArray(b && b.nums) ? b.nums.map(Number) : []; if (nums.length !== T.n || new Set(nums).size !== T.n || !nums.every((n) => isInt(n) && n >= 1 && n <= 49)) throw ltBad('號碼不正確'); return { nums }; });
    return { slip: { type: s.type, draws, boards }, cost: boards.length * T.combos * SL.PRICE * draws };
  },
  play(tk, pool, rng, usePool) {
    let T = slPrepared.get(tk);
    if (!T) { T = SL.prepare(tk.type, tk.boards.map((b) => ({ type: tk.type, nums: b.nums.slice() }))); slPrepared.set(tk, T); }
    // 不做水庫時：給一個永遠付得起的水庫（結果就是照機率開）
    let P = usePool ? pool : (() => { const p = { v: 3, grand: 0, armed: 0 }; for (const k in SL.PRIZE) p[k] = 1e15; return p; })();
    const draws = []; let win = 0;
    for (let d = 0; d < tk.draws; d++) {
      let r, snap = JSON.stringify(P);
      for (let i = 0; ; i++) { // 極少數情況（號碼幾乎涵蓋 1～49 改用自然開獎）可能碰到 6 個全中：GRAND 還沒開放，重開這一期
        const p = JSON.parse(snap); p.armed = 0; SL.setPool(p); r = SL.play(T);
        if (!r.res.some((x) => x.grand) || i >= 50) { P = p; break; }
      }
      if (r.res.some((x) => x.grand)) throw new Error('superlotto: grand');
      draws.push({ draw: r.draw, res: r.res.map((x) => ({ m: x.m, a: x.a, tiers: x.tiers, pay: x.pay })), total: r.total }); win += r.total;
    }
    if (usePool) { for (const k of Object.keys(pool)) delete pool[k]; for (const k of Object.keys(P)) pool[k] = typeof P[k] === 'number' && k !== 'v' ? r2(P[k]) : P[k]; }
    return { result: { slip: tk, draws }, win: r2(win) };
  },
  count: (tk) => tk.draws,
};

// ---- 越南建設彩：6 碼彩券，一張 20 點；一次最多 10 組號碼，每組可以買多張。買的當下開出整張開獎表（八獎～特別獎共 18 組） ----
// 每個獎項各自一個水庫，付不起就往較小的獎降級。特別獎 400 萬超過單局派彩上限，不會開出。
const vnlottery = {
  minStake: VN.PRICE,
  pool0: () => { const p = { v: 1 }; for (const k in VN.T) p[k] = 0; return p; },
  config(lim) { return { price: VN.PRICE, max_q: Math.max(1, Math.floor(lim.maxBet / VN.PRICE)), max_n: 10, max_buy: lim.maxBuy }; },
  parse(s, lim) {
    s = s && typeof s === 'object' ? s : {};
    const maxQ = this.config(lim).max_q, its = Array.isArray(s.items) ? s.items : [];
    if (its.length < 1 || its.length > 10) throw ltBad('一次請選 1～10 組號碼');
    const items = its.map((it) => { const num = String((it && it.num) || ''), q = Number(it && it.q); if (!/^\d{6}$/.test(num)) throw ltBad('號碼不正確'); if (!isInt(q) || q < 1 || q > maxQ) throw ltBad(`每組最多買 ${maxQ} 張`); return { num, q }; });
    if (new Set(items.map((it) => it.num)).size !== items.length) throw ltBad('號碼重複');
    return { slip: { items }, cost: items.reduce((a, it) => a + it.q, 0) * VN.PRICE };
  },
  play(tk, pool, rng, usePool) {
    const P = usePool ? pool : (() => { const p = { v: 1 }; for (const k in VN.T) p[k] = 1e15; return p; })();
    VN.setPool(P); VN.setRng(rng);
    const r = VN.settleBuy(tk.items.map((it) => ({ tk: { num: it.num }, q: it.q })));
    const pays = r.fin.map((k, i) => (k ? VN.T[k].prize * tk.items[i].q : 0));
    if (usePool) for (const k of Object.keys(pool)) if (typeof pool[k] === 'number' && k !== 'v') pool[k] = r2(pool[k]);
    return { result: { slip: tk, B: r.B, fin: r.fin, pays }, win: r2(pays.reduce((a, b) => a + b, 0)) };
  },
  count: (tk) => tk.items.reduce((a, it) => a + it.q, 0),
};

export const LT = { bingo, superlotto, vnlottery };
// 引擎代號 → 大廳的遊戲 id
export const LT_GAME_ID = { bingo: 'bingo-80', superlotto: 'super-lotto', vnlottery: 'vietnam-lottery' };
