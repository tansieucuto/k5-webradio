// Spectrum + waterfall drawn from an AnalyserNode.
const PALETTES = {
  default: [[0, [8, 10, 14]], [0.25, [16, 42, 84]], [0.5, [20, 120, 140]], [0.72, [230, 190, 60]], [0.9, [255, 120, 40]], [1, [255, 245, 230]]],
  gray: [[0, [6, 6, 6]], [1, [250, 250, 250]]],
  heat: [[0, [0, 0, 0]], [0.35, [120, 0, 40]], [0.65, [230, 80, 0]], [0.85, [255, 210, 40]], [1, [255, 255, 255]]]
};
function buildLut(stops) {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255; let k = 0; while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k], [t1, c1] = stops[k + 1], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = Math.round(c0[c] + (c1[c] - c0[c]) * u);
  }
  return lut;
}

export class Waterfall {
  constructor(root, { onPick } = {}) {
    this.root = root; this.onPick = onPick;
    this.spec = root.querySelector('.wf-spectrum'); this.wf = root.querySelector('.wf-waterfall'); this.axis = root.querySelector('.wf-axis');
    this.fmin = 0; this.fmax = 3500; this.minDb = -110; this.maxDb = -30; this.speed = 25; this.palette = buildLut(PALETTES.default);
    this.markers = []; this.cursor = null; this.analyser = null; this.last = 0; this.paused = false; this.peakHold = null;
    this.resize(); new ResizeObserver(() => this.resize()).observe(root);
    const pick = (e, commit) => {
      const r = this.wf.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
      const f = this.fmin + x * (this.fmax - this.fmin);
      this.cursor = f; this.drawSpectrum(); if (commit && this.onPick) this.onPick(Math.round(f));
    };
    for (const el of [this.wf, this.spec]) {
      el.addEventListener('pointermove', e => pick(e, false));
      el.addEventListener('pointerleave', () => { this.cursor = null; this.drawSpectrum(); });
      el.addEventListener('click', e => pick(e, true));
    }
    requestAnimationFrame(t => this.frame(t));
  }
  setAnalyser(a) { this.analyser = a; this.data = new Float32Array(a.frequencyBinCount); }
  setRange(fmin, fmax) { this.fmin = fmin; this.fmax = fmax; this.drawAxis(); this.clear(); }
  setPalette(name) { this.palette = buildLut(PALETTES[name] || PALETTES.default); }
  setMarkers(m) { this.markers = m || []; this.drawAxis(); this.drawSpectrum(); }
  clear() { const g = this.wf.getContext('2d'); g.fillStyle = '#080a0e'; g.fillRect(0, 0, this.wf.width, this.wf.height); }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [this.spec, this.wf, this.axis]) {
      const w = Math.max(100, Math.round(c.clientWidth * dpr)), h = Math.max(10, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) {
        let keep = null;
        if (c === this.wf && c.width > 0 && c.height > 0) { keep = document.createElement('canvas'); keep.width = c.width; keep.height = c.height; keep.getContext('2d').drawImage(c, 0, 0); }
        c.width = w; c.height = h;
        if (keep) { const g = c.getContext('2d'); g.fillStyle = '#080a0e'; g.fillRect(0, 0, w, h); g.drawImage(keep, 0, 0, w, keep.height * w / keep.width); }
      }
    }
    this.dpr = dpr; this.drawAxis();
  }
  // max-pool analyser bins into one value per pixel column
  columns(width) {
    const a = this.analyser, d = this.data, binHz = a.context.sampleRate / a.fftSize;
    const out = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      const f0 = this.fmin + (this.fmax - this.fmin) * x / width, f1 = this.fmin + (this.fmax - this.fmin) * (x + 1) / width;
      let b0 = Math.floor(f0 / binHz), b1 = Math.max(b0 + 1, Math.floor(f1 / binHz));
      let m = -200;
      if (b1 - b0 <= 1) { // interpolate when zoomed in
        const fb = (f0 + f1) / 2 / binHz, i = Math.floor(fb), u = fb - i;
        m = (d[i] ?? -200) * (1 - u) + (d[i + 1] ?? -200) * u;
      } else for (let b = b0; b < b1 && b < d.length; b++) if (d[b] > m) m = d[b];
      out[x] = m > -200 ? m : -200; // silence gives -Infinity
    }
    return out;
  }
  frame(t) {
    requestAnimationFrame(tt => this.frame(tt));
    if (!this.analyser || this.paused || document.hidden) return;
    if (t - this.last < 1000 / this.speed) return;
    this.last = t;
    this.analyser.getFloatFrequencyData(this.data);
    const W = this.wf.width, H = this.wf.height, g = this.wf.getContext('2d');
    const cols = this.columns(W);
    this.cols = cols;
    g.drawImage(this.wf, 0, 0, W, H - 1, 0, 1, W, H - 1);
    const row = g.createImageData(W, 1), px = row.data, lut = this.palette, span = this.maxDb - this.minDb;
    for (let x = 0; x < W; x++) {
      let v = (cols[x] - this.minDb) / span; v = v < 0 ? 0 : v > 1 ? 1 : v;
      const i = Math.round(v * 255) * 3; px[x * 4] = lut[i]; px[x * 4 + 1] = lut[i + 1]; px[x * 4 + 2] = lut[i + 2]; px[x * 4 + 3] = 255;
    }
    g.putImageData(row, 0, 0);
    // smoothed spectrum line
    if (!this.smooth || this.smooth.length !== W) this.smooth = Float32Array.from(cols);
    for (let x = 0; x < W; x++) this.smooth[x] += (cols[x] - this.smooth[x]) * 0.35;
    this.drawSpectrum();
  }
  // Auto contrast: put the noise floor near the bottom and peaks near the top.
  autoLevel() {
    if (!this.cols) return;
    const s = Array.from(this.cols).filter(v => v > -199).sort((a, b) => a - b);
    if (!s.length) return;
    const floor = s[Math.floor(s.length * 0.2)], top = s[Math.floor(s.length * 0.995)];
    this.minDb = Math.round(floor - 6); this.maxDb = Math.round(Math.max(top + 3, floor + 30));
    return { minDb: this.minDb, maxDb: this.maxDb };
  }
  // strongest peak within +-range Hz of f
  peakNear(f, range = 150) {
    if (!this.cols) return null;
    const W = this.cols.length; let best = -1, bv = -1e9;
    for (let x = 0; x < W; x++) { const fx = this.fmin + (this.fmax - this.fmin) * (x + 0.5) / W; if (Math.abs(fx - f) <= range && this.cols[x] > bv) { bv = this.cols[x]; best = fx; } }
    return best < 0 ? null : Math.round(best);
  }
  x(f) { return (f - this.fmin) / (this.fmax - this.fmin) * this.spec.width; }
  drawSpectrum() {
    const c = this.spec, g = c.getContext('2d'), W = c.width, H = c.height, d = this.dpr;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
    for (let db = Math.ceil(this.minDb / 10) * 10; db < this.maxDb; db += 10) { const y = H - (db - this.minDb) / (this.maxDb - this.minDb) * H; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    this.drawMarkerBands(g, H);
    if (this.smooth) {
      g.beginPath();
      for (let x = 0; x < W; x++) { const y = H - (this.smooth[x] - this.minDb) / (this.maxDb - this.minDb) * H; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.lineTo(W, H); g.lineTo(0, H); g.closePath();
      g.fillStyle = 'rgba(242,169,59,0.10)'; g.fill();
      g.beginPath();
      for (let x = 0; x < W; x++) { const y = H - (this.smooth[x] - this.minDb) / (this.maxDb - this.minDb) * H; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.strokeStyle = '#f2a93b'; g.lineWidth = 1.25 * d; g.stroke();
    }
    if (this.cursor != null) {
      const x = this.x(this.cursor); g.strokeStyle = 'rgba(255,255,255,0.5)'; g.setLineDash([3 * d, 3 * d]); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#e6e8ea'; g.font = `${11 * d}px ui-monospace, monospace`; const txt = `${Math.round(this.cursor)} Hz`;
      const tw = g.measureText(txt).width; g.fillText(txt, Math.min(W - tw - 4 * d, x + 6 * d), 14 * d);
    }
  }
  drawMarkerBands(g, H) {
    const d = this.dpr;
    const edges = this.markers.filter(m => m.kind === 'edge').map(m => this.x(m.f)).sort((a, b) => a - b);
    if (edges.length === 2) { g.fillStyle = 'rgba(242,169,59,0.08)'; g.fillRect(edges[0], 0, edges[1] - edges[0], H); }
    for (const m of this.markers) {
      const x = this.x(m.f);
      g.strokeStyle = m.kind === 'center' ? 'rgba(242,169,59,0.9)' : m.kind === 'mark' ? 'rgba(110,200,140,0.9)' : m.kind === 'space' ? 'rgba(120,170,255,0.9)' : 'rgba(242,169,59,0.35)';
      g.lineWidth = d; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
    }
  }
  drawAxis() {
    const c = this.axis; if (!c || !c.width) return;
    const g = c.getContext('2d'), W = c.width, H = c.height, d = this.dpr || 1;
    g.clearRect(0, 0, W, H);
    const span = this.fmax - this.fmin;
    const step = [10, 20, 50, 100, 200, 250, 500, 1000, 2000].find(s => span / s <= Math.max(4, W / d / 70)) || 1000;
    g.fillStyle = '#8b949c'; g.font = `${10.5 * d}px ui-monospace, monospace`; g.textBaseline = 'middle';
    for (let f = Math.ceil(this.fmin / step) * step; f <= this.fmax; f += step) {
      const x = (f - this.fmin) / span * W;
      g.fillRect(x, 0, d, 4 * d);
      const label = f >= 1000 && step >= 500 ? `${(f / 1000).toFixed(step >= 1000 ? 0 : 1)}k` : `${f}`;
      const tw = g.measureText(label).width; g.fillText(label, Math.max(0, Math.min(W - tw, x - tw / 2)), H / 2 + 2 * d);
    }
    for (const m of this.markers) if (m.label) {
      const x = (m.f - this.fmin) / span * W; g.fillStyle = m.kind === 'mark' ? '#6ec88c' : m.kind === 'space' ? '#78aaff' : '#f2a93b';
      g.fillRect(x - 2 * d, 0, 4 * d, 4 * d);
    }
  }
}
