import { AIRLINES, AIRPORT_DICTIONARY, DOMESTIC_AIRPORT_CODES } from '../data/airlines';
import { AirlineCode, FlightInfo, RouteType } from '../types/airline';

export function parseCurrency(str: string): number {
  if (!str) return 0;
  const digits = String(str).replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

export function formatCurrency(num: number): string {
  return Math.max(0, Math.round(num)).toLocaleString('vi-VN');
}

export function sanitizePercentInput(val: string): string {
  let cleaned = String(val).replace(/[^\d.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) {
    cleaned = `${parts[0]}.${parts.slice(1).join('')}`;
  }
  if (parseFloat(cleaned) > 100) {
    cleaned = '100';
  }
  return cleaned;
}

export function generateRandomPNR(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

export function generateTicketNumbers(prefix: string, count: number): string[] {
  const base = Math.floor(1000000000 + Math.random() * 8999999999);
  return Array.from({ length: count }, (_, idx) => `${prefix}${base + idx}`);
}

export function normalizeTicketNumber(current: string, prefix: string, index: number): string {
  if (current && current.startsWith(prefix)) {
    return current;
  }
  const suffix =
    current && current.length >= 10 ? current.slice(-10) : String(2401928374 + index);
  return `${prefix}${suffix}`;
}

export interface ParsedGDSResult {
  airline: AirlineCode;
  routeType?: RouteType;
  fareIdx: number;
  flightUpdates: Partial<FlightInfo>;
  basePrice?: string;
}

export function parseRawGDSText(raw: string, fallbackAirline: AirlineCode): ParsedGDSResult {
  const upper = raw.toUpperCase();

  let airline: AirlineCode = fallbackAirline;
  if (/\bVJ\s?\d{2,4}\b/.test(upper) || upper.includes('VIETJET')) airline = 'VJ';
  else if (/\bQH\s?\d{2,4}\b/.test(upper) || upper.includes('BAMBOO')) airline = 'QH';
  else if (/\bVU\s?\d{2,4}\b/.test(upper) || upper.includes('VIETRAVEL')) airline = 'VU';
  else if (/\bBL\s?\d{2,4}\b/.test(upper) || upper.includes('PACIFIC')) airline = 'BL';
  else if (/\bVN\s?\d{2,4}\b/.test(upper) || upper.includes('VIETNAM AIRLINES')) airline = 'VNA';

  const cfg = AIRLINES[airline];
  const flightUpdates: Partial<FlightInfo> = {
    aircraft: cfg.fleet[0],
  };

  const flightMatch = upper.match(/\b(VN|VJ|QH|VU|BL)\s?(\d{2,4})\b/);
  if (flightMatch) {
    flightUpdates.flightNo = `${flightMatch[1]}${flightMatch[2]}`;
  }

  const pnrMatch = upper.match(/(?:PNR|MÃ ĐẶT CHỖ|BOOKING|CODE)[:\s#-]+([A-Z0-9]{6})\b/);
  if (pnrMatch) {
    flightUpdates.pnr = pnrMatch[1];
  }

  let routeType: RouteType | undefined;
  const routeMatch = upper.match(/\b([A-Z]{3})\s*(?:-|→|TO|–|>)\s*([A-Z]{3})\b/);
  if (routeMatch) {
    const orig = routeMatch[1];
    const dest = routeMatch[2];
    flightUpdates.originCode = orig;
    flightUpdates.destCode = dest;

    if (AIRPORT_DICTIONARY[orig]) {
      flightUpdates.originCity = AIRPORT_DICTIONARY[orig][0];
      flightUpdates.originAirport = AIRPORT_DICTIONARY[orig][1];
    }
    if (AIRPORT_DICTIONARY[dest]) {
      flightUpdates.destCity = AIRPORT_DICTIONARY[dest][0];
      flightUpdates.destAirport = AIRPORT_DICTIONARY[dest][1];
    }

    routeType =
      !DOMESTIC_AIRPORT_CODES.has(orig) || !DOMESTIC_AIRPORT_CODES.has(dest)
        ? 'international'
        : 'domestic';
  }

  const times = raw.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/g);
  if (times && times.length >= 2) {
    flightUpdates.depTime = times[0].trim();
    flightUpdates.arrTime = times[1].trim();
  }

  const dateMatch = raw.match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/);
  if (dateMatch) {
    flightUpdates.date = `Ngày ${dateMatch[1]}`;
  }

  let basePrice: string | undefined;
  const priceMatch = raw.match(/(\d{1,3}(?:[.,]\d{3}){2,3})\s*(?:VNĐ|VND|Đ)?/i);
  if (priceMatch) {
    const val = parseCurrency(priceMatch[1]);
    if (val >= 100000) {
      basePrice = formatCurrency(val);
    }
  }

  const matchedFareIdx = cfg.fareClasses.findIndex(
    (fc) => upper.includes(fc.label.toUpperCase()) || upper.includes(fc.cabin.toUpperCase()),
  );
  const fareIdx = matchedFareIdx !== -1 ? matchedFareIdx : airline === 'VNA' ? 1 : 0;
  const farePreset = cfg.fareClasses[fareIdx];
  if (farePreset) {
    flightUpdates.cabin = farePreset.cabin;
    flightUpdates.baggageChecked = farePreset.checked;
    flightUpdates.baggageCarry = farePreset.carry;
  }

  return {
    airline,
    routeType,
    fareIdx,
    flightUpdates,
    basePrice,
  };
}

export function maskDocumentNumber(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const len = trimmed.length;
  if (len <= 4) {
    return '*'.repeat(len);
  }
  if (len <= 7) {
    return `${trimmed.slice(0, 2)}${'*'.repeat(Math.max(2, len - 4))}${trimmed.slice(-2)}`;
  }
  if (len <= 9) {
    return `${trimmed.slice(0, 3)}${'*'.repeat(Math.max(3, len - 5))}${trimmed.slice(-2)}`;
  }
  const head = trimmed.slice(0, 4);
  const tail = trimmed.slice(-4);
  const stars = '*'.repeat(Math.max(4, len - 8));
  return `${head}${stars}${tail}`;
}

export function maskPhoneNumber(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length <= 5) {
    return '*'.repeat(compact.length);
  }
  if (compact.length <= 7) {
    return `${compact.slice(0, 2)}***${compact.slice(-2)}`;
  }
  const head = compact.slice(0, 4);
  const tail = compact.slice(-3);
  const maskStars = '*'.repeat(Math.max(3, compact.length - 7));
  const hasSpaces = /\s/.test(trimmed);
  return hasSpaces ? `${head} ${maskStars} ${tail}` : `${head}${maskStars}${tail}`;
}

