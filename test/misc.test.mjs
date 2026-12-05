import { DTMFDecoder, encodeDTMF } from '../js/modes/misc.js';
import { POCSAGDecoder, encodePOCSAG } from '../js/modes/pocsag.js';
import { addNoise, Biquad } from '../js/dsp/dsp.js';
{ const s=addNoise(encodeDTMF('0123456789*#ABCD112233'),0.05); const d=new DTMFDecoder(12000); let o=''; d.on(e=>{if(e.type==='text')o+=e.text;}); d.process(s); console.log('DTMF',o); }
for (const baud of [512,1200,2400]) {
  let s=encodePOCSAG([{addr:1234567,func:3,alpha:'XIN CHAO K5 TEST'},{addr:42,func:0,numeric:'0901234567'}],{baud});
  const hp=new Biquad('highpass',12000,300,0.7), lp=new Biquad('lowpass',12000,3000,0.7); s=s.map(v=>lp.process(hp.process(v))); s=addNoise(s,0.05);
  const d=new POCSAGDecoder(12000); const got=[]; d.on(e=>{if(e.type==='page')got.push(`${e.baud} ${e.addr} f${e.func} num=${e.numeric} alpha=${e.alpha} bad=${e.bad} fix=${e.fixed}`);});
  for(let i=0;i<s.length;i+=500) d.process(s.subarray(i,i+500)); console.log(baud, got);
}
