# AgentDesk — quy tắc dự án

Ứng dụng nghiệp vụ phòng vé máy bay: nhập liệu nhanh, 6 loại phiếu gửi khách (báo giá, xác nhận, mã đặt chỗ, vé điện tử, thẻ lên máy bay, hóa đơn thanh toán), xuất PNG/PDF, thanh toán VNPay.

## Lệnh

| Việc | Lệnh |
|---|---|
| Kiểm tra kiểu | `npm run lint` (`tsc --noEmit`, **chỉ kiểm `src/`**, không kiểm `server.ts` và `vnpay.ts`) |
| Build | `npm run build` |
| Chạy toàn bộ test | `npm test` (10 bộ, không có test runner; thoát mã 1 nếu có ca lỗi) |
| Test bộ bóc tách | `npx tsx src/utils/smartParser.test.ts` |
| Test mã QR chuyển khoản | `npx tsx src/utils/vietqr.test.ts` |
| Test công thức giá | `npx tsx src/utils/payment.test.ts` |
| Test định dạng & phần trăm | `npx tsx src/utils/formatters.test.ts` |
| Test callback VNPay | `npx tsx src/utils/vnpayReturn.test.ts` |
| Test khổ & thu phóng xem trước phiếu | `npx tsx src/utils/ticketPreviewLayout.test.ts` |
| Test hạn thanh toán & đếm ngược | `npx tsx src/utils/paymentDeadline.test.ts` |
| Test hãng theo chặng, nhà ga, giờ lên tàu | `npx tsx src/utils/itinerary.test.ts` |
| Test độ tuổi, danh xưng, số khách | `npx tsx src/utils/passengers.test.ts` |
| Test wizard bot Telegram | `npx tsx src/utils/telegramWizard.test.ts` |
| In thử mã VietQR ra terminal | `npm run demo:vietqr -- "<ngân hàng>" "<số tài khoản>"` (không tham số = tài khoản mẫu) |
| Chạy giao diện | `npx vite` (proxy `/api` sang cổng 3000) |
| Chạy đủ server | `npm run dev` hoặc `npm start` (cả hai dùng `tsx server.ts`, cần `GEMINI_API_KEY` trong `.env`) |

Trước khi báo hoàn thành một thay đổi: chạy `npm run lint`, `npm run build` và `npm test`.

`server.ts`, `vnpay.ts` và thư mục `server/` không nằm trong `tsc --noEmit` của dự án. Khi sửa các tệp này, kiểm riêng:

```bash
npx tsc --noEmit --ignoreConfig --target ES2022 --module ESNext \
  --moduleResolution bundler --strict --esModuleInterop --skipLibCheck \
  --types node server.ts vnpay.ts server/*.ts server/telegram/*.ts
```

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
- **Hai khổ phiếu:** xem trước 820px, mọi ảnh xuất (Copy, PNG, PDF, chia sẻ, bot) 600px (`TICKET_EXPORT_WIDTH_PX`) để khách xem trọn trên màn hình điện thoại. Mọi thay đổi bố cục phải kiểm cả hai khổ (dùng container query `@min-[520px]`, `@min-[640px]`).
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
- Model Gemini lấy từ biến `GEMINI_MODEL` (mặc định `gemini-2.5-flash`), không viết cứng trong `server.ts`. Tên model cũ `gemini-4-hydrogen` không tồn tại trong SDK nên mọi lần gọi AI đều thất bại và lặng lẽ rơi về regex.
- `stripNameFillers` chỉ bỏ **nhãn** ("họ tên", "quý danh", "hành lý") và **chức danh** ("anh", "MR"). Không thêm họ Việt Nam vào danh sách bỏ (Hồ, Lý, Mai, Đỗ...) vì sẽ làm mất họ thật của khách.
- `normalizeStatus` so **nhãn chính xác** trong `STATUS_OPTIONS` trước, rồi mới dò từ khoá. "Chờ thanh toán xuất vé" không được biến thành "Đã xuất vé điện tử".

## Bảo mật và thanh toán

- Không commit `.env`. Khóa `GEMINI_API_KEY`, `VNP_TMN_CODE`, `VNP_HASH_SECRET` chỉ ở server, **không đưa vào `src/`**.
- Link VNPay luôn được ký ở server (`vnpay.ts`, route `/api/vnpay/create-payment-url`). Không ký ở trình duyệt.
- **Callback VNPay phải xác thực chữ ký trước khi tin:** trình duyệt gửi tham số `vnp_*` về `/api/vnpay/verify-return`, server kiểm HMAC-SHA512 rồi mới trả kết quả. Không đọc `location.search` để tự quyết định đã thanh toán.
- Mọi endpoint (`/api/smart-parse`, `/api/vnpay/*`) có giới hạn tần suất trong bộ nhớ; khi thêm endpoint mới dùng lại `takeRateLimit`.
- `/api/smart-parse` chỉ nhận `image/png`, `image/jpeg`, `image/webp`, tối đa 10 MB (tương đương ~13.4 MB chuỗi base64).
- QR chuyển khoản (`src/utils/vietqr.ts`) chỉ chứa ngân hàng và số tài khoản, **không nhúng số tiền hay nội dung** (khách tự nhập theo hóa đơn); khi còn dùng tài khoản mẫu, QR phải ghi rõ "QR mẫu, không dùng để chuyển khoản".
- **Không cắt cụt payload QR.** Mã QR cấp M chứa được ~2331 byte; payload dài hơn thì rơi về ma trận dự phòng, tuyệt đối không `slice()` một URL đang ký.
- Thông tin ngân hàng, hotline, tên phòng vé trong code là **dữ liệu mẫu**, phải thay bằng dữ liệu thật qua "Cấu hình đại lý".
- Không tự động đổi trạng thái "Đã thanh toán" nếu chưa có xác nhận từ cổng thanh toán. Phiếu chỉ được ghi "đã xác thực giao dịch" khi `gatewayResponseCode === '00'`.

## Bot Telegram

- Mã nằm trong `server/telegram/` (`bot.ts` lệnh và nút, `api.ts` gọi Bot API bằng `fetch`, `render.ts` vẽ phiếu). Bot chạy long polling cùng `server.ts`, chỉ bật khi có `TELEGRAM_BOT_TOKEN`.
- Luồng: dán tin nhắn hoặc gửi ảnh để điền nhanh (hoặc bỏ qua) → chọn loại phiếu (`chooseMode`, giữ dữ liệu đã đọc) → bot hỏi **từng mục còn thiếu** (`src/utils/telegramWizard.ts`) → xem lại → trả **ảnh PNG hoặc PDF**.
- Dán tin nhắn hoặc gửi ảnh khi chưa có phiếu đang làm sẽ tự mở phiếu mới. Bản "đã đọc / còn thiếu" (`formatQuickFillReport`) và loại phiếu gợi ý (`suggestMode`) nằm trong `telegramFormat.ts`.
- Nội dung dán thêm sau lần đầu đi qua `mergeParse`: chỉ điền ô còn trống, không ghi đè dữ liệu nhân viên đã nhập.
- Câu hỏi và cách đọc câu trả lời nằm trong `telegramWizard.ts` (hàm thuần, có test). Thêm hoặc đổi một mục phải kèm ca test trong `telegramWizard.test.ts`.
- Phiếu của bot vẽ bằng chính `TicketPreviewCard` qua trang `/?render=<mã>` (`src/TicketRenderPage.tsx`) trong trình duyệt không giao diện (`playwright-core`), dùng cùng `captureTicketElement` và `buildTicketPdf` với nút xuất trên web. Không viết bộ vẽ phiếu thứ hai.
- Bot và web dùng chung `validateTicketData` (`src/utils/ticketValidation.ts`); điều kiện xuất phiếu chỉ sửa ở đó.
- **Bảo mật:** chỉ chat trong `TELEGRAM_ALLOWED_CHAT_IDS` được dùng bot. Dữ liệu vẽ phiếu đi qua mã dùng một lần (hết hạn sau 2 phút), route `/api/telegram/render/:token` chỉ nhận yêu cầu từ localhost. Không ghi log nội dung tin nhắn hay ảnh; số giấy tờ và điện thoại trong bản xem lại phải che.
- Phiên nhập liệu lưu trong bộ nhớ (mất khi khởi động lại server). Hồ sơ đại lý vẫn nằm trong `localStorage` của trình duyệt nên phiếu của bot chưa có tên, logo và tài khoản ngân hàng của đại lý.

## Công thức giá

Một nguồn duy nhất: `computePriceBreakdown` / `computeFinalPrice` / `resolvePayment` trong `src/utils/payment.ts`. Không viết lại phép tính `tạm tính - giảm giá` ở component nào khác. Phần trăm giảm giá đọc bằng `parsePercentValue` để hiểu dấu phẩy thập phân kiểu Việt Nam (`12,5` = 12.5%, không phải 125%).

## Git

- Commit message viết tiếng Anh: một dòng tóm tắt dạng mệnh lệnh, rồi các gạch đầu dòng nêu thay đổi.
- Không commit thư mục `.claude/` (cấu hình xem trước cục bộ).
- Chỉ commit khi người dùng yêu cầu.
- Trên macOS dùng `sed -i ''` (BSD sed). `sed -i -E` sẽ tạo file sao lưu rác.
