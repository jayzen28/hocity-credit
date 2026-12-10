// 注單摘要與明細（大廳後台、遊戲內注單面板共用）。把伺服器存的每一局完整結果畫成看得懂的步驟和盤面。
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const TZ = 8 * 3600e3;
const tw = (ts) => new Date(ts * 1000 + TZ).toISOString().slice(0, 19).replace('T', ' ');
const ASSET = 'https://dopeslot.net/';
const NEON = { names: ['火鶴', '調酒', '鈔票', '衝鋒槍', '鑽石', '鱷魚', '重機', '快艇', '跑車'], files: ['flamingo', 'cocktail', 'cash', 'smg', 'diamond', 'gator', 'bike', 'boat', 'car'] };
const G1 = [['caishen', '財神'], ['lion', '舞獅'], ['baby', '福娃'], ['koi', '錦鯉'], ['ingot', '金元寶'], ['hongbao', '紅包'], ['platter', '團圓盤'], ['lantern', '紅燈籠'], ['dragon', '金龍頭（百搭）'], ['crate', '爆竹箱']];
const G2 = [['boba', '珍珠奶茶'], ['chicken', '雞排'], ['sausage', '烤香腸'], ['mango', '芒果冰'], ['tanghulu', '糖葫蘆'], ['potato', '地瓜球'], ['wheel', '車輪餅'], ['cotton', '棉花糖'], ['pinball', '彈珠台']];
const MODE = { base: '主遊戲', buy5: '購買免費遊戲 5★', buy6: '購買免費遊戲 6★' };
const BUY_NAME = { 'fortune-gods-vault': ['財神補庫', '醒獅連轉', '財神滿庫'], 'night-market-tycoon': ['夜市小吃', '排隊名店', '老闆請客'] };

export function modeName(x) {
  const d = x.detail || {};
  if (d.reels) return '測試老虎機';
  if (d.mode) return MODE[d.mode] || d.mode;
  if (d.buy != null && d.buy >= 0) return '購買免費遊戲' + ((BUY_NAME[x.game_id] || [])[d.buy] ? `「${BUY_NAME[x.game_id][d.buy]}」` : '');
  return '主遊戲';
}
// 列表用的一句話結果
export function summary(x) {
  const d = x.detail || {};
  if (d.reels) return d.reels.join(' ');
  return modeName(x) + (x.payout > 0 ? `，中獎${d.mult != null ? ' x' + fmt(d.mult) : ''}` : '，未中獎');
}

// 盤面：grid[欄][列]，cell(v) 回傳一格的 HTML
function board(grid, cell) {
  if (!Array.isArray(grid) || !grid.length) return '';
  const cols = grid.length, rows = grid[0].length; let h = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) h += `<span class="bc">${cell(grid[c][r])}</span>`;
  return `<div class="bboard" style="grid-template-columns:repeat(${cols},1fr)">${h}</div>`;
}
const img = (src, alt) => `<img src="${ASSET}${src}" alt="${esc(alt)}" title="${esc(alt)}" loading="lazy">`;
const neonCell = (v) => v >= 100 ? `${img('neoncity/assets/sym_moneybag.webp', '錢袋 ×' + (v - 100))}<b class="bx">×${v - 100}</b>` : v === 50 ? img('neoncity/assets/sym_safe.webp', '保險箱') : img(`neoncity/assets/sym_${NEON.files[v]}.webp`, NEON.names[v]);

function neonSteps(events, bet) {
  const amt = (v) => fmt(v / 100 * bet), out = []; let spin = 0, free = false;
  for (const e of events) {
    if (e.type === 'buy') out.push(`<div class="bstep hd">購買免費遊戲 ${e.stars}★</div>`);
    else if (e.type === 'reveal') { spin++; out.push(`<div class="bstep hd">${e.free ? `免費遊戲第 ${e.free} 轉（${e.stars}★）` : `第 ${spin} 轉`}</div>${board(e.board, neonCell)}`); }
    else if (e.type === 'cascade') out.push(`<div class="bstep">消除：${e.wins.map((w) => `${NEON.names[w.symbol]} ${w.count} 個 +${amt(w.pay)}`).join('、')}</div>`);
    else if (e.type === 'safe') out.push(`<div class="bstep">保險箱開啟${e.multiplier ? `，倍數 ×${e.multiplier}` : ''}</div>`);
    else if (e.type === 'spinEnd') { if (e.win > 0) out.push(`<div class="bstep sum">這一轉：符號贏分 ${amt(e.symbolWin)}${e.multiplier > 0 ? ` × 倍數 ${e.multiplier}` : ''} ＝ <b>${amt(e.win)}</b></div>`); else out.push('<div class="bstep sum muted">這一轉沒有中獎</div>'); }
    else if (e.type === 'freeStart') { free = true; out.push(`<div class="bstep hd">進入免費遊戲（${e.stars}★）</div>`); }
    else if (e.type === 'stars') out.push(`<div class="bstep muted">星數 ${e.stars}★${e.change > 0 ? '（+1）' : e.change < 0 ? '（−1）' : ''}，免費遊戲累計 ${amt(e.total)}</div>`);
    else if (e.type === 'floor') out.push(`<div class="bstep">保底獎金 +${amt(e.amount)}</div>`);
    else if (e.type === 'freeEnd') out.push(`<div class="bstep sum">免費遊戲結束：共 ${e.spins} 轉，贏 <b>${amt(e.total)}</b></div>`);
    else if (e.type === 'final') out.push(`<div class="bstep fin">本局派彩 <b>${amt(e.payout)}</b> 點</div>`);
  }
  return out.join('');
}
function g1Steps(round, bet) {
  const u = bet / 40, amt = (v) => fmt(v * u), out = []; let free = 0;
  const cell = (v) => G1[v] ? img(`g1/assets/${G1[v][0]}.webp`, G1[v][1]) : '';
  for (const st of round.steps || []) {
    const name = st.type === 'free' ? `免費遊戲第 ${++free} 轉` : st.type === 'respin' ? '重轉' : '主遊戲';
    out.push(`<div class="bstep hd">${name}</div>${board(st.grid, cell)}`);
    if (st.wins && st.wins.length) out.push(`<div class="bstep">中 ${st.wins.length} 條線：${st.wins.map((w) => `第 ${w.line + 1} 線 ${(G1[w.sym] || [])[1] || ''} ${w.count} 連 +${amt(w.pay)}`).join('、')}</div>`);
    if (st.boost) out.push(`<div class="bstep">財神加持 ×${st.boost}</div>`);
    out.push(st.win > 0 ? `<div class="bstep sum">這一轉贏 <b>${amt(st.win)}</b></div>` : '<div class="bstep sum muted">這一轉沒有中獎</div>');
    if (st.freeAwarded) out.push(`<div class="bstep">爆竹箱 ${st.scat} 個，免費遊戲 +${st.freeAwarded} 次</div>`);
  }
  if (round.tier > 1) out.push(`<div class="bstep">財神加倍 ×${round.tier}</div>`);
  if (round.floored) out.push('<div class="bstep">補到保底獎金</div>');
  out.push(`<div class="bstep fin">本局派彩 <b>${amt(round.total)}</b> 點</div>`);
  return out.join('');
}
function g2Steps(round, bet) {
  const amt = (v) => fmt(v * bet), out = []; let free = 0;
  const cell = (v) => G2[v] ? img(`g2/assets/${G2[v][0]}.webp`, G2[v][1]) : '';
  for (const sp of round.spins || []) {
    out.push(`<div class="bstep hd">${sp.type === 'free' ? `免費遊戲第 ${++free} 轉` : '主遊戲'}</div>`);
    (sp.cascades || []).forEach((cs, i) => {
      if (i === 0 || cs.wins.length) out.push(board(cs.grid, cell));
      if (cs.wins.length) out.push(`<div class="bstep">消除：${cs.wins.map((w) => `${(G2[w.sym] || [])[1] || ''} ${w.count} 個 +${amt(w.pay)}`).join('、')}${cs.mult > 1 ? `，連鎖 ×${cs.mult}` : ''}，小計 ${amt(cs.win)}</div>`);
    });
    const sx = (sp.boost || 1) * (sp.xm || 1);
    if (sx > 1 && sp.win > 0) out.push(`<div class="bstep">加碼 ×${sx}</div>`);
    if (sp.scatPay) out.push(`<div class="bstep">彈珠台 ${sp.scat} 台 +${amt(sp.scatPay)}</div>`);
    out.push(sp.win > 0 || sp.scatPay ? `<div class="bstep sum">這一轉贏 <b>${amt((sp.win || 0) + (sp.scatPay || 0))}</b></div>` : '<div class="bstep sum muted">這一轉沒有中獎</div>');
    if (sp.freeAwarded) out.push(`<div class="bstep">免費遊戲 +${sp.freeAwarded} 次</div>`);
  }
  if (round.tier > 1) out.push(`<div class="bstep">老闆加碼 ×${round.tier}</div>`);
  if (round.floored) out.push('<div class="bstep">補到保底獎金</div>');
  out.push(`<div class="bstep fin">本局派彩 <b>${amt(round.total)}</b> 點</div>`);
  return out.join('');
}

// 完整明細。b＝/api/bet/:id 回來的 bet
export function detailHtml(b) {
  const d = b.detail || {}, wl = Math.round((b.payout - b.stake) * 100) / 100, r = b.result || {};
  const row = (k, v) => `<div class="brow"><span>${k}</span><span>${v}</span></div>`;
  let steps = '';
  try {
    if (r.events) steps = neonSteps(r.events, d.bet || b.stake);
    else if (r.round && r.round.steps) steps = g1Steps(r.round, d.bet || b.stake);
    else if (r.round && r.round.spins) steps = g2Steps(r.round, d.bet || b.stake);
    else if (r.reels) steps = `<div class="bstep hd">${esc(r.reels.join(' '))}</div><div class="bstep fin">倍數 x${fmt(r.mult)}，派彩 <b>${fmt(b.payout)}</b> 點</div>`;
  } catch (e) { steps = '<div class="bstep muted">這一局的盤面資料讀不出來</div>'; }
  return `<div class="bdet">
    ${row('注單號', `<b>${esc(b.bet_no || b.round_id)}</b>`)}
    ${row('時間', tw(b.created_at))}
    ${b.username ? row('帳號', `${esc(b.username)}${b.level_name ? `（${esc(b.level_name)}）` : ''}`) : ''}
    ${row('遊戲', esc(b.game_name))}
    ${row('內容', esc(modeName(b)) + (d.bet && d.bet !== b.stake ? `，押注 ${fmt(d.bet)}` : ''))}
    ${row('下注', fmt(b.stake) + ' 點')}
    ${row('派彩', fmt(b.payout) + ' 點')}
    ${row('輸贏', `<b class="${wl > 0 ? 'win' : wl < 0 ? 'lose' : ''}">${wl > 0 ? '+' : ''}${fmt(wl)}</b>`)}
    ${b.bal_before != null ? row('餘額', `${fmt(b.bal_before)} → ${fmt(b.bal_after)}`) : ''}
    ${d.redrawn ? row('派彩上限', `這一局原本的結果超過單局派彩上限，系統重開了 ${d.redrawn} 次`) : ''}
    ${d.rtp ? row('RTP 設定', `這一局開獎時後台設定是 ${d.rtp}%`) : ''}
    ${b.ip !== undefined ? row('IP', esc(b.ip || '—')) + row('裝置', `<span class="bua">${esc(b.ua || '—')}</span>`) : ''}
    ${b.replay ? `<div class="bacts"><a class="breplay" href="/play?r=${b.id}" target="_blank" rel="noopener">▶ 重播這一局</a></div>` : ''}
    ${steps ? `<div class="bsteps"><div class="bttl">這一局的過程</div>${steps}</div>` : '<div class="bstep muted" style="margin-top:8px">這筆注單是舊資料，沒有存盤面。</div>'}
  </div>`;
}
// 明細用的樣式（深色、白底都能用；顏色吃頁面自己的文字色）
export const DETAIL_CSS = `
.bdet{font-size:13px;line-height:1.5}
.bdet .brow{display:flex;gap:10px;padding:3px 0;border-bottom:1px dashed rgba(128,128,128,.25)}
.bdet .brow span:first-child{opacity:.65;min-width:64px;flex:none}
.bdet .brow span:last-child{word-break:break-all}
.bdet .bua{font-size:11px;opacity:.8}
.bdet .win{color:#2fae62}.bdet .lose{color:#e5533f}
.bdet .bacts{margin:10px 0 2px}
.bdet .breplay{display:inline-block;background:#c9a04a;color:#1a1210;font-weight:700;border-radius:8px;padding:7px 14px;text-decoration:none}
.bdet .bsteps{margin-top:10px}
.bdet .bttl{font-weight:700;margin-bottom:4px}
.bdet .bstep{padding:2px 0}
.bdet .bstep.hd{margin-top:10px;font-weight:700}
.bdet .bstep.sum{opacity:.95}
.bdet .bstep.fin{margin-top:10px;padding-top:8px;border-top:1px solid rgba(128,128,128,.35);font-size:14px}
.bdet .muted{opacity:.6}
.bdet .bboard{display:grid;gap:2px;max-width:300px;margin:4px 0;background:rgba(128,128,128,.12);border-radius:6px;padding:3px}
.bdet .bc{position:relative;aspect-ratio:1;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.25);border-radius:4px;overflow:hidden}
.bdet .bc img{width:100%;height:100%;object-fit:contain}
.bdet .bx{position:absolute;right:1px;bottom:0;color:#ffd34d;font-size:11px;line-height:1.2;text-shadow:0 0 3px #000,0 0 3px #000}
`;
