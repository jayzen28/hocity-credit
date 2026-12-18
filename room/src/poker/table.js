// 德撲試玩版牌桌（Cloudflare Durable Object，一桌一個）。訪客進場、試玩幣，不接信用盤額度。
// 規格（Jay 2026-12-17）：一桌最多 8 人、大小盲 100/200、每次進來 20,000、抽水 5%（每手上限 600、沒翻牌不抽）、
// 小費給荷官＝公司盈利；可改頭像暱稱、表情、飲料。只有 1 個真人時等 10 秒由系統玩家補到 4 人，有真人進來就讓位。
import { DurableObject } from 'cloudflare:workers';
import { newHand, legal, act, runOut, shuffle, equity, evalHand, handCat, HAND_NAMES, bestFive } from './engine.js';

export const PK = {
  sb: 100, bb: 200, buyin: 20000, maxSeats: 8, rakePct: 5, rakeCap: 600,
  actMs: 15000, bankSec: 30, bankAdd: 5, bankStep: 15, // 按「延長」一次從時間銀行拿 15 秒
  // 每步 15 秒；時間銀行 30 秒，每 10 手補 5 秒（最多 30）
  nextMs: 3500, ritMs: 6000, insMs: 8000, streetMs: 1400, showMs: 5500, foldShowMs: 2500,
  botWaitMs: 10000, botTarget: 4, awayKickMs: 120000, sitOutKickMs: 600000,
  tips: [200, 1000, 2000], // 小費：1／5／10 個大盲
};
const DRINKS = ['beer', 'wine', 'whisky', 'champagne', 'coffee', 'tea'];
const BOT_NAMES = ['小林', 'Kevin', '阿德', 'Mia', '老王', 'Jason', '小雨', 'Eric', 'Vivi', '阿豪', 'Leo', 'Nana'];
const rnd = () => { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] / 2 ** 32; };
const sidOf = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');
const clean = (s, n) => String(s || '').replace(/[<>&"'\u0000-\u001f]/g, '').trim().slice(0, n);
// 保險賠率表（依「會輸」的機率算，公平賠率打 85 折，最高 30 倍；輸的機率 50% 以上不賣）
const insOdds = (q) => (q <= 0 || q >= 0.5 ? 0 : Math.min(30, Math.floor((0.85 / q) * 10) / 10));

export class PokerTable extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.st = null;
    if (env.PK_FAST === '1' && !PK._fast) { PK._fast = 1; for (const k of Object.keys(PK)) if (/Ms$/.test(k)) PK[k] = Math.max(60, Math.round(PK[k] / 10)); } // 本機測試用：時間縮成 1/10
    ctx.blockConcurrencyWhile(async () => { this.st = (await ctx.storage.get('st')) || null; });
  }
  async save() { await this.ctx.storage.put('st', this.st); }
  init(name) {
    this.st = { name, seats: Array(PK.maxSeats).fill(null), btnSeat: -1, phase: 'wait', phaseEnd: 0, h: null, map: [], handNo: 0, waitSince: 0,
      hist: [], stats: { rake: 0, tips: 0, ins: 0, hands: 0 }, seq: 0 };
  }
  seatOf(acc) { return this.st.seats.findIndex((s) => s && !s.ai && s.acc === acc); }
  humans() { return this.st.seats.filter((s) => s && !s.ai); }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  all(o) { for (const ws of this.ctx.getWebSockets()) this.send(ws, o); }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/info') { const s = this.st; return Response.json({ n: s ? s.seats.filter(Boolean).length : 0, humans: s ? this.humans().length : 0, stats: s ? s.stats : null }); }
    const acc = clean(url.searchParams.get('acc'), 40);
    if (!acc) return new Response('no acc', { status: 400 });
    if (!this.st) this.init(url.searchParams.get('name') || 'pk');
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [acc]);
    server.serializeAttachment({ acc });
    for (const ws of this.ctx.getWebSockets(acc)) if (ws !== server) { this.send(ws, { t: 'err', msg: '您在別的視窗打開了這一桌', code: 'replaced' }); ws.close(4001, 'replaced'); }
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- 給畫面的資料（每個人看到的不一樣：別人的底牌只有攤牌才給） ----
  view(acc) {
    const s = this.st, h = s.h, my = this.seatOf(acc);
    if (h && h.done && h.result && h.result.shown) h.shown = true;
    const hp = (seat) => { const i = s.map.indexOf(seat); return h && i >= 0 ? h.ps[i] : null; };
    const showAll = h && (s.phase === 'show' || s.phase === 'runout' || s.phase === 'rit' || s.phase === 'ins') && h.shown;
    const seats = s.seats.map((x, i) => {
      if (!x) return null;
      const p = hp(i);
      const open = p && (i === my || (showAll && !p.folded) || (h.showCards || {})[p.sid]);
      return { i, name: x.name, av: x.av, stack: p ? p.stack : x.stack, ai: false, away: !!x.away, sitOut: !!x.sitOut, me: i === my,
        inHand: !!p, folded: p ? p.folded : false, allIn: p ? p.allIn : false, bet: p ? p.bet : 0,
        cards: p ? (open ? p.cards : [-1, -1]) : null, last: p ? p.lastAct || null : null,
        vpip: x.st && x.st.n ? Math.round((x.st.v / x.st.n) * 100) : null, pfr: x.st && x.st.n ? Math.round((x.st.r / x.st.n) * 100) : null, hands: x.st ? x.st.n : 0 };
    });
    let L = null;
    if (h && !h.done && h.cur >= 0 && s.map[h.cur] === my && s.phase === 'act') L = legal(h);
    const me = my >= 0 ? s.seats[my] : null, mp = my >= 0 ? hp(my) : null;
    const res = s.phase === 'show' && h && h.result ? this.resultView() : null;
    return {
      t: 'state', now: Date.now(), seq: s.seq, phase: s.phase, phaseEnd: s.phaseEnd, handNo: s.handNo,
      cfg: { sb: PK.sb, bb: PK.bb, buyin: PK.buyin, rakePct: PK.rakePct, rakeCap: PK.rakeCap, tips: PK.tips, actMs: PK.actMs },
      seats, my, btn: s.btnSeat, sbSeat: h ? s.map[h.sbI] : -1, bbSeat: h ? s.map[h.bbI] : -1,
      cur: h && !h.done && h.cur >= 0 ? s.map[h.cur] : -1, deadline: s.phase === 'act' ? s.phaseEnd : 0, turnAt: s.phase === 'act' ? s.turnAt || 0 : 0,
      board: h ? this.boardNow() : [], board2: h && h.boards && h.boards.length > 1 ? this.boardNow(1) : null,
      pot: h ? h.ps.reduce((a, p) => a + p.contrib - p.bet, 0) : 0, potTotal: h ? h.ps.reduce((a, p) => a + p.contrib, 0) : 0,
      legal: L, bank: me ? me.bank : 0, usingBank: !!(h && s.usingBank && s.map[h.cur] === my),
      myHand: mp && !mp.folded && h.board.length >= 3 ? HAND_NAMES[handCat(evalHand([...mp.cards, ...this.boardNow()]))] : (mp && mp.cards[0] >> 2 === mp.cards[1] >> 2 ? '一對' : null),
      eq: s.eq || null, rit: s.phase === 'rit' ? { ask: s.rit.ask, yes: s.rit.yes } : null,
      ins: s.phase === 'ins' && s.ins && s.ins.seat === my ? { outs: s.ins.outs, odds: s.ins.odds, max: s.ins.max, q: s.ins.q } : (s.phase === 'ins' ? { other: s.ins ? s.ins.seat : -1 } : null),
      insBought: s.insBought || null,
      result: res, log: h ? h.log.slice(-40).map((e) => ({ seat: e.sid ? this.seatBySid(e.sid) : -1, a: e.a, amt: e.amt, to: e.to, street: e.street })) : [],
      rabbit: s.rabbit || null, canRabbit: !!(h && h.done && !h.shown && this.boardNow().length < 5 && !s.rabbit && s.phase === 'show'),
      canShow: !!(h && h.done && !h.shown && mp && !mp.folded && s.phase === 'show' && !(h.showCards || {})[mp.sid]),
      sess: me ? { net: (mp ? mp.stack : me.stack) - me.bought, bought: me.bought, hands: me.st ? me.st.n : 0, won: me.won || 0 } : null,
      bustOut: !!(me && !mp && me.stack < PK.bb),
    };
  }
  seatBySid(sid) { const h = this.st.h; const i = h ? h.ps.findIndex((p) => p.sid === sid) : -1; return i >= 0 ? this.st.map[i] : -1; }
  // 全下發牌時公牌一條街一條街出來：依 phase 時間決定現在畫面看得到幾張
  boardNow(k = 0) {
    const s = this.st, h = s.h; if (!h) return [];
    const bd = h.boards ? h.boards[k] : h.board;
    if (s.phase === 'runout' && s.runout) { const step = Math.floor((Date.now() - s.runout.at) / PK.streetMs); const n = Math.min(5, s.runout.from === 0 ? (step <= 0 ? 0 : step === 1 ? 3 : step === 2 ? 4 : 5) : s.runout.from + Math.max(0, step)); return bd.slice(0, Math.max(s.runout.from, n)); }
    if (s.rabbit) return h.board;
    return bd;
  }
  resultView() {
    const s = this.st, h = s.h, r = h.result;
    return { rake: r.rake, shown: r.shown, net: Object.fromEntries(Object.entries(r.net).map(([sid, v]) => [this.seatBySid(sid), v])),
      won: Object.fromEntries(Object.entries(r.won).filter(([, v]) => v > 0).map(([sid, v]) => [this.seatBySid(sid), v])),
      pots: r.pots.map((p) => ({ amt: p.amt, parts: p.parts.map((x) => ({ board: x.board, amt: x.amt, winners: x.winners.map((w) => this.seatBySid(w)) })) })),
      hands: Object.fromEntries(Object.entries(r.hands).map(([sid, v]) => [this.seatBySid(sid), v.map((x) => ({ name: HAND_NAMES[x.cat], cat: x.cat, best: x.best }))])) };
  }
  broadcast() {
    this.st.seq++;
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a) this.send(ws, this.view(a.acc)); }
  }
  async arm(at) { this.st.phaseEnd = at; await this.ctx.storage.setAlarm(Math.max(Date.now() + 30, at)); }
  async alarm() { await this.tick(); }

  // ---- 玩家訊息 ----
  async webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment(); if (!a || !this.st) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const s = this.st, i = this.seatOf(a.acc), me = i >= 0 ? s.seats[i] : null;
    if (m.t === 'ping') { this.send(ws, { t: 'pong', now: Date.now() }); if (s.phaseEnd && Date.now() > s.phaseEnd + 2000) await this.tick(); return; }
    if (m.t === 'hello') {
      a.name = clean(m.name, 12) || '玩家'; a.av = clean(m.av, 8) || 'p01'; ws.serializeAttachment(a);
      if (me) { me.away = 0; me.name = a.name; me.av = a.av; }
      else if (m.sit !== false) {
        const want = Number.isInteger(m.seat) && m.seat >= 0 && m.seat < PK.maxSeats && !s.seats[m.seat] ? m.seat : -1;
        if (!this.sit(a, want)) this.send(ws, { t: 'note', msg: '這一桌坐滿了，正在幫您看其他桌', code: 'full' });
      }
      await this.after(); return;
    }
    if (m.t === 'sit' && !me) { const want = Number(m.seat); if (s.seats[want] || !this.sit(a, want)) this.send(ws, { t: 'note', msg: '這個位子有人了' }); await this.after(); return; }
    if (!me) return;
    if (m.t === 'act') {
      const h = s.h; if (!h || s.phase !== 'act' || s.map[h.cur] !== i) return;
      const p = h.ps[h.cur], before = p.contrib;
      const err = act(h, p.sid, { type: m.a, to: m.to });
      if (err) return this.send(ws, { t: 'note', msg: err });
      if (s.usingBank && me.bankFrom) me.bank = Math.max(0, me.bank - Math.ceil((Date.now() - me.bankFrom) / 1000)); // 用了多少時間銀行就扣多少
      me.idle = 0; this.afterAct(p, m.a, before);
      await this.after(); return;
    }
    if (m.t === 'bank') { // 輪到自己時按「延長」：從時間銀行拿最多 15 秒加到這一步
      const h = s.h; if (!h || s.phase !== 'act' || s.map[h.cur] !== i || s.usingBank || !(me.bank > 0)) return;
      const add = Math.min(PK.bankStep, me.bank); me.bank -= add; s.phaseEnd += add * 1000;
      await this.arm(s.phaseEnd); await this.save(); this.broadcast(); return;
    }
    if (m.t === 'pre') { me.pre = ['fold', 'check', 'call', 'any'].includes(m.k) ? m.k : null; me.preAt = s.h ? s.h.curBet : 0; return; } // 預先動作（只存在伺服器，不廣播）
    if (m.t === 'profile') { me.name = clean(m.name, 12) || me.name; me.av = clean(m.av, 8) || me.av; a.name = me.name; a.av = me.av; ws.serializeAttachment(a); await this.after(); return; }
    if (m.t === 'emo' || m.t === 'drink' || m.t === 'chat') {
      const now = Date.now(); if (now - (me.emoAt || 0) < 1200) return; me.emoAt = now;
      if (m.t === 'drink' && (!DRINKS.includes(m.k) || !s.seats[m.to])) return;
      if (typeof m.k !== 'string') return;
      let k = m.k;
      if (m.t === 'chat') { k = k.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40); if (!k) return; } // 打字聊天：最多 40 字
      else if (k.length > 12) return;
      this.all({ t: m.t, from: i, to: m.to ?? -1, k }); return;
    }
    if (m.t === 'tip') {
      const amt = PK.tips.includes(Number(m.amt)) ? Number(m.amt) : 0;
      const p = this.handSeat(i), have = p ? p.stack : me.stack;
      if (!amt || have < amt) return this.send(ws, { t: 'note', msg: '籌碼不夠' });
      if (p && !s.h.done) { if (p.stack - amt < 0) return; p.stack -= amt; p.start -= amt; } else me.stack -= amt;
      s.stats.tips += amt; await this.globalStat({ tips: amt });
      this.all({ t: 'tip', from: i, amt }); await this.after(); return;
    }
    if (m.t === 'sitout') { me.sitOut = !!m.on; await this.after(); return; }
    if (m.t === 'rebuy') { const p = this.handSeat(i); if (p || me.stack >= PK.bb) return this.send(ws, { t: 'note', msg: '籌碼用完才能補滿' }); me.stack = PK.buyin; me.bought += PK.buyin; me.sitOut = false; await this.after(); return; }
    if (m.t === 'rit' && s.phase === 'rit' && s.rit.ask.includes(i)) { s.rit.yes[i] = !!m.yes; if (s.rit.ask.every((k) => s.rit.yes[k] !== undefined)) await this.tick(true); else await this.after(); return; }
    if (m.t === 'ins' && s.phase === 'ins' && s.ins && s.ins.seat === i) {
      const amt = Math.floor(Number(m.amt) || 0); const p = this.handSeat(i);
      if (amt > 0 && amt <= s.ins.max && p && p.stack >= amt) { p.stack -= amt; p.start -= amt; s.insBought = { seat: i, op: s.ins.op, amt, odds: s.ins.odds, outs: s.ins.outs }; this.all({ t: 'insBuy', seat: i, amt, odds: s.ins.odds }); }
      await this.tick(true); return;
    }
    if (m.t === 'show' && s.h && s.h.done && s.phase === 'show') { const p = this.handSeat(i); if (p && !p.folded) { s.h.showCards = { ...(s.h.showCards || {}), [p.sid]: true }; await this.after(); } return; }
    if (m.t === 'rabbit' && s.h && s.h.done && !s.h.shown && s.phase === 'show' && !s.rabbit) {
      const h = s.h; const bd = h.board.slice(); const dk = h.deck.slice(); while (bd.length < 5) { dk.shift(); bd.push(dk.shift()); }
      s.rabbit = { by: i, board: bd }; h.board = bd; if (s.phaseEnd < Date.now() + 3500) await this.arm(Date.now() + 3500); await this.after(); return; // 給大家 3.5 秒看清楚
    }
    if (m.t === 'hist') { return this.send(ws, { t: 'hist', list: s.hist.map((x) => this.histView(x, a.acc)) }); }
    if (m.t === 'leave') { await this.leave(i, ws); return; }
  }
  handSeat(seat) { const s = this.st, k = s.map.indexOf(seat); return s.h && k >= 0 ? s.h.ps[k] : null; }
  sit(a, want) {
    const s = this.st; let i = want;
    if (i < 0) { const free = []; for (let k = 0; k < PK.maxSeats; k++) if (!s.seats[k]) free.push(k); if (!free.length) this.dropBot(true); for (let k = 0; k < PK.maxSeats; k++) if (!s.seats[k]) { i = k; break; } }
    if (i < 0) return false;
    s.seats[i] = { acc: a.acc, name: a.name || '玩家', av: a.av || 'p01', stack: PK.buyin, bought: PK.buyin, bank: PK.bankSec, ai: false, at: Date.now(), st: { n: 0, v: 0, r: 0 }, won: 0 };
    this.dropBot(false);
    this.all({ t: 'join', seat: i });
    return true;
  }
  dropBot(now) { // 有真人進來：系統玩家退一個（不在這手牌裡的先走；都在牌局中就等這手打完）
    const s = this.st;
    const bots = s.seats.map((x, k) => [x, k]).filter(([x]) => x && x.ai && !x.leaving);
    if (!bots.length) return;
    const idle = bots.find(([, k]) => !this.handSeat(k) || (s.h && s.h.done));
    if (idle && (now || this.humans().length + bots.length > PK.botTarget)) { s.seats[idle[1]] = null; return; }
    if (this.humans().length + bots.length > PK.botTarget) bots[0][0].leaving = true;
  }
  async leave(i, ws) {
    const s = this.st, p = this.handSeat(i);
    if (p && !s.h.done && !p.folded) { // 牌局中離開：輪到他時自動棄牌，這手結束才真正離座
      s.seats[i].gone = true; s.seats[i].acc = 'gone-' + s.seats[i].acc;
      if (s.map[s.h.cur] === i && s.phase === 'act') { const before = p.contrib; act(s.h, p.sid, { type: 'fold' }); this.afterAct(p, 'fold', before); }
    } else s.seats[i] = null;
    if (ws) { this.send(ws, { t: 'left' }); ws.close(1000, 'left'); }
    this.all({ t: 'leave', seat: i });
    await this.after();
  }
  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }
  async gone(ws) {
    const a = ws.deserializeAttachment(); if (!a || !this.st) return;
    if (this.ctx.getWebSockets(a.acc).some((w) => w !== ws && w.readyState === 1)) return;
    const i = this.seatOf(a.acc); if (i >= 0) { this.st.seats[i].away = Date.now(); await this.after(); }
  }

  afterAct(p, kind, before) {
    const s = this.st, h = s.h, seat = s.seats[s.map[h.ps.indexOf(p)]];
    p.lastAct = { a: kind === 'raise' ? (p.allIn ? 'allin' : (before === p.contrib ? 'check' : 'raise')) : kind, amt: p.bet };
    if (h.street === 'pre' && seat && seat.st && !seat.cnt) { if (kind === 'call' || kind === 'raise') { seat.st.v++; seat.cnt = 1; } }
    if (h.street === 'pre' && seat && seat.st && kind === 'raise' && !seat.pfr) { seat.st.r++; seat.pfr = 1; }
    s.usingBank = false;
  }

  async after() { await this.tick(false); }

  // ---- 牌局狀態機 ----
  async tick(force) {
    const s = this.st, now = Date.now(); if (!s) return;
    // 斷線太久、坐著不玩太久的人請離桌
    for (let k = 0; k < PK.maxSeats; k++) { const x = s.seats[k]; if (!x || x.ai) continue;
      if ((x.away && now - x.away > PK.awayKickMs) || (x.sitOut && now - (x.sitOutAt || (x.sitOutAt = now)) > PK.sitOutKickMs)) { if (!this.handSeat(k) || (s.h && s.h.done)) s.seats[k] = null; }
      if (!x.sitOut) x.sitOutAt = 0; }
    if (!this.humans().length && (!s.h || s.h.done)) { s.seats = s.seats.map((x) => (x && x.ai ? null : x)); s.phase = 'wait'; s.h = null; s.map = []; await this.save(); await this.ctx.storage.deleteAlarm(); this.broadcast(); await this.report(); return; }
    const due = force || now >= s.phaseEnd - 20 || (s.phase === 'wait' && this.ready().length >= 2);
    if (s.phase === 'act') {
      const h = s.h, p = h.ps[h.cur], seat = s.seats[s.map[h.cur]];
      if (seat && seat.ai) { if (now >= s.phaseEnd - 20) this.botAct(); }
      else if (seat && seat.pre && this.tryPre(seat, p)) { /* 預先動作已經做了 */ }
      else if (seat && seat.gone) { const before = p.contrib; act(h, p.sid, { type: 'fold' }); this.afterAct(p, 'fold', before); }
      else if (seat && (seat.sitOut || seat.away) && now >= (s.turnAt || 0) + 1500) this.autoAct(p, seat);
      else if (due) {
        if (seat && !s.usingBank && seat.bank > 0) { s.usingBank = true; s.phaseEnd = now + seat.bank * 1000; seat.bankFrom = now; await this.arm(s.phaseEnd); await this.save(); this.broadcast(); return; }
        if (seat && s.usingBank) seat.bank = 0;
        this.autoAct(p, seat);
        if (seat) { seat.idle = (seat.idle || 0) + 1; if (seat.idle >= 2) seat.sitOut = true; }
      }
    } else if (s.phase === 'rit' && due) {
      const yes = s.rit.ask.every((k) => s.rit.yes[k] === true);
      this.startRunout(yes ? 2 : 1);
    } else if (s.phase === 'ins' && due) {
      this.doRunout();
    } else if (s.phase === 'runout' && due) {
      this.finishHand();
    } else if ((s.phase === 'show' || s.phase === 'wait' || s.phase === 'next') && due) {
      if (s.phase === 'show') this.cleanup();
      this.maybeBots(now);
      if (this.ready().length >= 2) { if (s.phase !== 'next') { s.phase = 'next'; s.phaseEnd = now + (s.handNo ? 300 : PK.nextMs); } else this.startHand(); }
      else { s.phase = 'wait'; s.phaseEnd = s.waitSince ? s.waitSince + PK.botWaitMs : now + PK.botWaitMs; if (!s.waitSince) s.waitSince = now; }
    }
    // 輪到誰之後的行為
    if (s.phase === 'act' && s.h && (s.h.done || s.h.allInRunout || s.h.cur < 0)) this.handFlow();
    if (s.phase === 'act' && s.h && s.h.cur >= 0 && s.turnIdx !== s.h.cur + ':' + s.h.log.length) { // 換人了：重設計時
      s.turnIdx = s.h.cur + ':' + s.h.log.length; s.turnAt = now; s.usingBank = false;
      const seat = s.seats[s.map[s.h.cur]];
      s.phaseEnd = now + (seat && seat.ai ? 900 + Math.floor(rnd() * 1800) : PK.actMs);
    }
    await this.arm(s.phase === 'act' && s.h && s.seats[s.map[s.h.cur]] && !s.seats[s.map[s.h.cur]].ai && (s.seats[s.map[s.h.cur]].pre || s.seats[s.map[s.h.cur]].sitOut || s.seats[s.map[s.h.cur]].away) ? Math.min(s.phaseEnd, now + 500) : s.phaseEnd);
    await this.save(); this.broadcast();
    await this.report();
  }
  async report() { // 人數有變就告訴大廳（配桌、選桌畫面用）
    const s = this.st, key = s.seats.map((x) => (x ? (x.ai ? 'b' : 'h') : '-')).join('');
    if (key === this._rk) return; this._rk = key;
    try { const lb = this.env.PKLOBBY.get(this.env.PKLOBBY.idFromName('main')); await lb.fetch('https://lobby/count', { method: 'POST', body: JSON.stringify({ name: s.name, n: s.seats.filter(Boolean).length, humans: this.humans().length }) }); } catch {}
  }
  ready() { return this.st.seats.map((x, k) => [x, k]).filter(([x]) => x && !x.sitOut && !x.leaving && !x.gone && !(x.away && Date.now() - x.away > 30000) && x.stack >= PK.bb).map(([, k]) => k); }
  tryPre(seat, p) {
    const h = this.st.h, L = legal(h); if (!L) return false;
    const k = seat.pre; let a = null;
    if (k === 'fold') a = L.canCheck ? { type: 'check' } : { type: 'fold' };
    else if (k === 'check') a = L.canCheck ? { type: 'check' } : null;
    else if (k === 'call') a = h.curBet === seat.preAt ? { type: L.canCheck ? 'check' : 'call' } : null;
    else if (k === 'any') a = { type: L.canCheck ? 'check' : 'call' };
    seat.pre = null;
    if (!a) return false;
    const before = p.contrib; act(h, p.sid, a); this.afterAct(p, a.type, before); return true;
  }
  autoAct(p, seat) { const h = this.st.h, L = legal(h); if (!L) return; const before = p.contrib; act(h, p.sid, L.canCheck ? { type: 'check' } : { type: 'fold' }); this.afterAct(p, L.canCheck ? 'check' : 'fold', before); }

  startHand() {
    const s = this.st, ready = this.ready();
    // 按鈕往下一個有人的座位移
    let b = s.btnSeat; for (let k = 1; k <= PK.maxSeats; k++) { const c = (b + k + PK.maxSeats) % PK.maxSeats; if (ready.includes(c)) { b = c; break; } }
    s.btnSeat = b;
    const order = []; for (let k = 0; k < PK.maxSeats; k++) { const c = (b + k) % PK.maxSeats; if (ready.includes(c)) order.push(c); }
    s.map = order;
    for (const k of order) { const x = s.seats[k]; x.cnt = 0; x.pfr = 0; x.pre = null; if (x.st) x.st.n++; }
    s.handNo++;
    if (s.handNo % 10 === 0) for (const k of order) s.seats[k].bank = Math.min(PK.bankSec, s.seats[k].bank + PK.bankAdd);
    s.h = newHand(order.map((k) => ({ sid: sidOf(), stack: s.seats[k].stack })), 0, { sb: PK.sb, bb: PK.bb, rakePct: PK.rakePct, rakeCap: PK.rakeCap }, shuffle(rnd));
    for (const p of s.h.ps) p.lastAct = null;
    s.eq = null; s.rit = null; s.ins = null; s.insBought = null; s.rabbit = null; s.runout = null; s.turnIdx = null; s.waitSince = 0;
    s.phase = 'act';
    this.all({ t: 'deal', handNo: s.handNo, seats: order, btn: b });
    this.handFlow();
  }
  // 一手牌每次動作後：結束了、全下了，或繼續輪下一個
  handFlow() {
    const s = this.st, h = s.h;
    if (h.done) return this.toShow();
    if (h.allInRunout || h.cur < 0) {
      // 全下：攤牌、算勝率；兩個人就問要不要發兩次
      h.shown = true;
      const live = h.ps.map((p, k) => [p, k]).filter(([p]) => !p.folded);
      const e = equity(live.map(([p]) => p.cards), h.board, [], rnd, 2500);
      s.eq = Object.fromEntries(live.map(([, k], j) => [s.map[k], Math.round(e[j] * 1000) / 10]));
      if (live.length === 2 && h.board.length < 5) {
        const ask = live.map(([, k]) => s.map[k]).filter((k) => !s.seats[k].ai);
        const yes = {}; for (const [, k] of live) if (s.seats[s.map[k]].ai) yes[s.map[k]] = rnd() < 0.5;
        if (ask.length) { s.phase = 'rit'; s.rit = { ask, yes }; s.phaseEnd = Date.now() + PK.ritMs; return; }
        return this.startRunout(Object.values(yes).every(Boolean) ? 2 : 1);
      }
      return this.startRunout(1);
    }
  }
  startRunout(runs) {
    const s = this.st, h = s.h; s.runs = runs;
    // 保險：只發一次、兩個人、翻牌或轉牌全下時，給領先的人買
    if (runs === 1 && h.board.length >= 3 && h.board.length < 5) {
      const live = h.ps.map((p, k) => [p, k]).filter(([p]) => !p.folded);
      if (live.length === 2) {
        const sc = live.map(([p]) => evalHand([...p.cards, ...h.board]));
        const lead = sc[0] > sc[1] ? 0 : sc[1] > sc[0] ? 1 : -1;
        if (lead >= 0) {
          const [lp, lk] = live[lead], [op] = live[1 - lead];
          const used = new Set([...lp.cards, ...op.cards, ...h.board]); let lose = 0, tot = 0; const outs = new Set();
          const rest = []; for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
          if (h.board.length === 4) for (const c of rest) { tot++; const bd = [...h.board, c]; if (evalHand([...op.cards, ...bd]) > evalHand([...lp.cards, ...bd])) { lose++; outs.add(c); } }
          else for (let x = 0; x < rest.length; x++) for (let y = x + 1; y < rest.length; y++) { tot++; const bd = [...h.board, rest[x], rest[y]]; if (evalHand([...op.cards, ...bd]) > evalHand([...lp.cards, ...bd])) { lose++; } }
          if (h.board.length === 3) for (const c of rest) { const bd = [...h.board, c]; if (evalHand([...op.cards, ...bd]) > evalHand([...lp.cards, ...bd])) outs.add(c); }
          const q = lose / tot, odds = insOdds(q), seat = s.map[lk];
          const stake = Math.min(lp.contrib, op.contrib) * 2; // 領先的人這手能贏到的大約金額
          if (odds > 0 && !s.seats[seat].ai && lp.stack > 0) {
            s.ins = { op: op.sid, seat, q: Math.round(q * 1000) / 10, outs: outs.size, odds, max: Math.min(lp.stack, Math.floor(stake / odds)) };
            if (s.ins.max > 0) { s.phase = 'ins'; s.phaseEnd = Date.now() + PK.insMs; return; }
          }
        }
      }
    }
    this.doRunout();
  }
  doRunout() {
    const s = this.st, h = s.h, from = h.board.length;
    runOut(h, s.runs || 1);
    s.phase = 'runout'; s.runout = { at: Date.now(), from };
    const steps = from === 0 ? 3 : 5 - from; // 0→翻牌、轉牌、河牌 3 步
    s.phaseEnd = Date.now() + PK.streetMs * (steps + 0.5);
  }
  finishHand() { this.toShow(); }
  toShow() {
    const s = this.st, h = s.h, r = h.result;
    if (r.shown) h.shown = true;
    if (s.insBought) { // 保險結算：領先的人最後沒拿到他那一池就賠
      const b = s.insBought, p = this.handSeat(b.seat);
      const o = h.ps.find((q) => q.sid === b.op);
      const lost = p && o && evalHand([...o.cards, ...h.board]) > evalHand([...p.cards, ...h.board]); // 對手補到牌反超才賠
      const pay = lost ? Math.floor(b.amt * b.odds) : 0;
      if (p) p.stack += pay;
      const houseNet = b.amt - pay; s.stats.ins += houseNet; b.pay = pay; this.globalStat({ ins: houseNet });
    }
    s.stats.rake += r.rake; s.stats.hands++; this.globalStat({ rake: r.rake, hands: 1 });
    for (let k = 0; k < s.map.length; k++) { const seat = s.seats[s.map[k]], p = h.ps[k]; if (!seat) continue; seat.stack = p.stack; if (r.won[p.sid] > 0) seat.won = (seat.won || 0) + 1; }
    for (const seat of s.seats) if (seat && seat.ai && seat.stack < PK.bb * 20) seat.stack = PK.buyin;
    // 手牌紀錄（最近 30 手）
    s.hist.unshift({ no: s.handNo, at: Date.now(), btn: s.btnSeat, board: h.boards || [h.board], shown: h.shown, rake: r.rake,
      ps: h.ps.map((p, k) => ({ seat: s.map[k], name: s.seats[s.map[k]]?.name || '', acc: s.seats[s.map[k]]?.acc || '', cards: p.cards, folded: p.folded, net: r.net[p.sid], start: p.start })),
      log: h.log.map((e) => ({ seat: e.sid ? this.seatBySid(e.sid) : -1, a: e.a, amt: e.amt, to: e.to, street: e.street, board: e.board })) });
    s.hist = s.hist.slice(0, 30);
    s.phase = 'show';
    const big = r.pots.reduce((a, p) => a + p.amt, 0) >= PK.bb * 50;
    s.phaseEnd = Date.now() + (h.shown ? PK.showMs + (big ? 1500 : 0) + (h.boards && h.boards.length > 1 ? 2500 : 0) : PK.foldShowMs);
    this.all({ t: 'end', handNo: s.handNo });
  }
  histView(x, acc) {
    return { ...x, ps: x.ps.map((p) => ({ seat: p.seat, name: p.name, folded: p.folded, net: p.net, start: p.start, me: p.acc === acc, cards: p.acc === acc || (x.shown && !p.folded) ? p.cards : null })), board: x.board };
  }
  cleanup() {
    const s = this.st;
    for (let k = 0; k < PK.maxSeats; k++) { const x = s.seats[k]; if (x && ((x.ai && x.leaving) || x.gone)) s.seats[k] = null; }
    s.h = null; s.map = []; s.eq = null; s.rabbit = null; s.insBought = null; s.runout = null;
  }
  maybeBots(now) {
    const s = this.st, hs = this.humans().filter((x) => !x.sitOut && !x.away && !x.gone);
    if (hs.length !== 1) { // 真人 2 個以上：系統玩家逐步退場
      if (hs.length >= 2) for (let k = 0; k < PK.maxSeats; k++) if (s.seats[k] && s.seats[k].ai && this.humans().length + s.seats.filter((x) => x && x.ai).length > PK.botTarget) s.seats[k] = null;
      return;
    }
    if (!s.waitSince && s.seats.filter((x) => x && x.ai).length === 0) { s.waitSince = now; return; }
    if (s.seats.filter((x) => x && x.ai).length === 0 && now - s.waitSince < PK.botWaitMs) return;
    const used = new Set(s.seats.filter(Boolean).map((x) => x.name));
    while (s.seats.filter(Boolean).length < PK.botTarget) {
      const k = s.seats.findIndex((x, j) => !x && j % 2 === 1) >= 0 ? s.seats.findIndex((x, j) => !x && j % 2 === 1) : s.seats.findIndex((x) => !x);
      if (k < 0) break;
      const name = BOT_NAMES.filter((n) => !used.has(n))[Math.floor(rnd() * 6)] || '玩家'; used.add(name);
      s.seats[k] = { acc: 'bot-' + sidOf(), name, av: (rnd() < 0.5 ? 'p' : 'a') + String(1 + Math.floor(rnd() * 16)).padStart(2, '0'), stack: PK.buyin, bought: PK.buyin, bank: 0, ai: true, style: rnd(), st: { n: 0, v: 0, r: 0 } };
    }
  }
  // 系統玩家：用勝率決定，略帶隨機；看不到任何真人看不到的牌
  botAct() {
    const s = this.st, h = s.h, p = h.ps[h.cur], seat = s.seats[s.map[h.cur]], L = legal(h); if (!L) return;
    const opp = h.ps.filter((q) => !q.folded && q !== p).length;
    // 對手牌未知：抽樣
    let win = 0; const N = 250;
    for (let t = 0; t < N; t++) {
      const used = new Set([...p.cards, ...h.board]); const rest = []; for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      let o = 0; const bd = h.board.concat(rest.slice(0, 5 - h.board.length)); o = 5 - h.board.length;
      const mine = evalHand([...p.cards, ...bd]); let best = true, tie = false;
      for (let k = 0; k < opp; k++) { const v = evalHand([rest[o + 2 * k], rest[o + 2 * k + 1], ...bd]); if (v > mine) { best = false; break; } if (v === mine) tie = true; }
      if (best) win += tie ? 0.5 : 1;
    }
    const eq = win / N, pot = L.pot, toCall = L.toCall, odds = toCall / (pot + toCall || 1), loose = 0.08 * seat.style, r = rnd();
    let a;
    if (eq > 0.72 + loose * -1 && L.canRaise && r < 0.75) a = { type: 'raise', to: Math.min(L.maxTo, Math.max(L.minTo, h.curBet + Math.round(((pot * (0.5 + rnd() * 0.5)) / PK.sb)) * PK.sb)) };
    else if (eq > 0.5 && L.canRaise && r < 0.25 + loose) a = { type: 'raise', to: Math.min(L.maxTo, Math.max(L.minTo, h.curBet + Math.round(((pot * 0.6) / PK.sb)) * PK.sb)) };
    else if (L.canCheck) a = r < 0.08 + loose && L.canRaise ? { type: 'raise', to: Math.min(L.maxTo, L.minTo) } : { type: 'check' };
    else if (eq + loose > odds + 0.05 || (h.street === 'pre' && toCall <= PK.bb * 2 && eq > 0.3)) a = { type: 'call' };
    else a = { type: 'fold' };
    const before = p.contrib; const e = act(h, p.sid, a); if (e) act(h, p.sid, L.canCheck ? { type: 'check' } : { type: 'fold' });
    this.afterAct(p, e ? (L.canCheck ? 'check' : 'fold') : a.type, before);
  }
  async globalStat(d) { try { const lb = this.env.PKLOBBY.get(this.env.PKLOBBY.idFromName('main')); await lb.fetch('https://lobby/stat', { method: 'POST', body: JSON.stringify(d) }); } catch {} }
}

// 德撲大廳：桌子清單、自動配桌、公司盈利統計（抽水、小費、保險）
export class PokerLobby extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    const st = (await this.ctx.storage.get('st')) || { tables: {}, stats: { rake: 0, tips: 0, ins: 0, hands: 0 }, seq: 0 };
    const b = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
    if (url.pathname === '/stat') { for (const k of ['rake', 'tips', 'ins', 'hands']) st.stats[k] += Number(b[k]) || 0; await this.ctx.storage.put('st', st); return Response.json({ ok: true }); }
    if (url.pathname === '/stats') return Response.json(st.stats);
    if (url.pathname === '/pick') { // 自動配桌：真人最多、還沒坐滿的那桌；都滿了開新桌
      for (const [k, t] of Object.entries(st.tables)) if (!t.humans && Date.now() - t.at > 600000) delete st.tables[k];
      let pick = null;
      for (const [k, t] of Object.entries(st.tables)) if (t.humans < 8 && t.humans > 0 && (!pick || t.humans > st.tables[pick].humans)) pick = k;
      if (!pick) { const used = new Set(Object.keys(st.tables)); for (let n = 1; ; n++) if (!used.has('pk-' + n)) { pick = 'pk-' + n; break; } st.tables[pick] = { n: 0, humans: 0, at: Date.now() }; }
      await this.ctx.storage.put('st', st);
      return Response.json({ table: pick });
    }
    if (url.pathname === '/list') return Response.json({ tables: Object.entries(st.tables).map(([k, t]) => ({ name: k, n: t.n, humans: t.humans })).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })) });
    if (url.pathname === '/count') { st.tables[b.name] = { n: b.n, humans: b.humans, at: Date.now() }; await this.ctx.storage.put('st', st); return Response.json({ ok: true }); }
    return Response.json({ error: 'not found' }, { status: 404 });
  }
}
