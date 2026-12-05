import { Decoder, cpfsk } from './base.js';
import { Downconverter, MovingAverage, ChannelSquelch } from '../dsp/dsp.js';

const LTRS = ['\0', 'E', '\n', 'A', ' ', 'S', 'I', 'U', '\r', 'D', 'R', 'J', 'N', 'F', 'C', 'K', 'T', 'Z', 'L', 'W', 'H', 'Y', 'P', 'Q', 'O', 'B', 'G', 'FIGS', 'M', 'X', 'V', 'LTRS'];
const FIGS = ['\0', '3', '\n', '-', ' ', '\x07', '8', '7', '\r', '$', '4', "'", ',', '!', ':', '(', '5', '"', ')', '2', '#', '6', '0', '1', '9', '?', '&', 'FIGS', '.', '/', ';', 'LTRS'];

export class RTTYDecoder extends Decoder {
  static defaults = { freq: 1000, shift: 170, baud: 45.45, reverse: false, usos: true, squelch: 0.25, stopBits: 1.5 };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    const p = this.params;
    this.bit = this.fs / p.baud;
    this.dc = new Downconverter(this.fs, p.freq, p.shift / 2 + p.baud, 4);
    this.smooth = new MovingAverage(this.bit * 0.5);
    this.sq = new ChannelSquelch(this.fs, 0.2);
    this.state = 0; this.count = 0; this.markRun = 0; this.bits = 0; this.nbit = 0;
    this.figs = false; this.tick = 0; this.ptot = 0;
  }
  markers() {
    const p = this.params, m = p.freq + (p.reverse ? -1 : 1) * p.shift / 2, s = p.freq - (p.reverse ? -1 : 1) * p.shift / 2;
    return [{ f: m, kind: 'mark', label: 'M' }, { f: s, kind: 'space', label: 'S' }];
  }
  process(x) {
    const p = this.params, half = p.shift / 2, sign = p.reverse ? -1 : 1;
    for (let n = 0; n < x.length; n++) {
      const z = this.dc.mix(x[n]);
      const q = this.sq.push(z[0] * z[0] + z[1] * z[1], 2 * x[n] * x[n]);
      const v = this.smooth.process(sign * this.dc.discriminate(z[0], z[1]) / half);
      const open = q > p.squelch;
      this.step(open ? v : 1);
      if ((++this.tick % 1200) === 0) this.emit({ type: 'stat', quality: q, open });
    }
  }
  step(v) {
    const B = this.bit;
    switch (this.state) {
      case 0: // idle, waiting for mark->space edge
        if (v > 0) this.markRun++;
        else if (this.markRun > B * 0.5) { this.state = 1; this.count = 0; }
        else this.markRun = 0;
        break;
      case 1: { // inside a character, count samples since start edge
        this.count++;
        if (Math.abs(this.count - B * 0.5) < 0.5) { if (v > 0) { this.state = 0; this.markRun = 0; } this.bits = 0; this.nbit = 0; }
        else if (this.nbit < 5 && Math.abs(this.count - B * (1.5 + this.nbit)) < 0.5) {
          if (v > 0) this.bits |= 1 << this.nbit;
          this.nbit++;
        } else if (this.nbit === 5 && Math.abs(this.count - B * 6.5) < 0.5) {
          if (v > 0) this.char(this.bits); // valid stop bit
          this.state = 0; this.markRun = B; // stop bit was mark: ready for next start
        }
        break;
      }
    }
  }
  char(c) {
    const p = this.params;
    if (c === 27) { this.figs = true; return; }
    if (c === 31) { this.figs = false; return; }
    let ch = (this.figs ? FIGS : LTRS)[c];
    if (c === 4 && p.usos) this.figs = false;
    if (ch === '\0' || ch === '\r') return;
    this.emit({ type: 'text', text: ch });
  }
}

export function encodeRTTY(text, { fs = 12000, freq = 1000, shift = 170, baud = 45.45, reverse = false, stopBits = 1.5 } = {}) {
  const mark = freq + (reverse ? -1 : 1) * shift / 2, space = freq - (reverse ? -1 : 1) * shift / 2, T = 1 / baud;
  const seg = [[mark, 0.5]];
  let figs = null;
  const sendCode = c => { seg.push([space, T]); for (let i = 0; i < 5; i++) seg.push([(c >> i) & 1 ? mark : space, T]); seg.push([mark, T * stopBits]); };
  sendCode(31); sendCode(31);
  for (const raw of text.toUpperCase()) {
    const ch = raw === '\n' ? '\n' : raw;
    if (ch === '\n') { sendCode(8); sendCode(2); continue; }
    let li = LTRS.indexOf(ch), fi = FIGS.indexOf(ch);
    if (ch === ' ') { sendCode(4); if (figs) figs = false; continue; }
    if (li >= 0 && li !== 27 && li !== 31) { if (figs !== false) { sendCode(31); figs = false; } sendCode(li); }
    else if (fi >= 0) { if (figs !== true) { sendCode(27); figs = true; } sendCode(fi); }
  }
  sendCode(31); seg.push([mark, 0.5]);
  return cpfsk(fs, seg, 0.7);
}
