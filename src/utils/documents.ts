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

export const DEFAULT_AGENCY_NAME = 'Phòng Vé Hàng Không SkyLine';
export const DEFAULT_BANK_ACCOUNT = '0071 0012 34567';

/** Lists sample/placeholder data that would otherwise be printed on a ticket sent to a customer. */
export function detectSampleData(input: {
  mode: AppMode;
  agency: AgencyConfig;
  flight: FlightInfo;
  passengers: Passenger[];
}): string[] {
  const { mode, agency, flight, passengers } = input;
  const issues: string[] = [];
  if (agency.name.trim() === DEFAULT_AGENCY_NAME) issues.push('tên phòng vé mẫu');
  if ((mode === 'invoice' || mode === 'pnr') && agency.bankAccountNumber.trim() === DEFAULT_BANK_ACCOUNT) {
    issues.push('tài khoản ngân hàng mẫu');
  }
  if (mode !== 'quote' && flight.pnr.trim().toUpperCase() === INITIAL_FLIGHT_INFO.pnr) {
    issues.push('mã đặt chỗ mẫu');
  }
  if (mode !== 'quote') {
    const sampleNames = new Set(INITIAL_PASSENGERS.map((p) => p.name.trim().toUpperCase()));
    if (passengers.some((p) => sampleNames.has(p.name.trim().toUpperCase()))) issues.push('tên hành khách mẫu');
  }
  return issues;
}
