// 由 dopeslot/plinko/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// 雷電 Plinko 數學引擎（官網試玩與信用盤共用；信用盤由 scripts/sync-engines.mjs 照抄，不要放畫面的東西）
// 玩法：8～16 排釘子、低／中／高風險。珠子每撞一排往左或往右，落在底下 n+1 格之一，格子上寫倍數。
// 賠率表是自己設計的，照公平二項分布（每排左右各半）算返還率約 96%。
// 後台設了目標 RTP：賠率表不變，把各格機率乘上 t^(離中間的距離) 再正規化，用二分法找 t 讓返還率剛好等於目標
// （t<1 → 越往兩邊越難掉，返還率下降；t>1 反之）。畫面上的珠子路線照開出來的格子隨機排左右，一定落在那一格。
export const ROWS = [8, 9, 10, 11, 12, 13, 14, 15, 16];
export const RISKS = ['low', 'mid', 'high'];
export const BASE_RTP = 0.96;
// 半張表：由最外側往中間；完整表＝左右對稱
const HALF = {
  8: { low: [5, 2.5, 1.3, 0.8, 0.5], mid: [12, 3.5, 1.3, 0.6, 0.4], high: [28, 4.6, 1.1, 0.4, 0.2] },
  9: { low: [5.6, 2.8, 1.6, 1, 0.6], mid: [16, 5, 1.9, 0.8, 0.4], high: [42, 8, 1.8, 0.5, 0.2] },
  10: { low: [8, 4, 2.1, 1.2, 0.7, 0.5], mid: [20, 6.5, 2.5, 1, 0.6, 0.4], high: [75, 12, 2.8, 0.7, 0.3, 0.2] },
  11: { low: [8, 4.6, 2.6, 1.5, 0.9, 0.5], mid: [24, 9, 3.6, 1.5, 0.7, 0.4], high: [115, 20, 4.5, 1.1, 0.4, 0.2] },
  12: { low: [10, 5.5, 3, 1.7, 1.1, 0.7, 0.5], mid: [32, 11.5, 4.6, 2, 1, 0.5, 0.4], high: [170, 30, 6.8, 1.7, 0.6, 0.3, 0.2] },
  13: { low: [9, 5.5, 3.4, 2, 1.2, 0.9, 0.6], mid: [40, 15.5, 6.5, 2.8, 1.3, 0.6, 0.4], high: [260, 49, 11, 2.8, 0.9, 0.3, 0.2] },
  14: { low: [8, 5.5, 3.5, 2.4, 1.6, 1, 0.7, 0.5], mid: [55, 20, 8, 3.4, 1.6, 0.9, 0.5, 0.4], high: [400, 73, 15.5, 4.1, 1.3, 0.5, 0.3, 0.2] },
  15: { low: [14, 8.5, 5.5, 3.2, 2, 1.2, 0.8, 0.5], mid: [80, 29, 12, 4.8, 2.1, 1.1, 0.6, 0.4], high: [600, 120, 26, 6.5, 2, 0.7, 0.3, 0.2] },
  16: { low: [16, 9.5, 5.5, 3.5, 2.2, 1.4, 0.9, 0.7, 0.5], mid: [110, 38, 14.5, 6, 2.7, 1.4, 0.8, 0.5, 0.4], high: [1000, 170, 36, 9, 2.8, 1, 0.5, 0.3, 0.2] },
};
export const PAY = {};
for (const n of ROWS) { PAY[n] = {}; for (const r of RISKS) { const h = HALF[n][r]; PAY[n][r] = Array.from({ length: n + 1 }, (_, k) => h[Math.min(k, n - k)]); } }
export const MAX_MULT = 1000;
function binom(n) { const c = [1]; for (let k = 1; k <= n; k++) c[k] = c[k - 1] * (n - k + 1) / k; const s = 2 ** n; return c.map((x) => x / s); }
function tilt(n, t) { const b = binom(n); const w = b.map((x, k) => x * t ** Math.abs(2 * k - n)); const s = w.reduce((a, x) => a + x, 0); return w.map((x) => x / s); }
const ev = (p, m) => p.reduce((a, x, k) => a + x * m[k], 0);
export function make(RTP_IN) {
  const RTP = RTP_IN == null ? BASE_RTP : RTP_IN;
  const P = {};
  for (const n of ROWS) {
    P[n] = {};
    for (const r of RISKS) {
      const m = PAY[n][r];
      let lo = 0.05, hi = 20;
      for (let i = 0; i < 80; i++) { const mid = Math.sqrt(lo * hi); if (ev(tilt(n, mid), m) < RTP) lo = mid; else hi = mid; }
      P[n][r] = tilt(n, Math.sqrt(lo * hi));
    }
  }
  // 開一顆珠：回 { k（第幾格，0＝最左）, m（倍數）, path（每排 0 左 1 右） }
  function drop(n, risk, rnd) {
    const p = P[n][risk]; let u = rnd(), k = 0;
    for (; k < n; k++) { u -= p[k]; if (u < 0) break; }
    const path = Array(n).fill(0); const idx = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < k; i++) { const j = i + Math.floor(rnd() * (n - i)); [idx[i], idx[j]] = [idx[j], idx[i]]; path[idx[i]] = 1; }
    return { k, m: PAY[n][risk][k], path };
  }
  const exact = (n, risk) => ev(P[n][risk], PAY[n][risk]);
  return { RTP, P, PAY, drop, exact };
}
