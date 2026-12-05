import { SSTVDecoder, encodeSSTV, SSTV_MODES } from '../js/modes/sstv.js';
import { addNoise, Resampler } from '../js/dsp/dsp.js';
function testImage(W,H){ const a=new Uint8ClampedArray(W*H*4); const bars=[[255,255,255],[255,255,0],[0,255,255],[0,255,0],[255,0,255],[255,0,0],[0,0,255],[0,0,0]];
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const o=(y*W+x)*4; let c; if(y<H/2) c=bars[Math.floor(x/W*8)]; else {const g=x/W*255; c=[g, (y/H)*255, 255-g];} a[o]=c[0];a[o+1]=c[1];a[o+2]=c[2];a[o+3]=255;} return a;}
const only=process.argv[2]?process.argv[2].split(','):Object.keys(SSTV_MODES);
for (const k of only) {
  const m=SSTV_MODES[k], W=m.width, H=m.syncs*m.rowsPerSync, img=testImage(W,H);
  let sig=encodeSSTV(k,img);
  const pre=new Float32Array(6000); let s2=new Float32Array(pre.length+sig.length+12000); s2.set(sig,pre.length); sig=s2;
  // simulate soundcard clock error 0.1 %
  sig=new Resampler(12000,12000*1.001).process(sig);
  sig=addNoise(sig,0.15);
  const d=new SSTVDecoder(12000); let res=null, start=null;
  d.on(e=>{ if(e.type==='done') res=e; if(e.type==='start') start=e; });
  const t=Date.now(); for(let i=0;i<sig.length;i+=1024) d.process(sig.subarray(i,i+1024)); d.stop();
  if(!res){ console.log(k,'NO IMAGE', start); continue; }
  let se=0,n=0; for(let i=0;i<img.length;i+=4){ for(let c=0;c<3;c++){const e=img[i+c]-res.rgba[i+c]; se+=e*e; n++;}}
  const psnr=10*Math.log10(255*255/(se/n));
  console.log(k, res.name, 'rows',res.rows,'/',H,'psnr',psnr.toFixed(1),'slant',res.slantPpm,'ms',Date.now()-t, 'audio s',(sig.length/12000).toFixed(0));
}
