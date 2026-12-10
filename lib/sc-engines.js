// 彩票（刮刮樂）：每一張的結果在購買當下由伺服器決定。出票的寫法從遊戲頁抽出來（lib/engines/sc_*.js），伺服器與 RTP 模擬共用。
import * as g5 from './engines/sc_g5.js';
import * as g6 from './engines/sc_g6.js';
import * as g7 from './engines/sc_g7.js';
import * as g8 from './engines/sc_g8.js';
import * as jackenpoy from './engines/sc_jackenpoy.js';
import * as instant4d from './engines/sc_instant4d.js';
import * as crossword from './engines/sc_crossword.js';

export const SC_MODS = { g5, g6, g7, g8, jackenpoy, instant4d, crossword };
// 引擎代號 → 大廳的遊戲 id
export const SC_GAME_ID = { g5: 'golden-ingot', g6: 'lucky-cat', g7: 'dragon-vs-tiger', g8: 'mahjong-fortune', jackenpoy: 'jack-en-poy', instant4d: '4d-instant', crossword: 'lucky-crossword' };
// 出一張票：rng＝0～1 亂數，serial＝印在票上的序號
export function scTicket(dir, rng, serial) { const M = SC_MODS[dir]; M.setRng(rng); return M.generateTicket(serial); }
// 這張票的獎金（點）與倍數（獎金÷票價）
export const scWin = (dir, T) => T.total * SC_MODS[dir].UNIT;
export const scW = (dir, T) => T.total * SC_MODS[dir].UNIT / SC_MODS[dir].PRICE;
