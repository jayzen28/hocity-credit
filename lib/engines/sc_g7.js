// 由 dopeslot/g7/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const IMG = new Proxy({}, { get: () => '' }); // 圖檔在伺服器用不到
const PRICE = 300, UNIT = 300;          // UNIT = 1 倍票價
const ROUNDS = 8;
const BRUSH = 12;                       // 刮刀半徑（設計座標）
const ERODE = .55;                      // 每刮一次去掉的漆量
const KNOWN_AT = .55;                   // 該局區域有 55% 看得清楚就算「開出」；8 局全部開出即自動對獎
const SS = 2;                           // 刮漆畫布解析度倍數

/* 獎金結構（每 1,000 張的中獎張數，單張總獎金以 UNIT=300 計）— 中獎率 40.0%、RTP 80.0%、最高 100 倍
   30,000×1 15,000×1 6,000×2 3,000×3 1,500×6 1,200×10 900×18 600×97 300×262 */
const TABLE = [[100,1],[50,1],[20,2],[10,3],[5,6],[4,10],[3,18],[2,97],[1,262]];
const CELL_VALUES = [1,2,3,5,10,20,50,100];   // 每局印的獎金：300、600、900、1,500、3,000、6,000、15,000、30,000
const DECOY_W     = [24,22,18,12,8,6,4,3];
const PEARL_P = .22;                    // 可以用龍珠拆出總獎金時，使用龍珠的機率
const TIERS = [[10,'BIG WIN'],[20,'MEGA WIN'],[50,'SUPER WIN'],[100,'GRAND WIN']];
const PRIZE_CAP = {300:'THRHUN',600:'SIXHUN',900:'NINHUN',1500:'FTNHUN',3000:'THRTHO',6000:'SIXTHO',15000:'FTNTHO',30000:'THYTHO'};
/* 美術：預設為程式繪製的 SVG；之後把 Gemini 產生的 webp 放進 /home/claude/g7/assets/<key>.webp，build.sh 會自動換上 */

const S = {
  zh:{name:'龍虎鬥',ticket:'票價',left:'剩餘',top:'最高獎',scratchAll:'全部刮開',next:'下一張',openAll:'全部開獎',paytable:'獎金表',
      cont:'繼續',noBal:'餘額不足',prompt:'請先購買彩券',skip:'點擊畫面快轉',close:'關閉',pick:'選號購買',book:'整本購買',buyTitle:'購買彩券',
      search:'輸入 7 碼本號',sold:n=>`已售 ${n}/100`,sel:n=>`已選 ${n} 張 · ${fmt(n*PRICE)}`,buy:'購買',buyBook:'購買整本',
      bookDesc:'系統配發一本全新未售出的彩券，共 100 張，序號 000–099。',bookPrice:`100 張 · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'查無此本號',taken:c=>`${c} 已被其他玩家買走`,gotBook:c=>`已配發本號 ${c}`,noSel:'請先選擇序號',
      rules:'共 8 局。任一局 DRAGON 點數大於 TIGER 點數，即得該局獎金；刮出龍珠，該局獎金加倍。各局獎金可累計。',
      ptStruct:'單張總獎金（每 1,000 張）',ptNote:'單張總獎金是所有獲勝局獎金的總和，例如 1,200 = 600 + 600。',ptMax:'單張最高獎金為票價的 100 倍（30,000）。'},
  en:{name:'DRAGON VS TIGER',ticket:'TICKET',left:'LEFT',top:'TOP PRIZE',scratchAll:'SCRATCH ALL',next:'NEXT TICKET',openAll:'OPEN ALL',paytable:'PAYTABLE',
      cont:'CONTINUE',noBal:'Insufficient balance',prompt:'Buy a ticket to play',skip:'Tap to skip',close:'CLOSE',pick:'PICK TICKETS',book:'FULL BOOK',buyTitle:'BUY TICKETS',
      search:'Enter 7-digit book no.',sold:n=>`${n}/100 sold`,sel:n=>`${n} selected · ${fmt(n*PRICE)}`,buy:'BUY',buyBook:'BUY FULL BOOK',
      bookDesc:'You receive a brand-new, unsold book of 100 tickets, numbered 000–099.',bookPrice:`100 tickets · ${(100*PRICE).toLocaleString('en-US')}`,
      notFound:'Book not found',taken:c=>`${c} was just bought by another player`,gotBook:c=>`Book ${c} issued`,noSel:'Select ticket numbers first',
      rules:'8 rounds. If DRAGON beats TIGER in a round, win that round’s prize. A DRAGON PEARL doubles that round’s prize. All round prizes add up.',
      ptStruct:'Total prize per ticket (per 1,000 tickets)',ptNote:'A ticket total is the sum of all winning rounds, e.g. 1,200 = 600 + 600.',ptMax:'Max win per ticket: 100× the ticket price (30,000).'}
};

/* ---------- 程式繪製的預設美術（SVG） ---------- */
const svgURI = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
function spikes(cx, cy, n, r1, r2, sy = 1, rot = -Math.PI / 2) {
  const p = []; for (let i = 0; i < n * 2; i++) { const a = rot + i / (n * 2) * Math.PI * 2, r = i % 2 ? r1 : r2; p.push((cx + Math.cos(a) * r).toFixed(1) + ',' + (cy + Math.sin(a) * r * sy).toFixed(1)); }
  return p.join(' ');
}
const MEDAL_DEFS = `<linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3b8"/><stop offset=".5" stop-color="#d9a520"/><stop offset="1" stop-color="#6e4600"/></linearGradient>
  <radialGradient id="bgc" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#2c1a0c"/><stop offset="1" stop-color="#050302"/></radialGradient>`;
const MEDAL = `<circle cx="100" cy="100" r="95" fill="url(#bgc)" stroke="url(#gr)" stroke-width="7"/><circle cx="100" cy="100" r="86" fill="none" stroke="#d9a520" stroke-width="1.2" opacity=".55"/>`;
function dragonSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs>${MEDAL_DEFS}
  <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6c0"/><stop offset=".45" stop-color="#f2c230"/><stop offset="1" stop-color="#8a5a00"/></linearGradient>
  <radialGradient id="mn" cx=".5" cy=".5" r=".55"><stop offset=".55" stop-color="#ff4a2a"/><stop offset="1" stop-color="#7a0810"/></radialGradient>
  <radialGradient id="ey" cx=".4" cy=".4" r=".7"><stop offset="0" stop-color="#fff07a"/><stop offset=".6" stop-color="#ff7a00"/><stop offset="1" stop-color="#b01010"/></radialGradient></defs>
  ${MEDAL}
  <polygon points="${spikes(100, 106, 13, 58, 80, .95)}" fill="url(#mn)" stroke="#4a0006" stroke-width="2" stroke-linejoin="round"/>
  <g fill="none" stroke="url(#g)" stroke-width="7" stroke-linecap="round"><path d="M80 66C72 46 60 34 44 24M67 47L50 50M60 37L58 22"/><path d="M120 66C128 46 140 34 156 24M133 47L150 50M140 37L142 22"/></g>
  <path d="M100 52C126 52 144 66 146 88C147 102 141 112 148 126C154 140 142 156 122 158L78 158C58 156 46 140 52 126C59 112 53 102 54 88C56 66 74 52 100 52Z" fill="url(#g)" stroke="#4a3000" stroke-width="2.5"/>
  <path d="M84 66Q100 57 116 66M87 76Q100 68 113 76M90 85Q100 79 110 85" fill="none" stroke="#a07000" stroke-width="2"/>
  <path d="M58 93Q74 77 93 88M142 93Q126 77 107 88" fill="none" stroke="#4a3000" stroke-width="5" stroke-linecap="round"/>
  <path d="M63 101Q78 88 93 99Q80 111 63 101Z" fill="url(#ey)" stroke="#2a1000" stroke-width="2"/><ellipse cx="80" cy="100" rx="2.2" ry="6.5" fill="#120000"/>
  <path d="M137 101Q122 88 107 99Q120 111 137 101Z" fill="url(#ey)" stroke="#2a1000" stroke-width="2"/><ellipse cx="120" cy="100" rx="2.2" ry="6.5" fill="#120000"/>
  <path d="M73 124Q100 111 127 124Q131 140 118 147L82 147Q69 140 73 124Z" fill="#ffe27a" stroke="#4a3000" stroke-width="2"/>
  <path d="M86 129q6-7 11 2M114 129q-6-7-11 2" stroke="#4a3000" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M80 147Q100 157 120 147" stroke="#5a0008" stroke-width="3" fill="none"/>
  <path d="M86 148l3 9 3-8M114 148l-3 9-3-8" fill="#fffbe8" stroke="#4a3000" stroke-width="1"/>
  <path d="M73 133C47 137 30 151 27 177M127 133C153 137 170 151 173 177" fill="none" stroke="url(#g)" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M90 157Q100 186 110 157Z" fill="#ff4a2a" stroke="#4a0006" stroke-width="1.5"/></svg>`;
}
function tigerSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs>${MEDAL_DEFS}
  <radialGradient id="tf" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#ffbd5a"/><stop offset=".7" stop-color="#e8741a"/><stop offset="1" stop-color="#9a400a"/></radialGradient></defs>
  ${MEDAL}
  <path d="M46 66Q36 30 68 38Q75 52 72 62Z" fill="url(#tf)" stroke="#2a1000" stroke-width="2.5"/><path d="M52 60Q48 42 64 45Q67 53 65 59Z" fill="#f8e6d0"/>
  <path d="M154 66Q164 30 132 38Q125 52 128 62Z" fill="url(#tf)" stroke="#2a1000" stroke-width="2.5"/><path d="M148 60Q152 42 136 45Q133 53 135 59Z" fill="#f8e6d0"/>
  <path d="M100 40C141 40 163 62 165 96C167 128 147 156 121 166L100 173L79 166C53 156 33 128 35 96C37 62 59 40 100 40Z" fill="url(#tf)" stroke="#2a1000" stroke-width="2.5"/>
  <path d="M100 110C121 108 147 117 151 133C141 154 119 167 100 169C81 167 59 154 49 133C53 117 79 108 100 110Z" fill="#fff6e6"/>
  <g stroke="#140a04" stroke-width="5" stroke-linecap="round" fill="none"><path d="M84 56H116M86 68H114M84 80H116M100 56V80"/></g>
  <g fill="#140a04"><path d="M37 86Q56 88 66 98Q52 96 38 98Z"/><path d="M40 112Q58 108 70 114Q54 120 44 124Z"/><path d="M163 86Q144 88 134 98Q148 96 162 98Z"/><path d="M160 112Q142 108 130 114Q146 120 156 124Z"/>
  <path d="M62 50Q70 62 66 74Q60 62 56 54Z"/><path d="M138 50Q130 62 134 74Q140 62 144 54Z"/></g>
  <path d="M60 101Q74 88 89 99Q76 110 60 101Z" fill="#cfe24a" stroke="#140a04" stroke-width="2.5"/><ellipse cx="75" cy="100" rx="3" ry="6" fill="#0a0602"/>
  <path d="M140 101Q126 88 111 99Q124 110 140 101Z" fill="#cfe24a" stroke="#140a04" stroke-width="2.5"/><ellipse cx="125" cy="100" rx="3" ry="6" fill="#0a0602"/>
  <path d="M89 117H111L100 129Z" fill="#d86a6a" stroke="#2a1000" stroke-width="2" stroke-linejoin="round"/>
  <path d="M100 129V137M100 137Q90 147 79 141M100 137Q110 147 121 141" stroke="#2a1000" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <g fill="#2a1000"><circle cx="82" cy="132" r="1.6"/><circle cx="76" cy="137" r="1.6"/><circle cx="118" cy="132" r="1.6"/><circle cx="124" cy="137" r="1.6"/></g>
  <g stroke="#fff6e6" stroke-width="1.6" stroke-linecap="round"><path d="M70 136L42 132M70 141L44 146M130 136L158 132M130 141L156 146"/></g></svg>`;
}
function pearlSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>
  <radialGradient id="p" cx=".38" cy=".35" r=".68"><stop offset="0" stop-color="#ffffff"/><stop offset=".33" stop-color="#fff1a8"/><stop offset=".75" stop-color="#ffb21e"/><stop offset="1" stop-color="#c25a00"/></radialGradient>
  <radialGradient id="h" cx=".5" cy=".5" r=".5"><stop offset=".5" stop-color="#ffc83c" stop-opacity=".7"/><stop offset="1" stop-color="#ff7800" stop-opacity="0"/></radialGradient></defs>
  <circle cx="50" cy="50" r="49" fill="url(#h)"/>
  <polygon points="${spikes(50, 50, 9, 31, 44, 1, -Math.PI / 2)}" fill="#ff8a1e" opacity=".85"/>
  <polygon points="${spikes(50, 50, 9, 30, 39, 1, -Math.PI / 2 + .35)}" fill="#ffd23a" opacity=".9"/>
  <circle cx="50" cy="50" r="28" fill="url(#p)" stroke="#a04a00" stroke-width="1.5"/>
  <path d="M40 47C44 34 63 36 62 49C61 58 50 62 46 56" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" stroke-linecap="round"/>
  <ellipse cx="41" cy="38" rx="7" ry="4" fill="#fff" opacity=".85"/></svg>`;
}
function emblemSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><g fill="none" stroke="#e8b84a" stroke-width="1.6" stroke-linecap="round">
  <path d="M10 70c12-18 38-18 42 0c3 12-12 17-17 7c-3-7 6-10 9-5"/><path d="M66 30c12-18 38-18 42 0c3 12-12 17-17 7c-3-7 6-10 9-5"/>
  <path d="M60 96c8-10 24-10 26 0M4 22c8-10 24-10 26 0"/></g></svg>`;
}
const DEF_ART = { dragon: dragonSVG, tiger: tigerSVG, pearl: pearlSVG, bg_emblem: emblemSVG };
for (const k in IMG) if (IMG[k].startsWith('{{')) IMG[k] = svgURI(DEF_ART[k]());

/* ---------- RNG / outcome ---------- */
let rng = Math.random; const rnd = () => rng();
const ri  = n => Math.floor(rnd() * n);
const pickW = arr => { let s = 0; for (const a of arr) s += a[1]; let r = rnd() * s; for (const a of arr) { if ((r -= a[1]) < 0) return a[0]; } return arr[arr.length-1][0]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function drawTotal() { let r = ri(1000); for (const [t, n] of TABLE) { if ((r -= n) < 0) return t; } return 0; }
function decompose(S, k) {
  if (k === 0) return S === 0 ? [] : null;
  const memo = new Set();
  const go = (rem, c) => {
    if (c === 1) return CELL_VALUES.includes(rem) ? [rem] : null;
    const key = rem + '|' + c; if (memo.has(key)) return null;
    for (const v of shuffle(CELL_VALUES.filter(v => v <= rem - (c - 1)))) { const r = go(rem - v, c - 1); if (r) return [v, ...r]; }
    memo.add(key); return null;
  };
  return go(S, k);
}
/* 總獎金可拆的方式：[勝局數 k, 是否含龍珠]；龍珠局的獎金 ×2，最多 3 局獲勝 */
const FEAS = {};
const pearlFits = (S, k) => CELL_VALUES.filter(p => 2 * p <= S && decompose(S - 2 * p, k - 1));
function options(S) {
  if (FEAS[S]) return FEAS[S];
  const o = [];
  for (const k of [1, 2, 3]) { if (decompose(S, k)) o.push([k, false]); if (pearlFits(S, k).length) o.push([k, true]); }
  return FEAS[S] = o;
}
function generateTicket(serial) {
  const total = drawTotal();
  const wins = [];                         // { prize, pearl }
  if (total > 0) {
    const opts = options(total), withP = opts.filter(o => o[1]), noP = opts.filter(o => !o[1]);
    const usePearl = withP.length > 0 && (!noP.length || rnd() < PEARL_P);
    const pool = usePearl ? withP : noP, KW = { 1: 45, 2: 35, 3: 20 };
    const k = pickW(pool.map(o => [o[0], KW[o[0]]]));
    if (usePearl) {
      const ps = pearlFits(total, k), p = ps[ri(ps.length)];
      wins.push({ prize: p, pearl: true });
      for (const v of decompose(total - 2 * p, k - 1)) wins.push({ prize: v, pearl: false });
    } else for (const v of decompose(total, k)) wins.push({ prize: v, pearl: false });
  }
  const decoy = CELL_VALUES.map((v, i) => [v, DECOY_W[i]]);
  const slots = shuffle([...Array(ROUNDS).keys()]);
  const spec = Array(ROUNDS);
  wins.forEach((w, i) => spec[slots[i]] = { ...w, win: true });
  for (let i = 0; i < ROUNDS; i++) if (!spec[i]) spec[i] = { prize: pickW(decoy), pearl: false, win: false };
  // 點數 1–30；同一張卡龍的點數彼此不重複、虎的點數彼此不重複；永遠不會平手
  for (let tries = 0; tries < 400; tries++) {
    const ud = new Set(), ut = new Set(); let ok = true;
    for (const [ri0, r] of spec.entries()) {
      let d = null, t = null, found = false;
      for (let a = 0; a < 60 && !found; a++) {
        t = 1 + ri(30);
        if (ut.has(t)) continue;
        if (r.pearl) { d = null; found = true; break; }
        if (r.win) { if (t >= 30) continue; d = t + 1 + ri(30 - t); }       // 龍 > 虎
        else { if (t <= 1) continue; d = rnd() < (ri0 === 0 ? .85 : .5) ? t - 1 : 1 + ri(t - 1); }   // 龍 < 虎；多半只差 1 點（第一局更高）
        if (!ud.has(d)) found = true;
      }
      if (!found) { ok = false; break; }
      r.d = d; r.t = t; ut.add(t); if (d != null) ud.add(d);
    }
    if (ok) break;
  }
  return { rounds: spec, total, serial, known: {}, hit: {}, done: false };
}


function setRng(r) { rng = r; }
export { PRICE, UNIT, generateTicket, setRng };
