import crypto from 'crypto';

// VNPay payment gateway (pay v2.1.0) — builds a signed redirect URL.
// Secrets (VNP_TMN_CODE, VNP_HASH_SECRET) stay on the server and are read from .env.

export interface VnpayConfig {
  tmnCode: string;
  hashSecret: string;
  baseUrl: string;
  returnUrl: string;
  expireMinutes: number;
}

export interface VnpayPaymentInput {
  amount: number; // VND, whole number
  txnRef: string;
  orderInfo: string;
  ipAddr: string;
}

export function readVnpayConfig(defaultReturnUrl: string): VnpayConfig | null {
  const tmnCode = process.env.VNP_TMN_CODE?.trim() || '';
  const hashSecret = process.env.VNP_HASH_SECRET?.trim() || '';
  if (!tmnCode || !hashSecret || tmnCode.startsWith('MY_') || hashSecret.startsWith('MY_')) return null;
  return {
    tmnCode,
    hashSecret,
    baseUrl: process.env.VNP_URL?.trim() || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
    returnUrl: process.env.VNP_RETURN_URL?.trim() || defaultReturnUrl,
    expireMinutes: Math.max(5, Number(process.env.VNP_EXPIRE_MINUTES) || 1440),
  };
}

function stripDiacritics(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function sanitizeOrderInfo(text: string): string {
  return stripDiacritics(text).replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 255) || 'Thanh toan ve may bay';
}

export function sanitizeTxnRef(text: string): string {
  return text.replace(/[^A-Za-z0-9]/g, '').slice(0, 34);
}

// yyyyMMddHHmmss in Vietnam time (GMT+7), as VNPay expects.
export function formatVnpayDate(date: Date): string {
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return shifted.toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

export function buildVnpayUrl(config: VnpayConfig, input: VnpayPaymentInput, now = new Date()) {
  const params: Record<string, string> = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: config.tmnCode,
    vnp_Amount: String(Math.round(input.amount) * 100),
    vnp_CreateDate: formatVnpayDate(now),
    vnp_CurrCode: 'VND',
    vnp_IpAddr: input.ipAddr,
    vnp_Locale: 'vn',
    vnp_OrderInfo: input.orderInfo,
    vnp_OrderType: 'other',
    vnp_ReturnUrl: config.returnUrl,
    vnp_TxnRef: input.txnRef,
    vnp_ExpireDate: formatVnpayDate(new Date(now.getTime() + config.expireMinutes * 60 * 1000)),
  };

  const query = Object.keys(params)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key]).replace(/%20/g, '+')}`)
    .join('&');
  const secureHash = crypto
    .createHmac('sha512', config.hashSecret)
    .update(Buffer.from(query, 'utf-8'))
    .digest('hex');

  return {
    url: `${config.baseUrl}?${query}&vnp_SecureHash=${secureHash}`,
    expiresAt: params.vnp_ExpireDate,
  };
}

// Parameters VNPay sends back on the return URL / IPN call. Everything except the two hash fields
// takes part in the signature, so they are hashed in sorted order exactly like the request.
export interface VnpayReturnQuery {
  [key: string]: unknown;
}

export interface VnpayVerifyResult {
  valid: boolean;
  responseCode: string;
  txnRef: string;
  amount: number; // VND
  bankCode: string;
  transactionNo: string;
  message: string;
}

const VNPAY_RESPONSE_MESSAGES: Record<string, string> = {
  '00': 'Giao dịch thành công',
  '07': 'Trừ tiền thành công nhưng giao dịch bị nghi ngờ gian lận',
  '09': 'Thẻ chưa đăng ký dịch vụ thanh toán trực tuyến',
  '10': 'Xác thực thẻ quá số lần cho phép',
  '11': 'Hết thời gian chờ thanh toán',
  '12': 'Thẻ bị khóa',
  '13': 'Sai mật khẩu xác thực',
  '24': 'Khách hàng đã huỷ giao dịch',
  '51': 'Tài khoản không đủ số dư',
  '65': 'Vượt hạn mức giao dịch trong ngày',
  '75': 'Ngân hàng thanh toán đang bảo trì',
  '79': 'Sai mật khẩu quá số lần cho phép',
};

export function verifyVnpayReturn(config: VnpayConfig, query: VnpayReturnQuery): VnpayVerifyResult {
  const received = typeof query.vnp_SecureHash === 'string' ? query.vnp_SecureHash.toLowerCase() : '';
  const responseCode = typeof query.vnp_ResponseCode === 'string' ? query.vnp_ResponseCode : '';
  const txnRef = typeof query.vnp_TxnRef === 'string' ? query.vnp_TxnRef : '';
  const bankCode = typeof query.vnp_BankCode === 'string' ? query.vnp_BankCode : '';
  const transactionNo = typeof query.vnp_TransactionNo === 'string' ? query.vnp_TransactionNo : '';
  const rawAmount = Number(query.vnp_Amount);
  const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount / 100) : 0;
  const base = {
    valid: false,
    responseCode,
    txnRef,
    amount,
    bankCode,
    transactionNo,
    message: VNPAY_RESPONSE_MESSAGES[responseCode] || 'Không xác định được kết quả giao dịch',
  };

  const queryString = Object.keys(query)
    .filter(
      (key) =>
        key.startsWith('vnp_') && key !== 'vnp_SecureHash' && key !== 'vnp_SecureHashType',
    )
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(query[key] ?? '')).replace(/%20/g, '+')}`)
    .join('&');

  if (!received || !queryString) return base;

  const expected = crypto
    .createHmac('sha512', config.hashSecret)
    .update(Buffer.from(queryString, 'utf-8'))
    .digest('hex');

  // Length check plus a fixed-iteration XOR accumulate instead of an early-exit compare.
  let diff = expected.length === received.length ? 0 : 1;
  for (let i = 0; i < Math.min(expected.length, received.length); i++) {
    diff |= expected.charCodeAt(i) ^ received.charCodeAt(i);
  }

  return { ...base, valid: diff === 0 };
}
