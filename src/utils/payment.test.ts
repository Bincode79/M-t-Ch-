import { computeFinalPrice, computePriceBreakdown, resolvePayment } from './payment';
import { PricingInfo } from '../types/airline';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

function pricing(overrides: Partial<PricingInfo> = {}): PricingInfo {
  return {
    showPrice: true,
    basePrice: '4.250.000',
    serviceFee: '150.000',
    promoCode: '',
    discountType: 'amount',
    discountVal: '',
    addOns: [],
    ...overrides,
  };
}

// --- subtotal ---------------------------------------------------------------------------
check('subtotal = base + fee', computePriceBreakdown(pricing()).subtotal, 4_400_000);
check(
  'selected add-ons multiply by quantity',
  computePriceBreakdown(
    pricing({
      addOns: [
        { id: 'a', name: 'Hành lý', unitPrice: '200.000', quantity: 2, selected: true },
        { id: 'b', name: 'Suất ăn', unitPrice: '100.000', quantity: 1, selected: false },
      ] as PricingInfo['addOns'],
    }),
  ).addOns,
  400_000,
);
check(
  'unselected add-on is ignored',
  computePriceBreakdown(
    pricing({
      addOns: [{ id: 'a', name: 'Hành lý', unitPrice: '200.000', quantity: 3, selected: false }] as PricingInfo['addOns'],
    }),
  ).subtotal,
  4_400_000,
);
check(
  'zero-quantity add-on is ignored',
  computePriceBreakdown(
    pricing({
      addOns: [{ id: 'a', name: 'Hành lý', unitPrice: '200.000', quantity: 0, selected: true }] as PricingInfo['addOns'],
    }),
  ).addOns,
  0,
);

// --- discount ---------------------------------------------------------------------------
check(
  'amount discount subtracts directly',
  computePriceBreakdown(pricing({ discountVal: '250.000' })).finalPrice,
  4_150_000,
);
check(
  'percent discount uses subtotal',
  computePriceBreakdown(pricing({ discountType: 'percent', discountVal: '10' })).discount,
  440_000,
);
check(
  'percent discount over 100 is clamped',
  computePriceBreakdown(pricing({ discountType: 'percent', discountVal: '150' })).finalPrice,
  0,
);
check(
  'discount larger than subtotal floors at zero',
  computePriceBreakdown(pricing({ discountVal: '9.999.999' })).finalPrice,
  0,
);
check(
  'garbage percent keeps the full price',
  computePriceBreakdown(pricing({ discountType: 'percent', discountVal: 'abc' })).finalPrice,
  4_400_000,
);
check(
  'percent with Vietnamese comma still parses',
  computePriceBreakdown(pricing({ discountType: 'percent', discountVal: '12,5' })).discount,
  550_000,
);
check(
  'empty pricing is all zeros',
  computeFinalPrice({ ...pricing(), basePrice: '', serviceFee: '', discountVal: '' }),
  0,
);
check('computeFinalPrice matches breakdown', computeFinalPrice(pricing()), 4_400_000);

// --- consistency with the old duplicated formulas ---------------------------------------
// Same numbers the removed inline copies produced, so no ticket changes value.
const legacy = (() => {
  const base = 4_250_000;
  const fee = 150_000;
  const subtotal = base + fee;
  const pct = Math.min(100, parseFloat(String('15').replace(/[^\d.]/g, '')) || 0);
  const discount = Math.round(subtotal * (pct / 100));
  return Math.max(0, subtotal - discount);
})();
check(
  'matches the previous inline percent formula',
  computeFinalPrice(pricing({ discountType: 'percent', discountVal: '15' })),
  legacy,
);

// --- resolvePayment ---------------------------------------------------------------------
const price = 4_400_000;
for (const mode of ['quote', 'confirm', 'pnr', 'eticket', 'boarding', 'invoice'] as const) {
  check(`auto on ${mode} never implies receipt`, resolvePayment({ status: 'auto', method: 'VNPay', paidAmount: '' }, mode, price), { status: 'unpaid', paid: 0, remaining: price });
  check(`missing payment on ${mode} is unpaid`, resolvePayment(undefined, mode, price).status, 'unpaid');
}
check('explicit payment confirmation stays paid', resolvePayment({ status: 'paid', method: 'Tiền mặt', paidAmount: '' }, 'confirm', price), { status: 'paid', paid: price, remaining: 0 });
check('auto on PNR slip is unpaid', resolvePayment({ status: 'auto', method: 'VNPay', paidAmount: '' }, 'pnr', price).status, 'unpaid');
check('auto on invoice is unpaid', resolvePayment({ status: 'auto', method: 'VNPay', paidAmount: '' }, 'invoice', price).remaining, price);
check(
  'partial payment reports the remainder',
  resolvePayment({ status: 'partial', method: 'VNPay', paidAmount: '1.000.000' }, 'eticket', price),
  { status: 'partial', paid: 1_000_000, remaining: 3_400_000 },
);
check(
  'partial payment above the price is clamped',
  resolvePayment({ status: 'partial', method: 'VNPay', paidAmount: '99.000.000' }, 'eticket', price).remaining,
  0,
);
check('missing payment on a PNR is unpaid', resolvePayment(undefined, 'pnr', price).status, 'unpaid');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
