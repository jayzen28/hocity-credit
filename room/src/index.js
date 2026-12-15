// 豪彩城 多人牌桌伺服器（Cloudflare Worker + Durable Objects）
// 流程：遊戲頁向信用盤拿入場券（簽過名）→ 連 /ws?ticket=…&tier=… → 這裡驗簽 → 配桌大廳（Lobby）挑一桌 → 轉給那一桌（Table）。
// 一桌一個 Table：洗牌發牌、倒數、補 AI、斷線處理都在這裡；每局結算呼叫信用盤 /api/mp/round 寫注單、改籌碼。
// 帳的規則（Jay 2026-12-15）：真人之間的輸贏直接轉給贏家；抽水＝玩家輸的錢、照占成分；AI＝大股東（莊家），跟 AI 的輸贏照占成分。
import { DurableObject } from 'cloudflare:workers';
import { HILO } from './games/hilo.js';

const GAMES = { hilo: HILO };
const WAIT_AI_MS = 30000; // 只有一個真人等 30 秒沒人進來就派 AI（Jay 12/15）。環境變數 MP_AI=1 才開，預設關（12/15 補位揭露方式還沒定案）
const AWAY_KICK_MS = 20000; // 斷線超過 20 秒：自動離桌、籌碼退回
// 補位的系統玩家：外觀跟真人一樣（Jay 12/15：不能標「電腦」），名字也照真人的遮罩格式；規則說明裡有寫「座位可能由系統玩家補位」。
// 系統玩家照一般機率玩，看不到任何真人看不到的資訊。
const AI_CH = 'abcdefghjkmnpqrstuvwxyz23456789';
const sidOf = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');

const enc = new TextEncoder();
const unb64u = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
async function verifyTicket(env, ticket) {
  const [body, sig] = String(ticket || '').split('.');
  if (!body || !sig || !env.MP_SECRET) return null;
  const key = await crypto.subtle.importKey('raw', enc.encode(env.MP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('HMAC', key, unb64u(sig), enc.encode(body)))) return null;
  const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
  if (!p || !(p.e > Date.now() / 1000)) return null;
  return p;
}
const r2 = (x) => Math.round(x * 100) / 100;
const rnd = () => { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] / 2 ** 32; };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true });
    if (url.pathname !== '/ws') return new Response('not found', { status: 404 });
    if (request.headers.get('upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
    const id = await verifyTicket(env, url.searchParams.get('ticket'));
    if (!id) return new Response('bad ticket', { status: 401 });
    const G = GAMES[id.m];
    const tier = Math.max(0, Math.min((id.t || []).length - 1, Number(url.searchParams.get('tier')) || 0));
    const ante = Number((id.t || [])[tier]);
    if (!G || !(ante > 0)) return new Response('bad game', { status: 400 });
    const poolKey = `${id.g}|${id.p}|${ante}`;
    const lobby = env.LOBBY.get(env.LOBBY.idFromName(poolKey));
    const { table } = await (await lobby.fetch('https://lobby/assign', { method: 'POST', body: JSON.stringify({ acc: id.a, max: G.maxSeats }) })).json();
    const stub = env.TABLE.get(env.TABLE.idFromName(table));
    const ident = { acc: id.a, name: id.n, game: id.g, mode: id.m, pool: id.p, ante, bx: id.bx || 20, table, poolKey };
    const fwd = new Request('https://table/ws', { headers: request.headers });
    fwd.headers.set('x-ident', JSON.stringify(ident));
    return stub.fetch(fwd);
  },
};

// 配桌大廳：同一款遊戲、同一個幣別幣值、同一個底注的所有桌子。記每桌幾個真人，新來的人坐最滿但還沒滿的那桌。
export class Lobby extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    const b = await request.json();
    const tables = (await this.ctx.storage.get('tables')) || {}; // name -> { humans: [acc…] }
    if (url.pathname === '/assign') {
      for (const [name, t] of Object.entries(tables)) if (t.humans.includes(b.acc)) return json({ table: name });
      let pick = null;
      for (const [name, t] of Object.entries(tables)) if (t.humans.length < b.max && (!pick || t.humans.length > tables[pick].humans.length)) pick = name;
      if (!pick) {
        const n = ((await this.ctx.storage.get('seq')) || 0) + 1;
        await this.ctx.storage.put('seq', n);
        pick = `${this.ctx.id.toString().slice(0, 12)}-${n}`;
        tables[pick] = { humans: [] };
      }
      tables[pick].humans.push(b.acc); // 先佔位（Table 坐下失敗或離桌時會回報更新）
      tables[pick].at = Date.now();
      await this.ctx.storage.put('tables', tables);
      return json({ table: pick });
    }
    if (url.pathname === '/update') {
      if (b.humans.length) tables[b.table] = { humans: b.humans, at: Date.now() };
      else delete tables[b.table];
      await this.ctx.storage.put('tables', tables);
      return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  }
}

// 一張牌桌。狀態存在 storage（WebSocket 用 hibernation，沒人說話時物件可以休眠）。
// phase：wait 等人 → bet 下一局倒數 → show 開牌結果 → bet …；沒有真人時停下來。
export class Table extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.st = null;
    ctx.blockConcurrencyWhile(async () => { this.st = (await ctx.storage.get('st')) || null; });
  }
  async save() { await this.ctx.storage.put('st', this.st); }
  G() { return GAMES[this.st.mode]; }
  humans() { return this.st.seats.filter((s) => !s.ai); }
  async pages(path, body) {
    try {
      const r = await fetch(this.env.PAGES_URL + '/api' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mp-key': this.env.MP_SECRET || '' }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { ok: false, code: 'net', message: '連線信用盤失敗，請稍後再試' }; }
  }
  async lobbyUpdate() {
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName(this.st.poolKey));
    await lobby.fetch('https://lobby/update', { method: 'POST', body: JSON.stringify({ table: this.st.table, humans: this.humans().map((s) => s.acc) }) });
  }
  socketsOf(acc) { return this.ctx.getWebSockets(String(acc)); }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  view(acc) {
    const s = this.st;
    return { t: 'state', now: Date.now(), me: acc, game: s.mode, ante: s.ante, phase: s.phase, phaseEnd: s.phaseEnd || 0, round: s.round, rake: this.G().rakePct,
      seats: s.seats.map((x) => ({ id: x.sid, name: x.name, chips: x.chips, away: !!x.away, me: x.acc === acc && !x.ai, leaving: !!x.leaving })),
      last: s.last || null };
  }
  broadcast() { for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a) this.send(ws, this.view(a.acc)); } }
  async arm(ms) { this.st.alarmAt = Date.now() + ms; await this.ctx.storage.setAlarm(this.st.alarmAt); }

  async fetch(request) {
    const ident = JSON.parse(request.headers.get('x-ident') || 'null');
    if (!ident) return new Response('no ident', { status: 400 });
    if (!this.st) this.st = { table: ident.table, poolKey: ident.poolKey, game: ident.game, mode: ident.mode, pool: ident.pool, ante: ident.ante, seats: [], phase: 'wait', round: 0, aiSeq: 0 };
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [String(ident.acc)]);
    server.serializeAttachment({ acc: ident.acc });
    const fail = async (msg) => { this.send(server, { t: 'err', msg }); server.close(4000, 'sit failed'); await this.lobbyUpdate(); };
    let seat = this.st.seats.find((s) => !s.ai && s.acc === ident.acc);
    if (seat) { // 斷線重連
      seat.away = null; seat.name = ident.name;
      for (const ws of this.socketsOf(ident.acc)) if (ws !== server) { this.send(ws, { t: 'err', msg: '你在別的視窗打開了這一桌' }); ws.close(4001, 'replaced'); }
    } else {
      if (this.humans().length >= this.G().maxSeats) { await fail('這一桌坐滿了，請重新進入'); return new Response(null, { status: 101, webSocket: client }); }
      const r = await this.pages('/mp/sit', { acc: ident.acc, game: ident.game, game_name: this.G().name, table: this.st.table, pool: ident.pool, buyin: r2(ident.ante * ident.bx), min: r2(ident.ante * 3) });
      if (!r.ok) { await fail(r.message || '坐下失敗'); return new Response(null, { status: 101, webSocket: client }); }
      if (this.st.seats.length >= this.G().maxSeats) { const k = this.st.seats.findIndex((s) => s.ai); if (k >= 0) this.st.seats.splice(k, 1); } // 讓 AI 讓位
      seat = { acc: ident.acc, sid: sidOf(), name: ident.name, chips: r.chips, ai: false, away: null, at: Date.now() };
      this.st.seats.push(seat);
      if (this.st.phase === 'idle') this.st.phase = 'wait';
      await this.lobbyUpdate();
    }
    await this.step(true);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, msg) {
    const a = ws.deserializeAttachment(); if (!a || !this.st) return;
    let m; try { m = JSON.parse(msg); } catch { return; }
    const seat = this.st.seats.find((s) => !s.ai && s.acc === a.acc);
    if (m.t === 'ping') return this.send(ws, { t: 'pong', now: Date.now() });
    if (m.t === 'hello') return this.send(ws, this.view(a.acc));
    if (m.t === 'emo' && seat && typeof m.k === 'string' && m.k.length <= 8) {
      const now = Date.now(); if (now - (seat.emoAt || 0) < 1500) return; seat.emoAt = now;
      for (const w of this.ctx.getWebSockets()) this.send(w, { t: 'emo', from: seat.sid, k: m.k });
      return;
    }
    if (m.t === 'leave' && seat) {
      seat.leaving = true;
      if (this.st.phase !== 'settling') await this.removeHuman(seat, '你已離桌');
      await this.step(true);
    }
  }
  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }
  async gone(ws) {
    const a = ws.deserializeAttachment(); if (!a || !this.st) return;
    if (this.socketsOf(a.acc).some((w) => w !== ws && w.readyState === 1)) return;
    const seat = this.st.seats.find((s) => !s.ai && s.acc === a.acc);
    if (!seat) return;
    seat.away = Date.now();
    await this.save(); this.broadcast();
    if (!this.st.alarmAt || this.st.alarmAt > Date.now() + AWAY_KICK_MS) await this.arm(AWAY_KICK_MS);
  }

  async removeHuman(seat, msg) {
    const r = await this.pages('/mp/leave', { acc: seat.acc, table: this.st.table, game_name: this.G().name });
    if (!r.ok) return false; // 信用盤連不上：留著下次再試
    this.st.seats = this.st.seats.filter((s) => s !== seat);
    for (const ws of this.socketsOf(seat.acc)) { this.send(ws, { t: 'left', returned: r.returned, msg }); ws.close(1000, 'left'); }
    await this.lobbyUpdate();
    return true;
  }

  async alarm() { this.st.alarmAt = 0; await this.step(false); }

  // 牌桌主流程：每次有事情（有人進來、離開、計時到）就跑一次
  async step(fromEvent) {
    const s = this.st, G = this.G(), now = Date.now();
    // 先把上一局沒寫成功的結算補寫
    if (s.pending) {
      const r = await this.pages('/mp/round', s.pending);
      if (!r.ok && !r.dup) { await this.save(); this.broadcast(); return this.arm(5000); }
      if (r.chips) for (const x of s.seats) if (!x.ai && r.chips[x.acc] != null) x.chips = r.chips[x.acc];
      for (const k of r.kick || []) { const x = s.seats.find((y) => !y.ai && y.acc === k); if (x) x.leaving = true; }
      s.pending = null;
      if (s.phase === 'settling') s.phase = 'show';
    }
    // 斷線太久、要離桌的、籌碼不夠的真人：離桌（開牌結果還在播的時候不動，讓大家看完）
    if (s.phase !== 'show' || now >= (s.phaseEnd || 0)) {
      for (const x of [...s.seats]) {
        if (x.ai) continue;
        const why = x.leaving ? '你已離桌' : x.away && now - x.away >= AWAY_KICK_MS ? '斷線太久，已自動離桌' : x.chips < s.ante ? '籌碼不足，已自動離桌，剩下的籌碼已退回額度' : null;
        if (why) await this.removeHuman(x, why);
      }
    }
    const humans = this.humans();
    if (!humans.length) { // 沒有真人：AI 也走，桌子收掉
      s.seats = []; s.phase = 'idle'; s.waitSince = 0;
      await this.save(); await this.ctx.storage.deleteAlarm(); s.alarmAt = 0;
      return;
    }
    // 真人夠了，AI 退場（開牌結果播完才退）
    if (humans.length >= G.minPlayers && s.phase !== 'show') s.seats = s.seats.filter((x) => !x.ai);
    const players = s.seats.filter((x) => x.ai || !x.away);
    if (s.phase === 'wait' || s.phase === 'idle') {
      if (players.length >= G.minPlayers) { s.phase = 'bet'; s.phaseEnd = now + G.betMs; s.waitSince = 0; }
      else {
        if (!s.waitSince) s.waitSince = now;
        if (this.env.MP_AI === '1' && now - s.waitSince >= WAIT_AI_MS) { this.addAi(); s.phase = 'bet'; s.phaseEnd = now + G.betMs; s.waitSince = 0; }
      }
    } else if (s.phase === 'bet') {
      if (players.length < G.minPlayers) { s.phase = 'wait'; s.waitSince = s.waitSince || now; }
      else if (now >= s.phaseEnd) await this.deal();
    } else if (s.phase === 'show') {
      if (now >= s.phaseEnd) { s.phase = players.length >= G.minPlayers ? 'bet' : 'wait'; s.phaseEnd = now + G.betMs; if (s.phase === 'wait') s.waitSince = now; }
    }
    await this.save();
    this.broadcast();
    // 下一次叫醒
    const next = [];
    if (s.phase === 'bet' || s.phase === 'show') next.push(s.phaseEnd - now);
    if (s.phase === 'wait' && s.waitSince && this.env.MP_AI === '1') next.push(s.waitSince + WAIT_AI_MS - now);
    for (const x of s.seats) if (!x.ai && x.away) next.push(x.away + AWAY_KICK_MS - now);
    if (next.length) await this.arm(Math.max(50, Math.min(...next)));
  }

  addAi() {
    const pick = (n) => Array.from({ length: n }, () => AI_CH[Math.floor(rnd() * AI_CH.length)]).join('');
    const name = pick(2) + '***' + pick(1);
    this.st.aiSeq += 1;
    this.st.seats.push({ acc: this.st.aiSeq, sid: sidOf(), name, chips: r2(this.st.ante * 20), ai: true });
  }

  async deal() {
    const s = this.st, G = this.G();
    const parts = s.seats.filter((x) => (x.ai || !x.away) && x.chips >= s.ante);
    if (parts.length < G.minPlayers) { s.phase = 'wait'; s.waitSince = Date.now(); return; }
    s.round += 1;
    const rid = `${s.mode}-${s.table}-${s.round}-${Date.now().toString(36)}`;
    const { pot, out } = G.deal(parts.map((x) => ({ id: x.sid, ai: !!x.ai })), s.ante, rnd);
    // 抽水：贏家贏到的錢（不含自己的底注）× 5%
    const res = out.map((o) => { const seat = parts.find((x) => x.sid === o.id); const won = Math.max(0, o.gross - o.stake); const rake = r2(won * G.rakePct / 100); return { o, seat, rake, payout: r2(o.gross - rake), net: r2(o.gross - rake - o.stake) }; });
    // 算莊家的部分（house）：真人自己付的抽水＋分攤到他身上的 AI 輸贏。AI＝大股東，AI 的抽水是自己付給自己，不算。
    const aiGross = r2(res.filter((x) => x.seat.ai).reduce((t, x) => t + x.o.gross - x.o.stake, 0)); // 正數＝AI 贏
    const hs = res.filter((x) => !x.seat.ai);
    const before = (x) => x.net + x.rake; // 抽水前的輸贏
    const base = aiGross > 0 ? hs.map((x) => Math.max(0, -before(x))) : hs.map((x) => Math.max(0, before(x)));
    const tot = base.reduce((a, b) => a + b, 0);
    const results = hs.map((x, i) => ({ acc: x.seat.acc, stake: x.o.stake, payout: x.payout, house: r2(x.rake + (tot > 0 ? aiGross * base[i] / tot : 0)),
      detail: { card: x.o.card, win: x.o.win, rake: x.rake, pot, players: parts.length, ai: parts.filter((p) => p.ai).length, table: s.table.slice(-6), round: s.round } }));
    // 本機先更新籌碼（畫面用）；信用盤寫成功後再用信用盤回來的數字對齊
    for (const x of res) x.seat.chips = r2(x.seat.chips - x.o.stake + x.payout);
    for (const x of s.seats) if (x.ai && x.chips < s.ante) x.chips = r2(s.ante * 20); // AI 用平台的錢，不會沒錢
    s.last = { round: s.round, pot, hands: res.map((x) => ({ id: x.o.id, card: x.o.card, win: x.o.win, net: x.net, rake: x.rake })) };
    s.phase = 'settling'; s.phaseEnd = Date.now() + G.showMs;
    s.pending = { game: s.game, table: s.table, pool: s.pool, round_id: rid, results, ai: parts.some((p) => p.ai) ? { net: aiGross, rake: 0 } : null,
      result: { game: s.mode, ante: s.ante, pot, hands: s.last.hands } };
    await this.save();
    this.broadcast();
    const r = await this.pages('/mp/round', s.pending);
    if (r.ok || r.dup) {
      if (r.chips) for (const x of s.seats) if (!x.ai && r.chips[x.acc] != null) x.chips = r.chips[x.acc];
      for (const k of r.kick || []) { const x = s.seats.find((y) => !y.ai && y.acc === k); if (x) x.leaving = true; }
      s.pending = null; s.phase = 'show';
    }
  }
}
