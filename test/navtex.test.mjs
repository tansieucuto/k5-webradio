import { NavtexDecoder, encodeNavtex } from '../js/modes/navtex.js';
import { addNoise } from '../js/dsp/dsp.js';
const msg='ZCZC SA42\n060230 UTC DEC 26\nVUNG TAU RADIO\nNAV WARNING 123/26\nBUOY 10-45.5N 107-12.3E OFF STATION.\nNNNN\n';
for (const sigma of [0.05,0.4,0.8]) {
  const sig=addNoise(encodeNavtex(msg,{freq:1000}),sigma);
  const d=new NavtexDecoder(12000,{freq:1000}); let out=''; const hdr=[];
  d.on(e=>{ if(e.type==='text') out+=e.text; if(e.type==='header') hdr.push(e); });
  for(let i=0;i<sig.length;i+=333) d.process(sig.subarray(i,i+333));
  console.log(sigma, JSON.stringify(out), JSON.stringify(hdr));
}
