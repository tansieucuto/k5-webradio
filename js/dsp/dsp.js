// Shared DSP building blocks. Pure JS, no DOM, runs in browser and Node.
export const TAU = Math.PI * 2;

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// RBJ biquad, direct form I, one channel.
export class Biquad {
  constructor(type, fs, f0, q = Math.SQRT1_2, gainDb = 0) { this.set(type, fs, f0, q, gainDb); this.reset(); }
  set(type, fs, f0, q = Math.SQRT1_2, gainDb = 0) {
    const w = TAU * clamp(f0, 1, fs * 0.49) / fs, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    const A = Math.pow(10, gainDb / 40);
    switch (type) {
      case 'lowpass': b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; break;
      case 'highpass': b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; break;
      case 'bandpass': b0 = a; b1 = 0; b2 = -a; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; break;
      case 'notch': b0 = 1; b1 = -2 * c; b2 = 1; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; break;
      case 'peaking': b0 = 1 + a * A; b1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a1 = -2 * c; a2 = 1 - a / A; break;
      default: throw new Error('biquad type ' + type);
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  reset() { this.x1 = this.x2 = this.y1 = this.y2 = 0; }
  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// Butterworth-ish lowpass of even order built from cascaded biquads.
export class Lowpass {
  constructor(fs, fc, order = 4) {
    this.stages = [];
    const n = order / 2;
    for (let k = 0; k < n; k++) {
      const q = 1 / (2 * Math.sin(Math.PI * (2 * k + 1) / (2 * order)));
      this.stages.push(new Biquad('lowpass', fs, fc, q));
    }
  }
  process(x) { for (const s of this.stages) x = s.process(x); return x; }
  reset() { for (const s of this.stages) s.reset(); }
}

// Complex (I/Q) lowpass: same filter applied to both rails.
export class ComplexLowpass {
  constructor(fs, fc, order = 4) { this.i = new Lowpass(fs, fc, order); this.q = new Lowpass(fs, fc, order); }
  process(re, im, out) { out[0] = this.i.process(re); out[1] = this.q.process(im); return out; }
  reset() { this.i.reset(); this.q.reset(); }
}

// Numerically controlled oscillator.
export class NCO {
  constructor(fs, f) { this.fs = fs; this.phase = 0; this.setFreq(f); }
  setFreq(f) { this.f = f; this.inc = TAU * f / this.fs; }
  next() { const p = this.phase; this.phase += this.inc; if (this.phase > TAU) this.phase -= TAU; else if (this.phase < 0) this.phase += TAU; return p; }
}

// Mix a real signal down to complex baseband around `f`, lowpass it, and
// optionally output instantaneous frequency (FM discriminator) in Hz.
export class Downconverter {
  constructor(fs, f, bw, order = 4) {
    this.fs = fs; this.nco = new NCO(fs, f); this.lp = new ComplexLowpass(fs, bw, order);
    this.z = [0, 0]; this.pr = 0; this.pi = 0; this.k = fs / TAU;
  }
  setFreq(f) { this.nco.setFreq(f); }
  setBandwidth(bw, order = 4) { this.lp = new ComplexLowpass(this.fs, bw, order); }
  // Returns [re, im] (shared array, copy if you keep it).
  mix(x) {
    const p = this.nco.next();
    return this.lp.process(x * Math.cos(p) * 2, -x * Math.sin(p) * 2, this.z);
  }
  // Instantaneous frequency offset from the NCO frequency, Hz.
  discriminate(re, im) {
    const r = re * this.pr + im * this.pi, i = im * this.pr - re * this.pi;
    this.pr = re; this.pi = im;
    return Math.atan2(i, r) * this.k;
  }
}

export class Goertzel {
  constructor(fs, f, n) { this.n = n; this.coef = 2 * Math.cos(TAU * f / fs); this.reset(); }
  reset() { this.s1 = this.s2 = 0; this.count = 0; }
  push(x) { const s = x + this.coef * this.s1 - this.s2; this.s2 = this.s1; this.s1 = s; return ++this.count >= this.n; }
  power() { return this.s1 * this.s1 + this.s2 * this.s2 - this.coef * this.s1 * this.s2; }
}

export class MovingAverage {
  constructor(n) { this.resize(n); }
  resize(n) { this.n = Math.max(1, Math.round(n)); this.buf = new Float32Array(this.n); this.i = 0; this.sum = 0; }
  process(x) { this.sum += x - this.buf[this.i]; this.buf[this.i] = x; this.i = (this.i + 1) % this.n; return this.sum / this.n; }
}

// Streaming sample-rate converter: windowed-sinc interpolation with a
// precomputed kernel table. Good enough for decoders (rolloff from 0.42*fout).
export class Resampler {
  constructor(fin, fout, halfTaps = 16, phases = 128) {
    this.fin = fin; this.fout = fout; this.ratio = fin / fout;
    const cutoff = Math.min(1, fout / fin) * 0.9; // relative to fin nyquist
    this.half = Math.ceil(halfTaps * Math.max(1, this.ratio));
    this.phases = phases;
    const len = this.half * 2;
    this.table = new Float32Array((phases + 1) * len);
    for (let p = 0; p <= phases; p++) {
      const frac = p / phases;
      let sum = 0;
      for (let k = 0; k < len; k++) {
        const t = k - this.half + 1 - frac; // distance in input samples
        const x = t * cutoff;
        const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
        const w = 0.42 + 0.5 * Math.cos(Math.PI * t / this.half) + 0.08 * Math.cos(2 * Math.PI * t / this.half);
        const v = Math.abs(t) >= this.half ? 0 : sinc * w;
        this.table[p * len + k] = v; sum += v;
      }
      for (let k = 0; k < len; k++) this.table[p * len + k] /= sum;
    }
    this.hist = new Float32Array(len * 2 + 8192);
    this.hlen = len - 1; // keep this many old samples
    this.fill = this.hlen;
    this.t = this.hlen; // next output position (in input samples, relative to hist[0])
  }
  // Returns a Float32Array of output samples.
  process(input) {
    const len = this.half * 2;
    if (this.fill + input.length > this.hist.length) {
      const nh = new Float32Array((this.fill + input.length) * 2); nh.set(this.hist.subarray(0, this.fill)); this.hist = nh;
    }
    this.hist.set(input, this.fill); this.fill += input.length;
    const out = [];
    const h = this.hist, tab = this.table, P = this.phases;
    while (this.t + this.half < this.fill) {
      const i0 = Math.floor(this.t), frac = this.t - i0;
      const pf = frac * P, p = Math.floor(pf), pa = pf - p;
      const r0 = p * len, r1 = (p + 1) * len;
      const base = i0 - this.half + 1;
      let acc = 0;
      for (let k = 0; k < len; k++) {
        const c = tab[r0 + k] + (tab[r1 + k] - tab[r0 + k]) * pa;
        acc += h[base + k] * c;
      }
      out.push(acc);
      this.t += this.ratio;
    }
    // discard consumed history
    const drop = Math.floor(this.t) - this.half - 1;
    if (drop > 0) { h.copyWithin(0, drop, this.fill); this.fill -= drop; this.t -= drop; }
    return Float32Array.from(out);
  }
}

// Radix-2 complex FFT, in place.
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TAU / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

// Signal quality helper: ratio of in-channel power to total power, smoothed.
export class ChannelSquelch {
  constructor(fs, tau = 0.15) { this.a = 1 - Math.exp(-1 / (fs * tau)); this.pin = 1e-9; this.ptot = 1e-9; }
  push(inChannelPower, totalPower) {
    this.pin += (inChannelPower - this.pin) * this.a; this.ptot += (totalPower - this.ptot) * this.a;
    return this.ratio();
  }
  ratio() { return this.pin / (this.ptot + 1e-12); }
}

export class EventSource {
  constructor() { this.listeners = []; }
  on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter(f => f !== fn); }; }
  emit(ev) { for (const fn of this.listeners) fn(ev); }
}

// Add white gaussian noise (for tests).
export function addNoise(x, sigma, seed = 1) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s + 0.5) / 4294967296; };
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const g = Math.sqrt(-2 * Math.log(rnd())) * Math.cos(TAU * rnd());
    y[i] = x[i] + g * sigma;
  }
  return y;
}
