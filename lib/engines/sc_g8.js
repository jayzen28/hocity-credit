// 由 dopeslot/g8/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const IMG = new Proxy({}, { get: () => '' }); // 圖檔在伺服器用不到
const PRICE = 500, UNIT = 1;
const BRUSH = 12;                       // 刮刀半徑（設計座標）
const ERODE = .55;                      // 每刮一次去掉的漆量
const KNOWN_AT = .55;                   // 牌面／金額區域 55% 看得清楚就算「開出」；全部開出即自動對獎
const SS = 2;                           // 刮漆畫布解析度倍數

/* 獎金結構（每 1,000 張的中獎張數，單張總獎金）— 中獎率 45.0%、RTP 80.0%、最高 200 倍
   100,000×1 20,000×1 10,000×1 5,000×2 2,500×4 1,500×8 1,000×15 750×56 500×362 */
const TABLE = [[100000,1],[20000,1],[10000,1],[5000,2],[2500,4],[1500,8],[1000,15],[750,56],[500,362]];
const PRIZES = [500,750,1000,1500,2500,5000,10000,20000,100000];   // 卡面印的獎金（局獎金、遊戲二金額）
const DECOY_W = [26,22,18,12,9,6,4,2,1];
const HU_PRIZE = 1000, HU_SHARE = .4;   // 「胡」固定 1,000；1,000 的票約 4 成用「胡」出
const TIERS = [[10,'BIG WIN'],[20,'MEGA WIN'],[50,'SUPER WIN'],[200,'GRAND WIN']];
const PRIZE_CAP = {500:'FIVHUN',750:'SVNFIF',1000:'ONETHO',1500:'ONEFIV',2500:'TWOFIV',5000:'FIVTHO',10000:'TENTHO',20000:'TWTTHO',100000:'ONEHTH'};
const KINDS = [...'123456789'].map(n => 'm' + n).concat([...'123456789'].map(n => 'p' + n), [...'123456789'].map(n => 's' + n), ['E','S','W','N','C','F','P']);

const S = {
  zh:{name:'麻將大四喜',ticket:'票價',left:'剩餘',top:'最高獎',scratchAll:'全部刮開',next:'下一張',openAll:'全部開獎',paytable:'獎金表',
      cont:'繼續',noBal:'餘額不足',prompt:'請先購買彩券',skip:'點擊畫面快轉',close:'關閉',pick:'選號購買',book:'整本購買',buyTitle:'購買彩券',
      search:'輸入 7 碼本號',sold:n=>`已售 ${n}/100`,sel:n=>`已選 ${n} 張 · ${fmt(n*PRICE)}`,buy:'購買',buyBook:'購買整本',
      bookDesc:'系統配發一本全新未售出的彩券，共 100 張，序號 000–099。',bookPrice:`100 張 · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'查無此本號',taken:c=>`${c} 已被其他玩家買走`,gotBook:c=>`已配發本號 ${c}`,noSel:'請先選擇序號',
      rules:'遊戲一：任一局的 2 張牌都出現在 YOUR TILES，即得該局獎金；刮出「胡」即得 1,000，該張不再有其他獎。遊戲二：刮出 3 個相同金額，即得該金額。',
      ptStruct:'單張總獎金（每 1,000 張）',ptNote:'單張總獎金為遊戲一中獎局獎金與遊戲二獎金的合計。',ptMax:'單張最高獎金為票價的 200 倍（100,000）。'},
  en:{name:'MAHJONG FORTUNE',ticket:'TICKET',left:'LEFT',top:'TOP PRIZE',scratchAll:'SCRATCH ALL',next:'NEXT TICKET',openAll:'OPEN ALL',paytable:'PAYTABLE',
      cont:'CONTINUE',noBal:'Insufficient balance',prompt:'Buy a ticket to play',skip:'Tap to skip',close:'CLOSE',pick:'PICK TICKETS',book:'FULL BOOK',buyTitle:'BUY TICKETS',
      search:'Enter 7-digit book no.',sold:n=>`${n}/100 sold`,sel:n=>`${n} selected · ${fmt(n*PRICE)}`,buy:'BUY',buyBook:'BUY FULL BOOK',
      bookDesc:'You receive a brand-new, unsold book of 100 tickets, numbered 000–099.',bookPrice:`100 tickets · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'Book not found',taken:c=>`${c} was just bought by another player`,gotBook:c=>`Book ${c} issued`,noSel:'Select ticket numbers first',
      rules:'GAME 1: If both tiles of a ROUND appear in YOUR TILES, win that round\'s prize. A HU tile wins 1,000 with no other prizes. GAME 2: Reveal 3 identical amounts to win that amount.',
      ptStruct:'Total prize per ticket (per 1,000 tickets)',ptNote:'A ticket total is the sum of winning GAME 1 rounds and the GAME 2 prize.',ptMax:'Max win per ticket: 200× the ticket price (100,000).'}
};

/* ---------- RNG / outcome ---------- */
let rng = Math.random; const rnd = () => rng();
const ri  = n => Math.floor(rnd() * n);
const pickW = arr => { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { if ((r -= a[1]) < 0) return a[0]; } return arr[arr.length-1][0]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function drawTotal() { let r = ri(1000); for (const [t, n] of TABLE) { if ((r -= n) < 0) return t; } return 0; }
const DECOMP = {};
function decomps(T) {                    // 單張總獎金 → 遊戲一中獎局（0–2 局）＋遊戲二獎金 的所有拆法
  if (DECOMP[T]) return DECOMP[T];
  const out = [];
  for (const t of [0, ...PRIZES]) {
    const rem = T - t; if (rem < 0) continue;
    if (rem === 0 && t) out.push({ rounds: [], triple: t, w: 6 });
    if (PRIZES.includes(rem)) out.push({ rounds: [rem], triple: t, w: t ? 2 : 6 });
    for (const a of PRIZES) { const b = rem - a; if (b >= a && PRIZES.includes(b)) out.push({ rounds: [a, b], triple: t, w: t ? 1 : 2 }); }
  }
  return DECOMP[T] = out;
}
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
  let wins = [], triple = 0, hu = false;
  if (total === HU_PRIZE && rnd() < HU_SHARE) hu = true;
  else if (total > 0) { const d = pickW(decomps(total).map(o => [o, o.w])); wins = d.rounds; triple = d.triple; }
  const kinds = shuffle([...KINDS]), nMine = hu ? 11 : 12;
  const mine = kinds.slice(0, nMine), others = kinds.slice(nMine);
  const pool = [...mine];                                  // 尚未被任何一局用到的「我的牌」
  const decoy = PRIZES.map((v, i) => [v, DECOY_W[i]]);
  const rounds = wins.map(prize => ({ a: pool.pop(), b: pool.pop(), prize, win: true }));
  while (rounds.length < 6) {                              // 未中獎局：最多 1 張在 YOUR TILES 裡
    const half = rnd() < .72 && pool.length > 0;              // 差一張：未中獎局多半有 1 張在 YOUR TILES 裡
    rounds.push({ a: half ? pool.pop() : others.pop(), b: others.pop(), prize: pickW(decoy), win: false });
  }
  rounds.forEach(r => { if (rnd() < .5) [r.a, r.b] = [r.b, r.a]; });
  shuffle(rounds);
  const tiles = shuffle(hu ? [...mine, 'HU'] : [...mine]);
  const a2 = [], cnt = {};
  if (triple) { a2.push(triple, triple, triple); cnt[triple] = 3; }
  while (a2.length < 6) { const v = pickW(decoy); if (v === triple || (cnt[v] || 0) >= 2) continue; cnt[v] = (cnt[v] || 0) + 1; a2.push(v); }
  shuffle(a2);
  if (!triple && !Object.values(cnt).some(n => n >= 2)) { const i = ri(6); let j = ri(6); while (j === i) j = ri(6); a2[j] = a2[i]; }   // 確保至少一對
  leadPair(a2, v => v, v => Math.pow(PRIZES.indexOf(+v) + 1, 1.2), [1, 3, 4], .82);
  return { tiles, rounds, a2, triple, hu, total, mult: 1, serial, known: {}, hit: {}, done: false };
}


function setRng(r) { rng = r; }
export { PRICE, UNIT, generateTicket, setRng };
