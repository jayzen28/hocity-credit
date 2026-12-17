// 德撲引擎測試：node scripts/poker/engine-test.mjs
import { evalHand, handCat, newHand, legal, act, runOut, shuffle, equity, cardStr } from '../../room/src/poker/engine.js';
let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
let fail = 0; const ok = (c, m) => { if (!c) { fail++; if (fail < 20) console.log('FAIL', m); } };

// 1. 牌型：獨立寫一個 5 張的參考版，挑 21 組最大，跟 evalHand 比大小方向
function ref5(cs) {
  const r = cs.map((c) => c >> 2).sort((a, b) => b - a), s = cs.map((c) => c & 3);
  const fl = s.every((x) => x === s[0]);
  const u = [...new Set(r)];
  let st = -1; if (u.length === 5 && r[0] - r[4] === 4) st = r[0]; if (u.join() === '12,3,2,1,0') st = 3;
  const g = {}; for (const x of r) g[x] = (g[x] || 0) + 1;
  const gs = Object.entries(g).map(([k, v]) => [v, +k]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const ks = gs.map((x) => x[1]);
  let cat;
  if (st >= 0 && fl) cat = st === 12 ? 9 : 8; else if (gs[0][0] === 4) cat = 7; else if (gs[0][0] === 3 && gs[1][0] === 2) cat = 6;
  else if (fl) cat = 5; else if (st >= 0) cat = 4; else if (gs[0][0] === 3) cat = 3; else if (gs[0][0] === 2 && gs[1][0] === 2) cat = 2; else if (gs[0][0] === 2) cat = 1; else cat = 0;
  const kk = cat === 4 || cat === 8 || cat === 9 ? [st] : ks;
  return [cat, ...kk];
}
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; } return 0; };
function ref7(cs) { let best = null; for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) { const f = cs.filter((_, i) => i !== a && i !== b); const v = ref5(f); if (!best || cmp(v, best) > 0) best = v; } return best; }
for (let t = 0; t < 60000; t++) {
  const d = shuffle(rnd), A = d.slice(0, 7), B = d.slice(7, 14);
  const ra = ref7(A), rb = ref7(B), ea = evalHand(A), eb = evalHand(B);
  ok(handCat(ea) === ra[0], 'cat ' + A.map(cardStr) + ' ' + handCat(ea) + ' vs ' + ra[0]);
  ok(Math.sign(ea - eb) === Math.sign(cmp(ra, rb)), 'order ' + A.map(cardStr) + ' | ' + B.map(cardStr));
}
console.log('牌型比對 60000 組完成');

// 2. 隨機打 20000 手：籌碼守恆、不會卡住、不會負數
const opt = { sb: 100, bb: 200, rakePct: 5, rakeCap: 600 };
let hands = 0, rakeSum = 0, allins = 0, sides = 0;
for (let t = 0; t < 20000; t++) {
  const n = 2 + Math.floor(rnd() * 7);
  const ps = Array.from({ length: n }, (_, i) => ({ sid: 's' + i, stack: rnd() < 0.3 ? 50 + Math.floor(rnd() * 3000) : 20000 }));
  const before = ps.reduce((a, p) => a + p.stack, 0);
  const h = newHand(ps, Math.floor(rnd() * n), { ...opt, straddle: rnd() < 0.2 }, shuffle(rnd));
  let guard = 0;
  while (!h.done && guard++ < 500) {
    if (h.allInRunout) { allins++; runOut(h, rnd() < 0.5 ? 2 : 1); break; }
    const L = legal(h); ok(L, 'no legal but not done'); if (!L) break;
    const x = rnd(); let a;
    if (x < 0.15) a = { type: 'fold' }; else if (x < 0.55) a = { type: L.canCheck ? 'check' : 'call' };
    else if (L.canRaise) a = { type: 'raise', to: x < 0.7 ? L.maxTo : L.minTo + Math.floor(rnd() * (L.maxTo - L.minTo + 1)) };
    else a = { type: 'call' };
    const e = act(h, L.sid, a); ok(!e, 'act err ' + e + JSON.stringify(a) + JSON.stringify(L));
    if (e) break;
  }
  ok(h.done, 'not done');
  const after = h.ps.reduce((a, p) => a + p.stack, 0) + h.result.rake;
  ok(after === before, `chips ${before} -> ${after}`);
  ok(h.ps.every((p) => p.stack >= 0), 'negative');
  ok(h.result.rake <= 600, 'rake cap');
  if (h.result.pots.length > 1) sides++;
  hands++; rakeSum += h.result.rake;
}
console.log(`隨機 ${hands} 手、全下 ${allins} 手、有邊池 ${sides} 手、抽水合計 ${rakeSum}`);

// 3. 指定情境
{ // 兩人桌：按鈕＝小盲、翻牌前先動
  const h = newHand([{ sid: 'a', stack: 20000 }, { sid: 'b', stack: 20000 }], 0, opt, shuffle(rnd));
  ok(h.ps[0].bet === 100 && h.ps[1].bet === 200 && legal(h).sid === 'a', '兩人桌盲注順序');
  act(h, 'a', { type: 'call' }); ok(legal(h).sid === 'b' && legal(h).canCheck, '大盲可過牌');
  act(h, 'b', { type: 'check' }); ok(h.street === 'flop' && legal(h).sid === 'b', '翻牌後大盲先動');
}
{ // 三人全下、不同籌碼：邊池
  const deck = shuffle(rnd);
  const h = newHand([{ sid: 'a', stack: 1000 }, { sid: 'b', stack: 5000 }, { sid: 'c', stack: 20000 }], 0, opt, deck);
  act(h, 'a', { type: 'raise', to: 1000 }); act(h, 'b', { type: 'raise', to: 5000 }); act(h, 'c', { type: 'call' });
  ok(h.allInRunout, '全下後等發牌'); runOut(h, 1);
  ok(h.result.pots.length === 2 && h.result.pots[0].elig.length === 3 && h.result.pots[1].elig.length === 2, '邊池 ' + JSON.stringify(h.result.pots));
  ok(h.ps.find((p) => p.sid === 'c').stack >= 15000, '沒人跟的退回');
}
{ // 沒看到翻牌不抽水
  const h = newHand([{ sid: 'a', stack: 20000 }, { sid: 'b', stack: 20000 }, { sid: 'c', stack: 20000 }], 0, opt, shuffle(rnd));
  act(h, 'a', { type: 'raise', to: 600 }); act(h, 'b', { type: 'fold' }); act(h, 'c', { type: 'fold' });
  ok(h.done && h.result.rake === 0 && h.result.won.a === 500 && h.result.net.a === 300, '翻前結束不抽水');
}
{ // 不足額全下不能讓已動過的人再加注
  const h = newHand([{ sid: 'a', stack: 20000 }, { sid: 'b', stack: 20000 }, { sid: 'c', stack: 700 }], 0, opt, shuffle(rnd));
  // a 是按鈕（3人：a 按鈕、b 小盲、c 大盲），a 先動
  act(h, 'a', { type: 'raise', to: 600 }); act(h, 'b', { type: 'call' }); act(h, 'c', { type: 'raise', to: 700 });
  const L = legal(h); ok(L.sid === 'a' && !L.canRaise && L.toCall === 100, '不足額加注不重開 ' + JSON.stringify(L));
}
{ const e = equity([[48, 49], [0, 5]], [], [], rnd, 4000); ok(e[0] > 0.75 && e[0] < 0.9, 'AA 對 72 勝率 ' + e); }
console.log(fail ? `失敗 ${fail} 項` : '全部通過');
process.exit(fail ? 1 : 0);
