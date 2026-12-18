// 桌遊「本月修正」模擬：照伺服器做法（tbPlay＋govDraw＋monthAdj／monthGov）連跑幾個月，比較有沒有本月修正的每月 RTP。
// 用法：node scripts/rtp-month-tb.mjs <baccarat|bacnc|dragontiger|roulette|fpc> [每月局數=30000] [月數=12]
import { TB, tbPlay } from '../lib/tb-engines.js';
import { govDraw, monthAdj, monthGov, prevWeight } from '../lib/rtp.js';
const [id = 'baccarat', perArg = '30000', mArg = '12'] = process.argv.slice(2), g = TB[id], target = g.tier / 100, PER = +perArg, M = +mArg;
const keys = [...g.keys], rnd = Math.random, BETS = [10, 50, 100, 500, 1000, 2000, 5000], BW = [30, 25, 20, 12, 8, 3, 2];
const pickBet = () => { let r = rnd() * 100; for (let i = 0; i < BETS.length; i++) { r -= BW[i]; if (r <= 0) return BETS[i]; } return 1000; };
const main = { baccarat: ['P', 'B'], bacnc: ['P', 'B'], dragontiger: ['D', 'G'], roulette: ['red', 'black', 'odd', 'even', 'n17', 'd2'], fpc: keys.slice(0, 6) }[id];
function bets() { const b = {}; const n = 1 + Math.floor(rnd() * 3); for (let i = 0; i < n; i++) { const k = rnd() < 0.8 ? main[Math.floor(rnd() * main.length)] : keys[Math.floor(rnd() * keys.length)]; if (g.both.some(([a, c]) => (k === a && b[c]) || (k === c && b[a]))) continue; b[k] = (b[k] || 0) + pickBet(); } return b; }
for (const on of [false, true]) {
  let prev = { S: 0, P: 0 }, worst = 0, sq = 0; const ms = [];
  for (let m = 0; m < M; m++) {
    let S = 0, P = 0, gov = null;
    for (let n = 0; n < PER; n++) {
      if (on && n % 200 === 0) { const w = prevWeight(1 + Math.floor(n / PER * 30)); gov = monthGov(monthAdj(S + w * prev.S, P + w * prev.P, target)); }
      const B = bets(), st = Object.values(B).reduce((a, x) => a + x, 0), r = govDraw(() => tbPlay(id, B, rnd), (o) => o.win < st, gov, rnd);
      S += st; P += r.win;
    }
    const rt = P / S * 100; ms.push(rt.toFixed(2)); worst = Math.max(worst, rt); sq += (rt - target * 100) ** 2; prev = { S, P };
  }
  console.log(`${id} 目標 ${target * 100}% ${on ? '有本月修正' : '沒有修正'}：最差 ${worst.toFixed(2)}%，平均偏 ${Math.sqrt(sq / M).toFixed(2)}｜${ms.join(' ')}`);
}
