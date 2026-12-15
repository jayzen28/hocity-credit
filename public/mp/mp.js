// 多人遊戲頁（在信用盤 /play 的 iframe 裡開）：用 sessionID 換入場券，連牌桌伺服器的 WebSocket。
const q = new URLSearchParams(location.search);
const SID = q.get('sessionID') || '', OP = q.get('op_url') || '/api/rgs/mp';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'], SUITS = ['♣', '♦', '♥', '♠'];
const EMOS = ['👍', '😂', '😭', '😡', '🔥', '🙏'];
let ws = null, S = null, info = null, tier = Number(localStorage.getItem('mpTier') || 0), skew = 0, leaving = false, retry = 0, tick = null;

async function ticket() {
  const r = await fetch(OP + '/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: SID }) });
  const d = await r.json().catch(() => ({ message: '連線失敗' }));
  if (!d.ok) throw new Error(d.message || '連線失敗');
  return d;
}

async function showPick(msg) {
  $('table').classList.add('hidden'); $('pick').classList.remove('hidden');
  $('pmsg').textContent = msg || '';
  try {
    info = await ticket();
    if (!info.ws) throw new Error('多人遊戲伺服器還沒開通');
    $('tiers').innerHTML = info.tiers.map((t, i) => `<button class="tier" data-i="${i}"><span>底注 <b>${fmt(t)}</b></span><small>帶入 ${fmt(t * info.buyin_x)} 點</small></button>`).join('')
      + `<div class="rule">可用額度 ${fmt(info.balance)} 點</div>`;
    document.querySelectorAll('.tier').forEach((b) => b.onclick = () => { tier = Number(b.dataset.i); localStorage.setItem('mpTier', tier); connect(); });
    if (info.seat) connect(); // 還有座位（斷線、重新整理）：直接回那一桌
  } catch (e) { $('tiers').innerHTML = ''; $('pmsg').textContent = e.message; }
}

async function connect() {
  leaving = false;
  try { if (!info || Date.now() - (info.at || 0) > 60000) { info = await ticket(); info.at = Date.now(); } } catch (e) { return showPick(e.message); }
  const t = info.ticket; info = { ...info, at: 0 }; // 入場券用一次就換
  ws = new WebSocket(info.ws.replace(/\/$/, '') + '/ws?ticket=' + encodeURIComponent(t) + '&tier=' + tier);
  const me = ws;
  ws.onopen = () => { retry = 0; me.send(JSON.stringify({ t: 'hello' })); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { skew = m.now - Date.now(); S = m; render(); }
    else if (m.t === 'emo') bubble(m.from, m.k);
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

function cardHtml(c, win) {
  if (c == null) return '<div class="card back"></div>';
  const r = RANKS[c % 13], s = SUITS[Math.floor(c / 13)], red = s === '♥' || s === '♦';
  return `<div class="card${red ? ' red' : ''}${win ? ' win' : ''}"><span class="r">${r}</span><span class="s">${s}</span></div>`;
}

// 座位排在橢圓上，自己固定在正下方
function render() {
  $('pick').classList.add('hidden'); $('table').classList.remove('hidden');
  const s = S, n = s.seats.length, meI = Math.max(0, s.seats.findIndex((x) => x.me));
  $('tinfo').textContent = `${'連線比大小'}・底注 ${fmt(s.ante)}・第 ${s.round} 局`;
  const showing = (s.phase === 'show' || s.phase === 'settling') && s.last && s.last.round === s.round;
  const hand = (id) => showing ? s.last.hands.find((h) => h.id === id) : null;
  const total = Math.max(n, 2);
  $('seats').innerHTML = s.seats.map((x, i) => {
    const k = (i - meI + total) % total, ang = Math.PI / 2 + (2 * Math.PI * k) / total;
    const left = 50 + 38 * Math.cos(ang), top = 50 + 36 * Math.sin(ang);
    const h = hand(x.id);
    return `<div class="seat${x.me ? ' me' : ''}${x.away ? ' away' : ''}" data-id="${esc(x.id)}" style="left:${left}%;top:${top}%">
      <div class="av">${esc(x.name.slice(0, 1))}</div>
      <div class="nm">${esc(x.me ? '我' : x.name)}${x.ai ? '<span class="tag">電腦</span>' : ''}${x.away ? '<span class="tag">斷線</span>' : ''}</div>
      <div class="ch">${fmt(x.chips)}</div>
      ${h ? cardHtml(h.card, h.win) : s.phase === 'bet' ? '' : ''}
      <div class="net ${h ? (h.net >= 0 ? 'up' : 'down') : ''}">${h ? (h.net >= 0 ? '+' : '') + fmt(h.net) : ''}</div>
    </div>`;
  }).join('');
  $('pot').textContent = showing ? `底池 ${fmt(s.last.pot)}` : '';
  clearInterval(tick); tick = setInterval(phaseText, 250); phaseText();
}
function phaseText() {
  if (!S) return;
  const left = Math.max(0, Math.ceil((S.phaseEnd - (Date.now() + skew)) / 1000));
  const t = S.phase === 'bet' ? `下一局 ${left} 秒後開始` : S.phase === 'settling' ? '結算中…' : S.phase === 'show' ? (S.last && S.last.hands.find((h) => h.win) ? winnerText() : '') : S.phase === 'wait' ? (S.waitAt ? `等待其他玩家…（${Math.max(0, Math.ceil((S.waitAt - (Date.now() + skew)) / 1000))} 秒後電腦補位）` : '等待其他玩家…') : '';
  $('phase').textContent = t;
}
function winnerText() {
  const w = S.last.hands.find((h) => h.win), seat = S.seats.find((x) => x.id === w.id);
  return seat ? (seat.me ? '你贏了！' : `${seat.name} 贏了`) : '';
}
function bubble(from, k) {
  const el = document.querySelector(`.seat[data-id="${CSS.escape(String(from))}"]`); if (!el) return;
  const b = document.createElement('div'); b.className = 'bubble'; b.textContent = k; el.appendChild(b); setTimeout(() => b.remove(), 1700);
}
let tt = null;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(tt); tt = setTimeout(() => t.classList.add('hidden'), 2600); }

$('emos').innerHTML = EMOS.map((e) => `<button data-e="${e}">${e}</button>`).join('');
$('emos').onclick = (e) => { const b = e.target.closest('button'); if (b && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'emo', k: b.dataset.e })); };
$('leave').onclick = () => { if (ws && ws.readyState === 1) { ws.send(JSON.stringify({ t: 'leave' })); toast('離桌中…（這一局結算完就離開）'); } else showPick(); };
setInterval(() => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping' })); }, 25000);
showPick();
