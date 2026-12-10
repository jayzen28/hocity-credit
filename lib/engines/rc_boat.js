// 由 dopeslot/boatrace/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// DopeSlot 日式賽艇 — 賽事引擎（Demo 版：用時鐘做種子，所有人看到同一場；正式版移到伺服器）
// 架構沿用 DOPE DERBY 賽馬。✅ 每 5 分鐘一場、各場獨立（不分輪次、不晉級）；✅ 6 艇；✅ 不做偷跑
// ✅ RTP 約 85%、賠率上限 500（含 3 連單）、單注賠付上限 30,000

export const CFG = {
  RTP: 0.85,            // ✅ 全平台目標返還率
  MAX_ODDS: 500,        // ✅ 賠率上限
  MIN_ODDS: 1.0,
  MAX_PAYOUT: 30000,    // ✅ 單注 × 賠率 ≤ 30,000
  SLOT_SEC: 300,        // ✅ 每場 5 分鐘
  BET_SEC: 185,
  RUN_SEC: 85,          // 前 20 秒是待機行動與起跑，配樂結束剛好衝線
  UPSET: 1.0,           // ★ 爆冷度
  MC: 20000,
  HISTORY_HOURS: 6,
  LAPS: 3,              // 1800m（3 周）
};

// ── 亂數（與賽馬相同）──────────────────────────────────
function xmur(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; }; }
export function rng(seed) { let a = xmur(String(seed))(); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));
function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function gauss(r) { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// ── 選手庫：中、日、韓、英四國選手 ✅ 畫面統一用中文名（英文版用英文名），原文名放在詳細資料 ──
// [中文, 英文/羅馬拼音, 原文]
const JP_LAST = [['山田', 'Yamada'], ['佐藤', 'Sato'], ['鈴木', 'Suzuki'], ['高橋', 'Takahashi'], ['田中', 'Tanaka'], ['渡邊', 'Watanabe', '渡辺'], ['伊藤', 'Ito'], ['中村', 'Nakamura'], ['小林', 'Kobayashi'], ['加藤', 'Kato'],
  ['吉田', 'Yoshida'], ['松本', 'Matsumoto'], ['井上', 'Inoue'], ['木村', 'Kimura'], ['清水', 'Shimizu'], ['池田', 'Ikeda'], ['橋本', 'Hashimoto'], ['石川', 'Ishikawa'], ['森', 'Mori'], ['岡田', 'Okada']];
const JP_M = [['健太', 'Kenta'], ['翔太', 'Shota'], ['大輔', 'Daisuke'], ['拓也', 'Takuya'], ['直樹', 'Naoki'], ['亮', 'Ryo'], ['誠', 'Makoto'], ['浩二', 'Koji'], ['隆', 'Takashi'], ['悠斗', 'Yuto'], ['和也', 'Kazuya'], ['智', 'Satoshi']];
const JP_F = [['美咲', 'Misaki'], ['彩', 'Aya'], ['優子', 'Yuko'], ['真由', 'Mayu'], ['遙', 'Haruka', '遥'], ['愛', 'Ai']];
const KR_LAST = [['金', 'Kim', '김'], ['李', 'Lee', '이'], ['朴', 'Park', '박'], ['崔', 'Choi', '최'], ['鄭', 'Jung', '정'], ['姜', 'Kang', '강'], ['趙', 'Cho', '조'], ['尹', 'Yoon', '윤'], ['張', 'Jang', '장'], ['林', 'Lim', '임']];
const KR_M = [['敏俊', 'Min-jun', '민준'], ['瑞俊', 'Seo-jun', '서준'], ['道允', 'Do-yun', '도윤'], ['賢宇', 'Hyun-woo', '현우'], ['志勳', 'Ji-hoon', '지훈'], ['成敏', 'Sung-min', '성민'], ['在亨', 'Jae-hyung', '재형'], ['東旭', 'Dong-wook', '동욱']];
const KR_F = [['智恩', 'Ji-eun', '지은'], ['秀彬', 'Su-bin', '수빈'], ['夏恩', 'Ha-eun', '하은'], ['有真', 'Yu-jin', '유진']];
const TW_LAST = [['陳', 'Chen'], ['林', 'Lin'], ['黃', 'Huang'], ['張', 'Chang'], ['李', 'Li'], ['王', 'Wang'], ['吳', 'Wu'], ['劉', 'Liu'], ['蔡', 'Tsai'], ['楊', 'Yang'], ['許', 'Hsu'], ['鄭', 'Cheng']];
const TW_M = [['志豪', 'Chih-hao'], ['冠宇', 'Kuan-yu'], ['承恩', 'Cheng-en'], ['柏翰', 'Po-han'], ['家豪', 'Chia-hao'], ['宇軒', 'Yu-hsuan'], ['俊傑', 'Chun-chieh'], ['建宏', 'Chien-hung']];
const TW_F = [['怡君', 'Yi-chun'], ['雅婷', 'Ya-ting'], ['欣怡', 'Hsin-yi'], ['詩涵', 'Shih-han']];
const EN_FIRST_M = [['傑克', 'Jack'], ['萊恩', 'Ryan'], ['丹尼爾', 'Daniel'], ['盧卡斯', 'Lucas'], ['伊森', 'Ethan'], ['奧利佛', 'Oliver'], ['梅森', 'Mason'], ['李奧', 'Leo']];
const EN_FIRST_F = [['艾瑪', 'Emma'], ['奧莉薇亞', 'Olivia'], ['克蘿伊', 'Chloe'], ['蘇菲', 'Sophie']];
const EN_LAST = [['威爾森', 'Wilson'], ['泰勒', 'Taylor'], ['布朗', 'Brown'], ['克拉克', 'Clarke'], ['沃克', 'Walker'], ['休斯', 'Hughes'], ['特納', 'Turner'], ['米契爾', 'Mitchell'], ['帕克', 'Parker'], ['伊凡斯', 'Evans']];
export const NATIONS = { JP: { zh: '日本', en: 'Japan', flag: '🇯🇵' }, TW: { zh: '台灣', en: 'Taiwan', flag: '🇹🇼' }, KR: { zh: '韓國', en: 'Korea', flag: '🇰🇷' }, EN: { zh: '英國', en: 'UK', flag: '🇬🇧' } };
export const CLASSES = ['A1', 'A2', 'B1', 'B2'];
export const RACER_COUNT = 120;
export const RACERS = (() => {
  const r = rng('racer-pool-v1'), used = new Set(), out = [];
  for (let id = 0; out.length < RACER_COUNT; id++) {
    const x = r(), nat = x < .45 ? 'JP' : x < .65 ? 'TW' : x < .85 ? 'KR' : 'EN', female = r() < .15;
    let zh, en, native;
    if (nat === 'JP') { const l = pick(r, JP_LAST), f = pick(r, female ? JP_F : JP_M); zh = l[0] + f[0]; en = `${f[1]} ${l[1]}`; native = (l[2] || l[0]) + (f[2] || f[0]); }
    else if (nat === 'KR') { const l = pick(r, KR_LAST), f = pick(r, female ? KR_F : KR_M); zh = l[0] + f[0]; en = `${l[1]} ${f[1]}`; native = l[2] + f[2]; }
    else if (nat === 'TW') { const l = pick(r, TW_LAST), f = pick(r, female ? TW_F : TW_M); zh = l[0] + f[0]; en = `${l[1]} ${f[1]}`; native = zh; }
    else { const f = pick(r, female ? EN_FIRST_F : EN_FIRST_M), l = pick(r, EN_LAST); zh = `${f[0]}·${l[0]}`; en = `${f[1]} ${l[1]}`; native = en; }
    if (used.has(zh)) continue; used.add(zh);
    const k = out.length, cls = k < 24 ? 'A1' : k < 48 ? 'A2' : k < 102 ? 'B1' : 'B2';  // 分級人數：A1 20% · A2 20% · B1 45% · B2 15%
    const base = { A1: 7.2, A2: 6.0, B1: 4.8, B2: 3.4 }[cls];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    out.push({
      id: k, zh, en, native, nat, female, cls,
      winRate: +clamp(base + gauss(r) * .35, 2.2, 8.6).toFixed(2),           // 全國勝率
      st: +clamp(.165 - (base - 4.8) * .012 + gauss(r) * .012, .11, .22).toFixed(2), // 平均 ST
      turn: Math.round(clamp(55 + (base - 4.8) * 8 + gauss(r) * 10, 30, 99)),  // 迴旋技術
      age: ri(r, 21, 52), weight: female ? ri(r, 46, 50) : ri(r, 50, 55),
    });
  }
  return shuffle(rng('racer-order'), out).map((x, i) => ({ ...x, id: i }));
})();
// 馬達：60 具，2 連率決定好壞；每場抽籤分配
export const MOTOR_COUNT = 60;
export const MOTORS = (() => { const r = rng('motor-pool-v1'); return Array.from({ length: MOTOR_COUNT }, (_, i) => ({ no: 11 + i, rate: Math.round(Math.max(18, Math.min(62, 36 + gauss(r) * 9)) * 10) / 10 })); })();

// 今日狀態：-2..+2，每天重抽
export function dayKey(ms) { return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10); }
export function racerForm(p, day) { return ri(rng(`rform:${day}:${p.id}`), -2, 2); }

// ── 每場條件 ───────────────────────────────────────────
// 風：追風 = 從起跑往一號轉向標吹（利內道領先），向風 = 反方向（利外道超越）
function conditions(r) {
  const x = r(), weather = x < .55 ? '晴' : x < .85 ? '陰' : '雨';
  const windDir = r() < .5 ? '追風' : '向風', wind = ri(r, 0, weather === '雨' ? 7 : 5), wave = Math.max(1, Math.round(wind * 1.4 + ri(r, 0, 2)));
  return { weather, windDir, wind, wave, night: false };
}
export const GRADES = ['一般戰', '一般戰', '一般戰', '一般戰', '一般戰', '特選戰', '一般戰', '一般戰', '一般戰', '一般戰', '一般戰', '特選戰']; // 只是場名（特選戰不排 B2 級），各場獨立、不晉級

// 一小時 12 場：每場獨立抽 6 位選手與 6 具馬達
const planCache = new Map();
// 營運商模式：比賽結果的種子由營運商伺服器保管，停止下注後才交給遊戲。OP.seed(hourKey, idx) 回那一場的種子字串（還沒公布回 null，這時算出來的結果只是佔位，不會顯示）。
// 沒設 OP.seed 就是官網試玩：照時鐘當種子，跟以前一樣。
export const OP = { seed: null };
export function resetPlans() { planCache.clear(); }
const resultSeed = (hourKey, idx) => { if (!OP.seed) return `result:${hourKey}:${idx}`; const s = OP.seed(hourKey, idx); return `result:${s || 'pending'}:${hourKey}:${idx}`; };
export function hourPlan(hourKey) {
  if (planCache.has(hourKey)) return planCache.get(hourKey);
  const day = dayKey(hourKey * 3600e3), races = [];
  for (let idx = 0; idx < 12; idx++) {
    const rr = rng(`boatrace:${hourKey}:${idx}`);
    const strong = GRADES[idx] !== '一般戰';
    let pool = RACERS.map(p => p.id); if (strong) pool = pool.filter(id => RACERS[id].cls !== 'B2');
    const ids = shuffle(rr, pool).slice(0, 6), motors = shuffle(rr, MOTORS.map((_, i) => i)).slice(0, 6);
    const entrants = ids.map((pid, k) => ({ pid, motor: motors[k], lane: k + 1, boatNo: ri(rr, 11, 70) }));
    const race = { hourKey, idx, kind: 'race', label: GRADES[idx], day, ...conditions(rr), entrants };
    race.ratings = entrants.map(e => rating(race, e));
    race.sigmas = entrants.map(e => sigmaOf(RACERS[e.pid]));
    race.result = sampleRace(race, rng(resultSeed(hourKey, idx)));
    if (OP.seed && !OP.seed(hourKey, idx)) race.pending = true;
    races.push(race);
  }
  const plan = { hourKey, day, races };
  planCache.set(hourKey, plan); if (planCache.size > 12) planCache.delete(planCache.keys().next().value);
  return plan;
}

// ── 評分模型 ───────────────────────────────────────────
// 進場道別優勢（無風、實力相同時 1 道約五成勝率，接近真實競艇）
const LANE_BONUS = [15.5, 4.5, 3.2, 1.8, -.6, -2.6];
export function factors(race, e) {
  const p = RACERS[e.pid], m = MOTORS[e.motor], f = {};
  f.base = p.winRate * 3.2;
  f.motor = (m.rate - 36) * .22;
  f.start = (.165 - p.st) * 60;                 // ST 快 0.05 秒約 +3
  f.turn = (p.turn - 55) * .06;
  f.lane = LANE_BONUS[e.lane - 1];
  const w = race.wind * .35;                     // 風：追風利 1 道，向風利外道
  f.wind = race.windDir === '追風' ? (e.lane === 1 ? w : -w * .2) : (e.lane === 1 ? -w : e.lane >= 3 && e.lane <= 5 ? w * .5 : 0);
  f.wave = race.wave >= 6 ? (p.weight <= 50 ? -1 : .5) : (p.weight <= 50 ? .6 : 0);  // 輕量選手在平水較快
  f.form = racerForm(p, race.day) * 1.4;
  return f;
}
function rating(race, e) { return Object.values(factors(race, e)).reduce((a, b) => a + b, 0); }
function sigmaOf(p) { return 7.5 * CFG.UPSET * (1.25 - p.turn / 400); }

// 一場結果：名次 + 第一轉向標後的名次 + 致勝方式 + 每艇起跑 ST
export const KIMARITE = { nige: ['領先到底', 'Nige (front-run)'], sashi: ['內線切入', 'Sashi (inside cut)'], makuri: ['外線超越', 'Makuri (outside sweep)'], makurizashi: ['外繞內切', 'Makuri-zashi'], nuki: ['後段反超', 'Nuki (overtake)'], megumare: ['順勢獲勝', 'Megumare'] };
function sampleRace(race, r) {
  const n = race.entrants.length;
  const perf = race.ratings.map((x, i) => x + gauss(r) * race.sigmas[i]);
  const order = perf.map((_, i) => i).sort((a, b) => perf[b] - perf[a]);
  // 第一轉向標出來的名次：大部分已決定，偶爾後段被追過
  const t1 = order.slice();
  if (r() < .1) [t1[0], t1[1]] = [t1[1], t1[0]];
  for (let k = 1; k < n - 1; k++) if (r() < .18) [t1[k], t1[k + 1]] = [t1[k + 1], t1[k]];
  const w = order[0], lane = race.entrants[w].lane;
  let kim = t1[0] !== w ? 'nuki' : lane === 1 ? 'nige' : lane === 2 ? (r() < .65 ? 'sashi' : 'makuri') : (() => { const x = r(); return x < .45 ? 'makuri' : x < .85 ? 'makurizashi' : 'sashi'; })();
  // 與前一艇的距離（公尺）
  const gaps = order.slice(1).map((i, k) => Math.max(1.5, Math.min(60, (perf[order[k]] - perf[i]) * 2.2 + r() * 3)));
  const st = race.entrants.map(e => Math.max(.01, Math.min(.3, RACERS[e.pid].st + gauss(r) * .03)));
  return { order, t1, gaps, kimarite: kim, st, perf };
}

// 玩法機率（蒙地卡羅，6 艇）
export function probabilities(race) {
  if (race.probs) return race.probs;
  const n = race.entrants.length, r = rng(`mc:${race.hourKey}:${race.idx}`);
  const W = new Float64Array(n), P = new Float64Array(n), Q = new Float64Array(n * n), QP = new Float64Array(n * n), E = new Float64Array(n * n), T = new Float64Array(n * n * n), TF = new Float64Array(n * n * n);
  const perf = new Float64Array(n), idx = [...Array(n).keys()];
  for (let s = 0; s < CFG.MC; s++) {
    for (let i = 0; i < n; i++) perf[i] = race.ratings[i] + gauss(r) * race.sigmas[i];
    idx.sort((a, b) => perf[b] - perf[a]);
    const [a, b, c] = idx;
    W[a]++; P[a]++; P[b]++;                       // 複勝 = 前 2 名（6 艇）
    Q[Math.min(a, b) * n + Math.max(a, b)]++;
    for (const [x, y] of [[a, b], [a, c], [b, c]]) QP[Math.min(x, y) * n + Math.max(x, y)]++;
    E[a * n + b]++;
    const t = [a, b, c].sort((x, y) => x - y); T[(t[0] * n + t[1]) * n + t[2]]++;
    TF[(a * n + b) * n + c]++;
  }
  const N = CFG.MC, f = a => [...a].map(x => x / N);
  race.probs = { n, W: f(W), P: f(P), Q: f(Q), QP: f(QP), E: f(E), T: f(T), TF: f(TF) };
  return race.probs;
}
export function oddsFromP(p) {
  if (p <= 0) return CFG.MAX_ODDS;
  let o = CFG.RTP / p; o = o < 10 ? Math.floor(o * 10) / 10 : Math.floor(o);
  return Math.max(CFG.MIN_ODDS, Math.min(CFG.MAX_ODDS, o));
}
// 玩法（日式競艇的 7 種）：sel 是出走表索引（0..5 = 1..6 號艇）
export const BET_TYPES = [
  { key: 'W', en: 'WIN', zh: '單勝', pick: 1, ordered: false, hint: '猜第 1 名' },
  { key: 'P', en: 'PLACE', zh: '複勝', pick: 1, ordered: false, hint: '猜前 2 名其中一艇' },
  { key: 'Q', en: 'QUINELLA', zh: '2連複', pick: 2, ordered: false, hint: '猜前 2 名，不分順序' },
  { key: 'QP', en: 'WIDE', zh: '擴連複', pick: 2, ordered: false, hint: '2 艇都進前 3 名' },
  { key: 'E', en: 'EXACTA', zh: '2連單', pick: 2, ordered: true, hint: '猜前 2 名，照順序' },
  { key: 'T', en: 'TRIO', zh: '3連複', pick: 3, ordered: false, hint: '猜前 3 名，不分順序' },
  { key: 'TF', en: 'TRIFECTA', zh: '3連單', pick: 3, ordered: true, hint: '猜前 3 名，照順序' },
];
export function betProb(race, type, sel) {
  const p = probabilities(race), n = p.n;
  if (type === 'W') return p.W[sel[0]];
  if (type === 'P') return p.P[sel[0]];
  if (type === 'E') return p.E[sel[0] * n + sel[1]];
  if (type === 'TF') return p.TF[(sel[0] * n + sel[1]) * n + sel[2]];
  const s = sel.slice().sort((a, b) => a - b);
  if (type === 'Q') return p.Q[s[0] * n + s[1]];
  if (type === 'QP') return p.QP[s[0] * n + s[1]];
  if (type === 'T') return p.T[(s[0] * n + s[1]) * n + s[2]];
}
export const betOdds = (race, type, sel) => oddsFromP(betProb(race, type, sel));
export function betWins(race, type, sel) {
  const [a, b, c] = race.result.order, top3 = [a, b, c];
  if (type === 'W') return sel[0] === a;
  if (type === 'P') return sel[0] === a || sel[0] === b;
  if (type === 'Q') return sel.includes(a) && sel.includes(b);
  if (type === 'QP') return sel.every(x => top3.includes(x));
  if (type === 'E') return sel[0] === a && sel[1] === b;
  if (type === 'T') return sel.every(x => top3.includes(x));
  if (type === 'TF') return sel[0] === a && sel[1] === b && sel[2] === c;
}
export const maxStake = odds => Math.floor(CFG.MAX_PAYOUT / odds);

// ── 預想（四家）只用賽前資料 ─────────────────────────────
export const TIPSTERS = [
  { key: 'data', name: '田中修', style: '日本 · 前競艇記者，只看勝率、ST 與馬達數據', en: 'Osamu Tanaka', styleEn: 'Japan · Former boat-racing reporter — win rates, starts and motors' },
  { key: 'dark', name: '朴敏宇', style: '韓國 · 冷門派，專挑外道與好馬達', en: 'Min-woo Park', styleEn: 'Korea · Longshot hunter — outside lanes with strong motors' },
  { key: 'gossip', name: '小野寺美咲', style: '日本 · 前女子選手，整備場與展示航行現場觀察', en: 'Misaki Onodera', styleEn: 'Japan · Former racer, reporting from the pit and exhibition runs' },
  { key: 'king', name: '林志雄', style: '華人 · 退役選手，專研起跑與轉向', en: 'Chi-hsiung Lin', styleEn: 'Chinese · Retired racer — starts and turns' },
];
const ord = k => ['1st', '2nd', '3rd', '4th', '5th', '6th'][k];
export function tips(race) {
  const r = rng(`tips:${race.hourKey}:${race.idx}`);
  const E = race.entrants, F = E.map(e => factors(race, e)), P = i => RACERS[E[i].pid], M = i => MOTORS[E[i].motor], G = i => E[i].lane;
  const score = race.ratings.map((x, i) => ({ i, x }));
  const byRating = score.slice().sort((a, b) => b.x - a.x).map(s => s.i);
  const order = f => score.map(s => ({ i: s.i, v: f(s) })).sort((a, b) => b.v - a.v).map(s => s.i);
  const data = order(s => s.x + gauss(r) * 1.2);
  const outs = byRating.filter(i => G(i) >= 3).sort((a, b) => (F[b].motor + F[b].start + F[b].wind + gauss(r) * 2) - (F[a].motor + F[a].start + F[a].wind + gauss(r) * 2));
  const dark = [outs[0], byRating[0], outs[1], outs[2] ?? byRating[1]].filter((x, k, a) => a.indexOf(x) === k).concat(byRating).filter((x, k, a) => a.indexOf(x) === k).slice(0, 4);
  const gossip = order(s => F[s.i].motor * 1.4 + F[s.i].form * 1.5 + s.x * .3 + gauss(r) * 4);
  const king = order(s => s.x + F[s.i].start * .8 + F[s.i].turn * 1.5 + gauss(r) * 1.6);
  const plain = i => {
    const p = P(i), m = M(i), f = F[i], zh = [], en = [];
    const add = (a, b) => { zh.push(a); en.push(b); };
    if (p.cls === 'A1') add('A1 級實力派', 'an A1-class racer');
    if (m.rate >= 45) add(`${m.no} 號馬達 2 連率 ${m.rate}%，出足一流`, `motor #${m.no} runs at ${m.rate}% top-two — a strong engine`);
    if (p.st <= .14) add(`平均 ST ${p.st.toFixed(2)}，起跑快`, `average start ${p.st.toFixed(2)}s, quick off the line`);
    if (G(i) === 1 && race.windDir === '追風') add('1 道配追風，有利一路領先', 'lane 1 with a tailwind — ideal for a front-run');
    if (f.form >= 2.8) add('今日狀態好', 'in good form today');
    if (!zh.length) add(`勝率 ${p.winRate}，數據平均`, `win rate ${p.winRate}, solid all round`);
    return [`${G(i)} 號 ${p.zh}：${zh.slice(0, 2).join('，')}。`, `#${G(i)} ${p.en}: ${en.slice(0, 2).join('; ')}.`];
  };
  const gossipNote = () => {
    const [a, b] = gossip;
    const pool = [[`${G(a)} 號${P(a).zh}昨晚在整備場調整螺旋槳到很晚，今天試運轉反應很好`, `#${G(a)} ${P(a).en} worked late on the propeller last night and the test run looked sharp`],
      [`展示航行時 ${G(a)} 號的轉向特別順，迴旋半徑是全場最小`, `#${G(a)} was the smoothest through the turns in the exhibition run — the tightest line of the field`],
      [`${G(a)} 號抽到的 ${M(a).no} 號馬達，上一節次出足很好，是好籤`, `Motor #${M(a).no}, drawn by #${G(a)}, had strong acceleration at the last meeting — a good draw`],
      [`試運轉時 ${G(a)} 號的直線伸展是全場最好`, `#${G(a)} had the best straight-line speed in the test runs`]];
    const k = Math.floor(r() * pool.length);
    const second = [`${G(b)} 號的狀態也不錯，可以一起考慮`, `#${G(b)} also looks in good shape — worth including`];
    return [`${pool[k][0]}；${second[0]}。`, `${pool[k][1]}; ${second[1]}.`];
  };
  const kingNote = () => {
    const [a, b, c] = king, pa = P(a);
    const style = G(a) === 1 ? ['領先到底', 'a front-run from lane 1'] : G(a) === 2 ? ['內線切入', 'an inside cut (sashi)'] : ['外線超越', 'an outside sweep (makuri)'];
    return [`${G(a)} 號${pa.zh}，${pa.cls} 級、平均 ST ${pa.st.toFixed(2)}，看好以「${style[0]}」取勝，可作膽；${G(b)} 號轉向穩，作次選；${G(c)} 號可補第 3 名。`,
      `#${G(a)} ${pa.en}, ${pa.cls}-class with an average start of ${pa.st.toFixed(2)}s, should win with ${style[1]} — my banker. #${G(b)} turns well for second; include #${G(c)} for third.`];
  };
  return [
    { picks: data.slice(0, 4), notes: plain(data[0]) },
    { picks: dark, notes: plain(dark[0]) },
    { picks: gossip.slice(0, 4), notes: gossipNote() },
    { picks: king.slice(0, 4), notes: kingNote() },
  ].map(t => ({ picks: t.picks, note: t.notes[0], noteEn: t.notes[1] }));
}
export function tipsterRecord(hourKey, uptoIdx) {
  const n = TIPSTERS.length, hit = Array(n).fill(0), tot = Array(n).fill(0);
  for (let k = hourKey - CFG.HISTORY_HOURS; k <= hourKey; k++) {
    for (const race of hourPlan(k).races) {
      if (k === hourKey && race.idx >= uptoIdx) break;
      const t = tips(race), top2 = race.result.order.slice(0, 2);
      t.forEach((x, i) => { tot[i]++; if (top2.includes(x.picks[0])) hit[i]++; });
    }
  }
  return hit.map((h, i) => ({ hit: h, total: tot[i], rate: tot[i] ? h / tot[i] : 0 }));
}

export function locate(nowMs) {
  const hourKey = Math.floor(nowMs / 3600e3), sec = (nowMs - hourKey * 3600e3) / 1000;
  const idx = Math.min(11, Math.floor(sec / CFG.SLOT_SEC)), t = sec - idx * CFG.SLOT_SEC;
  const phase = t < CFG.BET_SEC ? 'bet' : t < CFG.BET_SEC + CFG.RUN_SEC ? 'run' : 'result';
  return { hourKey, idx, t, phase, raceStartMs: hourKey * 3600e3 + idx * CFG.SLOT_SEC * 1000 };
}
