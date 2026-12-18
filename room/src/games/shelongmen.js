// 射龍門（多人底池）：規則照 Jay 12/15 定案的文件「射龍門 投注方式、賠率與機率 → 定案玩法」。
//   開局每人放一份底注進底池 → 照座位輪流，每人發兩張門柱，自己決定射或不射。
//   射：押「底注～整個底池」之間任意金額（不夠就押到底池為止）。
//     門柱不同點、中間有空格：第三張落在中間＝射中，從底池拿走押注（抽 5%）；跟門柱同點＝撞柱，押注 2 倍進底池；其他＝射出，押注進底池。
//     門柱相鄰（例 5、6）：自動過。
//     門柱同點：改猜大或小，猜中從底池拿走押注（抽 5%）；第三張又同點（三條）＝押注 3 倍進底池；猜錯押注進底池。一對 A 只能猜大、一對 K 只能猜小。
//   底池被射光就結束這一局，大家重放底注開下一局（Jay 12/15：不限圈數，一直輪到清池；50 圈保險才平均退回）。
//   押注上限另外受「自己的籌碼 ÷ 2」（同點 ÷ 3）限制，撞柱一定付得出來。
// 牌：0..51，點數 = c % 13 + 1（A＝1 最小，K＝13 最大），花色 = floor(c / 13)。每次射門都用一副新洗的 52 張。
// 金額一律用「分」（整數）算，避免小數誤差。
export const SL = {
  id: 'sl',
  name: '射龍門',
  turnBased: true,
  maxSeats: 5, // Jay 12/15：一桌最多 5 人
  minPlayers: 2,
  allIn: true, // Jay 12/16：不限帶入，坐下時額度整筆上桌、不夠射自動從額度補，離桌全部退回
  // 節奏（Jay 12/15 嫌太快看不清楚，全部放慢）
  betMs: 5000, // 下一局倒數
  showMs: 6500, // 一局結束後停留
  dealMs: 2600, // 發門柱＋翻開的動畫時間：這段時間不算思考時間，也不會先開第三張（Jay 12/15 開牌順序）
  sideMs: 4000, // 每一手發門柱前：下旁注的時間（發牌前看不到牌）
  turnMs: 15000, // 輪到真人可以想多久，超過就當不射
  aiMs: 3000, // 系統玩家想一下再決定（看起來自然；不影響結果）
  squeezeMs: 8000, // 押了之後咪牌（射門的人自己掀第三張，同桌同步看），時間到自動翻（Jay 12/15）
  aiSqueezeMs: 3600, // 系統玩家咪牌（從左下角慢慢掀）
  revealMs: 3800, // 翻開後停留（看清楚結果、旁注派彩）
  passMs: 3000, // 不射／相鄰自動過：照樣翻開第三張（旁注要用），停留
  sideMax: 10, // 每種旁注每手最多押幾份底注
  tables: 8, // Jay 12/16：每個底注一個入口，進去有 8 桌可選（看得到每桌底池），坐滿可以排隊
  idleKick: 5, // Jay 12/16：輪到沒操作＝不射，連續 5 次沒操作請下桌
  lateCaps: [0.25, 0.5, 0.75], // Jay 12/16：中途上桌的人自己第 1／2／3 次輪到最多押底池的 1/4、1/2、3/4，第 4 次起不限；底池清空重開後取消
  checkLaps: 10, // 一個底池繞很久時，每 10 圈先寫一次注單（報表不會等太久），底池照常繼續
  maxLaps: 50, // Jay 12/15：無限圈直到底池清空；50 圈只是防止整桌卡死的保險（實際上幾乎不會到）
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
//   capC＝這一桌的射門上限（限紅，分）；0／沒給＝不限（最多押整個底池）。
export function betRange(potC, anteC, chipsC, kind, capC = 0) {
  const max = Math.min(potC, Math.floor(chipsC / lossMult(kind)), capC > 0 ? capC : Infinity);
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
export function aiDecide(posts, potC, anteC, chipsC, rakePct, capC = 0) {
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
  const { min, max } = betRange(potC, anteC, chipsC, kind, capC);
  if (!(ev > 0) || max < min || max <= 0) return { pass: true };
  return { pass: false, amt: max, side };
}


// ===== 旁注（平台坐莊；每一手發門柱前下注，看不到牌）=====
// Jay 12/15 定這三種（賠率 Jay 定，整副 52 張列舉算的玩家 RTP 寫在後面）：
//   pair 門柱對子：兩張門柱同點 1 賠 11（70.6%）
//   hand 三張牌型（門柱＋第三張，只賠最大的）：同花順 40／三條 30／順子 5（Q-K-A、A-2-3 都算）／同花 4（60.5%）
//   big／small 柱和大小：兩張門柱點數加起來（A=1…K=13）15～26 大、2～13 小、14 通殺，1 賠 1（92.3%）
// 不管射門的人射不射，第三張都會翻開，牌型用三張牌結算。
export const SIDES = [
  { id: 'pair', name: '門柱對子', pay: 11 },
  { id: 'hand', name: '牌型', pays: { sf: 40, t3: 30, st: 5, fl: 4 } },
  { id: 'big', name: '柱和大', pay: 1 },
  { id: 'small', name: '柱和小', pay: 1 },
];
export const HAND_NAME = { sf: '同花順', t3: '三條', st: '順子', fl: '同花' };
export function handType(cards) {
  const r = cards.map(rankOf).sort((a, b) => a - b), su = cards.map((c) => Math.floor(c / 13));
  const fl = su[0] === su[1] && su[1] === su[2], uniq = new Set(r).size;
  const st = (uniq === 3 && r[2] - r[0] === 2) || (r[0] === 1 && r[1] === 12 && r[2] === 13);
  if (fl && st) return 'sf';
  if (uniq === 1) return 't3';
  if (st) return 'st';
  if (fl) return 'fl';
  return null;
}
// 這一種旁注贏了賠幾倍（不含本金）；輸回 0。回傳 { m, tag }
export function sideWin(id, posts, third) {
  const a = rankOf(posts[0]), b = rankOf(posts[1]), sum = a + b;
  if (id === 'pair') return { m: a === b ? 11 : 0 };
  if (id === 'big') return { m: sum >= 15 ? 1 : 0 };
  if (id === 'small') return { m: sum <= 13 ? 1 : 0 };
  if (id === 'hand') { const t = handType([posts[0], posts[1], third]); return { m: t ? SIDES[1].pays[t] : 0, tag: t }; }
  return { m: 0 };
}
// 只看門柱就能定的旁注（門柱一翻開就結算）
export const POST_ONLY = ['pair', 'big', 'small'];
// 結算一個人這一手的旁注。bets：{ id: 分 }。only：只算這幾種。回傳 { stake, pay（含本金，分）, items:[{id,amt,pay,tag}] }
export function settleSide(bets, posts, third, only) {
  let stake = 0, pay = 0; const items = [];
  for (const [id, amt] of Object.entries(bets || {})) {
    if (!(amt > 0) || (only && !only.includes(id))) continue;
    const w = sideWin(id, posts, third), p = w.m > 0 ? amt + Math.floor(amt * w.m) : 0;
    stake += amt; pay += p; items.push({ id, amt, pay: p, tag: w.tag || null });
  }
  return { stake, pay, items };
}

// 這個人這一手還射不射得起（以最寬鬆的「有空格」來算：最少押一份底注，撞柱賠 2 倍）
export function canAfford(potC, anteC, chipsC) { return potC > 0 && Math.floor(chipsC / 2) >= Math.min(anteC, potC); }

// 沒人射得起（或繞到保險圈數）時退底池：照每個人「淨放進去」（放進底池的－從底池拿走的）的比例退，放得多退得多（Jay 12/16 同意）。
//   nets：[[id, 淨放進的分]]（負的當 0）；全部是 0 就平均。除不盡的零頭給淨放進最多的人。回傳 {id: 退多少分}
export function splitRefund(potC, nets) {
  const w = nets.map(([id, n]) => [id, Math.max(0, n)]), tot = w.reduce((a, [, n]) => a + n, 0), out = {};
  if (!w.length) return out;
  if (tot <= 0) { const each = Math.floor(potC / w.length); w.forEach(([id]) => (out[id] = each)); out[w[0][0]] += potC - each * w.length; return out; }
  let given = 0; for (const [id, n] of w) { out[id] = Math.floor(potC * n / tot); given += out[id]; }
  const top = w.reduce((a, b) => (b[1] > a[1] ? b : a))[0]; out[top] += potC - given;
  return out;
}
