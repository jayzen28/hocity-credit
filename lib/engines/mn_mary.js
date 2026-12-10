// 由 dopeslot/littlemary/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
export const BASE_RTP = 0.93;
export function make(RTP_IN) {
const MARY = (() => {
  const SYM = ['A', 'O', 'M', 'B', 'W', 'S', '7', 'R'];            // 蘋果 橘子 芒果 鈴鐺 西瓜 雙星 77 BAR
  const BIG = { A: 5, O: 10, M: 15, B: 20, W: 20, S: 30, 7: 40, R: 100 };
  const L = [ ['O'], ['B'], ['R', 50, 1], ['R'], ['A'], ['A', 3, 1], ['M'],
              ['W'], ['W', 3, 1], ['L'], ['A'], ['O', 3, 1],
              ['O'], ['B'], ['7', 3, 1], ['7'], ['A'], ['M', 3, 1], ['M'],
              ['S'], ['S', 3, 1], ['L'], ['A'], ['B', 3, 1] ]
    .map(([s, m, sm]) => s === 'L' ? { L: 1 } : { s, m: m || BIG[s], small: !!sm });
  const RTP = RTP_IN == null ? 0.93 : RTP_IN, P_LUCKY = 0.10;   // 基本 93%＋營運商 1% 返水 ≈ 94%
  // LUCKY 事件比例
  const EV = { eat: .46, gift: .30, sx: .07, dx: .04, ds: .08, train: .05 };
  const GIFT_K = [[1, .5], [2, .3], [3, .2]], TRAIN_N = [4, 5, 6, 7];
  // JP 燈：非 LUCKY 的局有 P_JP 機率在停燈後亮起，再送 1–3 燈
  const P_JP = 0.05, JP_K = [[1, .6], [2, .3], [3, .1]];
  const EkJ = JP_K.reduce((a, [k, p]) => a + k * p, 0), Ek = GIFT_K.reduce((a, [k, p]) => a + k * p, 0), En = TRAIN_N.reduce((a, b) => a + b, 0) / TRAIN_N.length;
  // 特殊獎（非送燈）對每種水果每單位押注的固定期望（條件於 LUCKY）
  const D = Object.fromEntries(SYM.map(s => [s, 0]));
  D.O += EV.sx * 10; D.M += EV.sx * 15; D.B += EV.sx * 20;
  D.W += EV.dx * 20; D.S += EV.dx * 30; D['7'] += EV.dx * 40;
  D.A += EV.ds * 20;
  L.forEach(l => { if (!l.L) D[l.s] += EV.train * En / 24 * l.m; });
  // 反解：R_s = 單燈部分的期望；q 為每燈機率
  // LUCKY 總機率固定，反解小圖佔比 F_SMALL 使總機率 = 1
  const pL = P_LUCKY, Q = 1 - pL;
  const R = Object.fromEntries(SYM.map(s => [s, (RTP - pL * D[s]) / (1 + pL * EV.gift * Ek / Q + P_JP * EkJ)]));
  const bigM = s => s === 'R' ? 100 : BIG[s], smM = s => s === 'R' ? 50 : 3;
  const F_SMALL = (Q - SYM.reduce((a, s) => a + R[s] / bigM(s), 0)) / SYM.reduce((a, s) => a + R[s] * (1 / smM(s) - 1 / bigM(s)), 0);
  const P = L.map(l => {
    if (l.L) return pL / 2;
    const nb = L.filter(x => !x.L && x.s === l.s && !x.small).length;
    return l.small ? R[l.s] * F_SMALL / l.m : R[l.s] * (1 - F_SMALL) / (nb * l.m);
  });
  const CUM = []; P.reduce((a, p, i) => (CUM[i] = a + p), 0);
  const QCUM = []; { let a = 0; L.forEach((l, i) => { a += l.L ? 0 : P[i] / Q; QCUM[i] = a; }); }
  const pick = (cum, r) => { let i = 0; while (i < cum.length - 1 && r >= cum[i]) i++; return i; };
  const BIGIDX = s => L.map((l, i) => (!l.L && l.s === s && !l.small ? i : -1)).filter(i => i >= 0);
  // 開一局：回傳 { stop, ev, lights:[燈號], k/n }
  function spin(rnd) {
    const stop = pick(CUM, rnd());
    if (!L[stop].L) {
      if (rnd() >= P_JP) return { stop, ev: 'single', lights: [stop] };
      let r2 = rnd(), k = 1; for (const [kk, p] of JP_K) { if (r2 < p) { k = kk; break; } r2 -= p; }
      return { stop, ev: 'single', jp: k, lights: [stop, ...Array.from({ length: k }, () => pick(QCUM, rnd()))] };
    }
    let r = rnd(), ev = 'eat';
    for (const [k, p] of Object.entries(EV)) { if (r < p) { ev = k; break; } r -= p; }
    const one = s => { const c = BIGIDX(s); return c[Math.floor(rnd() * c.length)]; };
    if (ev === 'eat') return { stop, ev, lights: [] };
    if (ev === 'gift') { let r2 = rnd(), k = 1; for (const [kk, p] of GIFT_K) { if (r2 < p) { k = kk; break; } r2 -= p; }
      return { stop, ev, k, lights: Array.from({ length: k }, () => pick(QCUM, rnd())) }; }
    if (ev === 'sx') return { stop, ev, lights: [one('O'), one('M'), one('B')] };
    if (ev === 'dx') return { stop, ev, lights: [one('W'), one('S'), one('7')] };
    if (ev === 'ds') return { stop, ev, lights: BIGIDX('A') };
    const n = TRAIN_N[Math.floor(rnd() * TRAIN_N.length)], st = Math.floor(rnd() * 24);
    return { stop, ev, n, lights: Array.from({ length: n }, (_, j) => (st + j) % 24) };
  }
  // 派彩（單位：押注單位數 × 倍率）
  function pay(res, bets) { let w = 0; for (const i of res.lights) { const l = L[i]; if (!l.L) w += (bets[l.s] || 0) * l.m; } return w; }
  // 每種水果單押 RTP（精確）
  function exactRTP() {
    const out = {};
    for (const s of SYM) {
      let e = 0; L.forEach((l, i) => { if (!l.L && l.s === s) e += P[i] * l.m; });
      let g = 0; L.forEach((l, i) => { if (!l.L && l.s === s) g += (P[i] / Q) * l.m; });
      e += pL * (D[s] + EV.gift * Ek * g) + (1 - pL) * P_JP * EkJ * g;
      out[s] = e;
    }
    return out;
  }
  return { F_SMALL, R, SYM, BIG, L, P, pL, EV, spin, pay, exactRTP, RTP };
})();
return MARY;
}
