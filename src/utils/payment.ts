import { AppMode, PaymentInfo, PricingInfo } from '../types/airline';
import { parseCurrency, parsePercentValue } from './formatters';

export interface PriceBreakdown {
  base: number;
  serviceFee: number;
  addOns: number;
  /** base + serviceFee + addOns, before any discount. */
  subtotal: number;
  /** Percentage values are resolved against subtotal; never exceeds subtotal. */
  discount: number;
  /** subtotal - discount, floored at 0. */
  finalPrice: number;
  /** Tổng tiền vé người lớn (adultCount × adultUnitPrice). */
  adultTotal: number;
  /** Tổng tiền vé trẻ em (childCount × 70% adultUnitPrice). */
  childTotal: number;
  /** Tổng tiền vé em bé (luôn 0 - miễn phí). */
  infantTotal: number;
  /** Đơn giá người lớn (basePrice). */
  adultUnitPrice: number;
  /** Đơn giá trẻ em (70% đơn giá người lớn). */
  childUnitPrice: number;
}

export interface GroupFareSplit {
  adultUnitPrice: number;
  childUnitPrice: number;
  adultTotal: number;
  childTotal: number;
}

/**
 * Splits a whole-group fare into adult and child lines (child = 70% of adult, infant free) so that
 * unit × count adds up to the source total exactly. The child price may move by a few đồng away from
 * exactly 70% to make that possible; a remainder is only absorbed into one line when no such price
 * exists (for example an odd total shared by two adults and two children).
 */
export function splitGroupFare(totalFare: number, adultCount: number, childCount: number): GroupFareSplit | null {
  const adults = Math.max(0, Math.floor(adultCount));
  const children = Math.max(0, Math.floor(childCount));
  const weight = adults + children * 0.7;
  if (totalFare <= 0 || weight <= 0) return null;
  const approxAdult = totalFare / weight;
  const approxChild = Math.round(approxAdult * 0.7);

  if (adults === 0) {
    const childUnitPrice = Math.round(totalFare / children);
    return {
      adultUnitPrice: Math.round(approxAdult),
      childUnitPrice,
      adultTotal: 0,
      childTotal: totalFare,
    };
  }
  if (children === 0) {
    const adultUnitPrice = Math.round(totalFare / adults);
    return { adultUnitPrice, childUnitPrice: Math.round(adultUnitPrice * 0.7), adultTotal: totalFare, childTotal: 0 };
  }
  // Child prices within a few đồng of 70%: keep the one whose adult price is closest to the exact share.
  let best: GroupFareSplit | null = null;
  for (let delta = -adults; delta <= adults; delta += 1) {
    const childUnitPrice = approxChild + delta;
    const adultRest = totalFare - children * childUnitPrice;
    if (childUnitPrice <= 0 || adultRest <= 0 || adultRest % adults !== 0) continue;
    const candidate = { adultUnitPrice: adultRest / adults, childUnitPrice, adultTotal: adultRest, childTotal: children * childUnitPrice };
    if (!best || Math.abs(candidate.adultUnitPrice - approxAdult) < Math.abs(best.adultUnitPrice - approxAdult)) best = candidate;
  }
  if (best) return best;
  const adultUnitPrice = Math.round(approxAdult);
  const childTotal = children * approxChild;
  return { adultUnitPrice, childUnitPrice: approxChild, adultTotal: totalFare - childTotal, childTotal };
}

/**
 * Single source of truth for the ticket price. The quote form, the pricing panel and the ticket
 * preview all used to carry their own copy of this formula, so any rule change had to be made in
 * three places or the printed ticket disagreed with the screen.
 */
export function computePriceBreakdown(pricing: PricingInfo): PriceBreakdown {
  const base = parseCurrency(pricing.basePrice);
  const serviceFee = parseCurrency(pricing.serviceFee);
  const addOns = pricing.addOns
    .filter((item) => item.selected && item.quantity > 0)
    .reduce((sum, item) => sum + parseCurrency(item.unitPrice) * item.quantity, 0);

  // Cơ cấu khách: người lớn / trẻ em (70%) / em bé (miễn phí)
  const adultCount = Math.max(0, pricing.adultCount || 0);
  const childCount = Math.max(0, pricing.childCount || 0);
  const infantCount = Math.max(0, pricing.infantCount || 0);

  // "Tổng giá vé cả đoàn" must never be used as a unit price: doing so multiplies the group
  // total by the passenger weight (2 người lớn + 1 trẻ em turned 11.620.000 into 31.374.000).
  const totalFare = parseCurrency(pricing.totalFare || '');
  let adultUnitPrice = base;
  let childUnitPrice = Math.round(base * 0.7);
  let adultTotal = adultCount * adultUnitPrice;
  let childTotal = childCount * childUnitPrice;

  const split = splitGroupFare(totalFare, adultCount, childCount);
  if (split) ({ adultUnitPrice, childUnitPrice, adultTotal, childTotal } = split);

  const infantTotal = 0;

  const subtotal = adultTotal + childTotal + infantTotal + serviceFee + addOns;

  let discount = 0;
  if (pricing.discountType === 'amount') {
    discount = parseCurrency(pricing.discountVal);
  } else {
    // "12,5" is a Vietnamese decimal comma: it must not be flattened into 125% (a free ticket).
    discount = Math.round(subtotal * (parsePercentValue(pricing.discountVal) / 100));
  }

  // A discount larger than the bill would print "- 5.000.000" against a 4.000.000 total.
  discount = Math.min(discount, subtotal);

  return {
    base,
    serviceFee,
    addOns,
    subtotal,
    discount,
    finalPrice: Math.max(0, subtotal - discount),
    adultTotal,
    childTotal,
    infantTotal,
    adultUnitPrice,
    childUnitPrice,
  };
}

export function computeFinalPrice(pricing: PricingInfo): number {
  return computePriceBreakdown(pricing).finalPrice;
}

export function resolvePayment(payment: PaymentInfo | undefined, _mode: AppMode, finalPrice: number) {
  const status: 'unpaid' | 'partial' | 'paid' =
    !payment || payment.status === 'auto' ? 'unpaid' : payment.status;
  const paid =
    status === 'paid'
      ? finalPrice
      : status === 'partial'
        ? Math.min(finalPrice, parseCurrency(payment?.paidAmount || ''))
        : 0;
  return { status, paid, remaining: Math.max(0, finalPrice - paid) };
}
