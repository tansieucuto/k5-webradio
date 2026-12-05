import { AFSKDecoder, encodeAFSK, buildAX25 } from '../js/modes/afsk.js';
import { addNoise, Biquad } from '../js/dsp/dsp.js';
const infos=['!1046.50N/10640.20E>K5 web test','`3Q^l "j/]"4)}Mic-E test','=/5L!!<*e7>7P[ compressed', ':XV9ABC   :hello{1'];
for (const [cfg,sigma,deemph] of [[{},0.05,false],[{},0.0,true],[{},0.3,false],[{},0.5,false],[{},0.15,true],[{baud:300,mark:1600,space:1800},0.3,false]]) {
  let parts=[]; for (const info of infos) parts.push(encodeAFSK(buildAX25({src:'XV9ABC-9',dest: info[0]==='`'?'S32U6T':'APZK5W',info}),cfg), new Float32Array(3000));
  let n=0; for(const p of parts) n+=p.length; let sig=new Float32Array(n), o=0; for(const p of parts){sig.set(p,o);o+=p.length;}
  if (deemph) { let y=0; const a=1-Math.exp(-2*Math.PI*400/12000); sig=sig.map(v=>(y+=(v-y)*a)*3); }
  sig=addNoise(sig,sigma);
  const d=new AFSKDecoder(12000,cfg); const got=[];
  d.on(e=>{ if(e.type==='packet') got.push(e.packet.tnc2+'  '+JSON.stringify(e.packet.aprs)); });
  for (let i=0;i<sig.length;i+=256) d.process(sig.subarray(i,i+256));
  console.log(JSON.stringify(cfg), sigma, deemph, got.length); got.forEach(g=>console.log('  ',g));
}
