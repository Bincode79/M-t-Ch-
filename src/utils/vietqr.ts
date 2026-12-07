// Static VietQR (NAPAS 247 / EMVCo) payload: carries ONLY the receiving bank and account number.
// No amount (tag 54) and no note (tag 62), so the payer's banking app shows the bank and the account
// holder name and the payer types the amount and transfer note themselves.

// NAPAS bank identification numbers (BIN) for the banks most agencies use.
const BANK_BINS: Array<{ bin: string; names: string[] }> = [
  { bin: '970436', names: ['vietcombank', 'vcb'] },
  { bin: '970415', names: ['vietinbank', 'viettin', 'ctg'] },
  { bin: '970418', names: ['bidv'] },
  { bin: '970405', names: ['agribank'] },
  { bin: '970407', names: ['techcombank', 'tcb'] },
  { bin: '970422', names: ['mbbank', 'mb bank', 'mb', 'quan doi'] },
  { bin: '970416', names: ['acb', 'a chau'] },
  { bin: '970432', names: ['vpbank', 'vp bank'] },
  { bin: '970423', names: ['tpbank', 'tp bank'] },
  { bin: '970403', names: ['sacombank', 'stb'] },
  { bin: '970437', names: ['hdbank', 'hd bank'] },
  { bin: '970441', names: ['vib'] },
  { bin: '970443', names: ['shb'] },
  { bin: '970448', names: ['ocb', 'phuong dong'] },
  { bin: '970426', names: ['msb', 'maritime'] },
  { bin: '970440', names: ['seabank', 'sea bank'] },
  { bin: '970431', names: ['eximbank', 'exim'] },
  { bin: '970449', names: ['lpbank', 'lienviet', 'lien viet'] },
  { bin: '970429', names: ['scb'] },
  { bin: '970428', names: ['nam a bank', 'namabank'] },
  { bin: '970454', names: ['viet capital', 'bvbank', 'ban viet'] },
  { bin: '970425', names: ['abbank', 'an binh'] },
  { bin: '970414', names: ['oceanbank'] },
  { bin: '970419', names: ['ncb', 'quoc dan'] },
  { bin: '970412', names: ['pvcombank', 'pvcom'] },
  { bin: '970409', names: ['bacabank', 'bac a'] },
  { bin: '970438', names: ['baovietbank', 'bao viet'] },
  { bin: '970427', names: ['vietabank', 'viet a bank'] },
  { bin: '970433', names: ['vietbank'] },
  { bin: '970452', names: ['kienlongbank', 'kien long'] },
  { bin: '970430', names: ['pgbank', 'petrolimex'] },
  { bin: '970424', names: ['shinhan'] },
  { bin: '970457', names: ['woori'] },
  { bin: '970406', names: ['dong a bank', 'dongabank', 'dong a'] },
  { bin: '970408', names: ['gpbank', 'dau khi'] },
  { bin: '970444', names: ['cbbank', 'xay dung'] },
  { bin: '970421', names: ['vrb', 'lien doanh viet nga'] },
  { bin: '970434', names: ['indovina', 'ivb'] },
  { bin: '970446', names: ['coop bank', 'co op bank', 'hop tac xa'] },
  { bin: '970439', names: ['public bank', 'pbvn'] },
  { bin: '970442', names: ['hong leong', 'hlbvn'] },
  { bin: '970410', names: ['standard chartered'] },
  { bin: '458761', names: ['hsbc'] },
  { bin: '970458', names: ['uob'] },
  { bin: '422589', names: ['cimb'] },
  { bin: '970466', names: ['keb hana', 'hana bank'] },
  { bin: '970455', names: ['ibk'] },
  { bin: '970463', names: ['kookmin'] },
  { bin: '801011', names: ['nonghyup'] },
  { bin: '546034', names: ['cake'] },
  { bin: '546035', names: ['ubank'] },
  { bin: '963388', names: ['timo'] },
];

/** Bank names offered as suggestions in the agency settings (each one is recognised by bankBinFromName). */
export const BANK_SUGGESTIONS: string[] = [
  'Vietcombank', 'VietinBank', 'BIDV', 'Agribank', 'Techcombank', 'MB Bank', 'ACB', 'VPBank', 'TPBank',
  'Sacombank', 'HDBank', 'VIB', 'SHB', 'OCB', 'MSB', 'SeABank', 'Eximbank', 'LPBank', 'SCB', 'Nam A Bank',
  'BVBank', 'ABBank', 'NCB', 'PVcomBank', 'Bac A Bank', 'Baovietbank', 'VietABank', 'Vietbank', 'Kienlongbank',
  'PGBank', 'Shinhan Bank', 'Woori Bank', 'DongA Bank', 'GPBank', 'CBBank', 'VRB', 'Indovina Bank',
  'Co-opBank', 'Public Bank', 'Hong Leong Bank', 'Standard Chartered', 'HSBC', 'UOB', 'CIMB', 'KEB Hana Bank',
  'IBK', 'Kookmin Bank', 'Nonghyup Bank', 'Cake', 'Ubank', 'Timo',
];

function foldText(input: string): string {
  return ` ${input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/** Finds the NAPAS BIN from a free-text bank name such as "Vietcombank - CN TP.HCM". Returns '' if unknown. */
export function bankBinFromName(bankName: string): string {
  const text = foldText(bankName);
  const compact = text.replace(/ /g, '');
  for (const { bin, names } of BANK_BINS) {
    for (const name of names) {
      const key = foldText(name).trim();
      // Whole-word match, or the spaces-removed form for longer names ("MB Bank" vs "MBBank")
      if (text.includes(` ${key} `) || (key.length > 4 && compact.includes(key.replace(/ /g, '')))) return bin;
    }
  }
  return '';
}

/** Canonical bank name for tickets. "vib" becomes "VIB"; a branch suffix is kept. */
export function officialBankLabel(bankName: string): string {
  const raw = bankName.trim();
  const bin = bankBinFromName(raw);
  if (!bin) return raw;
  const canonical = BANK_SUGGESTIONS.find((name) => bankBinFromName(name) === bin);
  if (!canonical) return raw;
  const folded = foldText(raw).trim();
  const canonicalFold = foldText(canonical).trim();
  if (folded === canonicalFold || folded.length <= canonicalFold.length + 1) return canonical;
  return raw;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) as required by EMVCo QR. */
export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(tag: string, value: string): string {
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

export function normalizeAccountNumber(account: string): string {
  return account.replace(/\s+/g, '');
}

export function isValidAccountNumber(account: string): boolean {
  return /^[0-9A-Za-z]{6,19}$/.test(normalizeAccountNumber(account));
}

/** Builds the static VietQR payload (no amount, no note). Returns '' when bank or account is unusable. */
export function buildVietQrPayload(bankName: string, accountNumber: string): string {
  const bin = bankBinFromName(bankName);
  const account = normalizeAccountNumber(accountNumber);
  if (!bin || !isValidAccountNumber(account)) return '';
  const beneficiary = tlv('00', bin) + tlv('01', account);
  const merchantInfo = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');
  const body =
    tlv('00', '01') + // payload format
    tlv('01', '11') + // static QR: the payer enters the amount
    tlv('38', merchantInfo) +
    tlv('53', '704') + // VND
    tlv('58', 'VN');
  const withCrcTag = `${body}6304`;
  return `${withCrcTag}${crc16Ccitt(withCrcTag)}`;
}
