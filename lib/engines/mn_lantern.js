// 由 dopeslot/lantern/engine.js 照抄（scripts/sync-engines.mjs），不要手改
// 平溪天燈（飆倍數）數學引擎（官網試玩與信用盤共用；信用盤由 scripts/sync-engines.mjs 照抄，不要放畫面的東西）
// 玩法：放一盞天燈，倍數從 1.00 一路往上漲，玩家在燈燒掉之前收手，贏 押注 × 收手當下的倍數；沒收手就燒掉、押注沒了。
// 數學：每局先開一個「燒毀倍數」C。P(C ≥ m) = RTP ÷ m（m ≥ 1），所以不管玩家在幾倍收手，期望返還都剛好是 RTP。
//   u 是 0～1 的亂數：u ≥ RTP → 一升空就燒掉（C = 1.00）；否則 C = RTP ÷ u，最高 MAX_MULT（飛到最高倍自動收手）。
// 倍數跟時間的關係：m(t) = e^(K·t)，t 是升空後的秒數。伺服器用自己的時間算，前端只負責畫。
export const BASE_RTP = 0.96;
export const MAX_MULT = 1000;
export const MIN_CASH = 1.01;      // 最低可收手倍數
export const K = 0.09;             // 2 倍約 7.7 秒、10 倍約 25.6 秒、100 倍約 51 秒、1000 倍約 77 秒
const fl2 = (x) => Math.floor(x * 100 + 1e-9) / 100;
export const multAt = (sec) => Math.min(MAX_MULT, fl2(Math.exp(K * Math.max(0, sec))));
export const timeOf = (m) => Math.log(Math.max(1, m)) / K;
export function make(RTP_IN) {
  const RTP = RTP_IN == null ? BASE_RTP : RTP_IN;
  // 開一局：回燒毀倍數（1.00＝一升空就燒掉；MAX_MULT＝飛到頂）
  function crash(rnd) {
    const u = rnd();
    if (u >= RTP) return 1;
    return Math.min(MAX_MULT, Math.max(1, fl2(RTP / Math.max(u, 1e-12))));
  }
  // 結算：c 燒毀倍數、cash 玩家收手倍數（沒收手給 0）。收手倍數要 ≥ MIN_CASH 而且 ≤ c 才算贏。飛到頂（c＝MAX_MULT）沒收手也算在頂收手。
  function settle(c, cash) {
    if (c >= MAX_MULT && !(cash >= MIN_CASH)) cash = MAX_MULT;
    if (cash >= MIN_CASH && cash <= c) return fl2(Math.min(cash, MAX_MULT));
    return 0;
  }
  // 固定在 m 倍收手的理論返還率（驗算用）
  const exact = (m) => (m >= MAX_MULT ? RTP : Math.min(1, RTP / m) * m);
  return { RTP, crash, settle, exact };
}
