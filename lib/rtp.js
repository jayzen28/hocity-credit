// 後台設定 RTP：每款遊戲可以設一個目標值，伺服器開獎時照目標值調整。範圍 75～98% 寫死在程式裡，後台改不了（Jay 2026-12-16 定；只有大股東能設）。
// 新遊戲上架時，Jay 沒特別指定就把遊戲本身的 RTP 做成 96%（RTP_NEW_GAME）；現有遊戲維持原本的數字，不會自動改。
// 做法：每個模式先用模擬量出三個數字（RTP_STATS）。目標比原始高，就把一部分「贏分小於花費」的局重開一次；
// 目標比原始低，就把一部分「贏分大於等於花費」的局重開一次。重開的比例 q 用下面的公式算，開出來的每一局都還是遊戲本來就會出現的結果。
export const RTP_MAX = 98; // 上限（%）：寫死在程式裡
export const RTP_MIN = 75; // 下限（%）
export const RTP_NEW_GAME = 96; // 新遊戲沒特別指定時的起始 RTP（%）
// 夢幻娃娃機：沒夾中的安慰獎不管獎池都會送，實測設 75% 實際約 76～82%，所以這款最低只開到 80%
export const RTP_MIN_CLAW = 80;
// r＝原始 RTP；plo＝贏分小於花費的機率；mlo＝那些局的贏分總和÷局數（都以「這一注花的點數」為 1）。由 scripts/rtp.mjs 量出來（主遊戲 1 億局、購買 3,000 萬局）
export const RTP_STATS = {
  'thunder-forge': { base: { r: 0.96116, plo: 0.79076, mlo: 0.06629 }, buy0: { r: 0.95685, plo: 0.64617, mlo: 0.30232 } }, // 2026-12-19 加雷神降雷後：主遊戲 1 億局、購買 3,000 萬局
  'gummie-party': { base: { r: 0.96217, plo: 0.80246, mlo: 0.09375 }, buy0: { r: 0.95369, plo: 0.71267, mlo: 0.33222 } }, // 2026-12-17 主遊戲 3,000 萬局、購買 1,000 萬局
  'neon-city': { base: { r: 0.94848, plo: 0.8882, mlo: 0.07262 }, buy5: { r: 0.9589, plo: 0.79116, mlo: 0.21007 }, buy6: { r: 0.96193, plo: 0.77275, mlo: 0.22888 } }, // 數學 v10（2026-12-14，不補保底、低於門檻重抽）
  'fortune-gods-vault': { base: { r: 0.92077, plo: 0.81272, mlo: 0.09377 }, buy0: { r: 0.92478, plo: 0.64304, mlo: 0.36292 }, buy1: { r: 0.93014, plo: 0.69123, mlo: 0.34353 }, buy2: { r: 0.9352, plo: 0.73118, mlo: 0.42828 } },
  'night-market-tycoon': { base: { r: 0.94161, plo: 0.87056, mlo: 0.07435 }, buy0: { r: 0.92555, plo: 0.64968, mlo: 0.29097 }, buy1: { r: 0.93075, plo: 0.66514, mlo: 0.31872 }, buy2: { r: 0.94122, plo: 0.698, mlo: 0.36309 } },
  'eye-of-horus': { base: { r: 0.93806, plo: 0.86982, mlo: 0.0197 }, buy0: { r: 0.92762, plo: 0.69717, mlo: 0.21973 }, buy1: { r: 0.92976, plo: 0.72585, mlo: 0.22565 }, buy2: { r: 0.92802, plo: 0.78825, mlo: 0.2338 } },
  'golden-lucky-lamb': { base: { r: 0.94322, plo: 0.92678, mlo: 0.05303 }, buy0: { r: 0.92414, plo: 0.69375, mlo: 0.40491 }, buy1: { r: 0.93369, plo: 0.68524, mlo: 0.42218 }, buy2: { r: 0.93504, plo: 0.742, mlo: 0.44309 } },
  'hot-cat-girls': { base: { r: 0.93883, plo: 0.81936, mlo: 0.04958 }, buy0: { r: 0.92729, plo: 0.74361, mlo: 0.31841 }, buy1: { r: 0.93207, plo: 0.71005, mlo: 0.34836 }, buy2: { r: 0.93671, plo: 0.74272, mlo: 0.32161 } },
  'dragon-palace-treasure': { base: { r: 0.9428, plo: 0.88651, mlo: 0.07558 }, buy0: { r: 0.92201, plo: 0.8553, mlo: 0.46792 }, buy1: { r: 0.93748, plo: 0.87226, mlo: 0.4834 }, buy2: { r: 0.93579, plo: 0.83023, mlo: 0.43787 } },
  'royal-crown-777': { base: { r: 0.92945, plo: 0.71617, mlo: 0.11682 } },
  'super-777': { base: { r: 0.92803, plo: 0.68039, mlo: 0.09035 } },
  'shanghai-nights': { base: { r: 0.92698, plo: 0.89205, mlo: 0.1589 }, buy0: { r: 0.93194, plo: 0.66877, mlo: 0.31527 }, buy1: { r: 0.92796, plo: 0.6655, mlo: 0.3898 } },
  'golden-ingot': { base: { r: 0.80024, plo: 0.76998, mlo: 0.09999 } },
  'lucky-cat': { base: { r: 0.79966, plo: 0.72004, mlo: 0.075 } },
  'dragon-vs-tiger': { base: { r: 0.8002, plo: 0.59998, mlo: 0 } },
  'mahjong-fortune': { base: { r: 0.80016, plo: 0.54999, mlo: 0 } },
  'jack-en-poy': { base: { r: 0.80032, plo: 0.72001, mlo: 0.07501 } },
  '4d-instant': { base: { r: 0.79984, plo: 0.68202, mlo: 0.05597 } },
  'lucky-crossword': { base: { r: 0.79953, plo: 0.57013, mlo: 0 } },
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

// ---- 本月修正（Jay 2026-12-16：每款遊戲每個月都要安全）----
// S、P＝本月（1～7 號含上個月按比重）實際下注、派彩（台幣）。回傳要加在目標上的差值（0～1）：MONTH_GAIN×(目標－本月實際)×可信度，可信度＝S÷MONTH_FULL（最多 1），最多 ±MONTH_MAX
export const MONTH_FULL = 300000, MONTH_MAX = 0.08, MONTH_GAIN = 2;
export function monthAdj(S, P, target) {
  if (!(S > 0) || !(target > 0)) return 0;
  return Math.max(-MONTH_MAX, Math.min(MONTH_MAX, MONTH_GAIN * (target - P / S) * Math.min(1, S / MONTH_FULL)));
}
// 上個月要用多少比重一起算（1 號 7/7×7/30、7 號 1/7×7/30、8 號起 0）
export const prevWeight = (day) => (day <= 7 ? (8 - day) / 7 * 7 / 30 : 0);
// 照公開賠率開的遊戲（桌遊、開獎彩票）：只往下拉——本月賠得比目標多，就把一部分「玩家贏」的局重開一次（govDraw 用），重開比例＝2×|差值|。
// 賠得比目標少不往上拉：這幾款實際 RTP 看玩家押哪幾門（百家樂押和、對子 RTP 比較低），照公開機率開就是公平的數字。
export function monthGov(delta) { return delta > -0.0025 ? null : { up: false, q: Math.min(1, -2 * delta) }; }
