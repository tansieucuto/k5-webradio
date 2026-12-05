import { T, L } from '../i18n.js';
import { loadDxcc, describe, snrLevel } from '../modes/ft8info.js';
// Output views. Each view owns a DOM node and reacts to decoder events.
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hhmmss = t => new Date(t).toISOString().slice(11, 19);
const icon = id => `<svg class="ic"><use href="#i-${id}"/></svg>`;
export const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '_');

export class TextView {
  constructor(mode) {
    this.mode = mode;
    this.node = el('div', 'view');
    this.chips = el('div', 'chips'); this.chips.hidden = true;
    this.pre = el('pre', 'console'); this.pre.setAttribute('aria-live', 'off');
    this.pre.appendChild(el('span', 'sys', T('Đang chờ tín hiệu...\n')));
    this.node.append(this.chips, this.pre);
    this.pending = ''; this.raf = 0;
  }
  handle(e) {
    if (e.type === 'text') { this.pending += e.text; if (!this.raf) this.raf = requestAnimationFrame(() => this.flush()); }
    if (e.type === 'header') {
      this.chips.hidden = false;
      const c = el('span', 'chip', `<b>${esc(e.station)}${esc(e.subject)}${esc(e.number)}</b> ${esc(e.subjectName)} <span class="mono">${hhmmss(Date.now())}</span>`);
      this.chips.prepend(c); while (this.chips.children.length > 12) this.chips.lastChild.remove();
    }
  }
  flush() {
    this.raf = 0;
    const p = this.pre, atBottom = p.scrollHeight - p.scrollTop - p.clientHeight < 40;
    const sys = p.querySelector('.sys'); if (sys) sys.remove();
    p.appendChild(document.createTextNode(this.pending)); this.pending = '';
    if (p.childNodes.length > 400) p.normalize();
    if (p.textContent.length > 120000) p.textContent = p.textContent.slice(-80000);
    if (atBottom) p.scrollTop = p.scrollHeight;
  }
  text() { return this.pre.textContent; }
  clear() { this.pre.textContent = ''; this.chips.innerHTML = ''; this.chips.hidden = true; }
  save() { download(new Blob([this.text()], { type: 'text/plain' }), `${this.mode.id}_${stamp()}.txt`); }
}

export class FT8View {
  constructor(mode, { getMe } = {}) {
    this.mode = mode; this.getMe = getMe || (() => ({}));
    this.node = el('div', 'view');
    this.summary = el('div', 'chips ft8sum'); this.summary.hidden = true;
    const bar = el('div', 'filter');
    this.q = el('input'); this.q.type = 'text'; this.q.placeholder = T('Lọc: hô hiệu, CQ, ô lưới...');
    this.onlyCq = el('label', 'switch', '<input type="checkbox"><span></span>' + T('Chỉ CQ'));
    this.onlyMe = el('label', 'switch', '<input type="checkbox"><span></span>' + T('Chỉ gọi bạn'));
    this.info = el('span', 'mono'); this.info.style.cssText = 'color:var(--muted);font-size:12px;margin-left:auto';
    bar.append(this.q, this.onlyCq, this.onlyMe, this.info);
    const wrap = el('div', 'tablewrap');
    this.table = el('table', 'ft8', `<thead><tr><th>UTC</th><th>dB</th><th class="c-dt">DT</th><th class="c-hz">Hz</th><th>${T('Tin nhắn')}</th><th class="c-from">${T('Từ đâu')}</th></tr></thead>`);
    this.tb = el('tbody'); this.table.appendChild(this.tb);
    this.tb.innerHTML = `<tr><td colspan="6" class="empty">${T('Chưa có giải mã. Kết quả hiện sau mỗi chu kỳ 15 giây (FT4: 7,5 giây).')}</td></tr>`;
    wrap.appendChild(this.table);
    this.node.append(this.summary, bar, wrap);
    this.stations = new Map(); // call -> {country, dist}
    const refilter = () => this.applyFilter();
    this.q.addEventListener('input', refilter);
    for (const s of [this.onlyCq, this.onlyMe]) s.querySelector('input').addEventListener('change', refilter);
    this.ready = loadDxcc().catch(() => null); // country data, ~300 kB, loaded once
    this.queue = Promise.resolve();
  }
  setInfo(t) { this.info.textContent = t; }
  add(slotStart, results, mode, ms) { this.queue = this.queue.then(() => this.ready).then(() => this.render(slotStart, results, mode, ms)); }
  render(slotStart, results, mode, ms) {
    if (!results.length) return; // quiet cycle: nothing to show
    if (this.tb.querySelector('.empty')) this.tb.innerHTML = '';
    const t = hhmmss(slotStart), me = this.getMe();
    const sep = el('tr', 'slot', `<td colspan="6">${t}  ·  ${mode.toUpperCase()}  ·  ${T('{n} giải mã', { n: results.length })}  ·  ${Math.round(ms)} ms</td>`);
    this.tb.prepend(sep);
    const sorted = [...results].sort((a, b) => b.freq - a.freq);
    for (const d of sorted) {
      const info = describe(d, me);
      const cls = [info.kind === 'cq' ? 'cq' : '', info.forMe ? 'me' : '', 'lvl-' + snrLevel(d.snr)].join(' ');
      const where = info.pos
        ? `<a href="https://www.openstreetmap.org/?mlat=${info.pos.lat.toFixed(3)}&mlon=${info.pos.lon.toFixed(3)}#map=${info.approx ? 4 : 7}/${info.pos.lat.toFixed(3)}/${info.pos.lon.toFixed(3)}" target="_blank" rel="noopener">${esc(info.place)}</a>`
        : esc(info.place);
      const tr = el('tr', cls,
        `<td>${t}</td><td class="snr">${Math.round(d.snr)}</td><td class="c-dt">${d.dt.toFixed(1)}</td><td class="c-hz">${Math.round(d.freq)}</td>` +
        `<td class="msg"><span class="m">${esc(d.msg)}</span><span class="note">${esc(info.note)}</span><span class="from-m">${esc(info.place)}</span></td><td class="c-from">${where}</td>`);
      tr.dataset.msg = d.msg; tr.dataset.search = `${d.msg} ${info.country || ''}`.toUpperCase(); tr.dataset.me = info.forMe ? '1' : '';
      sep.after(tr);
      if (info.from && info.from !== '...') {
        const prev = this.stations.get(info.from);
        if (!prev || (info.dist != null && !info.approx)) this.stations.set(info.from, { country: info.country, dist: info.approx ? prev?.dist ?? info.dist : info.dist });
      }
    }
    while (this.tb.children.length > 1500) this.tb.lastChild.remove();
    this.updateSummary();
    this.applyFilter();
  }
  updateSummary() {
    const st = [...this.stations.entries()];
    if (!st.length) return;
    const countries = new Map();
    for (const [, v] of st) if (v.country) countries.set(v.country, (countries.get(v.country) || 0) + 1);
    let far = null; for (const [c, v] of st) if (v.dist != null && (!far || v.dist > far.dist)) far = { call: c, ...v };
    const top = [...countries.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    this.summary.hidden = false;
    this.summary.innerHTML =
      `<span class="chip"><b>${st.length}</b> ${T('trạm')}</span><span class="chip"><b>${countries.size}</b> ${T('nước')}</span>` +
      (far ? `<span class="chip">${T('xa nhất')} <b>${esc(far.call)}</b> ${esc(far.country || '')} ${Math.round(far.dist).toLocaleString()} km</span>` : '') +
      top.map(([c, n]) => `<span class="chip">${esc(c)} <b>${n}</b></span>`).join('');
  }
  applyFilter() {
    const q = this.q.value.trim().toUpperCase(), cq = this.onlyCq.querySelector('input').checked, mine = this.onlyMe.querySelector('input').checked;
    for (const tr of this.tb.children) {
      if (!tr.dataset.msg) continue;
      tr.hidden = (q && !tr.dataset.search.includes(q)) || (cq && !tr.dataset.msg.startsWith('CQ ')) || (mine && !tr.dataset.me);
    }
  }
  text() {
    return [...this.tb.children].filter(r => r.dataset.msg).map(r => {
      const c = r.children; return [c[0], c[1], c[2], c[3]].map(x => x.textContent).concat([r.querySelector('.m').textContent, r.querySelector('.c-from').textContent, r.querySelector('.note').textContent]).join('\t');
    }).join('\n');
  }
  clear() { this.tb.innerHTML = `<tr><td colspan="6" class="empty">${T('Đã xoá.')}</td></tr>`; this.stations.clear(); this.summary.hidden = true; }
  save() { download(new Blob(['UTC\tdB\tDT\tHz\tMessage\tFrom\tNote\n' + this.text()], { type: 'text/tab-separated-values' }), `ft8_${stamp()}.tsv`); }
}

export class SSTVView {
  constructor(mode, { onManual, onStop } = {}) {
    this.mode = mode;
    this.node = el('div', 'view');
    const stage = el('div', 'imgstage');
    this.canvas = el('canvas'); this.canvas.width = 320; this.canvas.height = 256;
    const g = this.canvas.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 320, 256);
    g.fillStyle = '#5d666e'; g.font = '13px system-ui'; g.textAlign = 'center'; g.fillText(T('Đang chờ mã VIS...'), 160, 132);
    const bar = el('div', 'bar');
    this.label = el('span', 'mono', T('Chưa có ảnh')); this.label.style.cssText = 'font-size:12.5px;color:var(--muted)';
    this.prog = el('div', 'progress', '<i></i>');
    const bStart = el('button', 'btn sm', `${icon('play')}<span>${T('Bắt đầu tay')}</span>`);
    const bStop = el('button', 'btn sm', `${icon('stop')}<span>${T('Dừng')}</span>`);
    bStart.onclick = () => onManual && onManual(); bStop.onclick = () => onStop && onStop();
    bar.append(this.label, this.prog, bStart, bStop);
    stage.append(this.canvas, bar);
    this.gal = el('div', 'gallery');
    this.node.append(stage, el('h3', '', T('Ảnh đã nhận')), this.gal);
    this.node.querySelector('h3').style.cssText = 'margin:4px 0 0;font-size:13px;color:var(--muted);font-weight:600';
    this.images = [];
  }
  handle(e) {
    const g = this.canvas.getContext('2d');
    if (e.type === 'start') {
      this.canvas.width = e.width; this.canvas.height = e.height; g.fillStyle = '#000'; g.fillRect(0, 0, e.width, e.height);
      this.label.textContent = `${e.name}  ·  ${e.fromVis ? 'VIS' : T('bắt đầu tay')}`; this.prog.firstChild.style.width = '0%';
    } else if (e.type === 'line') {
      g.putImageData(new ImageData(e.rgba, e.width, 1), 0, e.row);
      this.prog.firstChild.style.width = `${Math.min(100, (e.row + 1) / this.canvas.height * 100)}%`;
    } else if (e.type === 'stat' && e.slantPpm !== undefined) {
      this.label.textContent = this.label.textContent.split('  ·  ').slice(0, 2).join('  ·  ') + `  ·  ${T('lệch {n} ppm', { n: e.slantPpm })}`;
    } else if (e.type === 'done') {
      if (e.rows < 16) return;
      const c = document.createElement('canvas'); c.width = e.width; c.height = e.rows;
      c.getContext('2d').putImageData(new ImageData(e.rgba.slice(0, e.width * e.rows * 4), e.width, e.rows), 0, 0);
      this.canvas.width = e.width; this.canvas.height = e.height; g.drawImage(c, 0, 0);
      this.label.textContent = `${e.name}  ·  ${T('xong')}${e.complete ? '' : T(' (dở)')}  ·  ${T('lệch {n} ppm', { n: e.slantPpm })}`;
      c.toBlob(b => {
        const name = `sstv_${e.mode}_${stamp()}.png`;
        const a = el('a'); a.href = URL.createObjectURL(b); a.download = name; a.title = T('Tải ảnh');
        a.innerHTML = `<img alt="SSTV ${esc(e.name)}"><span>${esc(e.name)}  ·  ${hhmmss(Date.now())}</span>`;
        a.querySelector('img').src = a.href;
        this.gal.prepend(a); this.images.push({ blob: b, name });
      }, 'image/png');
    } else if (e.type === 'info') { this.label.textContent = e.text; }
  }
  text() { return ''; }
  clear() { this.gal.innerHTML = ''; this.images = []; }
  save() { this.canvas.toBlob(b => download(b, `sstv_${stamp()}.png`), 'image/png'); }
}

export class WefaxView {
  constructor(mode, { onStart, onStop, onAlign, onSlant } = {}) {
    this.mode = mode;
    this.node = el('div', 'view');
    const bar = el('div', 'filter');
    const b1 = el('button', 'btn sm', `${icon('play')}<span>${T('Bắt đầu')}</span>`), b2 = el('button', 'btn sm', `${icon('stop')}<span>${T('Dừng')}</span>`);
    b1.onclick = () => onStart && onStart(); b2.onclick = () => onStop && onStop();
    const sl = el('label', 'mini', T('Sửa nghiêng <input type="range" min="-3000" max="3000" step="10" value="0"> <output class="mono">0 ppm</output>'));
    const inp = sl.querySelector('input'), out = sl.querySelector('output');
    inp.oninput = () => { out.textContent = `${inp.value} ppm`; }; inp.onchange = () => onSlant && onSlant(+inp.value);
    this.slant = inp; this.slantOut = out;
    this.label = el('span', 'mono'); this.label.style.cssText = 'margin-left:auto;font-size:12px;color:var(--muted)';
    this.label.textContent = T('Chờ tín hiệu bắt đầu (APT) hoặc bấm Bắt đầu');
    bar.append(b1, b2, sl, this.label);
    const tip = el('p', '', T('Nhấp vào chỗ đáng lẽ là mép trái của bản đồ để căn lề. Đường xiên thì kéo thanh sửa nghiêng.'));
    tip.style.cssText = 'margin:0;color:var(--faint);font-size:12.5px';
    this.wrap = el('div', 'faxwrap');
    this.canvas = el('canvas'); this.canvas.width = 1810; this.canvas.height = 2;
    this.canvas.onclick = ev => { const r = this.canvas.getBoundingClientRect(); onAlign && onAlign((ev.clientX - r.left) / r.width); };
    this.wrap.appendChild(this.canvas);
    this.node.append(bar, tip, this.wrap);
    this.rows = 0;
  }
  ensure(h, w) {
    const c = this.canvas;
    if (w && c.width !== w) { c.width = w; c.height = 2; this.rows = 0; }
    if (h <= c.height) return;
    const keep = document.createElement('canvas'); keep.width = c.width; keep.height = c.height; keep.getContext('2d').drawImage(c, 0, 0);
    c.height = Math.max(h, c.height * 2, 200); const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.drawImage(keep, 0, 0);
  }
  handle(e) {
    if (e.type === 'start') { this.ensure(0, e.width); this.canvas.height = 200; this.rows = 0; this.label.textContent = T('Đang nhận...'); }
    else if (e.type === 'clear') { const g = this.canvas.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, this.canvas.width, this.canvas.height); this.rows = 0; }
    else if (e.type === 'line') {
      this.ensure(e.row + 1); this.canvas.getContext('2d').putImageData(new ImageData(e.rgba, e.width, 1), 0, e.row); this.rows = Math.max(this.rows, e.row + 1);
      const w = this.wrap; if (w.scrollHeight - w.scrollTop - w.clientHeight < 80) w.scrollTop = w.scrollHeight;
      if (e.row % 20 === 0) this.label.textContent = T('{n} dòng', { n: e.row });
    } else if (e.type === 'done') this.label.textContent = `${T('Xong')}  ·  ${T('{n} dòng', { n: e.rows })}`;
    else if (e.type === 'info') this.label.textContent = e.text;
  }
  redraw(rows) {
    if (!rows.length) return;
    const w = rows[0].length / 4; this.ensure(rows.length, w);
    const g = this.canvas.getContext('2d'); rows.forEach((r, i) => g.putImageData(new ImageData(r, w, 1), 0, i)); this.rows = rows.length;
  }
  text() { return ''; }
  clear() { const g = this.canvas.getContext('2d'); this.canvas.height = 2; this.rows = 0; g.clearRect(0, 0, 1, 1); }
  save() {
    const c = document.createElement('canvas'); c.width = this.canvas.width; c.height = Math.max(1, this.rows);
    c.getContext('2d').drawImage(this.canvas, 0, 0); c.toBlob(b => download(b, `wefax_${stamp()}.png`), 'image/png');
  }
}

export class PacketView {
  constructor(mode) {
    this.mode = mode; this.node = el('div', 'view');
    this.list = el('ul', 'plist'); this.list.innerHTML = T('<li class="empty">Chưa có gói. Gói hợp lệ (đúng CRC) sẽ hiện ở đây.</li>');
    this.node.append(this.list); this.lines = [];
  }
  handle(e) {
    if (e.type !== 'packet') return;
    const p = e.packet, a = p.aprs;
    this.list.querySelector('.empty')?.remove();
    const li = el('li');
    let pos = '';
    if (a && a.kind === 'pos') {
      const ll = `${a.lat.toFixed(5)}, ${a.lon.toFixed(5)}`;
      pos = `<div class="pos"><a href="https://www.openstreetmap.org/?mlat=${a.lat.toFixed(5)}&mlon=${a.lon.toFixed(5)}#map=13/${a.lat.toFixed(5)}/${a.lon.toFixed(5)}" target="_blank" rel="noopener">${icon('map')}${ll}</a>${a.speedKmh ? `<span>${a.speedKmh} km/h, hướng ${a.course}°</span>` : ''}${a.comment ? `<span>${esc(a.comment)}</span>` : ''}</div>`;
    } else if (a && a.kind === 'msg') pos = `<div class="pos"><span>${T('Tin nhắn tới')} <b>${esc(a.to)}</b>: ${esc(a.text)}</span></div>`;
    else if (a && a.kind === 'status') pos = `<div class="pos"><span>${T('Trạng thái')}: ${esc(a.text)}</span></div>`;
    li.innerHTML = `<div class="top"><span class="src">${esc(p.src)}</span><span class="path">&gt; ${esc(p.dest)}${p.path.length ? ' via ' + esc(p.path.join(',')) : ''}</span><span class="time">${hhmmss(e.time)}</span></div><div class="info">${esc(p.info)}</div>${pos}`;
    this.list.prepend(li); while (this.list.children.length > 300) this.list.lastChild.remove();
    this.lines.push(`${hhmmss(e.time)} ${p.tnc2}`);
  }
  text() { return this.lines.join('\n'); }
  clear() { this.list.innerHTML = ''; this.lines = []; }
  save() { download(new Blob([this.text()], { type: 'text/plain' }), `aprs_${stamp()}.txt`); }
}

export class PageView {
  constructor(mode) {
    this.mode = mode; this.node = el('div', 'view');
    const wrap = el('div', 'tablewrap');
    const t = el('table', '', T('<thead><tr><th>UTC</th><th>Baud</th><th>Địa chỉ</th><th>Hàm</th><th>Nội dung</th></tr></thead>'));
    this.tb = el('tbody'); this.tb.innerHTML = T('<tr><td colspan="5" class="empty">Chưa có tin nhắn nhắn tin (pager).</td></tr>'); t.appendChild(this.tb);
    wrap.appendChild(t); this.node.append(wrap); this.lines = [];
  }
  handle(e) {
    if (e.type !== 'page') return;
    this.tb.querySelector('.empty')?.parentElement.remove();
    const body = e.tone ? T('(chỉ tone)') : e.func === 0 && e.numeric ? e.numeric : (e.alpha || e.numeric);
    const tr = el('tr', '', `<td>${hhmmss(e.time)}</td><td>${e.baud}</td><td>${e.addr}</td><td>${e.func}</td><td class="msg">${esc(body)}${e.fixed ? ` <span style="color:var(--faint)">(${T('sửa {n} bit', { n: e.fixed })})</span>` : ''}</td>`);
    this.tb.prepend(tr); this.lines.push(`${hhmmss(e.time)}\t${e.baud}\t${e.addr}\t${e.func}\t${body}`);
  }
  text() { return this.lines.join('\n'); }
  clear() { this.tb.innerHTML = ''; this.lines = []; }
  save() { download(new Blob([this.text()], { type: 'text/plain' }), `pocsag_${stamp()}.txt`); }
}

export class HellView {
  constructor(mode) {
    this.mode = mode; this.node = el('div', 'view');
    this.wrap = el('div', 'hellwrap'); this.canvas = el('canvas'); this.canvas.width = 3000; this.canvas.height = 28;
    this.canvas.style.width = `${3000 * 2}px`;
    const g = this.canvas.getContext('2d'); g.fillStyle = '#0b0e10'; g.fillRect(0, 0, 3000, 28);
    this.wrap.appendChild(this.canvas); this.node.append(this.wrap); this.x = 0;
  }
  handle(e) {
    if (e.type !== 'hellcol') return;
    const g = this.canvas.getContext('2d');
    if (this.x >= this.canvas.width) { const img = g.getImageData(1000, 0, 2000, 28); g.fillStyle = '#0b0e10'; g.fillRect(0, 0, 3000, 28); g.putImageData(img, 0, 0); this.x = 2000; }
    const im = g.createImageData(1, 28);
    for (let y = 0; y < 28; y++) { const v = Math.round(255 * Math.max(0, Math.min(1, (e.col[y % 14] - 0.25) / 0.6))); im.data[y * 4] = v; im.data[y * 4 + 1] = Math.round(v * 0.9); im.data[y * 4 + 2] = Math.round(v * 0.7); im.data[y * 4 + 3] = 255; }
    g.putImageData(im, this.x++, 0);
    this.wrap.scrollLeft = this.x * 2 - this.wrap.clientWidth + 40;
  }
  text() { return ''; }
  clear() { const g = this.canvas.getContext('2d'); g.fillStyle = '#0b0e10'; g.fillRect(0, 0, 3000, 28); this.x = 0; }
  save() { this.canvas.toBlob(b => download(b, `hell_${stamp()}.png`), 'image/png'); }
}
