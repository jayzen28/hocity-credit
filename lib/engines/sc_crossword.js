// 由 dopeslot/crossword/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const IMG = new Proxy({}, { get: () => '' }); // 圖檔在伺服器用不到
const PRICE = 500, UNIT = 500;          // UNIT = 1 倍票價
const NLET = 18, GN = 10;               // 你的字母 18 個；填字格 10×10
const BRUSH = 12;                       // 刮刀半徑（設計座標）
const ERODE = .55;                      // 每刮一次去掉的漆量
const KNOWN_AT = .55;                   // 區域有 55% 看得清楚就算「開出」；全部開出即自動對獎
const SS = 2;                           // 刮漆畫布解析度倍數

/* 獎金結構（每 1,000 張的中獎張數，單張總獎金以 UNIT=500 計）— 中獎率 43.0%、RTP 80.0%、最高 100 倍
   50,000×1 25,000×1 10,000×2 5,000×4 2,500×6 2,000×8 1,000×100 500×308 */
const TABLE = [[100,1],[50,1],[20,2],[10,4],[5,6],[4,8],[2,100],[1,308]];
/* 完成字數 → 獎金倍數（未乘倍數）；倍數格 ×1 / ×2 / ×5 */
const WORD_PAY = { 2: 1, 3: 2, 4: 4, 5: 10, 6: 20, 7: 50, 8: 100 };
const MULTS = [1, 2, 5];
const MULT_W = { 1: 70, 2: 22, 5: 8 };
const TIERS = [[10,'BIG WIN'],[20,'MEGA WIN'],[50,'SUPER WIN'],[100,'GRAND WIN']];
/* 16 組預先產生並驗證過的填字格（每組 10 個單字；0–8 個完成字數都可配出），每張再隨機轉置 */
const GRIDS = [[["DREAM",5,4,0],["MAGIC",5,8,1],["FROG",4,5,1],["DICE",9,6,0],["PANDA",1,7,1],["SHARK",2,5,0],["POKER",0,9,1],["KING",7,2,0],["ROCK",4,2,1],["BUS",0,5,1]],[["PARTY",3,0,0],["JAZZ",2,1,1],["TITAN",3,3,1],["YACHT",6,2,0],["WINTER",3,6,1],["PIZZA",4,5,0],["CASH",3,9,1],["HORSE",8,4,0],["RED",7,8,1],["RUBY",0,4,1]],[["PRAIRIE",5,0,0],["SHARK",2,4,1],["ROCKET",1,6,1],["PLUM",5,0,1],["BANJO",4,2,1],["CITY",3,6,0],["TRUCK",3,8,1],["CRAB",1,5,0],["BUS",2,2,0],["ORANGE",8,2,0]],[["SUNNY",2,0,0],["DUCK",1,1,1],["MANGO",0,3,1],["EMPIRE",0,2,0],["ORANGE",4,3,0],["STEAK",2,8,1],["RED",0,6,1],["PARTY",3,5,1],["LUCKY",7,1,0],["BUS",6,2,1]],[["MOUNTAIN",5,0,0],["GOOSE",3,1,1],["GRAND",3,5,1],["TUNA",3,7,1],["PIANO",2,3,1],["RED",7,0,0],["ACE",6,7,0],["GRAPE",2,9,1],["CHIP",6,8,1],["HAPPY",9,5,0]],[["SMART",3,1,0],["OTTER",2,5,1],["BURGER",6,0,0],["OCEAN",2,5,0],["WEALTH",1,7,1],["CASH",1,1,1],["TEXAS",0,3,1],["STAGE",0,2,0],["NICKEL",2,9,1],["BEAR",6,0,1]],[["NICKEL",2,0,0],["COIN",0,1,1],["WILD",0,5,1],["WOLF",0,5,0],["DIME",3,5,0],["PEARL",2,8,1],["STAR",5,5,0],["CAKE",0,3,1],["SMILE",5,5,1],["POKER",9,2,0]],[["YACHT",5,5,0],["MANGO",4,6,1],["GOLD",7,6,0],["WHALE",4,8,1],["DISCO",8,2,0],["TRAIN",5,3,1],["BOAT",5,0,0],["LION",3,1,1],["PLUM",3,0,0],["SOUP",0,0,1]],[["DESERT",2,0,0],["DISCO",2,0,1],["EMPIRE",2,3,1],["BRIDGE",6,2,0],["WHITE",2,7,1],["RED",4,5,1],["SHIP",3,6,0],["ACE",0,1,1],["PEACH",3,9,1],["BANK",0,0,0]],[["PRAIRIE",6,3,0],["GREEN",3,9,1],["MOVIE",3,6,1],["CANOE",4,3,0],["MAGIC",0,3,1],["SHARK",1,1,0],["SUMMER",1,1,1],["RICH",6,4,1],["RICHES",9,1,0],["RED",5,0,0]],[["BRIDGE",7,0,0],["WIN",6,2,1],["SPRING",2,4,1],["DIAMOND",5,3,0],["PLUM",2,6,1],["SOUP",3,1,0],["JUNGLE",3,8,1],["BACON",0,2,1],["ROAD",1,0,0],["CRAB",4,0,1]],[["CHAMP",4,5,0],["ROYAL",1,7,1],["DANCE",1,5,1],["QUEEN",3,1,0],["QUICK",3,1,1],["PURPLE",4,9,1],["TREASURE",1,3,1],["PEARL",8,5,0],["ACE",6,6,1],["BOAT",1,0,0]],[["MERRY",7,1,0],["BLUES",4,2,1],["HAPPY",3,5,1],["HORSE",3,5,0],["SHARK",0,7,1],["GOOSE",0,4,0],["RED",7,4,1],["ZEBRA",2,9,1],["PANDA",6,5,0],["DONUT",9,4,0]],[["BEACH",7,4,0],["ACE",7,6,1],["TEXAS",9,5,0],["PICKLE",2,5,1],["JACKPOT",5,2,0],["BRIDGE",3,3,0],["JOLLY",5,2,1],["BLUE",0,8,1],["ZEBRA",1,3,1],["OWL",7,0,0]],[["OTTER",7,0,0],["HERO",6,3,1],["DONUT",3,1,1],["GOOSE",9,2,0],["PRAIRIE",3,6,1],["CAKE",5,5,0],["HAPPY",3,4,0],["FOX",4,0,0],["RUBY",7,6,0],["YACHT",0,4,1]],[["ZEBRA",4,0,0],["TOWER",1,1,1],["FOX",2,0,0],["BRIDGE",3,3,1],["WAGON",7,1,0],["PINK",5,5,1],["PANDA",5,5,0],["TAXI",4,9,1],["MANGO",3,7,1],["WIN",7,1,1]]];
/* 美術：預設為程式繪製的 SVG；之後把 Gemini 產生的 webp 放進 art/<key>.webp，build.sh 會自動換上 */

const S = {
  zh:{name:'幸運填字',ticket:'票價',left:'剩餘',top:'最高獎',scratchAll:'全部刮開',next:'下一張',openAll:'全部開獎',paytable:'獎金表',
      cont:'繼續',noBal:'餘額不足',prompt:'請先購買彩券',skip:'點擊畫面快轉',close:'關閉',pick:'選號購買',book:'整本購買',buyTitle:'購買彩券',
      search:'輸入 7 碼本號',sold:n=>`已售 ${n}/100`,sel:n=>`已選 ${n} 張 · ${fmt(n*PRICE)}`,buy:'購買',buyBook:'購買整本',
      bookDesc:'系統配發一本全新未售出的彩券，共 100 張，序號 000–099。',bookPrice:`100 張 · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'查無此本號',taken:c=>`${c} 已被其他玩家買走`,gotBook:c=>`已配發本號 ${c}`,noSel:'請先選擇序號',
      rules:'刮開 18 個「你的字母」，填字格中相同的字母會自動標記。完整湊出 2 個以上的單字即中獎，依完成字數得對應獎金；再乘上「倍數」格的倍數。',
      letLab:'你的字母',words:'完成字數',
      ptStruct:'單張總獎金（每 1,000 張）',ptNote:'單張總獎金 = 完成字數對應獎金 × 倍數，例如 2,000 = 4 個字 2,000 × 1，或 2 個字 500 × 2 ……依此類推。',ptMax:'單張最高獎金為票價的 100 倍（50,000）。'},
  en:{name:'LUCKY CROSSWORD',ticket:'TICKET',left:'LEFT',top:'TOP PRIZE',scratchAll:'SCRATCH ALL',next:'NEXT TICKET',openAll:'OPEN ALL',paytable:'PAYTABLE',
      cont:'CONTINUE',noBal:'Insufficient balance',prompt:'Buy a ticket to play',skip:'Tap to skip',close:'CLOSE',pick:'PICK TICKETS',book:'FULL BOOK',buyTitle:'BUY TICKETS',
      search:'Enter 7-digit book no.',sold:n=>`${n}/100 sold`,sel:n=>`${n} selected · ${fmt(n*PRICE)}`,buy:'BUY',buyBook:'BUY FULL BOOK',
      bookDesc:'You receive a brand-new, unsold book of 100 tickets, numbered 000–099.',bookPrice:`100 tickets · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'Book not found',taken:c=>`${c} was just bought by another player`,gotBook:c=>`Book ${c} issued`,noSel:'Select ticket numbers first',
      rules:'Scratch the 18 YOUR LETTERS. Matching letters in the grid are marked automatically. Complete 2 or more entire words to win the prize for that number of words, multiplied by the MULTIPLIER.',
      letLab:'',words:'WORDS',
      ptStruct:'Total prize per ticket (per 1,000 tickets)',ptNote:'Ticket total = prize for words completed × multiplier, e.g. 2,000 = 4 words 2,000 × 1, or 2 words 500 × 2, and so on.',ptMax:'Max win per ticket: 100× the ticket price (50,000).'}
};

/* ---------- 程式繪製的預設美術（SVG，正式美術到位前暫代） ---------- */
const svgURI = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
const tileSVG = (ch, c1, c2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <rect x="8" y="8" width="84" height="84" rx="12" fill="url(#t)" stroke="#5a3a00" stroke-width="4"/><text x="50" y="70" font-size="56" font-weight="900" font-family="Georgia,serif" text-anchor="middle" fill="#3a1a00">${ch}</text></svg>`;
function emblemSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><g fill="none" stroke="#e8d08a" stroke-width="1.3"><rect x="8" y="8" width="30" height="30"/><rect x="58" y="58" width="30" height="30"/></g>
  <g fill="#e8d08a" font-family="Georgia" font-size="18" font-weight="900" text-anchor="middle"><text x="23" y="30">W</text><text x="73" y="80">$</text></g></svg>`;
}
const DEF_ART = { hero_l: () => tileSVG('W', '#fff3c0', '#e0b040'), hero_c: () => tileSVG('$', '#c8ffd8', '#2fae5a'), hero_r: () => tileSVG('N', '#fff3c0', '#e0b040'), bg_emblem: emblemSVG };
for (const k in IMG) if (IMG[k].startsWith('{{')) IMG[k] = svgURI(DEF_ART[k]());

/* ---------- RNG / outcome ---------- */
let rng = Math.random; const rnd = () => rng();
const ri  = n => Math.floor(rnd() * n);
const pickW = arr => { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { if ((r -= a[1]) < 0) return a[0]; } return arr[arr.length-1][0]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function drawTotal() { let r = ri(1000); for (const [t, n] of TABLE) { if ((r -= n) < 0) return t; } return 0; }
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
/* 讓「你的字母」剛好完成 n 個單字：選 n 個目標字，其餘每個字至少缺一個字母（未出現的 8 個字母要擋住所有其他字） */
function solveLetters(words, n) {
  for (let tries = 0; tries < 400; tries++) {
    const idx = shuffle([...words.keys()]), S = idx.slice(0, n), rest = idx.slice(n);
    const U = new Set(S.flatMap(i => [...words[i]]));
    if (U.size > NLET) continue;
    const need = rest.map(i => new Set([...words[i]].filter(ch => !U.has(ch))));
    if (need.some(o => !o.size)) continue;
    const X = new Set(); let left = need.slice();
    while (left.length) {                         // 貪婪擋字：選能擋住最多剩餘單字的字母
      const cnt = {}; for (const o of left) for (const ch of o) cnt[ch] = (cnt[ch] || 0) + 1 + rnd() * .5;
      const ch = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      X.add(ch); left = left.filter(o => !o.has(ch));
    }
    if (X.size > ALPHA.length - NLET) continue;
    const free = shuffle(ALPHA.filter(ch => !U.has(ch) && !X.has(ch)));
    while (X.size < ALPHA.length - NLET) X.add(free.pop());
    return { letters: shuffle(ALPHA.filter(ch => !X.has(ch))), done: S.sort((a, b) => a - b) };
  }
  return null;
}
function generateTicket(serial) {
  const total = drawTotal();
  let n, mult;
  if (total > 0) {
    const opts = []; for (const w in WORD_PAY) for (const m of MULTS) if (WORD_PAY[w] * m === total) opts.push([[+w, m], MULT_W[m]]);
    [n, mult] = pickW(opts);
  } else { n = rnd() < .55 ? 1 : 0; mult = MULTS[ri(3)]; }
  for (;;) {
    const g = GRIDS[ri(GRIDS.length)], tr = rnd() < .5;
    const words = g.map(([w, r, c, d]) => tr ? [w, c, r, 1 - d] : [w, r, c, d]);
    // 差一點：多試幾組字母，挑「只差一個字母就完成」的單字最多的一組
    const ws = words.map(w => w[0]); let sol = null, best = -1;
    for (let k = 0; k < 6; k++) {
      const c = solveLetters(ws, n); if (!c) continue;
      const L = new Set(c.letters), score = ws.filter(w => [...new Set(w)].filter(ch => !L.has(ch)).length === 1).length;
      if (score > best) { best = score; sol = c; }
    }
    if (sol) return { words, letters: sol.letters, target: sol.done, nwords: n, mult, total, serial, known: {}, hit: {}, done: false };
  }
}


function setRng(r) { rng = r; }
export { PRICE, UNIT, generateTicket, setRng };
