import { Decoder, shapedTone, concat } from './base.js';
import { Downconverter } from '../dsp/dsp.js';

export const MORSE = {
  'A': '.-', 'B': '-...', 'C': '-.-.', 'D': '-..', 'E': '.', 'F': '..-.', 'G': '--.', 'H': '....', 'I': '..', 'J': '.---',
  'K': '-.-', 'L': '.-..', 'M': '--', 'N': '-.', 'O': '---', 'P': '.--.', 'Q': '--.-', 'R': '.-.', 'S': '...', 'T': '-',
  'U': '..-', 'V': '...-', 'W': '.--', 'X': '-..-', 'Y': '-.--', 'Z': '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '/': '-..-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '(': '-.--.', ')': '-.--.-',
  '"': '.-..-.', "'": '.----.', ':': '---...', ';': '-.-.-.', '@': '.--.-.', '!': '-.-.--', '&': '.-...',
  '<SK>': '...-.-', '<AS>': '.-...', '<KA>': '-.-.-', '<SOS>': '...---...', '<HH>': '........'
};
const DECODE = {};
for (const [k, v] of Object.entries(MORSE)) if (!(v in DECODE)) DECODE[v] = k;
DECODE['.-...'] = '&'; DECODE['-.--.'] = '('; // KN shows as (

export class CWDecoder extends Decoder {
  static defaults = { freq: 700, bandwidth: 150, minSnr: 4 };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    const p = this.params;
    this.dc = new Downconverter(this.fs, p.freq, p.bandwidth / 2, 4);
    this.dec = Math.round(this.fs / 1000); // 1 ms envelope ticks
    this.acc = 0; this.accN = 0;
    this.sig = 1e-6; this.noise = 1e-6; this.key = false; this.sm = [0, 0, 0, 0]; this.smi = 0;
    this.run = 0; // ms in current state
    this.shortAvg = 60; this.longAvg = 180;
    this.sym = ''; this.spaced = true; this.idle = 0;
  }
  markers() { const p = this.params; return [{ f: p.freq, kind: 'center', label: 'CW' }, { f: p.freq - p.bandwidth / 2, kind: 'edge' }, { f: p.freq + p.bandwidth / 2, kind: 'edge' }]; }
  get dot() { return this.shortAvg; }
  process(x) {
    for (let n = 0; n < x.length; n++) {
      const z = this.dc.mix(x[n]);
      this.acc += Math.hypot(z[0], z[1]);
      if (++this.accN >= this.dec) { this.tick(this.acc / this.accN); this.acc = 0; this.accN = 0; }
    }
  }
  tick(e0) {
    // 4 ms smoothing, then two-level (mark/space) trackers, 1 ms per tick
    this.sm[this.smi++ & 3] = e0;
    const e = (this.sm[0] + this.sm[1] + this.sm[2] + this.sm[3]) / 4;
    if (this.key) this.sig += (e - this.sig) * 0.02;
    else this.noise += (e - this.noise) * (e < this.noise ? 0.05 : 0.005);
    if (e > this.sig) this.sig += (e - this.sig) * 0.1;
    this.sig = Math.max(this.sig * 0.9997, this.noise * 1.5);
    this.peak = this.sig; this.floor = this.noise;
    const thr = this.noise + (this.sig - this.noise) * 0.5;
    const snrOk = this.sig > this.noise * this.params.minSnr;
    const on = snrOk && (this.key ? e > thr * 0.85 : e > thr * 1.15);
    if (on !== this.key) {
      if (this.key) this.markEnded(this.run); else this.spaceEnded(this.run);
      this.key = on; this.run = 0;
    }
    this.run++;
    if (!this.key) this.checkSpace(this.run);
    if ((++this.idle & 255) === 0) this.emit({ type: 'stat', wpm: Math.round(1200 / this.dot), snr: 20 * Math.log10(this.peak / (this.floor + 1e-9)), key: this.key });
  }
  markEnded(ms) {
    if (ms < Math.max(6, this.dot * 0.3)) return; // glitch
    const mid = (this.shortAvg + this.longAvg) / 2;
    if (ms < mid) { this.sym += '.'; this.shortAvg += (ms - this.shortAvg) * 0.25; }
    else { this.sym += '-'; this.longAvg += (ms - this.longAvg) * 0.25; }
    // keep the two clusters sane (dash ~ 3 dots)
    this.shortAvg = Math.min(Math.max(this.shortAvg, 12), 400);
    if (this.longAvg < this.shortAvg * 2) this.longAvg = this.shortAvg * 2;
    if (this.longAvg > this.shortAvg * 5) this.longAvg = this.shortAvg * 5;
    this.spaced = false;
  }
  spaceEnded(_ms) {}
  checkSpace(ms) {
    if (this.sym && ms > this.dot * 2) {
      const ch = DECODE[this.sym] ?? (this.sym.length > 7 ? '' : '*');
      this.sym = '';
      if (ch) this.emit({ type: 'text', text: ch });
    }
    if (!this.spaced && !this.sym && ms > this.dot * 5) { this.spaced = true; this.emit({ type: 'text', text: ' ' }); }
  }
}

export function encodeCW(text, { fs = 12000, freq = 700, wpm = 20, amp = 0.8 } = {}) {
  const dot = 1.2 / wpm;
  const parts = [new Float32Array(Math.round(fs * 0.2))];
  const gap = s => new Float32Array(Math.round(fs * s));
  const tokens = text.toUpperCase().match(/<[A-Z]+>|./gs) || [];
  for (const t of tokens) {
    if (t === ' ' || t === '\n') { parts.push(gap(dot * 4)); continue; }
    const code = MORSE[t]; if (!code) continue;
    for (const c of code) { parts.push(shapedTone(fs, freq, c === '.' ? dot : dot * 3, 0.005)); parts.push(gap(dot)); }
    parts.push(gap(dot * 2));
  }
  parts.push(gap(0.2));
  const y = concat(parts); for (let i = 0; i < y.length; i++) y[i] *= amp; return y;
}
