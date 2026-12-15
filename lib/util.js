// 共用工具：回應、密碼雜湊、session、層級定義

export const now = () => Math.floor(Date.now() / 1000);

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function fail(message, status = 400, code = 'bad_request') {
  return json({ ok: false, code, message }, status);
}

export class HttpError extends Error {
  constructor(message, status = 400, code = 'bad_request') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function readJson(request) {
  try { return await request.json(); } catch { throw new HttpError('請求格式錯誤', 400); }
}

// ---------- 密碼 ----------
const enc = new TextEncoder();
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function randomHex(bytes = 16) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return toHex(a);
}

export async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(saltHex), iterations: 100000 }, key, 256);
  return toHex(bits);
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---------- Cookie / Session ----------
export const COOKIE = 'hcc_sid';
export const SESSION_TTL = 60 * 60 * 12;

export function getCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function sessionCookie(token, maxAge) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || '';
}

// ---------- 層級 ----------
export const LEVELS = ['大股東', '股東', '總代', '代理', '會員', '好友'];
export const LV = { BOSS: 0, SHAREHOLDER: 1, GENERAL: 2, AGENT: 3, MEMBER: 4, FRIEND: 5 };
export const canBet = (level) => level >= LV.AGENT;
export const canHaveChildren = (level) => level < LV.FRIEND;
// 會員、好友不占成（Jay 2026-12-10 待確認，先照建議）
export const hasShare = (level) => level <= LV.AGENT;

export const STATUS = { active: '正常', nobet: '停押', frozen: '凍結', disabled: '停用', pending: '待審核' };

// 退水類別＝DopeSlot 遊戲大廳的分類（lib/games.js 的 GAME_CATS 順序一致）。
// 每款遊戲依它所在的大廳分類套用退水。之後接外部廠商（真人、體育…）再加類別。
export const GAME_CATS = [
  { id: 'slot', name: '老虎機' },
  { id: 'scratch', name: '彩票' },
  { id: 'casino', name: '賭場遊戲' },
  { id: 'race', name: '賽馬賽艇' },
  { id: 'mini', name: '小遊戲' },
  { id: 'multi', name: '多人遊戲' },
];
// 大廳分類編號（games.js 的 cat 0..4）→ 退水類別 id
export const LOBBY_CAT_TO_REBATE = ['slot', 'scratch', 'casino', 'race', 'mini', 'multi'];

export const USERNAME_RE = /^[A-Za-z0-9_]{4,20}$/;

// 幣別與預設綁定國家（ISO 3166 國碼）。USDT 沒有對應國家，預設不綁。
export const CURRENCIES = [
  { id: 'TWD', name: '新台幣', country: 'TW' },
  { id: 'CNY', name: '人民幣', country: 'CN' },
  { id: 'HKD', name: '港幣', country: 'HK' },
  { id: 'MOP', name: '澳門幣', country: 'MO' },
  { id: 'USD', name: '美元', country: 'US' },
  { id: 'USDT', name: 'USDT', country: '' },
  { id: 'VND', name: '越南盾', country: 'VN' },
  { id: 'THB', name: '泰銖', country: 'TH' },
  { id: 'MYR', name: '馬幣', country: 'MY' },
  { id: 'PHP', name: '菲律賓披索', country: 'PH' },
  { id: 'IDR', name: '印尼盾', country: 'ID' },
  { id: 'KRW', name: '韓元', country: 'KR' },
  { id: 'JPY', name: '日圓', country: 'JP' },
  { id: 'SGD', name: '新加坡幣', country: 'SG' },
];
export const CODE_RE = /^[A-Za-z0-9]{2}$/;
export const COUNTRY_RE = /^[A-Z]{2}$/;

// Cloudflare 判斷的連線國家；本機開發沒有這個值時回傳空字串（不擋）
export function clientCountry(request) {
  return (request.cf && request.cf.country) || request.headers.get('cf-ipcountry') || '';
}
