// 夢幻娃娃機：用伺服器那份開獎跑返還率。node scripts/rtp-cl.mjs [局數] [目標%]
import { CL, clState0, clGrab, clBuyOpen, clBuyGrab, clBuyEnd, clBuyCost } from '../lib/cl-engines.js';
const N = Number(process.argv[2] || 2e6), target = (Number(process.argv[3]) || 94) / 100, cap = 850000;
const rnd = Math.random, pick = (a) => a[Math.floor(rnd() * a.length)];
const kindsOf = (stage) => [...new Set(CL.STAGES[stage].rows.join(' ').split(' '))], buyKinds = [...new Set(CL.BUY_ROWS.flatMap((r) => r[1]))];
function run(name, { bet = 100, auto = false, buyEvery = 0, grabsPerBuy = 18, acc = 0, kindPick = null, buyPick = null }) {
  const st = clState0(); let wag = 0, paid = 0, frees = 0, buys = 0, maxPay = 0, hid = 0, wins = 0, minPool = 0, clears = 0, direct = 0, buyPaid = 0, freePaid = 0;
  const buyRound = (free, base) => { const rd = { bet, free, pay: 0, got: [], ...clBuyOpen(st, { bet, free, target }) }; for (let g = 0; g < grabsPerBuy; g++) clBuyGrab(st, rd, { kind: buyPick ? buyPick(rd) : pick(buyKinds), dist: acc, room: cap - base - rd.pay, rnd }); const e = clBuyEnd(st, rd); maxPay = Math.max(maxPay, base + e.total); return e.total; };
  for (let i = 0; i < N; i++) {
    if (buyEvery && i % buyEvery === 0) { wag += clBuyCost(bet); const t = buyRound(false, 0); paid += t; buyPaid += t; buys++; }
    wag += bet; const z = clGrab(st, { bet, kind: kindPick ? kindPick(st) : pick(kindsOf(st.stage)), dist: acc, auto, target, cap, rnd });
    paid += z.pay; direct += z.pay; if (z.out === 'win') wins++; if (z.hk > 1) hid++; maxPay = Math.max(maxPay, z.pay); if (z.free === 'clear') clears++;
    if (z.free) { const t = buyRound(true, z.pay); paid += t; freePaid += t; frees++; }
    minPool = Math.min(minPool, st.pool);
  }
  console.log(name.padEnd(34), 'RTP', ((paid + 0) / wag * 100).toFixed(2) + '%', '含池內餘額', ((paid + st.pool) / wag * 100).toFixed(2) + '%', '| 直接', (direct / wag * 100).toFixed(1), '付費保夾', (buyPaid / wag * 100).toFixed(1), '免費保夾', (freePaid / wag * 100).toFixed(1), '| 中', (wins / N * 100).toFixed(1) + '%', '隱藏', hid, '免費保夾', frees, '過六關', clears, '最大一局', maxPay, '池最低', minPool);
}
run('手動、正中、隨機挑娃娃', {});
run('自動', { auto: true });
run('只夾最便宜的', { kindPick: (st) => kindsOf(st.stage).sort((a, b) => CL.KINDS.find((k) => k.id === a).m - CL.KINDS.find((k) => k.id === b).m)[0] });
run('只夾最貴的', { kindPick: (st) => kindsOf(st.stage).sort((a, b) => CL.KINDS.find((k) => k.id === b).m - CL.KINDS.find((k) => k.id === a).m)[0] });
run('每 50 爪買一次保夾', { buyEvery: 50 });
run('每 5 爪買一次保夾、保夾只夾小兔', { buyEvery: 5, buyPick: () => 'bunny' });
run('每 5 爪買一次、保夾一秒十爪(作弊)', { buyEvery: 5, grabsPerBuy: 900 });
run('對不準（偏 0.25）', { acc: 0.25 });
run('故意落空', { acc: 9 });
run('押 1000、只夾最貴', { bet: 1000, kindPick: (st) => kindsOf(st.stage).sort((a, b) => CL.KINDS.find((k) => k.id === b).m - CL.KINDS.find((k) => k.id === a).m)[0] });
