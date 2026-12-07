# BOT Telegram cho AgentDesk

Cập nhật: 07/12/2026 · Phạm vi: bot nội bộ cho nhân viên phòng vé, chạy cùng `server.ts`.

---

## 1. Mục tiêu

Nhân viên nhập thông tin vào bot trên Telegram và nhận lại **ảnh PNG hoặc tệp PDF của phiếu**, giống hệt bản tải từ web.

- Bot hỏi **từng mục một** cho đến khi đủ, sau đó mới tạo phiếu.
- Có thể dán tin nhắn Zalo/GDS hoặc gửi ảnh booking để điền nhanh; bot chỉ hỏi những mục còn thiếu.
- Hỗ trợ đủ 6 loại phiếu: báo giá, xác nhận đặt vé, mã đặt chỗ, vé điện tử, thẻ lên máy bay, hóa đơn.

Chưa làm: thông báo thanh toán VNPay (cần IPN), nhắc hạn giữ chỗ, hồ sơ đại lý phía server, bot cho khách.

---

## 2. Đã làm (giai đoạn 0–1)

### Luồng sử dụng

1. `/moi` hoặc nút "📝 Tạo phiếu mới" → bot mời dán tin nhắn hoặc gửi ảnh để điền nhanh; không có sẵn nội dung thì bấm "Nhập từng mục".
   Không cần gõ `/moi`: dán tin nhắn hoặc gửi ảnh lúc chưa có phiếu nào đang làm, bot tự mở phiếu mới và đọc luôn.
2. Đọc xong, bot liệt kê **đã đọc được gì** (chuyến, mã đặt chỗ, khách với giấy tờ đã che, giá) và **còn thiếu gì**, rồi hỏi loại phiếu với nút ⭐ gợi ý: có số vé → Vé điện tử, có mã đặt chỗ → Xác nhận đặt vé, còn lại → Báo giá.
   - **Dán thêm** ở bất kỳ bước nào (gửi ảnh, bấm "📎 Dán thêm", hoặc dán tin nhắn nhiều dòng): chỉ điền vào các mục còn trống, không ghi đè dữ liệu đã có. Khách ghép theo tên hoặc số giấy tờ, chưa khớp thì vào ô khách còn trống; chuyến bay ghép theo số hiệu hoặc hành trình, chuyến mới thành chặng tiếp theo. Ví dụ: dán booking 2 khách, rồi gửi lần lượt ảnh CCCD của từng khách.
3. Bot hỏi lần lượt các mục còn thiếu:
   - **Chuyến bay:** hãng, số chặng, rồi với từng chặng: số hiệu, hành trình, ngày, giờ, hạng vé.
   - **Đặt chỗ:** mã đặt chỗ, hạn giữ chỗ.
   - **Hành khách:** số khách, rồi với từng khách: họ tên, giới tính, ngày sinh, giấy tờ, điện thoại, số vé.
   - **Giá:** giá vé, phí dịch vụ, giảm giá.
   - **Thẻ lên máy bay:** ghế, cửa, giờ lên tàu.
   - Mục nào không bắt buộc thì có nút "Bỏ qua".
4. Bản xem lại hiện đủ thông tin, số giấy tờ và điện thoại được che. Nếu còn thiếu điều kiện xuất phiếu, bot báo lý do (dùng chung quy tắc với web).
5. Nút **🖼 Ảnh PNG**, **📄 PDF**, **✏️ Sửa** (sửa theo nhóm, có nút "Giữ nguyên"), **Đổi loại phiếu** (giữ dữ liệu), **Hủy**.

Lệnh: `/nhanh` (hoặc `/moi`, `/nhapnhanh`, `/taophieu`) tạo phiếu mới, `/xem` xem lại bản đang nhập, `/huy` hủy, `/help`. Bot đăng ký menu lệnh với Telegram (`setMyCommands`) nên gõ `/` là thấy danh sách.

### Kiến trúc

```
Telegram ◀─long polling─▶ server/telegram/bot.ts
                            ├─ wizard: src/utils/telegramWizard.ts (hàm thuần, có test)
                            ├─ điền nhanh: runSmartQuickFillParseWith + geminiParse (lỗi → regex offline)
                            ├─ kiểm tra: validateTicketData (chung với web)
                            └─ vẽ phiếu: server/telegram/render.ts
                                  playwright-core → http://127.0.0.1:<PORT>/?render=<mã một lần>
                                  → TicketPreviewCard 460px → html2canvas (PNG) / jsPDF (PDF)
```

| Tệp | Vai trò |
|---|---|
| `server/gemini.ts` | Gọi Gemini dùng chung cho `/api/smart-parse` và bot |
| `server/rateLimit.ts` | `takeRateLimit` dùng chung |
| `server/telegram/api.ts` | Gọi Telegram Bot API bằng `fetch` (không dùng SDK) |
| `server/telegram/bot.ts` | Lệnh, nút, phiên nhập liệu theo chat |
| `server/telegram/render.ts` | Trình duyệt không giao diện, hàng đợi vẽ phiếu, mã dùng một lần |
| `src/TicketRenderPage.tsx` | Trang chỉ vẽ phiếu, mở bằng `/?render=<mã>` |
| `src/utils/telegramWizard.ts` | Danh sách câu hỏi theo loại phiếu, đọc câu trả lời |
| `src/utils/telegramFormat.ts` | Bản xem lại, chia tin nhắn dài, danh sách chat được phép |
| `src/utils/ticketCapture.ts`, `pdfExport.ts` | Xuất PNG/PDF, dùng chung web và bot |
| `src/utils/ticketValidation.ts` | Điều kiện xuất phiếu, dùng chung web và bot |

Khác với bản kế hoạch đầu: dùng long polling và `fetch` thay cho grammY + webhook; phiên lưu trong bộ nhớ thay cho SQLite; bot trả ảnh/PDF ngay thay cho tin nhắn chữ; chưa có liên kết "Sửa trên web".

### Cài đặt

1. Tạo bot với @BotFather, đặt `TELEGRAM_BOT_TOKEN` trong `.env`.
2. Chạy `npm run dev`, nhắn `/start` cho bot: bot trả lại mã chat. Thêm mã đó vào `TELEGRAM_ALLOWED_CHAT_IDS` (nhiều mã cách nhau bằng dấu phẩy), khởi động lại server.
3. Máy chủ cần Chromium hoặc Google Chrome. Nếu không tìm được tự động thì đặt `TELEGRAM_RENDER_BROWSER` là đường dẫn tới tệp chạy của trình duyệt.

---

## 3. Bảo mật và dữ liệu cá nhân

- `TELEGRAM_BOT_TOKEN` chỉ ở server, không đưa vào `src/`.
- Chỉ chat trong `TELEGRAM_ALLOWED_CHAT_IDS` được dùng bot; chat lạ chỉ nhận lại mã chat của chính mình.
- Giới hạn 40 thao tác mỗi phút cho mỗi người (`takeRateLimit`).
- Dữ liệu vẽ phiếu đi qua mã ngẫu nhiên dùng một lần, hết hạn sau 2 phút; route `/api/telegram/render/:token` chỉ trả lời yêu cầu từ localhost.
- Không ghi log nội dung tin nhắn và ảnh. Phiên nhập liệu tự xoá sau 6 giờ không dùng.
- Ảnh điền nhanh chỉ nhận PNG/JPEG/WEBP, tối đa 10 MB, như `/api/smart-parse`.

---

## 4. Việc tiếp theo

1. **Hồ sơ đại lý phía server:** hiện phiếu của bot chưa có tên, logo, hotline và tài khoản ngân hàng của đại lý vì dữ liệu này nằm trong `localStorage` của trình duyệt.
2. **Lưu phiên bền:** phiên đang nhập mất khi khởi động lại server.
3. **Thông báo thanh toán:** thêm `/api/vnpay/ipn` có kiểm chữ ký HMAC-SHA512; chỉ báo "đã thanh toán" khi `vnp_ResponseCode === '00'`.
4. **Nhắc hạn giữ chỗ:** bộ hẹn giờ đọc `parsePaymentDeadline`, nhắc trước 2 giờ và 30 phút.
5. **Webhook** khi có tên miền HTTPS công khai (kiểm header `X-Telegram-Bot-Api-Secret-Token`).
