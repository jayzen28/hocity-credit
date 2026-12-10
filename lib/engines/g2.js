// 由 dopeslot/g2/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const ENGINE = (() => {
  const T = (typeof process !== 'undefined' && process.env && process.env.TUNE) ? JSON.parse(process.env.TUNE) : {}; // 只給模擬調參用
  const COLS = 6, ROWS = 5, SCAT = 8;
  // 0 珍奶 1 雞排 2 香腸 3 芒果冰 4 糖葫蘆 5 地瓜球 6 車輪餅 7 棉花糖 8 彈珠台(分散)
  // 任意位置同符號 8 個以上中獎；賠率 × 總押注，三段：8–9 / 10–11 / 12 個以上
  const PAY = [
    [10, 25, 50], [2.5, 10, 25], [2, 5, 15], [1.5, 2, 12],
    [1, 1.5, 10], [0.8, 1.2, 8], [0.5, 1, 5], [0.4, 0.9, 4],
  ];
  const BASE_W = [7, 8, 9, 10, 11, 12, 13, 0]; // 最後一個（棉花糖）的權重由版本決定
  const SCAT_W = T.sw || 1.9632, LOW_W = 12.2;
  const LADDER = T.lad || [1, 2, 3, 5];          // 主遊戲：每連鎖一次往上一階，換下一轉歸零
  const FREE_LADDER = T.flad || [1, 2, 3, 5, 8, 10, 15, 20]; // 免費遊戲：整輪不歸零
  const FREE_SPINS = 10, RETRIGGER = 5, FREE_CAP = 40, SCAT_NEED = 4, SCAT_NEED_FREE = 3;
  const SCAT_PAY = { 4: 3, 5: 5, 6: 100 };
  const PS96 = 0.8634; // 參考賠率倍率（預設模型用）
  const VERSIONS = { 92: 0.8109, 93: 0.816, 94: 0.8441 };

  // 加碼倍數：主遊戲中獎時有機率整轉再乘一次（所有玩家同一套機率）
  const BOOST_P = T.bp != null ? T.bp : 0.045, BOOST_M = T.bm || [2, 3, 5, 10, 15, 20, 30, 50, 100], BOOST_W = T.bw || [50, 30, 15, 5];
  // 加碼時挑「讓這一轉至少達到 10 倍」的最小倍數（單位：總押注；u = 換算成總押注倍數的分母）
  const pickBoostFor = (w, u) => { for (const m of BOOST_M) if (w * m / u >= 10) return m; return BOOST_M[BOOST_M.length - 1]; };
  const pickBoost = (rng, W = BOOST_W) => { let t = 0; for (const w of W) t += w; let y = rng() * t; for (let i = 0; i < W.length; i++) { y -= W[i]; if (y < 0) return BOOST_M[i]; } return BOOST_M[0]; };
  // ps：賠率倍率，各版本只差在這個值
  function makeModel(lowW, scatW, ps) {
    const w = BASE_W.slice(); w[7] = lowW; w.push(scatW == null ? SCAT_W : scatW);
    let t = 0; const cum = w.map(x => (t += x));
    return { cum, total: t, ps: ps || PS96 };
  }
  function draw(m, rng) { const x = rng() * m.total, cum = m.cum; for (let i = 0; i < cum.length; i++) if (x < cum[i]) return i; return 7; }
  function newGrid(m, rng) { const g = []; for (let c = 0; c < COLS; c++) { const col = []; for (let r = 0; r < ROWS; r++) col.push(draw(m, rng)); g.push(col); } return g; }
  const payOf = (s, n, k) => PAY[s][n >= 12 ? 2 : n >= 10 ? 1 : 0] * k;
  // 一轉：盤面 → 反覆（結算、消除、落下補牌）。回傳每一段連鎖
  function playSpin(m, rng, ladder, startStep, forceGrid) {
    let g = forceGrid || newGrid(m, rng), step = startStep, total = 0; const cascades = [];
    for (;;) {
      const cnt = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) cnt[g[c][r]]++;
      const wins = []; let base = 0;
      for (let s = 0; s < 8; s++) if (cnt[s] >= 8) { const p = payOf(s, cnt[s], m.ps); wins.push({ sym: s, count: cnt[s], pay: p }); base += p; }
      if (!wins.length) { cascades.push({ grid: g, wins, mult: 1, win: 0, scat: cnt[SCAT], fills: null }); return { cascades, total, step, scat: cnt[SCAT] }; }
      const mult = ladder[Math.min(step, ladder.length - 1)], win = base * mult; total += win;
      const hit = new Set(wins.map(w => w.sym)), ng = [], fills = [];
      for (let c = 0; c < COLS; c++) {
        const keep = g[c].filter(s => !hit.has(s)), n = ROWS - keep.length, add = [];
        for (let i = 0; i < n; i++) add.push(draw(m, rng));
        ng.push(add.concat(keep)); fills.push(add);
      }
      cascades.push({ grid: g, wins, mult, win, scat: cnt[SCAT], fills });
      g = ng; step++;
    }
  }
  // 一整局：主遊戲一轉 → 觸發則跑完免費遊戲。總贏分單位：總押注的倍數
  function playRound(m, rng, force, opts) {
    const spins = []; let total = 0;
    let fg = null;
    if (force === 'free') { fg = newGrid(m, rng); for (let i = 0, c = 0; i < COLS && c < 4; i++) { if (fg[i][2] !== SCAT) { fg[i][2] = SCAT; } c++; } }
    const b = playSpin(m, rng, LADDER, 0, fg);
    const sp = { type: 'base', cascades: b.cascades, win: b.total, scat: b.scat, freeAwarded: 0, scatPay: 0 };
    if (b.total > 0 && rng() < BOOST_P) { sp.boost = T.bdyn === 0 ? pickBoost(rng) : pickBoostFor(b.total, 1); sp.win = b.total * sp.boost; }
    total += sp.win;
    let left = 0, awarded = 0;
    if (b.scat >= SCAT_NEED) { sp.scatPay = SCAT_PAY[Math.min(6, b.scat)] * m.ps; total += sp.scatPay; sp.freeAwarded = FREE_SPINS; left = FREE_SPINS; awarded = FREE_SPINS; }
    spins.push(sp);
    let step = 0;
    if (opts && left > 0) { left = awarded = sp.freeAwarded = opts.spins || FREE_SPINS; step = opts.step0 || 0; sp.step0 = step; } // 購買特色的加強版免費遊戲
    while (left > 0) {
      left--;
      const f = playSpin(m, rng, FREE_LADDER, step); step = f.step;
      const bst = opts && opts.treat && f.total > 0 ? pickBoost(rng, opts.tw) : 0, xm = (opts && opts.xm) || 1; total += f.total * xm * (bst || 1);
      const fs = { type: 'free', cascades: f.cascades, win: f.total * xm * (bst || 1), boost: bst || undefined, xm: xm > 1 ? xm : undefined, scat: f.scat, freeAwarded: 0, scatPay: 0, left: 0, level: Math.min(step, FREE_LADDER.length - 1) };
      if (f.scat >= SCAT_NEED_FREE && awarded < FREE_CAP) { const n = Math.min(RETRIGGER, FREE_CAP - awarded); fs.freeAwarded = n; left += n; awarded += n; }
      fs.left = left; spins.push(fs);
    }
    return buyFinish({ spins, total }, spins.reduce((a, s) => a + (s.type === 'free' ? s.win : 0), 0), opts, rng);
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
  return { PS96, BOOST_M, LOW_W, SCAT_W, COLS, ROWS, SCAT, PAY, VERSIONS, LADDER, FREE_LADDER, FREE_SPINS, RETRIGGER, SCAT_NEED, SCAT_NEED_FREE, SCAT_PAY, makeModel, newGrid, playSpin, playRound };
})();
const BUYS = [
  { x: 100, r96: 0.925, ps: 0.8579, name: '夜市小吃', img: 'tanghulu', lines: ['免費遊戲 10 次'], opts: { spins: 10, step0: 5 } },
  { x: 200, r96: 0.93, ps: 0.8523, name: '排隊名店', img: 'chicken', lines: ['免費遊戲 10 次', '每一轉贏分加倍'], opts: { spins: 10, step0: 6, xm: 2 } },
  { x: 500, r96: 0.935, ps: 2.2736, name: '老闆請客', img: 'pinball', lines: ['免費遊戲 15 次'], opts: { spins: 15, step0: 7, tiers: [1, 2, 10], tw: [94, 4, 2], cap: 6500 } }];
export { ENGINE, BUYS };
