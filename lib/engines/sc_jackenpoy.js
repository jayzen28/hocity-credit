// 由 dopeslot/jackenpoy/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const IMG = new Proxy({}, { get: () => '' }); // 圖檔在伺服器用不到
const PRICE = 100, UNIT = 100;          // UNIT = 1 倍票價
const ROWS = 5, POTS = 6;
const BRUSH = 12;                       // 刮刀半徑（設計座標）
const ERODE = .55;                      // 每刮一次去掉的漆量
const KNOWN_AT = .55;                   // 區域有 55% 看得清楚就算「開出」；全部開出即自動對獎
const SS = 2;                           // 刮漆畫布解析度倍數

/* 獎金結構（每 1,000 張的中獎張數，單張總獎金以 UNIT=100 計）— 中獎率 43.0%、RTP 80.0%、最高 100 倍
   10,000×1 5,000×1 2,000×3 1,000×6 500×12 300×25 200×88 100×144 50×150 */
const TABLE = [[100,1],[50,1],[20,3],[10,6],[5,12],[3,25],[2,88],[1,144],[.5,150]];
const CELL_VALUES = [.5,1,2,3,5,10,20,50,100];   // 每排／每個陶罐印的獎金：50、100、200、300、500、1,000、2,000、5,000、10,000
const DECOY_W     = [20,22,18,14,10,7,4,3,2];
const POT_P = .3;                        // 可以用陶罐拆出總獎金時，使用陶罐的機率
const TIERS = [[10,'BIG WIN'],[20,'MEGA WIN'],[50,'SUPER WIN'],[100,'GRAND WIN']];
const PRIZE_CAP = {50:'FIFTY',100:'ONEHUN',200:'TWOHUN',300:'THRHUN',500:'FIVHUN',1000:'ONETHO',2000:'TWOTHO',5000:'FIVTHO',10000:'TENTHO'};
const HANDS = ['rock', 'paper', 'scissors'];
const HCAP = { rock: 'BATO', paper: 'PAPEL', scissors: 'GUNTING' };
const beats = (a, b) => (a - b + 3) % 3 === 1;        // 0 石頭 1 布 2 剪刀：布>石頭、剪刀>布、石頭>剪刀
/* 美術：預設為程式繪製的 SVG；之後把 Gemini 產生的 webp 放進 art/<key>.webp，build.sh 會自動換上 */

const S = {
  zh:{name:'剪刀石頭布',ticket:'票價',left:'剩餘',top:'最高獎',scratchAll:'全部刮開',next:'下一張',openAll:'全部開獎',paytable:'獎金表',
      cont:'繼續',noBal:'餘額不足',prompt:'請先購買彩券',skip:'點擊畫面快轉',close:'關閉',pick:'選號購買',book:'整本購買',buyTitle:'購買彩券',
      search:'輸入 7 碼本號',sold:n=>`已售 ${n}/100`,sel:n=>`已選 ${n} 張 · ${fmt(n*PRICE)}`,buy:'購買',buyBook:'購買整本',
      bookDesc:'系統配發一本全新未售出的彩券，共 100 張，序號 000–099。',bookPrice:`100 張 · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'查無此本號',taken:c=>`${c} 已被其他玩家買走`,gotBook:c=>`已配發本號 ${c}`,noSel:'請先選擇序號',
      rules:'共 5 排。任一排「你的手勢」贏過「莊家手勢」，即得該排獎金（平手不算）。打陶罐：任一陶罐刮出金幣，即得該罐下方獎金。各項獎金可累計。',
      rowsLab:'莊家 VS 你',potsLab:'打陶罐',
      ptStruct:'單張總獎金（每 1,000 張）',ptNote:'單張總獎金是所有中獎排與金幣陶罐獎金的總和，例如 300 = 200 + 100。',ptMax:'單張最高獎金為票價的 100 倍（10,000）。'},
  en:{name:'JACK EN POY',ticket:'TICKET',left:'LEFT',top:'TOP PRIZE',scratchAll:'SCRATCH ALL',next:'NEXT TICKET',openAll:'OPEN ALL',paytable:'PAYTABLE',
      cont:'CONTINUE',noBal:'Insufficient balance',prompt:'Buy a ticket to play',skip:'Tap to skip',close:'CLOSE',pick:'PICK TICKETS',book:'FULL BOOK',buyTitle:'BUY TICKETS',
      search:'Enter 7-digit book no.',sold:n=>`${n}/100 sold`,sel:n=>`${n} selected · ${fmt(n*PRICE)}`,buy:'BUY',buyBook:'BUY FULL BOOK',
      bookDesc:'You receive a brand-new, unsold book of 100 tickets, numbered 000–099.',bookPrice:`100 tickets · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'Book not found',taken:c=>`${c} was just bought by another player`,gotBook:c=>`Book ${c} issued`,noSel:'Select ticket numbers first',
      rules:'5 rows. If YOUR HAND beats the HAND TO BEAT in a row, win that row’s prize (a tie does not win). POT OF GOLD: reveal a GOLD COIN in any pot, win the prize below it. All prizes add up.',
      rowsLab:'HAND TO BEAT VS YOUR HAND',potsLab:'POT OF GOLD',
      ptStruct:'Total prize per ticket (per 1,000 tickets)',ptNote:'A ticket total is the sum of all winning rows and gold-coin pots, e.g. 300 = 200 + 100.',ptMax:'Max win per ticket: 100× the ticket price (10,000).'}
};

/* ---------- 程式繪製的預設美術（SVG，正式美術到位前暫代） ---------- */
const svgURI = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
const handSVG = (glyph, c1, c2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="h" cx=".45" cy=".4" r=".6"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient></defs>
  <circle cx="50" cy="50" r="46" fill="url(#h)" stroke="#5a3a00" stroke-width="3"/><text x="50" y="66" font-size="46" text-anchor="middle">${glyph}</text></svg>`;
function potSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="p" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#e8955a"/><stop offset=".7" stop-color="#a64e1c"/><stop offset="1" stop-color="#5a2408"/></radialGradient></defs>
  <path d="M34 14h32v8c14 6 24 20 24 38c0 22-18 34-40 34S10 82 10 60c0-18 10-32 24-38z" fill="url(#p)" stroke="#3a1404" stroke-width="3"/>
  <path d="M30 12h40v8H30z" fill="#c46a2e" stroke="#3a1404" stroke-width="3"/><path d="M18 56q32 10 64 0" stroke="#f2c08a" stroke-width="3" fill="none" opacity=".7"/></svg>`;
}
function coinSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="c" cx=".38" cy=".32" r=".7"><stop offset="0" stop-color="#fffbd0"/><stop offset=".45" stop-color="#ffc928"/><stop offset="1" stop-color="#9a5e00"/></radialGradient></defs>
  <circle cx="50" cy="50" r="44" fill="url(#c)" stroke="#7a4a00" stroke-width="4"/><circle cx="50" cy="50" r="33" fill="none" stroke="#a86a00" stroke-width="2.5"/>
  <path d="M50 26l6 15 16 1-12 10 4 16-14-9-14 9 4-16-12-10 16-1z" fill="#fff3a0" stroke="#a86a00" stroke-width="2"/></svg>`;
}
function shardSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g stroke="#3a1404" stroke-width="2.5" stroke-linejoin="round">
  <path d="M14 70l18-26 10 20-6 16z" fill="#a64e1c"/><path d="M44 80l6-30 22 8-4 24z" fill="#8a3c12"/><path d="M70 74l10-22 10 14-6 12z" fill="#b8602a"/></g></svg>`;
}
function emblemSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><g fill="none" stroke="#fcd116" stroke-width="1.5">
  <circle cx="60" cy="60" r="12"/>${Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return `<path d="M${60 + Math.cos(a) * 17} ${60 + Math.sin(a) * 17}L${60 + Math.cos(a) * 28} ${60 + Math.sin(a) * 28}"/>`; }).join('')}
  <path d="M8 18l6 4-6 4M106 96l6 4-6 4"/></g></svg>`;
}
const DEF_ART = { rock: () => handSVG('✊', '#ffe6a8', '#e0a040'), paper: () => handSVG('✋', '#ffe6a8', '#e0a040'), scissors: () => handSVG('✌️', '#ffe6a8', '#e0a040'),
  pot: potSVG, coin: coinSVG, shard: shardSVG, bg_emblem: emblemSVG };
for (const k in IMG) if (IMG[k].startsWith('{{')) IMG[k] = svgURI(DEF_ART[k]());

/* ---------- RNG / outcome ---------- */
let rng = Math.random; const rnd = () => rng();
const ri  = n => Math.floor(rnd() * n);
const pickW = arr => { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { if ((r -= a[1]) < 0) return a[0]; } return arr[arr.length-1][0]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const EPS = 1e-6, eq = (a, b) => Math.abs(a - b) < EPS;
function drawTotal() { let r = ri(1000); for (const [t, n] of TABLE) { if ((r -= n) < 0) return t; } return 0; }
function decompose(S, k) {
  if (k === 0) return eq(S, 0) ? [] : null;
  const go = (rem, c) => {
    if (c === 1) { const v = CELL_VALUES.find(v => eq(v, rem)); return v != null ? [v] : null; }
    for (const v of shuffle(CELL_VALUES.filter(v => v < rem - EPS))) { const r = go(rem - v, c - 1); if (r) return [v, ...r]; }
    return null;
  };
  return go(S, k);
}
/* 總獎金的拆法：k 排獲勝（0–3）＋ 是否有一個金幣陶罐 */
function options(S) {
  const o = [];
  for (const k of [1, 2, 3]) if (decompose(S, k)) o.push([k, false]);
  for (const k of [0, 1, 2]) if (CELL_VALUES.some(p => p <= S + EPS && decompose(S - p, k) && (k > 0 || eq(p, S)))) o.push([k, true]);
  return o;
}
function generateTicket(serial) {
  const total = drawTotal();
  const rowWins = []; let coin = null;
  if (total > 0) {
    const opts = options(total), withP = opts.filter(o => o[1]), noP = opts.filter(o => !o[1]);
    const usePot = withP.length > 0 && (!noP.length || rnd() < POT_P);
    const pool = usePot ? withP : noP, KW = { 0: 40, 1: 45, 2: 35, 3: 20 };
    const k = pickW(pool.map(o => [o[0], KW[o[0]]]));
    if (usePot) {
      const ps = shuffle(CELL_VALUES.filter(p => p <= total + EPS && decompose(total - p, k) && (k > 0 || eq(p, total))));
      coin = ps[0]; rowWins.push(...decompose(total - coin, k));
    } else rowWins.push(...decompose(total, k));
  }
  const decoy = CELL_VALUES.map((v, i) => [v, DECOY_W[i]]);
  const slots = shuffle([...Array(ROWS).keys()]);
  const rows = Array(ROWS);
  rowWins.forEach((v, i) => { const y = ri(3); rows[slots[i]] = { prize: v, win: true, you: y, house: (y + 2) % 3 }; });
  const hiDecoy = CELL_VALUES.map((v, i) => [v, i + 1]);
  for (let i = 0; i < ROWS; i++) if (!rows[i]) {
    // 差一點：未中獎排常是平手（第一排更高，並配較大的獎金），其餘是莊家贏
    const h = ri(3), tie = rnd() < (i === 0 ? .75 : .42);
    rows[i] = { prize: pickW(tie && rnd() < .5 ? hiDecoy : decoy), win: false, house: h, you: tie ? h : (h + 2) % 3 };
  }
  const pots = Array.from({ length: POTS }, () => ({ prize: pickW(decoy), coin: false }));
  if (coin != null) { const j = ri(POTS); pots[j] = { prize: coin, coin: true }; }
  return { rows, pots, total, serial, known: {}, hit: {}, done: false };
}


function setRng(r) { rng = r; }
export { PRICE, UNIT, generateTicket, setRng };
