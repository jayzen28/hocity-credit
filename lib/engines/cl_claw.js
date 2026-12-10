// 由 dopeslot/claw/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
export function make() {
const L = (zh) => zh, store = { get: (k, d) => d, set() {} }, window = {};
// ================= 數學模型 =================
const BETS = [10, 50, 100, 200, 300, 500, 1000, 2000, 3000];
// 回收結構：下爪直接夾中只發 BASE（手動 75%、自動 72%），目標 TARGET 與 BASE 的差額進「隱藏版獎池」。
// 隱藏版加倍、保夾模式裡的派彩、安慰獎都從獎池支出；池不夠付就不出。正式版獎池在伺服器，試玩版存在瀏覽器。
const TARGET = .94, BASE = { m: .75, a: .72 }, HIDDEN = [[2, 50], [3, 30], [5, 15], [10, 5]], HID_K = 40;   // HID_K：池額度達獎金的 HID_K 倍時隱藏版機率到頂
const HID_PMAX = .5, MISS_LO = 20, MISS_HI = 30, FREE_NEED = 20, CAP_BUY = 300, CAP_FREE = 60;               // 以押注倍數計
const BUY_ROWS = [[3, ['dragon', 'panda', 'lion', 'elephant']], [4, ['unicorn', 'elephant', 'dragon']], [5, ['kitten', 'bear', 'unicorn']], [4, ['bunny', 'penguin', 'kitten', 'bear']], [4, ['bunny', 'penguin', 'kitten']]];
const buyRows = () => BUY_ROWS.map(([n, ids]) => Array.from({ length: n }, () => ids[Math.floor(rnd() * ids.length)]).join(' '));
// 娃娃：倍數越高體型越大、越容易滑落
const KINDS = [
  { id: 'bunny', nm: L('小兔', 'Bunny'), f: 'bunny.glb', m: 2, h: .50 }, { id: 'penguin', nm: L('企鵝', 'Penguin'), f: 'penguin.glb', m: 3, h: .53 },
  { id: 'kitten', nm: L('虎斑貓', 'Tabby'), f: 'kitten.glb', m: 5, h: .56 }, { id: 'bear', nm: L('泰迪熊', 'Teddy'), f: 'bear.glb', m: 8, h: .62 },
  { id: 'unicorn', nm: L('獨角獸', 'Unicorn'), f: 'unicorn.glb', m: 20, h: .70 }, { id: 'elephant', nm: L('天使小象', 'Angel Elephant'), f: 'elephant.glb', m: 30, h: .78 },
  { id: 'dragon', nm: L('金龍', 'Gold Dragon'), f: 'dragon.glb', m: 50, h: .88 }, { id: 'panda', nm: L('鑽石熊貓', 'Diamond Panda'), f: 'panda.glb', m: 88, h: 1.0 },
  { id: 'lion', nm: L('皇冠獅王', 'Lion King'), f: 'lion.glb', m: 188, h: 1.18 }];
// 關卡：分數 = 夾中娃娃的獎金倍數（隱藏版以加倍後計），達到 goal 即過關；最後一關過關贈送一次保夾模式
const STAGES = [
  { goal: 10, rows: ['bear', 'kitten kitten', 'penguin penguin penguin', 'bunny bunny', 'bunny bunny'] },
  { goal: 20, rows: ['unicorn', 'bear bear', 'kitten kitten kitten', 'penguin penguin penguin', 'bunny bunny bunny'] },
  { goal: 30, rows: ['elephant unicorn unicorn', 'bear bear bear', 'kitten kitten kitten kitten', 'penguin penguin penguin', 'bunny bunny'] },
  { goal: 50, rows: ['dragon panda elephant', 'unicorn unicorn', 'bear bear bear bear', 'kitten kitten kitten', 'penguin penguin penguin'] },
  { goal: 80, rows: ['panda lion panda', 'dragon dragon elephant elephant', 'unicorn unicorn unicorn unicorn bear', 'bear bear bear bear', 'kitten kitten kitten kitten'] },
  { goal: 100, bonus: true, rows: ['panda panda panda', 'dragon dragon dragon elephant elephant', 'unicorn unicorn unicorn unicorn', 'bear bear bear bear bear', 'kitten kitten kitten'] }];
const ACC_FULL = .14, ACC_MAX = .34, ACC_MIN = .4;              // 對準半徑：正中 / 可夾範圍 / 邊緣機率比例
const accOf = d => d <= ACC_FULL ? 1 : d <= ACC_MAX ? 1 - (1 - ACC_MIN) * (d - ACC_FULL) / (ACC_MAX - ACC_FULL) : 0;
const BUY_COST = 100, BUY_SEC = 90, BUY_C = 6.2, BUY_PMAX = .9, BUY_CONSOLE = 8, PLAY_SEC = 30;   // 保夾：每次下爪期望值 BUY_C 倍押注
const rnd = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
const loseType = k => rnd() < Math.min(.9, .4 + .06 * KINDS.indexOf(k)) ? 'slip' : 'near';
function drawOutcome(k, acc, mode) { if (acc <= 0) return 'empty'; return rnd() < BASE[mode] / k.m * acc ? 'win' : loseType(k); }
function drawBuy(k, acc) { if (acc <= 0) return 'empty'; return rnd() < Math.min(BUY_PMAX, BUY_C / k.m) * acc ? 'win' : loseType(k); }
// 獎池
const POOL = { v: 0, load() { this.v = Math.max(0, +store.get('clawpool', 0) || 0); }, save() { store.set('clawpool', Math.round(this.v)); }, add(x) { if (OP) return; this.v += x; this.save(); }, take(x) { if (OP) return; this.v = Math.max(0, this.v - x); this.save(); } };
// 隱藏版：池越滿越常出；只在付得起加倍差額時出
function drawHidden(prize) { if (window.__hid) { const k = window.__hid; window.__hid = 0; return k; } const ok = HIDDEN.filter(([k]) => (k - 1) * prize <= POOL.v); if (!ok.length) return 1;
  if (rnd() >= Math.min(HID_PMAX, POOL.v / (HID_K * prize))) return 1; let r = rnd() * ok.reduce((a, b) => a + b[1], 0); for (const [k, w] of ok) { if ((r -= w) < 0) return k; } return ok[0][0]; }
return { BETS, TARGET, BASE, HIDDEN, HID_K, HID_PMAX, MISS_LO, MISS_HI, CAP_BUY, CAP_FREE, BUY_ROWS, KINDS, STAGES, ACC_FULL, ACC_MAX, ACC_MIN, accOf, BUY_COST, BUY_SEC, BUY_C, BUY_PMAX, PLAY_SEC };
}
