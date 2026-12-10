// 豪彩城 信用版 前端（單頁）
const $app = document.getElementById('app');
const $modal = document.getElementById('modal');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

const S = { me: null, tab: 'down', parent: null, q: '' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('zh-TW');
const dt = (ts) => ts ? new Date(ts * 1000).toLocaleString('zh-TW', { hour12: false }) : '—';
const money = (pts, unit) => unit ? ` ≈ ${fmt(Math.round(pts * unit))} 元` : '';

async function api(path, body) {
  const r = await fetch('/api' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({ ok: false, message: '連線失敗' }));
  if (!d.ok) {
    if (r.status === 401 && path !== '/login') { S.me = null; renderLogin(); }
    throw new Error(d.message || '發生錯誤');
  }
  return d;
}

function toast(msg, err) {
  $toast.textContent = msg;
  $toast.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.add('hidden'), 2600);
}
const openModal = (html) => { $sheet.innerHTML = '<button class="btn ghost sm close" data-close>關閉</button>' + html; $modal.classList.remove('hidden'); };
const closeModal = () => $modal.classList.add('hidden');
$modal.addEventListener('click', (e) => { if (e.target === $modal || e.target.dataset.close !== undefined) closeModal(); });

function formData(form) {
  const o = {};
  for (const el of form.elements) if (el.name) o[el.name] = el.value;
  return o;
}
async function submitting(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
}

// ---------- 登入 ----------
function renderLogin() {
  $app.innerHTML = `<div class="login">
    <div class="logo">豪彩城</div><div class="center muted" style="padding:0 0 18px">信用版 DEMO</div>
    <form id="f" class="card">
      <label>帳號</label><input name="username" autocomplete="username" required>
      <label>密碼</label><input name="password" type="password" autocomplete="current-password" required>
      <button class="btn block">登入</button>
    </form></div>`;
  const f = document.getElementById('f');
  f.onsubmit = (e) => { e.preventDefault(); submitting(f.querySelector('button'), async () => { await api('/login', formData(f)); await boot(); }); };
}

function renderChangePw(forced) {
  const html = `<h2>修改密碼</h2>${forced ? '<p class="muted">第一次登入，請先改密碼。</p>' : ''}
    <form id="pw">
      <label>舊密碼</label><input name="old_password" type="password" required>
      <label>新密碼</label><input name="new_password" type="password" required>
      <div class="hint">至少 8 碼，要有英文和數字</div>
      <button class="btn block">確認修改</button>
    </form>`;
  if (forced) $app.innerHTML = `<div class="login"><div class="card">${html}</div></div>`;
  else openModal(html);
  const f = document.getElementById('pw');
  f.onsubmit = (e) => { e.preventDefault(); submitting(f.querySelector('button'), async () => { await api('/me/password', formData(f)); toast('密碼已修改'); closeModal(); await boot(); }); };
}

// ---------- 主畫面 ----------
async function boot() {
  try { S.me = await api('/me'); } catch { return renderLogin(); }
  if (S.me.must_change_pw) return renderChangePw(true);
  render();
}

function tabsFor(a) {
  const t = [];
  if (a.can_have_children) t.push(['down', '下線'], ['new', '開帳號']);
  if (a.can_bet) t.push(['game', '遊戲']);
  t.push(['log', '紀錄'], ['acc', '我的']);
  return t;
}

function render() {
  const m = S.me, a = m.account;
  const tabs = tabsFor(a);
  if (!tabs.find((x) => x[0] === S.tab)) S.tab = tabs[0][0];
  $app.innerHTML = `
    <div class="top"><div class="in">
      <div class="brand">豪彩城<small>信用版 DEMO</small></div><div class="sp"></div>
      <div class="who"><b>${esc(a.username)}</b> · ${esc(a.level_name)}<br><span class="muted">可用 <span class="num">${fmt(a.balance)}</span> 點</span></div>
    </div></div>
    <div class="wrap" id="view"></div>
    <nav class="tabs">${tabs.map(([k, n]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${n}</button>`).join('')}</nav>`;
  $app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { S.tab = b.dataset.tab; if (S.tab === 'down') S.parent = null; render(); });
  ({ down: viewDown, new: viewNew, game: viewGame, log: viewLog, acc: viewAcc })[S.tab]();
}

function summaryCard() {
  const m = S.me, a = m.account;
  return `<div class="card stats">
    <div class="stat"><div class="k">手上額度</div><div class="v num">${fmt(a.balance)}</div><div class="hint">${money(a.balance, m.unit_value)}</div></div>
    ${a.can_have_children ? `<div class="stat"><div class="k">已分給${esc(m.child_level_name)}</div><div class="v num">${fmt(m.children_balance)}</div><div class="hint">${fmt(m.children)} 個帳號</div></div>` : ''}
    ${a.has_share ? `<div class="stat"><div class="k">占成</div><div class="v num">${a.share_pct}%</div></div>` : ''}
    ${m.unit_value ? `<div class="stat"><div class="k">幣值</div><div class="v num">1 點 = ${m.unit_value} 元</div></div>` : ''}
  </div>
  ${m.eff_status !== 'active' ? `<div class="card" style="border-color:var(--warn)">帳號目前「${m.eff_status === 'nobet' ? '停押' : m.eff_status}」，不能下注或開新帳號。</div>` : ''}`;
}

// ---------- 下線 ----------
async function viewDown() {
  const v = document.getElementById('view');
  v.innerHTML = summaryCard() + '<div class="center muted">載入中…</div>';
  let d;
  try {
    const qs = new URLSearchParams();
    if (S.parent) qs.set('parent', S.parent);
    if (S.q) qs.set('q', S.q);
    d = await api('/downline?' + qs);
  } catch (e) { v.innerHTML = summaryCard() + `<div class="center">${esc(e.message)}</div>`; return; }
  const crumbs = d.crumbs.map((c, i) => (i ? '<span class="sep">›</span>' : '') + `<a data-go="${c.id}">${esc(c.username)}</a>`).join('');
  v.innerHTML = summaryCard() + `
    <div class="crumbs">${crumbs}</div>
    <form id="sf" class="row"><input name="q" placeholder="搜尋線下帳號或暱稱" value="${esc(S.q)}"><button class="btn ghost" style="flex:0 0 auto">搜尋</button></form>
    <div class="card">${d.items.length ? d.items.map(itemHtml).join('') : '<div class="center muted">還沒有下線</div>'}</div>`;
  v.querySelectorAll('[data-go]').forEach((x) => x.onclick = () => { S.parent = Number(x.dataset.go) === S.me.account.id ? null : Number(x.dataset.go); S.q = ''; viewDown(); });
  v.querySelectorAll('[data-open]').forEach((x) => x.onclick = () => openAccount(Number(x.dataset.open)));
  const sf = document.getElementById('sf');
  sf.onsubmit = (e) => { e.preventDefault(); S.q = sf.q.value.trim(); viewDown(); };
}

function itemHtml(it) {
  return `<div class="item">
    <div class="main">
      <div class="name">${esc(it.username)}${it.nickname ? ` <span class="muted">(${esc(it.nickname)})</span>` : ''}<span class="badge">${esc(it.level_name)}</span><span class="badge ${it.status}">${esc(it.status_name)}</span></div>
      <div class="sub num">額度 ${fmt(it.balance)}${it.can_have_children ? ` · 線下額度 ${fmt(it.team_balance)} · 下線 ${it.children}` : ''}${it.has_share ? ` · 占成 ${it.share_pct}%` : ''}</div>
    </div>
    <div class="acts">
      ${it.children ? `<button class="btn ghost sm" data-go="${it.id}">下線 ›</button>` : ''}
      <button class="btn sm" data-open="${it.id}">管理</button>
    </div></div>`;
}

async function openAccount(id) {
  let d;
  try { d = await api('/account/' + id); } catch (e) { return toast(e.message, true); }
  const a = d.account, cats = S.me.game_cats, caps = d.caps;
  const statusBtns = Object.entries({ active: '正常', nobet: '停押', frozen: '凍結', disabled: '停用' })
    .map(([k, n]) => `<button class="btn ${k === 'active' ? '' : k === 'nobet' ? 'ghost' : 'red'} sm" data-st="${k}" ${a.status === k ? 'disabled' : ''}>${n}</button>`).join(' ');
  openModal(`
    <h2>${esc(a.username)} <span class="badge">${esc(a.level_name)}</span><span class="badge ${a.status}">${esc(a.status_name)}</span></h2>
    <div class="muted" style="font-size:13px">暱稱 ${esc(a.nickname) || '—'} · 開戶 ${dt(a.created_at)} · 最後登入 ${dt(a.last_login_at)}</div>
    <div class="card stats">
      <div class="stat"><div class="k">手上額度</div><div class="v num">${fmt(a.balance)}</div><div class="hint">${money(a.balance, d.unit_value)}</div></div>
      ${a.has_share ? `<div class="stat"><div class="k">占成</div><div class="v num">${a.share_pct}%</div></div>` : ''}
      ${d.unit_value ? `<div class="stat"><div class="k">幣值</div><div class="v num">1 點 = ${d.unit_value} 元</div></div>` : ''}
    </div>
    ${d.direct ? `
    <h3>給／收回額度</h3>
    <form id="cf"><div class="row"><input name="amount" inputmode="numeric" placeholder="點數"><input name="memo" placeholder="備註（例：12/10 回帳 5 萬）"></div>
      <div class="row" style="margin-top:8px"><button class="btn" data-dir="1">給額度</button><button class="btn ghost" data-dir="-1">收回額度</button></div>
      <div class="hint">你目前可分配 ${fmt(S.me.account.balance)} 點；最多可收回 ${fmt(a.balance)} 點（對方手上還沒分出去、還沒用掉的）</div></form>
    <h3>設定</h3>
    <form id="sf2">
      <div class="row"><div><label>暱稱</label><input name="nickname" value="${esc(a.nickname)}"></div>
      ${a.has_share ? `<div><label>占成 %（最高 ${caps.share}）</label><input name="share_pct" inputmode="decimal" value="${a.share_pct}"></div>` : ''}</div>
      ${a.level === 1 ? `<label>幣值（1 點 = 多少元）</label><input name="unit_value" inputmode="decimal" value="${d.unit_value ?? ''}">` : ''}
      <label>退水 %（每類最高不能超過你自己的）</label>
      <div class="grid3">${cats.map((c) => `<div><label>${c.name}（≤${caps.rates[c.id]}）</label><input name="r_${c.id}" inputmode="decimal" value="${d.rates[c.id]}"></div>`).join('')}</div>
      <label>備註</label><input name="note" value="${esc(a.note)}">
      <button class="btn block">儲存設定</button>
    </form>
    <h3>重設密碼</h3>
    <form id="rp" class="row"><input name="password" type="text" placeholder="新密碼（對方登入後要再改）"><button class="btn ghost" style="flex:0 0 auto">重設</button></form>
    ` : `<div class="card muted">額度、占成、退水只有直屬上線能改。你可以改這個帳號的狀態。</div>
      <h3>退水</h3><div class="muted" style="font-size:13px">${cats.map((c) => `${c.name} ${d.rates[c.id]}%`).join(' · ')}</div>`}
    <h3>狀態</h3><div>${statusBtns}</div>
    <div class="hint">停押：能登入不能下注。凍結：不能登入。停用：關閉帳號（要先收回額度）。上線的狀態會套用到整條線。</div>
    <h3>額度紀錄</h3><div id="clog" class="muted">載入中…</div>`);

  $sheet.querySelectorAll('[data-st]').forEach((b) => b.onclick = () => submitting(b, async () => {
    await api(`/account/${id}/status`, { status: b.dataset.st }); toast('狀態已更新'); await refreshMe(); openAccount(id);
  }));
  const cf = document.getElementById('cf');
  if (cf) cf.querySelectorAll('[data-dir]').forEach((b) => b.onclick = (e) => {
    e.preventDefault();
    const amt = Math.round(Number(cf.amount.value));
    if (!amt || amt < 0) return toast('請輸入正整數點數', true);
    submitting(b, async () => {
      await api(`/account/${id}/credit`, { amount: amt * Number(b.dataset.dir), memo: cf.memo.value });
      toast(b.dataset.dir === '1' ? '已給額度' : '已收回額度'); await refreshMe(); openAccount(id);
    });
  });
  const sf2 = document.getElementById('sf2');
  if (sf2) sf2.onsubmit = (e) => {
    e.preventDefault();
    const o = formData(sf2), body = { nickname: o.nickname, note: o.note, rates: {} };
    if (o.share_pct !== undefined) body.share_pct = o.share_pct;
    if (o.unit_value !== undefined) body.unit_value = o.unit_value;
    for (const c of cats) body.rates[c.id] = o['r_' + c.id];
    submitting(sf2.querySelector('button'), async () => { await api(`/account/${id}/settings`, body); toast('設定已儲存'); openAccount(id); });
  };
  const rp = document.getElementById('rp');
  if (rp) rp.onsubmit = (e) => { e.preventDefault(); submitting(rp.querySelector('button'), async () => { await api(`/account/${id}/password`, { password: rp.password.value }); toast('密碼已重設'); rp.reset(); }); };
  loadCreditLog(id, document.getElementById('clog'));
}

async function refreshMe() { S.me = await api('/me'); const w = document.querySelector('.who'); if (w) render(); }

const LOG_TYPE = { system: '系統加額度', give: '給下線', receive: '上線給', take: '收回下線', return: '被上線收回', bet: '下注', win: '派彩', refund: '退款', adjust: '調帳' };
async function loadCreditLog(id, el) {
  try {
    const d = await api('/credit-log' + (id ? '?account=' + id : ''));
    el.innerHTML = d.items.length ? `<table class="t"><tr><th>時間</th><th>類型</th><th>點數</th><th>餘額</th><th>對象／備註</th></tr>${d.items.map((r) => `
      <tr><td>${dt(r.created_at)}</td><td>${LOG_TYPE[r.type] || r.type}</td><td class="num ${r.amount >= 0 ? 'pos' : 'neg'}">${r.amount >= 0 ? '+' : ''}${fmt(r.amount)}</td>
      <td class="num">${fmt(r.balance_after)}</td><td>${esc(r.counterpart_name || '')}${r.memo ? ' · ' + esc(r.memo) : ''}</td></tr>`).join('')}</table>` : '還沒有紀錄';
  } catch (e) { el.textContent = e.message; }
}

// ---------- 開帳號 ----------
function viewNew() {
  const m = S.me, a = m.account, cats = m.game_cats;
  const lv = a.level + 1, childHasShare = lv <= 3;
  const myRates = m.rates || Object.fromEntries(cats.map((c) => [c.id, 100]));
  const myShare = a.level === 0 ? 100 : a.share_pct;
  document.getElementById('view').innerHTML = `
    <h2>開新${esc(m.child_level_name)}</h2>
    <form id="nf" class="card">
      <div class="row"><div><label>帳號</label><input name="username" required placeholder="4～20 碼英數"></div><div><label>暱稱</label><input name="nickname"></div></div>
      <label>初始密碼</label><input name="password" type="text" required placeholder="至少 8 碼，英文＋數字"><div class="hint">對方第一次登入要自己改密碼</div>
      <label>給額度（點）</label><input name="credit" inputmode="numeric" value="0"><div class="hint">你目前可分配 ${fmt(a.balance)} 點</div>
      ${lv === 1 ? `<label>幣值（1 點 = 多少元）</label><input name="unit_value" inputmode="decimal" placeholder="例：1" required>` : ''}
      ${childHasShare ? `<label>占成 %（最高 ${myShare}）</label><input name="share_pct" inputmode="decimal" value="0"><div class="hint">填的是「累計占成」：你實拿 = 你的 ${myShare}% − 這裡填的</div>` : ''}
      <label>退水 %（每類不能超過你自己的）</label>
      <div class="grid3">${cats.map((c) => `<div><label>${c.name}（≤${myRates[c.id]}）</label><input name="r_${c.id}" inputmode="decimal" value="0"></div>`).join('')}</div>
      <label>備註</label><input name="note">
      <button class="btn block">建立帳號</button>
    </form>`;
  const f = document.getElementById('nf');
  f.onsubmit = (e) => {
    e.preventDefault();
    const o = formData(f), body = { username: o.username, nickname: o.nickname, password: o.password, credit: Math.round(Number(o.credit || 0)), note: o.note, rates: {} };
    if (o.share_pct !== undefined) body.share_pct = o.share_pct;
    if (o.unit_value !== undefined) body.unit_value = o.unit_value;
    for (const c of cats) body.rates[c.id] = o['r_' + c.id];
    submitting(f.querySelector('button'), async () => {
      await api('/account', body); toast('帳號已建立'); await refreshMe(); S.tab = 'down'; S.parent = null; render();
    });
  };
}

// ---------- 遊戲（第 2 步接上） ----------
function viewGame() {
  document.getElementById('view').innerHTML = summaryCard() + `<div class="card center muted">遊戲大廳下一步接上：DopeSlot 自家遊戲全部會放在這裡，下注直接扣手上額度。</div>`;
}

// ---------- 紀錄 ----------
const OP_NAME = { create_account: '開帳號', give_credit: '給額度', take_credit: '收回額度', update_settings: '改設定', set_status: '改狀態', reset_password: '重設密碼', change_password: '改自己密碼' };
async function viewLog() {
  const v = document.getElementById('view');
  v.innerHTML = `<h2>我的額度紀錄</h2><div class="card" id="cl">載入中…</div><h2>操作日誌</h2><div class="card" id="ol">載入中…</div>`;
  loadCreditLog(null, document.getElementById('cl'));
  try {
    const d = await api('/op-log');
    document.getElementById('ol').innerHTML = d.items.length ? `<table class="t"><tr><th>時間</th><th>誰</th><th>做了什麼</th><th>對象</th></tr>${d.items.map((r) => `
      <tr><td>${dt(r.created_at)}</td><td>${esc(r.operator_name)}</td><td>${OP_NAME[r.action] || esc(r.action)}<div class="hint">${esc(r.detail)}</div></td><td>${esc(r.target_name || '')}</td></tr>`).join('')}</table>` : '還沒有紀錄';
  } catch (e) { document.getElementById('ol').textContent = e.message; }
}

// ---------- 我的 ----------
function viewAcc() {
  const m = S.me, a = m.account, cats = m.game_cats;
  document.getElementById('view').innerHTML = summaryCard() + `
    <div class="card">
      <div>帳號 <b>${esc(a.username)}</b> · ${esc(a.level_name)}</div>
      ${m.rates ? `<div class="muted" style="margin-top:6px;font-size:13px">我的退水：${cats.map((c) => `${c.name} ${m.rates[c.id]}%`).join(' · ')}</div>` : ''}
      <div class="row" style="margin-top:14px"><button class="btn ghost" id="cp">修改密碼</button><button class="btn red" id="lo">登出</button></div>
    </div>`;
  document.getElementById('cp').onclick = () => renderChangePw(false);
  document.getElementById('lo').onclick = async () => { await api('/logout', {}); S.me = null; renderLogin(); };
}

boot();
