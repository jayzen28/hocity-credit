// 由 dopeslot/g3/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const ENGINE = (() => {
  const T = (typeof process !== 'undefined' && process.env && process.env.TUNE) ? JSON.parse(process.env.TUNE) : {}; // 只給模擬調參用
  const COLS = 6, ROWS = 5, NSYM = 9, SCAT = 9, ORB = 100; // 格子值 >= 100 表示倍數球，值 - 100 = 倍數
  // 0 太陽之眼 1 月亮之眼 2 阿努比斯 3 愛神哈索爾 4 安卡 5 眼鏡蛇 6 紅寶石 7 黃寶石 8 綠寶石 9 荷魯斯之眼(分散)
  // 任意位置同符號 8 個以上中獎；賠率 × 總押注，三段：8–9 / 10–11 / 12 個以上
  const PAY = /*PAY*/[
    [10, 25, 50], [2.5, 10, 25], [2, 5, 15], [1.5, 2, 12], [1, 1.5, 10],
    [0.8, 1.2, 8], [0.5, 1, 5], [0.4, 0.9, 4], [0.25, 0.75, 2],
  ]/*ENDPAY*/;
  const BASE_W = [6, 7, 8, 9, 10, 12, 13, 14, 15];
  const SCAT_W = T.sw || 2.0, ORB_W = T.ow || 6, ORB_W_FREE = T.owf || 3;
  const ORB_VALUES = [2, 3, 4, 5, 6, 10, 12, 20, 25, 50, 100, 250, 500];
  const ORB_WEIGHTS = T.orw || [200, 200, 140, 120, 100, 90, 50, 35, 18, 7, 2.5, 0.5, 0.2];
  const FREE_SPINS = T.fs || 10, RETRIGGER = 5, FREE_CAP = 40, SCAT_NEED = 4, SCAT_NEED_FREE = 3, MAX_WIN = T.mw || 10000;
  const SCAT_PAY = { 4: 3, 5: 5, 6: 100 };
  const PS96 = 0.5365; // 參考賠率倍率（預設模型用）
  const VERSIONS = { 92: 0.5141, 93: 0.5197, 94: 0.5253 };
  let ot = 0; const ORB_CUM = ORB_WEIGHTS.map(x => (ot += x));

  // ps：賠率倍率，各版本只差在這個值
  function makeModel(scatW, orbW, boost, ps) {
    const w = BASE_W.slice(); if (boost) w[8] += boost; /* boost 只給演示模式用 */ w.push(scatW == null ? SCAT_W : scatW); w.push(orbW == null ? ORB_W : orbW);
    let t = 0; const cum = w.map(x => (t += x));
    return { cum, total: t, ps: ps || PS96 };
  }
  function draw(m, rng) {
    const x = rng() * m.total, cum = m.cum; let i = 0;
    for (; i < cum.length; i++) if (x < cum[i]) break;
    if (i < 10) return i;
    const lo = m.omin ? ORB_CUM[m.omin - 1] : 0, y = lo + rng() * (ot - lo); for (let k = 0; k < ORB_CUM.length; k++) if (y < ORB_CUM[k]) return ORB + ORB_VALUES[k];
    return ORB + 2;
  }
  function newGrid(m, rng) { const g = []; for (let c = 0; c < COLS; c++) { const col = []; for (let r = 0; r < ROWS; r++) col.push(draw(m, rng)); g.push(col); } return g; }
  const payOf = (s, n, k) => PAY[s][n >= 12 ? 2 : n >= 10 ? 1 : 0] * k;
  // 一轉：反覆結算、消除、補牌。倍數球與分散符號不會被消除，連鎖結束時把盤面上的倍數球加總
  function playSpin(m, rng, forceGrid) {
    let g = forceGrid || newGrid(m, rng), base = 0; const cascades = [];
    for (;;) {
      const cnt = new Array(10).fill(0);
      for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) { const v = g[c][r]; if (v < 10) cnt[v]++; }
      const wins = []; let w = 0;
      for (let s = 0; s < NSYM; s++) if (cnt[s] >= 8) { const p = payOf(s, cnt[s], m.ps); wins.push({ sym: s, count: cnt[s], pay: p }); w += p; }
      if (!wins.length) {
        const orbs = []; let sum = 0;
        for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (g[c][r] >= ORB) { orbs.push({ c, r, v: g[c][r] - ORB }); sum += g[c][r] - ORB; }
        cascades.push({ grid: g, wins, win: 0, fills: null });
        return { cascades, base, orbs, orbSum: sum, scat: cnt[SCAT] };
      }
      base += w;
      const hit = new Set(wins.map(x => x.sym)), ng = [], fills = [];
      for (let c = 0; c < COLS; c++) {
        const keep = g[c].filter(s => !hit.has(s)), n = ROWS - keep.length, add = [];
        for (let i = 0; i < n; i++) add.push(draw(m, rng));
        ng.push(add.concat(keep)); fills.push(add);
      }
      cascades.push({ grid: g, wins, win: w, fills });
      g = ng;
    }
  }
  // 一整局：主遊戲一轉 → 觸發則跑完免費遊戲。總贏分單位：總押注的倍數
  function playRound(m, fm, rng, force, opts) {
    const spins = []; let total = 0, fg = null;
    if (force === 'free') { fg = newGrid(m, rng); for (let i = 0; i < 4; i++) fg[i][2] = SCAT; }
    const b = playSpin(m, rng, fg);
    const mult = b.base > 0 && b.orbSum > 0 ? b.orbSum : 1;
    const sp = { type: 'base', cascades: b.cascades, base: b.base, orbs: b.orbs, orbSum: b.orbSum, mult, win: b.base * mult, scat: b.scat, freeAwarded: 0, scatPay: 0 };
    total += sp.win;
    let left = 0, awarded = 0, acc = 0;
    if (b.scat >= SCAT_NEED) { sp.scatPay = SCAT_PAY[Math.min(6, b.scat)] * m.ps; total += sp.scatPay; sp.freeAwarded = FREE_SPINS; left = FREE_SPINS; awarded = FREE_SPINS; }
    if (opts && left > 0) { left = awarded = sp.freeAwarded = opts.spins || FREE_SPINS; acc = opts.acc0 || 0; sp.acc0 = acc; } // 購買特色的加強版免費遊戲
    spins.push(sp);
    const lim = opts && opts.cap ? Infinity : MAX_WIN;
    while (left > 0 && total < lim) {
      left--;
      const f = playSpin(fm, rng);
      let fmult = 1;
      if (f.base > 0 && f.orbSum > 0) { acc += f.orbSum; fmult = acc; }
      const fs = { type: 'free', cascades: f.cascades, base: f.base, orbs: f.orbs, orbSum: f.orbSum, mult: fmult, acc, win: f.base * fmult, scat: f.scat, freeAwarded: 0, scatPay: 0, left: 0 };
      total += fs.win;
      if (f.scat >= SCAT_NEED_FREE && awarded < FREE_CAP) { const n = Math.min(RETRIGGER, FREE_CAP - awarded); fs.freeAwarded = n; left += n; awarded += n; }
      fs.left = left; spins.push(fs);
    }
    if (opts && opts.cap) return buyFinish({ spins, total }, total - sp.win - sp.scatPay, opts, rng);
    const capped = total > MAX_WIN;
    return { spins, total: capped ? MAX_WIN : total, capped };
  }
  // 購買特色結算：免費遊戲打完才揭曉加成倍數，再套上限與保底（單位同 total）
  function buyFinish(r, freeWin, opts, rng) {
    if (!opts || !opts.tiers) return r;
    let y = rng() * opts.tw.reduce((a, b) => a + b, 0), t = opts.tiers[0];
    for (let i = 0; i < opts.tiers.length; i++) { y -= opts.tw[i]; if (y < 0) { t = opts.tiers[i]; break; } }
    r.tier = t; r.preTier = r.total; r.total += freeWin * (t - 1); r.raw = r.total;
    if (opts.cap && r.total > opts.cap) { r.total = opts.cap; r.capped = true; }
    if (opts.floor && r.total < opts.floor) { r.total = opts.floor; r.floored = true; }
    return r;
  }
  return { PS96, COLS, ROWS, NSYM, SCAT, ORB, PAY, VERSIONS, FREE_SPINS, RETRIGGER, SCAT_NEED, SCAT_NEED_FREE, SCAT_PAY, MAX_WIN, ORB_W, ORB_W_FREE, ORB_VALUES, makeModel, newGrid, playSpin, playRound };
})();
const BUYS = [
  { x: 100, r96: 0.925, ps: 0.995, name: '荷魯斯之眼', img: 'wedjat', lines: ['免費遊戲 10 次', '倍數球皆 ×5 以上'], opts: { spins: 10 }, orbW: 8, omin: 4 },
  { x: 200, r96: 0.93, ps: 0.924, name: '神諭寶珠', img: 'suneye', lines: ['免費遊戲 10 次', '倍數球皆 ×12 以上'], opts: { spins: 10 }, orbW: 10, omin: 7 },
  { x: 500, r96: 0.935, ps: 0.828, name: '法老寶藏', img: 'anubis', lines: ['免費遊戲 15 次', '倍數球皆 ×12 以上'], opts: { spins: 15, tiers: [1, 4, 16], tw: [90, 6, 4], cap: 11000 }, orbW: 12, omin: 7 }];
export { ENGINE, BUYS };
