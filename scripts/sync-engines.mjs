// 從 dopeslot repo 的遊戲頁抽出數學引擎（const ENGINE = (() => {...})();）與購買特色（const BUYS = [...];），
// 存成 lib/engines/<dir>.js 給伺服器算結果。官網改了遊戲數學就重跑：node scripts/sync-engines.mjs ../dopeslot
import fs from 'node:fs';
const root = process.argv[2] || '../dopeslot';
const GAMES = ['g1', 'g2', 'g3', 'luckylamb', 'catgirls', 'dragonpalace'];
for (const dir of GAMES) {
  const html = fs.readFileSync(`${root}/${dir}/index.html`, 'utf8');
  const a = html.indexOf('const ENGINE = (() => {');
  const b = html.indexOf('\n})();', a);
  if (a < 0 || b < 0) throw new Error(dir + ': 找不到 ENGINE');
  const engine = html.slice(a, b + 6);
  const c = html.indexOf('const BUYS = [');
  const d = html.indexOf('];', c);
  const buys = c >= 0 ? html.slice(c, d + 2) : 'const BUYS = [];';
  const out = `// 由 dopeslot/${dir}/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\n${engine}\n${buys}\nexport { ENGINE, BUYS };\n`;
  fs.writeFileSync(`lib/engines/${dir}.js`, out);
  console.log(dir, out.length);
}

// 皇冠水果盤：遊戲頁沒有 ENGINE 物件，直接抽「輪帶＋賠率＋算分」那一段
{
  const html = fs.readFileSync(`${root}/crownfruit/index.html`, 'utf8');
  const a = html.indexOf("const SYMS='COMBWST';"), b = html.indexOf('function randStops()', a);
  if (a < 0 || b < 0) throw new Error('crownfruit: 找不到引擎');
  const body = html.slice(a, b).replace(/^const LCOL=.*\n/m, '').replace(/^const rint=.*\n/m, '');
  const out = `// 由 dopeslot/crownfruit/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\n${body}const ENGINE = { STRIPS, PAY, ANY7, NL, LINES, gridOf, evalGrid };\nconst BUYS = [];\nexport { ENGINE, BUYS };\n`;
  fs.writeFileSync('lib/engines/crownfruit.js', out);
  console.log('crownfruit', out.length);
}

// 超7水果：抽「權重＋賠率＋算分＋抽盤面」那一段，亂數改成可以從外面給（rng）；再加上「一局」的寫法（含 FEVER 計數與送局）
{
  const html = fs.readFileSync(`${root}/super7/index.html`, 'utf8');
  const a = html.indexOf("const SYMS='COMBWYRUS';"), b = html.indexOf('/* ================= 狀態', a);
  if (a < 0 || b < 0) throw new Error('super7: 找不到引擎');
  const body = html.slice(a, b).replace(/^const (LCOL|LNAME)=.*\n/mg, '').replace(/Math\.random\(\)/g, 'rng()');
  if (!/function pickGrid\(force\)/.test(body) || !/const FV_C=\d+,FV_B=\d+;/.test(body)) throw new Error('super7: 引擎寫法變了');
  const out = `// 由 dopeslot/super7/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\nlet rng = Math.random;\n${body}
// 一局＝付費的一轉；三荔枝／三鈴鐺連線各自倒數，數到 0 送一轉（同一注），送的那一轉不倒數。
// st＝{ fc, fb }（這個押注目前的計數，會被改）。贏分用押注 8（每線 1）算成整數再除回倍數。
const STATE0 = () => ({ fc: FV_C, fb: FV_B });
function playRound(r, st) {
  rng = r;
  const g = pickGrid(null), res = evalGrid(g, 8);
  let trig = null;
  if (res.c3 && --st.fc <= 0) { trig = 'C'; st.fc = FV_C; }
  if (res.b3 && --st.fb <= 0) { trig = trig || 'B'; st.fb = FV_B; }
  let free = null, fw = 0;
  if (trig) { free = pickGrid(null); fw = evalGrid(free, 8).win; }
  const rows = (x) => x.map((row) => row.join(''));
  return { g: rows(g), win: res.win / 8, trig, free: free && rows(free), fwin: fw / 8, fc: st.fc, fb: st.fb, total: (res.win + fw) / 8 };
}
const ENGINE = { LINES, FV_C, FV_B, evalGrid, pickGrid, playRound, STATE0 };
const BUYS = [];
export { ENGINE, BUYS };
`;
  fs.writeFileSync('lib/engines/super7.js', out);
  console.log('super7', out.length);
}

// 夜上海：數學核心本來就是獨立檔（shanghai/engine.js），整份拿來，再加上「一局」的寫法（把潛入行動每一轉記下來，遊戲頁照著演）
{
  const src = fs.readFileSync(`${root}/shanghai/engine.js`, 'utf8');
  const a = src.indexOf('const SH = (() => {'), b = src.indexOf('\n})();', a);
  if (a < 0 || b < 0 || !/function feature\(r, mode\)/.test(src)) throw new Error('shanghai: 引擎寫法變了');
  const out = `// 由 dopeslot/shanghai/engine.js 自動抽出（scripts/sync-engines.mjs），不要手改\n${src.slice(a, b + 6)}
// 整段潛入行動，跟 SH.feature 同一套流程（遊戲頁 feature() 也是這樣走），差別只在把每一轉記下來
function featureRec(r, mode) {
  const C = SH.C; let scene = mode === 'b500' ? 2 : 0, lives = mode === 'b500' ? 5 : 3, keys = 0, total = 0, n = 0; const spins = [];
  while (lives > 0 && n < C.maxSpins) {
    n++; const s = SH.free(r, scene, mode); total += s.win; s.scene = scene; spins.push(s);
    if (s.alarm) lives--;
    if (s.key && ++keys >= C.keysPer) { keys = 0; if (scene < 2) scene++; else { const j = SH.jackpot(r); s.jack = [j[0], j[1]]; total += j[1]; if (mode !== 'b500') break; } }
  }
  return { mode, spins, total };
}
// 一局：沒買＝主遊戲一轉，密碼集滿 4 個進潛入行動；買＝直接進潛入行動。st＝{ cip }（這個押注收集到的密碼數，會被改）
const STATE0 = () => ({ cip: 0 });
function playRound(r, mode, st) {
  let base = null, feat = null, total = 0, fmode = mode;
  if (!mode) { base = SH.base(r); total += base.win; if (base.cipher && ++st.cip >= 4) { st.cip = 0; fmode = 'n'; } }
  if (fmode) { feat = featureRec(r, fmode); total += feat.total; }
  return { base, cip: st.cip, feat, total };
}
// 這一局實際派多少點（押注 B）：每一轉各自四捨五入到 0.01 點再加總，跟遊戲頁一轉一轉加上去的數字完全一樣
function payFor(round, B) {
  const c = (x) => Math.round(x * B * 100); let cents = 0;
  if (round.base) cents += c(round.base.win);
  if (round.feat) for (const s of round.feat.spins) { cents += c(s.win); if (s.jack) cents += c(s.jack[1]); }
  return cents / 100;
}
const ENGINE = { SH, featureRec, playRound, payFor, STATE0 };
const BUYS = [{ x: 100, mode: 'b100' }, { x: 500, mode: 'b500' }];
export { ENGINE, BUYS };
`;
  fs.writeFileSync('lib/engines/shanghai.js', out);
  console.log('shanghai', out.length);
}

// 彩票（刮刮樂）7 款：抽「票價、獎金表、出票」那一段（const PRICE 到「本號」之前），亂數改成可以從外面給；內嵌圖檔那一行太大、伺服器用不到，拿掉
for (const dir of ['g5', 'g6', 'g7', 'g8', 'jackenpoy', 'instant4d', 'crossword']) {
  const html = fs.readFileSync(`${root}/${dir}/index.html`, 'utf8');
  const a = html.indexOf('const PRICE = '), b = html.indexOf('/* ---------- 本號', a);
  if (a < 0 || b < 0) throw new Error(dir + ': 找不到票價或本號段');
  const all = html.slice(a, b).split('\n'), lines = all.filter((l) => l.length <= 5000);
  let body = lines.join('\n');
  const n0 = body.length;
  body = body.replace('const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;', 'let rng = Math.random; const rnd = () => rng();');
  if (body.length === n0 || !/function generateTicket\(serial\)/.test(body)) throw new Error(dir + ': 出票寫法變了');
  const out = `// 由 dopeslot/${dir}/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\n${all.length !== lines.length ? "const IMG = new Proxy({}, { get: () => '' }); // 圖檔在伺服器用不到\n" : ''}${body}\nfunction setRng(r) { rng = r; }\nexport { PRICE, UNIT, generateTicket, setRng };\n`;
  fs.writeFileSync(`lib/engines/sc_${dir}.js`, out);
  console.log('sc_' + dir, out.length);
}


// 賓果：抽「每注金額、倍數、獎金表」與「結算、算注金」兩段（開獎與水庫在 lib/lt-engines.js）
{
  const html = fs.readFileSync(`${root}/bingo/index.html`, 'utf8');
  const a = html.indexOf('const UNIT = 25'), a2 = html.indexOf('const SUPER_X', a), s = html.indexOf('function settle(tk, draw)'), e = html.indexOf('/* 水庫', s);
  if (a < 0 || a2 < 0 || s < 0 || e < 0) throw new Error('bingo: 找不到引擎');
  const out = `// 由 dopeslot/bingo/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\n${html.slice(a, html.indexOf('\n', a2) + 1)}${html.slice(s, e)}export { UNIT, CAP, MULTS, PERIODS, PAY, SUPER_X, BS_X, settle, costOf };\n`;
  fs.writeFileSync('lib/engines/lt_bingo.js', out);
  console.log('lt_bingo', out.length);
}

// 超多彩：整個 ENGINE（水庫由伺服器用 setPool／pool 接手）
{
  const html = fs.readFileSync(`${root}/superlotto/index.html`, 'utf8');
  const a = html.indexOf('const ENGINE = (() => {'), b = html.indexOf('\n})();', a);
  if (a < 0 || b < 0 || !/setPool: p => \{ POOL = p; \}/.test(html.slice(a, b))) throw new Error('superlotto: 找不到 ENGINE');
  const out = `// 由 dopeslot/superlotto/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\n${html.slice(a, b + 6)}\nexport { ENGINE };\n`;
  fs.writeFileSync('lib/engines/lt_superlotto.js', out);
  console.log('lt_superlotto', out.length);
}

// 越南建設彩：抽「數學」那一段（票價、獎項表、水庫、配開獎表），亂數與水庫改成可以從外面給
{
  const html = fs.readFileSync(`${root}/vnlottery/index.html`, 'utf8');
  const a = html.indexOf('const PRICE = 20, BASE = 2000000;'), b = html.indexOf('/* ---------- 號碼與期別 ---------- */', a);
  if (a < 0 || b < 0) throw new Error('vnlottery: 找不到數學段');
  let body = html.slice(a, b);
  const n0 = body.length;
  body = body.replace('const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;', 'let rng = Math.random; const rnd = () => rng();');
  if (body.length === n0 || !/function settleBuy\(items\)/.test(body) || !/\nlet POOL;/.test(body)) throw new Error('vnlottery: 數學寫法變了');
  const out = `// 由 dopeslot/vnlottery/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\n${body}\nfunction setRng(r) { rng = r; }\nfunction setPool(p) { POOL = p; }\nfunction getPool() { return POOL; }\nexport { PRICE, TIERS, T, LINES, settleBuy, evaluate, setRng, setPool, getPool };\n`;
  fs.writeFileSync('lib/engines/lt_vnlottery.js', out);
  console.log('lt_vnlottery', out.length);
}

// 賭場桌遊（百家樂、免佣百家樂、龍虎、輪盤、魚蝦蟹）：規則檔本來就是純函式，整份照抄
{
  const src = fs.readFileSync(`${root}/casino/logic.js`, 'utf8');
  if (!/export const BAC = /.test(src) || !/export const tierOf = /.test(src)) throw new Error('casino/logic.js: 寫法變了');
  const out = `// 由 dopeslot/casino/logic.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}`;
  fs.writeFileSync('lib/engines/tb_logic.js', out);
  console.log('tb_logic', out.length);
}

// 21 點（Blackjack、Free Bet、Spanish 21）：引擎檔整份照抄，只把「補牌時抽亂數」改成可以從外面給（伺服器用加密亂數）
{
  const src = fs.readFileSync(`${root}/blackjack/engine.js`, 'utf8');
  const a = 'export const HOUSE = { k: 0, rtp: 99.7 };', b = '&& Math.random() < HOUSE.k)';
  if (!src.includes(a) || !src.includes(b) || !/export function result\(hand, dealer\)/.test(src)) throw new Error('blackjack/engine.js: 寫法變了');
  const out = `// 由 dopeslot/blackjack/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src.replace(a, 'export const HOUSE = { k: 0, rtp: 99.7, rand: Math.random };').replace(b, '&& HOUSE.rand() < HOUSE.k)')}`;
  fs.writeFileSync('lib/engines/bj_engine.js', out);
  console.log('bj_engine', out.length);
}

// 賽馬、賽艇、賽車：賽事引擎整份照抄（比賽結果的種子由 OP.seed 給，伺服器用保密的種子）
for (const [dir, name] of [['g4', 'rc_horse'], ['boatrace', 'rc_boat'], ['racing', 'rc_car']]) {
  const src = fs.readFileSync(`${root}/${dir}/engine.js`, 'utf8');
  if (!src.includes('export const OP = { seed: null };') || !src.includes('export function resetPlans()') || !/export function hourPlan\(hourKey\)/.test(src) || !/export function betWins\(race, type, sel\)/.test(src) || !/export function locate\(nowMs\)/.test(src)) throw new Error(`${dir}/engine.js: 寫法變了`);
  const out = `// 由 dopeslot/${dir}/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}`;
  fs.writeFileSync(`lib/engines/${name}.js`, out);
  console.log(name, out.length);
}


// 小遊戲（小瑪莉、夜市小鋼珠、戳戳樂）：抽數學引擎那一段（const X = (() => {...})();），包成 make(rtp)：
// 不給 rtp 就是官網的水位；後台設了目標 RTP 就用那個數字重算機率（三款的機率本來就是從 RTP 反推的）
for (const [dir, name, v] of [['littlemary', 'mn_mary', 'MARY'], ['pinball', 'mn_pin', 'PIN'], ['poke', 'mn_poke', 'POKE']]) {
  const html = fs.readFileSync(`${root}/${dir}/index.html`, 'utf8');
  const a = html.indexOf(`const ${v} = (() => {`), b = html.indexOf('\n})();', a);
  if (a < 0 || b < 0) throw new Error(dir + ': 找不到引擎');
  let body = html.slice(a, b + 6);
  const m = body.match(/const RTP = (0\.\d+)/);
  if (!m || body.match(/const RTP = /g).length !== 1) throw new Error(dir + ': 引擎的 RTP 寫法變了');
  body = body.replace(/const RTP = (0\.\d+)/, 'const RTP = RTP_IN == null ? $1 : RTP_IN');
  if (/document\.|window\.|localStorage/.test(body)) throw new Error(dir + ': 引擎裡有畫面的東西');
  const out = `// 由 dopeslot/${dir}/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\nexport const BASE_RTP = ${m[1]};\nexport function make(RTP_IN) {\n${body}\nreturn ${v};\n}\n`;
  fs.writeFileSync(`lib/engines/${name}.js`, out);
  console.log(name, out.length);
}

// 夢幻娃娃機：抽「數學模型」那一段的常數（娃娃倍數、關卡、隱藏版、保夾模式的參數、對準判定）。
// 獎池、連續沒中、關卡進度在信用盤是伺服器在管（lib/cl-engines.js），所以只拿常數，不拿畫面那份的開獎函式。
{
  const html = fs.readFileSync(`${root}/claw/index.html`, 'utf8');
  const a = html.indexOf('// ================= 數學模型 ================='), b = html.indexOf('window.__math = ', a);
  if (a < 0 || b < 0) throw new Error('claw: 找不到數學模型');
  const body = html.slice(a, b).trimEnd();
  const names = ['BETS', 'TARGET', 'BASE', 'HIDDEN', 'HID_K', 'HID_PMAX', 'MISS_LO', 'MISS_HI', 'CAP_BUY', 'CAP_FREE', 'BUY_ROWS', 'KINDS', 'STAGES', 'ACC_FULL', 'ACC_MAX', 'ACC_MIN', 'accOf', 'BUY_COST', 'BUY_SEC', 'BUY_C', 'BUY_PMAX', 'PLAY_SEC'];
  for (const n of names) if (!new RegExp(`\\b${n}\\b`).test(body)) throw new Error('claw: 數學模型少了 ' + n);
  const out = `// 由 dopeslot/claw/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\nexport function make() {\nconst L = (zh) => zh, store = { get: (k, d) => d, set() {} }, window = {};\n${body}\nreturn { ${names.join(', ')} };\n}\n`;
  fs.writeFileSync('lib/engines/cl_claw.js', out);
  console.log('cl_claw', out.length);
}

// 3D 骰寶：引擎是獨立檔（sicbo/engine.js），照抄
{
  const src = fs.readFileSync(`${root}/sicbo/engine.js`, 'utf8');
  if (!/export function make\(RTP_IN\)/.test(src) || !/export const AREAS = \{\}/.test(src) || /document\.|window\.|localStorage/.test(src)) throw new Error('sicbo/engine.js: 寫法變了');
  const out = `// 由 dopeslot/sicbo/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}`;
  fs.writeFileSync('lib/engines/mn_sicbo.js', out);
  console.log('mn_sicbo', out.length);
}

// 雷電 Plinko：引擎是獨立檔（plinko/engine.js），照抄
{
  const src = fs.readFileSync(`${root}/plinko/engine.js`, 'utf8');
  if (!/export function make\(RTP_IN\)/.test(src) || !/export const PAY = \{\}/.test(src) || /document\.|window\.|localStorage/.test(src)) throw new Error('plinko/engine.js: 寫法變了');
  const out = `// 由 dopeslot/plinko/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}`;
  fs.writeFileSync('lib/engines/mn_plinko.js', out);
  console.log('mn_plinko', out.length);
}

// 黃金推幣機：引擎是獨立檔（pusher/engine.js），照抄
{
  const src = fs.readFileSync(`${root}/pusher/engine.js`, 'utf8');
  if (!/export function make\(RTP_IN\)/.test(src) || !/export const TABLE = \[/.test(src) || /document\.|window\.|localStorage/.test(src)) throw new Error('pusher/engine.js: 寫法變了');
  const out = `// 由 dopeslot/pusher/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}`;
  fs.writeFileSync('lib/engines/mn_pusher.js', out);
  console.log('mn_pusher', out.length);
}

// Gummie Party 三消老虎機：引擎是獨立檔（gummie/engine.js），照抄，再補上信用盤要的 BUYS／ENGINE（固定用 96% 版，後台 RTP 用重開調）
{
  const src = fs.readFileSync(`${root}/gummie/engine.js`, 'utf8');
  if (!/export function make\(RTP_IN, opts = \{\}\)/.test(src) || !/export const BUY_COST = 100;/.test(src) || /document\.|window\.|localStorage/.test(src)) throw new Error('gummie/engine.js: 寫法變了');
  const out = `// 由 dopeslot/gummie/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}\n// ---- 信用盤 ----\nexport const ENGINE = { M: make(BASE_RTP) };\nexport const BUYS = [{ x: BUY_COST, name: '免費遊戲' }];\n`;
  fs.writeFileSync('lib/engines/gummie.js', out);
  console.log('gummie', out.length);
}

// 雷神鍛造廠（鐵砧 29 格相連消除＋重鑄）：引擎是獨立檔（forge/engine.js），照抄，再補上信用盤要的 BUYS／ENGINE（固定用 96% 版，後台 RTP 用重開調）
{
  const src = fs.readFileSync(`${root}/forge/engine.js`, 'utf8');
  if (!/export function play\(rnd, \{ rtp = BASE_RTP/.test(src) || !/export function replay\(ev/.test(src) || !/export const BUY_COST = 100;/.test(src) || /document\.|window\.|localStorage/.test(src)) throw new Error('forge/engine.js: 寫法變了');
  const out = `// 由 dopeslot/forge/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}\n// ---- 信用盤 ----\nexport const ENGINE = { play, buy, evOf, replay };\nexport const BUYS = [{ x: BUY_COST, name: '免費遊戲' }];\n`;
  fs.writeFileSync('lib/engines/forge.js', out);
  console.log('forge', out.length);
}

// 平溪天燈（飆倍數）：引擎是獨立檔（lantern/engine.js），照抄
{
  const src = fs.readFileSync(`${root}/lantern/engine.js`, 'utf8');
  if (!/export function make\(RTP_IN\)/.test(src) || !/export const MAX_MULT = /.test(src) || /document\.|window\.|localStorage/.test(src)) throw new Error('lantern/engine.js: 寫法變了');
  const out = `// 由 dopeslot/lantern/engine.js 照抄（scripts/sync-engines.mjs），不要手改\n${src}`;
  fs.writeFileSync('lib/engines/mn_lantern.js', out);
  console.log('mn_lantern', out.length);
}
