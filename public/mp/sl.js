// 射龍門（多人底池）遊戲頁：在信用盤 /play 的 iframe 裡開。用 sessionID 換入場券，連牌桌伺服器的 WebSocket。
// 規則、發牌、輸贏都在伺服器；這裡只畫畫面、送「射／不射」。
const q = new URLSearchParams(location.search);
const SID = q.get('sessionID') || '', OP = q.get('op_url') || '/api/rgs/mp';
// 沒有 sessionID（官網 dopeslot.net 試玩）：單機版，跟系統玩家玩，用試玩點數，不連伺服器
const LOCAL = !SID || q.get('demo') === '1';
const DEMO_TIERS = [10, 50, 100], DEMO_BX = 20, DEMO_START = 10000;
let local = null;
const demoBal = (v) => { if (v != null) localStorage.setItem('slDemoBal', String(Math.round(v * 100) / 100)); const b = Number(localStorage.getItem('slDemoBal')); return b > 0 ? b : DEMO_START; };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], SUITS = ['♣', '♦', '♥', '♠'];
const EMOS = ['👍', '😂', '😭', '😡', '🔥', '🙏'];
const RES = { win: '射中', out: '射出', post: '撞柱', triple: '三條撞柱' };
let ws = null, S = null, info = null, tier = Number(localStorage.getItem('slTier') || 0), skew = 0, leaving = false, retry = 0, tick = null;
let amt = 0, actKey = '';

async function ticket() {
  const r = await fetch(OP + '/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: SID }) });
  const d = await r.json().catch(() => ({ message: '連線失敗' }));
  if (!d.ok) throw new Error(d.message || '連線失敗');
  return d;
}

async function showPick(msg) {
  $('table').classList.add('hidden'); $('pick').classList.remove('hidden');
  $('pmsg').textContent = msg || '';
  if (LOCAL) {
    if (demoBal() < DEMO_TIERS[0] * 3) demoBal(DEMO_START); // 試玩點數輸光了：補滿
    $('tiers').innerHTML = DEMO_TIERS.map((t, i) => `<button class="tier" data-i="${i}"><span>底注 <b>${fmt(t)}</b></span><small>帶入 ${fmt(Math.min(t * DEMO_BX, demoBal()))} 點</small></button>`).join('')
      + `<div class="rule">試玩點數 ${fmt(demoBal())} 點（不是真錢）</div>`;
    document.querySelectorAll('.tier').forEach((b) => b.onclick = () => { tier = Number(b.dataset.i); localStorage.setItem('slTier', tier); connect(); });
    return;
  }
  try {
    info = await ticket();
    if (!info.ws) throw new Error('多人遊戲伺服器還沒開通');
    $('tiers').innerHTML = info.tiers.map((t, i) => `<button class="tier" data-i="${i}"><span>底注 <b>${fmt(t)}</b></span><small>帶入 ${fmt(t * info.buyin_x)} 點</small></button>`).join('')
      + `<div class="rule">可用額度 ${fmt(info.balance)} 點</div>`;
    document.querySelectorAll('.tier').forEach((b) => b.onclick = () => { tier = Number(b.dataset.i); localStorage.setItem('slTier', tier); connect(); });
    if (info.seat) connect(); // 還有座位（斷線、重新整理）：直接回那一桌
  } catch (e) { $('tiers').innerHTML = ''; $('pmsg').textContent = e.message; }
}

async function connect() {
  leaving = false;
  if (LOCAL) {
    const ante = DEMO_TIERS[tier] || DEMO_TIERS[0], buyin = Math.min(ante * DEMO_BX, demoBal());
    if (buyin < ante * 3) return showPick('試玩點數不夠這一桌');
    demoBal(demoBal() - buyin);
    const { createLocalTable } = await import('./sl-local.js?v=2');
    local = createLocalTable(ante, buyin, (m) => { skew = 0; S = m; const me = m.seats.find((x) => x.me); if (me) localStorage.setItem('slDemoTable', String(me.chips)); render(); }, toast);
    return;
  }
  try { if (!info || Date.now() - (info.at || 0) > 60000) { info = await ticket(); info.at = Date.now(); } } catch (e) { return showPick(e.message); }
  const t = info.ticket; info = { ...info, at: 0 }; // 入場券用一次就換
  ws = new WebSocket(info.ws.replace(/\/$/, '') + '/ws?ticket=' + encodeURIComponent(t) + '&tier=' + tier);
  const me = ws;
  ws.onopen = () => { retry = 0; me.send(JSON.stringify({ t: 'hello' })); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { skew = m.now - Date.now(); S = m; render(); }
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
    if (r.emo) bubble('me', r.emo);
    if (r.left != null) { localStorage.removeItem('slDemoTable'); demoBal(demoBal() + r.left); local = null; S = null; showPick(`你已離桌，帶回 ${fmt(r.left)} 點`); }
    return;
  }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
};

function cardHtml(c, cls = '') {
  if (c == null) return '<div class="card back"></div>';
  const r = RANKS[c % 13], s = SUITS[Math.floor(c / 13)], red = s === '♥' || s === '♦';
  return `<div class="card${red ? ' red' : ''} ${cls}"><span class="r">${r}</span><span class="s">${s}</span></div>`;
}
const seatOf = (id) => S && S.seats.find((x) => x.id === id);
const who = (id) => { const x = seatOf(id); return x ? (x.me ? '你' : x.name) : '玩家'; };
const sideTxt = (s) => (s === 'hi' ? '猜大' : '猜小');

function render() {
  $('pick').classList.add('hidden'); $('table').classList.remove('hidden');
  const s = S, h = s.hand, n = s.seats.length, meI = Math.max(0, s.seats.findIndex((x) => x.me));
  $('tinfo').textContent = `射龍門・底注 ${fmt(s.ante)}・第 ${s.round} 局`;
  const total = Math.max(n, 2);
  const showing = (s.phase === 'show' || s.phase === 'settling') && s.last && s.last.sl && s.last.round === s.round;
  const lastNet = (id) => (showing ? (s.last.nets.find((x) => x.id === id) || {}).net : null);
  $('seats').innerHTML = s.seats.map((x, i) => {
    const k = (i - meI + total) % total, ang = Math.PI / 2 + (2 * Math.PI * k) / total;
    const left = 50 + 40 * Math.cos(ang), top = 50 + 38 * Math.sin(ang);
    const inHand = h && h.order.includes(x.id), turn = h && h.cur && h.cur.sid === x.id && (s.phase === 'turn' || s.phase === 'reveal');
    const net = h ? (inHand ? h.nets[x.id] : null) : lastNet(x.id);
    return `<div class="seat${x.me ? ' me' : ''}${x.away ? ' away' : ''}${turn ? ' turn' : ''}${h && !inHand ? ' out' : ''}" data-id="${esc(x.id)}" style="left:${left}%;top:${top}%">
      <div class="av">${esc(x.name.slice(0, 1))}</div>
      <div class="nm">${esc(x.me ? '我' : x.name)}${x.away ? '<span class="tag">斷線</span>' : ''}${h && !inHand ? '<span class="tag">下局</span>' : ''}${x.leaving ? '<span class="tag">離桌</span>' : ''}</div>
      <div class="ch">${fmt(x.chips)}</div>
      <div class="net ${net > 0 ? 'up' : net < 0 ? 'down' : ''}">${net ? (net > 0 ? '+' : '') + fmt(net) : ''}</div>
    </div>`;
  }).join('');
  // 中間：圈數、底池、門柱
  $('lap').textContent = h ? `第 ${Math.min(h.lap, h.maxLaps)} / ${h.maxLaps} 圈` : '';
  $('pot').innerHTML = h ? `<small>底池</small>${fmt(h.pot)}` : '';
  const c = h && h.cur;
  if (c && (s.phase === 'turn' || s.phase === 'reveal')) {
    const good = c.res === 'win', bad = c.res === 'post' || c.res === 'triple' || c.res === 'out';
    const mid = c.third != null ? cardHtml(c.third, 'mid ' + (good ? 'hit' : bad ? 'bad' : '')) : `<div class="slot">${c.kind === 'pair' ? '?' : '🐉'}</div>`;
    $('posts').innerHTML = cardHtml(c.posts[0]) + mid + cardHtml(c.posts[1]);
  } else $('posts').innerHTML = '';
  renderAct();
  clearInterval(tick); tick = setInterval(phaseText, 250); phaseText();
}

function phaseText() {
  if (!S) return;
  const s = S, h = s.hand, c = h && h.cur, now = Date.now() + skew;
  const left = Math.max(0, Math.ceil((s.phaseEnd - now) / 1000));
  let t = '';
  if (s.phase === 'wait') t = '等待其他玩家…';
  else if (s.phase === 'bet') t = `下一局 ${left} 秒後開始，每人放底注 <b>${fmt(s.ante)}</b>`;
  else if (s.phase === 'turn' && c) {
    const me = seatOf(c.sid) && seatOf(c.sid).me;
    const what = c.kind === 'pair' ? '門柱同點，猜大或小' : '射不射？';
    t = me ? `輪到你：${what}（${left} 秒）` : `輪到 ${esc(who(c.sid))}：${what}（${left}）`;
  } else if (s.phase === 'reveal' && c) {
    const a = c.act || {};
    if (a.auto === 'adj') t = `${esc(who(c.sid))}：門柱相鄰，自動過`;
    else if (a.auto === 'poor') t = `${esc(who(c.sid))}：籌碼不夠押，自動過`;
    else if (a.pass) t = `${esc(who(c.sid))} 不射${a.timeout ? '（時間到）' : ''}`;
    else if (c.res) {
      const d = c.delta;
      t = `${esc(who(c.sid))} ${a.side ? sideTxt(a.side) + ' ' : ''}押 <b>${fmt(a.bet)}</b>：${RES[c.res]} <span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${fmt(d)}</span>`;
      if (c.res === 'win' && h.pot <= 0) t += '<br>底池射光了！';
    }
  } else if (s.phase === 'settling') t = '結算中…';
  else if (s.phase === 'show' && s.last && s.last.sl) {
    const mine = s.last.nets.find((x) => seatOf(x.id) && seatOf(x.id).me);
    t = s.last.refund > 0 ? `繞完 ${s.last.laps} 圈，剩下的底池 ${fmt(s.last.refund)} 平均退回` : '底池射光，這一局結束';
    if (mine) t += `<br>你這局 <span class="${mine.net >= 0 ? 'up' : 'down'}">${mine.net >= 0 ? '+' : ''}${fmt(mine.net)}</span>`;
  }
  $('phase').innerHTML = t;
}

// 輪到自己時的押注面板
function renderAct() {
  const h = S.hand, my = h && h.my, c = h && h.cur;
  const box = $('act');
  if (!my || S.phase !== 'turn') { box.classList.add('hidden'); box.innerHTML = ''; actKey = ''; return; }
  const key = `${S.round}-${h.lap}-${c.sid}-${c.posts.join(',')}`;
  if (key === actKey) return; // 同一手不要重畫（保留拉桿位置）
  actKey = key;
  const step = Math.max(0.01, Math.round(S.ante * 10) / 100);
  amt = my.min;
  const q4 = [['底注', my.min], ['¼ 池', h.pot / 4], ['½ 池', h.pot / 2], [my.max >= h.pot ? '全池' : '最大', my.max]]
    .map(([l, v]) => [l, Math.round(Math.min(my.max, Math.max(my.min, v)) * 100) / 100]);
  const sides = c.kind === 'pair' ? (c.sides || []) : null;
  box.innerHTML = `
    <div class="hd"><span>押注 ${fmt(my.min)}～${fmt(my.max)}</span><span id="risk"></span></div>
    <div class="quick">${q4.map(([l, v]) => `<button data-v="${v}">${l}</button>`).join('')}</div>
    ${my.max > my.min ? `<input id="rng" type="range" min="${my.min}" max="${my.max}" step="${step}" value="${amt}">` : ''}
    <div class="amt"><span id="amtv">${fmt(amt)}</span><small id="win"></small></div>
    <div class="go${sides && sides.length === 2 ? ' three' : ''}">
      <button class="btn pass" id="bpass">不射</button>
      ${sides ? sides.map((x) => `<button class="btn shoot" data-side="${x}">${x === 'hi' ? '猜大 ⬆' : '猜小 ⬇'}</button>`).join('') : '<button class="btn shoot" id="bshoot">射門 🐉</button>'}
    </div>`;
  box.classList.remove('hidden');
  const upd = () => {
    $('amtv').textContent = fmt(amt);
    $('risk').innerHTML = `撞柱要付 <b>${fmt(amt * my.mult)}</b>`;
    $('win').textContent = `射中拿回 +${fmt(Math.floor(amt * 95) / 100)}（已扣 5%）`;
    box.querySelectorAll('.quick button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === amt));
    if ($('rng')) $('rng').value = amt;
  };
  box.querySelectorAll('.quick button').forEach((b) => b.onclick = () => { amt = Number(b.dataset.v); upd(); });
  if ($('rng')) $('rng').oninput = (e) => { amt = Math.round(Number(e.target.value) * 100) / 100; upd(); };
  $('bpass').onclick = () => { send({ t: 'pass' }); lock(); };
  if ($('bshoot')) $('bshoot').onclick = () => { send({ t: 'shoot', amt }); lock(); };
  box.querySelectorAll('[data-side]').forEach((b) => b.onclick = () => { send({ t: 'shoot', amt, side: b.dataset.side }); lock(); });
  upd();
}
function lock() { $('act').querySelectorAll('button,input').forEach((b) => (b.disabled = true)); }

function bubble(from, k) {
  const el = document.querySelector(`.seat[data-id="${CSS.escape(String(from))}"]`); if (!el) return;
  const b = document.createElement('div'); b.className = 'bubble'; b.textContent = k; el.appendChild(b); setTimeout(() => b.remove(), 1700);
}
let tt = null;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(tt); tt = setTimeout(() => t.classList.add('hidden'), 2600); }

$('emos').innerHTML = EMOS.map((e) => `<button data-e="${e}">${e}</button>`).join('');
$('emos').onclick = (e) => { const b = e.target.closest('button'); if (b) send({ t: 'emo', k: b.dataset.e }); };
$('leave').onclick = () => { if (LOCAL || (ws && ws.readyState === 1)) send({ t: 'leave' }); else showPick(); };
$('rules').onclick = () => { const r = $('rulebox'); r.innerHTML = `<div class="in"><h3>射龍門規則</h3>${document.querySelector('#pick .rule').innerHTML}<button class="btn" id="rclose">知道了</button></div>`; r.classList.remove('hidden'); $('rclose').onclick = () => r.classList.add('hidden'); };
setInterval(() => send({ t: 'ping' }), 10000);
if (LOCAL && Number(localStorage.getItem('slDemoTable')) > 0) { demoBal(demoBal() + Number(localStorage.getItem('slDemoTable'))); localStorage.removeItem('slDemoTable'); } // 上次沒按離桌就關掉：桌上的試玩點數帶回
showPick();
