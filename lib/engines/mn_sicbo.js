// 由 dopeslot/sicbo/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// 3D 骰寶 數學引擎（官網試玩與信用盤共用；信用盤由 scripts/sync-engines.mjs 照抄，不要放畫面的東西）
// 玩法：三顆骰子，押各門，開出後照下表派彩。PAY 是「1 賠幾」（贏了拿回本金＋押注×PAY）。
// 標準賠率表照公平骰子算各門返還率約 81%～97%。
// 後台目標 RTP：賠率表不變，伺服器照「這一局押了哪些門」把 216 種結果的機率乘上 e^(λ×這個結果的返還倍數)
// 再正規化，用二分法求 λ，讓這一局的期望返還剛好等於目標（λ<0 → 偏向開出賠比較少的結果）。
// 超過單局派彩上限的結果機率直接設 0。畫面上的骰子物理只是表演，一定落在伺服器開出的點數。
export const BASE_RTP = 0.96;

// ---- 押注區 ----
// type: big 大（11～17）, small 小（4～10）, odd 單, even 雙：遇到豹子（三顆一樣）都算輸
//       total 點數和；double 指定對子（至少兩顆）；triple 指定豹子；any3 任何豹子；combo 兩骰組合；single 單骰（出現 1/2/3 顆賠 1/2/3）
export const TOTAL_PAY = { 4: 60, 5: 30, 6: 17, 7: 12, 8: 8, 9: 6, 10: 6, 11: 6, 12: 6, 13: 8, 14: 12, 15: 17, 16: 30, 17: 60 };
export const AREAS = {};
AREAS.small = { type: 'small', pay: 1 };
AREAS.big = { type: 'big', pay: 1 };
AREAS.odd = { type: 'odd', pay: 1 };
AREAS.even = { type: 'even', pay: 1 };
for (let t = 4; t <= 17; t++) AREAS['t' + t] = { type: 'total', n: t, pay: TOTAL_PAY[t] };
for (let f = 1; f <= 6; f++) AREAS['d' + f] = { type: 'double', n: f, pay: 10 };
for (let f = 1; f <= 6; f++) AREAS['tr' + f] = { type: 'triple', n: f, pay: 180 };
AREAS.any3 = { type: 'any3', pay: 30 };
for (let a = 1; a <= 6; a++) for (let b = a + 1; b <= 6; b++) AREAS['c' + a + b] = { type: 'combo', a, b, pay: 5 };
for (let f = 1; f <= 6; f++) AREAS['s' + f] = { type: 'single', n: f, pay: 1 };   // 1 顆 1 賠 1、2 顆 1 賠 2、3 顆 1 賠 3
export const AREA_IDS = Object.keys(AREAS);

// 某一門在這三顆骰子下「拿回多少倍押注」（含本金；輸＝0）
export function areaReturn(id, d) {
  const A = AREAS[id]; if (!A) return 0;
  const s = d[0] + d[1] + d[2], trip = d[0] === d[1] && d[1] === d[2];
  const cnt = (f) => (d[0] === f) + (d[1] === f) + (d[2] === f);
  switch (A.type) {
    case 'big': return !trip && s >= 11 ? 2 : 0;
    case 'small': return !trip && s <= 10 ? 2 : 0;
    case 'odd': return !trip && s % 2 === 1 ? 2 : 0;
    case 'even': return !trip && s % 2 === 0 ? 2 : 0;
    case 'total': return s === A.n ? 1 + A.pay : 0;
    case 'double': return cnt(A.n) >= 2 ? 1 + A.pay : 0;
    case 'triple': return trip && d[0] === A.n ? 1 + A.pay : 0;
    case 'any3': return trip ? 1 + A.pay : 0;
    case 'combo': return cnt(A.a) >= 1 && cnt(A.b) >= 1 ? 1 + A.pay : 0;
    case 'single': { const c = cnt(A.n); return c ? 1 + c : 0; }
  }
  return 0;
}
// 這一局（bets＝{門: 押注}）在這三顆骰子下派彩多少（含本金），與各門明細
export function settle(bets, d) {
  let pay = 0; const wins = {};
  for (const id in bets) { const r = areaReturn(id, d); if (r > 0) { const w = bets[id] * r; wins[id] = w; pay += w; } }
  return { pay: Math.round(pay * 100) / 100, wins };
}
export const sumOf = (d) => d[0] + d[1] + d[2];
export const isTriple = (d) => d[0] === d[1] && d[1] === d[2];
// 216 種排列（有順序，三顆各自公平）
export const OUTCOMES = [];
for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) OUTCOMES.push([a, b, c]);
// 每一門照公平骰子的返還率（給規則說明用）
export function fairRtp(id) { let s = 0; for (const d of OUTCOMES) s += areaReturn(id, d); return s / 216; }

export function make(RTP_IN) {
  const RTP = RTP_IN == null ? BASE_RTP : RTP_IN;
  // 這一局的開獎機率（216 種），cap＝單局派彩上限（點），沒給就不限
  function dist(bets, cap) {
    let stake = 0; for (const id in bets) stake += bets[id];
    const pays = OUTCOMES.map((d) => settle(bets, d).pay);
    const ok = pays.map((p) => !(cap != null && p > cap + 1e-9));
    if (!(stake > 0)) return { p: ok.map((x) => (x ? 1 : 0)), pays, stake: 0 };
    const r = pays.map((p) => p / stake);
    const ev = (lam) => { let W = 0, E = 0; const mx = Math.max(...r.map((x, i) => (ok[i] ? lam * x : -Infinity))); for (let i = 0; i < 216; i++) if (ok[i]) { const w = Math.exp(lam * r[i] - mx); W += w; E += w * r[i]; } return E / W; };
    let lo = -8, hi = 8;
    // 所有結果返還都一樣（例如每一門都押）就沒辦法調，照公平開
    const rmin = Math.min(...r.filter((x, i) => ok[i])), rmax = Math.max(...r.filter((x, i) => ok[i]));
    let lam = 0;
    if (rmax - rmin > 1e-9) {
      if (ev(lo) >= RTP) lam = lo; else if (ev(hi) <= RTP) lam = hi;
      else { for (let i = 0; i < 70; i++) { const m = (lo + hi) / 2; if (ev(m) < RTP) lo = m; else hi = m; } lam = (lo + hi) / 2; }
    }
    const mx = Math.max(...r.map((x, i) => (ok[i] ? lam * x : -Infinity)));
    const w = r.map((x, i) => (ok[i] ? Math.exp(lam * x - mx) : 0)); const W = w.reduce((a, x) => a + x, 0);
    return { p: w.map((x) => x / W), pays, stake, lam };
  }
  // 開一局：回 { dice:[a,b,c], pay（含本金）, wins }
  function roll(bets, rnd, cap) {
    const D = dist(bets, cap); let u = rnd(), i = 0;
    for (; i < 215; i++) { u -= D.p[i]; if (u < 0) break; }
    const dice = OUTCOMES[i].slice(); const s = settle(bets, dice);
    return { dice, pay: s.pay, wins: s.wins };
  }
  // 這一局的精確期望返還率（測試用）
  function exact(bets, cap) { const D = dist(bets, cap); return D.stake ? D.p.reduce((a, x, i) => a + x * D.pays[i], 0) / D.stake : 0; }
  return { RTP, roll, exact, dist };
}
