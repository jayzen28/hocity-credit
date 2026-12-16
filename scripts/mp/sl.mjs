import { chromium } from 'playwright'; // 射龍門端到端測試。執行：先開 pages dev（8788）與 room/ 的 wrangler dev（8787），再 node scripts/mp/sl.mjs
import { execSync } from 'node:child_process';
import { setup } from './setup.mjs';
const BASE = 'http://localhost:8788', OUT = '/tmp/mpt/sl';
execSync(`mkdir -p ${OUT}`);
let pass = 0, failN = 0; const ok = (c, n, x) => { if (c) { pass++; console.log('✓', n); } else { failN++; console.log('✗', n, x !== undefined ? JSON.stringify(x) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { boss, A, B } = await setup();
const balA0 = (await A('/me')).account.balance, balB0 = (await B('/me')).account.balance;
const lobby = await A('/lobby');
ok(lobby.games.some((g) => g.id === 'mp-shelongmen' && g.cat === 5 && g.live), '大廳多人分類有射龍門');
const la = await A('/game/launch', { game_id: 'mp-shelongmen' }); ok(la.ok && la.url.includes('/mp/sl.html'), '開遊戲網址', la);
const browser = await chromium.launch();
const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); return ctx.newPage(); };
const errs = [];
const pa = await mk(); pa.on('pageerror', (e) => { errs.push('A ' + (e.stack || e).toString().slice(0, 400)); console.log('PAGEERR', errs[errs.length - 1]); });
await pa.goto(la.url.replace(/^https?:\/\/[^/]+/, BASE));
await pa.waitForSelector('.tier'); await pa.screenshot({ path: OUT + '/01_pick.png' });
ok(!(await pa.textContent('#cover')).includes('系統玩家') && (await pa.textContent('#rulesBody')).includes('系統玩家補位'), '選桌畫面不寫系統玩家；規則說明留一行揭露（Jay 12/15 選的）');
await pa.click('.tier >> nth=0');
await pa.waitForSelector('.tbl'); await pa.waitForTimeout(400); await pa.screenshot({ path: OUT + '/01b_tables.png' });
ok((await pa.$$('.tbl')).length === 8, '選底注後列出 8 桌');
await pa.click('.tbl >> nth=0');
await pa.waitForSelector('.seat.me', { timeout: 10000 });
ok((await A('/me')).account.balance === 0, '坐下額度整筆上桌（Jay 12/16 不限帶入）');
await pa.waitForFunction(() => document.querySelectorAll('.seat').length >= 2, null, { timeout: 45000 });
ok(!(await pa.content()).includes('電腦'), '30 秒後系統玩家補位，畫面看不出是電腦');

// 自動玩：輪到就隨機選金額，七成射、三成不射
let sideClicks = 0, sawSideRes = false, shots = 0, maxSeats = 0, sawPanel = false, sawReveal = false, peeled = 0, synced = 0, watcher = null;
async function play(p, ms, tag) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    maxSeats = Math.max(maxSeats, await p.$$eval('.seat', (e) => e.length).catch(() => 0));
    // 旁注：隨機押幾種（押的是下一手）
    if (tag === 'a' && Math.random() < 0.15) { const k = await p.evaluate(() => { const c = [...document.querySelectorAll('#side.on .sb')]; if (!c.length) return null; const e = c[Math.floor(Math.random() * c.length)]; e.click(); return e.dataset.k; }).catch(() => null); if (k) sideClicks++; }
    if (!sawSideRes && await p.$('.sidePop')) { sawSideRes = true; await p.screenshot({ path: `${OUT}/04s_${tag}_side.png` }); }
    const act = await p.$('#act.on');
    if (act) {
      if (!sawPanel) { sawPanel = true; await p.screenshot({ path: `${OUT}/03_${tag}_turn.png` }); }
      const qs = await p.$$('#act .q'); if (qs.length) await qs[0].click().catch(() => {}); // 押底注（避免測試帳號太快輸光、後面測不到同步咪牌）
      const shoot = await p.$$('#act #bshoot, #act [data-side]');
      if (shoot.length && (watcher && p !== watcher || Math.random() < 0.7)) {
        await shoot[Math.floor(Math.random() * shoot.length)].click().catch(() => {}); shots++;
        // 咪牌：拖一半看同桌有沒有同步，再隨機：拖到翻開／按開牌／放著等時間到
        await p.waitForSelector('#sqz.on:not(.watch)', { timeout: 4000 }).catch(() => {});
        const cw = await p.$('#sqz:not(.watch) .cw'); const bx = cw && await cw.boundingBox();
        if (bx) {
          await p.mouse.move(bx.x + 4, bx.y + bx.height - 4); await p.mouse.down(); await p.mouse.move(bx.x + bx.width * 0.3, bx.y + bx.height * 0.72, { steps: 6 }); await sleep(500); peeled++;
          if (watcher) for (let t = 0; t < 5; t++) { const cpth = await watcher.$eval('#sqz.watch .fc2', (e) => e.style.clipPath).catch(() => ''); if (cpth && cpth !== 'polygon(0px 0px, 0px 0px, 0px 0px)' && cpth.includes('polygon')) { synced++; break; } await sleep(150); }
          const r = Math.random();
          if (r < 0.4) { await p.mouse.move(bx.x + bx.width * 0.95, bx.y + bx.height * 0.1, { steps: 6 }); await p.mouse.up(); }
          else { await p.mouse.up(); if (r < 0.7) await p.click('#sqz .tm button').catch(() => {}); }
        }
      }
      else await p.click('#bpass').catch(() => {});
      await sleep(400);
      if (!sawReveal) { await sleep(500); sawReveal = true; await p.screenshot({ path: `${OUT}/04_${tag}_reveal.png` }); }
    }
    await sleep(300);
  }
}
await play(pa, 150000, 'a');
for (let t = 0; t < 8 && maxSeats < 3; t++) await play(pa, 30000, 'a'); // 第二個系統玩家要等第一局打完才進來（底池沒清空前一局可能比較久）
await pa.screenshot({ path: OUT + '/05_a_more_ai.png' });
ok(shots > 0, 'A 有射門', shots);
ok(sideClicks > 0 && sawSideRes, '旁注：押得進去、有結算結果', { sideClicks, sawSideRes });
ok(maxSeats >= 3, '只有一個真人時系統玩家陸續進來（不只一個）', maxSeats);

// B 進來
const lb = await B('/game/launch', { game_id: 'mp-shelongmen' });
const pb = await mk(); pb.on('crash', () => console.log('PB CRASH')); pb.on('close', () => console.log('PB CLOSE')); pb.on('pageerror', (e) => { errs.push('B ' + (e.stack || e).toString().slice(0, 400)); console.log('PAGEERR', errs[errs.length - 1]); });
await pb.goto(lb.url.replace(/^https?:\/\/[^/]+/, BASE)); await pb.waitForSelector('.tier'); await pb.click('.tier >> nth=0'); await pb.waitForSelector('.tbl'); await pb.click('.tbl >> nth=0');
await pb.waitForSelector('.seat.me', { timeout: 10000 });
const nB = await pb.$$eval('.seat', (e) => e.length); ok(nB >= 2, 'B 坐進同一桌', nB);
sawPanel = false; sawReveal = false; watcher = pb;
await Promise.all([play(pa, 120000, 'a2'), play(pb, 0, 'b')]);
watcher = null;
await Promise.all([play(pa, 60000, 'a3'), play(pb, 60000, 'b2')]);
ok(peeled > 0, '咪牌：可以拖著掀牌', peeled);
// 同桌咪牌同步另外用 scripts/mp/sqsync.mjs 測（這裡隨機打法不一定剛好兩個真人同桌時射門）
await pb.screenshot({ path: OUT + '/06_b.png' });
let aiLeft = 9; for (let t = 0; t < 60 && aiLeft > 3; t++) { aiLeft = await pa.$$eval('.seat', (e) => e.length); if (aiLeft > 3) await play(pa, 5000, 'a4'); } ok(aiLeft <= 3, '兩個真人時系統玩家一個一個離開', aiLeft);

// A 按離桌（這一局結束後才走），B 關頁面（斷線 20 秒自動離桌）
const aGone = await pa.$('#cover:not(.hidden)'); console.log('A 已在選桌畫面（籌碼輸光被請離）:', !!aGone, await pa.textContent('#toast').catch(() => ''));
if (!aGone) await pa.click('#leaveB'); await pb.context().close();
await pa.waitForSelector('#cover:not(.hidden)', { timeout: 900000 }); await pa.screenshot({ path: OUT + '/07_left.png' });
for (let t = 0; t < 150; t++) { await sleep(6000); if ((await B('/me')).account.balance !== 0) break; } // B 斷線：這一局結束後才自動離桌（節奏放慢後一局比較久）
await sleep(3000);
const balA1 = (await A('/me')).account.balance, balB1 = (await B('/me')).account.balance;
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const bA = await A(`/bets?from=${today}&to=${today}&game=mp-shelongmen`), bB = await B(`/bets?from=${today}&to=${today}&game=mp-shelongmen`);
const net = (d) => d.summary.payout - d.summary.stake;
ok(bA.summary.n >= 1, 'A 有注單', bA.summary);
ok(Math.abs(balA1 - (balA0 + net(bA))) < 0.01, 'A 額度＝原本＋每局輸贏', { balA1, balA0, net: net(bA) });
ok(Math.abs(balB1 - (balB0 + net(bB))) < 0.01, 'B 額度＝原本＋每局輸贏', { balB1, balB0, net: net(bB) });
const rep = await boss(`/mp-report?from=${today}&to=${today}`);
ok(rep.ok && rep.ai.some((x) => x.game_id === 'mp-shelongmen'), 'AI 輸贏報表有射龍門', rep.ai);
// 每一局：真人輸的總額（放進去－拿回來）＝抽水＋AI 贏的（錢不會憑空多或少）
const q = (sql) => JSON.parse(execSync(`npx wrangler d1 execute hocity-credit --local --json --command "${sql}"`, { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const rounds = q("SELECT substr(b.round_id,1,length(b.round_id)-length(b.account_id)-1) r, SUM(b.stake-b.payout) loss, SUM(b.house) house, SUM(COALESCE(json_extract(b.detail,'$.rake'),0)+COALESCE(json_extract(b.detail,'$.side.house'),0)) rs, MAX(json_extract(b.result,'$.carry_in')) ci, MAX(json_extract(b.result,'$.carry_out')) co, MAX(json_extract(b.result,'$.checkpoint')) cp FROM bets b WHERE b.game_id='mp-shelongmen' GROUP BY r");
  const aiNet = Object.fromEntries(q("SELECT round_id, SUM(net) n FROM mp_ai_log WHERE game_id='mp-shelongmen' GROUP BY round_id").map((x) => [x.round_id, x.n]));
// 中途離桌的人另外記一筆（round_id 後面多 L＋座位），併回同一局；底池滾存：這一局多出去的＝滾出去的－滾進來的
const byBase = {}; for (const x of rounds) { const k = x.r.replace(/L[0-9a-f]+$/, ''); const o = byBase[k] || (byBase[k] = { r: k, loss: 0, house: 0, rs: 0, ci: 0, co: 0 }); o.loss += x.loss; o.house += x.house; o.rs += x.rs; o.ci = Math.max(o.ci, x.ci || 0); o.co = Math.max(o.co, x.co || 0); }
const bad = Object.values(byBase).filter((x) => Math.abs(x.loss - x.rs - (aiNet[x.r] || 0) - x.co + x.ci) > 0.05);
ok(rounds.length >= 2 && !bad.length, `每局真人輸的＝抽水＋AI 輸贏＋滾到下一局的底池（${Object.keys(byBase).length} 局）`, bad.slice(0, 3));
// 股東間互付：真人互相轉的錢加總＝還留在桌上、滾到下一局的底池（底池被射走後就回到 0）
// 系統玩家放進底池、還沒被射走的錢（沒有真人贏家可分攤）不算真人互付
const carryLeft = Object.values(byBase).reduce((t, x) => t + x.co - x.ci, 0);
const aiInPot = Object.values(byBase).reduce((t, x) => t + (aiNet[x.r] || 0) - (x.house - x.rs), 0);
ok(Math.abs(rep.xfer.reduce((t, x) => t + x.pay, 0) - carryLeft - aiInPot) < 0.05 && aiInPot < 0.05, '股東間互付加總＝留在桌上的底池扣掉系統玩家放的', { xfer: rep.xfer, carryLeft, aiInPot });
const dr = rep.days.find((x) => x.game_id === 'mp-shelongmen' && x.day === today);
const sums = q("SELECT SUM(stake) st, SUM(payout) po, SUM(json_extract(detail,'$.rake')) rk FROM bets WHERE game_id='mp-shelongmen'")[0];
const aiSum = q("SELECT SUM(net) n FROM mp_ai_log WHERE game_id='mp-shelongmen'")[0].n || 0;
ok(dr && Math.abs(dr.stake - sums.st) < 0.01 && Math.abs(dr.payout - sums.po) < 0.01 && Math.abs(dr.rake - sums.rk) < 0.01 && Math.abs(dr.rtp - Math.round(sums.po / sums.st * 10000) / 100) < 0.01, '每日 RTP 報表的押注、派彩、抽水、RTP 對得上注單', { dr, sums });
ok(dr && Math.abs(dr.ai_net - aiSum) < 0.01 && Math.abs(dr.house - (dr.rake + dr.ai_net + dr.side)) < 0.01 && dr.rounds === rounds.length, '每日報表：系統玩家輸贏、平台收入、局數正確', { dr, aiSum, n: rounds.length });
const sideRows = q("SELECT detail FROM bets WHERE game_id='mp-shelongmen' AND json_extract(detail,'$.side.stake') > 0").map((x) => JSON.parse(x.detail).side);
const sideSum = sideRows.reduce((t, x) => t + x.house, 0);
ok(sideRows.length > 0 && sideRows.every((x) => Math.abs(x.house - (x.stake - x.payout)) < 0.01 && x.bets.length) && Math.abs(dr.side - sideSum) < 0.01, '旁注記進注單明細、報表旁注輸贏對得上', { n: sideRows.length, sideSum, side: dr && dr.side });
const det = JSON.parse((q("SELECT detail FROM bets WHERE game_id='mp-shelongmen' ORDER BY id DESC LIMIT 1")[0] || {}).detail || '{}');
ok(Array.isArray(det.shots) && det.ante > 0, '注單明細有每一手射門', det);
console.log('page errors', errs);
console.log(`pass ${pass} fail ${failN}`);
await browser.close();
