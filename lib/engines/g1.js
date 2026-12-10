// 由 dopeslot/g1/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const ENGINE = (() => {
  const T = (typeof process !== 'undefined' && process.env && process.env.TUNE) ? JSON.parse(process.env.TUNE) : {}; // 只給模擬調參用
  const COLS = 5, ROWS = 4, WILD = 8, SCAT = 9;
  // 0 財神 1 舞獅 2 福娃 3 錦鯉 4 元寶 5 紅包 6 團圓盤 7 燈籠 8 金龍頭(百搭) 9 爆竹箱(分散)
  const PAY = [
    [40, 200, 1000], [30, 100, 500], [20, 80, 300], [20, 60, 200],
    [10, 30, 100], [10, 30, 100], [8, 20, 80], [8, 20, 80],
  ];
  const BASE_W = [4, 5, 6, 7, 10, 11, 12, 12];
  const SCAT_W = 2.2, WILD_W = 2.444;
  const FREE_SPINS = 10, FREE_MULT = T.fm || 3, FREE_CAP = 50, RESPIN_MULT = T.rm || 2, FREE_WILD_BONUS = T.fwb || 3;
  // 各版本只差在賠率倍率（由模擬調校）
  const PS96 = 0.8249; // 參考賠率倍率（預設模型用）
  const VERSIONS = { 92: 0.7784, 93: 0.7865, 94: 0.8068 };
  const LINES = [
    [0,0,0,0,0],[1,1,1,1,1],[2,2,2,2,2],[3,3,3,3,3],
    [0,1,2,1,0],[1,2,3,2,1],[2,1,0,1,2],[3,2,1,2,3],
    [0,0,1,0,0],[1,1,2,1,1],[2,2,3,2,2],[1,1,0,1,1],[2,2,1,2,2],[3,3,2,3,3],
    [0,1,1,1,0],[1,2,2,2,1],[2,3,3,3,2],[1,0,0,0,1],[2,1,1,1,2],[3,2,2,2,3],
    [0,1,0,1,0],[1,2,1,2,1],[2,3,2,3,2],[1,0,1,0,1],[2,1,2,1,2],[3,2,3,2,3],
    [0,0,1,2,2],[1,1,2,3,3],[2,2,1,0,0],[3,3,2,1,1],
    [0,1,2,3,3],[3,2,1,0,0],[0,0,0,1,2],[3,3,3,2,1],
    [1,0,1,2,1],[2,3,2,1,2],[0,1,1,2,3],[3,2,2,1,0],
    [1,1,0,0,0],[2,2,3,3,3],
  ];

  // 加碼倍數：主遊戲中獎時有機率整轉再乘一次（所有玩家同一套機率）
  const BOOST_P = T.bp != null ? T.bp : 0.035, BOOST_M = T.bm || [2, 3, 5, 10, 15, 20, 30, 50, 100], BOOST_W = T.bw || [50, 30, 15, 5];
  // 加碼時挑「讓這一轉至少達到 10 倍」的最小倍數（單位：總押注；u = 換算成總押注倍數的分母）
  const pickBoostFor = (w, u) => { for (const m of BOOST_M) if (w * m / u >= 10) return m; return BOOST_M[BOOST_M.length - 1]; };
  const pickBoost = rng => { let t = 0; for (const w of BOOST_W) t += w; let y = rng() * t; for (let i = 0; i < BOOST_W.length; i++) { y -= BOOST_W[i]; if (y < 0) return BOOST_M[i]; } return BOOST_M[0]; };
  // ps：賠率倍率，各版本只差在這個值
  function makeModel(wildW, scatW, ps) {
    if (scatW == null) scatW = SCAT_W; if (wildW == null) wildW = WILD_W;
    const cols = [];
    for (let c = 0; c < COLS; c++) {
      const w = BASE_W.slice();
      w.push(c === 1 || c === 3 ? wildW : 0);
      w.push(c >= 1 && c <= 3 ? scatW : 0);
      let t = 0; const cum = w.map(x => (t += x));
      cols.push({ cum, total: t });
    }
    cols.ps = ps || PS96;
    return cols;
  }
  function draw(col, rng) {
    const x = rng() * col.total, cum = col.cum;
    for (let i = 0; i < cum.length; i++) if (x < cum[i]) return i;
    return 7;
  }
  // featured >= 0：重轉時該符號放大、直向佔兩格
  function spinGrid(model, rng, featured) {
    const g = [];
    for (let c = 0; c < COLS; c++) {
      const col = new Array(ROWS);
      for (let r = 0; r < ROWS; r++) {
        const s = draw(model[c], rng);
        col[r] = s;
        if (s === featured && r + 1 < ROWS) { col[r + 1] = s; r++; }
      }
      g.push(col);
    }
    return g;
  }
  function evalGrid(g, k = 1) {
    const wins = []; let total = 0, best = -1;
    for (let l = 0; l < LINES.length; l++) {
      const ln = LINES[l], s = g[0][ln[0]];
      let n = 1;
      while (n < COLS) { const x = g[n][ln[n]]; if (x === s || x === WILD) n++; else break; }
      if (n >= 3) {
        const pay = PAY[s][n - 3] * k;
        wins.push({ line: l, sym: s, count: n, pay });
        total += pay;
        if (best < 0 || s < best) best = s;
      }
    }
    let scat = 0;
    for (let c = 1; c <= 3; c++) for (let r = 0; r < ROWS; r++) if (g[c][r] === SCAT) scat++;
    return { wins, total, best, scat };
  }
  // 一整局：主遊戲 → 中獎重轉一次 → 免費遊戲。回傳每一步與總贏分（單位：每線押注）
  function playRound(model, rng, force, freeModel, opts) {
    freeModel = freeModel || model;
    const steps = []; let total = 0, freeLeft = 0, freeAwarded = 0;
    const award = () => { const n = Math.min(FREE_SPINS, FREE_CAP - freeAwarded); freeLeft += n; freeAwarded += n; return n; };
    let g = spinGrid(model, rng, -1);
    if (force === 'free') { g[1][0] = SCAT; g[2][1] = SCAT; g[3][2] = SCAT; }
    let e = evalGrid(g, model.ps);
    let st = { type: 'base', grid: g, wins: e.wins, win: e.total, scat: e.scat, freeAwarded: 0 };
    if (e.total > 0 && rng() < BOOST_P) { st.boost = T.bdyn === 0 ? pickBoost(rng) : pickBoostFor(e.total, LINES.length); st.win = e.total * st.boost; }
    if (e.scat >= 3) st.freeAwarded = award();
    steps.push(st); total += st.win;
    if (e.total > 0) {
      const f = e.best;
      g = spinGrid(model, rng, f); e = evalGrid(g, model.ps);
      st = { type: 'respin', featured: f, grid: g, wins: e.wins, win: e.total * RESPIN_MULT, scat: e.scat, freeAwarded: 0 };
      if (e.scat >= 3) st.freeAwarded = award();
      steps.push(st); total += st.win;
    }
    const fmul = opts && freeLeft > 0 ? (opts.mult || FREE_MULT) : FREE_MULT;
    if (opts && freeLeft > 0) { freeLeft = freeAwarded = opts.spins || FREE_SPINS; steps[0].freeAwarded = freeLeft; steps[0].buyMult = fmul; } // 購買特色的加強版免費遊戲
    while (freeLeft > 0) {
      freeLeft--;
      const ft = opts && opts.lion ? Math.floor(rng() * 4) : -1; // 醒獅連轉：每一轉都有一種大符號放大佔兩格
      g = spinGrid(freeModel, rng, ft); e = evalGrid(g, freeModel.ps);
      st = { type: 'free', grid: g, wins: e.wins, win: e.total * fmul, scat: e.scat, freeAwarded: 0 }; if (ft >= 0) st.featured = ft;
      if (e.scat >= 3) st.freeAwarded = award();
      st.left = freeLeft;
      steps.push(st); total += st.win;
    }
    return buyFinish({ steps, total }, steps.reduce((a, s) => a + (s.type === 'free' ? s.win : 0), 0), opts, rng);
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
  // 彩金：每一級每押 1 幣的觸發機率 = 1/W；提撥 c；底額 seed
  const JP = [
    { id: 'grand', name: 'GRAND', seed: 1000000, W: 400000000, c: 0.0025 },
    { id: 'major', name: 'MAJOR', seed: 100000, W: 40000000, c: 0.0025 },
    { id: 'minor', name: 'MINOR', seed: 10000, W: 4000000, c: 0.0025 },
    { id: 'mini', name: 'MINI', seed: 2000, W: 800000, c: 0.0025 },
  ];
  const JP_RTP = JP.reduce((a, j) => a + j.c + j.seed / j.W, 0);
  function jackpotCheck(bet, rng) {
    for (let i = 0; i < JP.length; i++) if (rng() < bet / JP[i].W) return i;
    return -1;
  }
  // 12 個紅包（每級 3 個）的揭曉順序，保證 tier 先湊滿 3 個
  function pickSequence(tier, rng) {
    const a = [0,0,0,1,1,1,2,2,2,3,3,3];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    const cnt = [0,0,0,0]; let first = -1, at = 0;
    for (let i = 0; i < a.length; i++) if (++cnt[a[i]] === 3) { first = a[i]; at = i; break; }
    const seq = a.map(x => (x === first ? tier : x === tier ? first : x));
    return seq.slice(0, at + 1);
  }
  return { PS96, BOOST_M, WILD_W, COLS, ROWS, WILD, SCAT, PAY, LINES, VERSIONS, FREE_SPINS, FREE_MULT, RESPIN_MULT, FREE_WILD_BONUS, JP, JP_RTP,
    makeModel, spinGrid, evalGrid, playRound, jackpotCheck, pickSequence };
})();
const BUYS = [
  { x: 100, r96: 0.925, ps: 0.848, name: '財神補庫', img: 'ingot', lines: ['免費遊戲 10 次'], opts: { spins: 10, mult: 20 } },
  { x: 200, r96: 0.93, ps: 0.8047, name: '醒獅連轉', img: 'lion', lines: ['免費遊戲 10 次', '每一轉醒獅採青'], opts: { spins: 10, mult: 39, lion: 1 } },
  { x: 500, r96: 0.935, ps: 0.6555, name: '財神滿庫', img: 'chest', lines: ['免費遊戲 15 次'], opts: { spins: 15, mult: 72, tiers: [1, 2, 10], tw: [94, 4, 2], cap: 320000, floor: 4000 } }];
export { ENGINE, BUYS };
