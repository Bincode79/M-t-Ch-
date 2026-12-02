// Keeps the ticket the agent was working on while a VNPay link is open.
// VNPay returns with a full page load, which resets the form to sample data; without a snapshot the
// verified result has no ticket to attach to. Snapshots are keyed by vnp_TxnRef and live in
// localStorage, so they only help when the payer returns to the same browser.

import type {
  AirlineCode,
  AppMode,
  FlightInfo,
  Passenger,
  PassengerPrivacyConfig,
  PaymentInfo,
  PricingInfo,
  RouteType,
  TicketVisibility,
} from '../types/airline';
import { formatCurrency } from './formatters';
import { resolvePayment } from './payment';
import type { VnpayReturnResult } from './vnpayReturn';

export interface VnpayTicketDraft {
  mode: AppMode;
  routeType: RouteType;
  airlineCode: AirlineCode;
  selectedFareIdx: number;
  flight: FlightInfo;
  passengers: Passenger[];
  passengerPrivacy: PassengerPrivacyConfig;
  pricing: PricingInfo;
  payment: PaymentInfo;
  ticketVisibility: TicketVisibility;
  boardingPass: {
    seatNumber: string;
    boardingGate: string;
    boardingTime: string;
    boardingGroup: string;
    checkInCounter: string;
  };
}

interface StoredDraft {
  txnRef: string;
  savedAt: number;
  draft: VnpayTicketDraft;
}

export const VNPAY_DRAFT_STORAGE_KEY = 'agentdesk_vnpay_drafts';
const MAX_DRAFTS = 5;
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function readDrafts(now: number): StoredDraft[] {
  try {
    const raw = localStorage.getItem(VNPAY_DRAFT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredDraft =>
        Boolean(item) &&
        typeof item.txnRef === 'string' &&
        typeof item.savedAt === 'number' &&
        now - item.savedAt < DRAFT_TTL_MS &&
        Boolean(item.draft) &&
        typeof item.draft === 'object',
    );
  } catch {
    return [];
  }
}

function writeDrafts(list: StoredDraft[]): void {
  try {
    localStorage.setItem(VNPAY_DRAFT_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the return still verifies, it just cannot reopen the ticket.
  }
}

export function saveVnpayDraft(txnRef: string, draft: VnpayTicketDraft, now = Date.now()): void {
  if (!txnRef) return;
  const rest = readDrafts(now).filter((item) => item.txnRef !== txnRef);
  writeDrafts([{ txnRef, savedAt: now, draft }, ...rest].slice(0, MAX_DRAFTS));
}

/** Returns the snapshot for this transaction and removes it from storage. */
export function takeVnpayDraft(txnRef: string, now = Date.now()): VnpayTicketDraft | null {
  const list = readDrafts(now);
  const hit = list.find((item) => item.txnRef === txnRef);
  writeDrafts(list.filter((item) => item.txnRef !== txnRef));
  return hit ? hit.draft : null;
}

/**
 * Folds a signature-verified VNPay result into the ticket's payment.
 * Success adds the gateway amount to what was already paid and drops the used link so it cannot be
 * paid twice. Failure keeps the link and records the code. Unverified results change nothing.
 */
export function applyVnpayResult(
  payment: PaymentInfo,
  finalPrice: number,
  result: VnpayReturnResult,
): PaymentInfo {
  if (!result.valid || result.txnRef !== payment.gatewayTxnRef) return payment;
  if (payment.gatewayResponseCode === '00') return payment; // already applied

  const gateway = {
    gatewayResponseCode: result.responseCode,
    gatewayMessage: result.message,
    gatewayTransactionNo: result.transactionNo,
  };
  if (result.responseCode !== '00') return { ...payment, ...gateway };

  const { paid } = resolvePayment(payment, 'invoice', finalPrice);
  const nextPaid = Math.min(finalPrice, paid + Math.max(0, result.amount));
  const fullyPaid = nextPaid >= finalPrice;
  return {
    ...payment,
    ...gateway,
    status: fullyPaid ? 'paid' : 'partial',
    method: 'VNPay',
    paidAmount: formatCurrency(nextPaid),
    gatewayUrl: undefined,
    gatewayAmount: undefined,
    gatewayExpires: undefined,
  };
}
