// 由 dopeslot/catgirls/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const ENGINE = (() => {
  const T = (typeof process !== 'undefined' && process.env && process.env.TUNE) ? JSON.parse(process.env.TUNE) : {};
  const COLS = 5, ROWS = 3, BELL = 10, NSYM = 10, NL = 10;
  // 0 黑貓 1 暹羅 2 布偶 3 橘貓 4 波斯 5 A 6 K 7 Q 8 J 9 10；賠率 × 每線押注（總押注 ÷ 10），2、3、4、5 個
  const PAY = T.pay || [
    [10, 100, 1000, 5000], [5, 40, 400, 2000], [5, 30, 100, 750], [5, 30, 100, 750], [0, 20, 80, 300],
    [0, 15, 40, 150], [0, 15, 40, 150], [0, 5, 25, 100], [0, 5, 25, 100], [0, 5, 25, 100],
  ];
  const LINES = [[1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],[1,0,0,0,1],[1,2,2,2,1],[0,0,1,2,2],[2,2,1,0,0],[1,2,1,0,1]];
  const BASE_W = T.bw || [2, 3, 4, 4, 5, 8, 8, 9, 9, 9];
  const BELL_W = T.bellw != null ? T.bellw : 1.4, BELL_W_FREE = T.bellwf != null ? T.bellwf : 1.25;
  const FREE_BW = T.fbw || [3, 4, 5, 5, 6, 7, 7, 8, 8, 8];
  const SCAT_PAY = { 3: 2, 4: 20, 5: 200 }, FREE_SPINS = 10, RETRIGGER = 10;
  const MAX_WIN = 10000;
  const BOOST_P = T.bp != null ? T.bp : 0.05, BOOST_M = [2, 3, 5, 10, 15, 20, 30, 50, 100];
  const pickBoostFor = w => { for (const m of BOOST_M) if (w * m >= 10) return m; return 100; };
  const PS96 = 1;
  const VERSIONS = T.vers || { 92: 1.02, 93: 1.031, 94: 1.042 };

  function makeModel(opt) {
    opt = opt || {};
    const cols = [];
    for (let c = 0; c < COLS; c++) {
      const w = (opt.bw || BASE_W).slice(); w.push(opt.bellW != null ? opt.bellW : BELL_W);
      let t = 0; const cum = w.map(x => (t += x)); cols.push({ cum, total: t });
    }
    cols.ps = opt.ps || PS96;
    return cols;
  }
  function draw(col, rng) { const x = rng() * col.total, cum = col.cum; for (let i = 0; i < cum.length; i++) if (x < cum[i]) return i; return 5; }
  function spinGrid(model, rng) { const g = []; for (let c = 0; c < COLS; c++) { const col = []; for (let r = 0; r < ROWS; r++) col.push(draw(model[c], rng)); g.push(col); } return g; }
  // 線獎：由最左起連續；金貓鈴可代替任何符號；只有高分（黑貓、暹羅、布偶、橘貓）兩個就中
  function evalGrid(g, ps) {
    const wins = []; let total = 0;
    for (let l = 0; l < NL; l++) {
      const ln = LINES[l]; let best = null;
      for (let s = 0; s < NSYM; s++) {
        let n = 0; while (n < COLS) { const x = g[n][ln[n]]; if (x === s || x === BELL) n++; else break; }
        if (n >= 2 && PAY[s][n - 2] > 0) { const pay = PAY[s][n - 2] / NL * ps; if (!best || pay > best.pay) best = { line: l, sym: s, count: n, pay }; }
      }
      if (best) {
        // 整條都是金貓鈴時算最高分的符號
        wins.push(best); total += best.pay;
      }
    }
    let scat = 0; for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (g[c][r] === BELL) scat++;
    return { wins, total, scat };
  }
  // 變身貓：出現在幾行就擴展幾行，10 條線全部結算（不必相鄰）
  function expandWin(g, s, ps) {
    const reels = []; for (let c = 0; c < COLS; c++) if (g[c].includes(s)) reels.push(c);
    const n = reels.length; if (n < 2 || PAY[s][n - 2] <= 0) return { reels, pay: 0, n };
    return { reels, n, pay: PAY[s][n - 2] * ps };
  }
  function spinOne(model, rng, type, exp, force) {
    const g = spinGrid(model, rng);
    if (force === 'free') for (let c = 0; c < 3; c++) g[c * 2][Math.floor(rng() * ROWS)] = BELL;
    if (force === 'big') for (let c = 0; c < 4; c++) g[c][1] = 0;
    if (force === 'five') { const s = Math.floor(rng() * 5); for (let c = 0; c < 5; c++) g[c][1] = s; }
    const ev = evalGrid(g, model.ps), sp = { type, g, wins: ev.wins, win: ev.total, scat: ev.scat };
    sp.scatPay = ev.scat >= 3 ? SCAT_PAY[Math.min(5, ev.scat)] * model.ps : 0;
    if (exp) { sp.exp = []; for (const s of exp) { const e = expandWin(g, s, model.ps); if (e.pay > 0) { e.sym = s; sp.exp.push(e); sp.win += e.pay; } } }
    return sp;
  }
  function pickExp(rng, k) { const pool = [0, 1, 2, 3, 4], out = []; const w = T.ew || [10, 14, 18, 18, 22];
    while (out.length < k) { let t = 0; pool.forEach((s, i) => { if (!out.includes(s)) t += w[i]; }); let y = rng() * t; for (let i = 0; i < pool.length; i++) { if (out.includes(pool[i])) continue; y -= w[i]; if (y < 0) { out.push(pool[i]); break; } } }
    return out; }
  function playRound(model, rng, force, freeModel, opts) {
    const spins = []; let total = 0, left = 0, awarded = 0, exp = null;
    if (!opts) {
      const b = spinOne(model, rng, 'base', null, force);
      if (b.win >= 0.1 && (rng() < BOOST_P || force === 'big')) { b.boost = pickBoostFor(b.win); b.win *= b.boost; }
      b.win += b.scatPay; spins.push(b); total += b.win;
      if (b.scat >= 3) { left = awarded = b.freeAwarded = FREE_SPINS; }
    } else { left = awarded = opts.spins; spins.push({ type: 'buy', win: 0, freeAwarded: left }); }
    if (left) { exp = pickExp(rng, opts && opts.exp2 ? 2 : 1); spins[0].pick = exp; }
    let freeWin = 0;
    while (left > 0 && total < (opts && opts.cap ? Infinity : MAX_WIN)) {
      left--; const sp = spinOne(freeModel, rng, 'free', exp); sp.win += sp.scatPay;
      if (sp.scat >= 3) { left += RETRIGGER; sp.retrig = RETRIGGER; }
      sp.left = left; spins.push(sp); total += sp.win; freeWin += sp.win;
    }
    if (opts && opts.cap) return buyFinish({ spins, total, exp }, freeWin, opts, rng);
    const capped = total > MAX_WIN;
    return { spins, total: capped ? MAX_WIN : total, capped, exp };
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
  return { COLS, ROWS, BELL, NSYM, NL, PAY, LINES, SCAT_PAY, FREE_SPINS, RETRIGGER, MAX_WIN, PS96, VERSIONS, BOOST_M, BELL_W_FREE, FREE_BW,
    makeModel, spinGrid, evalGrid, expandWin, playRound };
})();
const BUYS = [
  { x: 100, ps: 1.81, name: '貓娘派對', img: 'girl3', lines: ['免費遊戲 10 次'], opts: { spins: 10 } },
  { x: 200, ps: 1.93, name: '雙倍變身', img: 'girl2', lines: ['免費遊戲 10 次', '選出兩隻變身貓'], opts: { spins: 10, exp2: 1 } },
  { x: 500, ps: 4.97, name: '貓后寵愛', img: 'girl0', lines: ['免費遊戲 15 次'], opts: { spins: 15, tiers: [1, 2, 8], tw: [92, 5, 3], cap: 10000 } }];
export { ENGINE, BUYS };
