import { formatPaymentCountdown, parsePaymentDeadline } from './paymentDeadline';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

const gateway = parsePaymentDeadline(['20261224180000']);
check('gateway expiry local stamp', gateway, new Date(2026, 11, 24, 18, 0, 0).getTime());

const prose = parsePaymentDeadline(['Trước 18:00 ngày 24/12/2026']);
check('vietnamese hold text', prose, new Date(2026, 11, 24, 18, 0, 0).getTime());

check('empty deadline', parsePaymentDeadline(['', undefined]), null);
check('countdown expired', formatPaymentCountdown(0), 'Đã hết hạn thanh toán');
check(
  'countdown parts',
  formatPaymentCountdown((1 * 86400 + 2 * 3600 + 3 * 60 + 4) * 1000),
  '1 ngày 02:03:04',
);

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
