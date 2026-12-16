// 射龍門 正式版（多人搶底池）。信用盤：在 /play 的 iframe 裡開，用 sessionID 換入場券連牌桌伺服器（WebSocket）。
// 官網 dopeslot.net（沒有 sessionID）：單機版，跟系統玩家玩、用試玩點數，不連伺服器（sl-local.js）。
// 規則、發牌、輸贏都在伺服器；這裡只畫畫面、送「射／不射／咪牌」。第三張在押注那一刻就已經定了，咪牌只是怎麼翻開。
const q = new URLSearchParams(location.search);
const SID = q.get('sessionID') || '', OP = q.get('op_url') || '/api/rgs/mp';
const LOCAL = !SID || q.get('demo') === '1';
const DEMO_TIERS = [10, 50, 100], DEMO_BX = 20, DEMO_START = 10000;
// 牌桌背景（荷官）用官網賭場桌遊同一組，每小時換一位
const CASINO = /dopeslot/.test(location.hostname) || location.port === '8090' ? '../casino/' : 'https://dopeslot.net/casino/';
const SCENES = ['pony', 'yumi', 'red', 'bob', 'bun', 'silver', 'kira', 'yura'].map((n) => `${CASINO}scenes/card_${n}.jpg?v=${n === 'bun' || n === 'silver' ? '1215r' : '1127s'}`); // 12/15 Jay：curl 拿掉、bun/silver 換新圖
const BGM = `${CASINO}assets/bgm_vip.mp3?v=1`;
const AV = Array.from({ length: 16 }, (_, i) => new URL(`./av/a${String(i + 1).padStart(2, '0')}.webp?v=2`, import.meta.url).href);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
const sgn = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], SUITS = ['♣', '♦', '♥', '♠'];
const EMOS = ['👍', '😂', '😭', '😡', '🔥', '🙏', '😱', '💰', '🐉'];
const RES = { win: '射中', out: '射出', post: '撞柱', triple: '三條撞柱' }, resTxt = (c) => (c.act && c.act.side && c.res === 'win' ? '猜中' : c.act && c.act.side && c.res === 'out' ? '猜錯' : RES[c.res] || '');
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

// ── 舞台縮放：直拿手機自動轉 90 度
const FIT = { s: 1, rot: false };
function fit() {
  const w = innerWidth, h = innerHeight, rot = h > w, s = rot ? Math.min(h / 1280, w / 720) : Math.min(w / 1280, h / 720);
  FIT.s = s; FIT.rot = rot;
  document.body.classList.toggle('mob', s < 0.8); // 手機：舞台縮很小，字放大約 1.3 倍（Jay 12/15 嫌字小）
  const t = `translate(-50%,-50%) ${rot ? 'rotate(90deg) ' : ''}scale(${s})`;
  $('stage').style.transform = t; $('stage').style.setProperty('--fit', t);
}
addEventListener('resize', fit); fit();
const toStage = (cx, cy) => { const r = $('stage').getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2); return FIT.rot ? { x: 640 + dy / FIT.s, y: 360 - dx / FIT.s } : { x: 640 + dx / FIT.s, y: 360 + dy / FIT.s }; };

// ── 音效（合成，不用下載）＋背景音樂
let muted = LS.get('sl_mute', false);
const AU = (() => {
  let ctx; const ac = () => ctx || (ctx = new (window.AudioContext || window.webkitAudioContext)());
  const tone = (f, d, type = 'sine', v = 0.06, at = 0) => { if (muted) return; try { const c = ac(), t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(c.destination); o.start(t); o.stop(t + d); } catch {} };
  const noise = (d, f, v = 0.12, at = 0, type = 'bandpass') => { if (muted) return; try { const c = ac(), n = c.createBufferSource(), b = c.createBuffer(1, Math.floor(c.sampleRate * d), c.sampleRate), a = b.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length); n.buffer = b; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = c.createGain(); g.gain.value = v; n.connect(fl).connect(g).connect(c.destination); n.start(c.currentTime + at); } catch {} };
  return {
    unlock() { try { ac().resume(); } catch {} },
    card() { noise(0.09, 3200, 0.16); }, flip() { noise(0.07, 1800, 0.14); }, peel() { noise(0.05, 2600, 0.05); },
    chip() { tone(2100, 0.05, 'triangle', 0.07); tone(3100, 0.04, 'triangle', 0.04, 0.02); },
    chips() { for (let i = 0; i < 5; i++) { tone(1900 + Math.random() * 900, 0.05, 'triangle', 0.05, i * 0.045); } },
    tick() { tone(1200, 0.04, 'square', 0.03); }, turn() { tone(880, 0.12, 'sine', 0.06); tone(1320, 0.16, 'sine', 0.05, 0.1); },
    win() { [660, 880, 1320, 1760].forEach((f, k) => tone(f, 0.28, 'triangle', 0.07, k * 0.08)); },
    lose() { tone(220, 0.3, 'sine', 0.06); tone(165, 0.4, 'sine', 0.05, 0.12); },
    crash() { noise(0.5, 140, 0.5, 0, 'lowpass'); noise(0.25, 900, 0.18); tone(70, 0.5, 'sine', 0.2); },
    pass() { tone(520, 0.08, 'sine', 0.04); },
  };
})();
const bgm = (() => { const el = new Audio(); el.loop = true; el.preload = 'none'; el.volume = 0.6; el.src = BGM; let started = false;
  const sync = () => { if (!started) return; if (muted || document.hidden) el.pause(); else el.play().catch(() => {}); };
  const start = () => { if (started) return; started = true; el.preload = 'auto'; sync(); AU.unlock(); };
  addEventListener('pointerdown', start, { capture: true }); document.addEventListener('visibilitychange', sync); return { sync }; })();
const sndTxt = () => { $('sndB').textContent = muted ? '音效 關' : '音效 開'; };
$('sndB').onclick = () => { muted = !muted; LS.set('sl_mute', muted); sndTxt(); bgm.sync(); }; sndTxt();

// ── 荷官背景
const sceneImg = new Image();
sceneImg.onload = () => { $('scene').style.backgroundImage = `url(${sceneImg.src})`; $('cover').style.backgroundImage = `url(${sceneImg.src})`; };
const loadScene = () => { const s = SCENES[(Math.floor(Date.now() / 3600000) + 2) % SCENES.length]; if (sceneImg.src !== s) sceneImg.src = s; };
loadScene(); setInterval(loadScene, 60000);

// ── 連線
const demoBal = (v) => { if (v != null) localStorage.setItem('slDemoBal', String(Math.round(v * 100) / 100)); const b = Number(localStorage.getItem('slDemoBal')); return b > 0 ? b : DEMO_START; };
let ws = null, S = null, info = null, tier = Number(localStorage.getItem('slTier') || 0), skew = 0, leaving = false, retry = 0, local = null, tableNo = 0, tblTimer = null;
async function ticket() {
  const r = await fetch(OP + '/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: SID }) });
  const d = await r.json().catch(() => ({ message: '連線失敗' }));
  if (!d.ok) throw new Error(d.message || '連線失敗');
  return d;
}
function tierBtns(list, note) {
  $('tiers').innerHTML = list.map(([t, b, low], i) => `<button class="tier${low ? ' low' : ''}" data-i="${i}"${low ? ' disabled' : ''}><span>底注</span><b>${fmt(t)}</b><small>${b}</small></button>`).join('');
  $('pnote').innerHTML = note;
  document.querySelectorAll('.tier').forEach((b) => b.onclick = () => { AU.unlock(); tier = Number(b.dataset.i); localStorage.setItem('slTier', tier); if (LOCAL) connect(); else showTables(); });
}
// 選桌：這個底注的 8 桌，看得到每桌底池、人數、排隊人數（Jay 12/16）。坐滿的桌可以排隊
const QUEUE_RULES = `<h3>排隊上桌</h3><ul><li>前面的人離桌、輪到您，就直接幫您上桌，額度整筆帶上桌。</li><li>上桌後放一份底注進底池，排在這一輪最後面。</li><li>剛上桌前 3 次輪到您，最多只能押底池的 1/4、1/2、3/4，第 4 次起才能押整個底池。</li><li>輪到您沒操作當作不射；連續 5 次沒操作會請您離桌。</li><li>排隊時可以先看這一桌，按「取消排隊」就不排了。</li></ul>`;
async function showTables(msg) {
  clearTimeout(tblTimer);
  $('cover').classList.add('tbls');
  const ante = info.tiers[tier];
  const load = async () => {
    if (!$('cover').classList.contains('tbls') || ws) return;
    let d = null;
    try { d = await (await fetch(info.ws.replace(/^ws/, 'http').replace(/\/$/, '') + '/tables?ticket=' + encodeURIComponent(info.ticket) + '&tier=' + tier)).json(); } catch {}
    if (!$('cover').classList.contains('tbls') || ws) return;
    if (!d || !d.ok) { $('pnote').innerHTML = '<div class="err">桌子清單讀不到，請稍後再試</div>'; tblTimer = setTimeout(load, 4000); return; }
    if (d.mine) { tableNo = d.mine; return connect(); } // 已經坐在某一桌：直接回去
    $('tiers').innerHTML = `<button class="back" id="tBack">‹ 換底注</button>` + d.tables.map((t) => {
      const full = t.humans >= t.max;
      return `<button class="tbl${full ? ' full' : ''}${t.pot >= ante * 20 ? ' hot' : ''}" data-no="${t.no}"><span>第 ${t.no} 桌</span><b>${t.pot > 0 ? fmt(t.pot) : '—'}</b><em>底池</em>
        <small>${t.seats}/${t.max} 人${t.queue ? ` · 排隊 ${t.queue}` : ''}</small><i>${full ? '排隊' : '上桌'}</i></button>`; }).join('');
    $('pnote').innerHTML = `${msg ? `<div class="err">${esc(msg)}</div>` : ''}底注 ${fmt(ante)} · 可用額度 ${fmt(info.balance)} 點，坐下後額度就是籌碼，離桌全部退回。`;
    $('tBack').onclick = () => { clearTimeout(tblTimer); showPick(); };
    document.querySelectorAll('.tbl').forEach((b) => b.onclick = () => {
      const no = Number(b.dataset.no);
      if (!b.classList.contains('full')) { tableNo = no; clearTimeout(tblTimer); return connect(); }
      $('qdlg').innerHTML = `<div class="box">${QUEUE_RULES}<div class="btns"><button class="sec" id="qNo">先不要</button><button id="qYes">排隊第 ${no} 桌</button></div></div>`;
      $('qdlg').classList.add('on');
      $('qNo').onclick = () => $('qdlg').classList.remove('on');
      $('qYes').onclick = () => { $('qdlg').classList.remove('on'); tableNo = no; clearTimeout(tblTimer); connect(); };
    });
    tblTimer = setTimeout(load, 3000);
  };
  $('tiers').innerHTML = ''; $('pnote').innerHTML = '讀取桌子…';
  await load();
}
async function showPick(msg) {
  closeSqueeze(true); resetTable(); clearTimeout(tblTimer); $('cover').classList.remove('tbls'); $('qbar').classList.remove('on'); ws = null;
  $('cover').classList.remove('hidden'); $('act').classList.remove('on');
  const m = msg ? `<div class="err">${esc(msg)}</div>` : '';
  if (LOCAL) {
    if (demoBal() < DEMO_TIERS[0] * 3) demoBal(DEMO_START); // 試玩點數輸光了：補滿
    tierBtns(DEMO_TIERS.map((t) => [t, `帶入 ${fmt(Math.min(t * DEMO_BX, demoBal()))} 點`]), `${m}試玩點數 ${fmt(demoBal())} 點（不是真錢）。`);
    return;
  }
  $('tiers').innerHTML = ''; $('pnote').innerHTML = m || '連線中…';
  try {
    info = await ticket(); info.at = Date.now();
    if (!info.ws) throw new Error('多人遊戲伺服器還沒開通');
    tierBtns(info.tiers.map((t, i) => info.balance < t * 3 ? [t, `額度需 ${fmt(t * 3)} 點以上`, true] : [t, (info.caps || [])[i] ? `每次最多射 ${fmt(info.caps[i])}` : '額度直接上桌']), `${m}可用額度 ${fmt(info.balance)} 點，坐下後額度就是籌碼，離桌全部退回。`);
    if (info.seat) connect(); // 還有座位（斷線、重新整理）：直接回那一桌
    else if (msg && tableNo && info.tiers[tier] && info.balance >= info.tiers[tier] * 3) showTables(msg); // 離桌、取消排隊：回到同一個底注的選桌畫面
  } catch (e) { $('pnote').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}
async function connect() {
  leaving = false; first = true;
  if (LOCAL) {
    const ante = DEMO_TIERS[tier] || DEMO_TIERS[0], buyin = Math.min(ante * DEMO_BX, demoBal());
    if (buyin < ante * 3) return showPick('試玩點數不夠這一桌');
    demoBal(demoBal() - buyin);
    const { createLocalTable } = await import('./sl-local.js?v=7');
    local = createLocalTable(ante, buyin, (m) => { skew = 0; const me = m.seats.find((x) => x.me); if (me) localStorage.setItem('slDemoTable', String(me.chips)); onState(m); }, toast);
    return;
  }
  try { if (!info || Date.now() - (info.at || 0) > 60000) { info = await ticket(); info.at = Date.now(); } } catch (e) { return showPick(e.message); }
  const t = info.ticket; info = { ...info, at: 0 }; // 入場券用一次就換
  ws = new WebSocket(info.ws.replace(/\/$/, '') + '/ws?ticket=' + encodeURIComponent(t) + '&tier=' + tier + (tableNo ? '&table=' + tableNo : ''));
  const me = ws;
  ws.onopen = () => { retry = 0; me.send(JSON.stringify({ t: 'hello' })); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { skew = m.now - Date.now(); onState(m); }
    else if (m.t === 'peel') remotePeel(m.sid, m.v);
    else if (m.t === 'emo') bubble(m.from, m.k);
    else if (m.t === 'note') toast(m.msg);
    else if (m.t === 'err') { toast(m.msg); if (!S) showPick(m.msg); }
    else if (m.t === 'left') { leaving = true; S = null; showPick(m.msg + (m.returned ? `，退回 ${fmt(m.returned)} 點` : '')); }
  };
  ws.onclose = (e) => {
    if (me !== ws || leaving) return;
    if (e.code === 4000 || e.code === 4001) { S = null; return showPick(); }
    if (retry++ < 8) { toast('連線中斷，重新連線中…'); setTimeout(connect, Math.min(4000, 500 * retry)); }
    else showPick('連不上牌桌，請稍後再試');
  };
}
const send = (o) => {
  if (LOCAL) {
    if (!local) return;
    const r = local.send(o) || {};
    if (r.emo) bubble(mySid(), r.emo);
    if (r.left != null) { localStorage.removeItem('slDemoTable'); demoBal(demoBal() + r.left); local = null; S = null; showPick(`您已離桌，帶回 ${fmt(r.left)} 點`); }
    return;
  }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
};

// ── 畫面工具
const POS_ME = [640, 630];
const POS = [[245, 630], [112, 420], [1168, 420], [1035, 630]]; // 一桌最多 5 人（Jay 12/15）：自己左手邊開始順時針；下排兩位讓出自己頭像上方的旁注圈
const POT = [930, 478], SHOE = [985, 300];
const CARD_AT = { L: [468, 418], M: [598, 418], R: [728, 418] };
const mySid = () => { const x = S && S.seats.find((y) => y.me); return x ? x.id : null; };
const seatOf = (id) => S && S.seats.find((x) => x.id === id);
const who = (id) => { const x = seatOf(id); return x ? (x.me ? '您' : x.name) : '玩家'; };
let seatPos = {};
function layoutSeats() {
  seatPos = {};
  const n = S.seats.length, meI = Math.max(0, S.seats.findIndex((x) => x.me));
  for (let k = 0; k < n; k++) { const x = S.seats[(meI + k) % n]; seatPos[x.id] = k === 0 ? POS_ME : POS[(k - 1) % POS.length]; } // 排隊旁觀（沒有「我」）時第一位坐中間，五個位子不重疊
}
const cardInner = (c) => { const s = SUITS[Math.floor(c / 13)] + '︎'; return `<b>${RANKS[c % 13]}</b><i>${s}</i><u>${s}</u>`; };
const isRed = (c) => { const s = Math.floor(c / 13); return s === 1 || s === 2; };
const cardCls = (c) => 'card' + (isRed(c) ? ' red' : '') + (c % 13 >= 10 ? ' fc' : '');
function placeCard(slot, c, o = {}) {
  const [x, y] = CARD_AT[slot];
  let el = $('cards').querySelector(`[data-slot="${slot}"]`);
  if (!el) { el = document.createElement('div'); el.dataset.slot = slot; $('cards').appendChild(el); }
  el.className = (c == null || o.back ? 'card back' : cardCls(c)) + (o.cls ? ' ' + o.cls : '');
  el.innerHTML = c == null ? '' : cardInner(c);
  el.style.left = x + 'px'; el.style.top = y + 'px';
  if (o.fly) { const [sx, sy] = SHOE; el.style.transition = 'none'; el.style.transform = `translate(${sx - x}px,${sy - y}px) rotate(-50deg) scale(.45)`; void el.offsetWidth; el.style.transition = ''; el.style.transform = ''; AU.card(); }
  return el;
}
async function flipCard(el, c, cls = '') {
  el.classList.add('flipping'); AU.flip(); await sleep(260);
  el.className = cardCls(c) + ' flipping' + (cls ? ' ' + cls : ''); el.innerHTML = cardInner(c); await sleep(280); el.classList.remove('flipping');
}
function clearCards() { $('cards').innerHTML = ''; $('slot').classList.remove('on'); $('betTag').classList.remove('on'); }
function resetTable() { clearCards(); $('seats').innerHTML = ''; $('pot').querySelector('.pile').innerHTML = ''; $('pot').querySelector('.amt').innerHTML = ''; $('lapTag').classList.remove('on'); }
const CH = [['#2f67a8', '#d9d5c7'], ['#c0222f', '#fff'], ['#16171c', '#fff'], ['#6a2bb0', '#fff'], ['#d19a1e', '#fff']];
function chipEl(i, size = 28) { const d = document.createElement('div'); const [c, s] = CH[i % CH.length]; d.className = 'chip'; d.style.cssText = `--c:${c};--s:${s};width:${size}px;height:${size}px`; return d; }
function flyChips(from, to, n = 5, delay = 0) {
  for (let i = 0; i < n; i++) setTimeout(() => {
    const d = chipEl(i); d.classList.add('fly'); d.style.left = from[0] - 14 + (Math.random() * 16 - 8) + 'px'; d.style.top = from[1] - 14 + (Math.random() * 10 - 5) + 'px'; $('stage').appendChild(d); void d.offsetWidth;
    d.style.transform = `translate(${to[0] - from[0] + (Math.random() * 20 - 10)}px,${to[1] - from[1] + (Math.random() * 8 - 4)}px)`;
    setTimeout(() => { d.style.opacity = '0'; }, 520); setTimeout(() => d.remove(), 760); if (i === 0) AU.chips();
  }, delay + i * 55);
}
function drawPot(pot, ante) {
  const pile = $('pot').querySelector('.pile'), amt = $('pot').querySelector('.amt');
  if (pot == null) { pile.innerHTML = ''; amt.innerHTML = ''; return; }
  const n = pot <= 0 ? 0 : Math.min(18, Math.max(1, Math.round(Math.log2(pot / Math.max(ante, 0.01) + 1) * 3)));
  if (pile.childElementCount !== n) {
    pile.innerHTML = '';
    for (let i = 0; i < n; i++) { const col = i % 3, row = Math.floor(i / 3), d = chipEl(i * 7 + col, 30); d.style.left = 100 - 15 + (col - 1) * 30 + 'px'; d.style.top = 10 - row * 4 + 'px'; d.style.zIndex = row; pile.appendChild(d); }
  }
  amt.innerHTML = `<small>底池</small>${fmt(pot)}`;
}
// 同一桌不重複頭像：先用名字算出的那張，被桌上別人用了就往下一張找
const avUsed = new Map();
const avatarOf = (name, id) => {
  const live = new Set((S && S.seats || []).map((x) => String(x.id)));
  for (const k of [...avUsed.keys()]) if (!live.has(k)) avUsed.delete(k);
  if (avUsed.has(String(id))) return AV[avUsed.get(String(id))];
  const taken = new Set(avUsed.values()); let i = hash(name) % AV.length;
  for (let t = 0; t < AV.length && taken.has(i); t++) i = (i + 1) % AV.length;
  avUsed.set(String(id), i); return AV[i];
};
function seatHtml(x) {
  return `<div class="net"></div><div class="av"><img alt="" src="${avatarOf(x.name, x.id)}" data-ph="${esc(String(x.me ? '我' : x.name).slice(0, 1))}"></div>
    <div class="plate"><div class="nm"></div><div class="ch"></div></div><div class="act"></div>`;
}
// 頭像載不到：換成名字第一個字
addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.dataset.ph != null) { const d = document.createElement('div'); d.className = 'ph'; d.textContent = t.dataset.ph; d.style.setProperty('--h', hash(t.dataset.ph + t.src) % 360); t.replaceWith(d); } }, true);
function drawSeats() {
  layoutSeats();
  const h = S.hand, box = $('seats'), have = new Set();
  const showing = (S.phase === 'show' || S.phase === 'settling') && S.last && S.last.sl && S.last.round === S.round;
  for (const x of S.seats) {
    have.add(x.id);
    let el = box.querySelector(`.seat[data-id="${CSS.escape(String(x.id))}"]`);
    if (!el) { el = document.createElement('div'); el.className = 'seat gone'; el.dataset.id = x.id; el.innerHTML = seatHtml(x); box.appendChild(el); setTimeout(() => el.classList.remove('gone'), 40); }
    const [px, py] = seatPos[x.id];
    el.style.left = px + 'px'; el.style.top = py - (x.me ? 46 : 41) + 'px';
    const inHand = h && h.order.includes(x.id), turn = h && ((h.cur && h.cur.sid === x.id && ['turn', 'squeeze', 'reveal'].includes(S.phase)) || (h.next && h.next.sid === x.id));
    el.classList.toggle('me', !!x.me); el.classList.toggle('turn', !!turn); el.classList.toggle('out', !!(h && !inHand)); el.classList.toggle('away', !!x.away);
    el.querySelector('.nm').innerHTML = esc(x.me ? '我' : x.name) + (x.away ? '<span class="tag">斷線</span>' : '') + (h && !inHand ? '<span class="tag">下一池</span>' : '') + (x.leaving ? '<span class="tag">離桌</span>' : '');
    el.querySelector('.ch').textContent = fmt(x.chips);
    const net = h ? (inHand ? h.nets[x.id] : null) : showing ? (S.last.nets.find((y) => y.id === x.id) || {}).net : null;
    const ne = el.querySelector('.net'), txt = net ? sgn(net) : '';
    if (ne.textContent !== txt) { ne.textContent = txt; ne.className = 'net' + (net ? ' on ' + (net > 0 ? 'up' : 'down') : ''); }
  }
  for (const el of [...box.querySelectorAll('.seat')]) if (!have.has(el.dataset.id) && !el.classList.contains('gone')) { el.classList.add('gone'); setTimeout(() => el.remove(), 450); }
}
function seatAct(id, txt, ms = 1600) {
  const el = document.querySelector(`.seat[data-id="${CSS.escape(String(id))}"] .act`); if (!el) return;
  el.textContent = txt; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), ms);
}
function banner(big, small = '', cls = '') {
  const b = $('banner'); b.className = cls; b.innerHTML = `<span>${big}</span>${small ? `<small>${small}</small>` : ''}`; void b.offsetWidth; b.classList.add('on');
}
function burst(bad) {
  const b = $('burst'); b.innerHTML = Array.from({ length: 26 }, (_, i) => { const a = (i / 26) * Math.PI * 2 + Math.random() * 0.3, r = 90 + Math.random() * 150; return `<i style="--x:${Math.cos(a) * r}px;--y:${Math.sin(a) * r * 0.7}px;animation-delay:${Math.random() * 0.08}s"></i>`; }).join('');
  b.className = bad ? 'bad' : ''; void b.offsetWidth; b.classList.add('go');
}
let tt = null;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }
function bubble(from, k) {
  const el = document.querySelector(`.seat[data-id="${CSS.escape(String(from))}"]`); if (!el) return;
  const b = document.createElement('div'); b.className = 'bubble'; b.textContent = k; el.appendChild(b); setTimeout(() => b.remove(), 1700);
}

// 動畫排隊：發門柱 → 咪牌 → 開第三張 → 結算，一定照順序播，前一段沒播完下一段不會先跑（Jay 12/15：開牌順序）
let animQ = Promise.resolve(), holdReveal = false;
const queue = (fn) => { animQ = animQ.then(fn).catch((e) => console.error(e)); return animQ; };
// ── 狀態 → 畫面＋動畫
let first = true, seen = { round: -1, turn: '', sq: '', res: '', end: -1, next: '', sres: '' }, lastTick = 0;
function onState(m) {
  const prevPhase = S && S.phase;
  S = m;
  $('cover').classList.add('hidden');
  $('capRule').textContent = m.cap ? `（這一桌每次最多 ${fmt(m.cap)}）` : '';
  const h = S.hand, c = h && h.cur;
  const turnKey = c ? `${S.round}|${h.lap}|${c.sid}|${c.posts.join(',')}` : '';
  if (c && S.phase === 'reveal' && seen.res !== turnKey && !first && c.act && c.act.bet) holdReveal = true; // 先擋住，等第三張在畫面上翻開
  if (!holdReveal) drawSeats(); // 第三張還沒在畫面上翻開前，先不更新籌碼／底池（不然會先看到輸贏）
  $('tinfo').textContent = `底注 ${fmt(S.ante)}${S.no ? ` · 第 ${S.no} 桌` : ''}`;
  const me = S.seats.find((x) => x.me);
  $('bal').innerHTML = `${me ? fmt(me.chips) : '—'}`;
  $('emoB').style.display = me ? '' : 'none'; if (!me) $('emos').classList.remove('on'); // 排隊旁觀時不能丟表情
  $('cover').classList.remove('tbls');
  $('qbar').classList.toggle('on', !me && m.myQueue > 0);
  if (!me && m.myQueue > 0) $('qtxt').textContent = `第 ${m.no} 桌排隊中：您是第 ${m.myQueue} 位，請留意，當輪到您時將直接上桌`;
  // 新的一局：每人放底注進底池
  if (h && S.round !== seen.round) {
    seen.round = S.round; clearCards();
    if (!first) { for (const sid of h.order) if (seatPos[sid]) flyChips(seatPos[sid], POT, 2); }
  }
  $('lapTag').textContent = h ? `第 ${h.lap} 圈` : ''; $('lapTag').classList.toggle('on', !!h);
  if (!holdReveal) drawPot(h ? h.pot : S.carry > 0 ? S.carry : S.phase === 'show' || S.phase === 'settling' ? 0 : null, S.ante);
  if (c && turnKey !== seen.turn) { // 輪到下一個人：發兩張門柱
    seen.turn = turnKey; const inst = first; queue(() => dealPosts(c, inst));
    if (c.sid === mySid() && S.phase === 'turn' && !first) AU.turn();
  }
  if (c && S.phase === 'squeeze' && seen.sq !== turnKey) { seen.sq = turnKey; const inst = first; queue(() => startSqueeze(c, inst)); }
  if (c && S.phase === 'reveal' && seen.res !== turnKey) { seen.res = turnKey; const inst = first; queue(async () => { try { await resolveTurn(c, inst); } finally { if (holdReveal) { holdReveal = false; drawSeats(); const h2 = S.hand; drawPot(h2 ? h2.pot : S.phase === 'show' || S.phase === 'settling' ? 0 : null, S.ante); } } }); }
  // 發門柱前（押旁注的時間）：收掉上一手的牌，亮出下一個要射的人
  const nx = h && h.next, nextKey = nx ? `${S.round}|${h.lap}|${nx.sid}` : '';
  if (nx && seen.next !== nextKey) { seen.next = nextKey; } // 上一手的牌留在桌上給大家看，發下一手時才收
  drawSide(first);
  if (c && S.phase !== 'reveal' && h.side && h.side.res) { const inst = first; queue(() => sideResult(c, inst)); }
  if (!h && (S.phase === 'show' || S.phase === 'settling') && S.last && S.last.sl && S.last.round === S.round && seen.end !== S.round) { seen.end = S.round; const inst = first; queue(() => endHand(inst)); }
  if (!h && prevPhase && ['turn', 'squeeze', 'reveal'].includes(prevPhase)) closeSqueeze(true);
  renderAct(); drawLog(); tick();
  first = false;
}
async function dealPosts(c, instant) {
  clearCards(); closeSqueeze(true);
  $('slot').className = c.kind === 'pair' ? 'pair' : '';
  if (instant) {
    placeCard('L', c.posts[0]); placeCard('R', c.posts[1]); $('slot').classList.add('on');
    if (c.third != null) placeCard('M', c.third, { cls: c.res === 'win' ? 'glow' : c.res ? 'bad' : '' });
    return;
  }
  const l = placeCard('L', c.posts[0], { back: true, fly: true }); await sleep(320);
  const r = placeCard('R', c.posts[1], { back: true, fly: true }); await sleep(700);
  await flipCard(l, c.posts[0]); await sleep(350); await flipCard(r, c.posts[1]);
  await sleep(250); $('slot').classList.add('on');
  if (c.kind === 'adj') seatAct(c.sid, '門柱相鄰 · 自動過');
}

// ── 咪牌：射門的人自己拖著掀第三張；同桌的人看得到他掀到哪裡（伺服器轉送），系統玩家自己很快掀開
const PIPS = { 2: [[38, 20], [38, 86]], 3: [[38, 20], [38, 53], [38, 86]], 4: [[24, 20], [52, 20], [24, 86], [52, 86]] };
PIPS[5] = [...PIPS[4], [38, 53]]; PIPS[6] = [...PIPS[4], [24, 53], [52, 53]]; PIPS[7] = [...PIPS[6], [38, 36.5]]; PIPS[8] = [...PIPS[7], [38, 69.5]];
PIPS[9] = [[24, 20], [52, 20], [24, 42], [52, 42], [24, 64], [52, 64], [24, 86], [52, 86], [38, 53]]; PIPS[10] = [[24, 20], [52, 20], [24, 42], [52, 42], [24, 64], [52, 64], [24, 86], [52, 86], [38, 31], [38, 75]];
const bigFace = (c) => {
  const s = SUITS[Math.floor(c / 13)] + '︎', rk = RANKS[c % 13], ix = `<span class="ix">${rk}<em>${s}</em></span>`, n = (c % 13) + 1;
  let mid; if (n === 1) mid = `<span class="pp ace" style="left:38px;top:53px">${s}</span>`; else if (n <= 10) mid = PIPS[n].map(([x, y]) => `<span class="pp${y > 53 ? ' dn' : ''}" style="left:${x}px;top:${y}px">${s}</span>`).join(''); else mid = `<span class="crt"><strong>${rk}</strong><span>${s}</span></span>`;
  return `${ix}${ix.replace('class="ix"', 'class="ix dn"')}${mid}`;
};
const K = 3.3, CW = 76, CHh = 106, W = CW * K, H = CHh * K, CX = 640 - W / 2, CY = 150;
let SQ = null;
function startSqueeze(c, instant) {
  const mine = c.sid === mySid();
  $('betTag').innerHTML = `${fmt(c.act.bet)}<small>${c.act.side ? (c.act.side === 'hi' ? '猜大' : '猜小') : '射門'}</small>`; $('betTag').classList.add('on');
  if (seatPos[c.sid] && !instant) flyChips(seatPos[c.sid], [640, 514], 3);
  seatAct(c.sid, c.act.side ? (c.act.side === 'hi' ? `猜大 ${fmt(c.act.bet)}` : `猜小 ${fmt(c.act.bet)}`) : `射門 ${fmt(c.act.bet)}`, 2400);
  if (c.third == null) return;
  placeCard('M', c.third, { back: true, fly: !instant });
  openSqueeze(c, mine);
}
function openSqueeze(c, mine) {
  closeSqueeze(true);
  const cls = cardCls(c.third), ov = document.createElement('div'); ov.id = 'sqz'; if (!mine) ov.classList.add('watch');
  const nm = who(c.sid), sideT = c.act.side ? (c.act.side === 'hi' ? '猜大' : '猜小') : '射門';
  ov.innerHTML = `<div class="hd">${mine ? '咪牌' : `${esc(nm)} 咪牌中`}<small>${mine ? '從左下角往右上拖，慢慢掀開；掀過一半就開牌' : `${sideT} ${fmt(c.act.bet)}`}</small></div>
    <div class="side" style="left:250px"><b>${RANKS[c.posts[0] % 13]}</b>門柱</div><div class="side" style="left:830px"><b>${RANKS[c.posts[1] % 13]}</b>門柱</div>
    <div class="cw"><div class="lay bk ${cls} back">${cardInner(c.third)}</div><div class="fl"><div class="lay fc2 sqf ${cls}">${bigFace(c.third)}</div></div></div>
    <div class="tm"><b></b><button type="button">開牌</button></div>`;
  $('stage').appendChild(ov); void ov.offsetWidth; ov.classList.add('on');
  const cw = ov.querySelector('.cw'), bk = ov.querySelector('.bk'), fl = ov.querySelector('.fc2'), RECT = [[0, 0], [W, 0], [W, H], [0, H]];
  cw.style.left = CX + 'px'; cw.style.top = CY + 'px'; cw.style.width = W + 'px'; cw.style.height = H + 'px';
  bk.style.transform = `scale(${K})`;
  const cut = (poly, n, k, keepLess) => { const out = [], f = (p) => (p[0] * n[0] + p[1] * n[1] - k) * (keepLess ? -1 : 1); for (let i = 0; i < poly.length; i++) { const A = poly[i], B = poly[(i + 1) % poly.length], fa = f(A), fb = f(B); if (fa >= 0) out.push(A); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } } return out; };
  const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length]; a += A[0] * B[1] - B[0] * A[1]; } return Math.abs(a) / 2; };
  const cp = (P, mir) => P.length > 2 ? `polygon(${P.map((q2) => `${(mir ? CW - q2[0] / K : q2[0] / K).toFixed(2)}px ${(q2[1] / K).toFixed(2)}px`).join(',')})` : 'polygon(0 0,0 0,0 0)';
  const sq = SQ = { c, mine, ov, done: false, frac: 0, S0: null, sentAt: 0 };
  sq.render = (S0, P) => {
    if (!S0) { bk.style.clipPath = ''; fl.style.clipPath = cp([]); sq.frac = 0; return; }
    const dx = P.x - S0.x, dy = P.y - S0.y, L = Math.hypot(dx, dy); if (L < 2) { bk.style.clipPath = ''; fl.style.clipPath = cp([]); return; }
    const n = [dx / L, dy / L], M = [(S0.x + P.x) / 2, (S0.y + P.y) / 2], k = M[0] * n[0] + M[1] * n[1], R = cut(RECT, n, k, true);
    bk.style.clipPath = cp(cut(RECT, n, k, false)); fl.style.clipPath = cp(R, 1); sq.frac = area(R) / (W * H);
    const a = 1 - 2 * n[0] * n[0], b = -2 * n[0] * n[1], d = 1 - 2 * n[1] * n[1];
    fl.style.transform = `matrix(${a},${b},${b},${d},${2 * k * n[0]},${2 * k * n[1]}) scale(${K}) translateX(${CW}px) scaleX(-1)`;
  };
  fl.style.clipPath = cp([]);
  sq.reveal = async () => { // 整張翻開
    if (sq.done) return; sq.done = true; AU.flip();
    bk.remove(); fl.parentNode.remove();
    const fx = document.createElement('div'); fx.className = `lay fx sqf ${cls}`; fx.innerHTML = bigFace(c.third); fx.style.transform = `scale(${K})`; cw.appendChild(fx); void fx.offsetWidth; fx.classList.add('go');
    ov.querySelector('.tm').style.visibility = 'hidden';
  };
  if (c.peel) sq.render({ x: c.peel[0] * W, y: c.peel[1] * H }, { x: c.peel[2] * W, y: c.peel[3] * H });
  if (mine) {
    const localPt = (e) => { const p = toStage(e.clientX, e.clientY); return { x: p.x - CX, y: p.y - CY }; };
    const sendPeel = (P, force) => { const t = Date.now(); if (!force && t - sq.sentAt < 90) return; sq.sentAt = t; send({ t: 'peel', v: P ? [sq.S0.x / W, sq.S0.y / H, P.x / W, P.y / H].map((v) => Math.max(-0.5, Math.min(1.5, v))) : null }); };
    const flip = () => { if (sq.done) return; sq.reveal(); send({ t: 'flip' }); };
    cw.addEventListener('pointerdown', (e) => { if (sq.done) return; e.preventDefault(); AU.unlock(); cw.setPointerCapture(e.pointerId); const p = localPt(e); sq.S0 = { x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) }; });
    cw.addEventListener('pointermove', (e) => { if (!sq.S0 || sq.done) return; const P = localPt(e); sq.render(sq.S0, P); sendPeel(P); if (Math.random() < 0.15) AU.peel(); });
    const up = (e) => { if (sq.done || !sq.S0) return; if (sq.frac > 0.45) flip(); else { const P = localPt(e); sq.render(null); sq.S0 = null; void P; send({ t: 'peel', v: null }); } };
    cw.addEventListener('pointerup', up); cw.addEventListener('pointercancel', up);
    ov.querySelector('button').onclick = flip;
  }
  sq.timer = setInterval(() => { const left = Math.max(0, Math.ceil(((c.deadline || 0) - (Date.now() + skew)) / 1000)); const b = ov.querySelector('.tm b'); if (b) b.textContent = sq.done ? '' : left; if (mine && left <= 3 && left > 0 && left !== sq.lastLeft) { sq.lastLeft = left; AU.tick(); } }, 200);
  // 別人（含系統玩家）在掀：沒有收到掀牌位置的話，畫面自己慢慢掀一角，看起來在咪
  if (!mine) {
    const t0 = Date.now(), dur = Math.max(1200, Math.min(7000, (c.deadline || 0) - (Date.now() + skew) - 300));
    // 咪牌從左下角掀（Jay 12/15）：先掀小角偷看、停一下，再往右上慢慢掀開
    const corner = { x: 0, y: H }, keys = [[0, 0, 0], [0.35, 0.16, 0.12], [0.55, 0.16, 0.12], [1, 0.4, 0.3]];
    const at = (f) => { let i = 1; while (i < keys.length - 1 && f > keys[i][0]) i++; const A = keys[i - 1], B = keys[i], u = Math.min(1, Math.max(0, (f - A[0]) / (B[0] - A[0] || 1))), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; return [A[1] + (B[1] - A[1]) * e, A[2] + (B[2] - A[2]) * e]; };
    sq.auto = setInterval(() => { if (sq.done || sq.remote) return; const f = Math.min(1, (Date.now() - t0) / dur), [ex, ey] = at(f); sq.render(corner, { x: corner.x + W * ex, y: corner.y - H * ey }); }, 40);
  }
}
function remotePeel(sid, v) {
  if (!SQ || SQ.mine || SQ.done || !SQ.c || SQ.c.sid !== sid) return;
  SQ.remote = true;
  if (!v) SQ.render(null); else SQ.render({ x: v[0] * W, y: v[1] * H }, { x: v[2] * W, y: v[3] * H });
}
function closeSqueeze(now) {
  const sq = SQ; if (!sq) return; SQ = null;
  clearInterval(sq.timer); clearInterval(sq.auto);
  if (now) { sq.ov.remove(); return; }
  sq.ov.classList.remove('on'); setTimeout(() => sq.ov.remove(), 320);
}
async function resolveTurn(c, instant) {
  const a = c.act || {};
  if (!a.bet) { // 不射、相鄰、籌碼不夠
    if (!instant) { AU.pass(); seatAct(c.sid, a.auto === 'adj' ? '門柱相鄰 · 自動過' : a.auto === 'poor' ? '籌碼不夠 · 過' : a.timeout ? '不射（時間到）' : '不射'); }
    $('cards').querySelectorAll('.card').forEach((e) => e.classList.add('dim'));
    // 沒人射也照樣翻第三張（旁注用三張牌結算）
    if (c.third != null) { if (instant) placeCard('M', c.third, { cls: 'ghost' }); else { await sleep(700); const m = placeCard('M', c.third, { back: true, fly: true, cls: 'ghost' }); await sleep(450); await flipCard(m, c.third, 'ghost'); } }
    sideResult(c, instant);
    return;
  }
  const good = c.res === 'win', cls = good ? 'glow' : 'bad';
  if (instant) { placeCard('M', c.third, { cls }); return; }
  if (SQ && SQ.c === c || (SQ && SQ.c && SQ.c.sid === c.sid)) { SQ.reveal(); await sleep(900); closeSqueeze(); }
  const m = $('cards').querySelector('[data-slot="M"]');
  if (m && m.classList.contains('back')) await flipCard(m, c.third, cls); else placeCard('M', c.third, { cls });
  $('betTag').classList.remove('on');
  const from = seatPos[c.sid] || POS_ME, d = c.delta || 0, mine = c.sid === mySid();
  const nm = mine ? '您' : who(c.sid);
  if (good) {
    banner(c.act.side ? '猜中！' : '射中！', `${esc(nm)} ${sgn(d)}`); burst(false); AU.win(); flyChips(POT, from, 7, 200);
    if (S.hand && S.hand.pot <= 0) setTimeout(() => banner('底池清空！', '馬上重新開池', ''), 1500);
  } else if (c.res === 'post' || c.res === 'triple') {
    banner(c.res === 'triple' ? '三條撞柱！' : '撞柱！', `${esc(nm)} ${sgn(d)}（${c.res === 'triple' ? '3' : '2'} 倍進池）`, 'bad'); burst(true); AU.crash();
    const st = $('stage'); st.classList.remove('shake'); void st.offsetWidth; st.classList.add('shake'); flyChips(from, POT, 8, 150);
  } else {
    banner(c.act.side ? '猜錯' : '射出', `${esc(nm)} ${sgn(d)}`, 'dull'); AU.lose(); flyChips(from, POT, 4, 150);
  }
  const p = $('pot'); p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit');
  sideResult(c, instant, 1500);
}
function endHand(instant) {
  const L = S.last;
  if (instant) return;
  const mine = L.nets.find((x) => x.id === mySid());
  if (L.refund > 0) { banner(`繞完 ${L.laps} 圈`, `底池 ${fmt(L.refund)} 平均退回`, 'dull'); for (const x of L.nets) if (seatPos[x.id]) flyChips(POT, seatPos[x.id], 2); }
  if (mine) setTimeout(() => { seatAct(mine.id, `這池 ${sgn(mine.net)}`, 3600); if (mine.net > 0) AU.win(); }, L.refund > 0 ? 1600 : 200);
}

// ── 左上狀態列＋倒數
function tick() {
  if (!S) return;
  const s = S, h = s.hand, c = h && h.cur, now = Date.now() + skew;
  const total = s.phase === 'turn' ? 15000 : s.phase === 'squeeze' ? 8000 : s.phase === 'bet' ? 5000 : s.phase === 'side' ? 4000 : 0;
  const leftMs = Math.max(0, (s.phaseEnd || 0) - now), left = Math.ceil(leftMs / 1000);
  const clock = $('clock');
  if (total && ['turn', 'bet', 'squeeze', 'side'].includes(s.phase)) { clock.className = ''; clock.textContent = left; clock.style.setProperty('--p', Math.min(1, leftMs / total) * 360 + 'deg'); }
  else if (h) { clock.className = 'lap'; clock.innerHTML = `第${h.lap}<br>圈`; clock.style.setProperty('--p', 360 + 'deg'); }
  else { clock.className = ''; clock.textContent = ''; clock.style.setProperty('--p', '0deg'); }
  // 輪到的人頭像外圈倒數
  document.querySelectorAll('.seat .av').forEach((e) => e.style.removeProperty('--p'));
  const nsid = s.phase === 'side' && h && h.next ? h.next.sid : null;
  if (nsid) { const e = document.querySelector(`.seat[data-id="${CSS.escape(String(nsid))}"] .av`); if (e) e.style.setProperty('--p', '360deg'); }
  if (c && (s.phase === 'turn' || s.phase === 'squeeze')) { const e = document.querySelector(`.seat[data-id="${CSS.escape(String(c.sid))}"] .av`); if (e) e.style.setProperty('--p', Math.min(1, leftMs / (s.phase === 'turn' ? 15000 : 8000)) * 360 + 'deg'); }
  if (c && s.phase === 'turn' && c.sid === mySid() && left <= 5 && left > 0 && left !== lastTick) { lastTick = left; AU.tick(); }
  let t = '', sub = '';
  if (s.phase === 'wait') { t = '等待其他玩家…'; sub = '有人坐下就開始'; }
  else if (s.phase === 'bet') { t = `下一池 ${left} 秒後開始`; sub = `每人放底注 ${fmt(s.ante)} 進底池`; }
  else if (s.phase === 'side' && h && h.next) { const me = h.next.sid === mySid(); t = me ? `${left} 秒後輪到您` : `${left} 秒後發牌給 ${esc(who(h.next.sid))}`; sub = '發牌前可以押旁注'; }
  else if (s.phase === 'turn' && c) {
    const me = c.sid === mySid();
    t = me ? '輪到您' : `輪到 ${esc(who(c.sid))}`;
    sub = c.kind === 'pair' ? '門柱同點：猜大或猜小' : `門柱 ${RANKS[c.posts[0] % 13]}、${RANKS[c.posts[1] % 13]}：射不射？`;
  } else if (s.phase === 'squeeze' && c) { t = c.sid === mySid() ? '咪牌' : `${esc(who(c.sid))} 咪牌中`; sub = `押 ${fmt(c.act.bet)}`; }
  else if (s.phase === 'reveal' && c && holdReveal) { t = `${esc(who(c.sid))} 開牌中`; sub = `押 ${fmt(c.act.bet)}`; }
  else if (s.phase === 'reveal' && c) {
    const a = c.act || {};
    if (a.auto === 'adj') t = `${esc(who(c.sid))}：門柱相鄰`; else if (a.auto === 'poor') t = `${esc(who(c.sid))}：籌碼不夠`; else if (a.pass) t = `${esc(who(c.sid))} 不射`;
    else if (c.res) { t = `${esc(who(c.sid))} ${resTxt(c)}`; sub = `<span class="${c.delta >= 0 ? 'up' : 'down'}">${sgn(c.delta)}</span>`; }
  } else if (s.phase === 'settling') t = '結算中…';
  else if (s.phase === 'show' && s.last && s.last.sl) {
    const mine = s.last.nets.find((x) => x.id === mySid());
    t = s.last.carry > 0 ? `沒人能再射，底池 ${fmt(s.last.carry)} 留到下一池` : '底池射光，這一池結束';
    if (mine) sub = `您這池 <span class="${mine.net >= 0 ? 'up' : 'down'}">${sgn(mine.net)}</span>`;
  }
  $('msg').innerHTML = `${t}${sub ? `<small>${sub}</small>` : ''}`;
}
setInterval(tick, 200);

// ── 輪到自己：押注面板
let amt = 0, actKey = '';
function renderAct() {
  const h = S && S.hand, my = h && h.my, c = h && h.cur, box = $('act');
  if (!my || S.phase !== 'turn') { box.classList.remove('on'); actKey = ''; return; }
  const key = `${S.round}-${h.lap}-${c.sid}-${c.posts.join(',')}`;
  if (key === actKey) return; // 同一手不重畫（保留拉桿位置）
  actKey = key;
  const step = Math.max(0.01, Math.round(S.ante * 10) / 100);
  amt = my.min;
  const q4 = [['底注', my.min], ['¼ 池', h.pot / 4], ['½ 池', h.pot / 2], [my.max >= h.pot ? '全池' : '最大', my.max]].map(([l, v]) => [l, Math.round(Math.min(my.max, Math.max(my.min, v)) * 100) / 100]);
  const sides = c.kind === 'pair' ? (c.sides || []) : null;
  box.innerHTML = `
    <div class="row hd"><span>${c.kind === 'pair' ? '門柱同點，猜第三張比門柱大或小' : `第三張落在 <b>${RANKS[c.posts[0] % 13]}</b> 和 <b>${RANKS[c.posts[1] % 13]}</b> 中間就射中`}</span><span>押 ${fmt(my.min)}～${fmt(my.max)}</span></div>${my.late ? `<div class="row late">新上桌：此次最多押 ${({ 0.25: '1/4', 0.5: '1/2', 0.75: '3/4' })[my.late] || ''} 底池（第 4 輪將不限）</div>` : ''}
    <div class="row">${q4.map(([l, v]) => `<button class="q" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="row">${my.max > my.min ? `<input id="rng" type="range" min="${my.min}" max="${my.max}" step="${step}" value="${amt}">` : '<span style="flex:1"></span>'}<span class="amt" id="amtv"></span></div>
    <div class="sub"><span id="win"></span><span id="risk"></span></div>
    <div class="row"><button class="big sec" id="bpass">不射</button>
      ${sides ? sides.map((x) => `<button class="big" data-side="${x}">${x === 'hi' ? '猜大 ▲' : '猜小 ▼'}</button>`).join('') : '<button class="big" id="bshoot">射門</button>'}</div>`;
  box.classList.add('on');
  const upd = () => {
    $('amtv').textContent = fmt(amt);
    $('risk').innerHTML = `${c.kind === 'pair' ? '三條' : '撞柱'}要付 <b>${fmt(amt * my.mult)}</b>`;
    $('win').innerHTML = `射中拿回 <b>+${fmt(Math.floor(amt * (100 - my.rake)) / 100)}</b>（已扣 ${my.rake}%）`;
    box.querySelectorAll('.q').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === amt));
    if ($('rng')) $('rng').value = amt;
  };
  box.querySelectorAll('.q').forEach((b) => b.onclick = () => { amt = Number(b.dataset.v); AU.chip(); upd(); });
  if ($('rng')) $('rng').oninput = (e) => { amt = Math.round(Number(e.target.value) * 100) / 100; upd(); };
  const go = (o) => { send(o); box.querySelectorAll('button,input').forEach((b) => (b.disabled = true)); setTimeout(() => box.classList.remove('on'), 150); };
  $('bpass').onclick = () => go({ t: 'pass' });
  if ($('bshoot')) $('bshoot').onclick = () => go({ t: 'shoot', amt });
  box.querySelectorAll('[data-side]').forEach((b) => b.onclick = () => go({ t: 'shoot', amt, side: b.dataset.side }));
  upd();
}

// ── 旁注：押下一手（發門柱前鎖住），平台坐莊
const SIDE_ODDS = { pair: '1賠11', hand: '最高 1賠40', big: '15～26 · 1賠1', small: '2～13 · 1賠1' };
const HAND_NM = { sf: '同花順', t3: '三條', st: '順子', fl: '同花' };
// 旁注圈放在自己頭像上方的桌面上（Jay 12/15：像 21 點一樣），點一下加一份底注，右邊 ✕ 全部收回
const SIDE_X = [-226, -110, 110, 226], SIDE_Y = [568, 566, 566, 568]; // 放在門柱牌下方、我的頭像兩側，不壓到牌
let sideKey = '', sideFlash = {};
function drawSide() {
  const h = S && S.hand, sd = h && h.side, box = $('side');
  const myTurn = h && h.cur && h.cur.sid === mySid() && ['turn', 'squeeze'].includes(S.phase);
  box.classList.toggle('on', !!sd && !myTurn);
  box.classList.toggle('call', !!sd && S.phase === 'side');
  if (!sd) { box.innerHTML = ''; sideKey = ''; return; }
  const key = JSON.stringify([sd.next, sd.cur, h.sideUnit, sideFlash]);
  if (key === sideKey) return; sideKey = key;
  const nextTot = sd.next ? Object.values(sd.next).reduce((a, b) => a + b, 0) : 0;
  box.innerHTML = (h.sides || []).map((x, k) => { const v = (sd.next && sd.next[x.id]) || 0, cur = (sd.cur && sd.cur[x.id]) || 0, n = Math.min(5, Math.ceil(v / h.sideUnit));
    return `<button type="button" class="sb${v ? ' on' : ''}${sideFlash[x.id] ? ' ' + sideFlash[x.id] : ''}" data-k="${x.id}" style="left:${640 + SIDE_X[k]}px;top:${SIDE_Y[k]}px">
      <span class="n">${x.name}</span><span class="o">${SIDE_ODDS[x.id] || ''}</span>
      ${v ? `<span class="stk">${Array.from({ length: n }, (_, q) => `<i style="--i:${q}"></i>`).join('')}<b>${fmt(v)}</b></span>` : ''}${cur ? `<span class="c">這手 ${fmt(cur)}</span>` : ''}</button>`; }).join('')
    + (nextTot ? `<button type="button" class="sbx" style="left:${640 + 304}px;top:566px" aria-label="收回旁注">✕</button>` : '');
  box.querySelectorAll('.sb').forEach((b) => b.onclick = () => { AU.unlock(); AU.chip(); send({ t: 'side', k: b.dataset.k, n: 1 }); });
  const x = box.querySelector('.sbx'); if (x) x.onclick = () => send({ t: 'side', n: 'clear' });
}
// 旁注結果（門柱翻開先結算門柱對子、柱和；第三張翻開再結算牌型）：跳出輸贏金額
let sideSeenN = 0, sideSeenKey = '';
function sideResult(c, instant, delay = 0) {
  const h = S.hand, r = h && h.side && h.side.res;
  const key = c && c.posts ? `${S.round}|${h.lap}|${c.sid}|${c.posts.join(',')}` : '';
  if (key !== sideSeenKey) { sideSeenKey = key; sideSeenN = 0; }
  if (!r || r.items.length <= sideSeenN) return;
  const items = r.items.slice(sideSeenN); sideSeenN = r.items.length;
  if (instant) return;
  setTimeout(() => {
    const win = items.filter((x) => x.pay > 0), net = Math.round(items.reduce((t, x) => t + x.pay - x.amt, 0) * 100) / 100;
    const nm = (x) => x.id === 'hand' ? (x.tag ? `牌型・${HAND_NM[x.tag]}` : '牌型') : (h.sides.find((y) => y.id === x.id) || {}).name;
    const el = document.createElement('div'); el.className = `sidePop ${net >= 0 ? 'up' : 'down'}`;
    el.innerHTML = `<small>旁注 ${items.map((x) => `${esc(nm(x))}${x.pay > 0 ? ' ✓' : ' ✕'}`).join('、')}</small>${net > 0 ? '+' : ''}${fmt(net)}`;
    $('stage').appendChild(el); setTimeout(() => el.remove(), 3400);
    for (const x of items) sideFlash[x.id] = x.pay > 0 ? 'win' : 'lose';
    drawSide(); setTimeout(() => { sideFlash = {}; drawSide(); }, 2600);
    if (win.length) { AU.win(); for (const x of win) { const k = (h.sides || []).findIndex((y) => y.id === x.id); if (k >= 0) flyChips([640, 330], [640 + SIDE_X[k], SIDE_Y[k]], 4); } }
  }, delay);
}

// ── 紀錄（這一局每一手）、規則
const mini = (c) => `<span class="mini${isRed(c) ? ' red' : ''}">${RANKS[c % 13]}<i>${SUITS[Math.floor(c / 13)]}</i></span>`;
function drawLog() {
  const h = S && S.hand, L = S && S.last;
  let html = '';
  if (h && h.log && h.log.length) {
    html += `<h4>這一池（底池 ${fmt(h.pot)}）</h4>` + h.log.slice().reverse().map((x) => x.join ? `<div class="log"><span class="who">${esc(who(x.sid))}</span><span class="r">中途上桌，放入底注</span></div>` : `<div class="log"><span class="who">${esc(who(x.sid))}</span>${mini(x.posts[0])}${x.third != null ? mini(x.third) : ''}${mini(x.posts[1])}
      <span class="r ${x.d > 0 ? 'up' : x.d < 0 ? 'down' : ''}">${x.auto === 'adj' ? '相鄰' : x.auto ? '過' : x.pass ? '不射' : `${resTxt({ act: { side: x.side }, res: x.res })} ${sgn(x.d)}`}</span></div>`).join('');
  }
  if (L && L.sl) html += `<h4>上一池結果</h4>` + L.nets.map((x) => `<div class="log"><span class="who">${esc(who(x.id))}</span><span class="r ${x.net > 0 ? 'up' : x.net < 0 ? 'down' : ''}">${sgn(x.net)}</span></div>`).join('') + (L.refund > 0 ? `<p>繞完 ${L.laps} 圈，剩下的 ${fmt(L.refund)} 平均退回。</p>` : '');
  $('logBody').innerHTML = html || '<p style="color:var(--mute)">這一池還沒有人射門。</p>';
}
const SIDE_HELP = [['門柱對子', '兩張門柱同點', '1 賠 11'], ['牌型', '兩張門柱加第三張：同花順 40／三條 30／順子 5／同花 4（只賠最大的；Q-K-A、A-2-3 算順子）', '最高 1 賠 40'],
  ['柱和大', '兩張門柱點數加起來 15～26（A＝1、J＝11、Q＝12、K＝13）', '1 賠 1'], ['柱和小', '兩張門柱點數加起來 2～13；剛好 14 大小都輸', '1 賠 1']]
  .map(([a, b, c]) => `<tr><th>${a}</th><td>${b}</td><td>${c}</td></tr>`).join('');
const ex = (a, b, c3, t) => `<div class="ex">${a}${c3}${b}<div class="t">${t}</div></div>`;
const mc = (r, s = 0) => mini(s * 13 + r - 1), qm = (t) => `<span class="mini q">${t}</span>`;
$('rulesBody').innerHTML = `
  <h4>怎麼玩</h4><p>開池時每人放一份底注進底池，照座位輪流。輪到您時發兩張門柱，您可以不射，或押「底注～整個底池」之間的金額。A 最小、K 最大。押了之後第三張由您自己咪牌（拖著慢慢掀開）。</p>
  ${ex(mc(4), mc(10, 3), qm('?'), '門柱 <b>4</b> 和 <b>10</b>：第三張是 5～9 就<b>射中</b>，從底池拿走您押的錢（贏的錢抽 5%）。')}
  ${ex(mc(4), mc(10, 3), mc(10, 2), '第三張跟門柱同點＝<b>撞柱</b>，押注的 <b>2 倍</b>放進底池。')}
  ${ex(mc(4), mc(10, 3), mc(12, 1), '其他點數＝<b>射出</b>，押注放進底池。')}
  ${ex(mc(6), mc(7, 3), '', '門柱相鄰（例如 6、7）：中間沒有牌，自動過。')}
  ${ex(mc(8), mc(8, 3), qm('▲▼'), '門柱同點：改<b>猜大或猜小</b>，猜中從底池拿走押注；第三張又是 8（<b>三條</b>）押注 <b>3 倍</b>進底池。一對 A 只能猜大、一對 K 只能猜小。')}
  <h4>底池打完才重開</h4><p>不限圈數，一直輪流射到底池被射光為止，大家再重放底注重開一個底池。如果桌上已經沒有人射得起（額度不夠、斷線或離桌），底池留在這一桌，等有人坐下繼續搶。底池打很久時，每 10 圈會先記一次注單。</p>
  <h4>選桌、中途上桌</h4><p>每種底注有 8 桌，選桌畫面看得到每桌目前的底池和人數。底池打到一半也可以直接上桌：先放一份底注進底池，排在這一輪最後面。剛上桌前 3 次輪到您，最多只能押底池的 1/4、1/2、3/4，第 4 次起才能押整個底池；底池射光重開後就沒有這個限制。</p>
  <h4>排隊</h4><p>一桌最多 5 人，坐滿可以排隊，前面有人離桌就照順序直接幫您上桌。排隊時可以先看這一桌。</p>
  <h4>離桌</h4><p>隨時可以按「離桌」，這一手翻完就離開，桌上籌碼全部退回額度；已經放進底池的錢留在底池，由還在桌上的人繼續搶。</p>
  <h4>押注上限</h4><p>最多押整個底池<span id="capRule"></span>，也不能超過自己籌碼的一半（同點時三分之一），撞柱一定付得出來。</p>
  <h4>旁注（平台坐莊）</h4><p>打底池的過程中隨時可以押旁注，押的是<b>下一手</b>：每一手發門柱前有 4 秒，發牌那一刻鎖住。每點一下加一份底注，每種每手最多 10 份。不管射門的人射不射，第三張都會翻開：</p>
  <table class="sb">${SIDE_HELP}</table><p>門柱一翻開就先結算門柱對子、柱和大小；第三張翻開再結算牌型。</p><p>這一池結束時還沒用到的旁注原數退回。</p>
  <h4>其他</h4><p>輪到您 15 秒沒決定當作不射，連續 5 次沒操作會請您離桌；咪牌 8 秒沒開自動翻開。桌上座位可能由系統玩家補位，系統玩家照一般打法玩，看不到任何玩家看不到的牌，也不影響發牌。</p>`;

// ── 按鈕
$('stage').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) e.target.closest('.panel').classList.remove('on'); if (!e.target.closest('#emos,#emoB')) $('emos').classList.remove('on'); });
$('rulesB').onclick = () => { $('logs').classList.remove('on'); $('rules').classList.toggle('on'); };
$('cRules').onclick = () => $('rules').classList.toggle('on');
$('logB').onclick = () => { drawLog(); $('rules').classList.remove('on'); $('logs').classList.toggle('on'); };
$('emos').innerHTML = EMOS.map((x) => `<button data-e="${x}">${x}</button>`).join('');
$('emoB').onclick = () => $('emos').classList.toggle('on');
$('emos').onclick = (e) => { const b = e.target.closest('button'); if (b) { send({ t: 'emo', k: b.dataset.e }); $('emos').classList.remove('on'); } };
$('qcancel').onclick = () => send({ t: 'leave' });
$('leaveB').onclick = () => { if (LOCAL || (ws && ws.readyState === 1)) send({ t: 'leave' }); else showPick(); };
$('cBack').onclick = () => { if (window.parent !== window) window.parent.postMessage('dopeslot-close', '*'); else if (LOCAL) location.href = '../lobby.html'; else history.back(); };
if (!LOCAL) $('cBack').style.display = 'none';
setInterval(() => send({ t: 'ping' }), 10000);
if (LOCAL && Number(localStorage.getItem('slDemoTable')) > 0) { demoBal(demoBal() + Number(localStorage.getItem('slDemoTable'))); localStorage.removeItem('slDemoTable'); } // 上次沒按離桌就關掉：桌上的試玩點數帶回
window.__sl = { get S() { return S; }, send };
showPick();
