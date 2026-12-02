# Kế hoạch chỉnh sửa giao diện AgentDesk (bản gửi khách hàng)

Ngày khảo sát: 02/12/2026 · Phạm vi: màn hình làm việc (form nhập liệu + xem trước phiếu) trên desktop 1440px và mobile.
Căn cứ: đọc `src/index.css`, `index.html`, `src/App.tsx`, `src/components/*` và đo thực tế trên trình duyệt (computed style).

---

## 1. Kết quả khảo sát

### 1.1 Số liệu đo thực tế (desktop 1440×900)

| Hạng mục | Hiện trạng | Đánh giá |
|---|---|---|
| Cỡ chữ | 10px (13 chỗ), 11px (41), 12px (93), 13px (22), 14–15px (13), ≥16px (9) | **56 phần tử chữ < 12px** – quá nhỏ cho nhân viên phòng vé làm việc cả ngày |
| Độ đậm chữ | 400: 155 chỗ · 700: 41 · 600: 2 | Gần như phẳng: nhãn, ô nhập, nút đều 400 → khó phân cấp |
| Màu chữ | 180/194 phần tử cùng một màu `#1C1917` | Không có chữ phụ (secondary/muted) → mọi thông tin đều "to tiếng" như nhau |
| Phông | Be Vietnam Pro (chính), Source Serif 4 (tiêu đề phiếu), JetBrains Mono (số) | Lựa chọn tốt, nhưng cách nạp chưa đúng (xem 1.2) |

### 1.2 Các lỗi gốc rễ (nằm ở `src/index.css`)

1. **Ép toàn bộ trọng số về 400** (dòng 176–180): `label, input, select, textarea, button, .font-medium, .font-semibold { font-weight: 400 }` → nút bấm, nhãn trường, nút "Tải PNG" đều nhạt, không nổi hành động chính.
2. **Ép mọi màu chữ xám/đỏ/xanh về đen** (dòng 165–169): `.text-slate-500/600/700…, .text-red-600, .text-emerald-600 { color:#1C1917 }` → mất hết màu ngữ nghĩa (lỗi = đỏ, thành công = xanh, phụ = xám). Biến `--text-muted` cũng được đặt = màu chữ chính.
3. **Lỗi nạp phông** (`index.html`): chỉ nạp Be Vietnam Pro 400/500/600, nhưng giao diện dùng `font-bold` 107 lần → trình duyệt tự "làm đậm giả" từ 600, chữ tiếng Việt có dấu bị nhoè. JetBrains Mono nạp 500/600 nhưng chưa dùng 400.
4. **Chặn phóng to** (`index.html`): `maximum-scale=1.0, user-scalable=no` → vi phạm khả năng truy cập, nhân viên lớn tuổi không zoom được.
5. **Quy tắc `.surface-brand * { color:#fff }`** ép trắng cả phần tử con → khó làm chữ phụ trên nền thương hiệu.
6. **Hai hệ cỡ chữ song song**: Tailwind (`text-xs` ×128, `text-[10px]`/`[11px]` ×52) và biến `--scale-*` (`text-scale-*`) → không nhất quán.

### 1.3 Quan sát giao diện

- **Cột form (trái)**: thanh "Hiển thị mục" dùng tên khoá kỹ thuật tiếng Anh (`quickFill`, `passengers`, `addOns`, `pnr`…) hiển thị thẳng cho người dùng; các chip chữ 10px.
- **Smart Quick-Fill**: mô tả 11px, nhiều dòng ngắt xấu; nút "Phân tích & Tự động điền" tốt nhưng cột nhỏ làm chữ bị bẻ dòng.
- **Thanh công cụ xuất phiếu**: 6 nút cùng cấp, "Tải PNG" đen nổi nhất nhưng "Gửi Zalo" xanh cũng nổi → 2 hành động chính cạnh tranh nhau; "Sao chép nội dung email" rớt xuống dòng 2.
- **Phiếu xem trước**: cấu trúc đẹp, nhưng các dòng phụ (`Mã QR tra cứu`, `Hạng khai thác`, hành lý) 10–11px, phông mono, hơi chen chúc — khách nhận ảnh trên điện thoại sẽ khó đọc.
- **Header**: tab 5 bước rõ ràng, nhưng nút "Sổ hành khách / Cấu hình đại lý" nhỏ, viền mảnh.
- **Nền be `#F3F0E8` + thẻ trắng + viền `#E4DFD4`**: dịu, hợp phòng vé; nên giữ làm nền tảng.

---

## 2. Mục tiêu thiết kế

Giao diện **bình tĩnh, rõ ràng, dễ đọc cả ngày** cho nhân viên phòng vé; phiếu gửi khách **đọc được ngay trên điện thoại** (Zalo). Nguyên tắc: tối thiểu 12px cho chữ phụ, 14px cho nội dung nhập liệu, phân cấp bằng **độ đậm + màu phụ** thay vì chỉ kích thước, độ tương phản ≥ WCAG AA (4.5:1).

---

## 3. Hệ thống thiết kế đề xuất

### 3.1 Phông chữ

| Vai trò | Phông | Ghi chú |
|---|---|---|
| Giao diện, nhãn, nút | **Be Vietnam Pro** 400 / 500 / 600 / 700 | Nạp đủ 4 trọng số, thêm `font-display: swap` |
| Tiêu đề phiếu ("Phiếu báo giá chặng bay") | **Source Serif 4** 600 / 700 | Giữ – tạo cảm giác tài liệu chính thức |
| Mã PNR, số vé, giờ bay, số tiền | **JetBrains Mono** 500 / 600 → đổi sang `font-variant-numeric: tabular-nums` của Be Vietnam Pro cho số tiền, chỉ giữ mono cho **PNR / số vé / mã** | Mono cho cả đoạn text hiện làm phiếu nặng nề |

Sửa `index.html`: `Be+Vietnam+Pro:wght@400;500;600;700`, `JetBrains+Mono:wght@500;600`, `Source+Serif+4:wght@600;700`.

### 3.2 Thang cỡ chữ (thay cho 10/11px)

| Token | Cỡ | Dòng | Dùng cho |
|---|---|---|---|
| `--text-caption` | **12px** | 16px | Chú thích, nhãn chip, mã phụ (tối thiểu tuyệt đối) |
| `--text-sm` | **13px** | 18px | Chữ phụ, mô tả, hàng bảng giá |
| `--text-base` | **14px** | 20px | Nhãn trường, nội dung chính |
| `--text-input` | **15px** (giữ) | 22px | Ô nhập, select, textarea |
| `--text-md` | **16px** | 24px | Tiêu đề thẻ/section |
| `--text-lg` | **18px** | 26px | Tiêu đề trang, tên hãng trong phiếu |
| `--text-xl` | **22–24px** | 30px | Tiêu đề phiếu, tổng tiền |

Quy tắc: bỏ hoàn toàn `text-[10px]`, `text-[11px]` (52 chỗ) → `text-xs` (12px) hoặc `text-sm`. Bỏ `clamp()` cho chữ giao diện (chỉ giữ co giãn cho tiêu đề phiếu), để kích thước **ổn định, dự đoán được**.

### 3.3 Màu sắc

Giữ bảng nền ấm, bổ sung **màu chữ có phân cấp**:

| Token | Mã | Dùng cho | Tương phản trên #FFF |
|---|---|---|---|
| `--ink` | `#1C1917` | Chữ chính, số tiền, tiêu đề | 17:1 |
| `--ink-2` | `#44403C` | Nhãn trường, nội dung phụ | 9.7:1 |
| `--ink-3` | `#6B655C` | Chú thích, placeholder, mô tả | 5.6:1 (đạt AA) |
| `--line` | `#E4DFD4` / `--line-strong` `#D4CFC3` | Viền, kẻ ngang (giữ) | – |
| `--bg` | `#F3F0E8`; `--surface` `#FFFFFF`; `--surface-2` `#F7F4EC` (giữ) | Nền | – |
| `--success` | `#047857` (nền `#ECFDF5`) | Đã xác nhận, copy thành công | 5.5:1 |
| `--danger` | `#B91C1C` (nền `#FEF2F2`) | Lỗi nhập liệu, cảnh báo | 6.5:1 |
| `--warning` | `#92400E` (nền `#FFFBEB`) | Cảnh báo giá/hết hạn | 7:1 |
| `--link/info` | `#1D4ED8` | Liên kết, trợ giúp | 6.7:1 |

Màu thương hiệu hãng (`--brand-primary/secondary/accent`) giữ nguyên, chỉ dùng cho: header, tab đang chọn, viền thẻ hãng, nút hành động chính, banner chuyến bay trong phiếu. **Không dùng màu hãng cho chữ nhỏ** trên nền trắng (ví dụ vàng accent không đạt tương phản).

### 3.4 Trọng số & phân cấp

- Nhãn trường: 500, `--ink-2`, 13–14px
- Ô nhập: 400, `--ink`, 15px
- Nút phụ: 500; nút chính: 600
- Tiêu đề section: 600, 16px; tiêu đề trang/phiếu: 700
- Số tiền, tổng cộng: 700, tabular-nums

### 3.5 Kích thước thành phần

| Thành phần | Hiện tại | Đề xuất |
|---|---|---|
| Nút (mặc định) | ~28px cao, chữ 12px | **36px** cao (desktop), **44px** (mobile); chữ 13–14px; bo 8px |
| Ô nhập / select | ~32px | **40px** desktop, **44px** mobile |
| Chip / tag | 10px, cao ~22px | 12px, cao 28px, tên tiếng Việt |
| Tab 5 bước | chữ 12px | 13–14px, cao 44px, tab đang chọn gạch chân 3px màu accent |
| Header | 2 nút viền mảnh | nút 36px, có icon + nhãn, viền `--line-strong` |
| Thẻ / section | padding 12px, bo 6px | padding 16–20px, bo 10–12px, bóng `--shadow-sm` |
| Khoảng cách form | gap 8–10px | gap 12–16px giữa trường, 24px giữa section |
| Focus ring | `0 0 0 3px brand-soft` | giữ + thêm outline 2px `--brand-primary` khi dùng bàn phím (`:focus-visible`) |
| Vùng chạm mobile | – | ≥ 44×44px |

### 3.6 Bố cục

- Giữ lưới 2 cột (`minmax(390px, .72fr) / 1.28fr`), nới cột form lên **`minmax(440px, 0.8fr)`** ở ≥1280px để chữ không bị bẻ dòng như hiện tại.
- Thanh công cụ xuất phiếu: gom thành **1 nút chính "Gửi Zalo"** (đặc), **"Tải PNG"** (viền đậm), phần còn lại (Copy ảnh, PDF, In, Sao chép email) vào nhóm nút phụ cùng kiểu hoặc menu "Thêm"; không để rớt dòng ở 1440px.
- Thanh "Hiển thị mục": đổi tên khoá → nhãn tiếng Việt ("Nhập nhanh", "Hãng bay", "Hành khách", "Lên máy bay", "Chuyến bay", "Giá vé", "Dịch vụ thêm", "PNR", "Đặt chỗ") và thu thành 1 hàng cuộn ngang hoặc menu.
- Header dính (sticky): giữ, rút gọn chiều cao ~64px để chừa chỗ làm việc.

### 3.7 Phiếu gửi khách (`TicketPreviewCard`, 460px PNG / 740px preview)

- Chữ tối thiểu **12px** (hiện 10–11px), xuất ảnh ở `scale: 2–3` cho nét trên điện thoại.
- Khối "THÔNG TIN CHUYẾN BAY" / "CHI TIẾT GIÁ VÉ": tiêu đề nhóm 12px, in hoa, `letter-spacing .04em`, màu `--ink-3`; giá trị 14px `--ink`.
- Giờ bay (19:25 → 20:30): 28px, 700; mã sân bay 13px, 600.
- Tổng tiền: 24px, 700, căn phải, nền `--surface-2` để nổi bật.
- Mã PNR / số vé: mono 600, 16px; mã QR ≥ 104px, có khoảng trắng viền.
- Footer: thông tin đại lý 12px, `--ink-3`, tách bằng đường kẻ `--line`.
- **Chỉ dùng mã HEX** (đã có lý do với html2canvas – giữ nguyên các lớp `tk-*`).

### 3.8 Trợ năng & chuyên nghiệp hoá

- Bỏ `user-scalable=no`, `maximum-scale=1`.
- Thêm `:focus-visible` rõ cho nút, tab, chip; `aria-label` cho nút chỉ có icon.
- Trạng thái rõ: hover, active, disabled (độ mờ 50% + `cursor-not-allowed`), loading (spinner) cho nút "Phân tích", "Tải PNG/PDF".
- Thông báo (toast) thay `alert`, màu theo `--success/--danger`.
- Trạng thái rỗng (empty state) có hướng dẫn một câu cho vùng xem trước khi chưa nhập.

---

## 4. Kế hoạch triển khai

| Giai đoạn | Việc làm | File chính | Công sức | Rủi ro |
|---|---|---|---|---|
| **P0 – Sửa gốc** (nhanh, tác động lớn nhất) | Xoá các quy tắc ép màu/trọng số trong `index.css` (dòng 163–187); nạp đủ trọng số phông; bỏ khoá zoom; thêm token màu `--ink-2/3`, `--success/--danger` | `index.css`, `index.html` | 0,5 ngày | Giao diện đổi toàn cục, cần rà lại bằng mắt |
| **P1 – Thang chữ** | Thay `text-[10px]/[11px]` → `text-xs/sm`; `text-xs` quan trọng → `text-sm`; chuẩn hoá nhãn/ô nhập/nút theo 3.2 & 3.4 | `App.tsx`, `components/*` | 1 ngày | Một số hàng có thể tràn, cần chỉnh lưới |
| **P2 – Thành phần** | Chuẩn hoá nút, ô nhập, chip, tab, thẻ (3.5); tạo 3 class dùng chung `.btn-primary/.btn-secondary/.field` thay vì lặp chuỗi Tailwind | `index.css`, `App.tsx` | 1 ngày | Thấp |
| **P3 – Bố cục** | Nới cột form; gom thanh công cụ xuất phiếu; đổi nhãn "Hiển thị mục" sang tiếng Việt; rút gọn header | `App.tsx` | 0,5–1 ngày | Thấp |
| **P4 – Phiếu khách** | Áp dụng 3.7; kiểm tra xuất PNG/PDF/in giữ đúng font & kích thước | `TicketPreviewCard.tsx`, `pdfExport.ts` | 1 ngày | **Trung bình** – html2canvas dễ lệch phông, phải kiểm tra từng định dạng |
| **P5 – Trợ năng & QA** | Focus-visible, trạng thái nút, toast, empty state; kiểm tra trên 1440 / 1280 / 1024 / 768 / 390px; chụp ảnh trước–sau | toàn bộ | 1 ngày | Thấp |

**Tổng ước tính: 5–5,5 ngày làm việc.** Nếu cần bản demo sớm cho khách: làm P0 + P1 + phần P4 (chữ phiếu) trước, ~2 ngày.

## 5. Tiêu chí nghiệm thu

1. Không còn chữ < 12px trong toàn bộ giao diện và phiếu (kiểm bằng script đo computed style: số phần tử < 12px = 0).
2. Mọi cặp chữ/nền đạt tương phản ≥ 4.5:1 (chữ lớn ≥ 3:1).
3. Có tối thiểu 3 cấp màu chữ và 4 trọng số hiển thị đúng (không "đậm giả").
4. Nút/ô nhập cao ≥ 36px desktop, ≥ 44px mobile; không nút nào rớt dòng ở 1440 và 1280px.
5. PNG xuất ra đọc rõ trên điện thoại 390px; PDF và in khớp với bản xem trước.
6. Zoom trình duyệt hoạt động; điều hướng bàn phím thấy rõ vòng focus.
7. `npm run lint` và `npm run build` đều qua.

## 6. Cần khách hàng xác nhận trước khi làm

- Giữ nền be ấm `#F3F0E8` hay chuyển sang nền trắng/xám lạnh hiện đại hơn?
- Có bộ nhận diện riêng của đại lý (logo, màu, phông) cần áp lên phiếu không?
- Ưu tiên dùng chủ yếu trên **máy tính** (nhân viên) hay **điện thoại**? (quyết định cỡ nút và bố cục mobile)
- Phiếu gửi qua Zalo là ảnh PNG – có yêu cầu kích thước ảnh cố định không?
