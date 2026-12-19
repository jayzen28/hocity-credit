// 注單摘要與明細（大廳後台、遊戲內注單面板共用）。把伺服器存的每一局完整結果畫成看得懂的步驟和盤面。
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const TZ = 8 * 3600e3;
const tw = (ts) => new Date(ts * 1000 + TZ).toISOString().slice(0, 19).replace('T', ' ');
const ASSET = 'https://dopeslot.net/';
const NEON = { names: ['火鶴', '調酒', '鈔票', '衝鋒槍', '鑽石', '鱷魚', '重機', '快艇', '跑車'], files: ['flamingo', 'cocktail', 'cash', 'smg', 'diamond', 'gator', 'bike', 'boat', 'car'] };
const G1 = [['caishen', '財神'], ['lion', '舞獅'], ['baby', '福娃'], ['koi', '錦鯉'], ['ingot', '金元寶'], ['hongbao', '紅包'], ['platter', '團圓盤'], ['lantern', '紅燈籠'], ['dragon', '金龍頭（百搭）'], ['crate', '爆竹箱']];
const G2 = [['boba', '珍珠奶茶'], ['chicken', '雞排'], ['sausage', '烤香腸'], ['mango', '芒果冰'], ['tanghulu', '糖葫蘆'], ['potato', '地瓜球'], ['wheel', '車輪餅'], ['cotton', '棉花糖'], ['pinball', '彈珠台']];
const G3 = [['suneye', '太陽之眼'], ['mooneye', '月亮之眼'], ['anubis', '阿努比斯'], ['hathor', '愛神'], ['ankh', '安卡'], ['cobra', '眼鏡蛇'], ['gemR', '紅寶石'], ['gemY', '黃寶石'], ['gemG', '綠寶石'], ['wedjat', '荷魯斯之眼']];
const LAMB = [['lamb', '羊寶寶'], ['bell', '金鈴鐺'], ['ruyi', '如意'], ['orange', '大吉橘'], ['a', 'A'], ['k', 'K'], ['q', 'Q'], ['j', 'J'], ['t10', '10'], ['wild', '金羊（百搭）'], ['scatter', '紅包']];
const CATS = [['cat0', '黑貓'], ['cat1', '暹羅'], ['cat2', '布偶'], ['cat3', '橘貓'], ['cat4', '波斯'], ['a', 'A'], ['k', 'K'], ['q', 'Q'], ['j', 'J'], ['t10', '10'], ['bell', '金貓鈴']];
const DPAL = [['dragon', '金龍'], ['turtle', '神龜'], ['crown', '珊瑚寶冠'], ['conch', '海螺'], ['a', 'A'], ['k', 'K'], ['q', 'Q'], ['j', 'J'], ['t10', '10'], ['wild', '龍王令（百搭）'], ['pearl', '珍珠']];
const CROWN = { C: ['s_c', '荔枝'], O: ['s_o', '橘子'], M: ['s_m', '橄欖'], B: ['s_b', '鈴鐺'], W: ['s_w', '西瓜'], S: ['s_s', '7'], T: ['s_t', '皇冠 777'] };
const S7 = { C: '荔枝', O: '橘子', M: '橄欖', B: '鈴鐺', W: '西瓜', Y: '金 BAR', R: '紅 BAR', U: '藍 BAR', S: '7' };
const SHN = ['10', 'J', 'Q', 'K', '香檳', '摺扇', '懷錶', '留聲機', '密電', 'WILD', '鑰匙', '警報'], SH_SC = ['舞廳', '貴賓包廂', '保險庫'], SH_MULT = [5, 8, 15];
const DP_JP = ['MINI', 'MINOR', 'MAJOR', 'GRAND'];
const MODE = { base: '主遊戲', buy5: '購買免費遊戲 5★', buy6: '購買免費遊戲 6★' };
const BUY_NAME = { 'fortune-gods-vault': ['財神補庫', '醒獅連轉', '財神滿庫'], 'night-market-tycoon': ['夜市小吃', '排隊名店', '老闆請客'],
  'shanghai-nights': ['潛入行動', '直攻保險庫'],
  'eye-of-horus': ['荷魯斯之眼', '神諭寶珠', '法老寶藏'], 'golden-lucky-lamb': ['羊寶寶報喜', '羊圈滿滿', '三羊開泰'], 'hot-cat-girls': ['貓娘派對', '雙倍變身', '貓后寵愛'], 'dragon-palace-treasure': ['龍宮尋寶', '珍珠滿倉', '龍王賜寶'] };

export function modeName(x) {
  const d = x.detail || {};
  if (d.reels) return '測試老虎機';
  if (d.tickets) return `彩票 ${d.tickets} 張`;
  if (d.lt) return (LT_UNIT[d.lt] || ((n) => `${n} 期`))(d.n || 1);
  if (d.tb) return `押 ${d.n || 1} 門`;
  if (d.bj) return d.n > 1 ? `分牌，共 ${d.n} 手` : '一手牌';
  if (d.rc) return `下 ${d.n || 1} 注`;
  if (d.mn === 'mary') return `押 ${d.n || 1} 種水果` + (d.dbl ? `，比倍 ${d.dbl} 次` : '');
  if (d.mn === 'pin') return `投 ${d.coins || 1} 枚`;
  if (d.mn === 'poke') return `戳 ${d.n || 1} 格` + (d.per ? `（每格 ${fmt(d.per)}）` : '');
  if (d.mn === 'sicbo') return `押 ${d.n || 1} 門`;
  if (d.mn === 'plinko') return `${d.rows} 排・${PK_RISK[d.risk] || ''}風險`;
  if (d.mn === 'pusher') return '投 1 枚';
  if (d.mn === 'lantern') return d.ac ? `自動收手 ${d.ac} 倍` : '手動收手';
  if (d.cl === 'grab') return (d.auto ? '自動下爪' : '下爪') + (d.kind && CL_NM[d.kind] ? `：${CL_NM[d.kind]}` : '');
  if (d.cl === 'buy') return (d.free ? '免費保夾模式' : '保夾模式') + `，下爪 ${d.n || 0} 次`;
  if (d.shots) return `射龍門，底注 ${fmt(d.ante)}，射 ${d.shots.length} 手`;
  if (d.mode) return MODE[d.mode] || d.mode;
  if (d.buy != null && d.buy >= 0) return '購買免費遊戲' + ((BUY_NAME[x.game_id] || [])[d.buy] ? `「${BUY_NAME[x.game_id][d.buy]}」` : '');
  return '主遊戲';
}
// 列表用的一句話結果
export function summary(x) {
  const d = x.detail || {};
  if (d.reels) return d.reels.join(' ');
  if (d.tickets) return `彩票 ${d.tickets} 張，` + (d.wins ? `中 ${d.wins} 張` : '都沒中');
  if (d.lt || d.rc) return modeName(x) + (x.payout > 0 ? '，中獎' : '，未中獎');
  if (d.mn === 'mary') return modeName(x) + (x.payout > 0 ? '，中獎' : d.dbl ? '，比倍沒中' : '，未中獎');
  if (d.mn === 'pin') return modeName(x) + `，停在 x${d.m}，` + (x.payout > 0 ? '進紅燈格' : '沒進紅燈格');
  if (d.mn === 'poke') return modeName(x) + (d.wins ? `，中 ${d.wins} 格` : '，都沒中');
  if (d.mn === 'sicbo') return modeName(x) + (d.dice ? `，開 ${d.dice.join('、')}（${sbTag(d.dice)}）` : '');
  if (d.mn === 'plinko') return modeName(x) + `，落在 ×${d.m}`;
  if (d.mn === 'pusher') return modeName(x) + (d.m ? `，${PU_SHOW[d.show] || '中獎'} ×${d.m}` : '，沒有掉落');
  if (d.mn === 'lantern') return modeName(x) + (d.m ? `，${d.m} 倍收手` : `，${Number(d.crash).toFixed(2)} 倍燒毀`);
  if (d.cl === 'grab') return modeName(x) + (x.payout > 0 ? '，夾中' + (d.hk > 1 ? `（隱藏版 ×${d.hk}）` : '') : '，' + (CL_OUT[d.out] || '沒夾中'));
  if (d.cl === 'buy') return modeName(x) + (d.wins ? `，夾到 ${d.wins} 隻` : x.payout > 0 ? '，沒夾到，送安慰獎' : '，沒夾到');
  if (d.shots) return modeName(x) + (x.payout > x.stake ? '，贏' : x.payout < x.stake ? '，輸' : '，平');
  if (d.tb || d.bj) return modeName(x) + (x.payout > x.stake ? '，贏' : x.payout < x.stake ? '，輸' : '，和');
  return modeName(x) + (x.payout > 0 ? `，中獎${d.mult != null ? ' x' + fmt(d.mult) : ''}` : '，未中獎');
}

// 盤面：grid[欄][列]，cell(v) 回傳一格的 HTML
function board(grid, cell, nRows) {
  if (!Array.isArray(grid) || !grid.length) return '';
  const cols = grid.length, rows = nRows || grid[0].length; let h = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const v = cell(grid[c][r], c, r); h += v === '' ? '<span class="bc nx"></span>' : `<span class="bc">${v}</span>`; } // 空字串＝盤面外（例：鐵砧形）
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

// 共用：一轉的標題、收尾（加碼、保底、本局派彩）
const spinHd = (sp, n) => `<div class="bstep hd">${sp.type === 'free' ? `免費遊戲第 ${n} 轉` : '主遊戲'}</div>`;
const spinSum = (w, amt) => (w > 0 ? `<div class="bstep sum">這一轉贏 <b>${amt(w)}</b></div>` : '<div class="bstep sum muted">這一轉沒有中獎</div>');
function roundEnd(round, amt, out) {
  if (round.tier > 1) out.push(`<div class="bstep">加碼 ×${round.tier}</div>`);
  if (round.floored) out.push('<div class="bstep">補到保底獎金</div>');
  out.push(`<div class="bstep fin">本局派彩 <b>${amt(round.total)}</b> 點</div>`);
  return out.join('');
}
// 荷魯斯之眼：消除＋寶珠倍數
function g3Steps(round, bet) {
  const amt = (v) => fmt(v * bet), out = []; let free = 0;
  const cell = (v) => v >= 100 ? `${img('g3/assets/orb.webp', '寶珠 ×' + (v - 100))}<b class="bx">×${v - 100}</b>` : G3[v] ? img(`g3/assets/${G3[v][0]}.webp`, G3[v][1]) : '';
  for (const sp of round.spins || []) {
    out.push(spinHd(sp, sp.type === 'free' ? ++free : 0));
    (sp.cascades || []).forEach((cs, i) => {
      if (i === 0 || cs.wins.length) out.push(board(cs.grid, cell));
      if (cs.wins.length) out.push(`<div class="bstep">消除：${cs.wins.map((w) => `${(G3[w.sym] || [])[1] || ''} ${w.count} 個 +${amt(w.pay)}`).join('、')}</div>`);
    });
    if (sp.orbSum > 0 && sp.base > 0) out.push(`<div class="bstep">寶珠倍數合計 ×${sp.orbSum}${sp.mult > 1 && sp.mult !== sp.orbSum ? `，這一轉倍數 ×${sp.mult}` : ''}</div>`);
    if (sp.scatPay) out.push(`<div class="bstep">荷魯斯之眼 ${sp.scat} 個 +${amt(sp.scatPay)}</div>`);
    out.push(spinSum((sp.win || 0) + (sp.scatPay || 0), amt));
    if (sp.freeAwarded) out.push(`<div class="bstep">免費遊戲 +${sp.freeAwarded} 次</div>`);
  }
  return roundEnd(round, amt, out);
}
// 金喜羊羊：路數＋會走的金羊（每一轉可能有好幾步）
function lambSteps(round, bet) {
  const amt = (v) => fmt(v * bet), out = []; let free = 0;
  for (const sp of round.spins || []) {
    out.push(spinHd(sp, sp.type === 'free' ? ++free : 0));
    (sp.steps || []).forEach((st, i) => {
      const cell = (v, c, r) => { const m = st.wm && st.wm[c] ? st.wm[c][r] : 0; return LAMB[v] ? img(`luckylamb/assets/${LAMB[v][0]}.webp`, LAMB[v][1]) + (m > 1 ? `<b class="bx">×${m}</b>` : '') : ''; };
      if (i === 0 || st.wins.length) out.push((i > 0 ? `<div class="bstep muted">金羊走第 ${i} 步</div>` : '') + board(st.g, cell));
      if (st.wins.length) out.push(`<div class="bstep">中獎：${st.wins.map((w) => `${(LAMB[w.sym] || [])[1] || ''} ${w.count} 連${w.ways > 1 ? ` ${w.ways} 路` : ''}${w.mult > 1 ? ` ×${fmt(w.mult)}` : ''} +${amt(w.pay)}`).join('、')}</div>`);
    });
    if (sp.scatPay) out.push(`<div class="bstep">紅包 ${sp.scat} 個 +${amt(sp.scatPay)}</div>`);
    out.push(spinSum(sp.win || 0, amt));
    if (sp.freeAwarded) out.push(`<div class="bstep">免費遊戲 +${sp.freeAwarded} 次</div>`);
  }
  return roundEnd(round, amt, out);
}
// 火辣貓娘：10 條線＋變身貓擴展
function catSteps(round, bet) {
  const amt = (v) => fmt(v * bet), out = []; let free = 0;
  const cell = (v) => CATS[v] ? img(`catgirls/assets/${CATS[v][0]}.webp`, CATS[v][1]) : '';
  if (round.exp && round.exp.length) out.push(`<div class="bstep">這次免費遊戲的變身貓：${round.exp.map((x) => (CATS[x] || [])[1] || '').join('、')}</div>`);
  for (const sp of round.spins || []) {
    out.push(spinHd(sp, sp.type === 'free' ? ++free : 0) + board(sp.g, cell));
    if (sp.wins && sp.wins.length) out.push(`<div class="bstep">中 ${sp.wins.length} 條線：${sp.wins.map((w) => `第 ${w.line + 1} 線 ${(CATS[w.sym] || [])[1] || ''} ${w.count} 連 +${amt(w.pay)}`).join('、')}</div>`);
    for (const e of sp.exp || []) out.push(`<div class="bstep">變身貓「${(CATS[e.sym] || [])[1] || ''}」擴展 ${e.n} 軸 +${amt(e.pay)}</div>`);
    if (sp.scatPay) out.push(`<div class="bstep">金貓鈴 ${sp.scat} 個 +${amt(sp.scatPay)}</div>`);
    out.push(spinSum(sp.win || 0, amt));
    if (sp.freeAwarded) out.push(`<div class="bstep">免費遊戲 +${sp.freeAwarded} 次</div>`);
  }
  return roundEnd(round, amt, out);
}
// 龍宮寶藏：25 條線＋集珍珠（珍珠上的數字是押注的倍數，GRAND 等是固定獎）
function dpSteps(round, bet) {
  const amt = (v) => fmt(v * bet), out = [];
  const pearl = (p) => (p ? `${img('dragonpalace/assets/pearl.webp', '珍珠')}<b class="bx">${p.j != null ? DP_JP[p.j] : p.v}</b>` : '');
  for (const sp of round.spins || []) {
    if (sp.type === 'hw') {
      out.push(`<div class="bstep hd">集珍珠（共 ${sp.rounds ? sp.rounds.length : 0} 次重轉，最後的盤面）</div>${board(sp.cells, (v) => pearl(v), sp.rows)}`);
      out.push(`<div class="bstep sum">珍珠合計 <b>${amt(sp.sum)}</b>${sp.grand ? '（全滿，含 GRAND）' : ''}</div>`);
    } else {
      const cell = (v, c, r) => (v === 10 ? pearl(sp.pv && sp.pv[c] ? sp.pv[c][r] || {} : {}) : DPAL[v] ? img(`dragonpalace/assets/${DPAL[v][0]}.webp`, DPAL[v][1]) : '');
      out.push(`<div class="bstep hd">主遊戲</div>${board(sp.g, cell)}`);
      if (sp.wins && sp.wins.length) out.push(`<div class="bstep">中 ${sp.wins.length} 條線：${sp.wins.map((w) => `第 ${w.line + 1} 線 ${(DPAL[w.sym] || [])[1] || ''} ${w.count} 連 +${amt(w.pay)}`).join('、')}</div>`);
      out.push(spinSum(sp.win || 0, amt));
    }
  }
  return roundEnd(round, amt, out);
}
// 皇冠水果盤：20 條線＋任意 7
function crownSteps(round, bet) {
  const amt = (v) => fmt(Math.floor(v * bet * 100 + 1e-6) / 100), out = [];
  out.push(board((round.g || []).map((c) => c.split('')), (v) => CROWN[v] ? img(`crownfruit/assets/${CROWN[v][0]}.webp`, CROWN[v][1]) : ''));
  for (const w of round.wins || []) out.push(`<div class="bstep">第 ${w.i + 1} 線：${(CROWN[w.sym] || [])[1] || ''} ${w.n} 連 +${fmt(w.x * bet)}</div>`);
  if (round.any7) out.push(`<div class="bstep">任意 7：${round.any7.n} 個 +${fmt(round.any7.x * bet)}</div>`);
  if (!(round.total > 0)) out.push('<div class="bstep sum muted">這一轉沒有中獎</div>');
  return roundEnd(round, amt, out);
}
// 超7水果：3×3、8 條線；三荔枝／三鈴鐺連線倒數到 0 送一轉
function s7Steps(round, bet) {
  const amt = (v) => fmt(Math.floor(v * bet * 100 + 1e-6) / 100), out = [];
  const bd = (rows) => board([0, 1, 2].map((c) => rows.map((r) => r[c])), (v) => S7[v] ? img(`super7/assets/s_${v.toLowerCase()}.webp`, S7[v]) : '');
  out.push('<div class="bstep hd">主遊戲</div>' + bd(round.g || []), spinSum(round.win, amt));
  if (round.trig) out.push(`<div class="bstep">${round.trig === 'C' ? '荔枝' : '鈴鐺'}計數歸零，送 1 轉</div><div class="bstep hd">送的一轉</div>` + bd(round.free || []), spinSum(round.fwin, amt));
  out.push(`<div class="bstep muted">這一局之後的計數：荔枝 ${round.fc}、鈴鐺 ${round.fb}</div>`);
  return roundEnd(round, amt, out);
}
// 夜上海：5×5 盤面 3125 路；主遊戲收集密電，集滿 4 個進潛入行動（鑰匙升級場景、警報扣機會、保險庫開獎）
function shSteps(round, bet) {
  const r2 = (v) => Math.round(v * bet * 100) / 100, amt = (v) => fmt(r2(v)), out = []; let cents = 0;
  const cell = (v) => v === 9 ? '<b class="bx" style="position:static">WILD</b>' : SHN[v] ? img(`shanghai/s${v}.webp`, SHN[v]) : '';
  const one = (s, mult) => {
    out.push(board(s.g, cell));
    if (s.wild && s.wild.length) out.push(`<div class="bstep">美人計：第 ${s.wild[0] + 1} 軸整條 WILD</div>`);
    if (s.hits && s.hits.length) out.push(`<div class="bstep">${s.hits.map((h) => `${SHN[h.s]} ${h.n} 連 ${h.ways} 路 +${amt(h.w * (mult || 1))}`).join('、')}</div>`);
    cents += Math.round(s.win * bet * 100); out.push(spinSum(s.win, amt));
  };
  if (round.base) { out.push('<div class="bstep hd">主遊戲</div>'); one(round.base); if (round.base.cipher) out.push(`<div class="bstep">收集到密電${round.feat ? '，集滿 4 個' : `（${round.cip}/4）`}</div>`); }
  if (round.feat) {
    out.push(`<div class="bstep hd">潛入行動${round.feat.mode === 'b500' ? '（直攻保險庫）' : ''}</div>`);
    round.feat.spins.forEach((s, i) => {
      out.push(`<div class="bstep hd">第 ${i + 1} 轉（${SH_SC[s.scene]}，贏分 ×${SH_MULT[s.scene]}）</div>`); one(s, SH_MULT[s.scene]);
      if (s.alarm) out.push('<div class="bstep">警報：機會 −1</div>');
      if (s.key) out.push('<div class="bstep">拿到鑰匙</div>');
      if (s.jack) { cents += Math.round(s.jack[1] * bet * 100); out.push(`<div class="bstep">保險庫開啟：${esc(s.jack[0])} +${amt(s.jack[1])}</div>`); }
    });
  }
  out.push(`<div class="bstep fin">本局派彩 <b>${fmt(cents / 100)}</b> 點</div>`);
  return out.join('');
}
// Gummie Party：每一轉的起始盤面（7×7）、連鎖幾輪、贏分；免費遊戲另列（倍數格在遊戲畫面看得到，這裡只列結果）
const GUM = ['藍色軟糖', '荷包蛋軟糖', '蘋果軟糖', '愛心軟糖', '甜甜圈軟糖', '小熊軟糖', '彩虹棒棒糖'];
function gumSteps(round, bet) {
  const amt = (v) => fmt(v * bet), out = []; let free = 0, k = 0;
  const encs = [].concat(round.ev && round.ev.b ? [round.ev.b] : [], round.ev && round.ev.f ? round.ev.f : []);
  const cell = (v) => img(`gummie/assets/${v === 6 ? 'sc' : 'c' + v}.webp`, GUM[v] || '');
  for (const sp of round.spins || []) {
    const e = encs[k++] || '', g = [];
    for (let c = 0; c < 7; c++) { g.push([]); for (let r = 0; r < 7; r++) g[c].push(+e[c * 7 + r]); }
    out.push(spinHd(sp, sp.type === 'free' ? ++free : 0));
    if (e.length >= 49) out.push(board(g, cell));
    if (sp.win > 0) out.push(`<div class="bstep">連鎖消除 ${sp.n} 輪</div>`);
    if (sp.scat >= 3) out.push(`<div class="bstep">彩虹棒棒糖 ${sp.scat} 個${sp.type === 'free' ? `，免費遊戲 +${sp.add || 5} 次` : '，進入免費遊戲'}</div>`);
    out.push(spinSum(sp.win || 0, amt));
  }
  if (round.capped) out.push('<div class="bstep">已達最高 10,000 倍</div>');
  return out.join('');
}
// 雷神鍛造廠：每一轉的開局盤面（鐵砧形 29 格，畫在 8×5 格子上）、重鑄幾次、贏分；免費遊戲另列鍛造倍數
const FORGE_N = ['鐵錠', '鐵釘', '符文銀幣', '鉗子', '鍛造錘', '盾牌', '符文戰斧', '雷霆長劍', '雷神之錘', '閃電符文（百搭）', '燒紅鐵砧'];
const FORGE_ROWS = [[0, 7], [1, 7], [3, 6], [3, 6], [2, 7]];
function forgeSteps(round, bet) {
  const amt = (v) => fmt(v * bet), out = []; let free = 0, k = 0;
  const encs = [].concat(round.ev && round.ev.b ? [round.ev.b] : [], round.ev && round.ev.f ? round.ev.f : []);
  const cell = (v) => (v == null ? '' : img(`forge/assets/s${v}.webp`, FORGE_N[v] || ''));
  for (const sp of round.spins || []) {
    const e = (encs[k++] || '').split('|')[0], g = Array.from({ length: 8 }, () => Array(5).fill(null));
    let i = 0; if (e.length === 29) FORGE_ROWS.forEach(([a, b], r) => { for (let c = a; c <= b; c++) g[c][r] = parseInt(e[i++], 36); });
    out.push(spinHd(sp, sp.type === 'free' ? ++free : 0));
    if (e.length === 29) out.push(board(g, cell));
    if (sp.st) out.push(`<div class="bstep">雷神降雷，劈碎 ${sp.st}×${sp.st} 區塊並補上新符號</div>`);
    if (sp.win > 0) out.push(`<div class="bstep">相連消除 ${sp.n} 輪，重鑄 ${sp.rf} 次${sp.type === 'free' && sp.mult > 1 ? `，鍛造倍數 ×${sp.mult}` : ''}</div>`);
    if (sp.scat >= 3) out.push(`<div class="bstep">燒紅鐵砧 ${sp.scat} 個${sp.type === 'free' ? `，免費遊戲 +${sp.add || 5} 次` : '，進入免費遊戲'}</div>`);
    out.push(spinSum(sp.win || 0, amt));
  }
  if (round.capped) out.push('<div class="bstep">已達最高 10,000 倍</div>');
  return out.join('');
}
const DS_STEPS = { 'royal-crown-777': crownSteps, 'super-777': s7Steps, 'shanghai-nights': shSteps, 'eye-of-horus': g3Steps, 'golden-lucky-lamb': lambSteps, 'hot-cat-girls': catSteps, 'dragon-palace-treasure': dpSteps, 'gummie-party': gumSteps, 'thunder-forge': forgeSteps };

// ---- 彩票（刮刮樂）：一次購買一張注單，裡面每一張票各寫一段。u＝這款的獎金單位（票上的數字 × u ＝ 點數） ----
const MJ = (k) => (/^[mps]\d$/.test(k) ? k[1] + { m: '萬', p: '筒', s: '條' }[k[0]] : { E: '東', S: '南', W: '西', N: '北', C: '中', F: '發', P: '白' }[k] || k);
const HAND = ['石頭', '布', '剪刀'], D4 = { p1: '頭獎', p2: '二獎', p3: '三獎', sp: '特別獎', co: '安慰獎' };
const SC_LINES = {
  // 財神金元寶：你的號碼對中任一個中獎號碼得該格獎金；金元寶 500；總和再乘 BONUS
  g5: (T, u) => [`中獎號碼：${T.wins.join('、')}`, `你的號碼：${T.cells.map((c) => (c.ingot ? '金元寶' : c.num)).join('、')}`,
    ...T.cells.filter((c) => c.win).map((c) => (c.ingot ? `刮到金元寶 +${fmt(c.prize * u)}` : `對中 ${c.num} +${fmt(c.prize * u)}`)), T.mult > 1 && T.total > 0 ? `BONUS ×${T.mult}` : ''],
  // 招財貓：九格出現 3 個相同金額得該金額；金鈴鐺 300
  g6: (T, u) => [`九格：${T.cells.map((c) => (c.bell ? '金鈴鐺' : fmt(c.amt * u))).join('、')}`, T.cells.some((c) => c.bell && c.win) ? '刮到金鈴鐺' : T.total > 0 ? `3 個 ${fmt(T.cells.find((c) => c.win).amt * u)}` : ''],
  // 龍虎鬥：8 局，龍的點數大於虎就得該局獎金，龍珠加倍
  g7: (T, u) => T.rounds.map((r, i) => `第 ${i + 1} 局　龍 ${r.d}：虎 ${r.t}${r.win ? `　贏 +${fmt(r.prize * (r.pearl ? 2 : 1) * u)}${r.pearl ? '（龍珠加倍）' : ''}` : ''}`),
  // 麻將大四喜：遊戲一某一局的 2 張牌都在你的牌裡得該局獎金；「胡」1,000；遊戲二 3 個相同金額得該金額
  g8: (T, u) => [`你的牌：${T.tiles.map(MJ).join(' ')}${T.hu ? ' 胡' : ''}`, T.hu ? `刮到「胡」 +${fmt(1000 * u)}` : '',
    ...T.rounds.map((r, i) => `遊戲一第 ${i + 1} 局　${MJ(r.a)}、${MJ(r.b)}（${fmt(r.prize * u)}）${r.win ? '　中' : ''}`), `遊戲二：${T.a2.map((v) => fmt(v * u)).join('、')}${T.triple ? `　3 個 ${fmt(T.triple * u)}，中` : ''}`, T.mult > 1 && T.total > 0 ? `倍數 ×${T.mult}` : ''],
  // 剪刀石頭布：5 排，你的手勢贏莊家得該排獎金；陶罐刮出金幣得該罐獎金
  jackenpoy: (T, u) => [...T.rows.map((r, i) => `第 ${i + 1} 排　你 ${HAND[r.you]}：莊家 ${HAND[r.house]}${r.win ? `　贏 +${fmt(r.prize * u)}` : ''}`), ...T.pots.filter((x) => x.coin).map((x) => `陶罐刮到金幣 +${fmt(x.prize * u)}`)],
  // 4D 即開：你的號碼跟任一開彩號碼完全相同得該獎項；三個生肖相同加得
  instant4d: (T) => [`開彩：頭獎 ${T.draw.p1}、二獎 ${T.draw.p2}、三獎 ${T.draw.p3}；特別獎 ${T.draw.sp.join(' ')}；安慰獎 ${T.draw.co.join(' ')}`, `你的號碼：${T.you.map((y) => y.n + (y.tier ? `（中${D4[y.tier]}）` : '')).join('、')}`, T.zwin ? '生肖區三個相同，加得獎金' : ''],
  // 幸運填字：用你的字母完整湊出 2 個以上單字中獎，依字數給獎再乘倍數
  crossword: (T) => [`你的字母：${T.letters.join(' ')}`, T.total > 0 ? `湊出 ${T.nwords} 個單字：${(T.target || []).map((i) => (T.words[i] || [])[0]).filter(Boolean).join('、')}` : `湊出 ${T.nwords || 0} 個單字（要 2 個以上才中）`, T.mult > 1 && T.total > 0 ? `倍數 ×${T.mult}` : ''],
};
function scSteps(r) {
  const u = r.unit || 1, f = SC_LINES[r.sc], out = []; let sum = 0, wins = 0;
  for (const T of r.tickets || []) {
    const w = T.total * u; sum += w; if (w > 0) wins++;
    let lines = []; try { lines = f ? f(T, u).filter(Boolean) : []; } catch (e) { lines = []; }
    out.push(`<div class="bstep hd">序號 ${esc(T.serial)}　${w > 0 ? `<b class="win">中 ${fmt(w)}</b>` : '<span class="muted">沒中</span>'}</div>` + lines.map((l) => `<div class="bstep">${esc(l)}</div>`).join(''));
  }
  out.push(`<div class="bstep fin">共 ${(r.tickets || []).length} 張，中 ${wins} 張，派彩 <b>${fmt(sum)}</b> 點</div>`);
  return out.join('');
}

// ---- 開獎型彩票（賓果、超多彩、越南建設彩）：投注單＋每期開獎號碼＋每一注的結果 ----
const LT_UNIT = { bingo: (n) => `賓果 ${n} 期`, superlotto: (n) => `超多彩 ${n} 期`, vnlottery: (n) => `彩券 ${n} 張` };
const p2 = (n) => String(n).padStart(2, '0');
const hitTag = (w) => (w > 0 ? `<b class="win">中 ${fmt(w)}</b>` : '<span class="muted">沒中</span>');
function bingoSteps(r) {
  const tk = r.slip || {}, out = [], nums = (tk.nums || []).map(p2).join(' ');
  const what = [];
  if (tk.mode === 'basic' && tk.stars) what.push(`${tk.stars} 星（${nums}）×${tk.multA}`);
  if (tk.mode === 'super') what.push(`超級獎號（${nums}）×${tk.multA}`);
  for (const [k, n, m] of [['big', '猜大', tk.multB], ['small', '猜小', tk.multB], ['odd', '猜單', tk.multC], ['even', '猜雙', tk.multC]]) if (tk[k]) what.push(`${n} ×${m}`);
  out.push(`<div class="bstep hd">投注單</div><div class="bstep">${esc(what.join('、'))}${tk.periods > 1 ? `，連買 ${tk.periods} 期` : ''}</div>`);
  let sum = 0;
  (r.periods || []).forEach((P, i) => {
    const d = P.d || [], nBig = d.filter((n) => n > 40).length, nOdd = d.filter((n) => n % 2).length; sum += P.total;
    out.push(`<div class="bstep hd">第 ${i + 1} 期　${hitTag(P.total)}</div>`);
    out.push(`<div class="bstep">開出：${d.slice(0, 19).map((n) => (tk.nums || []).includes(n) ? `<b class="win">${p2(n)}</b>` : p2(n)).join(' ')}　超級獎號 <b>${p2(d[19])}</b></div>`);
    out.push(`<div class="bstep muted">大 ${nBig} 個、小 ${20 - nBig} 個；單 ${nOdd} 個、雙 ${20 - nOdd} 個（13 個以上才算中）</div>`);
    for (const l of P.lines || []) {
      const t = l.k === 'basic' ? `${tk.stars} 星：對中 ${l.h} 個` : l.k === 'super' ? `超級獎號 ${p2(l.n)}` : { big: '猜大', small: '猜小', odd: '猜單', even: '猜雙' }[l.k];
      out.push(`<div class="bstep">${esc(t)}　${l.amt > 0 ? `<b class="win">+${fmt(l.amt)}</b>` : '<span class="muted">沒中</span>'}</div>`);
    }
  });
  out.push(`<div class="bstep fin">共 ${(r.periods || []).length} 期，派彩 <b>${fmt(sum)}</b> 點</div>`);
  return out.join('');
}
const SL_TYPE = { O: '普通注', S7: '系統 7', S8: '系統 8', S9: '系統 9', S10: '系統 10', S11: '系統 11', S12: '系統 12', R: '系統滾動' };
const SL_TIER = { G1: 'GRAND', G2: '二獎', G3: '三獎', G4: '四獎', G5: '五獎', G6: '六獎', G7: '七獎' };
function superlottoSteps(r) {
  const tk = r.slip || {}, out = [], L = 'ABCDEF';
  out.push(`<div class="bstep hd">投注單：${esc(SL_TYPE[tk.type] || tk.type)}，${(tk.boards || []).length} 格${tk.draws > 1 ? `，連買 ${tk.draws} 期` : ''}</div>`);
  (tk.boards || []).forEach((b, i) => out.push(`<div class="bstep">${L[i]} 格：${b.nums.slice().sort((x, y) => x - y).map(p2).join(' ')}</div>`));
  let sum = 0;
  (r.draws || []).forEach((D, i) => {
    const win = new Set(D.draw.win); sum += D.total;
    out.push(`<div class="bstep hd">第 ${i + 1} 期　${hitTag(D.total)}</div>`);
    out.push(`<div class="bstep">開出：<b>${D.draw.win.map(p2).join(' ')}</b>　附加號碼 <b>${p2(D.draw.add)}</b></div>`);
    (D.res || []).forEach((x, j) => {
      const b = (tk.boards || [])[j] || { nums: [] }, hit = b.nums.filter((n) => win.has(n)).sort((p, q) => p - q).map(p2).join(' ');
      const ts = Object.keys(x.tiers || {}).sort().map((k) => `${SL_TIER[k] || k}${x.tiers[k] > 1 ? ` ×${x.tiers[k]}` : ''}`).join('、');
      out.push(`<div class="bstep">${L[j]} 格：對中 ${x.m} 個${hit ? `（${hit}）` : ''}${x.a ? '＋附加號碼' : ''}　${x.pay > 0 ? `${esc(ts)} <b class="win">+${fmt(x.pay)}</b>` : '<span class="muted">沒中</span>'}</div>`);
    });
  });
  out.push(`<div class="bstep fin">共 ${(r.draws || []).length} 期，派彩 <b>${fmt(sum)}</b> 點</div>`);
  return out.join('');
}
const VN_TIER = { db: '特別獎', phu: '特別獎副獎', g1: '一獎', g2: '二獎', g3: '三獎', kk: '鼓勵獎', g4: '四獎', g5: '五獎', g6: '六獎', g7: '七獎', g8: '八獎', lt: '幸運尾數' };
const VN_HOW = { db: '6 碼全中', phu: '後 5 碼與特別獎相同', g1: '後 5 碼', g2: '後 5 碼', g3: '後 5 碼', kk: '首碼對、其餘只錯 1 碼', g4: '後 5 碼', g5: '後 4 碼', g6: '後 4 碼', g7: '後 3 碼', g8: '後 2 碼', lt: '最後 1 碼＝特別獎最後 1 碼' };
function vnSteps(r) {
  const tk = r.slip || {}, out = [], B = r.B || {};
  out.push('<div class="bstep hd">買的號碼</div>');
  let sum = 0, wins = 0;
  (tk.items || []).forEach((it, i) => {
    const k = (r.fin || [])[i], w = (r.pays || [])[i] || 0; sum += w; if (w > 0) wins++;
    out.push(`<div class="bstep"><b>${esc(it.num)}</b> × ${it.q} 張　${k ? `${VN_TIER[k] || esc(k)}（${VN_HOW[k] || ''}）<b class="win">+${fmt(w)}</b>` : '<span class="muted">沒中</span>'}</div>`);
  });
  out.push('<div class="bstep hd">開獎表</div>');
  for (const k of ['g8', 'g7', 'g6', 'g5', 'g4', 'g3', 'g2', 'g1', 'db']) if (B[k]) out.push(`<div class="bstep">${VN_TIER[k]}：${B[k].map(esc).join('　')}</div>`);
  out.push(`<div class="bstep fin">共 ${(tk.items || []).length} 組號碼，中 ${wins} 組，派彩 <b>${fmt(sum)}</b> 點</div>`);
  return out.join('');
}
const LT_STEPS = { bingo: bingoSteps, superlotto: superlottoSteps, vnlottery: vnSteps };

// ---- 賭場桌遊（百家樂、免佣百家樂、龍虎、輪盤、魚蝦蟹）：開牌結果＋每一門押多少、派多少 ----
const TB_RANK = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], TB_SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const tbCard = (c) => `<b${c.s === 'H' || c.s === 'D' ? ' style="color:#ff7b6b"' : ''}>${TB_SUIT[c.s] || ''}${TB_RANK[c.r] || '?'}</b>`;
const BAC_NAME = { P: '閒', B: '莊', T: '和', AP: '任意一對', PFP: '完美對子', PP: '閒對', BP: '莊對', S6: 'Super 6', BIG: '大', SMALL: '小' };
const FPC_NAME = { fish: '魚', prawn: '蝦', crab: '蟹', rooster: '雞', gourd: '葫蘆', coin: '金錢' }, FPC_ORD = ['fish', 'prawn', 'crab', 'rooster', 'gourd', 'coin'];
const ROU_NAME = { red: '紅', black: '黑', odd: '單', even: '雙', low: '小 1–18', high: '大 19–36', d1: '第一打（1–12）', d2: '第二打（13–24）', d3: '第三打（25–36）', c1: '第一列', c2: '第二列', c3: '第三列' };
const ROU_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const rouNums = (k) => { const n = +k.slice(1); return k[0] === 's' ? k.slice(1).split('-').map(Number) : k[0] === 't' ? [n, n + 1, n + 2] : [n, n + 1, n + 3, n + 4]; };
const bacOut = (o) => {
  const w = { P: '閒贏', B: '莊贏', T: '和局' }[o.win], tags = [];
  if (o.pp) tags.push('閒對'); if (o.bp) tags.push('莊對'); if (o.perf) tags.push('完美對子'); tags.push(o.p.length + o.b.length > 4 ? `大（共 ${o.p.length + o.b.length} 張）` : '小（共 4 張）');
  return [`閒：${o.p.map(tbCard).join(' ')}　＝ <b>${o.pt}</b> 點`, `莊：${o.b.map(tbCard).join(' ')}　＝ <b>${o.bt}</b> 點`, `結果：<b>${w}</b>　${tags.join('、')}`];
};
const TB_OUT = {
  baccarat: bacOut, bacnc: bacOut,
  dragontiger: (o) => [`龍：${tbCard(o.d)}　虎：${tbCard(o.t)}`, `結果：<b>${{ D: '龍贏', G: '虎贏', T: '和局' }[o.win]}</b>（A 最小、K 最大，只比點數）`],
  roulette: (o) => [`開出：<b>${esc(o.s)}</b>　${o.s === '0' || o.s === '00' ? '綠' : ROU_RED.has(+o.s) ? '紅' : '黑'}`],
  fpc: (o) => [`三顆骰：<b>${o.d.map((i) => FPC_NAME[FPC_ORD[i]]).join('、')}</b>${o.triple ? '（全圍）' : ''}`],
};
const TB_KEY = {
  baccarat: (k) => BAC_NAME[k] || k, bacnc: (k) => BAC_NAME[k] || k,
  dragontiger: (k) => ({ D: '龍', G: '虎', T: '和' }[k] || k),
  roulette: (k) => (k[0] === 'n' ? `號碼 ${k.slice(1)}` : 'stq'.includes(k[0]) ? `${{ s: '分注', t: '街注', q: '角注' }[k[0]]} ${rouNums(k).join('/')}` : ROU_NAME[k] || k),
  fpc: (k) => (k === 'any' ? '全圍' : k[0] === '+' ? k.slice(1).split('+').map((x) => FPC_NAME[x] || x).join('＋') : FPC_NAME[k] || k),
};
function tbSteps(r) {
  const out = ['<div class="bstep hd">開牌結果</div>'], bets = r.bets || {}, pays = r.pays || {};
  for (const l of TB_OUT[r.tb](r.o || {})) out.push(`<div class="bstep">${l}</div>`);
  out.push('<div class="bstep hd">這一局押的</div>');
  let st = 0, pay = 0;
  for (const k of Object.keys(bets)) {
    const s = bets[k], p = pays[k] || 0; st += s; pay += p;
    const res = p > s ? `<b class="win">贏，派 ${fmt(p)}（含本金）</b>` : p === s ? '和局，退回本金' : p > 0 ? `和局，退回 ${fmt(p)}` : '<span class="muted">輸</span>';
    out.push(`<div class="bstep">${esc(TB_KEY[r.tb](k))}　押 ${fmt(s)}　${res}</div>`);
  }
  out.push(`<div class="bstep fin">共押 ${fmt(st)} 點，派彩 <b>${fmt(pay)}</b> 點</div>`);
  return out.join('');
}

// 21 點：荷官的牌、我每一手的牌與輸贏、邊注、保險、動作順序
const bjTot = (cs) => { let t = 0, a = 0; for (const c of cs) { t += c.r === 0 ? 11 : Math.min(10, c.r + 1); if (c.r === 0) a++; } while (t > 21 && a) { t -= 10; a--; } return t; };
const bjPts = (cs, split) => { const t = bjTot(cs); return cs.length === 2 && t === 21 && !split ? '<b>Blackjack</b>' : t > 21 ? `<b>${t}</b> 點（爆牌）` : `<b>${t}</b> 點`; };
const BJ_PP = { perfect: '同花對子', colored: '同色對子', mixed: '混色對子' }, BJ_T3 = { suitedTrips: '同花三條', straightFlush: '同花順', trips: '三條', straight: '順子', flush: '同花' };
const BJ_MOVE = { H: '要牌', S: '停牌', D: '加倍', P: '分牌', R: '投降', I1: '買保險', I0: '不買保險' };
function bjSteps(r) {
  const out = ['<div class="bstep hd">荷官的牌</div>', `<div class="bstep">${(r.dealer || []).map(tbCard).join(' ')}　＝ ${bjPts(r.dealer || [], false)}</div>`, '<div class="bstep hd">我的牌</div>'];
  const hands = r.hands || []; let st = 0, pay = 0;
  hands.forEach((h, i) => {
    const tags = []; if (h.fs) tags.push('免費分牌'); if (h.doubled) tags.push(h.fd ? '免費加倍' : '加倍');
    const res = h.code === 'bj' ? `<b class="win">Blackjack，派 ${fmt(h.w)}（含本金）</b>` : h.code === 'win' ? `<b class="win">贏${h.bonus ? `（21 點加碼 1 賠 ${h.bonus}）` : ''}，派 ${fmt(h.w)}${h.bet ? '（含本金）' : ''}</b>` : h.code === 'push' ? (h.p22 ? '荷官 22 點，和局' : '和局') + (h.bet ? '，退回本金' : '') : h.code === 'surrender' ? `投降，退回 ${fmt(h.w)}` : h.code === 'bust' ? '<span class="muted">爆牌，輸</span>' : '<span class="muted">輸</span>';
    st += h.bet; pay += h.w || 0;
    out.push(`<div class="bstep">${hands.length > 1 ? `第 ${i + 1} 手` : '主注'}　${h.cards.map(tbCard).join(' ')}　＝ ${bjPts(h.cards, h.split)}${tags.length ? '　' + tags.join('、') : ''}<br>押 ${fmt(h.bet)}　${res}</div>`);
  });
  const side = r.side || {};
  if (r.pp) { const x = side.pp || {}; st += r.pp; pay += x.w || 0; out.push(`<div class="bstep">邊注 完美對子　押 ${fmt(r.pp)}　${x.kind ? `<b class="win">${BJ_PP[x.kind] || x.kind}，派 ${fmt(x.w)}（含本金）</b>` : '<span class="muted">沒中</span>'}</div>`); }
  if (r.t3) { const x = side.t3 || {}; st += r.t3; pay += x.w || 0; out.push(`<div class="bstep">邊注 21+3　押 ${fmt(r.t3)}　${x.kind ? `<b class="win">${BJ_T3[x.kind] || x.kind}，派 ${fmt(x.w)}（含本金）</b>` : '<span class="muted">沒中</span>'}</div>`); }
  if (r.ins) { st += r.ins; pay += r.ins_win || 0; out.push(`<div class="bstep">保險　押 ${fmt(r.ins)}　${r.ins_win ? `<b class="win">荷官 Blackjack，派 ${fmt(r.ins_win)}（含本金）</b>` : '<span class="muted">荷官沒有 Blackjack，輸</span>'}</div>`); }
  if (r.log && r.log.length) out.push(`<div class="bstep muted">動作順序：${r.log.map((m) => BJ_MOVE[m] || m).join('、')}</div>`);
  if (r.auto) out.push('<div class="bstep muted">這一局放太久沒打完，系統代為停牌結算。</div>');
  out.push(`<div class="bstep fin">共押 ${fmt(Math.round(st * 100) / 100)} 點，派彩 <b>${fmt(Math.round(pay * 100) / 100)}</b> 點</div>`);
  return out.join('');
}

// ---- 賽馬、賽艇、賽車：哪一場、名次、這一場下的每一注（玩法、賠率、押多少、中多少） ----
function rcSteps(r) {
  const out = [], rank = r.rank || [], tk = r.tickets || [], unit = r.rc === 'car' ? '號車' : '號';
  out.push(`<div class="bstep hd">${r.at ? tw(r.at / 1000).slice(5, 16) + ' 開始下注的那一場　' : ''}${esc(r.label || '')}${r.cond ? '　' + esc(r.cond) : ''}</div>`);
  if (r.rc === 'car') out.push(`<div class="bstep">名次（第 1 到第 ${rank.length} 名）：${rank.map((x) => `<b>${esc(x.no)}</b>`).join('、')} ${unit}</div>`);
  else rank.forEach((x, i) => out.push(`<div class="bstep">第 ${i + 1} 名　<b>${esc(x.no)}</b> ${unit}${x.name ? '　' + esc(x.name) : ''}</div>`));
  if (r.extra) out.push(`<div class="bstep">${esc(r.extra)}</div>`);
  out.push('<div class="bstep hd">這一場下的注</div>');
  let wins = 0, sum = 0;
  tk.forEach((t) => { if (t.w > 0) wins++; sum += t.w || 0; out.push(`<div class="bstep">${t.t ? `<span class="muted">${tw(t.t).slice(11)}</span>　` : ''}<b>${esc(t.lab)}</b>　賠率 ${fmt(t.od)}　押 ${fmt(t.st)}　${hitTag(t.w)}</div>`); });
  out.push(`<div class="bstep fin">共 ${tk.length} 注，中 ${wins} 注，派彩 <b>${fmt(sum)}</b> 點</div>`);
  return out.join('');
}

// ---- 小遊戲：小瑪莉（停的燈、亮的燈、每一次比倍）、夜市小鋼珠（倍數、紅燈格、中不中）、戳戳樂（每一格戳到什麼） ----
const MARY_NM = { A: '蘋果', O: '橘子', M: '芒果', B: '鈴鐺', W: '西瓜', S: '雙星', 7: '77', R: 'BAR' }, MARY_BIG = { A: 5, O: 10, M: 15, B: 20, W: 20, S: 30, 7: 40, R: 100 };
// 24 燈（跟遊戲同一個順序）：[水果, 倍數]，L＝LUCKY
const MARY_L = [['O'], ['B'], ['R', 50], ['R'], ['A'], ['A', 3], ['M'], ['W'], ['W', 3], ['L'], ['A'], ['O', 3], ['O'], ['B'], ['7', 3], ['7'], ['A'], ['M', 3], ['M'], ['S'], ['S', 3], ['L'], ['A'], ['B', 3]].map(([s, m]) => (s === 'L' ? null : { s, m: m || MARY_BIG[s], small: !!m }));
const MARY_EV = { eat: () => '吃燈（這一局沒有派彩）', gift: (r) => `送燈 ×${r.k || r.lights.length}`, sx: () => '小三元（橘子＋芒果＋鈴鐺）', dx: () => '大三元（西瓜＋雙星＋77）', ds: () => '大四喜（四顆蘋果）', train: (r) => `開火車 ${r.n || r.lights.length} 節` };
const maryLamp = (i) => { const l = MARY_L[i]; return l ? `${l.small ? '小' : ''}${MARY_NM[l.s]} ×${l.m}` : 'LUCKY'; };
const PK_RISK = { low: '低', mid: '中', high: '高' };
const PU_SHOW = { coins: '推落金幣', shower: '金幣雨', ingot: '元寶', ingot2: '兩個元寶', bar: '金條' };
const POKE_NM = { p0: '銘謝惠顧', p1: '頭獎', p2: '二獎', p3: '三獎', p4: '四獎', p5: '五獎', p6: '六獎', p7: '七獎', p8: '八獎', p9: '九獎' };
// 骰寶押注區的名稱
const SB_NM = (id) => { if (id === 'big') return '大'; if (id === 'small') return '小'; if (id === 'odd') return '單'; if (id === 'even') return '雙'; if (id === 'any3') return '任何豹子';
  let m; if ((m = /^t(\d+)$/.exec(id))) return `總和 ${m[1]}`; if ((m = /^d(\d)$/.exec(id))) return `對子 ${m[1]}`; if ((m = /^tr(\d)$/.exec(id))) return `豹子 ${m[1]}`;
  if ((m = /^c(\d)(\d)$/.exec(id))) return `組合 ${m[1]}、${m[2]}`; if ((m = /^s(\d)$/.exec(id))) return `單骰 ${m[1]}`; return id; };
const sbTag = (d) => { const s = d[0] + d[1] + d[2]; return d[0] === d[1] && d[1] === d[2] ? `豹子，總和 ${s}` : `總和 ${s}，${s >= 11 ? '大' : '小'}${s % 2 ? '單' : '雙'}`; };
function mnSteps(r) {
  const out = [];
  if (r.mn === 'sicbo') {
    const B = r.bets || {}, W = r.wins || {}, d = r.dice || [];
    out.push(`<div class="bstep hd">開出 <b>${d.join('、')}</b>（${sbTag(d)}）</div>`);
    for (const id of Object.keys(B)) out.push(`<div class="bstep">${SB_NM(id)}　押 ${fmt(B[id])}　${hitTag(W[id] || 0)}</div>`);
    out.push(`<div class="bstep fin">派彩 <b>${fmt(Object.values(W).reduce((a, x) => a + x, 0))}</b> 點</div>`);
    return out.join('');
  }
  if (r.mn === 'mary') {
    const B = r.bets || {}, u = r.unit || 10, x = r.r || { lights: [] };
    out.push(`<div class="bstep hd">押注（每分 ${fmt(u)} 點）：${Object.keys(MARY_NM).filter((s) => B[s] > 0).map((s) => `${MARY_NM[s]} ${B[s]} 分`).join('、')}</div>`);
    out.push(`<div class="bstep">跑燈停在第 ${x.stop + 1} 燈：<b>${maryLamp(x.stop)}</b></div>`);
    if (x.ev && x.ev !== 'single' && MARY_EV[x.ev]) out.push(`<div class="bstep">LUCKY 特殊獎：<b>${MARY_EV[x.ev](x)}</b></div>`);
    if (x.jp) out.push(`<div class="bstep">JP 燈亮起：再送 ${x.jp} 燈</div>`);
    (x.lights || []).forEach((i) => { const l = MARY_L[i]; if (!l) return; const w = Math.round((B[l.s] || 0) * l.m * u * 100) / 100; out.push(`<div class="bstep">亮燈　<b>${maryLamp(i)}</b>　押 ${B[l.s] || 0} 分　${hitTag(w)}</div>`); });
    out.push(`<div class="bstep">這一局贏分 <b>${fmt(r.base)}</b> 點</div>`);
    (r.dbl || []).forEach((d, k) => out.push(`<div class="bstep">比倍第 ${k + 1} 次：猜${d.pick === 'big' ? '大（6–9）' : '小（1–4）'}，開 <b>${d.n}</b>，${d.res === 'win' ? `猜中，贏分 ${fmt(d.from)} → ${fmt(d.from * 2)}` : d.res === 'tie' ? '和局，贏分不變' : `沒猜中，贏分 ${fmt(d.from)} 歸零`}</div>`));
    if (r.auto) out.push('<div class="bstep muted">贏分放太久沒有收，系統代為收分。</div>');
    out.push(`<div class="bstep fin">派彩 <b>${fmt(r.win)}</b> 點</div>`);
  } else if (r.mn === 'pin') {
    const u = r.unit || 10, st = Math.round(r.coins * u * 100) / 100;
    out.push(`<div class="bstep hd">投 ${r.coins} 枚（每枚 ${fmt(u)} 點），共 ${fmt(st)} 點</div>`);
    out.push(`<div class="bstep">按白鈕停燈：倍數 <b>×${r.m}</b>，亮紅燈的是第 ${(r.red || []).map((i) => i + 1).join('、')} 格</div>`);
    out.push(`<div class="bstep">鋼珠${r.win ? '落進紅燈格' : '沒有落進紅燈格'}　${hitTag(r.win ? st * r.m : 0)}</div>`);
    out.push(`<div class="bstep fin">派彩 <b>${fmt(r.win ? st * r.m : 0)}</b> 點</div>`);
  } else if (r.mn === 'pusher') {
    const pay = Math.round(r.bet * r.m * 100) / 100;
    out.push(`<div class="bstep hd">投 1 枚，押 ${fmt(r.bet)} 點</div>`);
    out.push(`<div class="bstep">${r.m ? `${PU_SHOW[r.show] || '中獎'}：<b>×${r.m}</b>` : '這一枚沒有推落任何東西'}　${hitTag(pay)}</div>`);
    out.push(`<div class="bstep fin">派彩 <b>${fmt(pay)}</b> 點</div>`);
  } else if (r.mn === 'lantern') {
    const pay = Math.round(r.bet * r.cash * 100) / 100;
    out.push(`<div class="bstep hd">放一盞天燈，押 ${fmt(r.bet)} 點${r.ac ? `，自動收手設在 ${r.ac} 倍` : ''}</div>`);
    out.push(`<div class="bstep">這一盞的燒毀倍數：<b>${r.crash >= 1000 ? '飛到最高倍沒有燒毀' : '×' + Number(r.crash).toFixed(2)}</b></div>`);
    out.push(`<div class="bstep">${r.cash ? `在 <b>×${Number(r.cash).toFixed(2)}</b> 收手${r.auto ? '（系統代為結算）' : ''}` : '沒有在燒毀前收手'}　${hitTag(pay)}</div>`);
    out.push(`<div class="bstep fin">派彩 <b>${fmt(pay)}</b> 點</div>`);
  } else if (r.mn === 'plinko') {
    const path = r.path || [];
    out.push(`<div class="bstep hd">押 ${fmt(r.bet)} 點，${r.rows} 排・${PK_RISK[r.risk] || ''}風險</div>`);
    out.push(`<div class="bstep">珠子路線：${path.map((x) => (x ? '右' : '左')).join(' ')}</div>`);
    out.push(`<div class="bstep">落在左起第 ${r.k + 1} 格（共 ${r.rows + 1} 格）：<b>×${r.m}</b>　${hitTag(Math.round(r.bet * r.m * 100) / 100)}</div>`);
    out.push(`<div class="bstep fin">派彩 <b>${fmt(Math.round(r.bet * r.m * 100) / 100)}</b> 點</div>`);
  } else {
    const pk = r.picks || []; let sum = 0, wins = 0;
    out.push(`<div class="bstep hd">每格 ${fmt(r.bet)} 點，戳 ${pk.length} 格</div>`);
    pk.forEach((x, i) => { sum += x.w || 0; if (x.m > 0) wins++; out.push(`<div class="bstep">${x.h != null ? `第 ${x.h + 1} 格` : `第 ${i + 1} 戳`}　<b>${POKE_NM[x.key] || ''}</b>${x.m > 0 ? ` ×${x.m}` : ''}　${hitTag(x.w)}</div>`); });
    out.push(`<div class="bstep fin">共 ${pk.length} 格，中 ${wins} 格，派彩 <b>${fmt(sum)}</b> 點</div>`);
  }
  return out.join('');
}

// ---- 夢幻娃娃機 ----
const CL_NM = { bunny: '小兔', penguin: '企鵝', kitten: '虎斑貓', bear: '泰迪熊', unicorn: '獨角獸', elephant: '天使小象', dragon: '金龍', panda: '鑽石熊貓', lion: '皇冠獅王' };
const CL_M = { bunny: 2, penguin: 3, kitten: 5, bear: 8, unicorn: 20, elephant: 30, dragon: 50, panda: 88, lion: 188 };
const CL_OUT = { win: '夾中', slip: '夾起來又滑掉', near: '差一點', empty: '落空' };
const clGrabLine = (x, bet) => (x.kind && CL_NM[x.kind] ? `對準 <b>${CL_NM[x.kind]}</b>（獎金 ${fmt(Math.round(CL_M[x.kind] * bet * 100) / 100)}）` : '沒有對到娃娃') + `，${CL_OUT[x.out] || x.out}` + (x.hk > 1 ? `，是<b>隱藏版 ×${x.hk}</b>` : '');
function clSteps(r) {
  const out = [], bet = r.bet;
  if (r.cl === 'grab') {
    out.push(`<div class="bstep hd">每次 ${fmt(bet)} 點，${r.auto ? '自動' : '手動'}下爪（第 ${(r.stage || 0) + 1} 關）</div>`);
    out.push(`<div class="bstep">${clGrabLine(r, bet)}${r.acc > 0 && r.acc < 1 ? '（下爪位置偏離中心）' : ''}　${hitTag(r.pay)}</div>`);
    out.push(`<div class="bstep fin">派彩 <b>${fmt(r.pay)}</b> 點</div>`);
    return out.join('');
  }
  const got = r.got || [], trig = r.trig ? r.trig.pay || 0 : 0;
  out.push(`<div class="bstep hd">${r.free === 'clear' ? '免費保夾模式（六關全過贈送）' : r.free ? '免費保夾模式（連續沒夾中贈送）' : `保夾模式（花費 ${fmt(Math.round(100 * bet * 100) / 100)} 點）`}，每次 ${fmt(bet)} 點</div>`);
  if (r.trig) out.push(`<div class="bstep">進保夾前的那一爪：${clGrabLine(r.trig, bet)}　${hitTag(r.trig.pay)}</div>`);
  out.push(`<div class="bstep">90 秒內下爪 ${r.n || 0} 次，夾到 ${got.length} 隻</div>`);
  got.forEach(([k, h, w], i) => out.push(`<div class="bstep">第 ${i + 1} 隻　<b>${CL_NM[k] || k}</b>${h > 1 ? `　隱藏版 ×${h}` : ''}　${hitTag(w)}</div>`));
  if (r.gift) out.push(`<div class="bstep">一隻都沒夾到，送安慰獎：<b>${CL_NM[r.gift] || r.gift}</b>　${hitTag(r.total)}</div>`);
  if (r.auto) out.push('<div class="bstep muted">保夾的時間到了沒有回來結算，系統代為結算。</div>');
  out.push(`<div class="bstep fin">${r.trig ? `保夾夾到 ${fmt(r.total)} 點，連同前一爪，` : ''}派彩 <b>${fmt(Math.round((trig + (r.total || 0)) * 100) / 100)}</b> 點</div>`);
  return out.join('');
}

// ---- 射龍門（多人底池）：一筆注單＝一整局（放底注到底池射光或繞完 5 圈）----
const SL_R = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], SL_S = ['♣', '♦', '♥', '♠'];
const slCard = (c) => `<b>${SL_R[c % 13]}${SL_S[Math.floor(c / 13)]}</b>`;
const SL_RES = { win: '射中', out: '射出', post: '撞柱（輸 2 倍）', triple: '三條（輸 3 倍）' };
function slSteps(d) {
  const out = [`<div class="bstep hd">${d.players} 人同桌，每人底注 ${fmt(d.ante)}，開局底池 ${fmt(d.pot0)}</div>`];
  if (!d.shots.length) out.push('<div class="bstep muted">這一局沒有射門（都不射或門柱相鄰）</div>');
  d.shots.forEach((x) => out.push(`<div class="bstep">第 ${x.lap} 圈　門柱 ${slCard(x.p[0])} ${slCard(x.p[1])}　${x.side ? (x.side === 'hi' ? '猜大' : '猜小') + '，' : ''}押 ${fmt(x.bet)}　開出 ${slCard(x.c)}：${SL_RES[x.res] || x.res}　${x.d > 0 ? `<b class="win">+${fmt(x.d)}</b>` : `<b class="lose">${fmt(x.d)}</b>`}</div>`));
  if (d.rake) out.push(`<div class="bstep muted">射中贏的錢抽 5%：共 ${fmt(d.rake)}</div>`);
  if (d.refund) out.push(`<div class="bstep">繞完 ${d.laps} 圈底池沒射光，平均退回 ${fmt(d.refund)}</div>`);
  return out.join('');
}

// 完整明細。b＝/api/bet/:id 回來的 bet
export function detailHtml(b) {
  const d = b.detail || {}, wl = Math.round((b.payout - b.stake) * 100) / 100, r = b.result || {};
  const row = (k, v) => `<div class="brow"><span>${k}</span><span>${v}</span></div>`;
  let steps = '';
  try {
    if (d.shots) steps = slSteps(d);
    else if (r.rc) steps = rcSteps(r);
    else if (r.mn) steps = mnSteps(r);
    else if (r.cl) steps = clSteps(r);
    else if (r.tickets) steps = scSteps(r);
    else if (r.lt && LT_STEPS[r.lt]) steps = LT_STEPS[r.lt](r);
    else if (r.tb && TB_OUT[r.tb]) steps = tbSteps(r);
    else if (r.bj && r.hands) steps = bjSteps(r);
    else if (r.events) steps = neonSteps(r.events, d.bet || b.stake);
    else if (r.round && DS_STEPS[b.game_id]) steps = DS_STEPS[b.game_id](r.round, d.bet || b.stake);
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
.bdet .bc.nx{visibility:hidden}
`;
