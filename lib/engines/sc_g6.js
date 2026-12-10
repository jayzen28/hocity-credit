// 由 dopeslot/g6/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const IMG = new Proxy({}, { get: () => '' }); // 圖檔在伺服器用不到
const PRICE = 100, UNIT = 50;           // UNIT = 0.5 倍票價
const BRUSH = 12;                       // 刮刀半徑（設計座標）
const ERODE = .55;                      // 每刮一次去掉的漆量：刮兩次看得清楚、三次乾淨
const KNOWN_AT = .55;                   // 金額區域有 55% 看得清楚（刮過一次、漆剩約一半以下）就算「開出」；九格全部開出即自動對獎
const SS = 2;                           // 刮漆畫布解析度倍數

/* 獎金結構（每 1,000 張的中獎張數，單位 UNIT=50）— 中獎率 43.0%、RTP 80.0%、最高 100 倍
   10,000×1 5,000×1 2,000×3 1,000×6 500×12 300×25 200×88 100×144 50×150 */
const TABLE = [[200,1],[100,1],[40,3],[20,6],[10,12],[6,25],[4,88],[2,144],[1,150]];
const AMTS = [1,2,4,6,10,20,40,100,200];          // 卡面金額：50、100、200、300、500、1,000、2,000、5,000、10,000
const DECOY_W = [14,14,13,12,11,10,9,8,7];
const BELL = 6;                          // 金鈴鐺：獨中 300
const BELL_SHARE = .4;                   // 300 獎的票約 40% 以金鈴鐺開出
const TIERS = [[10,'BIG WIN'],[20,'MEGA WIN'],[50,'SUPER WIN'],[100,'GRAND WIN']];
const PRIZE_CAP = {50:'FIFTY',100:'ONEHUN',200:'TWOHUN',300:'THRHUN',500:'FIVHUN',1000:'ONETHO',2000:'TWOTHO',5000:'FIVTHO',10000:'TENTHO'};

const S = {
  zh:{name:'招財貓',ticket:'票價',left:'剩餘',top:'最高獎',scratchAll:'全部刮開',next:'下一張',openAll:'全部開獎',paytable:'獎金表',
      cont:'繼續',noBal:'餘額不足',prompt:'請先購買彩券',skip:'點擊畫面快轉',close:'關閉',pick:'選號購買',book:'整本購買',buyTitle:'購買彩券',
      search:'輸入 7 碼本號',sold:n=>`已售 ${n}/100`,sel:n=>`已選 ${n} 張 · ${fmt(n*PRICE)}`,buy:'購買',buyBook:'購買整本',
      bookDesc:'系統配發一本全新未售出的彩券，共 100 張，序號 000–099。',bookPrice:`100 張 · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'查無此本號',taken:c=>`${c} 已被其他玩家買走`,gotBook:c=>`已配發本號 ${c}`,noSel:'請先選擇序號',
      rules:'刮開九格，出現 3 個相同金額即得該金額；刮出金鈴鐺即得 300。每張最多中一個獎項。',
      ptStruct:'單張獎金（每 1,000 張）',ptNote:'每張彩券最多中一個獎項；金鈴鐺固定 300。',ptMax:'單張最高獎金為票價的 100 倍（10,000）。'},
  en:{name:'LUCKY CAT',ticket:'TICKET',left:'LEFT',top:'TOP PRIZE',scratchAll:'SCRATCH ALL',next:'NEXT TICKET',openAll:'OPEN ALL',paytable:'PAYTABLE',
      cont:'CONTINUE',noBal:'Insufficient balance',prompt:'Buy a ticket to play',skip:'Tap to skip',close:'CLOSE',pick:'PICK TICKETS',book:'FULL BOOK',buyTitle:'BUY TICKETS',
      search:'Enter 7-digit book no.',sold:n=>`${n}/100 sold`,sel:n=>`${n} selected · ${fmt(n*PRICE)}`,buy:'BUY',buyBook:'BUY FULL BOOK',
      bookDesc:'You receive a brand-new, unsold book of 100 tickets, numbered 000–099.',bookPrice:`100 tickets · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'Book not found',taken:c=>`${c} was just bought by another player`,gotBook:c=>`Book ${c} issued`,noSel:'Select ticket numbers first',
      rules:'Reveal all 9 prizes. Find 3 identical amounts to win that amount. A GOLD BELL wins 300. One prize per ticket.',
      ptStruct:'Prize per ticket (per 1,000 tickets)',ptNote:'Each ticket wins at most one prize. The GOLD BELL always pays 300.',ptMax:'Max win per ticket: 100× the ticket price (10,000).'}
};

/* ---------- RNG / outcome ---------- */
let rng = Math.random; const rnd = () => rng();
const ri  = n => Math.floor(rnd() * n);
const pickW = arr => { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { if ((r -= a[1]) < 0) return a[0]; } return arr[arr.length-1][0]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function drawTotal() { let r = ri(1000); for (const [t, n] of TABLE) { if ((r -= n) < 0) return t; } return 0; }
// 三個相同型：中獎票恰有一個金額出現 3 次（即中獎金額），其他金額最多 2 次；未中獎票沒有任何金額出現 3 次。
// 金鈴鐺：該張只中金鈴鐺（固定 300），不會有 3 個相同；每張最多 1 個鈴鐺。
/* 大家從左上角刮起：讓左上角與相鄰格（右、下、右下）高機率出現相同金額，偏向大金額 */
function leadPair(arr, keyOf, weightOf, nbr, prob) {
  if (rnd() >= prob) return arr;
  const g = {}; arr.forEach((c, i) => { const k = keyOf(c); if (k != null) (g[k] = g[k] || []).push(i); });
  const cand = Object.entries(g).filter(([, ix]) => ix.length >= 2);
  if (!cand.length) return arr;
  const [k, ix] = pickW(cand.map(c => [c, weightOf(c[0])]));
  const swap = (a, b) => { [arr[a], arr[b]] = [arr[b], arr[a]]; };
  let [p, q] = shuffle([...ix]).slice(0, 2);
  swap(0, p); if (q === 0) q = p;
  swap(nbr[ri(nbr.length)], q);
  return arr;
}
function generateTicket(serial) {
  const total = drawTotal();
  const bell = total === BELL && rnd() < BELL_SHARE;
  const cnt = {}; AMTS.forEach(a => cnt[a] = 0);
  const cells = [];
  if (bell) cells.push({ bell: true, amt: 0, win: true });
  else if (total > 0) { for (let i = 0; i < 3; i++) cells.push({ bell: false, amt: total, win: true }); cnt[total] = 3; }
  while (cells.length < 9) {
    const opts = AMTS.map((a, i) => [a, DECOY_W[i]]).filter(([a]) => cnt[a] < 2);
    const a = pickW(opts); cnt[a]++;
    cells.push({ bell: false, amt: a, win: false });
  }
  shuffle(cells);
  // 沒有任何一對時，把一格未中獎的金額改成另一格未中獎的金額，做出一對（不影響中獎結果）
  const lose = cells.filter(c => !c.win && !c.bell);
  if (!lose.some(c => cnt[c.amt] >= 2) && lose.length >= 2) {
    const src = pickW(lose.map(c => [c, AMTS.indexOf(c.amt) + 1])), dst = lose.find(c => c !== src);
    cnt[dst.amt]--; dst.amt = src.amt; cnt[src.amt]++;
  }
  leadPair(cells, c => c.bell ? null : c.amt, a => Math.pow(AMTS.indexOf(+a) + 1, 1.2), [1, 3, 4], .82);
  return { cells, total, serial, mult: 1, known: {}, hit: {}, done: false };
}


function setRng(r) { rng = r; }
export { PRICE, UNIT, generateTicket, setRng };
