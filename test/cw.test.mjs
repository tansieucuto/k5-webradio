import { CWDecoder, encodeCW } from '../js/modes/cw.js';
import { addNoise } from '../js/dsp/dsp.js';
for (const [wpm, sigma] of [[12,0.05],[20,0.2],[30,0.3],[25,0.6]]) {
  const sig = addNoise(encodeCW('CQ CQ DE XV9ABC XV9ABC K  TEST 123 5NN', {wpm, freq: 650, amp: 0.5}), sigma);
  const d = new CWDecoder(12000, {freq: 650}); let out='';
  d.on(e => { if (e.type==='text') out+=e.text; });
  for (let i=0;i<sig.length;i+=512) d.process(sig.subarray(i,i+512));
  console.log(wpm, sigma, JSON.stringify(out));
}
