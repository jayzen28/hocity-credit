// 由 dopeslot/racing/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// DopeSlot 賽車 — 賽事引擎（Demo 版：用時鐘做種子，所有人看到同一場；正式版移到伺服器）
// ✅ 玩法與賠率參考北京 PK10：10 台車、純隨機（每台車每個名次機率相同）、賠率固定
// ✅ 每 5 分鐘一場，所有營運商同一場；✅ 單注賠付上限 30,000

export const CFG = {
  RTP: 0.95,            // ✅ 我方設定的回收上限 95%（原 PK10 業界約 99%，加營運商 1% 返水會到 100%，可被洗碼）
  // ✅ 營運商可在後台調低賠率，但不能高於我方設定：
  OP_RTP: null,         //   整體回收（例 0.93），null = 用我方設定
  OP_ODDS: {},          //   個別玩法賠率，鍵：N、S、D、G:3…G:19、GS:B/GS:S/GS:O/GS:E，例 { N: 9.2 }
  MAX_PAYOUT: 30000,    // ✅ 單注 × 賠率 ≤ 30,000
  SLOT_SEC: 300,        // ✅ 每場 5 分鐘
  BET_SEC: 185,
  RUN_SEC: 85,
  HISTORY: 20,          // 走勢頁顯示最近幾場
};

// ── 亂數（與賽馬、賽艇相同）────────────────────────────
function xmur(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; }; }
export function rng(seed) { let a = xmur(String(seed))(); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ── 車輛：1–10 號，顏色沿用 PK10 的慣用配色 ─────────────────
export const N = 10;
export const CAR_CSS = ['#f2d21e', '#1e7fe0', '#4b4f57', '#f07c1c', '#27c4d8', '#5a3fd6', '#b9bec6', '#e02a2a', '#7a1420', '#22a84a'];
export const CAR_INK = ['#111', '#fff', '#fff', '#111', '#111', '#fff', '#111', '#fff', '#fff', '#fff'];

// ── 賽程：每小時 12 場，各場獨立 ─────────────────────────
const planCache = new Map();
// 營運商模式：比賽結果的種子由營運商伺服器保管，停止下注後才交給遊戲。OP.seed(hourKey, idx) 回那一場的種子字串（還沒公布回 null，這時算出來的結果只是佔位，不會顯示）。
// 沒設 OP.seed 就是官網試玩：照時鐘當種子，跟以前一樣。
export const OP = { seed: null };
export function resetPlans() { planCache.clear(); }
const resultSeed = (hourKey, idx) => { if (!OP.seed) return `pk10:${hourKey}:${idx}`; const s = OP.seed(hourKey, idx); return `pk10:${s || 'pending'}:${hourKey}:${idx}`; };
export function hourPlan(hourKey) {
  if (planCache.has(hourKey)) return planCache.get(hourKey);
  const races = [];
  for (let idx = 0; idx < 12; idx++) {
    const r = rng(resultSeed(hourKey, idx));
    const order = shuffle(r, [...Array(N).keys()]);          // order[名次] = 車號 - 1；均勻隨機排列
    const rank = []; order.forEach((c, k) => rank[c] = k);
    races.push({ hourKey, idx, no: (hourKey % 100000) * 12 + idx + 1, weather: (OP.seed ? rng(`pk10w:${hourKey}:${idx}`)() : r()) < .7 ? '晴' : '陰', night: false, ...(OP.seed && !OP.seed(hourKey, idx) ? { pending: true } : {}),
      entrants: [...Array(N).keys()].map(i => ({ no: i + 1 })), result: { order, rank, sum: order[0] + order[1] + 2 } });
  }
  const plan = { hourKey, races }; planCache.set(hourKey, plan);
  if (planCache.size > 12) planCache.delete(planCache.keys().next().value);
  return plan;
}

// ── 玩法（同 PK10）──────────────────────────────────────
// N  定位膽：猜第 p 名是幾號車          sel = [p(0-9), 車號(1-10)]
// S  兩面：  第 p 名的號碼 大/小/單/雙   sel = [p, 'B'|'S'|'O'|'E']
// D  龍虎：  第 k 名對第 11-k 名比號碼    sel = [k(0-4), 'D'|'T']   龍 = 前面名次的號碼較大
// G  冠亞和：冠軍 + 亞軍號碼總和 3–19     sel = [和值]
// GS 冠亞和兩面：大(≥12)/小(≤11)/單/雙    sel = ['B'|'S'|'O'|'E']
const SUM_WAYS = {}; for (let a = 1; a <= N; a++) for (let b = 1; b <= N; b++) if (a !== b) SUM_WAYS[a + b] = (SUM_WAYS[a + b] || 0) + 1; // 共 90 種
const sumP = s => SUM_WAYS[s] / 90;
const SIDE = { B: n => n >= 6, S: n => n <= 5, O: n => n % 2 === 1, E: n => n % 2 === 0 };
const GSIDE = { B: s => s >= 12, S: s => s <= 11, O: s => s % 2 === 1, E: s => s % 2 === 0 };
export function betProb(type, sel) {
  if (type === 'N') return 1 / N;
  if (type === 'S' || type === 'D') return .5;
  if (type === 'G') return sumP(sel[0]);
  if (type === 'GS') { let p = 0; for (let s = 3; s <= 19; s++) if (GSIDE[sel[0]](s)) p += sumP(s); return p; }
  return 0;
}
// 賠率 = RTP ÷ 機率，無條件捨去到小數 2 位：定位 9.5、兩面與龍虎 1.9、冠亞和依組合數
const oddsKey = (type, sel) => type === 'G' ? `G:${sel[0]}` : type === 'GS' ? `GS:${sel[0]}` : type;
export function betOdds(race, type, sel) {
  const rtp = Math.min(CFG.RTP, CFG.OP_RTP > 0 ? CFG.OP_RTP : CFG.RTP);
  const ours = Math.floor(rtp / betProb(type, sel) * 100 + 1e-6) / 100, op = CFG.OP_ODDS[oddsKey(type, sel)];
  return op > 0 ? Math.min(ours, op) : ours;          // 營運商設定只能更低，設高一律無效
}
// 後台寫入營運商設定（正式版由伺服器載入）；超過我方上限的值會被忽略
export function setOperatorOdds({ rtp = null, odds = {} } = {}) { CFG.OP_RTP = rtp; CFG.OP_ODDS = { ...odds }; }
export function betWins(race, type, sel) {
  const o = race.result.order, num = p => o[p] + 1;
  if (type === 'N') return num(sel[0]) === sel[1];
  if (type === 'S') return SIDE[sel[1]](num(sel[0]));
  if (type === 'D') { const a = num(sel[0]), b = num(N - 1 - sel[0]); return sel[1] === 'D' ? a > b : a < b; }
  if (type === 'G') return race.result.sum === sel[0];
  if (type === 'GS') return GSIDE[sel[0]](race.result.sum);
  return false;
}
export const maxStake = odds => Math.floor(CFG.MAX_PAYOUT / odds);
export const SIDE_ZH = { B: '大', S: '小', O: '單', E: '雙', D: '龍', T: '虎' }, SIDE_EN = { B: 'Big', S: 'Small', O: 'Odd', E: 'Even', D: 'Dragon', T: 'Tiger' };
export const POS_ZH = ['冠軍', '亞軍', '第三名', '第四名', '第五名', '第六名', '第七名', '第八名', '第九名', '第十名'];
export const POS_EN = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
export function betLabel(type, sel, en) {
  const side = k => (en ? SIDE_EN : SIDE_ZH)[k], pos = p => (en ? POS_EN : POS_ZH)[p];
  if (type === 'N') return en ? `${pos(sel[0])}: No.${sel[1]}` : `${pos(sel[0])} ${sel[1]} 號`;
  if (type === 'S') return en ? `${pos(sel[0])}: ${side(sel[1])}` : `${pos(sel[0])} ${side(sel[1])}`;
  if (type === 'D') return en ? `${pos(sel[0])} v ${pos(N - 1 - sel[0])}: ${side(sel[1])}` : `${pos(sel[0])}對${pos(N - 1 - sel[0])} ${side(sel[1])}`;
  if (type === 'G') return en ? `Top-two sum ${sel[0]}` : `冠亞和 ${sel[0]}`;
  return en ? `Top-two sum: ${side(sel[0])}` : `冠亞和 ${side(sel[0])}`;
}
export const TYPE_ZH = { N: '定位', S: '兩面', D: '龍虎', G: '冠亞和', GS: '冠亞和' }, TYPE_EN = { N: 'POSITION', S: 'SIDES', D: 'DRAGON', G: 'SUM', GS: 'SUM' };

// ── 時鐘 → 目前場次 ─────────────────────────────────────
export function locate(nowMs) {
  const hourKey = Math.floor(nowMs / 3600e3), sec = (nowMs - hourKey * 3600e3) / 1000;
  const idx = Math.min(11, Math.floor(sec / CFG.SLOT_SEC)), t = sec - idx * CFG.SLOT_SEC;
  const phase = t < CFG.BET_SEC ? 'bet' : t < CFG.BET_SEC + CFG.RUN_SEC ? 'run' : 'result';
  return { hourKey, idx, t, phase, raceStartMs: hourKey * 3600e3 + idx * CFG.SLOT_SEC * 1000 };
}
// 最近已開出的場次（新 → 舊），走勢頁用
export function history(loc, n = CFG.HISTORY) {
  const out = []; let h = loc.hourKey, i = loc.phase === 'result' ? loc.idx : loc.idx - 1;
  while (out.length < n) { if (i < 0) { h--; i = 11; } out.push(hourPlan(h).races[i]); i--; }
  return out;
}
