import { AgencyConfig, AppMode, FlightInfo, Passenger } from '../types/airline';
import { INITIAL_FLIGHT_INFO, INITIAL_PASSENGERS } from '../data/airlines';

const pad = (n: number) => String(n).padStart(2, '0');

/** dd/MM/yyyy (always zero-padded). */
export function formatDateVN(d: Date): string {
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** HH:mm dd/MM/yyyy */
export function formatDateTimeVN(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${formatDateVN(d)}`;
}

const DOC_PREFIX: Record<AppMode, string> = {
  quote: 'BG',
  confirm: 'XN',
  pnr: 'MDC',
  eticket: 'VE',
  boarding: 'TLMB',
  invoice: 'HD',
};

/** Document number such as VE-20261202-D3C6W6. Quotes have no PNR yet, so they use the issue time. */
export function buildDocNumber(mode: AppMode, pnr: string, d: Date): string {
  const day = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const cleanPnr = pnr.trim().toUpperCase();
  const suffix = mode !== 'quote' && cleanPnr ? cleanPnr : `${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${DOC_PREFIX[mode]}-${day}-${suffix}`;
}

export const DEFAULT_BANK_ACCOUNT = '0071 0012 34567';
