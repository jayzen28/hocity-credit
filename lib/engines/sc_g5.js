// 由 dopeslot/g5/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const PRICE = 200, UNIT = 100;          // UNIT = 0.5 倍票價
const BRUSH = 12;                       // 刮刀半徑（設計座標）
const ERODE = .55;                      // 每刮一次去掉的漆量：刮兩次看得清楚、三次乾淨
const KNOWN_AT = .55;                   // 號碼與獎金區域有 55% 看得清楚（刮過一次、漆剩約一半以下）就算「開出」；全部開出即自動對獎
const SS = 2;                           // 刮漆畫布解析度倍數

/* 獎金結構（每 1,000 張的中獎張數，總獎金以 UNIT=100 計）— 中獎率 43.0%、RTP 80.0%、最高 100 倍
   20,000×1 10,000×1 5,000×1 4,000×2 3,000×3 2,000×5 1,500×6 1,000×7 800×9 600×12 500×15 400×18 300×29 200×121 100×200 */
const TABLE = [[200,1],[100,1],[50,1],[40,2],[30,3],[20,5],[15,6],[10,7],[8,9],[6,12],[5,15],[4,18],[3,29],[2,121],[1,200]];
const CELL_VALUES = [1,2,10,20,40,100,200];        // 卡面單格獎金：100、200、1,000、2,000、4,000、10,000、20,000（400 只能由組合出現）
const INGOT = 5;                        // 金元寶固定 500
const DECOY_W     = [18,24,16,12,9,6,4];
const MULTS = [[1,72],[2,18],[5,7],[10,3]];
const TIERS = [[10,'BIG WIN'],[20,'MEGA WIN'],[50,'SUPER WIN'],[100,'GRAND WIN']];
const PRIZE_CAP = {500:'FIVHUN',100:'ONEHUN',200:'TWOHUN',400:'FORHUN',1000:'ONETHO',2000:'TWOTHO',4000:'FORTHO',10000:'TENTHO',20000:'TWTTHO'};
const IMG = { caishen:'../g1/assets/caishen.webp', ingot:'../g1/assets/ingot.webp', chest:'../g1/assets/chest.webp', lantern:'../g1/assets/lantern.webp', hongbao:'../g1/assets/hongbao.webp' };

const S = {
  zh:{name:'財神金元寶',ticket:'票價',left:'剩餘',top:'最高獎',scratchAll:'全部刮開',next:'下一張',openAll:'全部開獎',paytable:'獎金表',
      cont:'繼續',noBal:'餘額不足',prompt:'請先購買彩券',skip:'點擊畫面快轉',close:'關閉',pick:'選號購買',book:'整本購買',buyTitle:'購買彩券',
      search:'輸入 7 碼本號',sold:n=>`已售 ${n}/100`,sel:n=>`已選 ${n} 張 · ${fmt(n*PRICE)}`,buy:'購買',buyBook:'購買整本',
      bookDesc:'系統配發一本全新未售出的彩券，共 100 張，序號 000–099。',bookPrice:`100 張 · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'查無此本號',taken:c=>`${c} 已被其他玩家買走`,gotBook:c=>`已配發本號 ${c}`,noSel:'請先選擇序號',
      rules:'刮開 YOUR NUMBERS，與任一 WINNING NUMBERS 相同即得該格獎金；刮出金元寶即得 500。對號獎金總和再乘以 BONUS 倍數。',
      ptStruct:'單張總獎金（每 1,000 張）',ptNote:'單張總獎金是整張卡所有中獎格相加後再乘 BONUS，例如 300 = 200 + 100。',ptCell:'單格獎金',ptMax:'單張最高獎金為票價的 100 倍（20,000）。'},
  en:{name:'GOLDEN INGOT',ticket:'TICKET',left:'LEFT',top:'TOP PRIZE',scratchAll:'SCRATCH ALL',next:'NEXT TICKET',openAll:'OPEN ALL',paytable:'PAYTABLE',
      cont:'CONTINUE',noBal:'Insufficient balance',prompt:'Buy a ticket to play',skip:'Tap to skip',close:'CLOSE',pick:'PICK TICKETS',book:'FULL BOOK',buyTitle:'BUY TICKETS',
      search:'Enter 7-digit book no.',sold:n=>`${n}/100 sold`,sel:n=>`${n} selected · ${fmt(n*PRICE)}`,buy:'BUY',buyBook:'BUY FULL BOOK',
      bookDesc:'You receive a brand-new, unsold book of 100 tickets, numbered 000–099.',bookPrice:`100 tickets · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'Book not found',taken:c=>`${c} was just bought by another player`,gotBook:c=>`Book ${c} issued`,noSel:'Select ticket numbers first',
      rules:'Match any YOUR NUMBER to a WINNING NUMBER to win the prize below it. A GOLD INGOT wins 500. The sum of matched prizes is multiplied by BONUS.',
      ptStruct:'Total prize per ticket (per 1,000 tickets)',ptNote:'A ticket total is the sum of all winning cells times BONUS, e.g. 300 = 200 + 100.',ptCell:'Cell prizes',ptMax:'Max win per ticket: 100× the ticket price (20,000).'}
};

/* ---------- RNG / outcome ---------- */
let rng = Math.random; const rnd = () => rng();
const ri  = n => Math.floor(rnd() * n);
const pickW = arr => { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { if ((r -= a[1]) < 0) return a[0]; } return arr[arr.length-1][0]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function drawTotal() { let r = ri(1000); for (const [t, n] of TABLE) { if ((r -= n) < 0) return t; } return 0; }
function decompose(S, k) {
  const memo = new Set();
  const go = (rem, c) => {
    if (c === 1) return CELL_VALUES.includes(rem) ? [rem] : null;
    const key = rem + '|' + c; if (memo.has(key)) return null;
    for (const v of shuffle(CELL_VALUES.filter(v => v <= rem - (c - 1)))) { const r = go(rem - v, c - 1); if (r) return [v, ...r]; }
    memo.add(key); return null;
  };
  return go(S, k);
}
const FEAS = {};                         // 每個總獎金可用的 BONUS 倍數（能拆成 1–3 格）
function generateTicket(serial) {
  const total = drawTotal();
  const wins = []; while (wins.length < 3) { const n = 1 + ri(40); if (!wins.includes(n)) wins.push(n); }
  // 一張卡的總獎金 = 對號格獎金相加 × BONUS；對號格最多 3 格（各用不同的中獎號碼，號碼不重複）
  // 金元寶：刮到即得 500，該張不會有其他中獎格，BONUS 固定 ×1；只出現在總獎金 500 的票（約一半）
  let mult = 1, parts = [], ingots = 0;
  if (total === INGOT && rnd() < .5) { ingots = 1; mult = 1; }
  else if (total > 0) {
    if (!FEAS[total]) FEAS[total] = MULTS.filter(([m]) => total % m === 0 && [1, 2, 3].some(k => decompose(total / m, k)));
    const opts = FEAS[total];
    for (let tries = 0; tries < 60 && !parts.length; tries++) {
      mult = pickW(opts);
      const k0 = pickW([[1,45],[2,35],[3,20]]);
      for (const k of [k0, 1, 2, 3]) { const d = decompose(total / mult, k); if (d) { parts = d; break; } }
    }
    if (!parts.length) { mult = 1; ingots = total === INGOT ? 1 : 0; }
  } else mult = pickW(MULTS);
  const wl = shuffle([...wins]);
  const cells = parts.map(v => ({ num: wl.pop(), ingot: false, prize: v, win: true }));
  for (let i = 0; i < ingots; i++) cells.push({ num: 0, ingot: true, prize: INGOT, win: true });
  const pool = []; for (let n = 1; n <= 40; n++) if (!wins.includes(n)) pool.push(n);
  shuffle(pool);
  const decoy = CELL_VALUES.map((v, i) => [v, DECOY_W[i]]);
  const hiDecoy = CELL_VALUES.map((v, i) => [v, i + 1]);              // 偏向大獎金的假獎
  // 差一點就中：未中獎格放 2–3 個跟中獎號碼只差 1、或十位個位對調的號碼（例：中獎 25 → 24、26、52）
  const near = shuffle([...new Set(wins.flatMap(w => [w - 1, w + 1, +String(w).padStart(2, '0').split('').reverse().join('')]))]
    .filter(n => n >= 1 && n <= 40 && !wins.includes(n)));
  const nearCells = near.slice(0, Math.min(near.length, 2 + ri(2), 15 - cells.length)).map(n => {
    pool.splice(pool.indexOf(n), 1); return { num: n, ingot: false, prize: pickW(rnd() < .5 ? hiDecoy : decoy), win: false };
  });
  while (cells.length + nearCells.length < 15) cells.push({ num: pool.pop(), ingot: false, prize: pickW(decoy), win: false });
  // 大家從左上角刮起：左上角高機率放一個「差一點」的號碼
  const lead = nearCells.length && rnd() < .85 ? nearCells.shift() : null;
  const out = shuffle([...cells, ...nearCells]);
  if (lead) out.unshift(lead);
  return { wins, mult, cells: out, total, serial, known: {}, hit: {}, done: false };
}


function setRng(r) { rng = r; }
export { PRICE, UNIT, generateTicket, setRng };
