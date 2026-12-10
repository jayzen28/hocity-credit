// 由 dopeslot/crownfruit/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
const SYMS='COMBWST';
const STRIPS=["OCWOOMCBWCWSBOMTOMTMOCCCWBSSBMMCB", "BCCBMTMMCCOBWCMOOSMWSOWTBBWSCOMOC", "MCOWCOMWBCMBCSMBCTOTSCWCMMOOBBWOS", "TCWCOMMBCCOOOBSSTBWSBOOCMBCMWMMWC", "WTMWBBOMCBOBWOMCMTSCMCCWCOSSMOCBO"];
const PAY={C:[0,0,2,10,40,150],O:[0,0,0,15,40,150],M:[0,0,0,15,40,150],B:[0,0,0,20,50,200],W:[0,0,0,25,80,300],S:[0,0,0,40,150,750],T:[0,0,0,100,500,2500]};
const ANY7={4:2,5:5,6:10,7:25,8:50,9:100};
const NL=20;
// 每條線在 5 軸上的列（0 上、1 中、2 下）
const LINES=[[1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],[0,0,1,2,2],[2,2,1,0,0],[1,0,0,0,1],[1,2,2,2,1],[0,1,1,1,0],[2,1,1,1,2],[1,0,1,0,1],[1,2,1,2,1],[0,1,0,1,0],[2,1,2,1,2],[1,1,0,1,1],[1,1,2,1,1],[0,0,2,0,0],[2,2,0,2,2],[0,2,2,2,0]];
const win7=n=>ANY7[Math.min(n,9)]||0;
const sym=(r,i)=>STRIPS[r][((i%STRIPS[r].length)+STRIPS[r].length)%STRIPS[r].length];
function gridOf(stops){return stops.map((s,r)=>[0,1,2].map(k=>sym(r,s+k)));} // g[reel][row]
function evalGrid(g,bet){
  const lb=bet/NL,wins=[];
  LINES.forEach((L,i)=>{const s0=g[0][L[0]];let n=1;while(n<5&&g[n][L[n]]===s0)n++;const p=PAY[s0][n];if(p)wins.push({i,sym:s0,n,pay:p*lb});});
  let n7=0;g.forEach(c=>c.forEach(x=>{if(x==='S')n7++;}));
  const any7=n7>=4?{n:n7,pay:win7(n7)*bet}:null;
  const win=wins.reduce((a,w)=>a+w.pay,0)+(any7?any7.pay:0);
  return {wins,any7,win};
}
const ENGINE = { STRIPS, PAY, ANY7, NL, LINES, gridOf, evalGrid };
const BUYS = [];
export { ENGINE, BUYS };
