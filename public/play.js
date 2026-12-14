// 遊戲分頁：/play?g=<遊戲 id>。向伺服器要一次進遊戲的憑證，把遊戲放進下面的框；「注單」面板蓋在遊戲上面，遊戲不關。
import { summary, detailHtml, DETAIL_CSS } from '/betdetail.js?v=11';
document.head.insertAdjacentHTML('beforeend', `<style>${DETAIL_CSS}</style>`);
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const GAME = q.get('g') || '';
const TZ = 8 * 3600e3; // 一律用台北時間切日
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const sgn = (n) => { n = Math.round(n * 100) / 100; return `<span class="${n > 0 ? 'win' : n < 0 ? 'lose' : 'even'} num">${n > 0 ? '+' : ''}${fmt(n)}</span>`; };
const day = (back) => new Date(Date.now() + TZ - back * 86400e3).toISOString().slice(0, 10);
const tw = (ts, full) => new Date(ts * 1000 + TZ).toISOString().slice(full ? 0 : 11, 19).replace('T', ' ');

let token = '', gameName = '', dead = false;
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('hc-game') : null;

async function api(path, body) {
  const r = await fetch('/api' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ ok: false, message: '連線失敗' }));
  if (!d.ok) { const e = new Error(d.message || '發生錯誤'); e.status = r.status; e.code = d.code; throw e; }
  return d;
}

function cover(msg, acts) {
  $('cmsg').textContent = msg;
  $('cacts').innerHTML = (acts || []).map((a, i) => a.href ? `<a class="pbtn ${a.gold ? 'gold' : ''}" href="${a.href}">${esc(a.text)}</a>` : `<button class="pbtn ${a.gold ? 'gold' : ''}" data-i="${i}">${esc(a.text)}</button>`).join('');
  $('cacts').querySelectorAll('[data-i]').forEach((b) => b.onclick = acts[+b.dataset.i].fn);
  $('cover').classList.remove('hidden');
}
// 從大廳開出來的分頁：關掉自己就回到大廳那一頁；不是的話才在這裡開大廳
const toLobby = { text: '回大廳', fn: () => { if (window.opener && !window.opener.closed) { try { window.opener.focus(); } catch {} window.close(); } setTimeout(() => { location.href = '/'; }, 150); } };

async function launch() {
  dead = false;
  cover('載入中…');
  try {
    const d = await api('/game/launch', { game_id: GAME });
    token = d.token; gameName = d.name;
    $('gname').textContent = d.name; document.title = d.name + ' · 豪彩城';
    $('gf').src = d.url;
    $('betsBtn').disabled = false;
    $('cover').classList.add('hidden');
    if (bc) bc.postMessage({ game: GAME, token });
  } catch (e) {
    $('gname').textContent = '豪彩城';
    if (e.status === 401) cover('請先登入，再從大廳進遊戲。', [{ text: '去登入', href: '/', gold: true }]);
    else cover(e.message, [{ text: '再試一次', fn: launch, gold: true }, toLobby]);
  }
}

// 這個視窗的憑證失效了（同一款遊戲在別的視窗或裝置重開、帳號被停用、登入過期）：停掉遊戲，讓玩家選要不要在這裡接著玩
function kill(msg, again) {
  if (dead) return;
  dead = true; closePanel();
  $('gf').src = 'about:blank';
  cover(msg, [{ text: again || '在這裡繼續玩', fn: launch, gold: true }, toLobby]);
}
async function check() {
  if (dead || !token || document.visibilityState !== 'visible') return;
  try { const d = await api('/game/alive', { token }); if (d.maint) kill((gameName || '這款遊戲') + ' 維護中，請稍後再來。', '再試一次'); else if (!d.alive) kill('這款遊戲已在其他視窗開啟。'); }
  catch (e) { if (e.status === 401 || e.status === 403) { dead = true; closePanel(); $('gf').src = 'about:blank'; cover(e.status === 401 ? '這個帳號已在其他裝置登入，或登入已過期，請重新登入。' : e.message, [{ text: '去登入', href: '/', gold: true }]); } }
}
if (bc) bc.onmessage = (e) => { if (e.data && e.data.game === GAME && e.data.token !== token && token) kill('這款遊戲已在其他視窗開啟。'); };
document.addEventListener('visibilitychange', check);
window.addEventListener('focus', check);
setInterval(check, 60000);
window.addEventListener('message', (e) => { if (e.data === 'dopeslot-close') { window.close(); setTimeout(() => { location.href = '/'; }, 200); } });

// ---------- 注單面板 ----------
const P = { scope: 'this', back: '0', page: 1, n: 0, loading: false };
function rowHtml(x) {
  let det = {}; try { det = JSON.parse(x.detail || '{}'); } catch {}
  const X = { ...x, detail: det }, wl = x.payout - x.stake;
  return `<div class="bet" data-bet="${x.id}">
    <div class="r1"><span class="t">${P.back === '0' ? tw(x.created_at) : tw(x.created_at, true).slice(5)}</span>${P.scope === 'all' ? `<span class="g">${esc(x.game_name)}</span>` : ''}<span class="wl">${sgn(wl)}</span></div>
    <div class="r2">下注 <span class="num">${fmt(x.stake)}</span> · 派彩 <span class="num">${fmt(x.payout)}</span> · ${esc(summary(X))}</div>
    <div class="r2 no">${esc(x.bet_no || '')}</div>
    <div class="more"></div></div>`;
}
async function loadBets(reset) {
  if (P.loading) return;
  P.loading = true;
  const list = $('plist');
  if (reset) { P.page = 1; list.innerHTML = '<div class="pmsg">載入中…</div>'; }
  const back = +P.back, from = back > 1 ? day(back - 1) : day(back), to = back > 1 ? day(0) : day(back);
  try {
    const d = await api(`/bets?mine=1&from=${from}&to=${to}&page=${P.page}${P.scope === 'this' ? '&game=' + encodeURIComponent(GAME) : ''}`);
    const s = d.summary;
    $('pstats').innerHTML = `<div class="st"><div class="k">筆數</div><div class="v num">${fmt(s.n)}</div></div><div class="st"><div class="k">下注</div><div class="v num">${fmt(s.stake)}</div></div><div class="st"><div class="k">輸贏</div><div class="v">${sgn(s.payout - s.stake)}</div></div>`;
    if (reset) list.innerHTML = '';
    const old = list.querySelector('.pmore'); if (old) old.remove();
    if (!d.items.length && P.page === 1) list.innerHTML = `<div class="pmsg">${P.scope === 'this' ? '這款遊戲' : ''}這段時間沒有注單</div>`;
    list.insertAdjacentHTML('beforeend', d.items.map(rowHtml).join(''));
    if (P.page * d.size < s.n) {
      list.insertAdjacentHTML('beforeend', '<button class="pbtn pmore">看更早的注單</button>');
      list.querySelector('.pmore').onclick = () => { P.page++; loadBets(false); };
    }
  } catch (e) { list.innerHTML = `<div class="pmsg">${esc(e.message)}</div>`; }
  P.loading = false;
}
function setSeg(id, v) { $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === v)); }
// 每次打開都回到「這款遊戲、今天」，最新的一筆在最上面
function openPanel() { P.scope = 'this'; P.back = '0'; setSeg('segGame', 'this'); setSeg('segDay', '0'); $('panel').classList.remove('hidden'); loadBets(true); }
function closePanel() { $('panel').classList.add('hidden'); }
$('betsBtn').onclick = () => $('panel').classList.contains('hidden') ? openPanel() : closePanel();
$('pclose').onclick = closePanel;
// 點一筆：展開這一局的完整明細（第一次點才去拿）
$('plist').addEventListener('click', async (e) => {
  if (e.target.closest('a')) return;
  const b = e.target.closest('[data-bet]'); if (!b) return;
  const more = b.querySelector('.more');
  if (b.classList.toggle('open') && !more.dataset.ok) {
    more.textContent = '載入中…';
    try { const d = await api('/bet/' + b.dataset.bet); more.innerHTML = detailHtml(d.bet); more.dataset.ok = '1'; } catch (err) { more.textContent = err.message; }
  }
});
for (const [id, key] of [['segGame', 'scope'], ['segDay', 'back']]) {
  $(id).querySelectorAll('button').forEach((b) => b.onclick = () => {
    $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    P[key] = b.dataset.v; loadBets(true);
  });
}

// 重播模式：/play?r=<注單 id>，用遊戲本身的重播畫面把那一局再播一次，不扣額度
async function replay(id) {
  $('betsBtn').classList.add('hidden');
  try {
    const d = await api('/bet/' + id);
    if (!d.bet.replay) return cover('這筆注單沒有重播，可以在注單明細看每一步的盤面。', [toLobby]);
    dead = true; // 重播不需要檢查視窗是否有效
    $('gname').textContent = '重播 · ' + (d.bet.bet_no || ''); document.title = '重播 ' + (d.bet.bet_no || '') + ' · 豪彩城';
    $('gf').src = d.bet.replay; $('cover').classList.add('hidden');
  } catch (e) { cover(e.status === 401 ? '請先登入，才能看重播。' : e.message, [e.status === 401 ? { text: '去登入', href: '/', gold: true } : toLobby]); }
}
if (q.get('s') === '1') $('back').classList.remove('hidden'); // 瀏覽器擋新分頁、改在原頁開的時候才給「回大廳」
if (q.get('r')) replay(q.get('r')); else if (!GAME) cover('沒有指定遊戲。', [toLobby]); else launch();
