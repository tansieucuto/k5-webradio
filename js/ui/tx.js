import { T, L } from '../i18n.js';
import { encodeCW } from '../modes/cw.js';
import { encodeRTTY } from '../modes/rtty.js';
import { encodePSK } from '../modes/psk.js';
import { encodeAFSK, buildAX25 } from '../modes/afsk.js';
import { encodeNavtex } from '../modes/navtex.js';
import { encodeSSTV, SSTV_MODES } from '../modes/sstv.js';
import { encodeWefax } from '../modes/wefax.js';
import { encodeDTMF } from '../modes/misc.js';
import { encodePOCSAG } from '../modes/pocsag.js';
import { concat } from '../modes/base.js';

const FS = 12000;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const icon = id => `<svg class="ic"><use href="#i-${id}"/></svg>`;
let ft8lib = null;
const loadFt8 = async () => (ft8lib ||= await import('../vendor/ft8ts.mjs'));

export function testCard(W, H, call = 'K5 WEB RADIO') {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#0f2f4f'); grd.addColorStop(1, '#f2a93b');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  const bars = ['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f', '#000'];
  bars.forEach((b, i) => { g.fillStyle = b; g.fillRect(i * W / 8, 0, W / 8 + 1, H * 0.28); });
  for (let x = 0; x < W; x++) { const v = Math.round(x / W * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, H * 0.88, 1, H * 0.12); }
  g.fillStyle = '#0e1113'; g.fillRect(W * 0.06, H * 0.38, W * 0.88, H * 0.4);
  g.fillStyle = '#f2a93b'; g.font = `bold ${Math.round(H * 0.13)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(call, W / 2, H * 0.52);
  g.fillStyle = '#e6e8ea'; g.font = `${Math.round(H * 0.06)}px ui-monospace, monospace`;
  g.fillText(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', W / 2, H * 0.68);
  return c;
}
function canvasToRgba(src, W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const s = Math.max(W / src.width, H / src.height), w = src.width * s, h = src.height * s;
  g.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
  return g.getImageData(0, 0, W, H).data;
}
function overlayCall(rgba, W, H, call) {
  if (!call) return rgba;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.putImageData(new ImageData(new Uint8ClampedArray(rgba), W, H), 0, 0);
  const fs = Math.round(H * 0.09); g.font = `bold ${fs}px system-ui, sans-serif`; g.textBaseline = 'top';
  g.lineWidth = Math.max(2, fs / 8); g.strokeStyle = '#000'; g.fillStyle = '#fff';
  g.strokeText(call, fs * 0.4, fs * 0.3); g.fillText(call, fs * 0.4, fs * 0.3);
  return g.getImageData(0, 0, W, H).data;
}
function aprsPos(lat, lon) {
  const f = (v, d) => { const a = Math.abs(v), deg = Math.floor(a), min = (a - deg) * 60; return String(deg).padStart(d, '0') + min.toFixed(2).padStart(5, '0'); };
  return `${f(lat, 2)}${lat >= 0 ? 'N' : 'S'}/${f(lon, 3)}${lon >= 0 ? 'E' : 'W'}`;
}
function nextSlot(periodMs, parity) { // parity: 'any' | 0 | 1
  const now = Date.now(); let s = Math.ceil((now + 300) / periodMs) * periodMs;
  if (parity !== 'any') while (Math.floor(s / periodMs) % 2 !== +parity) s += periodMs;
  return s;
}

// ---- built-in test signals for each decoder ("Tín hiệu mẫu") ---------------
export async function demoSignal(id, p = {}) {
  switch (id) {
    case 'cw': return { samples: encodeCW('CQ CQ CQ DE XV9ABC XV9ABC K  TEST 599 TU', { freq: p.freq || 700, wpm: 22, amp: 0.5 }) };
    case 'rtty': return { samples: encodeRTTY('RYRYRY CQ CQ DE XV9ABC XV9ABC PSE K\nTHE QUICK BROWN FOX 1234567890\n', { freq: p.freq || 1000, shift: p.shift || 170, baud: p.baud || 45.45, reverse: p.reverse }) };
    case 'psk': return { samples: encodePSK('CQ CQ de XV9ABC XV9ABC pse k\nHello from K5 Web Radio 73\n', { freq: p.freq || 1000, baud: p.baud || 31.25, amp: 0.5 }) };
    case 'navtex': return { samples: encodeNavtex('ZCZC SA01\n060600 UTC DEC\nTEST MESSAGE K5 WEB RADIO\nBUOY 10-20.0N 107-05.0E OFF STATION.\nNNNN\n', { freq: p.freq || 1000 }) };
    case 'aprs': {
      const hf = p.preset === 'hf', cfg = hf ? { mark: 1600, space: 1800, baud: 300 } : {};
      const a = encodeAFSK(buildAX25({ src: 'XV9ABC-9', info: `!${aprsPos(10.7769, 106.7009)}>K5 Web Radio test` }), cfg);
      const b = encodeAFSK(buildAX25({ src: 'XV9ABC-7', info: L('>Dang thu giai ma APRS', '>Testing the APRS decoder') }), cfg);
      return { samples: concat([a, new Float32Array(FS / 2), b]) };
    }
    case 'dtmf': return { samples: encodeDTMF('0912345678*#ABCD') };
    case 'pocsag': return { samples: concat([new Float32Array(FS / 4), encodePOCSAG([{ addr: 1234567, func: 3, alpha: 'K5 WEB RADIO TEST' }, { addr: 2001, func: 0, numeric: '0901234567' }], { baud: 1200, amp: 0.4 })]) };
    case 'sstv': {
      const W = 320, H = 240; const rgba = canvasToRgba(testCard(W, H, 'XV9ABC'), W, H);
      return { samples: encodeSSTV('R36', rgba, { amp: 0.5 }) };
    }
    case 'wefax': {
      const W = 1810, H = 80; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.strokeStyle = '#000'; g.lineWidth = 3;
      for (let x = 0; x < W; x += 120) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      g.beginPath(); for (let x = 0; x < W; x++) g.lineTo(x, H / 2 + Math.sin(x / 90) * H * 0.3); g.stroke();
      g.fillStyle = '#000'; g.font = 'bold 40px system-ui'; g.fillText('WEFAX TEST  K5 WEB RADIO', 300, 50);
      const d = g.getImageData(0, 0, W, H).data, rows = [];
      for (let y = 0; y < H; y++) { const r = new Uint8Array(W); for (let x = 0; x < W; x++) r[x] = d[(y * W + x) * 4]; rows.push(r); }
      return { samples: encodeWefax(rows, { phasingLines: 44 }) };
    }
    case 'ft8': {
      const lib = await loadFt8(), ft4 = p.mode === 'ft4', period = ft4 ? 7500 : 15000;
      const enc = ft4 ? lib.encodeFT4 : lib.encodeFT8;
      const msgs = [['CQ XV9ABC OK30', 1200], ['XV9ABC JA1ABC PM95', 800], ['CQ DX VK2XYZ QF56', 1650]];
      let mix = null;
      for (const [m, f] of msgs) { const s = enc(m, { sampleRate: FS, baseFrequency: f }); if (!mix) mix = new Float32Array(s.length); for (let i = 0; i < s.length; i++) mix[i] += s[i] * 0.25; }
      return { samples: mix, at: nextSlot(period, 'any') + 500 };
    }
  }
  return null;
}

// ---- TX panel -----------------------------------------------------------------
const TX_MODES = [['tune', T('Tone chỉnh máy')], ['cw', 'CW'], ['rtty', 'RTTY'], ['psk31', 'PSK31'], ['psk63', 'PSK63'], ['psk125', 'PSK125'], ['sstv', 'SSTV'], ['aprs', 'APRS'], ['dtmf', 'DTMF'], ['ft8', 'FT8'], ['ft4', 'FT4']];

export class TxView {
  constructor(mode, { engine, store, toast }) {
    this.mode = mode; this.engine = engine; this.store = store; this.toast = toast;
    this.s = Object.assign({ tx: 'cw', text: 'CQ CQ DE XV9ABC XV9ABC K', call: '', freq: 1000, wpm: 20, volume: 0.6, loopback: true, sstvMode: 'M1', aprsComment: 'K5 Web Radio', lat: '', lon: '', ft8msg: 'CQ XV9ABC OK30', parity: 'any', dtmf: '123#' }, store.get('tx', {}));
    this.node = el('div', 'view');
    this.node.appendChild(el('div', 'notice', `<svg class="ic"><use href="#i-zap"/></svg><div>${L('Chỉ phát lên sóng khi bạn có giấy phép vô tuyến nghiệp dư và đúng dải tần được phép. Để thử an toàn, giữ bật <b>Chỉ thử vòng lặp</b>: tín hiệu đi thẳng vào bộ giải mã, không ra loa.', 'Only transmit on air if you hold an amateur radio licence and stay inside your permitted bands. To test safely keep <b>Loopback test only</b> on: the signal goes straight into the decoders, not to the speaker.')}</div>`));
    const grid = el('div', 'txgrid'); this.form = el('div', 'txform'); this.prev = el('div', 'txprev');
    grid.append(this.form, this.prev); this.node.appendChild(grid);
    this.image = null; this.render();
  }
  persist() { this.store.set('tx', { ...this.s }); }
  field(label, input) { const f = el('label', 'ctl', `<span>${label}</span>`); f.appendChild(input); return f; }
  input(key, type = 'text', attrs = {}) {
    const i = el(type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') i.type = type;
    Object.assign(i, attrs); i.value = this.s[key];
    i.oninput = () => { this.s[key] = type === 'number' ? +i.value : i.value; this.persist(); };
    return i;
  }
  select(key, opts, onchange) {
    const s = el('select'); for (const [v, t] of opts) s.add(new Option(t, v)); s.value = this.s[key];
    s.onchange = () => { this.s[key] = s.value; this.persist(); onchange && onchange(); }; return s;
  }
  render() {
    const f = this.form; f.innerHTML = '';
    const top = el('div', 'fields');
    top.append(this.field(T('Chế độ phát'), this.select('tx', TX_MODES, () => this.render())));
    const m = this.s.tx;
    if (['tune', 'cw', 'rtty', 'psk31', 'psk63', 'psk125'].includes(m)) top.append(this.field(T('Tần số âm'), this.input('freq', 'number', { min: 300, max: 2700, step: 10 })));
    if (m === 'ft8' || m === 'ft4') top.append(this.field(T('Tần số âm'), this.input('freq', 'number', { min: 200, max: 3000, step: 10 })), this.field(T('Chu kỳ'), this.select('parity', [['any', T('Kế tiếp')], ['0', T('Chẵn (00/30)')], ['1', T('Lẻ (15/45)')]])));
    if (m === 'cw') top.append(this.field('WPM', this.input('wpm', 'number', { min: 5, max: 45, step: 1 })));
    if (['sstv', 'aprs'].includes(m)) top.append(this.field(T('Hô hiệu'), this.input('call', 'text', { placeholder: 'XV9ABC', maxLength: 9 })));
    if (m === 'sstv') top.append(this.field(T('Chế độ SSTV'), this.select('sstvMode', Object.entries(SSTV_MODES).map(([k, v]) => [k, v.name]))));
    f.appendChild(top);
    if (['cw', 'rtty', 'psk31', 'psk63', 'psk125'].includes(m)) f.appendChild(this.field(T('Nội dung'), this.input('text', 'textarea', { rows: 4 })));
    if (m === 'dtmf') f.appendChild(this.field(T('Dãy phím'), this.input('dtmf')));
    if (m === 'ft8' || m === 'ft4') f.appendChild(this.field(T('Tin nhắn (tối đa 13 ký tự cho văn bản tự do)'), this.input('ft8msg')));
    if (m === 'aprs') {
      const row = el('div', 'fields');
      const gps = el('button', 'btn sm', `${icon('map')}<span>${T('Lấy vị trí')}</span>`);
      const lat = this.input('lat', 'text', { placeholder: '10.7769' }), lon = this.input('lon', 'text', { placeholder: '106.7009' });
      gps.onclick = () => navigator.geolocation?.getCurrentPosition(p => { lat.value = this.s.lat = p.coords.latitude.toFixed(5); lon.value = this.s.lon = p.coords.longitude.toFixed(5); this.persist(); }, () => this.toast(T('Không lấy được vị trí')));
      row.append(this.field(T('Vĩ độ'), lat), this.field(T('Kinh độ'), lon), gps);
      f.append(row, this.field(T('Ghi chú'), this.input('aprsComment')));
    }
    const bottom = el('div', 'fields');
    const vol = this.input('volume', 'range', { min: 0.05, max: 1, step: 0.05 }); vol.oninput = () => { this.s.volume = +vol.value; this.persist(); };
    bottom.append(this.field(T('Mức ra'), vol));
    const lb = el('label', 'switch', '<input type="checkbox"><span></span>' + T('Chỉ thử vòng lặp (không ra loa)'));
    lb.querySelector('input').checked = this.s.loopback; lb.querySelector('input').onchange = e => { this.s.loopback = e.target.checked; this.persist(); };
    bottom.append(lb);
    f.appendChild(bottom);
    const act = el('div', 'fields');
    this.bSend = el('button', 'btn primary', `${icon('send')}<span>${T('Phát')}</span>`); this.bStop = el('button', 'btn', `${icon('stop')}<span>${T('Dừng')}</span>`);
    this.status = el('span', 'mono'); this.status.style.cssText = 'color:var(--muted);font-size:12.5px;align-self:center';
    this.bSend.onclick = () => this.send(); this.bStop.onclick = () => { this.engine.stopTx(); this.status.textContent = T('Đã dừng'); clearInterval(this.cd); };
    act.append(this.bSend, this.bStop, this.status); f.appendChild(act);
    this.renderPreview();
  }
  renderPreview() {
    const p = this.prev; p.innerHTML = '';
    if (this.s.tx === 'sstv') {
      const m = SSTV_MODES[this.s.sstvMode], H = m.syncs * m.rowsPerSync;
      const c = el('canvas'); c.width = m.width; c.height = H;
      const src = this.image || testCard(m.width, H, this.s.call || 'K5 WEB RADIO');
      c.getContext('2d').putImageData(new ImageData(overlayCall(canvasToRgba(src, m.width, H), m.width, H, this.image ? this.s.call : ''), m.width, H), 0, 0);
      const pick = el('label', 'btn sm', `${icon('image')}<span>${T('Chọn ảnh')}</span><input type="file" accept="image/*" hidden>`);
      pick.querySelector('input').onchange = async e => { const file = e.target.files[0]; if (!file) return; this.image = await createImageBitmap(file); this.renderPreview(); };
      const info = el('span', 'mono', `${m.width} x ${H}  ·  ${T('{s} giây', { s: Math.round(m.line * m.syncs / 1000) })}`);
      info.style.cssText = 'font-size:12px;color:var(--muted)';
      p.append(c, pick, info);
    } else {
      p.innerHTML = `<b style="font-size:13px">${T('Cách nối để phát')}</b><p style="margin:0;color:var(--muted);font-size:13px">${L('Ngõ ra tai nghe của máy, qua bộ suy giảm mạnh (khoảng -40 dB) và tụ cách ly, vào chân mic của đàm. Bật VOX trên đàm, hoặc dùng mạch PTT riêng. Chỉnh mức ra nhỏ dần đến khi không còn méo.', 'Headphone output of this device, through a strong attenuator (about -40 dB) and a DC blocking capacitor, into the radio mic input. Turn on VOX on the radio or use a separate PTT circuit. Lower the output level until there is no distortion.')}</p>`;
    }
  }
  async build() {
    const s = this.s, m = s.tx;
    switch (m) {
      case 'tune': { const n = FS * 5, y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = 0.7 * Math.sin(2 * Math.PI * s.freq * i / FS); return { samples: y }; }
      case 'cw': return { samples: encodeCW(s.text, { freq: s.freq, wpm: s.wpm }) };
      case 'rtty': return { samples: encodeRTTY(s.text, { freq: s.freq }) };
      case 'psk31': case 'psk63': case 'psk125': return { samples: encodePSK(s.text, { freq: s.freq, baud: { psk31: 31.25, psk63: 62.5, psk125: 125 }[m] }) };
      case 'dtmf': return { samples: encodeDTMF(s.dtmf) };
      case 'sstv': {
        const md = SSTV_MODES[s.sstvMode], H = md.syncs * md.rowsPerSync;
        const src = this.image || testCard(md.width, H, s.call || 'K5 WEB RADIO');
        return { samples: encodeSSTV(s.sstvMode, overlayCall(canvasToRgba(src, md.width, H), md.width, H, this.image ? s.call : '')) };
      }
      case 'aprs': {
        if (!/^[A-Z0-9]{3,6}(-\d{1,2})?$/i.test(s.call)) throw new Error(T('Nhập hô hiệu hợp lệ, ví dụ XV9ABC-9'));
        const lat = parseFloat(s.lat), lon = parseFloat(s.lon);
        const info = isFinite(lat) && isFinite(lon) ? `!${aprsPos(lat, lon)}>${s.aprsComment}` : `>${s.aprsComment}`;
        return { samples: encodeAFSK(buildAX25({ src: s.call.toUpperCase(), info })) };
      }
      case 'ft8': case 'ft4': {
        const lib = await loadFt8(), ft4 = m === 'ft4';
        const y = (ft4 ? lib.encodeFT4 : lib.encodeFT8)(s.ft8msg.toUpperCase(), { sampleRate: FS, baseFrequency: s.freq });
        return { samples: y.map(v => v * 0.8), at: nextSlot(ft4 ? 7500 : 15000, s.parity) + 500 };
      }
    }
  }
  async send() {
    let sig;
    try { sig = await this.build(); } catch (e) { this.toast(e.message); return; }
    if (!sig) return;
    clearInterval(this.cd);
    const secs = (sig.samples.length / FS).toFixed(1);
    if (sig.at) this.cd = setInterval(() => { const w = (sig.at - Date.now()) / 1000; this.status.textContent = w > 0 ? T('Chờ chu kỳ: {s} s', { s: w.toFixed(1) }) : T('Đang phát {s} s', { s: secs }); if (w < -sig.samples.length / FS) clearInterval(this.cd); }, 200);
    else this.status.textContent = T('Đang phát {s} s', { s: secs });
    await this.engine.playTx(sig.samples, FS, { loopback: this.s.loopback, at: sig.at, volume: this.s.volume });
    clearInterval(this.cd); this.status.textContent = 'Xong';
  }
  text() { return ''; }
  clear() {}
}
