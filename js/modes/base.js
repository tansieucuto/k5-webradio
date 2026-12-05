import { EventSource } from '../dsp/dsp.js';

// Every decoder takes mono Float32 audio at `fs` (12 kHz in the app) and
// emits events: {type:'text', text}, {type:'stat', ...}, {type:'line', ...}, ...
export class Decoder extends EventSource {
  constructor(fs, params = {}) {
    super();
    this.fs = fs;
    this.params = { ...this.constructor.defaults, ...params };
  }
  static defaults = {};
  setParams(p) { Object.assign(this.params, p); this.configure(); }
  configure() {}
  reset() { this.configure(); }
  process(_x) {}
  // Frequency markers for the waterfall: [{f, label, kind}]
  markers() { return []; }
}

// Tone burst helper with raised-cosine edges, used by several encoders.
export function shapedTone(fs, freq, durSec, edgeSec = 0.005, phase0 = 0) {
  const n = Math.round(durSec * fs), e = Math.max(1, Math.round(edgeSec * fs));
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let a = 1;
    if (i < e) a = 0.5 - 0.5 * Math.cos(Math.PI * i / e);
    else if (i > n - e) a = 0.5 - 0.5 * Math.cos(Math.PI * (n - i) / e);
    y[i] = a * Math.sin(phase0 + 2 * Math.PI * freq * i / fs);
  }
  return y;
}

export function concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const y = new Float32Array(n); let o = 0;
  for (const p of parts) { y.set(p, o); o += p.length; }
  return y;
}

// Continuous-phase FSK synthesizer: list of [freqHz, durationSec] -> samples.
export function cpfsk(fs, segments, amp = 0.8) {
  let total = 0; for (const [, d] of segments) total += d;
  const y = new Float32Array(Math.ceil(total * fs) + 1);
  let phase = 0, t = 0, i = 0;
  for (const [f, d] of segments) {
    t += d;
    const end = Math.round(t * fs);
    for (; i < end; i++) { y[i] = amp * Math.sin(phase); phase += 2 * Math.PI * f / fs; }
    if (phase > 1e6) phase %= 2 * Math.PI;
  }
  return y.subarray(0, i);
}
