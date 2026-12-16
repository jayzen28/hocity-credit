// 射龍門改版畫面截圖（電腦 1280×720、手機橫放 844×390）：選桌、排隊說明、排隊旁觀、中途上桌押注上限、紀錄。輸出 /tmp/mpt/v2。


import { execSync } from 'node:child_process';
import { setup, login } from './setup.mjs';
const BASE = 'http://localhost:8788';
let pass = 0, failN = 0; const ok = (c, n, x) => { if (c) { pass++; console.log('✓', n); } else { failN++; console.log('✗', n, x !== undefined ? JSON.stringify(x).slice(0, 600) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, step = 150) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(step); } return false; };
const { ge, code, sfx } = await setup();
async function mkUser(tag, credit) {
  const r = await ge('/account', { username: code + tag + sfx, password: 'Pass1234', share_pct: 20, rates: { slot: 0.5, scratch: 0.5, casino: 0.5, race: 0.5, mini: 0.5, multi: 0.5 }, credit });
  if (!r.ok) throw new Error(tag + JSON.stringify(r));
  return { id: r.id, api: await login(code + tag + sfx, 'Pass1234', 'Pass1234x') };
}
async function ticketOf(u) {
  const la = await u.api('/game/launch', { game_id: 'mp-shelongmen' });
  const q = new URL(la.url, BASE).searchParams;
  return (await fetch(q.get('op_url').replace(/^https?:\/\/[^/]+/, BASE) + '/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: q.get('sessionID') }) })).json();
}
async function tables(u, tier) { const info = await ticketOf(u); return (await fetch(info.ws.replace(/^ws/, 'http').replace(/\/$/, '') + '/tables?ticket=' + encodeURIComponent(info.ticket) + '&tier=' + tier)).json(); }

async function bot(u, name, strat, tier, table) {
  const info = await ticketOf(u);
  const b = { name, S: null, left: null, notes: [], strat, maxSeen: [], lateSeen: [] };
  const ws = new WebSocket(info.ws.replace(/\/$/, '') + '/ws?ticket=' + encodeURIComponent(info.ticket) + '&tier=' + tier + (table ? '&table=' + table : ''));
  b.ws = ws; b.send = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
  ws.onopen = () => b.send({ t: 'hello' });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') {
      b.S = m; const me = m.seats.find((x) => x.me), h = m.hand;
      if (h && h.my && m.phase === 'turn' && h.cur && h.cur.sid === (me || {}).id) {
        const key = m.round + ':' + h.lap + ':' + h.cur.posts.join();
        if (b.acted !== key) {
          b.acted = key; b.maxSeen.push({ max: h.my.max, pot: h.pot, late: h.my.late, kind: h.cur.kind });
          const d = b.strat(h, me, b);
          if (d) setTimeout(() => b.send(d.pass ? { t: 'pass' } : { t: 'shoot', amt: d.amt, side: h.cur.sides ? h.cur.sides[0] : undefined }), 30);
        }
      }
      if (m.phase === 'squeeze' && h && h.cur && h.cur.sid === (me || {}).id) b.send({ t: 'flip' });
    } else if (m.t === 'left') b.left = m;
    else if (m.t === 'note' || m.t === 'err') b.notes.push(m.msg);
  };
  await new Promise((r, j) => { ws.onerror = j; setTimeout(r, 1200); });
  return b;
}
const mine = (b) => b.S && b.S.seats.find((x) => x.me);
const minBet = (h) => ({ amt: h.my.min });
const passAll = () => ({ pass: true });
import { chromium } from 'playwright';
const OUT = '/tmp/mpt/v2';
const bots = [];
for (let i = 0; i < 5; i++) { const u = await mkUser('s' + i, 3000); bots.push(await bot(u, 'S' + i, passAll, 1, 4)); await sleep(300); }
await until(() => bots[0].S && bots[0].S.seats.filter((x) => !x.ai).length === 5, 20000);
const U = await mkUser('su', 5000);
const la = await U.api('/game/launch', { game_id: 'mp-shelongmen' });
const browser = await chromium.launch();
const errs = [];
async function shotSet(vp, tag, deep) {
  const ctx = await browser.newContext(vp.isMobile ? { viewport: vp, isMobile: true, hasTouch: true } : { viewport: vp });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(tag + ' ' + (e.stack || e)));
  await p.goto(la.url.replace(/^https?:\/\/[^/]+/, BASE)); await p.waitForSelector('.tier'); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/${tag}_1pick.png` });
  await p.click('.tier >> nth=1'); await p.waitForSelector('.tbl'); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/${tag}_2tables.png` });
  await p.click('.tbl >> nth=3'); await p.waitForTimeout(600);
  await p.screenshot({ path: `${OUT}/${tag}_3qdlg.png` });
  if (!deep) { await ctx.close(); return; }
  await p.click('#qdlg button:last-child'); await p.waitForTimeout(3000);
  await p.screenshot({ path: `${OUT}/${tag}_4queued.png` });
  bots[0].send({ t: 'leave' });
  await p.waitForSelector('.seat.me', { timeout: 120000 }); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/${tag}_5seated.png` });
  await p.waitForSelector('#act.on', { timeout: 180000 }); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/${tag}_6late.png` });
  console.log('panel:', (await p.textContent('#act')).slice(0, 200));
  await p.click('#bpass').catch(() => {});
  await p.click('#logB').catch(() => {}); await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/${tag}_7log.png` });
  await ctx.close();
}
await shotSet({ width: 1280, height: 720 }, 'pc', false);
await shotSet({ width: 844, height: 390, isMobile: true }, 'm', true);
console.log('errs', errs);
for (const b of bots) b.send({ t: 'leave' });
await sleep(3000); await browser.close(); process.exit(0);
