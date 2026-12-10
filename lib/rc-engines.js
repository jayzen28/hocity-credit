// 賽馬、賽艇、賽車：每 5 分鐘一場，所有人同一場（照時鐘排場次）。下注 185 秒 → 比賽 85 秒 → 賽果 30 秒。
// 官網試玩的賽果是用時鐘當種子算的（誰都算得出來）；這裡每一場的種子＝HMAC(保密字串, 遊戲:小時:第幾場)，
// 停止下注之後才交給遊戲畫面去播那一場，所以下注的時候沒有人算得出結果。引擎在 lib/engines/rc_*.js（跟官網同一份）。
import * as HORSE from './engines/rc_horse.js';
import * as BOAT from './engines/rc_boat.js';
import * as CAR from './engines/rc_car.js';

export const rcBad = (m) => Object.assign(new Error(m), { rc: true });
const r2 = (x) => Math.round(x * 100) / 100;
export const RC_GAME = { 'dope-derby': 'horse', 'dope-boat': 'boat', 'dope-racing': 'car' };
const MOD = { horse: HORSE, boat: BOAT, car: CAR };
const SEEDS = { horse: new Map(), boat: new Map(), car: new Map() };
for (const k of Object.keys(MOD)) MOD[k].OP.seed = (h, i) => { const s = SEEDS[k].get(h + ':' + i); if (!s) throw new Error(`rc seed missing ${k} ${h}:${i}`); return s; };

let KEY = null, KEY_OF = null;
async function hkey(secret) {
  if (KEY && KEY_OF === secret) return KEY;
  for (const k of Object.keys(MOD)) { SEEDS[k].clear(); MOD[k].resetPlans(); }
  KEY = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); KEY_OF = secret;
  return KEY;
}
// 某一場的種子（32 個十六進位字）
export async function rcSeed(k, secret, h, i) {
  const key = await hkey(secret), m = SEEDS[k], id = h + ':' + i;
  let s = m.get(id);
  if (!s) {
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`rc:${k}:${h}:${i}`)));
    s = [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
    m.set(id, s);
  }
  return s;
}
// 一小時 12 場的賽程（含結果）。只在伺服器裡用，不會整份給遊戲畫面
export async function rcPlan(k, secret, h) {
  for (let i = 0; i < 12; i++) await rcSeed(k, secret, h, i);
  const plan = MOD[k].hourPlan(h);
  const m = SEEDS[k]; if (m.size > 600) for (const id of [...m.keys()].slice(0, m.size - 300)) m.delete(id); // 種子留最近的就好（賽程自己有快取）
  return plan;
}
export const rcTimes = (k) => { const C = MOD[k].CFG; return { slot: C.SLOT_SEC, bet: C.BET_SEC, run: C.RUN_SEC }; };
export const rcLocate = (k, ms) => MOD[k].locate(ms);
export const rcStartMs = (k, h, i) => h * 3600e3 + i * MOD[k].CFG.SLOT_SEC * 1000;
export const rcCloseMs = (k, h, i) => rcStartMs(k, h, i) + MOD[k].CFG.BET_SEC * 1000;
export const rcEndMs = (k, h, i) => rcCloseMs(k, h, i) + MOD[k].CFG.RUN_SEC * 1000;
// 已經停止下注的場次的種子（最近 hours 個小時＋這個小時），給遊戲畫面播比賽、看賽果與走勢
export async function rcRevealed(k, secret, ms, hours) {
  const out = {}, h1 = Math.floor(ms / 3600e3);
  for (let h = h1 - hours; h <= h1; h++) for (let i = 0; i < 12; i++) if (ms >= rcCloseMs(k, h, i)) out[h + ':' + i] = await rcSeed(k, secret, h, i);
  return out;
}
// 檢查一注：玩法、選項對不對；回伺服器算的賠率與顯示用的文字
export function rcParse(k, race, type, sel) {
  const E = MOD[k];
  if (!Array.isArray(sel) || sel.length > 3) throw rcBad('下注內容不正確');
  if (k === 'car') {
    const int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b, side = (x, set) => typeof x === 'string' && x.length === 1 && set.includes(x);
    const ok = type === 'N' ? sel.length === 2 && int(sel[0], 0, 9) && int(sel[1], 1, 10)
      : type === 'S' ? sel.length === 2 && int(sel[0], 0, 9) && side(sel[1], 'BSOE')
      : type === 'D' ? sel.length === 2 && int(sel[0], 0, 4) && side(sel[1], 'DT')
      : type === 'G' ? sel.length === 1 && int(sel[0], 3, 19)
      : type === 'GS' ? sel.length === 1 && side(sel[0], 'BSOE') : false;
    if (!ok) throw rcBad('沒有這種玩法或選項');
    const odds = E.betOdds(race, type, sel);
    if (!(odds >= 1)) throw rcBad('這個選項目前不能下注');
    return { type, sel: sel.slice(), odds, lab: E.betLabel(type, sel, false), key: type + ':' + sel.join(',') };
  }
  const bt = E.BET_TYPES.find((t) => t.key === type);
  if (!bt) throw rcBad('沒有這種玩法');
  const n = race.entrants.length;
  if (sel.length !== bt.pick || !sel.every((x) => Number.isInteger(x) && x >= 0 && x < n) || new Set(sel).size !== sel.length) throw rcBad('選的號碼不正確');
  const norm = bt.ordered ? sel.slice() : sel.slice().sort((a, b) => a - b);
  const odds = E.betOdds(race, type, norm);
  if (!(odds >= 1)) throw rcBad('這個選項目前不能下注');
  return { type, sel: norm, odds, lab: `${bt.zh} ${norm.map((i) => i + 1).join(bt.ordered ? '→' : '、')}`, key: type + ':' + norm.join(',') };
}
export const rcWins = (k, race, type, sel) => !!MOD[k].betWins(race, type, sel);
// 寫進注單的賽果（給注單明細看）
export function rcInfo(k, race) {
  const o = race.result.order;
  if (k === 'horse') return { label: `第 ${race.idx + 1} 場 ${race.label}`, cond: `${race.distance}m ${race.surface} ${race.going}`, rank: o.map((i) => ({ no: race.entrants[i].gate, name: HORSE.HORSES[race.entrants[i].hid].name })) };
  if (k === 'boat') return { label: `第 ${race.idx + 1} 場 ${race.label}`, cond: `${race.weather} ${race.windDir} ${race.wind}m`, rank: o.map((i) => ({ no: race.entrants[i].lane, name: BOAT.RACERS[race.entrants[i].pid].zh })), extra: '致勝方式：' + BOAT.KIMARITE[race.result.kimarite][0] };
  return { label: `第 ${race.no} 期`, rank: o.map((c) => ({ no: c + 1 })), extra: `冠亞和 ${race.result.sum}` };
}
export { MOD as RC_MOD };
