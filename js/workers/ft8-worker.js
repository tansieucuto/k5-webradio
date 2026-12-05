// FT8/FT4 decoding off the UI thread. Uses ft8ts (GPL-3.0, port of WSJT-X).
import { decodeFT8, decodeFT4, HashCallBook, FT8History } from '../vendor/ft8ts.mjs';

const book = new HashCallBook();
const history = new FT8History();

self.onmessage = (ev) => {
  const { id, mode, samples, slotStart, depth = 2, freqLow = 200, freqHigh = 3000 } = ev.data;
  const t0 = performance.now();
  try {
    const opts = { sampleRate: 12000, freqLow, freqHigh, depth, hashCallBook: book };
    const res = mode === 'ft4' ? decodeFT4(samples, opts) : decodeFT8(samples, depth >= 3 ? { ...opts, history, slotStart } : opts);
    self.postMessage({ id, mode, slotStart, results: res, ms: performance.now() - t0 });
  } catch (e) {
    self.postMessage({ id, mode, slotStart, error: String(e), results: [] });
  }
};
