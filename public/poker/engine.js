// 德州撲克（無限注）規則引擎：純函式，不碰網路與時間，方便測試。
// 牌：0..51，點數 r = c >> 2（0＝2 … 12＝A），花色 s = c & 3（0 ♣ 1 ♦ 2 ♥ 3 ♠）。籌碼一律整數。
// 一手的流程：newHand → 反覆 legal/act → 結束時 hand.result 有每個池的贏家、抽水、每人拿回多少。

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';
export const cardStr = (c) => RANKS[c >> 2] + SUITS[c & 3];
export const HAND_NAMES = ['高牌', '一對', '兩對', '三條', '順子', '同花', '葫蘆', '四條', '同花順', '皇家同花順'];

// ---- 牌型：7 張（或 5、6 張）挑最好 5 張，回傳可比大小的整數（越大越好）----
function topBits(mask, n) { const out = []; for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r); return out; }
function straightHigh(mask) { // 回傳順子最大那張的點數，沒有回 -1；A 可當 1（A2345 → 3＝5）
  const m = (mask << 1) | ((mask >> 12) & 1); // bit0＝A 當 1
  for (let hi = 13; hi >= 4; hi--) if (((m >> (hi - 4)) & 31) === 31) return hi - 1;
  return -1;
}
const pack = (cat, ks) => { let v = cat; for (let i = 0; i < 5; i++) v = v * 16 + (ks[i] ?? 0); return v; };
export function evalHand(cards) {
  const cnt = new Array(13).fill(0), sm = [0, 0, 0, 0], sc = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) { const r = c >> 2, s = c & 3; cnt[r]++; sm[s] |= 1 << r; sc[s]++; mask |= 1 << r; }
  const fs = sc.findIndex((n) => n >= 5);
  if (fs >= 0) { const sh = straightHigh(sm[fs]); if (sh >= 0) return pack(sh === 12 ? 9 : 8, [sh]); }
  const quads = [], trips = [], pairs = [];
  for (let r = 12; r >= 0; r--) { if (cnt[r] === 4) quads.push(r); else if (cnt[r] === 3) trips.push(r); else if (cnt[r] === 2) pairs.push(r); }
  if (quads.length) { const k = topBits(mask & ~(1 << quads[0]), 1); return pack(7, [quads[0], k[0]]); }
  if (trips.length && (trips.length > 1 || pairs.length)) return pack(6, [trips[0], trips.length > 1 ? Math.max(trips[1], pairs[0] ?? -1) : pairs[0]]);
  if (fs >= 0) return pack(5, topBits(sm[fs], 5));
  const sh = straightHigh(mask); if (sh >= 0) return pack(4, [sh]);
  if (trips.length) return pack(3, [trips[0], ...topBits(mask & ~(1 << trips[0]), 2)]);
  if (pairs.length >= 2) return pack(2, [pairs[0], pairs[1], ...topBits(mask & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1)]);
  if (pairs.length) return pack(1, [pairs[0], ...topBits(mask & ~(1 << pairs[0]), 3)]);
  return pack(0, topBits(mask, 5));
}
export const handCat = (score) => Math.floor(score / 16 ** 5);
// 組成最好牌型的那 5 張（畫面要亮起來）
export function bestFive(cards) {
  let best = -1, pick = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const f = [cards[a], cards[b], cards[c], cards[d], cards[e]], v = evalHand(f);
    if (v > best) { best = v; pick = f; }
  }
  return pick;
}

// ---- 勝率：剩下的公牌窮舉（剩 1～2 張）或抽樣（翻牌前） ----
export function equity(holes, board, dead = [], rnd = Math.random, samples = 3000) {
  const used = new Set([...holes.flat(), ...board, ...dead]);
  const rest = []; for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  const need = 5 - board.length, win = holes.map(() => 0);
  let total = 0;
  const score = (bd) => {
    const v = holes.map((h) => evalHand([...h, ...bd])), mx = Math.max(...v), w = v.filter((x) => x === mx).length;
    v.forEach((x, i) => { if (x === mx) win[i] += 1 / w; }); total++;
  };
  if (need === 0) score(board);
  else if (need === 1) for (const a of rest) score([...board, a]);
  else if (need === 2) for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) score([...board, rest[i], rest[j]]);
  else for (let k = 0; k < samples; k++) {
    const r = rest.slice(); const bd = board.slice();
    for (let i = 0; i < need; i++) { const j = i + Math.floor(rnd() * (r.length - i)); [r[i], r[j]] = [r[j], r[i]]; bd.push(r[i]); }
    score(bd);
  }
  return win.map((w) => w / total);
}

export function shuffle(rnd) {
  const d = [...Array(52).keys()];
  for (let i = 51; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

// ---- 一手牌 ----
// players：依座位順時針排好的 [{ sid, stack }]（只放這手要玩的人，籌碼 > 0）；btn＝按鈕在 players 的第幾個
// opt：{ sb, bb, ante?, straddle?（true：按鈕後第三位放 2 倍大盲）, rakePct, rakeCap }
export function newHand(players, btn, opt, deck) {
  const n = players.length;
  const h = {
    opt, deck: deck.slice(), board: [], street: 'pre', done: false, log: [],
    btn, n, cur: -1, curBet: 0, minRaise: opt.bb, lastAgg: -1, runs: 1,
    ps: players.map((p) => ({ sid: p.sid, stack: p.stack, start: p.stack, cards: [], bet: 0, contrib: 0, folded: false, allIn: false, acted: false })),
  };
  // 發兩張：從按鈕下一位開始一人一張發兩圈
  for (let k = 0; k < 2; k++) for (let i = 1; i <= n; i++) h.ps[(btn + i) % n].cards.push(h.deck.shift());
  if (opt.ante) for (const p of h.ps) post(h, p, Math.min(opt.ante, p.stack), 'ante', true);
  const sbI = n === 2 ? btn : (btn + 1) % n, bbI = n === 2 ? (btn + 1) % n : (btn + 2) % n;
  h.sbI = sbI; h.bbI = bbI;
  post(h, h.ps[sbI], Math.min(opt.sb, h.ps[sbI].stack), 'sb');
  post(h, h.ps[bbI], Math.min(opt.bb, h.ps[bbI].stack), 'bb');
  h.curBet = opt.bb; // 大盲不足額全下也照大盲算要跟多少
  let first = (bbI + 1) % n;
  if (opt.straddle && n >= 4) {
    const st = h.ps[first];
    if (st.stack > opt.bb * 2) { post(h, st, opt.bb * 2, 'straddle'); h.curBet = opt.bb * 2; h.minRaise = opt.bb * 2; h.stI = first; first = (first + 1) % n; }
  }
  h.cur = nextToAct(h, first - 1);
  if (h.cur < 0) h.allInRunout = true; // 盲注就全下了：等伺服器呼叫 runOut
  return h;
}
function post(h, p, amt, kind, dead) {
  p.stack -= amt; p.contrib += amt; if (!dead) p.bet += amt;
  if (p.stack === 0) p.allIn = true;
  h.log.push({ sid: p.sid, a: kind, amt });
}
const live = (h) => h.ps.filter((p) => !p.folded);
const canAct = (p) => !p.folded && !p.allIn;
function nextToAct(h, from) { // 從 from 的下一位起，找下一個還需要動作的人；沒有回 -1
  const n = h.n;
  if (live(h).length <= 1) return -1;
  const actors = h.ps.filter(canAct);
  if (actors.length === 0) return -1;
  if (actors.length === 1 && actors[0].bet >= h.curBet) return -1; // 只剩一個能動的、而且已跟齊：不用再問
  for (let k = 1; k <= n; k++) {
    const i = (((from + k) % n) + n) % n, p = h.ps[i];
    if (canAct(p) && (!p.acted || p.bet < h.curBet)) return i;
  }
  return -1;
}

export function legal(h) {
  if (h.done || h.cur < 0) return null;
  const p = h.ps[h.cur], toCall = Math.min(h.curBet - p.bet, p.stack);
  const others = h.ps.filter((q) => canAct(q) && q !== p);
  const maxTo = p.bet + p.stack;
  // 有人全下但加注不足一個完整加注量時，已經動過的人不能再加（reopen 規則）
  const reopened = !p.acted || p.reopen;
  const canRaise = others.length > 0 && maxTo > h.curBet && reopened;
  const minTo = Math.min(maxTo, h.curBet + h.minRaise);
  return { sid: p.sid, toCall, canCheck: toCall === 0, canRaise, minTo, maxTo, pot: potSize(h), curBet: h.curBet, bet: p.bet, stack: p.stack };
}
export const potSize = (h) => h.ps.reduce((a, p) => a + p.contrib, 0);

// a：{ type: 'fold'|'check'|'call'|'raise', to }（raise 的 to＝這一輪總共押到多少；全下用 raise to=maxTo）
export function act(h, sid, a) {
  const L = legal(h);
  if (!L || L.sid !== sid) return '還沒輪到您';
  const p = h.ps[h.cur];
  let type = a.type;
  if (type === 'check' && !L.canCheck) return '不能過牌';
  if (type === 'call' && L.toCall === 0) type = 'check';
  if (type === 'fold') { p.folded = true; h.log.push({ sid, a: 'fold' }); }
  else if (type === 'check') { h.log.push({ sid, a: 'check' }); }
  else if (type === 'call') { post(h, p, L.toCall, 'call'); }
  else if (type === 'raise') {
    if (!L.canRaise) return '不能加注';
    let to = Math.floor(Number(a.to));
    if (!(to > 0)) return '金額不對';
    to = Math.min(to, L.maxTo);
    if (to < L.minTo) return `最少加到 ${L.minTo}`;
    const inc = to - h.curBet;
    post(h, p, to - p.bet, p.stack === to - p.bet ? 'allin' : (h.curBet === 0 ? 'bet' : 'raise'));
    h.log[h.log.length - 1].to = to;
    if (inc >= h.minRaise) { h.minRaise = inc; for (const q of h.ps) if (q !== p) q.reopen = true; } // 完整加注：大家可以再加
    h.curBet = to; h.lastAgg = h.cur;
  } else return '不明動作';
  p.acted = true; p.reopen = false;
  advance(h);
  return null;
}

function advance(h) {
  if (live(h).length === 1) return finish(h);
  const nx = nextToAct(h, h.cur);
  if (nx >= 0) { h.cur = nx; return; }
  // 這一輪結束
  returnUncalled(h);
  for (const p of h.ps) { p.bet = 0; p.acted = false; p.reopen = false; }
  h.curBet = 0; h.minRaise = h.opt.bb; h.lastAgg = -1;
  if (h.street === 'river') return finish(h);
  const actors = h.ps.filter(canAct);
  if (actors.length <= 1) { h.cur = -1; h.allInRunout = true; return; } // 全下了：等伺服器決定要不要發兩次，再呼叫 runOut
  dealStreet(h);
  h.cur = nextToAct(h, h.btn);
}
// 沒人跟的那一段退回（例：最後一個人全下 5000、對手只剩 3000）
function returnUncalled(h) {
  const ls = h.ps.filter((p) => !p.folded).sort((a, b) => b.contrib - a.contrib);
  const all = h.ps.slice().sort((a, b) => b.contrib - a.contrib);
  const top = all[0], second = all[1];
  if (!top || top.folded) return;
  const extra = top.contrib - (second ? second.contrib : 0);
  if (extra > 0 && ls[0] === top) { top.contrib -= extra; top.stack += extra; top.bet = Math.max(0, top.bet - extra); if (top.stack > 0) top.allIn = false; h.log.push({ sid: top.sid, a: 'return', amt: extra }); }
}
const STREETS = ['pre', 'flop', 'turn', 'river'];
function dealStreet(h) {
  h.deck.shift(); // 燒一張
  const k = h.street === 'pre' ? 3 : 1;
  for (let i = 0; i < k; i++) h.board.push(h.deck.shift());
  h.street = STREETS[STREETS.indexOf(h.street) + 1];
  h.log.push({ a: 'street', street: h.street, board: h.board.slice() });
}
// 全下後把公牌發完。runs＝2 是「發兩次」：第二次用同一副牌接著發（第一次已經出現的公牌保留）
export function runOut(h, runs = 1) {
  h.cur = -1;
  const base = h.board.slice(), baseStreet = h.street;
  const boards = [];
  for (let r = 0; r < runs; r++) {
    h.board = base.slice(); h.street = baseStreet;
    while (h.board.length < 5) dealStreet(h);
    boards.push(h.board.slice());
  }
  h.boards = boards; h.board = boards[0]; h.runs = runs;
  finish(h);
}

// 結算：分池（主池＋邊池），抽水（看到翻牌才抽、5%、上限），每個池分給最大的人；發兩次就每個池對半分
function finish(h) {
  if (h.done) return;
  returnUncalled(h);
  h.done = true; h.cur = -1;
  const boards = h.boards || [h.board];
  const total = potSize(h);
  const rake = h.board.length >= 3 || boards[0].length >= 3 ? Math.min(Math.floor(total * (h.opt.rakePct || 0) / 100), h.opt.rakeCap || Infinity) : 0;
  // 依投入金額切池
  const levels = [...new Set(h.ps.map((p) => p.contrib).filter((x) => x > 0))].sort((a, b) => a - b);
  const pots = []; let prev = 0;
  for (const lv of levels) {
    const amt = h.ps.reduce((a, p) => a + Math.max(0, Math.min(p.contrib, lv) - prev), 0);
    const elig = h.ps.filter((p) => !p.folded && p.contrib >= lv).map((p) => p.sid);
    if (amt > 0 && !elig.length && pots.length) { pots[pots.length - 1].amt += amt; prev = lv; continue; }
    if (amt > 0) { if (pots.length && elig.join() === pots[pots.length - 1].elig.join()) pots[pots.length - 1].amt += amt; else pots.push({ amt, elig }); }
    prev = lv;
  }
  // 只有一個人有資格的池（例：棄牌的人放進去的錢，或沒人跟的）直接併到前一個池
  // 抽水從主池開始扣
  let rk = rake;
  for (const pt of pots) { const t = Math.min(rk, pt.amt); pt.amt -= t; rk -= t; }
  const won = Object.fromEntries(h.ps.map((p) => [p.sid, 0]));
  const shown = live(h).length > 1;
  const scores = boards.map((bd) => Object.fromEntries(h.ps.filter((p) => !p.folded).map((p) => [p.sid, evalHand([...p.cards, ...bd])])));
  const order = []; for (let k = 1; k <= h.n; k++) order.push(h.ps[(h.btn + k) % h.n].sid); // 零頭給按鈕左邊第一位
  const potRes = pots.map((pt) => {
    const parts = []; let left = pt.amt;
    boards.forEach((bd, bi) => {
      const share = bi === boards.length - 1 ? left : Math.floor(pt.amt / boards.length); left -= share;
      let winners;
      if (!shown) winners = pt.elig;
      else { const sc = scores[bi]; const mx = Math.max(...pt.elig.map((s) => sc[s])); winners = pt.elig.filter((s) => sc[s] === mx); }
      const each = Math.floor(share / winners.length); let odd = share - each * winners.length;
      for (const s of order) if (winners.includes(s)) { won[s] += each + (odd > 0 ? 1 : 0); if (odd > 0) odd--; }
      parts.push({ board: bi, winners, amt: share });
    });
    return { amt: pt.amt, elig: pt.elig, parts };
  });
  for (const p of h.ps) p.stack += won[p.sid];
  h.result = {
    rake, pots: potRes, won, shown,
    hands: shown ? Object.fromEntries(live(h).map((p) => [p.sid, boards.map((bd) => { const v = evalHand([...p.cards, ...bd]); return { cat: handCat(v), best: bestFive([...p.cards, ...bd]) }; })])) : {},
    net: Object.fromEntries(h.ps.map((p) => [p.sid, p.stack - p.start])),
  };
}
// 給畫面用：現在的牌型名稱
export function handName(cards) { const v = evalHand(cards), c = handCat(v); return HAND_NAMES[c]; }
