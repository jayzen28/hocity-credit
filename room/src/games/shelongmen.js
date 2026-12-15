// 射龍門（多人底池）：規則照 Jay 12/15 定案的文件「射龍門 投注方式、賠率與機率 → 定案玩法」。
//   開局每人放一份底注進底池 → 照座位輪流，每人發兩張門柱，自己決定射或不射。
//   射：押「底注～整個底池」之間任意金額（不夠就押到底池為止）。
//     門柱不同點、中間有空格：第三張落在中間＝射中，從底池拿走押注（抽 5%）；跟門柱同點＝撞柱，押注 2 倍進底池；其他＝射出，押注進底池。
//     門柱相鄰（例 5、6）：自動過。
//     門柱同點：改猜大或小，猜中從底池拿走押注（抽 5%）；第三張又同點（三條）＝押注 3 倍進底池；猜錯押注進底池。一對 A 只能猜大、一對 K 只能猜小。
//   底池被射光就結束這一局，大家重放底注開下一局。繞 5 圈還沒射光，剩下的底池平均退回這一局的每個人。
//   押注上限另外受「自己的籌碼 ÷ 2」（同點 ÷ 3）限制，撞柱一定付得出來。
// 牌：0..51，點數 = c % 13 + 1（A＝1 最小，K＝13 最大），花色 = floor(c / 13)。每次射門都用一副新洗的 52 張。
// 金額一律用「分」（整數）算，避免小數誤差。
export const SL = {
  id: 'sl',
  name: '射龍門',
  turnBased: true,
  maxSeats: 8,
  minPlayers: 2,
  betMs: 4000, // 下一局倒數
  showMs: 5000, // 一局結束後停留
  turnMs: 15000, // 輪到真人可以想多久，超過就當不射
  aiMs: 1600, // 系統玩家想一下再決定（看起來自然；不影響結果）
  squeezeMs: 8000, // 押了之後咪牌（射門的人自己掀第三張，同桌同步看），時間到自動翻（Jay 12/15）
  aiSqueezeMs: 1700, // 系統玩家掀牌很快
  revealMs: 2200, // 翻開後停留
  passMs: 1300, // 不射／相鄰自動過停留
  maxLaps: 5,
  rakePct: 5, // 射中贏的錢抽 5%（Jay 12/15）
};

export const rankOf = (c) => (c % 13) + 1;

export function shuffled(rnd) {
  const deck = [...Array(52).keys()];
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return deck;
}

// 門柱種類：gap（可以射）、adj（相鄰，自動過）、pair（同點，猜大小）
export function postKind(a, b) {
  const x = rankOf(a), y = rankOf(b);
  if (x === y) return 'pair';
  if (Math.abs(x - y) === 1) return 'adj';
  return 'gap';
}
// 同點時可以猜哪邊
export function pairSides(a) { const r = rankOf(a); return [...(r < 13 ? ['hi'] : []), ...(r > 1 ? ['lo'] : [])]; }

// 押注倍數（撞柱要賠幾倍）
export const lossMult = (kind) => (kind === 'pair' ? 3 : 2);

// 這一手可以押的範圍（分）。min > max 代表押不起，只能不射。
export function betRange(potC, anteC, chipsC, kind) {
  const max = Math.min(potC, Math.floor(chipsC / lossMult(kind)));
  const min = Math.min(anteC, potC);
  return { min, max };
}

// 開第三張。回傳 res：win / out（射出、猜錯）/ post（撞柱）/ triple（三條），mult：輸幾倍（贏是 1）
export function judge(posts, third, side) {
  const a = rankOf(posts[0]), b = rankOf(posts[1]), c = rankOf(third);
  if (a === b) {
    if (c === a) return { res: 'triple', mult: 3 };
    const win = side === 'hi' ? c > a : c < a;
    return { res: win ? 'win' : 'out', mult: 1 };
  }
  const lo = Math.min(a, b), hi = Math.max(a, b);
  if (c === lo || c === hi) return { res: 'post', mult: 2 };
  return { res: c > lo && c < hi ? 'win' : 'out', mult: 1 };
}

// 系統玩家的打法（文件定案）：只看門柱（跟真人看到的一樣），算期望值；射了划算（扣掉抽水、撞柱賠 2 倍／三條賠 3 倍後還是賺）就押整個底池（受籌碼上限），不划算就不射。
// 剩下 50 張：門柱不同點，中間有 g 種點數 → 射中 4g/50、撞柱 6/50；同點猜 k 種點數那邊 → 猜中 4k/50、三條 2/50。
export function aiDecide(posts, potC, anteC, chipsC, rakePct) {
  const kind = postKind(posts[0], posts[1]);
  if (kind === 'adj') return { pass: true };
  const keep = 1 - rakePct / 100;
  let side = null, pWin, pBad, badMult;
  if (kind === 'gap') {
    const a = rankOf(posts[0]), b = rankOf(posts[1]);
    pWin = (4 * (Math.abs(a - b) - 1)) / 50; pBad = 6 / 50; badMult = 2;
  } else {
    const r = rankOf(posts[0]), hiK = 13 - r, loK = r - 1;
    side = hiK >= loK ? 'hi' : 'lo';
    pWin = (4 * Math.max(hiK, loK)) / 50; pBad = 2 / 50; badMult = 3;
  }
  const ev = pWin * keep - pBad * badMult - (1 - pWin - pBad);
  const { min, max } = betRange(potC, anteC, chipsC, kind);
  if (!(ev > 0) || max < min || max <= 0) return { pass: true };
  return { pass: false, amt: max, side };
}

