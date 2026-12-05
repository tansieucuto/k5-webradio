import { encodeFT8, decodeFT8, encodeFT4, decodeFT4 } from '../js/vendor/ft8ts.mjs';
import { addNoise } from '../js/dsp/dsp.js';
const slot=new Float32Array(12000*15);
const a=encodeFT8('CQ XV9ABC OK30',{sampleRate:12000,baseFrequency:1200}), b=encodeFT8('XV9ABC JA1XYZ PM95',{sampleRate:12000,baseFrequency:800});
for(let i=0;i<a.length;i++){ slot[i+6000]+=a[i]*0.1; slot[i+6000]+=b[i]*0.05; }
let t=Date.now(); console.log(decodeFT8(addNoise(slot,0.3),{sampleRate:12000}).map(d=>`${d.freq.toFixed(0)} ${d.snr} ${d.dt.toFixed(1)} ${d.msg}`), Date.now()-t,'ms');
const s4=new Float32Array(12000*7.5); const c=encodeFT4('CQ XV9ABC OK30',{sampleRate:12000,baseFrequency:1500}); for(let i=0;i<c.length;i++) s4[i+6000]=c[i]*0.1;
t=Date.now(); console.log(decodeFT4(addNoise(s4,0.2),{sampleRate:12000}).map(d=>d.msg), Date.now()-t,'ms');
