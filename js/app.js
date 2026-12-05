import { T, L, LANG, setLang, translateDom } from './i18n.js';
import { AudioEngine, DECODER_RATE } from './audio/engine.js';
import { Waterfall } from './ui/waterfall.js';
import { MODES, MODE_BY_ID } from './modes/registry.js';
import { TextView, FT8View, SSTVView, WefaxView, PacketView, PageView, HellView, download } from './ui/views.js';
import { TxView, demoSignal } from './ui/tx.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const icon = id => `<svg class="ic"><use href="#i-${id}"/></svg>`;
const fmt = (v, d = 1) => (LANG === 'en' ? Number(v).toFixed(d) : Number(v).toFixed(d).replace('.', ','));

// ---- persistence (localStorage may be missing or blocked) -------------------
const store = {
  get(k, d) { try { const v = localStorage.getItem('k5wr.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('k5wr.' + k, JSON.stringify(v)); } catch { } }
};
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }

// ---- core objects ----------------------------------------------------------------
const engine = new AudioEngine();
engine.settings = { ...engine.settings, ...store.get('monitor', {}) };
const wf = new Waterfall($('#wf'), { onPick: f => onPick(f) });
const wfs = Object.assign({ range: '0,4000', minDb: -110, maxDb: -30, speed: 25, palette: 'default' }, store.get('wf', {}));

const params = {};      // per-mode parameters
const decoders = {};    // per-mode decoder instances
const views = {};       // per-mode output views (kept while switching)
const pinned = new Set(store.get('pinned', []));
let active = store.get('mode', 'listen');
if (!MODE_BY_ID[active]) active = 'listen';

for (const m of MODES) params[m.id] = { ...(m.Decoder ? m.Decoder.defaults : {}), ...(m.defaults || {}), ...(m.presets ? { preset: Object.keys(m.presets)[0] } : {}), ...store.get('params.' + m.id, {}) };

function decoderParams(m) {
  const p = { ...params[m.id] };
  if (m.presets) Object.assign(p, m.presets[p.preset] || {});
  return p;
}
function getDecoder(id) {
  const m = MODE_BY_ID[id];
  if (!m.Decoder) return null;
  if (!decoders[id]) {
    const d = new m.Decoder(DECODER_RATE, decoderParams(m));
    d.on(e => onDecoderEvent(id, e));
    decoders[id] = d;
  }
  return decoders[id];
}
const isRunning = id => id === active || pinned.has(id);

// ---- FT8 / FT4 slot collector ---------------------------------------------------
const ft8 = {
  worker: null, ring: new Float32Array(DECODER_RATE * 20), idx: 0, offset: null, done: new Set(), busy: false, seq: 0,
  ensure() {
    if (this.worker) return;
    try {
      this.worker = new Worker(new URL('./workers/ft8-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = e => this.result(e.data);
      this.worker.onerror = e => { toast(T('Không chạy được bộ giải mã FT8: ') + (e.message || T('lỗi worker'))); };
    } catch (e) { toast(T('Trình duyệt không hỗ trợ module worker cho FT8')); }
  },
  push(x, now) {
    const R = this.ring, L = R.length;
    for (let i = 0; i < x.length; i++) R[(this.idx + i) % L] = x[i];
    this.idx += x.length;
    // map sample index -> wall-clock ms; smooth out block jitter
    const latency = (engine.ctx?.baseLatency || 0.01) * 1000 + 46;
    const off = now - latency - this.idx / DECODER_RATE * 1000;
    this.offset = this.offset == null || Math.abs(off - this.offset) > 500 ? off : this.offset + (off - this.offset) * 0.02;
    const p = params.ft8, period = p.mode === 'ft4' ? 7500 : 15000, decodeAt = p.mode === 'ft4' ? 6400 : 13800;
    const t = now + (+p.clockOffset || 0), slot = Math.floor(t / period) * period;
    if (t - slot >= decodeAt && !this.done.has(slot)) {
      this.done.add(slot); if (this.done.size > 50) this.done = new Set([...this.done].slice(-10));
      this.decode(slot, period, p);
    }
    const v = views.ft8; if (v) v.setInfo(`${p.mode.toUpperCase()}  ·  ${T('còn {s} s', { s: ((period - (t - slot)) / 1000).toFixed(0) })}${this.busy ? T('  ·  đang giải mã') : ''}`);
  },
  decode(slot, period, p) {
    this.ensure(); if (!this.worker) return;
    const n = Math.round(period / 1000 * DECODER_RATE), out = new Float32Array(n);
    const startIdx = Math.round((slot - (+p.clockOffset || 0) - this.offset) / 1000 * DECODER_RATE);
    let have = 0;
    for (let i = 0; i < n; i++) { const k = startIdx + i; if (k >= 0 && k < this.idx && this.idx - k < this.ring.length) { out[i] = this.ring[k % this.ring.length]; have++; } }
    if (have < n * 0.6) return;
    if (this.busy) return; // previous decode still running: skip rather than pile up
    this.busy = true;
    this.worker.postMessage({ id: ++this.seq, mode: p.mode, samples: out, slotStart: slot, depth: +p.depth }, [out.buffer]);
  },
  result(r) {
    this.busy = false;
    if (r.error) { console.warn(r.error); return; }
    views.ft8?.add(r.slotStart, r.results, r.mode, r.ms);
    markRunning();
  }
};

// ---- audio routing ----------------------------------------------------------------
engine.on(e => {
  if (e.type === 'samples') {
    const now = Date.now();
    for (const m of MODES) {
      if (!isRunning(m.id)) continue;
      if (m.id === 'ft8') ft8.push(e.samples, now);
      else if (m.Decoder) getDecoder(m.id).process(e.samples);
    }
  } else if (e.type === 'input') {
    const live = e.kind === 'live' || e.kind === 'file';
    const b = $('#btnStart'); b.classList.toggle('live', live);
    b.querySelector('use').setAttribute('href', live ? '#i-stop' : '#i-play');
    b.querySelector('span').textContent = live ? T('Dừng') : T('Bắt đầu');
    if (e.kind === 'file') toast(T('Đang phát file {name} vào bộ giải mã', { name: e.label }));
    if (e.kind === 'ended') toast(T('Hết file'));
    renderListenFacts();
    keepAwake(live);
  }
});

function onDecoderEvent(id, e) {
  const v = views[id];
  if (e.type === 'stat') { if (id === active) showStat(MODE_BY_ID[id], e); }
  if (v && v.handle) v.handle(e);
  if (id === 'wefax' && e.type === 'phased') views.wefax?.redraw(decoders.wefax.renderAll());
}
function showStat(m, e) {
  const st = $('#status');
  if (!m.stat) return;
  let q = e.quality;
  if (q === undefined && e.snr !== undefined) q = Math.min(1, Math.max(0, e.snr / 30));
  st.innerHTML = `${q !== undefined ? `<span class="q"><i style="width:${Math.round(q * 100)}%"></i></span>` : ''}<span>${m.stat(e)}</span>`;
}

// ---- rail ------------------------------------------------------------------------
function buildRail() {
  const rail = $('#rail'); rail.innerHTML = '';
  let group = null;
  for (const m of MODES) {
    if (m.group !== group) { group = m.group; rail.appendChild(el('h3', '', group)); }
    const b = el('button', '', `<span class="code">${m.code}</span><span class="name">${m.name}</span><span class="dot" aria-hidden="true"></span>`);
    b.dataset.id = m.id; b.title = m.name;
    b.onclick = () => selectMode(m.id);
    rail.appendChild(b);
  }
}
function markRunning() {
  for (const b of $('#rail').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.id === active);
    b.classList.toggle('running', pinned.has(b.dataset.id) && b.dataset.id !== active);
  }
}

// ---- mode panel -------------------------------------------------------------------
function viewFor(m) {
  if (views[m.id]) return views[m.id];
  let v;
  switch (m.output) {
    case 'text': v = new TextView(m); break;
    case 'ft8': v = new FT8View(m, { getMe: () => ({ call: params.ft8.myCall, grid: params.ft8.myGrid }) }); break;
    case 'sstv': v = new SSTVView(m, { onManual: () => { getDecoder('sstv').startManual(params.sstv.manualMode); toast(T('Chờ xung đồng bộ của ') + params.sstv.manualMode); }, onStop: () => getDecoder('sstv').stop() }); break;
    case 'wefax': v = new WefaxView(m, {
      onStart: () => getDecoder('wefax').start(), onStop: () => getDecoder('wefax').stop(),
      onAlign: x => { const d = getDecoder('wefax'); d.params.offset = ((d.params.offset + x) % 1 + 1) % 1; v.redraw(d.renderAll()); },
      onSlant: ppm => { const d = getDecoder('wefax'); d.params.slantPpm = ppm; v.redraw(d.renderAll()); }
    }); break;
    case 'packets': v = new PacketView(m); break;
    case 'pages': v = new PageView(m); break;
    case 'hell': v = new HellView(m); break;
    case 'tx': v = new TxView(m, { engine, store, toast }); break;
    case 'listen': v = listenView(); break;
  }
  views[m.id] = v;
  return v;
}

function listenView() {
  const node = el('div', 'view');
  node.innerHTML = `
    <div class="intro">
      <div class="lead">${L(`
        <h2>Nghe đàm qua máy tính hoặc điện thoại</h2>
        <ol>
          <li>Nối jack loa của đàm vào cổng mic/line (có bộ suy giảm và biến áp cách ly).</li>
          <li>Chọn nguồn âm thanh ở thanh trên rồi bấm <b>Bắt đầu</b>. Trình duyệt sẽ xin quyền dùng micro.</li>
          <li>Chỉnh âm lượng đàm để thanh mức ở vùng xanh, đỉnh khoảng -20 đến -6 dB.</li>
          <li>Chọn chế độ ở cột trái. Nhấp lên thác nước để đặt tần số giải mã.</li>
        </ol>
        <p style="margin:10px 0 0">Chưa có đàm? Mở một chế độ bất kỳ rồi bấm <b>Tín hiệu mẫu</b> để thử bộ giải mã ngay.</p>`, `
        <h2>Listen to your radio on a computer or phone</h2>
        <ol>
          <li>Connect the radio's speaker jack to the mic/line input (through an attenuator and a 1:1 isolation transformer).</li>
          <li>Pick the audio source in the top bar and press <b>Start</b>. The browser will ask for microphone access.</li>
          <li>Set the radio volume so the level meter sits in the green, peaks around -20 to -6 dB.</li>
          <li>Pick a mode on the left. Click the waterfall to set the decoder frequency.</li>
        </ol>
        <p style="margin:10px 0 0">No radio yet? Open any mode and press <b>Test signal</b> to try the decoder right away.</p>`)}
      </div>
      <div class="facts" id="facts"></div>
    </div>`;
  return { node, text: () => '', clear() { } };
}
function renderListenFacts() {
  const f = document.getElementById('facts'); if (!f) return;
  const ctx = engine.ctx;
  const rows = [
    [T('Trạng thái'), engine.stream ? T('Đang nghe') : engine.fileNode ? T('Đang phát file') : T('Chưa bắt đầu')],
    [T('Nguồn'), engine.stream?.getAudioTracks()[0]?.label || (engine.fileNode ? 'File' : '--')],
    [T('Tần số lấy mẫu'), ctx ? `${ctx.sampleRate} Hz` : '--'],
    [T('Giải mã ở'), `${DECODER_RATE} Hz`],
    [T('Độ phân giải phổ'), ctx && engine.analyser ? `${fmt(ctx.sampleRate / engine.analyser.fftSize, 1)} Hz` : '--'],
    [T('Đang chạy nền'), [...pinned].map(id => MODE_BY_ID[id]?.code).filter(Boolean).join(', ') || T('Không')]
  ];
  f.innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
}

function buildControls(m) {
  const box = $('#controls'); box.innerHTML = '';
  for (const c of m.controls || []) {
    const p = params[m.id];
    const wrap = el('label', 'ctl' + (c.type === 'range' ? ' range' : ''));
    if (c.type === 'toggle') {
      wrap.className = 'switch';
      wrap.innerHTML = `<input type="checkbox"><span></span>${c.label}`;
      const i = wrap.querySelector('input'); i.checked = !!p[c.key];
      i.onchange = () => setParam(m, c.key, i.checked);
    } else if (c.type === 'select') {
      wrap.innerHTML = `<span>${c.label}</span>`;
      const s = el('select'); for (const [v, t] of c.options) s.add(new Option(t, v));
      s.value = String(p[c.key]); s.onchange = () => setParam(m, c.key, isNaN(+s.value) || s.value === '' ? s.value : +s.value);
      wrap.appendChild(s);
    } else if (c.type === 'number') {
      wrap.innerHTML = `<span>${c.label}</span><span class="unit" data-unit="${c.unit || ''}"></span>`;
      const i = el('input'); i.type = 'number'; Object.assign(i, { min: c.min, max: c.max, step: c.step }); i.value = p[c.key]; i.dataset.key = c.key;
      i.onchange = () => { const v = Math.min(c.max, Math.max(c.min, +i.value)); i.value = v; setParam(m, c.key, v); };
      wrap.querySelector('.unit').appendChild(i);
    } else if (c.type === 'text') {
      wrap.innerHTML = `<span>${c.label}</span>`;
      const i = el('input'); i.type = 'text'; i.placeholder = c.placeholder || ''; i.maxLength = c.maxLength || 40; i.value = p[c.key] || '';
      i.style.width = '120px'; i.style.textTransform = 'uppercase'; i.autocapitalize = 'characters'; i.spellcheck = false;
      i.onchange = () => setParam(m, c.key, i.value.trim().toUpperCase());
      wrap.appendChild(i);
    } else if (c.type === 'range') {
      wrap.innerHTML = `<span>${c.label} <span class="val"></span></span>`;
      const i = el('input'); i.type = 'range'; Object.assign(i, { min: c.min, max: c.max, step: c.step }); i.value = p[c.key];
      const val = wrap.querySelector('.val'); const show = () => { val.textContent = c.fmt ? c.fmt(+i.value) : i.value; }; show();
      i.oninput = show; i.onchange = () => setParam(m, c.key, +i.value);
      wrap.appendChild(i);
    }
    box.appendChild(wrap);
  }
}
function setParam(m, key, value) {
  params[m.id][key] = value;
  store.set('params.' + m.id, params[m.id]);
  if (decoders[m.id]) decoders[m.id].setParams(decoderParams(m));
  if (key === 'mode' && m.id === 'ft8') ft8.done.clear();
  updateMarkers();
}

function selectMode(id) {
  const m = MODE_BY_ID[id]; if (!m) return;
  active = id; store.set('mode', id);
  $('#modeTitle').textContent = m.name;
  $('#modeHint').textContent = m.hint || '';
  $('#status').innerHTML = '';
  buildControls(m);
  const out = $('#output'); out.innerHTML = '';
  const v = viewFor(m); out.appendChild(v.node);
  if (m.Decoder) getDecoder(id);
  const hasOut = !['listen', 'tx'].includes(id);
  $('#btnDemo').hidden = !(m.Decoder || id === 'ft8') || id === 'hell';
  for (const b of ['#btnPin', '#btnCopy', '#btnSave', '#btnClear']) $(b).hidden = !hasOut;
  $('#btnPin').setAttribute('aria-pressed', pinned.has(id) ? 'true' : 'false');
  if (id === 'listen') renderListenFacts();
  markRunning(); updateMarkers();
  if (wfs.range === 'narrow') applyRange();
}

function updateMarkers() {
  const m = MODE_BY_ID[active], d = decoders[active];
  wf.setMarkers(d ? d.markers() : []);
}

function onPick(f) {
  const m = MODE_BY_ID[active];
  if (!m.clickParam) return;
  let v = f;
  if (['cw', 'psk', 'hell'].includes(m.id)) v = wf.peakNear(f, 25) ?? f; // snap onto the trace
  setParam(m, m.clickParam, v);
  const inp = $('#controls').querySelector(`input[data-key="${m.clickParam}"]`); if (inp) inp.value = v;
  toast(`${m.code}: ${v} Hz`);
}

// ---- panel actions ------------------------------------------------------------------
$('#btnPin').onclick = () => {
  if (pinned.has(active)) pinned.delete(active); else pinned.add(active);
  store.set('pinned', [...pinned]);
  $('#btnPin').setAttribute('aria-pressed', pinned.has(active) ? 'true' : 'false');
  toast(pinned.has(active) ? T('Sẽ tiếp tục giải mã khi chuyển chế độ') : T('Chỉ giải mã khi đang mở'));
  markRunning();
};
$('#btnCopy').onclick = async () => {
  const t = views[active]?.text?.() || '';
  if (!t) { toast(T('Chưa có nội dung để sao chép')); return; }
  try { await navigator.clipboard.writeText(t); toast(T('Đã sao chép')); } catch { toast(T('Không sao chép được')); }
};
$('#btnSave').onclick = () => views[active]?.save ? views[active].save() : toast(T('Không có gì để lưu'));
$('#btnClear').onclick = () => views[active]?.clear?.();
$('#btnDemo').onclick = async () => {
  const sig = await demoSignal(active, params[active]);
  if (!sig) return;
  try {
    if (!wf.analyser) { await engine.ensureContext(); attachAnalyser(); }
    if (sig.at) toast(T('Tín hiệu mẫu sẽ phát ở chu kỳ kế tiếp ({s} giây)', { s: Math.ceil((sig.at - Date.now()) / 1000) }));
    else toast(T('Đang phát tín hiệu mẫu {s} giây', { s: Math.round(sig.samples.length / DECODER_RATE) }));
    await engine.playTx(sig.samples, DECODER_RATE, { loopback: true, at: sig.at, volume: 0.5 });
  } catch (e) { toast(T('Không phát được: ') + e.message); }
};

// ---- input / start ------------------------------------------------------------------
async function refreshDevices() {
  const sel = $('#inputSelect'), cur = store.get('input', '');
  const ins = await AudioEngine.listInputs();
  sel.innerHTML = '';
  sel.add(new Option(T('Micro mặc định'), ''));
  ins.forEach((d, i) => { if (d.deviceId && d.deviceId !== 'default') sel.add(new Option(d.label || T('Đầu vào {n}', { n: i + 1 }), d.deviceId)); });
  sel.value = [...sel.options].some(o => o.value === cur) ? cur : '';
  const outs = await AudioEngine.listOutputs();
  if (outs.length && typeof AudioContext.prototype.setSinkId === 'function') {
    $('#outputField').hidden = false;
    const os = $('#outputSelect'); os.innerHTML = ''; os.add(new Option(T('Mặc định'), ''));
    outs.forEach((d, i) => { if (d.deviceId && d.deviceId !== 'default') os.add(new Option(d.label || T('Loa {n}', { n: i + 1 }), d.deviceId)); });
  }
}
$('#inputSelect').onchange = async () => { store.set('input', $('#inputSelect').value); if (engine.stream) await start(); };
$('#outputSelect').onchange = async () => { try { await engine.ensureContext(); await engine.setOutput($('#outputSelect').value); } catch (e) { toast(T('Không đổi được loa: ') + e.message); } };

async function start() {
  try {
    const label = await engine.startInput($('#inputSelect').value);
    attachAnalyser();
    await refreshDevices();
    if (/micro|built-in|internal|tích hợp/i.test(label || '') && engine.settings.monitor) toast(T('Đang dùng micro trong máy: có thể bị hú nếu bật loa. Nên dùng tai nghe hoặc tắt loa.'));
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? T('Bạn chưa cho phép dùng micro') : T('Không mở được âm thanh: ') + e.message);
  }
}
$('#btnStart').onclick = async () => {
  if (engine.stream || engine.fileNode) { await engine.stop(); return; }
  await start();
};
$('#fileInput').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { await engine.playFile(f); attachAnalyser(); } catch (err) { toast(T('Không đọc được file: ') + err.message); }
  e.target.value = '';
};
navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);

// ---- monitor controls ---------------------------------------------------------------------
function bindMonitor() {
  const s = engine.settings;
  const mon = $('#btnMonitor');
  const showMon = () => { mon.setAttribute('aria-pressed', s.monitor); mon.querySelector('use').setAttribute('href', s.monitor ? '#i-vol' : '#i-mute'); mon.querySelector('span').textContent = s.monitor ? T('Loa bật') : T('Loa tắt'); };
  const save = p => { engine.apply(p); store.set('monitor', engine.settings); };
  mon.onclick = () => { save({ monitor: !s.monitor }); showMon(); }; showMon();
  const vol = $('#volume'); vol.value = s.volume; vol.oninput = () => save({ volume: +vol.value });
  const ig = $('#inGain'), igo = $('#inGainOut'); ig.value = s.inGain; igo.textContent = fmt(s.inGain) + 'x';
  ig.oninput = () => { igo.textContent = fmt(+ig.value) + 'x'; save({ inGain: +ig.value }); };
  const fp = $('#filterPreset'), cf = $('#customFilter'), lo = $('#lowCut'), hi = $('#highCut');
  const pre = s.filterOn ? (['300,2700', '200,3000', '500,900', '100,4500'].includes(`${s.lowCut},${s.highCut}`) ? `${s.lowCut},${s.highCut}` : 'custom') : 'off';
  fp.value = pre; cf.hidden = pre !== 'custom'; lo.value = s.lowCut; hi.value = s.highCut;
  fp.onchange = () => {
    cf.hidden = fp.value !== 'custom';
    if (fp.value === 'off') save({ filterOn: false });
    else if (fp.value === 'custom') save({ filterOn: true, lowCut: +lo.value, highCut: +hi.value });
    else { const [a, b] = fp.value.split(',').map(Number); lo.value = a; hi.value = b; save({ filterOn: true, lowCut: a, highCut: b }); }
  };
  lo.onchange = hi.onchange = () => save({ filterOn: true, lowCut: +lo.value, highCut: Math.max(+lo.value + 100, +hi.value) });
  const nr = $('#nr'), nro = $('#nrOut'); nr.value = s.nr; nro.textContent = Math.round(s.nr * 100) + '%';
  nr.oninput = () => { nro.textContent = Math.round(nr.value * 100) + '%'; save({ nr: +nr.value }); };
  $('#anf').checked = s.anf; $('#anf').onchange = e => save({ anf: e.target.checked });
  $('#agc').checked = s.agc; $('#agc').onchange = e => save({ agc: e.target.checked });
}

// ---- recording -------------------------------------------------------------------------------
$('#btnRec').onclick = () => {
  const b = $('#btnRec');
  if (!engine.recording) {
    if (!engine.ctx) { toast(T('Bấm Bắt đầu trước khi ghi')); return; }
    engine.startRecording(); b.classList.add('on'); b.querySelector('span').textContent = T('Dừng ghi');
    recTimer = setInterval(() => { b.querySelector('span').textContent = T('Dừng ghi {s} s', { s: Math.round((Date.now() - engine.recording.start) / 1000) }); }, 500);
    return;
  }
  clearInterval(recTimer);
  const r = engine.stopRecording(); b.classList.remove('on'); b.querySelector('span').textContent = T('Ghi');
  if (!r) return;
  const name = `k5_${new Date(r.start).toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '_')}.wav`;
  const li = el('li', '', `<a href="#">${icon('download')}${name}</a><span>${Math.round(r.seconds)} s</span>`);
  li.querySelector('a').onclick = ev => { ev.preventDefault(); download(r.blob, name); };
  $('#recs').prepend(li);
};
let recTimer = 0;

// ---- waterfall toolbar ---------------------------------------------------------------------
function attachAnalyser() { wf.setAnalyser(engine.analyser); $('#wf').classList.add('live'); applyRange(); }
function applyRange() {
  const r = wfs.range;
  for (const b of $('#wfRange').querySelectorAll('button')) b.classList.toggle('on', b.dataset.r === r);
  if (r === 'narrow') {
    const mk = decoders[active]?.markers() || [];
    const fs = mk.map(m => m.f);
    const c = fs.length ? (Math.min(...fs) + Math.max(...fs)) / 2 : 1500, half = Math.max(250, fs.length ? (Math.max(...fs) - Math.min(...fs)) * 0.9 : 250);
    if (wf.analyser) wf.analyser.fftSize = 32768;
    wf.setRange(Math.max(0, Math.round(c - half)), Math.round(c + half));
  } else {
    if (wf.analyser) wf.analyser.fftSize = 8192;
    const [a, b] = r.split(',').map(Number); wf.setRange(a, b);
  }
  if (wf.analyser) wf.setAnalyser(wf.analyser);
}
$('#wfRange').onclick = e => { const b = e.target.closest('button'); if (!b) return; wfs.range = b.dataset.r; store.set('wf', wfs); applyRange(); };
const wfMin = $('#wfMin'), wfMax = $('#wfMax');
wfMin.value = wfs.minDb; wfMax.value = wfs.maxDb; wf.minDb = wfs.minDb; wf.maxDb = wfs.maxDb;
wfMin.oninput = () => { wf.minDb = wfs.minDb = Math.min(+wfMin.value, wf.maxDb - 10); store.set('wf', wfs); };
wfMax.oninput = () => { wf.maxDb = wfs.maxDb = Math.max(+wfMax.value, wf.minDb + 10); store.set('wf', wfs); };
$('#wfAuto').onclick = () => { const r = wf.autoLevel(); if (!r) { toast(T('Chưa có tín hiệu để chỉnh')); return; } wfMin.value = wfs.minDb = r.minDb; wfMax.value = wfs.maxDb = r.maxDb; store.set('wf', wfs); };
$('#wfSpeed').value = wfs.speed; wf.speed = +wfs.speed; $('#wfSpeed').onchange = e => { wf.speed = wfs.speed = +e.target.value; store.set('wf', wfs); };
$('#wfPalette').value = wfs.palette; wf.setPalette(wfs.palette); $('#wfPalette').onchange = e => { wfs.palette = e.target.value; wf.setPalette(wfs.palette); store.set('wf', wfs); };
$('#wfPause').onclick = () => { wf.paused = !wf.paused; $('#wfPause').setAttribute('aria-pressed', wf.paused); };

// ---- meter + clock -------------------------------------------------------------------------
let peakHold = 0;
setInterval(() => {
  const { rms, peak } = engine.level;
  const db = 20 * Math.log10(peak + 1e-9), pct = Math.max(0, Math.min(100, (db + 60) / 60 * 100));
  peakHold = Math.max(pct, peakHold - 1.5);
  $('#meterFill').style.width = `${Math.max(0, Math.min(100, (20 * Math.log10(rms + 1e-9) + 60) / 60 * 100))}%`;
  $('#meterPeak').style.left = `calc(${peakHold}% - 2px)`;
  $('#meterDb').textContent = engine.ctx && (engine.stream || engine.fileNode || engine.txNode) ? `${db < -99 ? '-99' : db.toFixed(0)} dB` : '-- dB';
  if (!engine.stream && !engine.fileNode && !engine.txNode) engine.level = { rms: 0, peak: 0 };
}, 100);
setInterval(() => { $('#clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC'; }, 250);

// ---- keep the phone screen on while listening -------------------------------------------
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not allowed: ignore */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && (engine.stream || engine.fileNode)) keepAwake(true); });

// ---- PWA -----------------------------------------------------------------------------------------
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#btnInstall').hidden = false; });
$('#btnInstall').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#btnInstall').hidden = true; };
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });

// ---- language ---------------------------------------------------------------------------------
for (const b of document.querySelectorAll('#langSeg button')) {
  b.classList.toggle('on', b.dataset.l === LANG);
  b.onclick = () => { if (b.dataset.l === LANG) return; setLang(b.dataset.l); location.reload(); };
}

// ---- boot ----------------------------------------------------------------------------------------
translateDom();
buildRail();
bindMonitor();
applyRange();
selectMode(active);
refreshDevices().catch(() => { });
if (!window.isSecureContext) toast(T('Cần mở bằng https (ví dụ GitHub Pages) để dùng micro'));
window.k5 = { engine, wf, decoders, params, views, ft8 }; // handy for debugging in the console
