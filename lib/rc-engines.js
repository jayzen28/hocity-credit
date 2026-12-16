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
// 每一場的結果：停止下注那一刻，伺服器照原本的機率準備 60～140 組（每場隨機）候選賽果（各有自己的種子），算出每一組這一場要派多少，
// 再參考這款遊戲本月的實際 RTP 對比目標 RTP 挑一組（rcChoose）。挑好的那一組記在 D1 rc_draw，種子才交給遊戲畫面去播。
// 候選第 0 組的種子＝上線這個功能之前的寫法（HMAC「rc:遊戲:小時:場次」），沒人下注的場次一律開第 0 組。
const DEC = { horse: new Map(), boat: new Map(), car: new Map() }; // 已經決定的場次：'小時:場次' → 種子
let TEMP = null; // 評估候選賽果時暫時塞進去的那一場
for (const k of Object.keys(MOD)) MOD[k].OP.seed = (h, i) => { const id = h + ':' + i; if (TEMP && TEMP.k === k && TEMP.id === id) return TEMP.seed; return DEC[k].get(id) || null; };

let KEY = null, KEY_OF = null;
async function hkey(secret) {
  if (KEY && KEY_OF === secret) return KEY;
  if (KEY_OF !== null) for (const k of Object.keys(MOD)) { DEC[k].clear(); MOD[k].resetPlans(); } // 換了保密字串（只有測試會）：之前記的都不算
  KEY = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); KEY_OF = secret;
  return KEY;
}
// 某一場第 c 組候選賽果的種子（32 個十六進位字）
export async function rcCandSeed(k, secret, h, i, c) {
  const key = await hkey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(c ? `rc:${k}:${h}:${i}:${c}` : `rc:${k}:${h}:${i}`)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const rcKnown = (k, h, i) => DEC[k].get(h + ':' + i) || null;
// 把決定好的種子記進來（之後算出來的賽程就用它）
export function rcSetSeed(k, h, i, seed) {
  const m = DEC[k], id = h + ':' + i;
  if (m.get(id) === seed) return;
  m.set(id, seed); MOD[k].resetPlans();
  if (m.size > 2400) for (const x of [...m.keys()].slice(0, m.size - 1200)) m.delete(x);
}
// 一小時 12 場的賽程（已決定的場次有結果，還沒決定的是佔位、不會給人看）。只在伺服器裡用
export function rcPlan(k, h) { return MOD[k].hourPlan(h); }
// 每一組候選賽果這一場要派多少。tickets＝[{ty, sel, st, od, v}]，v＝這張的點數值多少台幣（金額都換成台幣算）
export async function rcPayouts(k, secret, h, i, tickets, n) {
  const seeds = [], pays = [];
  try {
    for (let c = 0; c < n; c++) {
      const seed = await rcCandSeed(k, secret, h, i, c);
      TEMP = { k, id: h + ':' + i, seed }; MOD[k].resetPlans();
      const race = MOD[k].hourPlan(h).races[i];
      let pay = 0;
      for (const t of tickets) if (MOD[k].betWins(race, t.ty, t.sel)) pay += t.st * t.od * (t.v || 1);
      seeds.push(seed); pays.push(pay);
    }
  } finally { TEMP = null; MOD[k].resetPlans(); }
  return { seeds, pays };
}
// 從候選賽果裡挑一組（Jay 2026-12-16：要細膩、不能有被看出來的固定模式）：
// - 只看這一場所有人合計要派多少，不看誰押的、押多大。
// - 「希望這場派多少」＝目標 RTP × 這場下注 ＋ 本月差額分攤到之後幾百場（spread 場，每場照下注占比分）。差額＝目標×本月下注－本月派彩，正的＝派得比目標少。
// - 每一組照它的派彩加權抽籤（指數傾斜），但每組的權重夾在 ratio^±½ 之間，所以每組出現的機率最多只會變成原本的 ratio 倍或 1/ratio（2～3 倍），熱門照樣常贏、冷門照樣會爆。
// - 有 natural 的機率完全照自然開（每組一樣機會）。spread、ratio、natural、候選組數都每場隨機，每小時再換一次節奏（rcRhythm）。
// - 平台淨賠（派彩－下注）超過 cap 的組不開，除非每組都超過（那就開派最少的）。
export const RC_CTL = { cap: 500000, candMin: 60, candMax: 140, spreadMin: 200, spreadMax: 450, ratioMin: 2, ratioMax: 3, natMin: 0.08, natMax: 0.2 };
// 這個小時的節奏（0～1 的三個數，用保密種子算，玩家算不到）：調整自然開的比例、拉力、補差額的速度
export function rcRhythm(seedHex) { const n = (j) => parseInt(seedHex.slice(j * 8, j * 8 + 8), 16) / 4294967296; return [n(0), n(1), n(2)]; }
// 這一場要準備幾組候選
export const rcCandCount = (rnd, C = RC_CTL) => C.candMin + Math.floor(rnd() * (C.candMax - C.candMin + 1));
const lerp = (a, b, t) => a + (b - a) * t;
export function rcChoose(pays, stake, o) {
  const n = pays.length, rnd = o.rnd || Math.random, C = { ...RC_CTL, ...(o.ctl || {}) }, hr = o.rhythm || [rnd(), rnd(), rnd()];
  if (!(stake > 0) || !n) return { c: 0, why: 'nobet' };
  let ok = []; for (let c = 0; c < n; c++) if (pays[c] - stake <= C.cap) ok.push(c);
  if (!ok.length) { let b = 0; for (let c = 1; c < n; c++) if (pays[c] < pays[b]) b = c; return { c: b, why: 'cap' }; }
  const natural = lerp(C.natMin, C.natMax, (hr[0] + rnd()) / 2);
  if (rnd() < natural) return { c: ok[Math.floor(rnd() * ok.length)], why: 'natural' };
  const x = ok.map((c) => pays[c] / stake), mean = x.reduce((a, b) => a + b, 0) / x.length;
  const sd = Math.sqrt(x.reduce((a, b) => a + (b - mean) ** 2, 0) / x.length);
  if (sd < 1e-9) return { c: ok[Math.floor(rnd() * ok.length)], why: 'flat' };
  const gap = o.target * o.mStake - o.mPay;
  const spread = lerp(C.spreadMin, C.spreadMax, (hr[2] + rnd()) / 2);
  const avgStake = o.mRaces > 0 ? o.mStake / o.mRaces : stake;
  const want = o.target + gap / (spread * Math.max(avgStake, stake * 0.25)); // 這場希望的派彩倍數（÷這場下注）
  // 目標離遊戲本身的 RTP 越遠（本月自然會派多少÷本月下注＝natRtp），或本月已經偏離目標越多，可以調的倍數就越大（最多再放大 3 倍和 1.5 倍）
  const natRtp = o.mStake > 0 && o.mNat > 0 ? o.mNat / o.mStake : mean, dev = o.mStake > 0 ? Math.abs(gap) / o.mStake : 0;
  const ratio = lerp(C.ratioMin, C.ratioMax, (hr[1] + rnd()) / 2) * (1 + Math.min(2, Math.abs(o.target - natRtp) / 0.06)) * (1 + Math.min(0.5, dev / 0.03)), L = Math.log(ratio);
  const z = x.map((v) => (v - mean) / sd);
  const wOf = (th) => z.map((v) => Math.exp(Math.max(-L / 2, Math.min(L / 2, th * v))));
  const avg = (th) => { const w = wOf(th); let sw = 0, sx = 0; for (let j = 0; j < w.length; j++) { sw += w[j]; sx += w[j] * x[j]; } return sx / sw; };
  let th; const BIG = 50;
  if (want >= avg(BIG)) th = BIG; else if (want <= avg(-BIG)) th = -BIG;
  else { let lo = -BIG, hi = BIG; for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (avg(mid) < want) lo = mid; else hi = mid; } th = (lo + hi) / 2; }
  const w = wOf(th), sw = w.reduce((a, b) => a + b, 0);
  let r = rnd() * sw;
  for (let j = 0; j < w.length; j++) { r -= w[j]; if (r <= 0) return { c: ok[j], why: 'tilt', want, th }; }
  return { c: ok[ok.length - 1], why: 'tilt', want, th };
}
export const rcTimes = (k) => { const C = MOD[k].CFG; return { slot: C.SLOT_SEC, bet: C.BET_SEC, run: C.RUN_SEC }; };
export const rcLocate = (k, ms) => MOD[k].locate(ms);
export const rcStartMs = (k, h, i) => h * 3600e3 + i * MOD[k].CFG.SLOT_SEC * 1000;
export const rcCloseMs = (k, h, i) => rcStartMs(k, h, i) + MOD[k].CFG.BET_SEC * 1000;
export const rcEndMs = (k, h, i) => rcCloseMs(k, h, i) + MOD[k].CFG.RUN_SEC * 1000;
// 已經停止下注、也決定好結果的場次的種子（最近 hours 個小時＋這個小時），給遊戲畫面播比賽、看賽果與走勢。呼叫前先讓這些場次都決定好
export function rcRevealed(k, ms, hours) {
  const out = {}, h1 = Math.floor(ms / 3600e3);
  for (let h = h1 - hours; h <= h1; h++) for (let i = 0; i < 12; i++) if (ms >= rcCloseMs(k, h, i)) { const s = rcKnown(k, h, i); if (s) out[h + ':' + i] = s; }
  return out;
}
export const rcBaseRtp = (k) => Math.round(MOD[k].CFG.RTP * 1000) / 10;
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
