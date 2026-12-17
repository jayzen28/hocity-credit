// 由 dopeslot/gummie/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// Gummie Party 三消老虎機數學引擎（官網試玩與信用盤共用，不要放畫面的東西）
// 盤面 7×7。直或橫 3 顆以上同色連線＝中獎；中獎糖消除，上方掉落補位、頂端補新糖，再判（連鎖）。
// 一般遊戲：連鎖第 n 輪贏分 ×n。4 連→條紋糖（清整排/整列）、L/T→炸彈糖（3×3）、5 連以上→彩虹糖（清同色）。
// 特殊糖被消除時觸發，被它清掉的糖每顆付該色 3 連賠率的 1/3。
// Scatter（彩虹棒棒糖）3/4/5+ 顆 → 免費遊戲 10/12/15 次；免費遊戲中再 3 顆 +5 次。
// 免費遊戲：沒有連鎖倍數，改「糖霜倍數格」：格子第一次被中獎消除 → 標記（x1），之後每次在這格中獎消除再翻倍，最高 x128，
//   整段免費遊戲保留。一條連線的贏分 × 線上所有倍數格加總（沒有倍數格則 ×1）。
// RTP 控制：原始設計（q=0）每注返還約 2.2 倍、中獎率 88%；目標 RTP 用「空轉機率」q 調：每局以機率 q 直接開一個不中獎也沒 Scatter 的盤面。
//   免費遊戲內每一轉也用同樣方法，讓購買免費遊戲（100 倍）的返還率也等於目標。
export const N = 7;
export const NSYM = 6;           // 0~2 低分、3~5 高分
export const SCAT = 6;
export const BUY_COST = 100;
export const MAX_WIN = 10000;
export const BASE_RTP = 0.96;
// 賠率（押注倍數）：[3 連, 4 連, 5 連, 6 連, 7 連]
export let PAY = [
  [0.15, 0.3, 0.8, 2, 5],
  [0.2, 0.4, 1, 2.5, 6],
  [0.25, 0.5, 1.25, 3, 8],
  [0.4, 0.75, 2, 5, 12],
  [0.5, 1, 2.5, 6, 20],
  [0.75, 1.5, 4, 10, 30],
];
export let W_BASE = [24, 22, 20, 15, 12, 9, 0.85];   // 一般遊戲出現權重（最後一個是 Scatter）
export let W_FS = [24, 22, 20, 15, 12, 9, 0.8];
export const FS_AWARD = n => (n >= 5 ? 15 : n === 4 ? 12 : 10);
export const FS_RETRIG = 5;
export const SPOT_MAX = 128;
export let SPOT_FIRST = 2;

function pick(w, rnd) { let s = 0; for (const x of w) s += x; let r = rnd() * s; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return w.length - 1; }
const cellOf = (s) => ({ s, sp: null }); // sp: 'h' 'v' 'b' 'c'
function cloneGrid(g) { return g.map(col => col.map(c => c && { s: c.s, sp: c.sp })); }
// 盤面以「欄」存：g[c][r]，r=0 在最上面
function genGrid(w, rnd) { const g = []; for (let c = 0; c < N; c++) { g.push([]); for (let r = 0; r < N; r++) g[c].push(cellOf(pick(w, rnd))); } return g; }
const colorOf = (x) => (x && x.s < NSYM ? x.s : -1);

function findRuns(g) {
  const runs = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N;) {
    const t = colorOf(g[c][r]); let e = c + 1; if (t >= 0) while (e < N && colorOf(g[e][r]) === t) e++;
    if (t >= 0 && e - c >= 3) runs.push({ d: 'h', s: t, cells: Array.from({ length: e - c }, (_, i) => [c + i, r]) });
    c = e;
  }
  for (let c = 0; c < N; c++) for (let r = 0; r < N;) {
    const t = colorOf(g[c][r]); let e = r + 1; if (t >= 0) while (e < N && colorOf(g[c][e]) === t) e++;
    if (t >= 0 && e - r >= 3) runs.push({ d: 'v', s: t, cells: Array.from({ length: e - r }, (_, i) => [c, r + i]) });
    r = e;
  }
  return runs;
}
function groupRuns(runs) {
  const groups = [];
  for (const run of runs) {
    const keys = new Set(run.cells.map(([c, r]) => c * N + r));
    const hit = groups.filter(g => g.s === run.s && [...keys].some(k => g.keys.has(k)));
    const ng = { s: run.s, keys, runs: [run] };
    for (const h of hit) { h.keys.forEach(k => ng.keys.add(k)); ng.runs.push(...h.runs); groups.splice(groups.indexOf(h), 1); }
    groups.push(ng);
  }
  return groups;
}
const countScat = (g) => { let n = 0; for (const col of g) for (const x of col) if (x && x.s === SCAT) n++; return n; };
function mostColor(g) { const n = new Array(NSYM).fill(0); for (const col of g) for (const x of col) if (colorOf(x) >= 0) n[x.s]++; let b = 0; for (let i = 1; i < NSYM; i++) if (n[i] > n[b]) b = i; return b; }

// 跑完一整局的連鎖。回傳每一步給前端演出用。
// spots：免費遊戲的倍數格（長度 N*N 的陣列，0＝沒有，1＝已標記 x1，2,4,…）；一般遊戲傳 null。
function cascade(g, fill, spots) {
  const steps = []; let total = 0; let round = 0;
  for (;;) {
    const runs = findRuns(g); if (!runs.length) break;
    round++;
    const groups = groupRuns(runs);
    const wins = []; const clear = new Map(); const creates = [];
    for (const run of runs) {
      const len = Math.min(run.cells.length, 7); let pay = PAY[run.s][len - 3];
      let mult = 1;
      if (spots) { let sm = 0; for (const [c, r] of run.cells) { const v = spots[c * N + r]; if (v >= 2) sm += v; } if (sm > 0) mult = sm; }
      else mult = round;
      wins.push({ s: run.s, cells: run.cells, len, pay, mult, win: pay * mult });
      total += pay * mult;
      for (const [c, r] of run.cells) clear.set(c * N + r, [c, r]);
    }
    for (const gr of groups) {
      const maxLen = Math.max(...gr.runs.map(r => r.cells.length));
      const hasH = gr.runs.some(r => r.d === 'h'), hasV = gr.runs.some(r => r.d === 'v');
      let sp = null; if (maxLen >= 5) sp = 'c'; else if (hasH && hasV) sp = 'b'; else if (maxLen === 4) sp = gr.runs[0].d === 'h' ? 'v' : 'h';
      if (!sp) continue;
      let at = null;
      if (sp === 'b') { const hr = gr.runs.find(r => r.d === 'h'), vr = gr.runs.find(r => r.d === 'v'); at = hr.cells.find(([a, b]) => vr.cells.some(([x, y]) => x === a && y === b)) || hr.cells[1]; }
      if (!at) { const lr = gr.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a)); at = lr.cells[Math.floor(lr.cells.length / 2)]; }
      creates.push({ c: at[0], r: at[1], s: gr.s, sp });
    }
    // 特殊糖連鎖觸發
    const fired = []; const q = [...clear.values()]; const seen = new Set();
    let extra = 0;
    while (q.length) {
      const [c, r] = q.shift(); const x = g[c][r]; const k = c * N + r;
      if (!x || !x.sp || seen.has(k)) continue; seen.add(k);
      const area = [];
      if (x.sp === 'h') for (let i = 0; i < N; i++) area.push([i, r]);
      if (x.sp === 'v') for (let i = 0; i < N; i++) area.push([c, i]);
      if (x.sp === 'b') for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (c + i >= 0 && c + i < N && r + j >= 0 && r + j < N) area.push([c + i, r + j]);
      let col = -1;
      if (x.sp === 'c') { col = mostColor(g); for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (colorOf(g[i][j]) === col) area.push([i, j]); }
      fired.push({ c, r, sp: x.sp, s: x.s, col, cells: area });
      for (const [a, b] of area) { const kk = a * N + b; if (!clear.has(kk) && g[a][b]) { clear.set(kk, [a, b]); q.push([a, b]); const y = g[a][b]; if (y.s < NSYM) { const v = PAY[y.s][0] / 3 * (spots ? 1 : round); extra += v; } } }
    }
    total += extra;
    // 免費遊戲倍數格
    let spotsAfter = null;
    if (spots) {
      for (const w0 of wins) for (const [c, r] of w0.cells) { const k = c * N + r; spots[k] = spots[k] === 0 ? SPOT_FIRST : Math.min(SPOT_MAX, Math.max(2, spots[k] * 2)); }
      spotsAfter = spots.slice();
    }
    // 消除＋生成特殊糖
    for (const [c, r] of clear.values()) g[c][r] = null;
    for (const cr of creates) g[cr.c][cr.r] = { s: cr.s, sp: cr.sp };
    // 掉落＋補新糖
    const falls = []; const fills = [];
    for (let c = 0; c < N; c++) {
      let wpos = N - 1;
      for (let r = N - 1; r >= 0; r--) { if (!g[c][r]) continue; if (r !== wpos) { g[c][wpos] = g[c][r]; g[c][r] = null; falls.push([c, r, wpos]); } wpos--; }
      for (let r = wpos; r >= 0; r--) { const x = cellOf(fill()); g[c][r] = x; fills.push([c, r, x.s]); }
    }
    steps.push({ round, wins, fired, extra, creates, cleared: [...clear.values()], falls, fills, spots: spotsAfter, grid: cloneGrid(g) });
    if (round > 60) break;
  }
  return { steps, total };
}
function deadGrid(w, rnd) { for (;;) { const g = genGrid(w, rnd); if (!findRuns(g).length && countScat(g) < 3) return g; } }


// ───── Stake 結果表編碼：一轉＝起始盤面 49 碼（欄優先，每碼 0~6）＋補糖序列；前端用 replaySpin 重跑出完全一樣的連鎖 ─────
export function encGrid(g) { let t = ''; for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) t += g[c][r].s; return t; }
export function replaySpin(enc, spots) {
  const g = []; for (let c = 0; c < N; c++) { g.push([]); for (let r = 0; r < N; r++) g[c].push(cellOf(+enc[c * N + r])); }
  const start = cloneGrid(g), sc = countScat(g); let i = N * N;
  const { steps, total } = cascade(g, () => { if (i >= enc.length) throw new Error('fill overrun'); return +enc[i++]; }, spots);
  if (i !== enc.length) throw new Error('fill leftover');
  return { start, steps, win: total, scat: sc, enc };
}
// 整局重跑：ev = { b: 一般轉編碼 或 null, f: [免費遊戲每轉編碼] } → 跟 play() 一樣的結構
export function replayRound(ev) {
  let base = null, total = 0, fs = null;
  if (ev.b) { base = replaySpin(ev.b, null); total += base.win; }
  if (ev.f && ev.f.length) {
    const spots = new Array(N * N).fill(0), spins = []; let t = 0;
    for (const e of ev.f) { const sp = replaySpin(e, spots); sp.add = sp.scat >= 3 ? FS_RETRIG : 0; t += sp.win; spins.push(sp); }
    fs = { spins, total: t }; total += t;
  }
  const capped = Math.min(total, MAX_WIN);
  return { base, fs, total: Math.round(capped * 100) / 100, capped: capped < total };
}

export function make(RTP_IN, opts = {}) {
  const RTP = RTP_IN == null ? BASE_RTP : RTP_IN;
  const qBase = opts.qBase != null ? opts.qBase : solveQbase(RTP);
  const qFs = opts.qFs != null ? opts.qFs : solveQfs(RTP);
  // 一轉（一般或免費遊戲內）
  function spinOnce(w, rnd, spots, q) {
    const g0 = rnd() < q ? deadGrid(w, rnd) : genGrid(w, rnd);
    const start = cloneGrid(g0);
    const sc = countScat(g0), rec = [];
    const { steps, total } = cascade(g0, () => { const x = pick(w, rnd); rec.push(x); return x; }, spots);
    return { start, steps, win: total, scat: sc, enc: encGrid(start) + rec.join('') };
  }
  function freeGames(n, rnd) {
    const spots = new Array(N * N).fill(0); const spins = []; let left = n, total = 0;
    while (left > 0 && spins.length < 200) {
      left--; const s = spinOnce(opts.wFs || W_FS, rnd, spots, qFs);
      let add = 0; if (s.scat >= 3) { add = FS_RETRIG; left += add; }
      s.add = add; total += s.win; spins.push(s);
      if (total >= MAX_WIN) break;
    }
    return { spins, total };
  }
  // 一局：回傳 { base, fs, total }（倍數，乘以押注就是贏分）
  function play(rnd, buy = false) {
    let base = null, total = 0, fs = null;
    if (!buy) { base = spinOnce(opts.wBase || W_BASE, rnd, null, qBase); total += base.win; if (base.scat >= 3) fs = freeGames(FS_AWARD(base.scat), rnd); }
    else fs = freeGames(10, rnd);
    if (fs) total += fs.total;
    const capped = Math.min(total, MAX_WIN);
    return { base, fs, total: Math.round(capped * 100) / 100, capped: capped < total, ev: { b: base ? base.enc : null, f: fs ? fs.spins.map(x => x.enc) : [] } };
  }
  return { play, freeGames, RTP, qBase, qFs };
}
// 由模擬量出的原始值（sim 量，改賠率或權重後要重量）：
// B＝一般遊戲單轉不空轉時平均返還（不含免費遊戲）；pTrig＝不空轉時觸發免費遊戲機率；
// K＝觸發的免費遊戲（10/12/15 次加權）平均÷10 次免費遊戲平均；FSQ＝免費遊戲空轉機率 q → 10 次免費遊戲平均倍數。
export const PARAMS = {
  B: 1.4072, pTrig: 0.007685, K: 1.062,
  FSQ: [[0, 135.53], [0.05, 116.09], [0.1, 102.17], [0.15, 89.09], [0.2, 76.63], [0.25, 65.24], [0.3, 55.43], [0.35, 46.88], [0.4, 39.69], [0.45, 32.42], [0.5, 26.91]],
};
// 讓購買免費遊戲（100 倍）的平均返還＝RTP：在 FSQ 表上內插出 q
function solveQfs(RTP) {
  const want = BUY_COST * RTP, T = PARAMS.FSQ;
  if (want >= T[0][1]) return 0;
  for (let i = 1; i < T.length; i++) if (want >= T[i][1]) { const [q0, v0] = T[i - 1], [q1, v1] = T[i]; return q0 + (q1 - q0) * (v0 - want) / (v0 - v1); }
  return T[T.length - 1][0];
}
// 一般遊戲：每注返還 ≈ (1-q)×(B + pTrig×K×100×RTP)＝RTP
function solveQbase(RTP) { const R0 = PARAMS.B + PARAMS.pTrig * PARAMS.K * BUY_COST * RTP; return Math.max(0, 1 - RTP / R0); }

// ---- 信用盤 ----
export const ENGINE = { M: make(BASE_RTP) };
export const BUYS = [{ x: BUY_COST, name: '免費遊戲' }];
