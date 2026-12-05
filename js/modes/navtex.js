import { T } from '../i18n.js';
import { Decoder, cpfsk } from './base.js';
import { Downconverter, MovingAverage, ChannelSquelch } from '../dsp/dsp.js';

// CCIR 476 (SITOR) code tables, 7-bit codes with exactly four 1 bits.
const L = {}, F = {};
const TBL = [
  [0x17, 'J', "'"], [0x1b, 'F', '!'], [0x1d, 'C', ':'], [0x1e, 'K', '('], [0x27, 'W', '2'], [0x2b, 'Y', '6'], [0x2d, 'P', '0'], [0x2e, 'Q', '1'],
  [0x35, 'G', '&'], [0x39, 'M', '.'], [0x3a, 'X', '/'], [0x3c, 'V', ';'], [0x47, 'A', '-'], [0x4b, 'S', '\x07'], [0x4d, 'I', '8'], [0x4e, 'U', '7'],
  [0x53, 'D', '$'], [0x55, 'R', '4'], [0x56, 'E', '3'], [0x59, 'N', ','], [0x5c, ' ', ' '], [0x63, 'Z', '"'], [0x65, 'L', ')'], [0x69, 'H', '#'],
  [0x6c, '\n', '\n'], [0x71, 'O', '9'], [0x72, 'B', '?'], [0x74, 'T', '5'], [0x78, '\r', '\r']
];
for (const [c, l, f] of TBL) { L[c] = l; F[c] = f; }
export const C_LTRS = 0x5a, C_FIGS = 0x36, C_ALPHA = 0x0f, C_BETA = 0x33, C_REP = 0x66, C_C32 = 0x6a;
const pop = v => { let n = 0; while (v) { n++; v &= v - 1; } return n; };

export const NAVTEX_SUBJECTS = {
  A: T('Cảnh báo hàng hải'), B: T('Cảnh báo khí tượng'), C: T('Báo cáo băng'), D: T('Tìm kiếm cứu nạn'), E: T('Dự báo thời tiết'), F: T('Hoa tiêu'),
  G: 'AIS', H: 'LORAN', J: 'GNSS', K: T('Hỗ trợ hàng hải khác'), L: T('Cảnh báo hàng hải (bổ sung)'), V: T('Thông báo đặc biệt'), Z: T('Không có tin')
};

export class NavtexDecoder extends Decoder {
  static defaults = { freq: 1000, shift: 170, baud: 100 };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    const p = this.params;
    this.dc = new Downconverter(this.fs, p.freq, p.shift / 2 + p.baud, 4);
    this.sm = new MovingAverage(this.fs / p.baud * 0.6);
    this.sq = new ChannelSquelch(this.fs, 0.3);
    this.step = p.baud / this.fs; this.phase = 0; this.last = 0; this.zr = 0; this.zi = 0;
    this.bits = []; this.base = 0; // absolute index of bits[0]
    this.lock = null; this.codes = new Map(); this.lastOut = -1; this.figs = false; this.tick = 0; this.lastEval = 0; this.line = '';
  }
  markers() { const p = this.params; return [{ f: p.freq + p.shift / 2, kind: 'mark', label: 'B' }, { f: p.freq - p.shift / 2, kind: 'space', label: 'Y' }]; }
  process(x) {
    for (let n = 0; n < x.length; n++) {
      const z = this.dc.mix(x[n]);
      const q = this.sq.push(z[0] * z[0] + z[1] * z[1], 2 * x[n] * x[n]);
      const r = z[0] * this.zr + z[1] * this.zi, i = z[1] * this.zr - z[0] * this.zi;
      this.zr = z[0]; this.zi = z[1];
      const v = this.sm.process(i / (Math.hypot(r, i) + 1e-12));
      const lvl = v > 0 ? 1 : 0;
      if (lvl !== this.last) { this.phase -= (this.phase - 0.5) * 0.2; this.last = lvl; }
      this.phase += this.step;
      if (this.phase >= 1) { this.phase -= 1; this.bit(lvl); }
      if ((++this.tick % 1200) === 0) this.emit({ type: 'stat', quality: q, locked: !!this.lock });
    }
  }
  bit(b) {
    this.bits.push(b);
    const abs = this.base + this.bits.length - 1;
    if (this.bits.length > 3000) { const drop = 1500; this.bits.splice(0, drop); this.base += drop; }
    if (abs - this.lastEval >= 70) { this.lastEval = abs; this.evaluate(abs); }
    if (!this.lock) return;
    const { offset } = this.lock;
    if ((abs - offset) % 7 === 6) {
      const s = (abs - offset - 6) / 7;
      this.codes.set(s, this.codeAt(s));
      this.codes.delete(s - 40);
      if ((s & 1) === this.lock.parity) this.output(s);
    }
  }
  codeAt(slot) {
    const start = this.lock.offset + slot * 7 - this.base;
    let c = 0;
    for (let i = 0; i < 7; i++) { const b = this.bits[start + i] ?? 0; if (b ^ this.lock.inv) c |= 1 << i; }
    return c;
  }
  // Find bit alignment, polarity and which slots are the repeated copies.
  evaluate(abs) {
    const n = Math.min(this.bits.length, 7 * 80);
    if (n < 7 * 30) return;
    let best = null;
    for (let off = 0; off < 7; off++) for (let inv = 0; inv < 2; inv++) {
      const codes = [];
      const first = this.base + this.bits.length - n;
      let startAbs = first + ((off - first) % 7 + 7) % 7;
      for (let a = startAbs; a + 7 <= this.base + this.bits.length; a += 7) {
        let c = 0; for (let i = 0; i < 7; i++) if (this.bits[a - this.base + i] ^ inv) c |= 1 << i;
        codes.push(c);
      }
      let valid = 0; for (const c of codes) if (pop(c) === 4) valid++;
      const m = [0, 0], rep = [0, 0], s0 = Math.round((startAbs - off) / 7);
      for (let k = 0; k < codes.length; k++) {
        const par = (s0 + k) & 1;
        if (codes[k] === C_REP) rep[par]++;
        if (k >= 5 && codes[k] === codes[k - 5] && pop(codes[k]) === 4 && codes[k] !== C_ALPHA && codes[k] !== C_REP) m[par]++;
      }
      const score = valid / codes.length;
      // output slots carry the second copy; "rep" phasing sits in the first-copy slots
      let parity = m[1] > m[0] ? 1 : 0, sure = m[0] + m[1] >= 3;
      if (!sure && rep[0] + rep[1] >= 2) { parity = rep[0] > rep[1] ? 1 : 0; sure = true; }
      if (!best || score > best.score) best = { offset: off, inv, score, parity, sure, m };
    }
    if (best.score > 0.75) {
      if (!this.lock || this.lock.offset !== best.offset || this.lock.inv !== best.inv) { this.codes.clear(); this.lastOut = -1; }
      // keep the previous parity choice unless the evidence is clear
      if (this.lock && !best.sure) best.parity = this.lock.parity;
      // normalize offset so slot numbers are consistent: slot = (abs - offset)/7
      this.lock = best;
    } else if (best.score < 0.5) this.lock = null;
  }
  output(s) {
    if (s <= this.lastOut) return;
    this.lastOut = s;
    let c = this.codes.get(s);
    const early = this.codes.get(s - 5);
    if (pop(c) !== 4 && early !== undefined && pop(early) === 4) c = early;
    if (c === C_ALPHA || c === C_REP || c === C_BETA || c === C_C32) return;
    if (c === C_LTRS) { this.figs = false; return; }
    if (c === C_FIGS) { this.figs = true; return; }
    const ch = pop(c) === 4 ? (this.figs ? F[c] : L[c]) : '_';
    if (ch === undefined || ch === '\r') return;
    this.emit({ type: 'text', text: ch === '\x07' ? '' : ch });
    this.line += ch;
    if (this.line.length > 60) this.line = this.line.slice(-60);
    const m = this.line.match(/ZCZC ([A-Z])([A-Z])(\d\d)/);
    if (m) { this.emit({ type: 'header', station: m[1], subject: m[2], number: m[3], subjectName: NAVTEX_SUBJECTS[m[2]] || '' }); this.line = ''; }
  }
}

export function encodeNavtex(text, { fs = 12000, freq = 1000, shift = 170, phasing = 12 } = {}) {
  const inv = {};
  for (const [c, l, f] of TBL) { if (!(l in inv)) inv[l] = { c, figs: false }; }
  const figInv = {}; for (const [c, , f] of TBL) if (!(f in figInv)) figInv[f] = c;
  const M = []; let figs = false;
  for (const ch of text.toUpperCase().replace(/\n/g, '\r\n')) {
    if (inv[ch] && (!figs || ch === ' ' || ch === '\n' || ch === '\r' || !figInv[ch])) { if (figs && !(ch === ' ' || ch === '\r' || ch === '\n')) { M.push(C_LTRS); figs = false; } M.push(inv[ch].c); }
    else if (figInv[ch] !== undefined) { if (!figs) { M.push(C_FIGS); figs = true; } M.push(figInv[ch]); }
  }
  const slots = [];
  const N = phasing + M.length + 3;
  for (let n = 0; n < N; n++) {
    slots.push(n < phasing ? C_REP : (M[n - phasing] ?? C_ALPHA));
    slots.push(n < phasing + 2 ? C_ALPHA : (M[n - phasing - 2] ?? C_ALPHA));
  }
  const seg = [[freq + shift / 2, 0.3]];
  for (const c of slots) for (let i = 0; i < 7; i++) seg.push([(c >> i) & 1 ? freq + shift / 2 : freq - shift / 2, 0.01]);
  seg.push([freq + shift / 2, 0.3]);
  return cpfsk(fs, seg, 0.7);
}
