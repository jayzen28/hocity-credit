// 夢幻娃娃機：伺服器這邊的開獎。常數（娃娃倍數、關卡、隱藏版、保夾模式）跟遊戲畫面同一份（lib/engines/cl_claw.js）。
// 回收結構跟官網一樣：下爪直接夾中只發 BASE（手動 75%、自動 72%），目標值與 BASE 的差額進這位玩家自己的獎池；
// 隱藏版加倍、保夾模式裡夾到的、安慰獎都從獎池付，池不夠付就不出。獎池、連續沒中幾次、關卡進度都在伺服器，每個押注各一份。
import { make } from './engines/cl_claw.js';

export const CL = make();
const { BASE, HIDDEN, HID_K, HID_PMAX, MISS_LO, MISS_HI, CAP_BUY, CAP_FREE, BUY_ROWS, KINDS, STAGES, accOf, BUY_COST, BUY_C, BUY_PMAX } = CL;
export const CL_BASE_RTP = Math.round(CL.TARGET * 1000) / 10;
export const CL_KIND = Object.fromEntries(KINDS.map((k) => [k.id, k]));
const r2 = (x) => Math.round(x * 100) / 100;
const STAGE_KINDS = STAGES.map((s) => new Set(s.rows.join(' ').split(' ').filter(Boolean)));
const BUY_KINDS = new Set(BUY_ROWS.flatMap((r) => r[1]));
export const clState0 = () => ({ pool: 0, stage: 0, pts: 0, miss: 0, missN: 0 });
// 台面上有沒有這種娃娃（一般：這一關的娃娃；保夾：保夾會出的娃娃）
export const clKindOk = (id, stage, buy) => !!CL_KIND[id] && (buy ? BUY_KINDS.has(id) : STAGE_KINDS[stage].has(id));
const loseType = (k, rnd) => (rnd() < Math.min(0.9, 0.4 + 0.06 * KINDS.indexOf(k)) ? 'slip' : 'near');
// 隱藏版：池越滿越常出；只在池付得起加倍的差額、而且加倍後不超過 room（單局派彩上限剩下的空間）時才出
function hidden(st, prize, room, rnd) {
  const ok = HIDDEN.filter(([k]) => (k - 1) * prize <= st.pool + 1e-9 && k * prize <= room + 1e-9);
  if (!ok.length) return 1;
  if (rnd() >= Math.min(HID_PMAX, st.pool / (HID_K * prize))) return 1;
  let r = rnd() * ok.reduce((a, b) => a + b[1], 0);
  for (const [k, w] of ok) { if ((r -= w) < 0) return k; }
  return ok[0][0];
}

// 一般下爪（已投幣）。st 會被改。回 { out, hk, pay, free }；free＝這一爪之後要進免費保夾（'miss' 連續沒中、'clear' 六關全過）
// target＝目標返還率（0.94 或後台設的）；cap＝單局派彩上限
export function clGrab(st, { bet, kind, dist, auto, target, cap, rnd }) {
  const k = CL_KIND[kind], acc = k ? accOf(dist) : 0, mode = auto ? 'a' : 'm';
  st.pool = r2(st.pool + bet * Math.max(0, target - BASE[mode]));
  let out = acc <= 0 ? 'empty' : rnd() < (Math.min(BASE[mode], target) / k.m) * acc ? 'win' : loseType(k, rnd);
  if (out === 'win' && k.m * bet > cap + 1e-9) out = loseType(k, rnd); // 超過單局派彩上限的獎不會出現
  let pay = 0, hk = 1, free = null;
  if (out === 'win') {
    st.miss = 0; st.missN = 0;
    pay = k.m * bet; hk = hidden(st, pay, cap, rnd);
    if (hk > 1) { st.pool = r2(st.pool - (hk - 1) * pay); pay *= hk; }
    pay = r2(pay); st.pts += Math.round(pay / bet);
    if (st.pts >= STAGES[st.stage].goal) { st.pts = 0; if (st.stage === STAGES.length - 1) { st.stage = 0; free = 'clear'; } else st.stage++; }
  } else {
    st.missN = st.missN || MISS_LO + Math.floor(rnd() * (MISS_HI - MISS_LO + 1));
    if (++st.miss >= st.missN) { free = 'miss'; st.miss = 0; st.missN = 0; }
  }
  return { out, hk, pay, free, acc: r2(acc) };
}

// 開一場保夾。付費：花費的 target 比例進獎池；這一場最多能發的＝池裡有的，而且不超過 300 倍押注（免費 60 倍）
export function clBuyOpen(st, { bet, free, target }) {
  if (!free) st.pool = r2(st.pool + target * BUY_COST * bet);
  return { cap: r2(Math.min(st.pool, (free ? CAP_FREE : CAP_BUY) * bet)) };
}
// 保夾模式裡的一爪：不另扣押注，夾到的從獎池付；rd＝這一場 { bet, cap, pay, got }；room＝單局派彩上限還剩多少
export function clBuyGrab(st, rd, { kind, dist, room, rnd }) {
  const k = CL_KIND[kind], acc = k ? accOf(dist) : 0, B = rd.bet;
  let out = acc <= 0 ? 'empty' : rnd() < Math.min(BUY_PMAX, BUY_C / k.m) * acc ? 'win' : loseType(k, rnd);
  if (out === 'win' && (k.m * B > Math.min(st.pool, rd.cap - rd.pay) + 1e-9 || k.m * B > room + 1e-9)) out = loseType(k, rnd);
  let pay = 0, hk = 1;
  if (out === 'win') {
    pay = k.m * B; st.pool = r2(st.pool - pay);
    hk = hidden(st, pay, room, rnd);
    if (hk > 1) { st.pool = r2(st.pool - (hk - 1) * pay); pay *= hk; }
    pay = r2(pay); rd.got.push([kind, hk, pay]); rd.pay = r2(rd.pay + pay);
  }
  return { out, hk, pay, acc: r2(acc) };
}
// 保夾結束：一隻都沒夾到就送安慰獎（池付得起的最大一隻，至少小兔）。room＝單局派彩上限還剩多少。付費保夾結束回第 1 關；免費的回原本那一關
export function clBuyEnd(st, rd, room = Infinity) {
  let total = rd.pay, gift = null;
  if (!rd.got.length) {
    const cm = [8, 5, 3, 2].find((c) => c * rd.bet <= st.pool + 1e-9 && c * rd.bet <= room + 1e-9) || 2, k = KINDS.find((x) => x.m === cm);
    if (k.m * rd.bet <= room + 1e-9) { total = r2(k.m * rd.bet); st.pool = r2(Math.max(0, st.pool - total)); gift = k.id; } // 連最小的也超過單局派彩上限就不送
  }
  if (!rd.free) { st.stage = 0; st.pts = 0; }
  st.miss = 0; st.missN = 0;
  return { total, gift };
}
export const clBuyCost = (bet) => r2(BUY_COST * bet);
