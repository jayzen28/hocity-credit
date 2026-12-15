// 連線比大小（測試用的第一款）：每局每人押底注，各發一張牌，最大的一人拿走整個底池。
// 牌：0..51，點數 2..A（A 最大），同點比花色 ♠ > ♥ > ♦ > ♣，所以一定只有一個贏家。
// 用途：先把多人底層（配桌、補 AI、斷線、扣款、注單、占成）整條路跑通；射龍門、牛牛之後照同一個介面接。
export const HILO = {
  id: 'hilo',
  name: '連線比大小',
  maxSeats: 6,
  minPlayers: 2,
  betMs: 5000, // 下一局倒數
  showMs: 5000, // 開牌後停留
  rakePct: 5, // 抽贏家贏到的錢（不含自己的底注）
  // participants：[{ id, ai }]；回傳每個人的 { card, stake, gross（拿回的錢，未扣抽水） } 與給畫面的資料
  deal(participants, ante, rnd) {
    const deck = [...Array(52).keys()];
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const score = (c) => (c % 13) * 4 + Math.floor(c / 13); // c%13：0＝2 … 12＝A；c/13：0 ♣ 1 ♦ 2 ♥ 3 ♠
    const hands = participants.map((p, i) => ({ id: p.id, card: deck[i] }));
    let best = hands[0];
    for (const h of hands) if (score(h.card) > score(best.card)) best = h;
    const pot = ante * participants.length;
    return {
      pot,
      out: hands.map((h) => ({ id: h.id, card: h.card, stake: ante, gross: h === best ? pot : 0, win: h === best })),
    };
  },
};
