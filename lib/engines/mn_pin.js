// 由 dopeslot/pinball/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
export const BASE_RTP = 0.93;
export function make(RTP_IN) {
const PIN = (() => {
  const W = 360, H = 560, R = 7;                  // 珠子半徑
  const G = 520;                                  // 盤面傾斜後的有效重力 px/s²
  const LANES = 12, LX0 = 14, LX1 = 320, LANE_TOP = 440, FLOOR = 522;
  const LW = (LX1 - LX0) / LANES;
  const ARC = { cx: 180, cy: 182, r: 166 };       // 上方弧形軌道（內側）
  const RTP = RTP_IN == null ? 0.93 : RTP_IN; // 力道 0→1 對應初速 640→770：越小力越往右落，拉到底沿左牆落在左邊幾格。HD：撞釘後水平速度衰減，讓落點跟力道有明顯關係。
  const CFG = { VMIN: 640, VSPAN: 130, VFULL: 900, EK: .7, ES: .03, SD: .6, SX: .4, VT: 12, ROWS: 9, RY: 28, PD: .7, AF: .999, HD: .35 };
  const MULTS = [2, 4, 6, 8, 10];
  const MULT_P = [0.40, 0.25, 0.15, 0.12, 0.08];  // 停到各倍數的機率
  const RED_N = { 2: 5, 4: 4, 6: 3, 8: 2, 10: 1 };  // 各倍數亮紅燈的格數（夜市機台常見規則）
  // 亮燈位置規則：倍數越高越偏右（右側要靠小力道、較難控制）。[範圍起, 範圍迄, 取幾格]
  const RED_RULE = {
    2: [[0, 5, 3], [6, 11, 2]],
    4: [[0, 5, 2], [6, 11, 2]],
    6: [[0, 5, 1], [6, 11, 2]],
    8: [[3, 6, 1], [8, 11, 1]],
    10: [[9, 11, 1]]
  };
  // ── 靜態幾何 ──
    const pins = [];
  // 釘陣：9 排、每排間距 28、釘距 32 交錯；第一排包防撞套；左右靠牆各一根貼牆釘（珠子不會沿牆直落，也不會卡在牆邊）
  for (let row = 0; row < CFG.ROWS; row++) {
    const y = 175 + row * CFG.RY, off = row % 2 ? 16 : 0;
    for (let x = 30 + off; x <= 302; x += 32) if (row || (x > 50 && x < 290)) pins.push([x, y, row === 0 ? 1 : 0]);   // 第一排避開弧形軌道兩端
    if (off) pins.push([16, y, row === 1 ? 2 : 0]); else pins.push([320, y, 0]);   // 左上第一根貼牆釘是彈釘：沿左側滑下的球被彈回右邊   // 只在不會卡珠的排加貼牆釘
  }
  // 格子上方一排導引釘
  for (let i = 0; i <= LANES; i++) pins.push([LX0 + i * LW, LANE_TOP - 14, 0]);
  const PR = 3.6, PR_SLEEVE = 5.2;   // 一般釘／包防撞套的釘
  pins.forEach(p => p.push(p[2] === 1 ? PR_SLEEVE : PR));
  const segs = [];   // [x1,y1,x2,y2]
  segs.push([12, ARC.cy, 12, FLOOR]);                 // 左牆
  segs.push([348, ARC.cy, 348, FLOOR + 20]);          // 右牆（發射道外側）
  segs.push([324, 150, 324, FLOOR + 20]);             // 發射道內側牆
  for (let i = 1; i < LANES; i++) { const x = LX0 + i * LW; segs.push([x, LANE_TOP, x, FLOOR]); }   // 格子隔板
  segs.push([12, FLOOR, LX1 + 4, FLOOR]);             // 格子底
  segs.push([LX1 + 4, LANE_TOP - 6, LX1 + 4, FLOOR]); // 最右格與發射道之間
  // 空間格網加速釘子碰撞
  const CELL = 24, grid = new Map();
  pins.forEach((p, i) => { const k = ((p[0] / CELL) | 0) + ',' + ((p[1] / CELL) | 0); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  function nearPins(x, y) {
    const cx = (x / CELL) | 0, cy = (y / CELL) | 0, out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const a = grid.get((cx + dx) + ',' + (cy + dy)); if (a) out.push(...a); }
    return out;
  }
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  // ── 模擬一顆珠 ──
  // power 0–1；p = { seed, vk, e, jit, steer:{x}|null }；回傳 { lane|-1(回到發射道), frames:[x,y...], hits:[[frame,speed],...] }
  const DT = 1 / 240;
  function simulate(power, p, record) {
    const rnd = mulberry(p.seed);
    let x = 336, y = FLOOR + 6, vx = 0, vy = -launchSpeed(power) * p.vk;
    const frames = record ? [] : null, hits = record ? [] : null;
    let lastHit = -99, settle = 0;
    for (let f = 0; f < 240 * 25; f++) {
      vy += G * DT;
      if (p.steer && y > 200 && y < LANE_TOP) vx += Math.sign(p.steer.x - x) * Math.min(420 * (p.sk || 1), Math.abs(p.steer.x - x) * 10 * (p.sk || 1)) * DT;
      x += vx * DT; y += vy * DT;
      // 弧形軌道（只在上半部）
      if (y < ARC.cy) {
        const dx = x - ARC.cx, dy = y - ARC.cy, d = Math.hypot(dx, dy), lim = ARC.r - R;
        if (d > lim) { const nx = dx / d, ny = dy / d; x = ARC.cx + nx * lim; y = ARC.cy + ny * lim; const vn = vx * nx + vy * ny; if (vn > 0) { vx -= (1 + 0.15) * vn * nx; vy -= (1 + 0.15) * vn * ny; vx *= CFG.AF; vy *= CFG.AF; } }
      }
      // 釘子
      for (const i of nearPins(x, y)) {
        const [px, py, kind, pr] = pins[i], dx = x - px, dy = y - py, d = Math.hypot(dx, dy), md = R + pr;
        if (d < md && d > 0) {
          let nx = dx / d, ny = dy / d;
          const a = (rnd() - .5) * p.jit, ca = Math.cos(a), sa = Math.sin(a); [nx, ny] = [nx * ca - ny * sa, nx * sa + ny * ca];
          x = px + nx * md; y = py + ny * md;
          if (ny < -.9 && vx * vx + vy * vy < 6400) vx += (Math.abs(nx) > .02 ? Math.sign(nx) : (rnd() < .5 ? -1 : 1)) * 35;   // 不會停在釘子正上方
          const vn = vx * nx + vy * ny;
          if (vn < 0) { const ee = kind === 2 ? CFG.EK : kind === 1 ? CFG.ES : p.e, dmp = kind === 1 ? CFG.SD : CFG.PD; vx -= (1 + ee) * vn * nx; vy -= (1 + ee) * vn * ny; if (-vn > CFG.VT) { vx *= dmp * (kind === 2 ? 1 : kind === 1 ? CFG.SX : (p.hd ?? CFG.HD)); vy *= dmp; }   // 只在撞擊時減速，滾過釘子不減速
            if (record && f - lastHit > 6) { hits.push([f, -vn]); lastHit = f; } }
        }
      }
      // 牆與隔板
      for (const s of segs) {
        const [x1, y1, x2, y2] = s, ex = x2 - x1, ey = y2 - y1, L2 = ex * ex + ey * ey;
        let t = ((x - x1) * ex + (y - y1) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = x1 + ex * t, qy = y1 + ey * t, dx = x - qx, dy = y - qy, d = Math.hypot(dx, dy);
        if (d < R && d > 0) { const nx = dx / d, ny = dy / d; x = qx + nx * R; y = qy + ny * R; const vn = vx * nx + vy * ny; if (vn < 0) { vx -= (1 + 0.35) * vn * nx; vy -= (1 + 0.35) * vn * ny; vx *= .97; } }
      }
      if (record && f % 2 === 0) frames.push(x, y);
      // 回到發射道（力道太小）
      if (x > 326 && y > 200 && vy > 0) { if (record) frames.push(x, y); return { lane: -1, frames, hits, f }; }
      // 落定
      if (y > FLOOR - R - 2 && Math.abs(vy) < 40 && Math.abs(vx) < 40) { if (++settle > 30) { const lane = Math.max(0, Math.min(LANES - 1, Math.floor((x - LX0) / LW))); if (record) frames.push(x, y); return { lane, frames, hits, f }; } }
      else settle = 0;
    }
    return { lane: Math.max(0, Math.min(LANES - 1, Math.floor((x - LX0) / LW))), frames, hits, f: 240 * 25 };
  }
  // ── 一局的結果（按白鈕時）──
  function decide(rnd) {
    let r = rnd(), mi = 0; for (; mi < MULTS.length - 1; mi++) { if (r < MULT_P[mi]) break; r -= MULT_P[mi]; }
    const m = MULTS[mi], n = RED_N[m];
    const red = [];
    for (const [a, b, k] of RED_RULE[m]) {
      const pool = []; for (let i = a; i <= b; i++) pool.push(i);
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      red.push(...pool.slice(0, k));
    }
    red.sort((a, b) => a - b);
    const win = rnd() < RTP / m;
    return { mi, m, red, win, nearMiss: !win && rnd() < 0.45 };
  }
  // 力道→初速：照彈簧原理，出球速度與拉桿拉下的距離成正比（拉一半＝一半速度）。
  // 拉太少球出不了發射道會退回；約拉七成以上才出得去；越接近拉到底越往左，拉到底繞過整個弧形軌道、從左側衝下撞彈釘。
  function launchSpeed(p) { return CFG.VFULL * p; }
  // ── 發射：找一條落進目標的軌跡 ──
  // 先用玩家的力道算「自然落點」；再在不可察覺的範圍內（初速 ±1.5%→±5%、釘子彈性）試算，
  // 挑最接近自然落點、且符合本局結果的軌跡。所以力道決定落在哪一區，中或不中仍由本局結果決定。
  function shoot(power, round, rnd, budgetMs = 240) {
    const red = new Set(round.red);
    const near = l => red.has(l - 1) || red.has(l + 1);
    const okStrict = l => l >= 0 && (round.win ? red.has(l) : !red.has(l) && (!round.nearMiss || near(l)));
    const okLoose = l => l >= 0 && (round.win ? red.has(l) : !red.has(l));
    const mk = sp => ({ seed: (rnd() * 2 ** 31) | 0, vk: 1 + (rnd() - .5) * 2 * sp, e: .1 + rnd() * .1, jit: .03 });
    const p0 = mk(0); p0.vk = 1;
    const nat = simulate(power, p0, false);
    if (nat.lane === -1) return { ...simulate(power, p0, true), p: p0, tries: 1, back: true };   // 力道不足，珠子回發射道
    const t0 = Date.now(); let best = null, bestD = 99, tries = 0;
    const consider = (p, lane) => { const d = Math.abs(lane - nat.lane) + (okStrict(lane) ? 0 : .5); if (d < bestD) { best = p; bestD = d; } };
    if (okLoose(nat.lane)) consider(p0, nat.lane);
    for (const sp of [.015, .03, .05]) {
      for (let k = 0; k < 120 && Date.now() - t0 < budgetMs; k++) {
        tries++; const p = mk(sp), res = simulate(power, p, false);
        if (okLoose(res.lane)) consider(p, res.lane);
        if (best && bestD <= (sp === .015 ? 1 : 2)) break;
      }
      if (best && bestD <= 2.5) break;
    }
    // 目標離自然落點太遠：允許「彈得比較活」的軌跡（釘子彈性高、水平不衰減），像撞到好運的一彈
    for (let k = 0; !best && k < 200 && Date.now() - t0 < budgetMs + 200; k++) {
      tries++; const p = { ...mk(.05), e: .3 + rnd() * .25, hd: .85 + rnd() * .15 }, res = simulate(power, p, false);
      if (okLoose(res.lane)) consider(p, res.lane);
    }
    if (best) return { ...simulate(power, best, true), p: best, tries, nat: nat.lane };
    // 後備：最後一段輕推到最近的目標格
    const pool = [...Array(LANES).keys()].filter(okLoose).sort((a, b) => Math.abs(a - nat.lane) - Math.abs(b - nat.lane)), lane = pool[0] ?? round.red[0];
    for (let k = 0; k < 60; k++) {
      const p = { ...mk(.015), steer: { x: LX0 + (lane + .5) * LW } };
      const res = simulate(power, p, true);
      if (okLoose(res.lane)) return { ...res, p, tries, steered: true, nat: nat.lane };
    }
    for (let k = 0; k < 200; k++) {   // 最後手段：較強的導引，直到落進符合結果的格子
      const p = { ...mk(.03), steer: { x: LX0 + (lane + .5) * LW }, sk: 2.5 }, res = simulate(power, p, true);
      if (okLoose(res.lane)) return { ...res, p, tries, steered: true, nat: nat.lane };
    }
    return { ...simulate(power, { ...mk(0), steer: { x: LX0 + (lane + .5) * LW }, sk: 3 }, true), tries, steered: true, nat: nat.lane };
  }
  return { CFG, RED_RULE, W, H, R, PR, PR_SLEEVE, pins, segs, ARC, LANES, LX0, LX1, LW, LANE_TOP, FLOOR, MULTS, MULT_P, RED_N, RTP, DT, simulate, decide, shoot, mulberry };
})();
return PIN;
}
