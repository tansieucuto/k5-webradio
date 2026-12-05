import { T } from '../i18n.js';
import { Decoder } from './base.js';
import { Downconverter, MovingAverage } from '../dsp/dsp.js';

// Mode tables. Times in ms, segment start times relative to the line's sync start.
const martin = (name, vis, scan) => ({
  name, vis, width: 320, syncs: 256, rowsPerSync: 1, sync: 4.862, line: 4.862 + 4 * 0.572 + 3 * scan, firstSync: 0, color: 'rgb',
  seg: [{ ch: 'G', t: 5.434, d: scan }, { ch: 'B', t: 5.434 + scan + 0.572, d: scan }, { ch: 'R', t: 5.434 + 2 * (scan + 0.572), d: scan }]
});
const scottie = (name, vis, scan) => ({
  name, vis, width: 320, syncs: 256, rowsPerSync: 1, sync: 9, line: 3 * scan + 3 + 10.5, firstSync: 9 + 3 + 2 * scan, color: 'rgb',
  seg: [{ ch: 'G', t: -(2 * scan + 1.5), d: scan }, { ch: 'B', t: -scan, d: scan }, { ch: 'R', t: 10.5, d: scan }]
});
const pd = (name, vis, scan, width, syncs) => ({
  name, vis, width, syncs, rowsPerSync: 2, sync: 20, line: 22.08 + 4 * scan, firstSync: 0, color: 'pd',
  seg: [{ ch: 'Y0', t: 22.08, d: scan }, { ch: 'V', t: 22.08 + scan, d: scan }, { ch: 'U', t: 22.08 + 2 * scan, d: scan }, { ch: 'Y1', t: 22.08 + 3 * scan, d: scan }]
});

export const SSTV_MODES = {
  M1: martin('Martin M1', 44, 146.432),
  M2: martin('Martin M2', 40, 73.216),
  S1: scottie('Scottie S1', 60, 138.24),
  S2: scottie('Scottie S2', 56, 88.064),
  SDX: scottie('Scottie DX', 76, 345.6),
  R36: { name: 'Robot 36', vis: 8, width: 320, syncs: 240, rowsPerSync: 1, sync: 9, line: 150, firstSync: 0, color: 'r36',
    seg: [{ ch: 'Y', t: 12, d: 88 }, { ch: 'SEP', t: 100.5, d: 3.5 }, { ch: 'C', t: 106, d: 43.3 }] },
  R72: { name: 'Robot 72', vis: 12, width: 320, syncs: 240, rowsPerSync: 1, sync: 9, line: 300, firstSync: 0, color: 'yuv',
    seg: [{ ch: 'Y', t: 12, d: 138 }, { ch: 'V', t: 156, d: 69 }, { ch: 'U', t: 231, d: 69 }] },
  PD50: pd('PD 50', 93, 91.52, 320, 128),
  PD90: pd('PD 90', 99, 170.24, 320, 128),
  PD120: pd('PD 120', 95, 121.6, 640, 248),
  PD160: pd('PD 160', 98, 195.584, 512, 200),
  PD180: pd('PD 180', 96, 183.04, 640, 248),
  PD240: pd('PD 240', 97, 244.48, 640, 248),
  SC2180: { name: 'Wraase SC2-180', vis: 55, width: 320, syncs: 256, rowsPerSync: 1, sync: 5.5225, line: 711.0225, firstSync: 0, color: 'rgb',
    seg: [{ ch: 'R', t: 6.0225, d: 235 }, { ch: 'G', t: 241.0225, d: 235 }, { ch: 'B', t: 476.0225, d: 235 }] }
};
const BY_VIS = {}; for (const [k, m] of Object.entries(SSTV_MODES)) BY_VIS[m.vis] = k;

const f2v = f => { const v = (f - 1500) * (255 / 800); return v < 0 ? 0 : v > 255 ? 255 : v; };
const c8 = v => v < 0 ? 0 : v > 255 ? 255 : v;
function yuv(Y, U, V, out, o) {
  out[o] = c8(Y + 1.402 * (V - 128)); out[o + 1] = c8(Y - 0.344136 * (U - 128) - 0.714136 * (V - 128)); out[o + 2] = c8(Y + 1.772 * (U - 128)); out[o + 3] = 255;
}

export class SSTVDecoder extends Decoder {
  static defaults = { autoVis: true, manualMode: 'M1', slant: true };
  constructor(fs, p) { super(fs, p); this.configure(); }
  configure() {
    this.dc = new Downconverter(this.fs, 1900, 1100, 4);
    this.smVis = new MovingAverage(this.fs * 0.002);
    this.smSync = new MovingAverage(this.fs * 0.001);
    this.N = 0; // absolute sample counter
    this.hist = new Float32Array(this.fs * 1); this.hpos = 0; // ring of raw freq for VIS (1 s)
    this.img = null; this.nextVisCheck = 0; this.pendingVis = null; this.waitManual = false;
    this.syncRun = 0; this.syncStart = 0; this.f = 1900;
  }
  markers() { return [{ f: 1200, kind: 'edge', label: 'sync' }, { f: 1500, kind: 'edge', label: '' }, { f: 1900, kind: 'center', label: 'SSTV' }, { f: 2300, kind: 'edge', label: '' }]; }

  startManual(modeKey) { this.waitManual = modeKey; this.img = null; }
  stop() { if (this.img) this.finish(); this.img = null; this.waitManual = false; }

  process(x) {
    for (let n = 0; n < x.length; n++) {
      const z = this.dc.mix(x[n]);
      let f = 1900 + this.dc.discriminate(z[0], z[1]);
      if (f < 1000) f = 1000; else if (f > 2600) f = 2600;
      this.hist[this.hpos] = f; this.hpos = (this.hpos + 1) % this.hist.length;
      if (this.img) this.img.buf.push(f);
      this.detectSync(this.smSync.process(f));
      this.N++;
      if (this.N >= this.nextVisCheck) { this.nextVisCheck = this.N + 24; this.checkVis(); }
      if (this.img && this.N >= this.img.renderAt) this.renderNext();
    }
  }

  // mean of raw freq over [a, b) ms relative to now (negative), from the ring
  histMean(aMs, bMs) {
    const L = this.hist.length;
    const a = Math.round(aMs * this.fs / 1000), b = Math.round(bMs * this.fs / 1000);
    let s = 0;
    for (let i = a; i < b; i++) s += this.hist[((this.hpos + i) % L + L) % L];
    return s / (b - a);
  }
  checkVis() {
    if (!this.params.autoVis) return;
    if (this.img && this.N - this.img.start < this.fs * 2) return; // just started
    const E = 0; // hypothesis: stop bit ends now
    const near = (f, t, tol) => Math.abs(f - t) < tol;
    if (!near(this.histMean(E - 25, E - 5), 1200, 90)) return;
    if (!near(this.histMean(E - 295, E - 275), 1200, 90)) return;
    if (!near(this.histMean(E - 480, E - 310), 1900, 70)) return;
    let code = 0, ones = 0;
    for (let k = 0; k < 8; k++) {
      const f = this.histMean(E - 270 + 30 * k + 5, E - 270 + 30 * k + 25);
      if (near(f, 1100, 70)) { if (k < 7) code |= 1 << k; ones++; }
      else if (!near(f, 1300, 70)) return;
    }
    if (ones & 1) return; // even parity
    const key = BY_VIS[code];
    if (!key) { this.emit({ type: 'info', text: T('VIS lạ: {code}', { code }) }); return; }
    // refine: find the leader->start-bit edge (1900 -> 1200) near E-300 ms
    let bestT = -300, bestErr = 1e9;
    for (let t = -312; t <= -288; t += 0.5) {
      const err = Math.abs(this.histMean(t - 8, t) - 1900) + Math.abs(this.histMean(t, t + 8) - 1200);
      if (err < bestErr) { bestErr = err; bestT = t; }
    }
    const visEnd = this.N + Math.round((bestT + 300) * this.fs / 1000);
    this.begin(key, visEnd, true);
  }

  detectSync(fs1) {
    if (fs1 < 1350) { if (!this.syncRun) this.syncStart = this.N; this.syncRun++; return; }
    if (!this.syncRun) return;
    const dur = this.syncRun / this.fs * 1000; this.syncRun = 0;
    // use the pulse midpoint: edge delays from filtering cancel out
    const im0 = this.img || (this.waitManual && { mode: SSTV_MODES[this.waitManual] });
    const start = im0 ? Math.round((this.syncStart + this.N) / 2 - im0.mode.sync * this.fs / 2000) : this.syncStart;
    if (this.waitManual) {
      const m = SSTV_MODES[this.waitManual];
      if (dur > m.sync * 0.6 && dur < m.sync * 1.8) { const k = this.waitManual; this.waitManual = false; this.begin(k, start - Math.round(m.firstSync * this.fs / 1000), false); }
      return;
    }
    const im = this.img; if (!im) return;
    if (dur < im.mode.sync * 0.5 || dur > im.mode.sync * 2) return;
    const s = start - im.t0Nominal;
    const n = Math.round(s / im.P);
    if (n < 0 || n >= im.mode.syncs) return;
    const pred = this.predict(n);
    if (Math.abs(start - pred) < Math.max(this.fs * 0.012, im.P * 0.04)) { im.pts.push([n, start]); this.fit(); }
  }

  begin(key, visEnd, fromVis) {
    if (this.img) this.finish();
    const mode = SSTV_MODES[key], fs = this.fs;
    const t0 = visEnd + mode.firstSync * fs / 1000;
    // keep raw samples from before t0 (Scottie reads G/B before the first sync)
    const back = Math.ceil(fs * 0.75 + Math.max(0, -Math.min(...mode.seg.map(s => s.t))) * fs / 1000);
    const buf = []; const L = this.hist.length;
    const pre = Math.min(back, L - 1, this.N);
    for (let i = -pre; i < 0; i++) buf.push(this.hist[((this.hpos + i) % L + L) % L]);
    this.img = {
      key, mode, start: this.N, base: this.N - pre, buf, t0, t0Nominal: t0, P: mode.line * fs / 1000, Pn: mode.line * fs / 1000,
      pts: [], row: 0, syncIdx: 0, rgba: new Uint8ClampedArray(mode.width * mode.syncs * mode.rowsPerSync * 4), cr: null, cb: null, renderAt: 0, fromVis
    };
    this.img.renderAt = this.lineEnd(0) + this.img.P * 0.3;
    this.emit({ type: 'start', mode: key, name: mode.name, width: mode.width, height: mode.syncs * mode.rowsPerSync, fromVis });
  }
  predict(n) { const im = this.img; return im.t0 + n * im.P; }
  lineEnd(n) { const m = this.img.mode; const last = m.seg[m.seg.length - 1]; return this.predict(n) + (last.t + last.d) * this.fs / 1000; }
  // robust line fit of sync times -> t0, P
  fit() {
    const im = this.img; if (!this.params.slant) return;
    let pts = im.pts;
    if (pts.length < 3) { // offset only
      let s = 0; for (const [n, t] of pts) s += t - (im.t0Nominal + n * im.Pn); im.t0 = im.t0Nominal + s / pts.length; return;
    }
    for (let iter = 0; iter < 2; iter++) {
      let sn = 0, st = 0, snn = 0, snt = 0;
      for (const [n, t] of pts) { sn += n; st += t; snn += n * n; snt += n * t; }
      const k = pts.length, den = k * snn - sn * sn;
      if (den <= 0 || (pts[pts.length - 1][0] - pts[0][0]) < 4) { im.t0 = st / k - (sn / k) * im.Pn; im.P = im.Pn; }
      else {
        let P = (k * snt - sn * st) / den;
        P = Math.min(Math.max(P, im.Pn * 0.995), im.Pn * 1.005); // +-0.5 % sample-rate error max
        im.P = P; im.t0 = (st - P * sn) / k;
      }
      pts = pts.filter(([n, t]) => Math.abs(t - (im.t0 + n * im.P)) < this.fs * 0.003);
      if (pts.length < 3) break;
    }
  }
  // mean of stored freq over absolute sample range
  span(a, b) {
    const im = this.img, buf = im.buf;
    let i0 = Math.floor(a - im.base), i1 = Math.max(i0 + 1, Math.round(b - im.base));
    let s = 0, c = 0;
    for (let i = i0; i < i1; i++) { if (i >= 0 && i < buf.length) { s += buf[i]; c++; } }
    return c ? s / c : 1500;
  }
  channel(n, seg, width) {
    const fs = this.fs, t = this.predict(n) + seg.t * fs / 1000, px = seg.d * fs / 1000 / width;
    const out = new Float32Array(width);
    for (let x = 0; x < width; x++) out[x] = f2v(this.span(t + x * px, t + (x + 1) * px));
    return out;
  }
  renderSync(n) {
    const im = this.img, m = im.mode, W = m.width, ch = {};
    for (const seg of m.seg) ch[seg.ch] = seg.ch === 'SEP' ? null : this.channel(n, seg, W);
    const rows = [];
    if (m.color === 'rgb') {
      const r = new Uint8ClampedArray(W * 4);
      for (let x = 0; x < W; x++) { r[x * 4] = ch.R[x]; r[x * 4 + 1] = ch.G[x]; r[x * 4 + 2] = ch.B[x]; r[x * 4 + 3] = 255; }
      rows.push(r);
    } else if (m.color === 'yuv') {
      const r = new Uint8ClampedArray(W * 4); for (let x = 0; x < W; x++) yuv(ch.Y[x], ch.U[x], ch.V[x], r, x * 4); rows.push(r);
    } else if (m.color === 'pd') {
      const a = new Uint8ClampedArray(W * 4), b = new Uint8ClampedArray(W * 4);
      for (let x = 0; x < W; x++) { yuv(ch.Y0[x], ch.U[x], ch.V[x], a, x * 4); yuv(ch.Y1[x], ch.U[x], ch.V[x], b, x * 4); }
      rows.push(a, b);
    } else if (m.color === 'r36') {
      const sepSeg = m.seg[1], t = this.predict(n) + sepSeg.t * this.fs / 1000;
      const sep = this.span(t, t + sepSeg.d * this.fs / 1000);
      const isU = sep > 1900; // 2300 Hz separator -> B-Y on this line
      if (isU) im.cb = ch.C; else im.cr = ch.C;
      const r = new Uint8ClampedArray(W * 4);
      for (let x = 0; x < W; x++) yuv(ch.Y[x], im.cb ? im.cb[x] : 128, im.cr ? im.cr[x] : 128, r, x * 4);
      rows.push(r);
    }
    return rows;
  }
  renderNext() {
    const im = this.img, m = im.mode;
    const rows = this.renderSync(im.syncIdx);
    for (const r of rows) { im.rgba.set(r, im.row * m.width * 4); this.emit({ type: 'line', row: im.row, width: m.width, rgba: r }); im.row++; }
    im.syncIdx++;
    if (im.syncIdx >= m.syncs) { this.finish(); return; }
    im.renderAt = this.lineEnd(im.syncIdx) + im.P * 0.3;
    if (im.syncIdx % 16 === 0) this.emit({ type: 'stat', progress: im.syncIdx / m.syncs, slantPpm: Math.round((im.P / im.Pn - 1) * 1e6), syncs: im.pts.length });
  }
  // Re-render everything with the final timing fit (fixes early slant), then report.
  finish() {
    const im = this.img; if (!im) return;
    const m = im.mode, done = im.syncIdx;
    im.cr = im.cb = null; im.row = 0;
    const rgba = new Uint8ClampedArray(im.rgba.length);
    for (let n = 0; n < done; n++) for (const r of this.renderSync(n)) { rgba.set(r, im.row * m.width * 4); im.row++; }
    this.emit({ type: 'done', mode: im.key, name: m.name, width: m.width, height: m.syncs * m.rowsPerSync, rows: im.row, rgba, complete: done >= m.syncs, slantPpm: Math.round((im.P / im.Pn - 1) * 1e6) });
    this.img = null;
  }
}

// ---- Encoder -----------------------------------------------------------------
// rgba: Uint8ClampedArray of width*height*4 matching the mode size.
export function encodeSSTV(modeKey, rgba, { fs = 12000, amp = 0.7 } = {}) {
  const m = SSTV_MODES[modeKey], W = m.width, H = m.syncs * m.rowsPerSync;
  const segs = []; // [freq or fn(fraction), ms]
  const tone = (f, ms) => segs.push([f, ms]);
  tone(1900, 300); tone(1200, 10); tone(1900, 300); tone(1200, 30);
  let ones = 0;
  for (let k = 0; k < 7; k++) { const b = (m.vis >> k) & 1; ones += b; tone(b ? 1100 : 1300, 30); }
  tone(ones & 1 ? 1100 : 1300, 30); tone(1200, 30);
  const px = (x, y, c) => rgba[(Math.min(y, H - 1) * W + x) * 4 + c];
  const Yv = (x, y) => 0.299 * px(x, y, 0) + 0.587 * px(x, y, 1) + 0.114 * px(x, y, 2);
  const Uv = (x, y) => 128 + (px(x, y, 2) - Yv(x, y)) * 0.564;
  const Vv = (x, y) => 128 + (px(x, y, 0) - Yv(x, y)) * 0.713;
  const scan = (fn, ms) => segs.push([x => 1500 + fn(Math.min(W - 1, Math.floor(x * W))) * 800 / 255, ms]);
  if (m.name.startsWith('Scottie')) tone(1200, 9);
  for (let n = 0; n < m.syncs; n++) {
    const y = n * m.rowsPerSync;
    if (m.name.startsWith('Martin')) {
      const s = m.seg[0].d; tone(1200, 4.862); tone(1500, 0.572);
      scan(x => px(x, y, 1), s); tone(1500, 0.572); scan(x => px(x, y, 2), s); tone(1500, 0.572); scan(x => px(x, y, 0), s); tone(1500, 0.572);
    } else if (m.name.startsWith('Scottie')) {
      const s = m.seg[2].d; tone(1500, 1.5); scan(x => px(x, y, 1), s); tone(1500, 1.5); scan(x => px(x, y, 2), s); tone(1200, 9); tone(1500, 1.5); scan(x => px(x, y, 0), s);
    } else if (m.color === 'pd') {
      const s = m.seg[0].d; tone(1200, 20); tone(1500, 2.08);
      scan(x => Yv(x, y), s); scan(x => (Vv(x, y) + Vv(x, y + 1)) / 2, s); scan(x => (Uv(x, y) + Uv(x, y + 1)) / 2, s); scan(x => Yv(x, y + 1), s);
    } else if (modeKey === 'R36') {
      const even = (n & 1) === 0;
      tone(1200, 9); tone(1500, 3); scan(x => Yv(x, y), 88); tone(even ? 1500 : 2300, 4.5); tone(1900, 1.5);
      scan(x => even ? (Vv(x, y) + Vv(x, y + 1)) / 2 : (Uv(x, y) + Uv(x, y - 1 < 0 ? 0 : y - 1)) / 2, 44);
    } else if (modeKey === 'R72') {
      tone(1200, 9); tone(1500, 3); scan(x => Yv(x, y), 138); tone(1500, 4.5); tone(1900, 1.5); scan(x => Vv(x, y), 69); tone(2300, 4.5); tone(1900, 1.5); scan(x => Uv(x, y), 69);
    } else if (modeKey === 'SC2180') {
      tone(1200, 5.5225); tone(1500, 0.5); scan(x => px(x, y, 0), 235); scan(x => px(x, y, 1), 235); scan(x => px(x, y, 2), 235);
    }
  }
  tone(1500, 50);
  let total = 0; for (const [, ms] of segs) total += ms;
  const y = new Float32Array(Math.ceil(total * fs / 1000) + 2);
  let phase = 0, t = 0, i = 0;
  for (const [f, ms] of segs) {
    const end = Math.round((t + ms) * fs / 1000), st = i, len = Math.max(1, end - st);
    for (; i < end; i++) { const fr = typeof f === 'function' ? f((i - st + 0.5) / len) : f; phase += 2 * Math.PI * fr / fs; y[i] = amp * Math.sin(phase); }
    t += ms; if (phase > 1e6) phase %= 2 * Math.PI;
  }
  return y.subarray(0, i);
}
