import { T } from '../i18n.js';
import { CWDecoder } from './cw.js';
import { RTTYDecoder } from './rtty.js';
import { PSKDecoder } from './psk.js';
import { AFSKDecoder } from './afsk.js';
import { NavtexDecoder } from './navtex.js';
import { SSTVDecoder, SSTV_MODES } from './sstv.js';
import { WefaxDecoder } from './wefax.js';
import { DTMFDecoder, HellDecoder } from './misc.js';
import { POCSAGDecoder } from './pocsag.js';

const num = (key, label, min, max, step, unit) => ({ key, label, type: 'number', min, max, step, unit });
const sel = (key, label, options) => ({ key, label, type: 'select', options });
const tog = (key, label) => ({ key, label, type: 'toggle' });
const rng = (key, label, min, max, step, fmt) => ({ key, label, type: 'range', min, max, step, fmt });
const txt = (key, label, placeholder, maxLength) => ({ key, label, type: 'text', placeholder, maxLength });

// Every mode: id, short code for the rail, Vietnamese name, decoder class,
// output renderer, controls and a short tuning hint.
export const MODES = [
  { id: 'listen', code: 'AF', name: T('Chỉ nghe'), group: T('Nghe'), output: 'listen',
    hint: T('Chỉ nghe và xem phổ. Dùng bộ lọc, khử nhiễu và ghi âm ở cột bên phải.') },
  { id: 'ft8', code: 'FT8', name: 'FT8 / FT4', group: 'Digi HF', output: 'ft8', clickParam: null,
    controls: [sel('mode', T('Chế độ'), [['ft8', 'FT8 (15 s)'], ['ft4', 'FT4 (7,5 s)']]), sel('depth', T('Độ sâu giải mã'), [[1, T('1: nhanh')], [2, T('2: chuẩn')], [3, T('3: sâu (dùng a7)')]]), num('clockOffset', T('Bù giờ máy'), -3000, 3000, 50, 'ms'), txt('myCall', T('Hô hiệu của bạn'), 'XV9ABC', 10), txt('myGrid', T('Ô lưới của bạn'), 'OK30', 6)],
    defaults: { mode: 'ft8', depth: 2, clockOffset: 0, myCall: '', myGrid: '' },
    hint: T('Đặt máy ở USB. FT8: 7.074, 10.136, 14.074, 21.074 MHz. FT4: 7.047, 14.080 MHz. Đồng hồ máy tính phải đúng giờ (sai dưới 1 giây). Nhập ô lưới của bạn (OK30 ở TP.HCM, OL21 ở Hà Nội) để xem khoảng cách.') },
  { id: 'cw', code: 'CW', name: 'Morse', group: 'Digi HF', Decoder: CWDecoder, output: 'text', clickParam: 'freq',
    controls: [num('freq', T('Tần số tone'), 200, 3000, 5, 'Hz'), sel('bandwidth', T('Băng thông'), [[60, '60 Hz'], [100, '100 Hz'], [150, '150 Hz'], [250, '250 Hz'], [400, '400 Hz']]), rng('minSnr', T('Ngưỡng tín hiệu'), 2, 12, 0.5, v => `${v}x`)],
    stat: e => `${e.wpm} WPM  ·  SNR ${Math.max(0, e.snr).toFixed(0)} dB`,
    hint: T('Đặt USB hoặc CW, nhấp vào vệt tín hiệu trên thác nước để chọn tone. Tốc độ WPM tự dò.') },
  { id: 'rtty', code: 'RTTY', name: 'Teletype', group: 'Digi HF', Decoder: RTTYDecoder, output: 'text', clickParam: 'freq',
    controls: [num('freq', T('Tần số giữa'), 300, 3000, 5, 'Hz'), sel('shift', 'Shift', [[170, '170 Hz'], [200, '200 Hz'], [425, '425 Hz'], [450, '450 Hz'], [850, '850 Hz']]),
      sel('baud', 'Baud', [[45.45, '45,45'], [50, '50'], [75, '75'], [100, '100']]), tog('reverse', T('Đảo mark/space')), tog('usos', T('Về chữ sau dấu cách')), rng('squelch', 'Squelch', 0, 0.9, 0.05, v => v.toFixed(2))],
    stat: e => `${T('Chất lượng')} ${(e.quality * 100).toFixed(0)}%${e.open ? '' : T('  ·  đang chặn')}`,
    hint: T('Nghiệp dư: 45,45 baud, shift 170, USB (14.080-14.090 MHz). Thời tiết DWD: 50 baud, shift 450 (10.1008 MHz). Nhấp vào giữa hai vệt.') },
  { id: 'psk', code: 'PSK', name: 'BPSK31/63/125', group: 'Digi HF', Decoder: PSKDecoder, output: 'text', clickParam: 'freq',
    controls: [num('freq', T('Tần số'), 200, 3000, 1, 'Hz'), sel('baud', T('Tốc độ'), [[31.25, 'PSK31'], [62.5, 'PSK63'], [125, 'PSK125']]), tog('afc', T('Tự bám tần số (AFC)')), rng('squelch', 'Squelch', 0, 0.9, 0.05, v => v.toFixed(2))],
    stat: e => `${T('Chất lượng')} ${(e.quality * 100).toFixed(0)}%  ·  ${e.freq.toFixed(1)} Hz`,
    hint: T('USB, 14.070 hoặc 7.040 MHz. Nhấp đúng vào vệt mảnh, AFC sẽ bám tiếp.') },
  { id: 'hell', code: 'HELL', name: 'Feld Hell', group: 'Digi HF', Decoder: HellDecoder, output: 'hell', clickParam: 'freq',
    controls: [num('freq', T('Tần số'), 200, 3000, 5, 'Hz')],
    hint: T('Chữ hiện như bản fax. Hai dòng giống nhau để đọc dễ dù hơi lệch.') },
  { id: 'sstv', code: 'SSTV', name: T('Ảnh SSTV'), group: T('Ảnh'), Decoder: SSTVDecoder, output: 'sstv',
    controls: [tog('autoVis', T('Tự nhận mã VIS')), tog('slant', T('Tự sửa nghiêng')), sel('manualMode', T('Chế độ khi bắt đầu tay'), Object.entries(SSTV_MODES).map(([k, m]) => [k, m.name]))],
    hint: T('USB 14.230 MHz, hoặc FM 145.800 MHz khi ISS phát SSTV. Ảnh tự bắt đầu khi nghe mã VIS.') },
  { id: 'wefax', code: 'FAX', name: T('Fax thời tiết'), group: T('Ảnh'), Decoder: WefaxDecoder, output: 'wefax',
    controls: [sel('lpm', T('Dòng/phút'), [[60, '60'], [90, '90'], [120, '120'], [240, '240']]), sel('ioc', 'IOC', [[576, '576'], [288, '288']]), tog('autoApt', T('Tự bắt đầu/kết thúc')), tog('invert', T('Đảo màu'))],
    hint: T('USB, chỉnh thấp hơn tần số đài 1,9 kHz. Ví dụ JMH Tokyo 3622,5 / 7795 / 13988,5 kHz -> đặt 3620,6 / 7793,1 / 13986,6 kHz.') },
  { id: 'navtex', code: 'NAV', name: 'NAVTEX', group: T('Hàng hải'), Decoder: NavtexDecoder, output: 'text', clickParam: 'freq',
    controls: [num('freq', T('Tần số giữa'), 300, 3000, 5, 'Hz')],
    stat: e => `${T('Chất lượng')} ${(e.quality * 100).toFixed(0)}%  ·  ${e.locked ? T('đã khoá nhịp') : T('đang dò nhịp')}`,
    hint: T('518 kHz (quốc tế) hoặc 490 kHz, USB, chỉnh để tone khoảng 1000 Hz. Cần firmware cho SSB ở dải sóng dài và anten tốt.') },
  { id: 'aprs', code: 'APRS', name: 'APRS / Packet', group: 'VHF', Decoder: AFSKDecoder, output: 'packets',
    controls: [sel('preset', T('Loại'), [['vhf', 'VHF 1200 baud (APRS)'], ['hf', 'HF 300 baud']])],
    presets: { vhf: { mark: 1200, space: 2200, baud: 1200 }, hf: { mark: 1600, space: 1800, baud: 300 } },
    stat: e => `${T('Mức tín hiệu')} ${(e.quality * 100).toFixed(0)}%  ·  ${T('{n} gói', { n: e.frames })}`,
    hint: T('FM, tắt squelch tone, âm lượng vừa phải. Tần số APRS tùy nước: 144.390 / 144.640 / 144.800 MHz.') },
  { id: 'pocsag', code: 'POC', name: 'POCSAG', group: 'VHF', Decoder: POCSAGDecoder, output: 'pages',
    hint: T('Thử nghiệm. Giải mã 512/1200/2400 baud cùng lúc từ âm thanh FM. Âm thanh qua loa đã bị lọc nên kết quả kém hơn lấy thẳng từ bộ tách sóng.') },
  { id: 'dtmf', code: 'DTMF', name: T('Mã phím DTMF'), group: 'VHF', Decoder: DTMFDecoder, output: 'text',
    hint: T('FM. Hiện các phím bấm 0-9, *, #, A-D.') },
  { id: 'tx', code: 'TX', name: T('Phát / thử'), group: T('Công cụ'), output: 'tx',
    hint: T('Tạo tín hiệu để phát qua đàm (VOX) hoặc vòng lặp vào bộ giải mã để thử.') }
];

export const MODE_BY_ID = Object.fromEntries(MODES.map(m => [m.id, m]));
