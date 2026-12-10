// 從 dopeslot repo 的遊戲頁抽出數學引擎（const ENGINE = (() => {...})();）與購買特色（const BUYS = [...];），
// 存成 lib/engines/<dir>.js 給伺服器算結果。官網改了遊戲數學就重跑：node scripts/sync-engines.mjs ../dopeslot
import fs from 'node:fs';
const root = process.argv[2] || '../dopeslot';
const GAMES = ['g1', 'g2'];
for (const dir of GAMES) {
  const html = fs.readFileSync(`${root}/${dir}/index.html`, 'utf8');
  const a = html.indexOf('const ENGINE = (() => {');
  const b = html.indexOf('\n})();', a);
  if (a < 0 || b < 0) throw new Error(dir + ': 找不到 ENGINE');
  const engine = html.slice(a, b + 6);
  const c = html.indexOf('const BUYS = [');
  const d = html.indexOf('];', c);
  const buys = c >= 0 ? html.slice(c, d + 2) : 'const BUYS = [];';
  const out = `// 由 dopeslot/${dir}/index.html 自動抽出（scripts/sync-engines.mjs），不要手改\n${engine}\n${buys}\nexport { ENGINE, BUYS };\n`;
  fs.writeFileSync(`lib/engines/${dir}.js`, out);
  console.log(dir, out.length);
}
