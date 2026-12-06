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
  const groupWeight = adultCount + childCount * 0.7;

  let adultUnitPrice = base;
  let childUnitPrice = Math.round(base * 0.7);
  let adultTotal = adultCount * adultUnitPrice;
  let childTotal = childCount * childUnitPrice;

  if (totalFare > 0 && groupWeight > 0) {
    adultUnitPrice = Math.round(totalFare / groupWeight);
    childUnitPrice = Math.round(adultUnitPrice * 0.7);
    adultTotal = adultCount * adultUnitPrice;
    childTotal = childCount * childUnitPrice;
    // Absorb the few hundred đồng of rounding so the fare lines add up to the source total.
    const rounding = totalFare - (adultTotal + childTotal);
    if (adultCount > 0) adultTotal += rounding;
    else childTotal += rounding;
  }

  const infantTotal = 0;

  const subtotal = adultTotal + childTotal + infantTotal + serviceFee + addOns;

  let discount = 0;
  if (pricing.discountType === 'amount') {
    discount = parseCurrency(pricing.discountVal);
  } else {
    // "12,5" is a Vietnamese decimal comma: it must not be flattened into 125% (a free ticket).
    discount = Math.round(subtotal * (parsePercentValue(pricing.discountVal) / 100));
  }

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
