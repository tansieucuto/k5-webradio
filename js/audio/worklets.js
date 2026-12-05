// AudioWorklet processors. Loaded with audioWorklet.addModule().

// Collects input frames and posts them to the main thread in blocks.
class TapProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    // with nothing connected the input has no channels: feed silence so that
    // time keeps moving for the decoders (FT8 slots, SSTV timing)
    const ch = (inputs[0] && inputs[0][0]) || this.silence || (this.silence = new Float32Array(128));
    {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf, [this.buf.buffer]); this.buf = new Float32Array(2048); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('tap-processor', TapProcessor);

// Monitor chain: LMS noise reduction, LMS auto-notch and a simple AGC.
class MonitorProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.nr = 0; this.anf = false; this.agc = true;
    const L = 48;
    this.L = L; this.hist = new Float32Array(L * 2); this.hp = 0;
    this.wNR = new Float32Array(L); this.wNF = new Float32Array(L);
    this.env = 0.01; this.gain = 1;
    this.port.onmessage = e => { Object.assign(this, e.data); };
  }
  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0], out = outputs[0];
    if (!inp) return true;
    const L = this.L, h = this.hist, wN = this.wNR, wF = this.wNF;
    const atk = 1 - Math.exp(-1 / (sampleRate * 0.005)), rel = 1 - Math.exp(-1 / (sampleRate * 0.6));
    for (let i = 0; i < inp.length; i++) {
      let x = inp[i];
      // delay line (D = 2 samples before the predictor taps)
      this.hp = (this.hp + 1) % L; h[this.hp] = x; h[this.hp + L] = x;
      const base = this.hp + L - 2;
      if (this.anf) { // predict the tonal part and remove it
        let y = 0, p = 1e-6; for (let k = 0; k < L - 2; k++) { const v = h[base - k]; y += wF[k] * v; p += v * v; }
        const e = x - y, mu = 0.004 / p;
        for (let k = 0; k < L - 2; k++) wF[k] = wF[k] * 0.9999 + mu * e * h[base - k];
        x = e;
      }
      if (this.nr > 0) { // predict the correlated (wanted) part, drop the rest
        let y = 0, p = 1e-6; for (let k = 0; k < L - 2; k++) { const v = h[base - k]; y += wN[k] * v; p += v * v; }
        const e = inp[i] - y, mu = 0.02 / p;
        for (let k = 0; k < L - 2; k++) wN[k] = wN[k] * 0.99995 + mu * e * h[base - k];
        x = x * (1 - this.nr) + y * this.nr * 1.5;
      }
      if (this.agc) {
        const a = Math.abs(x);
        this.env += (a - this.env) * (a > this.env ? atk : rel);
        const target = 0.25 / Math.max(this.env, 0.0015);
        this.gain = Math.min(target, 60);
        x *= this.gain;
        if (x > 0.95) x = 0.95; else if (x < -0.95) x = -0.95;
      }
      for (const ch of out) ch[i] = x;
    }
    return true;
  }
}
registerProcessor('monitor-processor', MonitorProcessor);
