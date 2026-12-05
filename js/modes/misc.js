import { Decoder, shapedTone, concat } from './base.js';
import { Goertzel, Downconverter } from '../dsp/dsp.js';

// ---- DTMF ------------------------------------------------------------------
const ROWS = [697, 770, 852, 941], COLS = [1209, 1336, 1477, 1633];
const KEYS = ['123A', '456B', '789C', '*0#D'];

export class DTMFDecoder extends Decoder {
  static defaults = {};
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    this.N = Math.round(this.fs * 0.025);
    this.g = [...ROWS, ...COLS].map(f => new Goertzel(this.fs, f, this.N));
    this.e = 0; this.n = 0; this.prev = ''; this.cur = ''; this.count = 0;
  }
  markers() { return [...ROWS, ...COLS].map(f => ({ f, kind: 'edge', label: '' })); }
  process(x) {
    for (let i = 0; i < x.length; i++) {
      const v = x[i]; this.e += v * v;
      for (const g of this.g) g.push(v);
      if (++this.n < this.N) continue;
      const p = this.g.map(g => g.power()); const tot = this.e * this.N / 2 + 1e-12;
      for (const g of this.g) g.reset(); this.e = 0; this.n = 0;
      const ri = [0, 1, 2, 3].reduce((a, b) => p[b] > p[a] ? b : a), ci = [4, 5, 6, 7].reduce((a, b) => p[b] > p[a] ? b : a);
      let ok = (p[ri] + p[ci]) / tot > 0.55;
      for (let k = 0; k < 4; k++) if (k !== ri && p[k] * 6 > p[ri]) ok = false;
      for (let k = 4; k < 8; k++) if (k !== ci && p[k] * 6 > p[ci]) ok = false;
      const tw = p[ri] / (p[ci] + 1e-12); if (tw > 7 || tw < 1 / 7) ok = false;
      const key = ok ? KEYS[ri][ci - 4] : '';
      if (key === this.cur) this.count++; else { this.cur = key; this.count = 1; }
      if (this.count === 2 && key && key !== this.prev) this.emit({ type: 'text', text: key });
      if (this.count >= 2) this.prev = this.cur;
    }
  }
}

export function encodeDTMF(digits, { fs = 12000, onMs = 90, offMs = 70, amp = 0.35 } = {}) {
  const parts = [new Float32Array(Math.round(fs * 0.1))];
  for (const d of digits.toUpperCase()) {
    const r = KEYS.findIndex(k => k.includes(d)); if (r < 0) continue;
    const c = KEYS[r].indexOf(d);
    const a = shapedTone(fs, ROWS[r], onMs / 1000, 0.003), b = shapedTone(fs, COLS[c], onMs / 1000, 0.003);
    for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) * amp;
    parts.push(a, new Float32Array(Math.round(fs * offMs / 1000)));
  }
  return concat(parts);
}

// ---- Feld Hell (receive only): emits columns of 14 pixels --------------------
export class HellDecoder extends Decoder {
  static defaults = { freq: 1000, baud: 122.5 };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    const p = this.params;
    this.dc = new Downconverter(this.fs, p.freq, p.baud * 1.2, 4);
    this.spp = this.fs / p.baud; this.acc = 0; this.k = 0; this.t = 0; this.col = new Float32Array(14); this.pix = 0; this.peak = 1e-6;
  }
  markers() { const p = this.params; return [{ f: p.freq, kind: 'center', label: 'Hell' }, { f: p.freq - 120, kind: 'edge' }, { f: p.freq + 120, kind: 'edge' }]; }
  process(x) {
    for (let i = 0; i < x.length; i++) {
      const z = this.dc.mix(x[i]); this.acc += Math.hypot(z[0], z[1]); this.k++;
      if (++this.t < this.spp) continue;
      this.t -= this.spp;
      const v = this.acc / this.k; this.acc = 0; this.k = 0;
      this.peak = Math.max(v, this.peak * 0.995);
      this.col[13 - this.pix] = Math.min(1, v / this.peak);
      if (++this.pix === 14) { this.pix = 0; this.emit({ type: 'hellcol', col: Float32Array.from(this.col) }); }
    }
  }
}
