// Handles the browser redirect VNPay performs after a payment attempt.
// VNPay appends signed `vnp_*` params to VNP_RETURN_URL. The signature can only be verified on the
// server (VNP_HASH_SECRET never ships to the client), so this module collects the params and asks
// /api/vnpay/verify-return for a verdict before we show anything to the agent.

export interface VnpayReturnParams {
  [key: string]: string;
}

export interface VnpayReturnResult {
  valid: boolean;
  responseCode: string;
  txnRef: string;
  amount: number;
  bankCode: string;
  transactionNo: string;
  message: string;
  error?: string;
}

export const VNPAY_RESULT_STORAGE_KEY = 'agentdesk_vnpay_results';

/** Pulls the `vnp_*` keys out of a query string. Returns null when this is not a VNPay redirect. */
export function extractVnpayReturnParams(search: string): VnpayReturnParams | null {
  const query = search.startsWith('?') ? search.slice(1) : search;
  if (!query) return null;
  const params: VnpayReturnParams = {};
  for (const [key, value] of new URLSearchParams(query).entries()) {
    if (key.startsWith('vnp_')) params[key] = value;
  }
  // vnp_TxnRef is present on every real redirect; without it this is some other link.
  return params.vnp_TxnRef ? params : null;
}

export function isVnpaySuccess(result: Pick<VnpayReturnResult, 'responseCode'>): boolean {
  return result.responseCode === '00';
}

/** Asks the server to verify the HMAC. Any transport/shape problem is reported as invalid. */
export async function verifyVnpayReturnWithServer(
  params: VnpayReturnParams,
  fetchImpl: typeof fetch = fetch,
): Promise<VnpayReturnResult> {
  const fallback: VnpayReturnResult = {
    valid: false,
    responseCode: params.vnp_ResponseCode || '',
    txnRef: params.vnp_TxnRef || '',
    amount: 0,
    bankCode: params.vnp_BankCode || '',
    transactionNo: params.vnp_TransactionNo || '',
    message: 'Không xác thực được kết quả giao dịch',
  };
  try {
    const res = await fetchImpl('/api/vnpay/verify-return', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => null)) as Partial<VnpayReturnResult> | null;
    if (!data) return fallback;
    return {
      ...fallback,
      ...data,
      valid: Boolean(data.valid) && res.ok,
      error: res.ok ? undefined : data.error,
    };
  } catch {
    return { ...fallback, error: 'Không kết nối được máy chủ để xác thực giao dịch' };
  }
}

/** Keeps a short history of verified results so a reload does not lose the payment outcome. */
export function saveVnpayResult(result: VnpayReturnResult): VnpayReturnResult[] {
  const list = loadVnpayResults().filter((item) => item.txnRef !== result.txnRef);
  const next = [result, ...list].slice(0, 10);
  try {
    localStorage.setItem(VNPAY_RESULT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage may be full or blocked; the in-memory banner still shows the result.
  }
  return next;
}

export function loadVnpayResults(): VnpayReturnResult[] {
  try {
    const raw = localStorage.getItem(VNPAY_RESULT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VnpayReturnResult =>
        Boolean(item) && typeof item.txnRef === 'string' && typeof item.responseCode === 'string',
    );
  } catch {
    return [];
  }
}

/** Removes the vnp_* params from the address bar so a refresh cannot replay the banner. */
export function clearVnpayReturnParams(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const keys = Array.from(url.searchParams.keys()).filter((key) => key.startsWith('vnp_'));
  if (keys.length === 0) return;
  keys.forEach((key) => url.searchParams.delete(key));
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

export function describeVnpayResult(result: VnpayReturnResult): string {
  const amount = result.amount.toLocaleString('vi-VN');
  if (!result.valid) {
    return `Không xác thực được giao dịch ${result.txnRef || ''} (chữ ký không hợp lệ hoặc thiếu cấu hình VNPay).`;
  }
  if (isVnpaySuccess(result)) {
    return `VNPay báo thành công: ${amount} đ · mã đặt chỗ ${result.txnRef} · mã giao dịch ${result.transactionNo}.`;
  }
  return `VNPay báo thất bại (${result.responseCode}): ${result.message} · mã đặt chỗ ${result.txnRef}.`;
}
