// 小遊戲：小瑪莉（mary）、夜市小鋼珠（pin）、戳戳樂（poke）。引擎在 lib/engines/mn_*.js（從遊戲頁抽出來的同一份數學）。
// 三款的機率本來就是從 RTP 反推的，所以後台設了目標 RTP 就直接用那個數字重算機率（不用重抽）。
import * as MARY from './engines/mn_mary.js';
import * as PIN from './engines/mn_pin.js';
import * as POKE from './engines/mn_poke.js';
import * as PLINKO from './engines/mn_plinko.js';
import * as PUSHER from './engines/mn_pusher.js';
import * as SICBO from './engines/mn_sicbo.js';

export const mnBad = (m) => Object.assign(new Error(m), { mn: true });
export const MN_GAME = { 'little-mary': 'mary', 'night-market-pin-ball': 'pin', 'poke-and-win': 'poke', 'thunder-plinko': 'plinko', 'gold-pusher': 'pusher', 'sicbo-3d': 'sicbo' };
const MOD = { mary: MARY, pin: PIN, poke: POKE, plinko: PLINKO, pusher: PUSHER, sicbo: SICBO };
export const MN_BASE = { mary: Math.round(MARY.BASE_RTP * 1000) / 10, pin: Math.round(PIN.BASE_RTP * 1000) / 10, poke: Math.round(POKE.BASE_RTP * 1000) / 10, plinko: Math.round(PLINKO.BASE_RTP * 1000) / 10, pusher: Math.round(PUSHER.BASE_RTP * 1000) / 10, sicbo: Math.round(SICBO.BASE_RTP * 1000) / 10 };
const r2 = (x) => Math.round(x * 100) / 100;

const CACHE = new Map();
// pct＝後台設的目標（例如 95）；沒設就給 null，用遊戲原本的水位
export function mnEngine(k, pct) {
  const key = k + ':' + (pct || 0);
  let E = CACHE.get(key);
  if (!E) {
    E = MOD[k].make(pct ? pct / 100 : undefined);
    if (k === 'poke' && E.PRIZES[7][2] < 0) { // 水位設得很低時，八獎（退本）的機率會變負的：改成不出八獎，九獎的機率照水位算
      const ev = E.RTP - E.PRIZES.slice(0, 7).reduce((a, p) => a + p[1] * p[2], 0);
      E.PRIZES[7][2] = 0; E.PRIZES[8][2] = ev / E.PRIZES[8][1];
    }
    if (CACHE.size > 40) CACHE.clear();
    CACHE.set(key, E);
  }
  return E;
}
// 這個水位下實際的返還率（給測試與後台看）
export function mnExact(k, pct) {
  const E = mnEngine(k, pct);
  if (k === 'mary') { const v = Object.values(E.exactRTP()); return v.reduce((a, b) => a + b, 0) / v.length; }
  if (k === 'poke') return E.PRIZES.reduce((a, p) => a + p[1] * p[2], 0);
  if (k === 'sicbo') return E.exact({ big: 1 }); // 骰寶每一局都照押的門把返還率拉到目標，拿押大當代表
  if (k === 'pusher') return E.exact();
  if (k === 'plinko') { let a = 0, n = 0; for (const r of PLINKO.ROWS) for (const k2 of PLINKO.RISKS) { a += E.exact(r, k2); n++; } return a / n; }
  return E.MULTS.reduce((a, m, i) => a + E.MULT_P[i] * Math.min(1, E.RTP / m) * m, 0);
}

// ---- 小瑪莉 ----
export const MARY_SYMS = ['A', 'O', 'M', 'B', 'W', 'S', '7', 'R'];
// 檢查押分：八種水果各 0～maxC 分（整數），至少押 1 分
export function maryBets(b, maxC) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw mnBad('押注內容不正確');
  const out = {}; let tot = 0;
  for (const k of Object.keys(b)) if (!MARY_SYMS.includes(k)) throw mnBad('沒有這種水果');
  for (const s of MARY_SYMS) {
    const v = b[s] === undefined ? 0 : b[s];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw mnBad('押分要是整數');
    if (v > maxC) throw mnBad(`每種水果最多押 ${maxC} 分`);
    out[s] = v; tot += v;
  }
  if (!tot) throw mnBad('請先押注');
  return { bets: out, credits: tot };
}
// 開一局：回 { r（停在哪一燈、特殊獎、亮的燈）, mult（贏幾分） }
export function marySpin(E, bets, rnd) { const r = E.spin(rnd); return { r, mult: E.pay(r, bets) }; }
// 比倍：骰 1～9，小 1–4、大 6–9，5 和局
export function maryDouble(pick, rnd) { const n = 1 + Math.floor(rnd() * 9); return { n, res: n === 5 ? 'tie' : (pick === 'big' ? n >= 6 : n <= 4) ? 'win' : 'lose' }; }
// 每一燈是什麼（給注單明細用）
export function maryLight(E, i) { const l = E.L[i]; return l.L ? { L: 1 } : { s: l.s, m: l.m }; }

// ---- 夜市小鋼珠 ----
// 按白鈕那一刻：決定倍數、亮紅燈的格子、中或不中（遊戲畫面照這個結果找一條珠子的路線）
export function pinDecide(E, rnd) { const d = E.decide(rnd); return { mi: d.mi, m: d.m, red: d.red, win: !!d.win, nearMiss: !!d.nearMiss }; }

// ---- 戳戳樂 ----
export function pokeDraw(E, n, rnd) { return Array.from({ length: n }, () => { const d = E.draw(rnd); return { key: d.key, m: d.m }; }); }
export const pokeHoles = (E) => E.HOLES;
export { r2 as mnR2 };

// ---- 3D 骰寶 ----
// 押注：{ 門: 點數 }，門要是 engines/mn_sicbo.js 的 AREAS；每門是 unit 的整數倍、不超過 maxArea，合計不超過 maxTotal
export function sicboBets(b, unit, maxArea, maxTotal) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw mnBad('請先下注');
  const out = {}; let stake = 0;
  for (const [id, v] of Object.entries(b)) {
    if (!SICBO.AREAS[id]) throw mnBad('沒有這個押注區');
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw mnBad('押注金額不對');
    const k = Math.round(v / unit); if (k < 1 || Math.abs(k * unit - v) > 1e-6) throw mnBad('押注金額不對');
    if (v > maxArea + 1e-9) throw mnBad(`每一門最多押 ${maxArea} 點`);
    out[id] = r2(v); stake = r2(stake + v);
  }
  if (!stake) throw mnBad('請先下注');
  if (stake > maxTotal + 1e-9) throw mnBad(`一局最多押 ${maxTotal} 點`);
  return { bets: out, stake };
}
export function sicboRoll(E, bets, rnd, cap) { const d = E.roll(bets, rnd, cap); return { dice: d.dice, pay: d.pay, wins: d.wins }; }
export const SICBO_AREAS = SICBO.AREAS;
// ---- 雷電 Plinko ----
// 8～16 排、低／中／高風險；賠率表固定，後台 RTP 改的是各格機率（見 engines/mn_plinko.js）
export const PLINKO_ROWS = PLINKO.ROWS, PLINKO_RISKS = PLINKO.RISKS, PLINKO_PAY = PLINKO.PAY;
export function plinkoDrop(E, n, risk, rnd) { const d = E.drop(n, risk, rnd); return { k: d.k, m: d.m, path: d.path }; }

// ---- 黃金推幣機 ----
// 每投一枚一注，當場開出倍數與演出方式（coins／shower／ingot／ingot2／bar）；後台 RTP 改的是中獎機率，倍數表不變
export const PUSHER_MAX = PUSHER.MAX_MULT;
export function pusherPlay(E, rnd) { const d = E.play(rnd); return { m: d.m, show: d.show }; }
