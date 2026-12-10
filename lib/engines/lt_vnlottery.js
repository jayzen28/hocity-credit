// 由 dopeslot/vnlottery/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const PRICE = 20, BASE = 2000000;
const TIERS = [
  // key   中文         英文                  獎金      張數/200萬  比對方式
  ['db',  '特別獎',     'SPECIAL PRIZE',      4000000,  1,      '6 碼全中'],
  ['phu', '特別獎副獎', 'SPECIAL RUNNER-UP',  100000,   4,      '後 5 碼與特別獎相同'],
  ['g1',  '一獎',       '1ST PRIZE',          60000,    5,      '後 5 碼'],
  ['g2',  '二獎',       '2ND PRIZE',          30000,    10,     '後 5 碼'],
  ['g3',  '三獎',       '3RD PRIZE',          20000,    20,     '後 5 碼'],
  ['kk',  '鼓勵獎',     'ENCOURAGEMENT',      12000,    25,     '首碼對、其餘只錯 1 碼'],
  ['g4',  '四獎',       '4TH PRIZE',          6000,     100,    '後 5 碼'],
  ['g5',  '五獎',       '5TH PRIZE',          2000,     450,    '後 4 碼'],
  ['g6',  '六獎',       '6TH PRIZE',          800,      1510,   '後 4 碼'],
  ['g7',  '七獎',       '7TH PRIZE',          400,      6015,   '後 3 碼'],
  ['g8',  '八獎',       '8TH PRIZE',          200,      85271,  '後 2 碼'],
  ['lt',  '幸運尾數',   'LUCKY TAIL',         20,       106589, '最後 1 碼＝特別獎最後 1 碼']
];
const T = {}; TIERS.forEach((r, i) => T[r[0]] = { key: r[0], zh: r[1], en: r[2], prize: r[3], n: r[4], rank: i, share: r[3] * r[4] / (BASE * PRICE) });
/* 開獎表各行：獎項、組數、位數（照越南南部：八獎 → 特別獎，共 18 組） */
const LINES = [['g8', 1, 2], ['g7', 1, 3], ['g6', 3, 4], ['g5', 1, 4], ['g4', 7, 5], ['g3', 2, 5], ['g2', 1, 5], ['g1', 1, 5], ['db', 1, 6]];
/* 水庫：每個獎項各自一個水庫，每張投注依該獎佔 RTP 的比例注水；水庫夠付才可能開出，開出後扣除。
   特別獎：水庫 ≥ 4,000,000 之後，每張以 1/200,000 的機率釋出（其餘時間不會開出）。 */
const DB_RELEASE = 1 / 200000;

let rng = Math.random; const rnd = () => rng();
const ri = n => Math.floor(rnd() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pad = (n, l) => String(n).padStart(l, '0');
const rndDigits = l => { let s = ''; for (let i = 0; i < l; i++) s += ri(10); return s; };
const fmt = n => (typeof OP !== 'undefined' && OP ? Math.round(n * 100) / 100 : Math.round(n)).toLocaleString('en-US');

/* ---------- 水庫（試玩：模擬一個已營運中的平台，存在瀏覽器） ---------- */
let POOL;
function initPool() {
  try { POOL = JSON.parse(localStorage.getItem('ds_vn_pool') || 'null'); } catch (e) { POOL = null; }
  if (!POOL || !POOL.v) {
    POOL = { v: 1 };
    for (const t of TIERS) { const p = T[t[0]].prize; POOL[t[0]] = t[0] === 'db' ? p * (.55 + rnd() * .35) : p * (T[t[0]].rank < 7 ? .3 + rnd() * 1.5 : 60); }
  }
}
const savePool = () => { if (typeof OP !== 'undefined' && OP) return; try { localStorage.setItem('ds_vn_pool', JSON.stringify(POOL)); } catch (e) {} };
function feedPool(tickets) { for (const k in T) POOL[k] += tickets * PRICE * T[k].share; }
/* 決定這次購買（同一號碼 qty 張）的獎項 */
function drawTier(qty) {
  if (POOL.db >= T.db.prize * qty && rnd() < DB_RELEASE) return 'db';
  let r = ri(BASE), k = null;
  for (const t of TIERS) { if (t[0] === 'db') { r -= t[4]; continue; } if ((r -= t[4]) < 0) { k = t[0]; break; } }
  if (!k) return null;
  for (let i = T[k].rank; i < TIERS.length; i++) {          // 水庫不夠付時，往較小的獎降級
    const kk = TIERS[i][0]; if (POOL[kk] >= T[kk].prize * qty) return kk;
  }
  return null;
}

/* ---------- 對獎：只取最高的一個獎 ---------- */
function evaluate(x, B) {
  const db = B.db[0];
  if (x === db) return 'db';
  if (x.slice(1) === db.slice(1)) return 'phu';
  if (B.g1.includes(x.slice(1))) return 'g1';
  if (B.g2.includes(x.slice(1))) return 'g2';
  if (B.g3.includes(x.slice(1))) return 'g3';
  if (x[0] === db[0] && [...x.slice(1)].filter((c, i) => c !== db[i + 1]).length === 1) return 'kk';
  if (B.g4.includes(x.slice(1))) return 'g4';
  if (B.g5.includes(x.slice(2))) return 'g5';
  if (B.g6.includes(x.slice(2))) return 'g6';
  if (B.g7.includes(x.slice(3))) return 'g7';
  if (B.g8.includes(x.slice(4))) return 'g8';
  if (x[5] === db[5]) return 'lt';
  return null;
}
/* ---------- 依玩家號碼與預定獎項，配出整張開獎表 ----------
   1) 中獎那一行對上玩家號碼  2) 其他行都不能讓玩家中更高或其他的獎
   3) 差一點就中：刻意放幾組只差一碼的號碼（F 組心理設計） */
function nearOf(x, len, k) {                 // 跟 x 的後 k 碼相同、第 k+1 碼不同的 len 位數
  const tail = x.slice(6 - k), pos = 6 - k - 1, d = (+x[pos] + 1 + ri(9)) % 10;
  return rndDigits(len - k - 1) + d + tail;
}
/* 多組號碼共用同一張開獎表：
   1) 每組號碼各自抽獎項（含水庫降級）；同一行的尾數若被多組號碼共用，按組數縮小機率，期望值不因「買同尾數」而膨脹
   2) 指定的中獎號碼放進對應的行；其他號碼一律避開所有已選號碼的尾數（不會意外中獎）
   3) 幸運尾數以「尾數群組」為單位決定；4) 開完再檢查水庫，付不起就撤掉該組重排 */
const SUFLEN = { phu: 5, g1: 5, g2: 5, g3: 5, g4: 5, g5: 4, g6: 4, g7: 3, g8: 2 };
const DBFAM = ['db', 'phu', 'kk'];
const P_LT = T.lt.n / (BASE - TIERS.reduce((s, r) => s + (r[0] === 'lt' ? 0 : r[4]), 0));
const suf = (x, l) => x.slice(6 - l);
const isKK = (x, v) => x[0] === v[0] && x !== v && [...x.slice(1)].filter((c, i) => c !== v[i + 1]).length === 1;
/* 各行「在沒中更高獎的前提下」被選中的機率 */
const QK = {}; { let H = 0; for (const r of TIERS) { if (r[0] === 'lt') continue; if (/^g\d$/.test(r[0])) QK[r[0]] = (r[4] / BASE) / (1 - H); H += r[4] / BASE; } }
function wantTiers(items) {
  const X = items.map(it => it.tk.num), Q = items.map(it => it.q), n = X.length, w = Array(n).fill(null), carry = [];
  // 特別獎家族：每組號碼各自抽，整張開獎表最多一組
  for (const i of shuffle([...Array(n).keys()])) {
    let k = null;
    if (POOL.db >= T.db.prize * Q[i] && rnd() < DB_RELEASE) k = 'db';
    else { const r = ri(BASE); if (r < T.phu.n) k = 'phu'; else if (r < T.phu.n + T.kk.n) k = 'kk'; }
    if (!k) continue;
    if (POOL[k] >= T[k].prize * Q[i]) { w[i] = k; break; }
    carry.push({ i, rank: T[k].rank });                    // 水庫不夠：往下一個付得起的獎降級
  }
  // 各行：以「尾數群組」為單位抽，同尾數的號碼共享結果；組數有限的行彼此互斥，機率不因多買而流失
  for (const k of ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8']) {
    const l = SUFLEN[k], slots = LINES.find(r => r[0] === k)[1], used = [];
    const members = s => X.map((x, i) => i).filter(i => !w[i] && suf(X[i], l) === s);
    const cost = idx => T[k].prize * idx.reduce((a, i) => a + Q[i], 0);
    const take = (s, idx) => { if (!used.includes(s)) used.push(s); idx.forEach(i => { w[i] = k; const c = carry.findIndex(c => c.i === i); if (c >= 0) carry.splice(c, 1); }); };
    for (const c of carry.slice()) {
      if (c.rank >= T[k].rank || w[c.i]) continue;
      const s = suf(X[c.i], l), idx = members(s);
      if ((used.includes(s) || used.length < slots) && POOL[k] >= cost(idx)) take(s, idx);
    }
    const groups = shuffle([...new Set(X.filter((x, i) => !w[i] && !carry.some(c => c.i === i)).map(x => suf(x, l)))]);
    const chosen = [];
    if (slots === 1) { let r = rnd(); for (const g of groups) { if (r < QK[k]) { chosen.push(g); break; } r -= QK[k]; } }
    else groups.forEach(g => { if (rnd() < QK[k]) chosen.push(g); });
    for (const g of chosen) {
      const idx = members(g); if (!idx.length) continue;
      if (!used.includes(g) && used.length >= slots) continue;
      if (POOL[k] >= cost(idx)) take(g, idx); else idx.forEach(i => carry.push({ i, rank: T[k].rank }));
    }
  }
  return w;
}
function chooseTail(items, want, ban) {
  const nullT = [...new Set(items.filter((it, i) => !want[i]).map(it => it.tk.num[5]))];
  if (!ban) { let r = rnd(); for (const g of shuffle(nullT.slice())) { if (r < P_LT) return { d: g, lt: true }; r -= P_LT; } }
  const neutral = [...'0123456789'].filter(c => !nullT.includes(c));
  if (neutral.length) return { d: neutral[ri(neutral.length)], lt: false };
  const qty = c => items.reduce((s, it, i) => s + (!want[i] && it.tk.num[5] === c ? it.q : 0), 0);
  return { d: nullT.sort((a, b) => qty(a) - qty(b))[0], lt: true };
}
function buildMulti(items, want, tail) {
  const X = items.map(it => it.tk.num);
  const okFill = (v, l) => !X.some(x => suf(x, l) === v);
  const losers = want.map((k, i) => k ? -1 : i).filter(i => i >= 0);
  const fi = want.findIndex(k => DBFAM.includes(k));
  const dbOk = v => X.every((x, i) => i === fi ? true : (x !== v && !isKK(x, v) && (suf(x, 5) !== suf(v, 5) || (fi >= 0 && suf(x, 5) === suf(X[fi], 5)))));
  for (let tries = 0; tries < 300; tries++) {
    const B = {}; LINES.forEach(([k, n]) => B[k] = Array(n).fill(null));
    const put = (k, v) => { const f = B[k].map((e, j) => e === null ? j : -1).filter(j => j >= 0); if (!f.length) return false; B[k][f[ri(f.length)]] = v; return true; };
    want.forEach((k, i) => { if (k && SUFLEN[k] && k !== 'phu') { const v = suf(X[i], SUFLEN[k]); if (!B[k].includes(v)) put(k, v); } });
    if (fi >= 0) {
      const x = X[fi], k = want[fi], p = 1 + ri(5);
      B.db[0] = k === 'db' ? x : k === 'phu' ? ((+x[0] + 1 + ri(9)) % 10) + x.slice(1) : x.slice(0, p) + ((+x[p] + 1 + ri(9)) % 10) + x.slice(p + 1);
      if (!dbOk(B.db[0])) continue;
    } else {
      let v = null;
      if (tail.lt && rnd() < .5) { const g = X.filter((x, i) => !want[i] && x[5] === tail.d); const c = nearOf(g[ri(g.length)], 6, 2 + ri(3)); if (dbOk(c)) v = c; }   // 只拿到退本，但特別獎尾數對了好幾碼
      for (let g = 0; !v && g < 60; g++) { const c = rndDigits(5) + tail.d; if (dbOk(c)) v = c; }
      if (!v) continue; B.db[0] = v;
    }
    // 差一點就中（F 組心理設計）：只放在沒中的號碼上，且不能讓任何一組意外中獎
    const near = (k, l, m, pr) => { if (!losers.length || rnd() >= pr) return; const x = X[losers[ri(losers.length)]];
      for (let g = 0; g < 8; g++) { const v = nearOf(x, l, m); if (okFill(v, l) && !B[k].includes(v)) { put(k, v); return; } } };
    near('g8', 2, 1, .5); near('g7', 3, 2, .45); near('g6', 4, 3, .35); near('g4', 5, 4, .35);
    if (losers.length > 3) { near('g6', 4, 3, .35); near('g4', 5, 4, .35); }
    for (const [k, n, l] of LINES) for (let j = 0; j < n; j++) if (B[k][j] === null) { let v; do v = rndDigits(l); while (!okFill(v, l)); B[k][j] = v; }
    const all = LINES.flatMap(([k]) => B[k]);
    if (new Set(all).size !== all.length) continue;
    const fin = X.map(x => evaluate(x, B));
    if (want.some((k, i) => k && (!fin[i] || T[fin[i]].rank > T[k].rank))) continue;
    return { B, fin };
  }
  return null;
}
/* 決定整筆購買的結果（含水庫檢查），回傳開獎表與每組號碼的最終獎項 */
function resolve(items, forced) {
  let want = forced ? forced.want.slice() : wantTiers(items), ban = false;
  for (let round = 0; round < 40; round++) {
    const tail = forced && forced.tail ? forced.tail : chooseTail(items, want, ban);
    const r = buildMulti(items, want, tail);
    if (!r) { const i = want.findIndex(k => k); if (i >= 0) { want[i] = null; continue; } ban = true; continue; }
    const tot = {}; r.fin.forEach((k, i) => { if (k) tot[k] = (tot[k] || 0) + T[k].prize * items[i].q; });
    const bad = Object.keys(tot).find(k => POOL[k] < tot[k]);
    if (!bad || forced) return r;
    if (bad === 'lt') ban = true; else { const i = want.findIndex(k => k === bad); if (i >= 0) want[i] = null; else want = want.map(() => null); }
  }
  return buildMulti(items, items.map(() => null), chooseTail(items, items.map(() => null), true));
}
/* 純計算的一筆購買（給模擬與正式流程共用）：注水 → 抽獎 → 扣水庫 */
function settleBuy(items) {
  feedPool(items.reduce((s, it) => s + it.q, 0));
  const r = resolve(items);
  r.fin.forEach((k, i) => { if (k) POOL[k] -= T[k].prize * items[i].q; });
  return r;
}
function buildBoard(x, tier) {                         // 單組號碼（舊介面，測試用）
  const items = [{ tk: { num: x }, q: 1 }];
  const r = tier === 'lt' ? buildMulti(items, [null], { d: x[5], lt: true }) : buildMulti(items, [tier], chooseTail(items, [tier], true));
  return r ? r.B : null;
}


function setRng(r) { rng = r; }
function setPool(p) { POOL = p; }
function getPool() { return POOL; }
export { PRICE, TIERS, T, LINES, settleBuy, evaluate, setRng, setPool, getPool };
