import { chromium } from 'playwright'; // 同桌咪牌同步：A 射門後拖牌，B 畫面要跟著掀
import { setup } from './setup.mjs';
const BASE = 'http://localhost:8788'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { A, B } = await setup();
const browser = await chromium.launch();
const mk = async () => (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const pa = await mk(), pb = await mk();
for (const [p, F] of [[pa, A], [pb, B]]) { const l = await F('/game/launch', { game_id: 'mp-shelongmen' }); await p.goto(l.url.replace(/^https?:\/\/[^/]+/, BASE)); await p.waitForSelector('.tier'); await p.click('.tier >> nth=0'); await p.waitForSelector('.seat.me', { timeout: 15000 }); }
let res = null;
for (let t = 0; t < 400 && !res; t++) {
  for (const [p, q] of [[pa, pb], [pb, pa]]) {
    if (await p.$('#act.on #bshoot, #act.on [data-side]')) { await p.evaluate(() => (document.querySelector('#act #bshoot') || document.querySelector('#act [data-side]')).click()); }
    const cw = await p.$('#sqz.on:not(.watch) .cw');
    if (cw) {
      const bx = await cw.boundingBox(); await p.mouse.move(bx.x + 4, bx.y + bx.height - 4); await p.mouse.down(); await p.mouse.move(bx.x + bx.width * 0.35, bx.y + bx.height * 0.6, { steps: 8 });
      const seen = [];
      for (let k = 0; k < 10; k++) { seen.push(await q.evaluate(() => { const o = document.querySelector('#sqz'); return o ? (o.classList.contains('watch') ? 'W ' : 'X ') + (o.querySelector('.fc2') || {}).style?.clipPath?.slice(0, 40) : 'none'; })); await sleep(200); }
      await p.mouse.up(); await p.evaluate(() => document.querySelector('#sqz .tm button')?.click());
      res = seen;
    }
  }
  await sleep(300);
}
console.log(res); const ok = res && res.some((x) => x.startsWith('W polygon(') && !x.startsWith('W polygon(0px 0px, 0px 0px'));
console.log(ok ? 'PASS 咪牌同步' : 'FAIL 咪牌同步'); await browser.close(); process.exit(ok ? 0 : 1);
