// Plain-language notes for FT8/FT4 decodes: who is calling, from which
// country, how far away, and how strong the signal is.
import { L, LANG } from '../i18n.js';

let dx = null;
export async function loadDxcc() {
  if (!dx) dx = await import('../vendor/fast-dxcc.mjs');
  return dx;
}

// Vietnamese names for the entities heard most often from Vietnam.
const VI_NAMES = {
  'Vietnam': 'Việt Nam', 'Japan': 'Nhật Bản', 'China': 'Trung Quốc', 'Taiwan': 'Đài Loan', 'Hong Kong': 'Hồng Kông', 'Macao': 'Ma Cao',
  'Republic of Korea': 'Hàn Quốc', 'DPR of Korea': 'Triều Tiên', 'Thailand': 'Thái Lan', 'Cambodia': 'Campuchia', 'Laos': 'Lào', 'Myanmar': 'Myanmar',
  'West Malaysia': 'Malaysia (bán đảo)', 'East Malaysia': 'Malaysia (Borneo)', 'Singapore': 'Singapore', 'Indonesia': 'Indonesia', 'Philippines': 'Philippines',
  'Brunei Darussalam': 'Brunei', 'Timor - Leste': 'Đông Timor', 'India': 'Ấn Độ', 'Bangladesh': 'Bangladesh', 'Sri Lanka': 'Sri Lanka', 'Nepal': 'Nepal',
  'Pakistan': 'Pakistan', 'Mongolia': 'Mông Cổ', 'Asiatic Russia': 'Nga (châu Á)', 'European Russia': 'Nga (châu Âu)', 'Kaliningrad': 'Nga (Kaliningrad)',
  'Kazakhstan': 'Kazakhstan', 'Uzbekistan': 'Uzbekistan', 'Australia': 'Úc', 'New Zealand': 'New Zealand', 'Papua New Guinea': 'Papua New Guinea',
  'Guam': 'Guam', 'Mariana Islands': 'Quần đảo Bắc Mariana', 'Hawaii': 'Hawaii (Mỹ)', 'Alaska': 'Alaska (Mỹ)', 'United States': 'Mỹ', 'Canada': 'Canada',
  'Mexico': 'Mexico', 'Brazil': 'Brazil', 'Argentina': 'Argentina', 'Chile': 'Chile', 'Peru': 'Peru', 'Colombia': 'Colombia', 'Venezuela': 'Venezuela',
  'England': 'Anh', 'Scotland': 'Scotland', 'Wales': 'Xứ Wales', 'Northern Ireland': 'Bắc Ireland', 'Ireland': 'Ireland', 'France': 'Pháp',
  'Fed. Rep. of Germany': 'Đức', 'Italy': 'Ý', 'Sicily': 'Sicily (Ý)', 'Sardinia': 'Sardinia (Ý)', 'Spain': 'Tây Ban Nha', 'Portugal': 'Bồ Đào Nha',
  'Netherlands': 'Hà Lan', 'Belgium': 'Bỉ', 'Switzerland': 'Thụy Sĩ', 'Austria': 'Áo', 'Poland': 'Ba Lan', 'Czech Republic': 'Séc', 'Slovak Republic': 'Slovakia',
  'Hungary': 'Hungary', 'Romania': 'Romania', 'Bulgaria': 'Bulgaria', 'Greece': 'Hy Lạp', 'Ukraine': 'Ukraina', 'Belarus': 'Belarus', 'Finland': 'Phần Lan',
  'Sweden': 'Thụy Điển', 'Norway': 'Na Uy', 'Denmark': 'Đan Mạch', 'Iceland': 'Iceland', 'Estonia': 'Estonia', 'Latvia': 'Latvia', 'Lithuania': 'Litva',
  'Slovenia': 'Slovenia', 'Croatia': 'Croatia', 'Serbia': 'Serbia', 'Asiatic Turkey': 'Thổ Nhĩ Kỳ', 'European Turkey': 'Thổ Nhĩ Kỳ (châu Âu)',
  'Israel': 'Israel', 'Saudi Arabia': 'Ả Rập Xê Út', 'United Arab Emirates': 'UAE', 'Qatar': 'Qatar', 'Kuwait': 'Kuwait', 'Oman': 'Oman', 'Iran': 'Iran',
  'Iraq': 'Iraq', 'Egypt': 'Ai Cập', 'South Africa': 'Nam Phi', 'Kenya': 'Kenya', 'Nigeria': 'Nigeria', 'Morocco': 'Maroc', 'Antarctica': 'Nam Cực',
  'Spratly Islands': 'Quần đảo Trường Sa', 'Scarborough Reef': 'Bãi cạn Scarborough', 'Pratas Island': 'Đảo Đông Sa', 'Cuba': 'Cuba'
};
const CONT = { AS: ['châu Á', 'Asia'], EU: ['châu Âu', 'Europe'], NA: ['Bắc Mỹ', 'North America'], SA: ['Nam Mỹ', 'South America'], AF: ['châu Phi', 'Africa'], OC: ['châu Đại Dương', 'Oceania'], AN: ['Nam Cực', 'Antarctica'] };
const cont = c => (CONT[c] ? CONT[c][LANG === 'en' ? 1 : 0] : c);

export function country(call) {
  if (!dx || !call) return null;
  const c = call.replace(/[<>]/g, '');
  if (!c || c === '...') return null;
  try {
    const e = dx.findCallsignDxcc(c);
    if (!e) return null;
    return { name: LANG === 'en' ? e.name : (VI_NAMES[e.name] || e.name), cont: cont(e.cont), lat: e.lat, lon: e.long };
  } catch { return null; }
}

// ---- Maidenhead grid ----------------------------------------------------------
export const isGrid = g => /^[A-R]{2}\d{2}([A-X]{2})?$/i.test(g) && g.toUpperCase() !== 'RR73';
export function gridToLatLon(g) {
  if (!g || !isGrid(g)) return null;
  g = g.toUpperCase();
  let lon = (g.charCodeAt(0) - 65) * 20 - 180 + (+g[2]) * 2;
  let lat = (g.charCodeAt(1) - 65) * 10 - 90 + (+g[3]);
  if (g.length >= 6) { lon += (g.charCodeAt(4) - 65) / 12 + 1 / 24; lat += (g.charCodeAt(5) - 65) / 24 + 1 / 48; }
  else { lon += 1; lat += 0.5; }
  return { lat, lon };
}
export function distBearing(a, b) {
  const R = 6371, r = Math.PI / 180;
  const p1 = a.lat * r, p2 = b.lat * r, dp = (b.lat - a.lat) * r, dl = (b.lon - a.lon) * r;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const km = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  const deg = (Math.atan2(y, x) / r + 360) % 360;
  return { km, deg };
}
const DIRS = [['Bắc', 'north'], ['Đông Bắc', 'north-east'], ['Đông', 'east'], ['Đông Nam', 'south-east'], ['Nam', 'south'], ['Tây Nam', 'south-west'], ['Tây', 'west'], ['Tây Bắc', 'north-west']];
export const direction = deg => DIRS[Math.round(deg / 45) % 8][LANG === 'en' ? 1 : 0];
const km = n => Math.round(n).toLocaleString(LANG === 'en' ? 'en-US' : 'vi-VN');

// ---- signal strength in words (WSJT-X SNR, 2500 Hz reference) ----------------
export function snrWords(snr) {
  if (snr >= 0) return L('rất mạnh', 'very strong');
  if (snr >= -10) return L('mạnh, rõ', 'strong and clear');
  if (snr >= -17) return L('trung bình', 'moderate');
  if (snr >= -21) return L('yếu', 'weak');
  return L('rất yếu, sát giới hạn FT8', 'very weak, near the FT8 limit');
}
export function snrLevel(snr) { return snr >= -10 ? 'good' : snr >= -17 ? 'mid' : 'low'; }

// ---- message parsing ------------------------------------------------------------
const isCall = s => /^<.+>$/.test(s) || (/^[A-Z0-9/]{3,}$/.test(s) && /\d/.test(s) && /[A-Z]/.test(s) && !isGrid(s));
const isReport = s => /^R?[+-]\d{2}$/.test(s);
export function parseFT8(msg) {
  const t = msg.trim().toUpperCase().split(/\s+/);
  if (t[0] === 'CQ' || t[0] === 'QRZ') {
    const rest = t.slice(1); let mod = null;
    if (rest.length >= 2 && !isCall(rest[0]) && isCall(rest[1])) mod = rest.shift();
    else if (rest.length === 3) mod = rest.shift();
    return { kind: 'cq', from: rest[0], grid: rest[1] && isGrid(rest[1]) ? rest[1] : null, mod };
  }
  if (t.length >= 2 && isCall(t[0]) && isCall(t[1])) {
    const x = t[2] || '', base = { to: t[0], from: t[1] };
    if (!x) return { kind: 'call', ...base };
    if (isGrid(x)) return { kind: 'grid', grid: x, ...base };
    if (isReport(x)) return { kind: x[0] === 'R' ? 'rreport' : 'report', report: x.replace(/^R/, ''), ...base };
    if (x === 'RRR') return { kind: 'rrr', ...base };
    if (x === 'RR73') return { kind: 'rr73', ...base };
    if (x === '73') return { kind: '73', ...base };
    return { kind: 'call', ...base };
  }
  return { kind: 'free' };
}

function cqMod(mod) {
  if (!mod) return '';
  if (mod === 'DX') return L(' Chỉ muốn liên lạc với trạm ở xa.', ' Only wants long-distance contacts.');
  if (mod === 'POTA') return L(' Đang phát từ một công viên (POTA).', ' Operating from a park (POTA).');
  if (mod === 'SOTA') return L(' Đang phát từ đỉnh núi (SOTA).', ' Operating from a summit (SOTA).');
  if (/^(TEST|WW|RU|FD|FT|ARRL|NA|BU|WPX)$/.test(mod) && !CONT[mod]) return L(' Đang thi đấu (contest).', ' Taking part in a contest.');
  if (CONT[mod]) return L(` Chỉ gọi trạm ở ${cont(mod)}.`, ` Only calling stations in ${cont(mod)}.`);
  return L(` Gọi riêng nhóm "${mod}".`, ` Directed call "${mod}".`);
}

// Build a note + location for one decode. `me` = {call, grid}
export function describe(d, me = {}) {
  const p = parseFT8(d.msg);
  const myCall = (me.call || '').toUpperCase().trim();
  const from = p.from ? p.from.replace(/[<>]/g, '') : '';
  const c = country(from);
  const who = c ? `${p.from} (${c.name})` : p.from;
  const toC = country(p.to);
  const toWho = p.to ? (toC ? `${p.to} (${toC.name})` : p.to) : '';
  let note;
  switch (p.kind) {
    case 'cq': note = L(`${who} đang gọi CQ, tìm người liên lạc.`, `${who} is calling CQ, looking for a contact.`) + cqMod(p.mod); break;
    case 'grid': note = L(`${who} trả lời ${toWho}, gửi vị trí ${p.grid}.`, `${who} answers ${toWho} and sends locator ${p.grid}.`); break;
    case 'report': note = L(`${who} báo cho ${toWho}: nghe bạn ở mức ${p.report} dB.`, `${who} tells ${toWho}: "I hear you at ${p.report} dB".`); break;
    case 'rreport': note = L(`${who} xác nhận đã nhận, báo lại cho ${toWho} mức ${p.report} dB.`, `${who} confirms and reports ${p.report} dB back to ${toWho}.`); break;
    case 'rrr': note = L(`${who} xác nhận đã nhận đủ thông tin.`, `${who} confirms everything was received.`); break;
    case 'rr73': note = L(`${who} xác nhận và chào kết thúc (73) với ${toWho}.`, `${who} confirms and signs off (73) with ${toWho}.`); break;
    case '73': note = L(`${who} chào tạm biệt ${toWho}, kết thúc liên lạc.`, `${who} says goodbye to ${toWho}, contact finished.`); break;
    case 'call': note = L(`${who} gọi ${toWho}.`, `${who} is calling ${toWho}.`); break;
    default: note = L('Tin nhắn tự do.', 'Free text message.');
  }
  const forMe = !!myCall && p.to && p.to.replace(/[<>]/g, '') === myCall;
  if (forMe) note = L('Gửi cho bạn! ', 'To you! ') + note;
  note += ' ' + L(`Tín hiệu nhận được: ${snrWords(d.snr)}.`, `Received signal: ${snrWords(d.snr)}.`);

  // where: the grid in the message is best, the country centre is a rough fallback
  const here = gridToLatLon(me.grid);
  let pos = p.grid ? gridToLatLon(p.grid) : null, approx = false;
  if (!pos && c && c.lat != null) { pos = { lat: c.lat, lon: c.lon }; approx = true; }
  let dist = null, place = c ? c.name : '';
  if (here && pos) {
    const r = distBearing(here, pos); dist = r.km;
    const k = (approx ? '~' : '') + km(r.km) + ' km';
    const rel = r.km < 60 ? L('rất gần bạn', 'very close to you') : `${k} ${L('hướng', 'to the')} ${direction(r.deg)}`;
    place = [c ? c.name : '', rel].filter(Boolean).join(', ');
  } else if (c) place = `${c.name}, ${c.cont}`;
  return { note, place, dist, pos, approx, from, country: c ? c.name : null, forMe, kind: p.kind };
}
