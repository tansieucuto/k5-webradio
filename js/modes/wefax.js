import { T } from '../i18n.js';
import { Decoder } from './base.js';
import { Downconverter, Goertzel } from '../dsp/dsp.js';

// HF weather fax (WEFAX): FM 1500 (black) .. 2300 Hz (white), 120 LPM / IOC 576 by default.
export class WefaxDecoder extends Decoder {
  static defaults = { lpm: 120, ioc: 576, autoApt: true, offset: 0, slantPpm: 0, invert: false };
  constructor(fs, p) { super(fs, p); this.configure(); this.running = false; }
  configure() {
    const p = this.params;
    this.W = Math.round(p.ioc * Math.PI);
    this.Pn = this.fs * 60 / p.lpm;
    if (!this.dc) this.dc = new Downconverter(this.fs, 1900, 1100, 4);
    this.aptWin = Math.round(this.fs * 0.5);
    this.gStart = new Goertzel(this.fs, p.ioc === 576 ? 300 : 675, this.aptWin);
    this.gStop = new Goertzel(this.fs, 450, this.aptWin);
    this.aptE = 0; this.aptN = 0; this.aptMean = 0; this.startHits = 0; this.stopHits = 0;
    if (this.N === undefined) this.N = 0;
  }
  markers() { return [{ f: 1500, kind: 'edge', label: T('đen') }, { f: 1900, kind: 'center', label: 'FAX' }, { f: 2300, kind: 'edge', label: T('trắng') }]; }
  get P() { return this.Pn * (1 + this.params.slantPpm * 1e-6); }

  start() {
    this.running = true; this.data = [new Uint8Array(1 << 20)]; this.len = 0; this.row = 0; this.phasingUntil = this.fs * 25;
    this.emit({ type: 'start', width: this.W });
  }
  stop() { if (!this.running) return; this.running = false; this.emit({ type: 'done', rows: this.row }); }

  process(x) {
    for (let n = 0; n < x.length; n++) {
      const z = this.dc.mix(x[n]);
      let f = 1900 + this.dc.discriminate(z[0], z[1]);
      let v = (f - 1500) * (255 / 800); v = v < 0 ? 0 : v > 255 ? 255 : v;
      this.N++;
      if (this.params.autoApt) this.apt(v);
      if (!this.running) continue;
      this.store(v);
      if (this.len >= this.lineStart(this.row + 1)) this.renderRow();
    }
  }
  apt(v) {
    const d = v - 128;
    this.aptE += d * d; this.aptMean += v;
    this.gStart.push(d); const full = this.gStop.push(d);
    if (!full) return;
    const tot = this.aptE * this.aptWin / 2 + 1e-9;
    const rs = this.gStart.power() / tot, rp = this.gStop.power() / tot;
    this.gStart.reset(); this.gStop.reset(); this.aptE = 0; this.aptMean = 0;
    this.startHits = rs > 0.25 ? this.startHits + 1 : 0;
    this.stopHits = rp > 0.25 ? this.stopHits + 1 : 0;
    if (this.startHits === 4 && !this.running) { this.emit({ type: 'info', text: T('Nhận tín hiệu bắt đầu (APT start)') }); this.start(); this.waitPhasing = true; }
    if (this.running && this.waitPhasing && this.startHits === 0 && this.len > this.fs * 3) { this.waitPhasing = false; this.phaseFrom = this.len; this.data = [new Uint8Array(1 << 20)]; this.len = 0; this.row = 0; this.phaseFrom = 0; this.emit({ type: 'clear' }); }
    if (this.stopHits === 4 && this.running) { this.emit({ type: 'info', text: T('Nhận tín hiệu kết thúc (APT stop)') }); this.stop(); }
  }
  store(v) {
    const C = 1 << 20, ci = this.len >> 20;
    if (ci >= this.data.length) this.data.push(new Uint8Array(C));
    this.data[ci][this.len & (C - 1)] = v; this.len++;
    // auto-phasing: after ~20 s of phasing lines, find the pulse and set the offset once
    if (this.params.autoApt && this.len === Math.round(this.fs * 20) && !this.waitPhasing) this.autoPhase();
  }
  at(i) { if (i < 0 || i >= this.len) return 0; return this.data[i >> 20][i & ((1 << 20) - 1)]; }
  lineStart(r) { return Math.round(this.params.offset * this.P + r * this.P); }
  rowPixels(r) {
    const W = this.W, a = this.lineStart(r), px = this.P / W, out = new Uint8ClampedArray(W * 4), inv = this.params.invert;
    for (let x = 0; x < W; x++) {
      const i0 = Math.floor(a + x * px), i1 = Math.max(i0 + 1, Math.floor(a + (x + 1) * px));
      let s = 0; for (let i = i0; i < i1; i++) s += this.at(i);
      let v = s / (i1 - i0); if (inv) v = 255 - v;
      out[x * 4] = out[x * 4 + 1] = out[x * 4 + 2] = v; out[x * 4 + 3] = 255;
    }
    return out;
  }
  renderRow() { const r = this.row++; this.emit({ type: 'line', row: r, width: this.W, rgba: this.rowPixels(r) }); }
  // Re-render all rows (after offset/slant change).
  renderAll() {
    const rows = []; let r = 0;
    while (this.lineStart(r + 1) <= this.len) rows.push(this.rowPixels(r++));
    this.row = r;
    return rows;
  }
  // Phasing lines carry a short pulse at the line start: fold and find it.
  autoPhase() {
    const P = this.P, W = 400, prof = new Float32Array(W), cnt = new Float32Array(W);
    const lines = Math.floor(this.len / P) - 1;
    for (let r = 1; r < lines; r++) for (let i = 0; i < Math.floor(P); i++) { const b = Math.floor(i / P * W); prof[b] += this.at(Math.round(r * P + i)); cnt[b]++; }
    let mean = 0; for (let b = 0; b < W; b++) { prof[b] /= cnt[b] || 1; mean += prof[b]; } mean /= W;
    const win = Math.round(W * 0.05); let best = 0, bestS = -1;
    for (let s = 0; s < W; s++) { let acc = 0; for (let k = 0; k < win; k++) acc += prof[(s + k) % W] - mean; if (Math.abs(acc) > bestS) { bestS = Math.abs(acc); best = s; } }
    if (bestS / win > 40) { this.params.offset = best / W; this.emit({ type: 'phased', offset: this.params.offset }); }
  }
}

export function encodeWefax(rows, { fs = 12000, lpm = 120, ioc = 576, phasingLines = 50 } = {}) {
  const W = Math.round(ioc * Math.PI), P = fs * 60 / lpm, out = [];
  let phase = 0;
  const emit = f => { phase += 2 * Math.PI * f / fs; out.push(Math.sin(phase) * 0.7); };
  const startHz = ioc === 576 ? 300 : 675;
  for (let i = 0; i < fs * 5; i++) emit(Math.floor(i * 2 * startHz / fs) & 1 ? 2300 : 1500);
  const line = fn => { for (let i = 0; i < P; i++) emit(1500 + fn(i / P) * 800 / 255); };
  for (let r = 0; r < phasingLines; r++) line(u => u < 0.05 ? 255 : 0);
  for (const row of rows) line(u => row[Math.min(row.length - 1, Math.floor(u * row.length))]);
  for (let i = 0; i < fs * 5; i++) emit(Math.floor(i * 2 * 450 / fs) & 1 ? 2300 : 1500);
  for (let i = 0; i < fs; i++) emit(1500);
  return Float32Array.from(out);
}
