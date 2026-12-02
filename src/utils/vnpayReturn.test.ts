import {
  clearVnpayReturnParams,
  describeVnpayResult,
  extractVnpayReturnParams,
  isVnpaySuccess,
  loadVnpayResults,
  saveVnpayResult,
  verifyVnpayReturnWithServer,
  type VnpayReturnResult,
} from './vnpayReturn';
import {
  applyVnpayResult,
  saveVnpayDraft,
  takeVnpayDraft,
  VNPAY_DRAFT_STORAGE_KEY,
  type VnpayTicketDraft,
} from './vnpayDraft';
import type { PaymentInfo } from '../types/airline';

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

// --- ticket snapshot kept while a VNPay link is open --------------------------------------
store.clear();
const draftA = { mode: 'invoice', marker: 'A' } as unknown as VnpayTicketDraft;
const draftB = { mode: 'invoice', marker: 'B' } as unknown as VnpayTicketDraft;
saveVnpayDraft('TX1', draftA, 1_000);
saveVnpayDraft('TX2', draftB, 2_000);
check('draft is found by txnRef', takeVnpayDraft('TX1', 3_000), draftA);
check('taking a draft removes it', takeVnpayDraft('TX1', 3_000), null);
check('other drafts are kept', takeVnpayDraft('TX2', 3_000), draftB);
saveVnpayDraft('OLD', draftA, 0);
check('drafts older than 7 days are dropped', takeVnpayDraft('OLD', 8 * 24 * 60 * 60 * 1000), null);
store.set(VNPAY_DRAFT_STORAGE_KEY, 'not json');
check('corrupt draft storage yields null', takeVnpayDraft('TX1'), null);
for (let i = 0; i < 7; i++) saveVnpayDraft(`T${i}`, draftA, 10_000 + i);
check('only the 5 newest drafts are kept', takeVnpayDraft('T1', 20_000), null);
check('newest draft survives the cap', takeVnpayDraft('T6', 20_000), draftA);

// --- applyVnpayResult --------------------------------------------------------------------
const openLink: PaymentInfo = {
  status: 'partial',
  method: 'Chuyển khoản',
  paidAmount: '2.000.000',
  gatewayUrl: 'https://sandbox.vnpaytest.vn/x',
  gatewayAmount: 2_250_000,
  gatewayTxnRef: 'TX9',
};
const ok: VnpayReturnResult = {
  valid: true,
  responseCode: '00',
  txnRef: 'TX9',
  amount: 2_250_000,
  bankCode: 'NCB',
  transactionNo: '15757272',
  message: 'Giao dịch thành công',
};
const paidAll = applyVnpayResult(openLink, 4_250_000, ok);
check('paying the rest marks the invoice paid', paidAll.status, 'paid');
check('paid amount adds the gateway amount', paidAll.paidAmount, (4_250_000).toLocaleString('vi-VN'));
check('used link is dropped', [paidAll.gatewayUrl, paidAll.gatewayAmount], [undefined, undefined]);
check('transaction number is kept', paidAll.gatewayTransactionNo, '15757272');
check('applying twice changes nothing', applyVnpayResult(paidAll, 4_250_000, ok), paidAll);
const partly = applyVnpayResult({ ...openLink, status: 'unpaid', paidAmount: '' }, 4_250_000, ok);
check('paying part of the total stays partial', [partly.status, partly.paidAmount], [
  'partial',
  (2_250_000).toLocaleString('vi-VN'),
]);
check('unverified result is ignored', applyVnpayResult(openLink, 4_250_000, { ...ok, valid: false }), openLink);
check('result for another link is ignored', applyVnpayResult(openLink, 4_250_000, { ...ok, txnRef: 'TX0' }), openLink);
const declined = applyVnpayResult(openLink, 4_250_000, { ...ok, responseCode: '24', message: 'Khách hủy' });
check('failed payment keeps status and link', [declined.status, declined.gatewayUrl], ['partial', openLink.gatewayUrl]);
check('failed payment records the code', declined.gatewayResponseCode, '24');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
