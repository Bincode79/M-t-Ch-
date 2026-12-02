import {
  formatCurrency,
  generateRandomPNR,
  generateTicketNumbers,
  normalizeTicketNumber,
  parseCurrency,
  parsePercentValue,
  sanitizePercentInput,
} from './formatters';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

// --- parseCurrency ----------------------------------------------------------------------
check('parseCurrency plain digits', parseCurrency('4250000'), 4_250_000);
check('parseCurrency dotted', parseCurrency('4.250.000'), 4_250_000);
check('parseCurrency with currency suffix', parseCurrency('4.250.000 đ'), 4_250_000);
check('parseCurrency empty', parseCurrency(''), 0);
check('parseCurrency garbage', parseCurrency('abc'), 0);

// --- formatCurrency ---------------------------------------------------------------------
check('formatCurrency groups with dots', formatCurrency(4_250_000), '4.250.000');
check('formatCurrency floors negatives', formatCurrency(-500), '0');

// --- percent handling (Vietnamese decimal comma) ----------------------------------------
// "12,5" used to become "125" then clamp to "100", i.e. a free ticket.
check('sanitizePercentInput keeps decimal comma', sanitizePercentInput('12,5'), '12.5');
check('sanitizePercentInput keeps decimal dot', sanitizePercentInput('12.5'), '12.5');
check('sanitizePercentInput strips the % sign', sanitizePercentInput('12,5%'), '12.5');
check('sanitizePercentInput clamps above 100', sanitizePercentInput('125'), '100');
check('sanitizePercentInput keeps 100', sanitizePercentInput('100'), '100');
check('sanitizePercentInput drops letters', sanitizePercentInput('abc'), '');
check(
  'sanitizePercentInput collapses a mistyped double separator',
  sanitizePercentInput('1.2.5'),
  '1.25',
);
check('parsePercentValue decimal comma', parsePercentValue('12,5'), 12.5);
check('parsePercentValue decimal dot', parsePercentValue('12.5'), 12.5);
check('parsePercentValue clamps to 100', parsePercentValue('250'), 100);
check('parsePercentValue floors at 0', parsePercentValue('-5'), 0);
check('parsePercentValue handles numbers', parsePercentValue(7.5), 7.5);
check('parsePercentValue undefined', parsePercentValue(undefined), 0);
check('parsePercentValue empty', parsePercentValue(''), 0);

// --- ticket numbers ---------------------------------------------------------------------
const tickets = generateTicketNumbers('738', 5);
check('generateTicketNumbers length', tickets.length, 5);
check('generateTicketNumbers are 13 chars', tickets.every((t) => t.length === 13), true);
check('generateTicketNumbers keep the prefix', tickets.every((t) => t.startsWith('738')), true);
check('generateTicketNumbers are unique', new Set(tickets).size, 5);

check('normalizeTicketNumber keeps a matching ticket', normalizeTicketNumber('7381234567890', '738', 0), '7381234567890');
check('normalizeTicketNumber re-prefixes another airline', normalizeTicketNumber('VJ1234567890', '738', 0).startsWith('738'), true);
check('normalizeTicketNumber pads to 13 chars', normalizeTicketNumber('', '738', 0).length, 13);

// --- PNR --------------------------------------------------------------------------------
const pnrs = Array.from({ length: 200 }, () => generateRandomPNR());
check('generateRandomPNR is 6 chars', pnrs.every((p) => p.length === 6), true);
check('generateRandomPNR avoids ambiguous glyphs', pnrs.every((p) => !/[01IO]/.test(p)), true);
check('generateRandomPNR has no collisions in 200 draws', new Set(pnrs).size, 200);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
