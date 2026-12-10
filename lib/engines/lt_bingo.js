// 由 dopeslot/bingo/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const UNIT = 25, CAP = 1000000;
const MULTS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 20, 50];
const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12];
/* 星號玩法：對中數 → 倍數（× 每注 25） */
const PAY = {
  1: { 1: 3 }, 2: { 2: 6, 1: 1 }, 3: { 3: 29, 2: 2.5 }, 4: { 4: 70, 3: 7.5, 2: 1 }, 5: { 5: 350, 4: 25, 3: 2.5 },
  6: { 6: 1300, 5: 50, 4: 10, 3: 1 }, 7: { 7: 5000, 6: 200, 5: 18, 4: 3, 3: 1 },
  8: { 8: 25000, 7: 1000, 6: 50, 5: 10, 4: 1, 0: 1 }, 9: { 9: 40000, 8: 5000, 7: 150, 6: 22, 5: 5, 4: 1, 0: 1 },
  10: { 10: 40000, 9: 20000, 8: 1200, 7: 130, 6: 13, 5: 1, 0: 1 }
};
const SUPER_X = 60, BS_X = 7.5;
function settle(tk, draw) {
  const set = new Set(draw), sup = draw[19], nBig = draw.filter(n => n > 40).length, nOdd = draw.filter(n => n % 2).length, out = [];
  const pay = (x, m) => { const raw = x * UNIT * m; return { amt: Math.min(raw, CAP), capped: raw > CAP }; };
  if (tk.mode === 'basic' && tk.stars) {
    const h = tk.nums.filter(n => set.has(n)).length, x = PAY[tk.stars][h] || 0;
    out.push({ k: 'basic', h, ...(x ? pay(x, tk.multA) : { amt: 0 }) });
  }
  if (tk.mode === 'super') tk.nums.forEach(n => out.push({ k: 'super', n, ...(n === sup ? pay(SUPER_X, tk.multA) : { amt: 0 }) }));
  if (tk.big) out.push({ k: 'big', ...(nBig >= 13 ? pay(BS_X, tk.multB) : { amt: 0 }) });
  if (tk.small) out.push({ k: 'small', ...(20 - nBig >= 13 ? pay(BS_X, tk.multB) : { amt: 0 }) });
  if (tk.odd) out.push({ k: 'odd', ...(nOdd >= 13 ? pay(BS_X, tk.multC) : { amt: 0 }) });
  if (tk.even) out.push({ k: 'even', ...(20 - nOdd >= 13 ? pay(BS_X, tk.multC) : { amt: 0 }) });
  return { lines: out, total: out.reduce((s, l) => s + l.amt, 0), nBig, nOdd };
}
function costOf(tk) {
  const a = tk.mode === 'basic' ? (tk.stars && tk.nums.length === tk.stars ? 1 : 0) : tk.nums.length;
  return UNIT * (a * tk.multA + ((tk.big ? 1 : 0) + (tk.small ? 1 : 0)) * tk.multB + ((tk.odd ? 1 : 0) + (tk.even ? 1 : 0)) * tk.multC);
}
export { UNIT, CAP, MULTS, PERIODS, PAY, SUPER_X, BS_X, settle, costOf };
