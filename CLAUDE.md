# AgentDesk — quy tắc dự án

Ứng dụng nghiệp vụ phòng vé máy bay: nhập liệu nhanh, 6 loại phiếu gửi khách (báo giá, xác nhận, mã đặt chỗ, vé điện tử, thẻ lên máy bay, hóa đơn thanh toán), xuất PNG/PDF, thanh toán VNPay.

## Lệnh

| Việc | Lệnh |
|---|---|
| Kiểm tra kiểu | `npm run lint` (`tsc --noEmit`, **chỉ kiểm `src/`**, không kiểm `server.ts` và `vnpay.ts`) |
| Build | `npm run build` |
| Test bộ bóc tách | `npx tsx src/utils/smartParser.test.ts` (không có test runner; script thoát mã 1 nếu có ca lỗi) |
| Test mã QR chuyển khoản | `npx tsx src/utils/vietqr.test.ts` (cùng cách chạy) |
| Chạy giao diện | `npx vite` (proxy `/api` sang cổng 3000) |
| Chạy đủ server | `npm run dev` (Express + Vite, cần `GEMINI_API_KEY` trong `.env`) |

Trước khi báo hoàn thành một thay đổi: chạy `lint`, `build` và cả hai bộ test.

## Ngôn ngữ

- Mọi chữ hiển thị cho người dùng (nhãn, thông báo, nội dung phiếu) viết **tiếng Việt có dấu**.
- Tên biến, commit, comment kỹ thuật viết tiếng Anh.

## Giao diện

- **Cỡ chữ tối thiểu 12px** (`text-xs`). Không dùng `text-[10px]` hay `text-[11px]`.
- **Phiếu (`#ticket-capture-area`):** chữ nội dung và nhãn dùng màu đen `#1C1917`; phân cấp bằng độ đậm (nhãn/tiêu đề đậm, nội dung nét thường), không dùng xám. Chỉ giữ màu cho tiêu đề phiếu, nhãn trạng thái, chữ trắng trên thanh màu hãng và logo.
- **Cỡ chữ phiếu:** nhãn, nội dung, chip và ghi chú cùng một cỡ `text-scale-base` (14px); chỉ tiêu đề phiếu, số lớn nổi bật (giờ bay, mã đặt chỗ, tổng tiền) được lớn hơn.
- **Màu chữ** (giao diện nhập liệu) dùng biến trong `src/index.css`: `--ink`, `--ink-2`, `--ink-3` cho phân cấp; `--success`, `--danger`, `--warning`, `--info` cho trạng thái. Không ép màu chữ bằng CSS toàn cục.
- **Phông:** Be Vietnam Pro cho giao diện, Source Serif 4 cho tiêu đề phiếu. JetBrains Mono (`font-mono-num`) **chỉ dành cho mã** (PNR, số hiệu chuyến bay, số vé). Giờ, ngày, số tiền dùng `font-tabular`.
- **Nút và ô nhập** dùng class `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-sm`. Nút cao tối thiểu 36px (44px trên điện thoại), ô nhập tối thiểu 40px.
- **Tiêu đề mục:** trong form dùng `.form-title`; trên phiếu dùng `SectionTitle` và `bandStyle(airline)`.
- **Phiếu (`#ticket-capture-area`) phải xuất ảnh được bằng html2canvas:** chỉ dùng mã HEX/rgba (không `oklch`), ưu tiên inline style hoặc class `tk-*`.
- **Hai khổ phiếu:** xem trước 820px, xuất PNG 460px. Mọi thay đổi bố cục phải kiểm cả hai khổ (dùng container query `@min-[520px]`, `@min-[640px]`).
- **Không đặt `display` trong inline style** cho phần tử cần ẩn bằng class (inline thắng class, class `hidden` sẽ không có tác dụng).
- Không để một mã hiện nhiều lần trên cùng một phiếu (ví dụ số hiệu chuyến bay, mã đặt chỗ).

## Màu và phong cách theo hãng

- Màu và kiểu phiếu của từng hãng nằm trong `AIRLINES` ở `src/data/airlines.ts` (`primary`, `secondary`, `accent`, `soft`, `border`, `theme`). **Không viết cứng màu hãng trong component.**
- Mỗi hãng có phong cách riêng qua `theme` (kiểu chữ tiêu đề, kiểu thanh, bo góc, vạch đầu phiếu). Hãng mới phải khác các hãng hiện có.
- Chữ trắng trên nền màu hãng phải đạt tương phản ≥ 4.5:1.

## Thêm một loại phiếu mới (`AppMode`)

Cập nhật đủ các chỗ sau, nếu thiếu `tsc` sẽ báo lỗi hoặc phiếu sai:

1. `AppMode` trong `src/types/airline.ts`.
2. `MODE_TABS`, `MODE_TO_TAB_GROUP` và `handleSwitchMode` trong `src/App.tsx` (6 loại phiếu gom vào 4 tab chính).
3. Ba bảng nhãn `Record<AppMode, string>`: `DOC_TYPE_LABELS` (`TicketPreviewCard.tsx`), `DOC_MODE_TITLES` (`pdfExport.ts`), `EMAIL_MODE_LABELS` (`emailFormatter.ts`).
4. Điều kiện ẩn/hiện các khối trong `TicketPreviewCard.tsx`.

## Nhập liệu nhanh

- Mọi thay đổi regex trong `src/utils/smartParser.ts` **phải kèm ca test** trong `smartParser.test.ts`.
- Luồng chạy: gọi `/api/smart-parse` (Gemini) trước, lỗi thì dùng bộ quy tắc offline. Phải kiểm cả hai đường khi sửa.

## Bảo mật và thanh toán

- Không commit `.env`. Khóa `GEMINI_API_KEY`, `VNP_TMN_CODE`, `VNP_HASH_SECRET` chỉ ở server, **không đưa vào `src/`**.
- Link VNPay luôn được ký ở server (`vnpay.ts`, route `/api/vnpay/create-payment-url`). Không ký ở trình duyệt.
- QR chuyển khoản (`src/utils/vietqr.ts`) chỉ chứa ngân hàng và số tài khoản, **không nhúng số tiền hay nội dung** (khách tự nhập theo hóa đơn); khi còn dùng tài khoản mẫu, QR phải ghi rõ "QR mẫu, không dùng để chuyển khoản".
- Thông tin ngân hàng, hotline, tên phòng vé trong code là **dữ liệu mẫu**, phải thay bằng dữ liệu thật qua "Cấu hình đại lý".
- Không tự động đổi trạng thái "Đã thanh toán" nếu chưa có xác nhận từ cổng thanh toán.

## Git

- Commit message viết tiếng Anh: một dòng tóm tắt dạng mệnh lệnh, rồi các gạch đầu dòng nêu thay đổi.
- Không commit thư mục `.claude/` (cấu hình xem trước cục bộ).
- Chỉ commit khi người dùng yêu cầu.
- Trên macOS dùng `sed -i ''` (BSD sed). `sed -i -E` sẽ tạo file sao lưu rác.
