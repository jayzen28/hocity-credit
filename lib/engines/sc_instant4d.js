// 由 dopeslot/instant4d/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const IMG = new Proxy({}, { get: () => '' }); // 圖檔在伺服器用不到
const PRICE = 200, UNIT = 200;          // UNIT = 1 倍票價
const NSP = 3, NCO = 3, NYOU = 6, NZ = 3;
const BRUSH = 12;                       // 刮刀半徑（設計座標）
const ERODE = .55;                      // 每刮一次去掉的漆量
const KNOWN_AT = .55;                   // 區域有 55% 看得清楚就算「開出」；全部開出即自動對獎
const SS = 2;                           // 刮漆畫布解析度倍數

/* 獎金結構（每 1,000 張的中獎張數，單張總獎金以 UNIT=200 計）— 中獎率 43.0%、RTP 80.0%、最高 100 倍
   20,000×1 4,000×2 2,000×5 1,000×10 800×14 600×36 400×90 200×160 100×112 */
const TABLE = [[100,1],[20,2],[10,5],[5,10],[4,14],[3,36],[2,90],[1,160],[.5,112]];
/* 對中的獎項（倍數）：頭獎 100、二獎 20、三獎 10、特別獎 2、安慰獎 0.5；三個生肖相同 1 */
const PRIZE = { p1: 100, p2: 20, p3: 10, sp: 2, co: .5, zd: 1 };
const TIERS = [[10,'BIG WIN'],[20,'MEGA WIN'],[50,'SUPER WIN'],[100,'GRAND WIN']];
const ZOD = ['鼠','牛','虎','兔','龍','蛇','馬','羊','猴','雞','狗','豬'];
const ZEN = ['RAT','OX','TIGER','RABBIT','DRAGON','SNAKE','HORSE','GOAT','MONKEY','ROOSTER','DOG','PIG'];
const TAG = { p1: '1ST', p2: '2ND', p3: '3RD', sp: 'SPECIAL', co: 'CONSOL.' };
/* 美術：預設為程式繪製的 SVG；之後把 Gemini 產生的 webp 放進 art/<key>.webp，build.sh 會自動換上 */

const S = {
  zh:{name:'4D 即開',ticket:'票價',left:'剩餘',top:'最高獎',scratchAll:'全部刮開',next:'下一張',openAll:'全部開獎',paytable:'獎金表',
      cont:'繼續',noBal:'餘額不足',prompt:'請先購買彩券',skip:'點擊畫面快轉',close:'關閉',pick:'選號購買',book:'整本購買',buyTitle:'購買彩券',
      search:'輸入 7 碼本號',sold:n=>`已售 ${n}/100`,sel:n=>`已選 ${n} 張 · ${fmt(n*PRICE)}`,buy:'購買',buyBook:'購買整本',
      bookDesc:'系統配發一本全新未售出的彩券，共 100 張，序號 000–099。',bookPrice:`100 張 · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'查無此本號',taken:c=>`${c} 已被其他玩家買走`,gotBook:c=>`已配發本號 ${c}`,noSel:'請先選擇序號',
      rules:'刮開「開彩結果」與「你的號碼」。你的號碼與任一開彩號碼完全相同，即得該獎項獎金：頭獎 20,000、二獎 4,000、三獎 2,000、特別獎 400、安慰獎 100。生肖區三個生肖相同，加得 200。各項獎金可累計。',
      drawLab:'開彩結果',youLab:'你的號碼',zodLab:'生肖',
      ptStruct:'單張總獎金（每 1,000 張）',ptNote:'單張總獎金是所有對中獎項與生肖獎的總和，例如 600 = 特別獎 400 + 生肖 200。',ptMax:'單張最高獎金為票價的 100 倍（20,000）。'},
  en:{name:'4D INSTANT',ticket:'TICKET',left:'LEFT',top:'TOP PRIZE',scratchAll:'SCRATCH ALL',next:'NEXT TICKET',openAll:'OPEN ALL',paytable:'PAYTABLE',
      cont:'CONTINUE',noBal:'Insufficient balance',prompt:'Buy a ticket to play',skip:'Tap to skip',close:'CLOSE',pick:'PICK TICKETS',book:'FULL BOOK',buyTitle:'BUY TICKETS',
      search:'Enter 7-digit book no.',sold:n=>`${n}/100 sold`,sel:n=>`${n} selected · ${fmt(n*PRICE)}`,buy:'BUY',buyBook:'BUY FULL BOOK',
      bookDesc:'You receive a brand-new, unsold book of 100 tickets, numbered 000–099.',bookPrice:`100 tickets · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'Book not found',taken:c=>`${c} was just bought by another player`,gotBook:c=>`Book ${c} issued`,noSel:'Select ticket numbers first',
      rules:'Scratch the DRAW RESULTS and YOUR 4D NUMBERS. If any of your numbers is identical to a drawn number, win that prize: 1st 20,000 · 2nd 4,000 · 3rd 2,000 · Special 400 · Consolation 100. Three identical ZODIAC signs win an extra 200. All prizes add up.',
      drawLab:'',youLab:'',zodLab:'',
      ptStruct:'Total prize per ticket (per 1,000 tickets)',ptNote:'A ticket total is the sum of all matched prizes and the zodiac prize, e.g. 600 = Special 400 + Zodiac 200.',ptMax:'Max win per ticket: 100× the ticket price (20,000).'}
};

/* ---------- 程式繪製的預設美術（SVG，正式美術到位前暫代） ---------- */
const svgURI = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
const ballSVG = (txt, c1, c2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="b" cx=".38" cy=".32" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient></defs>
  <circle cx="50" cy="50" r="46" fill="url(#b)" stroke="#5a0606" stroke-width="2"/><circle cx="50" cy="50" r="24" fill="#fff8e0"/>
  <text x="50" y="61" font-size="30" font-weight="900" font-family="monospace" text-anchor="middle" fill="#7a0a0a">${txt}</text></svg>`;
function emblemSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="110" height="110" viewBox="0 0 110 110"><g fill="none" stroke="#ffc400" stroke-width="1.4">
  <circle cx="26" cy="26" r="14"/><circle cx="84" cy="84" r="14"/></g><g fill="#ffc400" font-family="monospace" font-size="13" font-weight="900" text-anchor="middle"><text x="26" y="31">4</text><text x="84" y="89">D</text></g></svg>`;
}
const DEF_ART = { hero_l: () => ballSVG('8', '#ffd84a', '#c47a00'), hero_c: () => ballSVG('4D', '#ff6a4a', '#9a0a0a'), hero_r: () => ballSVG('6', '#ffd84a', '#c47a00'), bg_emblem: emblemSVG };
for (const k in IMG) if (IMG[k].startsWith('{{')) IMG[k] = svgURI(DEF_ART[k]());

/* ---------- RNG / outcome ---------- */
let rng = Math.random; const rnd = () => rng();
const ri  = n => Math.floor(rnd() * n);
const pickW = arr => { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { if ((r -= a[1]) < 0) return a[0]; } return arr[arr.length-1][0]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const EPS = 1e-6, eq = (a, b) => Math.abs(a - b) < EPS;
function drawTotal() { let r = ri(1000); for (const [t, n] of TABLE) { if ((r -= n) < 0) return t; } return 0; }
/* 總獎金的拆法：對中幾個頭／二／三獎、特別獎、安慰獎，加上是否三生肖。你的號碼最多 6 組。 */
const COMBOS = (() => {
  const out = {};
  for (let a = 0; a <= 1; a++) for (let b = 0; b <= 1; b++) for (let c = 0; c <= 1; c++)
  for (let sp = 0; sp <= NSP; sp++) for (let co = 0; co <= NCO; co++) for (let z = 0; z <= 1; z++) {
    if (a + b + c + sp + co > NYOU) continue;
    const v = a * PRIZE.p1 + b * PRIZE.p2 + c * PRIZE.p3 + sp * PRIZE.sp + co * PRIZE.co + z * PRIZE.zd;
    if (v <= 0) continue;
    const k = v.toFixed(2); (out[k] = out[k] || []).push({ p1: a, p2: b, p3: c, sp, co, z, n: a + b + c + sp + co + z });
  }
  return out;
})();
const num4 = () => String(ri(10000)).padStart(4, '0');
function generateTicket(serial) {
  const total = drawTotal();
  let m = { p1: 0, p2: 0, p3: 0, sp: 0, co: 0, z: 0 };
  if (total > 0) {
    const opts = COMBOS[total.toFixed(2)];
    m = pickW(opts.map(o => [o, 1 / Math.pow(o.n, 1.3)]));     // 偏好構成較單純的組合
  }
  // 開彩號碼 9 組，彼此不重複
  const used = new Set(), uniq = () => { let n; do { n = num4(); } while (used.has(n)); used.add(n); return n; };
  const draw = { p1: uniq(), p2: uniq(), p3: uniq(), sp: Array.from({ length: NSP }, uniq), co: Array.from({ length: NCO }, uniq) };
  // 你的號碼：中獎的取對應開彩號碼，其餘取不在開彩結果中的號碼（部分做成差一碼）
  const you = [];
  for (const k of ['p1', 'p2', 'p3']) if (m[k]) you.push({ n: draw[k], tier: k, j: 0 });
  shuffle([...Array(NSP).keys()]).slice(0, m.sp).forEach(j => you.push({ n: draw.sp[j], tier: 'sp', j }));
  shuffle([...Array(NCO).keys()]).slice(0, m.co).forEach(j => you.push({ n: draw.co[j], tier: 'co', j }));
  const drawn = [draw.p1, draw.p2, draw.p3, ...draw.sp, ...draw.co];
  // 差一點就中：未中獎號碼放 2–3 組跟開彩號碼只差一碼的號碼，多半是最後一碼 ±1（例：開 2258 → 你的 2259），偏向頭／二／三獎
  const nearSrc = [[draw.p1, 4], [draw.p2, 3], [draw.p3, 3], ...draw.sp.map(n => [n, 1]), ...draw.co.map(n => [n, 1])];
  const near = [], nNear = Math.min(NYOU - you.length, 2 + (rnd() < .4 ? 1 : 0));
  for (let k = 0; near.length < nNear && k < 50; k++) {
    const src = pickW(nearSrc); let n;
    if (rnd() < .65) n = src.slice(0, 3) + ((+src[3] + (rnd() < .5 ? 1 : 9)) % 10);
    else { const p = ri(3); n = src.slice(0, p) + ((+src[p] + (rnd() < .5 ? 1 : 9)) % 10) + src.slice(p + 1); }
    if (used.has(n)) continue; used.add(n); near.push({ n, tier: null });
  }
  while (you.length + near.length < NYOU) { const n = num4(); if (used.has(n)) continue; used.add(n); you.push({ n, tier: null }); }
  shuffle(you);
  const lead = near.length && rnd() < .8 ? near.shift() : null;   // 左上角先刮到「差一碼」
  you.push(...near); shuffle(you); if (lead) you.unshift(lead);
  // 生肖
  let zod;
  if (m.z) { const a = ri(12); zod = [a, a, a]; }
  else { do { zod = [ri(12), ri(12), ri(12)]; } while (zod[0] === zod[1] && zod[1] === zod[2]); }
  return { draw, you, zod, zwin: !!m.z, total, serial, known: {}, hit: {}, done: false };
}


function setRng(r) { rng = r; }
export { PRICE, UNIT, generateTicket, setRng };
