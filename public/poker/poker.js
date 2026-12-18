// 德州撲克試玩版前端：連 hocity-room 的 /poker/ws，畫牌桌、動畫、音效。伺服器決定一切，前端只負責顯示與送動作。
import { evalHand } from './engine.js';
const $ = (s, el = document) => el.querySelector(s);
const qs = new URLSearchParams(location.search);
const WS = qs.get('ws') || (/^(localhost|127\.)/.test(location.hostname) ? 'ws://localhost:8787' : 'wss://hocity-room.westucom.workers.dev');
// 頭像：p01–p16 德撲新做的真人頭像（放前面），a01–a16 射龍門角色頭像
const AVS = [...Array.from({ length: 16 }, (_, i) => 'p' + String(i + 1).padStart(2, '0')), ...Array.from({ length: 16 }, (_, i) => 'a' + String(i + 1).padStart(2, '0'))];
const avUrl = (k) => { k = AVS.includes(k) ? k : 'p01'; return `av/${k}.webp`; };
const RK = '23456789TJQKA', SU = ['c', 'd', 'h', 's'], SG = { c: '♣', d: '♦', h: '♥', s: '♠' };
const ACT = { fold: '棄牌', check: '過牌', call: '跟注', raise: '加注', bet: '下注', allin: '全下', sb: '小盲', bb: '大盲', straddle: '抓頭' };
const EMOS = ['😀', '😂', '😎', '😭', '😡', '😱', '🤔', '😏', '👍', '👏', '🙏', '🔥'];
const DRINKS = [['beer', '🍺', '啤酒'], ['wine', '🍷', '紅酒'], ['whisky', '🥃', '威士忌'], ['champagne', '🍾', '香檳'], ['coffee', '☕', '咖啡'], ['tea', '🧋', '奶茶']];
// 快捷聊天句（草稿，上線前給 Jay 挑）
const CHATS = ['好牌！', '運氣真好', '快一點喔', '再來一局', '我要全下了', '這手漂亮', '謝謝您'];
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const store = { get: (k, d) => { try { const v = localStorage.getItem('pk_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('pk_' + k, JSON.stringify(v)); } catch {} } };
let acc = store.get('acc', ''); if (!acc) { acc = 'g' + Math.random().toString(36).slice(2, 12); store.set('acc', acc); }
const prof = { name: store.get('name', ''), av: store.get('av', AVS[Math.floor(Math.random() * 16)]) };
const opts = { snd: store.get('snd', true), vib: store.get('vib', true), four: store.get('four', false), eqOn: store.get('eqOn', true) };
document.body.classList.toggle('four', opts.four);

// ---------------- 音效（WebAudio 即時合成，不用下載） ----------------
const A = { ctx: null };
function ac() { if (!A.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) { A.ctx = new C(); A.out = A.ctx.createGain(); A.out.gain.value = 0.7; A.out.connect(A.ctx.destination); } } return A.ctx; }
function noise(dur, f, q, vol, type = 'bandpass', t0 = 0) {
  const c = ac(); if (!c || !opts.snd) return; const t = c.currentTime + t0;
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const s = c.createBufferSource(); s.buffer = b; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const g = c.createGain(); g.gain.value = vol; s.connect(fl); fl.connect(g); g.connect(A.out); s.start(t);
}
function tone(f, dur, vol, type = 'sine', t0 = 0, slide = 0) {
  const c = ac(); if (!c || !opts.snd) return; const t = c.currentTime + t0;
  const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(A.out); o.start(t); o.stop(t + dur + 0.05);
}
const S = {
  chip: (n = 1) => { for (let i = 0; i < Math.min(n, 4); i++) { noise(0.05, 3200 + Math.random() * 1500, 6, 0.55, 'bandpass', i * 0.045); tone(2400 + Math.random() * 600, 0.05, 0.05, 'triangle', i * 0.045); } },
  card: () => noise(0.09, 2600, 0.8, 0.35, 'highpass'),
  flip: () => { noise(0.06, 1800, 1, 0.4); noise(0.05, 3500, 2, 0.25, 'bandpass', 0.05); },
  check: () => { tone(180, 0.08, 0.35, 'sine'); tone(160, 0.08, 0.3, 'sine', 0.11); },
  fold: () => noise(0.18, 900, 0.6, 0.3, 'lowpass'),
  turn: () => { tone(880, 0.18, 0.18, 'sine'); tone(1320, 0.3, 0.15, 'sine', 0.12); },
  tick: () => tone(1500, 0.04, 0.12, 'square'),
  win: (big) => { const ns = big ? [523, 659, 784, 1047, 1319] : [659, 784, 1047]; ns.forEach((f, i) => { tone(f, 0.5, 0.16, 'triangle', i * 0.09); tone(f * 2, 0.3, 0.05, 'sine', i * 0.09); }); S.chip(4); },
  allin: () => { tone(70, 0.9, 0.5, 'sine', 0, 40); noise(0.6, 200, 0.7, 0.4, 'lowpass'); [0.5, 0.75, 1.3, 1.55].forEach((t) => tone(55, 0.18, 0.45, 'sine', t)); },
  pop: () => tone(660, 0.12, 0.15, 'sine', 0, 990),
  tip: () => { [1047, 1319, 1568].forEach((f, i) => tone(f, 0.25, 0.12, 'triangle', i * 0.07)); },
};
const vib = (p) => { if (opts.vib && navigator.vibrate) try { navigator.vibrate(p); } catch {} };

// ---------------- 版面 ----------------
const stage = $('#stage');
let L = null; // 目前版面（px）
const ANG = [90, 134, 172, 212, 270, 328, 8, 46]; // 8 個位置，從自己（正下方）順時針
function layout() {
  const w = innerWidth, h = innerHeight, land = w > h * 1.05;
  document.body.classList.toggle('land', land);
  const u = land ? Math.min(h / 100, w / 178) : Math.min(w / 100, h / 160);
  let cx, cy, rx, ry;
  if (land) { cx = w / 2; cy = h * 0.5; rx = Math.min(w * 0.36, h * 0.92); ry = h * 0.31; }
  else { cx = w / 2; const sh = h < 740; cy = h * (sh ? 0.435 : 0.45); rx = w * 0.41; ry = Math.min(h * (sh ? 0.275 : 0.29), w * 0.8); } // 牌桌往上收，讓出底部聊天框（矮螢幕如 iPhone SE 收更多）
  const av = u * (land ? 9.4 : 11.4);
  L = { w, h, u, land, cx, cy, rx, ry, av };
  const st = stage.style, px = (v) => v + 'px';
  st.setProperty('--u', px(u));
  st.setProperty('--tx', px(cx - rx * 1.04)); st.setProperty('--ty', px(cy - ry * 1.1)); st.setProperty('--tw', px(rx * 2.08)); st.setProperty('--th', px(ry * 2.2));
  st.setProperty('--cw', px(u * (land ? 8.6 : 10.6)));
  st.setProperty('--mcw', px(u * (land ? 11.5 : 15.5)));
  st.setProperty('--boardY', px(cy - (land ? 0 : u * 1)));
  st.setProperty('--potY', px(cy - u * (land ? 9.5 : 11.5)));
  st.setProperty('--bannerY', px(cy - u * 2));
  st.setProperty('--dy', px(cy - ry * 1.1 - u * 11));
  st.setProperty('--printY', land ? '62%' : '60%');
  const me = seatPos(0);
  { // 自己的手牌放在頭像右上方、稍微壓到頭像（跟主流德撲 App 一樣），勝率徽章在牌的正上方
    const mcw = u * (land ? 11.5 : 15.5), ch = mcw * 1.4, gw = mcw * 2.06;
    const myY = land ? me.y - av * 0.12 - ch / 2 : me.y - av * 1.5, cx2 = land ? Math.min(me.x + av * 0.58 + gw / 2, w - gw / 2 - u * 2) : w / 2; // 直式右邊有別的座位，手牌維持在頭像正上方（牌底留在頭像上緣之上，不蓋臉）
    st.setProperty('--myY', px(myY)); st.setProperty('--myInfoY', px(myY - ch / 2 - u * (land ? 0.6 : 1.2)));
    $('#myInfo').style.left = px(cx2); if ($('#myCards')) $('#myCards').style.left = px(cx2);
  }
  buildSeats(); if (G.s) render(G.s, true); if (typeof renderChatBox === 'function') { placeChat(); renderChatBox(); }
}
function seatPos(r) { const a = (ANG[r] * Math.PI) / 180; return { x: L.cx + L.rx * Math.cos(a), y: L.cy + L.ry * Math.sin(a) }; }
const rel = (i) => { const my = G.s && G.s.my >= 0 ? G.s.my : 0; return (i - my + 8) % 8; };

// ---------------- 牌 ----------------
function cardEl(c, down) {
  const el = document.createElement('div');
  el.className = 'card' + (down || c < 0 ? ' down' : '');
  el.innerHTML = '<div class="in"><div class="f"></div><div class="b"></div></div>';
  if (c >= 0) setFace(el, c);
  return el;
}
function setFace(el, c) {
  const r = RK[c >> 2], s = SU[c & 3];
  el.classList.remove('c', 'd', 'h', 's'); el.classList.add(s); el.dataset.c = c;
  $('.f', el).innerHTML = `<span class="r">${r === 'T' ? '10' : r}</span><span class="s">${SG[s]}</span><span class="S">${SG[s]}</span>`;
}

// ---------------- 座位 ----------------
const seatEls = [];
function buildSeats() {
  const box = $('#seats'); box.innerHTML = ''; seatEls.length = 0;
  for (let i = 0; i < 8; i++) {
    const el = document.createElement('div'); el.className = 'seat'; el.dataset.i = i;
    el.innerHTML = `<div class="bet"><i></i><b></b></div><div class="btn">D</div><div class="hc"></div>
      <svg class="ring" viewBox="0 0 100 100"><circle class="tr" cx="50" cy="50" r="46"/><circle class="tm" cx="50" cy="50" r="46" stroke-dasharray="289" stroke-dashoffset="0"/></svg>
      <div class="av"></div><div class="plate"><span class="nm"></span><span class="stk"></span><div class="eq"></div><div class="hn"></div></div>
      <div class="tag"></div><div class="net"></div><div class="cd"></div>`;
    $('.av', el).addEventListener('click', () => openPlayer(i));
    box.appendChild(el); seatEls.push(el);
  }
  placeSeats();
}
function placeSeats() {
  if (!L) return;
  for (let i = 0; i < 8; i++) {
    const el = seatEls[i]; if (!el) continue;
    const r = rel(i), p = seatPos(r), st = el.style, dx = L.cx - p.x, dy = L.cy - p.y, d = Math.hypot(dx, dy) || 1;
    st.setProperty('--x', p.x + 'px'); st.setProperty('--y', p.y + 'px'); st.setProperty('--av', L.av + 'px');
    const bf = r === 0 ? 0.36 : dy > 0 ? 0.47 : 0.42;
    st.setProperty('--bx', dx * bf + 'px'); st.setProperty('--by', dy * bf + (r === 0 ? -L.av * 0.25 : 0) + 'px');
    const nx = -dy / d, ny = dx / d; // 垂直方向：按鈕放在下注旁邊
    st.setProperty('--dbx', dx * 0.24 + nx * L.av * 0.6 + 'px'); st.setProperty('--dby', dy * 0.24 + ny * L.av * 0.6 + 'px');
    if (L.land && dy > 0 && Math.abs(dx) < L.av) { st.setProperty('--bx', L.av * 1.75 + 'px'); st.setProperty('--by', L.av * 0.75 + 'px'); } // 橫式正上方座位離桌心太近：籌碼放名牌右邊，不被名牌壓住
    const tw = L.av * 1.3; st.setProperty('--tgx', Math.max(0, tw - p.x) - Math.max(0, p.x + tw - L.w) + 'px'); const pw = L.av * 1.3; st.setProperty('--plx', Math.max(0, pw - p.x) - Math.max(0, p.x + pw - L.w) + 'px'); // 靠螢幕邊的座位，動作標籤往內推，不被切掉
    if (r === 0 && !L.land) { st.setProperty('--bx', L.av * 1.75 + 'px'); st.setProperty('--by', L.av * 0.25 + 'px'); st.setProperty('--dbx', L.av * 1.0 + 'px'); st.setProperty('--dby', -L.av * 0.4 + 'px'); } // 直式自己的下注放頭像右邊，不被勝率和手牌蓋住
    if (r === 0 && L.land) { st.setProperty('--bx', -L.av * 1.4 + 'px'); st.setProperty('--by', -L.av * 1.55 + 'px'); st.setProperty('--dbx', -L.av * 1.05 + 'px'); st.setProperty('--dby', L.av * 0.6 + 'px'); } // 橫式手牌在右上，自己的下注和莊家鈕移到左上
    const hcw = L.u * (L.land ? 4.6 : 5.4); st.setProperty('--hcw', hcw + 'px');
    const side = dx >= 0 ? 1 : -1;
    st.setProperty('--hcx', (side > 0 || Math.abs(dx) < 10 ? L.av * 0.12 : -L.av * 0.12 - hcw * 1.55) + 'px');
    st.setProperty('--hcy', -L.av * 0.95 + 'px');
    el.classList.toggle('r0', r === 0);
  }
}

// ---------------- 連線 ----------------
const G = { s: null, ws: null, tries: 0, table: qs.get('table') || '', prev: null, deal: false, hist: [], notes: store.get('notes', {}) };
function connect() {
  const u = `${WS}/poker/ws?acc=${encodeURIComponent(acc)}${G.table ? '&table=' + G.table : ''}`;
  const ws = new WebSocket(u); G.ws = ws;
  ws.onopen = () => { G.tries = 0; send({ t: 'hello', name: prof.name, av: prof.av }); };
  ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } onMsg(m); };
  ws.onclose = (ev) => { if (ev.code === 4001) { toast('您在別的視窗打開了牌桌'); return; } if (G.left) return; G.tries++; toast('連線中…'); setTimeout(connect, Math.min(5000, 400 * G.tries)); };
}
const send = (o) => { if (G.ws && G.ws.readyState === 1) G.ws.send(JSON.stringify(o)); };
setInterval(() => send({ t: 'ping' }), 8000);
let skew = 0;
function onMsg(m) {
  if (m.t === 'state') { skew = m.now - Date.now(); const prev = G.s; G.s = m; render(m, false, prev); return; }
  if (m.t === 'pong') { skew = m.now - Date.now(); return; }
  if (m.t === 'deal') { G.deal = true; return; }
  if (m.t === 'note' || m.t === 'err') { toast(m.msg); return; }
  if (m.t === 'emo') return showEmo(m.from, m.k);
  if (m.t === 'chat') return showChat(m.from, m.k);
  if (m.t === 'drink') return flyDrink(m.from, m.to, m.k);
  if (m.t === 'tip') return flyTip(m.from, m.amt);
  if (m.t === 'insBuy') { if (G.s && m.seat !== G.s.my) toast(`${nameOf(m.seat)} 買了保險`); return; }
  if (m.t === 'hist') { G.hist = m.list; renderHist(); return; }
  if (m.t === 'left') { G.left = true; location.reload(); }
}
const nameOf = (i) => (G.s && G.s.seats[i] ? G.s.seats[i].name : '');

// ---------------- 畫面 ----------------
function render(s, relayout, prev) {
  if (!placeChat.ok && typeof placeChat === 'function') setTimeout(placeChat, 0);
  if (prev && prev.my !== s.my) placeSeats();
  const now = Date.now() + skew;
  // 底池與公牌
  const pot = s.pot || 0;
  $('#pot').classList.toggle('on', s.potTotal > 0 && s.phase !== 'show');
  $('.amt', $('#pot')).textContent = fmt(s.phase === 'show' ? 0 : s.potTotal || pot);
  renderBoard(s, prev);
  // 座位
  for (let i = 0; i < 8; i++) renderSeat(i, s, prev);
  renderMine(s, prev);
  renderActs(s);
  renderDialogs(s);
  // 動畫：下注、收池、全下、結果
  if (prev && !relayout) animate(s, prev);
  G.deal = false;
  // 等人訊息
  let wm = $('#waitMsg'); if (!wm) { wm = document.createElement('div'); wm.id = 'waitMsg'; stage.appendChild(wm); }
  const n = s.seats.filter(Boolean).length;
  wm.textContent = s.phase === 'wait' ? (n < 2 ? '等待其他玩家入座…' : '即將開始') : s.phase === 'next' ? '下一局即將開始' : '';
  // 輸光、暫離
  let rb = $('#rebuyB'); if (!rb) { rb = document.createElement('button'); rb.id = 'rebuyB'; rb.className = 'btn2'; rb.textContent = `補滿 ${fmt(s.cfg.buyin)} 籌碼`; rb.onclick = () => send({ t: 'rebuy' }); stage.appendChild(rb); }
  rb.classList.toggle('on', !!s.bustOut);
  let bs = $('#backSeat'); if (!bs) { bs = document.createElement('button'); bs.id = 'backSeat'; bs.className = 'btn2'; bs.textContent = '回到座位'; bs.onclick = () => send({ t: 'sitout', on: false }); stage.appendChild(bs); }
  const me = s.my >= 0 ? s.seats[s.my] : null;
  bs.classList.toggle('on', !!(me && me.sitOut && !s.bustOut));
  // 本次進場戰績
  $('#sess').innerHTML = s.sess ? `本次 <b class="${s.sess.net >= 0 ? 'up' : 'down'}">${s.sess.net >= 0 ? '+' : ''}${fmt(s.sess.net)}</b><br>手數 <b>${s.sess.hands}</b>` : '';
  $('#tname').textContent = `盲注 ${fmt(s.cfg.sb)} / ${fmt(s.cfg.bb)} · 第 ${s.handNo || 0} 手`;
  tickTimers();
}
function renderBoard(s, prev) {
  const b = $('#board'); const cards = s.board || [];
  const had = prev ? (prev.handNo === s.handNo ? prev.board || [] : []) : cards;
  if (!b.children.length || (prev && prev.handNo !== s.handNo) || cards.length < b.querySelectorAll('.row1>.card').length) { b.innerHTML = '<div class="row1" style="display:flex;gap:inherit"></div>'; }
  const row = $('.row1', b); const now = row.querySelectorAll('.card').length;
  for (let k = now; k < cards.length; k++) {
    const el = cardEl(cards[k], true); row.appendChild(el);
    const isNew = k >= had.length; const delay = isNew ? (k - Math.max(had.length, now)) * 160 + 120 : 0;
    if (isNew) { el.classList.add('deal'); el.style.setProperty('--fy', -L.u * 10 + 'px'); el.style.animationDelay = delay - 120 + 'ms'; setTimeout(() => { el.classList.remove('down'); S.flip(); }, delay + 220); }
    else el.classList.remove('down');
  }
  // 發兩次：第二排
  let r2 = $('.row2', b);
  if (s.board2) {
    if (!r2) { r2 = document.createElement('div'); r2.className = 'row2'; b.appendChild(r2); }
    const n2 = r2.querySelectorAll('.card').length;
    for (let k = n2; k < s.board2.length; k++) { const el = cardEl(s.board2[k], k >= cards.length - 0 && k >= 3 ? true : k >= (s.board2.findIndex((c, j) => c !== cards[j]) === -1 ? 5 : s.board2.findIndex((c, j) => c !== cards[j]))); r2.appendChild(el); if (el.classList.contains('down')) setTimeout(() => { el.classList.remove('down'); S.flip(); }, 300 + (k - n2) * 160); }
  } else if (r2) r2.remove();
  // 結果：亮起贏家的 5 張
  if (s.result && s.result.shown) {
    const bestSet = new Set();
    for (const [seat, arr] of Object.entries(s.result.hands)) if (s.result.won[seat]) for (const c of arr[0].best) bestSet.add(c);
    row.querySelectorAll('.card').forEach((el) => { const c = +el.dataset.c; el.classList.toggle('win', bestSet.has(c)); el.classList.toggle('lose', !bestSet.has(c)); });
  } else row.querySelectorAll('.card').forEach((el) => el.classList.remove('win', 'lose'));
}
function renderSeat(i, s, prev) {
  const el = seatEls[i], x = s.seats[i], px = prev && prev.seats[i];
  if (!x) {
    el.style.display = s.my >= 0 ? 'none' : ''; el.classList.toggle('vacant', s.my < 0); // 觀戰時空位只留位置（頭像等藏起來）
    return;
  }
  el.style.display = ''; el.classList.remove('vacant');
  const av = $('.av', el); av.style.setProperty('--img', `url(${avUrl(x.av)})`);
  $('.nm', el).textContent = x.name + (x.away ? '（離線）' : x.sitOut ? '（暫離）' : '');
  $('.stk', el).textContent = fmt(x.stack);
  el.classList.toggle('me', !!x.me); el.classList.toggle('fold', x.folded); el.classList.toggle('out', !x.inHand && s.phase !== 'wait' && s.phase !== 'next');
  el.classList.toggle('turn', s.cur === i);
  el.classList.toggle('winner', !!(s.result && s.result.won[i]));
  // 下注
  const bet = $('.bet', el); bet.classList.toggle('on', x.bet > 0); $('b', bet).textContent = fmt(x.bet);
  $('.btn', el).classList.toggle('on', s.btn === i && x.inHand);
  // 動作標籤
  const tag = $('.tag', el), la = x.last && x.last.a;
  if (la && ACT[la] && s.phase === 'act') { tag.className = 'tag on ' + la; tag.textContent = ACT[la] + (la !== 'fold' && la !== 'check' && x.last.amt ? ' ' + fmt(x.last.amt) : ''); }
  else if (x.allIn && x.inHand && !x.folded) { tag.className = 'tag on allin'; tag.textContent = '全下'; }
  else tag.className = 'tag';
  // 別人的牌（自己的另外畫大張）
  const hc = $('.hc', el);
  if (x.me) hc.innerHTML = '';
  else if (x.inHand && !x.folded && x.cards) {
    const key = x.cards.join(',') + '|' + s.handNo;
    if (hc.dataset.k !== key) {
      const was = hc.dataset.k && hc.dataset.k.endsWith('|' + s.handNo);
      hc.innerHTML = ''; hc.dataset.k = key;
      x.cards.forEach((c, k) => { const ce = cardEl(c, true); hc.appendChild(ce);
        if (!was && G.deal) dealFly(ce, k, i);
        if (c >= 0) setTimeout(() => { ce.classList.remove('down'); S.flip(); }, was ? 60 : 500); });
    }
    if (s.result && s.result.shown) hc.querySelectorAll('.card').forEach((ce) => { const c = +ce.dataset.c; const best = s.result.hands[i] && s.result.hands[i][0].best; ce.classList.toggle('win', !!(s.result.won[i] && best && best.includes(c))); });
  } else if (hc.children.length && x.folded && !(px && px.folded)) { hc.querySelectorAll('.card').forEach((ce) => { ce.style.transition = 'transform .35s, opacity .35s'; ce.style.transform = `translate(${(L.cx - seatPos(rel(i)).x) * 0.5}px,${(L.cy - seatPos(rel(i)).y) * 0.5}px) scale(.6)`; ce.style.opacity = 0; }); setTimeout(() => { hc.innerHTML = ''; hc.dataset.k = ''; }, 380); }
  else if (!x.inHand) { hc.innerHTML = ''; hc.dataset.k = ''; }
  el.classList.toggle('shown', !x.me && !!x.cards && x.cards[0] >= 0 && !x.folded);
  // 勝率、牌型
  const eq = $('.eq', el); const ev = s.eq && s.eq[i];
  eq.classList.toggle('on', ev != null && s.phase !== 'show'); if (ev != null) eq.textContent = ev.toFixed(1) + '%';
  const hn = $('.hn', el); const rh = s.result && s.result.hands && s.result.hands[i];
  hn.classList.toggle('on', !!rh && !x.me); if (rh) hn.textContent = rh[0].name;
}
function dealFly(ce, k, seat) {
  const p = seatPos(rel(seat)); ce.classList.add('deal');
  ce.style.setProperty('--fx', L.cx - p.x + 'px'); ce.style.setProperty('--fy', L.cy - L.ry - p.y + 'px');
  const order = (rel(seat) + 8 - 0) % 8; ce.style.animationDelay = (k * 8 + order) * 45 + 'ms';
  setTimeout(S.card, (k * 8 + order) * 45);
}
function renderMine(s, prev) {
  let box = $('#myCards'); if (!box) { box = document.createElement('div'); box.id = 'myCards'; stage.appendChild(box); layout(); }
  const me = s.my >= 0 ? s.seats[s.my] : null;
  const key = me && me.inHand && me.cards ? me.cards.join(',') + '|' + s.handNo : '';
  if (box.dataset.k !== key) {
    box.innerHTML = ''; box.dataset.k = key;
    if (key) me.cards.forEach((c, k) => { const ce = cardEl(c, true); box.appendChild(ce); if (G.deal || !prev || prev.handNo !== s.handNo) { const p = seatPos(0); ce.classList.add('deal'); ce.style.setProperty('--fy', L.cy - L.ry - p.y + 'px'); ce.style.animationDelay = k * 8 * 45 + 'ms'; }
      setupSqueeze(ce, k); });
  }
  box.classList.toggle('fold', !!(me && me.folded));
  box.querySelectorAll('.card').forEach((ce) => { ce.style.filter = me && me.folded ? 'brightness(.45)' : ''; });
  if (s.result && s.result.shown && me && s.result.hands[s.my]) { const best = s.result.hands[s.my][0].best; box.querySelectorAll('.card').forEach((ce) => ce.classList.toggle('win', !!s.result.won[s.my] && best.includes(+ce.dataset.c))); }
  const mh = $('#myHand'); const txt = s.result && s.result.hands && s.result.hands[s.my] ? s.result.hands[s.my][0].name : s.myHand;
  mh.classList.toggle('on', !!(txt && me && me.inHand && !me.folded)); mh.textContent = txt || '';
  myEquity(s);
}
// 我的勝率：用我的兩張牌＋公共牌，對還在牌局裡的對手（隨機牌）模擬 1,500 次。只在我的畫面算，不經伺服器。
let eqKey = '';
function myEquity(s, force) {
  const el = $('#myEq'); const me = s.my >= 0 ? s.seats[s.my] : null;
  const opp = s.seats.filter((x, i) => x && i !== s.my && x.inHand && !x.folded).length;
  const ok = opts.eqOn && me && me.inHand && !me.folded && me.cards && me.cards[0] >= 0 && opp > 0 && !s.result && !s.eq;
  if (!ok) { el.classList.remove('on'); eqKey = ''; return; }
  const key = me.cards.join() + '|' + s.board.join() + '|' + opp;
  if (key === eqKey && !force) return; eqKey = key;
  const known = [...me.cards, ...s.board], deck = [];
  for (let c = 0; c < 52; c++) if (!known.includes(c)) deck.push(c);
  const N = 1500, need = 5 - s.board.length; let win = 0;
  for (let n = 0; n < N; n++) {
    const take = need + opp * 2;
    for (let k = 0; k < take; k++) { const j = k + Math.floor(Math.random() * (deck.length - k)); const t = deck[k]; deck[k] = deck[j]; deck[j] = t; }
    const board = s.board.concat(deck.slice(0, need));
    const mine = evalHand(me.cards.concat(board)); let best = 0, ties = 0, lose = false;
    for (let o = 0; o < opp; o++) { const v = evalHand([deck[need + o * 2], deck[need + o * 2 + 1], ...board]); if (v > mine) { lose = true; break; } if (v === mine) ties++; }
    if (!lose) win += 1 / (ties + 1);
  }
  const pct = win / N * 100;
  const txt = (pct >= 99.95 ? '100' : pct.toFixed(1)) + '%';
  el.innerHTML = `<small>目前勝率</small><b>${txt}</b><i style="--p:${pct.toFixed(1)}%"></i>`;
  el.className = 'on ' + (pct >= 50 ? 'hi' : pct >= 25 ? 'mid' : 'lo');
  el.animate([{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
}
// 咪牌：按住往上拖慢慢掀開；點一下直接翻
function setupSqueeze(ce, k) {
  let sy = 0, dragging = false;
  const auto = setTimeout(() => { if (ce.classList.contains('down') && !dragging) { ce.classList.remove('down'); S.flip(); } }, 900 + k * 120);
  ce.addEventListener('pointerdown', (e) => { if (!ce.classList.contains('down')) return; clearTimeout(auto); dragging = true; sy = e.clientY; ce.setPointerCapture(e.pointerId); $('.in', ce).style.transition = 'none'; });
  ce.addEventListener('pointermove', (e) => { if (!dragging) return; const d = Math.max(0, Math.min(1, (sy - e.clientY) / (ce.offsetHeight * 0.9))); $('.in', ce).style.transform = `rotateX(${-180 + d * 180}deg)`; $('.in', ce).dataset.d = d; });
  const end = () => { if (!dragging) return; dragging = false; const inn = $('.in', ce); inn.style.transition = ''; inn.style.transform = ''; ce.classList.remove('down'); S.flip(); };
  ce.addEventListener('pointerup', end); ce.addEventListener('pointercancel', end);
  ce.addEventListener('click', () => { if (ce.classList.contains('down')) { clearTimeout(auto); ce.classList.remove('down'); S.flip(); } });
}

// ---------------- 動作列 ----------------
let preSel = null, raiseOpen = false, raiseTo = 0, lastLegalKey = '';
function renderActs(s) {
  const acts = $('#acts'), pres = $('#pres'), Lg = s.legal, me = s.my >= 0 ? s.seats[s.my] : null;
  const key = Lg ? `${s.handNo}|${Lg.curBet}|${Lg.bet}|${Lg.stack}` : '';
  if (Lg) {
    if (key !== lastLegalKey) {
      lastLegalKey = key;
      if (preSel) { // 預先動作是在伺服器做的；這裡只要清掉勾選
        preSel = null;
      }
      const callT = Lg.canCheck ? '過牌' : `跟注<small>${fmt(Lg.toCall)}</small>`;
      const allinOnly = !Lg.canRaise ? '' : Lg.maxTo <= Lg.minTo ? `<button class="ab allin" data-a="allin">全下<small>${fmt(Lg.maxTo)}</small></button>` : `<button class="ab raise" data-a="raise">${Lg.curBet ? '加注' : '下注'}<small>${fmt(Lg.minTo)}+</small></button>`;
      acts.innerHTML = `<button class="ab fold" data-a="fold">棄牌</button><button class="ab ${Lg.canCheck ? 'check' : 'call'}" data-a="${Lg.canCheck ? 'check' : 'call'}">${callT}</button>${allinOnly}`;
      if (Lg.toCall >= Lg.stack && !Lg.canCheck) $('[data-a=call]', acts).innerHTML = `全下<small>${fmt(Lg.stack)}</small>`;
      acts.querySelectorAll('.ab').forEach((b) => b.onclick = () => onAct(b.dataset.a));
      S.turn(); vib([60, 40, 60]);
    }
    acts.classList.remove('off'); pres.classList.add('off');
    renderBank(s);
  } else {
    lastLegalKey = ''; acts.classList.add('off'); closeRaise(); renderBank(null);
    const can = me && me.inHand && !me.folded && !me.allIn && s.phase === 'act';
    pres.classList.toggle('off', !can);
    if (can) {
      const toCall = Math.max(0, Math.max(...s.seats.filter(Boolean).map((x) => x.bet)) - me.bet);
      const items = [['fold', toCall ? '棄牌' : '過牌／棄牌'], toCall ? ['call', `跟注 ${fmt(Math.min(toCall, me.stack))}`] : ['check', '過牌'], ['any', '跟任何注']];
      const html = items.map(([k, t]) => `<button class="pb${preSel === k ? ' on' : ''}" data-k="${k}">${t}</button>`).join('');
      if (pres.dataset.h !== html) { pres.innerHTML = html; pres.dataset.h = html; pres.querySelectorAll('.pb').forEach((b) => b.onclick = () => { preSel = preSel === b.dataset.k ? null : b.dataset.k; send({ t: 'pre', k: preSel }); pres.dataset.h = ''; renderActs(G.s); }); }
    } else if (preSel) { preSel = null; }
  }
}
// 時間銀行：輪到自己時可以按「延長」多拿 15 秒（每人 30 秒，每 10 手補 5 秒）
function renderBank(s) {
  const b = $('#bankB'); if (!b) return;
  const on = s && s.bank > 0 && !s.usingBank; b.classList.toggle('on', !!on);
  if (on) { const t = `延長 +${Math.min(15, s.bank)} 秒<small>時間銀行 ${s.bank} 秒</small>`; if (b.dataset.h !== t) { b.innerHTML = t; b.dataset.h = t; } }
  if (on && L) {
    const mc = $('#myCards'), r = mc && mc.getBoundingClientRect(), ae = $('#acts'), a = { top: ae.offsetTop, left: ae.offsetLeft }; // 用排版位置，操作鈕滑入動畫中也準
    b.style.transform = 'none'; b.style.right = 'auto'; b.style.bottom = 'auto';
    const bh = b.offsetHeight || 40, bw = b.offsetWidth || 150;
    if (L.land && r && r.width) { // 延長鈕放在自己手牌下面（Jay 指定）；放不下（手機橫式會撞到操作鈕）才放到操作鈕上方
      const x = r.left, y = r.bottom + 6;
      if (y + bh < a.top - 4 || x + bw < a.left - 4) { b.classList.remove('mini'); b.style.left = x + 'px'; b.style.top = y + 'px'; }
      else { b.classList.add('mini'); b.style.left = 'auto'; b.style.top = 'auto'; b.style.right = L.u * 2 + 'px'; b.style.bottom = `calc(env(safe-area-inset-bottom) + ${L.u * 13.5}px)`; }
    } else { const me = seatPos(0); b.style.left = me.x - L.av * 0.95 + 'px'; b.style.top = me.y + L.av * 0.95 + 'px'; b.style.transform = 'translate(-100%,-50%)'; }
  }
}
$('#bankB').onclick = () => { send({ t: 'bank' }); $('#bankB').classList.remove('on'); S.pop(); };
function onAct(a) {
  const Lg = G.s && G.s.legal; if (!Lg) return;
  if (a === 'raise') return openRaise();
  if (a === 'allin') return doSend({ t: 'act', a: 'raise', to: Lg.maxTo });
  doSend({ t: 'act', a });
}
function doSend(o) { send(o); $('#acts').classList.add('off'); closeRaise(); }
function openRaise() {
  const s = G.s, Lg = s.legal, box = $('#raise'); raiseOpen = true;
  const bb = s.cfg.bb, pre = s.board.length === 0;
  const potAfter = Lg.pot + Lg.toCall;
  const opts2 = pre && Lg.curBet <= bb ? [['2.5BB', bb * 2.5], ['3BB', bb * 3], ['4BB', bb * 4], ['底池', Lg.curBet + potAfter]]
    : [['1/3', Lg.curBet + potAfter / 3], ['1/2', Lg.curBet + potAfter / 2], ['2/3', Lg.curBet + (potAfter * 2) / 3], ['底池', Lg.curBet + potAfter]];
  const clamp = (v) => Math.max(Lg.minTo, Math.min(Lg.maxTo, Math.round(v / 100) * 100));
  raiseTo = clamp(opts2[1][1]);
  box.innerHTML = `<div class="amt">${fmt(raiseTo)}</div><div class="pre">${opts2.map(([t, v]) => `<button data-v="${clamp(v)}">${t}</button>`).join('')}</div>
    <input type="range" min="${Lg.minTo}" max="${Lg.maxTo}" step="100" value="${raiseTo}"><div class="pre" style="grid-template-columns:1fr 1fr"><button data-v="${Lg.minTo}">最小 ${fmt(Lg.minTo)}</button><button data-v="${Lg.maxTo}">全下 ${fmt(Lg.maxTo)}</button></div>
    <div class="row"><button class="cx">取消</button><button class="ok">確定</button></div>`;
  const amt = $('.amt', box), rg = $('input', box);
  const set = (v) => { raiseTo = clamp(v); if (v >= Lg.maxTo) raiseTo = Lg.maxTo; rg.value = raiseTo; amt.textContent = raiseTo >= Lg.maxTo ? `全下 ${fmt(raiseTo)}` : fmt(raiseTo); S.chip(1); };
  box.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => set(+b.dataset.v));
  rg.oninput = () => set(+rg.value);
  $('.cx', box).onclick = closeRaise;
  $('.ok', box).onclick = () => doSend({ t: 'act', a: 'raise', to: raiseTo });
  box.classList.add('on');
}
function closeRaise() { raiseOpen = false; $('#raise').classList.remove('on'); }

// ---------------- 計時圈 ----------------
let lastTick = 0;
function tickTimers() {
  const s = G.s; if (!s) return;
  const now = Date.now() + skew;
  for (let i = 0; i < 8; i++) {
    const el = seatEls[i]; if (!el) continue; const tm = $('.tm', el);
    if (s.cur === i && s.deadline) {
      const total = s.turnAt ? Math.max(1, s.deadline - s.turnAt) : s.cfg.actMs;
      const left = Math.max(0, s.deadline - now), p = Math.max(0, Math.min(1, left / total));
      const cd = $('.cd', el), sec = Math.ceil(left / 1000); if (cd && cd.dataset.v !== String(sec)) { cd.dataset.v = sec; cd.textContent = sec; cd.classList.toggle('low', sec <= 5); } // 頭像上的倒數秒數
      tm.style.strokeDashoffset = String(289 * (1 - p));
      tm.style.stroke = s.usingBank ? '#b48cff' : p > 0.5 ? '#35d07f' : p > 0.25 ? '#f2c14e' : '#ff4f5e';
      if (s.cur === s.my && left < 5000 && left > 0 && Math.floor(left / 1000) !== lastTick) { lastTick = Math.floor(left / 1000); S.tick(); if (left < 3000) vib(30); }
    }
  }
}
(function loop() { tickTimers(); requestAnimationFrame(loop); })();

// ---------------- 動畫 ----------------
function center(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
function fly(html, cls, from, to, ms = 450, delay = 0, end) {
  const el = document.createElement('div'); el.className = 'fly ' + cls; el.innerHTML = html; $('#fx').appendChild(el);
  const w = el.offsetWidth || 20, h = el.offsetHeight || 20;
  el.style.transform = `translate(${from.x - w / 2}px,${from.y - h / 2}px)`; el.style.opacity = '0';
  setTimeout(() => { el.style.transition = `transform ${ms}ms cubic-bezier(.3,.7,.3,1), opacity 150ms`; el.style.opacity = '1'; el.style.transform = `translate(${to.x - w / 2}px,${to.y - h / 2}px)`; }, delay + 16);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 200); end && end(); }, delay + ms + 60);
  return el;
}
const chipCls = (amt) => (amt >= 5000 ? 'c2' : amt >= 1000 ? 'c3' : amt >= 400 ? 'c4' : '');
function animate(s, prev) {
  if (s.handNo !== prev.handNo) { $('#stage').classList.remove('dim'); $('#banner').innerHTML = ''; return; }
  // 下注：籌碼從頭像飛到下注位置
  for (let i = 0; i < 8; i++) {
    const a = s.seats[i], b = prev.seats[i]; if (!a || !b) continue;
    if (a.bet > b.bet) { const el = seatEls[i]; fly('', 'chip ' + chipCls(a.bet - b.bet), center($('.av', el)), center($('.bet i', el)), 380); S.chip(a.bet - b.bet >= 2000 ? 3 : 1); }
    if (a.last && (!b.last || a.last.a !== b.last.a || a.last.amt !== b.last.amt)) { if (a.last.a === 'check') S.check(); if (a.last.a === 'fold') S.fold(); }
  }
  // 一條街結束：所有下注收進底池
  const pb = prev.seats.filter(Boolean).reduce((x, y) => x + y.bet, 0), nb = s.seats.filter(Boolean).reduce((x, y) => x + y.bet, 0);
  if (pb > 0 && nb === 0) { const pc = center($('#pot')); prev.seats.forEach((x, i) => { if (x && x.bet > 0 && seatEls[i]) fly('', 'chip ' + chipCls(x.bet), center($('.bet i', seatEls[i])), pc, 420, 0); }); setTimeout(() => S.chip(3), 300); }
  // 全下
  if (s.eq && !prev.eq) { $('#stage').classList.add('dim'); banner('ALL IN', '全下攤牌', true); S.allin(); vib([100, 60, 100]); }
  // 結果
  if (s.phase === 'show' && prev.phase !== 'show' && s.result) {
    const r = s.result, pc = center($('#pot'));
    let d = 0;
    for (const [seat, amt] of Object.entries(r.won)) { const el = seatEls[seat]; if (!el) continue; for (let k = 0; k < Math.min(8, 2 + amt / 2000); k++) fly('', 'chip ' + chipCls(amt), pc, center($('.av', el)), 600, d + k * 55); d += 250; }
    for (const [seat, v] of Object.entries(r.net)) { const el = seatEls[seat]; if (!el || !v) continue; const n = $('.net', el); n.className = 'net ' + (v > 0 ? 'p' : 'n'); n.textContent = (v > 0 ? '+' : '') + fmt(v); void n.offsetWidth; n.classList.add('on'); }
    const meWon = r.won[s.my]; const totalPot = Object.values(r.won).reduce((a, b) => a + b, 0);
    setTimeout(() => S.win(totalPot >= s.cfg.bb * 50), 200);
    if (meWon) vib([40, 30, 40, 30, 120]);
    // 牌型大字：四條以上特別大
    if (r.shown) { const top = Object.entries(r.hands).filter(([seat]) => r.won[seat]).map(([, h]) => h[0]).sort((a, b) => b.cat - a.cat)[0]; if (top && top.cat >= 6) banner(top.name, top.cat >= 7 ? '超級大牌' : '', false, top.cat >= 7); }
    if (r.rake) setTimeout(() => {}, 0);
    $('#stage').classList.remove('dim');
  }
}
function banner(t, sub, red, huge) {
  const b = $('#banner'); b.className = red ? 'red' : ''; b.innerHTML = `<div class="t" style="${huge ? 'font-size:calc(var(--u)*10)' : ''}">${t}${sub ? `<small>${sub}</small>` : ''}</div>`;
}

// ---------------- 表情、飲料、小費 ----------------
function avCenter(i) { const el = seatEls[i]; return el ? center($('.av', el)) : { x: L.cx, y: L.cy }; }
function showEmo(from, k) {
  if (!EMOS.includes(k)) return; const p = avCenter(from);
  { const x = G.s && G.s.seats[from]; chatLog.push({ n: x ? x.name : '', k, me: G.s && from === G.s.my }); if (chatLog.length > 30) chatLog.shift(); renderChatLog(); }
  const el = document.createElement('div'); el.className = 'fly emo'; el.textContent = k; el.style.fontSize = L.av * 0.95 + 'px'; $('#fx').appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight, mine = G.s && from === G.s.my, x = mine ? p.x + L.av * 0.5 : p.x - w / 2, y = mine ? p.y + L.av * 0.3 - h / 2 : p.y - h / 2; // 自己發的表情：頭像右邊、緊貼頭像
  el.animate([{ transform: `translate(${x}px,${y}px) scale(.2)`, opacity: 0 }, { transform: `translate(${x}px,${y}px) scale(1.3)`, opacity: 1, offset: 0.15 }, { transform: `translate(${x}px,${y}px) scale(1)`, opacity: 1, offset: 0.28 }, { transform: `translate(${x}px,${y - L.av * 0.12}px) scale(1.06)`, opacity: 1, offset: 0.55 }, { transform: `translate(${x}px,${y}px) scale(1)`, opacity: 1, offset: 0.85 }, { transform: `translate(${x}px,${y}px) scale(.6)`, opacity: 0 }], { duration: 2400, easing: 'ease-out' }).onfinish = () => el.remove();
  S.pop();
}
const chatLog = [];
function showChat(from, k) {
  k = String(k || '').trim(); if (!k) return; const x = G.s && G.s.seats[from];
  chatLog.push({ n: x ? x.name : '', k, me: G.s && from === G.s.my }); if (chatLog.length > 30) chatLog.shift(); renderChatLog();
  const p = avCenter(from); const el = document.createElement('div'); el.className = 'bubble'; el.textContent = k;
  let bx = p.x, by = p.y - L.av * 0.55;
  if (G.s && from === G.s.my) { el.classList.add('side'); bx = p.x + L.av * 0.56; by = p.y + L.av * 0.3; el.style.maxWidth = Math.max(140, L.w - bx - 12) + 'px'; } // 自己說的話：頭像右邊、緊貼頭像
  el.style.left = bx + 'px'; el.style.top = by + 'px'; $('#fx').appendChild(el); setTimeout(() => el.remove(), 4200); S.pop();
}
// 桌面常駐聊天框：保留最近 30 句，可往上滾；框下面一排「表情鈕＋輸入框＋送出」直接打字
let chatHi = 0;
function renderChatBox(fresh) {
  const b = $('#chatBox'); if (!b) return;
  if (!chatLog.length) { b.innerHTML = ''; return; }
  const atEnd = b.scrollHeight - b.scrollTop - b.clientHeight < 24; // 使用者往上翻時，新訊息不把畫面拉走
  b.innerHTML = chatLog.map(() => '<div class="ln"><b></b><span></span></div>').join('');
  [...b.children].forEach((d, i) => { d.firstChild.textContent = chatLog[i].n + '：'; d.lastChild.textContent = chatLog[i].k; d.classList.toggle('me', !!chatLog[i].me); });
  if (atEnd || !fresh) b.scrollTop = b.scrollHeight;
  if (fresh) { b.classList.add('hot'); clearTimeout(chatHi); chatHi = setTimeout(() => b.classList.remove('hot'), 6000); }
}
function renderChatLog() { renderChatBox(true); }
// 聊天框大小跟著牌桌：橫式放在左下兩個座位之外的空位，直式放在自己座位和操作鈕之間
function placeChat() {
  const bar = $('#chatBar'); if (!bar || !L) return;
  const st = bar.style, px = (v) => Math.round(v) + 'px', m = Math.max(8, L.u * 1.4);
  let pw = 0, pb = 0; // 名牌半寬、名牌底到頭像中心
  for (const el of seatEls) { const pl = el && $('.plate', el); if (pl && pl.offsetWidth) { const r = pl.getBoundingClientRect(), c = el.getBoundingClientRect(); pw = r.width / 2; pb = r.bottom - c.top; placeChat.ok = 1; break; } }
  if (!pw) { pw = Math.max(L.av * 0.8, 52); pb = L.av * 0.36 + Math.max(L.av * 0.62, 46); }
  if (L.land) {
    const s1 = seatPos(1), s2 = seatPos(2), left = L.u * 2;
    const top = s2.y + pb + m, right = s1.x - pw - m;
    st.left = px(left); st.top = px(top); st.right = 'auto'; st.bottom = `calc(env(safe-area-inset-bottom) + ${px(L.u * 2.4)})`;
    const lw = Math.max(120, right - left); st.width = px(Math.max(230, lw)); st.setProperty('--logW', px(lw)); // 手機橫式空位窄：訊息區只到左下座位前，輸入列可以比較寬
  } else {
    const s0 = seatPos(0), top = s0.y + pb + m;
    st.left = px(L.u * 2); st.right = px(L.u * 2); st.width = 'auto'; st.top = px(top); st.bottom = `calc(env(safe-area-inset-bottom) + ${px(L.u * 16)} + 6px)`; st.removeProperty('--logW');
  }
}
function flyDrink(from, to, k) {
  const d = DRINKS.find((x) => x[0] === k); if (!d) return;
  const a = avCenter(from), b = avCenter(to);
  const el = document.createElement('div'); el.className = 'fly emo'; el.textContent = d[1]; $('#fx').appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight, mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - L.u * 14;
  const pts = []; for (let t = 0; t <= 1.0001; t += 0.1) { const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * mx + t * t * b.x, y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * my + t * t * b.y; pts.push({ transform: `translate(${x - w / 2}px,${y - h / 2}px) rotate(${t * 360}deg) scale(${0.6 + t * 0.6})`, offset: t * 0.55 }); }
  pts.push({ transform: `translate(${b.x - w / 2}px,${b.y - h / 2 - L.u * 2}px) rotate(-15deg) scale(1.3)`, offset: 0.7 });
  pts.push({ transform: `translate(${b.x - w / 2}px,${b.y - h / 2 - L.u * 2}px) rotate(15deg) scale(1.3)`, offset: 0.82 });
  pts.push({ transform: `translate(${b.x - w / 2}px,${b.y - h / 2 - L.u * 4}px) rotate(0deg) scale(1)`, opacity: 0, offset: 1 });
  el.animate(pts, { duration: 2400, easing: 'linear' }).onfinish = () => el.remove();
  setTimeout(() => { S.pop(); if (k === 'champagne') noise(0.4, 4000, 0.5, 0.3, 'highpass'); else tone(k === 'beer' || k === 'wine' || k === 'whisky' ? 2100 : 1200, 0.25, 0.15, 'sine'); }, 1300);
}
function flyTip(from, amt) {
  const a = avCenter(from), b = center($('#tipB'));
  for (let k = 0; k < 4; k++) fly('', 'chip c2', a, b, 650, k * 70);
  setTimeout(() => { S.tip(); toastAt(`${nameOf(from)} 打賞荷官 ${fmt(amt)}，謝謝您！`); }, 700);
}

// ---------------- 對話框：發兩次、保險 ----------------
let dlgKey = '';
function renderDialogs(s) {
  const d = $('#dlg'); let key = '';
  if (s.rit && s.rit.ask.includes(s.my) && s.rit.yes[s.my] === undefined) {
    key = 'rit' + s.handNo;
    if (dlgKey !== key) d.innerHTML = `<h3>要發兩次嗎？</h3><p>雙方都同意，剩下的公牌會發兩次，底池各分一半。</p><p class="tm" data-end="${s.phaseEnd}"></p><div class="row"><button class="btn2 ghost" data-y="0">發一次</button><button class="btn2" data-y="1">發兩次</button></div>`;
    d.querySelectorAll('[data-y]').forEach((b) => b.onclick = () => { send({ t: 'rit', yes: b.dataset.y === '1' }); d.classList.remove('on'); dlgKey = 'done' + key; });
  } else if (s.ins && s.ins.max) {
    key = 'ins' + s.handNo;
    const m = s.ins.max, list = [Math.ceil(m / 4), Math.ceil(m / 2), m].filter((v, k, a) => v > 0 && a.indexOf(v) === k);
    if (dlgKey !== key) d.innerHTML = `<h3>要買保險嗎？</h3><p>您目前領先。對手還有 <b>${s.ins.outs}</b> 張補牌，反超機率 <b>${s.ins.q}%</b>。<br>對手補到牌時，保險賠 <b>${s.ins.odds}</b> 倍。</p><p class="tm" data-end="${s.phaseEnd}"></p>
      <div class="insamt">${list.map((v) => `<button data-v="${v}">買<b>${fmt(v)}</b>賠 ${fmt(Math.floor(v * s.ins.odds))}</button>`).join('')}</div><div class="row"><button class="btn2 ghost" data-v="0">不買</button></div>`;
    d.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { send({ t: 'ins', amt: +b.dataset.v }); d.classList.remove('on'); dlgKey = 'done' + key; });
  }
  if (key && dlgKey !== 'done' + key) { dlgKey = key; d.classList.add('on'); } else if (!key) { d.classList.remove('on'); dlgKey = ''; }
  // 結束後：看後面的牌、亮牌
  let ex = $('#extraB'); if (!ex) { ex = document.createElement('div'); ex.id = 'extraB'; ex.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);z-index:12;display:flex;gap:8px'; stage.appendChild(ex); }
  ex.style.top = `calc(var(--boardY) + var(--cw) * 1.0)`;
  const html = (s.canRabbit ? '<button class="btn2 ghost" data-x="rabbit">看後面的牌</button>' : '') + (s.canShow ? '<button class="btn2 ghost" data-x="show">亮牌</button>' : '');
  if (ex.dataset.h !== html) { ex.innerHTML = html; ex.dataset.h = html; ex.querySelectorAll('[data-x]').forEach((b) => b.onclick = () => { send({ t: b.dataset.x }); b.remove(); }); }
}
setInterval(() => { document.querySelectorAll('.tm[data-end]').forEach((el) => { const l = Math.max(0, Math.ceil((+el.dataset.end - Date.now() - skew) / 1000)); el.textContent = l + ' 秒'; }); }, 250);

// ---------------- 面板：表情、玩家、小費、設定、紀錄 ----------------
function openSheet(id) { document.querySelectorAll('.sheet.on').forEach((x) => x.id !== id && x.classList.remove('on')); $('#' + id).classList.add('on'); }
function closeSheets() { document.querySelectorAll('.sheet.on').forEach((x) => x.classList.remove('on')); }
stage.addEventListener('pointerdown', (e) => { if (!e.target.closest('#emoP,#emoB')) closeEmo(); }, true);
stage.addEventListener('pointerdown', (e) => { if (!e.target.closest('.sheet,.ib,.av,#tipB,.panel,.dlg,#raise,.ab,#chatBar')) closeSheets(); }, true);
// 表情與快捷句：直接在左邊聊天框裡打開（蓋在訊息上，不夠高就往上長），再按一次 ☺ 或點別處收起
function closeEmo() { const p = $('#emoP'); if (p) p.classList.remove('on'); $('#emoB').classList.remove('on'); }
$('#emoB').onclick = () => {
  const el = $('#emoP');
  if (el.classList.contains('on')) return closeEmo();
  el.innerHTML = `<div class="grid">${EMOS.map((e) => `<button type="button" data-e="${e}">${e}</button>`).join('')}</div><div class="chats">${CHATS.map((c) => `<button type="button" data-c="${c}">${c}</button>`).join('')}</div>`;
  el.querySelectorAll('[data-e]').forEach((b) => b.onclick = () => { send({ t: 'emo', k: b.dataset.e }); closeEmo(); });
  el.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { send({ t: 'chat', k: b.dataset.c }); closeEmo(); });
  const box = $('#chatBox'); el.style.minHeight = box.offsetHeight + 'px';
  closeSheets(); el.classList.add('on'); $('#emoB').classList.add('on');
};
$('#chatF').onsubmit = (e) => { e.preventDefault(); const i = $('#chatIn'), v = i.value.trim(); if (!v) return; send({ t: 'chat', k: v }); i.value = ''; };
function openPlayer(i) {
  const s = G.s; if (!s) return; const x = s.seats[i]; if (!x) return;
  const el = $('#pS');
  if (x.me) {
    el.innerHTML = `<h3>個人資料<button class="ib" data-close>✕</button></h3><div class="pinfo"><div class="bigav" style="background-image:url(${avUrl(prof.av)})"></div><div style="flex:1"><input id="pName" maxlength="12" value="${esc(prof.name)}" style="width:100%;height:48px;border-radius:99px;border:1px solid rgba(233,196,106,.6);background:rgba(0,0,0,.45);padding:0 16px;font-size:17px;color:var(--ink)"></div></div>
      <div class="avs">${AVS.map((a) => `<button data-av="${a}" class="${a === prof.av ? 'on' : ''}" style="background-image:url(${avUrl(a)})"></button>`).join('')}</div>
      <div class="row" style="display:flex;gap:10px;margin-top:10px"><button class="btn2" id="pSave" style="flex:1">儲存</button><button class="btn2 ghost" id="pOut" style="flex:1">${x.sitOut ? '回到座位' : '暫時離開'}</button></div>`;
    let av = prof.av;
    el.querySelectorAll('[data-av]').forEach((b) => b.onclick = () => { av = b.dataset.av; el.querySelectorAll('[data-av]').forEach((y) => y.classList.toggle('on', y === b)); $('.bigav', el).style.backgroundImage = `url(${avUrl(av)})`; });
    $('#pSave').onclick = () => { prof.name = $('#pName').value.trim().slice(0, 12) || prof.name; prof.av = av; store.set('name', prof.name); store.set('av', prof.av); send({ t: 'profile', name: prof.name, av: prof.av }); closeSheets(); toast('已更新'); };
    $('#pOut').onclick = () => { send({ t: 'sitout', on: !x.sitOut }); closeSheets(); };
  } else {
    const note = G.notes[x.name] || { t: '', c: '' };
    const colors = ['', '#ff4f5e', '#f2c14e', '#35d07f', '#3d8bff', '#b48cff'];
    el.innerHTML = `<h3>${esc(x.name)}<button class="ib" data-close>✕</button></h3><div class="pinfo"><div class="bigav" style="background-image:url(${avUrl(x.av)})"></div><div class="st">手數 <b>${x.hands}</b><br>入池率 <b>${x.vpip == null ? '—' : x.vpip + '%'}</b><br>翻前加注率 <b>${x.pfr == null ? '—' : x.pfr + '%'}</b></div></div>
      <h3 style="font-size:17px">請他喝一杯</h3><div class="grid">${DRINKS.map(([k, e, n]) => `<button data-d="${k}" title="${n}">${e}</button>`).join('')}</div>
      <h3 style="font-size:17px;margin-top:14px">筆記</h3><div class="colors">${colors.map((c) => `<button data-col="${c}" class="${note.c === c ? 'on' : ''}" style="background:${c || 'rgba(255,255,255,.12)'}"></button>`).join('')}</div>
      <textarea id="nT" placeholder="只有您看得到">${esc(note.t)}</textarea>`;
    el.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { send({ t: 'drink', k: b.dataset.d, to: i }); closeSheets(); });
    el.querySelectorAll('[data-col]').forEach((b) => b.onclick = () => { note.c = b.dataset.col; el.querySelectorAll('[data-col]').forEach((y) => y.classList.toggle('on', y === b)); saveNote(); });
    const saveNote = () => { note.t = $('#nT').value; G.notes[x.name] = note; store.set('notes', G.notes); markNotes(); };
    $('#nT').oninput = saveNote;
  }
  el.querySelectorAll('[data-close]').forEach((b) => b.onclick = closeSheets);
  openSheet('pS');
}
function markNotes() { if (!G.s) return; G.s.seats.forEach((x, i) => { if (!x || !seatEls[i]) return; const n = G.notes[x.name]; $('.plate', seatEls[i]).style.boxShadow = n && n.c ? `0 0 0 2px ${n.c}` : ''; }); }
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
$('#tipB').onclick = () => {
  const s = G.s; if (!s) return; const el = $('#tipS');
  el.innerHTML = `<h3>打賞荷官<button class="ib" data-close>✕</button></h3><div class="tips">${s.cfg.tips.map((v) => `<button data-v="${v}">${fmt(v)}<small>${v / s.cfg.bb} 個大盲</small></button>`).join('')}</div>`;
  el.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { send({ t: 'tip', amt: +b.dataset.v }); closeSheets(); });
  el.querySelectorAll('[data-close]').forEach((b) => b.onclick = closeSheets);
  openSheet('tipS');
};
$('#setB').onclick = () => {
  const el = $('#setS'); const me = G.s && G.s.my >= 0 ? G.s.seats[G.s.my] : null;
  const row = (k, t) => `<div class="opt">${t}<button class="sw${opts[k] ? ' on' : ''}" data-k="${k}"></button></div>`;
  el.innerHTML = `<h3>設定<button class="ib" data-close>✕</button></h3>${row('snd', '音效')}${row('vib', '震動')}${row('four', '四色牌（方塊藍、梅花綠）')}${row('eqOn', '顯示我的勝率')}
    <div class="opt">暫時離開座位<button class="sw${me && me.sitOut ? ' on' : ''}" data-k="sitout"></button></div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn2 ghost" id="leaveB" style="flex:1">離開牌桌</button></div>`;
  el.querySelectorAll('.sw').forEach((b) => b.onclick = () => {
    const k = b.dataset.k; if (k === 'sitout') { send({ t: 'sitout', on: !b.classList.contains('on') }); b.classList.toggle('on'); return; }
    opts[k] = !opts[k]; store.set(k, opts[k]); b.classList.toggle('on', opts[k]); if (k === 'four') document.body.classList.toggle('four', opts.four); if (k === 'eqOn' && G.s) myEquity(G.s, true);
  });
  $('#leaveB').onclick = () => { G.left = true; send({ t: 'leave' }); setTimeout(() => location.reload(), 600); };
  el.querySelectorAll('[data-close]').forEach((b) => b.onclick = closeSheets);
  openSheet('setS');
};
$('#histB').onclick = () => { send({ t: 'hist' }); $('#histP').classList.add('on'); };
$('#histP [data-close]').onclick = () => $('#histP').classList.remove('on');
function renderHist() {
  const body = $('#histBody');
  if (!G.hist.length) { body.innerHTML = '<p style="color:var(--mute)">這一桌還沒有打完的牌局。</p>'; return; }
  const cs = (arr) => (arr || []).map((c) => cardEl(c).outerHTML).join('');
  body.innerHTML = G.hist.map((h, k) => `<div class="hh" data-k="${k}"><div class="hd"><span>第 ${h.no} 手</span><span>${new Date(h.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}</span></div>
    ${h.board.map((b) => `<div class="bd">${cs(b)}</div>`).join('')}
    ${h.ps.map((p) => `<div class="pl${p.me ? ' me' : ''}"><div class="cs">${p.cards ? cs(p.cards) : cardEl(-1).outerHTML + cardEl(-1).outerHTML}</div><span class="n">${esc(p.name)}${p.folded ? '（棄牌）' : ''}</span><span class="v ${p.net > 0 ? 'up' : p.net < 0 ? 'down' : ''}">${p.net > 0 ? '+' : ''}${fmt(p.net)}</span></div>`).join('')}
    <button class="replay">看過程</button><div class="steps">${steps(h)}</div></div>`).join('');
  body.querySelectorAll('.replay').forEach((b) => b.onclick = () => b.parentElement.classList.toggle('open'));
}
function steps(h) {
  const nm = (seat) => esc((h.ps.find((p) => p.seat === seat) || {}).name || '');
  const ST = { flop: '翻牌', turn: '轉牌', river: '河牌' };
  return h.log.map((e) => e.a === 'street' ? `<b style="color:var(--gold)">— ${ST[e.street] || ''} —</b>` : e.a === 'return' ? `${nm(e.seat)} 退回 ${fmt(e.amt)}` : `${nm(e.seat)} ${ACT[e.a] || e.a}${e.to ? ' 到 ' + fmt(e.to) : e.amt ? ' ' + fmt(e.amt) : ''}`).join('<br>');
}

// ---------------- 提示 ----------------
let tT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => el.classList.remove('on'), 2200); }
const toastAt = toast;

// ---------------- 進場 ----------------
function coverInit() {
  $('#cName').value = prof.name;
  const setAv = () => { $('#cAv').style.backgroundImage = `url(${avUrl(prof.av)})`; };
  setAv();
  $('#cAvs').innerHTML = AVS.map((a) => `<button data-av="${a}" class="${a === prof.av ? 'on' : ''}" style="background-image:url(${avUrl(a)})"></button>`).join('');
  $('#cAv').onclick = () => $('#cAvs').scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('#cAvs').querySelectorAll('[data-av]').forEach((b) => b.onclick = () => { prof.av = b.dataset.av; store.set('av', prof.av); setAv(); $('#cAvs').querySelectorAll('button').forEach((y) => y.classList.toggle('on', y === b)); });
  $('#enterB').onclick = () => {
    prof.name = $('#cName').value.trim().slice(0, 12) || '玩家' + Math.floor(1000 + Math.random() * 9000);
    store.set('name', prof.name);
    ac(); if (A.ctx && A.ctx.state === 'suspended') A.ctx.resume();
    S.chip(2);
    const de = document.documentElement, rq = de.requestFullscreen || de.webkitRequestFullscreen; if (rq && !qs.has('nofs')) try { rq.call(de).catch(() => {}); } catch {}
    $('#cover').classList.add('off');
    connect();
  };
  if (qs.has('auto')) $('#enterB').click();
}
$('#backB').onclick = () => { if (window.parent !== window) { window.parent.postMessage('dopeslot-close', '*'); return; } try { window.close(); } catch {} setTimeout(() => { if (history.length > 1) history.back(); else location.href = '/'; }, 150); };
$('#fsB').onclick = () => { const d = document, de = d.documentElement; if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d); else (de.requestFullscreen || de.webkitRequestFullscreen)?.call(de); };
addEventListener('resize', () => { clearTimeout(window._rz); window._rz = setTimeout(layout, 80); });
layout();
coverInit();
setInterval(markNotes, 2000);
window.__pk = G;
