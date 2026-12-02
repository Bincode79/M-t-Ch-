export function parseCurrency(str: string): number {
  if (!str) return 0;
  const digits = String(str).replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

export function formatCurrency(num: number): string {
  return Math.max(0, Math.round(num)).toLocaleString('vi-VN');
}

export function sanitizePercentInput(val: string): string {
  let cleaned = String(val).replace(/[^\d.,]/g, '').replace(/,/g, '.');
  const parts = cleaned.split('.');
  if (parts.length > 2) {
    // "1.2.5" is a typo, not 125: keep the first group as the whole part.
    cleaned = `${parts[0]}.${parts.slice(1).join('')}`;
  }
  if (parseFloat(cleaned) > 100) {
    cleaned = '100';
  }
  return cleaned;
}

/**
 * Reads a discount percentage typed by an agent. Vietnamese keyboards use ',' as the decimal
 * separator, so "12,5" means 12.5%. The old code stripped the comma and clamped the result, turning
 * a 12.5% discount into a 100% discount (a free ticket).
 */
export function parsePercentValue(val: string | number | undefined): number {
  if (val === undefined || val === null) return 0;
  const raw = String(val).trim();
  // A leading minus means a negative rate; the sign must not be stripped away silently.
  if (raw.startsWith('-')) return 0;
  const normalized = raw
    .replace(/[^\d.,]/g, '')
    .replace(/,/g, '.');
  const parts = normalized.split('.');
  const numeric = parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('')}` : parts[0];
  const value = parseFloat(numeric) || 0;
  return Math.min(100, Math.max(0, value));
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

const VN_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const VN_SCALES = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ'];

function readThreeDigits(num: number, full: boolean): string {
  const hundreds = Math.floor(num / 100);
  const tens = Math.floor((num % 100) / 10);
  const units = num % 10;
  const parts: string[] = [];

  if (hundreds > 0 || full) {
    parts.push(`${VN_DIGITS[hundreds]} trăm`);
  }
  if (tens > 1) {
    parts.push(`${VN_DIGITS[tens]} mươi`);
    if (units === 1) parts.push('mốt');
    else if (units === 4) parts.push('tư');
    else if (units === 5) parts.push('lăm');
    else if (units > 0) parts.push(VN_DIGITS[units]);
  } else if (tens === 1) {
    parts.push('mười');
    if (units === 5) parts.push('lăm');
    else if (units > 0) parts.push(VN_DIGITS[units]);
  } else if (units > 0) {
    if (hundreds > 0 || full) parts.push('lẻ');
    parts.push(VN_DIGITS[units]);
  }

  return parts.join(' ');
}

/** Converts a VND amount into capitalized Vietnamese words (e.g., "Bốn triệu đồng"). */
export function numberToVietnameseWords(amount: number): string {
  const rounded = Math.max(0, Math.round(amount));
  if (rounded === 0) return 'Không đồng';

  const groups: number[] = [];
  let rem = rounded;
  while (rem > 0) {
    groups.push(rem % 1000);
    rem = Math.floor(rem / 1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const val = groups[i];
    if (val === 0) continue;
    const isLeading = i === groups.length - 1;
    const text = readThreeDigits(val, !isLeading);
    const scale = VN_SCALES[i] ? ` ${VN_SCALES[i]}` : '';
    parts.push(`${text}${scale}`);
  }

  const joined = `${parts.join(' ').trim()} đồng`;
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

