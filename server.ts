import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { buildVnpayUrl, readVnpayConfig, sanitizeOrderInfo, sanitizeTxnRef } from './vnpay';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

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
   - QH / Bamboo / Bamboo Airways / đầu số 926 -> "QH"
   - VU / Vietravel / Vietravel Airlines / đầu số 954 -> "VU"
   - BL / Pacific / Pacific Airlines / Jetstar / đầu số 550 -> "BL"
   - Nếu không xác định được (vd chỉ chụp CCCD/Hộ chiếu), trả về chuỗi rỗng "".
2. Hành trình & Giờ bay (flight):
   - Mã sân bay IATA 3 chữ cái viết hoa (HAN, SGN, DAD, CXR, PQC, LPQ, BKK, ICN, NRT, SIN...).
   - Giờ bay theo định dạng HH:mm (24h). Tự tính duration nếu có cả depTime và arrTime (vd "01 giờ 05 phút").
   - Ngày bay: Nếu văn bản viết tắt như "25/12", bổ sung năm hợp lý (năm 2026 hoặc năm gần nhất trong tương lai) theo định dạng tự nhiên như "25/12/2026" hoặc giữ nguyên ngày đầy đủ từ ảnh.
   - routeType: "domestic" nếu cả 2 sân bay đều tại Việt Nam (HAN, SGN, DAD, CXR, PQC, HPH, VII, HUI, DLI, VCA, UIH, THD, VDH, VCL, PXU, BMV, TBB, VCS, DIN), ngược lại là "international".
3. Hành khách (passengers):
   - Họ và tên (name): Bắt buộc chuyển sang CHỮ IN HOA KHÔNG DẤU theo chuẩn vé máy bay quốc tế (vd: "Đỗ Thị Hoè" -> "DO THI HOE", "Nguyễn Văn An" -> "NGUYEN VAN AN").
   - Giới tính (gender): "Nam" hoặc "Nữ" (suy luận từ MR/MS/MRS/Nam/Nữ hoặc ảnh CCCD/Hộ chiếu).
   - dob & passportExpiry: chuẩn DD/MM/YYYY.
   - idNumber: số CCCD/CMND (9-12 chữ số).
   - passportNumber: số hộ chiếu viết hoa.
   - phone: số điện thoại khách (nếu có).
   - ticketNumber: số vé điện tử 13 chữ số (nếu có).
   - requestedPassengerCount: nếu văn bản nói "đặt 2 vé", "3 khách", "2 người lớn"..., điền tổng số khách tương ứng vào trường này; nếu không rõ, đặt bằng số lượng hành khách tìm được (hoặc 0 nếu không có thông tin khách).
4. Giá vé (pricing):
   - Quy đổi tiếng lóng tiền Việt sang số nguyên VNĐ: "4tr250" / "4.25tr" -> 4250000; "250k" -> 250000; "1.500.000" -> 1500000.
   - Nếu có "giảm 250k" -> discountType: "amount", discountVal: 250000. Nếu "giảm 10%" -> discountType: "percent", discountVal: 10.
   - Nếu có phí xuất vé / phí dịch vụ -> serviceFee.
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
        basePrice: { type: Type.INTEGER },
        serviceFee: { type: Type.INTEGER },
        promoCode: { type: Type.STRING },
        discountType: { type: Type.STRING },
        discountVal: { type: Type.INTEGER },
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

  app.post('/api/smart-parse', async (req, res) => {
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
      if (!imageMime.startsWith('image/')) {
        res.status(400).json({
          error: 'Định dạng tệp không hợp lệ. Vui lòng dùng ảnh PNG, JPG hoặc WEBP.',
          code: 'INVALID_IMAGE_TYPE',
        });
        return;
      }
      if (imageData.length > 14 * 1024 * 1024) {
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

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction: SMART_PARSE_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: SMART_PARSE_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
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
