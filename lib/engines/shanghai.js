// 由 dopeslot/shanghai/engine.js 自動抽出（scripts/sync-engines.mjs），不要手改
const SH = (() => {
  const W = [18, 18, 16, 16, 11, 9, 7, 5];            // 10 J Q K 香檳 摺扇 懷錶 留聲機
  const PAY = [[.035, .087, .21], [.035, .087, .21], [.042, .105, .28], [.042, .105, .28], [.2, .6, 1.6], [.25, .8, 2.2], [.875, 3, 8.75], [1.25, 5, 15]];
  const ROWS = 5, CIPHER = 8, WILD = 9, KEY = 10, ALARM = 11, TW = W.reduce((a, b) => a + b, 0);
  const C = { scale: 0.3247, pCipher: 1 / 50, pBeauty: .08, mult: [5, 8, 15], pKey: .27, pAlarm: { n: .102, b100: .103, b500: .0945 }, keysPer: 3, maxSpins: 100,
    jack: [['MINI', 10, 62], ['MINOR', 25, 28], ['MAJOR', 100, 9], ['GRAND', 1000, 1]] };
  const pick = r => { let x = r() * TW; for (let i = 0; i < 8; i++) if ((x -= W[i]) < 0) return i; return 0; };
  const grid = r => Array.from({ length: 5 }, () => Array.from({ length: ROWS }, () => pick(r)));
  function evalWays(g) { let total = 0; const hits = [];
    for (let s = 0; s < 8; s++) { let n = 0, ways = 1; for (let c = 0; c < 5; c++) { const k = g[c].filter(x => x === s || x === WILD).length; if (!k) break; n++; ways *= k; }
      if (n >= 3) { const w = PAY[s][n - 3] * ways * C.scale; total += w; hits.push({ s, n, ways, w }); } }
    return { total, hits }; }
  function beauty(r, g) { if (r() >= C.pBeauty) return []; const c = 1 + Math.floor(r() * 3); g[c] = Array(ROWS).fill(WILD); return [c]; }
  function put(r, g, sym, skip) { for (let t = 0; t < 20; t++) { const c = Math.floor(r() * 5), i = Math.floor(r() * ROWS); if (g[c][i] < 8 && !(skip || []).includes(c)) { g[c][i] = sym; return [c, i]; } } return null; }
  function base(r) { const g = grid(r), wild = beauty(r, g); let cipher = null; if (r() < C.pCipher) cipher = put(r, g, CIPHER, wild); const e = evalWays(g); return { g, wild, cipher, win: e.total, hits: e.hits }; }
  // 潛入行動的一轉：scene 0..2
  function free(r, scene, mode) { const g = grid(r), wild = beauty(r, g); let key = null, alarm = null;
    if (r() < C.pAlarm[mode]) alarm = put(r, g, ALARM, wild); else if (r() < C.pKey) key = put(r, g, KEY, wild);
    const e = evalWays(g); return { g, wild, key, alarm, win: e.total * C.mult[scene], hits: e.hits }; }
  function jackpot(r) { let x = r() * 100; for (const j of C.jack) if ((x -= j[2]) < 0) return j; return C.jack[0]; }
  // 整段潛入行動（模擬用）
  function feature(r, mode) { let scene = mode === 'b500' ? 2 : 0, lives = mode === 'b500' ? 5 : 3, keys = 0, total = 0, n = 0, vault = false;
    while (lives > 0 && n < C.maxSpins) { n++; const s = free(r, scene, mode); total += s.win; if (s.alarm) lives--; if (s.key && ++keys >= C.keysPer) { keys = 0; if (scene < 2) scene++; else { total += jackpot(r)[1]; vault = true; if (mode !== 'b500') break; } } }
    return { total, n, vault }; }
  return { C, W, PAY, ROWS, CIPHER, WILD, KEY, ALARM, grid, evalWays, base, free, jackpot, feature };
})();
// 整段潛入行動，跟 SH.feature 同一套流程（遊戲頁 feature() 也是這樣走），差別只在把每一轉記下來
function featureRec(r, mode) {
  const C = SH.C; let scene = mode === 'b500' ? 2 : 0, lives = mode === 'b500' ? 5 : 3, keys = 0, total = 0, n = 0; const spins = [];
  while (lives > 0 && n < C.maxSpins) {
    n++; const s = SH.free(r, scene, mode); total += s.win; s.scene = scene; spins.push(s);
    if (s.alarm) lives--;
    if (s.key && ++keys >= C.keysPer) { keys = 0; if (scene < 2) scene++; else { const j = SH.jackpot(r); s.jack = [j[0], j[1]]; total += j[1]; if (mode !== 'b500') break; } }
  }
  return { mode, spins, total };
}
// 一局：沒買＝主遊戲一轉，密碼集滿 4 個進潛入行動；買＝直接進潛入行動。st＝{ cip }（這個押注收集到的密碼數，會被改）
const STATE0 = () => ({ cip: 0 });
function playRound(r, mode, st) {
  let base = null, feat = null, total = 0, fmode = mode;
  if (!mode) { base = SH.base(r); total += base.win; if (base.cipher && ++st.cip >= 4) { st.cip = 0; fmode = 'n'; } }
  if (fmode) { feat = featureRec(r, fmode); total += feat.total; }
  return { base, cip: st.cip, feat, total };
}
// 這一局實際派多少點（押注 B）：每一轉各自四捨五入到 0.01 點再加總，跟遊戲頁一轉一轉加上去的數字完全一樣
function payFor(round, B) {
  const c = (x) => Math.round(x * B * 100); let cents = 0;
  if (round.base) cents += c(round.base.win);
  if (round.feat) for (const s of round.feat.spins) { cents += c(s.win); if (s.jack) cents += c(s.jack[1]); }
  return cents / 100;
}
const ENGINE = { SH, featureRec, playRound, payFor, STATE0 };
const BUYS = [{ x: 100, mode: 'b100' }, { x: 500, mode: 'b500' }];
export { ENGINE, BUYS };
