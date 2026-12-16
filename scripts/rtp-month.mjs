// 「本月修正」模擬：照伺服器的做法（lib/rtp.js govFor／govDraw／monthAdj）連續跑幾個月，看每個月的 RTP 有沒有貼近目標。
// 用法：node scripts/rtp-month.mjs <遊戲 id，例 fortune-gods-vault> [目標%，0＝遊戲原本] [每月局數=200000] [月數=3] [off＝不做本月修正，對照用]
// 玩家押注：10～1,000 隨機（小注多、大注少），約 5% 的局買免費遊戲（有購買的遊戲）；單局派彩上限 85 萬（超過重開，跟伺服器一樣）。
import { webcrypto } from 'node:crypto';
import { RTP_STATS, govFor, govDraw, rtpRange, monthAdj, prevWeight } from '../lib/rtp.js';
import { DS_MODS, DS_DRAW, DS_GAME_ID, DS_STATE0 } from '../lib/ds-engines.js';
import { SC_GAME_ID, scTicket, scW } from '../lib/sc-engines.js';
const [gid = 'fortune-gods-vault', tg = '0', perArg = '200000', mArg = '3', off] = process.argv.slice(2);
const ST = RTP_STATS[gid]; if (!ST) throw new Error('沒有這款：' + gid);
const ds = Object.keys(DS_GAME_ID).find((k) => DS_GAME_ID[k] === gid), sc = Object.keys(SC_GAME_ID).find((k) => SC_GAME_ID[k] === gid);
const s = new Uint32Array(4); webcrypto.getRandomValues(s);
let [a, b, c, d] = s; const rnd = () => { a |= 0; b |= 0; c |= 0; d |= 0; const t = (a + b | 0) + d | 0; d = d + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = c << 21 | c >>> 11; c = c + t | 0; return (t >>> 0) / 4294967296; };
let neon = null; if (gid === 'neon-city') neon = (await import('../lib/neon.js')).NeonEngine;
let st0 = ds && DS_STATE0[ds] ? DS_STATE0[ds]() : null;
const buys = ds ? DS_MODS[ds].BUYS : gid === 'neon-city' ? [{ x: 100 }, { x: 500 }] : [];
function one(mode) { // 回傳 {w：贏分÷這局花費, commit}
  if (sc) return { w: scW(sc, scTicket(sc, rnd, 'A000000-000')) };
  if (neon) { neon.seed((rnd() * 4294967296) >>> 0); const r = mode === 'base' ? neon.roundBase(null) : neon.roundBuy(mode === 'buy1' ? 6 : 5, null); return { w: r.w / 100 / (mode === 'base' ? 1 : buys[+mode.slice(3)].x) }; }
  const bought = mode === 'base' ? null : buys[+mode.slice(3)], pend = st0 ? { ...st0 } : undefined, r = DS_DRAW[ds](rnd, bought, pend);
  return { w: r.w / (bought ? bought.x : 1), commit: () => { if (st0) st0 = pend; } };
}
const modeKey = (m) => (gid === 'neon-city' && m !== 'base' ? (m === 'buy1' ? 'buy6' : 'buy5') : m);
const rg = rtpRange(gid), PER = Number(perArg), M = Number(mArg), target = Number(tg) > 0 ? Number(tg) / 100 : ST.base.r;
const BETS = [10, 20, 50, 100, 200, 500, 1000], BW = [30, 25, 18, 12, 8, 5, 2], BWS = BW.reduce((x, y) => x + y, 0);
const pickBet = () => { let r = rnd() * BWS; for (let i = 0; i < BETS.length; i++) { r -= BW[i]; if (r <= 0) return BETS[i]; } return 1000; };
let prev = { S: 0, P: 0 }; const out = [];
for (let m = 0; m < M; m++) {
  let S = 0, P = 0, gov = {}, adj = 0, minR = 9, maxR = 0;
  for (let n = 0; n < PER; n++) {
    const day = 1 + Math.floor(n / PER * 30);
    if (n % 200 === 0) { // 伺服器每 20 秒重讀一次本月數字
      const w = prevWeight(day); adj = off ? 0 : monthAdj(S + w * prev.S, P + w * prev.P, target);
      for (const k of Object.keys(ST)) { const base = Number(tg) > 0 ? target : ST[k].r; gov[k] = govFor(ST[k], Math.max(rg.min / 100, Math.min(rg.max / 100, base + adj))); }
      if (Number(tg) <= 0 && off) gov = {};
    }
    const mode = buys.length && rnd() < 0.05 ? 'buy' + Math.floor(rnd() * buys.length) : 'base';
    const bet = pickBet(), cost = mode === 'base' ? bet : Math.min(10000, bet * buys[+mode.slice(3)].x);
    let o, i = 0; do { o = govDraw(() => one(mode), (x) => x.w < 1, gov[modeKey(mode)], rnd); } while (o.w * cost > 850000 && ++i < 200);
    if (o.commit) o.commit();
    S += cost; P += o.w * cost;
    if (n > PER / 10 && n % 1000 === 0) { const r = P / S; minR = Math.min(minR, r); maxR = Math.max(maxR, r); }
  }
  out.push(`第${m + 1}月 ${(P / S * 100).toFixed(2)}%（月中 ${(minR * 100).toFixed(1)}～${(maxR * 100).toFixed(1)}%，下注 ${(S / 1e6).toFixed(1)} 百萬）`);
  prev = { S, P };
}
console.log(`${gid} 目標 ${(target * 100).toFixed(2)}% ${off ? '［不做本月修正］' : ''}\n  ` + out.join('\n  '));
