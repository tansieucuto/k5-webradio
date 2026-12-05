import { Decoder, cpfsk } from './base.js';
import { Downconverter, MovingAverage, ChannelSquelch } from '../dsp/dsp.js';

// ---- AX.25 helpers ---------------------------------------------------------
export function crc16x25(bytes, len = bytes.length) {
  let crc = 0xffff;
  for (let i = 0; i < len; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return (crc ^ 0xffff) & 0xffff;
}

function parseAddr(b, o) {
  let call = '';
  for (let i = 0; i < 6; i++) { const c = b[o + i] >> 1; if (c !== 32) call += String.fromCharCode(c); }
  const ssid = (b[o + 6] >> 1) & 15;
  return { call: ssid ? `${call}-${ssid}` : call, last: (b[o + 6] & 1) === 1, h: (b[o + 6] & 0x80) !== 0 };
}

export function parseAX25(frame) {
  if (frame.length < 16) return null;
  const addrs = [];
  let o = 0;
  while (o + 7 <= frame.length) { const a = parseAddr(frame, o); addrs.push(a); o += 7; if (a.last) break; if (addrs.length > 10) return null; }
  if (addrs.length < 2 || o + 2 > frame.length) return null;
  const ctrl = frame[o], pid = frame[o + 1];
  const info = String.fromCharCode(...frame.subarray(o + 2));
  const [dest, src, ...digis] = addrs;
  const path = digis.map(d => d.call + (d.h ? '*' : ''));
  const tnc2 = `${src.call}>${dest.call}${path.length ? ',' + path.join(',') : ''}:${info}`;
  return { src: src.call, dest: dest.call, path, ctrl, pid, info, tnc2, aprs: parseAPRS(dest.call, info) };
}

// Minimal APRS position parser: uncompressed, compressed and Mic-E.
export function parseAPRS(dest, info) {
  try {
    const t = info[0];
    if ("!=/@".includes(t)) {
      let s = info.slice(1);
      if (t === '/' || t === '@') s = s.slice(7);
      const m = s.match(/^(\d{2})([\d ]{2}\.[\d ]{2})([NS])(.)(\d{3})([\d ]{2}\.[\d ]{2})([EW])(.)(.*)$/s);
      if (m) {
        const lat = (+m[1] + parseFloat(m[2].replace(/ /g, '0')) / 60) * (m[3] === 'S' ? -1 : 1);
        const lon = (+m[5] + parseFloat(m[6].replace(/ /g, '0')) / 60) * (m[7] === 'W' ? -1 : 1);
        return { kind: 'pos', lat, lon, symbol: m[4] + m[8], comment: m[9] };
      }
      if (s.length >= 13 && /[\/\\A-Za-j]/.test(s[0])) {
        const b91 = str => [...str].reduce((a, c) => a * 91 + c.charCodeAt(0) - 33, 0);
        const lat = 90 - b91(s.slice(1, 5)) / 380926, lon = -180 + b91(s.slice(5, 9)) / 190463;
        if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { kind: 'pos', lat, lon, symbol: s[0] + s[9], comment: s.slice(13) };
      }
    }
    if ((t === '`' || t === "'") && dest.length >= 6 && info.length >= 9) {
      const d = dest.split('-')[0];
      const digit = c => { const x = c.charCodeAt(0); if (x >= 48 && x <= 57) return x - 48; if (x >= 65 && x <= 74) return x - 65; if (x >= 80 && x <= 89) return x - 80; return 0; };
      const hi = c => c >= 'P' && c <= 'Z';
      const latDeg = digit(d[0]) * 10 + digit(d[1]);
      const latMin = digit(d[2]) * 10 + digit(d[3]) + (digit(d[4]) * 10 + digit(d[5])) / 100;
      let lat = latDeg + latMin / 60; if (!hi(d[3])) lat = -lat;
      const c = i => info.charCodeAt(i) - 28;
      let lonDeg = c(1); if (hi(d[4])) lonDeg += 100;
      if (lonDeg >= 180 && lonDeg <= 189) lonDeg -= 80; else if (lonDeg >= 190 && lonDeg <= 199) lonDeg -= 190;
      let lonMin = c(2); if (lonMin >= 60) lonMin -= 60;
      let lon = lonDeg + (lonMin + c(3) / 100) / 60; if (hi(d[5])) lon = -lon;
      let speed = c(4) * 10 + Math.floor(c(5) / 10); if (speed >= 800) speed -= 800;
      let course = (c(5) % 10) * 100 + c(6); if (course >= 400) course -= 400;
      return { kind: 'pos', lat, lon, speedKmh: Math.round(speed * 1.852), course, symbol: info[8] + info[7], comment: info.slice(9) };
    }
    if (t === ':') return { kind: 'msg', to: info.slice(1, 10).trim(), text: info.slice(11) };
    if (t === '>') return { kind: 'status', text: info.slice(1) };
  } catch { /* ignore malformed */ }
  return null;
}

// ---- Demodulator -------------------------------------------------------------
export class AFSKDecoder extends Decoder {
  static defaults = { mark: 1200, space: 2200, baud: 1200 };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    const p = this.params;
    this.center = (p.mark + p.space) / 2; this.shift = Math.abs(p.space - p.mark);
    this.dc = new Downconverter(this.fs, this.center, this.shift / 2 + p.baud * 0.6, 4);
    this.sm = new MovingAverage(Math.max(1, this.fs / p.baud * 0.8));
    this.sq = new ChannelSquelch(this.fs, 0.1);
    this.step = p.baud / this.fs; this.phase = 0; this.last = 0; this.prevBit = 0;
    this.ones = 0; this.byte = 0; this.nbits = 0; this.buf = []; this.inFrame = false; this.tick = 0;
    this.count = 0; this.zr = 0; this.zi = 0;
  }
  markers() { const p = this.params; return [{ f: p.mark, kind: 'mark', label: 'M' }, { f: p.space, kind: 'space', label: 'S' }]; }
  process(x) {
    for (let n = 0; n < x.length; n++) {
      const z = this.dc.mix(x[n]);
      const q = this.sq.push(z[0] * z[0] + z[1] * z[1], 2 * x[n] * x[n]);
      // sin of the per-sample phase step: bounded, so weak/strong tone imbalance
      // (radio de-emphasis) and zero-amplitude spikes do not wreck the average
      const r = z[0] * this.zr + z[1] * this.zi, i = z[1] * this.zr - z[0] * this.zi;
      this.zr = z[0]; this.zi = z[1];
      const v = this.sm.process(i / (Math.hypot(r, i) + 1e-12));
      const lvl = v > 0 ? 1 : 0;
      if (lvl !== this.last) { // transition: pull the bit clock toward the edge (phase 0.5)
        const err = this.phase - 0.5;
        this.phase -= err * (this.inFrame ? 0.15 : 0.4);
        this.last = lvl;
      }
      this.phase += this.step;
      if (this.phase >= 1) { this.phase -= 1; this.bit(lvl === this.prevBit ? 1 : 0); this.prevBit = lvl; }
      if ((++this.tick % 1200) === 0) this.emit({ type: 'stat', quality: q, frames: this.count });
    }
  }
  bit(b) {
    if (b) {
      this.ones++;
      if (this.ones > 6) { this.inFrame = false; this.buf = []; this.nbits = 0; return; } // abort / idle
      this.push(1);
      return;
    }
    if (this.ones === 6) { this.flag(); this.ones = 0; return; }
    if (this.ones === 5) { this.ones = 0; return; } // stuffed zero
    this.ones = 0; this.push(0);
  }
  push(b) {
    if (!this.inFrame) return;
    this.byte = (this.byte >> 1) | (b << 7);
    if (++this.nbits === 8) { this.buf.push(this.byte); this.nbits = 0; if (this.buf.length > 400) { this.inFrame = false; this.buf = []; } }
  }
  flag() {
    // The flag's first 7 bits (0111111) went into the bit buffer as data, so a
    // byte-aligned frame leaves exactly 7 bits in the partial byte.
    if (this.inFrame && this.nbits === 7 && this.buf.length >= 17) this.tryFrame(Uint8Array.from(this.buf));
    this.inFrame = true; this.buf = []; this.nbits = 0; this.byte = 0;
  }
  tryFrame(f) {
    if (f.length < 17) return;
    const n = f.length - 2;
    const fcs = f[n] | (f[n + 1] << 8);
    if (crc16x25(f, n) !== fcs) return;
    const pkt = parseAX25(f.subarray(0, n));
    if (pkt) { this.count++; this.emit({ type: 'packet', packet: pkt, time: Date.now() }); }
  }
}

// ---- Modulator ---------------------------------------------------------------
function encAddr(call, last, h = false) {
  const [c, s] = call.toUpperCase().split('-');
  const out = [];
  for (let i = 0; i < 6; i++) out.push((c.charCodeAt(i) || 32) << 1);
  out.push(0x60 | ((+(s || 0) & 15) << 1) | (last ? 1 : 0) | (h ? 0x80 : 0));
  return out;
}

export function buildAX25({ src, dest = 'APZK5W', path = ['WIDE1-1'], info }) {
  const calls = [dest, src, ...path];
  let bytes = [];
  calls.forEach((c, i) => { bytes = bytes.concat(encAddr(c, i === calls.length - 1)); });
  bytes.push(0x03, 0xf0);
  for (const ch of info) bytes.push(ch.charCodeAt(0) & 0xff);
  const fcs = crc16x25(bytes);
  bytes.push(fcs & 0xff, fcs >> 8);
  return Uint8Array.from(bytes);
}

export function encodeAFSK(frame, { fs = 12000, mark = 1200, space = 2200, baud = 1200, txDelayMs = 300 } = {}) {
  const bits = [];
  const flag = () => { for (let i = 0; i < 8; i++) bits.push((0x7e >> i) & 1); };
  const nflags = Math.max(4, Math.round(txDelayMs / 1000 * baud / 8));
  for (let i = 0; i < nflags; i++) flag();
  let ones = 0;
  for (const b of frame) for (let i = 0; i < 8; i++) {
    const bit = (b >> i) & 1; bits.push(bit);
    if (bit) { if (++ones === 5) { bits.push(0); ones = 0; } } else ones = 0;
  }
  for (let i = 0; i < 3; i++) flag();
  // NRZI: 0 = change tone, 1 = keep tone
  let tone = mark; const seg = [];
  for (const b of bits) { if (!b) tone = tone === mark ? space : mark; seg.push([tone, 1 / baud]); }
  return cpfsk(fs, seg, 0.7);
}
