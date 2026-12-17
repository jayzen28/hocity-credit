// 連線壓測：N 個模擬玩家連到本機 wrangler dev（PK_FAST=1）同一桌亂打，最後核對籌碼守恆。
// node scripts/poker/sim.mjs [人數=8] [秒數=60] [url=ws://localhost:8787]
const N = +process.argv[2] || 8, SEC = +process.argv[3] || 60, BASE = process.argv[4] || 'ws://localhost:8787';
const table = 'pk-' + (100 + Math.floor(Math.random() * 800));
let rebuys = 0, errs = [], lastState = null, maxHand = 0, acts = 0;
const bots = [];
for (let k = 0; k < N; k++) {
  const ws = new WebSocket(`${BASE}/poker/ws?acc=sim${k}-${Date.now()}&table=${table}`);
  const b = { ws, k };
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name: '模擬' + k, av: 'a0' + ((k % 9) + 1) }));
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === 'err') errs.push(m.msg);
    if (m.t !== 'state') return;
    if (m.sess) b.bought = m.sess.bought;
    lastState = m; maxHand = Math.max(maxHand, m.handNo);
    for (const s of m.seats) if (s && !s.me && Array.isArray(s.cards) && s.cards[0] >= 0 && !(m.phase === 'show' || m.phase === 'runout' || m.phase === 'rit' || m.phase === 'ins')) errs.push('看得到別人底牌 ' + m.phase);
    if (m.bustOut) { rebuys++; ws.send(JSON.stringify({ t: 'rebuy' })); }
    if (m.rit && m.rit.ask.includes(m.my) && m.rit.yes[m.my] === undefined) ws.send(JSON.stringify({ t: 'rit', yes: Math.random() < 0.5 }));
    if (m.ins && m.ins.max) ws.send(JSON.stringify({ t: 'ins', amt: Math.random() < 0.5 ? Math.ceil(m.ins.max * Math.random()) : 0 }));
    if (m.legal && !b.pending) {
      b.pending = true;
      setTimeout(() => {
        b.pending = false; const L = m.legal, x = Math.random(); let a;
        if (x < 0.15) a = { a: 'fold' }; else if (x < 0.6) a = { a: L.canCheck ? 'check' : 'call' };
        else if (L.canRaise) a = { a: 'raise', to: x < 0.68 ? L.maxTo : L.minTo + Math.floor(Math.random() * Math.max(1, (L.maxTo - L.minTo) / 4)) };
        else a = { a: 'call' };
        acts++; ws.send(JSON.stringify({ t: 'act', ...a }));
        if (Math.random() < 0.05) ws.send(JSON.stringify({ t: 'tip', amt: 200 }));
        if (Math.random() < 0.05) ws.send(JSON.stringify({ t: 'drink', k: 'beer', to: 0 }));
      }, 20 + Math.random() * 60);
    }
  };
  bots.push(b);
}
setTimeout(async () => {
  // 等這一手打完再核對
  const t0 = Date.now(); while (lastState && !['show', 'wait', 'next'].includes(lastState.phase) && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 50));
  const st = await (await fetch(BASE.replace('ws', 'http') + '/poker/stats')).json();
  const sum = lastState.seats.filter(Boolean).reduce((a, s) => a + s.stack, 0);
  const bought = bots.reduce((a, b) => a + (b.bought || 0), 0);
  const ok = sum + st.rake + st.tips + st.ins === bought;
  console.log(ok ? '籌碼守恆 OK' : `籌碼不對：桌上 ${sum}＋抽水＋小費＋保險 ≠ 買入 ${bought}`);
  console.log({ table, hands: maxHand, acts, rebuys, seated: lastState.seats.filter(Boolean).length, sum, stats: st, errs: [...new Set(errs)].slice(0, 5) });
  for (const b of bots) b.ws.close();
  process.exit(0);
}, SEC * 1000);
