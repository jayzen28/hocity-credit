// 由 dopeslot/luckylamb/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const ENGINE = (() => {
  const T = (typeof process !== 'undefined' && process.env && process.env.TUNE) ? JSON.parse(process.env.TUNE) : {};
  const COLS = 5, ROWS = 4, WILD = 9, SCAT = 10, NSYM = 9;
  // 0 羊寶寶 1 金鈴鐺 2 如意 3 大吉橘 4 A 5 K 6 Q 7 J 8 10；賠率單位：總押注的倍數（每一種連線方式）
  const PAY = T.pay || [
    [0.4, 1.5, 6], [0.3, 1, 4], [0.2, 0.8, 3], [0.15, 0.6, 2],
    [0.04, 0.2, 0.8], [0.04, 0.2, 0.8], [0.03, 0.15, 0.6], [0.03, 0.15, 0.6], [0.02, 0.1, 0.5],
  ];
  const BASE_W = T.bw || [3, 4, 5, 6, 9, 9, 10, 10, 11];
  const WILD_W = T.ww != null ? T.ww : 0.7, WILD_W_FREE = T.wwf != null ? T.wwf : 0.3, SCAT_W = T.sw != null ? T.sw : 0.9;
  const WM = T.wm || [2, 3, 5, 10], WM_W = T.wmw || [50, 30, 14, 6];
  const SCAT_PAY = { 3: 2, 4: 5, 5: 20 }, FREE_AWARD = { 3: 10, 4: 12, 5: 15 }, RETRIGGER = 5;
  const PEN_STEP = 4, PEN_MAX = 4, PEN_SPINS = 2, PEN_DROP = [8, 7, 6, 5]; // 每收 4 隻升一級：依序移除 10、J、Q、K
  const MAX_WIN = 10000, MAX_WALK = 12;
  // 福羊加碼：主遊戲中獎時有機率整轉再乘一次，倍數挑「讓這一轉至少到 10 倍」的最小值（所有玩家同一套機率）
  const BOOST_P = T.bp != null ? T.bp : 0.085, BOOST_M = [2, 3, 5, 10, 15, 20, 30, 50, 100];
  const pickBoostFor = w => { for (const m of BOOST_M) if (w * m >= 10) return m; return 100; };
  const PS96 = 0.1;
  const VERSIONS = T.vers || { 92: 0.0973, 93: 0.0984, 94: 0.0996 };

  function makeModel(opt) {
    opt = opt || {};
    const ww = opt.wildW != null ? opt.wildW : WILD_W, sw = opt.scatW != null ? opt.scatW : SCAT_W, lvl = opt.level || 0;
    const cols = [];
    for (let c = 0; c < COLS; c++) {
      const w = BASE_W.slice();
      for (let i = 0; i < lvl; i++) w[PEN_DROP[i]] = 0;
      w.push(c >= 1 ? ww : 0); w.push(sw);
      let t = 0; const cum = w.map(x => (t += x)); cols.push({ cum, total: t });
    }
    cols.ps = opt.ps || PS96; cols.level = lvl; cols.ww = ww; cols.sw = sw; cols.guar = !!opt.guar;
    return cols;
  }
  function draw(col, rng) { const x = rng() * col.total, cum = col.cum; for (let i = 0; i < cum.length; i++) if (x < cum[i]) return i; return 4; }
  const pickWM = rng => { let t = 0; for (const w of WM_W) t += w; let y = rng() * t; for (let i = 0; i < WM.length; i++) { y -= WM_W[i]; if (y < 0) return WM[i]; } return 2; };
  // 盤面：g[c][r] = 符號；百搭另存在 wm[c][r]（倍數）
  function spinGrid(model, rng, keep, noScat) {
    const g = [], wm = [];
    for (let c = 0; c < COLS; c++) { g.push(new Array(ROWS)); wm.push(new Array(ROWS).fill(0)); }
    if (keep) keep.forEach(k => { g[k.c][k.r] = WILD; wm[k.c][k.r] = k.m; });
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      if (g[c][r] != null) continue;
      let s = draw(model[c], rng); while (noScat && s === SCAT) s = draw(model[c], rng);
      g[c][r] = s; if (s === WILD) wm[c][r] = pickWM(rng);
    }
    return { g, wm };
  }
  // 連線方式結算：由最左行起，每行有該符號或百搭就延續；一條連線方式的倍數 = 經過的百搭倍數相乘
  function evalGrid(st, ps) {
    const { g, wm } = st, wins = []; let total = 0;
    for (let s = 0; s < NSYM; s++) {
      let ways = [{ m: 1 }], n = 0; const cells = [];
      for (let c = 0; c < COLS; c++) {
        const hit = []; for (let r = 0; r < ROWS; r++) if (g[c][r] === s || g[c][r] === WILD) hit.push(r);
        if (!hit.length) break;
        if (c === 0 && !hit.some(r => g[0][r] === s)) break;
        const nw = []; for (const w of ways) for (const r of hit) nw.push({ m: w.m * (g[c][r] === WILD ? wm[c][r] : 1) });
        ways = nw; n++; hit.forEach(r => cells.push([c, r]));
      }
      if (n >= 3) {
        let mult = 0; for (const w of ways) mult += w.m;
        const pay = PAY[s][n - 3] * mult * ps;
        wins.push({ sym: s, count: n, ways: ways.length, mult: +(mult / ways.length).toFixed(2), pay, cells });
        total += pay;
      }
    }
    let scat = 0; for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (g[c][r] === SCAT) scat++;
    return { wins, total, scat };
  }
  const wildsOf = st => { const k = []; for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (st.g[c][r] === WILD) k.push({ c, r, m: st.wm[c][r] }); return k; };
  // 一次轉動加上金羊走路：回傳每一段（第一段是轉出來的盤面，後面是金羊往左走一格後的重轉）
  function spinWalk(model, rng, force) {
    const steps = []; let st = spinGrid(model, rng), walk = 0;
    // 免費遊戲每一轉保證至少一隻金羊
    if (model.guar && !wildsOf(st).length) { const c = 1 + Math.floor(rng() * (COLS - 1)), r = Math.floor(rng() * ROWS); st.g[c][r] = WILD; st.wm[c][r] = pickWM(rng); }
    let newW = wildsOf(st).length;
    if (force && force.big) { st.g[2][1] = WILD; st.wm[2][1] = 5; st.g[3][2] = WILD; st.wm[3][2] = 3; for (let c = 0; c < 2; c++) st.g[c][0] = 0; }
    for (;;) {
      const ev = evalGrid(st, model.ps); const wl = wildsOf(st);
      steps.push({ g: st.g, wm: st.wm, wins: ev.wins, win: ev.total, scat: walk ? 0 : ev.scat, walk });
      const next = wl.map(w => ({ c: w.c - 1, r: w.r, m: w.m })).filter(w => w.c >= 0);
      if (!next.length || walk >= MAX_WALK) break;
      walk++;
      const prevW = next.length; st = spinGrid(model, rng, next, true); newW += wildsOf(st).length - prevW;
    }
    return { steps, win: steps.reduce((a, s) => a + s.win, 0), scat: steps[0].scat, newWilds: newW };
  }
  function playRound(model, rng, force, freeModels, opts) {
    const spins = []; let total = 0;
    const first = opts ? null : spinWalk(model, rng, force);
    let left = 0, awarded = 0, level = opts && opts.level0 || 0, pen = 0;
    if (first) {
      if (force && force.free) { first.steps[0].scat = 3; }
      if (first.win >= 0.1 && (rng() < BOOST_P || (force && force.big))) { first.boost = pickBoostFor(first.win); first.win *= first.boost; }
      first.type = 'base'; first.scatPay = first.scat >= 3 ? SCAT_PAY[Math.min(5, first.scat)] * model.ps : 0;
      first.win += first.scatPay; spins.push(first); total += first.win;
      if (first.scat >= 3) left = awarded = first.freeAwarded = FREE_AWARD[Math.min(5, first.scat)];
    } else { left = awarded = opts.spins; spins.push({ type: 'buy', steps: [], win: 0, freeAwarded: left, level0: level }); }
    let freeWin = 0;
    while (left > 0 && total < (opts && opts.cap ? Infinity : MAX_WIN)) {
      left--;
      const fm = freeModels[level];
      const sp = spinWalk(fm, rng); sp.type = 'free';
      sp.scatPay = sp.scat >= 3 ? SCAT_PAY[Math.min(5, sp.scat)] * fm.ps : 0; sp.win += sp.scatPay;
      if (sp.scat >= 3) { left += RETRIGGER; sp.retrig = RETRIGGER; awarded += RETRIGGER; }
      // 羊圈：每隻新落地的金羊收一隻，滿 4 隻升級
      sp.penFrom = pen; sp.levelFrom = level; pen += sp.newWilds; sp.lvlUp = 0;
      while (level < PEN_MAX && pen >= PEN_STEP * (level + 1 - (opts && opts.level0 || 0)) ) { level++; left += PEN_SPINS; awarded += PEN_SPINS; sp.lvlUp++; }
      sp.pen = pen; sp.level = level; sp.left = left;
      spins.push(sp); total += sp.win; freeWin += sp.win;
    }
    if (opts && opts.cap) return buyFinish({ spins, total }, freeWin, opts, rng);
    const capped = total > MAX_WIN;
    return { spins, total: capped ? MAX_WIN : total, capped };
  }
  function buyFinish(r, freeWin, opts, rng) {
    if (!opts || !opts.tiers) return r;
    let y = rng() * opts.tw.reduce((a, b) => a + b, 0), t = opts.tiers[0];
    for (let i = 0; i < opts.tiers.length; i++) { y -= opts.tw[i]; if (y < 0) { t = opts.tiers[i]; break; } }
    r.tier = t; r.preTier = r.total; r.total += freeWin * (t - 1); r.raw = r.total;
    if (opts.cap && r.total > opts.cap) { r.total = opts.cap; r.capped = true; }
    if (opts.floor && r.total < opts.floor) { r.total = opts.floor; r.floored = true; }
    return r;
  }
  function freeModelsFor(ps, extra) { return [0, 1, 2, 3, 4].map(l => makeModel(Object.assign({ wildW: WILD_W_FREE, level: l, ps, guar: true }, extra || {}))); }
  return { BOOST_M, COLS, ROWS, WILD, SCAT, NSYM, PAY, SCAT_PAY, FREE_AWARD, RETRIGGER, PEN_STEP, PEN_MAX, PEN_SPINS, PEN_DROP, WM, MAX_WIN, PS96, VERSIONS,
    makeModel, freeModelsFor, spinGrid, evalGrid, spinWalk, playRound };
})();
const BUYS = [
  { x: 100, ps: 0.0628, name: '羊寶寶報喜', img: 'lamb', lines: ['免費遊戲 10 次'], opts: { spins: 10 } },
  { x: 200, ps: 0.0997, name: '羊圈滿滿', img: 'pen', lines: ['免費遊戲 10 次', '羊圈從 2 級開始'], opts: { spins: 10, level0: 2 } },
  { x: 500, ps: 0.161, name: '三羊開泰', img: 'trio', lines: ['免費遊戲 15 次'], opts: { spins: 15, tiers: [1, 2, 8], tw: [93, 5, 2], cap: 7500 } }];
export { ENGINE, BUYS };
