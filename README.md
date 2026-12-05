# K5 Web Radio

Trang web tĩnh để **xem phổ, nghe và giải mã tín hiệu** từ bộ đàm (UV-K5 đã gắn SI4732, hoặc bất kỳ máy nào có ngõ ra âm thanh), chạy thẳng trong trình duyệt trên laptop hay điện thoại. Không cần cài phần mềm, không cần máy chủ: up lên GitHub Pages là dùng được, và chạy được cả khi mất mạng (PWA).

## Có những gì

| Nhóm | Chế độ | Ghi chú |
|---|---|---|
| Nghe | Phổ + thác nước, nghe qua loa | Bộ lọc thông dải, khử nhiễu LMS, lọc tone tự động, AGC, ghi âm WAV, chọn loa ra |
| Digi HF | **FT8, FT4** | Bộ giải mã chuyển từ WSJT-X (thư viện ft8ts), chạy nền trong Web Worker |
| | **CW** | Tự dò tốc độ WPM, nhấp vào vệt để chọn tone |
| | **RTTY** | 45,45 / 50 / 75 / 100 baud, shift 170 đến 850 Hz, đảo mark/space |
| | **BPSK31/63/125** | Có AFC tự bám tần số |
| | **Feld Hell** | Hiện chữ dạng ảnh |
| Ảnh | **SSTV** | Martin M1/M2, Scottie S1/S2/DX, Robot 36/72, PD 50/90/120/160/180/240, Wraase SC2-180. Tự nhận mã VIS, tự sửa nghiêng |
| | **Fax thời tiết (WEFAX)** | 60/90/120/240 dòng/phút, IOC 576/288, tự bắt đầu/kết thúc theo tone APT, tự căn lề |
| Hàng hải | **NAVTEX** (SITOR-B) | Có sửa lỗi FEC, nhận dạng tiêu đề ZCZC |
| VHF | **APRS / AX.25** | 1200 baud (VHF) và 300 baud (HF), giải vị trí thường, nén và Mic-E, mở bản đồ |
| | **POCSAG** | 512/1200/2400 baud cùng lúc (thử nghiệm) |
| | **DTMF** | |
| Công cụ | **Phát** | Tạo tín hiệu CW, RTTY, PSK, SSTV (từ ảnh của bạn), APRS, DTMF, FT8/FT4 để phát qua VOX, hoặc vòng lặp vào bộ giải mã để thử |

Giao diện có **tiếng Việt và tiếng Anh** (nút VI / EN góc trên bên phải).

Ở **FT8/FT4**, mỗi dòng giải mã có thêm ghi chú dễ hiểu: trạm đó ở nước nào, cách bạn bao xa và theo hướng nào, đang gọi CQ hay đang trả lời ai, và tín hiệu mạnh hay yếu. Nhập hô hiệu và ô lưới của bạn (ví dụ OK30 ở TP.HCM, OL21 ở Hà Nội) để thấy khoảng cách và lọc ra những lần có người gọi bạn. Dữ liệu nước lấy từ bộ Country Files (AD1C), không cần mạng.

Mỗi chế độ có nút **Tín hiệu mẫu**: phát một tín hiệu chuẩn thẳng vào bộ giải mã, nên bạn thử được toàn bộ trang mà chưa cần nối đàm.

Nút ghim (hình đinh ghim) giữ một chế độ chạy nền khi bạn chuyển sang chế độ khác, ví dụ vừa để FT8 chạy vừa xem SSTV.

## Đưa lên GitHub Pages

1. Tạo repository mới trên GitHub (ví dụ `k5-webradio`), để **Public**.
2. Bấm **Add file → Upload files**, kéo **toàn bộ nội dung** thư mục này vào (giữ nguyên các thư mục `css`, `js`, `icons`). Bấm **Commit changes**.
3. Vào **Settings → Pages**. Ở **Source** chọn **Deploy from a branch**, nhánh `main`, thư mục `/ (root)`, bấm **Save**.
4. Đợi khoảng 1 phút, trang sẽ ở `https://<tên-bạn>.github.io/k5-webradio/`.

Hoặc dùng git:

```bash
git init && git add . && git commit -m "K5 Web Radio"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/k5-webradio.git
git push -u origin main
```

Trang phải chạy qua **https** (GitHub Pages đã có sẵn) thì trình duyệt mới cho dùng micro. Mở file `index.html` trực tiếp từ ổ đĩa sẽ không chạy.

Mỗi lần sửa code, tăng số `VERSION` trong `sw.js` (hiện là `k5wr-v2`) để điện thoại đã cài app nhận bản mới.

Chạy thử trên máy: `python3 -m http.server 8000` rồi mở `http://localhost:8000`.

## Nối đàm với máy

### Nghe (đàm → laptop/điện thoại)

```
Loa đàm (K-plug 3,5 mm) ── 10 kΩ ──┬── biến áp 1:1 600 Ω ── mic laptop / sound card USB-C
                                   1 kΩ
                                    │
                                   GND
```

* **Bộ suy giảm** (10 kΩ + 1 kΩ, khoảng -20 dB): ngõ loa của đàm mạnh hơn ngõ mic rất nhiều. Không có nó, âm thanh sẽ méo và bộ giải mã chạy kém.
* **Biến áp cách ly 1:1** (loại 600:600 Ω giá vài nghìn đồng): cắt vòng đất, hết tiếng ù khi laptop cắm sạc.
* Cách dễ nhất để lấy dây: mua một bộ tai nghe K-plug rẻ, cắt lấy dây loa.
* Laptop có jack 4 cực (TRRS, chuẩn CTIA): mic là khoen ngoài cùng (sleeve), mass là khoen kế (ring 2).
* **Điện thoại**: dùng sound card USB-C có cổng mic (hoặc adapter USB-C sang 3,5 mm có hỗ trợ mic), mở trang bằng Chrome, bấm **Bắt đầu**, chọn đúng nguồn. Bấm **Cài app** để dùng như ứng dụng, chạy cả khi không có mạng.

Chỉnh âm lượng đàm để thanh mức trên cùng ở vùng xanh, đỉnh khoảng -20 đến -6 dB. Tắt các hiệu ứng "giảm ồn" của Windows/Android nếu có (trang đã tự tắt khử vọng và AGC của trình duyệt).

### Phát (laptop → đàm), chỉ khi có giấy phép

```
Tai nghe laptop ── 100 kΩ ──┬── 1 µF ── mic đàm (K-plug 2,5 mm)
                            1 kΩ
                             │
                            GND
```

Bật VOX trên đàm hoặc làm mạch PTT riêng. Tăng **Mức ra** từ nhỏ đến khi đủ, không để méo. Luôn thử trước với **Chỉ thử vòng lặp**.

## Giới hạn cần biết

* Trang chỉ thấy **âm thanh đã giải điều chế** từ SI4732, rộng khoảng 3 kHz (SSB) đến 6 kHz (AM). Thác nước là phổ của dải âm thanh đó, không phải panadapter vài chục kHz. Phần lớn mode digi HF nằm gọn trong 3 kHz nên vẫn đủ dùng.
* Chế độ **Hẹp** trên thác nước phóng to quanh tần số đang giải mã (độ phân giải khoảng 1,5 Hz), hợp để xem PSK, CW, RTTY.
* **POCSAG** qua loa kém hơn lấy thẳng từ bộ tách sóng, vì âm thanh đã bị lọc. **CTCSS/DCS** không đo được qua loa vì lý do tương tự.
* **NAVTEX** cần đàm thu SSB được ở 518/490 kHz (tùy firmware) và anten tốt.
* **FT8/FT4** cần đồng hồ máy đúng giờ (sai dưới 1 giây). Nếu lệch, chỉnh ô **Bù giờ máy**.
* Chưa có điều khiển đàm qua cáp lập trình (đổi tần, quét RSSI): giao thức UART khác nhau theo firmware của K5.

## Cấu trúc

```
index.html, css/app.css      giao diện
js/app.js                    ghép mọi phần
js/audio/                    AudioContext, worklet thu âm, chuỗi lọc nghe, ghi WAV, phát
js/dsp/dsp.js                lọc, trộn tần, FFT, đổi tần số lấy mẫu
js/modes/                    mỗi chế độ một file: bộ giải mã + bộ tạo tín hiệu
js/ui/                       thác nước, các khung kết quả, khung phát
js/workers/ft8-worker.js     giải mã FT8/FT4 ngoài luồng giao diện
js/vendor/ft8ts.mjs          thư viện FT8/FT4 (GPL-3.0)
js/vendor/fast-dxcc.mjs      tra nước theo hô hiệu (MIT, dữ liệu AD1C Country Files)
js/i18n.js, js/i18n-en.js    chuyển ngôn ngữ Việt / Anh
test/                        kiểm tra mã hoá rồi giải mã lại cho từng chế độ (chạy: node test/run-all.mjs)
```

Mọi bộ giải mã nhận âm thanh mono 12 kHz qua `process(Float32Array)` và phát sự kiện, nên muốn thêm chế độ chỉ cần viết một lớp mới trong `js/modes/` và khai báo trong `js/modes/registry.js`.

## Giấy phép

GPL-3.0, vì có dùng [ft8ts](https://github.com/e04/ft8ts) (chuyển từ WSJT-X, GPL-3.0). Tra nước theo hô hiệu dùng [fast-dxcc](https://github.com/jakobkordez/ham-core) (MIT). Bảng mã PSK varicode và CCIR 476 tra từ mã nguồn fldigi.
