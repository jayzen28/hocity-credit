// 後台設定 RTP：每款遊戲可以設一個目標值，伺服器開獎時照目標值調整。上限寫死 97%，後台改不了。
// 做法：每個模式先用模擬量出三個數字（RTP_STATS）。目標比原始高，就把一部分「贏分小於花費」的局重開一次；
// 目標比原始低，就把一部分「贏分大於等於花費」的局重開一次。重開的比例 q 用下面的公式算，開出來的每一局都還是遊戲本來就會出現的結果。
export const RTP_MAX = 97; // 安全上限（%）：寫死在程式裡
export const RTP_MIN = 80; // 下限（%）：避免打錯字
// r＝原始 RTP；plo＝贏分小於花費的機率；mlo＝那些局的贏分總和÷局數（都以「這一注花的點數」為 1）。由 scripts/rtp.mjs 量出來（主遊戲 1 億局、購買 3,000 萬局）
export const RTP_STATS = {
  'neon-city': { base: { r: 0.94911, plo: 0.88809, mlo: 0.07264 }, buy5: { r: 0.96133, plo: 0.80471, mlo: 0.16082 }, buy6: { r: 0.95918, plo: 0.78735, mlo: 0.17827 } },
  'fortune-gods-vault': { base: { r: 0.92077, plo: 0.81272, mlo: 0.09377 }, buy0: { r: 0.92478, plo: 0.64304, mlo: 0.36292 }, buy1: { r: 0.93014, plo: 0.69123, mlo: 0.34353 }, buy2: { r: 0.9352, plo: 0.73118, mlo: 0.42828 } },
  'night-market-tycoon': { base: { r: 0.94161, plo: 0.87056, mlo: 0.07435 }, buy0: { r: 0.92555, plo: 0.64968, mlo: 0.29097 }, buy1: { r: 0.93075, plo: 0.66514, mlo: 0.31872 }, buy2: { r: 0.94122, plo: 0.698, mlo: 0.36309 } },
};
// 這個模式要調到 target（0～1）：回傳 { up, q }；不用調回 null
export function govFor(st, target) {
  if (!st || !(target > 0)) return null;
  const { r, plo, mlo } = st;
  if (Math.abs(target - r) < 5e-5) return null;
  if (target > r) return { up: true, q: Math.min(1, (target - r) / (plo * r - mlo)) };
  return { up: false, q: Math.min(1, (r - target) / ((r - mlo) - (1 - plo) * r)) };
}
// 開一局（draw），需要的話照 gov 重開一次。isLow(o)＝這一局贏分是不是小於花費；rnd()＝0～1 亂數
export function govDraw(draw, isLow, gov, rnd) {
  let o = draw();
  if (gov && gov.q > 0 && rnd() < gov.q && isLow(o) === gov.up) o = draw();
  return o;
}
// 這款遊戲可以設定的範圍（%）：每個模式都做得到的範圍，再夾在 RTP_MIN～RTP_MAX 之間
export function rtpRange(gameId) {
  const g = RTP_STATS[gameId];
  if (!g) return null;
  let lo = RTP_MIN / 100, hi = RTP_MAX / 100;
  for (const st of Object.values(g)) {
    hi = Math.min(hi, st.r + (st.plo * st.r - st.mlo));
    lo = Math.max(lo, st.r - ((st.r - st.mlo) - (1 - st.plo) * st.r));
  }
  return { min: Math.ceil(lo * 1000) / 10, max: Math.floor(hi * 1000) / 10 };
}
