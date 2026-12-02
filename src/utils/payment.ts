import { AppMode, PaymentInfo, PricingInfo } from '../types/airline';
import { parseCurrency } from './formatters';

export function computeFinalPrice(pricing: PricingInfo): number {
  const base = parseCurrency(pricing.basePrice);
  const fee = parseCurrency(pricing.serviceFee);
  const addOns = pricing.addOns
    .filter((item) => item.selected && item.quantity > 0)
    .reduce((sum, item) => sum + parseCurrency(item.unitPrice) * item.quantity, 0);
  const subtotal = base + fee + addOns;
  let discount = 0;
  if (pricing.discountType === 'amount') {
    discount = parseCurrency(pricing.discountVal);
  } else {
    const pct = Math.min(100, parseFloat(String(pricing.discountVal).replace(/[^\d.]/g, '')) || 0);
    discount = Math.round(subtotal * (pct / 100));
  }
  return Math.max(0, subtotal - discount);
}

export function resolvePayment(payment: PaymentInfo | undefined, mode: AppMode, finalPrice: number) {
  const status: 'unpaid' | 'partial' | 'paid' =
    !payment || payment.status === 'auto' ? (mode === 'pnr' || mode === 'invoice' ? 'unpaid' : 'paid') : payment.status;
  const paid =
    status === 'paid'
      ? finalPrice
      : status === 'partial'
        ? Math.min(finalPrice, parseCurrency(payment?.paidAmount || ''))
        : 0;
  return { status, paid, remaining: Math.max(0, finalPrice - paid) };
}
