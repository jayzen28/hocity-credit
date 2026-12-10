// RTP 驗證：每個模式跑很多局，用的就是伺服器下注時跑的那一份引擎（lib/neon-engine.js、lib/engines/g1.js、g2.js）。
// 用法：node scripts/rtp.mjs [每個模式幾局，預設 1e6] [只跑哪些模式，例 neon:base,g1:buy0，或 all] [目標 RTP %，例 90：照後台設定值調整後再量，用來驗證]
// 輸出：RTP（不看上限）、押到上限時的 RTP（超過單局派彩上限的結果作廢重開＝條件平均）、中獎率、最大倍數、超過上限的機率。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { webcrypto } from 'node:crypto';
import { RTP_STATS, govFor, govDraw } from '../lib/rtp.js';
import { DS_MODS, DS_DRAW, DS_GAME_ID, DS_STATE0 } from '../lib/ds-engines.js';
import { SC_MODS, SC_GAME_ID, scTicket, scW } from '../lib/sc-engines.js';
const GAME_ID = { neon: 'neon-city', ...DS_GAME_ID, ...SC_GAME_ID };

const MAX_BET = 1000, MAX_BUY = 10000, MAX_PAYOUT = 850000; // 跟 functions/api/[[route]].js 的 LIMITS 一致
// 模式清單：NEON 三種，加上 lib/ds-engines.js 裡每一款的主遊戲與每個購買選項
const MODES = [['neon', 'base', 1], ['neon', 'buy5', 100], ['neon', 'buy6', 500]];
for (const k of Object.keys(DS_DRAW)) { MODES.push([k, 'base', 1]); DS_MODS[k].BUYS.forEach((b, i) => MODES.push([k, 'buy' + i, b.x])); }
for (const k of Object.keys(SC_MODS)) MODES.push([k, 'base', 1]); // 彩票：一張票當一局
// 押到上限時，「贏分是押注的幾倍」超過這個數字就會超過單局派彩上限
const capMult = (x) => (x === 1 ? MAX_PAYOUT / MAX_BET : MAX_PAYOUT / (MAX_BUY / x));
// 主遊戲另外看押 500、300、200、100 點時的情況（押得越小，上限相對越高）；購買另外看花一半上限（5,000 點）時
const capList = (x) => (x === 1 ? [1000, 500, 300, 200, 100].map((b) => ({ bet: b, m: MAX_PAYOUT / b })) : [MAX_BUY, MAX_BUY / 2].map((c) => ({ cost: c, m: MAX_PAYOUT / (c / x) })));

function sfc32(a, b, c, d) { return () => { a |= 0; b |= 0; c |= 0; d |= 0; const t = (a + b | 0) + d | 0; d = d + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = c << 21 | c >>> 11; c = c + t | 0; return (t >>> 0) / 4294967296; }; }

async function makeRunner(game, mode) {
  const s = new Uint32Array(4); webcrypto.getRandomValues(s);
  const rng = sfc32(s[0], s[1], s[2], s[3]);
  if (game === 'neon') {
    const { NeonEngine: E } = await import('../lib/neon.js');
    const n = mode === 'buy6' ? 6 : 5;
    return mode === 'base' ? () => { E.seed((rng() * 4294967296) >>> 0); return E.roundBase(null).w / 100; } : () => { E.seed((rng() * 4294967296) >>> 0); return E.roundBuy(n, null).w / 100; };
  }
  if (SC_MODS[game]) return () => scW(game, scTicket(game, rng, 'A000000-000'));
  const bought = mode === 'base' ? null : DS_MODS[game].BUYS[+mode.slice(3)], draw = DS_DRAW[game];
  if (DS_STATE0[game]) { // 有跨局進度的遊戲：每次從目前的進度開一局，被採用的那一局才把進度往前推（跟伺服器一樣）
    let st = DS_STATE0[game](), pend = null;
    const one = () => { pend = { ...st }; return draw(rng, bought, pend).w; };
    one.commit = () => { st = pend; };
    return one;
  }
  return () => draw(rng, bought).w; // 跟伺服器同一份接法
}

if (!isMainThread) {
  const { game, mode, x, n, target } = workerData;
  const run0 = await makeRunner(game, mode), s4 = new Uint32Array(4); webcrypto.getRandomValues(s4);
  const rnd = sfc32(s4[0], s4[1], s4[2], s4[3]), gov = target ? govFor((RTP_STATS[GAME_ID[game]] || {})[mode], target / 100) : null;
  const run = gov ? () => govDraw(run0, (w) => w < x, gov, rnd) : run0; // 跟伺服器用同一個函式
  let lo = 0, sumLo = 0;
  const cm0 = 0, cm = capMult(x), cl = capList(x).map((c) => c.m), ovr = cl.map(() => 0), sov = cl.map(() => 0), clMin = Math.min(...cl);
  let sum = 0, sum2 = 0, hits = 0, max = 0, over = 0, sumUnder = 0;
  for (let i = 0; i < n; i++) {
    const w = run(); // 贏分（押注的倍數）
    if (run0.commit) run0.commit();
    sum += w; sum2 += w * w; if (w > 0) hits++; if (w > max) max = w;
    if (w > cm) over++; else sumUnder += w;
    if (w < x) { lo++; sumLo += w; }
    if (w > clMin) for (let k = 0; k < cl.length; k++) if (w > cl[k]) { ovr[k]++; sov[k] += w; }
    if ((i & 0xfffff) === 0xfffff) parentPort.postMessage({ prog: 0x100000 });
  }
  parentPort.postMessage({ done: { n, sum, sum2, hits, max, over, sumUnder, ovr, sov, lo, sumLo } });
} else {
  const N = Math.round(Number(process.argv[2] || 1e6)), only = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : null, target = Number(process.argv[4]) || 0;
  const W = Math.max(1, Math.min(os.cpus().length, 8));
  const rows = [];
  for (const [game, mode, x] of MODES) {
    if (only && !only.includes(game + ':' + mode)) continue;
    const t0 = Date.now(), per = Math.ceil(N / W);
    const parts = await Promise.all(Array.from({ length: W }, () => new Promise((ok, bad) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { game, mode, x, n: per, target } });
      w.on('message', (m) => { if (m.done) ok(m.done); }); w.on('error', bad);
    })));
    const a = parts.reduce((p, c) => ({ n: p.n + c.n, sum: p.sum + c.sum, sum2: p.sum2 + c.sum2, hits: p.hits + c.hits, max: Math.max(p.max, c.max), over: p.over + c.over, sumUnder: p.sumUnder + c.sumUnder, ovr: p.ovr.map((v, k) => v + c.ovr[k]), sov: p.sov.map((v, k) => v + c.sov[k]), lo: p.lo + c.lo, sumLo: p.sumLo + c.sumLo }));
    const mean = a.sum / a.n, sd = Math.sqrt(a.sum2 / a.n - mean * mean), se = sd / Math.sqrt(a.n);
    const row = { game, mode, x, n: a.n, ...(target ? { target } : {}), st: { r: +(mean / x).toFixed(5), plo: +(a.lo / a.n).toFixed(5), mlo: +(a.sumLo / a.n / x).toFixed(5) }, rtp: +(mean / x * 100).toFixed(3), pm: +(1.96 * se / x * 100).toFixed(3), rtp_cap: +(a.sumUnder / (a.n - a.over) / x * 100).toFixed(3), hit: +(a.hits / a.n * 100).toFixed(2), max: +a.max.toFixed(2), cap_mult: capMult(x), over: a.over, over_1in: a.over ? Math.round(a.n / a.over) : null, sd: +sd.toFixed(2), caps: capList(x).map((c, k) => ({ ...c, m: +c.m.toFixed(1), over: a.ovr[k], rtp: +((a.sum - a.sov[k]) / (a.n - a.ovr[k]) / x * 100).toFixed(3) })), sec: Math.round((Date.now() - t0) / 1000) };
    rows.push(row); console.log(JSON.stringify(row));
  }
}
