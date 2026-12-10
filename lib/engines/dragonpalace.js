// 由 dopeslot/dragonpalace/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const ENGINE = (() => {
  const T = (typeof process !== 'undefined' && process.env && process.env.TUNE) ? JSON.parse(process.env.TUNE) : {};
  const COLS = 5, ROWS = 3, WILD = 9, PEARL = 10, NSYM = 9, MAX_ROWS = 6;
  // 0 金龍 1 神龜 2 珊瑚寶冠 3 海螺 4 A 5 K 6 Q 7 J 8 10；賠率 × 每線押注（總押注 ÷ 25）
  const PAY = T.pay || [
    [70, 275, 1400], [55, 205, 690], [41, 138, 410], [33, 110, 330],
    [14, 41, 165], [14, 41, 165], [11, 33, 138], [11, 33, 138], [9, 28, 110],
  ];
  const NL = 25;
  const LINES = [
    [1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],
    [0,0,1,2,2],[2,2,1,0,0],[1,0,0,0,1],[1,2,2,2,1],[0,1,1,1,0],
    [2,1,1,1,2],[1,0,1,2,1],[1,2,1,0,1],[0,1,0,1,0],[2,1,2,1,2],
    [1,1,0,1,1],[1,1,2,1,1],[0,0,2,0,0],[2,2,0,2,2],[0,2,0,2,0],
    [2,0,2,0,2],[1,0,2,0,1],[1,2,0,2,1],[0,2,2,2,0],[2,0,0,0,2],
  ];
  const BASE_W = T.bw || [3, 4, 5, 6, 9, 9, 10, 10, 11];
  const WILD_W = T.ww != null ? T.ww : 1.4, PEARL_W = T.pw != null ? T.pw : 10;
  // 珍珠：數字 = 總押注的倍數；J1–J3 = MINI / MINOR / MAJOR；D = 龍珠（收下盤上所有珍珠）；X = 擴格珠（盤面長一排）
  const PV = T.pv || [1, 2, 3, 5, 8, 10, 15, 20, 25, 50, 100];
  const PV_W = T.pvw || [300, 260, 190, 130, 70, 50, 26, 15, 10, 4, 1.2];
  const JP = [{ name: 'MINI', x: 10 }, { name: 'MINOR', x: 25 }, { name: 'MAJOR', x: 100 }, { name: 'GRAND', x: 1000 }];
  const SPEC_W = T.sw || { J1: 14, J2: 4, J3: 0.6, D: 10, X: 25 }; // 相對於 PV_W 總和 1056.2
  const HW_P = T.hp != null ? T.hp : 0.065, HW_RESPINS = 3, HW_TRIGGER = 6;
  const MAX_WIN = 10000;
  const BOOST_P = T.bp != null ? T.bp : 0.07, BOOST_M = [2, 3, 5, 10, 15, 20, 30, 50, 100];
  const pickBoostFor = w => { for (const m of BOOST_M) if (w * m >= 10) return m; return 100; };
  const PS96 = 1;
  const VERSIONS = T.vers || { 92: 1.084, 93: 1.096, 94: 1.108 };

  function makeModel(opt) {
    opt = opt || {};
    const cols = [];
    for (let c = 0; c < COLS; c++) {
      const w = BASE_W.slice(); w.push(c >= 1 && c <= 3 ? (opt.wildW != null ? opt.wildW : WILD_W) : 0); w.push(opt.pearlW != null ? opt.pearlW : PEARL_W);
      let t = 0; const cum = w.map(x => (t += x)); cols.push({ cum, total: t });
    }
    cols.ps = opt.ps || PS96; cols.hp = opt.hp != null ? opt.hp : HW_P; cols.pvMin = opt.pvMin || 0;
    return cols;
  }
  const wpick = (rng, items, weights) => { let t = 0; for (const w of weights) t += w; let y = rng() * t; for (let i = 0; i < items.length; i++) { y -= weights[i]; if (y < 0) return items[i]; } return items[0]; };
  const SPEC_K = Object.keys(SPEC_W), SPEC_V = Object.values(SPEC_W);
  // 抽一顆珍珠：{ v: 倍數 } / { j: 0..2 } / { d: 1 } / { x: 1 }
  function pearl(rng, model, noSpecial, noX) {
    const pvTot = PV_W.reduce((a, b) => a + b, 0), spTot = noSpecial ? 0 : SPEC_V.reduce((a, b, i) => a + (noX && SPEC_K[i] === 'X' ? 0 : b), 0);
    if (rng() * (pvTot + spTot) < pvTot) { const lo = model && model.pvMin || 0; return { v: wpick(rng, PV.slice(lo), PV_W.slice(lo)) }; }
    const k = wpick(rng, SPEC_K, SPEC_V.map((w, i) => (noX && SPEC_K[i] === 'X' ? 0 : w)));
    return k === 'D' ? { d: 1, v: 0 } : k === 'X' ? { x: 1, v: 1 } : { j: +k[1] - 1 };
  }
  function draw(col, rng) { const x = rng() * col.total, cum = col.cum; for (let i = 0; i < cum.length; i++) if (x < cum[i]) return i; return 4; }
  function spinGrid(model, rng) {
    const g = [], pv = [];
    for (let c = 0; c < COLS; c++) { const col = [], pc = []; for (let r = 0; r < ROWS; r++) { const s = draw(model[c], rng); col.push(s); pc.push(s === PEARL ? pearl(rng, model, true) : null); } g.push(col); pv.push(pc); }
    return { g, pv };
  }
  function evalGrid(g, ps) {
    const wins = []; let total = 0;
    for (let l = 0; l < LINES.length; l++) {
      const ln = LINES[l]; let s = g[0][ln[0]], n = 1;
      if (s === PEARL) continue;
      if (s === WILD) { for (let c = 1; c < COLS; c++) { const x = g[c][ln[c]]; if (x !== WILD) { s = x; break; } } if (s === WILD || s === PEARL) continue; }
      while (n < COLS) { const x = g[n][ln[n]]; if (x === s || x === WILD) n++; else break; }
      if (n >= 3) { const pay = PAY[s][n - 3] / NL * ps; wins.push({ line: l, sym: s, count: n, pay }); total += pay; }
    }
    return { wins, total };
  }
  // 龍宮重轉：cells[c][r] = 珍珠或 null；回傳每一次重轉落下的新珍珠
  function holdWin(model, rng, start, rows0) {
    let rows = rows0 || ROWS; const cells = [];
    for (let c = 0; c < COLS; c++) { cells.push(new Array(MAX_ROWS).fill(null)); for (let r = 0; r < ROWS; r++) if (start[c][r]) cells[c][r] = start[c][r]; }
    const rounds = []; let left = HW_RESPINS;
    const full = () => { for (let c = 0; c < COLS; c++) for (let r = 0; r < rows; r++) if (!cells[c][r]) return false; return true; };
    while (left > 0 && !full()) {
      left--; const add = [];
      for (let c = 0; c < COLS; c++) for (let r = 0; r < rows; r++) if (!cells[c][r] && rng() < model.hp) { const p = pearl(rng, model, false, rows >= MAX_ROWS); cells[c][r] = p; add.push({ c, r, p }); }
      const ev = { add, collect: [], grow: 0 };
      // 擴格珠：盤面往上長一排（新排在最上面，所以既有珍珠往下移一排）
      for (const a of add) if (a.p.x && rows < MAX_ROWS) { for (let c = 0; c < COLS; c++) { for (let r = rows; r > 0; r--) cells[c][r] = cells[c][r - 1]; cells[c][0] = null; } add.forEach(b => { b.r++; }); rows++; ev.grow++; }
      // 龍珠：把盤上其他珍珠的數字加總收進自己
      for (const a of add) if (a.p.d) { let s = 0; for (let c = 0; c < COLS; c++) for (let r = 0; r < rows; r++) { const q = cells[c][r]; if (q && q !== a.p && q.v) s += q.v; if (q && q !== a.p && q.j != null) s += JP[q.j].x; } a.p.v = s; ev.collect.push({ c: a.c, r: a.r, v: s }); }
      if (add.length) left = HW_RESPINS;
      ev.left = left; ev.rows = rows; ev.snap = cells.map(col => col.slice(0, rows).map(q => q ? Object.assign({}, q) : null)); rounds.push(ev);
    }
    let sum = 0, grand = full();
    for (let c = 0; c < COLS; c++) for (let r = 0; r < rows; r++) { const q = cells[c][r]; if (!q) continue; sum += q.j != null ? JP[q.j].x : q.v; }
    if (grand) sum += JP[3].x;
    return { rounds, cells, rows, sum: sum * model.ps, grand, raw: sum };
  }
  const countPearls = st => { let n = 0; for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (st.g[c][r] === PEARL) n++; return n; };
  // 購買：直接把起始珍珠放好
  function seedStart(rng, model, n) {
    const st = spinGrid(model, rng), pos = [];
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) pos.push([c, r]);
    for (let i = pos.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pos[i], pos[j]] = [pos[j], pos[i]]; }
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (st.g[c][r] === PEARL) { st.g[c][r] = 4 + Math.floor(rng() * 5); st.pv[c][r] = null; }
    for (let i = 0; i < n; i++) { const [c, r] = pos[i]; st.g[c][r] = PEARL; st.pv[c][r] = pearl(rng, model, true); }
    return st;
  }
  function playRound(model, rng, force, hwModel, opts) {
    let st;
    if (opts) st = seedStart(rng, model, opts.start || 6);
    else {
      st = spinGrid(model, rng);
      if (force === 'free') { const t = seedStart(rng, model, 6); st = t; }
      if (force === 'big') for (let i = 0; i < 3; i++) st.g[i][1] = 0;
    }
    const ev = evalGrid(st.g, model.ps); const base = { type: opts ? 'buy' : 'base', g: st.g, pv: st.pv, wins: opts ? [] : ev.wins, win: opts ? 0 : ev.total };
    if (!opts && base.win >= 0.1 && (rng() < BOOST_P || force === 'big')) { base.boost = pickBoostFor(base.win); base.win *= base.boost; }
    let total = base.win; const spins = [base];
    if (countPearls(st) >= HW_TRIGGER) {
      const hw = holdWin(hwModel || model, rng, st.pv, opts && opts.rows0);
      hw.type = 'hw'; spins.push(hw); total += hw.sum;
      if (opts && opts.cap) return buyFinish({ spins, total }, hw.sum, opts, rng);
    }
    const capped = total > MAX_WIN;
    return { spins, total: capped ? MAX_WIN : total, capped };
  }
  function buyFinish(r, featWin, opts, rng) {
    if (!opts || !opts.tiers) return r;
    let y = rng() * opts.tw.reduce((a, b) => a + b, 0), t = opts.tiers[0];
    for (let i = 0; i < opts.tiers.length; i++) { y -= opts.tw[i]; if (y < 0) { t = opts.tiers[i]; break; } }
    r.tier = t; r.preTier = r.total; r.total += featWin * (t - 1); r.raw = r.total;
    if (opts.cap && r.total > opts.cap) { r.total = opts.cap; r.capped = true; }
    if (opts.floor && r.total < opts.floor) { r.total = opts.floor; r.floored = true; }
    return r;
  }
  return { COLS, ROWS, MAX_ROWS, WILD, PEARL, NSYM, PAY, NL, LINES, PV, JP, HW_RESPINS, HW_TRIGGER, MAX_WIN, PS96, VERSIONS, BOOST_M,
    makeModel, spinGrid, evalGrid, holdWin, playRound, pearl };
})();
const BUYS = [
  { x: 100, ps: 1.49, hp: 0.08, name: '龍宮尋寶', img: 'pearl', lines: ['直接進龍宮重轉', '起始 6 顆珍珠'], opts: { start: 6 } },
  { x: 200, ps: 2.79, hp: 0.08, name: '珍珠滿倉', img: 'dpearl', lines: ['直接進龍宮重轉', '起始 8 顆珍珠'], opts: { start: 8 } },
  { x: 500, ps: 3.26, hp: 0.08, name: '龍王賜寶', img: 'wild', lines: ['直接進龍宮重轉', '盤面 5 × 5'], opts: { start: 6, rows0: 5, tiers: [1, 3, 10], tw: [90, 7, 3], cap: 10000 } }];
export { ENGINE, BUYS };
