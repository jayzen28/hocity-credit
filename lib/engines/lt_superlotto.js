// 由 dopeslot/superlotto/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const ENGINE = (() => {
  const PRICE = 100, GRAND_SHARE = .01, GRAND_SEED = 300000;
  const PRIZE = { G2: 200000, G3: 30000, G4: 8000, G5: 2000, G6: 600, G7: 300 };
  const TIERS = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];
  const TK = (k, ad) => k === 6 ? 'G1' : k === 5 ? (ad ? 'G2' : 'G3') : k === 4 ? (ad ? 'G4' : 'G5') : k === 3 ? (ad ? 'G6' : 'G7') : null;
  const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return Math.round(r); };
  /* 投注方式：普通注、系統 7–12、系統滾動（5 個號碼 + 其餘 44 個輪流） */
  const TYPES = { O: { n: 6, combos: 1 }, S7: { n: 7 }, S8: { n: 8 }, S9: { n: 9 }, S10: { n: 10 }, S11: { n: 11 }, S12: { n: 12 }, R: { n: 5, combos: 44, roll: true } };
  for (const k in TYPES) if (!TYPES[k].combos) TYPES[k].combos = C(TYPES[k].n, 6);

  /* 自然開獎下，玩家 n 個號碼裡有 m 個中獎號、附加號碼是否落在其餘的號碼裡（a） */
  function natural(n, maxM = 5) {
    const D = {};
    for (let m = 0; m <= maxM; m++) {
      const pm = C(n, m) * C(49 - n, 6 - m) / C(49, 6); if (!pm) continue;
      const pa = (n - m) / 43; D[m + ',1'] = pm * pa; D[m + ',0'] = pm * (1 - pa);
    }
    return D;
  }
  /* 普通注的目標分布：中獎率 15%；沒中的有一部分是「中 2 個 + 附加號碼在自己號碼裡」（看起來差一點） */
  const HIT = .15, TGT = { '5,1': 1e-5, '5,0': 1e-4, '4,1': 5e-4, '4,0': 1 / 150, '3,1': 1 / 80 };
  TGT['3,0'] = HIT - Object.values(TGT).reduce((a, b) => a + b, 0);
  const LOSE = { '2,1': .10, '2,0': .36, '1,1': .04, '1,0': .36, '0,1': .01, '0,0': .13 };
  for (const k in LOSE) TGT[k] = LOSE[k] * (1 - HIT);
  const H6 = natural(6), W = {}; for (const k in TGT) W[k] = TGT[k] / H6[k];

  /* 一格的派彩（各獎項的組合數） */
  function tiersOf(type, m, a) {
    const T = TYPES[type], out = {};
    const add = (k, ad, c) => { const t = TK(k, ad); if (t && c > 0) out[t] = (out[t] || 0) + c; };
    if (T.roll) {                                   // 5 個固定號 + 第 6 個輪流其餘 44 個
      const ow = 6 - m;                             // 其餘號碼裡的中獎號
      add(m + 1, a, ow); if (!a) add(m, 1, 1); add(m, a, 44 - ow - (a ? 0 : 1));
      return out;
    }
    for (let k = 3; k <= 6; k++) for (const ad of [0, 1]) {
      if (ad && !a) continue; const need = 6 - k - ad; if (need < 0) continue;
      add(k, ad, C(m, k) * C(T.n - m - a, need));
    }
    return out;
  }
  const fixedPay = t => Object.entries(t).reduce((s, [k, c]) => s + (PRIZE[k] || 0) * c, 0);

  /* 系統注：用同一組偏重，再以 λ^m 校正，讓每種投注方式的固定獎 RTP 都和普通注相同 */
  const DIST = {};
  function build(type, lam) {
    const T = TYPES[type], D = natural(T.n, T.roll ? 4 : 5), X = [];
    let s = 0; for (const k in D) { const [m] = k.split(',').map(Number); const v = D[k] * W[k] * lam ** m; X.push([k, v]); s += v; }
    return X.map(([k, v]) => { const [m, a] = k.split(',').map(Number); return { m, a, p: v / s }; });
  }
  const rtpOf = (type, d) => d.reduce((s, o) => s + o.p * fixedPay(tiersOf(type, o.m, o.a)), 0) / (TYPES[type].combos * PRICE);
  const BASE_RTP = rtpOf('O', build('O', 1));
  for (const type in TYPES) {
    let lo = 1e-3, hi = 1e3;
    for (let i = 0; i < 80; i++) { const mid = Math.sqrt(lo * hi); if (rtpOf(type, build(type, mid)) < BASE_RTP) lo = mid; else hi = mid; }
    DIST[type] = build(type, Math.sqrt(lo * hi));
  }
  /* 各獎項在固定獎裡的佔比（注水比例） */
  const SHARE = {}; { const d = DIST.O; for (const o of d) { const t = tiersOf('O', o.m, o.a); for (const k in t) SHARE[k] = (SHARE[k] || 0) + o.p * t[k] * PRIZE[k] / PRICE; } }

  /* ---------- 水庫（試玩：存在瀏覽器；正式版放伺服器） ---------- */
  let POOL = null;
  const rnd = () => (typeof crypto !== 'undefined' ? crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 : Math.random());
  const ri = n => Math.floor(rnd() * n);
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function initPool(saved) {
    POOL = saved && saved.v === 3 ? saved : { v: 3, grand: GRAND_SEED * (1.08 + rnd() * .2), armed: 0 };
    for (const k in PRIZE) if (POOL[k] == null) POOL[k] = PRIZE[k] * (k === 'G2' ? .6 + rnd() : k === 'G3' ? 2 + rnd() * 3 : 80);
    return POOL;
  }
  function feed(cost) { for (const k in SHARE) POOL[k] += cost * SHARE[k]; POOL.grand += cost * GRAND_SHARE; }
  const affordable = t => Object.entries(t).every(([k, c]) => k === 'G1' || POOL[k] >= PRIZE[k] * c);
  function sample(type) {
    let r = rnd(); for (const o of DIST[type]) { if ((r -= o.p) < 0) return { m: o.m, a: o.a }; }
    const o = DIST[type][0]; return { m: o.m, a: o.a };
  }
  /* 抽一格的結果；水庫付不起就往少中一個號碼降級 */
  function drawCell(type) {
    let o = sample(type);
    while (o.m > 0 && !affordable(tiersOf(type, o.m, o.a))) o = { m: o.m - 1, a: o.a };
    if (!affordable(tiersOf(type, o.m, o.a))) o = { m: o.m, a: 0 };
    return o;
  }

  /* ---------- 排出開獎號碼：同時符合每一格的（中幾個、附加號碼） ---------- */
  /* 沒中獎時最多能中幾個號碼（普通/系統注 2 個；滾動注 1 個，因為第 6 個號碼輪流） */
  const CAP = {}; for (const t in TYPES) { let c = 0; while (c < 6 && fixedPay(tiersOf(t, c + 1, 0)) === 0 && fixedPay(tiersOf(t, c + 1, 1)) === 0) c++; CAP[t] = c; }
  /* 中獎的格子：中號數與附加號碼必須剛好；沒中的格子：只要不超過 CAP，有空間就盡量做成「差一點」 */
  function buildDraw(boards, tg, tries = 300) {
    const sets = boards.map(b => new Set(b.nums)), NB = boards.length;
    const win = tg.map(o => !o.lose), cap = boards.map((b, i) => win[i] ? tg[i].m : CAP[b.type]);
    const near = new Set(); boards.forEach((b, i) => { if (!win[i]) b.nums.forEach(n => { if (n > 1) near.add(n - 1); if (n < 49) near.add(n + 1); }); });
    const inAny = n => sets.some(s => s.has(n));
    for (let t = 0; t < tries; t++) {
      const cnt = tg.map(() => 0), Wn = []; let ok = true;
      const can = n => !Wn.includes(n) && sets.every((s, i) => !s.has(n) || cnt[i] < cap[i]);
      while (Wn.length < 6) {
        const left = 6 - Wn.length;
        if (tg.some((o, i) => win[i] && o.m - cnt[i] > left)) { ok = false; break; }
        let pool = [];
        if (tg.some((o, i) => win[i] && cnt[i] < o.m)) {
          for (let n = 1; n <= 49; n++) if (can(n) && sets.some((s, i) => s.has(n) && win[i] && cnt[i] < tg[i].m)) pool.push(n);
        } else {
          const L = [], F = [], Fn = [];
          for (let n = 1; n <= 49; n++) { if (!can(n)) continue;
            if (!inAny(n)) (near.has(n) ? Fn : F).push(n);
            else if (sets.every((s, i) => !s.has(n) || !win[i])) L.push(n); }
          pool = L.length && rnd() < .55 ? L : Fn.length && rnd() < .7 ? Fn : F.length ? F : Fn.length ? Fn : L;
        }
        if (!pool.length) { ok = false; break; }
        const n = pool[ri(pool.length)]; Wn.push(n); sets.forEach((s, i) => { if (s.has(n)) cnt[i]++; });
      }
      if (!ok || tg.some((o, i) => win[i] && cnt[i] !== o.m)) continue;
      const xs = [], nm = [];
      for (let x = 1; x <= 49; x++) {
        if (Wn.includes(x) || !tg.every((o, i) => !win[i] || sets[i].has(x) === (o.a === 1))) continue;
        // 沒中的格子若已中 CAP 個，附加號碼不能讓它變成中獎（滾動注會因附加號碼變成有獎）
        if (boards.some((b, i) => !win[i] && fixedPay(tiersOf(b.type, cnt[i], sets[i].has(x) ? 1 : 0)) > 0)) continue;
        xs.push(x); if (boards.some((b, i) => !win[i] && sets[i].has(x) && cnt[i] === cap[i])) nm.push(x);
      }
      if (!xs.length) continue;
      const pick = nm.length && rnd() < .5 ? nm : xs.filter(x => near.has(x)).length && rnd() < .5 ? xs.filter(x => near.has(x)) : xs;
      return { win: Wn.sort((a, b) => a - b), add: pick[ri(pick.length)] };
    }
    return null;
  }
  /* 中獎時的獎項分布（條件機率） */
  const WIN = {}, PWIN = {};
  for (const t in TYPES) { const w = DIST[t].filter(o => fixedPay(tiersOf(t, o.m, o.a)) > 0); PWIN[t] = w.reduce((s, o) => s + o.p, 0); WIN[t] = w.map(o => ({ m: o.m, a: o.a, p: o.p / PWIN[t] })); }
  const minWin = t => WIN[t].slice().sort((x, y) => fixedPay(tiersOf(t, x.m, x.a)) - fixedPay(tiersOf(t, y.m, y.a)))[0];
  function sampleWin(t) { let r = rnd(); for (const o of WIN[t]) if ((r -= o.p) < 0) return { m: o.m, a: o.a }; return { m: WIN[t][0].m, a: WIN[t][0].a }; }
  const binom = (n, k, p) => C(n, k) * p ** k * (1 - p) ** (n - k);
  /* 一張彩券（同一種投注方式、A–F 最多 6 格）的事前資料：
     同號的格子合為一個單位（共用結果）；一期開獎最多能同時有幾個單位中獎（Kmax）；
     中獎單位數用「截斷的二項分布」，並調整 p 讓每格的平均中獎率維持不變 */
  function prepare(type, boards) {
    const map = new Map();
    boards.forEach((b, i) => { const key = b.nums.slice().sort((x, y) => x - y).join(','); if (!map.has(key)) map.set(key, { nums: b.nums.slice(), idx: [] }); map.get(key).idx.push(i); });
    const units = [...map.values()], U = units.length, mw = minWin(type), ub = units.map(u => ({ type, nums: u.nums }));
    let Kmax = 0;
    for (let k = U; k >= 1 && !Kmax; k--) for (let t = 0; t < 6 && !Kmax; t++) {
      const pick = new Set(shuffle([...Array(U).keys()]).slice(0, k));
      if (buildDraw(ub, units.map((u, i) => pick.has(i) ? { m: mw.m, a: mw.a } : { lose: true }), 40)) Kmax = k;
    }
    const T = { type, boards, units, ub, Kmax, p: 0 };
    const meanK = p => { let s = 0; for (let k = 0; k <= U; k++) s += Math.min(k, Kmax) * binom(U, k, p); return s; };
    const solveP = target => { let lo = 0, hi = 1; for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (meanK(mid) < target) lo = mid; else hi = mid; } return hi; };
    let target = U * PWIN[type]; T.p = solveP(target);
    if (U > 1) {                                       // 校正：號碼互相牴觸時會少開一些中獎單位，提高中獎機率補回來（以中獎單位數校正，雜訊較小）
      for (let pass = 0; pass < 2; pass++) {
        let got = 0, want = 0; const S = 80;
        for (let i = 0; i < S; i++) { const r = realize(T, -1, false); got += r.tg.filter(o => !o.lose).length; want += r.K; }
        const f = want ? got / want : 1; if (!(f > 0) || f >= .999) break;
        target = Math.min(Kmax, target / f); T.p = solveP(target);
      }
    }
    return T;
  }
  /* 水庫付不起：同一格往少中一個號碼降級（仍可能是較小的獎，或變成沒中） */
  function downgrade(type, o) { let m = o.m - 1; while (m >= 0 && !affordable(tiersOf(type, m, o.a))) m--; return m < 0 ? { lose: true } : fixedPay(tiersOf(type, m, o.a)) > 0 ? { m, a: o.a } : { lose: true }; }
  /* 決定每個單位的結果並排出開獎號碼；排不出來時先換一組中獎單位，再拿掉獎金最小的中獎單位 */
  function realize(T, grandU, useRes) {
    const { type, units, ub } = T, U = units.length;
    let K = 0; for (let i = 0; i < U; i++) if (rnd() < T.p) K++; K = Math.min(K, T.Kmax);
    const wins = Array.from({ length: K }, () => { const o = sampleWin(type); return !useRes || affordable(tiersOf(type, o.m, o.a)) ? o : downgrade(type, o); }).filter(o => !o.lose)
      .sort((x, y) => fixedPay(tiersOf(type, y.m, y.a)) - fixedPay(tiersOf(type, x.m, x.a)));
    const pool = [...Array(U).keys()].filter(i => i !== grandU);
    for (let r = 0; r < 60; r++) {
      if (r && r % 8 === 0 && wins.length) wins.pop();
      const ord = shuffle(pool.slice()), tg = units.map(() => ({ lose: true }));
      if (grandU >= 0) tg[grandU] = TYPES[type].roll ? { m: 5, a: 0 } : { m: 6, a: rnd() < .5 && units[grandU].nums.length > 6 ? 1 : 0 };
      wins.forEach((o, j) => { if (j < ord.length) tg[ord[j]] = { m: o.m, a: o.a }; });
      if (useRes) for (let g = 0; g < 8; g++) {          // 整張彩券的派彩合計也要付得起
        const tot = {}; tg.forEach((o, i) => { if (o.lose || i === grandU) return; const t = tiersOf(type, o.m, o.a); for (const k in t) tot[k] = (tot[k] || 0) + t[k] * units[i].idx.length; });
        const bad = Object.keys(tot).find(k => PRIZE[k] && POOL[k] < PRIZE[k] * tot[k]); if (!bad) break;
        const i = tg.findIndex((o, j) => !o.lose && j !== grandU && tiersOf(type, o.m, o.a)[bad]); tg[i] = g === 7 ? { lose: true } : downgrade(type, tg[i]);
      }
      const draw = buildDraw(ub, tg, 60);
      if (draw) return { tg, draw, K };
    }
    return { tg: units.map(() => ({ lose: true })), draw: null, K };
  }
  /* 一張彩券的某一期：回傳開獎號碼與每格的結果（含各獎項組合數、金額） */
  function play(T) {
    const { type, boards, units } = T, cost = boards.length * TYPES[type].combos * PRICE;
    feed(cost);
    let grandU = -1;
    if (POOL.armed > 0 && --POOL.armed === 0) grandU = ri(units.length);   // 營運方已批准：這一期開出 GRAND
    let { draw } = realize(T, grandU, true);
    if (!draw) draw = buildDraw(T.ub, units.map(() => ({ lose: true })), 300);
    if (!draw) {                                     // 極端情況（號碼幾乎涵蓋 1–49）：改用自然開獎
      const all = shuffle(Array.from({ length: 49 }, (_, i) => i + 1)); draw = { win: all.slice(0, 6).sort((a, b) => a - b), add: all[6] };
    }
    const res = boards.map(b => {
      const m = b.nums.filter(n => draw.win.includes(n)).length, a = b.nums.includes(draw.add) ? 1 : 0;
      const t = tiersOf(type, m, a); return { m, a, tiers: t, pay: fixedPay(t), grand: t.G1 ? 1 : 0 };
    });
    // 扣水庫（固定獎）；GRAND 由遊戲公司付，開出後回到起始金額
    let grandWin = 0;
    // 中 GRAND 的那一格（系統注同時中的其他獎也算在內）由遊戲公司付，不動客戶的水庫
    // 中 GRAND 的那一格只拿 GRAND，不再另外算其他組合的獎
    res.forEach(r => { if (r.grand && !grandWin) { grandWin = POOL.grand; r.grandPay = POOL.grand; r.tiers = { G1: 1 }; r.pay = 0; r.company = POOL.grand; return; }
      for (const k in r.tiers) if (PRIZE[k]) POOL[k] -= PRIZE[k] * r.tiers[k]; });
    if (grandWin) { POOL.grand = GRAND_SEED; POOL.armed = 0; }
    return { draw, res, cost, total: res.reduce((s, r) => s + r.pay + (r.grandPay || 0), 0) };
  }
  /* 後台（待做）：彩池接近 40 萬時通知營運方，之後每多 5 萬通知一次（門檻依起始 30 萬等比例換算，待確認） */
  const alertLevel = g => g < 395000 ? 0 : 1 + Math.floor((g - 395000) / 50000);
  return { PRICE, PRIZE, TIERS, TYPES, DIST, SHARE, BASE_RTP, prepare, WIN, PWIN, CAP, GRAND_SHARE, GRAND_SEED, C, tiersOf, fixedPay, natural, buildDraw, play, initPool, feed,
    pool: () => POOL, setPool: p => { POOL = p; }, arm: (n = 1 + ri(12)) => { POOL.armed = n; }, alertLevel, rnd, ri, shuffle };
})();
export { ENGINE };
