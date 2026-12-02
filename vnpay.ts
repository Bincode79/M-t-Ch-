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
