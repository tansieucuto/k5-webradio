import { WefaxDecoder, encodeWefax } from '../js/modes/wefax.js';
import { addNoise } from '../js/dsp/dsp.js';
const rows=[]; for(let r=0;r<60;r++){ const a=new Uint8Array(1810); for(let x=0;x<1810;x++) a[x]= ((Math.floor(x/100)+Math.floor(r/10))&1)?255:0; rows.push(a);}
let sig=addNoise(encodeWefax(rows),0.2);
const pre=new Float32Array(24000); const s=new Float32Array(pre.length+sig.length); s.set(sig,pre.length);
const d=new WefaxDecoder(12000); const ev=[]; let lines=0;
d.on(e=>{ if(e.type==='line') lines++; else ev.push(e.type+(e.text?':'+e.text:'')+(e.offset!==undefined?':'+e.offset.toFixed(4):'')); });
for(let i=0;i<s.length;i+=1000) d.process(s.subarray(i,i+1000));
console.log(ev, 'lines', lines, 'rows', d.row);
const all=d.renderAll(); // check last image row checker alignment: compare to source row 55
const r=all[all.length-6]; let err=0; for(let x=0;x<1810;x++) err+=Math.abs(r[x*4]-rows[54][x]); console.log('mean abs err row', (err/1810).toFixed(1), 'rows', all.length);
