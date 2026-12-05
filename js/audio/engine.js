import { EventSource, Resampler } from '../dsp/dsp.js';

export const DECODER_RATE = 12000;

// Owns the AudioContext and the graph:
//   source -> inGain -> analyser (waterfall)
//                    -> tap worklet -> resample to 12 kHz -> decoders
//                    -> highpass -> lowpass -> monitor worklet -> monGain -> speakers
//   tx source -> txGain -> speakers (or -> inGain in loopback mode)
export class AudioEngine extends EventSource {
  constructor() {
    super();
    this.ctx = null; this.source = null; this.stream = null; this.fileNode = null;
    this.recording = null; this.level = { rms: 0, peak: 0 };
    this.settings = { inGain: 1, monitor: true, volume: 0.8, lowCut: 200, highCut: 3000, filterOn: true, nr: 0, anf: false, agc: true };
  }
  get running() { return !!this.ctx && this.ctx.state === 'running'; }
  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 48000; }

  async ensureContext() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume(); return this.ctx; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.ctx = ctx;
    await ctx.audioWorklet.addModule(new URL('./worklets.js', import.meta.url));
    this.inGain = ctx.createGain();
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 8192; this.analyser.smoothingTimeConstant = 0; this.analyser.minDecibels = -140; this.analyser.maxDecibels = 0;
    this.tap = new AudioWorkletNode(ctx, 'tap-processor', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.hp = ctx.createBiquadFilter(); this.hp.type = 'highpass';
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass';
    this.mon = new AudioWorkletNode(ctx, 'monitor-processor', { outputChannelCount: [1] });
    this.monGain = ctx.createGain();
    this.txGain = ctx.createGain(); this.txGain.gain.value = 0.7;
    this.inGain.connect(this.analyser); this.inGain.connect(this.tap);
    this.inGain.connect(this.hp); this.hp.connect(this.lp); this.lp.connect(this.mon); this.mon.connect(this.monGain); this.monGain.connect(ctx.destination);
    this.txGain.connect(ctx.destination);
    this.resampler = new Resampler(ctx.sampleRate, DECODER_RATE);
    this.tap.port.onmessage = e => this.onBlock(e.data);
    this.apply();
    ctx.onstatechange = () => this.emit({ type: 'state', state: ctx.state });
    return ctx;
  }

  apply(p = {}) {
    Object.assign(this.settings, p);
    const s = this.settings; if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.inGain.gain.setTargetAtTime(s.inGain, t, 0.02);
    this.monGain.gain.setTargetAtTime(s.monitor ? s.volume : 0, t, 0.02);
    this.hp.frequency.value = s.filterOn ? s.lowCut : 10;
    this.lp.frequency.value = s.filterOn ? s.highCut : Math.min(20000, this.ctx.sampleRate / 2 - 100);
    this.hp.Q.value = this.lp.Q.value = 0.707;
    this.mon.port.postMessage({ nr: s.nr, anf: s.anf, agc: s.agc });
  }

  static async listInputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter(d => d.kind === 'audioinput');
  }
  static async listOutputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter(d => d.kind === 'audiooutput');
  }

  async startInput(deviceId) {
    await this.ensureContext();
    this.stopSource();
    const constraints = { audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } };
    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.source.connect(this.inGain);
    const track = this.stream.getAudioTracks()[0];
    this.emit({ type: 'input', label: track?.label || 'Micro', kind: 'live' });
    return track?.label;
  }

  async playFile(file, { loop = false } = {}) {
    await this.ensureContext();
    this.stopSource();
    const buf = await this.ctx.decodeAudioData(await file.arrayBuffer());
    const node = this.ctx.createBufferSource(); node.buffer = buf; node.loop = loop;
    node.connect(this.inGain); node.start();
    node.onended = () => { if (this.fileNode === node) { this.fileNode = null; this.emit({ type: 'input', label: null, kind: 'ended' }); } };
    this.fileNode = node;
    this.emit({ type: 'input', label: file.name, kind: 'file', duration: buf.duration });
  }

  stopSource() {
    if (this.source) { this.source.disconnect(); this.source = null; }
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.fileNode) { const n = this.fileNode; this.fileNode = null; try { n.stop(); } catch { } n.disconnect(); }
  }
  async stop() { this.stopSource(); this.emit({ type: 'input', label: null, kind: 'stopped' }); }

  async setOutput(deviceId) {
    if (this.ctx && typeof this.ctx.setSinkId === 'function') { await this.ctx.setSinkId(deviceId || ''); return true; }
    return false;
  }

  onBlock(block) {
    let sum = 0, pk = 0;
    for (let i = 0; i < block.length; i++) { const v = block[i]; sum += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
    this.level = { rms: Math.sqrt(sum / block.length), peak: pk };
    if (this.recording) this.recording.chunks.push(block.slice());
    const y = this.resampler.process(block);
    if (y.length) this.emit({ type: 'samples', samples: y });
  }

  // ---- recording (raw input at the device rate) -------------------------
  startRecording() { if (this.ctx) this.recording = { chunks: [], start: Date.now(), rate: this.ctx.sampleRate }; }
  stopRecording() {
    const r = this.recording; this.recording = null; if (!r) return null;
    return { blob: encodeWav(r.chunks, r.rate), start: r.start, seconds: r.chunks.reduce((a, c) => a + c.length, 0) / r.rate };
  }

  // ---- transmit / loopback ------------------------------------------------
  async playTx(samples, rate = DECODER_RATE, { loopback = false, at = 0, volume = 0.7 } = {}) {
    await this.ensureContext();
    this.stopTx();
    const buf = this.ctx.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    const node = this.ctx.createBufferSource(); node.buffer = buf;
    this.txGain.gain.value = volume;
    if (loopback) { this.txLoopGain = this.ctx.createGain(); this.txLoopGain.gain.value = volume; node.connect(this.txLoopGain); this.txLoopGain.connect(this.inGain); }
    else node.connect(this.txGain);
    const when = at ? Math.max(this.ctx.currentTime, this.ctx.currentTime + (at - Date.now()) / 1000) : 0;
    node.start(when);
    this.txNode = node;
    return new Promise(res => { node.onended = () => { if (this.txNode === node) this.txNode = null; if (this.txLoopGain) { this.txLoopGain.disconnect(); this.txLoopGain = null; } res(); }; });
  }
  stopTx() { if (this.txNode) { const n = this.txNode; this.txNode = null; try { n.stop(); } catch { } } }
}

export function encodeWav(chunks, rate) {
  let n = 0; for (const c of chunks) n += c.length;
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44;
  for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) { const s = Math.max(-1, Math.min(1, c[i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: 'audio/wav' });
}
