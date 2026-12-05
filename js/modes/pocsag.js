import { Decoder } from './base.js';
import { Lowpass, Biquad } from '../dsp/dsp.js';

const SYNC = 0x7cd215d8, IDLE = 0x7a89c197, GEN = 0x769; // BCH(31,21) generator

function bchSyndrome(cw) { // cw: 32-bit word, bit0 = even parity
  let r = cw >>> 1; // 31-bit codeword
  for (let i = 30; i >= 10; i--) if (r & (1 << i)) r ^= GEN << (i - 10);
  return r & 0x3ff;
}
function parityOk(cw) { let v = cw >>> 0, p = 0; while (v) { p ^= v & 1; v >>>= 1; } return p === 0; }
export function bchFix(cw) {
  cw >>>= 0;
  if (bchSyndrome(cw) === 0) return { cw, errs: parityOk(cw) ? 0 : 1 };
  for (let b = 1; b < 32; b++) { const c = (cw ^ (1 << b)) >>> 0; if (bchSyndrome(c) === 0) return { cw: c, errs: 1 }; }
  return null;
}
export function bchEncode(data21) { // data21: bits 31..11 of codeword (21 bits)
  let r = (data21 << 10) >>> 0;
  for (let i = 30; i >= 10; i--) if (r & (1 << i)) r ^= GEN << (i - 10);
  let cw = (((data21 << 10) | (r & 0x3ff)) << 1) >>> 0;
  if (!parityOk(cw)) cw = (cw | 1) >>> 0;
  return cw;
}
const pop = v => { v >>>= 0; let n = 0; while (v) { n += v & 1; v >>>= 1; } return n; };
const NUM = '0123456789*U -)(';

class Lane { // one baud rate
  constructor(fs, baud, out, edge) {
    this.baud = baud; this.edge = edge; this.out = out; this.step = baud / fs; this.phase = 0; this.last = 0;
    this.lp = new Lowpass(fs, baud * 0.75, 2); this.decay = Math.exp(-1 / (fs * 0.2)); this.dl = new Float32Array(Math.max(2, Math.round(fs / baud / 2))); this.di = 0; this.sh = 0; this.state = 'hunt'; this.inv = false; this.words = []; this.msg = null;
  }
  push(v) {
    v = this.lp.process(v);
    // edge slicer: a level change is a big rise/fall within half a bit. This
    // survives the droop and overshoot of the radio's ~300 Hz audio high-pass.
    this.dl[this.di] = v; this.di = (this.di + 1) % this.dl.length;
    const dv = v - this.dl[this.di];
    this.env = Math.max(Math.abs(dv), (this.env || 0) * this.decay);
    let lvl = this.last;
    if (this.edge) { if (dv > this.env * 0.45) lvl = 1; else if (dv < -this.env * 0.45) lvl = 0; }
    else { // plain level slicer with a little hysteresis
      this.lenv = Math.max(Math.abs(v), (this.lenv || 0) * this.decay);
      if (v > this.lenv * 0.3) lvl = 1; else if (v < -this.lenv * 0.3) lvl = 0;
    }
    if (lvl !== this.last) { this.phase -= (this.phase - 0.5) * 0.3; this.last = lvl; }
    this.phase += this.step;
    if (this.phase >= 1) { this.phase -= 1; this.bit(lvl); }
  }
  bit(b) {
    this.sh = ((this.sh << 1) | b) >>> 0;
    if (this.state === 'hunt') {
      if (pop(this.sh ^ SYNC) <= 2) { this.inv = false; this.start(); }
      else if (pop(this.sh ^ ~SYNC) <= 2) { this.inv = true; this.start(); }
      return;
    }
    if (++this.nb === 32) {
      this.nb = 0; const w = this.inv ? (~this.sh) >>> 0 : this.sh;
      if (this.idx === 16) { // expect next sync
        if (pop(w ^ SYNC) <= 3) { this.idx = 0; return; }
        this.flush(); this.state = 'hunt'; return;
      }
      this.word(w, this.idx++);
    }
  }
  start() { this.state = 'batch'; this.nb = 0; this.idx = 0; }
  word(raw, idx) {
    const fx = bchFix(raw);
    if (!fx) { if (this.msg) this.msg.bad++; return; }
    const cw = fx.cw;
    if (cw === IDLE) { this.flush(); return; }
    if (!(cw & 0x80000000)) { // address
      this.flush();
      const addr = (((cw >>> 13) & 0x3ffff) << 3) | (idx >> 1);
      this.msg = { addr, func: (cw >>> 11) & 3, bits: [], bad: 0, fixed: fx.errs };
    } else if (this.msg) {
      for (let i = 30; i >= 11; i--) this.msg.bits.push((cw >>> i) & 1);
      this.msg.fixed += fx.errs;
    }
  }
  flush() {
    const m = this.msg; this.msg = null; if (!m) return;
    let num = '', alpha = '';
    for (let i = 0; i + 4 <= m.bits.length; i += 4) { let d = 0; for (let k = 0; k < 4; k++) d |= m.bits[i + k] << k; num += NUM[d]; }
    for (let i = 0; i + 7 <= m.bits.length; i += 7) { let c = 0; for (let k = 0; k < 7; k++) c |= m.bits[i + k] << k; if (c >= 32 && c < 127) alpha += String.fromCharCode(c); else if (c === 10 || c === 13) alpha += ' '; }
    this.out({ type: 'page', baud: this.baud, addr: m.addr, func: m.func, numeric: num.trim(), alpha: alpha.replace(/\0/g, '').trim(), bad: m.bad, fixed: m.fixed, tone: m.bits.length === 0, time: Date.now() });
  }
}

export class POCSAGDecoder extends Decoder {
  static defaults = { bauds: [512, 1200, 2400] };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    this.dcb = new Biquad('highpass', this.fs, 5, 0.7);
    this.seen = new Map();
    const out = e => { // two slicers per baud rate: keep the first copy of a page
      const k = `${e.addr}|${e.numeric}|${e.alpha}`, t = this.seen.get(k);
      if (t && e.time - t < 5000) return;
      this.seen.set(k, e.time); if (this.seen.size > 200) this.seen.clear();
      if (e.bad > 2) return;
      this.emit(e);
    };
    this.lanes = this.params.bauds.flatMap(b => [new Lane(this.fs, b, out, false), new Lane(this.fs, b, out, true)]);
  }
  process(x) { for (let i = 0; i < x.length; i++) { const v = this.dcb.process(x[i]); for (const l of this.lanes) l.push(v); } }
}

export function encodePOCSAG(pages, { fs = 12000, baud = 1200, amp = 0.5 } = {}) {
  const bits = [];
  for (let i = 0; i < 576; i++) bits.push(i & 1 ? 0 : 1);
  const words = [];
  for (const p of pages) {
    const frame = p.addr & 7;
    const batch = new Array(16).fill(IDLE);
    let pos = frame * 2;
    batch[pos++] = bchEncode(((p.addr >>> 3) << 2) | (p.func & 3));
    const mb = [];
    if (p.alpha !== undefined) for (const ch of p.alpha) { const c = ch.charCodeAt(0); for (let k = 0; k < 7; k++) mb.push((c >> k) & 1); }
    else for (const ch of p.numeric) { const d = NUM.indexOf(ch); for (let k = 0; k < 4; k++) mb.push((d >> k) & 1); }
    while (mb.length % 20) mb.push(p.alpha !== undefined ? 0 : (mb.length % 4 === 1 ? 0 : 1) ? 1 : 1);
    const all = [...batch.slice(0, pos)];
    for (let i = 0; i < mb.length; i += 20) { let d = 1 << 20; for (let k = 0; k < 20; k++) d |= mb[i + k] << (19 - k); all.push(bchEncode(d)); }
    all.push(IDLE);
    while (all.length % 16) all.push(IDLE);
    for (let i = 0; i < all.length; i += 16) words.push(SYNC, ...all.slice(i, i + 16));
  }
  for (const w of words) for (let i = 31; i >= 0; i--) bits.push((w >>> i) & 1);
  const spb = fs / baud, y = new Float32Array(Math.ceil(bits.length * spb) + fs / 5);
  for (let i = 0; i < bits.length * spb; i++) y[i] = bits[Math.floor(i / spb)] ? -amp : amp;
  return y;
}
