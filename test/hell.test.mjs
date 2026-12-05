import { HellDecoder } from '../js/modes/misc.js';
const fs=12000, spp=fs/122.5, cols=60, pat=[]; for(let c=0;c<cols;c++){ const col=[]; for(let r=0;r<14;r++) col.push(((c>>2)+(r>>2))&1); pat.push(col); }
const y=new Float32Array(Math.ceil(cols*14*spp)+fs/2); let i=0;
for(const col of pat) for(let r=0;r<14;r++){ const end=Math.round((pat.indexOf(col)*14+r+1)*spp); for(;i<end;i++) y[i]=col[r]*0.5*Math.sin(2*Math.PI*1000*i/fs); }
const d=new HellDecoder(fs,{freq:1000}); const got=[]; d.on(e=>got.push(Array.from(e.col).reverse().map(v=>v>0.5?1:0))); d.process(y);
let ok=0,tot=0; for(let c=2;c<cols;c++){ for(let r=0;r<14;r++){ tot++; if(got[c][r]===pat[c][r]) ok++; } }
console.log('hell columns', got.length, 'pixel match', (ok/tot*100).toFixed(1)+'%');
