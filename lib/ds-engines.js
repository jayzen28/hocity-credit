// DopeSlot 自家老虎機（引擎從遊戲頁抽出來的那幾款）：伺服器下注和 RTP 模擬（scripts/rtp.mjs）共用同一份「開一局」的寫法。
// 每款的 playRound 參數不同，寫法都照遊戲頁 spin() 裡「正式版由遊戲伺服器完成」那一段。一律用 94 版，彩金池關。
import * as g1 from './engines/g1.js';
import * as g2 from './engines/g2.js';
import * as g3 from './engines/g3.js';
import * as luckylamb from './engines/luckylamb.js';
import * as catgirls from './engines/catgirls.js';
import * as dragonpalace from './engines/dragonpalace.js';
import * as crownfruit from './engines/crownfruit.js';
import * as super7 from './engines/super7.js';
import * as shanghai from './engines/shanghai.js';
import * as gummie from './engines/gummie.js';
import * as forge from './engines/forge.js';

export const DS_MODS = { g1, g2, g3, luckylamb, catgirls, dragonpalace, crownfruit, super7, shanghai, gummie, forge };
// 引擎代號 → 大廳的遊戲 id
export const DS_GAME_ID = { g1: 'fortune-gods-vault', g2: 'night-market-tycoon', g3: 'eye-of-horus', luckylamb: 'golden-lucky-lamb', catgirls: 'hot-cat-girls', dragonpalace: 'dragon-palace-treasure', crownfruit: 'royal-crown-777', super7: 'super-777', shanghai: 'shanghai-nights', gummie: 'gummie-party', forge: 'thunder-forge' };
// 有「集滿送免費」這種跨局進度的遊戲：進度存在伺服器（每個帳號、每個押注各一份）。這裡是剛開始的進度
export const DS_STATE0 = { super7: super7.ENGINE.STATE0, shanghai: shanghai.ENGINE.STATE0 };
const V = 94;
// 開一局：rng＝0～1 亂數；bought＝BUYS 裡買的那一項（沒買是 null）；st＝這個押注的進度（只有 DS_STATE0 裡的遊戲有，會被改）。
// 回傳 { round, w }，w＝贏分是「押注」的幾倍；有的遊戲另外給 pay(B)＝押 B 點時實際派的點數（每一轉各自進位的遊戲）
export const DS_DRAW = {
  g1: (rng, bought) => {
    const E = g1.ENGINE, ver = E.VERSIONS[V];
    const M = bought ? E.makeModel(null, null, bought.ps) : E.makeModel(null, null, ver);
    const FM = bought ? E.makeModel(E.WILD_W + E.FREE_WILD_BONUS, null, bought.ps) : E.makeModel(E.WILD_W + E.FREE_WILD_BONUS, null, ver);
    const round = E.playRound(M, rng, bought ? 'free' : null, FM, bought ? bought.opts : null); // 購買＝保證進免費遊戲
    return { round, w: round.total / 40 }; // 40 條線：total 是「每線押注」的倍數
  },
  g2: (rng, bought) => {
    const E = g2.ENGINE, LOW_W = 12.2; // LOW_W 跟遊戲頁一致
    const M = E.makeModel(LOW_W, E.SCAT_W, bought ? bought.ps : E.VERSIONS[V]);
    const round = E.playRound(M, rng, bought ? 'free' : null, bought ? bought.opts : null);
    return { round, w: round.total };
  },
  g3: (rng, bought) => {
    const E = g3.ENGINE, ver = E.VERSIONS[V];
    const M = bought ? E.makeModel(null, 0, 0, bought.ps) : E.makeModel(null, E.ORB_W, 0, ver);
    const FM = bought ? Object.assign(E.makeModel(null, bought.orbW || E.ORB_W_FREE, 0, bought.ps), { omin: bought.omin || 0 }) : E.makeModel(null, E.ORB_W_FREE, 0, ver);
    const round = E.playRound(M, FM, rng, bought ? 'free' : null, bought ? bought.opts : null);
    return { round, w: round.total };
  },
  luckylamb: (rng, bought) => {
    const E = luckylamb.ENGINE, ps = bought ? bought.ps : E.VERSIONS[V];
    const round = E.playRound(E.makeModel({ ps }), rng, null, E.freeModelsFor(ps), bought ? bought.opts : null);
    return { round, w: round.total };
  },
  catgirls: (rng, bought) => {
    const E = catgirls.ENGINE, ps = bought ? bought.ps : E.VERSIONS[V];
    const round = E.playRound(E.makeModel({ ps }), rng, null, E.makeModel({ ps, bellW: E.BELL_W_FREE, bw: E.FREE_BW }), bought ? bought.opts : null);
    return { round, w: round.total };
  },
  dragonpalace: (rng, bought) => {
    const E = dragonpalace.ENGINE;
    const M = bought ? E.makeModel({ ps: bought.ps, hp: bought.hp }) : E.makeModel({ ps: E.VERSIONS[V] });
    const round = E.playRound(M, rng, null, M, bought ? bought.opts : null);
    return { round, w: round.total };
  },
  // 皇冠水果盤：5 軸各停一格（stops），20 條線＋任意 7；沒有免費遊戲。用 20 當押注算，贏分是整數，再除回倍數
  crownfruit: (rng) => {
    const E = crownfruit.ENGINE, stops = E.STRIPS.map((x) => Math.floor(rng() * x.length));
    const g = E.gridOf(stops), res = E.evalGrid(g, E.NL);
    // 盤面與中獎線一起存進注單（x＝押注的幾倍），查注單時不用再重算
    const round = { stops, g: g.map((c) => c.join('')), wins: res.wins.map((w) => ({ i: w.i, sym: w.sym, n: w.n, x: w.pay / E.NL })), any7: res.any7 ? { n: res.any7.n, x: res.any7.pay / E.NL } : null, total: res.win / E.NL };
    return { round, w: res.win / E.NL };
  },
  // 超7水果：3×3、8 條線；三荔枝／三鈴鐺連線倒數，數到 0 送一轉
  super7: (rng, bought, st) => {
    const round = super7.ENGINE.playRound(rng, st);
    return { round, w: round.total };
  },
  // 夜上海：主遊戲收集密碼，集滿 4 個進「潛入行動」；可以直接買（100 倍、500 倍）
  shanghai: (rng, bought, st) => {
    const E = shanghai.ENGINE, round = E.playRound(rng, bought ? bought.mode : null, st || E.STATE0());
    return { round, w: round.total, pay: (B) => E.payFor(round, B) };
  },
  // Gummie Party：7×7 三消連鎖＋免費遊戲倍數格；買免費遊戲 100 倍。round.ev＝起始盤面＋補糖序列（遊戲頁用 replayRound 重跑出一樣的過程）
  gummie: (rng, bought) => {
    const r = gummie.ENGINE.M.play(rng, !!bought);
    const r2 = (v) => Math.round(v * 1e4) / 1e4, one = (sp, type) => ({ type, win: r2(sp.win), scat: sp.scat, n: sp.steps.length, ...(sp.add ? { add: sp.add } : {}) });
    const spins = (r.base ? [one(r.base, 'base')] : []).concat(r.fs ? r.fs.spins.map((sp) => one(sp, 'free')) : []);
    return { round: { ev: r.ev, spins, total: r.total, ...(r.capped ? { capped: 1 } : {}) }, w: r.total };
  },
  // 雷神鍛造廠：鐵砧 29 格、5 格以上相連消除＋重鑄（升一級）連鎖；免費遊戲鍛造倍數；買免費遊戲 100 倍。round.ev＝每一轉的開局盤面＋新符號序列（遊戲頁用 replay 重跑出一樣的過程）
  forge: (rng, bought) => {
    const E = forge.ENGINE, r = bought ? { spin: null, ...E.buy(rng) } : E.play(rng);
    const r2 = (v) => Math.round(v * 1e4) / 1e4, one = (sp, type) => ({ type, win: r2(sp.win), scat: sp.nScat, n: sp.steps.length, rf: sp.reforges, mult: sp.mult, ...(sp.retrig ? { add: sp.retrig } : {}), ...(sp.strike ? { st: sp.strike.n } : {}) });
    const spins = (r.spin ? [one(r.spin, 'base')] : []).concat(r.fs ? r.fs.spins.map((sp) => one(sp, 'free')) : []);
    const raw = (r.spin ? r.spin.win : 0) + (r.fs ? r.fs.spins.reduce((a, x) => a + x.win, 0) : 0);
    return { round: { ev: E.evOf(r), spins, total: r.total, ...(raw > r.total + 1e-9 ? { capped: 1 } : {}) }, w: r.total };
  },
};
