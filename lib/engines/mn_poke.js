// 由 dopeslot/poke/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
export const BASE_RTP = 0.90;
export function make(RTP_IN) {
const POKE = (() => {
  const RTP = RTP_IN == null ? 0.90 : RTP_IN;
  // [名稱 key, 倍數, 機率]；倍數×機率加總 = RTP
  const HIT_TARGET = 0.70;   // Jay 2026-11-30：總中獎率 70%（Y 案）
  const PRIZES = [
    ['p1', 500, 0.00004],
    ['p2', 100, 0.00025],
    ['p3', 50, 0.0012],
    ['p4', 20, 0.004],
    ['p5', 10, 0.02],
    ['p6', 5, 0.015],
    ['p7', 2, 0.035],
    ['p8', 1, 0],     // 由 RTP 與中獎率反推
    ['p9', 0.5, 0]
  ];
  // 八獎(c)、九獎(d)：c + 0.5d = 剩餘期望值，c + d = 剩餘中獎率
  const evRest = RTP - PRIZES.reduce((s, p) => s + p[1] * p[2], 0);
  const hitRest = HIT_TARGET - PRIZES.reduce((s, p) => s + p[2], 0);
  PRIZES[8][2] = 2 * (hitRest - evRest);
  PRIZES[7][2] = hitRest - PRIZES[8][2];
  const HIT = PRIZES.reduce((s, p) => s + p[2], 0);
  const COLS = 5, ROWS = 7, HOLES = COLS * ROWS;
  // 抽一戳：回傳 { key, m }，m = 0 表示銘謝惠顧
  function draw(rnd) {
    let r = rnd();
    for (const [key, m, p] of PRIZES) { if (r < p) return { key, m }; r -= p; }
    return { key: 'p0', m: 0 };
  }
  const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return { RTP, PRIZES, HIT, COLS, ROWS, HOLES, draw, mulberry };
})();
return POKE;
}
