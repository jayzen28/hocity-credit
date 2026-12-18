// 豪彩城 信用版 前端（單頁，手機＋電腦版）
import { summary, detailHtml, DETAIL_CSS } from '/betdetail.js?v=12';
import * as LB from '/lobby.js?v=2';
document.head.insertAdjacentHTML('beforeend', `<style>${DETAIL_CSS}</style>`);
const $app = document.getElementById('app');
const $modal = document.getElementById('modal');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

const S = { me: null, tab: 'down', parent: null, q: '', newParent: null, preview: null, rep: { mode: null, from: '', to: '', parent: null, account: null, user: '', no: '', page: 1 } };
const isDesk = () => window.matchMedia('(min-width: 960px)').matches;

// 深色／淺色（白底黑字），記在這台裝置上
const THEME_KEY = 'hcc_theme';
function applyTheme(t) { document.documentElement.dataset.theme = t; document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#ffffff' : '#0b0708'); }
applyTheme(localStorage.getItem(THEME_KEY) || 'dark');
const themeBtn = () => `<button class="theme-btn" data-theme-toggle>${document.documentElement.dataset.theme === 'light' ? '深色版' : '白底版'}</button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-theme-toggle]');
  if (!b) return;
  const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  localStorage.setItem(THEME_KEY, t); applyTheme(t);
  document.querySelectorAll('[data-theme-toggle]').forEach((x) => { x.textContent = t === 'light' ? '深色版' : '白底版'; });
});

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
const dt = (ts) => ts ? new Date(ts * 1000).toLocaleString('zh-TW', { hour12: false }) : '—';
const money = (pts, line) => line && line.unit_value ? `≈ ${fmt(Math.round(pts * line.unit_value * 100) / 100)} ${esc(line.currency_name || '')}` : '';

async function api(path, body) {
  const r = await fetch('/api' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({ ok: false, message: '連線失敗' }));
  if (!d.ok) {
    if ((r.status === 401 || d.code === 'country_blocked') && path !== '/login') {
      const was = !!S.me; S.me = null; S.preview = null;
      document.getElementById('modal').classList.add('hidden');
      renderLogin(d.code === 'country_blocked' ? d.message : was ? '登入已失效：這個帳號可能已在其他裝置登入，請重新登入。' : '');
    }
    throw new Error(d.message || '發生錯誤');
  }
  return d;
}

function toast(msg, err) {
  $toast.textContent = msg;
  $toast.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.add('hidden'), 2800);
}
const openModal = (html) => { $sheet.innerHTML = '<button class="btn ghost sm close" data-close>關閉</button>' + html; $modal.classList.remove('hidden'); $sheet.scrollTop = 0; };
const closeModal = () => $modal.classList.add('hidden');
$modal.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); }); // 點視窗外面不關，只能按「關閉」

function formData(form) {
  const o = {};
  for (const el of form.elements) if (el.name) o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  return o;
}
async function submitting(btn, fn) {
  btn.disabled = true;
  const form = btn.closest('form');
  let box = form && form.querySelector('.formerr');
  if (box) box.remove();
  try { await fn(); } catch (e) {
    toast(e.message, true);
    if (form && btn.isConnected) { box = document.createElement('div'); box.className = 'formerr'; box.textContent = '沒有成功：' + e.message; btn.before(box); }
  } finally { btn.disabled = false; }
}

// ---------- 登入 ----------
function renderLogin(msg) {
  $app.innerHTML = `<div class="login">${themeBtn()}
    <div class="logo">豪彩城</div><div class="center muted" style="padding:0 0 18px">信用版 DEMO</div>
    ${msg ? `<div class="card" style="border-color:var(--red2)">${esc(msg)}</div>` : ''}
    <form id="f" class="card">
      <label>帳號</label><input name="username" autocomplete="username" required>
      <label>密碼</label><input name="password" type="password" autocomplete="current-password" required>
      <button class="btn block">登入</button>
    </form>
    <div class="center" style="padding:6px 0 0"><a class="link" id="toReg">沒有帳號？用推薦帳號註冊</a></div></div>`;
  const f = document.getElementById('f');
  f.onsubmit = (e) => { e.preventDefault(); submitting(f.querySelector('button'), async () => { await api('/login', formData(f)); await boot(); }); };
  document.getElementById('toReg').onclick = () => renderRegister('');
}

// ---------- 推薦註冊 ----------
// 網址帶 ?ref=推薦帳號 會直接打開註冊並帶入
const REF_IN_URL = new URLSearchParams(location.search).get('ref') || '';
function renderRegister(ref) {
  $app.innerHTML = `<div class="login">${themeBtn()}
    <div class="logo">豪彩城</div><div class="center muted" style="padding:0 0 18px">註冊新帳號</div>
    <form id="rf" class="card" autocomplete="off">
      <label>推薦帳號</label><input name="ref" value="${esc(ref)}" required autocapitalize="none" placeholder="向推薦你的人要">
      <div class="hint" id="refInfo">沒有推薦帳號不能註冊</div>
      <label>帳號</label><div class="pfx"><span id="pfx"></span><input name="username" required autocapitalize="none" autocomplete="username" placeholder="英文、數字或底線"></div>
      <label>暱稱（選填）</label><input name="nickname" maxlength="30">
      <label>密碼</label><input name="password" type="password" autocomplete="new-password" required>
      <label>再輸入一次密碼</label><input name="password2" type="password" autocomplete="new-password" required>
      <div class="hint">至少 8 碼，要有英文和數字</div>
      <button class="btn block">註冊</button>
    </form>
    <div class="center" style="padding:6px 0 0"><a class="link" id="toLogin">已經有帳號？回登入</a></div></div>`;
  const f = document.getElementById('rf'), info = document.getElementById('refInfo'), pfx = document.getElementById('pfx');
  let code = '', checked = '';
  const check = async () => {
    const u = f.ref.value.trim();
    if (!u || u === checked) return;
    checked = u; code = ''; pfx.textContent = '';
    try {
      const d = await api('/register/ref?u=' + encodeURIComponent(u));
      code = d.code || ''; pfx.textContent = code;
      info.textContent = `會掛在 ${d.ref}（${d.ref_level}）底下，成為${d.level_name}。${code ? `帳號開頭會自動加上 ${code}。` : ''}`;
      info.className = 'hint ok';
    } catch (e) { info.textContent = e.message; info.className = 'hint err'; }
  };
  f.ref.addEventListener('change', check);
  f.ref.addEventListener('blur', check);
  if (ref) check();
  document.getElementById('toLogin').onclick = () => { history.replaceState(null, '', location.pathname); renderLogin(); };
  f.onsubmit = (e) => {
    e.preventDefault();
    const o = formData(f);
    if (o.password !== o.password2) return toast('兩次輸入的密碼不一樣', true);
    submitting(f.querySelector('button'), async () => {
      const d = await api('/register', { ref: o.ref.trim(), username: o.username.trim(), nickname: o.nickname, password: o.password });
      history.replaceState(null, '', location.pathname);
      $app.innerHTML = `<div class="login">${themeBtn()}<div class="logo">豪彩城</div>
        <div class="card"><h2 style="margin-top:0">註冊成功</h2>
        <p>你的帳號是 <b>${esc(d.username)}</b>（${esc(d.level_name)}）。</p>
        <p class="muted">要等推薦人 ${esc(d.ref)} 或他的上線按「通過」後才能登入，額度也由他們撥給你。</p>
        <button class="btn block" id="back">回登入</button></div></div>`;
      document.getElementById('back').onclick = () => renderLogin();
    });
  };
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

async function logout() { try { await api('/logout', {}); } catch {} S.me = null; S.preview = null; renderLogin(); }

// ---------- 主畫面 ----------
async function boot() {
  try { S.me = await api('/me'); } catch { return; }
  if (S.me.must_change_pw) return renderChangePw(true);
  S.tab = tabsFor(S.me.account)[0][0];
  render();
}

function tabsFor(a) {
  const t = [];
  if (a.can_bet) t.push(['game', '遊戲大廳']); // 能下注的帳號，大廳放第一個、登入先看到
  if (a.can_have_children) t.push(['down', '下線管理'], ['new', '開帳號']);
  t.push(['rep', '報表注單']);
  t.push(['log', '紀錄'], ['acc', '我的帳號']);
  return t;
}

function render() {
  const m = S.me, a = m.account;
  if (S.preview) return renderLobby(S.preview);
  const tabs = tabsFor(a);
  if (!tabs.find((x) => x[0] === S.tab)) S.tab = tabs[0][0];
  $app.innerHTML = `
    <div class="top"><div class="in">
      <div class="brand">豪彩城<small>信用版 DEMO</small></div><div class="sp"></div>${themeBtn()}
      <div class="who"><b>${esc(a.username)}</b> · ${esc(a.level_name)}${m.line && m.line.code ? ` · 代號 ${esc(m.line.code)}` : ''}<br><span class="muted">手上 <span class="num">${fmt(a.balance)}</span> 點</span></div>
      <button class="btn ghost sm logout-btn" id="hdrOut">登出</button>
    </div></div>
    <div class="shell">
      <nav class="tabs">${tabs.map(([k, n]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${n}${k === 'down' && m.pending ? `<span class="tab-n">${m.pending}</span>` : ''}</button>`).join('')}</nav>
      <main class="wrap" id="view"></main>
    </div>`;
  document.getElementById('hdrOut').onclick = logout;
  $app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
    S.tab = b.dataset.tab;
    if (S.tab === 'down') S.parent = null;
    if (S.tab === 'new') S.newParent = null;
    render();
  });
  ({ down: viewDown, new: viewNew, rep: viewRep, game: viewGame, log: viewLog, acc: viewAcc })[S.tab]();
}
// 待審核清單（推薦註冊）
document.addEventListener('click', (e) => { if (e.target.closest('[data-pending]')) openPending(); });
async function openPending() {
  let d; try { d = await api('/pending'); } catch (e) { return toast(e.message, true); }
  openModal(`<h2>推薦註冊待審核</h2>
    <div class="hint" style="margin-bottom:8px">通過後才能登入，額度是 0，要再撥額度才能玩。拒絕會把帳號刪掉。</div>
    ${d.items.length ? d.items.map((x) => `<div class="item"><div class="main">
        <div class="name">${esc(x.username)}${x.nickname ? ` <span class="muted">(${esc(x.nickname)})</span>` : ''}<span class="badge">${esc(x.level_name)}</span></div>
        <div class="sub">推薦人 ${esc(x.ref)} · ${dt(x.created_at)}</div></div>
        <div class="acts"><button class="btn sm" data-approve="${x.id}">通過</button><button class="btn red sm" data-reject="${x.id}">拒絕</button></div></div>`).join('') : '<div class="center muted">目前沒有待審核的帳號</div>'}`);
  bindReview($sheet, openPending, null);
}
function bindReview(root, reload, after) {
  root.querySelectorAll('[data-approve]').forEach((b) => b.onclick = () => submitting(b, async () => {
    await api(`/account/${b.dataset.approve}/approve`, {}); toast('已通過'); await refreshMe(); render(); reload();
  }));
  root.querySelectorAll('[data-reject]').forEach((b) => b.onclick = () => submitting(b, async () => {
    await api(`/account/${b.dataset.reject}/reject`, {}); toast('已拒絕'); await refreshMe(); render(); if (after) after(); else reload();
  }));
}

function summaryCard() {
  const m = S.me, a = m.account, line = m.line;
  return `<div class="card stats">
    <div class="stat"><div class="k">手上額度</div><div class="v num">${fmt(a.balance)}</div><div class="hint">${money(a.balance, line)}</div></div>
    ${a.can_have_children ? `<div class="stat"><div class="k">已分給${esc(m.child_level_name)}</div><div class="v num">${fmt(m.children_balance)}</div><div class="hint">${fmt(m.children)} 個帳號</div></div>` : ''}
    ${a.has_share ? `<div class="stat"><div class="k">占成</div><div class="v num">${a.share_pct}%</div></div>` : ''}
    ${line && line.currency ? `<div class="stat"><div class="k">幣別／幣值</div><div class="v num" style="font-size:16px">${esc(line.currency_name || '—')}</div><div class="hint">1 點 = ${line.unit_value ?? '—'} ${esc(line.currency_name || '')}</div></div>` : ''}
  </div>
  ${a.rebate_debt > 0 ? `<div class="card" style="border-color:var(--red2)">發退水時點數不夠，目前欠 <b class="num">${fmt(a.rebate_debt)}</b> 點。手上有點數後，每天中午發退水時會先補扣。</div>` : ''}
  ${m.pending ? `<div class="card pend-note"><span>有 <b>${m.pending}</b> 個推薦註冊等你審核</span><button class="btn sm" data-pending>去審核</button></div>` : ''}
  ${m.eff_status !== 'active' ? `<div class="card" style="border-color:var(--warn)">帳號目前「${m.eff_status === 'nobet' ? '停押' : esc(m.eff_status)}」，不能下注或開新帳號。</div>` : ''}`;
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
  const crumbs = d.crumbs.map((c, i) => (i ? '<span class="sep">›</span>' : '') + `<a data-go="${c.id}">${esc(c.username)}<span class="muted">（${esc(c.level_name)}）</span></a>`).join('');
  const p = d.parent;
  const list = !d.items.length ? '<div class="center muted">還沒有下線</div>' : isDesk() ? tableHtml(d.items) : d.items.map(itemHtml).join('');
  v.innerHTML = summaryCard() + `
    <div class="bar">
      <div class="crumbs">${crumbs}</div>
      ${p.can_have_children ? `<button class="btn sm" id="addHere">＋ 在 ${esc(p.username)} 底下開${esc(['股東', '總代', '代理', '會員', '好友'][p.level])}</button>` : ''}
    </div>
    <form id="sf" class="row"><input name="q" placeholder="搜尋線下帳號或暱稱" value="${esc(S.q)}"><button class="btn ghost" style="flex:0 0 auto">搜尋</button></form>
    <div class="card">${list}</div>`;
  v.querySelectorAll('[data-go]').forEach((x) => x.onclick = () => { S.parent = Number(x.dataset.go) === S.me.account.id ? null : Number(x.dataset.go); S.q = ''; viewDown(); });
  v.querySelectorAll('[data-open]').forEach((x) => x.onclick = () => openAccount(Number(x.dataset.open)));
  v.querySelectorAll('[data-add]').forEach((x) => x.onclick = () => goNew(Number(x.dataset.add)));
  v.querySelectorAll('[data-pv]').forEach((x) => x.onclick = () => openPreview(Number(x.dataset.pv)));
  const add = document.getElementById('addHere');
  if (add) add.onclick = () => goNew(p.id);
  const sf = document.getElementById('sf');
  sf.onsubmit = (e) => { e.preventDefault(); S.q = sf.q.value.trim(); viewDown(); };
}

function goNew(parentId) { S.newParent = parentId === S.me.account.id ? null : parentId; S.tab = 'new'; closeModal(); render(); }

function itemHtml(it) {
  return `<div class="item">
    <div class="main">
      <div class="name">${esc(it.username)}${it.nickname ? ` <span class="muted">(${esc(it.nickname)})</span>` : ''}<span class="badge">${esc(it.level_name)}</span><span class="badge ${it.status}">${esc(it.status_name)}</span></div>
      <div class="sub num">額度 ${fmt(it.balance)}${it.can_have_children ? ` · 線下額度 ${fmt(it.team_balance)} · 下線 ${it.children}` : ''}${it.has_share ? ` · 占成 ${it.share_pct}%` : ''}${it.code ? ` · 代號 ${esc(it.code)}` : ''}${it.rebate_debt > 0 ? ` · <span style="color:var(--red2)">欠退水 ${fmt(it.rebate_debt)}</span>` : ''}</div>
    </div>
    <div class="acts">
      ${it.can_have_children ? `<button class="btn ghost sm" data-go="${it.id}">下線 ›</button>` : ''}
      <button class="btn sm" data-open="${it.id}">管理</button>
    </div></div>`;
}

function tableHtml(items) {
  return `<table class="t big"><tr><th>帳號</th><th>層級</th><th>狀態</th><th class="r">手上額度</th><th class="r">線下額度</th><th class="r">占成</th><th class="r">下線數</th><th>最後登入</th><th></th></tr>
    ${items.map((it) => `<tr>
      <td><b>${esc(it.username)}</b>${it.nickname ? `<div class="hint">${esc(it.nickname)}</div>` : ''}</td>
      <td>${esc(it.level_name)}${it.code ? ` <span class="badge">${esc(it.code)}</span>` : ''}</td>
      <td><span class="badge ${it.status}" style="margin:0">${esc(it.status_name)}</span></td>
      <td class="r num">${fmt(it.balance)}${it.rebate_debt > 0 ? `<div class="hint" style="color:var(--red2)">欠退水 ${fmt(it.rebate_debt)}</div>` : ''}</td>
      <td class="r num">${it.can_have_children ? fmt(it.team_balance) : '—'}</td>
      <td class="r num">${it.has_share ? it.share_pct + '%' : '—'}</td>
      <td class="r num">${it.can_have_children ? it.children : '—'}</td>
      <td class="muted">${dt(it.last_login_at)}</td>
      <td class="acts-row">
        ${it.can_have_children ? `<button class="btn ghost sm" data-go="${it.id}">下線 ›</button>` : ''}
        ${it.can_have_children ? `<button class="btn ghost sm" data-add="${it.id}">＋開${esc(['股東', '總代', '代理', '會員', '好友'][it.level])}</button>` : ''}
        ${it.can_bet ? `<button class="btn ghost sm" data-pv="${it.id}">前台</button>` : ''}
        <button class="btn sm" data-open="${it.id}">管理</button>
      </td></tr>`).join('')}</table>`;
}

async function openAccount(id) {
  let d;
  try { d = await api('/account/' + id); } catch (e) { return toast(e.message, true); }
  const a = d.account, cats = S.me.game_cats, caps = d.caps, line = d.line;
  const statusBtns = Object.entries({ active: '正常', nobet: '停押', frozen: '凍結', disabled: '停用' })
    .map(([k, n]) => `<button class="btn ${k === 'active' ? '' : k === 'nobet' ? 'ghost' : 'red'} sm" data-st="${k}" ${a.status === k ? 'disabled' : ''}>${n}</button>`).join(' ');
  const isSh = a.level === 1;
  openModal(`
    <h2>${esc(a.username)} <span class="badge">${esc(a.level_name)}</span><span class="badge ${a.status}">${esc(a.status_name)}</span></h2>
    <div class="muted" style="font-size:13px">上線 ${esc(d.parent.username)}（${esc(d.parent.level_name)}）· 暱稱 ${esc(a.nickname) || '—'} · 開戶 ${dt(a.created_at)} · 最後登入 ${dt(a.last_login_at)}</div>
    <div class="row" style="margin-top:10px;flex-wrap:wrap">
      ${a.status === 'pending' ? `<button class="btn sm" data-approve="${a.id}">通過註冊</button><button class="btn red sm" data-reject="${a.id}">拒絕</button>` : a.can_have_children ? `<button class="btn sm" id="mAdd">＋ 幫他開${esc(d.child_level_name)}</button>` : ''}
      ${a.can_bet ? `<button class="btn ghost sm" id="mPv">預覽他的前台</button>` : ''}
      ${a.can_have_children ? `<button class="btn ghost sm" id="mRep">他的報表</button>` : ''}
      <button class="btn ghost sm" id="mBets">注單</button>
    </div>
    <div class="card stats">
      <div class="stat"><div class="k">手上額度</div><div class="v num">${fmt(a.balance)}</div><div class="hint">${money(a.balance, line)}</div></div>
      ${a.has_share ? `<div class="stat"><div class="k">占成</div><div class="v num">${a.share_pct}%</div></div>` : ''}
      ${line ? `<div class="stat"><div class="k">${line.currency ? '代號／幣別' : '代號'}</div><div class="v" style="font-size:16px">${esc(line.code || '—')}${line.currency ? ` · ${esc(line.currency_name || '—')}` : ''}</div><div class="hint">${line.currency ? `1 點 = ${line.unit_value ?? '—'} · ` : ''}${line.ip_lock ? '限 ' + esc(line.ip_countries) + ' 登入' : '不限地區'}</div></div>` : ''}
    </div>
    <h3>給／收回額度</h3>
    <form id="cf"><div class="row"><input name="amount" inputmode="decimal" placeholder="點數"><input name="memo" placeholder="備註（例：12/10 回帳 5 萬）"></div>
      <div class="row" style="margin-top:8px"><button class="btn" data-dir="1">給額度</button><button class="btn ghost" data-dir="-1">收回額度</button></div>
      <div class="hint">額度從他的上線 ${esc(d.parent.username)} 手上撥（目前可分配 ${fmt(d.parent.balance)} 點）；最多可收回 ${fmt(a.balance)} 點</div></form>
    <h3>設定</h3>
    <form id="sf2">
      <div class="row"><div><label>暱稱</label><input name="nickname" value="${esc(a.nickname)}"></div>
      ${a.has_share ? `<div><label>占成 %（最高 ${caps.share}）</label><input name="share_pct" inputmode="decimal" value="${a.share_pct}"></div>` : ''}</div>
      ${isSh ? shareholderFields(line, false) : ''}
      <label>退水 %（依遊戲大廳分類套用，每類最多 1%，且不能超過上線的）</label>
      <div class="grid3">${cats.map((c) => `<div><label>${c.name}（≤${caps.rates[c.id]}）</label><input name="r_${c.id}" inputmode="decimal" value="${d.rates[c.id]}"></div>`).join('')}</div>
      <label>備註</label><input name="note" value="${esc(a.note)}">
      <button class="btn block">儲存設定</button>
    </form>
    <h3>重設密碼</h3>
    <form id="rp" class="row"><input name="password" type="text" placeholder="新密碼（對方登入後要再改）"><button class="btn ghost" style="flex:0 0 auto">重設</button></form>
    <h3>狀態</h3><div>${a.status === 'pending' ? `<button class="btn sm" data-approve="${a.id}">通過</button> <button class="btn red sm" data-reject="${a.id}">拒絕</button><div class="hint">推薦註冊的帳號，通過後才能登入。拒絕會把這個帳號刪掉。</div>` : statusBtns}</div>
    <div class="hint">停押：能登入不能下注。凍結：不能登入。停用：關閉帳號（要先收回額度）。上線的狀態會套用到整條線。</div>
    <h3>額度紀錄</h3><div id="clog" class="muted">載入中…</div>`);

  const mAdd = document.getElementById('mAdd'); if (mAdd) mAdd.onclick = () => goNew(id);
  const mPv = document.getElementById('mPv'); if (mPv) mPv.onclick = () => { closeModal(); openPreview(id); };
  const mRep = document.getElementById('mRep'); if (mRep) mRep.onclick = () => goReport('report', { parent: id });
  const mBets = document.getElementById('mBets'); if (mBets) mBets.onclick = () => goReport('bets', { account: id, user: '' });
  bindShareholderFields($sheet);
  bindReview($sheet, () => openAccount(id), closeModal);
  $sheet.querySelectorAll('[data-st]').forEach((b) => b.onclick = () => submitting(b, async () => {
    await api(`/account/${id}/status`, { status: b.dataset.st }); toast('狀態已更新'); await refreshMe(); openAccount(id);
  }));
  const cf = document.getElementById('cf');
  cf.querySelectorAll('[data-dir]').forEach((b) => b.onclick = (e) => {
    e.preventDefault();
    const amt = Math.round(Number(cf.amount.value) * 100) / 100;
    if (!amt || amt < 0) return toast('請輸入點數（最多小數 2 位）', true);
    submitting(b, async () => {
      await api(`/account/${id}/credit`, { amount: amt * Number(b.dataset.dir), memo: cf.memo.value });
      toast(b.dataset.dir === '1' ? '已給額度' : '已收回額度'); await refreshMe(); openAccount(id);
    });
  });
  const sf2 = document.getElementById('sf2');
  sf2.onsubmit = (e) => {
    e.preventDefault();
    const o = formData(sf2), body = { nickname: o.nickname, note: o.note, rates: {} };
    for (const k of ['share_pct', 'unit_value', 'currency', 'ip_lock', 'ip_countries']) if (o[k] !== undefined) body[k] = o[k];
    for (const c of cats) body.rates[c.id] = o['r_' + c.id];
    submitting(sf2.querySelector('button'), async () => { await api(`/account/${id}/settings`, body); toast('設定已儲存'); await refreshMe(); openAccount(id); });
  };
  const rp = document.getElementById('rp');
  rp.onsubmit = (e) => { e.preventDefault(); submitting(rp.querySelector('button'), async () => { await api(`/account/${id}/password`, { password: rp.password.value }); toast('密碼已重設'); rp.reset(); }); };
  loadCreditLog(id, document.getElementById('clog'));
}

// 股東專用欄位：幣別、幣值、IP 綁定
const CURS = [['TWD', '新台幣', 'TW'], ['CNY', '人民幣', 'CN'], ['HKD', '港幣', 'HK'], ['MOP', '澳門幣', 'MO'], ['USD', '美元', 'US'], ['USDT', 'USDT', ''], ['VND', '越南盾', 'VN'], ['THB', '泰銖', 'TH'], ['MYR', '馬幣', 'MY'], ['PHP', '菲律賓披索', 'PH'], ['IDR', '印尼盾', 'ID'], ['KRW', '韓元', 'KR'], ['JPY', '日圓', 'JP'], ['SGD', '新加坡幣', 'SG']];
function shareholderFields(line, isNew) {
  const cur = (line && line.currency) || 'TWD';
  return `<div class="row">
      <div><label>幣別</label><select name="currency" data-cur>${CURS.map(([id, n]) => `<option value="${id}" ${id === cur ? 'selected' : ''}>${n}（${id}）</option>`).join('')}</select></div>
      <div><label>幣值（1 點 = 多少 <span data-curname>${esc((CURS.find((c) => c[0] === cur) || [])[1] || '')}</span>）</label><input name="unit_value" inputmode="decimal" value="${line && line.unit_value != null ? line.unit_value : (isNew ? '1' : '')}"></div>
    </div>
    <label class="chk"><input type="checkbox" name="ip_lock" ${line && line.ip_lock ? 'checked' : ''}> 綁定國家 IP：這個股東整條線只能從下列國家登入</label>
    <input name="ip_countries" data-countries placeholder="國家代碼，用逗號分開，例：TW,HK" value="${esc(line && line.ip_countries != null ? line.ip_countries : (CURS.find((c) => c[0] === cur) || [])[2] || '')}">
    <div class="hint">選幣別會自動帶入對應國家，可以再加。用 VPN 的人仍可能繞過，這是基本防線。</div>`;
}
function bindShareholderFields(root) {
  const sel = root.querySelector('[data-cur]');
  if (!sel) return;
  sel.onchange = () => {
    const c = CURS.find((x) => x[0] === sel.value) || [];
    root.querySelector('[data-curname]').textContent = c[1] || '';
    const ct = root.querySelector('[data-countries]');
    if (c[2]) ct.value = c[2];
    else ct.value = '';
  };
}

async function refreshMe() { S.me = await api('/me'); const w = document.querySelector('.who'); if (w) { const a = S.me.account; w.querySelector('.muted').innerHTML = `手上 <span class="num">${fmt(a.balance)}</span> 點`; } }

const LOG_TYPE = { system: '系統加額度', give: '給下線', receive: '上線給', take: '收回下線', return: '被上線收回', bet: '下注', win: '派彩', refund: '退款', adjust: '調帳', rebate: '退水', rebate_out: '發退水' };
// 額度紀錄：只有上下線之間的轉入／轉出（下注、派彩看注單）；可切 全部／轉入／轉出
async function loadCreditLog(id, el, dir = '') {
  if (!el.dataset.seg) {
    el.dataset.seg = '1';
    el.insertAdjacentHTML('beforebegin', `<div class="seg cl-seg">${[['', '全部'], ['in', '轉入'], ['out', '轉出']].map(([k, n]) => `<button data-dir="${k}" class="${k === dir ? 'on' : ''}">${n}</button>`).join('')}</div>`);
    const seg = el.previousElementSibling;
    seg.querySelectorAll('button').forEach((b) => b.onclick = () => { seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); el.textContent = '載入中…'; loadCreditLog(id, el, b.dataset.dir); });
  }
  try {
    const qs = new URLSearchParams(); if (id) qs.set('account', id); if (dir) qs.set('dir', dir);
    const d = await api('/credit-log?' + qs);
    el.innerHTML = d.items.length ? `<table class="t"><tr><th>時間</th><th>類型</th><th class="r">點數</th><th class="r">餘額</th><th>對象／備註</th></tr>${d.items.map((r) => `
      <tr><td>${dt(r.created_at)}</td><td>${LOG_TYPE[r.type] || r.type}</td><td class="r num ${r.amount >= 0 ? 'pos' : 'neg'}">${r.amount >= 0 ? '+' : ''}${fmt(r.amount)}</td>
      <td class="r num">${fmt(r.balance_after)}</td><td>${esc(r.counterpart_name || '')}${r.operator_name && r.operator_name !== r.counterpart_name ? ` <span class="muted">（${esc(r.operator_name)} 操作）</span>` : ''}${r.memo ? ' · ' + esc(r.memo) : ''}</td></tr>`).join('')}</table>` : (dir === 'in' ? '沒有轉入紀錄' : dir === 'out' ? '沒有轉出紀錄' : '還沒有紀錄');
  } catch (e) { el.textContent = e.message; }
}

// ---------- 開帳號 ----------
async function viewNew() {
  const v = document.getElementById('view');
  v.innerHTML = '<div class="center muted">載入中…</div>';
  const pid = S.newParent || S.me.account.id;
  let d;
  try { d = await api(`/account/${pid}/new-child`); } catch (e) { v.innerHTML = `<div class="center">${esc(e.message)}</div>`; return; }
  const cats = S.me.game_cats, lv = d.child_level, caps = d.caps, p = d.parent;
  const childHasShare = lv <= 3;
  const prefix = lv >= 2 && d.line && d.line.code ? d.line.code : '';
  v.innerHTML = `
    <h2>開新${esc(d.child_level_name)} <span class="muted" style="font-size:14px;font-weight:400">上線：${esc(p.username)}（${esc(p.level_name)}）</span></h2>
    ${S.newParent ? `<div class="hint" style="margin-bottom:8px">你正在替 ${esc(p.username)} 代開帳號，額度從 ${esc(p.username)} 手上撥。<a href="#" id="backMe">改回開在我底下</a></div>` : ''}
    <form id="nf" class="card">
      ${lv === 1 ? `<div class="row"><div><label>股東代號（2 碼英文或數字，開了不能改）</label><input name="code" maxlength="2" required placeholder="例：aa" data-code></div><div></div></div>` : ''}
      <div class="row">
        <div><label>帳號</label><div class="prefixed"><span data-prefix>${esc(prefix)}</span><input name="suffix" required placeholder="${lv === 1 ? '代號後面接的字' : '後面接的字'}"></div>
          <div class="hint">${lv === 1 ? '股東與他整條線的帳號都會用代號開頭' : prefix ? `這條線的帳號一律用 ${esc(prefix)} 開頭` : ''}，總長 4～20 碼英數</div></div>
        <div><label>暱稱</label><input name="nickname"></div>
      </div>
      <label>初始密碼</label><input name="password" type="text" required placeholder="至少 8 碼，英文＋數字"><div class="hint">對方第一次登入要自己改密碼</div>
      <label>給額度（點）</label><input name="credit" inputmode="numeric" value="0"><div class="hint">${esc(p.username)} 目前可分配 ${fmt(p.balance)} 點</div>
      ${lv === 1 ? shareholderFields(null, true) : ''}
      ${childHasShare ? `<label>占成 %（最高 ${caps.share}）</label><input name="share_pct" inputmode="decimal" value="0"><div class="hint">填的是「累計占成」：上線實拿 = ${caps.share}% − 這裡填的</div>` : ''}
      <label>退水 %（依遊戲大廳分類套用，每類最多 1%，且不能超過上線的）</label>
      <div class="grid3">${cats.map((c) => `<div><label>${c.name}（≤${caps.rates[c.id]}）</label><input name="r_${c.id}" inputmode="decimal" value="0"></div>`).join('')}</div>
      <label>備註</label><input name="note">
      <button class="btn block">建立帳號</button>
    </form>`;
  const f = document.getElementById('nf');
  bindShareholderFields(f);
  const code = f.querySelector('[data-code]');
  if (code) code.oninput = () => { f.querySelector('[data-prefix]').textContent = code.value.toLowerCase(); };
  const back = document.getElementById('backMe');
  if (back) back.onclick = (e) => { e.preventDefault(); S.newParent = null; viewNew(); };
  f.onsubmit = (e) => {
    e.preventDefault();
    const o = formData(f);
    const pre = lv === 1 ? String(o.code || '').toLowerCase() : prefix;
    const body = { parent_id: p.id, username: pre + o.suffix.trim(), nickname: o.nickname, password: o.password, credit: Math.round(Number(o.credit || 0)), note: o.note, rates: {} };
    for (const k of ['share_pct', 'unit_value', 'currency', 'ip_lock', 'ip_countries', 'code']) if (o[k] !== undefined) body[k] = o[k];
    for (const c of cats) body.rates[c.id] = o['r_' + c.id];
    submitting(f.querySelector('button'), async () => {
      await api('/account', body); toast(`帳號 ${body.username} 已建立`); await refreshMe();
      S.tab = 'down'; S.parent = S.newParent; S.newParent = null; render();
    });
  };
}

// ---------- 遊戲大廳／前台預覽 ----------
async function viewGame() {
  const v = document.getElementById('view');
  v.innerHTML = LB.lobbySkeleton();
  try { const d = await api('/lobby'); v.innerHTML = lobbyHtml(d); bindLobby(v); } catch (e) { v.innerHTML = `<div class="center">${esc(e.message)}</div>`; }
}

async function openPreview(id) {
  try { S.preview = await api(`/account/${id}/preview`); render(); } catch (e) { toast(e.message, true); }
}

function renderLobby(d) {
  $app.innerHTML = `
    <div class="preview-bar">你正在預覽 <b>${esc(d.account.username)}</b>（${esc(d.account.level_name)}）看到的前台，不能代他下注。<button class="btn sm" id="exitPv">離開預覽</button></div>
    <div class="top"><div class="in">
      <div class="brand">豪彩城</div><div class="sp"></div>${themeBtn()}
      <div class="who"><b>${esc(d.account.username)}</b><br><span class="muted">可用 <span class="num">${fmt(d.account.balance)}</span> 點</span></div>
    </div></div>
    <main class="wrap wide">${lobbyHtml(d)}</main>`;
  document.getElementById('exitPv').onclick = () => { S.preview = null; render(); };
  bindLobby($app);
}

function lobbyHtml(d) { S.lobbyLine = d.line; return LB.lobbyHtml(d, { fmt, money }); }
function bindLobby(root) {
  LB.bindLobby(root, {
    // 進遊戲：開新分頁（/play 是自家網域的遊戲頁，憑證不會出現在網址列）。同一款再點一次會回到同一個分頁。
    onPlay: (id, b) => {
      if (S.preview) { toast('預覽模式不能進遊戲', true); return false; }
      if (b.dataset.maint) { toast('這款遊戲維護中，請稍後再來'); return false; }
      if (b.classList.contains('off')) { toast('這款還在接錢包，請先玩其他遊戲'); return false; }
      const url = '/play?g=' + encodeURIComponent(id);
      const w = window.open(url, 'hcgame-' + id);
      if (w) { try { w.focus(); } catch {} } else location.href = url + '&s=1'; // 瀏覽器擋新分頁時，改在原頁開
    },
    onRefresh: async () => { lastSync = 0; await syncBalance(true); },
  });
}
// 從遊戲分頁切回來時，把額度更新成最新的
let lastSync = 0;
async function syncBalance(force) {
  if ((force !== true && document.visibilityState !== 'visible') || !S.me || S.preview || Date.now() - lastSync < 1500) return;
  lastSync = Date.now();
  try {
    await refreshMe();
    const lb = document.getElementById('lobbyBal'), bal = S.me.account.balance;
    if (lb) { lb.textContent = fmt(bal); if (lb.nextElementSibling) lb.nextElementSibling.innerHTML = money(bal, S.lobbyLine); }
  } catch {}
}
document.addEventListener('visibilitychange', syncBalance);
window.addEventListener('focus', syncBalance);

// 測試老虎機（結果由伺服器算）
function openDemoSlot() {
  openModal(`
    <h2>測試老虎機</h2>
    <div class="hint">每一轉都真的扣你的額度，中獎加回，會記進注單與報表。三個一樣才中：7×50、💎×10、🔔×5、🍉×3、🍋×2、🍒×1、⭐×0.5。</div>
    <div class="slot-reels" id="sr"><span>7</span><span>💎</span><span>🍒</span></div>
    <div class="center" id="sres" style="min-height:24px"></div>
    <div class="row"><div><label>每注（點）</label><input id="sst" inputmode="numeric" value="100"></div>
      <div><label>可用額度</label><div class="v num" id="sbal" style="font-size:20px;padding:10px 0">${fmt(S.me.account.balance)}</div></div></div>
    <button class="btn block" id="sgo">轉</button>`);
  const go = document.getElementById('sgo');
  go.onclick = () => submitting(go, async () => {
    const stake = Math.round(Number(document.getElementById('sst').value));
    const cells = [...document.querySelectorAll('#sr span')];
    cells.forEach((c) => c.classList.add('spin'));
    const d = await api('/game/demo-slot/spin', { stake }).finally(() => cells.forEach((c) => c.classList.remove('spin')));
    cells.forEach((c, i) => { c.textContent = d.reels[i]; });
    document.getElementById('sres').innerHTML = d.payout > 0 ? `<b class="pos">中 ×${d.mult}，派彩 ${fmt(d.payout)}</b>` : '<span class="muted">沒中</span>';
    document.getElementById('sbal').textContent = fmt(d.balance);
    S.me.account.balance = d.balance;
    const w = document.querySelector('.top .who .num'); if (w) w.textContent = fmt(d.balance);
    const lb = document.getElementById('lobbyBal'); if (lb) lb.textContent = fmt(d.balance);
  });
}

// ---------- 報表／注單 ----------
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() + 8 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
const sgn = (n) => `<span class="num ${n > 0 ? 'pos' : n < 0 ? 'neg' : ''}">${n > 0 ? '+' : ''}${fmt(n)}</span>`;
function goReport(mode, opts = {}) {
  S.rep = { ...S.rep, mode, page: 1, ...opts };
  S.tab = 'rep'; closeModal(); render();
}
async function viewRep() {
  const v = document.getElementById('view');
  const a = S.me.account, R = S.rep;
  if (!R.mode) R.mode = a.can_have_children ? 'report' : 'bets';
  if (!R.from) { R.from = today(); R.to = today(); }
  // 可以查最近幾天：會員、好友 14 天；股東、總代、代理 45 天；大股東 3 個月（伺服器也會擋）
  const VD = S.me.view_days || 14, minDay = daysAgo(VD);
  if (R.to < minDay) R.to = today();
  if (R.from < minDay) R.from = minDay;
  const quick = [[0, '今天'], [1, '昨天'], [7, '近 7 天'], ...(VD >= 30 ? [[30, '近 30 天']] : [[VD, `近 ${VD} 天`]]), ...(VD >= 90 ? [[90, '近 90 天']] : VD >= 45 ? [[45, '近 45 天']] : [])];
  v.innerHTML = `
    <div class="seg">${a.can_have_children ? `<button data-mode="report" class="${R.mode === 'report' ? 'on' : ''}">下線報表</button>` : ''}<button data-mode="bets" class="${R.mode === 'bets' ? 'on' : ''}">投注紀錄</button>${a.level === 0 ? `<button data-mode="mp" class="${R.mode === 'mp' ? 'on' : ''}">多人遊戲 RTP</button>` : ''}</div>
    <form class="card filt" id="rf">
      <div><label>從</label><input type="date" name="from" value="${R.from}" min="${minDay}" max="${today()}"></div>
      <div><label>到</label><input type="date" name="to" value="${R.to}" min="${minDay}" max="${today()}"></div>
      ${R.mode === 'bets' ? `<div><label>玩家帳號（可空白）</label><input name="user" value="${esc(R.user)}" placeholder="全部"></div>
        <div><label>注單號（有填就只找這一筆）</label><input name="no" value="${esc(R.no || '')}" placeholder="例 TE261210-000123" autocapitalize="characters"></div>` : ''}
      <div class="quick">${quick.map(([n, t]) => `<button type="button" class="btn ghost sm" data-q="${n}">${t}</button>`).join('')}</div>
      <button class="btn">查詢</button>
      <div class="hint" id="vdHint">${S.me.account.level === 0 ? '注單保留 3 個月，超過的會自動刪除。' : `可以查最近 ${VD} 天內的${a.can_have_children ? '報表與' : ''}注單。`}</div>
    </form>
    <div id="rv"><div class="center muted">載入中…</div></div>`;
  v.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { R.mode = b.dataset.mode; R.page = 1; viewRep(); });
  const f = document.getElementById('rf');
  f.onsubmit = (e) => { e.preventDefault(); const o = formData(f); R.from = o.from; R.to = o.to || o.from; if (o.user !== undefined) R.user = o.user.trim(); if (o.no !== undefined) R.no = o.no.trim(); R.page = 1; viewRep(); };
  f.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => {
    const n = Number(b.dataset.q);
    if (n === 1) { R.from = daysAgo(1); R.to = daysAgo(1); } else { R.from = n ? daysAgo(n - 1) : today(); R.to = today(); }
    R.page = 1; viewRep();
  });
  const rv = document.getElementById('rv');
  try { R.mode === 'report' ? await loadReport(rv) : R.mode === 'mp' ? await loadMp(rv) : await loadBets(rv); } catch (e) { rv.innerHTML = `<div class="center">${esc(e.message)}</div>`; }
}
async function loadReport(rv) {
  const R = S.rep;
  const d = await api(`/report?parent=${R.parent || ''}&from=${R.from}&to=${R.to}`);
  const showShare = !!d.share_label;
  const t = d.total, rb = d.rebate || {};
  rv.innerHTML = `
    <div class="crumbs">${d.crumbs.map((c, i) => i === d.crumbs.length - 1 ? `<b>${esc(c.username)}</b>（${esc(c.level_name)}）` : `<a href="#" data-rp="${c.id}">${esc(c.username)}</a>（${esc(c.level_name)}） › `).join('')}</div>
    <div class="card stats">
      <div class="stat"><div class="k">下注額</div><div class="v num">${fmt(t.stake)}</div><div class="hint">${fmt(t.n)} 筆</div></div>
      <div class="stat"><div class="k">會員輸贏</div><div class="v">${sgn(t.win_loss)}</div><div class="hint">正數＝玩家贏</div></div>
      <div class="stat"><div class="k">${rb.paid_out != null ? (d.account.level === 0 ? '股東發出的退水' : `${esc(d.account.username)} 發出的退水`) : '整條線收到的退水'}</div><div class="v num">${fmt(t.paid)}</div><div class="hint">${rb.debt > 0 ? `<span style="color:var(--red2)">點數不夠，欠 ${fmt(rb.debt)}</span>` : rb.paid_out == null && rb.self > 0 ? `${esc(d.account.username)} 自己收到 ${fmt(rb.self)}` : '已經發的'}</div></div>
      ${showShare ? `<div class="stat"><div class="k">${esc(d.share_label)}</div><div class="v">${sgn(t.my_share)}</div><div class="hint">正數＝${esc(d.account.username)} 賺</div></div>` : ''}
    </div>
    <div class="card">${!d.items.length ? '<div class="center muted">這段期間沒有下注</div>' : !isDesk() ? d.items.map((x) => `
      <div class="item"><div class="main"><div class="name">${esc(x.username)} <span class="badge">${x.self ? '自己下注' : esc(x.level_name)}</span></div>
        <div class="sub num">${fmt(x.n)} 筆 · 下注 ${fmt(x.stake)} · 派彩 ${fmt(x.payout)}</div>
        <div class="sub">會員輸贏 ${sgn(x.win_loss)} · 已發退水 ${fmt(x.paid)}${showShare ? ` · 占成 ${sgn(x.my_share)}` : ''}</div></div>
        <div class="acts">${!x.self && x.can_have_children ? `<button class="btn ghost sm" data-rp="${x.id}">下線 ›</button>` : ''}<button class="btn ghost sm" data-rb="${x.id}" data-self="${x.self ? 1 : ''}">注單</button></div></div>`).join('') : `<table class="t"><tr><th>帳號</th><th>層級</th><th class="r">筆數</th><th class="r">下注額</th><th class="r">派彩</th><th class="r">會員輸贏</th><th class="r">已發退水</th>${showShare ? `<th class="r">${esc(d.account.username)} 占成</th>` : ''}<th></th></tr>
      ${d.items.map((x) => `<tr><td><b>${esc(x.username)}</b>${x.self ? ' <span class="badge">自己下注</span>' : ''}</td><td>${esc(x.level_name)}</td>
        <td class="r num">${fmt(x.n)}</td><td class="r num">${fmt(x.stake)}</td><td class="r num">${fmt(x.payout)}</td><td class="r">${sgn(x.win_loss)}</td><td class="r num">${fmt(x.paid)}</td>${showShare ? `<td class="r">${sgn(x.my_share)}</td>` : ''}
        <td class="acts">${!x.self && x.can_have_children ? `<button class="btn ghost sm" data-rp="${x.id}">下線 ›</button>` : ''}<button class="btn ghost sm" data-rb="${x.id}" data-self="${x.self ? 1 : ''}">注單</button></td></tr>`).join('')}
      <tr class="tot"><td>合計</td><td></td><td class="r num">${fmt(t.n)}</td><td class="r num">${fmt(t.stake)}</td><td class="r num">${fmt(t.payout)}</td><td class="r">${sgn(t.win_loss)}</td><td class="r num">${fmt(t.paid)}</td>${showShare ? `<td class="r">${sgn(t.my_share)}</td>` : ''}<td></td></tr></table>`}</div>
    <div class="hint">會員輸贏：玩家角度，正數是玩家贏。已發退水：每天中午發前一天的，這一列是那個帳號整條線（含他自己）收到的${d.items.some((x) => x.self) ? `；「自己下注」那列是 ${esc(d.account.username)} 自己收到的` : ''}。錢由股東出。${rb.pending_from ? `${esc(rb.pending_from)} 以後的還沒發。` : ''}${showShare ? `占成：${esc(d.account.username)} 依下注當時的占成實拿的輸贏，正數是賺。` : ''}</div>`;
  rv.querySelectorAll('[data-rp]').forEach((b) => b.onclick = (e) => { e.preventDefault(); S.rep.parent = Number(b.dataset.rp) === S.me.account.id ? null : Number(b.dataset.rp); viewRep(); });
  rv.querySelectorAll('[data-rb]').forEach((b) => b.onclick = () => {
    const self = b.dataset.self;
    goReport('bets', { account: Number(b.dataset.rb), user: self ? d.items.find((x) => x.self).username : '' });
  });
}
// 大股東：多人遊戲每日實際 RTP、AI（平台）輸贏、股東間互付
async function loadMp(rv) {
  const R = S.rep;
  const d = await api(`/mp-report?from=${R.from}&to=${R.to}`);
  const pct = (x) => x == null ? '—' : `<span class="num ${x > 100 ? 'neg' : ''}">${x.toFixed(2)}%</span>`;
  const T = d.days.reduce((t, x) => { for (const k of ['rounds', 'bets', 'stake', 'payout', 'rake', 'ai_net', 'side', 'house']) t[k] += x[k] || 0; return t; }, { rounds: 0, bets: 0, stake: 0, payout: 0, rake: 0, ai_net: 0, side: 0, house: 0 });
  const rtp = T.stake > 0 ? Math.round(T.payout / T.stake * 10000) / 100 : null, rtpPre = T.stake > 0 ? Math.round((T.payout + T.rake) / T.stake * 10000) / 100 : null;
  const list = !d.days.length ? '<div class="center muted">這段期間沒有多人遊戲注單</div>' : !isDesk() ? d.days.map((x) => `
      <div class="item"><div class="main"><div class="name">${esc(x.day)} · ${esc(x.name)} <span class="badge">RTP ${x.rtp == null ? '—' : x.rtp.toFixed(2) + '%'}</span></div>
        <div class="sub num">${fmt(x.rounds)} 局 · ${fmt(x.users)} 位真人 · 押注 ${fmt(x.stake)} · 派彩 ${fmt(x.payout)}</div>
        <div class="sub">抽水 ${fmt(x.rake)} · 未扣抽水 RTP ${pct(x.rtp_pre)} · 系統玩家輸贏 ${sgn(x.ai_net)} · 旁注輸贏 ${sgn(x.side || 0)} · 平台收入 ${sgn(x.house)}</div></div></div>`).join('')
    : `<table class="t"><tr><th>日期</th><th>遊戲</th><th class="r">局數</th><th class="r">真人</th><th class="r">真人押注</th><th class="r">真人派彩</th><th class="r">抽水</th><th class="r">真人 RTP</th><th class="r">未扣抽水 RTP</th><th class="r">系統玩家輸贏</th><th class="r">旁注輸贏</th><th class="r">平台收入</th></tr>
      ${d.days.map((x) => `<tr><td>${esc(x.day)}</td><td>${esc(x.name)}</td><td class="r num">${fmt(x.rounds)}</td><td class="r num">${fmt(x.users)}</td><td class="r num">${fmt(x.stake)}</td><td class="r num">${fmt(x.payout)}</td><td class="r num">${fmt(x.rake)}</td><td class="r">${pct(x.rtp)}</td><td class="r">${pct(x.rtp_pre)}</td><td class="r">${sgn(x.ai_net)}</td><td class="r">${sgn(x.side || 0)}</td><td class="r">${sgn(x.house)}</td></tr>`).join('')}
      <tr class="tot"><td>合計</td><td></td><td class="r num">${fmt(T.rounds)}</td><td></td><td class="r num">${fmt(T.stake)}</td><td class="r num">${fmt(T.payout)}</td><td class="r num">${fmt(T.rake)}</td><td class="r">${pct(rtp)}</td><td class="r">${pct(rtpPre)}</td><td class="r">${sgn(T.ai_net)}</td><td class="r">${sgn(T.side)}</td><td class="r">${sgn(T.house)}</td></tr></table>`;
  rv.innerHTML = `
    <div class="card stats">
      <div class="stat"><div class="k">真人 RTP</div><div class="v">${pct(rtp)}</div><div class="hint">派彩 ÷ 押注（已扣抽水）</div></div>
      <div class="stat"><div class="k">真人押注</div><div class="v num">${fmt(T.stake)}</div><div class="hint">${fmt(T.rounds)} 局</div></div>
      <div class="stat"><div class="k">抽水</div><div class="v num">${fmt(T.rake)}</div></div>
      <div class="stat"><div class="k">平台收入</div><div class="v">${sgn(T.house)}</div><div class="hint">抽水＋系統玩家輸贏＋旁注輸贏（正數平台贏）</div></div>
    </div>
    <div class="card">${list}</div>
    ${d.xfer.length && !isDesk() ? `<div class="card">${d.xfer.map((x) => `<div class="item"><div class="main"><div class="name">${esc(x.shareholder || '—')}${x.code ? ` <span class="muted">${esc(x.code)}</span>` : ''}</div>
      <div class="sub">${fmt(x.bets)} 筆 · 真人之間轉交 ${sgn(x.pay)}（正數＝這條線付出）· 算莊家的部分 ${sgn(x.house)}</div></div></div>`).join('')}</div>` : ''}
    ${d.xfer.length && isDesk() ? `<div class="card"><table class="t"><tr><th>股東</th><th class="r">注單</th><th class="r">真人之間轉交（正數＝這條線付出）</th><th class="r">算莊家的部分</th></tr>
      ${d.xfer.map((x) => `<tr><td>${esc(x.shareholder || '—')}${x.code ? ` <span class="muted">${esc(x.code)}</span>` : ''}</td><td class="r num">${fmt(x.bets)}</td><td class="r">${sgn(x.pay)}</td><td class="r">${sgn(x.house)}</td></tr>`).join('')}</table></div>` : ''}
    <div class="hint">真人押注：真人放進桌上的錢（射龍門＝底注＋射輸、撞柱賠進底池的錢）。真人派彩：拿回來的錢，已扣抽水。真人 RTP＝派彩 ÷ 押注。系統玩家輸贏：補位玩家（用平台的錢）的輸贏，正數＝平台贏。平台收入＝抽水＋系統玩家輸贏。多種幣值混在一起時金額是點數直接相加。</div>`;
}
async function loadBets(rv) {
  const R = S.rep;
  const d = await api(`/bets?account=${R.account || ''}&from=${R.from}&to=${R.to}&user=${encodeURIComponent(R.user || '')}&no=${encodeURIComponent(R.no || '')}&page=${R.page}`);
  const P = (x) => { let det = {}; try { det = JSON.parse(x.detail); } catch {} return { ...x, detail: det }; };
  const s = d.summary, pages = Math.max(1, Math.ceil(s.n / d.size));
  rv.innerHTML = `
    <div class="crumbs">${R.account && R.account !== S.me.account.id ? `範圍：<b>${esc(d.account.username)}</b>（${esc(d.account.level_name)}）整條線 · <a href="#" id="allb">改看我整條線</a>` : '範圍：我整條線'}${R.user ? ` · 玩家 <b>${esc(R.user)}</b>` : ''}</div>
    <div class="card stats">
      <div class="stat"><div class="k">筆數</div><div class="v num">${fmt(s.n)}</div></div>
      <div class="stat"><div class="k">下注額</div><div class="v num">${fmt(s.stake)}</div></div>
      <div class="stat"><div class="k">會員輸贏</div><div class="v">${sgn(s.payout - s.stake)}</div></div>
    </div>
    <div class="card">${!d.items.length ? `<div class="center muted">${R.no ? '找不到這個注單號' : '這段期間沒有注單'}</div>` : !isDesk() ? d.items.map((x) => `
      <div class="item betrow" data-bet="${x.id}"><div class="main"><div class="name">${esc(x.game_name)} <span class="muted" style="font-size:12px;font-weight:400">${dt(x.created_at)}</span></div>
        <div class="sub">${esc(x.username)}（${esc(x.level_name)}）· 下注 <span class="num">${fmt(x.stake)}</span> · 派彩 <span class="num">${fmt(x.payout)}</span></div>
        <div class="sub">${esc(summary(P(x)))} · <span class="num">${esc(x.bet_no || '')}</span></div></div>
        <div class="acts" style="justify-content:center">${sgn(x.payout - x.stake)}</div></div>`).join('') : `<table class="t"><tr><th>時間</th><th>注單號</th><th>玩家</th><th>遊戲</th><th class="r">下注</th><th class="r">派彩</th><th class="r">輸贏</th><th>結果</th><th></th></tr>
      ${d.items.map((x) => `<tr class="betrow" data-bet="${x.id}"><td>${dt(x.created_at)}</td><td class="num">${esc(x.bet_no || '—')}</td><td>${esc(x.username)} <span class="muted">${esc(x.level_name)}</span></td><td>${esc(x.game_name)}</td>
        <td class="r num">${fmt(x.stake)}</td><td class="r num">${fmt(x.payout)}</td><td class="r">${sgn(x.payout - x.stake)}</td><td>${esc(summary(P(x)))}</td><td><button class="btn ghost sm">明細</button></td></tr>`).join('')}</table>`}</div>
    ${pages > 1 ? `<div class="row" style="justify-content:center;gap:10px;align-items:center"><button class="btn ghost sm" id="pp" ${R.page <= 1 ? 'disabled' : ''}>上一頁</button><span class="muted">${R.page} / ${pages}</span><button class="btn ghost sm" id="np" ${R.page >= pages ? 'disabled' : ''}>下一頁</button></div>` : ''}`;
  rv.querySelectorAll('[data-bet]').forEach((el) => el.onclick = () => openBet(el.dataset.bet));
  const all = document.getElementById('allb'); if (all) all.onclick = (e) => { e.preventDefault(); R.account = null; R.user = ''; viewRep(); };
  const pp = document.getElementById('pp'); if (pp) pp.onclick = () => { R.page--; viewRep(); };
  const np = document.getElementById('np'); if (np) np.onclick = () => { R.page++; viewRep(); };
}

// 注單明細（盤面每一步、下注前後餘額；NEON CITY 可重播）
async function openBet(id) {
  openModal('<h2>注單明細</h2><div id="bdv" class="center muted">載入中…</div>');
  try { const d = await api('/bet/' + id); document.getElementById('bdv').className = ''; document.getElementById('bdv').innerHTML = detailHtml(d.bet); }
  catch (e) { document.getElementById('bdv').textContent = e.message; }
}

// ---------- 紀錄 ----------
const OP_NAME = { create_account: '開帳號', give_credit: '給額度', take_credit: '收回額度', update_settings: '改設定', set_status: '改狀態', reset_password: '重設密碼', change_password: '改自己密碼', set_fx: '改匯率', set_game_switch: '開關遊戲', set_game_rtp: '設定 RTP', set_lobby: '大廳設定', preview_lobby: '預覽前台', register: '推薦註冊', approve_account: '通過註冊', reject_account: '拒絕註冊' };
// 操作日誌的內容翻成白話（原本存的是程式用的資料）
const ST_NAME = { active: '正常', nobet: '停押', frozen: '凍結', disabled: '停用', pending: '待審核' };
const SET_NAME = { nickname: '暱稱', note: '備註', share_pct: '占成', rates: '退水', currency: '幣別', unit_value: '幣值', ip_lock: '綁定國家 IP', ip_countries: '可登入地區', code: '代號' };
function ratesText(r) { if (!r || typeof r !== 'object') return ''; const cats = (S.me && S.me.game_cats) || []; return cats.filter((c) => r[c.id] != null).map((c) => `${c.name} ${r[c.id]}%`).join('、'); }
function setVal(k, v) {
  if (k === 'share_pct') return v + '%';
  if (k === 'rates') return ratesText(v);
  if (k === 'ip_lock') return v ? '開' : '關';
  if (k === 'currency') { const c = CURS.find((x) => x[0] === v); return c ? c[1] : String(v); }
  if (v === '' || v == null) return '（空白）';
  return String(v);
}
function opText(r) {
  let d = {}; try { d = JSON.parse(r.detail || '{}') || {}; } catch {}
  const memo = d.memo ? `（備註：${esc(d.memo)}）` : '';
  switch (r.action) {
    case 'create_account': return [`開${esc(d.level || '')}帳號，上線 ${esc(d.parent || '')}`, d.share ? `占成 ${d.share}%` : '', d.credit ? `給額度 ${fmt(d.credit)}` : '', d.rates ? `退水 ${esc(ratesText(d.rates))}` : '', d.code ? `代號 ${esc(d.code)}` : '', d.currency ? `幣別 ${esc(setVal('currency', d.currency))}` : '', d.unit_value != null ? `1 點 = ${d.unit_value}` : ''].filter(Boolean).join('，');
    case 'give_credit': return `從 ${esc(d.parent || '上線')} 撥 ${fmt(d.amount)} 點過去${memo}`;
    case 'take_credit': return `收回 ${fmt(Math.abs(d.amount))} 點到 ${esc(d.parent || '上線')}${memo}`;
    case 'update_settings': { const t = Object.entries(d).map(([k, v]) => `${SET_NAME[k] || esc(k)}改成 ${esc(setVal(k, v))}`); return t.length ? t.join('，') : ''; }
    case 'set_status': return `狀態從「${ST_NAME[d.from] || esc(d.from || '')}」改成「${ST_NAME[d.to] || esc(d.to || '')}」`;
    case 'set_lobby': return d.game ? `${esc(d.game)} 標籤改成 ${esc(d.tag || '')}${d.until ? `（到 ${esc(d.until)}）` : ''}` : `熱門推薦改成 ${esc(String(d.hot ?? ''))}${typeof d.hot === 'number' ? ' 款' : ''}`;
    case 'set_game_switch': return `${esc(d.game || '')}${d.off ? ' 關閉維護' : ' 重新開放'}`;
    case 'set_game_rtp': return `${esc(d.game || '')} RTP ${d.target == null ? '恢復成遊戲原本的數字' : '設成 ' + d.target + '%'}`;
    case 'register': return `用推薦帳號 ${esc(d.parent || '')} 註冊${esc(d.level || '')} ${esc(d.username || '')}，等審核`;
    case 'approve_account': return `通過 ${esc(d.username || '')} 的註冊`;
    case 'reject_account': return `拒絕 ${esc(d.username || '')} 的註冊${d.deleted ? '（帳號已刪除）' : '（帳號已停用）'}`;
    case 'set_fx': return Object.entries(d).map(([k, v]) => `${esc(setVal('currency', k))} 1 = 台幣 ${v}`).join('，');
    default: return '';
  }
}
async function viewLog() {
  const v = document.getElementById('view');
  const showOp = S.me.account.level < 4; // 會員、好友不看操作日誌
  v.innerHTML = `<h2>額度紀錄</h2><div class="hint" style="margin:-4px 0 8px">上下線之間的轉入、轉出。每一注的下注和派彩請到「報表注單」看。</div><div class="card" id="cl">載入中…</div>${showOp ? '<h2>操作日誌</h2><div class="card" id="ol">載入中…</div>' : ''}`;
  loadCreditLog(null, document.getElementById('cl'));
  if (!showOp) return;
  try {
    const d = await api('/op-log');
    document.getElementById('ol').innerHTML = d.items.length ? `<table class="t"><tr><th>時間</th><th>誰</th><th>做了什麼</th><th>對象</th></tr>${d.items.map((r) => { const t = opText(r); return `
      <tr><td>${dt(r.created_at)}</td><td>${esc(r.operator_name)}</td><td>${OP_NAME[r.action] || esc(r.action)}${t ? `<div class="hint">${t}</div>` : ''}</td><td>${esc(r.target_name || '')}</td></tr>`; }).join('')}</table>` : '還沒有紀錄';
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
    </div>
    ${m.can_refer ? `<div class="card"><h3 style="margin:0 0 6px">推薦朋友註冊</h3>
      <div class="muted" style="font-size:13px">朋友用這個連結註冊，會掛在你底下成為${esc(m.child_level_name)}。你按「通過」後他才能登入，額度要你撥給他。</div>
      <div class="row" style="margin-top:10px"><input id="refUrl" readonly value="${esc(location.origin + '/?ref=' + encodeURIComponent(a.username))}"><button class="btn" id="refCp" style="flex:0 0 auto">複製</button></div>
      <div class="hint">推薦帳號：${esc(a.username)}</div></div>` : ''}`;
  const rc = document.getElementById('refCp');
  if (rc) rc.onclick = async () => { const el = document.getElementById('refUrl'); try { await navigator.clipboard.writeText(el.value); } catch { el.select(); document.execCommand('copy'); } toast('已複製推薦連結'); };
  document.getElementById('cp').onclick = () => renderChangePw(false);
  document.getElementById('lo').onclick = logout;
  if (a.level === 0) { viewLobbyCfg(); viewSwitch(); viewRtp(); viewFx(); }
}
// 大股東：每款遊戲的 RTP。空白＝用遊戲原本的數字；上限寫死在伺服器，這裡改不了
function viewRtp() {
  const box = document.createElement('div'); box.className = 'card'; box.id = 'rtpCard'; document.getElementById('view').appendChild(box);
  const load = async (note, noteId) => {
    let d; try { d = await api('/game-rtp'); } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    box.innerHTML = `<h3 style="margin:0 0 4px">遊戲 RTP</h3>
      <div class="muted" style="font-size:13px;line-height:1.5">RTP＝長期下來回給玩家的比例。空白＝用遊戲原本的數字；填了就把這款的主遊戲和購買免費遊戲都調到這個數字。可設定範圍 ${d.min}%～${d.max}%（寫死在系統裡，後台改不了；娃娃機最低 80%）。大約 10 秒內生效，只影響之後的每一注。系統會參考每款遊戲本月的實際 RTP，自動往目標拉（沒設＝往遊戲原本的數字拉），讓每個月都不會偏太多。</div>
      <div style="margin-top:10px">${d.items.map((x) => `
        <div class="rtprow" data-rtp-row="${esc(x.id)}" style="padding:10px 0;border-top:1px solid var(--line, rgba(128,128,128,.25))">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div style="flex:1;min-width:120px;font-weight:700">${esc(x.name)}</div>
            <span style="font-size:13px;color:${x.target ? 'var(--warn, #e0a030)' : 'var(--ok, #3fb37f)'}" data-rtp-now>${x.target ? `現在：${x.target}%` : '現在：原本的數字'}</span>
            <span style="display:flex;align-items:center;gap:8px;flex:none;margin-left:auto">
              <input name="rtp_${esc(x.id)}" inputmode="decimal" placeholder="原本" value="${x.target || ''}" style="width:74px;flex:none">
              <span class="muted" style="flex:none">%</span>
              <button class="btn" data-rtp="${esc(x.id)}" style="flex:none;width:auto;padding:6px 14px;font-size:13px">儲存</button>
            </span>
          </div>
          <div class="muted" style="font-size:12px;margin-top:4px;line-height:1.5">原本：${x.modes.map((m) => `${esc(m.name)} ${m.rtp}%`.replace('」 ', '」')).join('、')}。可設定 ${x.min}%～${x.max}%。<br>本月實際：${x.month && x.month.rtp != null ? `${x.month.rtp}%（下注 ${x.month.stake.toLocaleString()}、派彩 ${x.month.payout.toLocaleString()}，台幣計）` : '本月還沒有人玩'}</div>
          <div class="rtpmsg" style="font-size:13px;margin-top:2px;color:var(--warn, #e0a030)">${noteId === x.id ? esc(note || '') : ''}</div>
        </div>`).join('')}</div>`;
    box.querySelectorAll('[data-rtp]').forEach((b) => b.onclick = async () => {
      const id = b.dataset.rtp, v = box.querySelector(`[name="rtp_${id}"]`).value.trim();
      b.disabled = true;
      try { await api('/game-rtp', { game_id: id, target: v === '' ? null : v }); await load(v === '' ? '已改回原本的數字' : '已儲存', id); }
      catch (e) { b.disabled = false; box.querySelector(`[data-rtp-row="${id}"] .rtpmsg`).textContent = e.message; }
    });
  };
  load();
}
// 大股東：大廳設定。熱門推薦選哪幾款（照順序）、每款的 HOT／NEW 標籤與到期日
function viewLobbyCfg() {
  const box = document.createElement('div'); box.className = 'card'; box.id = 'lcCard'; document.getElementById('view').appendChild(box);
  const TAGN = { hot: 'HOT', new: 'NEW', '': '不顯示' };
  const load = async (note) => {
    let d; try { d = await api('/lobby-cfg'); } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const name = Object.fromEntries(d.items.map((x) => [x.id, x.name]));
    let pick = d.hot ? [...d.hot] : [...d.default_hot];
    const chips = () => pick.length ? pick.map((id, i) => `<span class="lcchip" style="display:inline-flex;align-items:center;gap:4px;margin:0 6px 6px 0;padding:5px 6px 5px 10px;border-radius:99px;border:1px solid var(--line, rgba(128,128,128,.35));font-size:13px">
        <b style="color:var(--warn, #e0a030)">${i + 1}</b> ${esc(name[id] || id)}
        <button class="btn ghost" data-mv="${i}" data-d="-1" title="往前" style="width:auto;padding:0 6px;font-size:12px">←</button>
        <button class="btn ghost" data-mv="${i}" data-d="1" title="往後" style="width:auto;padding:0 6px;font-size:12px">→</button>
        <button class="btn ghost" data-rm="${i}" title="拿掉" style="width:auto;padding:0 6px;font-size:12px">✕</button></span>`).join('') : '<span class="muted" style="font-size:13px">還沒選，熱門推薦會整區不顯示</span>';
    box.innerHTML = `<h3 style="margin:0 0 4px">大廳設定</h3>
      <div class="muted" style="font-size:13px;line-height:1.5">大約 10 秒內生效。</div>
      <h4 style="margin:14px 0 6px">熱門推薦（照順序顯示）</h4>
      <div class="muted" style="font-size:13px;margin-bottom:8px">${d.hot ? '目前：你選的' : '目前：預設（有 HOT 標籤的＋多人遊戲）'}</div>
      <div id="lcChips">${chips()}</div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px">
        <select id="lcAdd" style="flex:1;min-width:160px"><option value="">＋ 加入一款…</option>${d.items.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>
        <button class="btn" id="lcSave" style="width:auto;padding:6px 14px;font-size:13px">儲存熱門推薦</button>
        ${d.hot ? '<button class="btn ghost" id="lcDef" style="width:auto;padding:6px 14px;font-size:13px">改回預設</button>' : ''}
        <span class="muted" id="lcMsg" style="font-size:13px">${esc(note || '')}</span>
      </div>
      <h4 style="margin:18px 0 6px">HOT／NEW 標籤</h4>
      <div class="muted" style="font-size:13px;line-height:1.5">日期＝顯示到那天為止（台北時間），空白＝一直顯示。</div>
      <div style="margin-top:6px">${d.items.map((x) => `
        <div data-tag-row="${esc(x.id)}" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--line, rgba(128,128,128,.25))">
          <div style="flex:1;min-width:110px;font-weight:700">${esc(x.name)}</div>
          <span style="font-size:12px;color:${x.now ? 'var(--warn, #e0a030)' : 'var(--muted, #888)'}">現在：${x.now ? TAGN[x.now] : '沒標籤'}${x.custom && x.tag && x.until ? `（到 ${esc(x.until)}）` : ''}${x.custom && x.tag && x.until && x.until < d.today ? '・已過期' : ''}</span>
          <span style="display:flex;gap:6px;align-items:center;margin-left:auto;flex:none">
            <select name="tg" style="width:auto">${['hot', 'new', ''].map((t) => `<option value="${t}"${x.tag === t ? ' selected' : ''}>${TAGN[t]}</option>`).join('')}</select>
            <input name="until" type="date" value="${esc(x.until || '')}" style="width:auto">
            <button class="btn" data-tag="${esc(x.id)}" style="width:auto;padding:6px 12px;font-size:13px">儲存</button>
          </span>
        </div>`).join('')}</div>`;
    const redraw = () => { box.querySelector('#lcChips').innerHTML = chips(); bindChips(); };
    const bindChips = () => {
      box.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => { const i = +b.dataset.mv, j = i + +b.dataset.d; if (j < 0 || j >= pick.length) return; [pick[i], pick[j]] = [pick[j], pick[i]]; redraw(); });
      box.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { pick.splice(+b.dataset.rm, 1); redraw(); });
    };
    bindChips();
    box.querySelector('#lcAdd').onchange = (e) => { const v = e.target.value; e.target.value = ''; if (v && !pick.includes(v)) { pick.push(v); redraw(); } };
    box.querySelector('#lcSave').onclick = async () => { try { await api('/lobby-cfg', { hot: pick }); await load('熱門推薦已儲存'); } catch (e) { toast(e.message, true); } };
    const def = box.querySelector('#lcDef'); if (def) def.onclick = async () => { try { await api('/lobby-cfg', { hot: null }); await load('已改回預設'); } catch (e) { toast(e.message, true); } };
    box.querySelectorAll('[data-tag]').forEach((b) => b.onclick = async () => {
      const row = box.querySelector(`[data-tag-row="${b.dataset.tag}"]`);
      try { await api('/lobby-cfg', { tag: { id: b.dataset.tag, tag: row.querySelector('[name=tg]').value, until: row.querySelector('[name=until]').value || null } }); toast('標籤已儲存'); await load(); }
      catch (e) { toast(e.message, true); }
    });
  };
  load();
}
// 大股東：遊戲開關。關掉＝維護中，玩家不能進這款、不能下新的一注；已經成立的注單不受影響
function viewSwitch() {
  const box = document.createElement('div'); box.className = 'card'; box.id = 'swCard'; document.getElementById('view').appendChild(box);
  const load = async () => {
    let d; try { d = await api('/game-switch'); } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const allOff = d.items[0].off;
    box.innerHTML = `<h3 style="margin:0 0 4px">遊戲開關</h3>
      <div class="muted" style="font-size:13px;line-height:1.5">關掉的遊戲會顯示「維護中」，玩家不能進、不能下新的一注，已經成立的注單不受影響。大約 10 秒內生效。</div>
      <div style="margin-top:10px">${d.items.map((x, i) => { const off = x.off || (i > 0 && allOff); return `
        <div class="swrow" style="display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line, rgba(128,128,128,.25))">
          <div style="flex:1;min-width:0;${i === 0 ? 'font-weight:700' : ''}">${esc(x.name)}</div>
          <span style="font-size:13px;color:${off ? 'var(--warn, #e0a030)' : 'var(--ok, #3fb37f)'}">${off ? (x.off ? '維護中' : '維護中（全部關閉）') : '開放中'}</span>
          <button class="btn ${x.off ? '' : 'ghost'}" data-sw="${esc(x.id)}" data-off="${x.off ? 0 : 1}" style="flex:none;width:auto;padding:6px 14px;font-size:13px">${x.off ? '重新開放' : '關閉維護'}</button>
        </div>`; }).join('')}</div>`;
    box.querySelectorAll('[data-sw]').forEach((b) => b.onclick = async () => {
      b.disabled = true;
      try { await api('/game-switch', { game_id: b.dataset.sw, off: b.dataset.off === '1' }); } catch (e) { toast(e.message, true); }
      await load();
    });
  };
  load();
}
// 大股東：匯率表。限紅以台幣為基準，其他幣別的股東線照這張表換成接近的整齊數字
async function viewFx() {
  const box = document.createElement('div'); box.className = 'card'; box.id = 'fxCard'; document.getElementById('view').appendChild(box);
  const load = async (note) => {
    let d; try { d = await api('/fx'); } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const n = (v) => (Math.round(v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
    box.innerHTML = `<h3 style="margin:0 0 4px">其他幣別的限紅</h3>
      <div class="muted" style="font-size:13px;line-height:1.5">限紅以台幣為準：一注 ${n(d.base.bets[0])}～${n(d.base.maxBet)}、購買免費遊戲最高 ${n(d.base.maxBuy)}。其他幣別照下面的匯率換成接近的整齊數字。下表是「1 點＝1 單位該幣別」時的結果；股東的幣值不是 1 時，會再照幣值換算。</div>
      <div class="tblwrap" style="margin-top:10px;overflow-x:auto"><table class="tbl" style="width:100%;font-size:13px"><thead><tr><th style="text-align:left">幣別</th><th style="text-align:left">1 單位＝台幣</th><th style="text-align:right">一注</th><th style="text-align:right">購買最高</th></tr></thead><tbody>
      ${d.items.map((x) => `<tr><td>${esc(x.name)}<div class="muted" style="font-size:11px">${x.id}</div></td>
        <td>${x.id === 'TWD' ? '1（基準）' : `<input name="fx_${x.id}" inputmode="decimal" value="${x.twd}" style="width:96px">`}</td>
        <td style="text-align:right;white-space:nowrap">${n(x.min_bet)}～${n(x.max_bet)}</td><td style="text-align:right;white-space:nowrap">${n(x.max_buy)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="row" style="margin-top:12px;align-items:center"><button class="btn" id="fxSave">儲存匯率</button><span class="muted" id="fxMsg" style="font-size:13px">${esc(note || '')}</span></div>`;
    box.querySelector('#fxSave').onclick = async () => {
      const rates = {}; for (const x of d.items) { const el = box.querySelector(`[name=fx_${x.id}]`); if (el && Number(el.value) !== x.twd) rates[x.id] = el.value; }
      const msg = box.querySelector('#fxMsg');
      if (!Object.keys(rates).length) { msg.textContent = '沒有改動'; return; }
      try { await api('/fx', { rates }); await load('已儲存，一分鐘內生效'); } catch (e) { msg.textContent = e.message; }
    };
  };
  await load();
}

let lastDesk = isDesk();
window.addEventListener('resize', () => { if (isDesk() !== lastDesk) { lastDesk = isDesk(); if (S.me && !S.preview && S.tab === 'down') viewDown(); if (S.me && !S.preview && S.tab === 'rep') viewRep(); } });

boot().then(() => { if (!S.me) { if (REF_IN_URL) renderRegister(REF_IN_URL); else renderLogin(); } });
