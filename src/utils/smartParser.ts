import { AIRLINES, AIRPORT_DICTIONARY, DOMESTIC_AIRPORT_CODES, STATUS_OPTIONS } from '../data/airlines';
import {
  AirlineCode,
  DiscountType,
  FlightInfo,
  FlightSegment,
  RouteType,
  SmartParseNormalizedResult,
  SmartParsedPassenger,
} from '../types/airline';
import { formatCurrency, parseCurrency, sanitizePercentInput } from './formatters';
import { segmentFromFlight } from './segments';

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

function parseVietnameseMoneyToken(token: string): number {
  const clean = token.toLowerCase().replace(/\s+/g, '');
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
  const text = toUnsignedUpperName(raw).replace(/[^A-Z0-9]+/g, ' ');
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
  const cfg = AIRLINES[airline];

  // Vietjet/web itineraries put the route before the flight number:
  // `Tokyo(HND) Hồ Chí Minh(SGN) T.Ba 08/12 VJ821 ...`. Slice at each parenthesized
  // airport pair so the return leg keeps its own route, date and times.
  const parenthesizedRoutes = parenthesizedAirportRoutes(raw);
  if (parenthesizedRoutes.length >= 2) {
    const legs = parenthesizedRoutes
      .map((route, index) => {
        const chunk = raw.slice(route.start, parenthesizedRoutes[index + 1]?.start ?? raw.length);
        const { segments: _segments, ...parsed } = parseSmartTextOffline(chunk, airline).flightUpdates;
        if (!parsed.originCode || !parsed.destCode) return null;
        return segmentFromFlight({
          originCity: '', destCity: '', originCode: '', destCode: '', depTime: '', arrTime: '',
          date: '', duration: '', flightNo: '', originAirport: '', destAirport: '', aircraft: '',
          cabin: '', baggageChecked: '', baggageCarry: '', ...parsed,
        } as FlightInfo);
      })
      .filter((leg): leg is FlightSegment => Boolean(leg));
    if (legs.length >= 2) return legs;
  }

  const chunks = Array.from(raw.matchAll(/\b(?:VN|VJ|QH|9G|VU|BL)\s*\d{1,4}[A-Z]?\b/gi));
  if (chunks.length >= 2) {
    const legs = chunks.map((match, index) => {
      const chunk = raw.slice(match.index, chunks[index + 1]?.index ?? raw.length);
      const { segments: _segments, ...parsed } = parseSmartTextOffline(chunk, airline).flightUpdates;
      if (!parsed.originCode || !parsed.destCode) return null;
      return segmentFromFlight({
        originCity: '', destCity: '', originCode: '', destCode: '', depTime: '', arrTime: '',
        date: '', duration: '', flightNo: '', originAirport: '', destAirport: '', aircraft: '',
        cabin: '', baggageChecked: '', baggageCarry: '', ...parsed,
      } as FlightInfo);
    }).filter((leg): leg is FlightSegment => Boolean(leg));
    if (legs.length >= 2) return legs;
  }

  const routeMatches = Array.from(
    upper.matchAll(/\b([A-Z]{3})\s*(?:\([^)]{0,24}\))?\s*(?:-|→|–|>|TO)\s*([A-Z]{3})\b/g),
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
      aircraft: cfg.fleet[0] || '',
      cabin: '',
      baggageChecked: '',
      baggageCarry: '',
    });
  }

  return segments.length >= 2 ? segments : null;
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
  let airline: AirlineCode | undefined;
  if (/\bVJ\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('VIETJET')) airline = 'VJ';
  else if (/\b(?:QH|9G)\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('BAMBOO') || upper.includes('SUN PHUQUOC')) airline = 'QH';
  else if (/\bVU\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('VIETRAVEL')) airline = 'VU';
  else if (/\bBL\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('PACIFIC')) airline = 'BL';
  else if (/\bVN\s*\d{1,4}[A-Z]?\b/.test(upper) || upper.includes('VIETNAM AIRLINES')) airline = 'VNA';

  const effectiveAirline = airline || fallbackAirline;
  const cfg = AIRLINES[effectiveAirline];
  const flightUpdates: Partial<FlightInfo> = {};

  if (airline) {
    flightUpdates.aircraft = cfg.fleet[0];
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
    upper.matchAll(/\b([A-Z]{3})\s*(?:\([^)]{0,24}\))?\s*(?:-|→|TO|–|>)\s*([A-Z]{3})\b/g),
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
    flightUpdates.destCity = destCity;
    flightUpdates.destAirport = airportWithTerminal(dest, findAirportTerminal(raw, dest));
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
  const MONEY_UNIT_PATTERN =
    '(?:\\d+(?:[.,]\\d+)?\\s*(?:triệu|trieu|tr)(?:\\s*\\d{1,3})?|\\d{1,3}(?:[.,]\\d{3})+\\s*k|\\d+\\s*k|\\d{1,3}(?:[.,]\\d{3}){1,3})';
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

  const basePriceExplicit = raw.match(
    new RegExp(
      `(?:giá(?:\\s*vé)?|gia(?:\\s*ve)?|tổng(?:\\s*tiền)?|tong(?:\\s*tien)?|tiền(?:\\s*vé)?|tien(?:\\s*ve)?|vnd|vnđ|vé(?:\\s*máy\\s*bay)?)[:\\s]*(${MONEY_UNIT_PATTERN})`,
      'i',
    ),
  );
  const genericPriceRegex =
    /(?:^|[\s,|])(\d+(?:[.,]\d+)?\s*(?:triệu|trieu|tr)(?:\s*\d{1,3})?|\d{1,3}(?:[.,]\d{3})+\s*k|\b\d{3,4}\s*k|\d{1,3}(?:[.,]\d{3}){2,3})(?:\s*(?:VNĐ|VND|Đ))?/gi;
  let priceToken = basePriceExplicit?.[1];
  if (!priceToken) {
    for (const m of raw.matchAll(genericPriceRegex)) {
      const matchIdx = m.index ?? 0;
      const beforeToken = raw.slice(Math.max(0, matchIdx - 20), matchIdx).toLowerCase();
      if (/(?:giảm|giam|ưu đãi|uu dai|km|phí|phi)[:\s]*$/.test(beforeToken)) {
        continue;
      }
      if (parseVietnameseMoneyToken(m[1]) >= 100_000) {
        priceToken = m[1];
        break;
      }
    }
  }
  if (priceToken) {
    const val = parseVietnameseMoneyToken(priceToken);
    if (val >= 100_000) {
      pricingUpdates.basePrice = formatCurrency(val);
      filledFieldsCount += 1;
    }
  }

  const feeMatch = raw.match(
    new RegExp(`(?:phí(?:\\s*dv|\\s*dịch vụ|\\s*xuất vé)?|phi)[:\\s]*(${MONEY_UNIT_PATTERN})`, 'i'),
  );
  if (feeMatch) {
    const feeVal = parseVietnameseMoneyToken(feeMatch[1]);
    if (feeVal > 0) {
      pricingUpdates.serviceFee = formatCurrency(feeVal);
      filledFieldsCount += 1;
    }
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

interface GeminiRawResponse {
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
    basePrice?: number;
    serviceFee?: number;
    promoCode?: string;
    discountType?: string;
    discountVal?: number;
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
  const airline = normalizeAirlineCode(raw.airline);
  const effectiveAirline = airline || fallbackAirline;
  const cfg = AIRLINES[effectiveAirline];

  const rawSegments = Array.isArray(raw.segments) ? raw.segments : [];
  const f = { ...raw.flight, ...rawSegments[0] };
  const geminiSegments: FlightSegment[] = rawSegments
    .map((segment) => {
      const originCode = segment.originCode?.trim().toUpperCase();
      const destCode = segment.destCode?.trim().toUpperCase();
      if (!originCode || !destCode) return null;
      const depTime = segment.depTime?.trim() || '';
      const arrTime = segment.arrTime?.trim() || '';
      const legSource = sourceForSegment(sourceText, segment.flightNo);
      const fareHint = `${segment.fareLabel || f.fareLabel || ''} ${segment.cabin || f.cabin || ''}`.toUpperCase();
      const preset = cfg.fareClasses.find((p) => fareHint.includes(p.label.toUpperCase()) || fareHint.includes(p.cabin.toUpperCase())) || cfg.fareClasses[effectiveAirline === 'VNA' ? 1 : 0];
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
        originAirport: sanitizeAirportField(originCode, segment.originAirport, legSource),
        destAirport: sanitizeAirportField(destCode, segment.destAirport, legSource),
        aircraft: segment.aircraft?.trim() || cfg.fleet[0] || '',
        cabin: segment.cabin?.trim() || preset.cabin,
        baggageChecked: normalizeBaggageText(segment.baggageChecked || raw.flight?.baggageChecked, effectiveAirline, 'checked', preset.checked) || preset.checked,
        baggageCarry: normalizeBaggageText(segment.baggageCarry || raw.flight?.baggageCarry, effectiveAirline, 'carry', preset.carry) || preset.carry,
        ...explicitBaggage(legSource),
      } satisfies FlightSegment;
    })
    .filter((segment): segment is FlightSegment => Boolean(segment));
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
  if (pr) {
    if (typeof pr.basePrice === 'number' && pr.basePrice > 0) {
      pricingUpdates.basePrice = formatCurrency(pr.basePrice);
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

export async function runSmartQuickFillParse(
  input: SmartParseInput,
): Promise<SmartParseNormalizedResult> {
  const trimmedText = input.text.trim();
  const hasImage = Boolean(input.image?.data && input.image?.mimeType);
  const imageQrText = input.image?.qrText?.trim() || '';
  let aiFailureReason = '';

  try {
    const response = await fetch('/api/smart-parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: trimmedText,
        image: hasImage
          ? { mimeType: input.image!.mimeType, data: input.image!.data }
          : undefined,
        fallbackAirline: input.fallbackAirline,
      }),
    });

    if (response.ok) {
      const payload = (await response.json()) as { data?: GeminiRawResponse };
      if (payload?.data) {
        return normalizeGeminiPayload(payload.data, input.fallbackAirline, trimmedText);
      }
      aiFailureReason = 'Dịch vụ AI không trả về dữ liệu hợp lệ.';
    } else {
      const errBody = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
      aiFailureReason =
        errBody.error || `Máy chủ AI phản hồi lỗi (${response.status}).`;
      if (hasImage && !trimmedText && !imageQrText) {
        throw new Error(aiFailureReason);
      }
    }
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Không thể đọc ảnh khi mất kết nối máy chủ AI.';
    aiFailureReason = aiFailureReason || msg;
    if (hasImage && !trimmedText && !imageQrText) {
      throw new Error(aiFailureReason);
    }
  }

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
  return offlineResult;
}
