import { RTTYDecoder, encodeRTTY } from '../js/modes/rtty.js';
import { addNoise } from '../js/dsp/dsp.js';
const txt='RYRYRY CQ CQ DE XV9ABC 599 TU 73 THE QUICK BROWN FOX 1234567890';
for (const [cfg, sigma] of [[{},0.1],[{},0.5],[{baud:50,shift:850},0.3],[{baud:75,shift:170, reverse:true},0.3]]) {
  const sig = addNoise(encodeRTTY(txt,{freq:1500,...cfg}), sigma);
  const d = new RTTYDecoder(12000,{freq:1500,...cfg}); let out='';
  d.on(e=>{ if(e.type==='text') out+=e.text; });
  for (let i=0;i<sig.length;i+=500) d.process(sig.subarray(i,i+500));
  console.log(JSON.stringify(cfg), sigma, JSON.stringify(out));
}
