// 由 dopeslot/pusher/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// 黃金推幣機 數學引擎（官網試玩與信用盤共用；信用盤由 scripts/sync-engines.mjs 照抄，不要放畫面的東西）
// 玩法：每投一枚金幣＝一注，伺服器當場開出這一枚的結果（倍數），畫面上推台把對應的金幣／元寶／金條推下去。
// 結果表：倍數 m 與「基本權重」w。實際機率＝w×s（s 由目標 RTP 反推），其餘機率是沒掉（0 倍）。
// 返還率＝Σ(w×s×m)＝RTP → s＝RTP／Σ(w×m)。後台改 RTP 只改 s，倍數表不變。
export const BASE_RTP = 0.96;
// show：畫面怎麼演（coins＝前緣掉幾枚金幣、shower＝金幣雨、ingot＝元寶、bar＝金條）
export const TABLE = [
  { m: 1, w: 0.22, show: 'coins' },
  { m: 2, w: 0.10, show: 'coins' },
  { m: 3, w: 0.05, show: 'coins' },
  { m: 5, w: 0.03, show: 'coins' },
  { m: 10, w: 0.012, show: 'coins' },
  { m: 20, w: 0.004, show: 'shower' },
  { m: 50, w: 0.0012, show: 'ingot' },
  { m: 100, w: 0.0004, show: 'ingot2' },
  { m: 500, w: 0.00004, show: 'bar' },
];
export const MAX_MULT = 500;
const EVW = TABLE.reduce((a, r) => a + r.w * r.m, 0);
export function make(RTP_IN) {
  const RTP = RTP_IN == null ? BASE_RTP : RTP_IN;
  const s = RTP / EVW;
  const P = TABLE.map((r) => r.w * s);
  const hit = P.reduce((a, x) => a + x, 0);
  // 投一枚：回 { m（倍數，0＝沒中）, show }
  function play(rnd) {
    let u = rnd();
    for (let i = 0; i < TABLE.length; i++) { u -= P[i]; if (u < 0) return { m: TABLE[i].m, show: TABLE[i].show }; }
    return { m: 0, show: 'none' };
  }
  const exact = () => P.reduce((a, p, i) => a + p * TABLE[i].m, 0);
  return { RTP, P, hit, play, exact, TABLE };
}
