import { PSKDecoder, encodePSK } from '../js/modes/psk.js';
import { addNoise } from '../js/dsp/dsp.js';
const txt='CQ CQ de XV9ABC pse k. The quick brown fox 0123456789\n';
for (const [baud, sigma, foff] of [[31.25,0.1,0],[31.25,0.6,0],[31.25,0.3,6],[31.25,0.3,-12],[62.5,0.3,0],[125,0.2,3]]) {
  const sig = addNoise(encodePSK(txt,{freq:1200+foff,baud}), sigma);
  const d = new PSKDecoder(12000,{freq:1200,baud}); let out='';
  d.on(e=>{ if(e.type==='text') out+=e.text; });
  for (let i=0;i<sig.length;i+=480) d.process(sig.subarray(i,i+480));
  console.log(baud, sigma, foff, JSON.stringify(out), d.f.toFixed(1));
}
