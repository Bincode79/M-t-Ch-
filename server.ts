import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { geminiParse } from './server/gemini';
import { takeRateLimit } from './server/rateLimit';
import { startTelegramBot } from './server/telegram/bot';
import { readRenderPayload } from './server/telegram/render';
import { buildVnpayUrl, readVnpayConfig, sanitizeOrderInfo, sanitizeTxnRef, verifyVnpayReturn } from './vnpay';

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

// Base64 inflates payloads by ~4/3, so a 10 MB photo arrives as ~13.3 MB of text. The old 14 MB
// check accepted files over the advertised limit and the message contradicted the code.
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BASE64_CHARS = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 1024;
const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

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

    const outcome = await geminiParse({
      text: rawText,
      image: hasImage ? { mimeType: imageMime, data: imageData } : undefined,
      fallbackAirline: typeof body.fallbackAirline === 'string' ? body.fallbackAirline : '',
    });
    if ('data' in outcome) {
      res.json({ source: 'gemini', data: outcome.data });
      return;
    }
    res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  });

  // Ticket data for the bot's headless browser. Only this machine may read it, and only with the
  // one-time token the renderer just created (the data holds customer names and documents).
  app.get('/api/telegram/render/:token', (req, res) => {
    const remote = req.socket.remoteAddress || '';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) {
      res.status(403).json({ error: 'Không được phép.' });
      return;
    }
    const payload = readRenderPayload(req.params.token);
    if (!payload) {
      res.status(404).json({ error: 'Phiếu đã hết hạn.' });
      return;
    }
    res.set('Cache-Control', 'no-store').json(payload);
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
    startTelegramBot({ port: PORT });
  });
}

startServer();
