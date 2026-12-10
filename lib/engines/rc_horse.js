// 由 dopeslot/g4/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// DopeSlot 賽馬 — 賽事引擎（Demo 版：用時鐘做種子，所有人看到同一場；正式版移到伺服器）
// 數值規則見規格書「賽馬遊戲」一節：✅ RTP 約 85%、賠率上限 500、單注賠付上限 30,000

export const CFG = {
  RTP: 0.85,            // ✅ 全平台目標返還率
  MAX_ODDS: 500,        // ✅ 賠率上限（含二重彩、單T）
  MIN_ODDS: 1.0,        // ★ 賠率下限
  MAX_PAYOUT: 30000,    // ✅ 單注最高賠付：單注 × 賠率 ≤ 30,000
  RACE_PAYOUT_CAP: null,// ✅ 機制：滿額停售；★ 金額待 Jay 定（Demo 單人不觸發）
  SLOT_SEC: 300,        // ✅ 每場 5 分鐘
  BET_SEC: 185,         // 下注約 3 分
  RUN_SEC: 85,          // 比賽 85 秒：前 20 秒入閘準備，配樂 84 秒，衝線時音樂剛好收尾
  UPSET: 1.0,           // ★ 爆冷度：越大冷門越常贏；賠率會跟著變，RTP 不變
  MC: 20000,            // 蒙地卡羅模擬次數（算各玩法機率）
  HISTORY_HOURS: 6,     // 馬經命中率回看小時數
};

// ── 亂數 ───────────────────────────────────────────────
function xmur(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; }; }
export function rng(seed) { let a = xmur(String(seed))(); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));
function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function gauss(r) { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// ── 馬庫 / 馬師庫（固定種子，每次載入都一樣）──────────────
// 馬名：仿香港馬會的吉利取名風格（原創）
const HORSE_NAMES = '金運滿堂 福星貴人 好運連環 富貴旺財 嘉駿星輝 喜樂常勝 鴻福齊天 金鑽滿屋 勝利在望 財源廣進 瑞氣千條 吉祥如意 威龍得勝 駿業宏開 旺財寶寶 開心常勝 星運亨通 福運來臨 至尊好友 美滿勝利 金牌好運 貴人相助 步步為贏 大利星光 喜氣洋洋 一本萬利 金星閃耀 龍騰盛世 好事成雙 富甲天下 金財寶貝 樂勝之星 運財童子 鴻運高照 招財進寶 喜運連連 勝券在握 精英之友 福滿乾坤 金城好友 快樂寶駒 祥龍獻瑞 威震八方 財星高照 好友常在 至勝金駒 金獅王者 福氣多多 嘉運亨通 寶島明珠 好彩頭 大好時光 富貴吉星 金福滿門 錦繡友誼 常勝將軍 開運之星 利是滿袋 好運當頭 喜上加喜 金馬奔騰 福祿壽喜 銀河好友 金牛旺財 星光燦爛 齊齊勝利 眾望所歸 快活好友 金鳳呈祥 精彩人生 威威得意 必勝之選 日日進步 富豪之星 勁好運 開心快活 金鑽之心 運氣王 黃金歲月 喜樂心田 美好時代 加官晉爵 一帆風順 心想事成 年年有餘 歡樂滿堂 好運之星 金滿城 福星樂樂 勝利快車 強勁之風 永遠好運 星級寶駒 鴻圖大展 豐盛時光 好家駒 大吉星 旺旺來 金光大道 萬事勝意'.split(' ');
// 英文馬名：和上面中文名一一對應（意譯，仿香港馬會英文名風格）
const HORSE_NAMES_EN = ["Golden Abundance", "Lucky Patron", "Lucky Chain", "Rich And Prosperous", "Starlight Steed", "Joyful Winner", "Heavenly Blessing", "House Of Diamonds", "Victory In Sight", "Wealth Flowing", "Thousand Blessings", "Good Omen", "Mighty Dragon", "Grand Opening", "Lucky Baby", "Happy Champion", "Lucky Star Rising", "Fortune Arrives", "Supreme Friend", "Sweet Victory", "Gold Medal Luck", "Helping Hand", "Step By Step", "Big Profit Star", "Full Of Joy", "Ten Thousand Returns", "Shining Gold Star", "Dragon Era", "Double Delight", "Richest Of All", "Golden Treasure", "Easy Winner", "Fortune Boy", "Bright Fortune", "Money Magnet", "Joy After Joy", "Sure Thing", "Elite Friend", "Blessings Everywhere", "Golden City Friend", "Happy Colt", "Auspicious Dragon", "Mighty Thunder", "Wealth Star", "Friends Forever", "Supreme Gold Colt", "Golden Lion Crown", "Plenty Of Luck", "Smooth Fortune", "Island Pearl", "Good Start", "Great Times", "Noble Star", "Golden Doorway", "Silk Friendship", "Ever Victorious", "Turning Star", "Red Packet Rich", "Luck Ahead", "Double Happiness", "Galloping Gold", "Four Blessings", "Galaxy Friend", "Golden Bull", "Starry Night", "All Together Win", "Popular Choice", "Merry Friend", "Golden Phoenix", "Brilliant Life", "Proud And Mighty", "Winning Choice", "Better Every Day", "Tycoon Star", "Super Lucky", "Carefree", "Diamond Heart", "King Of Luck", "Golden Years", "Joyful Heart", "Beautiful Era", "Promotion", "Smooth Sailing", "Dreams Come True", "Year Of Plenty", "Full House Joy", "Lucky Star", "City Of Gold", "Merry Star", "Victory Express", "Strong Wind", "Forever Lucky", "Star Colt", "Grand Plan", "Rich Times", "Home Run", "Grand Omen", "Prosper Prosper", "Golden Road", "All Goes Well"];
export const BREEDS = [
  { zh: '純種馬', spd: 6, sta: 2, brs: 3 },
  { zh: '阿拉伯馬', spd: -2, sta: 12, brs: -2 },
  { zh: '夸特馬', spd: 4, sta: -10, brs: 12 },
  { zh: '溫血馬', spd: 0, sta: 4, brs: 0, con: 15 },
];
export const STYLES = ['領放', '跟前', '居中', '後追'];
const COATS = [0x6b3a1e, 0x8a4b22, 0x3b2414, 0x1c1410, 0x9a9a98, 0xd8d4cc, 0xb06a2c, 0x4a2a18];
// 馬師：英文名 / 拼音姓 ✅
const FIRST = 'Leo Kevin Jason Eric Alan Victor Sam Ken Ivan Max Noah Owen Luca Marco Felix Oscar Hugo Adam Ben Chris Daniel Ethan Gary Henry Jack Kyle Liam Mike Nick Peter Tony Dean Bryan Colin Derek Evan Wes Ray Joel Ian'.split(' ');
const LAST = 'Chen Lin Huang Chang Lee Wang Wu Liu Tsai Yang Hsu Cheng Hsieh Kuo Hung Tseng Chiu Liao Lai Chou Yeh Su Chuang Lu Chiang Ko Hsiao Lo Kao Pan Chien Chu Chung Peng Yu Chao Walker Carter Hayes Bennett Foster Grant Hughes Reed Shaw Wells Ellis Price Marsh Ford Lane Blake Cole Fox Hart Knight'.split(' ');
export const HORSES = (() => {
  const r = rng('horse-pool-v1');
  return HORSE_NAMES.slice(0, 100).map((name, id) => {
    const breed = r() < .5 ? 0 : r() < .4 ? 1 : r() < .5 ? 2 : 3;
    const b = BREEDS[breed];
    const clamp = v => Math.max(35, Math.min(99, Math.round(v)));
    return {
      id, name, en: HORSE_NAMES_EN[id], breed,
      spd: clamp(55 + gauss(r) * 11 + b.spd), sta: clamp(55 + gauss(r) * 11 + b.sta),
      brs: clamp(55 + gauss(r) * 11 + b.brs), con: clamp(55 + gauss(r) * 12 + (b.con || 0)),
      dist: pick(r, ['S', 'M', 'M', 'L']), style: ri(r, 0, 3),
      surf: pick(r, ['草', '草', '泥', '雙']), wet: r() < .3,
      coat: pick(r, COATS), age: ri(r, 3, 7),
    };
  });
})();
export const JOCKEY_COUNT = 72; // ★ 每小時 64 匹出賽各配一位，不會有一人騎兩匹
export const JOCKEYS = (() => {
  const r = rng('jockey-pool-v2'); const used = new Set(), usedLast = new Set();
  return Array.from({ length: JOCKEY_COUNT }, (_, id) => {
    let first, last; do { first = pick(r, FIRST); last = pick(r, LAST); } while (used.has(first + last) || (usedLast.has(last) && r() < .7)); used.add(first + last); usedLast.add(last);
    const tier = id < 6 ? 'S' : id < 22 ? 'A' : id < 52 ? 'B' : 'C';
    return { id, name: `${first} ${last}`, tier, skill: pick(r, ['起步', '過彎', '衝刺']), fav: ri(r, 0, 3) };
  });
})();
const TIER_BONUS = { S: 6, A: 4, B: 2, C: 0 };

// 今日狀態：-2..+2，每天（台灣日期）重抽
export function dayKey(ms) { return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10); }
export function horseForm(h, day) { return ri(rng(`hform:${day}:${h.id}`), -2, 2); }
export function jockeyForm(j, day) { return ri(rng(`jform:${day}:${j.id}`), -2, 2); }

// ── 賽程：每小時 12 場 ✅ ─────────────────────────────────
export const RACE_KIND = { heat: '預賽', semi: '準決賽', final: '決賽', cup: '逆襲盃' };
const DISTS = [1000, 1200, 1400, 1600, 1800, 2000, 2400];

function conditions(r, kind) {
  const distance = kind === 'final' ? pick(r, [1600, 2000, 2400]) : pick(r, DISTS);
  const surface = r() < .7 ? '草地' : '泥地';
  const x = r(); const going = x < .6 ? '良' : x < .85 ? '稍重' : '重';
  const weather = going === '良' ? (r() < .7 ? '晴' : '陰') : going === '稍重' ? '陰' : '雨';
  return { distance, surface, going, weather, night: kind === 'cup' };
}

// 一小時的計畫：每場名單、條件、結果都由種子決定
const planCache = new Map();
// 營運商模式：比賽結果的種子由營運商伺服器保管，停止下注後才交給遊戲。OP.seed(hourKey, idx) 回那一場的種子字串（還沒公布回 null，這時算出來的結果只是佔位，不會顯示）。
// 沒設 OP.seed 就是官網試玩：照時鐘當種子，跟以前一樣。
export const OP = { seed: null };
export function resetPlans() { planCache.clear(); }
const resultSeed = (hourKey, idx) => { if (!OP.seed) return `result:${hourKey}:${idx}`; const s = OP.seed(hourKey, idx); return `result:${s || 'pending'}:${hourKey}:${idx}`; };
export function hourPlan(hourKey) {
  if (planCache.has(hourKey)) return planCache.get(hourKey);
  const r = rng(`hour:${hourKey}`);
  const day = dayKey(hourKey * 3600e3);
  const runners = shuffle(r, HORSES.map(h => h.id)).slice(0, 64);
  const jk = shuffle(r, JOCKEYS.map(j => j.id));
  const jockeyOf = {}; // ✅ 一小時內固定一位
  runners.forEach((hid, i) => { jockeyOf[hid] = jk[i]; }); // 64 位不同馬師
  const runs = {}; // 本小時已出賽次數（體力）
  const races = [];
  const mk = (idx, kind, label, horseIds) => {
    const rr = rng(`race:${hourKey}:${idx}`);
    const cond = conditions(rr, kind);
    const gates = shuffle(rr, [1, 2, 3, 4, 5, 6, 7, 8]);
    const entrants = horseIds.map((hid, k) => ({ hid, jid: jockeyOf[hid], gate: gates[k], sub: false, runsBefore: runs[hid] || 0, coat: HORSES[hid].coat, style: HORSES[hid].style }));
    entrants.sort((a, b) => a.gate - b.gate);
    const race = { hourKey, idx, kind, label, day, ...cond, entrants };
    race.ratings = entrants.map(e => rating(race, e));
    race.sigmas = entrants.map(e => sigmaOf(HORSES[e.hid]));
    race.result = sampleOrder(race, rng(resultSeed(hourKey, idx)));
    if (OP.seed && !OP.seed(hourKey, idx)) race.pending = true;
    entrants.forEach(e => { runs[e.hid] = (runs[e.hid] || 0) + 1; });
    races.push(race);
    return race;
  };
  const heatLabel = 'ABCDEFGH';
  const heats = [];
  for (let h = 0; h < 8; h++) heats.push(mk(h, 'heat', `預賽 ${heatLabel[h]} 組`, runners.filter((_, i) => i % 8 === h)));
  const top = (race, a, b) => race.result.order.slice(a, b).map(i => race.entrants[i].hid);
  const semiA = mk(8, 'semi', '準決賽 A 組', heats.slice(0, 4).flatMap(x => top(x, 0, 2)));
  const semiB = mk(9, 'semi', '準決賽 B 組', heats.slice(4).flatMap(x => top(x, 0, 2)));
  mk(10, 'final', '決賽', [...top(semiA, 0, 4), ...top(semiB, 0, 4)]);
  mk(11, 'cup', '逆襲盃', [...top(semiA, 4, 8), ...top(semiB, 4, 8)]); // ✅ 進 16 強沒進 8 強
  const plan = { hourKey, day, races };
  planCache.set(hourKey, plan);
  if (planCache.size > 12) planCache.delete(planCache.keys().next().value);
  return plan;
}

// ── 評分模型 ───────────────────────────────────────────
export function dKey(distance) { return distance <= 1200 ? 'S' : distance <= 1800 ? 'M' : 'L'; }
export function factors(race, e) {
  const h = HORSES[e.hid], j = JOCKEYS[e.jid], dk = dKey(race.distance);
  const w = { S: [.5, .35, .15], M: [.5, .25, .3], L: [.5, .15, .45] }[dk];
  const f = {};
  f.base = h.spd * w[0] + h.brs * w[1] + h.sta * w[2];
  f.dist = h.dist === dk ? 4 : (h.dist === 'M' || dk === 'M') ? 0 : -4;
  const surf = race.surface === '草地' ? '草' : '泥';
  f.surf = h.surf === '雙' ? 1 : h.surf === surf ? 3 : -4;
  f.going = race.going === '良' ? (h.wet ? -1 : 1) : (h.wet ? 4 : race.going === '重' ? -4 : -2);
  f.form = horseForm(h, race.day) * 2.5;
  f.jockey = TIER_BONUS[j.tier] + jockeyForm(j, race.day) * 1.5 + (j.fav === h.style ? 2 : 0)
    + (j.skill === '起步' && h.style === 0 ? 1.5 : 0) + (j.skill === '衝刺' && h.style === 3 ? 1.5 : 0) + (j.skill === '過彎' && dk === 'L' ? 1 : 0)
    - (e.sub ? 2 : 0);
  f.gate = dk === 'S' ? (4.5 - e.gate) * .25 : 0;
  f.fatigue = -e.runsBefore * (100 - h.sta) / 100 * 3 * (race.distance / 1600); // ✅ 體力是特性之一
  return f;
}
function rating(race, e) { const f = factors(race, e); return Object.values(f).reduce((a, b) => a + b, 0); }
function sigmaOf(h) { return 16 * CFG.UPSET * (1.6 - h.con / 100); }

function sampleOrder(race, r) {
  const perf = race.ratings.map((x, i) => x + gauss(r) * race.sigmas[i]);
  const order = perf.map((_, i) => i).sort((a, b) => perf[b] - perf[a]);
  // 馬身差：表現差換算
  const gaps = order.slice(1).map((i, k) => Math.max(.05, Math.min(4, (perf[order[k]] - perf[i]) * .12)));
  return { order, gaps, perf };
}

// 一場 8 匹，玩法機率（蒙地卡羅）
export function probabilities(race) {
  if (race.probs) return race.probs;
  const n = race.entrants.length, r = rng(`mc:${race.hourKey}:${race.idx}`);
  const W = new Float64Array(n), P = new Float64Array(n), Q = new Float64Array(n * n), QP = new Float64Array(n * n), E = new Float64Array(n * n), T = new Float64Array(n * n * n);
  const perf = new Float64Array(n), idx = [...Array(n).keys()];
  for (let s = 0; s < CFG.MC; s++) {
    for (let i = 0; i < n; i++) perf[i] = race.ratings[i] + gauss(r) * race.sigmas[i];
    idx.sort((a, b) => perf[b] - perf[a]);
    const [a, b, c] = idx;
    W[a]++; P[a]++; P[b]++; P[c]++;
    Q[Math.min(a, b) * n + Math.max(a, b)]++;
    for (const [x, y] of [[a, b], [a, c], [b, c]]) QP[Math.min(x, y) * n + Math.max(x, y)]++;
    E[a * n + b]++;
    const t = [a, b, c].sort((x, y) => x - y); T[(t[0] * n + t[1]) * n + t[2]]++;
  }
  const N = CFG.MC;
  race.probs = { n, W: [...W].map(x => x / N), P: [...P].map(x => x / N), Q: [...Q].map(x => x / N), QP: [...QP].map(x => x / N), E: [...E].map(x => x / N), T: [...T].map(x => x / N) };
  return race.probs;
}

// ✅ 賠率 = RTP ÷ 勝率，封頂 500
export function oddsFromP(p) {
  if (p <= 0) return CFG.MAX_ODDS;
  let o = CFG.RTP / p;
  o = o < 10 ? Math.floor(o * 10) / 10 : Math.floor(o);
  return Math.max(CFG.MIN_ODDS, Math.min(CFG.MAX_ODDS, o));
}

// 玩法定義：sel 是出賽表的位置索引（0..7）
export const BET_TYPES = [
  { key: 'W', en: 'WIN', zh: '獨贏', pick: 1, ordered: false, hint: '猜第 1 名' },
  { key: 'P', en: 'PLACE', zh: '位置', pick: 1, ordered: false, hint: '猜前 3 名其中一匹' },
  { key: 'Q', en: 'QUINELLA', zh: '連贏', pick: 2, ordered: false, hint: '猜前 2 名，不分順序' },
  { key: 'QP', en: 'Q-PLACE', zh: '位置Q', pick: 2, ordered: false, hint: '2 匹都進前 3 名' },
  { key: 'E', en: 'FORECAST', zh: '二重彩', pick: 2, ordered: true, hint: '猜前 2 名，照順序' },
  { key: 'T', en: 'TRIO', zh: '單T', pick: 3, ordered: false, hint: '猜前 3 名，不分順序' },
];
export function betProb(race, type, sel) {
  const p = probabilities(race), n = p.n;
  if (type === 'W') return p.W[sel[0]];
  if (type === 'P') return p.P[sel[0]];
  if (type === 'E') return p.E[sel[0] * n + sel[1]];
  const s = sel.slice().sort((a, b) => a - b);
  if (type === 'Q') return p.Q[s[0] * n + s[1]];
  if (type === 'QP') return p.QP[s[0] * n + s[1]];
  if (type === 'T') return p.T[(s[0] * n + s[1]) * n + s[2]];
}
export const betOdds = (race, type, sel) => oddsFromP(betProb(race, type, sel));
export function betWins(race, type, sel) {
  const [a, b, c] = race.result.order; const top3 = [a, b, c];
  if (type === 'W') return sel[0] === a;
  if (type === 'P') return top3.includes(sel[0]);
  if (type === 'Q') return sel.includes(a) && sel.includes(b);
  if (type === 'QP') return sel.every(x => top3.includes(x));
  if (type === 'E') return sel[0] === a && sel[1] === b;
  if (type === 'T') return sel.every(x => top3.includes(x));
}
// ✅ 單注最高下注額 = 30,000 ÷ 賠率
export const maxStake = odds => Math.floor(CFG.MAX_PAYOUT / odds);

// ── 馬經（四家）✅ 只用賽前公開資料，看不到結果 ───────────
export const TIPSTERS = [
  { key: 'data', name: '數據王 老K', style: '數據派，專推熱門', en: 'Data King K', styleEn: 'Numbers man — backs the favourites' },
  { key: 'dark', name: '黑馬獵人 阿飛', style: '冷門派，專挑黑馬', en: 'Longshot Hunter Fei', styleEn: 'Contrarian — hunts for dark horses' },
  { key: 'gossip', name: '明燈週報', style: '獨家內幕，專報小道消息', en: 'Beacon Weekly', styleEn: 'Stable whispers and inside stories' },
  { key: 'king', name: '馬王榮', style: '專研品種與狀態，港式馬經老手', en: 'Horse King Wing', styleEn: 'Veteran form reader — breeding and condition' },
];
const DIST_ZH = { S: '短途', M: '中距離', L: '長途' }, DIST_EN = { S: 'sprint', M: 'middle-distance', L: 'staying' }, SURF_EN = { 草地: 'turf', 泥地: 'dirt' };
export function tips(race) {
  const r = rng(`tips:${race.hourKey}:${race.idx}`);
  const E = race.entrants, F = E.map(e => factors(race, e));
  const H = i => HORSES[E[i].hid], J = i => JOCKEYS[E[i].jid], G = i => E[i].gate;
  const score = race.ratings.map((x, i) => ({ i, x }));
  const byRating = score.slice().sort((a, b) => b.x - a.x).map(s => s.i);
  const order = f => score.map(s => ({ i: s.i, v: f(s) })).sort((a, b) => b.v - a.v).map(s => s.i);
  // 1. 數據派：評分 + 小雜訊
  const data = order(s => s.x + gauss(r) * 1.5);
  // 2. 冷門派：評分第 4 名以後，挑場地/距離最合的
  const fit = i => F[i].surf + F[i].going + F[i].dist + F[i].form + gauss(r) * 2.5;
  const longs = byRating.slice(3).sort((a, b) => fit(b) - fit(a));
  const dark = [longs[0], longs[1], byRating[0], longs[2]];
  // 3. 明燈週報：看今日狀態、馬師手風，雜訊大
  const gossip = order(s => F[s.i].form * 1.6 + jockeyForm(J(s.i), race.day) * 2 + s.x * .25 + gauss(r) * 5);
  // 4. 馬王榮：評分再加重品種合不合、狀態
  const king = order(s => s.x + F[s.i].form * .6 + F[s.i].dist * .5 + gauss(r) * 2);

  const plain = i => {
    const e = E[i], h = H(i), j = J(i), f = F[i], bits = [], en = [];
    const add = (zh, eng) => { bits.push(zh); en.push(eng); };
    if (f.form >= 5) add('今日狀態極佳', 'in top form today'); else if (f.form > 0) add('狀態上揚', 'on the upgrade');
    if (f.surf >= 3) add(`${race.surface}專家`, `${SURF_EN[race.surface]} specialist`);
    if (race.going !== '良' && h.wet) add('濕地越跑越勇', 'thrives on a wet track');
    if (f.dist >= 4) add(`${race.distance}m 正合腳`, `${race.distance}m is the ideal trip`);
    if (j.tier === 'S') add(`王牌馬師 ${j.name} 坐鎮`, `top jockey ${j.name} aboard`);
    if (e.runsBefore === 0 && race.kind !== 'heat') add('體力滿檔', 'fresh legs');
    if (h.style === 3) add('後段爆發力強', 'strong late kick');
    if (h.style === 0) add('一出閘就搶前', 'jumps and leads');
    if (!bits.length) add('各項數據平均，穩定', 'a consistent all-rounder');
    return [`${e.gate} 號 ${h.name}：${bits.slice(0, 2).join('，')}。`, `#${e.gate} ${h.en}: ${en.slice(0, 2).join(', ')}.`];
  };
  const gossipNote = () => {
    const [a, b] = gossip, fav = byRating[0], lines = [], en = [];
    const poolEn = [
      `Word is #${G(a)} ${H(a).en} has been moving sweetly in morning trackwork, and the stable is very confident`,
      `The trainer was spotted grinning ear to ear outside #${G(a)}'s box this morning`,
      `Sources say #${G(a)} cleaned up every oat last night and is full of energy`,
      `Big money is said to be quietly backing #${G(a)}`,
      `Rumour has it #${G(a)}'s owner has already booked the victory dinner`,
    ];
    const pool = [
      `據悉 ${G(a)} 號${H(a).name}近日晨操步伐輕快，馬房上下信心十足`,
      `有人目擊練馬師一早到馬房，對 ${G(a)} 號笑到合不攏嘴`,
      `消息指 ${G(a)} 號昨晚食量大增，精神十足`,
      `場內傳出有大戶靜靜吸納 ${G(a)} 號`,
      `聽聞 ${G(a)} 號馬主已經訂好慶功宴`,
    ];
    const pi = Math.floor(r() * pool.length); lines.push(pool[pi]); en.push(poolEn[pi]);
    if (jockeyForm(J(b), race.day) > 0) { lines.push(`坊間盛傳 ${J(b).name} 近日手風順，${G(b)} 號志在必得`); en.push(`the word around town is that ${J(b).name} is riding hot, and #${G(b)} is here to win`); }
    else if (F[fav].form < 0 && fav !== a) { lines.push(`另傳大熱門 ${G(fav)} 號今早略顯不安，未知會否影響發揮`); en.push(`we also hear the favourite #${G(fav)} looked unsettled this morning`); }
    else { lines.push(`${G(b)} 號同場有內幕，值得留意`); en.push(`#${G(b)} has an inside story of its own — worth watching`); }
    return [lines.join('；') + '。', en.join('; ') + '.'];
  };
  const kingNote = () => {
    const BREED = ['純種馬血統純正，速度均衡', '阿拉伯馬耐力底子厚，越跑越有', '夸特馬短途爆發一流，起步快', '溫血馬性情穩定，表現穩陣'];
    const COND = ['氣色欠佳，不宜追', '狀態麻麻，宜觀望', '狀態平平', '操練積極，狀態回勇', '狀態大勇，毛色光亮'];
    const BREED_EN = ['a pure Thoroughbred with well-balanced speed', 'an Arabian with deep stamina that keeps finding more', 'a Quarter Horse with explosive early pace', 'a Warmblood with a calm, reliable temperament'];
    const COND_EN = ['coat looks dull — avoid', 'patchy form — wait and see', 'form is ordinary', 'working keenly and back in form', 'in peak condition, coat gleaming'];
    const [a, b, c] = king, ha = H(a), fa = F[a], e = E[a];
    const p1 = [`${G(a)} 號${ha.name}，${BREED[ha.breed]}`, COND[horseForm(ha, race.day) + 2]];
    const q1 = [`#${G(a)} ${ha.en} is ${BREED_EN[ha.breed]}`, COND_EN[horseForm(ha, race.day) + 2]];
    if (fa.dist >= 4) { p1.push(`今仗 ${race.distance} 米正合腳`); q1.push(`${race.distance}m is the ideal trip`); }
    else if (fa.dist < 0) { p1.push(`${race.distance} 米${ha.dist === 'S' ? '稍長' : '稍短'}，要打個問號`); q1.push(`${race.distance}m is a little ${ha.dist === 'S' ? 'far' : 'short'}, a question mark`); }
    if (e.gate <= 3) { p1.push('抽得內檔'); q1.push('drew an inside gate'); } else if (e.gate >= 7) { p1.push('外檔要蝕位'); q1.push('the wide draw will cost ground'); }
    p1.push('可作膽');
    const hb = H(b), hc = H(c);
    const p2 = `${G(b)} 號${hb.style === 3 ? '後上力強' : hb.style === 0 ? '宜放頭' : '跑法靈活'}，作次選；${G(c)} 號${DIST_ZH[hc.dist]}好手，可補腳`;
    const q2 = `#${G(b)} ${hb.style === 3 ? 'finishes powerfully' : hb.style === 0 ? 'is best ridden from the front' : 'is tactically versatile'} — second choice; #${G(c)} is a ${DIST_EN[hc.dist]} specialist, worth including for a place`;
    return [`${p1.join('，')}。${p2}。`, `${q1[0]}; ${q1.slice(1).join(', ')} — my banker. ${q2}.`];
  };
  return [
    { picks: data.slice(0, 4), notes: plain(data[0]) },
    { picks: dark, notes: plain(longs[0]) },
    { picks: gossip.slice(0, 4), notes: gossipNote() },
    { picks: king.slice(0, 4), notes: kingNote() },
  ].map(t => ({ picks: t.picks, note: t.notes[0], noteEn: t.notes[1] }));
}

// 命中率：回看前幾小時的真實賽果（◎ 進前 3 名）
export function tipsterRecord(hourKey, uptoIdx) {
  const n = TIPSTERS.length, hit = Array(n).fill(0), tot = Array(n).fill(0);
  for (let k = hourKey - CFG.HISTORY_HOURS; k <= hourKey; k++) {
    const plan = hourPlan(k);
    for (const race of plan.races) {
      if (k === hourKey && race.idx >= uptoIdx) break;
      const t = tips(race), top3 = race.result.order.slice(0, 3);
      t.forEach((x, i) => { tot[i]++; if (top3.includes(x.picks[0])) hit[i]++; });
    }
  }
  return hit.map((h, i) => ({ hit: h, total: tot[i], rate: tot[i] ? h / tot[i] : 0 }));
}

// ── 時間 ───────────────────────────────────────────────
export function locate(nowMs) {
  const hourKey = Math.floor(nowMs / 3600e3);
  const sec = (nowMs - hourKey * 3600e3) / 1000;
  const idx = Math.min(11, Math.floor(sec / CFG.SLOT_SEC));
  const t = sec - idx * CFG.SLOT_SEC;
  const phase = t < CFG.BET_SEC ? 'bet' : t < CFG.BET_SEC + CFG.RUN_SEC ? 'run' : 'result';
  return { hourKey, idx, t, phase, raceStartMs: hourKey * 3600e3 + idx * CFG.SLOT_SEC * 1000 };
}
