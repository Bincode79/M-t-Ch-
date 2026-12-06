import { computeFinalPrice, computePriceBreakdown, resolvePayment, splitGroupFare } from './payment';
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
    adultCount: 1,
    childCount: 0,
    infantCount: 0,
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

// --- passenger breakdown (adult / child / infant) ---------------------------------------
const adultOnlyBreakdown = computePriceBreakdown(
  pricing({ serviceFee: '', adultCount: 2, childCount: 0, infantCount: 0 }),
);
check('adult-only adultUnitPrice equals base', adultOnlyBreakdown.adultUnitPrice, adultOnlyBreakdown.base);
check('adult-only adultTotal equals 2 * base', adultOnlyBreakdown.adultTotal, 2 * adultOnlyBreakdown.base);
check(
  'adult-only finalPrice divided by adultCount equals base without fee/discount',
  adultOnlyBreakdown.finalPrice / 2,
  adultOnlyBreakdown.base,
);
check('adult-only childTotal and infantTotal are zero', [adultOnlyBreakdown.childTotal, adultOnlyBreakdown.infantTotal], [0, 0]);

const mixedBreakdown = computePriceBreakdown(
  pricing({ serviceFee: '', adultCount: 2, childCount: 1, infantCount: 1 }),
);
const expectedChildUnit = Math.round(mixedBreakdown.base * 0.7);
check('mixed quote adultUnitPrice equals base', mixedBreakdown.adultUnitPrice, mixedBreakdown.base);
check('mixed quote childUnitPrice equals 70% rounded', mixedBreakdown.childUnitPrice, expectedChildUnit);
check('mixed quote infantTotal is free', mixedBreakdown.infantTotal, 0);
check(
  'mixed quote subtotal equals 2 * base + childUnitPrice',
  mixedBreakdown.subtotal,
  2 * mixedBreakdown.base + expectedChildUnit,
);
check(
  'mixed quote finalPrice equals subtotal without fee/discount',
  mixedBreakdown.finalPrice,
  2 * mixedBreakdown.base + expectedChildUnit,
);

const childRoundingBreakdown = computePriceBreakdown(
  pricing({ basePrice: '1.000.001', serviceFee: '', adultCount: 0, childCount: 2, infantCount: 0 }),
);
check('child-only childUnitPrice rounds to nearest VND', childRoundingBreakdown.childUnitPrice, 700_001);
check('child-only childTotal multiplies childUnitPrice', childRoundingBreakdown.childTotal, 1_400_002);

// --- group total fare (never treated as one adult's price) -------------------------------
const groupTotal = computePriceBreakdown(
  pricing({ totalFare: '11.620.000', adultCount: 2, childCount: 1, infantCount: 0, serviceFee: '', discountVal: '0' }),
);
check('group total is not multiplied by passenger weight', groupTotal.adultTotal + groupTotal.childTotal, 11_620_000);
check('group total keeps grand total equal to totalFare', groupTotal.finalPrice, 11_620_000);
check('group total derives one adult unit price', groupTotal.adultUnitPrice, 4_303_704);
// 70% of 4.303.704 is 3.012.592,8: 3.012.592 keeps 2 × 4.303.704 + 3.012.592 equal to 11.620.000.
check('group total derives child unit price at 70%', groupTotal.childUnitPrice, 3_012_592);
check('group total adult line is unit × count', groupTotal.adultTotal, 2 * groupTotal.adultUnitPrice);
check('group total child line is unit × count', groupTotal.childTotal, groupTotal.childUnitPrice);

for (const [total, adults, children] of [[9_870_000, 3, 2], [5_000_000, 1, 1], [12_345_678, 4, 3], [7_200_000, 2, 0]]) {
  const split = splitGroupFare(total, adults, children)!;
  check(`split ${total} ${adults}A${children}C sums exactly`, split.adultTotal + split.childTotal, total);
  check(`split ${total} ${adults}A${children}C adult line exact`, split.adultTotal, adults * split.adultUnitPrice);
  check(`split ${total} ${adults}A${children}C child line exact`, split.childTotal, children * split.childUnitPrice);
  check(
    `split ${total} ${adults}A${children}C child stays at 70%`,
    children === 0 || Math.abs(split.childUnitPrice - split.adultUnitPrice * 0.7) <= adults,
    true,
  );
}
check('split with infants only has no fare lines', splitGroupFare(1_000_000, 0, 0), null);

// A discount larger than the bill never prints more than the bill.
check(
  'discount is capped at subtotal',
  computePriceBreakdown(pricing({ basePrice: '1.000.000', serviceFee: '', discountType: 'amount', discountVal: '5.000.000', adultCount: 1 })).discount,
  1_000_000,
);

const groupRounding = computePriceBreakdown(
  pricing({ totalFare: '1.000.001', adultCount: 2, childCount: 1, serviceFee: '', discountVal: '0' }),
);
check('group rounding difference is absorbed into the adult line', groupRounding.adultTotal + groupRounding.childTotal, 1_000_001);
check('group rounding keeps grand total exact', groupRounding.finalPrice, 1_000_001);

const unitPriceOnly = computePriceBreakdown(
  pricing({ basePrice: '4.300.000', adultCount: 2, childCount: 1, serviceFee: '', discountVal: '0' }),
);
check('adult unit price still multiplies without a totalFare', unitPriceOnly.finalPrice, 2 * 4_300_000 + Math.round(4_300_000 * 0.7));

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
