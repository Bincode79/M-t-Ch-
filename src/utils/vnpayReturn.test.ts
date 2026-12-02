import {
  clearVnpayReturnParams,
  describeVnpayResult,
  extractVnpayReturnParams,
  isVnpaySuccess,
  loadVnpayResults,
  saveVnpayResult,
  verifyVnpayReturnWithServer,
} from './vnpayReturn';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

// --- extractVnpayReturnParams -------------------------------------------------------------
check(
  'only vnp_* params are collected',
  extractVnpayReturnParams('?vnp_TxnRef=ABC123&vnp_ResponseCode=00&other=1'),
  { vnp_TxnRef: 'ABC123', vnp_ResponseCode: '00' },
);
check('missing vnp_TxnRef is not a VNPay redirect', extractVnpayReturnParams('?vnp_ResponseCode=00'), null);
check('empty query yields null', extractVnpayReturnParams(''), null);
check('bare query without ?', extractVnpayReturnParams('vnp_TxnRef=X1'), { vnp_TxnRef: 'X1' });
check(
  'url-encoded values are decoded',
  extractVnpayReturnParams('?vnp_TxnRef=A1&vnp_OrderInfo=Thanh%20toan%20ve'),
  { vnp_TxnRef: 'A1', vnp_OrderInfo: 'Thanh toan ve' },
);

// --- isVnpaySuccess ----------------------------------------------------------------------
check('code 00 is success', isVnpaySuccess({ responseCode: '00' }), true);
check('code 24 is failure', isVnpaySuccess({ responseCode: '24' }), false);
check('empty code is failure', isVnpaySuccess({ responseCode: '' }), false);

// --- verifyVnpayReturnWithServer (transport contract) ------------------------------------
const okFetch = (async (url: string, init?: RequestInit) =>
  ({
    ok: true,
    json: async () => ({
      valid: true,
      responseCode: '00',
      txnRef: JSON.parse(String(init?.body)).vnp_TxnRef,
      amount: 4250000,
      bankCode: 'NCB',
      transactionNo: '14123456',
      message: 'Giao dịch thành công',
    }),
  }) as unknown as Response) as unknown as typeof fetch;

const assertedUrl: string[] = [];
const wrappedFetch = (async (url: string, init?: RequestInit) => {
  assertedUrl.push(String(url));
  return okFetch(url, init);
}) as unknown as typeof fetch;

const verified = await verifyVnpayReturnWithServer(
  { vnp_TxnRef: 'ABC123', vnp_ResponseCode: '00' },
  wrappedFetch,
);
check('verify calls the server endpoint', assertedUrl, ['/api/vnpay/verify-return']);
check('verify keeps server verdict', [verified.valid, verified.responseCode, verified.amount], [true, '00', 4250000]);

const rejectedFetch = (async () =>
  ({
    ok: false,
    json: async () => ({ valid: false, error: 'Chữ ký VNPay không hợp lệ' }),
  }) as unknown as Response) as unknown as typeof fetch;
const rejected = await verifyVnpayReturnWithServer({ vnp_TxnRef: 'A' }, rejectedFetch);
// A non-ok response must never be treated as a successful payment, even if it echoes valid:true.
check('non-ok response is invalid', rejected.valid, false);

const throwingFetch = (async () => {
  throw new Error('network down');
}) as unknown as typeof fetch;
const thrown = await verifyVnpayReturnWithServer({ vnp_TxnRef: 'A', vnp_ResponseCode: '00' }, throwingFetch);
check('network error is invalid', [thrown.valid, thrown.txnRef], [false, 'A']);
check('network error explains itself', Boolean(thrown.error), true);

const garbageFetch = (async () =>
  ({ ok: true, json: async () => null }) as unknown as Response) as unknown as typeof fetch;
check('unparsable body is invalid', (await verifyVnpayReturnWithServer({ vnp_TxnRef: 'A' }, garbageFetch)).valid, false);

// --- describeVnpayResult -----------------------------------------------------------------
const successText = describeVnpayResult({
  valid: true,
  responseCode: '00',
  txnRef: 'ABC123',
  amount: 4250000,
  bankCode: 'NCB',
  transactionNo: '14123456',
  message: 'Giao dịch thành công',
});
check('success text mentions the amount', successText.includes('4.250.000'), true);
check('success text mentions the txn ref', successText.includes('ABC123'), true);

const failedText = describeVnpayResult({
  valid: true,
  responseCode: '24',
  txnRef: 'ABC123',
  amount: 4250000,
  bankCode: 'NCB',
  transactionNo: '',
  message: 'Khách hàng đã huỷ giao dịch',
});
check('failure text carries the VNPay reason', failedText.includes('Khách hàng đã huỷ giao dịch'), true);

const invalidText = describeVnpayResult({
  valid: false,
  responseCode: '00',
  txnRef: 'ABC123',
  amount: 0,
  bankCode: '',
  transactionNo: '',
  message: '',
});
check('invalid signature is reported, never as success', invalidText.includes('Không xác thực được'), true);

// --- storage round trip (in-memory localStorage shim) ------------------------------------
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: (idx: number) => Array.from(store.keys())[idx] ?? null,
  get length() {
    return store.size;
  },
} as Storage;

const baseResult = {
  valid: true,
  responseCode: '00',
  txnRef: 'ABC123',
  amount: 4250000,
  bankCode: 'NCB',
  transactionNo: '14123456',
  message: 'Giao dịch thành công',
};
saveVnpayResult(baseResult);
check('saved result is readable', loadVnpayResults().length, 1);
saveVnpayResult({ ...baseResult, responseCode: '24', transactionNo: 'X' });
const deduped = loadVnpayResults();
check('same txnRef replaces the previous entry', [deduped.length, deduped[0].responseCode], [1, '24']);

store.set('agentdesk_vnpay_results', 'not json');
check('corrupt storage yields an empty list', loadVnpayResults(), []);
store.set('agentdesk_vnpay_results', JSON.stringify([{ txnRef: 'A' }, null, 'junk']));
check('malformed entries are filtered out', loadVnpayResults(), []);

// --- clearVnpayReturnParams removes vnp_* from the address bar ---------------------------
let replaced = '';
(globalThis as unknown as { window: unknown }).window = {
  location: { href: 'http://localhost:3000/?vnp_TxnRef=A&vnp_ResponseCode=00&keep=1#frag' },
  history: { replaceState: (_s: unknown, _t: string, url: string) => void (replaced = url) },
};
clearVnpayReturnParams();
check('address bar keeps unrelated params', replaced, '/?keep=1#frag');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
