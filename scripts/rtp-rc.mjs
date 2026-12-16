// 賽馬、賽艇、賽車「依本月 RTP 挑賽果」模擬：照真的流程（候選賽果→算派彩→rcChoose）跑一整個月（31 天 × 288 場），看月 RTP 有沒有收斂到目標。
// 用法：node scripts/rtp-rc.mjs <horse|boat|car> <目標%> [天數=31] [模式=normal|exploit]
//   exploit＝多一個「反向操作」玩家：每場大押最熱門的那一個（想把它壓掉），再小押其他幾個，看他是賺是賠。
import { RC_MOD, rcPlan, rcParse, rcPayouts, rcChoose, rcSetSeed, rcCandCount, rcRhythm, rcCandSeed, rcWins, rcBaseRtp } from '../lib/rc-engines.js';
const [k = 'horse', tgt = '0', daysArg = '31', mode = 'normal'] = process.argv.slice(2);
const E = RC_MOD[k], target = (Number(tgt) || rcBaseRtp(k)) / 100, DAYS = Number(daysArg) || 31, secret = 'sim-' + k + '-' + tgt + '-' + mode;
let s0 = 12345 + Math.round(target * 1000) + (mode === 'exploit' ? 7 : 0);
const rnd = () => { s0 = (s0 * 1103515245 + 12345) % 2147483648; return s0 / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chips = k === 'car' ? [10, 50, 100, 500] : [50, 100, 500, 1000];
function randBet(race, fav) {
  if (k === 'car') {
    const t = pick(['N', 'N', 'S', 'S', 'D', 'G', 'GS']);
    const sel = t === 'N' ? [Math.floor(rnd() * 10), 1 + Math.floor(rnd() * 10)] : t === 'S' ? [Math.floor(rnd() * 10), pick(['B', 'S', 'O', 'E'])] : t === 'D' ? [Math.floor(rnd() * 5), pick(['D', 'T'])] : t === 'G' ? [3 + Math.floor(rnd() * 17)] : [pick(['B', 'S', 'O', 'E'])];
    return rcParse(k, race, t, sel);
  }
  const n = race.entrants.length, bt = pick(E.BET_TYPES), p = E.probabilities(race).W;
  const one = () => { if (!fav) return Math.floor(rnd() * n); let r = rnd(), j = 0; for (; j < n - 1; j++) { r -= p[j]; if (r <= 0) break; } return j; };
  const sel = []; while (sel.length < bt.pick) { const x = one(); if (!sel.includes(x)) sel.push(x); }
  return rcParse(k, race, bt.key, sel);
}
const H0 = 500000; // 從某個小時開始
let mStake = 0, mPay = 0, mRaces = 0, mNat = 0, natPay = 0, houseWin = 0, betRaces = 0, why = {}, ex = { st: 0, pay: 0 };
const daily = [];
for (let d = 0; d < DAYS; d++) {
  const traffic = 0.5 + rnd() * 1.5; // 每天人潮不一樣
  for (let hh = 0; hh < 24; hh++) {
    const h = H0 + d * 24 + hh, rhythm = rcRhythm(await rcCandSeed(k, secret, h, -1, 'rhythm'));
    for (let i = 0; i < 12; i++) {
      const race = rcPlan(k, h).races[i], tickets = [];
      const players = Math.floor(rnd() * 14 * traffic);
      for (let pl = 0; pl < players; pl++) {
        const whale = rnd() < 0.03, nb = 1 + Math.floor(rnd() * 4), fav = rnd() < 0.6;
        for (let b = 0; b < nb; b++) { const P = randBet(race, fav); tickets.push({ ty: P.type, sel: P.sel, od: P.odds, st: whale ? 1000 * (1 + Math.floor(rnd() * 5)) : pick(chips), v: 1 }); }
      }
      let exT = [];
      if (mode === 'exploit') { // 反向操作：大押最熱門的獨贏（或賽車冠軍號碼），再小押其他
        if (k === 'car') { exT.push({ ...rcParse(k, race, 'N', [0, 1]), big: 1 }); for (let c = 2; c <= 5; c++) exT.push(rcParse(k, race, 'N', [0, c])); }
        else { const p = E.probabilities(race).W, f = p.indexOf(Math.max(...p)); exT.push({ ...rcParse(k, race, 'W', [f]), big: 1 }); for (let j = 0; j < race.entrants.length && exT.length < 4; j++) if (j !== f) exT.push(rcParse(k, race, 'W', [j])); }
        exT = exT.map((P) => ({ ty: P.type, sel: P.sel, od: P.odds, st: P.big ? 5000 : 200, v: 1 }));
        tickets.push(...exT);
      }
      const stake = tickets.reduce((a, t) => a + t.st, 0);
      if (!stake) { rcSetSeed(k, h, i, await rcCandSeed(k, secret, h, i, 0)); continue; }
      const n = rcCandCount(rnd), { seeds, pays } = await rcPayouts(k, secret, h, i, tickets, n);
      const ch = rcChoose(pays, stake, { target, mStake, mPay, mRaces, mNat, rnd, rhythm });
      why[ch.why] = (why[ch.why] || 0) + 1;
      rcSetSeed(k, h, i, seeds[ch.c]);
      const pay = pays[ch.c];
      if (exT.length) { const R = rcPlan(k, h).races[i]; for (const t of exT) { ex.st += t.st; if (rcWins(k, R, t.ty, t.sel)) ex.pay += t.st * t.od; } }
      mStake += stake; mPay += pay; mNat += pays.reduce((a, b) => a + b, 0) / pays.length; mRaces++; natPay += pays[0]; betRaces++; if (pay < stake) houseWin++;
    }
  }
  daily.push({ d: d + 1, rtp: mPay / mStake });
}
const f = (x) => (x * 100).toFixed(2) + '%';
console.log(JSON.stringify({ game: k, target: f(target), mode, days: DAYS, races: betRaces, stake: Math.round(mStake), month_rtp: f(mPay / mStake), natural_rtp_same_bets: f(natPay / mStake),
  house_won_races: f(houseWin / betRaces), why, by_day: daily.filter((x) => [1, 2, 3, 5, 7, 10, 15, 20, 25, 31].includes(x.d)).map((x) => `${x.d}日 ${f(x.rtp)}`).join(' / '),
  ...(mode === 'exploit' ? { exploit_player_rtp: f(ex.pay / ex.st) } : {}) }));
