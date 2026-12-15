import { chromium } from 'playwright'; // 執行：先開 npm run dev（8788）與 room/ 的 wrangler dev（8787），再 node scripts/mp/flow.mjs
import { setup } from './setup.mjs';
const BASE = 'http://localhost:8788';
let pass = 0, failN = 0; const ok = (c, n, x) => { if (c) { pass++; console.log('✓', n); } else { failN++; console.log('✗', n, x !== undefined ? JSON.stringify(x) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { boss, A, B } = await setup();
const balA0 = (await A('/me')).account.balance, balB0 = (await B('/me')).account.balance;
const lobby = await A('/lobby');
ok(lobby.cats.includes('多人遊戲') && lobby.games.some((g) => g.id === 'mp-hilo' && g.cat === 5 && g.live) && lobby.games.filter((g) => (g.also || []).includes(5)).length === 3, '大廳有多人遊戲分類、測試桌與賽馬三款');
const la = await A('/game/launch', { game_id: 'mp-hilo' }); ok(la.ok && la.url.includes('/mp/index.html') && la.url.includes('op_url'), '開遊戲網址', la);
const browser = await chromium.launch();
const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); return ctx.newPage(); };
const pa = await mk(); const errs = []; pa.on('pageerror', (e) => errs.push(String(e)));
await pa.goto(la.url.replace(/^https?:\/\/[^/]+/, BASE));
await pa.waitForSelector('.tier'); await pa.screenshot({ path: '/tmp/mpt/01_pick.png' });
await pa.click('.tier >> nth=0');
await pa.waitForSelector('.seat.me', { timeout: 10000 });
ok(Math.abs((await A('/me')).account.balance - (balA0 - 200)) < 1e-6, '坐下帶入 200 點（底注 10 × 20）', (await A('/me')).account.balance);
await pa.screenshot({ path: '/tmp/mpt/02_wait.png' });
// 30 秒後 AI 補位，開始打
await pa.waitForFunction(() => document.querySelectorAll('.seat').length >= 2, null, { timeout: 40000 }); ok(!(await pa.content()).includes('電腦'), '30 秒後系統玩家補位，畫面看不出是電腦');
await pa.waitForSelector('.seat .card', { timeout: 15000 }); await sleep(600); await pa.screenshot({ path: '/tmp/mpt/03_show_ai.png' });
await sleep(11000);
// B 進來：同一桌
const lb = await B('/game/launch', { game_id: 'mp-hilo' });
const pb = await mk(); pb.on('pageerror', (e) => errs.push(String(e)));
await pb.goto(lb.url.replace(/^https?:\/\/[^/]+/, BASE)); await pb.waitForSelector('.tier'); await pb.click('.tier >> nth=0');
await pb.waitForSelector('.seat.me', { timeout: 10000 });
await sleep(1500);
const nB = await pb.$$eval('.seat', (e) => e.length); ok(nB >= 2, 'B 坐進同一桌', nB);
// 等 AI 退場、真人兩人打幾局
await sleep(25000);
const nSeats = await pa.$$eval('.seat', (e) => e.length); ok(nSeats === 2, '兩個真人時系統玩家退場', nSeats);
await pb.screenshot({ path: '/tmp/mpt/04_two_humans.png' });
// B 關掉頁面（斷線）→ 20 秒後自動離桌、籌碼退回
await pb.context().close();
await sleep(26000);
const bBal = (await B('/me')).account.balance; ok(bBal > balB0 - 200 - 1e-6 && Math.abs(bBal - balB0) <= 200, 'B 斷線 20 秒自動離桌，籌碼退回額度', { bBal, balB0 });
// A 離桌
await pa.click('#leave'); await pa.waitForSelector('#pick:not(.hidden)', { timeout: 20000 }); await pa.screenshot({ path: '/tmp/mpt/05_left.png' });
await sleep(1000);
const balA1 = (await A('/me')).account.balance;
// 注單
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const bA = await A(`/bets?from=${today}&to=${today}&game=mp-hilo`), bB = await B(`/bets?from=${today}&to=${today}&game=mp-hilo`);
const net = (d) => d.summary.payout - d.summary.stake;
ok(bA.summary.n >= 3, 'A 有注單', bA.summary);
ok(Math.abs(balA1 - (balA0 + net(bA))) < 0.01, 'A 額度＝原本＋每局輸贏', { balA1, balA0, net: net(bA) });
ok(Math.abs(bBal - (balB0 + net(bB))) < 0.01, 'B 額度＝原本＋每局輸贏', { bBal, balB0, net: net(bB) });
const rep = await boss(`/mp-report?from=${today}&to=${today}`);
ok(rep.ok && rep.ai.length >= 1, 'AI 輸贏報表', rep.ai);
const passSum = rep.xfer.reduce((t, x) => t + x.pay, 0); ok(Math.abs(passSum) < 0.05, '股東間互付加總為 0（同一股東）', rep.xfer);
console.log('page errors', errs);
console.log(`pass ${pass} fail ${failN}`);
await browser.close();
