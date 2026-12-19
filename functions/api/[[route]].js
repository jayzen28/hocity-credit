// 豪彩城 信用盤 API（Cloudflare Pages Functions）
// 規格：https://claude.ai/artifact/1ATdKyASycQzWqmazScX3R
import {
  json, fail, HttpError, readJson, now, randomHex, hashPassword, safeEqual,
  getCookie, sessionCookie, clientIp, COOKIE, SESSION_TTL,
  LEVELS, LV, canBet, canHaveChildren, hasShare, STATUS, GAME_CATS, USERNAME_RE,
  CURRENCIES, CODE_RE, COUNTRY_RE, clientCountry,
} from '../../lib/util.js';
import { GAMES, GAME_CATS as LOBBY_CATS } from '../../lib/games.js';
import { NeonEngine } from '../../lib/neon.js';
import { DS_MODS, DS_DRAW, DS_STATE0 } from '../../lib/ds-engines.js';
import { SC_MODS, scTicket, scWin, scW } from '../../lib/sc-engines.js';
import { LT } from '../../lib/lt-engines.js';
import { TB, tbParse, tbPlay } from '../../lib/tb-engines.js';
import { BJ_VARIANT, bjBad, bjRules, bjK, bjDeal, bjAct, bjAuto, bjPublic, bjResult } from '../../lib/bj-engines.js';
import { RC_GAME, rcBad, rcPlan, rcTimes, rcLocate, rcStartMs, rcCloseMs, rcEndMs, rcRevealed, rcParse, rcWins, rcInfo, rcKnown, rcSetSeed, rcCandSeed, rcPayouts, rcChoose, rcRhythm, rcCandCount, rcBaseRtp, RC_CTL } from '../../lib/rc-engines.js';
import { CL, CL_BASE_RTP, clState0, clKindOk, clGrab, clBuyOpen, clBuyGrab, clBuyEnd, clBuyCost } from '../../lib/cl-engines.js';
import { MN_GAME, MN_BASE, mnEngine, maryBets, marySpin, maryDouble, pinDecide, pokeDraw, pokeHoles, PLINKO_ROWS, PLINKO_RISKS, plinkoDrop, pusherPlay, sicboBets, sicboRoll, SL, slAuto, slOpen, slDue, slNext, slCash, slMult } from '../../lib/mn-engines.js';
import { RTP_STATS, RTP_MAX, RTP_MIN, RTP_MIN_CLAW, govFor, govDraw, rtpRange, monthAdj, prevWeight, monthGov } from '../../lib/rtp.js';

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '') || '/';
  const method = request.method;
  maybeArchive(ctx); // 舊盤面封存：有流量時順便做，不影響這次請求
  maybeSweepBj(ctx); // 21 點打到一半沒回來的局：有流量時順便代為停牌結算
  maybeRebate(ctx); // 每天中午 12 點後發放前一天的退水：有流量時順便做
  // 遊戲（dopeslot.net）呼叫的 RGS 接口：跨網域，用 token 驗身分，錯誤用 Stake 的錯誤碼
  if (path.startsWith('/rgs/')) return rgsHandle(ctx, url, path.slice(4), method);
  // 多人牌桌伺服器（room/）呼叫的錢包接口
  if (/^\/mp\/(sit|leave|round|topup)$/.test(path) && method === 'POST') { try { return await mpInternal(ctx, path); } catch (e) { console.error('mp', e); return fail(String(e && e.message || e).includes('CHECK') ? '額度不足' : '系統忙碌', 500, 'server_error'); } }
  try {
    if (!env.DB) throw new HttpError('資料庫未設定', 500, 'no_db');
    if (method !== 'GET') {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) throw new HttpError('來源不符', 403, 'bad_origin');
    }
    const r = ROUTES.find((x) => x.method === method && x.re.test(path));
    if (!r) return fail('找不到此功能', 404, 'not_found');
    const m = path.match(r.re);
    return await r.fn({ ...ctx, url, params: m.slice(1), db: env.DB });
  } catch (e) {
    if (e instanceof HttpError) return fail(e.message, e.status, e.code);
    const msg = String(e && e.message || e);
    if (msg.includes('CHECK constraint failed')) return fail('額度不足', 400, 'insufficient');
    console.error(e);
    return fail('系統忙碌，請稍後再試', 500, 'server_error');
  }
}

const ROUTES = [];
const route = (method, pattern, fn) => ROUTES.push({ method, re: new RegExp('^' + pattern + '$'), fn });

// ============ 共用 ============
const ACC_COLS = 'id, parent_id, level, path, username, nickname, status, balance, share_pct, unit_value, code, currency, ip_lock, ip_countries, note, must_change_pw, created_at, last_login_at, rebate_debt';

async function getAccount(db, id) {
  return db.prepare(`SELECT ${ACC_COLS} FROM accounts WHERE id = ?`).bind(id).first();
}

function pathIds(acc) {
  return acc.path.split('/').filter(Boolean).map(Number);
}

// 往上整條線（含自己）的狀態：任何一層凍結/停用就不能登入，任何一層停押就不能下注
async function effectiveStatus(db, acc) {
  const ids = pathIds(acc);
  const rows = (await db.prepare(`SELECT id, status FROM accounts WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
  const set = new Set(rows.map((r) => r.status));
  if (set.has('disabled')) return 'disabled';
  if (set.has('frozen')) return 'frozen';
  if (set.has('pending')) return 'pending'; // 推薦註冊、還沒審核
  if (set.has('nobet')) return 'nobet';
  return 'active';
}

// 所屬股東（大股東回傳 null）：代號、幣別、幣值、IP 綁定都沿用股東的設定
async function shareholderOf(db, acc) {
  if (acc.level === LV.BOSS) return null;
  if (acc.level === LV.SHAREHOLDER) return acc;
  return getAccount(db, pathIds(acc)[1]);
}

async function lineInfo(db, acc) {
  const sh = await shareholderOf(db, acc);
  if (!sh) return null;
  return {
    shareholder_id: sh.id, code: sh.code, currency: sh.currency,
    currency_name: (CURRENCIES.find((c) => c.id === sh.currency) || {}).name || sh.currency,
    unit_value: sh.unit_value, ip_lock: !!sh.ip_lock, ip_countries: sh.ip_countries,
  };
}

// 能下注的帳號（代理、會員、好友）看不到自己這條線的幣別和幣值（Jay 2026-12-14）：只留代號與登入地區
function lineForViewer(me, line) {
  if (!line || !canBet(me.level)) return line;
  const { currency, currency_name, unit_value, ...rest } = line;
  return rest;
}

// 股東開了 IP 綁定時，整條線只能從指定國家連線（大股東不受限）
async function checkCountry(db, acc, request, line) {
  const info = line !== undefined ? line : await lineInfo(db, acc);
  if (!info || !info.ip_lock) return;
  const c = clientCountry(request);
  if (!c) return; // 本機開發沒有國家資訊
  const allow = info.ip_countries.split(',').map((x) => x.trim()).filter(Boolean);
  if (allow.length && !allow.includes(c)) throw new HttpError(`此帳號不開放從目前所在地區（${c}）登入或下注`, 403, 'country_blocked');
}

async function ratesOf(db, id) {
  const rows = (await db.prepare('SELECT cat, pct FROM rebate_rates WHERE account_id = ?').bind(id).all()).results;
  const out = {};
  for (const c of GAME_CATS) out[c.id] = 0;
  for (const r of rows) out[r.cat] = r.pct;
  return out;
}

// 退水上限：Jay 12/15 定股東（以下各層）退水每個分類最多 1%，寫死
const REBATE_MAX = 1;

// 自己能給下線的上限：大股東占成不受限（100），退水最多 REBATE_MAX；其他人是自己的值
async function capsOf(db, me) {
  if (me.level === LV.BOSS) {
    const rates = {};
    for (const c of GAME_CATS) rates[c.id] = REBATE_MAX;
    return { share: 100, rates };
  }
  return { share: me.share_pct, rates: await ratesOf(db, me.id) };
}

async function requireLogin(ctx) {
  const token = getCookie(ctx.request, COOKIE);
  if (!token) throw new HttpError('請先登入', 401, 'unauthorized');
  const s = await ctx.db.prepare('SELECT account_id, expires_at FROM sessions WHERE token = ?').bind(token).first();
  if (!s || s.expires_at < now()) throw new HttpError('請先登入', 401, 'unauthorized');
  const me = await getAccount(ctx.db, s.account_id);
  if (!me) throw new HttpError('請先登入', 401, 'unauthorized');
  const eff = await effectiveStatus(ctx.db, me);
  if (eff === 'frozen' || eff === 'disabled') throw new HttpError('帳號已' + STATUS[eff] + '，請聯絡上線', 403, 'locked');
  if (eff === 'pending') throw new HttpError(PENDING_MSG, 403, 'pending');
  await checkCountry(ctx.db, me, ctx.request);
  me.eff_status = eff;
  me.token = token;
  return me;
}

// 目標必須在我的線底下（不含自己）
async function requireInMyLine(db, me, id) {
  const t = await getAccount(db, Number(id));
  if (!t || t.id === me.id || !t.path.startsWith(me.path)) throw new HttpError('找不到這個帳號', 404, 'not_found');
  return t;
}

// 管理線下帳號：任何上線都能改（大股東可改全部）。額度、占成、退水的上限一律以「目標的直屬上線」為準
async function requireManaged(db, me, id) {
  const t = await requireInMyLine(db, me, id);
  const parent = t.parent_id === me.id ? me : await getAccount(db, t.parent_id);
  return { t, parent };
}

function requireActive(me) {
  if (me.eff_status !== 'active' && me.eff_status !== 'nobet') throw new HttpError('帳號狀態不允許此操作', 403, 'inactive');
  if (me.must_change_pw) throw new HttpError('請先修改密碼', 403, 'must_change_pw');
}

async function opLog(ctx, me, targetId, action, detail) {
  await ctx.db.prepare('INSERT INTO op_log (operator_id, target_id, action, detail, ip, created_at) VALUES (?,?,?,?,?,?)')
    .bind(me.id, targetId, action, JSON.stringify(detail), clientIp(ctx.request), now()).run();
}

// 額度金額：最多到小數 2 位（老虎機贏分會有小數，收回時要能收乾淨）
function toPts(v, name) {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) throw new HttpError(name + '最多到小數 2 位', 400);
  return Math.round(n * 100) / 100;
}
function toInt(v, name) {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new HttpError(name + '必須是整數', 400);
  return n;
}

function toPct(v, name) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new HttpError(name + '要在 0～100 之間', 400);
  return Math.round(n * 100) / 100;
}

function publicAccount(a) {
  return {
    id: a.id, parent_id: a.parent_id, level: a.level, level_name: LEVELS[a.level],
    username: a.username, nickname: a.nickname, status: a.status, status_name: STATUS[a.status],
    balance: a.balance, share_pct: a.share_pct, unit_value: a.unit_value, code: a.code, currency: a.currency, note: a.note,
    can_bet: canBet(a.level), can_have_children: canHaveChildren(a.level), has_share: hasShare(a.level),
    created_at: a.created_at, last_login_at: a.last_login_at, rebate_debt: a.rebate_debt || 0,
  };
}

// ============ 登入 ============
const PENDING_MSG = '帳號審核中，推薦人或上線按通過後就能登入';
async function loginGuard(db, key) {
  const row = await db.prepare('SELECT count, until FROM login_fail WHERE key = ?').bind(key).first();
  if (row && row.count >= 5 && row.until > now()) throw new HttpError('密碼錯誤次數過多，請 15 分鐘後再試', 429, 'locked');
}
async function loginFailed(db, key) {
  await db.prepare(`INSERT INTO login_fail (key, count, until) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN until < ? THEN 1 ELSE count + 1 END, until = ?`)
    .bind(key, now() + 900, now(), now() + 900).run();
}

route('POST', '/login', async (ctx) => {
  const { username, password } = await readJson(ctx.request);
  if (!username || !password) throw new HttpError('請輸入帳號與密碼');
  const key = 'u:' + String(username).toLowerCase();
  await loginGuard(ctx.db, key);
  const acc = await ctx.db.prepare('SELECT * FROM accounts WHERE username = ?').bind(String(username)).first();
  const ok = acc && safeEqual(await hashPassword(String(password), acc.pass_salt), acc.pass_hash);
  if (!ok) { await loginFailed(ctx.db, key); throw new HttpError('帳號或密碼錯誤', 401, 'bad_login'); }
  const eff = await effectiveStatus(ctx.db, acc);
  if (eff === 'frozen' || eff === 'disabled') throw new HttpError('帳號已' + STATUS[eff] + '，請聯絡上線', 403, 'locked');
  if (eff === 'pending') throw new HttpError(PENDING_MSG, 403, 'pending');
  await checkCountry(ctx.db, acc, ctx.request);
  const token = randomHex(32);
  const ip = clientIp(ctx.request);
  // 單一登入（Jay 2026-12-10）：新登入成功就把這個帳號其他裝置的登入和開著的遊戲都作廢
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM login_fail WHERE key = ?').bind(key),
    ctx.db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(acc.id),
    ctx.db.prepare('DELETE FROM game_sessions WHERE account_id = ?').bind(acc.id),
    ctx.db.prepare('INSERT INTO sessions (token, account_id, created_at, expires_at) VALUES (?,?,?,?)').bind(token, acc.id, now(), now() + SESSION_TTL),
    ctx.db.prepare('UPDATE accounts SET last_login_at = ?, last_ip = ? WHERE id = ?').bind(now(), ip, acc.id),
    ctx.db.prepare('INSERT INTO login_log (account_id, ip, ua, created_at) VALUES (?,?,?,?)').bind(acc.id, ip, (ctx.request.headers.get('user-agent') || '').slice(0, 200), now()),
  ]);
  return json({ ok: true, must_change_pw: !!acc.must_change_pw }, 200, { 'set-cookie': sessionCookie(token, SESSION_TTL) });
});

route('POST', '/logout', async (ctx) => {
  const token = getCookie(ctx.request, COOKIE);
  if (token) {
    // 登出時，這個帳號開著的遊戲分頁也一起失效
    const ses = await ctx.db.prepare('SELECT account_id FROM sessions WHERE token = ?').bind(token).first();
    await ctx.db.batch([
      ctx.db.prepare('DELETE FROM sessions WHERE token = ?').bind(token),
      ...(ses ? [ctx.db.prepare('DELETE FROM game_sessions WHERE account_id = ?').bind(ses.account_id)] : []),
    ]);
  }
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
});

route('GET', '/me', async (ctx) => {
  const me = await requireLogin(ctx);
  const agg = await ctx.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(balance),0) AS given FROM accounts WHERE parent_id = ?').bind(me.id).first();
  return json({
    ok: true,
    account: publicAccount(me),
    eff_status: me.eff_status,
    must_change_pw: !!me.must_change_pw,
    line: lineForViewer(me, await lineInfo(ctx.db, me)),
    rates: me.level === LV.BOSS ? null : await ratesOf(ctx.db, me.id),
    children: agg.n,
    children_balance: agg.given,
    child_level_name: canHaveChildren(me.level) ? LEVELS[me.level + 1] : null,
    game_cats: GAME_CATS,
    view_days: viewDays(me), // 注單與報表可以查最近幾天
    can_refer: canRefer(me.level),
    pending: canHaveChildren(me.level) ? (await ctx.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE path LIKE ? AND id <> ? AND status = 'pending'").bind(me.path + '%', me.id).first()).n : 0,
  });
});

route('POST', '/me/password', async (ctx) => {
  const token = getCookie(ctx.request, COOKIE);
  const me = await requireLogin(ctx);
  const { old_password, new_password } = await readJson(ctx.request);
  const full = await ctx.db.prepare('SELECT pass_hash, pass_salt FROM accounts WHERE id = ?').bind(me.id).first();
  if (!safeEqual(await hashPassword(String(old_password || ''), full.pass_salt), full.pass_hash)) throw new HttpError('舊密碼不正確');
  checkPassword(new_password);
  const salt = randomHex(16);
  await ctx.db.batch([
    ctx.db.prepare('UPDATE accounts SET pass_hash = ?, pass_salt = ?, must_change_pw = 0 WHERE id = ?').bind(await hashPassword(String(new_password), salt), salt, me.id),
    ctx.db.prepare('DELETE FROM sessions WHERE account_id = ? AND token <> ?').bind(me.id, token),
    ctx.db.prepare('DELETE FROM game_sessions WHERE account_id = ?').bind(me.id),
  ]);
  await opLog(ctx, me, me.id, 'change_password', {});
  return json({ ok: true });
});

function checkPassword(p) {
  p = String(p || '');
  if (p.length < 8 || !/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) throw new HttpError('密碼至少 8 碼，要有英文和數字');
}

// ============ 推薦註冊（Jay 2026-12-15）============
// 首頁可以用推薦帳號自己註冊：代理推薦的變會員、會員推薦的變好友（好友不能推薦）。
// 新帳號狀態是「待審核」，推薦人或任何上線按通過才能登入；額度一律 0，上線撥了才能玩。帳號自動加上這條線的代號開頭。
const canRefer = (level) => level === LV.AGENT || level === LV.MEMBER;
const REG_MAX_PER_IP = 10;     // 同一個 IP 一小時內最多註冊幾個（Jay 12/15）
const REG_MAX_PENDING = 10;    // 一個推薦人底下最多幾個待審核（Jay 12/15）
async function guardHit(db, key, max, msg) {
  const row = await db.prepare('SELECT count, until FROM login_fail WHERE key = ?').bind(key).first();
  if (row && row.count >= max && row.until > now()) throw new HttpError(msg, 429, 'too_many');
}
async function guardAdd(db, key, sec) {
  await db.prepare(`INSERT INTO login_fail (key, count, until) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN until < ? THEN 1 ELSE count + 1 END, until = CASE WHEN until < ? THEN ? ELSE until END`)
    .bind(key, now() + sec, now(), now(), now() + sec).run();
}
// 查推薦帳號：查錯太多次（猜帳號）就暫停 15 分鐘
async function findReferrer(ctx, ref) {
  const ip = clientIp(ctx.request) || '-';
  await guardHit(ctx.db, 'ref:' + ip, 10, '推薦帳號查詢錯太多次，請 15 分鐘後再試');
  const name = String(ref || '').trim();
  const r = name && USERNAME_RE.test(name) ? await ctx.db.prepare(`SELECT ${ACC_COLS} FROM accounts WHERE username = ? COLLATE NOCASE`).bind(name).first() : null;
  const eff = r && canRefer(r.level) ? await effectiveStatus(ctx.db, r) : null;
  if (eff !== 'active' && eff !== 'nobet') {
    await guardAdd(ctx.db, 'ref:' + ip, 900);
    throw new HttpError('找不到這個推薦帳號，或這個帳號不能推薦', 404, 'bad_ref');
  }
  const info = await lineInfo(ctx.db, r);
  return { r, code: (info && info.code) || '' };
}
const withCode = (code, u) => (!code || u.toLowerCase().startsWith(code.toLowerCase()) ? u : code + u);

route('GET', '/register/ref', async (ctx) => {
  const { r, code } = await findReferrer(ctx, ctx.url.searchParams.get('u'));
  return json({ ok: true, ref: r.username, ref_level: LEVELS[r.level], level_name: LEVELS[r.level + 1], code });
});

route('POST', '/register', async (ctx) => {
  const b = await readJson(ctx.request);
  const ip = clientIp(ctx.request) || '-';
  await guardHit(ctx.db, 'reg:' + ip, REG_MAX_PER_IP, '這個網路註冊太多次了，請一小時後再試');
  const { r, code } = await findReferrer(ctx, b.ref);
  await checkCountry(ctx.db, r, ctx.request);
  const raw = String(b.username || '').trim();
  if (!/^[A-Za-z0-9_]{1,20}$/.test(raw)) throw new HttpError('帳號只能用英文、數字或底線');
  const username = withCode(code, raw);
  if (!USERNAME_RE.test(username)) throw new HttpError(`帳號（含開頭代號 ${code}）要 4～20 碼`);
  checkPassword(b.password);
  if (await ctx.db.prepare('SELECT id FROM accounts WHERE username = ? COLLATE NOCASE').bind(username).first()) throw new HttpError(`帳號 ${username} 已經有人用了，請換一個`);
  const np = await ctx.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE parent_id = ? AND status = 'pending'").bind(r.id).first();
  if (np.n >= REG_MAX_PENDING) throw new HttpError('這個推薦帳號待審核的人太多了，請先聯絡推薦人');
  const level = r.level + 1;
  const salt = randomHex(16);
  const ins = await ctx.db.prepare(`INSERT INTO accounts (parent_id, level, path, username, nickname, pass_hash, pass_salt, share_pct, status, must_change_pw, note, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,0,'pending',0,?,?,?)`)
    .bind(r.id, level, '', username, String(b.nickname || '').trim().slice(0, 30), await hashPassword(String(b.password), salt), salt, '推薦註冊', r.id, now()).run();
  const id = ins.meta.last_row_id;
  const stmts = [ctx.db.prepare('UPDATE accounts SET path = ? WHERE id = ?').bind(r.path + id + '/', id)];
  for (const c of GAME_CATS) stmts.push(ctx.db.prepare('INSERT INTO rebate_rates (account_id, cat, pct) VALUES (?,?,0)').bind(id, c.id));
  await ctx.db.batch(stmts);
  await guardAdd(ctx.db, 'reg:' + ip, 3600);
  await opLog(ctx, { id }, id, 'register', { username, level: LEVELS[level], parent: r.username });
  return json({ ok: true, username, level_name: LEVELS[level], ref: r.username });
});

// 我線下所有待審核的帳號
route('GET', '/pending', async (ctx) => {
  const me = await requireLogin(ctx);
  const rows = (await ctx.db.prepare(`SELECT a.id, a.username, a.nickname, a.level, a.created_at, p.username AS ref
    FROM accounts a JOIN accounts p ON p.id = a.parent_id WHERE a.path LIKE ? AND a.id <> ? AND a.status = 'pending' ORDER BY a.id LIMIT 200`).bind(me.path + '%', me.id).all()).results;
  return json({ ok: true, items: rows.map((x) => ({ ...x, level_name: LEVELS[x.level] })) });
});

route('POST', '/account/(\\d+)/approve', async (ctx) => {
  const me = await requireLogin(ctx);
  requireActive(me);
  const t = await requireInMyLine(ctx.db, me, ctx.params[0]);
  if (t.status !== 'pending') throw new HttpError('這個帳號不是待審核');
  await ctx.db.prepare("UPDATE accounts SET status = 'active' WHERE id = ? AND status = 'pending'").bind(t.id).run();
  await opLog(ctx, me, t.id, 'approve_account', { username: t.username });
  return json({ ok: true });
});

// 拒絕：沒有任何額度紀錄就整個刪掉（帳號名稱可以再用）；有的話改成停用
route('POST', '/account/(\\d+)/reject', async (ctx) => {
  const me = await requireLogin(ctx);
  requireActive(me);
  const t = await requireInMyLine(ctx.db, me, ctx.params[0]);
  if (t.status !== 'pending') throw new HttpError('這個帳號不是待審核');
  if (t.balance > 0) throw new HttpError('他手上有額度，要先收回才能拒絕');
  const used = await ctx.db.prepare('SELECT 1 FROM credit_log WHERE account_id = ? LIMIT 1').bind(t.id).first();
  if (used) await ctx.db.prepare("UPDATE accounts SET status = 'disabled' WHERE id = ?").bind(t.id).run();
  else await ctx.db.batch([
    ctx.db.prepare('DELETE FROM rebate_rates WHERE account_id = ?').bind(t.id),
    ctx.db.prepare('DELETE FROM op_log WHERE operator_id = ? AND action = ?').bind(t.id, 'register'),
    ctx.db.prepare("DELETE FROM accounts WHERE id = ? AND status = 'pending'").bind(t.id),
  ]);
  await opLog(ctx, me, used ? t.id : null, 'reject_account', { username: t.username, deleted: !used });
  return json({ ok: true });
});

// ============ 下線 ============
// 列出某個帳號的直屬下線（預設自己）；可以一路往下點
route('GET', '/downline', async (ctx) => {
  const me = await requireLogin(ctx);
  const pid = ctx.url.searchParams.get('parent');
  const parent = pid && Number(pid) !== me.id ? await requireInMyLine(ctx.db, me, pid) : me;
  const q = (ctx.url.searchParams.get('q') || '').trim();
  let sql = `SELECT ${ACC_COLS},
      (SELECT COUNT(*) FROM accounts c WHERE c.parent_id = a.id) AS children,
      (SELECT COALESCE(SUM(c.balance),0) FROM accounts c WHERE c.path LIKE a.path || '%' AND c.id <> a.id) AS team_balance
    FROM accounts a WHERE `;
  const args = [];
  if (q) { sql += 'a.path LIKE ? AND a.id <> ? AND (a.username LIKE ? OR a.nickname LIKE ?)'; args.push(parent.path + '%', parent.id, '%' + q + '%', '%' + q + '%'); }
  else { sql += 'a.parent_id = ?'; args.push(parent.id); }
  sql += ' ORDER BY a.id LIMIT 500';
  const rows = (await ctx.db.prepare(sql).bind(...args).all()).results;
  // 麵包屑：從我到 parent
  const ids = pathIds(parent).filter((id) => pathIds(me).indexOf(id) === -1 || id === me.id);
  const crumbs = (await ctx.db.prepare(`SELECT id, username, level FROM accounts WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results
    .sort((a, b) => a.level - b.level).map((c) => ({ id: c.id, username: c.username, level_name: LEVELS[c.level] }));
  return json({
    ok: true,
    parent: publicAccount(parent),
    crumbs,
    items: rows.map((r) => ({ ...publicAccount(r), children: r.children, team_balance: r.team_balance, direct: r.parent_id === me.id })),
  });
});

route('GET', '/account/(\\d+)', async (ctx) => {
  const me = await requireLogin(ctx);
  const { t, parent } = await requireManaged(ctx.db, me, ctx.params[0]);
  return json({
    ok: true,
    account: publicAccount(t),
    direct: t.parent_id === me.id,
    parent: { id: parent.id, username: parent.username, level_name: LEVELS[parent.level], balance: parent.balance },
    rates: await ratesOf(ctx.db, t.id),
    line: lineForViewer(me, await lineInfo(ctx.db, t)),
    caps: await capsOf(ctx.db, parent),
    child_level_name: canHaveChildren(t.level) ? LEVELS[t.level + 1] : null,
  });
});

// 股東的代號、幣別、幣值、IP 綁定（開股東與改股東共用）
function readShareholderFields(b, isCreate) {
  const out = {};
  if (isCreate) {
    const code = String(b.code || '').trim().toLowerCase();
    if (!CODE_RE.test(code)) throw new HttpError('股東代號要 2 碼英文或數字');
    out.code = code;
  }
  if (isCreate || b.currency !== undefined) {
    const cur = CURRENCIES.find((c) => c.id === b.currency);
    if (!cur) throw new HttpError('請選擇幣別');
    out.currency = cur.id;
  }
  if (isCreate || b.unit_value !== undefined) {
    const u = Number(b.unit_value);
    if (!Number.isFinite(u) || u <= 0) throw new HttpError('請設定幣值（1 點 = 多少' + (CURRENCIES.find((c) => c.id === (out.currency || b.currency)) || { name: '錢' }).name + '）');
    out.unit_value = u;
  }
  if (isCreate || b.ip_lock !== undefined) out.ip_lock = b.ip_lock ? 1 : 0;
  if (isCreate || b.ip_countries !== undefined) {
    let list = String(b.ip_countries ?? '').toUpperCase().split(/[,\s]+/).filter(Boolean);
    if (!list.length && out.currency) list = [(CURRENCIES.find((c) => c.id === out.currency) || {}).country].filter(Boolean);
    for (const c of list) if (!COUNTRY_RE.test(c)) throw new HttpError('國家代碼要 2 碼英文，例如 TW');
    out.ip_countries = [...new Set(list)].join(',');
  }
  if (out.ip_lock && !out.ip_countries && b.ip_countries === undefined && !isCreate) { /* 沿用原設定 */ }
  return out;
}

// 開新帳號：預設開在自己底下；上線也可以替線下任何一個帳號開下一層（代開）
route('POST', '/account', async (ctx) => {
  const me = await requireLogin(ctx);
  requireActive(me);
  if (me.eff_status !== 'active') throw new HttpError('帳號停押中，不能開新帳號', 403);
  const b = await readJson(ctx.request);
  const parent = b.parent_id && Number(b.parent_id) !== me.id ? await requireInMyLine(ctx.db, me, b.parent_id) : me;
  if (!canHaveChildren(parent.level)) throw new HttpError(LEVELS[parent.level] + '不能再開下線', 403);
  if (parent.id !== me.id && (await effectiveStatus(ctx.db, parent)) !== 'active') throw new HttpError('上線帳號不是正常狀態，不能開下線', 403);
  const level = parent.level + 1;
  const username = String(b.username || '').trim();
  if (!USERNAME_RE.test(username)) throw new HttpError('帳號要 4～20 碼英文、數字或底線');
  let sh = {};
  if (level === LV.SHAREHOLDER) {
    sh = readShareholderFields(b, true);
    if (await ctx.db.prepare('SELECT id FROM accounts WHERE code = ?').bind(sh.code).first()) throw new HttpError(`股東代號 ${sh.code} 已經用過了`);
    if (!username.toLowerCase().startsWith(sh.code)) throw new HttpError(`股東帳號要用代號 ${sh.code} 開頭`);
  } else {
    const info = await lineInfo(ctx.db, parent);
    if (info && info.code && !username.toLowerCase().startsWith(info.code.toLowerCase())) throw new HttpError(`這條線的帳號要用代號 ${info.code} 開頭`);
  }
  checkPassword(b.password);
  const caps = await capsOf(ctx.db, parent);
  const share = hasShare(level) ? toPct(b.share_pct ?? 0, '占成') : 0;
  if (share > caps.share) throw new HttpError(`占成不能超過上線 ${parent.username} 的 ${caps.share}%`);
  const rates = {};
  for (const c of GAME_CATS) {
    const v = toPct((b.rates || {})[c.id] ?? 0, c.name + '退水');
    if (v > REBATE_MAX) throw new HttpError(`${c.name}退水最多 ${REBATE_MAX}%`);
    if (v > caps.rates[c.id]) throw new HttpError(`${c.name}退水不能超過上線 ${parent.username} 的 ${caps.rates[c.id]}%`);
    rates[c.id] = v;
  }
  const credit = toInt(b.credit ?? 0, '額度');
  if (credit < 0) throw new HttpError('額度不能是負數');
  if (credit > parent.balance) throw new HttpError(`額度不足，${parent.username} 目前可分配 ${parent.balance}`);
  if (await ctx.db.prepare('SELECT id FROM accounts WHERE username = ?').bind(username).first()) throw new HttpError('這個帳號已經有人用了');

  const salt = randomHex(16);
  const hash = await hashPassword(String(b.password), salt);
  const ins = await ctx.db.prepare(`INSERT INTO accounts (parent_id, level, path, username, nickname, pass_hash, pass_salt, share_pct,
      unit_value, code, currency, ip_lock, ip_countries, note, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(parent.id, level, '', username, String(b.nickname || '').slice(0, 30), hash, salt, share,
      sh.unit_value ?? null, sh.code ?? null, sh.currency ?? null, sh.ip_lock ?? 0, sh.ip_countries ?? '',
      String(b.note || '').slice(0, 200), me.id, now()).run();
  const id = ins.meta.last_row_id;
  const stmts = [ctx.db.prepare('UPDATE accounts SET path = ? WHERE id = ?').bind(parent.path + id + '/', id)];
  for (const c of GAME_CATS) stmts.push(ctx.db.prepare('INSERT INTO rebate_rates (account_id, cat, pct) VALUES (?,?,?)').bind(id, c.id, rates[c.id]));
  await ctx.db.batch(stmts);
  if (credit > 0) await moveCredit(ctx, me, parent.id, id, credit, '開帳號給額度');
  await opLog(ctx, me, id, 'create_account', { username, level: LEVELS[level], parent: parent.username, share, rates, credit, ...sh });
  return json({ ok: true, id });
});

// 給／收回額度：amount > 0 由直屬上線給下線，amount < 0 收回到直屬上線（只能收回下線手上還沒用掉的）
async function moveCredit(ctx, operator, parentId, childId, amount, memo) {
  const db = ctx.db;
  const t = now();
  const from = amount > 0 ? parentId : childId;
  const to = amount > 0 ? childId : parentId;
  const amt = Math.abs(amount);
  // 餘額有 CHECK (balance >= 0)，不夠就整批失敗回滾
  await db.batch([
    db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(amt, from),
    db.prepare('UPDATE accounts SET balance = ROUND(balance + ?, 2) WHERE id = ?').bind(amt, to),
    db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, counterpart, operator_id, memo, created_at)
      SELECT id, ?, ?, balance, ?, ?, ?, ? FROM accounts WHERE id = ?`).bind(amount > 0 ? 'give' : 'return', -amt, to, operator.id, memo, t, from),
    db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, counterpart, operator_id, memo, created_at)
      SELECT id, ?, ?, balance, ?, ?, ?, ? FROM accounts WHERE id = ?`).bind(amount > 0 ? 'receive' : 'take', amt, from, operator.id, memo, t, to),
  ]);
}

route('POST', '/account/(\\d+)/credit', async (ctx) => {
  const me = await requireLogin(ctx);
  requireActive(me);
  const { t, parent } = await requireManaged(ctx.db, me, ctx.params[0]);
  const b = await readJson(ctx.request);
  const amount = toPts(b.amount, '金額');
  if (amount === 0) throw new HttpError('金額不能是 0');
  if (amount > 0 && amount > parent.balance) throw new HttpError(`額度不足，${parent.username} 目前可分配 ${parent.balance}`);
  if (amount < 0 && -amount > t.balance) throw new HttpError(`最多只能收回 ${t.balance}（下線手上還沒分出去、還沒用掉的額度）`);
  const memo = String(b.memo || '').slice(0, 100);
  await moveCredit(ctx, me, parent.id, t.id, amount, memo);
  await opLog(ctx, me, t.id, amount > 0 ? 'give_credit' : 'take_credit', { amount, parent: parent.username, memo });
  const fresh = await getAccount(ctx.db, t.id);
  const p2 = await getAccount(ctx.db, parent.id);
  return json({ ok: true, balance: fresh.balance, parent_balance: p2.balance });
});

// 修改線下帳號的設定（上限以它的直屬上線為準）
route('POST', '/account/(\\d+)/settings', async (ctx) => {
  const me = await requireLogin(ctx);
  requireActive(me);
  const { t, parent } = await requireManaged(ctx.db, me, ctx.params[0]);
  const b = await readJson(ctx.request);
  const caps = await capsOf(ctx.db, parent);
  const changes = {};
  const stmts = [];

  if (b.nickname !== undefined) changes.nickname = String(b.nickname).slice(0, 30);
  if (b.note !== undefined) changes.note = String(b.note).slice(0, 200);
  if (b.share_pct !== undefined && hasShare(t.level)) {
    const s = toPct(b.share_pct, '占成');
    if (s > caps.share) throw new HttpError(`占成不能超過上線 ${parent.username} 的 ${caps.share}%`);
    const maxChild = await ctx.db.prepare('SELECT MAX(share_pct) AS m FROM accounts WHERE parent_id = ?').bind(t.id).first();
    if (maxChild.m !== null && s < maxChild.m) throw new HttpError(`這個帳號的下線占成最高是 ${maxChild.m}%，不能調到比它低`);
    changes.share_pct = s;
  }
  if (t.level === LV.SHAREHOLDER) {
    const f = {};
    for (const k of ['currency', 'unit_value', 'ip_lock', 'ip_countries']) if (b[k] !== undefined) f[k] = b[k];
    if (Object.keys(f).length) {
      if (f.currency === undefined) f.currency = t.currency;
      Object.assign(changes, readShareholderFields(f, false));
    }
  }
  const cols = Object.keys(changes);
  if (cols.length) stmts.push(ctx.db.prepare(`UPDATE accounts SET ${cols.map((c) => c + ' = ?').join(', ')} WHERE id = ?`).bind(...cols.map((c) => changes[c]), t.id));

  if (b.rates) {
    const newRates = {};
    for (const c of GAME_CATS) {
      if (b.rates[c.id] === undefined) continue;
      const v = toPct(b.rates[c.id], c.name + '退水');
      if (v > REBATE_MAX) throw new HttpError(`${c.name}退水最多 ${REBATE_MAX}%`);
      if (v > caps.rates[c.id]) throw new HttpError(`${c.name}退水不能超過上線 ${parent.username} 的 ${caps.rates[c.id]}%`);
      const mc = await ctx.db.prepare(`SELECT MAX(r.pct) AS m FROM rebate_rates r JOIN accounts a ON a.id = r.account_id WHERE a.parent_id = ? AND r.cat = ?`).bind(t.id, c.id).first();
      if (mc.m !== null && v < mc.m) throw new HttpError(`這個帳號的下線${c.name}退水最高是 ${mc.m}%，不能調到比它低`);
      newRates[c.id] = v;
      stmts.push(ctx.db.prepare('INSERT INTO rebate_rates (account_id, cat, pct) VALUES (?,?,?) ON CONFLICT(account_id, cat) DO UPDATE SET pct = excluded.pct').bind(t.id, c.id, v));
    }
    changes.rates = newRates;
  }
  if (!stmts.length) throw new HttpError('沒有要修改的項目');
  await ctx.db.batch(stmts);
  await opLog(ctx, me, t.id, 'update_settings', changes);
  return json({ ok: true });
});

// 改狀態：線上任何一層上線都能改（大股東可改全部）
route('POST', '/account/(\\d+)/status', async (ctx) => {
  const me = await requireLogin(ctx);
  requireActive(me);
  const t = await requireInMyLine(ctx.db, me, ctx.params[0]);
  const { status } = await readJson(ctx.request);
  if (!STATUS[status] || status === 'pending') throw new HttpError('狀態不正確');
  if (t.status === 'pending') throw new HttpError('這個帳號還在審核中，請按「通過」或「拒絕」');
  if (status === 'disabled' && t.balance > 0) throw new HttpError('停用前要先把額度收回');
  await ctx.db.batch([
    ctx.db.prepare('UPDATE accounts SET status = ? WHERE id = ?').bind(status, t.id),
    ...(status === 'frozen' || status === 'disabled' ? [ctx.db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(t.id)] : []),
  ]);
  await opLog(ctx, me, t.id, 'set_status', { from: t.status, to: status });
  return json({ ok: true });
});

// 重設線下密碼（任何上線）
route('POST', '/account/(\\d+)/password', async (ctx) => {
  const me = await requireLogin(ctx);
  requireActive(me);
  const { t } = await requireManaged(ctx.db, me, ctx.params[0]);
  const { password } = await readJson(ctx.request);
  checkPassword(password);
  const salt = randomHex(16);
  await ctx.db.batch([
    ctx.db.prepare('UPDATE accounts SET pass_hash = ?, pass_salt = ?, must_change_pw = 1 WHERE id = ?').bind(await hashPassword(String(password), salt), salt, t.id),
    ctx.db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(t.id),
    ctx.db.prepare('DELETE FROM game_sessions WHERE account_id = ?').bind(t.id),
  ]);
  await opLog(ctx, me, t.id, 'reset_password', {});
  return json({ ok: true });
});

// 遊戲大廳（能下注的帳號）；上線可以預覽線下任何能下注帳號看到的前台
// 彩票的票價／每注金額是固定點數（照台幣訂）。回這款最小的一注；一點的價值差太多的線（比一注上限還大）就先不開
const fixedMin = (lg) => (lg.sc ? SC_MODS[lg.sc].PRICE : lg.lt ? LT[lg.lt].minStake : lg.rc ? 1 : 0); // 賽馬賽艇賽車的注金是整數點，一注上限不到 1 點的線不開
async function lobbyFor(db, acc, env) {
  const sw = await gameSwitches(db), line = await lineInfo(db, acc), lc = await lobbyCfg(db);
  const lim = limitsFor(pointValue(line, await fxRates(db)), env);
  // 彩票的票價是固定點數（照台幣訂）：一點的價值差太多的線，大廳就先當成還沒開
  const live = (g) => { const lg = LIVE_GAMES[g.id]; return !!lg && !(fixedMin(lg) > lim.maxBet); };
  return {
    ok: true,
    account: publicAccount(acc),
    eff_status: await effectiveStatus(db, acc),
    line: lineForViewer(acc, line), // 大廳是能下注帳號看到的畫面：不帶幣別
    cats: LOBBY_CATS,
    hot: lc.hot, // 大股東選的熱門推薦（照順序）；null＝照預設（HOT 標籤＋多人遊戲）
    games: GAMES.filter((g) => !g.hidden && (!g.test || mpOpenFor(env, line))).map((g) => ({ id: g.id, cat: g.cat, also: g.also || [], name: g.name, tag: tagOf(lc, g), color: g.color, tile: g.tile, art: g.art || null, live: live(g), maint: live(g) && gameOff(sw, g.id) })),
    demo_maint: gameOff(sw, 'demo-slot'),
  };
}

route('GET', '/lobby', async (ctx) => {
  const me = await requireLogin(ctx);
  if (!canBet(me.level)) throw new HttpError(LEVELS[me.level] + '帳號不能下注', 403);
  return json(await lobbyFor(ctx.db, me, ctx.env));
});

route('GET', '/account/(\\d+)/preview', async (ctx) => {
  const me = await requireLogin(ctx);
  const t = await requireInMyLine(ctx.db, me, ctx.params[0]);
  if (!canBet(t.level)) throw new HttpError(LEVELS[t.level] + '沒有前台，請選代理、會員或好友', 400);
  await opLog(ctx, me, t.id, 'preview_lobby', {});
  return json({ ...(await lobbyFor(ctx.db, t, ctx.env)), preview: true });
});

// 開帳號前用：取得某個上線的資訊（代號、上限、可分配額度）
route('GET', '/account/(\\d+)/new-child', async (ctx) => {
  const me = await requireLogin(ctx);
  const p = Number(ctx.params[0]) === me.id ? me : await requireInMyLine(ctx.db, me, ctx.params[0]);
  if (!canHaveChildren(p.level)) throw new HttpError(LEVELS[p.level] + '不能再開下線', 400);
  return json({
    ok: true,
    parent: publicAccount(p),
    child_level: p.level + 1,
    child_level_name: LEVELS[p.level + 1],
    line: lineForViewer(me, await lineInfo(ctx.db, p)),
    caps: await capsOf(ctx.db, p),
    currencies: CURRENCIES,
  });
});

// 額度紀錄（自己或線下任何帳號）：只列上下線之間的轉入／轉出（Jay 2026-12-14），每一注的下注、派彩看注單
// dir＝in 只看轉入、out 只看轉出，其他＝全部
route('GET', '/credit-log', async (ctx) => {
  const me = await requireLogin(ctx);
  const id = Number(ctx.url.searchParams.get('account') || me.id);
  if (id !== me.id) await requireInMyLine(ctx.db, me, id);
  const dir = ctx.url.searchParams.get('dir');
  const sign = dir === 'in' ? ' AND l.amount > 0' : dir === 'out' ? ' AND l.amount < 0' : '';
  const rows = (await ctx.db.prepare(`SELECT l.*, c.username AS counterpart_name, o.username AS operator_name
    FROM credit_log l LEFT JOIN accounts c ON c.id = l.counterpart LEFT JOIN accounts o ON o.id = l.operator_id
    WHERE l.account_id = ? AND l.type NOT IN ('bet', 'win', 'refund', 'hold', 'release')${sign} ORDER BY l.id DESC LIMIT 200`).bind(id).all()).results;
  return json({ ok: true, items: rows });
});

// 操作日誌：大股東看全部，其他人看自己線下；會員、好友不開放（Jay 2026-12-14）
route('GET', '/op-log', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level >= LV.MEMBER) throw new HttpError('沒有權限查看操作日誌', 403, 'forbidden');
  const rows = (await ctx.db.prepare(`SELECT l.id, l.action, l.detail, l.ip, l.created_at, o.username AS operator_name, t.username AS target_name
    FROM op_log l JOIN accounts o ON o.id = l.operator_id LEFT JOIN accounts t ON t.id = l.target_id
    WHERE o.path LIKE ? OR t.path LIKE ? ORDER BY l.id DESC LIMIT 200`).bind(me.path + '%', me.path + '%').all()).results;
  return json({ ok: true, items: rows });
});

// ============ 下注／錢包 ============
// 所有遊戲（自家 DopeSlot、測試遊戲、之後的外部廠商轉接器）都走 settleRound：
// 一個交易裡扣下注、加派彩、寫額度紀錄、寫注單（含上線占成／退水快照）。額度不夠整筆不成立。
async function betSnapshot(db, acc, cat) {
  const ids = pathIds(acc);
  const anc = (await db.prepare(`SELECT id, level, share_pct, code FROM accounts WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
  const rr = (await db.prepare(`SELECT account_id, pct FROM rebate_rates WHERE cat = ? AND account_id IN (${ids.map(() => '?').join(',')})`).bind(cat, ...ids).all()).results;
  const rate = Object.fromEntries(rr.map((r) => [r.account_id, r.pct]));
  const snap = { a: [null, null, null, null, null, null], s: [100, 0, 0, 0, 0], r: [0, 0, 0, 0, 0, 0] };
  for (const x of anc) {
    if (x.level >= 1) { snap.a[x.level] = x.id; snap.r[x.level] = rate[x.id] || 0; }
    if (x.level === 1) snap.code = x.code || '';
    // 下注者自己那一層的占成不算（例：代理自己下注，他那份給上線）
    if (x.level >= 1 && x.level <= 3 && x.level < acc.level) snap.s[x.level] = x.share_pct || 0;
  }
  return snap;
}

// result＝這一局的完整結果（盤面每一步），存起來給注單明細和重播用
// held＝這一局的注金之前已經先扣住（21 點：發牌、加倍、分牌、保險時各扣一次），結算時只加派彩、寫注單；holdNow＝這次還要再扣住的金額。
// pre／post＝要放進同一筆交易的其他指令（例如把這一局的進度寫回去）；其中一句失敗整筆都不成立。
async function settleRound(ctx, acc, { provider, game_id, game_name, cat, stake, payout: payoutIn, round_id, detail, result, held = false, holdNow = 0, pre = [], post = [] }) {
  let payout = payoutIn;
  if (!canBet(acc.level)) throw new HttpError(LEVELS[acc.level] + '帳號不能下注', 403);
  const eff = held ? 'active' : await effectiveStatus(ctx.db, acc); // 已經在進行中的局一定要能結算
  if (eff !== 'active') throw new HttpError(eff === 'nobet' ? '帳號停押中，暫時不能下注' : '帳號狀態不允許下注', 403, 'nobet');
  // 下注可以到 0.01 點（其他幣別換算後的級距會有小數）
  if (!Number.isFinite(stake) || stake <= 0 || Math.abs(Math.round(stake * 100) - stake * 100) > 1e-6) throw new HttpError('下注金額不正確');
  stake = Math.round(stake * 100) / 100;
  // 派彩可以有小數（到 0.01 點），例如老虎機線注贏分
  if (!Number.isFinite(payout) || payout < 0 || Math.abs(Math.round(payout * 100) - payout * 100) > 1e-6) throw new HttpError('派彩金額不正確');
  payout = Math.round(payout * 100) / 100;
  const cur = await ctx.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first();
  const take = held ? Math.round(holdNow * 100) / 100 : stake; // 這次真的要從額度扣的
  if (take > cur.balance) throw new HttpError(`額度不足，目前可用 ${cur.balance}`, 400, 'insufficient');
  const snap = await betSnapshot(ctx.db, acc, cat);
  const t = now();
  const bal = '(SELECT balance FROM accounts WHERE id = ?)';
  const stmts = [...pre];
  if (take > 0) stmts.push(
    ctx.db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(take, acc.id),
    ctx.db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'bet', ?, ${bal}, ?, ?, ?)`).bind(acc.id, -take, acc.id, acc.id, game_name + ' 下注', t),
  );
  if (payout > 0) stmts.push(
    ctx.db.prepare('UPDATE accounts SET balance = ROUND(balance + ?, 2) WHERE id = ?').bind(payout, acc.id),
    ctx.db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'win', ?, ${bal}, ?, ?, ?)`).bind(acc.id, payout, acc.id, acc.id, game_name + ' 派彩', t),
  );
  // 注單號：股東代號＋日期（台北時間 YYMMDD）＋當日流水號，例 TE261210-000123。流水號跟下注在同一筆交易裡取號，不會重複
  const day = new Date((t + TZ) * 1000).toISOString().slice(2, 10).replace(/-/g, '');
  const req = ctx.request;
  stmts.push(
    ctx.db.prepare('INSERT INTO bet_seq (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1').bind(day),
    ctx.db.prepare(`INSERT INTO bets (round_id, account_id, level, a1, a2, a3, a4, a5, s1, s2, s3, r1, r2, r3, r4, r5,
      provider, game_id, game_name, cat, stake, payout, status, detail, created_at, settled_at, bet_no, bal_before, bal_after, ip, ua, result)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'settled',?,?,?,
        ? || ? || '-' || printf('%06d', (SELECT n FROM bet_seq WHERE day = ?)), ROUND(${bal} - ? + ?, 2), ${bal}, ?, ?, ?)`)
    .bind(round_id, acc.id, acc.level, snap.a[1], snap.a[2], snap.a[3], snap.a[4], snap.a[5], snap.s[1], snap.s[2], snap.s[3],
      snap.r[1], snap.r[2], snap.r[3], snap.r[4], snap.r[5], provider, game_id, game_name, cat, stake, payout, JSON.stringify(detail || {}), t, t,
      String(snap.code || '').toUpperCase(), day, day, acc.id, payout, stake, acc.id,
      req ? clientIp(req) : null, req ? (req.headers.get('user-agent') || '').slice(0, 200) : null, result ? JSON.stringify(result) : null));
  // 本月 RTP 累計（每款遊戲、每個股東一列；lib/rtp.js 的本月修正用）
  stmts.push(ctx.db.prepare('INSERT INTO rtp_month (game_id, ym, sh, stake, payout, n) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(game_id, ym, sh) DO UPDATE SET stake = stake + excluded.stake, payout = payout + excluded.payout, n = n + 1')
    .bind(game_id, new Date((t + TZ) * 1000).toISOString().slice(0, 7), snap.a[1] || 0, stake, payout));
  stmts.push(...post);
  await ctx.db.batch(stmts);
  const after = await ctx.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first();
  return after.balance;
}

// 測試老虎機：結果由伺服器算（RTP 約 95%），讓信用盤在 DopeSlot 遊戲接上前就能真的下注、出報表
const DEMO_SLOT = [ // [倍數, 機率, 圖示]
  [50, 0.002, '7'], [10, 0.01, '💎'], [5, 0.03, '🔔'], [3, 0.033, '🍉'], [2, 0.1, '🍋'], [1, 0.2, '🍒'], [0.5, 0.2, '⭐'],
];
const DEMO_ICONS = ['7', '💎', '🔔', '🍉', '🍋', '🍒', '⭐'];
function rand01() { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] / 2 ** 32; }
function demoSpin() {
  let x = rand01(), mult = 0, icon = null;
  for (const [m, p, ic] of DEMO_SLOT) { if (x < p) { mult = m; icon = ic; break; } x -= p; }
  let reels;
  if (icon) reels = [icon, icon, icon];
  else { // 沒中：三格不能一樣
    do { reels = [0, 1, 2].map(() => DEMO_ICONS[Math.floor(rand01() * DEMO_ICONS.length)]); } while (reels[0] === reels[1] && reels[1] === reels[2]);
  }
  return { mult, reels };
}

route('POST', '/game/demo-slot/spin', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.must_change_pw) throw new HttpError('請先修改密碼', 403, 'must_change_pw');
  const b = await readJson(ctx.request);
  if (ctx.env.DEMO_SLOT !== '1') throw new HttpError('找不到這款遊戲', 404); // Jay 12/15 從大廳拿掉；只留給本機測試（.dev.vars 設 DEMO_SLOT=1）
  if (gameOff(await gameSwitches(ctx.db), 'demo-slot')) throw new HttpError(MAINT_MSG('測試老虎機'), 503, 'maintenance');
  const stake = Number(b.stake);
  if (!Number.isInteger(stake) || stake < 1 || stake > LIMITS.maxBet) throw new HttpError(`每注 1～${LIMITS.maxBet.toLocaleString('en-US')} 點`);
  const { mult, reels } = demoSpin();
  const payout = Math.floor(stake * mult);
  const balance = await settleRound(ctx, me, {
    provider: 'demo', game_id: 'demo-slot', game_name: '測試老虎機', cat: 'slot',
    stake, payout, round_id: 'demo-' + randomHex(12), detail: { reels, mult }, result: { reels, mult },
  });
  return json({ ok: true, reels, mult, payout, balance });
});

// ============ 注單／報表 ============
const TZ = 8 * 3600; // 以台北時間切日
// ---- 注單保留與可查範圍（Jay 2026-12-14）----
// 注單保留 3 個月，超過的永久刪除（purgeBatch）。可查範圍看「查的人」是哪一層：
// 大股東 3 個月（92 天）；股東、總代、代理 45 天；會員、好友 14 天。注單列表、注單號查詢、注單明細、下線報表都照這個。
const VIEW_DAYS = [92, 45, 45, 45, 14, 14];
const viewDays = (me) => VIEW_DAYS[me.level] ?? 14;
// 這個人最早可以查到哪一天（台北日期）、那一天 0 點是第幾秒
function viewFloor(me) {
  const date = new Date(Date.now() + TZ * 1000 - viewDays(me) * 86400e3).toISOString().slice(0, 10);
  return { date, ts: Date.parse(date + 'T00:00:00Z') / 1000 - TZ, days: viewDays(me) };
}
function dayRange(url, me) {
  const today = new Date(Date.now() + TZ * 1000).toISOString().slice(0, 10);
  const re = /^\d{4}-\d{2}-\d{2}$/;
  let from = re.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : today;
  const to = re.test(url.searchParams.get('to') || '') ? url.searchParams.get('to') : from;
  const fl = viewFloor(me);
  if (to < fl.date) throw new HttpError(`只能查最近 ${fl.days} 天內的資料`, 400, 'too_old');
  if (from < fl.date) from = fl.date; // 起日太早：從最早能查的那一天開始
  const start = Date.parse(from + 'T00:00:00Z') / 1000 - TZ;
  const end = Date.parse(to + 'T00:00:00Z') / 1000 - TZ + 86400;
  if (!(end > start) || end - start > 93 * 86400) throw new HttpError('日期區間最多 93 天');
  return { from, to, start, end, min_date: fl.date, view_days: fl.days, floor: fl.ts };
}
// 某帳號整條線（含自己）的注單條件
function lineCond(acc) {
  if (acc.level === LV.BOSS) return { sql: '1=1', args: [] };
  return { sql: `b.a${acc.level} = ?`, args: [acc.id] };
}

route('GET', '/bets', async (ctx) => {
  const me = await requireLogin(ctx);
  const sp = ctx.url.searchParams;
  const id = Number(sp.get('account') || me.id);
  const acc = id === me.id ? me : await requireInMyLine(ctx.db, me, id);
  const { from, to, start, end, min_date, view_days, floor } = dayRange(ctx.url, me);
  const c = lineCond(acc);
  let where = `${c.sql} AND b.created_at >= ? AND b.created_at < ?`;
  const args = [...c.args, start, end];
  const u = (sp.get('user') || '').trim();
  if (u) { where += ' AND p.username = ?'; args.push(u); }
  // mine=1 只看自己下的注（遊戲內注單面板用）；game＝只看某一款遊戲
  if (sp.get('mine') === '1') { where += ' AND b.account_id = ?'; args.push(me.id); }
  const gid = (sp.get('game') || '').trim();
  if (gid) { where += ' AND b.game_id = ?'; args.push(gid); }
  // no＝直接用注單號找（不管選的日期，但超過這個人可查天數的找不到）
  const no = (sp.get('no') || '').trim().toUpperCase();
  if (no) { where = `${c.sql} AND b.bet_no = ? AND b.created_at >= ?`; args.length = 0; args.push(...c.args, no, floor); }
  const page = Math.max(1, Number(sp.get('page') || 1) | 0), size = 50;
  const sum = await ctx.db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(b.stake),0) stake, COALESCE(SUM(b.payout),0) payout
    FROM bets b JOIN accounts p ON p.id = b.account_id WHERE ${where}`).bind(...args).first();
  const rows = (await ctx.db.prepare(`SELECT b.id, b.bet_no, b.round_id, b.game_id, b.game_name, b.cat, b.stake, b.payout, b.status, b.detail, b.created_at, p.username, p.level
    FROM bets b JOIN accounts p ON p.id = b.account_id WHERE ${where} ORDER BY b.id DESC LIMIT ? OFFSET ?`).bind(...args, size, (page - 1) * size).all()).results;
  return json({ ok: true, account: publicAccount(acc), from, to, min_date, view_days, page, size, summary: sum, items: rows.map((r) => ({ ...r, detail: viewDetail(me, r.detail), level_name: LEVELS[r.level] })) });
});

// 派彩上限不讓玩家知道：這一局有沒有因為超過上限重開過（redrawn），只有大股東、股東看得到
function viewDetail(me, detail) {
  if (me.level === LV.BOSS) return detail;
  // rtp＝這一局開獎時後台設定的 RTP，只有大股東看得到；redrawn 大股東、股東看得到
  try { const d = JSON.parse(detail || '{}'); if (d.redrawn == null && d.raw_payout == null && d.rtp == null) return detail; delete d.rtp; if (me.level > LV.SHAREHOLDER) { delete d.redrawn; delete d.raw_payout; } return JSON.stringify(d); } catch { return '{}'; }
}

// 注單明細：自己的注單，或自己整條線底下的注單。帶完整結果（盤面每一步）；NEON CITY 另外給重播網址
// ---- 舊盤面封存 ----
// 主庫（D1）只留最近 30 天的盤面過程；更舊的打包壓縮搬到 R2（env.ARCHIVE），bets.arch_key 記在哪個檔。
// 金額、注單號、摘要（detail）留在主庫，報表不受影響；查舊注單明細或重播時再從封存檔拿回來。整筆注單滿 3 個月後刪除（purgeBatch）。
// Pages 沒有排程，所以是「有請求進來時順便做」：每 10 分鐘最多一批（有積壓時每分鐘一批），一批 500 筆。
const ARCH_BATCH = 500;
const archAfterSec = (env) => (env && env.ARCHIVE_AFTER_SEC != null && env.ARCHIVE_AFTER_SEC !== '' ? Number(env.ARCHIVE_AFTER_SEC) : 30 * 86400);
const gzip = (str) => new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const gunzip = (buf) => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const kvSet = (db, k, v) => db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v));
async function archiveBatch(env) {
  const db = env.DB, bucket = env.ARCHIVE;
  if (!db || !bucket) return { moved: 0, skipped: 'no_bucket' };
  const cutoff = now() - archAfterSec(env);
  const st = await db.prepare("SELECT v FROM kv WHERE k = 'arch_upto'").first();
  const upto = st ? Number(st.v) || 0 : 0;
  // 先只看下一筆夠不夠舊（一筆就知道要不要做），不夠舊就什麼都不做
  const nx = await db.prepare('SELECT created_at FROM bets WHERE id > ? ORDER BY id LIMIT 1').bind(upto).first();
  if (!nx || nx.created_at >= cutoff) return { moved: 0, upto };
  let rows = (await db.prepare('SELECT id, created_at, result FROM bets WHERE id > ? ORDER BY id LIMIT ?').bind(upto, ARCH_BATCH).all()).results || [];
  const full = rows.length === ARCH_BATCH;
  const cut = rows.findIndex((r) => r.created_at >= cutoff);
  if (cut >= 0) rows = rows.slice(0, cut);
  if (!rows.length) return { moved: 0, upto };
  const first = rows[0].id, last = rows[rows.length - 1].id, obj = {};
  let n = 0; for (const r of rows) if (r.result) { obj[r.id] = r.result; n++; }
  if (n) {
    const key = `boards/${String(first).padStart(12, '0')}-${String(last).padStart(12, '0')}.json.gz`;
    await bucket.put(key, await gzip(JSON.stringify(obj)), { httpMetadata: { contentType: 'application/gzip' } });
    const chk = await bucket.head(key); // 確定封存檔真的寫進去了，才把主庫的盤面清掉
    if (!chk || !chk.size) throw new Error('archive put failed ' + key);
    await db.batch([
      db.prepare('UPDATE bets SET result = NULL, arch_key = ? WHERE id >= ? AND id <= ? AND result IS NOT NULL').bind(key, first, last),
      kvSet(db, 'arch_upto', last),
    ]);
  } else await kvSet(db, 'arch_upto', last).run();
  return { moved: n, upto: last, more: full && cut < 0 };
}
// ---- 超過 3 個月的注單永久刪除（Jay 2026-12-14：注單保留 3 個月）----
// 大股東最多查 92 天前那一天的 0 點，所以留 94 天再刪，查得到的範圍一定都還在。
// 一起刪的：那些注單在封存空間的盤面檔、額度紀錄裡同一段時間的「下注／派彩」明細（上下線給額度、收回的紀錄不刪）。
const PURGE_BATCH = 1000;
const keepSec = (env) => (env && env.KEEP_SEC != null && env.KEEP_SEC !== '' ? Number(env.KEEP_SEC) : 94 * 86400);
async function purgeBatch(env) {
  const db = env.DB, bucket = env.ARCHIVE;
  if (!db) return { purged: 0 };
  const cutoff = now() - keepSec(env);
  let purged = 0, files = 0, more = false;
  try { await db.prepare('DELETE FROM rc_draw WHERE at < ?').bind((cutoff - 31 * 86400) * 1000).run(); } catch (e) { console.error('rc_draw purge', e); } // 賽事開獎紀錄：比注單多留一個月（算月 RTP 只要本月＋上個月最後 7 天）
  // 注單：id 越小越舊，從最舊的開始看，一筆就知道要不要做
  const nx = await db.prepare('SELECT created_at FROM bets ORDER BY id LIMIT 1').first();
  if (nx && nx.created_at < cutoff) {
    let rows = (await db.prepare('SELECT id, created_at, arch_key FROM bets ORDER BY id LIMIT ?').bind(PURGE_BATCH).all()).results || [];
    const full = rows.length === PURGE_BATCH;
    const cut = rows.findIndex((r) => r.created_at >= cutoff);
    if (cut >= 0) rows = rows.slice(0, cut);
    if (rows.length) {
      const last = rows[rows.length - 1].id;
      // 封存檔名是 boards/<第一筆 id>-<最後一筆 id>：整個檔的注單都在這次刪除範圍內才刪檔（跨到下一批的，下一批再刪）
      const keys = [...new Set(rows.map((r) => r.arch_key).filter(Boolean))].filter((k) => { const m = /-(\d+)\.json\.gz$/.exec(k); return m && Number(m[1]) <= last; });
      if (bucket && keys.length) await bucket.delete(keys);
      await db.prepare('DELETE FROM bets WHERE id <= ?').bind(last).run();
      purged = rows.length; files = keys.length; more = full && cut < 0;
    }
  }
  // 額度紀錄裡的下注／派彩明細：照 id 一段一段往前清
  const st = await db.prepare("SELECT v FROM kv WHERE k = 'purge_cl_upto'").first();
  const upto = st ? Number(st.v) || 0 : 0;
  const cn = await db.prepare('SELECT created_at FROM credit_log WHERE id > ? ORDER BY id LIMIT 1').bind(upto).first();
  let logs = 0;
  if (cn && cn.created_at < cutoff) {
    let rows = (await db.prepare('SELECT id, created_at FROM credit_log WHERE id > ? ORDER BY id LIMIT ?').bind(upto, PURGE_BATCH * 2).all()).results || [];
    const full = rows.length === PURGE_BATCH * 2;
    const cut = rows.findIndex((r) => r.created_at >= cutoff);
    if (cut >= 0) rows = rows.slice(0, cut);
    if (rows.length) {
      const last = rows[rows.length - 1].id;
      const out = await db.batch([
        db.prepare("DELETE FROM credit_log WHERE id > ? AND id <= ? AND type IN ('bet', 'win')").bind(upto, last),
        kvSet(db, 'purge_cl_upto', last),
      ]);
      logs = (out[0] && out[0].meta && out[0].meta.changes) || 0;
      if (full && cut < 0) more = true;
    }
  }
  return { purged, logs, files, more };
}
// ---- 退水自動發放（Jay 2026-12-15：每天中午 12 點發放前一天的退水，之前的先補發）----
// 下注的人：那一天每一注的下注額 × 下注當時自己的退水 %（注單上的 r 快照）。
// 總代以下各層上線：自己的退水 % − 直屬下線（往下注的人那條線）的退水 %，一樣照注單快照。
// 錢由股東出（Jay 12/15）：發多少就從那條線的股東手上扣多少，股東自己不拿退水、大股東不出。
// 股東點數不夠：照樣全發，扣到 0，不夠的記在 accounts.rebate_debt；之後每天發退水前，股東手上有點數就先補扣。
// 額度紀錄：收到的人一筆「退水」，股東一筆「發退水」。rebate_pay 每個帳號每天一筆（主鍵擋重發）；kv rebate_upto＝哪一天以前都發完了。
// Pages 沒有排程：中午 12 點後第一個進來的請求觸發（每台機器一分鐘最多問一次）。
const tpeDay = (sec) => new Date((sec + TZ) * 1000).toISOString().slice(0, 10);
const dayStart = (d) => Date.parse(d + 'T00:00:00Z') / 1000 - TZ;
const nextDay = (d) => tpeDay(dayStart(d) + 86400 + 3600);
// 現在可以發到哪一天：中午 12 點（台北）以後＝昨天，之前＝前天
const rebateDue = (t) => tpeDay(t - 86400 - 12 * 3600);
async function rebateDay(env, day, t) {
  const db = env.DB, s0 = dayStart(day), s1 = s0 + 86400;
  // 每一注拆成：下注的人自己那份＋往上總代、代理、會員各層的退水差；每一份都記是哪個股東（a1）出
  const parts = ["SELECT a1 sh, account_id rid, stake own, 0 line, stake * (CASE level WHEN 3 THEN r3 WHEN 4 THEN r4 WHEN 5 THEN r5 ELSE 0 END) x FROM bets WHERE created_at >= ?1 AND created_at < ?2"];
  for (let k = 2; k <= 4; k++) parts.push(`SELECT a1, a${k}, 0, stake, stake * MAX(r${k} - r${k + 1}, 0) FROM bets WHERE created_at >= ?1 AND created_at < ?2 AND level > ${k} AND a${k} IS NOT NULL`);
  const rows = (await db.prepare(`SELECT sh, rid AS account_id, SUM(own) own, SUM(line) line, ROUND(SUM(x) / 100.0, 2) amt
    FROM (${parts.join(' UNION ALL ')}) GROUP BY sh, rid`).bind(s0, s1).all()).results || [];
  const done = new Set(((await db.prepare('SELECT account_id FROM rebate_pay WHERE day = ?').bind(day).all()).results || []).map((r) => r.account_id));
  const r2 = (v) => Math.round(v * 100) / 100;
  const bySh = new Map();
  for (const r of rows) {
    if (!(r.amt > 0) || done.has(r.account_id) || r.sh == null) continue;
    if (!bySh.has(r.sh)) bySh.set(r.sh, []);
    bySh.get(r.sh).push(r);
  }
  let n = 0, total = 0;
  for (const [sh, list] of bySh) {
    // 一批最多 60 人：收到的人＋股東扣款在同一筆交易（有人已經發過會撞主鍵，整批不成立）
    for (let i = 0; i < list.length; i += 60) {
      const part = list.slice(i, i + 60);
      const sum = r2(part.reduce((a, r) => a + r.amt, 0));
      const stmts = [];
      for (const r of part) {
        const memo = `${day} 退水（${[r.own > 0 ? `自己下注 ${r2(r.own)}` : '', r.line > 0 ? `下線下注 ${r2(r.line)}` : ''].filter(Boolean).join('、')}）`;
        stmts.push(
          db.prepare('INSERT INTO rebate_pay (day, account_id, stake, amount, created_at) VALUES (?,?,?,?,?)').bind(day, r.account_id, r2(r.own + r.line), r.amt, t),
          db.prepare('UPDATE accounts SET balance = ROUND(balance + ?, 2) WHERE id = ?').bind(r.amt, r.account_id),
          db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, memo, created_at) SELECT id, 'rebate', ?, balance, ?, ? FROM accounts WHERE id = ?`).bind(r.amt, memo, t, r.account_id),
        );
      }
      const memo = `${day} 發退水給線下 ${part.length} 個帳號，共 ${sum}`;
      stmts.push(
        db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, memo, created_at)
          SELECT id, 'rebate_out', -MIN(balance, ?1), ROUND(MAX(balance - ?1, 0), 2), ?2 || CASE WHEN balance < ?1 THEN printf('；點數不夠，欠 %.2f', ?1 - balance) ELSE '' END, ?3 FROM accounts WHERE id = ?4`).bind(sum, memo, t, sh),
        db.prepare('UPDATE accounts SET rebate_debt = ROUND(rebate_debt + MAX(?1 - balance, 0), 2), balance = ROUND(MAX(balance - ?1, 0), 2) WHERE id = ?2').bind(sum, sh),
      );
      try { await db.batch(stmts); n += part.length; total += sum; }
      catch (e) { if (!/UNIQUE|constraint/i.test(String(e && e.message))) throw e; }
    }
  }
  return { day, paid: n, total: r2(total) };
}
// 股東之前欠的退水：手上有點數就先補扣
async function rebateRepay(env, t) {
  const db = env.DB;
  const rows = (await db.prepare('SELECT id, balance, rebate_debt FROM accounts WHERE rebate_debt > 0 AND balance > 0').all()).results || [];
  for (const a of rows) {
    await db.batch([
      db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, memo, created_at)
        SELECT id, 'rebate_out', -MIN(balance, rebate_debt), ROUND(balance - MIN(balance, rebate_debt), 2), '補扣之前欠的退水' || CASE WHEN rebate_debt > balance THEN printf('（還欠 %.2f）', rebate_debt - balance) ELSE '' END, ? FROM accounts WHERE id = ? AND rebate_debt > 0 AND balance > 0`).bind(t, a.id),
      db.prepare('UPDATE accounts SET balance = ROUND(balance - MIN(balance, rebate_debt), 2), rebate_debt = ROUND(rebate_debt - MIN(balance, rebate_debt), 2) WHERE id = ? AND rebate_debt > 0 AND balance > 0').bind(a.id),
    ]);
  }
  return rows.length;
}
// 把還沒發的日子一天一天發完（最多 maxDays 天）；回每一天的結果
async function rebateRun(env, t = now(), maxDays = 120) {
  const db = env.DB, due = rebateDue(t);
  const st = await db.prepare("SELECT v FROM kv WHERE k = 'rebate_upto'").first();
  let day;
  if (st && st.v) day = nextDay(st.v);
  else { const f = await db.prepare('SELECT MIN(created_at) m FROM bets').first(); if (!f || f.m == null) return { due, days: [] }; day = tpeDay(f.m); }
  const days = [];
  if (day <= due) await rebateRepay(env, t);
  for (let i = 0; i < maxDays && day <= due; i++) {
    days.push(await rebateDay(env, day, t));
    await kvSet(db, 'rebate_upto', day).run();
    day = nextDay(day);
  }
  return { due, days, more: day <= due };
}
let REBATE_CHECK = 0;
function maybeRebate(ctx) {
  const env = ctx.env;
  if (!env || !env.DB || !ctx.waitUntil) return;
  const ms = Date.now();
  if (ms - REBATE_CHECK < 60000) return;
  REBATE_CHECK = ms;
  ctx.waitUntil((async () => {
    try {
      const t = now(), due = rebateDue(t);
      const st = await env.DB.prepare("SELECT v FROM kv WHERE k = 'rebate_upto'").first();
      if (st && st.v >= due) return; // 該發的都發了
      // 搶「輪到我做」：同一時間只會有一個請求在發，5 分鐘內沒做完別人可以接手
      const r = await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('rebate_lock', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(kv.v AS INTEGER) <= ?").bind(String(t + 300), t).run();
      if (!(r.meta && r.meta.changes)) return;
      await rebateRun(env, t);
      await kvSet(env.DB, 'rebate_lock', '0').run();
    } catch (e) { console.error('rebate', e); }
  })());
}
// 大股東：手動發放（平常不用按）＋看每天發了多少。本機測試（RC_TEST=1）可以帶 now 模擬時間
route('POST', '/rebate/run', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以執行', 403, 'forbidden');
  const b = await readJson(ctx.request).catch(() => ({}));
  const t = ctx.env.RC_TEST && Number(b.now) > 0 ? Math.floor(Number(b.now)) : now();
  return json({ ok: true, ...(await rebateRun(ctx.env, t)) });
});
route('GET', '/rebate/days', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以查看', 403, 'forbidden');
  const rows = (await ctx.db.prepare('SELECT day, COUNT(*) n, ROUND(SUM(stake), 2) stake, ROUND(SUM(amount), 2) amount, MAX(created_at) paid_at FROM rebate_pay GROUP BY day ORDER BY day DESC LIMIT 100').all()).results;
  const st = await ctx.db.prepare("SELECT v FROM kv WHERE k = 'rebate_upto'").first();
  return json({ ok: true, upto: st ? st.v : null, items: rows });
});

let ARCH_CHECK = 0;
function maybeArchive(ctx) {
  const env = ctx.env;
  if (!env || !env.DB || !ctx.waitUntil) return;
  const ms = Date.now();
  if (ms - ARCH_CHECK < 60000) return; // 同一台機器一分鐘最多問一次
  ARCH_CHECK = ms;
  ctx.waitUntil((async () => {
    try {
      const t = now();
      // 搶「輪到我做」：同一時間只會有一個請求搶到
      const r = await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('arch_next', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(kv.v AS INTEGER) <= ?").bind(String(t + 600), t).run();
      if (!(r.meta && r.meta.changes)) return;
      const out = await archiveBatch(env);
      const pg = await purgeBatch(env);
      if (out.more || pg.more) await kvSet(env.DB, 'arch_next', t + 60).run(); // 還有積壓：一分鐘後再做一批
    } catch (e) { console.error('archive', e); }
  })());
}
// 拿一筆注單的盤面：主庫有就用主庫的，已封存就去封存檔拿
async function betResult(env, row) {
  if (!row) return null;
  if (row.result) return row.result;
  if (!row.arch_key || !env.ARCHIVE) return null;
  try {
    const o = await env.ARCHIVE.get(row.arch_key);
    if (!o) return null;
    const m = JSON.parse(await gunzip(await o.arrayBuffer()));
    return m[row.id] || null;
  } catch (e) { console.error('archive read', e); return null; }
}
// 大股東手動跑封存（平常不用按，系統會自己做；測試和補做用）
route('POST', '/archive/run', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以執行', 403, 'forbidden');
  if (!ctx.env.ARCHIVE) throw new HttpError('封存空間還沒設定', 500, 'no_bucket');
  let moved = 0, out = {};
  for (let i = 0; i < 10; i++) { out = await archiveBatch(ctx.env); moved += out.moved || 0; if (!out.more) break; }
  // 順便把超過保留期限（3 個月）的注單刪掉
  let purged = 0, logs = 0, files = 0, pg = {};
  for (let i = 0; i < 10; i++) { pg = await purgeBatch(ctx.env); purged += pg.purged || 0; logs += pg.logs || 0; files += pg.files || 0; if (!pg.more) break; }
  return json({ ok: true, moved, upto: out.upto || 0, more: !!out.more || !!pg.more, purged, purged_logs: logs, purged_files: files });
});

route('GET', '/bet/(\\d+)', async (ctx) => {
  const me = await requireLogin(ctx);
  const c = lineCond(me);
  const b = await ctx.db.prepare(`SELECT b.id, b.bet_no, b.round_id, b.game_id, b.game_name, b.cat, b.stake, b.payout, b.status, b.detail, b.created_at,
      b.bal_before, b.bal_after, b.ip, b.ua, b.result, b.arch_key, b.account_id, p.username, p.level
    FROM bets b JOIN accounts p ON p.id = b.account_id WHERE b.id = ? AND (b.account_id = ? OR ${c.sql}) AND b.created_at >= ?`).bind(Number(ctx.params[0]), me.id, ...c.args, viewFloor(me).ts).first();
  if (!b) throw new HttpError('找不到這筆注單', 404);
  const mine = b.account_id === me.id;
  let det = {}; try { det = JSON.parse(viewDetail(me, b.detail) || '{}'); } catch {}
  let result = null; try { const raw = await betResult(ctx.env, b); result = raw ? JSON.parse(raw) : null; } catch {}
  if (result) delete result.seed; // 亂數種子只留在資料庫，查帳重算用
  let replay = null;
  if (b.game_id === 'neon-city' && result && result.events) {
    const g = GAMES.find((x) => x.id === 'neon-city'), u = new URL(g.url);
    for (const [k, v] of Object.entries({ replay: 'true', rgs_url: ctx.url.host + '/api/rgs', game: 'neon-city', version: '1', mode: det.mode || 'base', event: b.round_id, amount: String(Math.round((det.bet || b.stake) * RGS_MONEY)), lang: 'zh-TW', currency: '點' })) u.searchParams.set(k, v);
    replay = u.toString();
  }
  // 玩家看自己的注單不顯示 IP／裝置；上線查帳才看得到
  return json({ ok: true, bet: { id: b.id, bet_no: b.bet_no, round_id: b.round_id, game_id: b.game_id, game_name: b.game_name, stake: b.stake, payout: b.payout, created_at: b.created_at,
    bal_before: b.bal_before, bal_after: b.bal_after, username: b.username, level_name: LEVELS[b.level], detail: det, result, replay, ...(me.level === LV.BOSS && b.arch_key ? { archived: true } : {}),
    ...(mine && me.level > LV.SHAREHOLDER ? {} : { ip: b.ip, ua: b.ua }) } });
});

// 下線報表：看某個帳號（預設自己）底下每個直屬下線整條線的下注、輸贏、退水、這個帳號的占成輸贏
route('GET', '/report', async (ctx) => {
  const me = await requireLogin(ctx);
  const id = Number(ctx.url.searchParams.get('parent') || me.id);
  const p = id === me.id ? me : await requireInMyLine(ctx.db, me, id);
  const { from, to, start, end, min_date, view_days } = dayRange(ctx.url, me);
  const v = p.level;
  // 這個帳號的實拿占成 %：大股東 100 − s1；第 1～3 層 s_v − s_(v+1)（s4 視為 0）；會員以下沒有
  const cut = v === 0 ? '(100 - b.s1)' : v === 1 ? '(b.s1 - b.s2)' : v === 2 ? '(b.s2 - b.s3)' : v === 3 ? 'b.s3' : '0';
  const c = lineCond(p);
  const childCol = v < 5 ? `b.a${v + 1}` : 'NULL';
  const childRate = v < 5 ? `b.r${v + 1}` : '0';
  const selfRate = v >= 1 ? `b.r${v}` : '0';
  const rows = (await ctx.db.prepare(`SELECT ${childCol} AS child_id, COUNT(*) n, SUM(b.stake) stake, SUM(b.payout) payout,
      SUM(b.stake * (CASE WHEN ${childCol} IS NULL THEN ${selfRate} ELSE ${childRate} END)) / 100.0 rebate,
      SUM(COALESCE(b.house, b.stake - b.payout) * ${cut}) / 100.0 my_share
    FROM bets b WHERE ${c.sql} AND b.created_at >= ? AND b.created_at < ? GROUP BY ${childCol}`).bind(...c.args, start, end).all()).results;
  // 實際發的退水（Jay 12/15）：rebate_pay 的 day 是下注那天；每一列＝那個下線整條線（含他自己）收到的，自己那列＝自己收到的
  const paidRows = (await ctx.db.prepare(`SELECT a.path, SUM(rp.amount) amt FROM rebate_pay rp JOIN accounts a ON a.id = rp.account_id
    WHERE rp.day >= ? AND rp.day <= ? AND a.path LIKE ? GROUP BY a.id`).bind(from, to, p.path + '%').all()).results || [];
  const paid = new Map();
  for (const r of paidRows) {
    const rest = r.path.slice(p.path.length).split('/').filter(Boolean);
    const key = rest.length ? Number(rest[0]) : null; // null＝自己
    paid.set(key, (paid.get(key) || 0) + r.amt);
  }
  const ids = rows.map((r) => r.child_id).filter((x) => x != null);
  // 直屬下線很多時要分批查（D1 一句最多帶 100 個參數）
  const names = {};
  for (let i = 0; i < ids.length; i += 90) { const part = ids.slice(i, i + 90); for (const a of (await ctx.db.prepare(`SELECT id, username, nickname, level FROM accounts WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results) names[a.id] = a; }
  const items = rows.map((r) => {
    const a = r.child_id != null ? names[r.child_id] : p;
    return {
      id: a ? a.id : r.child_id, self: r.child_id == null, username: a ? a.username : '?', nickname: a ? a.nickname : '',
      level: a ? a.level : null, level_name: a ? LEVELS[a.level] : '', can_have_children: a ? canHaveChildren(a.level) : false,
      n: r.n, stake: r.stake, payout: r.payout, win_loss: r.payout - r.stake,
      rebate: Math.round(r.rebate * 100) / 100, my_share: Math.round(r.my_share * 100) / 100,
      paid: Math.round((paid.get(r.child_id == null ? null : r.child_id) || 0) * 100) / 100,
    };
  }).sort((x, y) => (x.self ? -1 : y.self ? 1 : y.stake - x.stake));
  const total = items.reduce((t, x) => ({ n: t.n + x.n, stake: t.stake + x.stake, payout: t.payout + x.payout, win_loss: t.win_loss + x.win_loss, rebate: t.rebate + x.rebate, my_share: t.my_share + x.my_share, paid: t.paid + x.paid }), { n: 0, stake: 0, payout: 0, win_loss: 0, rebate: 0, my_share: 0, paid: 0 });
  total.rebate = Math.round(total.rebate * 100) / 100; total.my_share = Math.round(total.my_share * 100) / 100; total.paid = Math.round([...paid.values()].reduce((x, y) => x + y, 0) * 100) / 100; // 含自己收到的（總代自己不下注也有退水差）
  // 退水誰出：股東出整條線的（自己不拿）；大股東看全部＝所有股東發出的。欠的：股東自己的，大股東看全部股東加總
  const debt = v === 0 ? (await ctx.db.prepare('SELECT COALESCE(SUM(rebate_debt), 0) d FROM accounts WHERE level = 1').first()).d : v === 1 ? (p.rebate_debt || 0) : 0;
  const rebateInfo = { self: Math.round((paid.get(null) || 0) * 100) / 100, paid_out: v <= 1 ? total.paid : null, debt: Math.round(debt * 100) / 100, pending_from: rebateDue(now()) < to ? nextDay(rebateDue(now())) : null };
  // 麵包屑：從我到 p
  const crumbs = [];
  for (const pid of pathIds(p)) {
    if (pathIds(me).includes(pid) && pid !== me.id) continue;
    const a = pid === p.id ? p : await getAccount(ctx.db, pid);
    crumbs.push({ id: a.id, username: a.username, level_name: LEVELS[a.level] });
  }
  return json({ ok: true, account: publicAccount(p), from, to, min_date, view_days, items, total, crumbs, rebate: rebateInfo, share_label: v <= 3 ? `${p.username} 占成輸贏` : '' });
});

// ============ 開遊戲／RGS 接口 ============
// 已接上錢包的遊戲。key＝大廳 game id；rgs=true 表示遊戲用 Stake RGS 格式連線（結果由伺服器算）
const LIVE_GAMES = {
  'neon-city': { name: 'NEON CITY', cat: 'slot', rgs: true },
  // ds＝DopeSlot 自家格式：遊戲頁帶 op_url，呼叫 /api/rgs/ds/*，伺服器跑同一份引擎（lib/engines）
  'fortune-gods-vault': { name: '財神補庫', cat: 'slot', ds: 'g1' },
  'night-market-tycoon': { name: '夜市大亨', cat: 'slot', ds: 'g2' },
  'eye-of-horus': { name: '荷魯斯之眼', cat: 'slot', ds: 'g3' },
  'royal-crown-777': { name: '皇冠水果盤', cat: 'slot', ds: 'crownfruit' },
  'super-777': { name: '超7水果', cat: 'slot', ds: 'super7' },
  'shanghai-nights': { name: '夜上海', cat: 'slot', ds: 'shanghai' },
  // sc＝彩票（刮刮樂）：遊戲頁帶 op_url，呼叫 /api/rgs/sc/*，每一張的結果在購買當下由伺服器決定（lib/sc-engines.js）
  'lucky-cat': { name: '招財貓', cat: 'scratch', sc: 'g6' },
  'dragon-vs-tiger': { name: '龍虎鬥', cat: 'scratch', sc: 'g7' },
  'mahjong-fortune': { name: '麻將大四喜', cat: 'scratch', sc: 'g8' },
  'golden-ingot': { name: '財神金元寶', cat: 'scratch', sc: 'g5' },
  'jack-en-poy': { name: '剪刀石頭布', cat: 'scratch', sc: 'jackenpoy' },
  '4d-instant': { name: '4D 即開', cat: 'scratch', sc: 'instant4d' },
  'lucky-crossword': { name: '幸運填字', cat: 'scratch', sc: 'crossword' },
  'vietnam-lottery': { name: '越南建設彩', cat: 'scratch', lt: 'vnlottery' },
  'super-lotto': { name: '超多彩', cat: 'scratch', lt: 'superlotto' },
  'bingo-80': { name: '賓果', cat: 'scratch', lt: 'bingo' },
  // tb＝賭場桌遊：遊戲頁帶 op_url，停止下注時把這一局押的每一門送到 /api/rgs/tb/play，伺服器開牌、派彩（lib/tb-engines.js）
  'baccarat': { name: '百家樂', cat: 'casino', tb: 'baccarat' },
  'no-commission-baccarat': { name: '免佣百家樂', cat: 'casino', tb: 'bacnc' },
  'dragon-tiger': { name: '龍虎', cat: 'casino', tb: 'dragontiger' },
  'roulette': { name: '輪盤', cat: 'casino', tb: 'roulette' },
  'fish-prawn-crab': { name: '魚蝦蟹', cat: 'casino', tb: 'fpc' },
  'sicbo-3d': { name: '黃金骰寶', cat: 'casino', mn: 'sicbo' },
  // bj＝21 點：伺服器發牌並記住這一局打到哪裡，玩家每個動作都送到 /api/rgs/bj/act（lib/bj-engines.js）
  'blackjack': { name: 'Blackjack 21點', cat: 'casino', bj: 'classic' },
  'free-bet-blackjack': { name: 'Free Bet 21點', cat: 'casino', bj: 'freebet' },
  'spanish-21': { name: '西班牙 21點', cat: 'casino', bj: 'spanish' },
  // rc＝賽馬、賽艇、賽車：每 5 分鐘一場、所有人同一場；下注送 /api/rgs/rc/bet，停止下注後伺服器才公布那一場的種子，賽完派彩（lib/rc-engines.js）
  'dope-derby': { name: 'DOPE DERBY 賽馬', cat: 'race', rc: 'horse' },
  'dope-boat': { name: '極速賽艇', cat: 'race', rc: 'boat' },
  'dope-racing': { name: '俠盜賽車手', cat: 'race', rc: 'car' },
  // mn＝小遊戲：小瑪莉（押八種水果＋比倍）、夜市小鋼珠（投幣、按白鈕決定倍數與中不中）、戳戳樂（每戳一格獨立開）；/api/rgs/mn/*（lib/mn-engines.js）
  // cl＝夢幻娃娃機：下爪結果、隱藏版、保夾模式、關卡與獎池都在伺服器；/api/rgs/cl/*（lib/cl-engines.js）
  'dreamy-claw': { name: '夢幻娃娃機', cat: 'slot', cl: true },
  // mp＝多人遊戲：牌桌在 room/ Worker，錢走 /api/mp/*（見檔案最後「多人遊戲」）
  'mp-hilo': { name: '連線比大小', cat: 'multi', mp: 'hilo' },
  'mp-shelongmen': { name: '射龍門', cat: 'multi', mp: 'sl' },
  'little-mary': { name: '小瑪莉', cat: 'mini', mn: 'mary' },
  'night-market-pin-ball': { name: '夜市小鋼珠', cat: 'mini', mn: 'pin' },
  'poke-and-win': { name: '戳戳樂', cat: 'mini', mn: 'poke' },
  'thunder-plinko': { name: '雷霆彈珠台', cat: 'mini', mn: 'plinko' },
  'gold-pusher': { name: '黃金推幣機', cat: 'mini', mn: 'pusher' },
  'sky-lantern': { name: '平溪天燈', cat: 'mini', mn: 'lantern' },
  'golden-lucky-lamb': { name: '金喜羊羊', cat: 'slot', ds: 'luckylamb' },
  'hot-cat-girls': { name: '火辣貓娘', cat: 'slot', ds: 'catgirls' },
  'dragon-palace-treasure': { name: '龍宮寶藏', cat: 'slot', ds: 'dragonpalace' },
  'gummie-party': { name: '軟糖派對', cat: 'slot', ds: 'gummie' },
  'thunder-forge': { name: '雷神鍛造廠', cat: 'slot', ds: 'forge' },
};
const RGS_MONEY = 1e6;
// 老虎機押注級距（Jay 2026-12-10 給的一般老虎機級距），三款共用；最高受 LIMITS.maxBet 限制
const SLOT_BETS = [1, 2, 3, 5, 8, 10, 12, 15, 20, 25, 30, 50, 100, 200, 300, 500, 1000];
const RGS_BETS = SLOT_BETS;
const GAME_TTL = 12 * 3600;
const GAME_IDLE = 3600; // 遊戲開著超過 1 小時沒動作，憑證失效，要從大廳重新進入
const betGapMs = (env) => (env && env.BET_GAP_MS != null && env.BET_GAP_MS !== '' ? Number(env.BET_GAP_MS) : 250); // 同一個遊戲視窗兩注最少間隔（毫秒）。本機測試用 BET_GAP_MS=0 關掉
const gsIdle = (gs, t) => t - (gs.last_at || gs.created_at) > GAME_IDLE;
// 伺服器上這份數學的版本（從官網同步的日期／RTP 版），記在每一筆注單的結果裡
const ENGINE_VER = { neon: 'neon-2026-12-14', g1: 'g1-94-2026-12-10', g2: 'g2-94-2026-12-10', g3: 'g3-94-2026-12-10', luckylamb: 'luckylamb-94-2026-12-10', catgirls: 'catgirls-94-2026-12-10', dragonpalace: 'dragonpalace-94-2026-12-10', crownfruit: 'crownfruit-2026-12-10', super7: 'super7-2026-12-10', shanghai: 'shanghai-2026-12-10', sc: 'sc-2026-12-10', bingo: 'bingo-2026-12-10', superlotto: 'superlotto-2026-12-10', vnlottery: 'vnlottery-2026-12-10', tb: 'tb-2026-12-11', bj: 'bj-2026-12-11', rc: 'rc-2026-12-11', mn: 'mn-2026-12-11', plinko: 'plinko-96-2026-12-16', pusher: 'pusher-96-2026-12-16', lantern: 'lantern-96-2026-12-19', sicbo: 'sicbo-96-2026-12-16', cl: 'cl-2026-12-11', gummie: 'gummie-96-2026-12-17', forge: 'forge-96-2026-12-19' };
// 限紅（台幣基準，1 點 = 1 元）。Jay 2026-12-10：一注最高 1,000 點；特殊遊戲（購買免費遊戲）一次最高 10,000 點。
// 之後做成每個股東可選的盤口時，改成依帳號所在的線讀設定，這裡當預設值。
// 單局最高派彩 85 萬點（Jay 2026-12-10）：「永遠不會開出超過 85 萬的獎項」——算出來超過上限的結果直接作廢、重新開一局，直到不超過為止。
// 不寫進遊戲規則、不對玩家顯示。注單 detail 的 redrawn 記重開了幾次，只有大股東、股東看得到。
// MAX_PAYOUT 環境變數可以蓋掉上限（本機測試用，也方便之後不改程式調整）。
const LIMITS = { maxBet: 1000, maxBuy: 10000, maxPayout: 850000 };
// 把一局結果裡所有「贏分」欄位乘上 k（倍數、顆數、位置等欄位不動）。三款遊戲的贏分欄位名稱都在這個清單裡
const WIN_KEYS = new Set(['pay', 'win', 'scatPay', 'total', 'preTier', 'raw', 'stepWin', 'symbolWin', 'amount', 'payout']);
function scaleWins(o, k) {
  if (Array.isArray(o)) { for (const v of o) scaleWins(v, k); return; }
  if (!o || typeof o !== 'object') return;
  for (const key of Object.keys(o)) {
    const v = o[key];
    if (typeof v === 'number') { if (WIN_KEYS.has(key)) o[key] = v * k; }
    else scaleWins(v, k);
  }
}
const maxPayout = (env) => Number(env && env.MAX_PAYOUT) > 0 ? Number(env.MAX_PAYOUT) : LIMITS.maxPayout;
const fmtPts = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const buyOver = (lim) => `購買免費遊戲一次最高 ${fmtPts(lim.maxBuy)} 點，請降低押注`;
// ---- 其他幣別的限紅（Jay 2026-12-10：台幣先設好，其他市場用匯率換算到接近的數字）----
// LIMITS 與 SLOT_BETS 是台幣基準。股東線的 1 點＝unit_value 單位的該幣別，照匯率表換成「1 點值多少台幣」，再把級距與上限換成接近的整齊數字
const FX_DEFAULT = { TWD: 1, CNY: 4.95, HKD: 4.2, MOP: 4.1, USD: 33, USDT: 33, VND: 0.00128, THB: 0.97, MYR: 8, PHP: 0.52, IDR: 0.0018, KRW: 0.0247, JPY: 0.207, SGD: 25.6 }; // 1 單位＝多少台幣（2026-11 的大約值）；大股東可在後台改
let FX_CACHE = null, FX_AT = 0;
async function fxRates(db) {
  if (FX_CACHE && Date.now() - FX_AT < 60000) return FX_CACHE;
  const fx = { ...FX_DEFAULT };
  for (const r of (await db.prepare('SELECT currency, twd FROM fx_rates').all()).results) if (r.twd > 0) fx[r.currency] = r.twd;
  FX_CACHE = fx; FX_AT = Date.now(); return fx;
}
const NICE = [1, 1.2, 1.5, 2, 2.5, 3, 5, 8];
const niceNear = (x) => { const b = 10 ** Math.floor(Math.log10(x)); let best = b, bd = Infinity; for (const m of [...NICE, 10]) { const d = Math.abs(Math.log(m * b / x)); if (d < bd - 1e-12) { bd = d; best = m * b; } } return +best.toPrecision(3); };
const pointValue = (line, fx) => (line && line.currency ? (Number(line.unit_value) > 0 ? Number(line.unit_value) : 1) * (fx[line.currency] || 1) : 1); // 1 點值多少台幣
function limitsFor(v, env) {
  const cap = maxPayout(env), base = SLOT_BETS.filter((x) => x <= LIMITS.maxBet);
  if (!(v > 0) || Math.abs(v - 1) < 1e-9) return { v: 1, bets: base, maxBet: LIMITS.maxBet, maxBuy: LIMITS.maxBuy, maxPayout: cap };
  let bets = [...new Set(base.map((x) => niceNear(x / v)).filter((x) => x >= 0.1))].sort((a, b) => a - b); // 低於 0.1 點的級距不要（額度只到小數 2 位）
  if (!bets.length) bets = [Math.max(0.1, niceNear(LIMITS.maxBet / v))];
  return { v, bets, maxBet: bets[bets.length - 1], maxBuy: niceNear(LIMITS.maxBuy / v), maxPayout: niceNear(cap / v) };
}

// 匯率表（只有大股東能看、能改）。順便回每個幣別在「1 點＝1 單位」時換算出來的限紅，讓他看得到結果
route('GET', '/fx', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以設定匯率', 403, 'forbidden');
  const fx = await fxRates(ctx.db);
  return json({ ok: true, base: { bets: SLOT_BETS, maxBet: LIMITS.maxBet, maxBuy: LIMITS.maxBuy, maxPayout: LIMITS.maxPayout },
    items: CURRENCIES.map((c) => { const lim = limitsFor(fx[c.id] || 1, ctx.env); return { id: c.id, name: c.name, twd: fx[c.id] || 1, def: FX_DEFAULT[c.id] || 1, min_bet: lim.bets[0], max_bet: lim.maxBet, max_buy: lim.maxBuy, max_payout: lim.maxPayout, bets: lim.bets }; }) });
});
route('POST', '/fx', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以設定匯率', 403, 'forbidden');
  const b = await readJson(ctx.request), rates = b.rates || {}, st = [], changed = {};
  for (const c of CURRENCIES) {
    if (rates[c.id] === undefined || c.id === 'TWD') continue; // 台幣是基準，固定 1
    const v = Number(rates[c.id]);
    if (!(v > 0) || v > 1e6) throw new HttpError(`${c.name} 的匯率要大於 0`);
    st.push(ctx.db.prepare('INSERT INTO fx_rates (currency, twd, updated_at) VALUES (?,?,?) ON CONFLICT(currency) DO UPDATE SET twd = excluded.twd, updated_at = excluded.updated_at').bind(c.id, v, now())); changed[c.id] = v;
  }
  if (st.length) { await ctx.db.batch(st); FX_CACHE = null; await opLog(ctx, me, me.id, 'set_fx', changed); }
  return json({ ok: true, changed: Object.keys(changed).length });
});
const pickBet = (lim, B) => lim.bets.find((x) => Math.abs(x - B) < 1e-9); // 找回級距裡的那個數字（避免小數誤差）

// ---- 遊戲開關（維護）：大股東可以關掉某一款，或一次關掉全部。關掉後不能進遊戲、不能下新的一注；已經成立的注單不受影響 ----
const SWITCH_GAMES = () => [{ id: '*', name: '全部遊戲' }, ...Object.keys(LIVE_GAMES).map((id) => ({ id, name: LIVE_GAMES[id].name }))];
let SW_CACHE = null, SW_AT = 0;
async function gameSwitches(db) {
  if (SW_CACHE && Date.now() - SW_AT < 10000) return SW_CACHE;
  const m = {};
  try { const r = await db.prepare('SELECT game_id FROM game_switch WHERE off = 1').all(); for (const x of r.results || []) m[x.game_id] = true; } catch {}
  SW_CACHE = m; SW_AT = Date.now();
  return m;
}
const gameOff = (sw, id) => !!(sw['*'] || sw[id]);
const MAINT_MSG = (name) => `${name} 維護中，請稍後再來`;
// ---- 大廳設定（只有大股東）：熱門推薦選哪幾款、HOT／NEW 標籤＋到期日。存在 kv 'lobby_cfg'（JSON） ----
// tags[id] = { tag: 'hot'|'new'|'', until: 'YYYY-MM-DD'|null }；沒設的照 lib/games.js（只認 hot，games.js 的 new 不顯示）
let LC_CACHE = null, LC_AT = 0;
async function lobbyCfg(db) {
  if (LC_CACHE && Date.now() - LC_AT < 10000) return LC_CACHE;
  let c = {};
  try { const r = await db.prepare("SELECT v FROM kv WHERE k = 'lobby_cfg'").first(); if (r) c = JSON.parse(r.v) || {}; } catch {}
  LC_CACHE = { hot: Array.isArray(c.hot) ? c.hot : null, tags: c.tags && typeof c.tags === 'object' ? c.tags : {} }; LC_AT = Date.now();
  return LC_CACHE;
}
const twToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
function tagOf(lc, g) {
  const t = lc.tags[g.id];
  if (t) return t.tag && (!t.until || t.until >= twToday()) ? t.tag : '';
  return g.tag === 'hot' ? 'hot' : '';
}
const LOBBY_GAMES = () => GAMES.filter((g) => !g.hidden && !g.test);
route('GET', '/lobby-cfg', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以設定大廳', 403, 'forbidden');
  LC_CACHE = null;
  const lc = await lobbyCfg(ctx.db), isMulti = (g) => g.cat === 5 || (g.also || []).includes(5);
  const defHot = LOBBY_GAMES().filter((g) => g.tag === 'hot' || isMulti(g)).map((g) => g.id);
  return json({ ok: true, today: twToday(), hot: lc.hot, default_hot: defHot,
    items: LOBBY_GAMES().map((g) => { const t = lc.tags[g.id]; return { id: g.id, name: g.name, tag: t ? t.tag || '' : (g.tag === 'hot' ? 'hot' : ''), until: t ? t.until || null : null, custom: !!t, now: tagOf(lc, g) }; }) });
});
route('POST', '/lobby-cfg', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以設定大廳', 403, 'forbidden');
  const b = await readJson(ctx.request), ids = new Set(LOBBY_GAMES().map((g) => g.id));
  const lc = await lobbyCfg(ctx.db), next = { hot: lc.hot, tags: { ...lc.tags } };
  let what = {};
  if ('hot' in b) {
    if (b.hot === null) next.hot = null;
    else { if (!Array.isArray(b.hot)) throw new HttpError('熱門推薦格式不對'); next.hot = [...new Set(b.hot.map(String))].filter((id) => ids.has(id)).slice(0, 20); }
    what.hot = next.hot ? next.hot.length : '預設';
  }
  if (b.tag) {
    const id = String(b.tag.id || ''), tag = String(b.tag.tag || ''), until = b.tag.until ? String(b.tag.until) : null;
    if (!ids.has(id)) throw new HttpError('找不到這款遊戲', 404);
    if (!['hot', 'new', ''].includes(tag)) throw new HttpError('標籤只能是 HOT、NEW 或不顯示');
    if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new HttpError('日期格式不對');
    if (b.tag.reset) delete next.tags[id]; else next.tags[id] = { tag, until: tag ? until : null };
    what = { game: (GAMES.find((g) => g.id === id) || {}).name, tag: b.tag.reset ? '預設' : tag || '不顯示', until };
  }
  await kvSet(ctx.db, 'lobby_cfg', JSON.stringify(next)).run();
  LC_CACHE = null;
  await opLog(ctx, me, me.id, 'set_lobby', what);
  return json({ ok: true });
});
// 大股東看各水庫的水位（開獎型彩票）
route('GET', '/game-pool', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以看水庫', 403, 'forbidden');
  const rows = (await ctx.db.prepare('SELECT p.scope_id, p.game_id, p.state, p.updated_at, a.username, a.code FROM game_pool p LEFT JOIN accounts a ON a.id = p.scope_id ORDER BY p.game_id, p.scope_id').all()).results;
  return json({ ok: true, scope: poolScopeOf(ctx.env), items: rows.map((x) => { let st = {}; try { st = JSON.parse(x.state); } catch (e) {} return { scope_id: x.scope_id, shareholder: x.username || null, code: x.code || null, game_id: x.game_id, name: (LIVE_GAMES[x.game_id] || {}).name || x.game_id, pool: st, updated_at: x.updated_at }; }) });
});
route('GET', '/game-switch', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以開關遊戲', 403, 'forbidden');
  SW_CACHE = null;
  const sw = await gameSwitches(ctx.db);
  return json({ ok: true, items: SWITCH_GAMES().map((g) => ({ id: g.id, name: g.name, off: !!sw[g.id] })) });
});
route('POST', '/game-switch', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以開關遊戲', 403, 'forbidden');
  const b = await readJson(ctx.request);
  const g = SWITCH_GAMES().find((x) => x.id === b.game_id);
  if (!g) throw new HttpError('找不到這款遊戲', 404);
  const off = b.off ? 1 : 0;
  await ctx.db.prepare('INSERT INTO game_switch (game_id, off, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(game_id) DO UPDATE SET off = excluded.off, updated_at = excluded.updated_at, updated_by = excluded.updated_by').bind(g.id, off, now(), me.id).run();
  SW_CACHE = null;
  await opLog(ctx, me, me.id, 'set_game_switch', { game: g.name, off: !!off });
  return json({ ok: true, id: g.id, off: !!off });
});

// ---- 後台設定 RTP（只有大股東）：每款遊戲一個目標值，空白＝用遊戲原本的數字。範圍 RTP_MIN～RTP_MAX（75～98%）寫死在 lib/rtp.js，後台改不了 ----
const RTP_MODE_NAME = (gameId, mode) => (mode === 'base' ? ((LIVE_GAMES[gameId] || {}).sc ? '每一張' : '主遊戲') : gameId === 'neon-city' ? (mode === 'buy6' ? '購買 6★' : '購買 5★') : '購買「' + (((DS_MODS[(LIVE_GAMES[gameId] || {}).ds] || { BUYS: [] }).BUYS[+mode.slice(3)] || {}).name || mode) + '」');
let RTP_CACHE = null, RTP_AT = 0;
async function rtpTargets(db) {
  if (RTP_CACHE && Date.now() - RTP_AT < 10000) return RTP_CACHE;
  const m = {};
  try { const r = await db.prepare("SELECT k, v FROM kv WHERE k LIKE 'rtp:%'").all(); for (const x of r.results || []) { const v = Number(x.v); if (v >= RTP_MIN) m[x.k.slice(4)] = Math.min(v, RTP_MAX); } } catch {}
  RTP_CACHE = m; RTP_AT = Date.now();
  return m;
}
// 這一注要怎麼調：回傳 { gov, pct }；沒設定就是 { gov: null, pct: 0 }
// ---- 本月修正（Jay 2026-12-16：每款遊戲每個月都要安全）----
// 看這款遊戲本月（台北時間）實際的下注與派彩（rtp_month，照各股東幣值換成台幣），比目標高就把這一局的目標往下調、比目標低就往上調。
// 調多少見 lib/rtp.js monthAdj（1～7 號把上個月按比重一起算，prevWeight），最後再夾在這款可以設定的範圍裡。後台沒設 RTP 的遊戲，目標＝遊戲原本的 RTP。
let SHV_CACHE = null, SHV_AT = 0;
async function shValues(db) { // 股東 id → 1 點值多少台幣
  if (SHV_CACHE && Date.now() - SHV_AT < 60000) return SHV_CACHE;
  const fx = await fxRates(db), m = {};
  for (const r of (await db.prepare('SELECT id, currency, unit_value FROM accounts WHERE level = 1').all()).results || []) m[r.id] = pointValue(r, fx);
  SHV_CACHE = m; SHV_AT = Date.now(); return m;
}
const MONTH_CACHE = new Map();
async function monthStat(db, gameId) {
  const hit = MONTH_CACHE.get(gameId);
  if (hit && Date.now() - hit.at < 20000) return hit;
  const d = new Date(Date.now() + TZ * 1000), ym = d.toISOString().slice(0, 7), day = d.getUTCDate();
  const pd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)), pym = pd.toISOString().slice(0, 7);
  const w = prevWeight(day), v = await shValues(db);
  let S = 0, P = 0;
  try {
    for (const r of (await db.prepare('SELECT ym, sh, stake, payout FROM rtp_month WHERE game_id = ? AND ym IN (?, ?)').bind(gameId, ym, pym).all()).results || []) {
      const k = (v[r.sh] || 1) * (r.ym === ym ? 1 : w); S += r.stake * k; P += r.payout * k;
    }
  } catch (e) { console.error('rtp_month', e); }
  const out = { S, P, at: Date.now() };
  MONTH_CACHE.set(gameId, out); if (MONTH_CACHE.size > 80) MONTH_CACHE.clear();
  return out;
}
// 這款遊戲本月要調多少（0～1 的差值，加在目標上）
async function monthDelta(db, gameId, target) {
  const m = await monthStat(db, gameId);
  return monthAdj(m.S, m.P, target);
}
// 這一局要怎麼調：回傳 { gov, pct }；pct＝後台設的目標（沒設 0，只用來標在注單上給大股東看）
async function rtpGov(db, gameId, mode) {
  const pct = (await rtpTargets(db))[gameId] || 0, all = RTP_STATS[gameId] || {}, st = all[mode];
  if (!st) return { pct, gov: null };
  const base = all.base ? all.base.r : st.r, delta = await monthDelta(db, gameId, pct ? pct / 100 : base), rg = rtpRange(gameId) || { min: RTP_MIN, max: RTP_MAX };
  const want = Math.max(rg.min / 100, Math.min(rg.max / 100, (pct ? pct / 100 : st.r) + delta));
  return { pct, gov: govFor(st, want) };
}
// 直接照目標值開的遊戲（小遊戲、娃娃機、21 點）：回傳加上本月修正後的目標（%，取到 0.5），夾在 lo～RTP_MAX
async function monthPct(db, gameId, pct, lo = RTP_MIN) {
  const d = await monthDelta(db, gameId, pct / 100);
  if (Math.abs(d) < 0.0025) return pct; // 本月跟目標差不多（或還沒資料）：照原本
  return Math.max(lo, Math.min(RTP_MAX, Math.round((pct + d * 100) * 2) / 2));
}
const rnd01 = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
route('GET', '/game-rtp', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以設定 RTP', 403, 'forbidden');
  RTP_CACHE = null;
  const t = await rtpTargets(ctx.db), rcm = {}, v = await shValues(ctx.db), ym = new Date(Date.now() + TZ * 1000).toISOString().slice(0, 7);
  try { // 每款本月實際 RTP（rtp_month，照各股東幣值換成台幣）
    for (const r of (await ctx.db.prepare('SELECT game_id, sh, stake, payout FROM rtp_month WHERE ym = ?').bind(ym).all()).results || []) {
      const x = rcm[r.game_id] || (rcm[r.game_id] = { stake: 0, payout: 0 }), k = v[r.sh] || 1; x.stake += r.stake * k; x.payout += r.payout * k;
    }
  } catch {}
  for (const x of Object.values(rcm)) { x.rtp = x.stake > 0 ? Math.round(x.payout / x.stake * 10000) / 100 : null; x.stake = r2(x.stake); x.payout = r2(x.payout); }
  return json({ ok: true, max: RTP_MAX, min: RTP_MIN, items: [...Object.keys(RTP_STATS).filter((id) => LIVE_GAMES[id]).map((id) => ({ id, name: LIVE_GAMES[id].name, target: t[id] || null, ...rtpRange(id), month: rcm[id] || null,
    modes: Object.keys(RTP_STATS[id]).map((m) => ({ mode: m, name: RTP_MODE_NAME(id, m), rtp: Math.round(RTP_STATS[id][m].r * 1000) / 10 })) })),
    ...BJ_IDS.filter((id) => LIVE_GAMES[id]).map((id) => ({ id, name: LIVE_GAMES[id].name, target: t[id] || null, min: RTP_MIN, max: RTP_MAX, modes: [{ mode: 'base', name: '主注', rtp: BJ_BASE_RTP }], month: rcm[id] || null })),
    ...MN_IDS.filter((id) => LIVE_GAMES[id]).map((id) => ({ id, name: LIVE_GAMES[id].name, target: t[id] || null, min: RTP_MIN, max: RTP_MAX, modes: [{ mode: 'base', name: '主遊戲', rtp: MN_BASE[MN_GAME[id]] }], month: rcm[id] || null })),
    ...RC_IDS.filter((id) => LIVE_GAMES[id]).map((id) => ({ id, name: LIVE_GAMES[id].name, target: t[id] || null, min: RTP_MIN, max: RTP_MAX, modes: [{ mode: 'base', name: '畫面賠率', rtp: rcBaseRtp(RC_GAME[id]) }], month: rcm[id] || null })),
    ...(LIVE_GAMES[CL_ID] ? [{ id: CL_ID, name: LIVE_GAMES[CL_ID].name, target: t[CL_ID] || null, min: RTP_MIN_CLAW, max: RTP_MAX, modes: [{ mode: 'base', name: '主遊戲', rtp: CL_BASE_RTP }], month: rcm[CL_ID] || null }] : [])] });
});
route('POST', '/game-rtp', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以設定 RTP', 403, 'forbidden');
  const b = await readJson(ctx.request), id = String(b.game_id || '');
  const isBj = BJ_IDS.includes(id) || MN_IDS.includes(id) || RC_IDS.includes(id) || id === CL_ID; // 21 點、小遊戲、賽馬賽艇賽車、娃娃機：直接照目標值開，不用統計表
  if ((!RTP_STATS[id] && !isBj) || !LIVE_GAMES[id]) throw new HttpError('找不到這款遊戲', 404);
  const name = LIVE_GAMES[id].name;
  if (b.target === null || b.target === undefined || b.target === '') { // 清掉＝用遊戲原本的數字
    await ctx.db.prepare('DELETE FROM kv WHERE k = ?').bind('rtp:' + id).run();
    RTP_CACHE = null; await opLog(ctx, me, me.id, 'set_game_rtp', { game: name, target: null });
    return json({ ok: true, id, target: null });
  }
  const v = Math.round(Number(b.target) * 10) / 10;
  if (!(v > 0)) throw new HttpError('RTP 請填數字，例如 95');
  if (v > RTP_MAX) throw new HttpError(`為了安全，RTP 最高只能設到 ${RTP_MAX}%`, 400, 'rtp_max');
  const rg = id === CL_ID ? { min: RTP_MIN_CLAW, max: RTP_MAX } : isBj ? { min: RTP_MIN, max: RTP_MAX } : rtpRange(id);
  if (v < rg.min || v > rg.max) throw new HttpError(`${name} 可以設定的範圍是 ${rg.min}%～${rg.max}%`, 400, 'rtp_range');
  await kvSet(ctx.db, 'rtp:' + id, v).run();
  RTP_CACHE = null; await opLog(ctx, me, me.id, 'set_game_rtp', { game: name, target: v });
  return json({ ok: true, id, target: v });
});

route('POST', '/game/launch', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.must_change_pw) throw new HttpError('請先修改密碼', 403, 'must_change_pw');
  if (!canBet(me.level)) throw new HttpError(LEVELS[me.level] + '帳號不能下注', 403);
  const b = await readJson(ctx.request);
  const g = GAMES.find((x) => x.id === b.game_id);
  if (!g || g.hidden) throw new HttpError('找不到這款遊戲', 404); // hidden＝Jay 12/15 先從信用盤大廳拿掉（連線比大小、射龍門）
  if (!LIVE_GAMES[g.id]) throw new HttpError(`${g.name} 還在接錢包，請先玩其他遊戲`, 400, 'not_live');
  if (g.test && !mpOpenFor(ctx.env, await lineInfo(ctx.db, me))) throw new HttpError(`${g.name} 還在測試中`, 400, 'not_live');
  if (gameOff(await gameSwitches(ctx.db), g.id)) throw new HttpError(MAINT_MSG(LIVE_GAMES[g.id].name), 503, 'maintenance');
  if (fixedMin(LIVE_GAMES[g.id])) { // 彩票的票價是固定點數，目前只照台幣訂；一點的價值差太多的線先不開
    const lim = limitsFor(pointValue(await lineInfo(ctx.db, me), await fxRates(ctx.db)), ctx.env);
    if (fixedMin(LIVE_GAMES[g.id]) > lim.maxBet) throw new HttpError(SC_FX_MSG, 400, 'not_live');
  }
  const token = randomHex(24), t = now();
  // 同一款遊戲再開一次：舊視窗的憑證作廢（免費遊戲、續玩進度一款只能有一份）。不同遊戲可以同時開。
  // 上一個視窗有一局已結算但動畫還沒播完（斷線、關視窗）：帶到新憑證，進遊戲先把那一局播完
  const old = await ctx.db.prepare('SELECT round_id, pending_win FROM game_sessions WHERE account_id = ? AND game_id = ? AND round_id IS NOT NULL ORDER BY created_at DESC LIMIT 1').bind(me.id, g.id).first();
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM game_sessions WHERE expires_at < ? OR (account_id = ? AND game_id = ?)').bind(t, me.id, g.id),
    ctx.db.prepare('INSERT INTO game_sessions (token, account_id, game_id, round_id, pending_win, created_at, expires_at, last_at) VALUES (?,?,?,?,?,?,?,?)').bind(token, me.id, g.id, old ? old.round_id : null, old ? old.pending_win : 0, t, t + GAME_TTL, t),
  ]);
  const u = new URL(g.url, ctx.url.origin);
  u.searchParams.set('sessionID', token);
  if (LIVE_GAMES[g.id].mp) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/mp');
  if (LIVE_GAMES[g.id].mp) {}
  else if (LIVE_GAMES[g.id].sc) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/sc');
  else if (LIVE_GAMES[g.id].lt) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/lt');
  else if (LIVE_GAMES[g.id].tb) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/tb');
  else if (LIVE_GAMES[g.id].bj) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/bj');
  else if (LIVE_GAMES[g.id].rc) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/rc');
  else if (LIVE_GAMES[g.id].mn) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/mn');
  else if (LIVE_GAMES[g.id].cl) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/cl');
  else if (LIVE_GAMES[g.id].ds) u.searchParams.set('op_url', ctx.url.origin + '/api/rgs/ds');
  else u.searchParams.set('rgs_url', ctx.url.host + '/api/rgs');
  u.searchParams.set('lang', 'zh-TW'); // NEON CITY 看到 zh-TW 才顯示繁中；財神補庫、夜市大亨本來就是中文
  u.searchParams.set('currency', '點');
  return json({ ok: true, url: u.toString(), token, game_id: g.id, name: LIVE_GAMES[g.id].name });
});

// 遊戲分頁問「我這個視窗還有效嗎」：同款遊戲在別處重開、帳號被凍結、憑證過期都會回 alive:false
route('POST', '/game/alive', async (ctx) => {
  const me = await requireLogin(ctx);
  const b = await readJson(ctx.request);
  const gs = await ctx.db.prepare('SELECT account_id, game_id, expires_at, created_at, last_at FROM game_sessions WHERE token = ?').bind(String(b.token || '')).first();
  const maint = !!gs && gameOff(await gameSwitches(ctx.db), gs.game_id); // 維護中：遊戲分頁會蓋上「維護中」
  return json({ ok: true, alive: !!gs && gs.account_id === me.id && gs.expires_at > now() && !gsIdle(gs, now()), maint, balance: me.balance });
});

const RGS_ALLOW = ['https://dopeslot.net', 'https://www.dopeslot.net'];
function rgsCors(req) {
  const o = req.headers.get('origin') || '';
  const ok = RGS_ALLOW.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  return ok ? { 'access-control-allow-origin': o, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600', vary: 'origin' } : { vary: 'origin' };
}
const rgsJson = (req, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
const rgsErr = (req, code, message, status = 400) => rgsJson(req, { error: code, message }, status);

async function rgsHandle(ctx, url, p, method) {
  const req = ctx.request;
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: rgsCors(req) });
  const db = ctx.env.DB;
  try {
    // 重播：遊戲用重播模式開啟時來拿那一局的事件。event＝那一局的隨機局號（猜不到），不需要登入，也不會動額度
    const rp = p.match(/^\/bet\/replay\/[^/]+\/[^/]+\/[^/]+\/([\w-]+)$/);
    if (method === 'GET' && rp) {
      const row = await db.prepare("SELECT id, result, arch_key, detail FROM bets WHERE round_id = ? AND game_id = 'neon-city'").bind(rp[1]).first();
      let res = null; try { const raw = await betResult(ctx.env, row); res = raw ? JSON.parse(raw) : null; } catch {}
      if (!res || !res.events) return rgsErr(req, 'ERR_VAL', 'replay not found', 404);
      return rgsJson(req, { state: res.events });
    }
    if (method !== 'POST') return rgsErr(req, 'ERR_VAL', 'POST only', 405);
    const b = await readJson(req);
    const gs = await db.prepare('SELECT * FROM game_sessions WHERE token = ?').bind(String(b.sessionID || '')).first();
    if (!gs || gs.expires_at < now()) return rgsErr(req, 'ERR_IS', '此遊戲已在其他視窗開啟，或登入已過期，請從大廳重新進入', 400);
    if (gsIdle(gs, now())) return rgsErr(req, 'ERR_IS', '遊戲太久沒有動作，請從大廳重新進入', 400);
    const acc = await getAccount(db, gs.account_id);
    if (!acc) return rgsErr(req, 'ERR_IS', '此遊戲已在其他視窗開啟，或登入已過期，請從大廳重新進入', 400);
    const eff = await effectiveStatus(db, acc);
    if (eff === 'frozen' || eff === 'disabled') return rgsErr(req, 'ERR_IS', '帳號已停用，請聯絡上線', 400);
    const lg = LIVE_GAMES[gs.game_id];
    if (!lg) return rgsErr(req, 'ERR_VAL', 'game not live', 400);
    if (p !== '/wallet/end-round' && p !== '/bj/act' && p !== '/rc/state' && p !== '/mn/double' && p !== '/mn/take' && p !== '/mn/cash' && p !== '/mn/wait' && p !== '/cl/end' && gameOff(await gameSwitches(db), gs.game_id)) return rgsErr(req, 'ERR_MAINT', MAINT_MSG(lg.name), 400); // 維護中：不能進遊戲、不能下新的一注（用 400，遊戲端才不會自動重送）
    // 股東有綁定國家 IP：不只登入，每次進遊戲、每一注都檢查
    const line = await lineInfo(db, acc);
    try { await checkCountry(db, acc, req, line); } catch (e) { if (e instanceof HttpError) return rgsErr(req, 'ERR_LOC', e.message, 403); throw e; }
    const lim = limitsFor(pointValue(line, await fxRates(db)), ctx.env); // 這條線的押注級距與上限（依股東的幣別、幣值換算）
    const isPlay = p === '/wallet/play' || p === '/ds/play' || p === '/sc/buy' || p === '/lt/play' || p === '/tb/play' || p === '/bj/deal' || p === '/bj/act' || p === '/rc/bet' || p === '/mn/play' || p === '/mn/start' || p === '/mn/double' || p === '/cl/grab' || p === '/cl/buy';
    if (!isPlay && now() - (gs.last_at || gs.created_at) >= 60) await db.prepare('UPDATE game_sessions SET last_at = ? WHERE token = ?').bind(now(), gs.token).run(); // 有動作就延長（下注時在 playGate 一起寫）
    const c = { ...ctx, db, url };
    const bal = (v) => ({ amount: v * RGS_MONEY, currency: '點' });
    if (lg.mp) return mpHandle(c, req, p, b, gs, acc, eff, lg, lim, line);
    if (lg.sc) return scHandle(c, req, p, b, gs, acc, eff, lg, lim);
    if (lg.lt) return ltHandle(c, req, p, b, gs, acc, eff, lg, lim, line);
    if (lg.tb) return tbHandle(c, req, p, b, gs, acc, eff, lg, lim);
    if (lg.bj) return bjHandle(c, req, p, b, gs, acc, eff, lg, lim);
    if (lg.rc) return rcHandle(c, req, p, b, gs, acc, eff, lg, lim);
    if (lg.mn) return mnHandle(c, req, p, b, gs, acc, eff, lg, lim);
    if (lg.cl) return clHandle(c, req, p, b, gs, acc, eff, lg, lim);
    if (lg.ds) return dsHandle(c, req, p, b, gs, acc, eff, lg, lim);
    if (p === '/wallet/authenticate') {
      const out = { balance: bal(Math.round((acc.balance - (gs.round_id ? gs.pending_win || 0 : 0)) * 100) / 100), config: { betLevels: lim.bets.map((v) => Math.round(v * RGS_MONEY)), defaultBetLevel: Math.round(lim.bets[Math.min(5, lim.bets.length - 1)] * RGS_MONEY), jurisdiction: {} } };
      if (gs.round_id) { // 上一局已結算但還沒播完（斷線、關視窗）：把那一局交給遊戲重播，播完遊戲會呼叫 end-round
        const row = await db.prepare('SELECT detail, result FROM bets WHERE round_id = ? AND account_id = ?').bind(gs.round_id, acc.id).first();
        let det = {}, res = null; try { det = JSON.parse(row.detail || '{}'); res = JSON.parse(row.result || 'null'); } catch {}
        if (res && res.events) out.round = { active: true, amount: Math.round((det.bet || 0) * RGS_MONEY), mode: det.mode || 'base', payoutMultiplier: Math.round((det.mult || 0) * 100), state: res.events, betID: gs.round_id };
      }
      return rgsJson(req, out);
    }
    if (p === '/wallet/play') {
      if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
      const B = pickBet(lim, Number(b.amount) / RGS_MONEY);
      if (B === undefined) return rgsErr(req, 'ERR_VAL', '押注不在級距內', 400);
      const mode = String(b.mode || 'base'), x = mode === 'buy6' ? 500 : mode === 'buy5' ? 100 : mode === 'base' ? 1 : 0;
      if (!x) return rgsErr(req, 'ERR_VAL', 'bad mode', 400);
      const stake = Math.round(B * x * 100) / 100;
      if (x > 1 && stake > lim.maxBuy) return rgsErr(req, 'ERR_GLE', buyOver(lim), 400); // 超過購買上限
      if (stake > acc.balance) return rgsErr(req, 'ERR_IPB', 'Insufficient balance', 400);
      if (!(await playGate(c, gs, null))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
      // 伺服器算結果：每局用加密亂數重新設種子。結果超過單局派彩上限就作廢重開（最多 200 次，實際上一兩次就會過）
      const E = NeonEngine, u = new Uint32Array(1), cap = lim.maxPayout;
      let ev, r, payout, redrawn = -1;
      const rt = await rtpGov(db, gs.game_id, mode); // 後台有設定 RTP：照設定值調整（lib/rtp.js）
      const draw1 = () => { crypto.getRandomValues(u); E.seed(u[0]); const e2 = []; return { ev: e2, r: mode === 'base' ? E.roundBase(e2) : E.roundBuy(mode === 'buy6' ? 6 : 5, e2) }; };
      do { const o = govDraw(draw1, (o1) => o1.r.w < x * 100, rt.gov, rnd01); ev = o.ev; r = o.r; payout = Math.round(B * r.w) / 100; redrawn++; } while (payout > cap && redrawn < 200);
      if (payout > cap) { // 保險：真的連開 200 次都超過（上限設得比保底還低才會發生），就把贏分等比例縮到上限
        const wCap = Math.round(cap * 100 / B); scaleWins(ev, wCap / r.w); for (const e of ev) if (e.type === 'final') e.payout = wCap;
        r.w = wCap; payout = Math.round(B * wCap) / 100;
      }
      const roundId = 'neon-' + randomHex(12);
      let after;
      try {
        after = await settleRound(c, acc, { provider: 'dopeslot', game_id: gs.game_id, game_name: lg.name, cat: lg.cat, stake, payout, round_id: roundId, detail: { mode, bet: B, mult: r.w / 100, ...(redrawn ? { redrawn } : {}), ...(rt.pct ? { rtp: rt.pct } : {}) }, result: { engine: ENGINE_VER.neon, seed: u[0], events: ev } });
      } catch (e) {
        if (e instanceof HttpError && e.code === 'insufficient') return rgsErr(req, 'ERR_IPB', 'Insufficient balance', 400);
        if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400);
        if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', 'Insufficient balance', 400);
        throw e;
      }
      await db.prepare('UPDATE game_sessions SET round_id = ?, pending_win = ? WHERE token = ?').bind(roundId, payout, gs.token).run();
      // 派彩已入帳，但先回「扣完押注」的餘額，等遊戲演完呼叫 end-round 再顯示含派彩的餘額
      return rgsJson(req, { balance: bal(Math.round((after - payout) * 100) / 100), round: { active: true, amount: Number(b.amount), mode, payoutMultiplier: r.w, state: ev, betID: roundId } });
    }
    if (p === '/wallet/end-round') {
      await db.prepare('UPDATE game_sessions SET round_id = NULL, pending_win = 0 WHERE token = ?').bind(gs.token).run();
      return rgsJson(req, { balance: bal(acc.balance) });
    }
    if (p === '/wallet/balance') return rgsJson(req, { balance: bal(acc.balance - (gs.pending_win || 0)) });
    if (p === '/bet/event') return rgsJson(req, { event: b.event || '' });
    return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
  } catch (e) {
    console.error(e);
    return rgsErr(req, 'ERR_GEN', 'server error', 500);
  }
}

// 下注閘門：同一個遊戲視窗兩注之間至少隔 betGapMs，同時送來的兩個請求只會過一個。順便記下這一轉的重送號碼
async function playGate(c, gs, rid) {
  const ms = Date.now(), r = await c.db.prepare('UPDATE game_sessions SET last_play_ms = ?, last_at = ?, last_rid = ?, last_resp = NULL WHERE token = ? AND (last_play_ms IS NULL OR last_play_ms <= ?)').bind(ms, Math.floor(ms / 1000), rid, gs.token, ms - betGapMs(c.env)).run();
  return !!(r.meta && r.meta.changes);
}

// 開獎型彩票沒有水庫時實測的 RTP（node scripts/rtp-lt.mjs，2026-12-11）：本月修正往這個數字拉
const LT_BASE_RTP = { bingo: 0.73, superlotto: 0.69, vnlottery: 0.62 };
// ---- 開獎型彩票（賓果、超多彩、越南建設彩）：/lt/auth、/lt/play ----
// 玩家送出投注單，伺服器當下開獎、扣款、派彩（一次購買＝一張注單，多期也在同一張裡）。
// 水庫：獎金只從下注累積的池子付（game_pool 表）。三種做法都寫好了，用環境變數 POOL_SCOPE 切換：
//   'none'＝不做水庫，照機率開（預設；跟老虎機一樣只受單局派彩上限）；'sh'＝每個股東一個水庫（從 0 開始）；'all'＝全站共用一個。
// 實測（scripts/rtp-lt.mjs）：水庫從 0 開始時，新的線前期很難中（RTP 先只有 4 成多，累積很多下注才回到 6～7 成），所以等 Jay 決定前先不開。
const poolScopeOf = (env) => (['sh', 'all', 'none'].includes(env && env.POOL_SCOPE) ? env.POOL_SCOPE : 'none');
const poolScopeId = (env, line) => (poolScopeOf(env) === 'all' ? 0 : line ? line.shareholder_id : 0);
const poolRead = (c, scope, gameId) => c.db.prepare('SELECT state FROM game_pool WHERE scope_id = ? AND game_id = ?').bind(scope, gameId).first();
// 把水庫寫回去：只有水庫還是剛剛讀到的那份才寫得進去（row＝剛剛讀到的那一列，沒有就是 null）
async function poolSave(c, scope, gameId, row, pool) {
  const st = JSON.stringify(pool);
  const w = row == null
    ? await c.db.prepare('INSERT OR IGNORE INTO game_pool (scope_id, game_id, state, updated_at) VALUES (?, ?, ?, ?)').bind(scope, gameId, st, now()).run()
    : await c.db.prepare('UPDATE game_pool SET state = ?, updated_at = ? WHERE scope_id = ? AND game_id = ? AND state = ?').bind(st, now(), scope, gameId, row.state).run();
  return !!w.meta.changes;
}
// 這一筆沒成立：把剛剛對水庫的增減加回去（別人可能同時動過，所以用差額、重讀再試）
async function poolUndo(c, scope, gameId, before, after) {
  for (let i = 0; i < 5; i++) {
    const row = await poolRead(c, scope, gameId); if (!row) return;
    let cur; try { cur = JSON.parse(row.state); } catch (e) { return; }
    for (const k of Object.keys(after)) if (typeof after[k] === 'number' && k !== 'v') cur[k] = Math.round(((cur[k] || 0) - (after[k] - (before[k] || 0))) * 100) / 100;
    if (await poolSave(c, scope, gameId, row, cur)) return;
  }
}
async function ltHandle(c, req, p, b, gs, acc, eff, lg, lim, line) {
  const G = LT[lg.lt];
  if (G.minStake > lim.maxBet) return rgsErr(req, 'ERR_GLE', SC_FX_MSG, 400);
  if (p === '/lt/auth') return rgsJson(req, { ok: true, balance: acc.balance, user: acc.username, currency: '點', ...G.config(lim) });
  if (p === '/lt/play') {
    if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
    let ps;
    try { ps = G.parse(b.slip, lim); } catch (e) { if (e && e.lt) return rgsErr(req, 'ERR_VAL', e.message, 400); throw e; }
    if (ps.cost > lim.maxBuy) return rgsErr(req, 'ERR_GLE', `一次最多買 ${fmtPts(lim.maxBuy)} 點`, 400);
    const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
    if (rid && gs.last_rid === rid) {
      if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
      return rgsErr(req, 'ERR_BUSY', '這一筆還在處理中', 409);
    }
    if (ps.cost > acc.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
    const clearRid = () => (rid ? c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run() : null);
    // 開獎：超過單局派彩上限的結果不會出現（重開）。有水庫時先把新的水位寫回去；同時有別人也在動同一個水庫就重讀、重開
    const usePool = poolScopeOf(c.env) !== 'none', scope = poolScopeId(c.env, line), rng = cryptoRng(), cap = lim.maxPayout;
    const gov = usePool ? null : monthGov(await monthDelta(c.db, gs.game_id, LT_BASE_RTP[lg.lt] || 0.7)); // 本月修正（有水庫時水庫自己管）
    let r, redrawn = 0, pool0 = null, pool1 = null, saved = !usePool;
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = usePool ? await poolRead(c, scope, gs.game_id) : null;
      try { pool0 = row ? JSON.parse(row.state) : G.pool0(); } catch (e) { pool0 = G.pool0(); }
      let i = 0;
      do { r = govDraw(() => { pool1 = JSON.parse(JSON.stringify(pool0)); return G.play(ps.slip, pool1, rng, usePool); }, (o) => o.win < ps.cost, gov, rnd01); if (i) redrawn++; } while (r.win > cap && ++i < 200);
      if (r.win > cap) { await clearRid(); return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400); } // 保險：理論上走不到
      if (!usePool || (await poolSave(c, scope, gs.game_id, row, pool1))) { saved = true; break; }
    }
    if (!saved) { await clearRid(); return rgsErr(req, 'ERR_BUSY', '這一筆還在處理中', 409); }
    const roundId = 'lt' + lg.lt + '-' + randomHex(12);
    let after;
    try {
      after = await settleRound(c, acc, { provider: 'dopeslot', game_id: gs.game_id, game_name: lg.name, cat: lg.cat, stake: ps.cost, payout: r.win, round_id: roundId, detail: { lt: lg.lt, n: G.count(ps.slip), mult: Math.round(r.win / ps.cost * 100) / 100, ...(redrawn ? { redrawn } : {}) }, result: { engine: ENGINE_VER[lg.lt], lt: lg.lt, ...r.result } });
    } catch (e) {
      await clearRid();
      if (usePool) await poolUndo(c, scope, gs.game_id, pool0, pool1);
      if (e instanceof HttpError && e.code === 'insufficient') return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400);
      if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      throw e;
    }
    const out = { ok: true, result: r.result, cost: ps.cost, win: r.win, balance: after, id: roundId };
    if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run();
    return rgsJson(req, out);
  }
  return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
}

// ---- 賭場桌遊（百家樂、免佣百家樂、龍虎、輪盤、魚蝦蟹）：/tb/auth、/tb/play ----
// 每個玩家自己一桌：停止下注時遊戲把這一局押的每一門一次送上來，伺服器當下開牌、扣款、派彩（一局＝一張注單）。
// 籌碼與上限照這條線換算：台幣線籌碼 10/50/100/500/1000，每一門最多 1,000（輪盤內圍 500），一局合計最多 10,000。
// 百家樂不能同一局莊、閒都押，龍虎不能龍、虎都押（對押洗退水）。賠率固定，不走「遊戲 RTP」設定。
const TB_CHIPS = [10, 50, 100, 500, 1000];
function tbCfg(lim) {
  const one = Math.abs(lim.v - 1) < 1e-9;
  let chips = one ? TB_CHIPS.filter((x) => x <= lim.maxBet) : [...new Set(TB_CHIPS.map((x) => niceNear(x / lim.v)).filter((x) => x >= 0.1 && x <= lim.maxBet))].sort((a, b) => a - b);
  if (!chips.length) chips = [lim.bets[0]];
  const maxIn = one ? Math.min(500, lim.maxBet) : Math.max(chips[0], Math.min(lim.maxBet, niceNear(500 / lim.v)));
  return { chips, min: chips[0], maxBox: lim.maxBet, maxIn, maxRound: lim.maxBuy };
}
async function tbHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const g = TB[lg.tb], cfg = tbCfg(lim);
  if (p === '/tb/auth') return rgsJson(req, { ok: true, balance: acc.balance, user: acc.username, currency: '點', tier: g.tier, chips: cfg.chips, min: cfg.min, max_box: cfg.maxBox, max_in: cfg.maxIn, max_round: cfg.maxRound, both: g.both });
  if (p === '/tb/play') {
    if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
    let ps;
    try { ps = tbParse(lg.tb, b.bets, cfg); } catch (e) { if (e && e.tb) return rgsErr(req, 'ERR_VAL', e.message, 400); throw e; }
    const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
    if (rid && gs.last_rid === rid) {
      if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
      return rgsErr(req, 'ERR_BUSY', '這一局還在處理中', 409);
    }
    if (ps.stake > acc.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
    const clearRid = () => (rid ? c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run() : null);
    const rng = cryptoRng(), cap = lim.maxPayout, gov = monthGov(await monthDelta(c.db, gs.game_id, g.tier / 100)); // 本月修正：目標＝這一檔賠率的 RTP
    let r, redrawn = 0, i = 0;
    do { r = govDraw(() => tbPlay(lg.tb, ps.bets, rng), (o) => o.win < ps.stake, gov, rnd01); if (i) redrawn++; } while (r.win > cap && ++i < 200); // 照現在的上限走不到（一局最多押 10,000、最高 1 賠 35）
    if (r.win > cap) { await clearRid(); return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400); }
    const roundId = 'tb' + lg.tb + '-' + randomHex(12);
    let after;
    try {
      after = await settleRound(c, acc, { provider: 'dopeslot', game_id: gs.game_id, game_name: lg.name, cat: lg.cat, stake: ps.stake, payout: r.win, round_id: roundId, detail: { tb: lg.tb, n: Object.keys(ps.bets).length, mult: Math.round(r.win / ps.stake * 100) / 100, ...(redrawn ? { redrawn } : {}) }, result: { engine: ENGINE_VER.tb, tb: lg.tb, tier: g.tier, bets: ps.bets, o: r.o, pays: r.pays } });
    } catch (e) {
      await clearRid();
      if (e instanceof HttpError && e.code === 'insufficient') return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400);
      if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      throw e;
    }
    const out = { ok: true, o: r.o, pays: r.pays, stake: ps.stake, win: r.win, balance: after, id: roundId };
    if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run();
    return rgsJson(req, out);
  }
  return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
}

// ---- 21 點（Blackjack 21點、Free Bet 21點、西班牙 21點）：/bj/auth、/bj/deal、/bj/act ----
// 伺服器發牌並記住這一局打到哪裡（game_state，bet＝0 那一列）。注金先扣住：發牌時扣主注＋邊注，加倍／分牌／保險再各扣一次；
// 這一局結束才派彩、寫注單（一局一張）。打到一半離開，回來接著打；超過 BJ_IDLE 秒沒動作，伺服器代為停牌結算。
// 每一步都是「進度還是我剛剛讀到的那份」才寫得進去，跟扣款／派彩放在同一筆交易，同時送兩次只會成立一次。
// 水位：環境變數 BJ_RTP（例 94）；不設＝完全照牌靴順序發（約 99.7／98.6／98.3%）。
const BJ_IDS = Object.keys(BJ_VARIANT);
const bjIdle = (env) => { const v = Number(env && env.BJ_IDLE_SEC); return v >= 0 && env.BJ_IDLE_SEC !== undefined && env.BJ_IDLE_SEC !== '' ? v : 300; };
// 水位（返還率）：跟官網試玩同一檔 94%；大股東在後台「遊戲 RTP」可以逐款改（75～98%）。環境變數 BJ_RTP 可以換掉預設（0＝完全照牌靴順序發，測試用）
const BJ_BASE_RTP = 94;
async function bjPct(c, gid) {
  const t = (await rtpTargets(c.db))[gid];
  if (t) return { pct: t, set: true };
  const e = c.env && c.env.BJ_RTP, v = Number(e);
  return { pct: e !== undefined && e !== '' ? (v >= 75 && v < 99 ? v : 0) : BJ_BASE_RTP, set: false };
}
function bjCfg(lim) {
  const t = tbCfg(lim), one = Math.abs(lim.v - 1) < 1e-9;
  return { chips: t.chips, min: t.min, max: lim.maxBet, sideMax: one ? Math.min(200, lim.maxBet) : Math.max(t.min, Math.min(lim.maxBet, niceNear(200 / lim.v))) };
}
const bjRow = (db, accId, gid) => db.prepare('SELECT state FROM game_state WHERE account_id = ? AND game_id = ? AND bet = 0').bind(accId, gid).first();
const bjParse = (row) => { try { return row ? JSON.parse(row.state) : null; } catch (e) { return null; } };
// 把進度換成新的（舊的要還是 row 那份）。換不成就讓整筆交易失敗（UNIQUE constraint）
function bjSaveStmts(db, accId, gid, row, newStr) {
  const t = now();
  return [
    row == null
      ? db.prepare('INSERT INTO game_state (account_id, game_id, bet, state, updated_at) VALUES (?, ?, 0, ?, ?)').bind(accId, gid, newStr, t)
      : db.prepare('UPDATE game_state SET state = ?, updated_at = ? WHERE account_id = ? AND game_id = ? AND bet = 0 AND state = ?').bind(newStr, t, accId, gid, row.state),
    db.prepare('INSERT INTO game_state (account_id, game_id, bet, state, updated_at) SELECT ?, ?, 0, ?, ? WHERE NOT EXISTS (SELECT 1 FROM game_state WHERE account_id = ? AND game_id = ? AND bet = 0 AND state = ?)').bind(accId, gid, newStr, t, accId, gid, newStr),
  ];
}
const bjBusy = (e) => String(e && e.message).includes('UNIQUE constraint failed');
// 把走到這一步的進度存起來：還沒結束＝只扣這一步要加的注金；結束＝派彩＋寫注單。回新的額度
async function bjCommit(c, acc, gid, lg, row, st, cost) {
  if (st.phase !== 'done') {
    const stmts = [];
    if (cost > 0) stmts.push(
      c.db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(cost, acc.id),
      c.db.prepare("INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'bet', ?, (SELECT balance FROM accounts WHERE id = ?), ?, ?, ?)").bind(acc.id, -cost, acc.id, acc.id, lg.name + ' 下注', now()),
    );
    stmts.push(...bjSaveStmts(c.db, acc.id, gid, row, JSON.stringify(st)));
    await c.db.batch(stmts);
    return (await c.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first()).balance;
  }
  const idle = JSON.stringify({ open: 0, id: st.id, n: st.n, t: now() });
  return settleRound(c, acc, { provider: 'dopeslot', game_id: gid, game_name: lg.name, cat: lg.cat, stake: st.stake, payout: st.win, round_id: st.id, held: true, holdNow: cost,
    detail: { bj: st.v, n: st.hands.length, mult: Math.round(st.win / st.stake * 100) / 100, ...(st.auto ? { auto: 1 } : {}), ...(st.rtp ? { rtp: st.rtp } : {}) },
    result: { engine: ENGINE_VER.bj, bj: st.v, ...bjResult(st) }, post: bjSaveStmts(c.db, acc.id, gid, row, idle) });
}
// 太久沒回來的局：剩下的手停牌、結算
async function bjAutoSettle(c, acc, gid, lg, row, st) {
  bjAuto(st, cryptoRng(), now());
  try { await bjCommit(c, acc, gid, lg, row, st, 0); return st; } catch (e) { if (bjBusy(e)) return null; throw e; }
}
let BJ_CHECK = 0;
function maybeSweepBj(ctx) {
  const env = ctx.env;
  if (!env || !env.DB || !ctx.waitUntil) return;
  const ms = Date.now();
  if (ms - BJ_CHECK < 30000) return;
  BJ_CHECK = ms;
  ctx.waitUntil((async () => {
    try {
      const t = now();
      const r = await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('bj_next', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(kv.v AS INTEGER) <= ?").bind(String(t + 60), t).run();
      if (!(r.meta && r.meta.changes)) return;
      await bjSweep(env, t - bjIdle(env));
      await rcSweep(env);
      await mnSweep(env, t - bjIdle(env));
      await clSweep(env, Date.now() - 20000);
      await mpSweep(env);
    } catch (e) { console.error('bj sweep', e); }
  })());
}
async function bjSweep(env, before) {
  const rows = (await env.DB.prepare(`SELECT account_id, game_id, state FROM game_state WHERE bet = 0 AND game_id IN (${BJ_IDS.map(() => '?').join(',')}) AND updated_at < ? AND state LIKE '{"open":1%' LIMIT 20`).bind(...BJ_IDS, before).all()).results;
  let n = 0;
  for (const row of rows) {
    const st = bjParse(row), acc = await getAccount(env.DB, row.account_id), lg = LIVE_GAMES[row.game_id];
    if (!st || !st.open || !acc || !lg) continue;
    try { if (await bjAutoSettle({ env, db: env.DB, request: null }, acc, row.game_id, lg, row, st)) n++; } catch (e) { console.error('bj sweep one', e); }
  }
  return n;
}
// 大股東手動跑一次（測試、或想馬上把放著的局結掉）：POST /api/bj/sweep {idle: 幾秒沒動作就結算}
route('POST', '/bj/sweep', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以執行', 403, 'forbidden');
  const b = await readJson(ctx.request), idle = Number.isFinite(Number(b.idle)) && Number(b.idle) >= 0 ? Number(b.idle) : bjIdle(ctx.env);
  return json({ ok: true, settled: await bjSweep(ctx.env, now() - idle + (idle === 0 ? 1 : 0)) });
});
async function bjHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const v = lg.bj, gid = gs.game_id, cfg = bjCfg(lim);
  const view = (st, balance, extra = {}) => ({ ok: true, balance, round: st ? bjPublic(st) : null, ...extra });
  if (p === '/bj/auth') {
    const row = await bjRow(c.db, acc.id, gid); let st = bjParse(row), settled = null, balance = acc.balance;
    if (st && st.open && now() - st.u > bjIdle(c.env)) { // 上一局放太久：先代為停牌結算
      const done = await bjAutoSettle(c, acc, gid, lg, row, st);
      if (done) settled = { id: done.id, stake: done.stake, win: done.win };
      st = null; balance = (await c.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first()).balance;
    }
    return rgsJson(req, { ok: true, balance, user: acc.username, currency: '點', ...bjRules(v), chips: cfg.chips, min: cfg.min, max: cfg.max, side_max: cfg.sideMax, idle: bjIdle(c.env), round: st && st.open ? bjPublic(st) : null, settled });
  }
  if (p !== '/bj/deal' && p !== '/bj/act') return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
  const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
  if (rid && gs.last_rid === rid) {
    if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
    return rgsErr(req, 'ERR_BUSY', '這一步還在處理中', 409);
  }
  const row = await bjRow(c.db, acc.id, gid), st0 = bjParse(row), rng = cryptoRng();
  let st, cost;
  try {
    if (p === '/bj/deal') {
      if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
      if (st0 && st0.open) return rgsErr(req, 'ERR_VAL', '上一局還沒打完', 400);
      const amt = (x, max, name) => { if (x == null || x === 0) return 0; if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(Math.round(x * 100) - x * 100) > 1e-6) throw bjBad('下注金額不正確'); if (x < cfg.min) throw bjBad(`${name}最少押 ${cfg.min} 點`); if (x > max) throw bjBad(`${name}最多押 ${max} 點`); return Math.round(x * 100) / 100; };
      const bet = { main: amt(b.main, cfg.max, '主注'), pp: amt(b.pp, cfg.sideMax, '邊注'), t3: amt(b.t3, cfg.sideMax, '邊注') };
      if (!bet.main) throw bjBad('還沒有下注');
      cost = Math.round((bet.main + bet.pp + bet.t3) * 100) / 100;
      if (cost > acc.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      const wl = await bjPct(c, gid);
      st = bjDeal(v, bjK(v, wl.pct ? await monthPct(c.db, gid, wl.pct) : 0), bet, rng, 'bj' + v + '-' + randomHex(12), now()); if (wl.set) st.rtp = wl.pct;
    } else {
      if (!st0 || !st0.open) return rgsErr(req, 'ERR_VAL', '沒有進行中的牌局', 400);
      st = st0; cost = bjAct(st, String(b.m || ''), !!b.yes, rng, now());
      if (cost > acc.balance) return rgsErr(req, 'ERR_IPB', b.m === 'I' ? '額度不足，不能買保險' : b.m === 'P' ? '額度不足，不能分牌' : '額度不足，不能加倍', 400);
    }
  } catch (e) { if (e && e.bj) return rgsErr(req, 'ERR_VAL', e.message, 400); throw e; }
  if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
  const clearRid = () => (rid ? c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run() : null);
  let after;
  try { after = await bjCommit(c, acc, gid, lg, row, st, cost); } catch (e) {
    await clearRid();
    if (bjBusy(e)) return rgsErr(req, 'ERR_BUSY', '這一步還在處理中', 409);
    if ((e instanceof HttpError && e.code === 'insufficient') || String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400);
    throw e;
  }
  const out = view(st, after);
  if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run();
  return rgsJson(req, out);
}

// ---- 賽馬、賽艇、賽車：/rc/auth、/rc/bet、/rc/state ----
// 每 5 分鐘一場、所有人同一場。下注時就扣注金、把這一注記在 game_state（bet＝0 那一列 {"open":1,"q":[...]}）；
// 停止下注後才把那一場的種子給遊戲畫面（之前沒有人算得出結果）；比賽跑完（玩家回來、或有流量時順便掃）才派彩，一個人一場一張注單。
const RC_IDS = Object.keys(RC_GAME), RC_CLOSE_MS = 1500, RC_SETTLE_EARLY_MS = 0;
let RC_SECRET = null;
async function rcSecret(db) {
  if (RC_SECRET) return RC_SECRET;
  let r = await db.prepare("SELECT v FROM kv WHERE k = 'rc_secret'").first();
  if (!r) { await db.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('rc_secret', ?)").bind(randomHex(32)).run(); r = await db.prepare("SELECT v FROM kv WHERE k = 'rc_secret'").first(); }
  return (RC_SECRET = r.v);
}
// 現在幾點（毫秒）。測試環境（RC_TEST=1）可以把賽事的時鐘往後撥，正式環境一律用真的時間
async function rcNow(env, db) {
  if (!env || env.RC_TEST !== '1') return Date.now();
  const r = await db.prepare("SELECT v FROM kv WHERE k = 'rc_shift'").first();
  return Date.now() + (r ? Number(r.v) || 0 : 0);
}
route('POST', '/rc/clock', async (ctx) => {
  if (!ctx.env || ctx.env.RC_TEST !== '1') throw new HttpError('not found', 404);
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以執行', 403, 'forbidden');
  const b = await readJson(ctx.request);
  await kvSet(ctx.db, 'rc_shift', Math.round(Number(b.shift_ms) || 0)).run();
  return json({ ok: true, now: await rcNow(ctx.env, ctx.db) });
});
// ---- 每一場開哪個結果（Jay 2026-12-16）：停止下注後，照這場所有人的下注算出每組候選賽果要派多少，再參考本月實際 RTP 對比目標挑一組（lib/rc-engines.js rcChoose）----
// 挑好的記在 rc_draw（一場一列，第一個寫進去的算數；同時有兩個請求在挑，大家都改用寫進去的那一組）。金額都換成台幣算（票上的 v＝這條線 1 點多少台幣）。
// 單場平台淨賠上限：環境變數 RC_RACE_CAP（沒設＝RC_CTL.cap 50 萬台幣）。上線這個功能之前就停止下注的場次照舊（第 0 組）。
const RC_CAP = (env) => (Number(env && env.RC_RACE_CAP) > 0 ? Number(env.RC_RACE_CAP) : RC_CTL.cap);
const RC_TZ = 8 * 3600e3, RC_DAY = 864e5;
let RC_FROM = null;
async function rcFrom(db, ms) {
  if (RC_FROM) return RC_FROM;
  await db.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('rc_ctl_from', ?)").bind(String(ms)).run();
  return (RC_FROM = Number((await db.prepare("SELECT v FROM kv WHERE k = 'rc_ctl_from'").first()).v));
}
// 本月（台北時間 1 號起）這款遊戲的下注、派彩、有人下注的場數。1～7 號再加上上個月最後 7 天，比重每天遞減（1 號 7/7、7 號 1/7、8 號起不加）
async function rcMonth(db, gid, at) {
  const d = new Date(at + RC_TZ), m0 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - RC_TZ, day = d.getUTCDate();
  const q = (a, b) => db.prepare('SELECT COALESCE(SUM(stake), 0) AS s, COALESCE(SUM(payout), 0) AS p, COALESCE(SUM(nat), 0) AS t, COUNT(*) AS n FROM rc_draw WHERE game = ? AND at >= ? AND at < ? AND stake > 0').bind(gid, a, b).first();
  const cur = await q(m0, at), w = day <= 7 ? (8 - day) / 7 : 0;
  if (!w) return { s: cur.s, p: cur.p, t: cur.t, n: cur.n };
  const prev = await q(m0 - 7 * RC_DAY, m0);
  return { s: cur.s + w * prev.s, p: cur.p + w * prev.p, t: cur.t + w * prev.t, n: cur.n + w * prev.n };
}
// 讓第 hFrom～hTo 小時裡已經停止下注的場次都決定好結果（照順序：賽馬的準決賽、決賽名單看前面幾場的名次）
async function rcReady(c, k, gid, ms, hFrom, hTo) {
  const need = [];
  for (let h = hFrom; h <= hTo; h++) for (let i = 0; i < 12; i++) if (ms >= rcCloseMs(k, h, i) && !rcKnown(k, h, i)) need.push([h, i]);
  if (!need.length) return;
  const rows = (await c.db.prepare('SELECT h, i, seed FROM rc_draw WHERE game = ? AND h BETWEEN ? AND ?').bind(gid, hFrom, hTo).all()).results || [];
  for (const r of rows) rcSetSeed(k, r.h, r.i, r.seed);
  const left = need.filter(([h, i]) => !rcKnown(k, h, i));
  if (!left.length) return;
  const secret = await rcSecret(c.db), from = await rcFrom(c.db, ms);
  let open = null, quiet = [];
  const flush = async () => { if (quiet.length) { await c.db.batch(quiet); quiet = []; } };
  for (const [h, i] of left) {
    const at = rcCloseMs(k, h, i), seed0 = await rcCandSeed(k, secret, h, i, 0);
    if (at < from) { rcSetSeed(k, h, i, seed0); continue; } // 這個功能上線前的場次：照舊
    if (!open) {
      open = [];
      const st = (await c.db.prepare("SELECT state FROM game_state WHERE bet = 0 AND game_id = ? AND state LIKE '{\"open\":1%'").bind(gid).all()).results || [];
      for (const r of st) for (const x of rcQ(bjParse(r))) open.push(x);
    }
    const tickets = open.filter((x) => x.h === h && x.i === i).map((x) => ({ ty: x.ty, sel: x.sel, st: x.st, od: x.od, v: x.v || 1 }));
    if (!tickets.length) { // 沒人下注：照自然開第 0 組
      quiet.push(c.db.prepare("INSERT OR IGNORE INTO rc_draw (game, h, i, cand, seed, stake, payout, at, n, why, created_at) VALUES (?, ?, ?, 0, ?, 0, 0, ?, 0, 'nobet', ?)").bind(gid, h, i, seed0, at, now()));
      rcSetSeed(k, h, i, seed0);
      if (quiet.length >= 40) await flush();
      continue;
    }
    await flush();
    const stake = tickets.reduce((a, t) => a + t.st * t.v, 0), n = rcCandCount(rnd01);
    const { seeds, pays } = await rcPayouts(k, secret, h, i, tickets, n);
    const M = await rcMonth(c.db, gid, at), target = ((await rtpTargets(c.db))[gid] || rcBaseRtp(k)) / 100;
    const ch = rcChoose(pays, stake, { target, mStake: M.s, mPay: M.p, mNat: M.t, mRaces: M.n, rnd: rnd01, rhythm: rcRhythm(await rcCandSeed(k, secret, h, -1, 'rhythm')), ctl: { cap: RC_CAP(c.env) } });
    await c.db.prepare('INSERT OR IGNORE INTO rc_draw (game, h, i, cand, seed, stake, payout, nat, at, n, why, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(gid, h, i, ch.c, seeds[ch.c], Math.round(stake * 100) / 100, Math.round(pays[ch.c] * 100) / 100, Math.round(pays.reduce((a, b) => a + b, 0) / pays.length * 100) / 100, at, n, ch.why, now()).run();
    const got = await c.db.prepare('SELECT seed FROM rc_draw WHERE game = ? AND h = ? AND i = ?').bind(gid, h, i).first();
    rcSetSeed(k, h, i, got.seed);
  }
  await flush();
}
function rcCfg(lim, k) {
  const one = Math.abs(lim.v - 1) < 1e-9, max = Math.floor(lim.maxBet), min = one ? 10 : Math.max(1, Math.ceil(tbCfg(lim).min));
  const chips = one ? (k === 'car' ? [10, 50, 100, 500] : [50, 100, 500, 1000]) : [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].filter((x) => x >= min && x <= max).slice(-4);
  return { min, max, chips, maxRound: Math.max(max, Math.floor(lim.maxBuy)), maxPay: one ? Math.min(30000, lim.maxPayout) : Math.max(max, Math.min(lim.maxPayout, niceNear(30000 / lim.v))), raceCap: lim.maxPayout };
}
const rcQ = (st) => (st && Array.isArray(st.q) ? st.q : []);
// 把這個帳號已經跑完的場次派彩（一場一張注單）。回這次結掉的場次
async function rcSettleMine(c, acc, gid, lg, k, secret, ms) {
  const out = [];
  for (let guard = 0; guard < 8; guard++) {
    const row = await bjRow(c.db, acc.id, gid), q = rcQ(bjParse(row));
    const fin = q.find((x) => ms >= rcEndMs(k, x.h, x.i) - RC_SETTLE_EARLY_MS);
    if (!fin) break;
    const { h, i } = fin, mine = q.filter((x) => x.h === h && x.i === i), rest = q.filter((x) => !(x.h === h && x.i === i));
    await rcReady(c, k, gid, ms, h, h);
    const race = rcPlan(k, h).races[i], r2 = (x) => Math.round(x * 100) / 100;
    const tickets = mine.map((x) => ({ id: x.id, ty: x.ty, sel: x.sel, lab: x.lab, st: x.st, od: x.od, t: x.t, w: rcWins(k, race, x.ty, x.sel) ? r2(x.st * x.od) : 0 }));
    const stake = r2(tickets.reduce((a, x) => a + x.st, 0)), payout = r2(tickets.reduce((a, x) => a + x.w, 0));
    const ns = JSON.stringify(rest.length ? { open: 1, q: rest } : { open: 0, q: [] });
    try {
      await settleRound(c, acc, { provider: 'dopeslot', game_id: gid, game_name: lg.name, cat: lg.cat, stake, payout, round_id: `rc${k}-${h}-${i}-${acc.id}`, held: true, holdNow: 0,
        detail: { rc: k, n: tickets.length, mult: r2(payout / stake) }, result: { engine: ENGINE_VER.rc, rc: k, h, i, at: rcStartMs(k, h, i), ...rcInfo(k, race), tickets }, post: bjSaveStmts(c.db, acc.id, gid, row, ns) });
      out.push({ h, i, stake, payout, tickets: tickets.map((x) => ({ id: x.id, w: x.w })) });
    } catch (e) { if (bjBusy(e)) continue; throw e; } // 同時有別的請求動到：重讀一次
  }
  return out;
}
// 下了注就離開的人：有流量時順便把跑完的場次派彩
async function rcSweep(env) {
  const ms = await rcNow(env, env.DB), secret = await rcSecret(env.DB), t0 = Date.now();
  let n = 0;
  for (let pass = 0; pass < 6 && Date.now() - t0 < 12000; pass++) { // 一次最多處理 180 個帳號；先處理最久沒動的（最可能已經跑完）
    const rows = (await env.DB.prepare(`SELECT account_id, game_id FROM game_state WHERE bet = 0 AND game_id IN (${RC_IDS.map(() => '?').join(',')}) AND state LIKE '{"open":1%' ORDER BY updated_at LIMIT 30`).bind(...RC_IDS).all()).results;
    let got = 0;
    for (const row of rows) {
      const acc = await getAccount(env.DB, row.account_id), lg = LIVE_GAMES[row.game_id];
      if (!acc || !lg) continue;
      try { got += (await rcSettleMine({ env, db: env.DB, request: null }, acc, row.game_id, lg, lg.rc, secret, ms)).length; } catch (e) { console.error('rc sweep one', e); }
    }
    n += got;
    if (!got || rows.length < 30) break;
  }
  return n;
}
route('POST', '/rc/sweep', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以執行', 403, 'forbidden');
  return json({ ok: true, settled: await rcSweep(ctx.env) });
});
async function rcHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const k = lg.rc, gid = gs.game_id, cfg = rcCfg(lim, k), T = rcTimes(k), secret = await rcSecret(c.db), ms = await rcNow(c.env, c.db);
  const pub = (x) => ({ id: x.id, h: x.h, i: x.i, type: x.ty, sel: x.sel, stake: x.st, odds: x.od, t: x.t });
  if (p === '/rc/auth' || p === '/rc/state') {
    const settled = await rcSettleMine(c, acc, gid, lg, k, secret, ms), hrs = p === '/rc/auth' ? 7 : 1, h1 = Math.floor(ms / 3600e3);
    await rcReady(c, k, gid, ms, h1 - hrs, h1);
    const q = rcQ(bjParse(await bjRow(c.db, acc.id, gid))), balance = settled.length ? (await c.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first()).balance : acc.balance;
    const out = { ok: true, now: ms, balance, tickets: q.map(pub), settled, seeds: rcRevealed(k, ms, hrs) };
    if (p === '/rc/auth') Object.assign(out, { user: acc.username, currency: '點', game: k, min: cfg.min, max: cfg.max, chips: cfg.chips, max_round: cfg.maxRound, max_pay: cfg.maxPay, slot_sec: T.slot, bet_sec: T.bet, run_sec: T.run, close_ms: RC_CLOSE_MS });
    return rgsJson(req, out);
  }
  if (p !== '/rc/bet') return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
  const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
  if (rid && gs.last_rid === rid) {
    if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
    return rgsErr(req, 'ERR_BUSY', '這一注還在處理中', 409);
  }
  if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
  const loc = rcLocate(k, ms), h = b.h, i = b.i;
  if (!Number.isInteger(h) || !Number.isInteger(i) || h !== loc.hourKey || i !== loc.idx || loc.phase !== 'bet' || loc.t * 1000 > T.bet * 1000 - RC_CLOSE_MS) return rgsErr(req, 'ERR_VAL', '這一場已經停止下注', 400);
  // 一次可以送很多注（賽車一次選很多格）：全部合規定才一起成立，有一注不行就整批不收
  const list = Array.isArray(b.bets) ? b.bets : [{ type: b.type, sel: b.sel, stake: b.stake, odds: b.odds }];
  if (!list.length || list.length > 60) return rgsErr(req, 'ERR_VAL', '一次最多下 60 注', 400);
  await rcReady(c, k, gid, ms, h, h); // 賽馬的準決賽、決賽名單要看前面幾場的名次
  const race = rcPlan(k, h).races[i];
  const row = await bjRow(c.db, acc.id, gid), q = rcQ(bjParse(row)), mine = q.filter((x) => x.h === h && x.i === i);
  const onKey = {}; let raceSt = 0, racePay = 0, total = 0;
  for (const x of mine) { onKey[x.key] = (onKey[x.key] || 0) + x.st; raceSt += x.st; racePay += x.st * x.od; }
  const add = [];
  for (const it of list) {
    if (!it || typeof it !== 'object') return rgsErr(req, 'ERR_VAL', '下注內容不正確', 400);
    let P;
    try { P = rcParse(k, race, String(it.type || ''), it.sel); } catch (e) { if (e && e.rc) return rgsErr(req, 'ERR_VAL', e.message, 400); throw e; }
    const stake = it.stake;
    if (typeof stake !== 'number' || !Number.isInteger(stake) || stake < cfg.min) return rgsErr(req, 'ERR_VAL', `一注最少押 ${cfg.min} 點（整數）`, 400);
    if (stake > cfg.max) return rgsErr(req, 'ERR_VAL', `一注最多押 ${cfg.max} 點`, 400);
    if (typeof it.odds !== 'number' || Math.abs(it.odds - P.odds) > 1e-6) return rgsErr(req, 'ERR_VAL', '賠率有變動，請重新進入遊戲再下注', 400);
    const same = onKey[P.key] || 0;
    if ((same + stake) * P.odds > cfg.maxPay + 1e-6) { const left = Math.floor(cfg.maxPay / P.odds - same + 1e-9); return rgsErr(req, 'ERR_VAL', left >= cfg.min ? `「${P.lab}」最多還能押 ${left} 點（單一選項最高派彩 ${cfg.maxPay} 點）` : `「${P.lab}」已經押到上限（單一選項最高派彩 ${cfg.maxPay} 點）`, 400); }
    onKey[P.key] = same + stake; raceSt += stake; racePay += stake * P.odds; total += stake;
    add.push({ id: 'rc' + k + '-' + randomHex(8), h, i, ty: P.type, sel: P.sel, st: stake, od: P.odds, key: P.key, lab: P.lab, t: now(), v: lim.v || 1 });
  }
  if (raceSt > cfg.maxRound) { const left = cfg.maxRound - (raceSt - total); return rgsErr(req, 'ERR_VAL', left >= cfg.min ? `一場最多押 ${cfg.maxRound} 點，這一場還能再押 ${left} 點` : `一場最多押 ${cfg.maxRound} 點，這一場已經押滿`, 400); }
  if (racePay > cfg.raceCap + 1e-6 || q.length + add.length > 300) return rgsErr(req, 'ERR_VAL', '這一場可以下注的額度已滿', 400);
  if (total > acc.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
  if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
  try {
    await c.db.batch([
      c.db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(total, acc.id),
      c.db.prepare("INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'bet', ?, (SELECT balance FROM accounts WHERE id = ?), ?, ?, ?)").bind(acc.id, -total, acc.id, acc.id, lg.name + ' 下注', now()),
      ...bjSaveStmts(c.db, acc.id, gid, row, JSON.stringify({ open: 1, q: [...q, ...add] })),
    ]);
  } catch (e) {
    if (rid) await c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run();
    if (bjBusy(e)) return rgsErr(req, 'ERR_BUSY', '這一注還在處理中', 409);
    if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    throw e;
  }
  const out = { ok: true, now: ms, balance: (await c.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first()).balance, ticket: pub(add[0]), added: add.map(pub), tickets: [...q, ...add].map(pub) };
  if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run();
  return rgsJson(req, out);
}

// ---- 小遊戲：/mn/auth、/mn/play、/mn/double、/mn/take ----
// 夜市小鋼珠、戳戳樂：送出的當下由伺服器開獎、扣款、派彩（一次＝一張注單）。
// 小瑪莉：開獎當下扣注金；沒中就直接結算；有中就先把贏分掛著（game_state bet＝0 那列 {"open":1,...}），玩家可以比倍或收分，
// 收分、比倍輸掉、或放太久（系統代收）才派彩並寫注單，所以一局（含比倍）只有一張注單。
const MN_IDS = Object.keys(MN_GAME);
const r2 = (x) => Math.round(x * 100) / 100;
const niceFloor = (x) => { let best = 0.01; for (let e = -2; e <= 6; e++) for (const m of [1, 2, 3, 5]) { const v = +(m * 10 ** e).toPrecision(2); if (v <= x + 1e-12 && v > best) best = v; } return best; };
function mnCfg(lim) {
  const one = Math.abs(lim.v - 1) < 1e-9, unit = one ? 10 : niceFloor(lim.maxBet / 99); // 每分（每枚）多少點：台幣線 10，其他線照一注上限換
  const maxC = Math.max(1, Math.min(99, Math.floor(lim.maxBet / unit + 1e-9)));
  return { unit, maxC, bets: [1, 2, 5, 10].map((x) => r2(x * unit)).filter((x) => x <= lim.maxBet + 1e-9), maxN: 5, cap: lim.maxPayout,
    // Plinko 一球的押注：每分×1、2、5、10、20、50、100（台幣線 10～1,000 點），不超過一注上限
    pkBets: [1, 2, 5, 10, 20, 50, 100].map((x) => r2(x * unit)).filter((x) => x <= lim.maxBet + 1e-9),

    // 骰寶：籌碼每分×1、5、10、50、100（台幣線 10／50／100／500／1,000 點）；每一門最多一注上限，一局合計最多購買上限
    sbChips: [1, 5, 10, 50, 100].map((x) => r2(x * unit)).filter((x) => x <= lim.maxBet + 1e-9), sbArea: lim.maxBet, sbTotal: lim.maxBuy };
}
async function mnPct(c, gid) { const t = (await rtpTargets(c.db))[gid]; return t || null; }
// 小遊戲實際開獎用的水位：後台設的（沒設＝原本）再加本月修正
const mnPctNow = async (c, gid) => { const t = await mnPct(c, gid), b = MN_BASE[MN_GAME[gid]], v = await monthPct(c.db, gid, t || b); return !t && v === b ? null : v; };
const maryPublic = (st) => ({ id: st.id, bets: st.bets, cost: st.cost, r: st.r, base: st.base, win: st.win, dbl: st.dbl });
// 小瑪莉：把掛著的贏分結掉（收分、比倍輸掉、系統代收）
async function marySettle(c, acc, gid, lg, row, st, auto) {
  return settleRound(c, acc, { provider: 'dopeslot', game_id: gid, game_name: lg.name, cat: lg.cat, stake: st.cost, payout: st.win, round_id: st.id, held: true, holdNow: 0,
    detail: { mn: 'mary', n: MN_SYM_N(st.bets), mult: r2(st.win / st.cost), ...(st.dbl.length ? { dbl: st.dbl.length } : {}), ...(auto ? { auto: 1 } : {}), ...(st.rtp ? { rtp: st.rtp } : {}) },
    result: { engine: ENGINE_VER.mn, mn: 'mary', unit: st.unit, bets: st.bets, r: st.r, base: st.base, dbl: st.dbl, win: st.win, ...(auto ? { auto: 1 } : {}) },
    post: bjSaveStmts(c.db, acc.id, gid, row, JSON.stringify({ open: 0, id: st.id, t: now() })) });
}
const MN_SYM_N = (bets) => Object.values(bets).filter((v) => v > 0).length;
// 放著沒收的贏分：系統代為收分
async function mnSweep(env, before) {
  const rows = (await env.DB.prepare(`SELECT account_id, game_id, state FROM game_state WHERE bet = 0 AND game_id IN (${MN_IDS.map(() => '?').join(',')}) AND updated_at < ? AND state LIKE '{"open":1%' LIMIT 30`).bind(...MN_IDS, before).all()).results;
  let n = 0;
  for (const row of rows) {
    const st = bjParse(row), acc = await getAccount(env.DB, row.account_id), lg = LIVE_GAMES[row.game_id];
    if (!st || !st.open || !acc || !lg) continue;
    if (st.sl) { const due = slDue(st, Date.now() - st.t0, SL_TOL); if (due) try { await slFinish({ env, db: env.DB, request: null }, acc, row.game_id, lg, row, st, due.m, true); n++; } catch (e) { if (!bjBusy(e)) console.error('sl sweep one', e); } continue; }
    try { await marySettle({ env, db: env.DB, request: null }, acc, row.game_id, lg, row, st, true); n++; } catch (e) { if (!bjBusy(e)) console.error('mn sweep one', e); }
  }
  return n;
}
route('POST', '/mn/sweep', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以執行', 403, 'forbidden');
  const b = await readJson(ctx.request), idle = Number.isFinite(Number(b.idle)) && Number(b.idle) >= 0 ? Number(b.idle) : bjIdle(ctx.env);
  return json({ ok: true, settled: await mnSweep(ctx.env, now() - idle + (idle === 0 ? 1 : 0)) });
});
// ---- 平溪天燈（飆倍數）：/mn/auth、/mn/start、/mn/cash、/mn/wait ----
// 放天燈（/mn/start）的當下伺服器就決定這一盞在幾倍燒掉（不送到畫面），先把押注扣住；倍數照伺服器自己的時間算：m = e^(K×升空秒數)。
// 玩家收手（/mn/cash）送來他畫面上的倍數：不能比伺服器現在的倍數高，往回最多讓 SL_TOL 毫秒（網路延遲）；還沒到燒毀倍數就照那個倍數派彩。
// 燒掉的結果晚 SL_TOL 毫秒才公布（/mn/wait 會等到那一刻才回），所以畫面不可能先知道結果再收手。
// 有設自動收手、或飛到最高倍（單局派彩上限換算）就由伺服器自動收手。玩家離開：照樣飛到自動收手或燒掉，由 /mn/auth、下一局或掃描結算。一局一張注單。
const SL_TOL = 350, SL_LAUNCH = 700, SL_HOLD = 6000;
const slPub = (rd, ms) => ({ id: rd.id, bet: rd.bet, auto: rd.auto, max_m: rd.maxM, e: ms - rd.t0 });
const slClosedPub = (x) => ({ id: x.id, state: x.m ? 'cashed' : 'crashed', m: x.m, win: x.win, crash: x.crash, bet: x.bet });
async function slFinish(c, acc, gid, lg, row, rd, m, auto) {
  const payout = m ? r2(rd.bet * m) : 0, shown = rd.C >= SL.MAX ? null : rd.C; // 飛到最高倍的那種局沒有燒毀倍數
  const closed = { open: 0, sl: 1, id: rd.id, bet: rd.bet, m, win: payout, crash: shown, t: now() };
  const after = await settleRound(c, acc, { provider: 'dopeslot', game_id: gid, game_name: lg.name, cat: lg.cat, stake: rd.bet, payout, round_id: rd.id, held: true, holdNow: 0,
    detail: { mn: 'lantern', bet: rd.bet, ...(rd.auto ? { ac: rd.auto } : {}), m, crash: rd.C, mult: m, ...(auto ? { auto: 1 } : {}), ...(rd.rtp ? { rtp: rd.rtp } : {}) },
    result: { engine: ENGINE_VER.lantern, mn: 'lantern', bet: rd.bet, ac: rd.auto, stop: rd.stop, crash: rd.C, cash: m, ...(auto ? { auto: 1 } : {}) },
    post: bjSaveStmts(c.db, acc.id, gid, row, JSON.stringify(closed)) });
  return { after, closed };
}
async function slHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const gid = gs.game_id, cfg = mnCfg(lim), bets = cfg.pkBets;
  const balNow = async () => (await c.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first()).balance;
  const read = async () => { const row = await bjRow(c.db, acc.id, gid), x = bjParse(row); return { row, rd: x && x.open && x.sl ? x : null, last: x && !x.open && x.sl ? x : null }; };
  // 已經有結果的那一局：結掉。回 null＝同時有別的請求在結
  const settleDue = async (row, rd, m, auto) => { try { return await slFinish(c, acc, gid, lg, row, rd, m, auto); } catch (e) { if (bjBusy(e)) return null; throw e; } };
  const closedOut = async () => { const { last } = await read(); return rgsJson(req, { ok: true, balance: await balNow(), ...(last ? slClosedPub(last) : { state: 'none' }) }); };
  if (p === '/mn/auth') {
    let { row, rd } = await read(), settled = null, balance = acc.balance;
    if (rd) { const due = slDue(rd, Date.now() - rd.t0, SL_TOL); if (due) { const f = await settleDue(row, rd, due.m, true); if (f) { settled = slClosedPub(f.closed); balance = f.after; } else balance = await balNow(); rd = null; } }
    return rgsJson(req, { ok: true, balance, game: 'lantern', bets, max_mult: SL.MAX, round: rd ? slPub(rd, Date.now()) : null, settled, user: acc.username, currency: '點' });
  }
  if (p === '/mn/wait') {
    let { row, rd } = await read();
    if (!rd || (b.round && b.round !== rd.id)) return closedOut();
    const left = slNext(rd, SL_TOL) - (Date.now() - rd.t0);
    if (left > SL_HOLD) { await new Promise((ok) => setTimeout(ok, SL_HOLD)); return rgsJson(req, { ok: true, state: 'fly', id: rd.id, e: Date.now() - rd.t0 }); }
    if (left > 0) { await new Promise((ok) => setTimeout(ok, left + 2)); ({ row, rd } = await read()); if (!rd) return closedOut(); }
    const due = slDue(rd, Date.now() - rd.t0, SL_TOL);
    if (!due) return rgsJson(req, { ok: true, state: 'fly', id: rd.id, e: Date.now() - rd.t0 });
    const f = await settleDue(row, rd, due.m, false);
    return f ? rgsJson(req, { ok: true, balance: f.after, ...slClosedPub(f.closed) }) : closedOut();
  }
  if (p === '/mn/cash') {
    const { row, rd } = await read();
    if (!rd || (b.round && b.round !== rd.id)) return closedOut();
    const e = Date.now() - rd.t0, due = slDue(rd, e, SL_TOL);
    let m;
    if (due) m = due.m; else { const r = slCash(rd, b.m, e, SL_TOL); if (r.early) return rgsErr(req, 'ERR_VAL', `要到 ${SL.MIN} 倍才能收手`, 400); m = r.m; }
    const f = await settleDue(row, rd, m, false);
    return f ? rgsJson(req, { ok: true, balance: f.after, ...slClosedPub(f.closed) }) : closedOut();
  }
  if (p !== '/mn/start') return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
  const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
  if (rid && gs.last_rid === rid) {
    if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
    return rgsErr(req, 'ERR_BUSY', '這一局還在處理中', 409);
  }
  if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
  const bet = b.bet; let auto;
  if (typeof bet !== 'number' || !bets.some((x) => Math.abs(x - bet) < 1e-9)) return rgsErr(req, 'ERR_VAL', '沒有這個押注金額', 400);
  try { auto = slAuto(b.auto); } catch (e) { if (e && e.mn) return rgsErr(req, 'ERR_VAL', e.message, 400); throw e; }
  let { row, rd } = await read(), accNow = acc;
  if (rd) { // 上一盞還開著：已經有結果就先結掉，還在飛就不能再放一盞
    const due = slDue(rd, Date.now() - rd.t0, SL_TOL);
    if (!due) return rgsErr(req, 'ERR_VAL', '上一盞天燈還在飛', 400);
    const f = await settleDue(row, rd, due.m, true); if (!f) return rgsErr(req, 'ERR_BUSY', '這一局還在處理中', 409);
    accNow = await getAccount(c.db, acc.id);
  }
  row = await bjRow(c.db, acc.id, gid);
  if (bet > accNow.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
  if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
  const pct = await mnPctNow(c, gid), E = mnEngine('lantern', pct), o = slOpen(E, bet, auto, cfg.cap, cryptoRng());
  const ms = Date.now(), nr = { open: 1, sl: 1, id: 'sl-' + randomHex(12), bet, auto, stop: o.stop, maxM: o.maxM, C: o.C, t0: ms + SL_LAUNCH, ...(pct ? { rtp: pct } : {}) };
  try {
    await c.db.batch([
      c.db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(bet, acc.id),
      c.db.prepare("INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'bet', ?, (SELECT balance FROM accounts WHERE id = ?), ?, ?, ?)").bind(acc.id, -bet, acc.id, acc.id, lg.name + ' 下注', now()),
      ...bjSaveStmts(c.db, acc.id, gid, row, JSON.stringify(nr)),
    ]);
  } catch (e) {
    if (rid) await c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run();
    if (bjBusy(e)) return rgsErr(req, 'ERR_BUSY', '這一局還在處理中', 409);
    if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    throw e;
  }
  const out = { ok: true, balance: await balNow(), round: slPub(nr, ms) };
  if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run();
  return rgsJson(req, out);
}
async function mnHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const k = lg.mn, gid = gs.game_id, cfg = mnCfg(lim);
  if (k === 'lantern') return slHandle(c, req, p, b, gs, acc, eff, lg, lim);
  const balNow = async () => (await c.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first()).balance;
  const openRound = async () => { const row = await bjRow(c.db, acc.id, gid), st = bjParse(row); return { row, st: st && st.open ? st : null }; };
  if (p === '/mn/auth') {
    const { st } = k === 'mary' ? await openRound() : { st: null };
    if (k === 'sicbo') return rgsJson(req, { ok: true, balance: acc.balance, game: k, chips: cfg.sbChips, max_area: cfg.sbArea, max_total: cfg.sbTotal, user: acc.username, currency: '點' });
    return rgsJson(req, { ok: true, balance: acc.balance, game: k, unit: cfg.unit, max_c: cfg.maxC, bets: k === 'plinko' || k === 'pusher' ? cfg.pkBets : cfg.bets, max_n: cfg.maxN, round: st ? maryPublic(st) : null, user: acc.username, currency: '點' });
  }
  if (p !== '/mn/play' && p !== '/mn/double' && p !== '/mn/take') return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
  if (p !== '/mn/play' && k !== 'mary') return rgsErr(req, 'ERR_VAL', '這款遊戲沒有這個動作', 400);
  const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
  if (rid && gs.last_rid === rid) {
    if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
    return rgsErr(req, 'ERR_BUSY', '這一局還在處理中', 409);
  }
  const clearRid = () => (rid ? c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run() : null);
  const done = async (out) => { if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run(); return rgsJson(req, out); };
  const busy = async () => { await clearRid(); return rgsErr(req, 'ERR_BUSY', '這一局還在處理中', 409); };
  const rng = cryptoRng();

  // 小瑪莉：收分
  if (p === '/mn/take') {
    const { row, st } = await openRound();
    if (!st) return rgsJson(req, { ok: true, balance: acc.balance, round: null, win: 0 });
    try { const after = await marySettle(c, acc, gid, lg, row, st, false); return rgsJson(req, { ok: true, balance: after, round: null, win: st.win }); }
    catch (e) { if (bjBusy(e)) return rgsErr(req, 'ERR_BUSY', '這一局還在處理中', 409); throw e; }
  }
  // 小瑪莉：比倍
  if (p === '/mn/double') {
    const pick = b.pick === 'big' ? 'big' : b.pick === 'small' ? 'small' : null;
    if (!pick) return rgsErr(req, 'ERR_VAL', '請選大或小', 400);
    const { row, st } = await openRound();
    if (!st) return rgsErr(req, 'ERR_VAL', '沒有可以比倍的贏分', 400);
    if (st.win * 2 > cfg.cap + 1e-6) return rgsErr(req, 'ERR_VAL', '這一局不能再比倍了', 400);
    if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
    const d = maryDouble(pick, rng), was = st.win;
    st.dbl = [...st.dbl, { pick, n: d.n, res: d.res, from: was }];
    try {
      if (d.res === 'lose') { st.win = 0; const after = await marySettle(c, acc, gid, lg, row, st, false); return done({ ok: true, balance: after, n: d.n, res: 'lose', win: 0, round: null }); }
      if (d.res === 'win') st.win = r2(was * 2);
      st.t = now();
      await c.db.batch(bjSaveStmts(c.db, acc.id, gid, row, JSON.stringify(st)));
      return done({ ok: true, balance: acc.balance, n: d.n, res: d.res, win: st.win, round: maryPublic(st) });
    } catch (e) { if (bjBusy(e)) return busy(); await clearRid(); throw e; }
  }

  // 開一局
  if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
  const pct = await mnPct(c, gid), E = mnEngine(k, await mnPctNow(c, gid)), rtpTag = pct ? { rtp: pct } : {};
  const roundId = 'mn' + k + '-' + randomHex(12);
  if (k === 'mary') {
    let B;
    try { B = maryBets(b.bets, cfg.maxC); } catch (e) { if (e && e.mn) return rgsErr(req, 'ERR_VAL', e.message, 400); throw e; }
    const cost = r2(B.credits * cfg.unit);
    if (cost > lim.maxBuy + 1e-9) return rgsErr(req, 'ERR_VAL', `一局最多押 ${lim.maxBuy} 點`, 400);
    let { row, st: old } = await openRound(), bal0 = acc.balance, accNow = acc;
    if (cost > bal0 + (old ? old.win : 0)) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
    try {
      if (old) { // 上一局的贏分還沒收：先幫他收分，再開這一局
        bal0 = await marySettle(c, acc, gid, lg, row, old, false); row = await bjRow(c.db, acc.id, gid); accNow = await getAccount(c.db, acc.id);
      }
      // 超過單局派彩上限的結果不會出現
      let S, redrawn = 0; do { S = marySpin(E, B.bets, rng); } while (r2(S.mult * cfg.unit) > cfg.cap && ++redrawn < 200);
      const base = r2(S.mult * cfg.unit);
      if (base > cfg.cap) { await clearRid(); return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400); }
      const st = { open: 1, id: roundId, unit: cfg.unit, bets: B.bets, cost, r: S.r, base, win: base, dbl: [], t: now(), ...rtpTag };
      if (base <= 0) { // 沒中：直接結算
        const after = await settleRound(c, accNow, { provider: 'dopeslot', game_id: gid, game_name: lg.name, cat: lg.cat, stake: cost, payout: 0, round_id: roundId,
          detail: { mn: 'mary', n: MN_SYM_N(B.bets), mult: 0, ...rtpTag }, result: { engine: ENGINE_VER.mn, mn: 'mary', unit: cfg.unit, bets: B.bets, r: S.r, base: 0, dbl: [], win: 0 } });
        return done({ ok: true, balance: after, round: { ...maryPublic(st), win: 0 }, pending: false });
      }
      await c.db.batch([
        c.db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(cost, acc.id),
        c.db.prepare("INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'bet', ?, (SELECT balance FROM accounts WHERE id = ?), ?, ?, ?)").bind(acc.id, -cost, acc.id, acc.id, lg.name + ' 下注', now()),
        ...bjSaveStmts(c.db, acc.id, gid, row, JSON.stringify(st)),
      ]);
      return done({ ok: true, balance: await balNow(), round: maryPublic(st), pending: true });
    } catch (e) {
      if (bjBusy(e)) return busy();
      await clearRid();
      if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      throw e;
    }
  }
  let stake, payout, detail, result, view;
  if (k === 'pin') {
    const coins = b.coins;
    if (typeof coins !== 'number' || !Number.isInteger(coins) || coins < 1 || coins > cfg.maxC) return rgsErr(req, 'ERR_VAL', `投幣數要在 1～${cfg.maxC} 枚`, 400);
    stake = r2(coins * cfg.unit);
    let d, redrawn = 0; do { d = pinDecide(E, rng); payout = d.win ? r2(stake * d.m) : 0; } while (payout > cfg.cap && ++redrawn < 200); // 超過單局派彩上限的結果不會出現
    if (payout > cfg.cap) return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400);
    detail = { mn: 'pin', coins, m: d.m, mult: d.win ? d.m : 0 }; result = { engine: ENGINE_VER.mn, mn: 'pin', unit: cfg.unit, coins, m: d.m, red: d.red, win: d.win };
    view = { round: { ...d, coins, pay: payout } };
  } else if (k === 'sicbo') {
    // 骰寶：一局押很多門，送出的當下伺服器開三顆骰子、扣款派彩，一局一張注單（骰盅搖晃與翻滾只是畫面，一定落在開出的點數）
    let B;
    try { B = sicboBets(b.bets, cfg.unit, cfg.sbArea, cfg.sbTotal); } catch (e) { if (e && e.mn) return rgsErr(req, 'ERR_VAL', e.message, 400); throw e; }
    stake = B.stake;
    const d = sicboRoll(E, B.bets, rng, cfg.cap); payout = d.pay; // 超過單局派彩上限的結果機率是 0，不會開出來
    if (payout > cfg.cap) return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400);
    detail = { mn: 'sicbo', dice: d.dice, n: Object.keys(B.bets).length, mult: r2(payout / stake) }; result = { engine: ENGINE_VER.sicbo, mn: 'sicbo', bets: B.bets, dice: d.dice, wins: d.wins };
    view = { dice: d.dice, pay: payout, wins: d.wins };
  } else if (k === 'pusher') {
    // 一枚一張注單：投下去的當下伺服器開出這一枚的倍數與演出方式（畫面照這個讓檯面掉金幣／元寶／金條），扣款派彩
    const bet = b.bet;
    if (typeof bet !== 'number' || !cfg.pkBets.some((x) => Math.abs(x - bet) < 1e-9)) return rgsErr(req, 'ERR_VAL', '沒有這個押注金額', 400);
    stake = bet;
    let d, redrawn = 0; do { d = pusherPlay(E, rng); payout = r2(bet * d.m); } while (payout > cfg.cap && ++redrawn < 200); // 超過單局派彩上限的結果不會出現
    if (payout > cfg.cap) return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400);
    detail = { mn: 'pusher', m: d.m, show: d.show, mult: d.m }; result = { engine: ENGINE_VER.pusher, mn: 'pusher', bet, m: d.m, show: d.show };
    view = { m: d.m, show: d.show, pay: payout };
  } else if (k === 'plinko') {
    // 一球一張注單：送出的當下伺服器開出落在哪一格與路線（畫面照路線播），扣款派彩
    const bet = b.bet, rows = b.rows, risk = b.risk;
    if (typeof bet !== 'number' || !cfg.pkBets.some((x) => Math.abs(x - bet) < 1e-9)) return rgsErr(req, 'ERR_VAL', '沒有這個押注金額', 400);
    if (!PLINKO_ROWS.includes(rows)) return rgsErr(req, 'ERR_VAL', '排數要在 8～16 排', 400);
    if (!PLINKO_RISKS.includes(risk)) return rgsErr(req, 'ERR_VAL', '風險只能選低、中、高', 400);
    stake = bet;
    let d, redrawn = 0; do { d = plinkoDrop(E, rows, risk, rng); payout = r2(bet * d.m); } while (payout > cfg.cap && ++redrawn < 200); // 超過單局派彩上限的結果不會出現
    if (payout > cfg.cap) return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400);
    detail = { mn: 'plinko', rows, risk, m: d.m, mult: d.m }; result = { engine: ENGINE_VER.plinko, mn: 'plinko', bet, rows, risk, k: d.k, m: d.m, path: d.path };
    view = { k: d.k, m: d.m, path: d.path, pay: payout };
  } else {
    const bet = b.bet, n = b.n === undefined ? 1 : b.n;
    if (typeof bet !== 'number' || !cfg.bets.some((x) => Math.abs(x - bet) < 1e-9)) return rgsErr(req, 'ERR_VAL', '沒有這個押注金額', 400);
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > cfg.maxN) return rgsErr(req, 'ERR_VAL', `一次最多戳 ${cfg.maxN} 格`, 400);
    const H = pokeHoles(E), holes = Array.isArray(b.holes) && b.holes.length === n && b.holes.every((h) => Number.isInteger(h) && h >= 0 && h < H) && new Set(b.holes).size === n ? b.holes : null; // 戳的是盒子上第幾格（只是畫面，注單上看得到）
    stake = r2(bet * n);
    let picks, redrawn = 0; do { picks = pokeDraw(E, n, rng).map((x, i) => ({ ...x, w: r2(bet * x.m), ...(holes ? { h: holes[i] } : {}) })); payout = r2(picks.reduce((a, x) => a + x.w, 0)); } while (payout > cfg.cap && ++redrawn < 200);
    if (payout > cfg.cap) return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400);
    detail = { mn: 'poke', n, per: bet, wins: picks.filter((x) => x.m > 0).length, mult: r2(payout / stake) }; result = { engine: ENGINE_VER.mn, mn: 'poke', bet, picks };
    view = { picks, pay: payout };
  }
  if (stake > acc.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
  if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
  let after;
  try { after = await settleRound(c, acc, { provider: 'dopeslot', game_id: gid, game_name: lg.name, cat: lg.cat, stake, payout, round_id: roundId, detail: { ...detail, ...rtpTag }, result }); }
  catch (e) { await clearRid(); if ((e instanceof HttpError && e.code === 'insufficient') || String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400); if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400); throw e; }
  return done({ ok: true, balance: after, ...view });
}

// ---- 夢幻娃娃機：/cl/auth、/cl/grab、/cl/buy、/cl/end ----
// 一般下爪：下爪的當下伺服器決定夾不夾得到、是不是隱藏版，扣款派彩，一爪一張注單（投幣只是畫面，沒下爪不扣款）。
// 保夾模式：付費的先扣 100 倍押注；免費的（連續沒中、六關全過）把觸發那一爪的押注扣住。期間每一爪由伺服器決定、不另扣款，
// 時間到（或玩家離開，系統代為結算）才派彩並寫一張注單。進行中的那一場記在 game_state bet＝0 那一列 {"open":1,...}。
// 獎池、連續沒中幾次、關卡與分數都在伺服器，每個帳號、每個押注各一份（game_state bet＝押注那一列），不會送到遊戲畫面。
const CL_ID = 'dreamy-claw';
const CL_PAID_MS = 5000 + CL.BUY_SEC * 1000, CL_FREE_MS = 13000 + CL.BUY_SEC * 1000, CL_GRACE_MS = 6000, CL_MAX_GRABS = 200;
function clCfg(lim) {
  const one = Math.abs(lim.v - 1) < 1e-9, base = CL.BETS.filter((x) => x <= LIMITS.maxBet);
  let bets = one ? base : [...new Set(base.map((x) => niceNear(x / lim.v)))].filter((x) => x >= 0.1 && x <= lim.maxBet + 1e-9).sort((a, b) => a - b);
  if (!bets.length) bets = [lim.bets[0]];
  return { bets, buyBets: bets.filter((x) => clBuyCost(x) <= lim.maxBuy + 1e-9), cap: lim.maxPayout }; // 保夾的花費（100 倍押注）不能超過購買上限
}
// 把某個押注那一列換成新的（舊的要還是 row 那份），換不成整筆交易失敗；跟 bjSaveStmts 同一個做法
function stSaveStmts(db, accId, gid, bet, row, newStr) {
  const t = now();
  return [
    row == null
      ? db.prepare('INSERT INTO game_state (account_id, game_id, bet, state, updated_at) VALUES (?, ?, ?, ?, ?)').bind(accId, gid, bet, newStr, t)
      : db.prepare('UPDATE game_state SET state = ?, updated_at = ? WHERE account_id = ? AND game_id = ? AND bet = ? AND state = ?').bind(newStr, t, accId, gid, bet, row.state),
    db.prepare('INSERT INTO game_state (account_id, game_id, bet, state, updated_at) SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM game_state WHERE account_id = ? AND game_id = ? AND bet = ? AND state = ?)').bind(accId, gid, bet, newStr, t, accId, gid, bet, newStr),
  ];
}
async function clSt(db, accId, bet) {
  const row = await db.prepare('SELECT state FROM game_state WHERE account_id = ? AND game_id = ? AND bet = ?').bind(accId, CL_ID, bet).first();
  let st = null; try { st = row ? JSON.parse(row.state) : null; } catch (e) { /* 壞掉的就當作沒有 */ }
  return { row, st: st && typeof st.pool === 'number' && CL.STAGES[st.stage] ? st : clState0() };
}
async function clRound(db, accId) { const row = await bjRow(db, accId, CL_ID), x = bjParse(row); return { row, rd: x && x.open ? x : null, last: x && !x.open ? x : null }; }
const clPub = (rd) => ({ id: rd.id, bet: rd.bet, free: rd.free ? rd.why : null, pay: rd.pay, trig: rd.trig ? rd.trig.pay : 0, got: rd.got, left_ms: Math.max(0, rd.te - Date.now()) });
const clClosedPub = (x) => ({ id: x.id, bet: x.bet, free: x.free || null, total: x.total, gift: x.gift, got: x.got, trig: x.trig || 0 });
// 保夾結束：安慰獎、派彩、寫注單
async function clFinish(c, acc, lg, row0, rd, auto) {
  const { row, st } = await clSt(c.db, acc.id, rd.bet), trig = rd.trig ? rd.trig.pay : 0;
  const e = clBuyEnd(st, rd, r2(rd.mx - trig - rd.pay));
  const stake = rd.free ? rd.bet : rd.cost, payout = r2(trig + e.total);
  const closed = { open: 0, id: rd.id, bet: rd.bet, free: rd.free ? rd.why : null, total: e.total, gift: e.gift, got: rd.got, trig, t: now() };
  const after = await settleRound(c, acc, { provider: 'dopeslot', game_id: CL_ID, game_name: lg.name + (rd.free ? '（免費保夾）' : '（保夾）'), cat: lg.cat, stake, payout, round_id: rd.id, held: true, holdNow: 0,
    detail: { cl: 'buy', bet: rd.bet, ...(rd.free ? { free: rd.why } : {}), n: rd.n, wins: rd.got.length, mult: r2(payout / stake), ...(auto ? { auto: 1 } : {}), ...(rd.rtp ? { rtp: rd.rtp } : {}) },
    result: { engine: ENGINE_VER.cl, cl: 'buy', bet: rd.bet, free: rd.free ? rd.why : null, trig: rd.trig || null, got: rd.got, gift: e.gift, total: e.total, n: rd.n, ...(auto ? { auto: 1 } : {}) },
    post: [...stSaveStmts(c.db, acc.id, CL_ID, rd.bet, row, JSON.stringify(st)), ...bjSaveStmts(c.db, acc.id, CL_ID, row0, JSON.stringify(closed))] });
  return { after, closed, st };
}
// 時間到了沒回來結算的保夾：系統代為結算
async function clSweep(env, beforeMs) {
  const rows = (await env.DB.prepare(`SELECT account_id, state FROM game_state WHERE bet = 0 AND game_id = ? AND state LIKE '{"open":1%' AND CAST(json_extract(state, '$.t1') AS INTEGER) < ? LIMIT 30`).bind(CL_ID, beforeMs).all()).results;
  let n = 0;
  for (const row of rows) {
    const rd = bjParse(row), acc = await getAccount(env.DB, row.account_id), lg = LIVE_GAMES[CL_ID];
    if (!rd || !rd.open || !acc || !lg) continue;
    try { await clFinish({ env, db: env.DB, request: null }, acc, lg, row, rd, true); n++; } catch (e) { if (!bjBusy(e)) console.error('cl sweep one', e); }
  }
  return n;
}
route('POST', '/cl/sweep', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以執行', 403, 'forbidden');
  const b = await readJson(ctx.request);
  return json({ ok: true, settled: await clSweep(ctx.env, b.all ? Number.MAX_SAFE_INTEGER : Date.now() - 20000) }); // all＝還在進行的也一起結（測試、或要關遊戲時用）
});
async function clHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const cfg = clCfg(lim), isBet = (x, list) => typeof x === 'number' && list.some((y) => Math.abs(y - x) < 1e-9);
  const balNow = async () => (await c.db.prepare('SELECT balance FROM accounts WHERE id = ?').bind(acc.id).first()).balance;
  const prog = (st) => ({ stage: st.stage, pts: st.pts });
  // 時間已經過了的那一場：先結掉。回 null＝同時有別的請求在動
  const closeExpired = async (row0, rd) => { try { return await clFinish(c, acc, lg, row0, rd, true); } catch (e) { if (bjBusy(e)) return null; throw e; } };
  if (p === '/cl/auth') {
    let { row, rd } = await clRound(c.db, acc.id), settled = null, balance = acc.balance;
    if (rd && Date.now() > rd.t1) { const f = await closeExpired(row, rd); if (f) { settled = clClosedPub(f.closed); balance = f.after; rd = null; } else { rd = (await clRound(c.db, acc.id)).rd; balance = await balNow(); } }
    const pr = {}; for (const x of (await c.db.prepare('SELECT bet, state FROM game_state WHERE account_id = ? AND game_id = ? AND bet > 0').bind(acc.id, CL_ID).all()).results) { try { const st = JSON.parse(x.state); if (CL.STAGES[st.stage]) pr[x.bet] = prog(st); } catch (e) { /* 壞掉的就當作沒有 */ } }
    return rgsJson(req, { ok: true, balance, bets: cfg.bets, buy_bets: cfg.buyBets, prog: pr, round: rd ? clPub(rd) : null, settled, user: acc.username, currency: '點' });
  }
  if (p === '/cl/end') {
    const { row, rd, last } = await clRound(c.db, acc.id);
    if (!rd) { const st = last ? (await clSt(c.db, acc.id, last.bet)).st : null; return rgsJson(req, { ok: true, balance: acc.balance, ...(last ? { ...clClosedPub(last), ...prog(st) } : { total: 0, got: [], gift: null }) }); }
    try { const f = await clFinish(c, acc, lg, row, rd, false); return rgsJson(req, { ok: true, balance: f.after, ...clClosedPub(f.closed), ...prog(f.st) }); }
    catch (e) { if (bjBusy(e)) return rgsErr(req, 'ERR_BUSY', '這一步還在處理中', 409); throw e; }
  }
  if (p !== '/cl/grab' && p !== '/cl/buy') return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
  const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
  if (rid && gs.last_rid === rid) {
    if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
    return rgsErr(req, 'ERR_BUSY', '這一爪還在處理中', 409);
  }
  const clearRid = () => (rid ? c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run() : null);
  const done = async (out) => { if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run(); return rgsJson(req, out); };
  const fail2 = async (e) => { // 寫入失敗：同時有別的請求、額度不夠、其他
    await clearRid();
    if (bjBusy(e)) return rgsErr(req, 'ERR_BUSY', '這一爪還在處理中', 409);
    if ((e instanceof HttpError && e.code === 'insufficient') || String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400);
    throw e;
  };
  const rng = cryptoRng(), ms = Date.now();
  const kind = typeof b.kind === 'string' ? b.kind : null, dist = typeof b.dist === 'number' && b.dist >= 0 && Number.isFinite(b.dist) ? Math.min(9, b.dist) : 9;
  let { row: row0, rd } = await clRound(c.db, acc.id), accNow = acc;

  // 保夾模式裡的一爪：不扣款，夾到的先記在這一場
  if (p === '/cl/grab' && b.buy) {
    if (!rd || ms > rd.t1 || rd.n >= CL_MAX_GRABS) return rgsJson(req, { ok: true, over: 1, balance: acc.balance }); // 這一場已經結束（或時間到）：遊戲畫面接著去結算
    if (kind !== null && !clKindOk(kind, 0, true)) return rgsErr(req, 'ERR_VAL', '沒有這種娃娃', 400);
    if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
    const { row, st } = await clSt(c.db, acc.id, rd.bet);
    const r = clBuyGrab(st, rd, { kind, dist, room: r2(rd.mx - (rd.trig ? rd.trig.pay : 0) - rd.pay), rnd: rng }); rd.n++;
    try { await c.db.batch([...stSaveStmts(c.db, acc.id, CL_ID, rd.bet, row, JSON.stringify(st)), ...bjSaveStmts(c.db, acc.id, CL_ID, row0, JSON.stringify(rd))]); } catch (e) { return fail2(e); }
    return done({ ok: true, balance: acc.balance, out: r.out, hk: r.hk, pay: r.pay, total: rd.pay });
  }

  if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
  const buying = p === '/cl/buy', bet = b.bet;
  if (!isBet(bet, cfg.bets)) return rgsErr(req, 'ERR_VAL', '沒有這個押注金額', 400);
  if (buying && !isBet(bet, cfg.buyBets)) return rgsErr(req, 'ERR_VAL', `保夾模式一次最多 ${lim.maxBuy} 點，這個押注買不了`, 400);
  if (rd) { // 上一場保夾還開著：時間過了就先結掉，還沒到就不能開新的一局
    if (ms <= rd.t1) return rgsErr(req, 'ERR_VAL', '保夾模式還沒結束', 400);
    const f = await closeExpired(row0, rd); if (!f) return rgsErr(req, 'ERR_BUSY', '這一爪還在處理中', 409);
    accNow = await getAccount(c.db, acc.id); row0 = (await clRound(c.db, acc.id)).row;
  }
  const { row, st } = await clSt(c.db, acc.id, bet);
  if (!buying && kind !== null && !clKindOk(kind, st.stage, false)) return rgsErr(req, 'ERR_VAL', '台面上沒有這種娃娃，請重新進入遊戲', 400);
  const cost = buying ? clBuyCost(bet) : bet;
  if (cost > accNow.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
  if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
  const pct = (await rtpTargets(c.db))[CL_ID] || null, target = (await monthPct(c.db, CL_ID, pct || CL_BASE_RTP, RTP_MIN_CLAW)) / 100, rtpTag = pct ? { rtp: pct } : {};
  const roundId = 'cl-' + randomHex(12);
  // 開一場保夾（付費或免費）：把注金扣住、記下這一場
  const openBuy = async (free, trig) => {
    const { cap } = clBuyOpen(st, { bet, free: !!free, target }), te = ms + (free ? CL_FREE_MS : CL_PAID_MS);
    const nr = { open: 1, id: roundId, bet, free: free ? 1 : 0, why: free || null, trig: trig || null, cost, cap, mx: cfg.cap, pay: 0, got: [], n: 0, t0: ms, te, t1: te + CL_GRACE_MS, ...rtpTag };
    await c.db.batch([
      c.db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(cost, acc.id),
      c.db.prepare("INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'bet', ?, (SELECT balance FROM accounts WHERE id = ?), ?, ?, ?)").bind(acc.id, -cost, acc.id, acc.id, lg.name + ' 下注', now()),
      ...stSaveStmts(c.db, acc.id, CL_ID, bet, row, JSON.stringify(st)),
      ...bjSaveStmts(c.db, acc.id, CL_ID, row0, JSON.stringify(nr)),
    ]);
    return nr;
  };
  if (buying) {
    try { const nr = await openBuy(null, null); return done({ ok: true, balance: await balNow(), round: clPub(nr) }); } catch (e) { return fail2(e); }
  }
  // 一般下爪
  const auto = !!b.auto, stage0 = st.stage, r = clGrab(st, { bet, kind, dist, auto, target, cap: cfg.cap, rnd: rng }), aimed = r.acc > 0 ? kind : null; // aimed＝有對到的娃娃（沒對到就不記）
  const view = { out: r.out, hk: r.hk, pay: r.pay, ...prog(st), free: r.free };
  try {
    if (r.free) { // 這一爪之後進免費保夾：押注先扣住，連同這一爪贏的，等保夾結束一起派彩、寫一張注單
      const nr = await openBuy(r.free, { kind: aimed, out: r.out, hk: r.hk, pay: r.pay, ...(auto ? { auto: 1 } : {}) });
      return done({ ok: true, balance: await balNow(), ...view, round: clPub(nr) });
    }
    const after = await settleRound(c, accNow, { provider: 'dopeslot', game_id: CL_ID, game_name: lg.name, cat: lg.cat, stake: bet, payout: r.pay, round_id: roundId,
      detail: { cl: 'grab', bet, kind: aimed, out: r.out, ...(r.hk > 1 ? { hk: r.hk } : {}), mult: r2(r.pay / bet), ...(auto ? { auto: 1 } : {}), ...rtpTag },
      result: { engine: ENGINE_VER.cl, cl: 'grab', bet, kind: aimed, dist: r2(dist), acc: r.acc, out: r.out, hk: r.hk, pay: r.pay, stage: stage0, ...(auto ? { auto: 1 } : {}) },
      post: stSaveStmts(c.db, acc.id, CL_ID, bet, row, JSON.stringify(st)) });
    return done({ ok: true, balance: after, ...view });
  } catch (e) { return fail2(e); }
}

// ---- 彩票（刮刮樂）：/sc/auth、/sc/buy、/sc/seen ----
// 買的當下就由伺服器出票、扣款、派彩（一次購買＝一張注單，裡面有每一張票）。還沒刮的票記在 game_state（bet＝0 那一列），
// 重新進遊戲會還給玩家繼續刮；刮完遊戲呼叫 /sc/seen 把它從清單拿掉。錢在買的當下就算好了，刮不刮都不影響額度。
const SC_FX_MSG = '這款彩票目前只開放台幣線', SC_PENDING_MAX = 120;
const scPending = (row) => { try { const q = row ? JSON.parse(row.state).q : []; return Array.isArray(q) ? q : []; } catch (e) { return []; } };
// 把「還沒刮的票」寫回去：只有清單還是剛剛讀到的那份才寫得進去（row＝剛剛讀到的那一列，沒有就是 null）
async function scSavePending(c, acc, gameId, row, q) {
  const st = JSON.stringify({ q });
  const w = row == null
    ? await c.db.prepare('INSERT OR IGNORE INTO game_state (account_id, game_id, bet, state, updated_at) VALUES (?, ?, 0, ?, ?)').bind(acc.id, gameId, st, now()).run()
    : await c.db.prepare('UPDATE game_state SET state = ?, updated_at = ? WHERE account_id = ? AND game_id = ? AND bet = 0 AND state = ?').bind(st, now(), acc.id, gameId, row.state).run();
  return w.meta.changes ? st : null;
}
async function scHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const dir = lg.sc, M = SC_MODS[dir], price = M.PRICE;
  if (price > lim.maxBet) return rgsErr(req, 'ERR_GLE', SC_FX_MSG, 400);
  const maxN = Math.max(1, Math.min(100, Math.floor(lim.maxBuy / price))); // 一次最多買幾張（購買上限÷票價；整本是 100 張）
  const readRow = () => c.db.prepare('SELECT state FROM game_state WHERE account_id = ? AND game_id = ? AND bet = 0').bind(acc.id, gs.game_id).first();
  let row = await readRow(), pend = scPending(row);
  if (p === '/sc/auth') return rgsJson(req, { ok: true, balance: acc.balance, price, unit: M.UNIT, max_n: maxN, pending: pend, user: acc.username, currency: '點' });
  if (p === '/sc/seen') { // 這幾張刮完了
    const ids = Array.isArray(b.ids) ? b.ids.slice(0, 200).map(String) : [];
    for (let i = 0; i < 3 && ids.length; i++) {
      const left = pend.filter((t) => !ids.includes(t.id));
      if (left.length === pend.length || (await scSavePending(c, acc, gs.game_id, row, left))) { pend = left; break; }
      row = await readRow(); pend = scPending(row); // 同時有別的寫入：重讀一次再試
    }
    return rgsJson(req, { ok: true, left: pend.length });
  }
  if (p === '/sc/buy') {
    if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
    const n = Number(b.n);
    if (!Number.isInteger(n) || n < 1 || n > maxN) return rgsErr(req, 'ERR_GLE', `一次最多買 ${maxN} 張`, 400);
    if (pend.length + n > SC_PENDING_MAX) return rgsErr(req, 'ERR_GLE', '手上還有很多張沒刮，請先刮完再買', 400);
    const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
    if (rid && gs.last_rid === rid) {
      if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
      return rgsErr(req, 'ERR_BUSY', '這一筆還在處理中', 409);
    }
    const stake = n * price;
    if (stake > acc.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    // 票上印的本號與序號：照玩家在畫面上選的（本號 7 碼、序號 000～099）；格式不對就由系統配
    const pad3 = (k) => String(k).padStart(3, '0');
    const book = typeof b.book === 'string' && /^[A-Z0-9]\d{6}$/.test(b.book) ? b.book : (rnd01() < 0.4 ? String.fromCharCode(65 + Math.floor(rnd01() * 26)) : String(1 + Math.floor(rnd01() * 9))) + String(Math.floor(rnd01() * 1e6)).padStart(6, '0');
    let ks = Array.isArray(b.serials) ? b.serials.map(Number) : [];
    if (ks.length !== n || new Set(ks).size !== n || !ks.every((k) => Number.isInteger(k) && k >= 0 && k <= 99)) { const all = Array.from({ length: 100 }, (_, i) => i); for (let i = 99; i > 0; i--) { const j = Math.floor(rnd01() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; } ks = all.slice(0, n).sort((x, y) => x - y); }
    // 出票：每一張都是獨立的一局（後台有設定 RTP 就照設定；超過單局派彩上限的票不會出現）
    const rt = await rtpGov(c.db, gs.game_id, 'base'), rng = cryptoRng(), cap = lim.maxPayout;
    let tickets, payout, redrawn = 0;
    for (let round = 0; ; round++) {
      tickets = ks.map((k) => { let T, i = 0; do { T = govDraw(() => scTicket(dir, rng, book + '-' + pad3(k)), (t) => scW(dir, t) < 1, rt.gov, rnd01); if (i) redrawn++; } while (scWin(dir, T) > cap && ++i < 200); T.id = randomHex(6); return T; });
      payout = tickets.reduce((a, T) => a + scWin(dir, T), 0);
      if (payout <= cap || round >= 50) break;
      redrawn++;
    }
    if (payout > cap) return rgsErr(req, 'ERR_GLE', '系統忙碌，請再試一次', 400); // 保險：理論上走不到
    if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
    const clearRid = () => (rid ? c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run() : null);
    const saved = await scSavePending(c, acc, gs.game_id, row, pend.concat(tickets));
    if (!saved) { await clearRid(); return rgsErr(req, 'ERR_BUSY', '這一筆還在處理中', 409); }
    const roundId = 'sc' + dir + '-' + randomHex(12);
    let after;
    try {
      after = await settleRound(c, acc, { provider: 'dopeslot', game_id: gs.game_id, game_name: lg.name + `（${n} 張）`, cat: lg.cat, stake, payout, round_id: roundId, detail: { tickets: n, price, book, wins: tickets.filter((T) => T.total > 0).length, mult: Math.round(payout / stake * 100) / 100, ...(redrawn ? { redrawn } : {}), ...(rt.pct ? { rtp: rt.pct } : {}) }, result: { engine: ENGINE_VER.sc, sc: dir, unit: M.UNIT, tickets } });
    } catch (e) {
      await clearRid();
      // 這一筆沒成立：把剛剛放進去的票拿掉
      const cur = await readRow(), ids = tickets.map((T) => T.id);
      if (cur) await scSavePending(c, acc, gs.game_id, cur, scPending(cur).filter((t) => !ids.includes(t.id)));
      if (e instanceof HttpError && e.code === 'insufficient') return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400);
      if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      throw e;
    }
    const out = { ok: true, tickets, cost: stake, win: payout, balance: after, id: roundId };
    if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run();
    return rgsJson(req, out);
  }
  return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
}

// ---- DopeSlot 自家格式（財神補庫等）：/ds/auth、/ds/play ----
// 財神補庫 40 條線：總押注除以 40 是每線押注，小押注時贏分會有不到 0.01 點的零頭，一律無條件捨去到 0.01 點
const DS_BETS = SLOT_BETS;
const floor2 = (v) => Math.floor(v * 100 + 1e-6) / 100;
const DS_FLOOR = { g1: 1, crownfruit: 1, super7: 1 }; // 分線的遊戲（40 條、20 條、8 條線）
// 開一局：算出這一局的過程、花費與贏分（引擎接法在 lib/ds-engines.js，RTP 模擬也用同一份）
// st0＝這個押注目前的進度（只有 DS_STATE0 裡的遊戲有）：每次都從 st0 的副本開，回傳的 st 是這一局之後的進度
function dsPlay(ds, B, buyIdx, st0) {
  const bought = buyIdx >= 0 ? DS_MODS[ds].BUYS[buyIdx] : null;
  if (buyIdx >= 0 && !bought) throw new HttpError('bad buy', 400, 'ERR_VAL');
  const st = st0 ? { ...st0 } : undefined;
  const { round, w, pay } = DS_DRAW[ds](cryptoRng(), bought, st);
  // 財神補庫 40 條線，小押注會有不到 0.01 點的零頭，無條件捨去；其他款四捨五入到 0.01 點
  return { round, cost: bought ? Math.round(B * bought.x * 100) / 100 : B, win: pay ? pay(B) : DS_FLOOR[ds] ? floor2(w * B) : Math.round(w * B * 100) / 100, mult: bought ? bought.x : 1, st };
}
function cryptoRng() { const buf = new Uint32Array(256); let i = 256; return () => { if (i >= 256) { crypto.getRandomValues(buf); i = 0; } return buf[i++] / 4294967296; }; }

async function dsHandle(c, req, p, b, gs, acc, eff, lg, lim) {
  const bets = lim.bets;
  const mk0 = DS_STATE0[lg.ds]; // 有跨局進度的遊戲
  if (p === '/ds/auth') {
    let state;
    if (mk0) { state = {}; for (const x of (await c.db.prepare('SELECT bet, state FROM game_state WHERE account_id = ? AND game_id = ?').bind(acc.id, gs.game_id).all()).results) { try { state[x.bet] = JSON.parse(x.state); } catch (e) { /* 壞掉的就當作沒有 */ } } }
    return rgsJson(req, { ok: true, balance: acc.balance, bets, max_buy: lim.maxBuy, user: acc.username, currency: '點', ...(mk0 ? { state } : {}) });
  }
  if (p === '/ds/play') {
    if (eff === 'nobet') return rgsErr(req, 'ERR_GLE', '帳號停押中，暫時不能下注', 400);
    const B = pickBet(lim, Number(b.bet)), buy = b.buy == null ? -1 : Number(b.buy);
    if (B === undefined) return rgsErr(req, 'ERR_VAL', '押注不在級距內', 400);
    // 重送保護：遊戲每一轉帶一個 rid。網路斷掉重送同一個 rid 時，回上次的結果，不會再下一注
    const rid = typeof b.rid === 'string' && /^[\w-]{8,64}$/.test(b.rid) ? b.rid : null;
    if (rid && gs.last_rid === rid) {
      if (gs.last_resp) return new Response(gs.last_resp, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...rgsCors(req) } });
      return rgsErr(req, 'ERR_BUSY', '這一轉還在處理中', 409);
    }
    // 結果超過單局派彩上限就作廢重開
    let r, redrawn = -1; const cap = lim.maxPayout;
    const rt = await rtpGov(c.db, gs.game_id, buy >= 0 ? 'buy' + buy : 'base'); // 後台有設定 RTP：照設定值調整（lib/rtp.js）
    let stRow = null, st0;
    if (mk0) { stRow = await c.db.prepare('SELECT state FROM game_state WHERE account_id = ? AND game_id = ? AND bet = ?').bind(acc.id, gs.game_id, B).first(); try { st0 = stRow ? JSON.parse(stRow.state) : mk0(); } catch (e) { st0 = mk0(); } }
    try { do { r = govDraw(() => dsPlay(lg.ds, B, buy, st0), (o) => o.win < o.cost, rt.gov, rnd01); redrawn++; } while (r.win > cap && redrawn < 200); } catch (e) { if (!(e instanceof HttpError)) throw e; return rgsErr(req, 'ERR_VAL', '購買選項不正確', 400); }
    if (buy >= 0 && r.cost > lim.maxBuy) return rgsErr(req, 'ERR_GLE', buyOver(lim), 400);
    if (r.win > cap) { scaleWins(r.round, cap / r.win); r.win = cap; } // 保險：連開 200 次都超過才會走到這裡
    if (r.cost > acc.balance) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
    if (!(await playGate(c, gs, rid))) return rgsErr(req, 'ERR_VAL', '操作太快，請稍候再試', 429);
    const clearRid = () => (rid ? c.db.prepare('UPDATE game_sessions SET last_rid = NULL WHERE token = ? AND last_rid = ?').bind(gs.token, rid).run() : null);
    const roundId = lg.ds + '-' + randomHex(12);
    // 進度有變就先寫回去（只有進度還是剛剛讀到的那份才寫得進去，避免同時兩轉用到同一份進度）；這一轉沒成立再改回來
    const stNew = mk0 ? JSON.stringify(r.st) : null, stOld = stRow ? stRow.state : null, stKey = [acc.id, gs.game_id, B];
    const stChanged = mk0 && stNew !== (stOld || JSON.stringify(mk0()));
    if (stChanged) {
      const w = stOld == null
        ? await c.db.prepare('INSERT OR IGNORE INTO game_state (account_id, game_id, bet, state, updated_at) VALUES (?, ?, ?, ?, ?)').bind(...stKey, stNew, now()).run()
        : await c.db.prepare('UPDATE game_state SET state = ?, updated_at = ? WHERE account_id = ? AND game_id = ? AND bet = ? AND state = ?').bind(stNew, now(), ...stKey, stOld).run();
      if (!w.meta.changes) { await clearRid(); return rgsErr(req, 'ERR_BUSY', '這一轉還在處理中', 409); }
    }
    const stUndo = () => (!stChanged ? null : stOld == null
      ? c.db.prepare('DELETE FROM game_state WHERE account_id = ? AND game_id = ? AND bet = ? AND state = ?').bind(...stKey, stNew).run()
      : c.db.prepare('UPDATE game_state SET state = ? WHERE account_id = ? AND game_id = ? AND bet = ? AND state = ?').bind(stOld, ...stKey, stNew).run());
    let after;
    try {
      after = await settleRound(c, acc, { provider: 'dopeslot', game_id: gs.game_id, game_name: lg.name + (buy >= 0 ? '（購買）' : ''), cat: lg.cat, stake: r.cost, payout: r.win, round_id: roundId, detail: { bet: B, buy, mult: Math.round(r.win / B * 100) / 100, ...(redrawn ? { redrawn } : {}), ...(rt.pct ? { rtp: rt.pct } : {}) }, result: { engine: ENGINE_VER[lg.ds], round: r.round } });
    } catch (e) {
      await clearRid(); // 這一轉沒成立，同一個 rid 之後可以重來
      await stUndo();
      if (e instanceof HttpError && e.code === 'insufficient') return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      if (e instanceof HttpError) return rgsErr(req, 'ERR_GLE', e.message, 400);
      if (String(e && e.message).includes('CHECK constraint failed')) return rgsErr(req, 'ERR_IPB', '額度不足', 400);
      throw e;
    }
    const out = { ok: true, round: r.round, win: r.win, cost: r.cost, balance: after, id: roundId, ...(mk0 ? { state: r.st } : {}) };
    if (rid) await c.db.prepare('UPDATE game_sessions SET last_resp = ? WHERE token = ? AND last_rid = ?').bind(JSON.stringify(out), gs.token, rid).run();
    return rgsJson(req, out);
  }
  return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
}

// ============ 多人遊戲（2026-12-15）============
// 牌桌在另一個 Worker（room/，Cloudflare Durable Objects，一桌一個）。這裡只管錢：
//   玩家從大廳開遊戲 → 遊戲頁用 sessionID 換一張簽過名的入場券（/api/rgs/mp/ticket）→ 拿去連牌桌的 WebSocket。
//   牌桌伺服器用 MP_SECRET 呼叫 /api/mp/sit（帶籌碼坐下）、/api/mp/round（一局結算）、/api/mp/leave（離桌）。
// 帳的規則（Jay 12/15）：真人之間的輸贏直接轉給贏家，各層不吃；抽水＝玩家輸的錢、照占成分；跟 AI（＝大股東）的輸贏照占成分。
//   所以每張注單多存 house（算莊家的那部分），報表的占成用 house；其餘是線跟線之間轉交，看 /api/mp-report。
// 配桌：幣別＋幣值相同的線才同桌（Jay 12/15），pool＝'TWD:1' 這種字串。
const MP_TIERS_TWD = { hilo: [10, 50, 100], sl: [50, 100, 500, 2000, 5000] }; // 射龍門 Jay 12/16：底注五桌，坐下至少 3 倍底注 // 底注（台幣基準），照線的幣值換算
const MP_BUYIN_X = 20; // 帶入籌碼＝底注 × 20
const MP_NOAI_TWD = { sl: [0, 0, 0, 1, 1] }; // 1＝這一桌不派系統玩家補位，只給真人玩（Jay 12/16：射龍門底注 2000、5000）
const MP_CAPS_TWD = { sl: [0, 0, 0, 0, 0] }; // 每一桌射門上限（台幣基準，0＝最多押整個底池；Jay 12/16 定射門上限＝整個底池，先全部 0，之後要分桌上限改這裡）
const MP_STALE = 30 * 60; // 牌桌 30 分鐘沒動靜：座位上的籌碼自動還回額度
const mpPool = (line) => line && line.currency ? `${line.currency}:${Number(line.unit_value) > 0 ? Number(line.unit_value) : 1}` : 'TWD:1';
const mpOpenFor = (env, line) => { const s = String(env.MP_TEST_CODES || '').toUpperCase().split(/[,\s]+/).filter(Boolean); return s.includes('*') || (!!line && !!line.code && s.includes(String(line.code).toUpperCase())); };
const b64u = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function mpSign(env, payload) {
  if (!env.MP_SECRET) throw new HttpError('多人遊戲還沒開通', 503, 'mp_off');
  const body = b64u(JSON.stringify(payload));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  return body + '.' + btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const mpName = (acc) => { const n = String(acc.nickname || acc.username || ''); return n.length <= 3 ? n.slice(0, 1) + '**' : n.slice(0, 2) + '***' + n.slice(-1); };

async function mpHandle(c, req, p, b, gs, acc, eff, lg, lim, line) {
  if (p !== '/mp/ticket') return rgsErr(req, 'ERR_VAL', 'unknown endpoint', 404);
  if (LIVE_GAMES_HIDDEN(gs.game_id) || (!mpOpenFor(c.env, line) && LIVE_GAMES_TEST(gs.game_id))) return rgsErr(req, 'ERR_VAL', '這款還在測試中', 400);
  if (eff !== 'active') return rgsErr(req, 'ERR_IS', eff === 'nobet' ? '帳號停押中，暫時不能下注' : '帳號狀態不允許下注', 400);
  const tiers = (MP_TIERS_TWD[lg.mp] || [10]).map((x) => (lim.v === 1 ? x : Math.max(0.1, niceNear(x / lim.v))));
  const caps = (MP_CAPS_TWD[lg.mp] || []).map((x) => (!x ? 0 : lim.v === 1 ? x : Math.max(0.1, niceNear(x / lim.v))));
  const seat = await c.db.prepare('SELECT table_id, chips FROM mp_seats WHERE account_id = ?').bind(acc.id).first();
  const t = now();
  const ticket = await mpSign(c.env, { a: acc.id, n: mpName(acc), g: gs.game_id, m: lg.mp, p: mpPool(line), t: tiers, c: caps, na: MP_NOAI_TWD[lg.mp] || [], bx: MP_BUYIN_X, e: t + 120 });
  return rgsJson(req, { ok: true, ticket, ws: c.env.MP_WS || '', tiers, caps, no_ai: MP_NOAI_TWD[lg.mp] || [], buyin_x: MP_BUYIN_X, balance: acc.balance, seat: seat || null, name: mpName(acc) });
}
const LIVE_GAMES_HIDDEN = (gid) => !!(GAMES.find((g) => g.id === gid) || {}).hidden;
const LIVE_GAMES_TEST = (gid) => !!(GAMES.find((g) => g.id === gid) || {}).test;

// 牌桌伺服器呼叫的接口（帶 x-mp-key）
async function mpInternal(ctx, path) {
  const env = ctx.env, db = env.DB;
  const key = ctx.request.headers.get('x-mp-key') || '';
  if (!env.MP_SECRET || !safeEqual(key, env.MP_SECRET)) return fail('forbidden', 403, 'forbidden');
  const b = await readJson(ctx.request);
  const t = now();
  const bal = '(SELECT balance FROM accounts WHERE id = ?)';
  if (path === '/mp/sit') {
    const acc = await getAccount(db, Number(b.acc));
    if (!acc || !canBet(acc.level)) return json({ ok: false, code: 'no_account', message: '帳號不存在' });
    const eff = await effectiveStatus(db, acc);
    if (eff !== 'active') return json({ ok: false, code: 'nobet', message: eff === 'nobet' ? '帳號停押中，暫時不能下注' : '帳號狀態不允許下注' });
    const seat = await db.prepare('SELECT * FROM mp_seats WHERE account_id = ?').bind(acc.id).first();
    if (seat && seat.table_id === String(b.table)) return json({ ok: true, chips: seat.chips, rejoin: true });
    if (seat) {
      if (t - seat.updated_at < 120 && !b.force) return json({ ok: false, code: 'seated', message: '您在另一桌還有座位，請先回那一桌離桌', table: seat.table_id, game: seat.game_id });
      await mpRelease(db, seat, '牌桌逾時，籌碼退回');
    }
    const min = Math.round(Number(b.min) * 100) / 100, want = Math.round(Number(b.buyin) * 100) / 100;
    if (!(min > 0) || !(want >= min)) return json({ ok: false, code: 'bad', message: '帶入籌碼不正確' });
    const buyin = Math.min(want, Math.floor(acc.balance * 100) / 100);
    if (buyin < min) return json({ ok: false, code: 'insufficient', message: `額度不足，坐下至少要 ${min} 點` });
    const name = String(b.game_name || '多人遊戲').slice(0, 30);
    await db.batch([
      db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ?').bind(buyin, acc.id),
      db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'hold', ?, ${bal}, ?, ?, ?)`).bind(acc.id, -buyin, acc.id, acc.id, name + ' 帶入籌碼', t),
      db.prepare('INSERT INTO mp_seats (account_id, game_id, table_id, pool, chips, buyin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(acc.id, String(b.game), String(b.table), String(b.pool || ''), buyin, buyin, t, t),
    ]);
    return json({ ok: true, chips: buyin });
  }
  // 補籌碼（Jay 12/16：不限帶入，額度就是籌碼）：把帳號現在可用的額度整筆搬上桌。輪到要射卻不夠、或每局開始前由牌桌呼叫；額度 0 就什麼都不做。
  if (path === '/mp/topup') {
    const seat = await db.prepare('SELECT * FROM mp_seats WHERE account_id = ?').bind(Number(b.acc)).first();
    if (!seat || seat.table_id !== String(b.table)) return json({ ok: false, code: 'no_seat', message: 'player not seated' });
    const acc = await getAccount(db, seat.account_id);
    const add = acc ? Math.floor(acc.balance * 100) / 100 : 0;
    if (!(add > 0) || (await effectiveStatus(db, acc)) !== 'active') return json({ ok: true, chips: seat.chips, added: 0 });
    const r = await db.batch([
      db.prepare('UPDATE accounts SET balance = ROUND(balance - ?, 2) WHERE id = ? AND balance >= ?').bind(add, acc.id, add),
      db.prepare('UPDATE mp_seats SET chips = ROUND(chips + ?, 2), buyin = ROUND(buyin + ?, 2), updated_at = ? WHERE account_id = ? AND changes() > 0').bind(add, add, t, acc.id),
    ]);
    if (!(r[0].meta && r[0].meta.changes)) { const s2 = await db.prepare('SELECT chips FROM mp_seats WHERE account_id = ?').bind(acc.id).first(); return json({ ok: true, chips: s2 ? s2.chips : seat.chips, added: 0 }); }
    await db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'hold', ?, ${bal}, ?, ?, ?)`).bind(acc.id, -add, acc.id, acc.id, String(b.game_name || '多人遊戲') + ' 補籌碼', t).run();
    const s2 = await db.prepare('SELECT chips FROM mp_seats WHERE account_id = ?').bind(acc.id).first();
    return json({ ok: true, chips: s2.chips, added: add });
  }
  if (path === '/mp/leave') {
    const seat = await db.prepare('SELECT * FROM mp_seats WHERE account_id = ?').bind(Number(b.acc)).first();
    if (!seat || seat.table_id !== String(b.table)) return json({ ok: true, returned: 0 });
    return json({ ok: true, returned: await mpRelease(db, seat, String(b.game_name || '多人遊戲') + ' 離桌帶回') });
  }
  if (path === '/mp/round') {
    const rid = String(b.round_id || ''), gid = String(b.game || ''), lg = LIVE_GAMES[gid];
    if (!rid || !lg || !lg.mp) return json({ ok: false, code: 'bad', message: 'bad round' });
    const done = await db.prepare('SELECT round_id FROM mp_rounds WHERE round_id = ?').bind(rid).first();
    if (done) return json({ ok: true, dup: true });
    const stmts = [db.prepare('INSERT INTO mp_rounds (round_id, game_id, created_at) VALUES (?,?,?)').bind(rid, gid, t)];
    const day = new Date((t + TZ) * 1000).toISOString().slice(2, 10).replace(/-/g, '');
    const kick = [];
    for (const r of b.results || []) {
      const acc = await getAccount(db, Number(r.acc));
      const seat = acc && await db.prepare('SELECT chips, table_id FROM mp_seats WHERE account_id = ?').bind(acc.id).first();
      if (!acc || !seat || seat.table_id !== String(b.table)) return json({ ok: false, code: 'no_seat', message: 'player not seated', acc: r.acc });
      const r2 = (x) => Math.round(Number(x) * 100) / 100;
      const stake = r2(r.stake), payout = r2(r.payout), house = r2(r.house);
      if (!(stake >= 0) || !(payout >= 0) || !(stake > 0 || payout > 0) || !Number.isFinite(house) || seat.chips - stake + payout < -1e-9) // 輪流制（射龍門）一局裡可能贏了又押出去，所以只檢查結算後籌碼不為負
        return json({ ok: false, code: 'bad', message: 'bad result', acc: r.acc });
      if ((await effectiveStatus(db, acc)) !== 'active') kick.push(acc.id);
      const snap = await betSnapshot(db, acc, lg.cat);
      const chips = '(SELECT chips FROM mp_seats WHERE account_id = ?)';
      stmts.push(
        db.prepare('INSERT INTO bet_seq (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1').bind(day),
        db.prepare(`INSERT INTO bets (round_id, account_id, level, a1, a2, a3, a4, a5, s1, s2, s3, r1, r2, r3, r4, r5,
          provider, game_id, game_name, cat, stake, payout, house, status, detail, created_at, settled_at, bet_no, bal_before, bal_after, result)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'settled',?,?,?,
            ? || ? || '-' || printf('%06d', (SELECT n FROM bet_seq WHERE day = ?)), ${chips}, ROUND(${chips} - ? + ?, 2), ?)`)
          .bind(rid + '-' + acc.id, acc.id, acc.level, snap.a[1], snap.a[2], snap.a[3], snap.a[4], snap.a[5], snap.s[1], snap.s[2], snap.s[3],
            snap.r[1], snap.r[2], snap.r[3], snap.r[4], snap.r[5], 'dopeslot', gid, lg.name, lg.cat, stake, payout, house, JSON.stringify(r.detail || {}), t, t,
            String(snap.code || '').toUpperCase(), day, day, acc.id, acc.id, stake, payout, b.result ? JSON.stringify({ table: b.table, round: rid, ...b.result }) : null),
        db.prepare('UPDATE mp_seats SET chips = ROUND(chips - ? + ?, 2), updated_at = ? WHERE account_id = ?').bind(stake, payout, t, acc.id),
      );
    }
    if (b.ai && Number.isFinite(Number(b.ai.net))) stmts.push(db.prepare('INSERT INTO mp_ai_log (game_id, table_id, round_id, pool, net, rake, created_at) VALUES (?,?,?,?,?,?,?)').bind(gid, String(b.table), rid, String(b.pool || ''), Math.round(Number(b.ai.net) * 100) / 100, Math.round(Number(b.ai.rake || 0) * 100) / 100, t));
    await db.batch(stmts);
    const ids = (b.results || []).map((r) => Number(r.acc));
    const rows = ids.length ? (await db.prepare(`SELECT account_id, chips FROM mp_seats WHERE account_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
    return json({ ok: true, chips: Object.fromEntries(rows.map((x) => [x.account_id, x.chips])), kick });
  }
  return fail('not found', 404, 'not_found');
}
async function mpRelease(db, seat, memo) {
  const t = now();
  const bal = '(SELECT balance FROM accounts WHERE id = ?)';
  const r = await db.batch([
    db.prepare('DELETE FROM mp_seats WHERE account_id = ? AND table_id = ?').bind(seat.account_id, seat.table_id),
    db.prepare('UPDATE accounts SET balance = ROUND(balance + ?, 2) WHERE id = ? AND changes() > 0').bind(seat.chips, seat.account_id),
  ]);
  if (!(r[0].meta && r[0].meta.changes)) return 0; // 已經被別的請求還過
  await db.prepare(`INSERT INTO credit_log (account_id, type, amount, balance_after, operator_id, memo, created_at) VALUES (?, 'release', ?, ${bal}, ?, ?, ?)`).bind(seat.account_id, seat.chips, seat.account_id, seat.account_id, memo, t).run();
  return seat.chips;
}
async function mpSweep(env) {
  const old = (await env.DB.prepare('SELECT * FROM mp_seats WHERE updated_at < ? LIMIT 100').bind(now() - MP_STALE).all()).results;
  for (const s of old) await mpRelease(env.DB, s, '牌桌逾時，籌碼退回');
}

// 大股東：AI 補位輸贏、股東之間互付（真人之間轉交的錢）
route('GET', '/mp-report', async (ctx) => {
  const me = await requireLogin(ctx);
  if (me.level !== LV.BOSS) throw new HttpError('只有大股東可以看', 403, 'forbidden');
  const { from, to, start, end } = dayRange(ctx.url, me);
  const ai = (await ctx.db.prepare('SELECT game_id, COUNT(*) n, SUM(net) net FROM mp_ai_log WHERE created_at >= ? AND created_at < ? GROUP BY game_id').bind(start, end).all()).results;
  const xfer = (await ctx.db.prepare(`SELECT b.a1 AS sh, a.username, a.code, COUNT(*) n, SUM(b.stake - b.payout - b.house) AS pass, SUM(b.house) AS house
    FROM bets b LEFT JOIN accounts a ON a.id = b.a1 WHERE b.house IS NOT NULL AND b.created_at >= ? AND b.created_at < ? GROUP BY b.a1`).bind(start, end).all()).results;
  const r2 = (x) => Math.round((x || 0) * 100) / 100;
  // 每日實際 RTP（Jay 12/15）：真人押注（放進去的）、派彩（拿回來的，已扣抽水）、抽水；AI 輸贏＝平台那邊（正數平台贏）
  const dayOf = `date(created_at + ${TZ}, 'unixepoch')`;
  const pd = (await ctx.db.prepare(`SELECT ${dayOf} AS day, game_id, COUNT(*) n, COUNT(DISTINCT account_id) users, COUNT(DISTINCT substr(round_id, 1, length(round_id) - length(account_id) - 1)) rounds,
      SUM(stake) stake, SUM(payout) payout, SUM(COALESCE(json_extract(detail, '$.rake'), 0)) rake,
      SUM(COALESCE(json_extract(detail, '$.side.stake'), 0)) side_stake, SUM(COALESCE(json_extract(detail, '$.side.house'), 0)) side
    FROM bets WHERE house IS NOT NULL AND created_at >= ? AND created_at < ? GROUP BY day, game_id`).bind(start, end).all()).results;
  const ad = (await ctx.db.prepare(`SELECT ${dayOf} AS day, game_id, COUNT(*) n, SUM(net) net FROM mp_ai_log WHERE created_at >= ? AND created_at < ? GROUP BY day, game_id`).bind(start, end).all()).results;
  const dm = new Map();
  const row = (day, g) => { const k = day + '|' + g; if (!dm.has(k)) dm.set(k, { day, game_id: g, name: (LIVE_GAMES[g] || {}).name || g, rounds: 0, bets: 0, users: 0, stake: 0, payout: 0, rake: 0, ai_net: 0, side_stake: 0, side: 0 }); return dm.get(k); };
  for (const x of pd) Object.assign(row(x.day, x.game_id), { rounds: x.rounds, bets: x.n, users: x.users, stake: r2(x.stake), payout: r2(x.payout), rake: r2(x.rake), side_stake: r2(x.side_stake), side: r2(x.side) });
  for (const x of ad) row(x.day, x.game_id).ai_net = r2(x.net);
  const days = [...dm.values()].sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name))
    .map((x) => ({ ...x, rtp: x.stake > 0 ? Math.round(x.payout / x.stake * 10000) / 100 : null, rtp_pre: x.stake > 0 ? Math.round((x.payout + x.rake) / x.stake * 10000) / 100 : null, house: r2(x.rake + x.ai_net + x.side) })); // 旁注（平台坐莊）輸贏也算平台收入
  return json({ ok: true, from, to, days,
    ai: ai.map((x) => ({ game_id: x.game_id, name: (LIVE_GAMES[x.game_id] || {}).name || x.game_id, rounds: x.n, net: r2(x.net) })),
    xfer: xfer.map((x) => ({ shareholder: x.username, code: x.code, bets: x.n, pay: r2(x.pass), house: r2(x.house) })) });
});
