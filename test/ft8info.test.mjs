import { loadDxcc, describe, gridToLatLon, distBearing } from '../js/modes/ft8info.js';
await loadDxcc();
const me = { call: 'XV9ABC', grid: 'OK30' };
for (const [msg, snr] of [['CQ JA1ABC PM95', -8], ['CQ DX VK2XYZ QF56', -19], ['CQ POTA K1ABC FN42', -23], ['XV9ABC JA1ABC PM95', -12], ['JA1ABC XV9ABC -12', 0],
  ['XV9ABC JA1ABC R-15', -15], ['JA1ABC XV9ABC RR73', -5], ['XV9ABC JA1ABC 73', -9], ['CQ AS BG7YOZ OL72', -14], ['<...> DL1AA RR73', -20], ['TNX QSO 73', -2], ['CQ HS0ZAA', -10]]) {
  const r = describe({ msg, snr }, me); console.log(msg.padEnd(22), '|', r.place, '|', r.note);
}
console.log(gridToLatLon('OK30'), gridToLatLon('OL21'), Math.round(distBearing(gridToLatLon('OK30'), gridToLatLon('PM95')).km));
