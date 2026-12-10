// 21 點模擬：照基本策略打，量返還率。node scripts/rtp-bj.mjs <classic|freebet|spanish> [局數] [返還率檔，例 94；不給＝照牌靴順序發]
import { bjDeal, bjAct, bjOptions, bjK, BJ_E as E } from '../lib/bj-engines.js';
const v = process.argv[2] || 'classic', N = +process.argv[3] || 1e6, pct = +process.argv[4] || 0, k = bjK(v, pct);
let stake = 0, win = 0, sideS = 0, sideW = 0, maxW = 0, hands = 0;
for (let i = 0; i < N; i++) {
  const st = bjDeal(v, k, { main: 100, pp: 0, t3: 0 }, Math.random, 'x', 0);
  let g = 0;
  while (st.phase !== 'done' && g++ < 60) {
    if (st.phase === 'ins') { bjAct(st, 'I', false, Math.random, 0); continue; }
    const o = bjOptions(st), h = st.hands[st.cur]; let m = E.basic(h, st.dealer[0], o);
    if (m === 'D' && !o.double) m = 'H'; if (m === 'P' && !o.split) m = 'H'; if (m === 'R' && !o.surrender) m = 'H';
    bjAct(st, m, false, Math.random, 0);
  }
  stake += st.stake; win += st.win; hands += st.hands.length; if (st.win > maxW) maxW = st.win;
}
console.log(`${v} 水位 ${pct || '照牌靴'}（k=${k.toFixed(4)}）：${N} 局，RTP（對總下注）${(win / stake * 100).toFixed(2)}%，對原始注 ${(100 + (win - stake) / (N * 100) * 100).toFixed(2)}%，平均 ${(hands / N).toFixed(3)} 手，單局最高派彩 ${maxW}`);
if (v === 'classic') { let s = 0, w = 0; for (let i = 0; i < N; i++) { const st = bjDeal(v, 0, { main: 10, pp: 100, t3: 100 }, Math.random, 'x', 0); s += 200; w += ((st.side.pp || {}).w || 0) + ((st.side.t3 || {}).w || 0); if (i === 0) sideS = 0; sideW = w; } console.log(`邊注（完美對子＋21+3）RTP ${(w / s * 100).toFixed(2)}%`); }
