// 由 dopeslot repo neoncity/engine.js（數學 v10，2026-12-14）複製，只把 window.NeonEngine 改成 globalThis.__NeonEngine，讓伺服器算結果。官網改數學時要一起同步。
// NEON CITY 數學引擎（瀏覽器版，僅官網試玩用；Stake 正式版由 Engine RGS 給結果）
(function(){
// NEON CITY 數學 v10（2026-12-14）：不再補保底；免費遊戲整場低於門檻（自然 >0.05x、買5 >=5x、買6 >=25x）就重抽，盤面自然贏到。RTP 三模式約 96%
// NEON CITY 正式數學引擎 v6（全部 8 個才消＋每轉熱門符號加權）
// NEON CITY 正式數學引擎 v4：整數（分）計算、可記錄事件、可存取亂數狀態
// 盤面 g[c][r]：c=0..5 由左到右，r=0 為最下面一格。符號 0..8（低分到高分）、50=保險箱、100+m=錢袋 m 倍
const C = 6, R = 5, SAFE = 50, CAPC = 1000000; // 封頂 10,000 倍（單位：分，押注 = 100 分）
const cfg = {"W":[15,14,12,10,9,8,7,6,5],"modes":{"base":{"pBag":0.0036,"pSafe":0.007,"bag":[[2,40],[3,25],[5,15],[10,10],[25,6],[50,3],[100,1]],"safe":[0.55,0.5727,0.28],"nm":0.27},"f5":{"pBag":0.0046,"pSafe":0.012,"bag":[[2,25],[3,25],[5,20],[10,15],[25,9],[50,4],[100,2]],"safe":[0.55,0.5727,0.35],"hp":0,"nm":0},"f6":{"pBag":0.0034,"pSafe":0.02,"bag":[[10,38],[25,28],[50,18],[100,11],[250,4],[500,1]],"safe":[0.65,0.6769,0.45],"hp":0,"nm":0},"b5":{"pBag":0.0054,"pSafe":0.015,"bag":[[5,35],[10,30],[25,20],[50,10],[100,5]],"safe":[0.6,0.625,0.4],"hp":0.065,"nm":0},"b6":{"pBag":0.0099,"pSafe":0.02,"bag":[[10,33],[25,28],[50,22],[100,14],[250,6],[500,2]],"safe":[0.65,0.6769,0.45],"hp":0.065,"nm":0}},"PT":[[30,30,30],[20,20,20],[50,50,50],[100,100,100],[200,200,200],[300,300,300],[500,500,500],[1000,1000,1000],[2000,2000,2000]],"SAFEX":67,"MIN":[8,8,8,8,8,8,8,8,8],"HOT":{"p":0,"add":10,"pick":[0.3,0.3,0.4,0.5,0.6,0.8,2,2.5,3.5]},"CLS":[5,6],"STARK":1,"FLOOR":{"f":5,"b5":500,"b6":2500}};
const W = cfg.W, WT = W.reduce((a, b) => a + b, 0), PT = cfg.PT, SAFEX = cfg.SAFEX, M = cfg.modes;
let s = 1;
const seed = v => { s = v >>> 0; }, getState = () => s;
function rnd() { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }
const MIN = cfg.MIN || [8,8,8,8,8,8,8,8,8];
const STARK = !!cfg.STARK;
const tier = (n, i) => n >= MIN[i] + 4 ? 2 : n >= MIN[i] + 2 ? 1 : 0;
// 每轉一顆「熱門符號」：該轉加權提高，讓每種符號都有機會成串（全部仍需 8 個才消）
const HOT = cfg.HOT; let CW = W, CWT = WT;
function setHot(i) { if (i < 0) { CW = W; CWT = WT; return; } CW = W.slice(); CW[i] += HOT.add; CWT = WT + HOT.add; }
function rollHot(hp) { if (!HOT || rnd() >= hp) { setHot(-1); return -1; } let t = 0; for (const x of HOT.pick) t += x; let r = rnd() * t; for (let i = 0; i < 9; i++) { r -= HOT.pick[i]; if (r < 0) { setHot(i); return i; } } setHot(8); return 8; }
function pickSym() { let r = rnd() * CWT; for (let i = 0; i < 9; i++) { r -= CW[i]; if (r < 0) return i; } return 8; }
function wpick(tab) { let t = 0; for (const x of tab) t += x[1]; let r = rnd() * t; for (const x of tab) { r -= x[1]; if (r < 0) return x[0]; } return tab[0][0]; }
function cell(m, noSafe) { const r = rnd(); if (r < m.pBag) return 100 + wpick(m.bag); if (!noSafe && r < m.pBag + m.pSafe) return SAFE; return pickSym(); }

// 一轉。acc = 免費遊戲已累積倍數。ev = 事件陣列（null 則不記錄）。回傳 win（分）、casc、safe、b（本轉新增倍數）
function spin(m, acc, ev, tag) {
  rollHot(m.hp != null ? m.hp : HOT.p);
  const g = [];
  for (let c = 0; c < C; c++) { const col = []; for (let r = 0; r < R; r++) col.push(cell(m)); g.push(col); }
  // v8：約一半的轉，第一盤把某個還沒中的符號補到剛好 7 個（差一個就消），製造期待感
  if (m.nm && rnd() < m.nm) {
    const cnt = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const col of g) for (const v of col) if (v < 9) cnt[v]++;
    const cand = []; for (let i = 0; i < 9; i++) if (cnt[i] < 7 && cnt[i] >= (m.nmMin || 3)) cand.push(i);
    if (cand.length) { const s = cand[Math.floor(rnd() * cand.length)]; const pos = [];
      for (let c = 0; c < C; c++) for (let r = 0; r < R; r++) { const v = g[c][r]; if (v < 9 && v !== s && cnt[v] < MIN[v] && cnt[v] > 1) pos.push([c, r]); }
      while (cnt[s] < 7 && pos.length) { const k = Math.floor(rnd() * pos.length), [c, r] = pos.splice(k, 1)[0], v = g[c][r]; if (cnt[v] <= 1) continue; cnt[v]--; g[c][r] = s; cnt[s]++; } }
  }
  if (ev) ev.push(Object.assign({ type: 'reveal', board: g.map(x => x.slice()) }, tag || {}));
  let trig = false, mult = 0, win = 0, casc = 0, safe = null;
  for (;;) {
    if (!trig) {
      let ns = 0; for (const col of g) for (const v of col) if (v === SAFE) ns++;
      if (ns >= 3) {
        trig = true;
        const fill = [];
        for (let c = 0; c < C; c++) { const before = g[c].length; g[c] = g[c].filter(v => v !== SAFE); const add = []; while (g[c].length < R) { const v = cell(m, true); g[c].push(v); add.push(v); } fill.push(add); }
        let layers;
        if (rnd() >= m.safe[0]) { safe = 'f1'; layers = [0]; }
        else if (rnd() >= m.safe[1]) { safe = 'f2'; layers = [1, 0]; }
        else if (rnd() >= m.safe[2]) { safe = 'p2f3'; layers = [1, 1, 0]; }
        else { safe = 'ok'; layers = [1, 1, 1]; }
        let spray = null;
        if (safe === 'ok') {
          mult += SAFEX; const sy = pickSym(); let have = 0; const free = [];
          for (let c = 0; c < C; c++) for (let r = 0; r < R; r++) { const v = g[c][r]; if (v === sy) have++; else if (v < 9) free.push([c, r]); }
          const need = 8 + Math.floor(rnd() * 3); const cells = [];
          while (have < need && free.length) { const i = Math.floor(rnd() * free.length); const p = free.splice(i, 1)[0]; g[p[0]][p[1]] = sy; have++; cells.push(p); }
          spray = { symbol: sy, cells };
        }
        if (ev) { const e = { type: 'safe', layers, fill }; if (spray) { e.multiplier = SAFEX; e.spray = spray; } ev.push(e); }
      }
    }
    const cnt = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const col of g) for (const v of col) if (v < 9) cnt[v]++;
    let any = false, step = 0; const wins = ev ? [] : null;
    for (let i = 0; i < 9; i++) if (cnt[i] >= MIN[i]) { any = true; const p = PT[i][tier(cnt[i], i)]; step += p; if (wins) wins.push({ symbol: i, count: cnt[i], pay: p }); }
    if (!any) break;
    let kinds = 0; for (let i = 0; i < 9; i++) if (cnt[i] >= MIN[i]) kinds++;
    casc += STARK ? kinds : 1; win += step; // v8：一次消兩種算 2 星
    const fill = ev ? [] : null;
    for (let c = 0; c < C; c++) { g[c] = g[c].filter(v => !(v < 9 && cnt[v] >= MIN[v])); const add = fill ? [] : null; while (g[c].length < R) { const v = cell(m, trig); g[c].push(v); if (add) add.push(v); } if (fill) fill.push(add); }
    if (ev) ev.push({ type: 'cascade', index: casc, wins, stepWin: step, fill });
  }
  let b = mult; for (const col of g) for (const v of col) if (v >= 100) b += v - 100;
  const baseWin = win;
  if (win > 0 && b + acc > 0) win *= (b + acc);
  if (ev) ev.push({ type: 'spinEnd', cascades: casc, symbolWin: baseWin, added: b, multiplier: b + acc, win });
  return { win, casc, safe, b };
}

// 免費遊戲：L 顆星當命。cap0 = 進場前已有的贏分（分），達封頂立即結束
// v10（Jay 12/14）：不再「補到保底」。整場免費遊戲贏分低於門檻的結果直接重抽（不寫進事件），
// 所以盤面本身一定自然贏到門檻以上：自然進場 >0.05x、買 5 星 >=5x、買 6 星 >=25x
function free(m, L0, ev, cap0, floor) {
  cap0 = cap0 || 0; floor = floor || 0;
  for (let tries = 1; ; tries++) {
    let L = L0, tot = 0, n = 0, acc = 0; const ev2 = ev ? [] : null;
    if (ev2) ev2.push({ type: 'freeStart', stars: L });
    while (L > 0 && n < 100) {
      const r = spin(m, acc, ev2, { free: n + 1, stars: L, multiplier: acc }); n++; tot += r.win; acc += r.b;
      let d = 0; if (r.safe === 'ok' || r.safe === 'p2f3') { if (L < 6) { L++; d++; } }
      if (r.win === 0 || r.safe === 'f1' || r.safe === 'f2') { L--; d--; }
      if (ev2) ev2.push({ type: 'stars', stars: L, change: d, total: tot });
      if (cap0 + tot >= CAPC) break;
    }
    if (tot < floor && tries < 10000) continue;
    if (tot < floor) throw new Error('floor reject loop');
    if (ev2) { ev2.push({ type: 'freeEnd', spins: n, total: tot }); for (const e of ev2) ev.push(e); }
    return { tot, n, tries };
  }
}
const FLOOR = cfg.FLOOR || { f: 0, b5: 0, b6: 0 };
const CLS = cfg.CLS || [5, 8]; const cls = casc => casc >= CLS[1] ? 6 : casc >= CLS[0] ? 5 : 0;
// 一局完整的一般轉模式（自然進場用 f5／f6）
function roundBase(ev) {
  const r = spin(M.base, 0, ev, { mode: 'base' }); let w = r.win; const k = cls(r.casc);
  if (k) w += free(k === 6 ? M.f6 : M.f5, k, ev, r.win, FLOOR.f).tot;
  const capped = w >= CAPC; if (capped) w = CAPC;
  if (ev) ev.push({ type: 'final', payout: w, capped });
  return { w, k, capped };
}
// 一局購買（加強版 b5／b6）
function roundBuy(k, ev) {
  if (ev) ev.push({ type: 'buy', stars: k });
  let w = free(k === 6 ? M.b6 : M.b5, k, ev, 0, k === 6 ? FLOOR.b6 : FLOOR.b5).tot;
  const capped = w >= CAPC; if (capped) w = CAPC;
  if (ev) ev.push({ type: 'final', payout: w, capped });
  return { w, k, capped };
}
globalThis.__NeonEngine = { spin, free, roundBase, roundBuy, cls, seed, getState, M, CAPC, cfg };
})();
