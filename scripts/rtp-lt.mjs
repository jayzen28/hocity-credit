// 開獎型彩票的 RTP 模擬：node scripts/rtp-lt.mjs <game> [筆數=1e6]
// 同一個水庫（從 0 開始）連續買，看累計到不同筆數時的 RTP；另外跑一次「不做水庫」當對照。
import { LT } from '../lib/lt-engines.js';
const game = process.argv[2] || 'bingo', N = Number(process.argv[3] || 1e6);
const lim = { maxBet: 1000, maxBuy: 10000, maxPayout: 850000 };
let seed = 12345; const rng = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (n) => Math.floor(rng() * n), pick = (a) => a[ri(a.length)];
const nums = (k, max) => { const s = new Set(); while (s.size < k) s.add(1 + ri(max)); return [...s]; };
// 各款隨機的投注單（大概像一般玩家會買的）
const SLIPS = {
  bingo: () => { const r = rng(); const stars = pick([1, 2, 3, 3, 4, 5, 6, 8, 10]);
    if (r < 0.7) return { mode: 'basic', stars, nums: nums(stars, 80), multA: pick([1, 1, 2, 4, 10]), big: rng() < 0.2, odd: rng() < 0.2, periods: pick([1, 1, 1, 2, 5]) };
    if (r < 0.85) return { mode: 'super', nums: nums(1 + ri(5), 80), multA: pick([1, 2, 4]) };
    return { mode: 'basic', stars: 0, nums: [], big: rng() < 0.5, small: rng() < 0.5, odd: rng() < 0.5, even: true, multB: pick([1, 4, 20]), multC: pick([1, 4]) }; },
  superlotto: () => { const r = rng(), type = r < 0.75 ? 'O' : r < 0.85 ? 'S7' : r < 0.9 ? 'S8' : r < 0.93 ? 'S9' : 'R', n = { O: 6, S7: 7, S8: 8, S9: 9, R: 5 }[type], nb = type === 'O' ? 1 + ri(6) : type === 'S9' ? 1 : 1 + ri(2);
    return { type, draws: pick([1, 1, 1, 2, 4]), boards: Array.from({ length: nb }, () => ({ nums: nums(n, 49) })) }; },
  vnlottery: () => { const n = pick([1, 1, 1, 2, 3, 5, 10]), q = pick([1, 1, 1, 10, 10, 50]), set = new Set(); while (set.size < n) set.add(String(ri(1e6)).padStart(6, '0')); return { items: [...set].map((num) => ({ num, q })) }; },
};
const G = LT[game], mk = SLIPS[game];
for (const usePool of [true, false]) {
  const pool = G.pool0(); let cost = 0, win = 0, over = 0, maxW = 0, marks = [1e2, 1e3, 1e4, 1e5, 1e6, 1e7].filter((m) => m <= N), mi = 0;
  const t0 = Date.now();
  for (let i = 1; i <= N; i++) {
    const ps = G.parse(mk(), lim); if (ps.cost > lim.maxBuy) { i--; continue; }
    let r, k = 0, p1; do { p1 = JSON.parse(JSON.stringify(pool)); r = G.play(ps.slip, p1, rng, usePool); } while (r.win > lim.maxPayout && ++k < 200);
    if (k) over++; Object.assign(pool, p1); cost += ps.cost; win += r.win; if (r.win > maxW) maxW = r.win;
    if (i === marks[mi]) { console.log(`${usePool ? '有水庫' : '沒水庫'} 第 ${i.toLocaleString()} 筆：累計下注 ${Math.round(cost).toLocaleString()}，RTP ${(win / cost * 100).toFixed(2)}%，最大一筆派彩 ${maxW.toLocaleString()}${usePool ? '，水庫 ' + JSON.stringify(pool) : ''}，超過上限重開 ${over} 次`); mi++; }
  }
  console.log(`  （${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
}
