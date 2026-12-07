import { AIRLINES, AIRPORT_DICTIONARY, DOMESTIC_AIRPORT_CODES, STATUS_OPTIONS } from '../data/airlines';
import {
  AirlineCode,
  BulkParseResult,
  BulkPassengerItem,
  BulkPassengerStatus,
  BulkPassengerType,
  DiscountType,
  FlightInfo,
  FlightSegment,
  RouteType,
  SmartParseNormalizedResult,
  SmartParsedPassenger,
} from '../types/airline';
import { formatCurrency, parseCurrency, sanitizePercentInput } from './formatters';
import { segmentFromFlight } from './segments';
import { splitGroupFare } from './payment';
import { applyDefaultTerminals, carrierFromFlightNo, segmentAirline } from './itinerary';

export function toUnsignedUpperName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

// Chat messages prefix a name with a label ("quý danh", "họ tên", "khách hàng") or an honorific
// ("anh", "chị", "MR."). Only those may be dropped: single tokens that are also real Vietnamese
// surnames (HO = Hồ, LY = Lý, MAI, DO...) must survive, otherwise "HO THI HOE" becomes "THI HOE".
const NAME_LABEL_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['HO', 'TEN'],
  ['QUY', 'DANH'],
  ['TEN', 'KHACH'],
  ['KHACH', 'HANG'],
  ['HANH', 'KHACH'],
  ['HANH', 'LY'],
  ['PASSENGER', 'NAME'],
  ['TEN', 'PASSENGER'],
];
const NAME_LABEL_SINGLE = new Set(['QUY', 'DANH', 'TEN', 'KHACH', 'HANG', 'HANH', 'PASSENGER', 'NAME', 'CUA', 'LA']);
const NAME_HONORIFIC = new Set(['ANH', 'CHI', 'ONG', 'BA', 'EM', 'CO', 'BAC', 'MR', 'MRS', 'MS', 'MISS', 'MSTR']);

function normalizeNameToken(token: string): string {
  return token.replace(/[.,:]+$/g, '').toUpperCase();
}

export function stripNameFillers(name: string): string {
  const words = name.split(' ').filter(Boolean);
  while (words.length > 2) {
    const first = normalizeNameToken(words[0]);
    const second = words[1] ? normalizeNameToken(words[1]) : '';
    if (NAME_LABEL_PAIRS.some(([a, b]) => a === first && b === second)) {
      words.splice(0, 2);
      continue;
    }
    if (NAME_LABEL_SINGLE.has(first)) {
      words.shift();
      continue;
    }
    // Honorifics are only dropped when 3+ name words follow, so "ANH TUAN HOANG" (Anh Tuấn Hoàng)
    // keeps its given name while "MR TRAN VAN BA" still loses the title.
    if (NAME_HONORIFIC.has(first) && words.length >= 4) {
      words.shift();
      continue;
    }
    break;
  }
  return words.join(' ');
}

export function computeFlightDuration(depTime?: string, arrTime?: string): string | undefined {
  if (!depTime || !arrTime) return undefined;
  const depMatch = depTime.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  const arrMatch = arrTime.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!depMatch || !arrMatch) return undefined;

  const depMins = parseInt(depMatch[1], 10) * 60 + parseInt(depMatch[2], 10);
  let arrMins = parseInt(arrMatch[1], 10) * 60 + parseInt(arrMatch[2], 10);
  if (arrMins < depMins) {
    arrMins += 24 * 60;
  }
  const diff = arrMins - depMins;
  if (diff <= 0 || diff > 24 * 60) return undefined;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  return `${String(hrs).padStart(2, '0')} giờ ${String(mins).padStart(2, '0')} phút`;
}

/** Vietjet pastes often glue the duration hour onto the flight number: `VJ8216 giờ+50p`. */
function normalizeFlightDurationGlue(input: string): string {
  return input.replace(
    /\b(VJ)(\d{3})(\d{1,2})\s*giờ\s*\+?\s*(\d{1,2})\s*(?:phút|p)\b/gi,
    (_match, code: string, flightDigits: string, hourPart: string, minutePart: string) =>
      `${code.toUpperCase()}${flightDigits} ${hourPart} giờ ${minutePart.padStart(2, '0')} phút`,
  );
}

/** Explicit block time beats dep-arr subtraction, which is wrong across timezones. */
function parseExplicitDuration(text: string): string | undefined {
  const normalized = toUnsignedUpperName(text);
  const match = normalized.match(/(\d{1,2})\s*GIO\s*\+?\s*(\d{1,2})\s*(?:PHUT|P)\b/);
  if (!match) return undefined;
  const hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return undefined;
  return `${String(hours).padStart(2, '0')} giờ ${String(minutes).padStart(2, '0')} phút`;
}

export function parseVietnameseMoneyToken(token: string): number {
  const clean = token.toLowerCase().replace(/\s+/g, '');
  // "2 triệu rưỡi" = 2.500.000
  if (/(?:rưỡi|ruoi)$/.test(clean)) return parseVietnameseMoneyToken(clean.replace(/(?:rưỡi|ruoi)$/, '')) + 500_000;
  // 4tr250 or 4tr25 or 4.25tr or 4,5tr or "4 triệu 250"
  const trMatch = clean.match(/^(\d+)(?:[.,]?(\d+))?(?:triệu|trieu|tr)(?:(\d+))?$/);
  if (trMatch) {
    const whole = parseInt(trMatch[1], 10);
    const frac = trMatch[2] || trMatch[3] || '';
    if (!frac) return whole * 1_000_000;
    const padded = frac.padEnd(3, '0').slice(0, 3);
    return whole * 1_000_000 + parseInt(padded, 10) * 1_000;
  }

  // 1.850k / 4,250k (thousands separator before k) -> 1.850.000
  const kGroupedMatch = clean.match(/^(\d{1,3}(?:[.,]\d{3})+)k$/);
  if (kGroupedMatch) {
    return parseCurrency(kGroupedMatch[1]) * 1_000;
  }

  // 250k / 1850k / 4.5k
  const kMatch = clean.match(/^(\d+(?:[.,]\d+)?)k$/);
  if (kMatch) {
    const val = parseFloat(kMatch[1].replace(',', '.'));
    return Math.round(val * 1_000);
  }

  // Standard 4.250.000 or 4,250,000
  return parseCurrency(clean);
}

function normalizeAirlineCode(rawCode: unknown): AirlineCode | undefined {
  if (typeof rawCode !== 'string') return undefined;
  const upper = rawCode.trim().toUpperCase();
  if (upper === 'VNA' || upper === 'VN' || upper.includes('VIETNAM')) return 'VNA';
  if (upper === 'VJ' || upper.includes('VIETJET')) return 'VJ';
  if (upper === 'QH' || upper === '9G' || upper.includes('BAMBOO') || upper.includes('SUN PHUQUOC')) return 'QH';
  if (upper === 'VU' || upper.includes('VIETRAVEL')) return 'VU';
  if (upper === 'BL' || upper.includes('PACIFIC')) return 'BL';
  return undefined;
}

export function normalizeStatus(rawStatus: unknown): string | undefined {
  if (typeof rawStatus !== 'string' || !rawStatus.trim()) return undefined;
  const trimmed = rawStatus.trim();
  const lower = trimmed.toLowerCase();
  // Exact option labels win first: "Chờ thanh toán xuất vé" contains "xuất vé" but is NOT issued yet,
  // so a keyword-first scan used to turn it into "Đã xuất vé điện tử".
  const exact = STATUS_OPTIONS.find((opt) => opt.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.includes('chưa thanh toán') || lower.includes('chua thanh toan') || lower.includes('unpaid')) {
    return STATUS_OPTIONS[2];
  }
  if (lower.includes('xuất vé') || lower.includes('xuat ve') || lower.includes('issued') || lower.includes('e-ticket')) {
    return STATUS_OPTIONS[3];
  }
  // Paid but not issued yet still sits in the "waiting to issue" bucket: the UI has no paid-only option.
  if (lower.includes('thanh toán') || lower.includes('thanh toan') || lower.includes('pending')) {
    return STATUS_OPTIONS[2];
  }
  if (lower.includes('xác nhận') || lower.includes('xac nhan') || lower.includes('hk') || lower.includes('confirmed')) {
    return STATUS_OPTIONS[1];
  }
  if (lower.includes('giữ') || lower.includes('giu') || lower.includes('hold')) {
    return STATUS_OPTIONS[0];
  }
  return trimmed;
}

function inferGenderFromNameOrText(nameUpper: string, rawHint?: string): 'Nam' | 'Nữ' {
  const hint = (rawHint || '').toLowerCase();
  if (
    hint === 'nữ' ||
    hint === 'nu' ||
    hint === 'female' ||
    hint === 'f' ||
    /\b(?:ms|mrs)\b/.test(hint)
  ) {
    return 'Nữ';
  }
  if (hint === 'nam' || hint === 'male' || hint === 'm' || /\bmr\b/.test(hint)) {
    return 'Nam';
  }
  if (/\bTHI\b|\bNGOC\b|\bLAN\b|\bHOE\b|\bLINH\b|\bHUONG\b|\bTRANG\b|\bTHAO\b|\bMAI\b|\bHA\b/.test(nameUpper)) {
    return 'Nữ';
  }
  return 'Nam';
}

// City / airport names (unaccented, upper case) that map to an IATA code, so "TP Hồ Chí Minh (Tân Sơn Nhất)" resolves to SGN
const EXTRA_PLACE_ALIASES: Record<string, string[]> = {
  SGN: ['HO CHI MINH', 'SAI GON', 'TAN SON NHAT', 'TP HCM', 'HCM'],
  HAN: ['HA NOI', 'NOI BAI'],
  DAD: ['DA NANG'],
  CXR: ['NHA TRANG', 'CAM RANH'],
  PQC: ['PHU QUOC'],
  HPH: ['HAI PHONG', 'CAT BI'],
  VII: ['VINH'],
  HUI: ['HUE', 'PHU BAI'],
  DLI: ['DA LAT', 'LIEN KHUONG'],
  VCA: ['CAN THO'],
  UIH: ['QUY NHON', 'PHU CAT'],
  THD: ['THANH HOA', 'THO XUAN'],
  VDH: ['DONG HOI'],
  PXU: ['PLEIKU'],
  BMV: ['BUON MA THUOT'],
  VCS: ['CON DAO'],
  DIN: ['DIEN BIEN'],
  NRT: ['NARITA', 'TOKYO NARITA'],
  HND: ['HANEDA', 'TOKYO HANEDA'],
};

function normalizePlaceText(input: string): string {
  return toUnsignedUpperName(input).replace(/[^A-Z0-9]+/g, ' ');
}

interface ParenthesizedAirportMention {
  index: number;
  code: string;
}

/** `Tokyo(HND)` / `Hồ Chí Minh (SGN)`: the IATA code in parentheses beats the city name. */
function extractParenthesizedAirportMentions(raw: string): ParenthesizedAirportMention[] {
  const mentions: ParenthesizedAirportMention[] = [];
  for (const match of raw.matchAll(/\(\s*([A-Za-z]{3})\s*\)/g)) {
    const code = match[1].toUpperCase();
    if (KNOWN_AIRPORT_CODES.has(code) && !NON_AIRPORT_TOKENS.has(code)) {
      mentions.push({ index: match.index ?? 0, code });
    }
  }
  return mentions;
}

function parenthesizedAirportRoutes(raw: string): Array<{ start: number; codes: [string, string] }> {
  const mentions = extractParenthesizedAirportMentions(raw);
  const routes: Array<{ start: number; codes: [string, string] }> = [];
  for (let i = 0; i + 1 < mentions.length; i += 2) {
    const origin = mentions[i];
    const dest = mentions[i + 1];
    if (origin.code !== dest.code) routes.push({ start: origin.index, codes: [origin.code, dest.code] });
  }
  return routes;
}

/** "SGN-HAN", "HAN (T1) → SGN (T3)", "HAN T1 - SGN": a terminal may sit between the two codes. */
const CODE_PAIR_ROUTE =
  /\b([A-Z]{3})(?:\s*(?:\([^)]{0,24}\)|(?:NHÀ GA|NHA GA|TERMINAL)\s*T?[1-4]\b|T[1-4]\b))*\s*(?:-|→|–|>|TO)\s*([A-Z]{3})\b/g;

const FLIGHT_NUMBER = /\b(?:VN|VJ|QH|9G|VU|BL)\s*\d{1,4}[A-Z]?\b/i;

function countRoutesInLine(line: string): number {
  const paired = parenthesizedAirportRoutes(line).length;
  if (paired) return paired;
  return Array.from(line.toUpperCase().matchAll(CODE_PAIR_ROUTE)).filter(
    ([, a, b]) => a !== b && KNOWN_AIRPORT_CODES.has(a) && KNOWN_AIRPORT_CODES.has(b),
  ).length;
}

/**
 * One text block per leg when every leg has its own route line. The flight number may come before the
 * route ("VJ132: SGN → HAN") or after it, so each leg keeps its own number and terminals either way.
 */
function splitLegBlocks(raw: string): string[] | null {
  const lines = raw.split(/\r?\n/);
  const counts = lines.map(countRoutesInLine);
  if (counts.some((count) => count > 1)) return null;
  const routeLines = counts.flatMap((count, index) => (count ? [index] : []));
  if (routeLines.length < 2) return null;
  const firstFlight = lines.findIndex((line) => FLIGHT_NUMBER.test(line));
  const flightLed = firstFlight >= 0 && firstFlight < routeLines[0];
  const starts = routeLines.map((routeLine, i) => {
    if (!flightLed) return routeLine;
    for (let j = routeLine; j > (i ? routeLines[i - 1] : -1); j -= 1) {
      if (FLIGHT_NUMBER.test(lines[j])) return j;
    }
    return routeLine;
  });
  return starts.map((start, i) => lines.slice(start, starts[i + 1] ?? lines.length).join('\n'));
}

/**
 * Web itineraries name both cities on a dated line, with the flight number on that line or the next one:
 * "TP Hồ Chí Minh (T1)  Hải Phòng  Thứ Hai 01/02/2027". The date and flight number keep prose that merely
 * mentions two cities from starting a leg.
 */
function splitNamedLegBlocks(raw: string): string[] | null {
  const lines = raw.split(/\r?\n/);
  const starts = lines.flatMap((line, index) =>
    /\d{1,2}\/\d{1,2}/.test(line) &&
    FLIGHT_NUMBER.test(`${line}\n${lines[index + 1] ?? ''}`) &&
    findRouteFromPlaceNames(line)
      ? [index]
      : [],
  );
  if (starts.length < 2) return null;
  return starts.map((start, i) => lines.slice(start, starts[i + 1] ?? lines.length).join('\n'));
}

/** Aircraft type written in the source ("Máy bay: Airbus A321"); it beats the airline's default fleet. */
function explicitAircraft(text: string): string | undefined {
  const airbus = text.match(/\bAirbus\s*A?(3\d{2})(\s*neo)?\b/i) ?? text.match(/(?:máy bay|tàu bay)\s*:?\s*A(3\d{2})(\s*neo)?\b/i);
  if (airbus) return `Airbus A${airbus[1]}${airbus[2] ? 'neo' : ''}`;
  const boeing = text.match(/\bBoeing\s*B?(7\d7(?:-\d{1,2})?)\b/i);
  if (boeing) return `Boeing ${boeing[1]}`;
  const atr = text.match(/\bATR\s*-?(\d{2})\b/i);
  return atr ? `ATR ${atr[1]}` : undefined;
}

/** Finds origin and destination from place names in order of appearance (used when no "XXX-YYY" code pair is present). */
export function findRouteFromPlaceNames(raw: string): [string, string] | null {
  const explicitRoute = parenthesizedAirportRoutes(raw)[0];
  if (explicitRoute) return explicitRoute.codes;

  const text = ` ${normalizePlaceText(raw)} `;
  const found: Array<{ index: number; code: string }> = [];
  for (const [code, [city]] of Object.entries(AIRPORT_DICTIONARY)) {
    const names = new Set([normalizePlaceText(city.replace(/^TP\.?\s*/i, '')), ...(EXTRA_PLACE_ALIASES[code] || [])]);
    names.forEach((name) => {
      if (!name.trim()) return;
      let from = 0;
      for (;;) {
        const index = text.indexOf(` ${name} `, from);
        if (index < 0) break;
        found.push({ index, code });
        from = index + 1;
      }
    });
  }
  found.sort((a, b) => a.index - b.index);
  const codes: string[] = [];
  let lastIndex = -1;
  for (const item of found) {
    // Tokyo can resolve to both NRT and HND; keep the first dictionary entry for that exact spot.
    if (item.index === lastIndex) continue;
    lastIndex = item.index;
    if (codes[codes.length - 1] !== item.code) codes.push(item.code);
  }
  return codes.length >= 2 ? [codes[0], codes[1]] : null;
}

const INTL_AIRPORT_HINTS: Record<string, [string, string]> = {
  TPE: ['Đài Bắc', 'Sân bay Quốc tế Đào Viên'],
  KHH: ['Cao Hùng', 'Sân bay Quốc tế Cao Hùng'],
  RMQ: ['Đài Trung', 'Sân bay Đài Trung'],
  KUL: ['Kuala Lumpur', 'Sân bay Quốc tế Kuala Lumpur'],
  PEN: ['Penang', 'Sân bay Quốc tế Penang'],
  PNH: ['Phnom Penh', 'Sân bay Quốc tế Phnom Penh'],
  REP: ['Siem Reap', 'Sân bay Quốc tế Siem Reap'],
  VTE: ['Viêng Chăn', 'Sân bay Quốc tế Wattay'],
  RGN: ['Yangon', 'Sân bay Quốc tế Yangon'],
  CNX: ['Chiang Mai', 'Sân bay Quốc tế Chiang Mai'],
  HKT: ['Phuket', 'Sân bay Quốc tế Phuket'],
  DMK: ['Bangkok', 'Sân bay Don Mueang'],
  HKG: ['Hồng Kông', 'Sân bay Quốc tế Hồng Kông'],
  MFM: ['Ma Cao', 'Sân bay Quốc tế Ma Cao'],
  PEK: ['Bắc Kinh', 'Sân bay Quốc tế Thủ đô Bắc Kinh'],
  PKX: ['Bắc Kinh', 'Sân bay Quốc tế Đại Hưng'],
  PVG: ['Thượng Hải', 'Sân bay Quốc tế Phố Đông'],
  CAN: ['Quảng Châu', 'Sân bay Quốc tế Bạch Vân'],
  SZX: ['Thâm Quyến', 'Sân bay Quốc tế Bảo An'],
  KIX: ['Osaka', 'Sân bay Quốc tế Kansai'],
  FUK: ['Fukuoka', 'Sân bay Fukuoka'],
  NGO: ['Nagoya', 'Sân bay Quốc tế Chubu'],
  PUS: ['Busan', 'Sân bay Quốc tế Gimhae'],
  GMP: ['Seoul', 'Sân bay Quốc tế Gimpo'],
  MEL: ['Melbourne', 'Sân bay Melbourne'],
  SYD: ['Sydney', 'Sân bay Sydney Kingsford Smith'],
  PER: ['Perth', 'Sân bay Perth'],
  BNE: ['Brisbane', 'Sân bay Brisbane'],
  CDG: ['Paris', 'Sân bay Charles de Gaulle'],
  FRA: ['Frankfurt', 'Sân bay Frankfurt'],
  LHR: ['London', 'Sân bay Heathrow'],
  DXB: ['Dubai', 'Sân bay Quốc tế Dubai'],
  DOH: ['Doha', 'Sân bay Quốc tế Hamad'],
  LAX: ['Los Angeles', 'Sân bay Quốc tế Los Angeles'],
  SFO: ['San Francisco', 'Sân bay Quốc tế San Francisco'],
  MNL: ['Manila', 'Sân bay Quốc tế Ninoy Aquino'],
  CGK: ['Jakarta', 'Sân bay Quốc tế Soekarno-Hatta'],
  DPS: ['Bali', 'Sân bay Quốc tế Ngurah Rai'],
  DEL: ['New Delhi', 'Sân bay Quốc tế Indira Gandhi'],
  BOM: ['Mumbai', 'Sân bay Quốc tế Chhatrapati Shivaji'],
};

export const KNOWN_AIRPORT_CODES = new Set([
  ...Object.keys(AIRPORT_DICTIONARY),
  ...Object.keys(INTL_AIRPORT_HINTS),
]);

const NON_AIRPORT_TOKENS = new Set([
  'VIP', 'PRO', 'SMS', 'OTP', 'VND', 'USD', 'EUR', 'AUD', 'JPY', 'KRW',
  'VAT', 'TAX', 'GDS', 'PNR', 'ECO', 'BIZ', 'BUS', 'NEW', 'TOP', 'HOT',
  'MAX', 'MIN', 'ALL', 'PDF', 'PNG', 'JPG', 'WEB', 'APP', 'API', 'URL',
  'TEL', 'FAX', 'HCM', 'TPH', 'GIA', 'DAT', 'XEM', 'MOI', 'LOI', 'NHU',
  'THE', 'TRA', 'CUU', 'THU', 'PHI', 'TON', 'CHI', 'NAM', 'BAO', 'YEU',
  'CAU', 'DUY', 'TOT', 'QUA', 'NGAY', 'VE', 'GHE', 'CUA', 'HOA', 'DON',
]);

const NON_NAME_UPPER_WORDS = new Set([
  'AIRLINES', 'AIRWAYS', 'AIR', 'VIETNAM', 'VIETJET', 'BAMBOO', 'VIETRAVEL',
  'PACIFIC', 'JETSTAR', 'ECONOMY', 'BUSINESS', 'SKYBOSS', 'DELUXE', 'ECO',
  'FLEX', 'LITE', 'SMART', 'SAVER', 'CLASSIC', 'PLUS', 'STANDARD', 'PREMIUM',
  'PNR', 'VND', 'USD', 'CCCD', 'CMND', 'SDT', 'DOB', 'HSD', 'VIP', 'PRO',
  'OTP', 'SMS', 'LOUNGE', 'PRIORITY', 'TP', 'HCM', 'VN', 'VJ', 'QH', 'VU', 'BL',
]);

const GDS_MONTH_MAP: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

export function resolveAirportMeta(code: string): [string, string] {
  return (
    AIRPORT_DICTIONARY[code] ||
    INTL_AIRPORT_HINTS[code] || [code, `Sân bay ${code}`]
  );
}

/** "Sân bay Tân Sơn Nhất • Nhà ga T3" — terminal only when the source actually states it. */
export function airportWithTerminal(code: string, terminal?: string): string {
  const [, airport] = resolveAirportMeta(code);
  const clean = terminal?.trim().toUpperCase();
  return clean ? `${airport} • Nhà ga ${clean}` : airport;
}

const TERMINAL_PLACE_ALIASES: Record<string, string[]> = {
  ...EXTRA_PLACE_ALIASES,
  SGN: [...(EXTRA_PLACE_ALIASES.SGN || []), 'TP HO CHI MINH', 'HO CHI MINH', 'TAN SON NHAT'],
  HAN: [...(EXTRA_PLACE_ALIASES.HAN || []), 'HA NOI', 'NOI BAI'],
  DAD: [...(EXTRA_PLACE_ALIASES.DAD || []), 'DA NANG'],
};

const ALL_PLACE_ALIASES: string[] = Array.from(
  new Set(Object.values(TERMINAL_PLACE_ALIASES).flat().filter(Boolean)),
);

/** True when a fragment already names another airport, so a nearby "T3" is not ours. */
function containsAirportMention(fragment: string): boolean {
  if (!fragment.trim()) return false;
  for (const match of fragment.matchAll(/\b[A-Z]{3}\b/g)) {
    if (KNOWN_AIRPORT_CODES.has(match[0])) return true;
  }
  return ALL_PLACE_ALIASES.some((alias) =>
    new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(fragment),
  );
}

/**
 * Finds the terminal that belongs to one airport only. A terminal stated after an
 * airport ("SGN (T3)") is trusted; a terminal stated before it ("T3 SGN") is only
 * trusted when no other airport is named in between, so "TP Hồ Chí Minh (T3) → Hà Nội"
 * never paints T3 onto Nội Bài.
 */
export function findAirportTerminal(raw: string, code: string): string | undefined {
  if (!raw.trim()) return undefined;
  const text = toUnsignedUpperName(raw)
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\b(?:NHA GA|TERMINAL) ([1-4])\b/g, 'T$1');
  const aliases = Array.from(new Set([code.toUpperCase(), ...(TERMINAL_PLACE_ALIASES[code] || [])]));
  const pattern = /\bT([1-4])\b/;
  const globalPattern = /\bT([1-4])\b/g;

  // Pass 1: the terminal follows this airport, which is unambiguous.
  for (const alias of aliases) {
    if (!alias) continue;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const aliasPattern = new RegExp(`\\b${escaped}\\b`, 'g');
    let match: RegExpExecArray | null;
    while ((match = aliasPattern.exec(text)) !== null) {
      const after = text.slice(match.index + alias.length, match.index + alias.length + 34);
      const afterTerminal = after.match(pattern);
      if (afterTerminal && !containsAirportMention(after.slice(0, afterTerminal.index))) return `T${afterTerminal[1]}`;
    }
  }

  // Pass 2: the terminal precedes this airport ("T3 SGN"). Reject the candidate when
  // another airport is already named just before the terminal or between them.
  for (const alias of aliases) {
    if (!alias) continue;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const aliasPattern = new RegExp(`\\b${escaped}\\b`, 'g');
    let match: RegExpExecArray | null;
    while ((match = aliasPattern.exec(text)) !== null) {
      const before = text.slice(Math.max(0, match.index - 18), match.index);
      const terminalMatches = Array.from(before.matchAll(globalPattern));
      if (terminalMatches.length === 0) continue;
      const terminal = terminalMatches[terminalMatches.length - 1];
      const terminalEnd = terminal.index! + terminal[0].length;
      const between = before.slice(terminalEnd);
      const beforeTerminal = before.slice(0, terminal.index);
      if (containsAirportMention(between) || containsAirportMention(beforeTerminal)) continue;
      return `T${terminal[1]}`;
    }
  }
  return undefined;
}

/**
 * Keeps the AI's airport text only when the source supports its terminal.
 * With a text source, a terminal the text never mentions is dropped instead of
 * being copied to the other airport.
 */
export function sanitizeAirportField(
  code: string,
  aiValue: string | undefined,
  sourceText: string,
): string {
  const base = airportWithTerminal(code);
  const terminal = findAirportTerminal(sourceText, code);
  if (terminal) return airportWithTerminal(code, terminal);
  if (!sourceText) return aiValue?.trim() || base;
  return base;
}

/** "Có" / "Đã bao gồm" is not a baggage allowance: use the airline's standard preset. */
export function normalizeBaggageText(
  value: string | undefined,
  airline: AirlineCode,
  kind: 'checked' | 'carry' = 'checked',
  defaultAllowance?: string,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (
    /^(?:có|co|yes|y|true|included|bao gồm|bao gom|đã bao gồm|da bao gom|miễn phí|mien phi|tiêu chuẩn|tieu chuan)$/i.test(
      trimmed,
    )
  ) {
    const cfg = AIRLINES[airline];
    const defaultIdx = airline === 'VNA' ? 1 : 0;
    return defaultAllowance || cfg.fareClasses[defaultIdx]?.[kind] || undefined;
  }
  return trimmed;
}

/** Explicit allowances outrank fare defaults; carry-on must never become checked baggage. */
function explicitBaggage(raw: string): Partial<Pick<FlightSegment, 'baggageChecked' | 'baggageCarry'>> {
  const text = toUnsignedUpperName(raw);
  const allowance = '(?:(?:\\d+\\s*(?:KIEN|PCS?)\\s*[/x]?\\s*)?\\d+\\s*KG|KHONG(?:\\s+BAO\\s+GOM)?)';
  const checked = text.match(new RegExp('(?:HANH LY\\s*)?KY GUI\\s*[:：]?\\s*(' + allowance + ')'));
  const carry = text.match(new RegExp('(?:HANH LY\\s*)?XACH TAY\\s*[:：]?\\s*(' + allowance + ')'));
  const unlabelled = !checked && !carry ? text.match(/HANH LY[^\d]{0,80}(\d+\s*KG)/) : null;
  return {
    ...(checked || unlabelled ? { baggageChecked: (checked?.[1] || unlabelled![1]).replace(/KIEN/g, 'KIỆN').replace(/^KHONG.*$/, '0KG (KHÔNG BAO GỒM)') } : {}),
    ...(carry ? { baggageCarry: carry[1].replace(/KIEN/g, 'KIỆN') } : {}),
  };
}

/** Bound terminal evidence to the occurrence of this flight, never to another leg. */
function sourceForSegment(source: string, flightNo?: string): string {
  const normalizedSource = normalizeFlightDurationGlue(source);
  const wanted = flightNo?.replace(/\s/g, '').toUpperCase();
  const block = wanted
    ? splitLegBlocks(normalizedSource)?.find((text) => text.replace(/\s/g, '').toUpperCase().includes(wanted))
    : undefined;
  if (block) return block;
  const matches = Array.from(normalizedSource.matchAll(/\b(?:VN|VJ|QH|9G|VU|BL)\s*\d{1,4}[A-Z]?\b/gi));
  if (matches.length < 2) return normalizedSource;
  const index = matches.findIndex((m) => m[0].replace(/\s/g, '').toUpperCase() === flightNo?.replace(/\s/g, '').toUpperCase());
  if (index < 0) return ' '; // Text exists, but cannot safely assign its terminal.
  return normalizedSource.slice(matches[index].index, matches[index + 1]?.index ?? normalizedSource.length);
}

function isLikelyGdsText(raw: string, upper: string): boolean {
  return (
    /\b(VN|VJ|QH|VU|BL)\s*\d{1,4}[A-Z]\b/.test(upper) ||
    /\b\d{1,2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/.test(upper) ||
    /\b[A-Z]{6}\s+(?:HK|SS|RR|TK)\d?\b/.test(upper) ||
    /(?:^|\n|\s)\d+\.(?:\d+)?\s*[A-Z]{2,}\/[A-Z]{2,}/.test(raw)
  );
}

function resolveFlightYear(day: number, month: number): number {
  const now = new Date();
  let year = now.getFullYear();
  const candidate = new Date(year, month - 1, day);
  const sevenDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
  if (!Number.isNaN(candidate.getTime()) && candidate < sevenDaysAgo) {
    year += 1;
  }
  return year;
}

function normalizeFlightDateToken(token: string): string {
  const clean = token.replace(/-/g, '/');
  const parts = clean.split('/');
  if (parts.length === 3) {
    return `Ngày ${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
  }
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (!day || !month) return token;
  return `Ngày ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${resolveFlightYear(day, month)}`;
}

/** Date of one leg (a round trip has a different date per leg, so never reuse the first). */
function extractDateFromChunk(chunk: string, isGds: boolean): string | undefined {
  const labeled = chunk.match(
    /(?:ngày\s*bay|ngay\s*bay|ngày\s*khởi\s*hành|ngay\s*khoi\s*hanh|khởi\s*hành\s*ngày|khoi\s*hanh\s*ngay|bay\s*ngày|bay\s*ngay|date|departure)[:\s]*(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\b/i,
  );
  if (labeled) return normalizeFlightDateToken(labeled[1]);

  const full = chunk.match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/);
  if (full) {
    const idx = full.index ?? 0;
    const prefix = chunk.slice(Math.max(0, idx - 28), idx).toLowerCase();
    if (!/(?:ns|sinh|dob|hsd|hết hạn|het han|giữ chỗ|giu cho|hạn|han)[:\s#\-\d]*$/.test(prefix)) {
      return normalizeFlightDateToken(full[1]);
    }
  }

  const gds = chunk.match(/\b(\d{1,2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2,4})?\b/i);
  if (gds && isGds) {
    const day = String(parseInt(gds[1], 10)).padStart(2, '0');
    const month = String(GDS_MONTH_MAP[gds[2].toUpperCase()]).padStart(2, '0');
    const year = gds[3]
      ? gds[3].length === 2
        ? `20${gds[3]}`
        : gds[3]
      : String(resolveFlightYear(parseInt(gds[1], 10), GDS_MONTH_MAP[gds[2].toUpperCase()]));
    return `Ngày ${day}/${month}/${year}`;
  }

  const short = chunk.match(/\b(\d{1,2})[/-](\d{1,2})\b(?![/-]\d)/);
  if (short) {
    const idx = short.index ?? 0;
    const prefix = chunk.slice(Math.max(0, idx - 30), idx).toLowerCase();
    if (!/(?:giữ\s*chỗ|giu\s*cho|hạn|han|time\s*limit|xuất\s*vé|thanh\s*toán)[:\s\d]*$/.test(prefix)) {
      return normalizeFlightDateToken(`${short[1]}/${short[2]}`);
    }
  }
  return undefined;
}

function extractTimesFromChunk(chunk: string): { dep?: string; arr?: string } {
  const pairedColon = chunk.match(
    /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|–|→|->|đến|den)\s*([01]?\d|2[0-3]):([0-5]\d)\b/i,
  );
  if (pairedColon) {
    return {
      dep: `${pairedColon[1].padStart(2, '0')}:${pairedColon[2]}`,
      arr: `${pairedColon[3].padStart(2, '0')}:${pairedColon[4]}`,
    };
  }
  const pairedH = chunk.match(
    /\b([01]?\d|2[0-3])h([0-5]\d)\s*(?:-|–|→|->|đến|den)\s*([01]?\d|2[0-3])h([0-5]\d)\b/i,
  );
  if (pairedH) {
    return {
      dep: `${pairedH[1].padStart(2, '0')}:${pairedH[2]}`,
      arr: `${pairedH[3].padStart(2, '0')}:${pairedH[4]}`,
    };
  }
  const compact = chunk.match(/\b([01]\d|2[0-3])([0-5]\d)\s*[-–]\s*([01]\d|2[0-3])([0-5]\d)\b/);
  if (compact) {
    return { dep: `${compact[1]}:${compact[2]}`, arr: `${compact[3]}:${compact[4]}` };
  }
  const colonTimes = Array.from(chunk.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)).filter((m) => {
    const idx = m.index ?? 0;
    const before = chunk.slice(Math.max(0, idx - 26), idx).toLowerCase();
    return !/(?:giữ\s*chỗ|giu\s*cho|hạn|han|time\s*limit|xuất\s*vé)[:\s]*$/.test(before);
  });
  if (colonTimes.length >= 2) {
    return {
      dep: `${colonTimes[0][1].padStart(2, '0')}:${colonTimes[0][2]}`,
      arr: `${colonTimes[1][1].padStart(2, '0')}:${colonTimes[1][2]}`,
    };
  }
  return {};
}

function parseSegmentDateValue(date?: string): number | undefined {
  const match = date?.match(/Ngày\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match) return undefined;
  return Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
}

function shiftSegmentDateYear(date: string, year: number): string {
  return date.replace(/(\d{1,2}\/\d{1,2}\/)(\d{4})/, `$1${year}`);
}

/** Keep itinerary dates monotonic so a year-less outbound leg cannot land after the return leg. */
function alignSegmentDatesChronologically(segments: FlightSegment[]): void {
  for (let i = 0; i + 1 < segments.length; i += 1) {
    let current = parseSegmentDateValue(segments[i].date);
    const next = parseSegmentDateValue(segments[i + 1].date);
    if (current === undefined || next === undefined) continue;
    let guard = 0;
    while (current > next && guard < 4) {
      const yearMatch = segments[i].date?.match(/\/(\d{4})/);
      if (!yearMatch) break;
      segments[i].date = shiftSegmentDateYear(segments[i].date, Number(yearMatch[1]) - 1);
      const shifted = parseSegmentDateValue(segments[i].date);
      if (shifted === undefined) break;
      current = shifted;
      guard += 1;
    }
  }
}

/** Aircraft, fare and baggage of the airline that operates this particular leg. */
function legDefaults(flightNo: string, fallback: AirlineCode) {
  const carrier = segmentAirline({ flightNo }, fallback);
  const cfg = AIRLINES[carrier];
  const preset = cfg.fareClasses[carrier === 'VNA' ? 1 : 0];
  return {
    aircraft: cfg.fleet[0] || '',
    cabin: preset.cabin,
    baggageChecked: preset.checked,
    baggageCarry: preset.carry,
  };
}

/**
 * Extracts every leg of a round trip / multi-city itinerary. Returns null when
 * the text only contains one route, so the single-leg parser stays in charge.
 */
function extractMultiSegments(
  raw: string,
  upper: string,
  airline: AirlineCode,
): FlightSegment[] | null {
  const isGds = isLikelyGdsText(raw, upper);

  const legFromChunk = (chunk: string): FlightSegment | null => {
    const { segments: _segments, ...parsed } = parseSmartTextOffline(chunk, airline).flightUpdates;
    if (!parsed.originCode || !parsed.destCode) return null;
    return segmentFromFlight({
      originCity: '', destCity: '', originCode: '', destCode: '', depTime: '', arrTime: '',
      date: '', duration: '', flightNo: '', originAirport: '', destAirport: '', aircraft: '',
      cabin: '', baggageChecked: '', baggageCarry: '', ...parsed,
    } as FlightInfo);
  };
  const legsFrom = (chunks: string[]) =>
    chunks.map(legFromChunk).filter((leg): leg is FlightSegment => Boolean(leg));

  const blocks = splitLegBlocks(raw) ?? splitNamedLegBlocks(raw);
  if (blocks) {
    const legs = legsFrom(blocks);
    if (legs.length >= 2) return legs;
  }

  // Vietjet/web itineraries put the route before the flight number:
  // `Tokyo(HND) Hồ Chí Minh(SGN) T.Ba 08/12 VJ821 ...`. Slice at each parenthesized
  // airport pair so the return leg keeps its own route, date and times.
  const parenthesizedRoutes = parenthesizedAirportRoutes(raw);
  if (parenthesizedRoutes.length >= 2) {
    const legs = legsFrom(
      parenthesizedRoutes.map((route, index) =>
        raw.slice(route.start, parenthesizedRoutes[index + 1]?.start ?? raw.length),
      ),
    );
    if (legs.length >= 2) return legs;
  }

  const chunks = Array.from(raw.matchAll(/\b(?:VN|VJ|QH|9G|VU|BL)\s*\d{1,4}[A-Z]?\b/gi));
  if (chunks.length >= 2) {
    const legs = legsFrom(
      chunks.map((match, index) => raw.slice(match.index, chunks[index + 1]?.index ?? raw.length)),
    );
    if (legs.length >= 2) return legs;
  }

  const routeMatches = Array.from(
    upper.matchAll(CODE_PAIR_ROUTE),
  )
    .map((m) => ({
      index: m.index ?? 0,
      codes: [m[1], m[2]] as [string, string],
    }))
    .filter(
      (item) =>
        item.codes[0] !== item.codes[1] &&
        !NON_AIRPORT_TOKENS.has(item.codes[0]) &&
        !NON_AIRPORT_TOKENS.has(item.codes[1]) &&
        KNOWN_AIRPORT_CODES.has(item.codes[0]) &&
        KNOWN_AIRPORT_CODES.has(item.codes[1]),
    );

  if (routeMatches.length < 2) return null;

  const flightMatches = Array.from(
    upper.matchAll(/\b(VN|VJ|QH|9G|VU|BL)\s*(\d{1,4})[A-Z]?\b/g),
  ).map((m) => ({
    index: m.index ?? 0,
    flightNo: `${m[1]}${m[2]}`,
  }));
  const usedFlights = new Set<number>();

  const segments: FlightSegment[] = [];
  for (let i = 0; i < routeMatches.length; i += 1) {
    const route = routeMatches[i];
    const [originCode, destCode] = route.codes;

    // Nearest unused flight number, allowing it to stand before or after the route.
    let flightIndex = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    flightMatches.forEach((flight, idx) => {
      if (usedFlights.has(idx)) return;
      const distance = Math.abs(flight.index - route.index);
      if (distance <= 140 && distance < bestDistance) {
        bestDistance = distance;
        flightIndex = idx;
      }
    });
    if (flightIndex < 0) continue;
    usedFlights.add(flightIndex);
    const flightNo = flightMatches[flightIndex].flightNo;
    const flightPos = flightMatches[flightIndex].index;

    const nextRouteIndex = i + 1 < routeMatches.length ? routeMatches[i + 1].index : raw.length;
    const detailStart = Math.max(0, Math.min(route.index, flightPos) - 8);
    const chunk = raw.slice(detailStart, nextRouteIndex);
    const times = extractTimesFromChunk(chunk);
    const date = extractDateFromChunk(chunk, isGds);
    const [originCity] = resolveAirportMeta(originCode);
    const [destCity] = resolveAirportMeta(destCode);

    segments.push({
      originCity,
      destCity,
      originCode,
      destCode,
      depTime: times.dep || '',
      arrTime: times.arr || '',
      date: date || '',
      duration:
        parseExplicitDuration(chunk) ||
        (times.dep && times.arr ? computeFlightDuration(times.dep, times.arr) || '' : ''),
      flightNo,
      originAirport: airportWithTerminal(originCode, findAirportTerminal(chunk, originCode)),
      destAirport: airportWithTerminal(destCode, findAirportTerminal(chunk, destCode)),
      ...legDefaults(flightNo, airline),
      ...(explicitAircraft(chunk) ? { aircraft: explicitAircraft(chunk) as string } : {}),
      // Nhà ga gắn đúng sân bay của từng điểm đi / đến; chỉ có khi nguồn ghi rõ.
      originDepartureTerminal: findAirportTerminal(chunk, originCode),
      originArrivalTerminal: '',
      destDepartureTerminal: '',
      destArrivalTerminal: findAirportTerminal(chunk, destCode),
    });
  }

  return segments.length >= 2 ? segments : null;
}

function normalizeTextKeepLines(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\S\r\n]+/g, ' ')
    .toUpperCase();
}

/**
 * Returns true if the input contains flight, airline, terminal, or pricing signals
 * (i.e. it is a booking/quote message rather than a plain passenger list).
 */
export function hasFlightOrPricingSignals(text: string): boolean {
  if (!text.trim()) return false;
  if (/\b(?:VJ|VN|QH|9G|VU|BL)\s*\d{1,4}\b/i.test(text)) return true;
  if (/\b\d{1,2}:\d{2}\s*[-–→>]\s*\d{1,2}:\d{2}\b/.test(text)) return true;
  if (/\bT[123]\b/i.test(text)) return true;

  const upper = toUnsignedUpperName(text);
  if (
    /\b(?:VIETNAM\s+AIRLINES|VIETJET|BAMBOO|VIETRAVEL|PACIFIC|SUN\s*PHU\s*QUOC|SUN\s*PHUQUOC)\b/.test(
      upper,
    )
  ) {
    return true;
  }
  if (/\b(?:AIRBUS|BOEING|A320|A321|A330|A350|B787)\b/.test(upper)) {
    return true;
  }
  if (/\bNHA\s+GA\b/.test(upper)) {
    return true;
  }
  if (
    /\b(?:VE\s+NGUOI\s+LON|VE\s+TRE\s+EM|VE\s+TRE\s+SO\s+SINH|THUE\s*\+\s*PHI|TONG\s+GIA\s+VE|TONG\s+TIEN|GIA\s+VE)\b/.test(
      upper,
    )
  ) {
    return true;
  }
  return false;
}

const OTHER_ROLE_GUARD =
  '(?!\\b(?:NGUOI\\s+LON|TRE\\s+EM|TRE\\s+SO\\s+SINH|EM\\s+BE|NL|TE|ADT|CHD|INF)\\b)';

function extractRoleCount(upperLines: string, labelGroup: string): number | undefined {
  const labelFirst = new RegExp(
    `\\b(?:${labelGroup})\\s*(?::\\s*(\\d{1,2})(?!\\s*[.,]\\d{3})|(?:${OTHER_ROLE_GUARD}[^,\\r\\n;|])*?(?:(?<![A-Z])X|[×*])\\s*(\\d{1,2})(?!\\s*[.,]\\d{3}))\\b`,
  );
  const labelMatch = upperLines.match(labelFirst);
  if (labelMatch) {
    const rawNum = labelMatch[1] ?? labelMatch[2];
    if (rawNum !== undefined) return parseInt(rawNum, 10);
  }

  const numberFirst = new RegExp(
    `(?<![\\d/.,:-])(\\d{1,2})\\s*(?:VE\\s+)?(?:${labelGroup})\\b`,
  );
  const numberMatch = upperLines.match(numberFirst);
  if (numberMatch) {
    return parseInt(numberMatch[1], 10);
  }
  return undefined;
}

/**
 * Extracts explicit adult/child/infant counts from Vietnamese booking/quote text.
 * Only keys present in the source text are populated.
 */
export function extractPassengerCountsFromText(text: string): {
  adultCount?: number;
  childCount?: number;
  infantCount?: number;
} {
  if (!text.trim()) return {};
  const upperLines = normalizeTextKeepLines(text);
  const result: { adultCount?: number; childCount?: number; infantCount?: number } = {};

  const adultCount = extractRoleCount(upperLines, 'VE\\s+NGUOI\\s+LON|NGUOI\\s+LON|NL|ADT');
  if (adultCount !== undefined) result.adultCount = adultCount;

  const childCount = extractRoleCount(upperLines, 'VE\\s+TRE\\s+EM|TRE\\s+EM|TE|CHD');
  if (childCount !== undefined) result.childCount = childCount;

  const infantCount = extractRoleCount(
    upperLines,
    'VE\\s+TRE\\s+SO\\s+SINH|VE\\s+EM\\s+BE|TRE\\s+SO\\s+SINH|SO\\s+SINH|EM\\s+BE|INF',
  );
  if (infantCount !== undefined) result.infantCount = infantCount;

  return result;
}

export function parseSmartTextOffline(
  rawInput: string,
  fallbackAirline: AirlineCode,
): SmartParseNormalizedResult {
  const raw = normalizeFlightDurationGlue(rawInput);
  const upper = raw.toUpperCase();
  const isGds = isLikelyGdsText(raw, upper);
  let filledFieldsCount = 0;

  // 1. Airline detection (supports GDS spaced flight designators like "VN 245Y")
  let airline: AirlineCode | undefined = carrierFromFlightNo(upper.match(FLIGHT_NUMBER)?.[0]);
  if (airline) {
    // The first flight in the text names the booking airline.
  } else if (/\bVJ\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('VIETJET')) airline = 'VJ';
  else if (/\b(?:QH|9G)\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('BAMBOO') || upper.includes('SUN PHUQUOC')) airline = 'QH';
  else if (/\bVU\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('VIETRAVEL')) airline = 'VU';
  else if (/\bBL\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('PACIFIC')) airline = 'BL';
  else if (/\bVN\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('VIETNAM AIRLINES')) airline = 'VNA';

  const effectiveAirline = airline || fallbackAirline;
  const cfg = AIRLINES[effectiveAirline];
  const flightUpdates: Partial<FlightInfo> = {};

  const aircraft = explicitAircraft(raw) ?? (airline ? cfg.fleet[0] : undefined);
  if (aircraft) {
    flightUpdates.aircraft = aircraft;
    filledFieldsCount += 1;
  }

  // 2. Flight number (supports "VN 245Y" -> "VN245")
  const flightMatch = upper.match(/\b(VN|VJ|QH|9G|VU|BL)\s*(\d{1,4})[A-Z]?\b/);
  if (flightMatch) {
    flightUpdates.flightNo = `${flightMatch[1]}${flightMatch[2]}`;
    filledFieldsCount += 1;
  }

  // 3. PNR (explicit label or GDS carrier locator like "VN/K8M9P2" or "/K8M9P2")
  const pnrMatch = upper.match(/(?:PNR|MÃ ĐẶT CHỖ|MÃ CHỖ|BOOKING|CODE|RLOC)[:\s#-]+([A-Z0-9]{6})\b/);
  const gdsPnrMatch = !pnrMatch && isGds
    ? upper.match(/(?:^|[\s*])(?:(?:VN|VJ|QH|VU|BL|1A|1S)\s*)?\/([A-Z0-9]{6})\b/)
    : null;
  const resolvedPnr = pnrMatch?.[1] || gdsPnrMatch?.[1];
  if (resolvedPnr) {
    flightUpdates.pnr = resolvedPnr;
    filledFieldsCount += 1;
  }

  // 3a. Hold / payment deadline ("Giữ chỗ đến 18:00 ngày 24/12")
  const timeLimitMatch = raw.match(
    /(?:hạn\s*giữ\s*chỗ|han\s*giu\s*cho|giữ\s*chỗ\s*(?:đến|den|tới|toi|trước|truoc)|hạn\s*xuất\s*vé|han\s*xuat\s*ve|time\s*limit)\s*[:：-]?\s*([^\n\r.;]{4,45})/i,
  );
  if (timeLimitMatch) {
    flightUpdates.timeLimit = timeLimitMatch[1].trim();
    filledFieldsCount += 1;
  }

  // 3b. Booking status — offline parsing used to leave this empty, so a pasted "trạng thái: đã thanh toán"
  // never reached the form.
  const statusMatch = raw.match(
    /(?:trạng thái|trang thai|status|tình trạng|tinh trang)\s*[:：-]?\s*([^\n\r|;]{2,40})/i,
  );
  const statusSource =
    statusMatch?.[1]?.trim() ||
    STATUS_OPTIONS.find((opt) => raw.toLowerCase().includes(opt.toLowerCase()));
  if (statusSource) {
    const normalized = normalizeStatus(statusSource);
    if (normalized) {
      flightUpdates.status = normalized;
      filledFieldsCount += 1;
    }
  }

  // 4. Route (prefer known IATA pairs, reject promo/marketing pairs like VIP-PRO, also support GDS 6-letter HANSGN)
  let routeType: RouteType | undefined;
  const explicitRouteMatches = Array.from(
    upper.matchAll(CODE_PAIR_ROUTE),
  )
    .map((m) => [m[1], m[2]] as [string, string])
    .filter(([a, b]) => a !== b && !NON_AIRPORT_TOKENS.has(a) && !NON_AIRPORT_TOKENS.has(b));

  const preferredExplicitRoute =
    explicitRouteMatches.find(([a, b]) => KNOWN_AIRPORT_CODES.has(a) && KNOWN_AIRPORT_CODES.has(b)) ||
    explicitRouteMatches.find(([a, b]) => KNOWN_AIRPORT_CODES.has(a) || KNOWN_AIRPORT_CODES.has(b)) ||
    explicitRouteMatches[0] ||
    null;

  let gdsSixCharRoute: [string, string] | null = null;
  if (!preferredExplicitRoute) {
    for (const m of upper.matchAll(/\b([A-Z]{3})([A-Z]{3})\b/g)) {
      const a = m[1];
      const b = m[2];
      if (a !== b && a + b !== resolvedPnr && KNOWN_AIRPORT_CODES.has(a) && KNOWN_AIRPORT_CODES.has(b)) {
        gdsSixCharRoute = [a, b];
        break;
      }
    }
  }

  const namedRoute = !preferredExplicitRoute && !gdsSixCharRoute ? findRouteFromPlaceNames(raw) : null;
  const routeCodes: [string, string] | null = preferredExplicitRoute || gdsSixCharRoute || namedRoute;
  if (routeCodes) {
    const [orig, dest] = routeCodes;
    flightUpdates.originCode = orig;
    flightUpdates.destCode = dest;
    const [origCity] = resolveAirportMeta(orig);
    const [destCity] = resolveAirportMeta(dest);
    flightUpdates.originCity = origCity;
    flightUpdates.originAirport = airportWithTerminal(orig, findAirportTerminal(raw, orig));
    flightUpdates.originDepartureTerminal = findAirportTerminal(raw, orig);
    flightUpdates.originArrivalTerminal = '';
    flightUpdates.destCity = destCity;
    flightUpdates.destAirport = airportWithTerminal(dest, findAirportTerminal(raw, dest));
    flightUpdates.destDepartureTerminal = '';
    flightUpdates.destArrivalTerminal = findAirportTerminal(raw, dest);
    filledFieldsCount += 6;

    routeType =
      !DOMESTIC_AIRPORT_CODES.has(orig) || !DOMESTIC_AIRPORT_CODES.has(dest)
        ? 'international'
        : 'domestic';
  }

  const explicitAllowance = explicitBaggage(raw);

  // 5. Times & Duration (prefer explicit paired/labeled flight times over hold-limit timestamps)
  let depTimeFound: string | undefined;
  let arrTimeFound: string | undefined;

  const pairedColonTime = raw.match(
    /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|–|→|->|đến|den)\s*([01]?\d|2[0-3]):([0-5]\d)\b/i,
  );
  const labeledDep = raw.match(/(?:giờ\s*đi|gio\s*di|cất\s*cánh|cat\s*canh|khởi\s*hành|khoi\s*hanh|dep)[:\s]*([01]?\d|2[0-3])[:h]([0-5]\d)\b/i);
  const labeledArr = raw.match(/(?:giờ\s*đến|gio\s*den|hạ\s*cánh|ha\s*canh|arr)[:\s]*([01]?\d|2[0-3])[:h]([0-5]\d)\b/i);
  const pairedHTime = raw.match(
    /\b([01]?\d|2[0-3])h([0-5]\d)\s*(?:-|–|→|->|đến|den)\s*([01]?\d|2[0-3])h([0-5]\d)\b/i,
  );
  const compactDashTime = raw.match(/\b([01]\d|2[0-3])([0-5]\d)\s*[-–]\s*([01]\d|2[0-3])([0-5]\d)\b/);
  const gdsSpaceTime = isGds
    ? raw.match(/(?:HK\d|SS\d|RR\d|\b[A-Z]{6}\b)\s+([01]\d|2[0-3])([0-5]\d)\s+([01]\d|2[0-3])([0-5]\d)\b/i)
    : null;

  if (pairedColonTime) {
    depTimeFound = `${pairedColonTime[1].padStart(2, '0')}:${pairedColonTime[2]}`;
    arrTimeFound = `${pairedColonTime[3].padStart(2, '0')}:${pairedColonTime[4]}`;
  } else if (labeledDep && labeledArr) {
    depTimeFound = `${labeledDep[1].padStart(2, '0')}:${labeledDep[2]}`;
    arrTimeFound = `${labeledArr[1].padStart(2, '0')}:${labeledArr[2]}`;
  } else if (pairedHTime) {
    depTimeFound = `${pairedHTime[1].padStart(2, '0')}:${pairedHTime[2]}`;
    arrTimeFound = `${pairedHTime[3].padStart(2, '0')}:${pairedHTime[4]}`;
  } else if (compactDashTime) {
    depTimeFound = `${compactDashTime[1]}:${compactDashTime[2]}`;
    arrTimeFound = `${compactDashTime[3]}:${compactDashTime[4]}`;
  } else if (gdsSpaceTime) {
    depTimeFound = `${gdsSpaceTime[1]}:${gdsSpaceTime[2]}`;
    arrTimeFound = `${gdsSpaceTime[3]}:${gdsSpaceTime[4]}`;
  } else {
    const colonMatches = Array.from(raw.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)).filter((m) => {
      const idx = m.index ?? 0;
      const before = raw.slice(Math.max(0, idx - 26), idx).toLowerCase();
      return !/(?:giữ\s*chỗ|giu\s*cho|hạn|han|time\s*limit|xuất\s*vé|cập\s*nhật)\s*(?:đến|den|trước|truoc|lúc|luc)?[:\s]*$/.test(
        before,
      );
    });
    if (colonMatches.length >= 2) {
      depTimeFound = `${colonMatches[0][1].padStart(2, '0')}:${colonMatches[0][2]}`;
      arrTimeFound = `${colonMatches[1][1].padStart(2, '0')}:${colonMatches[1][2]}`;
    } else {
      const hMatches = Array.from(raw.matchAll(/\b([01]?\d|2[0-3])h([0-5]\d)\b/gi));
      if (hMatches.length >= 2) {
        depTimeFound = `${hMatches[0][1].padStart(2, '0')}:${hMatches[0][2]}`;
        arrTimeFound = `${hMatches[1][1].padStart(2, '0')}:${hMatches[1][2]}`;
      }
    }
  }

  const explicitDuration = parseExplicitDuration(raw);
  if (depTimeFound && arrTimeFound) {
    flightUpdates.depTime = depTimeFound;
    flightUpdates.arrTime = arrTimeFound;
    filledFieldsCount += 2;
    const dur = explicitDuration || computeFlightDuration(depTimeFound, arrTimeFound);
    if (dur) {
      flightUpdates.duration = dur;
      filledFieldsCount += 1;
    }
  } else if (explicitDuration) {
    flightUpdates.duration = explicitDuration;
    filledFieldsCount += 1;
  }

  // 6. Departure Date (supports GDS 25DEC, ignores hold/deadline & birth dates when flight date exists)
  const resolveShortFlightDate = (dayMonthRaw: string): string => {
    const clean = dayMonthRaw.replace(/-/g, '/');
    const [dStr, mStr] = clean.split('/');
    const day = parseInt(dStr, 10);
    const month = parseInt(mStr, 10);
    const now = new Date();
    let year = now.getFullYear();
    const candidate = new Date(year, month - 1, day);
    const sevenDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    if (!Number.isNaN(candidate.getTime()) && candidate < sevenDaysAgo) {
      year += 1;
    }
    return `Ngày ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
  };

  const gdsDateMatch = upper.match(
    /\b(\d{1,2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2,4})?\b/,
  );
  const explicitFlightDateMatch = raw.match(
    /(?:ngày\s*bay|ngay\s*bay|ngày\s*khởi\s*hành|ngay\s*khoi\s*hanh|khởi\s*hành\s*ngày|bay\s*ngày|date)[:\s]*(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\b/i,
  );
  const labeledDayMatches = Array.from(
    raw.matchAll(/(?:ngày|ngay|bay)(?!\s*sinh)[:\s]*(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\b/gi),
  ).filter((m) => {
    const idx = m.index ?? 0;
    const prefix = raw.slice(Math.max(0, idx - 32), idx).toLowerCase();
    return !/(?:giữ\s*chỗ|giu\s*cho|hạn|han|time\s*limit|xuất\s*vé|thanh\s*toán)\s*(?:đến|den|trước|truoc)?[\s\d:h]*$/.test(
      prefix,
    );
  });

  if (gdsDateMatch && isGds) {
    const day = String(parseInt(gdsDateMatch[1], 10)).padStart(2, '0');
    const month = String(GDS_MONTH_MAP[gdsDateMatch[2]]).padStart(2, '0');
    const rawYear = gdsDateMatch[3];
    if (rawYear) {
      const fullYear = rawYear.length === 2 ? `20${rawYear}` : rawYear;
      flightUpdates.date = `Ngày ${day}/${month}/${fullYear}`;
    } else {
      flightUpdates.date = resolveShortFlightDate(`${day}/${month}`);
    }
    filledFieldsCount += 1;
  } else if (explicitFlightDateMatch) {
    const token = explicitFlightDateMatch[1].replace(/-/g, '/');
    flightUpdates.date = token.split('/').length === 3 ? `Ngày ${token}` : resolveShortFlightDate(token);
    filledFieldsCount += 1;
  } else if (labeledDayMatches.length > 0) {
    const token = labeledDayMatches[0][1].replace(/-/g, '/');
    flightUpdates.date = token.split('/').length === 3 ? `Ngày ${token}` : resolveShortFlightDate(token);
    filledFieldsCount += 1;
  } else {
    // Fallback: look for any DD/MM/YYYY with a recent/future flight year (>= 2024) not preceded by DOB/hold keywords
    const allFullDates = Array.from(raw.matchAll(/\b(\d{1,2}[/-]\d{1,2}[/-](\d{4}))\b/g));
    const flightDateCandidate = allFullDates.find((m) => {
      const year = parseInt(m[2], 10);
      if (year < 2024) return false;
      const idx = m.index ?? 0;
      const prefix = raw.slice(Math.max(0, idx - 26), idx).toLowerCase();
      return !/(?:ns|sinh|dob|hsd|hết hạn|het han|giữ chỗ|giu cho|hạn)[:\s#-\d]*$/.test(prefix);
    });
    if (flightDateCandidate) {
      flightUpdates.date = `Ngày ${flightDateCandidate[1].replace(/-/g, '/')}`;
      filledFieldsCount += 1;
    } else {
      // Last resort: a bare DD/MM (e.g. "bay VJ150 15/02") not part of a hold deadline or DOB
      const shortCandidate = Array.from(
        raw.matchAll(/(?<![\d/:.-])(\d{1,2})[/-](\d{1,2})(?![\d/:.-]|\d)/g),
      ).find((m) => {
        const day = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);
        if (day < 1 || day > 31 || month < 1 || month > 12) return false;
        const idx = m.index ?? 0;
        const prefix = raw.slice(Math.max(0, idx - 32), idx).toLowerCase();
        return !/(?:giữ\s*chỗ|giu\s*cho|hạn|han|time\s*limit)\s*(?:đến|den|trước|truoc)?[\s\d:hngàyngay]*$/.test(
          prefix,
        );
      });
      if (shortCandidate) {
        flightUpdates.date = resolveShortFlightDate(`${shortCandidate[1]}/${shortCandidate[2]}`);
        filledFieldsCount += 1;
      }
    }
  }

  // 6b. Round trip / multi-city: build the full segment list, then mirror leg 1 into the flat fields.
  const multiSegments = extractMultiSegments(raw, upper, effectiveAirline);
  if (multiSegments) {
    alignSegmentDatesChronologically(multiSegments);
    flightUpdates.segments = multiSegments;
    const first = multiSegments[0];
    flightUpdates.flightNo = first.flightNo;
    flightUpdates.originCode = first.originCode;
    flightUpdates.destCode = first.destCode;
    flightUpdates.originCity = first.originCity;
    flightUpdates.destCity = first.destCity;
    flightUpdates.originAirport = first.originAirport;
    flightUpdates.destAirport = first.destAirport;
    flightUpdates.depTime = first.depTime;
    flightUpdates.arrTime = first.arrTime;
    flightUpdates.duration = first.duration;
    if (first.date) flightUpdates.date = first.date;
    filledFieldsCount += multiSegments.length * 3;

    if (
      multiSegments.some(
        (segment) =>
          !DOMESTIC_AIRPORT_CODES.has(segment.originCode) ||
          !DOMESTIC_AIRPORT_CODES.has(segment.destCode),
      )
    ) {
      routeType = 'international';
    } else if (!routeType) {
      routeType = 'domestic';
    }
  } else {
    // Identity-only input must not erase an existing itinerary.
    if (flightUpdates.originCode || flightUpdates.flightNo) flightUpdates.segments = [];
  }

  // 7. Fare class & baggage
  const matchedFareIdx = cfg.fareClasses.findIndex(
    (fc) => upper.includes(fc.label.toUpperCase()) || upper.includes(fc.cabin.toUpperCase()),
  );
  const fareIdx = matchedFareIdx !== -1 ? matchedFareIdx : undefined;
  if (fareIdx !== undefined) {
    const preset = cfg.fareClasses[fareIdx];
    flightUpdates.cabin = preset.cabin;
    flightUpdates.baggageChecked = preset.checked;
    flightUpdates.baggageCarry = preset.carry;
    filledFieldsCount += 3;
  }

  // Generic "đã bao gồm hành lý ký gửi" is not an allowance: use the airline standard.
  if (!flightUpdates.baggageChecked && /h[àa]nh\s*l[ýy]\s*k[ýy]\s*g[ửu]i/i.test(raw)) {
    const defaultIdx = effectiveAirline === 'VNA' ? 1 : 0;
    const preset = cfg.fareClasses[defaultIdx];
    if (preset) {
      flightUpdates.baggageChecked = preset.checked;
      filledFieldsCount += 1;
    }
  }

  // 8. Pricing (handles Vietnamese slang: 4tr250, "4 triệu 250", 1.850k, giảm 250k, giảm 10%)
  Object.assign(flightUpdates, explicitAllowance);
  if (multiSegments) {
    // Each leg has already parsed its own fare and baggage, including defaults.
    Object.assign(flightUpdates, multiSegments[0]);
    flightUpdates.segments = multiSegments;
  } else if (flightUpdates.originCode && flightUpdates.destCode) {
    const preset = cfg.fareClasses[fareIdx ?? (effectiveAirline === 'VNA' ? 1 : 0)];
    flightUpdates.cabin ||= preset.cabin;
    flightUpdates.baggageChecked ||= preset.checked;
    flightUpdates.baggageCarry ||= preset.carry;
    const { segments: _segments, ...fields } = flightUpdates;
    flightUpdates.segments = [segmentFromFlight({ date: '', depTime: '', arrTime: '', duration: '', flightNo: '', aircraft: '', ...fields } as FlightInfo)];
  }
  // A unit glued to more letters is a word, not money: "2 trẻ em" is not 2tr, "2 khách" is not 2k.
  const NO_LETTER = '(?![a-zA-ZÀ-ỹ])';
  const MILLION = `\\d+(?:[.,]\\d+)?\\s*(?:triệu|trieu|tr)${NO_LETTER}(?:\\s*(?:rưỡi|ruoi)|\\s*\\d{1,3}(?!\\d|\\s*(?:người|nguoi|khách|khach|trẻ|tre|em|vé|ve)${NO_LETTER}))?`;
  const THOUSAND_GROUPED = `\\d{1,3}(?:[.,]\\d{3})+\\s*k${NO_LETTER}`;
  // Digits typed without separators ("4948000"); no leading zero and at most 9 digits, so phone and ID numbers stay out.
  const PLAIN_AMOUNT = '(?<!\\d)[1-9]\\d{5,8}(?!\\d)';
  const MONEY_UNIT_PATTERN = `(?:${MILLION}|${THOUSAND_GROUPED}|\\d+\\s*k${NO_LETTER}|\\d{1,3}(?:[.,]\\d{3}){1,3}|${PLAIN_AMOUNT})`;
  const pricingUpdates: SmartParseNormalizedResult['pricingUpdates'] = {};
  const discountPctMatch = raw.match(/(?:giảm|giam|ưu đãi|uu dai)\s*(\d{1,2}(?:\.\d+)?)\s*%/i);
  const discountAmtMatch = raw.match(
    new RegExp(`(?:giảm|giam|ưu đãi|uu dai|km)[:\\s]*(${MONEY_UNIT_PATTERN})`, 'i'),
  );
  if (discountPctMatch) {
    pricingUpdates.discountType = 'percent';
    pricingUpdates.discountVal = sanitizePercentInput(discountPctMatch[1]);
    filledFieldsCount += 1;
  } else if (discountAmtMatch) {
    const discVal = parseVietnameseMoneyToken(discountAmtMatch[1]);
    if (discVal > 0) {
      pricingUpdates.discountType = 'amount';
      pricingUpdates.discountVal = formatCurrency(discVal);
      filledFieldsCount += 1;
    }
  }

  // "Mã vé 123456" and "số vé …" are references, not prices.
  const basePriceExplicit = Array.from(raw.matchAll(
    new RegExp(
      `(?:giá(?:\\s*vé)?|gia(?:\\s*ve)?|tổng(?:\\s*tiền)?|tong(?:\\s*tien)?|tiền(?:\\s*vé)?|tien(?:\\s*ve)?|vnd|vnđ|vé(?:\\s*máy\\s*bay)?)[:\\s]*(${MONEY_UNIT_PATTERN})`,
      'gi',
    ),
  )).find((match) => !(/^v[ée]/i.test(match[0]) && /(?:mã|ma|số|so)\s*$/i.test(raw.slice(0, match.index))));
  // Without a price label, plain digits count only when a currency or per-person suffix follows.
  const genericPriceRegex = new RegExp(
    `(?:^|[\\s,|])(${MILLION}|${THOUSAND_GROUPED}|\\b\\d{3,4}\\s*k${NO_LETTER}|\\d{1,3}(?:[.,]\\d{3}){2,3}|${PLAIN_AMOUNT}(?=\\s*(?:(?:đ|vnđ|vnd)${NO_LETTER}|\\/\\s*(?:người|nguoi|khách|khach|vé|ve|pax))))(?:\\s*(?:VNĐ|VND|Đ))?`,
    'gi',
  );
  let priceToken = basePriceExplicit?.[1];
  let priceTokenIndex = basePriceExplicit
    ? (basePriceExplicit.index ?? 0) + basePriceExplicit[0].indexOf(basePriceExplicit[1])
    : -1;
  if (!priceToken) {
    for (const m of raw.matchAll(genericPriceRegex)) {
      const matchIdx = m.index ?? 0;
      const beforeToken = raw.slice(Math.max(0, matchIdx - 20), matchIdx).toLowerCase();
      if (/(?:giảm|giam|ưu đãi|uu dai|km|phí|phi)[:\s]*$/.test(beforeToken)) {
        continue;
      }
      if (parseVietnameseMoneyToken(m[1]) >= 100_000) {
        priceToken = m[1];
        priceTokenIndex = matchIdx + m[0].indexOf(m[1]);
        break;
      }
    }
  }

  const paxCounts = extractPassengerCountsFromText(raw);
  const groupWeight = (paxCounts.adultCount ?? 0) + (paxCounts.childCount ?? 0) * 0.7;

  let priceIsTotal = false;
  if (priceToken) {
    const val = parseVietnameseMoneyToken(priceToken);
    if (val >= 100_000) {
      const priceLabel =
        priceTokenIndex >= 0 ? raw.slice(Math.max(0, priceTokenIndex - 24), priceTokenIndex).toLowerCase() : '';
      priceIsTotal = /(?:tổng|tong)/.test(priceLabel);
      // "Tổng giá vé: 11.620.000" is the whole group's fare, not one adult's price.
      if (priceIsTotal && groupWeight > 0) {
        pricingUpdates.totalFare = formatCurrency(val);
        pricingUpdates.basePrice = formatCurrency(
          splitGroupFare(val, paxCounts.adultCount ?? 0, paxCounts.childCount ?? 0)?.adultUnitPrice ?? Math.round(val / groupWeight),
        );
      } else {
        pricingUpdates.basePrice = formatCurrency(val);
      }
      filledFieldsCount += 1;
    }
  }

  // "Thuế + phí" listed next to a total is already part of that total, not an extra agency fee.
  const feeMatch = Array.from(
    raw.matchAll(new RegExp(`(?:phí(?:\\s*dv|\\s*dịch vụ|\\s*xuất vé)?|phi)[:\\s]*(${MONEY_UNIT_PATTERN})`, 'gi')),
  ).find((match) => !(priceIsTotal && /(?:thuế|thue)\s*(?:\+|,|&|và|va)?\s*$/i.test(raw.slice(0, match.index))));
  if (feeMatch) {
    const feeVal = parseVietnameseMoneyToken(feeMatch[1]);
    if (feeVal > 0) {
      pricingUpdates.serviceFee = formatCurrency(feeVal);
      filledFieldsCount += 1;
    }
  }

  if (paxCounts.adultCount !== undefined) {
    pricingUpdates.adultCount = paxCounts.adultCount;
    filledFieldsCount += 1;
  }
  if (paxCounts.childCount !== undefined) {
    pricingUpdates.childCount = paxCounts.childCount;
    filledFieldsCount += 1;
  }
  if (paxCounts.infantCount !== undefined) {
    pricingUpdates.infantCount = paxCounts.infantCount;
    filledFieldsCount += 1;
  }

  // 9. Passenger count & details
  const paxCountMatch = raw.match(
    /(?:đặt|dat|mua|sl|số lượng)?\s*(?<![\d/.,:-])(\d{1,2})\s*(?:vé|ve|khách|khach|người|nguoi|pax)(?=$|[\s,.;:!?()/-])/i,
  );
  let requestedPassengerCount = paxCountMatch ? Math.min(9, Math.max(1, parseInt(paxCountMatch[1], 10))) : 0;

  const passengers: SmartParsedPassenger[] = [];

  // Vietnamese CCCD QR payload: "<12 digits>|<old CMND>|<FULL NAME>|<DDMMYYYY>|<Nam/Nữ>|..."
  const cccdQrMatch = raw.match(
    /\b(\d{12})\|[^|\n]*\|([^|\n]+)\|(\d{2})(\d{2})(\d{4})\|(Nam|Nữ|Nu)\|/i,
  );

  const cccdMatches = Array.from(raw.matchAll(/(?:cccd|cmnd|căn cước|id)[:\s#-]*(\d{9,12})\b/gi)).map((m) => m[1]);
  const passportMatches = Array.from(
    raw.matchAll(/(?:hộ chiếu|ho chieu|passport|hc)[:\s#-]*([A-Z]\d{6,8})\b/gi),
  ).map((m) => m[1].toUpperCase());
  const phoneMatches = Array.from(
    raw.matchAll(
      /(?:(?:sđt|sdt|đt|dt|phone|zalo|liên hệ)[:\s#-]*)?((?:\+84[\s.-]?|0)[35789](?:[\s.-]?\d){8})(?=$|[\s,.;:!?()/\n])/gi,
    ),
  ).map((m) => m[1]);
  const dobMatches = Array.from(raw.matchAll(/(?:ns|sinh|ngày sinh|dob)[:\s#-]*(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/gi)).map(
    (m) => m[1].replace(/-/g, '/'),
  );
  const ticketMatches = Array.from(raw.matchAll(/\b(\d{13})\b/g)).map((m) => m[1]);
  const passportExpiryMatch = raw.match(
    /(?:hết hạn|het han|hsd|exp(?:ire|iry)?)[:\s#-]*(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/i,
  );

  // 9a. GDS slash-format passenger lines ("1.1NGUYEN/VAN AN MR", "2.TRAN/THI BICH MS")
  const gdsPassengerMatches = Array.from(
    raw.matchAll(
      /(?:^|\n|\s)(?:\d+\.(?:\d+)?\s*)?([A-Z]{2,}(?:\s+[A-Z]{2,})*\/[A-Z]{2,}(?:\s+[A-Z]{2,})*(?:\s+(?:MR|MRS|MS|MISS|MSTR))?)(?=$|[\s\n,;])/g,
    ),
  );

  if (cccdQrMatch) {
    const cleanName = stripNameFillers(toUnsignedUpperName(cccdQrMatch[2]));
    const qrGender =
      cccdQrMatch[6].toLowerCase().startsWith('nữ') || cccdQrMatch[6].toLowerCase() === 'nu'
        ? 'Nữ'
        : 'Nam';
    passengers.push({
      name: cleanName,
      gender: qrGender,
      idNumber: cccdQrMatch[1],
      dob: `${cccdQrMatch[3]}/${cccdQrMatch[4]}/${cccdQrMatch[5]}`,
      phone: phoneMatches[0],
      ticketNumber: ticketMatches[0],
    });
    filledFieldsCount += 3;
  } else if (gdsPassengerMatches.length > 0 && isGds) {
    gdsPassengerMatches.forEach((m, idx) => {
      const token = m[1].trim().toUpperCase();
      const [surnamePart, givenRaw] = token.split('/');
      const titleMatch = givenRaw.match(/\b(MR|MRS|MS|MISS|MSTR)\b$/);
      const givenClean = givenRaw.replace(/\b(MR|MRS|MS|MISS|MSTR)\b$/, '').trim();
      const fullName = `${surnamePart.trim()} ${givenClean}`.replace(/\s+/g, ' ').trim();
      if (fullName.split(' ').length >= 2) {
        passengers.push({
          name: fullName,
          gender: inferGenderFromNameOrText(fullName, titleMatch?.[1]),
          idNumber: cccdMatches[idx],
          passportNumber: passportMatches[idx],
          passportExpiry: idx === 0 ? passportExpiryMatch?.[1]?.replace(/-/g, '/') : undefined,
          dob: dobMatches[idx],
          phone: phoneMatches[idx],
          ticketNumber: ticketMatches[idx],
        });
        filledFieldsCount += 1;
      }
    });
  }

  if (passengers.length === 0) {
    const BOOKING_VERB_PREFIX =
      /^(?:đặt|dat|mua|cần|can|hỏi|hoi|lấy|lay|bay|đi|di|báo|bao|xem|check|giữ|giu|huỷ|huy|đổi|doi|\d)\b/i;

    const nameAfterKeyword = raw.match(
      /(?:^|[\s,;|(\[])(?:hành khách|hanh khach|khách hàng|khach hang|khách|khach|họ tên|ho ten|tên|ten|mr\.?|mrs\.?|ms\.?)(?:[:\s]+|(?<=\.)(?=[A-ZÀ-Ỹ]))([A-ZÀ-Ỹ][a-zà-ỹA-ZÀ-Ỹ]+(?:[\s,;&+]+[A-ZÀ-Ỹa-zà-ỹ]+){1,9})/i,
    );

    let nameList: string[] = [];
    let extractedName = '';
    let genderHint = '';

    if (nameAfterKeyword && !BOOKING_VERB_PREFIX.test(nameAfterKeyword[1].trim())) {
      // A trailing 3-letter token followed by "-XXX" is the origin airport of the route, not part of the name
      const afterName = raw.slice((nameAfterKeyword.index ?? 0) + nameAfterKeyword[0].length);
      const nameCapture = /^\s*[-–→>]+\s*[A-Za-z]{3}\b/.test(afterName)
        ? nameAfterKeyword[1].replace(/\s+[A-Za-z]{3}$/, '')
        : nameAfterKeyword[1];
      // Stop before numbers or Vietnamese field keywords like CCCD, SĐT, ngày sinh, giá, PNR
      const rawSegment = nameCapture.split(
        /(?:^|\s)(?:cccd|cmnd|sdt|sđt|điện thoại|dien thoai|zalo|hc|passport|hộ chiếu|ho chieu|ns|ngày sinh|ngay sinh|sinh|dob|giá|gia|giảm|giam|ưu đãi|uu dai|phí|phi|pnr|mã đặt chỗ|ma dat cho|booking|đi|di|bay|từ|tu|về|ve|vé|ngày|ngay|đến|den|đặt|dat|\d)(?=$|[\s:/.-])/i,
      )[0];
      // "A và B", "A, B", "A & B" → several passengers
      nameList = rawSegment
        .split(/\s+(?:và|va|and)\s+|\s*[,;&+]\s*/i)
        .map((part) => stripNameFillers(toUnsignedUpperName(part)))
        .filter((part) => part.split(' ').length >= 2 && part.split(' ').length <= 5);
      extractedName = nameList[0] || '';
      genderHint = nameAfterKeyword[0];
    }

    // Zalo messages usually write the name in normal case after an honorific: "Chị Hồ Thị Hoè ơi,
    // vé VJ622...". No `i` flag on purpose so \p{Lu} preserves case distinction ("Hoè ơi" -> "HOE").
    if (!extractedName) {
      const HONORIFIC =
        '(?:Anh|ANH|anh|Chị|CHỊ|chị|Chi|chi|Ông|ÔNG|ông|Ong|ong|Bà|BÀ|bà|Em|EM|em|Cô|CÔ|cô|Co|co|Bác|BÁC|bác|Bac|bac|Quý khách|QUÝ KHÁCH|quý khách|Quy khach|quy khach)';
      const NAME_WORDS = '(\\p{Lu}\\p{Ll}*(?:\\s+\\p{Lu}\\p{Ll}*){1,4})';
      const proseNameMatch =
        raw.match(
          new RegExp(
            `(?:^|[\\s,;.])${HONORIFIC}\\s+${NAME_WORDS}(?=\\s+(?:ơi|oi|à|nhé|nhe|ạ|a)(?=$|[\\s,.;:!?])|$|[\\s,.;:!?])`,
            'u',
          ),
        ) || raw.match(new RegExp(`(?:^|[\\s,;.])${HONORIFIC}\\s+${NAME_WORDS}`, 'u'));
      if (proseNameMatch) {
        const cleanedProse = stripNameFillers(toUnsignedUpperName(proseNameMatch[1]));
        if (cleanedProse.split(' ').length >= 2) {
          extractedName = cleanedProse;
          genderHint = proseNameMatch[0];
        }
      }
    }

    // Fallback uppercase name scan (truncate before airlines, fare classes, airports, and doc keywords)
    if (!extractedName) {
      for (const m of raw.matchAll(/\b([A-Z]{2,}(?:\s+[A-Z]{2,}){1,5})\b/g)) {
        const tokens = m[1].split(/\s+/);
        const stopIdx = tokens.findIndex(
          (tok) => NON_NAME_UPPER_WORDS.has(tok) || KNOWN_AIRPORT_CODES.has(tok),
        );
        const usableTokens = stopIdx === -1 ? tokens : tokens.slice(0, stopIdx);
        if (usableTokens.length >= 2 && usableTokens.length <= 5) {
          extractedName = usableTokens.join(' ');
          break;
        }
      }
    }

    // Last resort: the message opens with the name itself ("Hồ Văn Nam bay VJ150...").
    if (!extractedName) {
      const leadingNameMatch = raw.match(/^\s*(\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){1,4})(?=\s|,|$)/u);
      if (leadingNameMatch) {
        const candidate = stripNameFillers(toUnsignedUpperName(leadingNameMatch[1]));
        if (!/\b(VE|VND|PNR|MAY|BAY|HANG|KHACH|VETJET|VIETJET|VIETNAM|AIRLINES|AIRWAYS|BAMBOO|PACIFIC)\b/.test(candidate)) {
          extractedName = candidate;
        }
      }
    }

    // Fallback DOB: any full date that is clearly a birth year (1930-2022) and differs from flight date
    let fallbackDob = dobMatches[0];
    if (!fallbackDob) {
      const allDates = raw.match(/\b\d{1,2}[/-]\d{1,2}[/-](19\d{2}|20[01]\d|202[0-2])\b/g);
      if (allDates && allDates.length > 0) {
        fallbackDob = allDates[0].replace(/-/g, '/');
      }
    }

    if (
      extractedName ||
      cccdMatches.length > 0 ||
      passportMatches.length > 0 ||
      phoneMatches.length > 0 ||
      fallbackDob ||
      ticketMatches.length > 0
    ) {
      passengers.push({
        name: extractedName || undefined,
        gender: inferGenderFromNameOrText(extractedName, genderHint),
        idNumber: cccdMatches[0],
        passportNumber: passportMatches[0],
        passportExpiry: passportExpiryMatch?.[1]?.replace(/-/g, '/'),
        dob: fallbackDob,
        phone: phoneMatches[0],
        ticketNumber: ticketMatches[0],
      });
      filledFieldsCount += 1;

      // Extra names listed in the same message ("A và B") or per-passenger lines with their own ID/phone
      const extraSegmentNames: string[] = [...nameList.slice(1)];
      if (extraSegmentNames.length === 0) {
        const extraPaxRegex =
          /(?:(?:^|\s)(?:và|va|&)\s+|(?:^|\n)\s*(?:\d+[.)]\s*|(?:hành\s*)?khách\s*\d+\s*[:.-]\s*))([A-ZÀ-Ỹ][A-Za-zÀ-Ỹà-ỹ]{1,15}(?:\s+[A-ZÀ-Ỹ][A-Za-zÀ-Ỹà-ỹ]{1,15}){1,4}?)(?=\s+(?:cccd|cmnd|sdt|sđt|đt|phone|hc|passport|hộ chiếu|ho chieu|ns|sinh|dob|vé|\d{6,})|$|[,\n;])/gi;
        for (const extraMatch of raw.matchAll(extraPaxRegex)) {
          const rawTokens = stripNameFillers(toUnsignedUpperName(extraMatch[1])).split(' ');
          const stopIdx = rawTokens.findIndex(
            (tok) => NON_NAME_UPPER_WORDS.has(tok) || KNOWN_AIRPORT_CODES.has(tok),
          );
          const candTokens = stopIdx === -1 ? rawTokens : rawTokens.slice(0, stopIdx);
          const cand = candTokens.join(' ');
          if (
            candTokens.length >= 2 &&
            candTokens.length <= 5 &&
            cand !== extractedName &&
            !extraSegmentNames.includes(cand)
          ) {
            extraSegmentNames.push(cand);
          }
        }
      }

      extraSegmentNames.forEach((extraName, offset) => {
        const idx = offset + 1;
        passengers.push({
          name: extraName,
          gender: inferGenderFromNameOrText(extraName),
          idNumber: cccdMatches[idx],
          passportNumber: passportMatches[idx],
          dob: dobMatches[idx],
          phone: phoneMatches[idx],
          ticketNumber: ticketMatches[idx],
        });
        filledFieldsCount += 1;
      });
    }
  }

  if (passengers.some((p) => p.passportNumber) && !routeType) {
    routeType = 'international';
  }

  if (requestedPassengerCount === 0 && passengers.length > 0) {
    requestedPassengerCount = passengers.length;
  }

  return {
    source: 'regex',
    documentKind:
      (cccdQrMatch || cccdMatches.length > 0) && !flightUpdates.flightNo
        ? 'cccd'
        : passportMatches.length > 0 && !flightUpdates.flightNo
          ? 'passport'
          : isGds
            ? 'gds'
            : 'chat',
    airline,
    routeType,
    fareIdx,
    flightUpdates,
    passengers,
    requestedPassengerCount,
    pricingUpdates,
    filledFieldsCount,
  };
}

export interface GeminiRawResponse {
  documentKind?: string;
  airline?: string;
  routeType?: string;
  pnr?: string;
  status?: string;
  timeLimit?: string;
  requestedPassengerCount?: number;
  flight?: {
    originCity?: string;
    destCity?: string;
    originCode?: string;
    destCode?: string;
    depTime?: string;
    arrTime?: string;
    date?: string;
    duration?: string;
    flightNo?: string;
    originAirport?: string;
    destAirport?: string;
    aircraft?: string;
    cabin?: string;
    fareLabel?: string;
    baggageChecked?: string;
    baggageCarry?: string;
  };
  segments?: Array<{
    cabin?: string;
    fareLabel?: string;
    baggageChecked?: string;
    baggageCarry?: string;
    originCity?: string;
    destCity?: string;
    originCode?: string;
    destCode?: string;
    depTime?: string;
    arrTime?: string;
    date?: string;
    duration?: string;
    flightNo?: string;
    originAirport?: string;
    destAirport?: string;
    aircraft?: string;
    originDepartureTerminal?: string;
    originArrivalTerminal?: string;
    destDepartureTerminal?: string;
    destArrivalTerminal?: string;
  }>;
  passengers?: Array<{
    name?: string;
    gender?: string;
    idNumber?: string;
    passportNumber?: string;
    passportExpiry?: string;
    dob?: string;
    phone?: string;
    ticketNumber?: string;
  }>;
  pricing?: {
    /** Đơn giá trọn gói của 1 người lớn. */
    adultUnitPrice?: number;
    /** Tổng giá vé của cả đoàn (adult + child + infant), không phải đơn giá. */
    totalFare?: number;
    basePrice?: number;
    serviceFee?: number;
    promoCode?: string;
    discountType?: string;
    discountVal?: number;
    adultCount?: number;
    childCount?: number;
    infantCount?: number;
  };
}

function isoDateToSlash(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return isoMatch ? `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}` : trimmed;
}

function normalizeGeminiPayload(
  raw: GeminiRawResponse,
  fallbackAirline: AirlineCode,
  sourceText = '',
): SmartParseNormalizedResult {
  let filledFieldsCount = 0;
  const airline =
    carrierFromFlightNo(raw.segments?.[0]?.flightNo || raw.flight?.flightNo) ?? normalizeAirlineCode(raw.airline);
  const effectiveAirline = airline || fallbackAirline;
  const cfg = AIRLINES[effectiveAirline];

  const rawSegments = Array.isArray(raw.segments) ? raw.segments : [];
  const f = { ...raw.flight, ...rawSegments[0] };
  const geminiSegments: FlightSegment[] = rawSegments
    .filter(
      (segment): segment is typeof rawSegments[number] =>
        Boolean(segment.originCode?.trim() && segment.destCode?.trim()),
    )
    .map((segment) => {
      const originCode = segment.originCode!.trim().toUpperCase();
      const destCode = segment.destCode!.trim().toUpperCase();
      const depTime = segment.depTime?.trim() || '';
      const arrTime = segment.arrTime?.trim() || '';
      const legSource = sourceForSegment(sourceText, segment.flightNo);
      const legAirline = segmentAirline({ flightNo: segment.flightNo || '' }, effectiveAirline);
      const legCfg = AIRLINES[legAirline];
      // Image-only input has no text to check against, so the model's terminal field is the evidence.
      const airportFor = (code: string, aiAirport?: string, aiTerminal?: string) => {
        const terminal = aiTerminal?.trim().toUpperCase().match(/^(?:T|NHÀ GA\s*T?|TERMINAL\s*)?([1-4])$/)?.[1];
        return !sourceText && terminal
          ? airportWithTerminal(code, `T${terminal}`)
          : sanitizeAirportField(code, aiAirport, legSource);
      };
      const fareHint = `${segment.fareLabel || f.fareLabel || ''} ${segment.cabin || f.cabin || ''}`.toUpperCase();
      const preset = legCfg.fareClasses.find((p) => fareHint.includes(p.label.toUpperCase()) || fareHint.includes(p.cabin.toUpperCase())) || legCfg.fareClasses[legAirline === 'VNA' ? 1 : 0];
      const normalizedDate = segment.date?.trim()
        ? isoDateToSlash(segment.date) || segment.date.trim()
        : '';
      return {
        originCity: segment.originCity?.trim() || resolveAirportMeta(originCode)[0],
        destCity: segment.destCity?.trim() || resolveAirportMeta(destCode)[0],
        originCode,
        destCode,
        depTime,
        arrTime,
        date: normalizedDate
          ? /^\d{1,2}[/-]\d{1,2}/.test(normalizedDate)
            ? `Ngày ${normalizedDate}`
            : normalizedDate
          : '',
        duration: segment.duration?.trim() || computeFlightDuration(depTime, arrTime) || '',
        flightNo: segment.flightNo?.trim().toUpperCase().replace(/\s+/g, '') || '',
        originAirport: airportFor(originCode, segment.originAirport, segment.originDepartureTerminal),
        destAirport: airportFor(destCode, segment.destAirport, segment.destArrivalTerminal),
        aircraft: segment.aircraft?.trim() || legCfg.fleet[0] || '',
        cabin: segment.cabin?.trim() || preset.cabin,
        baggageChecked: normalizeBaggageText(segment.baggageChecked || raw.flight?.baggageChecked, legAirline, 'checked', preset.checked) || preset.checked,
        baggageCarry: normalizeBaggageText(segment.baggageCarry || raw.flight?.baggageCarry, legAirline, 'carry', preset.carry) || preset.carry,
        ...explicitBaggage(legSource),
      } satisfies FlightSegment;
    });
  const hasAnyFlightSignal = Boolean(
    raw.pnr?.trim() ||
      f.originCode?.trim() ||
      f.destCode?.trim() ||
      f.flightNo?.trim() ||
      f.depTime?.trim() ||
      f.date?.trim(),
  );

  const flightUpdates: Partial<FlightInfo> = {};
  if (airline && hasAnyFlightSignal) {
    flightUpdates.aircraft = cfg.fleet[0];
    filledFieldsCount += 1;
  }

  if (raw.pnr && raw.pnr.trim()) {
    flightUpdates.pnr = raw.pnr.trim().toUpperCase();
    filledFieldsCount += 1;
  }
  const normalizedStatus = normalizeStatus(raw.status);
  if (normalizedStatus) {
    flightUpdates.status = normalizedStatus;
    filledFieldsCount += 1;
  }
  if (raw.timeLimit && raw.timeLimit.trim()) {
    flightUpdates.timeLimit = raw.timeLimit.trim();
    filledFieldsCount += 1;
  }

  const origCode = f.originCode?.trim().toUpperCase();
  const destCode = f.destCode?.trim().toUpperCase();

  if (origCode) {
    flightUpdates.originCode = origCode;
    filledFieldsCount += 1;
  }
  if (destCode) {
    flightUpdates.destCode = destCode;
    filledFieldsCount += 1;
  }
  if (f.originCity?.trim()) {
    flightUpdates.originCity = f.originCity.trim();
    filledFieldsCount += 1;
  } else if (origCode) {
    flightUpdates.originCity = resolveAirportMeta(origCode)[0];
    filledFieldsCount += 1;
  }
  if (f.destCity?.trim()) {
    flightUpdates.destCity = f.destCity.trim();
    filledFieldsCount += 1;
  } else if (destCode) {
    flightUpdates.destCity = resolveAirportMeta(destCode)[0];
    filledFieldsCount += 1;
  }

  if (f.originAirport?.trim() || origCode) {
    flightUpdates.originAirport = sanitizeAirportField(origCode || '', f.originAirport, sourceText);
    filledFieldsCount += 1;
  }
  if (f.destAirport?.trim() || destCode) {
    flightUpdates.destAirport = sanitizeAirportField(destCode || '', f.destAirport, sourceText);
    filledFieldsCount += 1;
  }

  if (f.depTime?.trim()) {
    flightUpdates.depTime = f.depTime.trim();
    filledFieldsCount += 1;
  }
  if (f.arrTime?.trim()) {
    flightUpdates.arrTime = f.arrTime.trim();
    filledFieldsCount += 1;
  }
  if (f.date?.trim()) {
    const normalized = isoDateToSlash(f.date) || f.date.trim();
    flightUpdates.date = /^\d{1,2}[/-]\d{1,2}/.test(normalized) ? `Ngày ${normalized}` : normalized;
    filledFieldsCount += 1;
  }
  if (f.duration?.trim()) {
    flightUpdates.duration = f.duration.trim();
    filledFieldsCount += 1;
  } else {
    const dur = computeFlightDuration(f.depTime?.trim(), f.arrTime?.trim());
    if (dur) {
      flightUpdates.duration = dur;
      filledFieldsCount += 1;
    }
  }
  if (f.flightNo?.trim()) {
    flightUpdates.flightNo = f.flightNo.trim().toUpperCase().replace(/\s+/g, '');
    filledFieldsCount += 1;
  }
  if (f.aircraft?.trim()) {
    flightUpdates.aircraft = f.aircraft.trim();
    filledFieldsCount += 1;
  }

  // Fare preset matching
  let fareIdx: number | undefined;
  const fareHint = `${f.fareLabel || ''} ${f.cabin || ''}`.trim().toUpperCase();
  if (fareHint) {
    const idx = cfg.fareClasses.findIndex(
      (fc) => fareHint.includes(fc.label.toUpperCase()) || fareHint.includes(fc.cabin.toUpperCase()),
    );
    if (idx !== -1) {
      fareIdx = idx;
      flightUpdates.cabin = cfg.fareClasses[idx].cabin;
      flightUpdates.baggageChecked =
        normalizeBaggageText(f.baggageChecked, effectiveAirline, 'checked', cfg.fareClasses[idx].checked) || cfg.fareClasses[idx].checked;
      flightUpdates.baggageCarry =
        normalizeBaggageText(f.baggageCarry, effectiveAirline, 'carry') || cfg.fareClasses[idx].carry;
      filledFieldsCount += 3;
    }
  }
  if (f.cabin?.trim() && !flightUpdates.cabin) {
    flightUpdates.cabin = f.cabin.trim();
    filledFieldsCount += 1;
  }
  if (f.baggageChecked?.trim() && !flightUpdates.baggageChecked) {
    flightUpdates.baggageChecked = normalizeBaggageText(f.baggageChecked, effectiveAirline);
    filledFieldsCount += 1;
  }
  if (f.baggageCarry?.trim() && !flightUpdates.baggageCarry) {
    flightUpdates.baggageCarry = normalizeBaggageText(f.baggageCarry, effectiveAirline, 'carry');
    filledFieldsCount += 1;
  }

  // Round trip / multi-city: AI returns every leg in `segments`; mirror leg 1 into the flat fields.
  if (geminiSegments.length >= 1) {
    flightUpdates.segments = geminiSegments;
    const first = geminiSegments[0];
    Object.assign(flightUpdates, first);
    flightUpdates.flightNo = first.flightNo || flightUpdates.flightNo;
    flightUpdates.originCode = first.originCode;
    flightUpdates.destCode = first.destCode;
    flightUpdates.originCity = first.originCity;
    flightUpdates.destCity = first.destCity;
    flightUpdates.originAirport = first.originAirport;
    flightUpdates.destAirport = first.destAirport;
    flightUpdates.depTime = first.depTime;
    flightUpdates.arrTime = first.arrTime;
    flightUpdates.duration = first.duration;
    if (first.date) flightUpdates.date = first.date;
    filledFieldsCount += geminiSegments.length * 3;
  } else {
    // Clear legs from a previous round trip when the new source is a single route.
    if (hasAnyFlightSignal) {
      const preset = cfg.fareClasses[fareIdx ?? (effectiveAirline === 'VNA' ? 1 : 0)];
      flightUpdates.cabin ||= preset.cabin;
      flightUpdates.baggageChecked ||= preset.checked;
      flightUpdates.baggageCarry ||= preset.carry;
      Object.assign(flightUpdates, explicitBaggage(sourceText));
      flightUpdates.segments = origCode && destCode ? [segmentFromFlight({ date: '', depTime: '', arrTime: '', duration: '', flightNo: '', aircraft: '', ...flightUpdates } as FlightInfo)] : [];
    }
  }

  let routeType: RouteType | undefined;
  if (raw.routeType === 'domestic' || raw.routeType === 'international') {
    routeType = raw.routeType;
  } else if (geminiSegments.length) {
    routeType = geminiSegments.some((s) => !DOMESTIC_AIRPORT_CODES.has(s.originCode) || !DOMESTIC_AIRPORT_CODES.has(s.destCode)) ? 'international' : 'domestic';
  } else if (origCode && destCode) {
    routeType =
      !DOMESTIC_AIRPORT_CODES.has(origCode) || !DOMESTIC_AIRPORT_CODES.has(destCode)
        ? 'international'
        : 'domestic';
  }

  const passengers: SmartParsedPassenger[] = (raw.passengers || [])
    .map((p) => {
      const cleanName = p.name?.trim() ? stripNameFillers(toUnsignedUpperName(p.name)) : undefined;
      const item: SmartParsedPassenger = {
        name: cleanName,
        gender: cleanName || p.gender ? inferGenderFromNameOrText(cleanName || '', p.gender) : undefined,
        idNumber: p.idNumber?.trim() || undefined,
        passportNumber: p.passportNumber?.trim() ? p.passportNumber.trim().toUpperCase() : undefined,
        passportExpiry: isoDateToSlash(p.passportExpiry),
        dob: isoDateToSlash(p.dob),
        phone: p.phone?.trim() || undefined,
        ticketNumber: p.ticketNumber?.trim() || undefined,
      };
      return item;
    })
    .filter(
      (p) => p.name || p.idNumber || p.passportNumber || p.dob || p.phone || p.ticketNumber,
    );

  if (passengers.length > 0) {
    filledFieldsCount += passengers.length * 2;
    if (!routeType && passengers.some((p) => p.passportNumber && !p.idNumber)) {
      routeType = 'international';
    }
  }

  const requestedPassengerCount = Math.max(
    passengers.length,
    typeof raw.requestedPassengerCount === 'number' && raw.requestedPassengerCount > 0
      ? Math.min(9, Math.round(raw.requestedPassengerCount))
      : 0,
  );

  const pricingUpdates: SmartParseNormalizedResult['pricingUpdates'] = {};
  const pr = raw.pricing;
  const isPositiveMoney = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (pr) {
    if (isPositiveMoney(pr.totalFare)) {
      // "Tổng giá vé cả đoàn": kept for the price reconciliation, never used as a unit price.
      pricingUpdates.totalFare = formatCurrency(pr.totalFare);
      filledFieldsCount += 1;
    }
    if (typeof pr.serviceFee === 'number' && pr.serviceFee > 0) {
      pricingUpdates.serviceFee = formatCurrency(pr.serviceFee);
      filledFieldsCount += 1;
    }
    if (pr.promoCode?.trim()) {
      pricingUpdates.promoCode = pr.promoCode.trim().toUpperCase();
      filledFieldsCount += 1;
    }
    if (typeof pr.discountVal === 'number' && pr.discountVal > 0) {
      const dType: DiscountType = pr.discountType === 'percent' ? 'percent' : 'amount';
      pricingUpdates.discountType = dType;
      pricingUpdates.discountVal =
        dType === 'percent'
          ? sanitizePercentInput(String(pr.discountVal))
          : formatCurrency(pr.discountVal);
      filledFieldsCount += 1;
    }
  }

  const textCounts = sourceText ? extractPassengerCountsFromText(sourceText) : {};
  const isNonNegInt = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= 0;
  const hasPositiveGeminiCount =
    (isNonNegInt(pr?.adultCount) && pr.adultCount > 0) ||
    (isNonNegInt(pr?.childCount) && pr.childCount > 0) ||
    (isNonNegInt(pr?.infantCount) && pr.infantCount > 0);

  const pickCount = (geminiVal: unknown, textVal: number | undefined): number | undefined => {
    if (isNonNegInt(geminiVal) && (geminiVal > 0 || (hasPositiveGeminiCount && textVal === undefined))) {
      return geminiVal;
    }
    if (textVal !== undefined) return textVal;
    return undefined;
  };

  const adultCount = pickCount(pr?.adultCount, textCounts.adultCount);
  if (adultCount !== undefined) {
    pricingUpdates.adultCount = adultCount;
    filledFieldsCount += 1;
  }
  const childCount = pickCount(pr?.childCount, textCounts.childCount);
  if (childCount !== undefined) {
    pricingUpdates.childCount = childCount;
    filledFieldsCount += 1;
  }
  const infantCount = pickCount(pr?.infantCount, textCounts.infantCount);
  if (infantCount !== undefined) {
    pricingUpdates.infantCount = infantCount;
    filledFieldsCount += 1;
  }

  // Đơn giá 1 người lớn: never copy a group total into it. When the source gives the group total,
  // spread it back by passenger weight (adult 1, child 0.7, infant free) so the ticket total stays
  // equal to the document instead of being multiplied by the group size.
  const groupWeight = (adultCount ?? 0) + (childCount ?? 0) * 0.7;
  const totalFareValue = isPositiveMoney(pr?.totalFare)
    ? pr.totalFare
    : parseCurrency(pricingUpdates.totalFare || '');
  if (totalFareValue > 0 && groupWeight > 0) {
    pricingUpdates.basePrice = formatCurrency(
      splitGroupFare(totalFareValue, adultCount ?? 0, childCount ?? 0)?.adultUnitPrice ?? Math.round(totalFareValue / groupWeight),
    );
    filledFieldsCount += 1;
  } else if (isPositiveMoney(pr?.adultUnitPrice)) {
    pricingUpdates.basePrice = formatCurrency(pr.adultUnitPrice);
    filledFieldsCount += 1;
  } else if (isPositiveMoney(pr?.basePrice)) {
    pricingUpdates.basePrice = formatCurrency(pr.basePrice);
    filledFieldsCount += 1;
  }

  const docKind =
    raw.documentKind === 'booking' ||
    raw.documentKind === 'gds' ||
    raw.documentKind === 'chat' ||
    raw.documentKind === 'cccd' ||
    raw.documentKind === 'passport'
      ? raw.documentKind
      : 'unknown';

  return {
    source: 'gemini',
    documentKind: docKind,
    airline,
    routeType,
    fareIdx,
    flightUpdates,
    passengers,
    requestedPassengerCount,
    pricingUpdates,
    filledFieldsCount: Math.max(1, filledFieldsCount),
  };
}

export interface SmartParseInput {
  text: string;
  image?: {
    mimeType: string;
    data: string;
    qrText?: string;
  } | null;
  fallbackAirline: AirlineCode;
}

/** Fills the usual SGN / HAN terminal on legs whose source did not state one. */
function withDefaultTerminals(
  result: SmartParseNormalizedResult,
  fallbackAirline: AirlineCode,
): SmartParseNormalizedResult {
  const segments = result.flightUpdates.segments;
  if (!segments?.length) return result;
  const next = segments.map((segment) => applyDefaultTerminals(segment, result.airline ?? fallbackAirline));
  const { originAirport, destAirport, originDepartureTerminal, destArrivalTerminal } = next[0];
  return {
    ...result,
    flightUpdates: {
      ...result.flightUpdates,
      segments: next,
      originAirport,
      destAirport,
      originDepartureTerminal,
      destArrivalTerminal,
    },
  };
}

/** What the AI step returned: the raw Gemini JSON, or a Vietnamese reason it could not be used. */
export type SmartParseAiOutcome = { data: GeminiRawResponse } | { error: string };

export type SmartParseAiCall = (request: {
  text: string;
  image?: { mimeType: string; data: string };
  fallbackAirline: AirlineCode;
}) => Promise<SmartParseAiOutcome>;

/** Browser path: ask the server's /api/smart-parse route. */
const callSmartParseRoute: SmartParseAiCall = async (request) => {
  const response = await fetch('/api/smart-parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (response.ok) {
    const payload = (await response.json()) as { data?: GeminiRawResponse };
    return payload?.data ? { data: payload.data } : { error: 'Dịch vụ AI không trả về dữ liệu hợp lệ.' };
  }
  const errBody = (await response.json().catch(() => ({}))) as { error?: string };
  return { error: errBody.error || `Máy chủ AI phản hồi lỗi (${response.status}).` };
};

export async function runSmartQuickFillParse(
  input: SmartParseInput,
): Promise<SmartParseNormalizedResult> {
  return runSmartQuickFillParseWith(input, callSmartParseRoute);
}

/**
 * Gemini first, rule-based parser on any AI failure. The web app reaches Gemini through
 * /api/smart-parse; the Telegram bot passes a function that calls Gemini directly.
 */
/** One passenger per text line ("TRAN THI BINH 02/02/1990 CCCD ..."), kept only with a name and a detail. */
function passengerLineCandidates(text: string, fallbackAirline: AirlineCode): SmartParsedPassenger[] {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:khách|khach|hành khách|hanh khach)\s*\d*\s*[:：-]\s*/i, '').trim())
    .filter(Boolean)
    .map((line) => parseSinglePassengerLine(line, fallbackAirline).passenger)
    .filter((p) => p.name && (p.dob || p.idNumber || p.passportNumber || p.phone));
}

const PASSENGER_GAP_FIELDS = ['idNumber', 'passportNumber', 'passportExpiry', 'dob', 'phone', 'ticketNumber'] as const;

/**
 * Fills passenger fields the AI result left empty from a rule-based parse of the same text.
 * Passengers are matched by name, or by position when both lists have the same length; a value the
 * AI did return is never replaced. When the AI found no passenger at all, the parsed ones are used.
 * `lineCandidates` (one passenger read per text line) are matched by name only; one whose name the AI
 * did not list at all is added, since the AI sometimes drops a whole passenger line.
 */
export function fillPassengerGaps(
  aiResult: SmartParseNormalizedResult,
  offline: SmartParseNormalizedResult,
  lineCandidates: SmartParsedPassenger[] = [],
): SmartParseNormalizedResult {
  if (offline.passengers.length === 0 && lineCandidates.length === 0) return aiResult;
  // No passenger from the AI: start from the rule-based ones (line candidates are added below).
  const aiFoundNone = aiResult.passengers.length === 0;
  const base = aiFoundNone ? offline.passengers : aiResult.passengers;
  let added = aiFoundNone ? offline.passengers.length * 2 : 0;
  const sameLength = base.length === offline.passengers.length;
  const passengers = base.map((p, index) => {
    const name = p.name ? toUnsignedUpperName(p.name) : '';
    const byName = (q: SmartParsedPassenger) => Boolean(name && q.name && toUnsignedUpperName(q.name) === name);
    const matches = [
      offline.passengers.find(byName) ?? (sameLength ? offline.passengers[index] : undefined),
      lineCandidates.find(byName),
    ].filter((q): q is SmartParsedPassenger => Boolean(q));
    if (matches.length === 0) return p;
    const next: SmartParsedPassenger = { ...p };
    for (const match of matches) {
      for (const field of PASSENGER_GAP_FIELDS) {
        if (!next[field]?.trim() && match[field]?.trim()) {
          next[field] = match[field];
          added += 1;
        }
      }
    }
    return next;
  });
  const known = new Set(passengers.map((p) => (p.name ? toUnsignedUpperName(p.name) : '')).filter(Boolean));
  const missed = lineCandidates.filter((q) => {
    const key = toUnsignedUpperName(q.name ?? '');
    if (!key || known.has(key)) return false;
    known.add(key);
    return true;
  });
  added += missed.length * 2;
  if (!added) return aiResult;
  const all = [...passengers, ...missed];
  return {
    ...aiResult,
    passengers: all,
    requestedPassengerCount: Math.max(aiResult.requestedPassengerCount, all.length),
    filledFieldsCount: aiResult.filledFieldsCount + added,
  };
}

export async function runSmartQuickFillParseWith(
  input: SmartParseInput,
  callAi: SmartParseAiCall,
): Promise<SmartParseNormalizedResult> {
  const trimmedText = input.text.trim();
  const hasImage = Boolean(input.image?.data && input.image?.mimeType);
  const imageQrText = input.image?.qrText?.trim() || '';
  const imageOnly = hasImage && !trimmedText && !imageQrText;
  let aiFailureReason = '';

  try {
    const outcome = await callAi({
      text: trimmedText,
      image: hasImage ? { mimeType: input.image!.mimeType, data: input.image!.data } : undefined,
      fallbackAirline: input.fallbackAirline,
    });
    if ('data' in outcome) {
      const aiResult = normalizeGeminiPayload(outcome.data, input.fallbackAirline, trimmedText);
      // Gemini sometimes leaves out optional fields it was given (dob, ID numbers); the rule-based
      // parser reads them from the same text and only fills what the AI left empty.
      const enriched = trimmedText
        ? fillPassengerGaps(
            aiResult,
            parseSmartTextOffline(trimmedText, input.fallbackAirline),
            passengerLineCandidates(trimmedText, input.fallbackAirline),
          )
        : aiResult;
      return withDefaultTerminals(enriched, input.fallbackAirline);
    }
    aiFailureReason = outcome.error;
  } catch (err) {
    aiFailureReason = err instanceof Error ? err.message : 'Không thể đọc ảnh khi mất kết nối máy chủ AI.';
  }
  // A photo with no text has nothing the rule-based parser can read.
  if (imageOnly) throw new Error(aiFailureReason || 'Không thể đọc ảnh khi mất kết nối máy chủ AI.');

  // Offline / fallback smart regex parser for text (or QR code decoded locally from image)
  const fallbackSourceText = [trimmedText, imageQrText].filter(Boolean).join('\n');
  const offlineResult = parseSmartTextOffline(fallbackSourceText, input.fallbackAirline);
  if (hasImage) {
    if (!trimmedText && imageQrText) {
      offlineResult.warning = `AI đang ngoại tuyến (${aiFailureReason || 'không thể kết nối'}), đã đọc dữ liệu trực tiếp từ mã QR trên ảnh.`;
    } else {
      offlineResult.warning = `Không đọc được ảnh qua AI (${aiFailureReason || 'mất kết nối máy chủ AI'}), hệ thống đã bóc tách tạm từ phần chữ.`;
    }
  }
  return withDefaultTerminals(offlineResult, input.fallbackAirline);
}

function padTwo(n: number): string {
  return String(n).padStart(2, '0');
}

/** Validate a DD/MM/YYYY (or D/M/YYYY / DD-MM-YYYY) calendar date. */
export function isValidCalendarSlashDate(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return false;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/** Normalize D/M/YYYY or DD-MM-YYYY into DD/MM/YYYY if valid, else return trimmed input. */
export function normalizeSlashDate(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return trimmed;
  return `${padTwo(parseInt(match[1], 10))}/${padTwo(parseInt(match[2], 10))}/${match[3]}`;
}

/** Validate passenger fields for Address Book / bulk import; returns Vietnamese error messages. */
export function validateBulkPassengerFields(pax: {
  name?: string;
  dob?: string;
  passportExpiry?: string;
  idNumber?: string;
  passportNumber?: string;
  phone?: string;
}): string[] {
  const errors: string[] = [];
  if (!pax.name || !pax.name.trim()) {
    errors.push('Thiếu họ tên');
  }
  const dob = pax.dob?.trim() || '';
  if (dob) {
    if (!isValidCalendarSlashDate(dob)) {
      errors.push('Ngày sinh không hợp lệ (DD/MM/YYYY)');
    } else {
      const year = parseInt(dob.split(/[/-]/)[2], 10);
      if (year > new Date().getFullYear()) {
        errors.push('Năm sinh không thể ở tương lai');
      }
    }
  }
  const exp = pax.passportExpiry?.trim() || '';
  if (exp && !isValidCalendarSlashDate(exp)) {
    errors.push('Hạn hộ chiếu không hợp lệ (DD/MM/YYYY)');
  }
  const idDigits = (pax.idNumber || '').replace(/\s+/g, '');
  if (idDigits && !/^(?:\d{9}|\d{12})$/.test(idDigits)) {
    errors.push('CCCD/CMND phải gồm 9 hoặc 12 chữ số');
  }
  const passport = (pax.passportNumber || '').trim();
  if (passport && !/^[A-Za-z0-9]{6,12}$/.test(passport)) {
    errors.push('Số hộ chiếu không hợp lệ');
  }
  const rawPhone = (pax.phone || '').trim();
  if (rawPhone) {
    const cleanPhone = rawPhone.replace(/[\s.-]/g, '').replace(/^\+84/, '0');
    if (!/^0[35789]\d{8}$/.test(cleanPhone) && !/^\+?\d{8,15}$/.test(rawPhone.replace(/[\s.-]/g, ''))) {
      errors.push('Số điện thoại không hợp lệ');
    }
  }
  return errors;
}

/** Determine passenger type (adult/child/infant) accurately from DOB or note keywords. */
export function resolveBulkPassengerType(
  dob?: string,
  noteOrLine?: string,
  now = new Date(),
): BulkPassengerType {
  if (dob && isValidCalendarSlashDate(dob)) {
    const [dStr, mStr, yStr] = dob.trim().split(/[/-]/);
    const day = parseInt(dStr, 10);
    const month = parseInt(mStr, 10) - 1;
    const year = parseInt(yStr, 10);
    const secondBirthday = new Date(year + 2, month, day);
    if (now < secondBirthday) return 'infant';
    const twelfthBirthday = new Date(year + 12, month, day);
    if (now < twelfthBirthday) return 'child';
    return 'adult';
  }
  return inferBulkPassengerTypeFromNote(noteOrLine);
}

/** Extract note / frequent-flyer card text from a passenger line without swallowing adjacent fields. */
export function extractAddressBookNote(line: string): string | undefined {
  const stopFieldPattern =
    /\s*(?:[,;|]\s*|\s+(?=(?:cccd|cmnd|căn\s*cước|can\s*cuoc|hộ\s*chiếu|ho\s*chieu|passport|hc|hết\s*hạn|het\s*han|hsd|sinh|ngày\s*sinh|ngay\s*sinh|dob|sđt|sdt|đt|phone|zalo)\b))/i;

  const explicitMatch = line.match(
    /(?:^|[\s,;|])(?:ghi\s*chú|ghi\s*chu|note)\s*[:\-–]?\s*([^\n]+)$/i,
  );
  if (explicitMatch) {
    const val = explicitMatch[1].split(stopFieldPattern)[0]?.trim();
    if (val && val.length >= 2) return val.slice(0, 80);
  }

  const cardMatch = line.match(
    /(?:^|[\s,;|])(?:thẻ\s*hội\s*viên|the\s*hoi\s*vien)\s*[:\-–]?\s*([^,;\n|]+)/i,
  );
  if (cardMatch) {
    const val = cardMatch[1].split(stopFieldPattern)[0]?.trim();
    if (val && val.length >= 2) return val.slice(0, 80);
  }

  const loyaltyMatch = line.match(
    /(?:^|[\s,;|])(lotusmiles[^,;\n|]*|bông\s*sen[^,;\n|]*|bong\s*sen[^,;\n|]*|skyjoy[^,;\n|]*|bamboo\s*club[^,;\n|]*|khách\s*vip[^,;\n|]*|khach\s*vip[^,;\n|]*|vip\b[^,;\n|]*)/i,
  );
  if (loyaltyMatch) {
    const val = loyaltyMatch[1].split(stopFieldPattern)[0]?.trim();
    if (val && val.length >= 2) return val.slice(0, 80);
  }

  return undefined;
}

/** Extract standalone gender token from a line when present. */
function detectExplicitGenderInLine(line: string): 'Nam' | 'Nữ' | undefined {
  const femaleMatch = line.match(/(?:^|[\s,;|(\-/])(nữ|nu|female|mrs\.?|ms\.?|miss)(?=$|[\s,;|)\-/])/i);
  if (femaleMatch) return 'Nữ';
  const maleMatch = line.match(/(?:^|[\s,;|(\-/])(nam|male|mr\.?)(?=$|[\s,;|)\-/])/i);
  if (maleMatch) return 'Nam';
  return undefined;
}

/** Parse a single passenger line (used both for single-line quick fill and bulk multi-line import). */
export function parseSinglePassengerLine(
  rawLine: string,
  fallbackAirline: AirlineCode,
  now = new Date(),
): {
  passenger: SmartParsedPassenger;
  passengerType: BulkPassengerType;
  errors: string[];
} {
  const cleanLine = rawLine.trim().replace(/^\s*(?:\d+[.)]\s*|[-•*]\s+)/, '');
  const parsed = parseSmartTextOffline(cleanLine, fallbackAirline);
  const basePax: SmartParsedPassenger = parsed.passengers[0] ?? {};

  // Fallback name extraction for Title Case lines after stripped numbering or dash/pipe delimiters
  let name = basePax.name?.trim() || '';
  if (!name) {
    const leadingSegment = cleanLine
      .split(/\s*[,;|]\s*|\s+[-–]\s+|\s+(?=(?:nam|nữ|nu|mr|mrs|ms|miss|cccd|cmnd|căn\s*cước|hc|passport|hộ\s*chiếu|ho\s*chieu|ns|sinh|ngày\s*sinh|dob|sđt|sdt|đt|phone|zalo|ghi\s*chú|ghi\s*chu|thẻ\s*hội\s*viên|\d)\b)/i)[0]
      ?.trim();
    if (leadingSegment && /^[A-Za-zÀ-ỹ\s'.]{3,60}$/.test(leadingSegment)) {
      const candidate = stripNameFillers(toUnsignedUpperName(leadingSegment));
      const wordCount = candidate.split(' ').filter(Boolean).length;
      if (wordCount >= 2 && wordCount <= 6) {
        name = candidate;
      }
    }
  }

  const explicitGender = detectExplicitGenderInLine(cleanLine);
  const gender: 'Nam' | 'Nữ' = explicitGender || basePax.gender || 'Nam';

  // Preserve malformed dates/IDs/phones when explicitly labeled so validation can flag them
  const rawExpMatch = cleanLine.match(/(?:hết\s*hạn|het\s*han|hsd|exp(?:ire|iry)?)[:\s#-]*([^\s,;]+)/i);
  const passportExpiry = basePax.passportExpiry
    ? normalizeSlashDate(basePax.passportExpiry)
    : rawExpMatch?.[1] && /\d/.test(rawExpMatch[1])
      ? normalizeSlashDate(rawExpMatch[1])
      : undefined;

  const rawDobMatch = cleanLine.match(/(?:ns|sinh|ngày\s*sinh|ngay\s*sinh|dob)[:\s#-]*([^\s,;]+)/i);
  let dob = basePax.dob ? normalizeSlashDate(basePax.dob) : undefined;
  if (!dob && rawDobMatch?.[1] && /\d/.test(rawDobMatch[1])) {
    dob = normalizeSlashDate(rawDobMatch[1]);
  }
  if (!dob) {
    const expNorm = passportExpiry ? normalizeSlashDate(passportExpiry) : '';
    const dateCandidates = Array.from(cleanLine.matchAll(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/g)).map((m) =>
      normalizeSlashDate(m[1]),
    );
    const validDob = dateCandidates.find((d) => {
      if (d === expNorm || !isValidCalendarSlashDate(d)) return false;
      const year = parseInt(d.split('/')[2], 10);
      return year >= 1900 && year <= now.getFullYear();
    });
    if (validDob) dob = validDob;
  }

  let idNumber = basePax.idNumber?.trim() || undefined;
  if (!idNumber) {
    const labeledId = cleanLine.match(/(?:cccd|cmnd|căn\s*cước|can\s*cuoc)[:\s#-]*(\d{3,15})\b/i);
    if (labeledId) {
      idNumber = labeledId[1];
    } else {
      const bare12 = cleanLine.match(/(?:^|[\s,;|(\-])(\d{12})(?=$|[\s,;|)\-])/);
      if (bare12) idNumber = bare12[1];
    }
  }

  let phone = basePax.phone?.trim() || undefined;
  if (!phone) {
    const labeledPhone = cleanLine.match(/(?:sđt|sdt|đt|phone|zalo)[:\s#-]*([+\d][\d\s.-]{3,16})/i);
    if (labeledPhone) {
      phone = labeledPhone[1].trim();
    }
  }

  const passportNumber = basePax.passportNumber?.trim()
    ? basePax.passportNumber.trim().toUpperCase()
    : undefined;
  const note = extractAddressBookNote(cleanLine);

  const passenger: SmartParsedPassenger = {
    name: name || undefined,
    gender,
    idNumber,
    passportNumber,
    passportExpiry,
    dob,
    phone,
    ticketNumber: basePax.ticketNumber,
    note,
  };

  const errors = validateBulkPassengerFields(passenger);
  const passengerType = resolveBulkPassengerType(dob, note ? `${note} ${cleanLine}` : cleanLine, now);

  return { passenger, passengerType, errors };
}

/**
 * Bóc tách nhiều dòng từ đoạn paste trong ô Nhập nhanh.
 * Mỗi dòng được bóc tách độc lập và trả về trạng thái hợp lệ/lỗi + loại khách.
 */
export function parseBulkPassengers(
  rawInput: string,
  fallbackAirline: AirlineCode,
): BulkParseResult {
  if (hasFlightOrPricingSignals(rawInput)) {
    return {
      items: [],
      total: 0,
      validCount: 0,
      warningCount: 0,
      errorCount: 0,
    };
  }

  const lines = rawInput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const now = new Date();
  const items: BulkPassengerItem[] = [];

  lines.forEach((line, idx) => {
    const lineNumber = idx + 1;
    const { passenger, passengerType, errors } = parseSinglePassengerLine(line, fallbackAirline, now);
    const status: BulkPassengerStatus = errors.length > 0 ? 'error' : 'valid';

    items.push({
      id: `bulk-${Date.now()}-${idx}`,
      lineNumber,
      originalLine: line,
      status,
      errorMessage: errors.length > 0 ? errors.join(', ') : undefined,
      passenger,
      passengerType,
    });
  });

  const validCount = items.filter((i) => i.status === 'valid').length;
  const warningCount = items.filter((i) => i.status === 'warning').length;
  const errorCount = items.filter((i) => i.status === 'error').length;

  return {
    items,
    total: items.length,
    validCount,
    warningCount,
    errorCount,
  };
}

/** Trích xuất loại khách từ ghi chú (dùng cho bulk parse) */
export function inferBulkPassengerTypeFromNote(note?: string): BulkPassengerType {
  if (!note) return 'adult';
  const normalized = toUnsignedUpperName(note);
  if (/(?:^|[\s,;(/\-])(?:EM\s*BE|SO\s*SINH|INFANT|BABY|INF)(?=$|[\s,;)/\-])/.test(normalized)) {
    return 'infant';
  }
  if (/(?:^|[\s,;(/\-])(?:TRE\s*EM|CHILD|CHD)(?=$|[\s,;)/\-])/.test(normalized)) {
    return 'child';
  }
  return 'adult';
}
