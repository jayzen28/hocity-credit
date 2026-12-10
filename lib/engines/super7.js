// 由 dopeslot/super7/index.html 自動抽出（scripts/sync-engines.mjs），不要手改
let rng = Math.random;
const SYMS='COMBWYRUS';
const W=[[2, 5, 13, 5, 9, 5, 6, 9, 3], [7, 2, 8, 9, 9, 1, 6, 11, 2], [7, 6, 10, 12, 3, 4, 2, 1, 2]];
const FULLP={"S": 6.666666666666667e-06, "U": 1.25e-05, "R": 2e-05, "Y": 3.3333333333333335e-05, "W": 5e-05, "C": 5e-05, "B": 6.666666666666667e-05, "M": 6.666666666666667e-05, "O": 0.0001, "bar": 8.333333333333333e-05, "fruit": 0.00025};
const LINES=[[[0,0],[0,1],[0,2]],[[1,0],[1,1],[1,2]],[[2,0],[2,1],[2,2]],[[0,0],[1,0],[2,0]],[[0,1],[1,1],[2,1]],[[0,2],[1,2],[2,2]],[[0,0],[1,1],[2,2]],[[2,0],[1,1],[0,2]]];
const CHERRY=[0,2,5,10];
const LINEPAY={O:10,M:14,B:18,W:20,Y:30,R:50,U:70,S:80};
const FULL={O:30,M:40,B:40,W:50,C:60,Y:60,R:70,U:80,S:100};
const ANYBAR_LINE=10,ANYBAR=30,ANYFRUIT=15,FRUIT='COMW',BARS='YRU';
const FV_C=15,FV_B=7;
const ANY7=[0,0,2,5,20,30,40,60,80,100];
function evalGrid(g,bet){
  const lb=bet/8,wins=[];let c3=false,b3=false;
  LINES.forEach((L,i)=>{
    const s=L.map(([r,c])=>g[r][c]);
    if(s[0]!=='C'&&s[0]===s[1]&&s[1]===s[2]){wins.push({i,sym:s[0],n:3,cells:L,pay:LINEPAY[s[0]]*lb});if(s[0]==='B')b3=true;}
    else if(s.every(x=>BARS.includes(x))){wins.push({i,sym:'anyBar',n:3,cells:L,pay:ANYBAR_LINE*lb});}
    else{let n=0;for(const x of s){if(x==='C')n++;else break;}
      if(n){wins.push({i,sym:'C',n,cells:L.slice(0,n),pay:CHERRY[n]*lb});if(n===3)c3=true;}}
  });
  const f=g.flat();let full=null;
  if(f.every(x=>x===f[0]))full={k:f[0],pay:FULL[f[0]]*bet};
  else if(f.every(x=>BARS.includes(x)))full={k:'anyBar',pay:ANYBAR*bet};
  else if(f.every(x=>FRUIT.includes(x)))full={k:'anyFruit',pay:ANYFRUIT*bet};
  const n7=f.filter(x=>x==='S').length,any7=n7>=2?{n:n7,pay:ANY7[n7]*bet}:null;
  const win=wins.reduce((a,w)=>a+w.pay,0)+(full?full.pay:0)+(any7?any7.pay:0);
  return {wins,full,any7,win,c3,b3};
}
const rint=n=>Math.floor(rng()*n);
// 每輪各格依權重獨立抽出；全盤由全盤表另外決定，一般局不會自然出現全盤
const WSUM=W.map(w=>w.reduce((a,b)=>a+b,0));
function drawSym(c){let r=rng()*WSUM[c];for(let i=0;i<9;i++){r-=W[c][i];if(r<0)return SYMS[i];}return SYMS[8];}
function isFull(g){const f=g.flat();return f.every(x=>x===f[0])||f.every(x=>BARS.includes(x))||f.every(x=>FRUIT.includes(x));}
function baseGrid(){let g;do{g=[0,1,2].map(()=>[0,1,2].map(c=>drawSym(c)));}while(isFull(g));return g;}
function fullGrid(k){
  if(k==='bar'||k==='fruit'){const pool=k==='bar'?BARS:FRUIT;let g;do{g=[0,1,2].map(()=>[0,1,2].map(()=>pool[rint(pool.length)]));}while(g.flat().every(x=>x===g[0][0]));return g;}
  return [0,1,2].map(()=>[k,k,k]);}
function pickGrid(force){
  if(force==='seven')return fullGrid('S');
  if(force==='full'){const ks=Object.keys(FULLP);return fullGrid(ks[rint(ks.length)]);}
  if(force==='line3'){const g=baseGrid(),L=LINES[rint(8)],k=rng()<.5?'C':'B';L.forEach(([r,c])=>g[r][c]=k);return g;}
  let r=rng();for(const k in FULLP){r-=FULLP[k];if(r<0)return fullGrid(k);}
  return baseGrid();
}

// 一局＝付費的一轉；三荔枝／三鈴鐺連線各自倒數，數到 0 送一轉（同一注），送的那一轉不倒數。
// st＝{ fc, fb }（這個押注目前的計數，會被改）。贏分用押注 8（每線 1）算成整數再除回倍數。
const STATE0 = () => ({ fc: FV_C, fb: FV_B });
function playRound(r, st) {
  rng = r;
  const g = pickGrid(null), res = evalGrid(g, 8);
  let trig = null;
  if (res.c3 && --st.fc <= 0) { trig = 'C'; st.fc = FV_C; }
  if (res.b3 && --st.fb <= 0) { trig = trig || 'B'; st.fb = FV_B; }
  let free = null, fw = 0;
  if (trig) { free = pickGrid(null); fw = evalGrid(free, 8).win; }
  const rows = (x) => x.map((row) => row.join(''));
  return { g: rows(g), win: res.win / 8, trig, free: free && rows(free), fwin: fw / 8, fc: st.fc, fb: st.fb, total: (res.win + fw) / 8 };
}
const ENGINE = { LINES, FV_C, FV_B, evalGrid, pickGrid, playRound, STATE0 };
const BUYS = [];
export { ENGINE, BUYS };
