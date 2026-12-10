// 賭場桌遊（百家樂、免佣百家樂、龍虎、輪盤、魚蝦蟹）：玩家這一局押了哪幾門一次送上來，伺服器開牌、算每一門的派彩。
// 規則與賠率在 lib/engines/tb_logic.js（跟官網同一份）。每款固定用官網預設的那一檔賠率，不跟網址參數走。
import { BAC, BACNC, DT, ROU, FPC, FPC_SYM, tierOf } from './engines/tb_logic.js';

export const tbBad = (m) => Object.assign(new Error(m), { tb: true });
const r2 = (x) => Math.round(x * 100) / 100;

// 輪盤能押的每一門（跟遊戲檯面一樣）：單號、分注、街注、角注、外圍
const ROU_KEYS = (() => {
  const s = new Set(['n0', 'n00', 'red', 'black', 'odd', 'even', 'low', 'high', 'd1', 'd2', 'd3', 'c1', 'c2', 'c3']);
  for (let n = 1; n <= 36; n++) {
    s.add('n' + n);
    if (n % 3) s.add(`s${n}-${n + 1}`);
    if (n <= 33) s.add(`s${n}-${n + 3}`);
    if (n % 3 === 1) s.add('t' + n);
    if (n % 3 && n <= 32) s.add('q' + n);
  }
  return s;
})();
const FPC_KEYS = (() => { const s = new Set([...FPC_SYM, 'any']); for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) s.add(`+${FPC_SYM[a]}+${FPC_SYM[b]}`); return s; })();

// tier＝賠率檔；both＝不能同一局兩邊都押的組合（對押）；inner(k)＝這一門是不是輪盤內圍（上限是一半）
const mk = (G, tier, keys, both = [], inner = null) => ({ G, tier, T: tierOf(G, tier).T, keys, both, inner });
export const TB = {
  baccarat: mk(BAC, 99, new Set(BAC.keys), [['P', 'B']]),
  bacnc: mk(BACNC, 99, new Set(BAC.keys), [['P', 'B']]),
  dragontiger: mk(DT, 96, new Set(DT.keys), [['D', 'G']]),
  roulette: mk(ROU, 94, ROU_KEYS, [], (k) => 'nstq'.includes(k[0])),
  fpc: mk(FPC, 92, FPC_KEYS),
};
export const TB_GAME_ID = { baccarat: 'baccarat', bacnc: 'no-commission-baccarat', dragontiger: 'dragon-tiger', roulette: 'roulette', fpc: 'fish-prawn-crab' };

// 檢查這一局的下注。cfg＝{ min, maxBox, maxIn, maxRound }（這條線換算後的數字）
export function tbParse(id, bets, cfg) {
  const g = TB[id];
  if (!bets || typeof bets !== 'object' || Array.isArray(bets)) throw tbBad('下注內容不正確');
  const ks = Object.keys(bets);
  if (!ks.length) throw tbBad('還沒有下注');
  if (ks.length > 200) throw tbBad('下注內容不正確');
  const out = {}; let stake = 0;
  for (const k of ks.sort()) {
    if (!g.keys.has(k)) throw tbBad('沒有這個下注區');
    const v = bets[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(Math.round(v * 100) - v * 100) > 1e-6) throw tbBad('下注金額不正確');
    const max = g.inner && g.inner(k) ? cfg.maxIn : cfg.maxBox;
    if (v < cfg.min) throw tbBad(`每一門最少押 ${cfg.min} 點`);
    if (v > max) throw tbBad(`這一門最多押 ${max} 點`);
    out[k] = r2(v); stake += out[k];
  }
  for (const [a, b] of g.both) if (out[a] && out[b]) throw tbBad('同一局不能兩邊都押');
  stake = r2(stake);
  if (stake > cfg.maxRound) throw tbBad(`一局最多押 ${cfg.maxRound} 點`);
  return { bets: out, stake };
}

// 開一局：回開牌結果 o、每一門的派彩（含本金）pays、總派彩 win
export function tbPlay(id, bets, rand) {
  const g = TB[id], o = g.G.draw(rand, g.T), pays = {}; let win = 0;
  for (const k of Object.keys(bets)) { const p = r2(g.G.pay(k, bets[k], o, g.T)); pays[k] = p; win += p; }
  return { o, pays, win: r2(win) };
}
