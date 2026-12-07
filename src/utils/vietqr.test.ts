import { BANK_SUGGESTIONS, bankBinFromName, buildVietQrPayload, crc16Ccitt, officialBankLabel } from './vietqr';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

// Standard CRC-16/CCITT-FALSE check value
check('crc16 "123456789"', crc16Ccitt('123456789'), '29B1');

check('bin Vietcombank with branch', bankBinFromName('Vietcombank - CN TP.HCM'), '970436');
check('bin BIDV', bankBinFromName('BIDV chi nhánh Hà Nội'), '970418');
check('bin Techcombank', bankBinFromName('Techcombank'), '970407');
check('bin MB Bank', bankBinFromName('MB Bank'), '970422');
check('bin DongA Bank', bankBinFromName('Ngân hàng Đông Á - DongA Bank'), '970406');
check('bin HSBC', bankBinFromName('HSBC Việt Nam'), '458761');
check('bin Standard Chartered is not SCB', bankBinFromName('Standard Chartered'), '970410');
check('bin Timo', bankBinFromName('Timo'), '963388');
check('bin SCB still SCB', bankBinFromName('SCB'), '970429');
check('suggestion names map to distinct banks', new Set(BANK_SUGGESTIONS.map((n) => bankBinFromName(n))).size, BANK_SUGGESTIONS.length);
check('bin unknown bank', bankBinFromName('Ngân hàng lạ'), '');
check('label vib is VIB', officialBankLabel('vib'), 'VIB');
check('label keeps branch', officialBankLabel('Vietcombank - CN TP.HCM'), 'Vietcombank - CN TP.HCM');

const payload = buildVietQrPayload('Vietcombank - CN TP.HCM', '0071 0012 34567');
check('payload starts with static header', payload.startsWith('00020101021138'), true);
check('payload carries BIN and account', payload.includes('0006970436') && payload.includes('01130071001234567'), true);
function topLevelTags(p: string): string[] {
  const tags: string[] = [];
  let i = 0;
  while (i < p.length) {
    tags.push(p.slice(i, i + 2));
    i += 4 + Number(p.slice(i + 2, i + 4));
  }
  return tags;
}
check('payload top-level tags (no amount 54, no note 62)', topLevelTags(payload), ['00', '01', '38', '53', '58', '63']);
check('payload ends with valid crc', payload.slice(-4), crc16Ccitt(payload.slice(0, -4)));
check('payload has VND and VN', payload.includes('5303704') && payload.includes('5802VN'), true);
check('unknown bank gives empty payload', buildVietQrPayload('Ngân hàng lạ', '0071001234567'), '');
check('short account gives empty payload', buildVietQrPayload('Vietcombank', '123'), '');

check('every suggested bank name is recognised', BANK_SUGGESTIONS.filter((n) => !bankBinFromName(n)), []);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
