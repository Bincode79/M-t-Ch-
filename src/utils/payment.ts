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
  const subtotal = base + serviceFee + addOns;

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
