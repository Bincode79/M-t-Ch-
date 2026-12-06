import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { buildVnpayUrl, readVnpayConfig, sanitizeOrderInfo, sanitizeTxnRef, verifyVnpayReturn } from './vnpay';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';
// Model names drift fast. 'gemini-4-hydrogen' was never in the SDK's model list (only 'gemini-4-argon'
// exists), so the smart-parse call failed upstream and the UI silently fell back to the regex parser.
// Override with GEMINI_MODEL to pin a specific model without touching code.
const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';

// Validate required configuration before starting the server so failures are
// loud and explicit instead of silently returning a disabled Gemini client.
function validateConfig(): void {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    console.error(
      'FATAL: GEMINI_API_KEY is not configured. Set it in .env or Settings > Secrets, then restart.',
    );
    process.exit(1);
  }
}

validateConfig();

// Base64 inflates payloads by ~4/3, so a 10 MB photo arrives as ~13.3 MB of text. The old 14 MB
// check accepted files over the advertised limit and the message contradicted the code.
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BASE64_CHARS = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 1024;
const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

// Lightweight in-memory rate limit: the VNPay endpoint signs links with the merchant secret, so an
// unauthenticated caller must not be able to mint them in a loop. Per-process only, which is enough
// for a single-instance ticket desk.
type RateBucket = { count: number; resetAt: number };
const rateBuckets = new Map<string, RateBucket>();
function takeRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const SMART_PARSE_SYSTEM_INSTRUCTION = `Bạn là bộ trích xuất dữ liệu nghiệp vụ phòng vé máy bay Việt Nam (AgentDesk).
Nhiệm vụ: Phân tích nội dung đầu vào (tin nhắn chat Zalo/Facebook tiếng Việt tự do, mã GDS Sabre/Amadeus, email xác nhận hãng bay, ảnh chụp màn hình đặt chỗ, ảnh chụp CCCD hoặc Hộ chiếu) và trả về JSON chuẩn theo schema.

Quy tắc trích xuất chính xác:
1. Hãng hàng không (airline):
   - VN / Vietnam Airlines / đầu số 738 -> "VNA"
   - VJ / Vietjet / Vietjet Air / đầu số 978 -> "VJ"
   - QH / 9G / Sun PhuQuoc / Sun PhuQuoc Airways / Bamboo / Bamboo Airways / đầu số 926 -> "QH"
   - VU / Vietravel / Vietravel Airlines / đầu số 954 -> "VU"
   - BL / Pacific / Pacific Airlines / Jetstar / đầu số 550 -> "BL"
   - Nếu không xác định được (vd chỉ chụp CCCD/Hộ chiếu), trả về chuỗi rỗng "".
2. Hành trình & Giờ bay (flight) & Mã đặt chỗ (pnr):
   - Mã đặt chỗ (pnr): chỉ lấy mã booking/PNR của hãng (thường 5-6 ký tự chữ/số). KHÔNG nhầm số hiệu chuyến bay (VN930, VJ132), số hóa đơn (HD-...) hoặc mã giao dịch thanh toán với PNR.
   - Mã sân bay IATA 3 chữ cái viết hoa (HAN, SGN, DAD, CXR, PQC, LPQ, BKK, ICN, NRT, HND, SIN...). Nếu địa điểm có dạng "Tokyo(HND)" hoặc "Hồ Chí Minh(SGN)", mã IATA trong ngoặc là chuẩn; không dùng tên thành phố để đoán sân bay khác (vd Tokyo đã ghi HND thì không đổi thành NRT).
   - Số hiệu chuyến bay có thể dính thời gian bay (vd "VJ8216 giờ+50p"): tách thành flightNo "VJ821" và duration "06 giờ 50 phút".
   - Giờ bay theo định dạng HH:mm (24h). Nếu nguồn ghi sẵn thời gian bay ("6 giờ+50p", "05 giờ 40 phút"), ưu tiên giá trị đó cho duration thay vì tính giờ đến - giờ đi vì chênh múi giờ quốc tế; chỉ tự tính khi không có duration tường minh.
   - Ngày bay: theo chuẩn Việt Nam DD/MM/YYYY (không đảo tháng lên trước ngày). Nếu văn bản viết tắt như "25/12", bổ sung năm hợp lý (năm 2026 hoặc năm gần nhất trong tương lai) theo định dạng "25/12/2026"; ngày khuyết năm của chặng đi không được lấy năm của chặng về.
   - routeType: nếu chỉ chụp CCCD/Hộ chiếu không có hành trình bay, trả về "". Ngược lại trả về "domestic" nếu cả 2 sân bay đều tại Việt Nam (HAN, SGN, DAD, CXR, PQC, HPH, VII, HUI, DLI, VCA, UIH, THD, VDH, VCL, PXU, BMV, TBB, VCS, DIN), ngược lại là "international".
   - Luôn điền "segments": một chiều có 1 phần tử, khứ hồi có 2, nhiều chặng có đủ tất cả chặng theo thứ tự. Mỗi chặng có số hiệu, ngày, giờ đi/đến, mã sân bay, sân bay, hạng ghế và hành lý riêng. Ví dụ VN260 SGN-HAN và VN243 HAN-SGN phải là 2 phần tử. Không gộp chặng, không lấy nhà ga/giờ/ngày của chặng này gán cho chặng kia. "flight" chỉ để tương thích dữ liệu cũ và phải trùng chặng đầu.
  - Nhà ga: chỉ ghi nhà ga khi nguồn ghi rõ và gắn đúng sân bay đó (vd "TP Hồ Chí Minh (T3)" -> sân bay đi Tân Sơn Nhất • Nhà ga T3; "Hà Nội" không có nhà ga thì chỉ ghi "Sân bay Nội Bài"). TUYỆT ĐỐI không sao chép nhà ga của sân bay này sang sân bay khác. Đối với hành trình khứ hồi, ghi đúng terminal của từng chặng vào các trường originDepartureTerminal/originArrivalTerminal/destDepartureTerminal/destArrivalTerminal.
   - Khứ hồi có thể do HAI HÃNG khác nhau khai thác: flightNo, aircraft, cabin, baggageChecked, baggageCarry phải ghi riêng đúng theo từng chặng; "airline" ở cấp ngoài là hãng của chặng đầu tiên.
   - Trong mỗi phần tử segments: originDepartureTerminal là nhà ga của sân bay đi, destArrivalTerminal là nhà ga của sân bay đến (giá trị dạng "T1"); không ghi nếu nguồn không có.
   - Hành lý: nếu nguồn chỉ ghi chung "đã bao gồm hành lý ký gửi" thì để trống trường baggageChecked (hệ thống tự map theo chuẩn hãng); không trả về chữ "Có".
3. Hành khách (passengers):
   - Trích xuất ĐẦY ĐỦ tất cả hành khách nhìn thấy trong văn bản hoặc ảnh theo đúng thứ tự, không gộp tên khách này với số vé/CCCD của khách khác.
   - Họ và tên (name): Bắt buộc chuyển sang CHỮ IN HOA KHÔNG DẤU theo chuẩn vé máy bay quốc tế (vd: "Đỗ Thị Hoè" -> "DO THI HOE", "Nguyễn Văn An" -> "NGUYEN VAN AN").
   - Giới tính (gender): "Nam" hoặc "Nữ" (suy luận từ MR/MS/MRS/Nam/Nữ hoặc ảnh CCCD/Hộ chiếu).
   - dob & passportExpiry: chuẩn DD/MM/YYYY.
   - idNumber: số CCCD/CMND (9-12 chữ số).
   - passportNumber: số hộ chiếu viết hoa.
   - phone: số điện thoại khách (nếu có).
   - ticketNumber: số vé điện tử 13 chữ số tương ứng đúng với từng khách (nếu có).
   - requestedPassengerCount: nếu văn bản nói "đặt 2 vé", "3 khách", "2 người lớn"..., điền tổng số khách tương ứng vào trường này; nếu không rõ, đặt bằng số lượng hành khách tìm được (hoặc 0 nếu không có thông tin khách).
4. Giá vé (pricing):
   - Quy đổi tiếng lóng tiền Việt sang số nguyên VNĐ: "4tr250" / "4.25tr" -> 4250000; "250k" -> 250000; "1.500.000" -> 1500000.
   - totalFare là TỔNG giá vé trọn gói của TẤT CẢ hành khách trong booking (ví dụ dòng "Tổng giá vé: 11,620,000 đ"). adultUnitPrice là đơn giá trọn gói của MỘT người lớn (ví dụ "Người lớn: 4,300,000 đ/khách" hoặc "Giá vé: 4,300,000"). TUYỆT ĐỐI KHÔNG gán totalFare vào adultUnitPrice khi booking có từ 2 khách trở lên.
   - Nếu nguồn chỉ ghi tổng giá vé cả đoàn: điền totalFare, để trống adultUnitPrice, KHÔNG tự chia (hệ thống suy ngược theo cơ cấu khách).
   - Nếu nguồn chỉ ghi đơn giá mỗi khách: điền adultUnitPrice và để trống totalFare, trừ khi nguồn ghi rõ tổng thì điền cả hai.
   - totalFare và adultUnitPrice KHÔNG gồm serviceFee (phí xuất vé/dịch vụ) và không trừ giảm giá.
   - basePrice chỉ dùng khi chỉ xác định được một con số và không rõ là tổng hay đơn giá; không đặt tổng cả đoàn vào basePrice.
   - Nếu có "giảm 250k" -> discountType: "amount", discountVal: 250000. Nếu "giảm 10%" hoặc "giảm 12,5%" -> discountType: "percent", discountVal: 10 (hoặc 12.5).
   - Nếu có phí xuất vé / phí dịch vụ -> serviceFee.
   - Trích xuất cơ cấu số lượng hành khách vào adultCount (người lớn), childCount (trẻ em), infantCount (trẻ sơ sinh) khi đầu vào có ghi rõ (vd: "Vé người lớn x N", "Vé trẻ em x N", "Vé trẻ sơ sinh x N").
   - Chỉ điền các trường thực sự xuất hiện hoặc suy ra chắc chắn từ đầu vào; chuỗi không có thông tin để "". Số không có thông tin để 0.`;

const SMART_PARSE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    documentKind: {
      type: Type.STRING,
      description: 'One of: booking, gds, chat, cccd, passport, unknown',
    },
    airline: {
      type: Type.STRING,
      description: 'VNA, VJ, QH, VU, BL, or empty string if unknown',
    },
    routeType: {
      type: Type.STRING,
      description: 'domestic, international, or empty string',
    },
    pnr: { type: Type.STRING },
    status: { type: Type.STRING },
    timeLimit: { type: Type.STRING },
    requestedPassengerCount: { type: Type.INTEGER },
    flight: {
      type: Type.OBJECT,
      properties: {
        originCity: { type: Type.STRING },
        destCity: { type: Type.STRING },
        originCode: { type: Type.STRING },
        destCode: { type: Type.STRING },
        depTime: { type: Type.STRING },
        arrTime: { type: Type.STRING },
        date: { type: Type.STRING },
        duration: { type: Type.STRING },
        flightNo: { type: Type.STRING },
        originAirport: { type: Type.STRING },
        destAirport: { type: Type.STRING },
        aircraft: { type: Type.STRING },
        cabin: { type: Type.STRING },
        fareLabel: { type: Type.STRING },
        baggageChecked: { type: Type.STRING },
        baggageCarry: { type: Type.STRING },
      },
    },
    segments: {
      type: Type.ARRAY,
      description:
        'Every leg in order: one item for one-way, two for round trip, all items for multi-city.',
      items: {
        type: Type.OBJECT,
        properties: {
          originCity: { type: Type.STRING },
          destCity: { type: Type.STRING },
          originCode: { type: Type.STRING },
          destCode: { type: Type.STRING },
          depTime: { type: Type.STRING },
          arrTime: { type: Type.STRING },
          date: { type: Type.STRING },
          duration: { type: Type.STRING },
          flightNo: { type: Type.STRING },
          originAirport: { type: Type.STRING },
          destAirport: { type: Type.STRING },
          aircraft: { type: Type.STRING },
          cabin: { type: Type.STRING },
          fareLabel: { type: Type.STRING },
          baggageChecked: { type: Type.STRING },
          baggageCarry: { type: Type.STRING },
          originDepartureTerminal: { type: Type.STRING },
          originArrivalTerminal: { type: Type.STRING },
          destDepartureTerminal: { type: Type.STRING },
          destArrivalTerminal: { type: Type.STRING },
        },
      },
    },
    passengers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          gender: { type: Type.STRING },
          idNumber: { type: Type.STRING },
          passportNumber: { type: Type.STRING },
          passportExpiry: { type: Type.STRING },
          dob: { type: Type.STRING },
          phone: { type: Type.STRING },
          ticketNumber: { type: Type.STRING },
        },
      },
    },
    pricing: {
      type: Type.OBJECT,
      properties: {
        /** Đơn giá trọn gói của một người lớn. */
        adultUnitPrice: { type: Type.INTEGER },
        /** Tổng giá vé trọn gói của cả đoàn, không phải đơn giá. */
        totalFare: { type: Type.INTEGER },
        basePrice: { type: Type.INTEGER },
        serviceFee: { type: Type.INTEGER },
        promoCode: { type: Type.STRING },
        discountType: { type: Type.STRING },
        discountVal: { type: Type.NUMBER },
        adultCount: { type: Type.INTEGER },
        childCount: { type: Type.INTEGER },
        infantCount: { type: Type.INTEGER },
      },
    },
  },
};

interface SmartParseRequestBody {
  text?: string;
  image?: {
    mimeType?: string;
    data?: string;
  };
  fallbackAirline?: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.post('/api/vnpay/create-payment-url', (req, res) => {
    const clientKey = (req.ip || req.socket.remoteAddress || 'unknown').replace('::ffff:', '');
    if (!takeRateLimit(`vnpay:${clientKey}`, 30, 60_000)) {
      res.status(429).json({
        error: 'Bạn tạo link thanh toán quá nhanh. Vui lòng thử lại sau ít phút.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    const config = readVnpayConfig(`${req.protocol}://${req.get('host')}/`);
    if (!config) {
      res.status(503).json({
        error: 'Chưa cấu hình VNPay: hãy đặt VNP_TMN_CODE và VNP_HASH_SECRET trong .env rồi khởi động lại server.',
        code: 'VNPAY_NOT_CONFIGURED',
      });
      return;
    }
    const body = (req.body || {}) as { amount?: unknown; txnRef?: unknown; orderInfo?: unknown };
    const amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount < 5000 || amount > 999_999_999) {
      res.status(400).json({ error: 'Số tiền phải là số nguyên từ 5.000 đến dưới 1 tỷ đồng.', code: 'INVALID_AMOUNT' });
      return;
    }
    const txnRef =
      sanitizeTxnRef(typeof body.txnRef === 'string' ? body.txnRef : '') || `AD${Date.now()}`;
    const orderInfo = sanitizeOrderInfo(typeof body.orderInfo === 'string' ? body.orderInfo : '');
    const ipAddr = (req.ip || req.socket.remoteAddress || '127.0.0.1').replace('::ffff:', '');
    const { url, expiresAt } = buildVnpayUrl(config, { amount, txnRef, orderInfo, ipAddr });
    res.json({ url, txnRef, expiresAt });
  });

  // VNPay redirects the payer's browser back here with the signed result. The signature must be checked
  // server-side because VNP_HASH_SECRET never reaches the client.
  app.post('/api/vnpay/verify-return', (req, res) => {
    const clientKey = (req.ip || req.socket.remoteAddress || 'unknown').replace('::ffff:', '');
    if (!takeRateLimit(`vnpay-verify:${clientKey}`, 60, 60_000)) {
      res.status(429).json({ error: 'Bạn thử quá nhanh. Vui lòng thử lại sau ít phút.', code: 'RATE_LIMITED' });
      return;
    }
    const config = readVnpayConfig(`${req.protocol}://${req.get('host')}/`);
    if (!config) {
      res.status(503).json({
        error: 'Chưa cấu hình VNPay: không thể xác thực kết quả giao dịch.',
        code: 'VNPAY_NOT_CONFIGURED',
      });
      return;
    }
    const query = { ...req.query, ...(req.body || {}) } as Record<string, unknown>;
    const result = verifyVnpayReturn(config, query);
    if (!result.valid) {
      // Never echo "Giao dịch thành công" from an unverified payload.
      res.status(400).json({
        ...result,
        message: 'Chữ ký không hợp lệ',
        error: 'Chữ ký VNPay không hợp lệ, không thể tin kết quả này.',
      });
      return;
    }
    res.json(result);
  });

  app.post('/api/smart-parse', async (req, res) => {
    const clientKey = (req.ip || req.socket.remoteAddress || 'unknown').replace('::ffff:', '');
    if (!takeRateLimit(`parse:${clientKey}`, 40, 60_000)) {
      res.status(429).json({
        error: 'Bạn phân tích quá nhanh. Vui lòng thử lại sau ít phút.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    const body = (req.body || {}) as SmartParseRequestBody;
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    const imageMime = typeof body.image?.mimeType === 'string' ? body.image.mimeType.trim() : '';
    const imageData = typeof body.image?.data === 'string' ? body.image.data.trim() : '';
    const hasImage = Boolean(imageMime && imageData);

    if (!rawText && !hasImage) {
      res.status(400).json({
        error: 'Vui lòng nhập văn bản hoặc dán/tải ảnh để phân tích.',
        code: 'EMPTY_INPUT',
      });
      return;
    }

    if (hasImage) {
      if (!ALLOWED_IMAGE_MIME.has(imageMime.toLowerCase())) {
        res.status(400).json({
          error: 'Định dạng tệp không hợp lệ. Vui lòng dùng ảnh PNG, JPG hoặc WEBP.',
          code: 'INVALID_IMAGE_TYPE',
        });
        return;
      }
      if (imageData.length > MAX_IMAGE_BASE64_CHARS) {
        res.status(413).json({
          error: 'Ảnh quá lớn. Vui lòng chọn ảnh dưới 10MB.',
          code: 'IMAGE_TOO_LARGE',
        });
        return;
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    try {
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (hasImage) {
        parts.push({
          inlineData: {
            mimeType: imageMime,
            data: imageData,
          },
        });
      }

      const fallbackHint =
        typeof body.fallbackAirline === 'string' && body.fallbackAirline
          ? `Hãng hiện tại đang chọn trên giao diện (chỉ dùng tham khảo nếu nội dung không nêu hãng): ${body.fallbackAirline}.`
          : '';

      const promptText = [
        'Hãy trích xuất toàn bộ thông tin đặt chỗ vé máy bay, hành khách, giá vé từ dữ liệu dưới đây sang JSON.',
        fallbackHint,
        rawText ? `Nội dung văn bản:\n"""\n${rawText}\n"""` : 'Hãy đọc thông tin trực tiếp từ hình ảnh đính kèm (màn hình đặt vé, CCCD hoặc Hộ chiếu).',
      ]
        .filter(Boolean)
        .join('\n\n');

      parts.push({ text: promptText });

      const thinkingConfig = GEMINI_MODEL.startsWith('gemini-2.5')
        ? { thinkingBudget: 0 }
        : { thinkingLevel: ThinkingLevel.LOW };

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: { parts },
        config: {
          systemInstruction: SMART_PARSE_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: SMART_PARSE_RESPONSE_SCHEMA,
          thinkingConfig,
        },
      });

      const jsonText = (response.text ?? '').trim();
      if (!jsonText) {
        res.status(502).json({
          error: 'Mô hình AI không trả về dữ liệu hợp lệ.',
          code: 'EMPTY_AI_RESPONSE',
        });
        return;
      }

      const parsed = JSON.parse(jsonText);
      res.json({
        source: 'gemini',
        data: parsed,
      });
    } catch (err) {
      // Keep upstream details in the server log only; the client gets a Vietnamese message
      const rawMessage = err instanceof Error ? err.message : String(err);
      console.error('Gemini upstream error:', rawMessage);
      const upstreamStatus =
        Number((err as { status?: number })?.status) ||
        Number(/"code":\s*(\d{3})/.exec(rawMessage)?.[1]) ||
        0;
      let message = 'Không thể kết nối dịch vụ AI lúc này. Vui lòng thử lại hoặc nhập thủ công.';
      if (upstreamStatus === 429 || upstreamStatus === 503) {
        message = 'Dịch vụ AI đang quá tải. Vui lòng thử lại sau ít phút hoặc nhập thủ công.';
      } else if (upstreamStatus === 401 || upstreamStatus === 403) {
        message = 'Khóa Gemini API không hợp lệ hoặc chưa được cấp quyền. Vui lòng kiểm tra cấu hình.';
      }
      res.status(502).json({
        error: message,
        code: 'GEMINI_UPSTREAM_ERROR',
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AgentDesk server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
