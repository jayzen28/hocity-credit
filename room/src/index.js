// 豪彩城 多人牌桌伺服器（Cloudflare Worker + Durable Objects）
// 流程：遊戲頁向信用盤拿入場券（簽過名）→ 連 /ws?ticket=…&tier=… → 這裡驗簽 → 配桌大廳（Lobby）挑一桌 → 轉給那一桌（Table）。
// 一桌一個 Table：洗牌發牌、倒數、補 AI、斷線處理都在這裡；每局結算呼叫信用盤 /api/mp/round 寫注單、改籌碼。
// 帳的規則（Jay 2026-12-15）：真人之間的輸贏直接轉給贏家；抽水＝玩家輸的錢、照占成分；AI＝大股東（莊家），跟 AI 的輸贏照占成分。
import { DurableObject } from 'cloudflare:workers';
import { HILO } from './games/hilo.js';
import { PokerTable, PokerLobby } from './poker/table.js';
export { PokerTable, PokerLobby };
import { SL, SIDES, shuffled, postKind, pairSides, lossMult, betRange, judge, aiDecide, settleSide, POST_ONLY, canAfford, splitRefund } from './games/shelongmen.js';

const GAMES = { hilo: HILO, sl: SL };
const IN_HAND = ['side', 'turn', 'squeeze', 'reveal', 'settling']; // 輪流制遊戲（射龍門）一局進行中：不能進出、不能換 AI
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
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET', 'access-control-allow-headers': '*' };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    // 德撲試玩版（訪客進場、試玩幣）：/poker/ws?acc=…&table=…、/poker/tables、/poker/stats
    if (url.pathname.startsWith('/poker/')) {
      const lobby = env.PKLOBBY.get(env.PKLOBBY.idFromName('main'));
      if (url.pathname === '/poker/tables') return new Response(await (await lobby.fetch('https://lobby/list')).text(), { headers: { 'content-type': 'application/json', ...cors } });
      if (url.pathname === '/poker/stats') return new Response(await (await lobby.fetch('https://lobby/stats')).text(), { headers: { 'content-type': 'application/json', ...cors } });
      if (url.pathname !== '/poker/ws' || request.headers.get('upgrade') !== 'websocket') return new Response('not found', { status: 404 });
      let table = String(url.searchParams.get('table') || '');
      if (!/^pk-\d{1,3}$/.test(table)) table = (await (await lobby.fetch('https://lobby/pick', { method: 'POST', body: '{}' })).json()).table;
      const stub = env.PKTABLE.get(env.PKTABLE.idFromName(table));
      const u = new URL('https://table/ws'); u.searchParams.set('acc', url.searchParams.get('acc') || ''); u.searchParams.set('name', table);
      return stub.fetch(new Request(u, { headers: request.headers }));
    }
    if (url.pathname !== '/ws' && url.pathname !== '/tables') return new Response('not found', { status: 404 });
    if (url.pathname === '/ws' && request.headers.get('upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
    const id = await verifyTicket(env, url.searchParams.get('ticket'));
    if (!id) return new Response('bad ticket', { status: 401, headers: cors });
    const G = GAMES[id.m];
    const tier = Math.max(0, Math.min((id.t || []).length - 1, Number(url.searchParams.get('tier')) || 0));
    const ante = Number((id.t || [])[tier]), cap = Number((id.c || [])[tier]) || 0, noAi = !!(id.na || [])[tier];
    if (!G || !(ante > 0)) return new Response('bad game', { status: 400, headers: cors });
    const poolKey = `${id.g}|${id.p}|${ante}${cap ? '|' + cap : ''}`;
    const lobby = env.LOBBY.get(env.LOBBY.idFromName(poolKey));
    // 選桌畫面：這個底注的桌子（固定 G.tables 桌，另加還有人或有滾存底池的舊桌），每桌人數、底池、排隊人數
    if (url.pathname === '/tables') {
      const r = await (await lobby.fetch('https://lobby/list', { method: 'POST', body: JSON.stringify({ acc: id.a, n: G.tables || 0, max: G.maxSeats }) })).json();
      return new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json', ...cors } });
    }
    const want = Number(url.searchParams.get('table')) || 0; // 玩家在選桌畫面挑的桌號（1～8）；沒給就自動配
    const { table } = await (await lobby.fetch('https://lobby/assign', { method: 'POST', body: JSON.stringify({ acc: id.a, max: G.maxSeats, want }) })).json();
    const stub = env.TABLE.get(env.TABLE.idFromName(table));
    const ident = { acc: id.a, name: id.n, game: id.g, mode: id.m, pool: id.p, ante, cap, noAi, bx: id.bx || 20, table, poolKey };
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
    const nameOf = (n) => `${this.ctx.id.toString().slice(0, 12)}-${n}`;
    if (url.pathname === '/list') {
      const mine = Object.entries(tables).find(([, t]) => (t.humans || []).includes(b.acc));
      const names = new Set(Array.from({ length: b.n || 0 }, (_, i) => nameOf(i + 1)));
      for (const [name, t] of Object.entries(tables)) if ((t.humans || []).length || (t.carry || 0) > 0 || (t.pot || 0) > 0) names.add(name);
      const list = [...names].map((name) => { const t = tables[name] || {}; const no = Number(name.split('-').pop());
        return { no, humans: (t.humans || []).length, seats: t.seats || (t.humans || []).length, pot: ((t.pot || 0) || (t.carry || 0)) / 100, queue: t.queue || 0, max: b.max }; }).sort((x, y) => x.no - y.no);
      return json({ ok: true, tables: list, mine: mine ? Number(mine[0].split('-').pop()) : 0 });
    }
    if (url.pathname === '/assign') {
      for (const [name, t] of Object.entries(tables)) if (t.humans.includes(b.acc)) return json({ table: name });
      if (b.want > 0) { // 玩家自己挑的桌：直接進那一桌（坐滿的話 Table 會讓他排隊）
        const name = nameOf(Math.floor(b.want));
        return json({ table: name });
      }
      let pick = null;
      for (const [name, t] of Object.entries(tables)) if (t.humans.length < b.max && (!pick || t.humans.length > tables[pick].humans.length || (t.humans.length === tables[pick].humans.length && (t.carry || 0) > (tables[pick].carry || 0)))) pick = name;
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
      if (b.humans.length || b.carry > 0 || b.pot > 0 || b.queue > 0) tables[b.table] = { humans: b.humans, at: Date.now(), carry: b.carry || 0, pot: b.pot || 0, seats: b.seats || b.humans.length, queue: b.queue || 0 }; // 沒人但桌上還有滾存底池：留著，選桌畫面看得到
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
  G() { // MP_FAST＝本機測試用：所有等待時間縮成 1/10（線上不設）
    const g = GAMES[this.st.mode]; if (this.env.MP_FAST !== '1') return g;
    return this._fast || (this._fast = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, /Ms$/.test(k) ? Math.max(150, Math.round(v / 10)) : v])));
  }
  humans() { return this.st.seats.filter((s) => !s.ai); }
  async pages(path, body) {
    try {
      const r = await fetch(this.env.PAGES_URL + '/api' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mp-key': this.env.MP_SECRET || '' }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { ok: false, code: 'net', message: '連線信用盤失敗，請稍後再試' }; }
  }
  async lobbyUpdate() {
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName(this.st.poolKey));
    const s = this.st, pot = s.h ? s.h.pot : 0;
    this._lobbyKey = [s.seats.length, pot, (s.queue || []).length, s.carryC || 0, this.humans().map((x) => x.acc).join()].join('|');
    await lobby.fetch('https://lobby/update', { method: 'POST', body: JSON.stringify({ table: s.table, humans: this.humans().map((x) => x.acc), carry: s.carryC || 0, pot, seats: s.seats.length, queue: (s.queue || []).length }) });
  }
  async lobbyMaybe() { // 底池、人數有變才通知大廳（選桌畫面要看到最新的底池）
    const s = this.st, key = [s.seats.length, s.h ? s.h.pot : 0, (s.queue || []).length, s.carryC || 0, this.humans().map((x) => x.acc).join()].join('|');
    if (key !== this._lobbyKey) await this.lobbyUpdate();
  }
  socketsOf(acc) { return this.ctx.getWebSockets(String(acc)); }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  view(acc) {
    const s = this.st;
    const qi = (s.queue || []).findIndex((q) => q.acc === acc);
    return { t: 'state', now: Date.now(), me: acc, game: s.mode, ante: s.ante, cap: s.cap || 0, carry: (s.carryC || 0) / 100, no: Number(String(s.table).split('-').pop()) || 0,
      queue: (s.queue || []).length, myQueue: qi >= 0 ? qi + 1 : 0, phase: s.phase, phaseEnd: s.phaseEnd || 0, round: s.round, rake: this.G().rakePct,
      seats: s.seats.map((x) => ({ id: x.sid, name: x.name, chips: x.chips, away: !!x.away, me: x.acc === acc && !x.ai, leaving: !!x.leaving })),
      last: s.last || null, hand: this.G().turnBased ? this.handView(acc) : undefined };
  }
  // 射龍門：一局進行中給畫面的資料。第三張只有開出來之後才給；誰都看不到還沒開的牌。
  handView(acc) {
    const s = this.st, h = s.h;
    if (!h) return null;
    const c = h.cur, G = this.G();
    const sid = (a) => (s.seats.find((x) => !x.ai && x.acc === a) || {}).sid;
    const mine = sid(acc);
    // 咪牌中（squeeze）：押注已經定了，第三張給大家畫掀牌（結果、輸贏要等翻開才給）
    // 翻開（reveal）時不管有沒有射都給第三張（旁注要看）
    const open3 = c && c.posts && (s.phase === 'reveal' || (s.phase === 'squeeze' && c.act && c.act.bet));
    const cur = c && c.posts ? { sid: c.sid, posts: c.posts, kind: c.kind, sides: c.kind === 'pair' ? pairSides(c.posts[0]) : null, deadline: s.phase === 'turn' || s.phase === 'squeeze' ? s.phaseEnd : 0,
      act: c.act || null, third: open3 ? c.third : null, peel: s.phase === 'squeeze' ? c.peel || null : null,
      res: s.phase === 'reveal' ? c.res || null : null, delta: s.phase === 'reveal' && c.delta != null ? c.delta / 100 : null } : null;
    let my = null;
    if (c && s.phase === 'turn' && c.sid === mine) {
      const seat = s.seats.find((x) => x.sid === mine);
      const r = this.range(seat, c.kind);
      const lf = this.lateFrac(mine);
      my = { min: r.min / 100, max: r.max / 100, mult: lossMult(c.kind), rake: G.rakePct, late: lf ? lf : 0 };
    }
    // 旁注：只給自己的（下一手押了哪些、這一手鎖住的、這一手結果）
    const sb = (o) => o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v / 100])) : null;
    const sr = c && c.sideRes && c.sideRes[mine];
    const side = mine && h.parts[mine] ? { next: sb(h.sideNext && h.sideNext[mine]), cur: sb(c && c.side && c.side[mine]), open: s.phase !== 'settling',
      res: sr && s.phase !== 'side' ? { stake: sr.stake / 100, pay: sr.pay / 100, items: sr.items.map((x) => ({ ...x, amt: x.amt / 100, pay: x.pay / 100 })) } : null } : null;
    return { pot: h.pot / 100, lap: h.lap, maxLaps: G.maxLaps, order: h.order, cur: s.phase === 'side' ? null : cur, next: s.phase === 'side' && c ? { sid: c.sid, deadline: s.phaseEnd } : null, my, side,
      sides: SIDES, sideUnit: s.ante, sideMax: G.sideMax,
      nets: Object.fromEntries(h.order.map((k) => { const p = h.parts[k]; return [k, (p.out - p.rake - p.inn) / 100]; })), log: h.log.slice(-6) };
  }
  broadcast() { for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a) this.send(ws, this.view(a.acc)); } }
  async arm(ms) { this.st.alarmAt = Date.now() + ms; await this.ctx.storage.setAlarm(this.st.alarmAt); }

  async fetch(request) {
    const ident = JSON.parse(request.headers.get('x-ident') || 'null');
    if (!ident) return new Response('no ident', { status: 400 });
    if (!this.st) this.st = { table: ident.table, poolKey: ident.poolKey, game: ident.game, mode: ident.mode, pool: ident.pool, ante: ident.ante, cap: ident.cap || 0, noAi: !!ident.noAi, seats: [], phase: 'wait', round: 0, aiSeq: 0 };
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [String(ident.acc)]);
    server.serializeAttachment({ acc: ident.acc });
    const fail = async (msg) => { this.send(server, { t: 'err', msg }); server.close(4000, 'sit failed'); await this.lobbyUpdate(); };
    const seat = this.st.seats.find((s) => !s.ai && s.acc === ident.acc);
    this.st.queue = this.st.queue || [];
    if (seat) { // 斷線重連
      seat.away = null; seat.name = ident.name;
      for (const ws of this.socketsOf(ident.acc)) if (ws !== server) { this.send(ws, { t: 'err', msg: '您在別的視窗打開了這一桌' }); ws.close(4001, 'replaced'); }
    } else if (this.st.queue.some((q) => q.acc === ident.acc)) { // 排隊中重新連上
      for (const ws of this.socketsOf(ident.acc)) if (ws !== server) ws.close(4001, 'replaced');
    } else if (this.humans().length >= this.G().maxSeats || (this.st.queue.length && this.G().turnBased)) {
      // 坐滿了（或前面已經有人在排）：排隊，一邊看這一桌。輪到就直接上桌（Jay 12/16）
      if (!this.G().turnBased) { await fail('這一桌坐滿了，請重新進入'); return new Response(null, { status: 101, webSocket: client }); }
      this.st.queue.push({ acc: ident.acc, name: ident.name, ident, at: Date.now() });
      await this.lobbyUpdate();
    } else {
      const err = await this.sitHuman(ident);
      if (err) { await fail(err); return new Response(null, { status: 101, webSocket: client }); }
    }
    await this.step(true);
    return new Response(null, { status: 101, webSocket: client });
  }
  // 真人上桌：額度整筆上桌（射龍門 Jay 12/16：不限帶入，離桌全退）。一個底池打到一半也可以馬上加入（先放一份底注）
  async sitHuman(ident) {
    const s = this.st, G = this.G();
    const r = await this.pages('/mp/sit', { acc: ident.acc, game: ident.game, game_name: G.name, table: s.table, pool: ident.pool, buyin: G.allIn ? 1e9 : r2(ident.ante * ident.bx), min: r2(ident.ante * 3) });
    if (!r.ok) return r.message || '坐下失敗';
    const seat = { acc: ident.acc, sid: sidOf(), name: ident.name, chips: r.chips, ai: false, away: null, at: Date.now() };
    s.seats.push(seat);
    // 有真人進來：系統玩家退一個（Jay 12/16）。座位滿了就馬上讓位，不然等輪到安全的時間點再走
    const ais = s.seats.filter((x) => x.ai && !x.leaving);
    if (ais.length) this.dropAi(s.seats.length > G.maxSeats);
    if (s.phase === 'idle') s.phase = 'wait';
    if (G.turnBased && s.h && IN_HAND.includes(s.phase) && s.phase !== 'settling') this.joinHand(seat);
    await this.lobbyUpdate();
    return null;
  }
  // 中途加入這個底池：放一份底注進池、排在順序最後。中途上桌的人前 3 次輪到有押注上限（lateCaps）
  joinHand(seat) {
    const s = this.st, h = s.h, anteC = Math.round(s.ante * 100);
    if (!h || h.order.includes(seat.sid) || Math.round(seat.chips * 100) < anteC) return false;
    seat.chips = r2(seat.chips - s.ante);
    h.pot += anteC;
    h.order.push(seat.sid);
    h.parts[seat.sid] = { inn: anteC, out: 0, rake: 0, shots: [], sIn: 0, sOut: 0, sides: [], late: true, turns: 0 };
    h.log.push({ sid: seat.sid, join: true });
    return true;
  }
  lateFrac(sid) { // 中途上桌的人這一次輪到最多押底池的幾分之幾（0＝不限）
    const h = this.st.h, p = h && h.parts[sid], caps = this.G().lateCaps || [];
    if (!p || !p.late) return 0;
    const k = Math.max(0, (p.turns || 1) - 1);
    return k < caps.length ? caps[k] : 0;
  }
  // 排隊的人：有空位就照順序直接上桌（連線還在的才算；離開畫面的跳過）
  async seatQueue() {
    const s = this.st, G = this.G();
    s.queue = (s.queue || []).filter((q) => this.socketsOf(q.acc).some((w) => w.readyState === 1) || Date.now() - q.at < 5000);
    while (s.queue.length && this.humans().length < G.maxSeats) {
      const q = s.queue.shift();
      const err = await this.sitHuman(q.ident);
      for (const ws of this.socketsOf(q.acc)) this.send(ws, err ? { t: 'err', msg: err } : { t: 'note', msg: '輪到您了，已經幫您上桌' });
      if (err) for (const ws of this.socketsOf(q.acc)) ws.close(4000, 'sit failed');
    }
  }

  async webSocketMessage(ws, msg) {
    const a = ws.deserializeAttachment(); if (!a || !this.st) return;
    let m; try { m = JSON.parse(msg); } catch { return; }
    const seat = this.st.seats.find((s) => !s.ai && s.acc === a.acc);
    if (m.t === 'ping') { // 順便當保險：計時早就到了卻沒被叫醒（鬧鐘遺失），在這裡補跑
      this.send(ws, { t: 'pong', now: Date.now() });
      if (this.st.phaseEnd && Date.now() > this.st.phaseEnd + 3000 && !this.posting) await this.step(false);
      return;
    }
    if (m.t === 'hello') return this.send(ws, this.view(a.acc));
    if (m.t === 'emo' && seat && typeof m.k === 'string' && m.k.length <= 8) {
      const now = Date.now(); if (now - (seat.emoAt || 0) < 1500) return; seat.emoAt = now;
      for (const w of this.ctx.getWebSockets()) this.send(w, { t: 'emo', from: seat.sid, k: m.k });
      return;
    }
    if (m.t === 'leave' && !seat && (this.st.queue || []).some((q) => q.acc === a.acc)) { // 不排了
      this.st.queue = this.st.queue.filter((q) => q.acc !== a.acc);
      this.send(ws, { t: 'left', returned: 0, msg: '已取消排隊' }); ws.close(1000, 'left');
      await this.save(); await this.lobbyUpdate(); this.broadcast();
      return;
    }
    if (m.t === 'leave' && seat) {
      seat.leaving = true;
      const inHand = IN_HAND.includes(this.st.phase) && this.st.h && this.st.h.order.includes(seat.sid);
      if (!inHand) await this.removeHuman(seat, '您已離桌'); // 沒參加這一局（局中才坐下的）：馬上走
      else {
        for (const w of this.socketsOf(seat.acc)) this.send(w, { t: 'note', msg: '這一手翻完就離桌（已放進底池的不退）' });
        if (this.st.phase === 'side' && this.st.h && this.st.h.cur && this.st.h.cur.sid !== seat.sid) { await this.dropLeavers(); await this.save(); this.broadcast(); }
      }
      await this.step(true);
      return;
    }
    // 咪牌：射門的人拖牌時送掀牌位置（[起點x,y,手指x,y]，以牌寬高為 1），轉給同桌其他人同步畫；不存檔
    if ((m.t === 'peel' || m.t === 'flip') && seat && this.st.phase === 'squeeze') {
      const c = this.st.h && this.st.h.cur;
      if (!c || c.sid !== seat.sid || !c.pend) return;
      if (m.t === 'peel') {
        const v = Array.isArray(m.v) && m.v.length === 4 ? m.v.map(Number) : null;
        if (v && v.every((x) => Number.isFinite(x) && x >= -0.5 && x <= 1.5)) c.peel = v.map((x) => Math.round(x * 1000) / 1000);
        else if (m.v === null) c.peel = null;
        else return;
        for (const w of this.ctx.getWebSockets()) { const b = w.deserializeAttachment(); if (b && b.acc !== seat.acc) this.send(w, { t: 'peel', sid: seat.sid, v: c.peel }); }
        return;
      }
      this.commit();
      await this.save(); this.broadcast();
      await this.arm(Math.max(50, this.st.phaseEnd - Date.now()));
      return;
    }
    // 旁注：一局進行中都可以押，押的是「下一手」（發門柱那一刻鎖住）。k＝種類，n＝+1 加一份底注，'clear' 全部收回
    if (m.t === 'side' && seat && this.G().turnBased) {
      const s = this.st, h = s.h, G = this.G();
      if (!h || !h.parts[seat.sid] || s.phase === 'settling') return this.send(ws, { t: 'note', msg: '這一局開始後才能押旁注' });
      const unit = Math.round(s.ante * 100), mine = (h.sideNext[seat.sid] = h.sideNext[seat.sid] || {});
      if (m.n === 'clear') { const back = Object.values(mine).reduce((a, b) => a + b, 0); seat.chips = r2(seat.chips + back / 100); h.sideNext[seat.sid] = {}; }
      else {
        if (!SIDES.some((x) => x.id === m.k)) return;
        if ((mine[m.k] || 0) + unit > unit * G.sideMax) return this.send(ws, { t: 'note', msg: `每種旁注每手最多 ${G.sideMax} 份` });
        if (Math.round(seat.chips * 100) < unit) return this.send(ws, { t: 'note', msg: '籌碼不夠' });
        mine[m.k] = (mine[m.k] || 0) + unit; seat.chips = r2(seat.chips - unit / 100);
      }
      await this.save(); this.broadcast();
      return;
    }
    if ((m.t === 'shoot' || m.t === 'pass') && seat && this.G().turnBased) {
      const c = this.st.h && this.st.h.cur;
      if (this.st.phase !== 'turn' || !c || c.sid !== seat.sid || c.act) return;
      seat.idle = 0;
      const err = this.apply(seat, m.t === 'pass' ? { pass: true } : { pass: false, amt: Number(m.amt), side: m.side });
      if (err) return this.send(ws, { t: 'note', msg: err });
      await this.save(); this.broadcast();
      await this.arm(Math.max(50, this.st.phaseEnd - Date.now()));
    }
  }
  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }
  async gone(ws) {
    const a = ws.deserializeAttachment(); if (!a || !this.st) return;
    if (this.socketsOf(a.acc).some((w) => w !== ws && w.readyState === 1)) return;
    const seat = this.st.seats.find((s) => !s.ai && s.acc === a.acc);
    if (!seat) { // 排隊的人關掉畫面：不排了
      if ((this.st.queue || []).some((q) => q.acc === a.acc)) { this.st.queue = this.st.queue.filter((q) => q.acc !== a.acc); await this.save(); await this.lobbyUpdate(); this.broadcast(); }
      return;
    }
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
      if (this.posting) return; // 結算正在送，別重送
      const r = await this.pages('/mp/round', s.pending);
      if (!r.ok && !r.dup) {
        // 伺服器明確拒收（資料不合）重送也不會過：試 3 次後先存起來留給人工查，桌子照常往下，不要整桌卡死
        s.pendFail = (r.code === 'bad' || r.code === 'no_seat') ? (s.pendFail || 0) + 1 : 0;
        if (s.pendFail < 3) { await this.save(); this.broadcast(); return this.arm(5000); }
        const bad = (await this.ctx.storage.get('badRounds')) || []; bad.push({ at: Date.now(), r, pending: s.pending }); await this.ctx.storage.put('badRounds', bad.slice(-50));
        console.log('mp/round rejected, parked', JSON.stringify(r));
      }
      s.pendFail = 0;
      if (r.chips) for (const x of s.seats) if (!x.ai && r.chips[x.acc] != null) x.chips = r.chips[x.acc];
      for (const k of r.kick || []) { const x = s.seats.find((y) => !y.ai && y.acc === k); if (x) x.leaving = true; }
      s.pending = null;
      if (s.phase === 'settling') s.phase = 'show';
    }
    // 斷線太久、要離桌的、籌碼不夠的真人：離桌（開牌結果還在播的時候不動，讓大家看完）
    if (!IN_HAND.includes(s.phase) && (s.phase !== 'show' || now >= (s.phaseEnd || 0)) || (IN_HAND.includes(s.phase) && s.h)) {
      for (const x of [...s.seats]) {
        if (x.ai) continue;
        if (IN_HAND.includes(s.phase) && s.h && s.h.order.includes(x.sid)) continue; // 這一局有參加的：由 dropLeavers 處理
        const between = !IN_HAND.includes(s.phase);
        if (between && !x.leaving && !x.away && x.chips < s.ante) await this.topUp(x); // 桌上籌碼輸光但額度還有：先補，不踢
        const why = x.leaving ? (x.kickMsg || '您已離桌') : x.away && now - x.away >= AWAY_KICK_MS ? '斷線太久，已自動離桌' : between && x.chips < s.ante ? '額度不足，已自動離桌' : null;
        if (why) await this.removeHuman(x, why);
      }
    }
    if (G.turnBased && (s.queue || []).length) await this.seatQueue();
    const humans = this.humans();
    if (!humans.length && !IN_HAND.includes(s.phase)) { // 沒有真人：AI 也走，桌子收掉
      s.seats = []; s.phase = 'idle'; s.waitSince = 0;
      await this.save(); await this.ctx.storage.deleteAlarm(); s.alarmAt = 0;
      return;
    }
    // 真人夠了，AI 退場（開牌結果播完才退）
    const players = s.seats.filter((x) => x.ai || !x.away);
    if (s.phase === 'wait' || s.phase === 'idle') {
      if (players.length >= G.minPlayers) { s.phase = 'bet'; s.phaseEnd = now + G.betMs; s.waitSince = 0; }
      else {
        if (!s.waitSince) s.waitSince = now;
        if (this.env.MP_AI === '1' && !s.noAi && now - s.waitSince >= WAIT_AI_MS) { this.addAi(); s.phase = 'bet'; s.phaseEnd = now + G.betMs; s.waitSince = 0; }
      }
    } else if (s.phase === 'bet') {
      if (players.length < G.minPlayers) { s.phase = 'wait'; s.waitSince = s.waitSince || now; }
      else if (now >= s.phaseEnd) { if (G.turnBased) await this.startHand(); else await this.deal(); }
    } else if (s.phase === 'turn') {
      if (now >= s.phaseEnd) {
        const c = s.h.cur, seat = s.seats.find((x) => x.sid === c.sid);
        if (seat && seat.ai) { // aiDecide 回的金額是「分」，apply 收的是點數
          const d = aiDecide(c.posts, s.h.pot, Math.round(s.ante * 100), Math.round(seat.chips * 100), G.rakePct, this.capFor(seat.sid));
          if (this.apply(seat, d.pass ? d : { ...d, amt: d.amt / 100 })) this.apply(seat, { pass: true });
        }
        else { // 時間到沒操作＝不射；連續 G.idleKick 次沒操作請下桌（Jay 12/16）
          if (seat && !seat.away && !seat.leaving) { seat.idle = (seat.idle || 0) + 1; const K = G.idleKick || 5; if (seat.idle >= K) { seat.leaving = true; seat.kickMsg = `連續 ${K} 次未操作，已請您離桌`; } else if (seat.idle === K - 1) for (const ws of this.socketsOf(seat.acc)) this.send(ws, { t: 'note', msg: `若連續 ${K} 次未操作，將請您離桌` }); }
          this.apply(seat, { pass: true, timeout: true });
        }
      }
    } else if (s.phase === 'side') {
      if (now >= s.phaseEnd) this.dealTurn();
    } else if (s.phase === 'squeeze') {
      if (now >= s.phaseEnd) this.commit();
    } else if (s.phase === 'reveal') {
      if (now >= s.phaseEnd) { if (s.h.pot <= 0) await this.endHand(); else await this.nextTurn(); }
    } else if (s.phase === 'show') {
      if (now >= s.phaseEnd) { this.aiChurn(); const pl = s.seats.filter((x) => x.ai || !x.away); s.phase = pl.length >= G.minPlayers ? 'bet' : 'wait'; s.phaseEnd = now + G.betMs; if (s.phase === 'wait') s.waitSince = now; }
    }
    await this.save();
    this.broadcast();
    await this.lobbyMaybe();
    // 下一次叫醒
    const next = [];
    if (['bet', 'show', 'side', 'turn', 'squeeze', 'reveal'].includes(s.phase)) next.push(s.phaseEnd - now);
    if (s.phase === 'wait' && s.waitSince && this.env.MP_AI === '1' && !s.noAi) next.push(s.waitSince + WAIT_AI_MS - now);
    for (const x of s.seats) if (!x.ai && x.away) next.push(x.away + AWAY_KICK_MS - now);
    if (next.length) await this.arm(Math.max(50, Math.min(...next)));
  }

  // 系統玩家進出（Jay 12/15：要像真人一樣陸續進出，不要一次全來、全走）。每局結束時跑一次：
  //   只剩一個真人：等 30 秒先來 1 個，下一局再來 1 個（至少要 2 個，Jay 12/15），之後可能再來到 3～4 個；
  //   之後隔 5～12 局走掉其中一個（隨機挑，但不會少於 2 個），再隔 1～3 局又有人進來，一直這樣輪。
  //   真人有 2 個以上：每局走掉 1 個系統玩家，直到走光。
  // 節奏每桌隨機，不會每次一樣。系統玩家照一般打法玩，看不到任何真人看不到的牌，也不影響發牌。
  aiChurn() {
    const s = this.st, ais = s.seats.filter((x) => x.ai), humans = this.humans().length;
    const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    if (this.env.MP_AI !== '1' || s.noAi || humans === 0) return; // noAi：大桌（底注 2000、5000）只給真人玩（Jay 12/16）
    if (humans >= 2) { if (ais.length) this.dropAi(); s.aiPlan = null; return; }
    if (!ais.length) return; // 第一個系統玩家要等 30 秒（step 的 wait 處理）
    const FLOOR = 2, top = () => ri(3, Math.min(4, this.G().maxSeats - 1));
    if (!s.aiMax) s.aiMax = top();
    if (ais.length < FLOOR) { if (s.seats.length < this.G().maxSeats) this.addAi(); s.aiPlan = null; return; } // 不夠 2 個：這局結束就補
    if (!s.aiPlan) s.aiPlan = ais.length < s.aiMax ? { add: true, in: ri(1, 3) } : { add: false, in: ri(5, 12) };
    s.aiPlan.in -= 1;
    if (s.aiPlan.in > 0) return;
    if (s.aiPlan.add && ais.length < s.aiMax && s.seats.length < this.G().maxSeats) this.addAi();
    else if (!s.aiPlan.add && ais.length > FLOOR) this.dropAi();
    const n = s.seats.filter((x) => x.ai).length;
    if (n < s.aiMax && rnd() < 0.6) s.aiPlan = { add: true, in: ri(1, 3) };
    else s.aiPlan = n > FLOOR ? { add: false, in: ri(5, 12) } : { add: true, in: ri(1, 3) };
    if (rnd() < 0.15) s.aiMax = top(); // 偶爾換一下這桌熱鬧的程度
  }
  // 系統玩家離開。底池打到一半：放進池裡的錢留在池裡（跟真人一樣），輪到安全的時間點才走（now＝座位不夠，能走就馬上走）
  dropAi(now = false) {
    const s = this.st, h = s.h, ais = s.seats.filter((x) => x.ai && !x.leaving);
    if (!ais.length) return;
    const free = ais.filter((x) => !h || !h.order.includes(x.sid) || !h.cur || h.cur.sid !== x.sid);
    const x = (now && free.length ? free : ais)[Math.floor(rnd() * (now && free.length ? free : ais).length)];
    if (!h || !h.order.includes(x.sid)) { s.seats = s.seats.filter((y) => y !== x); return; }
    if (now && (!h.cur || h.cur.sid !== x.sid || s.phase === 'reveal') && h.order.length > 1) { this.aiOut(x); return; }
    x.leaving = true; // dropLeavers 會在安全的時候讓他走
  }
  aiOut(x) { // 系統玩家從這個底池退出：他的進出帳留著（h.aiGone），底池結算時一起算平台輸贏
    const s = this.st, h = s.h;
    if (h && h.order.includes(x.sid)) {
      const curSid = h.order[h.idx], oldIdx = h.idx;
      h.order = h.order.filter((y) => y !== x.sid);
      h.idx = h.order.includes(curSid) ? h.order.indexOf(curSid) : oldIdx - 1;
      h.aiGone = [...(h.aiGone || []), { sid: x.sid, acc: x.acc }];
      const back = Object.values((h.sideNext || {})[x.sid] || {}).reduce((a, b) => a + b, 0); if (back) delete h.sideNext[x.sid];
    }
    s.seats = s.seats.filter((y) => y !== x);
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
    const rows = out.map((o) => { const seat = parts.find((x) => x.sid === o.id); const won = Math.max(0, o.gross - o.stake); const rake = seat.ai ? 0 : r2(won * G.rakePct / 100);
      return { seat, id: o.id, stake: o.stake, gross: o.gross, rake, detail: { card: o.card, win: o.win, rake, pot, players: parts.length, ai: parts.filter((p) => p.ai).length, table: s.table.slice(-6), round: s.round } }; });
    // 本機先更新籌碼（畫面用）；信用盤寫成功後再用信用盤回來的數字對齊
    for (const x of rows) x.seat.chips = r2(x.seat.chips - x.stake + x.gross - x.rake);
    s.last = { round: s.round, pot, hands: rows.map((x) => { const o = out.find((y) => y.id === x.id); return { id: x.id, card: o.card, win: o.win, net: r2(x.gross - x.rake - x.stake), rake: x.rake }; }) };
    await this.settle(rid, rows, { game: s.mode, ante: s.ante, pot, hands: s.last.hands });
  }

  // 一局結算（各遊戲共用）。rows：[{ seat, stake（這局放出去的）, gross（拿回來的，未扣抽水）, rake, detail }]
  // 算莊家的部分（house）：真人自己付的抽水＋分攤到他身上的 AI 輸贏。AI＝大股東，AI 不抽水。
  // AI 贏（aiGross > 0）就攤給這局輸錢的真人（照輸的比例），AI 輸就攤給贏錢的真人。
  houseSplit(rows) {
    const aiGross = r2(rows.filter((x) => x.seat.ai).reduce((t, x) => t + x.gross - x.stake, 0));
    const hs = rows.filter((x) => !x.seat.ai);
    const before = (x) => x.gross - x.stake + (x.side || 0); // 旁注是跟平台對賭，不算在玩家之間
    const base = aiGross > 0 ? hs.map((x) => Math.max(0, -before(x))) : hs.map((x) => Math.max(0, before(x)));
    const tot = base.reduce((a, b) => a + b, 0);
    const results = hs.map((x, i) => ({ acc: x.seat.acc, stake: r2(x.stake), payout: r2(x.gross - x.rake), house: r2(x.rake + (x.side || 0) + (tot > 0 ? aiGross * base[i] / tot : 0)), detail: x.detail }));
    return { results: results.filter((x) => x.stake > 0 || x.payout > 0), aiGross }; // 這一段完全沒進出的人不寫（每 10 圈先結一次時會有）
  }
  async settle(rid, rows, result) {
    const s = this.st, G = this.G();
    const { results, aiGross } = this.houseSplit(rows);
    for (const x of s.seats) if (x.ai && x.chips < s.ante * 3) x.chips = r2(s.ante * 20); // AI 用平台的錢，不會沒錢
    s.phase = 'settling'; s.phaseEnd = Date.now() + G.showMs;
    s.pending = { game: s.game, table: s.table, pool: s.pool, round_id: rid, results, ai: rows.some((x) => x.seat.ai) ? { net: aiGross, rake: 0 } : null, result };
    await this.save();
    this.broadcast();
    this.posting = true;
    let r;
    try { r = await this.pages('/mp/round', s.pending); } finally { this.posting = false; }
    if (!r.ok && !r.dup) console.log('mp/round failed', JSON.stringify(r), JSON.stringify(s.pending.results.map((x) => [x.acc, x.stake, x.payout])));
    if (r.ok || r.dup) {
      if (r.chips) for (const x of s.seats) if (!x.ai && r.chips[x.acc] != null) x.chips = r.chips[x.acc];
      for (const k of r.kick || []) { const x = s.seats.find((y) => !y.ai && y.acc === k); if (x) x.leaving = true; }
      s.pending = null; s.phase = 'show';
    }
  }

  // ===== 射龍門（輪流制）=====
  range(seat, kind) {
    const s = this.st, h = s.h, anteC = Math.round(s.ante * 100), chipsC = Math.round(seat.chips * 100);
    return betRange(h.pot, anteC, chipsC, kind, this.capFor(seat.sid));
  }
  capFor(sid) { // 這一注的上限（分）：桌子的上限，再加上中途上桌前 3 次的底池比例上限；0＝不限
    const s = this.st, h = s.h, anteC = Math.round(s.ante * 100), tcap = Math.round((s.cap || 0) * 100), lf = this.lateFrac(sid);
    const lcap = lf ? Math.max(Math.min(anteC, h.pot), Math.floor(h.pot * lf)) : 0;
    return tcap && lcap ? Math.min(tcap, lcap) : (tcap || lcap);
  }
  // 補籌碼：把這個人帳號裡現在的額度整筆搬上桌（Jay 12/16：額度就是籌碼，不用自己按）
  async topUp(seat) {
    if (!seat || seat.ai || seat.away || seat.leaving) return;
    const r = await this.pages('/mp/topup', { acc: seat.acc, table: this.st.table, game_name: this.G().name });
    if (r.ok && r.added > 0) seat.chips = r2(seat.chips + r.added); // 只加新帶上桌的；桌上籌碼以房間為準（一局中途 D1 的籌碼還沒結算，不能拿來蓋）
  }
  // 一手進行中要離桌的人：這一手翻完就走。先把他押的下一手旁注退回，這一局到目前為止的輸贏單獨寫一筆注單，
  //   放進底池的錢留在底池給還在玩的人搶（Jay 12/16）。最後一個參與的人不在這裡走，讓這一局照常結束退池。
  async dropLeavers() {
    const s = this.st, h = s.h; if (!h) return;
    for (const sid of [...h.order]) {
      const seat = s.seats.find((x) => x.sid === sid);
      if (!seat || !(seat.leaving || (!seat.ai && seat.away && Date.now() - seat.away >= AWAY_KICK_MS))) continue;
      if (h.order.length <= 1 || (h.cur && h.cur.sid === sid && s.phase !== 'reveal')) continue; // 正輪到他（還沒翻完）：翻完再走
      if (seat.ai) { this.aiOut(seat); continue; }
      if (!h.order.some((x) => x !== sid && (s.seats.find((y) => y.sid === x) || { ai: true }).ai === false)) continue; // 最後一個真人：不在這裡走，讓這個底池先結算（系統玩家不會自己打）
      if (h.cur && h.cur.side && h.cur.side[sid] && (h.cur.sideDone || 0) < 2) continue; // 這一手的旁注還沒開完：等開完
      const back = Object.values((h.sideNext || {})[sid] || {}).reduce((a, b) => a + b, 0);
      if (back) { seat.chips = r2(seat.chips + back / 100); delete h.sideNext[sid]; }
      const p = h.parts[sid];
      const row = { seat, id: sid, stake: (p.inn + p.sIn) / 100, gross: (p.out + p.sOut) / 100, rake: p.rake / 100, side: (p.sIn - p.sOut) / 100,
        detail: { ante: s.ante, cap: s.cap || 0, pot0: h.pot0 / 100, shots: p.shots, ...(p.sIn ? { side: { stake: p.sIn / 100, payout: p.sOut / 100, house: (p.sIn - p.sOut) / 100, bets: p.sides } } : {}), left: true, rake: p.rake / 100, laps: h.lap, players: h.order.length, table: s.table.slice(-6), round: s.round } };
      const r = !(row.stake > 0 || row.gross - row.rake > 0) ? { ok: true } : await this.pages('/mp/round', { game: s.game, table: s.table, pool: s.pool, round_id: `${h.rid}L${sid}`,
        results: [{ acc: seat.acc, stake: r2(row.stake), payout: r2(row.gross - row.rake), house: r2(row.rake + row.side), detail: row.detail }], ai: null,
        result: { game: s.mode, ante: s.ante, left: true } });
      if (!r.ok && !r.dup) continue; // 信用盤連不上：下一手再試
      if (r.chips && r.chips[seat.acc] != null) seat.chips = r.chips[seat.acc];
      const curSid = h.order[h.idx], oldIdx = h.idx;
      h.order = h.order.filter((x) => x !== sid);
      h.idx = h.order.includes(curSid) ? h.order.indexOf(curSid) : oldIdx - 1;
      h.gone = [...(h.gone || []), sid];
      await this.removeHuman(seat, seat.leaving ? (seat.kickMsg || '您已離桌，剩下的籌碼已退回額度') : '斷線太久，已自動離桌');
    }
  }
  // 一個底池打到一半，只剩一個真人時：系統玩家陸續進來（每繞一圈最多進來一個），進來時放一份底注、前 3 次輪到有押注上限。
  // 回傳有沒有人進來。
  aiMid() {
    const s = this.st, h = s.h, G = this.G();
    if (!h || this.env.MP_AI !== '1' || s.noAi || this.humans().filter((x) => !x.leaving).length !== 1) return false;
    const ais = s.seats.filter((x) => x.ai && !x.leaving);
    if (!s.aiMax) s.aiMax = 2 + Math.floor(rnd() * 2); // 2～3 個
    if (ais.length >= s.aiMax || s.seats.length >= G.maxSeats) return false;
    if (ais.length && rnd() < 0.4) return false; // 不要一次全來
    this.addAi();
    return this.joinHand(s.seats[s.seats.length - 1]);
  }
  // 每 checkLaps 圈先結一次帳：大家到目前為止的進出寫成一筆注單，底池照常繼續（下一段的「滾進來」＝現在的底池）
  async checkpoint() {
    const s = this.st, h = s.h;
    const rows = this.handRows();
    if (!rows.length) return;
    const { results, aiGross } = this.houseSplit(rows);
    const rid = h.rid;
    const r = await this.pages('/mp/round', { game: s.game, table: s.table, pool: s.pool, round_id: rid, results, ai: rows.some((x) => x.seat.ai) ? { net: aiGross, rake: 0 } : null,
      result: { game: s.mode, ante: s.ante, pot0: h.pot0 / 100, carry_in: (h.carry || 0) / 100, carry_out: h.pot / 100, players: rows.length, checkpoint: true } });
    if (!r.ok && !r.dup) return; // 信用盤連不上：下次再結
    if (r.chips) for (const x of s.seats) if (!x.ai && r.chips[x.acc] != null) x.chips = r.chips[x.acc];
    for (const k of r.kick || []) { const x = s.seats.find((y) => !y.ai && y.acc === k); if (x) x.leaving = true; }
    for (const sid of h.order) { const p = h.parts[sid]; Object.assign(p, { inn: 0, out: 0, rake: 0, shots: [], sIn: 0, sOut: 0, sides: [] }); }
    h.aiGone = []; h.carry = h.pot; h.pot0 = h.pot; h.seg = (h.seg || 0) + 1;
    h.rid = `${s.mode}-${s.table}-${s.round}-${Date.now().toString(36)}`;
  }
  handRows() { // 這個底池到目前為止每個人的進出（含中途退出的系統玩家）
    const s = this.st, h = s.h, G = this.G();
    const nAi = h.order.filter((sid) => (s.seats.find((x) => x.sid === sid) || {}).ai).length;
    const row = (sid, seat) => { const p = h.parts[sid];
      return { seat, id: sid, stake: (p.inn + p.sIn) / 100, gross: (p.out + p.sOut) / 100, rake: p.rake / 100, side: (p.sIn - p.sOut) / 100,
        detail: { ante: s.ante, pot0: h.pot0 / 100, shots: p.shots, ...(p.sIn ? { side: { stake: p.sIn / 100, payout: p.sOut / 100, house: (p.sIn - p.sOut) / 100, bets: p.sides } } : {}), ...(p.late ? { late: true } : {}), refund: (p.refund || 0) / 100, rake: p.rake / 100, laps: Math.min(h.lap, G.maxLaps), players: h.order.length, ai: nAi, table: s.table.slice(-6), round: s.round } }; };
    const rows = h.order.map((sid) => row(sid, s.seats.find((x) => x.sid === sid))).filter((x) => x.seat);
    for (const g of h.aiGone || []) if (h.parts[g.sid]) rows.push(row(g.sid, { ai: true, sid: g.sid, acc: g.acc }));
    return rows;
  }
  async startHand() {
    const s = this.st, G = this.G(), anteC = Math.round(s.ante * 100);
    s.seats = s.seats.filter((x) => !(x.ai && x.leaving)); // 上一個底池中途說要走的系統玩家
    for (const x of s.seats) await this.topUp(x); // 每局開始把額度新進來的（上線補額度、退水）也帶上桌
    const parts = s.seats.filter((x) => (x.ai || (!x.away && !x.leaving)) && Math.round(x.chips * 100) >= anteC);
    if (parts.length < G.minPlayers) { s.phase = 'wait'; s.waitSince = Date.now(); return; }
    s.round += 1;
    const k = s.round % parts.length; // 每局換人先射
    const order = [...parts.slice(k), ...parts.slice(0, k)].map((x) => x.sid);
    for (const x of parts) x.chips = r2(x.chips - s.ante);
    const carry = Math.round(s.carryC || 0); s.carryC = 0; // 上一局沒人射走、滾進來的底池（Jay 12/16）
    s.h = { rid: `${s.mode}-${s.table}-${s.round}-${Date.now().toString(36)}`, order, pot: anteC * parts.length + carry, pot0: anteC * parts.length + carry, carry, lap: 1, idx: -1, cur: null, log: [], sideNext: {},
      parts: Object.fromEntries(order.map((sid) => [sid, { inn: anteC, out: 0, rake: 0, shots: [], sIn: 0, sOut: 0, sides: [] }])) };
    await this.nextTurn();
  }
  async nextTurn() {
    const s = this.st, G = this.G(), h = s.h;
    await this.dropLeavers();
    const now = Date.now();
    h.idx += 1;
    if (h.idx >= h.order.length) {
      h.idx = 0; h.lap += 1;
      if (G.checkLaps && h.lap > 1 && (h.lap - 1) % G.checkLaps === 0 && h.lap <= G.maxLaps) await this.checkpoint(); // 每 10 圈先寫一次注單
      this.aiMid(); // 底池打到一半只剩一個真人：系統玩家陸續進來陪打（Jay 12/16）
    }
    if (h.lap > G.maxLaps) return this.endHand();
    // 無限圈：這一手剩下的人全是斷線／要離桌的真人（沒人能射）就不再繞，剩下的底池平均退回，免得整桌卡住、新進來的人一直等
    // Jay 12/16：沒人射得起（籌碼不夠又沒額度可補、斷線、要離桌、掛機）就先結算這一局，底池留在桌上滾進下一局，不再空繞
    const anteC = Math.round(s.ante * 100), capC = Math.round((s.cap || 0) * 100);
    const live = async (x) => x && (x.ai ? !x.leaving : (!x.away && !x.leaving)) && canAfford(h.pot, anteC, Math.round(x.chips * 100)); // 掛機的人照樣輪（時間到＝不射），連續 5 次會被請下桌
    const want = (x) => Math.round(x.chips * 100) < 3 * Math.min(h.pot, capC > 0 ? capC : h.pot); // 籌碼撐不起這個底池最大的一注：先從額度補
    let any = false;
    for (const sid of h.order) {
      const x = s.seats.find((y) => y.sid === sid);
      if (x && !x.ai && !x.away && !x.leaving && (sid === h.order[h.idx] || !canAfford(h.pot, anteC, Math.round(x.chips * 100))) && want(x)) await this.topUp(x);
      if (x && !x.ai && await live(x)) any = true;
    }
    if (!any) return this.endHand(); // 桌上沒有真人射得起：底池先結算、留在桌上（系統玩家不會自己打）
    // 先停一下讓大家押旁注（這時還沒發牌），時間到才發門柱（dealTurn）
    h.cur = { sid: h.order[h.idx], posts: null };
    s.phase = 'side'; s.phaseEnd = now + G.sideMs;
  }
  dealTurn() {
    const s = this.st, G = this.G(), h = s.h, now = Date.now();
    const sid = h.cur.sid, seat = s.seats.find((x) => x.sid === sid);
    if (h.parts[sid]) h.parts[sid].turns = (h.parts[sid].turns || 0) + 1; // 中途上桌的押注上限照「第幾次輪到」算
    const deck = shuffled(rnd);
    const posts = [deck[0], deck[1]], kind = postKind(posts[0], posts[1]);
    h.cur = { sid, posts, third: deck[2], kind, act: null, res: null, delta: null, side: h.sideNext, sideRes: null, sideDone: 0 };
    h.sideNext = {};
    this.settleSides(1); // 門柱一翻開：門柱對子、柱和大小先結算
    const r = seat ? this.range(seat, kind) : { min: 1, max: 0 };
    if (kind === 'adj' || r.max < r.min || r.max <= 0) {
      h.cur.act = { pass: true, auto: kind === 'adj' ? 'adj' : 'poor' };
      h.log.push({ sid, posts, third: h.cur.third, auto: h.cur.act.auto });
      this.settleSides(2);
      s.phase = 'reveal'; s.phaseEnd = now + G.dealMs + G.passMs + (kind === 'adj' ? 600 : 0);
      return;
    }
    s.phase = 'turn';
    s.phaseEnd = now + G.dealMs + (seat.ai ? G.aiMs + Math.floor(rnd() * 1200) : seat.away || seat.leaving ? 900 : G.turnMs);
  }
  // 射或不射（真人按鈕、時間到、系統玩家都走這裡）。回傳錯誤訊息或 null。
  apply(seat, d) {
    const s = this.st, G = this.G(), h = s.h, c = h.cur, now = Date.now();
    const part = h.parts[c.sid];
    if (d.pass || !seat) {
      c.act = { pass: true, timeout: !!d.timeout };
      h.log.push({ sid: c.sid, posts: c.posts, third: c.third, pass: true });
      this.settleSides(2);
      s.phase = 'reveal'; s.phaseEnd = now + G.passMs;
      return null;
    }
    const { min, max } = this.range(seat, c.kind);
    const amt = Math.round(Number(d.amt) * 100);
    if (!(amt >= min && amt <= max)) return `押注要在 ${min / 100}～${max / 100} 之間`;
    let side = null;
    if (c.kind === 'pair') { side = d.side; if (!pairSides(c.posts[0]).includes(side)) return '請選猜大或猜小'; }
    // 押注成立：第三張早在發門柱時就洗好了（c.third），結果這時就定；先進咪牌，翻開（commit）才動籌碼、公布輸贏
    const j = judge(c.posts, c.third, side);
    c.act = { bet: amt / 100, side }; c.pend = { amt, side, res: j.res, mult: j.mult }; c.peel = null;
    s.phase = 'squeeze';
    s.phaseEnd = now + (seat.ai ? G.aiSqueezeMs + Math.floor(rnd() * 600) : seat.away || seat.leaving ? 700 : G.squeezeMs);
    return null;
  }
  // 第三張翻開：算錢、記注單、公布
  commit() {
    const s = this.st, G = this.G(), h = s.h, c = h && h.cur;
    if (!c || !c.pend) return;
    const seat = s.seats.find((x) => x.sid === c.sid), part = h.parts[c.sid], { amt, side, res, mult } = c.pend;
    let delta;
    if (res === 'win') {
      const rake = seat && seat.ai ? 0 : Math.round(amt * G.rakePct / 100);
      h.pot -= amt; part.out += amt; part.rake += rake; delta = amt - rake;
    } else {
      const loss = amt * mult;
      h.pot += loss; part.inn += loss; delta = -loss;
    }
    if (seat) seat.chips = r2(seat.chips + delta / 100);
    c.res = res; c.delta = delta; c.pend = null; c.peel = null;
    part.shots.push({ p: c.posts, c: c.third, bet: amt / 100, side, res, d: delta / 100, lap: h.lap });
    h.log.push({ sid: c.sid, posts: c.posts, third: c.third, bet: amt / 100, side, res, d: delta / 100 });
    this.settleSides(2);
    s.phase = 'reveal'; s.phaseEnd = Date.now() + G.revealMs;
  }
  // 旁注結算（平台坐莊，不抽水）：stage 1＝門柱翻開（門柱對子、柱和大小），stage 2＝第三張翻開（牌型）
  settleSides(stage) {
    const s = this.st, h = s.h, c = h.cur;
    if (!c || (c.sideDone || 0) >= stage) return;
    const only = stage === 1 ? POST_ONLY : ['hand'];
    c.sideDone = stage; c.sideRes = c.sideRes || {};
    for (const [sid, bets] of Object.entries(c.side || {})) {
      const r = settleSide(bets, c.posts, c.third, only); if (!r.stake) continue;
      const part = h.parts[sid], seat = s.seats.find((x) => x.sid === sid);
      const o = c.sideRes[sid] || (c.sideRes[sid] = { stake: 0, pay: 0, items: [] }); o.stake += r.stake; o.pay += r.pay; o.items.push(...r.items);
      if (part) { part.sIn += r.stake; part.sOut += r.pay; part.sides.push({ p: c.posts, c: stage === 2 ? c.third : null, items: r.items.map((x) => ({ ...x, amt: x.amt / 100, pay: x.pay / 100 })), lap: h.lap }); }
      if (seat) seat.chips = r2(seat.chips + r.pay / 100);
    }
  }
  async endHand() {
    const s = this.st, h = s.h;
    // 押了下一手旁注但這一局已經結束（底池射光／繞完）：原數退回，不算注單
    for (const [sid, bets] of Object.entries(h.sideNext || {})) { const back = Object.values(bets).reduce((a, b) => a + b, 0), seat = s.seats.find((x) => x.sid === sid); if (seat && back) seat.chips = r2(seat.chips + back / 100); }
    h.sideNext = {};
    // Jay 12/16：底池只有一種結局＝被射走。沒人射得起、或繞到 50 圈保險：這一局先結算，剩下的底池留在這一桌滾進下一局，不退給任何人
    const carry = h.pot, refund = 0;
    if (carry > 0) { s.carryC = carry; h.pot = 0; }
    if (refund > 0) { // 繞到保險圈數或剩下的人都斷線：剩下的底池平均退回這一局的每個人（除不盡的 1 分給先射的人）
      const shares = splitRefund(refund, h.order.map((sid) => [sid, h.parts[sid].inn - h.parts[sid].out]));
      h.order.forEach((sid) => { const share = shares[sid] || 0; h.parts[sid].out += share; h.parts[sid].refund = share;
        const seat = s.seats.find((x) => x.sid === sid); if (seat) seat.chips = r2(seat.chips + share / 100); });
      h.pot = 0;
    }
    const rows = this.handRows();
    s.last = { round: s.round, sl: true, refund: 0, carry: carry / 100, laps: Math.min(h.lap, this.G().maxLaps), nets: rows.filter((x) => h.order.includes(x.id)).map((x) => ({ id: x.id, net: r2(x.gross - x.rake - x.stake), side: x.side ? r2(-x.side) : 0 })) };
    const rid = h.rid;
    s.h = null;
    await this.settle(rid, rows, { game: s.mode, ante: s.ante, pot0: h.pot0 / 100, carry_in: (h.carry || 0) / 100, carry_out: carry / 100, players: rows.length });

  }
}
