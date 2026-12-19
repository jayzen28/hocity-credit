// 由 dopeslot/forge/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// 雷神鍛造廠 數學引擎（官網試玩與信用盤共用，不放畫面的東西）
// 盤面：鐵砧剪影 29 格，畫在 8 欄格子上，由上到下每列的欄範圍見 ROWS。
// 中獎：5 格以上上下左右相連的同符號（百搭可接任何符號）。
// 重鑄：每個中獎群組付分後被錘子砸碎，群組中心那格「重鑄」成高一級符號（最高級→百搭），其餘格消失，
//       上方符號往下掉、頂端補新符號，再判（連鎖）。同一局可以一直重鑄升級。
// Scatter（燒紅鐵砧）3/4/5+ → 免費遊戲 10/12/15 次；免費遊戲中 3 個以上 +5 次。
// 免費遊戲「鍛造倍數」：每重鑄 1 次倍數 +1，該轉贏分 × 倍數（1+累積重鑄次數），整段免費遊戲累積不歸零（最高 x100）。
// RTP 控制：每局以機率 q 開「不中獎也沒 Scatter」的盤面；免費遊戲每轉用 qFs，讓購買免費遊戲的返還也等於目標。
export const COLS = 8;
export const ROWS = [[0, 7], [1, 7], [3, 6], [3, 6], [2, 7]]; // 每列 [起欄, 迄欄]，共 8+7+4+4+6=29 格
export const NLOW = 5, NHIGH = 4, NSYM = 9;   // 0~4 低分、5~8 高分
export const WILD = 9, SCAT = 10;
export const BUY_COST = 100;
export const MAX_WIN = 10000;
export const BASE_RTP = 0.96;
export const MIN_CLUSTER = 5;
// 賠率（押注倍數）：群組大小 5,6,7,8,9,10,11,12+
export let PAY = [
  [0.8, 1.2, 1.6, 2.4, 3.1, 4.7, 6.3, 11.8],
  [0.9, 1.4, 2, 2.7, 3.9, 5.5, 7.8, 15.7],
  [1.2, 1.6, 2.4, 3.1, 4.7, 6.3, 9.4, 19.6],
  [1.6, 2, 2.7, 3.9, 5.5, 7.8, 11.8, 23.5],
  [2, 2.4, 3.1, 4.7, 6.3, 9.4, 15.7, 31.4],
  [3.1, 4.7, 6.3, 9.4, 12.5, 19.6, 31.4, 62.7],
  [4.7, 7.1, 9.4, 14.1, 19.6, 31.4, 47, 94.1],
  [6.3, 9.4, 12.5, 19.6, 27.4, 39.2, 62.7, 125.4],
  [7.8, 11.8, 15.7, 23.5, 39.2, 62.7, 94.1, 196],
];
export let W_BASE = [40, 32, 24, 18, 14, 8, 6, 4, 3, 4, 1.6];
export let W_FS = [55, 38, 24, 15, 11, 7, 5, 4, 3, 8, 1.4];
export const FS_AWARD = n => (n >= 5 ? 15 : n === 4 ? 12 : 10);
export const FS_RETRIG = 5;
export let LEVEL_PTS = 1, LEVEL_MAX = 99;
// 依目標 RTP 查空轉機率（sim.mjs 量出來的表，改賠率/權重要重量）
export let Q_TABLE = {base: [[0.75,0.3441],[0.8,0.3092],[0.85,0.2854],[0.9,0.2564],[0.92,0.2456],[0.94,0.2305],[0.96,0.2171],[0.97,0.2099],[0.98,0.2043]], fs: [[0.75,0.457],[0.8,0.429],[0.85,0.4011],[0.9,0.3761],[0.92,0.3662],[0.94,0.3563],[0.96,0.3464],[0.97,0.3414],[0.98,0.3365]]}; // 12/19 加雷神降雷後重校

export const CELLS = []; // {r,c}
ROWS.forEach(([a, b], r) => { for (let c = a; c <= b; c++) CELLS.push({ r, c }); });
export const NCELL = CELLS.length;
const IDX = {}; CELLS.forEach((p, i) => (IDX[p.r * COLS + p.c] = i));
export const idxOf = (r, c) => (IDX[r * COLS + c] ?? -1);
export const NEI = CELLS.map(({ r, c }) => [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].map(([a, b]) => idxOf(a, b)).filter(i => i >= 0));
// 欄：由上到下的格子索引（中間有空也算同一欄，符號會從上面掉下來）
// 雷神降雷（Jay 12/19）：轉輪中隨機一道天雷劈中盤面 n×n 區塊，區塊內的一般符號碎掉、補新符號（百搭與 Scatter 不會被劈掉）
export let P_STRIKE = { base: 0.125, fs: 0.16 };
export const STRIKE_W = [0, 0, 60, 30, 10]; // 2×2、3×3、4×4 的機率權重
export const BLOCKS = [2, 3, 4].reduce((o, n) => { o[n] = []; for (let r = 0; r + n <= ROWS.length; r++) for (let c = 0; c + n <= COLS; c++) { const cells = []; for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) cells.push(idxOf(r + a, c + b)); if (cells.every(i => i >= 0)) o[n].push(cells); } return o; }, {});
export const COLCELLS = Array.from({ length: COLS }, (_, c) => CELLS.map((p, i) => [p, i]).filter(([p]) => p.c === c).sort((a, b) => a[0].r - b[0].r).map(x => x[1]));

function pick(w, rnd) { let s = 0; for (const x of w) s += x; let r = rnd() * s; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return w.length - 1; }
export function genGrid(w, rnd) { return Array.from({ length: NCELL }, () => pick(w, rnd)); }
export const countScat = g => g.reduce((n, s) => n + (s === SCAT ? 1 : 0), 0);

// 找群組：對每個一般符號 s，把 s 與百搭連通的區塊找出來；區塊內至少 1 個 s 且大小 ≥5。
export function findClusters(g) {
  const out = [];
  for (let s = 0; s < NSYM; s++) {
    const seen = new Uint8Array(NCELL);
    for (let i = 0; i < NCELL; i++) {
      if (seen[i] || g[i] !== s) continue;
      const st = [i], cells = []; seen[i] = 1;
      while (st.length) { const k = st.pop(); cells.push(k); for (const n of NEI[k]) if (!seen[n] && (g[n] === s || g[n] === WILD)) { seen[n] = 1; st.push(n); } }
      if (cells.length >= MIN_CLUSTER) out.push({ s, cells });
    }
  }
  return out;
}
const payOf = (s, n) => PAY[s][Math.min(n, 12) - 5];
// 群組中心：離群組重心最近、且不是百搭的格子（重鑄出來的符號放這裡）
function centerOf(cells, g) {
  let sr = 0, sc = 0; for (const i of cells) { sr += CELLS[i].r; sc += CELLS[i].c; } sr /= cells.length; sc /= cells.length;
  let best = cells[0], bd = 1e9; for (const i of cells) { if (g[i] === WILD) continue; const d = (CELLS[i].r - sr) ** 2 + (CELLS[i].c - sc) ** 2; if (d < bd) { bd = d; best = i; } } return best;
}
// 掉落：每欄把剩下的符號往下壓，頂端補新的。回傳 drops 給前端 [{to, from|-1, s}]
// next()＝下一個新符號（正常是抽亂數；重播時照紀錄給）
function tumble(g, next) {
  const drops = [];
  for (const col of COLCELLS) {
    const keep = col.filter(i => g[i] >= 0).map(i => [i, g[i]]);
    const nNew = col.length - keep.length;
    const fresh = Array.from({ length: nNew }, next);
    const seq = [...fresh.map(s => [-1, s]), ...keep];
    col.forEach((i, k) => { const [from, s] = seq[k]; if (from !== i) drops.push({ to: i, from, s }); g[i] = s; });
  }
  return drops;
}
// 跑完一整局連鎖。fs：免費遊戲狀態 {pts}（會被更新）或 null
function cascade(g, next) {
  const steps = []; let total = 0, reforges = 0;
  for (let guard = 0; guard < 60; guard++) {
    const cl = findClusters(g); if (!cl.length) break;
    const wins = [], clear = new Set(), forge = [];
    let win = 0;
    for (const k of cl) { const p = payOf(k.s, k.cells.length); win += p; wins.push({ s: k.s, cells: k.cells, pay: p }); k.cells.forEach(i => clear.add(i)); }
    for (const k of cl) { const c = centerOf(k.cells, g); const ns = k.s >= NSYM - 1 ? WILD : k.s + 1; forge.push({ at: c, from: k.s, to: ns }); }
    for (const i of clear) g[i] = -1;
    for (const f of forge) { g[f.at] = f.to; reforges++; }
    total += win;
    const drops = tumble(g, next);
    steps.push({ wins, forge, drops, win, grid: g.slice() });
  }
  return { steps, total, reforges };
}
// 不中獎也沒 Scatter 的盤面（空轉用）
function deadGrid(w, rnd) {
  const w2 = w.slice(); w2[SCAT] = 0; w2[WILD] = 0;
  for (let t = 0; t < 200; t++) { const g = genGrid(w2, rnd); if (!findClusters(g).length) return g; }
  const g = Array.from({ length: NCELL }, (_, i) => (CELLS[i].r * 3 + CELLS[i].c) % NSYM); return g;
}
export function qFor(rtp, kind) { const t = Q_TABLE[kind]; if (rtp <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (rtp <= t[i][0]) { const [a, qa] = t[i - 1], [b, qb] = t[i]; return qa + (qb - qa) * (rtp - a) / (b - a); } return t[t.length - 1][1]; }

// 一局（一般遊戲或免費遊戲的一轉）
export function spinOnce(rnd, { fs = null, q = 0 } = {}) {
  const w = fs ? W_FS : W_BASE;
  const dead = rnd() < q;
  const g = dead ? deadGrid(w, rnd) : genGrid(w, rnd);
  const fresh = [], next = () => { const s = pick(w, rnd); fresh.push(s); return s; };
  let strike = null;
  if (rnd() < (fs ? P_STRIKE.fs : P_STRIKE.base)) { const n = pick(STRIKE_W, rnd), L = BLOCKS[n]; strike = { n, k: Math.floor(rnd() * L.length) }; }
  return finishSpin(g, next, fs, fresh, strike);
}
// 開局盤面＋新符號序列 → 整轉結果（正式開局與重播共用）
function finishSpin(g, next, fs, fresh, strike = null) {
  const start = g.slice();
  const nScatStart = countScat(g);
  let bolt = null;
  if (strike) { // 天雷：區塊內一般符號清掉→掉落補位，之後照常連鎖
    const cells = BLOCKS[strike.n][strike.k], hit = cells.filter(i => g[i] !== WILD && g[i] !== SCAT);
    hit.forEach(i => (g[i] = -1)); const drops = tumble(g, next);
    bolt = { n: strike.n, k: strike.k, cells, hit, drops, grid: g.slice() };
  }
  const c = cascade(g, next);
  const nScat = countScat(g) > nScatStart ? countScat(g) : nScatStart; // 掉落中途出現的也算（以最後盤面/開局較多者）
  let mult = 1, lvBefore = 0, lvAfter = 0;
  if (fs) { lvBefore = Math.min(LEVEL_MAX, Math.floor(fs.pts / LEVEL_PTS)); fs.pts += c.reforges; lvAfter = Math.min(LEVEL_MAX, Math.floor(fs.pts / LEVEL_PTS)); mult = 1 + lvAfter; }
  return { start, fresh, strike, bolt, steps: c.steps, base: c.total, win: c.total * mult, mult, lvBefore, lvAfter, reforges: c.reforges, nScat };
}
// 整段免費遊戲
export function freeGames(rnd, n, { q = 0, cap = MAX_WIN, one = null } = {}) {
  const fs = { pts: 0 }; const spins = []; let total = 0, left = n, played = 0;
  while (left > 0 && played < 200) {
    left--; played++;
    const s = one ? one(played - 1, fs) : spinOnce(rnd, { fs, q });
    if (!s) break;
    if (s.nScat >= 3) { left += FS_RETRIG; s.retrig = FS_RETRIG; }
    total += s.win; spins.push(s);
    if (total >= cap) { total = cap; break; }
  }
  return { spins, total, pts: fs.pts };
}
// 一般遊戲一注（含觸發的免費遊戲）。rtp：目標 RTP
export function play(rnd, { rtp = BASE_RTP, cap = MAX_WIN } = {}) {
  const s = spinOnce(rnd, { q: qFor(rtp, 'base') });
  let total = s.win, fsRes = null;
  if (s.nScat >= 3) { fsRes = freeGames(rnd, FS_AWARD(s.nScat), { q: qFor(rtp, 'fs'), cap: cap - total }); total += fsRes.total; }
  if (total > cap) total = cap;
  return { spin: s, fs: fsRes, total };
}
export function buy(rnd, { rtp = BASE_RTP, cap = MAX_WIN } = {}) {
  const fsRes = freeGames(rnd, 10, { q: qFor(rtp, 'fs'), cap }); return { fs: fsRes, total: Math.min(cap, fsRes.total) };
}
// 調參用（sim.mjs）
export function setParams(p) { if (p.PAY) PAY = p.PAY; if (p.W_BASE) W_BASE = p.W_BASE; if (p.W_FS) W_FS = p.W_FS; if (p.Q_TABLE) Q_TABLE = p.Q_TABLE; if (p.LP) LEVEL_PTS = p.LP; if (p.LM) LEVEL_MAX = p.LM; if (p.PST) P_STRIKE = p.PST; if (p.PS) PAY = PAY.map(r => r.map(x => +(x * p.PS).toFixed(2))); }

// ── 信用盤：伺服器開局後只傳「每一轉的開局盤面＋新符號序列」(ev)，遊戲頁用 replay 重跑出一模一樣的過程 ──
// 符號用 36 進位一個字元（0～9、a＝Scatter）。ev＝{ b: 一般遊戲那轉或 null（購買）, f: [免費遊戲每一轉] }，每一轉＝"開局29字|新符號"
const enc = s => s.start.map(x => x.toString(36)).join('') + '|' + s.fresh.map(x => x.toString(36)).join('') + (s.strike ? '|' + s.strike.n + s.strike.k.toString(36) : '');
export function evOf(res) { return { b: res.spin ? enc(res.spin) : null, f: res.fs ? res.fs.spins.map(enc) : [] }; }
function dec(str, fs) {
  const [a, b = '', z = ''] = str.split('|'); if (a.length !== NCELL) throw new Error('ev');
  const g = Array.from(a, ch => parseInt(ch, 36)), seq = Array.from(b, ch => parseInt(ch, 36)); let k = 0;
  let strike = null; if (z) { strike = { n: +z[0], k: parseInt(z.slice(1), 36) }; if (!BLOCKS[strike.n] || !BLOCKS[strike.n][strike.k]) throw new Error('ev'); }
  return finishSpin(g, () => { if (k >= seq.length) throw new Error('ev'); return seq[k++]; }, fs, seq, strike);
}
export function replay(ev, { cap = MAX_WIN } = {}) {
  const spin = ev.b ? dec(ev.b, null) : null; let total = spin ? spin.win : 0, fsRes = null;
  if (ev.f && ev.f.length) {
    fsRes = freeGames(null, spin ? FS_AWARD(spin.nScat) : 10, { cap: spin ? cap - total : cap, one: (i, fs) => (i < ev.f.length ? dec(ev.f[i], fs) : null) });
    total += fsRes.total;
  }
  if (total > cap) total = cap;
  return { spin, fs: fsRes, total };
}

// ---- 信用盤 ----
export const ENGINE = { play, buy, evOf, replay };
export const BUYS = [{ x: BUY_COST, name: '免費遊戲' }];
