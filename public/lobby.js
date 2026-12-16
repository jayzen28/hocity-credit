// 豪彩城 信用版 — 遊戲大廳（2026-12-15 重新設計）
// 主打輪播 → 分類列＋搜尋＋額度（黏在上面）  → 最近玩過 → 熱門推薦 → 各分類
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 主打輪播：有在大廳裡的才會出現，順序照這裡
const lineHtml = t => String(t).split('，').map((x, i, a) => `<span class="hs-ln">${esc(x)}${i < a.length - 1 ? '，' : ''}</span>`).join('');
const HERO = [
  { id: 'neon-city', eyebrow: '老虎機 · 最新', line: '搶劫金庫不用冒險，最高 10,000 倍贏翻天', banner: '/banners/neon.jpg', pos: 'right 0%' },
  { id: 'mp-shelongmen', eyebrow: '多人連線 · 真人同桌', line: '真人同桌比膽量，射進龍門整池清', banner: '/banners/sl.jpg' }, // banner：全幅橫圖（主體放右邊、左邊暗給文字）；pos：電腦版上下裁切的位置
  { id: 'fortune-gods-vault', eyebrow: '老虎機 · 熱門', line: '財神親手開金庫，一轉就能變大富', banner: '/banners/fgv.jpg', pos: 'right 55%' },
  { id: 'night-market-tycoon', eyebrow: '老虎機 · 熱門', line: '珍奶雞排連環消，倍數越滾越逍遙', banner: '/banners/nmt.jpg' },
  { id: 'dope-derby', eyebrow: '賽馬 · 每場即時開跑', line: '24 小時正宗港式賽馬，馬經推薦 × 冷門 500 高倍', banner: '/banners/derby.jpg' },
];
const RECENT_KEY = 'hcc_recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } };
const pushRecent = (id) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 10))); } catch {} };

// 分類圖示（線條 SVG，跟文字同色）
const IC = {
  all: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  hot: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.8 1.2 2.8 2.2 3C10.5 9 11 6 12 3z"/>',
  recent: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  0: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M9 5v14M15 5v14"/><path d="M5.8 12h1.4M11.3 12h1.4M16.8 12h1.4"/>',
  1: '<path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4z"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  2: '<rect x="4" y="5" width="10" height="14" rx="1.8" transform="rotate(-8 9 12)"/><rect x="10" y="5" width="10" height="14" rx="1.8" transform="rotate(8 15 12)"/>',
  3: '<path d="M4 19c1-4 3-6 6-7l-1-4 3 1 2-3 1 4c2 1 4 3 5 9"/><path d="M4 19h16"/>',
  4: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>',
  5: '<circle cx="8" cy="9" r="3"/><circle cx="16.5" cy="9" r="3"/><path d="M3 19c.5-3 2.5-5 5-5s4.5 2 5 5M11.5 19c.5-3 2.5-5 5-5s4.5 2 5 5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || ''}</svg>`;

const isMulti = (g) => g.cat === 5 || (g.also || []).includes(5);
const imgs = (g, cls = '') => `<img class="lt-bg${cls}" src="${esc(g.tile)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">${g.art ? `<img class="lt-art" src="${esc(g.art)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}`;

function tile(g, cats) {
  const off = !g.live || g.maint;
  const badge = g.maint ? '<span class="lt-state">維護中</span>' : !g.live ? '<span class="lt-state">即將開放</span>' : '';
  const tag = (g.tag === 'hot' ? '<span class="lt-tag hot">HOT</span>' : g.tag === 'new' ? '<span class="lt-tag new">NEW</span>' : '') + (isMulti(g) ? '<span class="lt-tag multi"><i></i>多人</span>' : '');
  return `<button class="lt${off ? ' off' : ''}" data-game="${esc(g.id)}"${g.maint ? ' data-maint="1"' : ''} data-q="${esc((g.name + ' ' + (g.en || '')).toLowerCase())}">
    <span class="lt-pic" style="background-color:${esc(g.color || '#1a1015')}">${imgs(g)}${tag}${badge}<span class="lt-play">${icon('play')}</span></span>
    <span class="lt-cap"><b>${esc(g.name)}</b><small>${esc(cats[g.cat] || '')}</small></span>
  </button>`;
}

export function lobbySkeleton() {
  return `<div class="lby"><div class="lby-hero sk"></div><div class="lby-grid">${'<div class="lt sk"><span class="lt-pic"></span><span class="lt-cap"><b>&nbsp;</b></span></div>'.repeat(10)}</div></div>`;
}

export function lobbyHtml(d, { fmt, money }) {
  const line = d.line, cats = d.cats, games = d.games;
  const byId = Object.fromEntries(games.map((g) => [g.id, g]));
  const heroes = HERO.filter((h) => byId[h.id] && byId[h.id].live && !byId[h.id].maint);
  const rc = recent().map((id) => byId[id]).filter(Boolean);
  // 熱門推薦：大股東在後台選的（照順序）；沒選就照 HOT 標籤＋多人遊戲
  const hot = Array.isArray(d.hot) ? d.hot.map((id) => byId[id]).filter((g) => g && g.live && !g.maint) : games.filter((g) => g.live && !g.maint && (g.tag === 'hot' || isMulti(g)));
  const tabs = [['all', '全部'], ...(rc.length ? [['recent', '最近玩過']] : []), ['hot', '熱門'], ...cats.map((c, i) => [String(i), c]).filter(([i]) => games.some((g) => g.cat === +i || (g.also || []).includes(+i)))];
  const sec = (k, title, list, rail) => list.length ? `<section class="lby-sec" data-sec="${k}">
      <div class="lby-h"><span class="ico">${icon(k)}</span><h3>${esc(title)}</h3><span class="n">${list.length}</span></div>
      <div class="${rail ? 'lby-rail' + (list.length <= 4 ? ' few' : '') : 'lby-grid'}" style="--n:${list.length}">${list.map((g) => tile(g, cats)).join('')}</div></section>` : '';
  return `<div class="lby">
    ${heroes.length ? `<div class="lby-hero" id="lbyHero">
      ${heroes.map((h, i) => { const g = byId[h.id]; return h.banner ? `<div class="hs full${i === 0 ? ' on' : ''}" data-i="${i}" data-game="${esc(g.id)}">
        <div class="hs-full" style="background-image:url('${esc(h.banner)}')${h.pos ? `;background-position:${esc(h.pos)}` : ''}"></div>
        <div class="hs-txt"><span class="hs-eye">${esc(h.eyebrow)}</span><h2>${esc(g.name)}</h2><p>${lineHtml(h.line)}</p>
          <button class="hs-go" data-game="${esc(g.id)}">${icon('play')}立即開玩</button></div>
      </div>` : `<div class="hs${i === 0 ? ' on' : ''}" data-i="${i}">
        <div class="hs-bg" style="background-image:url('${esc(g.tile)}')"></div>
        <div class="hs-txt"><span class="hs-eye">${esc(h.eyebrow)}</span><h2>${esc(g.name)}</h2><p>${lineHtml(h.line)}</p>
          <button class="hs-go" data-game="${esc(g.id)}">${icon('play')}立即開玩</button></div>
        <div class="hs-card" data-game="${esc(g.id)}" style="background-color:${esc(g.color || '#1a1015')}">${imgs(g)}</div>
      </div>`; }).join('')}
      ${heroes.length > 1 ? `<div class="hs-dots">${heroes.map((_, i) => `<button data-dot="${i}" class="${i === 0 ? 'on' : ''}" aria-label="第 ${i + 1} 張"></button>`).join('')}</div>` : ''}
    </div>` : ''}

    ${d.eff_status === 'nobet' ? '<div class="lby-warn">帳號停押中，暫時不能下注。</div>' : ''}

    <div class="lby-bar">
      <div class="lby-tabs" id="lbyTabs">${tabs.map(([k, n], i) => `<button data-cat="${k}" class="${i === 0 ? 'on' : ''}">${icon(k)}<span>${esc(n)}</span></button>`).join('')}</div>
      <label class="lby-search">${icon('search')}<input id="lbyQ" type="search" placeholder="搜尋遊戲" autocomplete="off"></label>
      <div class="lby-wallet" title="${esc(line && line.currency ? `幣別 ${line.currency_name || '—'}，1 點 = ${line.unit_value ?? '—'}` : '可用額度')}">
        <div class="w-main"><span class="w-k">可用額度</span><span class="w-v num" id="lobbyBal">${fmt(d.account.balance)}</span><span class="w-sub hint">${money(d.account.balance, line)}</span></div>
        <button class="w-ref" id="lbyRef" title="更新額度" aria-label="更新額度">${icon('refresh')}</button>
      </div>
    </div>

    <div id="lbyBody">
      ${sec('recent', '最近玩過', rc, true)}
      ${sec('hot', '熱門推薦', hot, true)}
      ${cats.map((c, i) => sec(String(i), c, games.filter((g) => g.cat === i || (g.also || []).includes(i)), false)).join('')}
      <div class="lby-empty hidden" id="lbyEmpty">找不到符合的遊戲</div>
    </div>
  </div>`;
}

let heroTimer = null;
export function bindLobby(root, { onPlay, onRefresh }) {
  const lby = root.querySelector('.lby'); if (!lby) return;
  // 分類列黏在上方列下面（預覽模式上面還多一條）
  // 不能用 offsetTop：上方列是 sticky，頁面捲動過再重畫時 offsetTop 會變成捲動距離，分類列就會黏在畫面中間
  const setTop = () => { const t = document.querySelector('.top'); if (t) lby.style.setProperty('--lb-top', Math.max(0, Math.round(t.getBoundingClientRect().bottom)) + 'px'); };
  setTop(); addEventListener('resize', setTop);
  // 進遊戲
  lby.addEventListener('click', (e) => {
    const b = e.target.closest('[data-game]'); if (!b) return;
    const id = b.dataset.game, t = lby.querySelector(`.lt[data-game="${CSS.escape(id)}"]`) || b;
    if (onPlay(id, t) !== false) pushRecent(id);
  });
  // 輪播：自動 6 秒、可點點點、手機可左右滑
  const hero = lby.querySelector('#lbyHero');
  clearInterval(heroTimer);
  if (hero) {
    const slides = [...hero.querySelectorAll('.hs')], dots = [...hero.querySelectorAll('[data-dot]')];
    let cur = 0;
    const go = (n) => { cur = (n + slides.length) % slides.length; slides.forEach((s, i) => s.classList.toggle('on', i === cur)); dots.forEach((s, i) => s.classList.toggle('on', i === cur)); };
    const start = () => { clearInterval(heroTimer); if (slides.length > 1) heroTimer = setInterval(() => { if (!document.body.contains(hero)) return clearInterval(heroTimer); if (!document.hidden) go(cur + 1); }, 6000); };
    dots.forEach((d) => d.onclick = () => { go(+d.dataset.dot); start(); });
    let x0 = null;
    hero.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) { go(cur + (dx < 0 ? 1 : -1)); start(); } });
    start();
  }
  // 分類＋搜尋
  const tabs = lby.querySelector('#lbyTabs'), q = lby.querySelector('#lbyQ'), empty = lby.querySelector('#lbyEmpty');
  const secs = [...lby.querySelectorAll('.lby-sec')];
  let cat = 'all';
  const apply = () => {
    const s = q.value.trim().toLowerCase();
    let shown = 0;
    secs.forEach((sec) => {
      const k = sec.dataset.sec;
      // 「全部」顯示所有區；搜尋時只用分類區（不重複）；選分類只顯示那一區
      let on = s ? (cat === 'all' ? /^\d$/.test(k) : k === cat) : (cat === 'all' || k === cat);
      let n = 0;
      sec.querySelectorAll('.lt').forEach((t) => { const hit = !s || t.dataset.q.includes(s); t.classList.toggle('hidden', !hit); if (hit) n++; });
      const nb = sec.querySelector('.lby-h .n'); if (nb) nb.textContent = n;
      if (!n) on = false;
      sec.classList.toggle('hidden', !on);
      sec.classList.toggle('as-grid', on && cat !== 'all');
      if (on) shown++;
    });
    empty.classList.toggle('hidden', shown > 0);
  };
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    cat = b.dataset.cat;
    tabs.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    apply();
    const bar = lby.querySelector('.lby-bar'); if (bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ behavior: 'smooth' });
  });
  q.addEventListener('input', apply);
  const ref = lby.querySelector('#lbyRef');
  if (ref) ref.onclick = async () => { ref.classList.add('spin'); try { await onRefresh(); } finally { setTimeout(() => ref.classList.remove('spin'), 500); } };
}
