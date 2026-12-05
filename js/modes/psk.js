import { Decoder, concat } from './base.js';
import { Downconverter, ChannelSquelch } from '../dsp/dsp.js';

// PSK31 varicode, index = ASCII code (from the published G3PLX table).
export const VARICODE = ['1010101011','1011011011','1011101101','1101110111','1011101011','1101011111','1011101111','1011111101','1011111111','11101111','11101','1101101111','1011011101','11111','1101110101','1110101011','1011110111','1011110101','1110101101','1110101111','1101011011','1101101011','1101101101','1101010111','1101111011','1101111101','1110110111','1101010101','1101011101','1110111011','1011111011','1101111111','1','111111111','101011111','111110101','111011011','1011010101','1010111011','101111111','11111011','11110111','101101111','111011111','1110101','110101','1010111','110101111','10110111','10111101','11101101','11111111','101110111','101011011','101101011','110101101','110101011','110110111','11110101','110111101','111101101','1010101','111010111','1010101111','1010111101','1111101','11101011','10101101','10110101','1110111','11011011','11111101','101010101','1111111','111111101','101111101','11010111','10111011','11011101','10101011','11010101','111011101','10101111','1101111','1101101','101010111','110110101','101011101','101110101','101111011','1010101101','111110111','111101111','111111011','1010111111','101101101','1011011111','1011','1011111','101111','101101','11','111101','1011011','101011','1101','111101011','10111111','11011','111011','1111','111','111111','110111111','10101','10111','101','110111','1111011','1101011','11011111','1011101','111010101','1010110111','110111011','1010110101','1011010111','1110110101'];
const VDEC = new Map(VARICODE.map((c, i) => [parseInt(c, 2), i]));

export class PSKDecoder extends Decoder {
  static defaults = { freq: 1000, baud: 31.25, afc: true, squelch: 0.35 };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    const p = this.params;
    this.sps = this.fs / p.baud;               // samples per symbol (384 for PSK31 @12k)
    this.decim = Math.max(1, Math.round(this.sps / 16));
    this.bins = Math.round(this.sps / this.decim);
    this.f = p.freq;
    this.dc = new Downconverter(this.fs, this.f, p.baud * 1.1, 4);
    this.sq = new ChannelSquelch(this.fs, 0.3);
    this.amp = new Float32Array(this.bins); this.bre = new Float32Array(this.bins); this.bim = new Float32Array(this.bins);
    this.ph = 0; this.di = 0; this.ar = 0; this.ai = 0;
    this.pr = 1; this.pi = 0; this.shreg = 0; this.quality = 0; this.tick = 0;
  }
  markers() { return [{ f: this.f, kind: 'center', label: 'PSK' }, { f: this.f - this.params.baud / 2, kind: 'edge' }, { f: this.f + this.params.baud / 2, kind: 'edge' }]; }
  process(x) {
    for (let n = 0; n < x.length; n++) {
      const z = this.dc.mix(x[n]);
      const q = this.sq.push(z[0] * z[0] + z[1] * z[1], 2 * x[n] * x[n]);
      this.ar += z[0]; this.ai += z[1];
      if (++this.di < this.decim) continue;
      this.di = 0;
      const re = this.ar / this.decim, im = this.ai / this.decim; this.ar = this.ai = 0;
      // symbol timing: leaky average of the envelope at each sub-symbol phase
      const mag = Math.hypot(re, im);
      // squared-signal frequency estimator (removes BPSK modulation), used for AFC
      const sr = re * re - im * im, si = 2 * re * im;
      this.fr = (this.fr || 0) * 0.98 + (sr * (this.sr0 || 0) + si * (this.si0 || 0));
      this.fi = (this.fi || 0) * 0.98 + (si * (this.sr0 || 0) - sr * (this.si0 || 0));
      this.sr0 = sr; this.si0 = si; this.lastQ = q;
      this.amp[this.ph] = this.amp[this.ph] * 0.97 + mag * 0.03;
      this.bre[this.ph] = re; this.bim[this.ph] = im;
      if (++this.ph >= this.bins) {
        // one decision per symbol window, taken at the envelope maximum
        this.ph = 0;
        let best = 0; for (let k = 1; k < this.bins; k++) if (this.amp[k] > this.amp[best]) best = k;
        this.symbol(this.bre[best], this.bim[best], q);
      }
    }
  }
  symbol(re, im, q) {
    const p = this.params;
    const dr = re * this.pr + im * this.pi, di = im * this.pr - re * this.pi; // z * conj(prev)
    this.pr = re; this.pi = im;
    const ang = Math.atan2(di, dr);
    const bit = dr > 0 ? 1 : 0;
    // BPSK: fold the phase difference to +-90deg, use it for quality and AFC
    let e = ang; if (e > Math.PI / 2) e -= Math.PI; else if (e < -Math.PI / 2) e += Math.PI;
    this.quality = this.quality * 0.9 + Math.cos(2 * e) * 0.1;
    const open = q > p.squelch * 0.3 && this.quality > p.squelch;
    if (p.afc && q > p.squelch * 0.3) {
      const rate = this.fs / this.decim;
      const ferr = Math.atan2(this.fi, this.fr) / 2 / (2 * Math.PI) * rate; // Hz
      this.f += ferr * 0.15;
      if (Math.abs(this.f - p.freq) > Math.max(25, p.baud)) this.f = p.freq; // do not run away
      this.dc.setFreq(this.f);
    }
    if ((++this.tick & 7) === 0) this.emit({ type: 'stat', quality: Math.max(0, this.quality), freq: this.f, open });
    this.shreg = (this.shreg << 1) | bit;
    if ((this.shreg & 3) === 0) {
      const code = this.shreg >> 2;
      if (code && open) {
        const c = VDEC.get(code);
        if (c !== undefined && (c >= 32 || c === 10)) this.emit({ type: 'text', text: String.fromCharCode(c) });
      }
      this.shreg = 0;
    } else if (this.shreg > 0xfffff) this.shreg = 0;
  }
  // Let the UI move the tracked frequency (click on waterfall).
  setParams(p) { super.setParams(p); }
}

export function encodePSK(text, { fs = 12000, freq = 1000, baud = 31.25, amp = 0.7 } = {}) {
  const bits = [];
  for (let i = 0; i < 32; i++) bits.push(0);
  for (const ch of text) { const c = ch.charCodeAt(0); if (c < 128) { for (const b of VARICODE[c]) bits.push(+b); bits.push(0, 0); } }
  for (let i = 0; i < 32; i++) bits.push(1);
  const sps = Math.round(fs / baud);
  const y = new Float32Array(bits.length * sps + fs / 4);
  let sign = 1, n = 0;
  const w = 2 * Math.PI * freq / fs;
  for (const b of bits) {
    const ns = b ? sign : -sign;
    for (let i = 0; i < sps; i++, n++) {
      const a = ns === sign ? sign : sign * Math.cos(Math.PI * i / sps);
      y[n] = amp * a * Math.cos(w * n);
    }
    sign = ns;
  }
  // fade out
  return concat([y.subarray(0, n)]);
}
