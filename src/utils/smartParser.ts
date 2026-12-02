import { AIRLINES, AIRPORT_DICTIONARY, DOMESTIC_AIRPORT_CODES, STATUS_OPTIONS } from '../data/airlines';
import {
  AirlineCode,
  DiscountType,
  FlightInfo,
  RouteType,
  SmartParseNormalizedResult,
  SmartParsedPassenger,
} from '../types/airline';
import { formatCurrency, parseCurrency, sanitizePercentInput } from './formatters';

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

// Drops filler words that chat messages put before a name ("quý danh", "họ tên", "hành lý", "anh", "chị"...)
const NAME_FILLER = new Set([
  'QUY', 'DANH', 'HO', 'TEN', 'HANH', 'LY', 'KHACH', 'HANG', 'ANH', 'CHI', 'ONG', 'BA', 'EM', 'CO', 'BAC',
  'MR', 'MRS', 'MS', 'MISS', 'MSTR', 'NAME', 'PASSENGER', 'CUA', 'LA',
]);

export function stripNameFillers(name: string): string {
  const words = name.split(' ').filter(Boolean);
  while (words.length > 2 && NAME_FILLER.has(words[0])) words.shift();
  return words.join(' ');
}

function computeFlightDuration(depTime?: string, arrTime?: string): string | undefined {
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

function parseVietnameseMoneyToken(token: string): number {
  const clean = token.toLowerCase().replace(/\s+/g, '');
  // 4tr250 or 4tr25 or 4.25tr or 4,5tr
  const trMatch = clean.match(/^(\d+)(?:[.,]?(\d+))?(?:tr|triệu|trieu)(?:(\d+))?$/);
  if (trMatch) {
    const whole = parseInt(trMatch[1], 10);
    const frac = trMatch[2] || trMatch[3] || '';
    if (!frac) return whole * 1_000_000;
    const padded = frac.padEnd(3, '0').slice(0, 3);
    return whole * 1_000_000 + parseInt(padded, 10) * 1_000;
  }

  // 250k or 150k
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
  if (upper === 'QH' || upper.includes('BAMBOO')) return 'QH';
  if (upper === 'VU' || upper.includes('VIETRAVEL')) return 'VU';
  if (upper === 'BL' || upper.includes('PACIFIC')) return 'BL';
  return undefined;
}

function normalizeStatus(rawStatus: unknown): string | undefined {
  if (typeof rawStatus !== 'string' || !rawStatus.trim()) return undefined;
  const lower = rawStatus.trim().toLowerCase();
  if (lower.includes('xuất vé') || lower.includes('issued') || lower.includes('e-ticket')) {
    return STATUS_OPTIONS[3];
  }
  if (lower.includes('thanh toán') || lower.includes('pending')) {
    return STATUS_OPTIONS[2];
  }
  if (lower.includes('xác nhận') || lower.includes('hk') || lower.includes('confirmed')) {
    return STATUS_OPTIONS[1];
  }
  if (lower.includes('giữ') || lower.includes('hold')) {
    return STATUS_OPTIONS[0];
  }
  return rawStatus.trim();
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
};

function normalizePlaceText(input: string): string {
  return toUnsignedUpperName(input).replace(/[^A-Z0-9]+/g, ' ');
}

/** Finds origin and destination from place names in order of appearance (used when no "XXX-YYY" code pair is present). */
export function findRouteFromPlaceNames(raw: string): [string, string] | null {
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
  for (const item of found) {
    if (codes[codes.length - 1] !== item.code) codes.push(item.code);
  }
  return codes.length >= 2 ? [codes[0], codes[1]] : null;
}

export function parseSmartTextOffline(
  raw: string,
  fallbackAirline: AirlineCode,
): SmartParseNormalizedResult {
  const upper = raw.toUpperCase();
  let filledFieldsCount = 0;

  // 1. Airline detection
  let airline: AirlineCode | undefined;
  if (/\bVJ\s?\d{2,4}\b/.test(upper) || upper.includes('VIETJET')) airline = 'VJ';
  else if (/\bQH\s?\d{2,4}\b/.test(upper) || upper.includes('BAMBOO')) airline = 'QH';
  else if (/\bVU\s?\d{2,4}\b/.test(upper) || upper.includes('VIETRAVEL')) airline = 'VU';
  else if (/\bBL\s?\d{2,4}\b/.test(upper) || upper.includes('PACIFIC')) airline = 'BL';
  else if (/\bVN\s?\d{2,4}\b/.test(upper) || upper.includes('VIETNAM AIRLINES')) airline = 'VNA';

  const effectiveAirline = airline || fallbackAirline;
  const cfg = AIRLINES[effectiveAirline];
  const flightUpdates: Partial<FlightInfo> = {};

  if (airline) {
    flightUpdates.aircraft = cfg.fleet[0];
    filledFieldsCount += 1;
  }

  // 2. Flight number
  const flightMatch = upper.match(/\b(VN|VJ|QH|VU|BL)\s?(\d{2,4})\b/);
  if (flightMatch) {
    flightUpdates.flightNo = `${flightMatch[1]}${flightMatch[2]}`;
    filledFieldsCount += 1;
  }

  // 3. PNR
  const pnrMatch = upper.match(/(?:PNR|MÃ ĐẶT CHỖ|MÃ CHỖ|BOOKING|CODE)[:\s#-]+([A-Z0-9]{6})\b/);
  if (pnrMatch) {
    flightUpdates.pnr = pnrMatch[1];
    filledFieldsCount += 1;
  }

  // 4. Route
  let routeType: RouteType | undefined;
  const routeMatch = upper.match(/\b([A-Z]{3})\s*(?:-|→|TO|–|>)\s*([A-Z]{3})\b/);
  const namedRoute = routeMatch ? null : findRouteFromPlaceNames(raw);
  const routeCodes: [string, string] | null = routeMatch ? [routeMatch[1], routeMatch[2]] : namedRoute;
  if (routeCodes) {
    const [orig, dest] = routeCodes;
    flightUpdates.originCode = orig;
    flightUpdates.destCode = dest;
    filledFieldsCount += 2;

    if (AIRPORT_DICTIONARY[orig]) {
      flightUpdates.originCity = AIRPORT_DICTIONARY[orig][0];
      flightUpdates.originAirport = AIRPORT_DICTIONARY[orig][1];
      filledFieldsCount += 2;
    }
    if (AIRPORT_DICTIONARY[dest]) {
      flightUpdates.destCity = AIRPORT_DICTIONARY[dest][0];
      flightUpdates.destAirport = AIRPORT_DICTIONARY[dest][1];
      filledFieldsCount += 2;
    }

    routeType =
      !DOMESTIC_AIRPORT_CODES.has(orig) || !DOMESTIC_AIRPORT_CODES.has(dest)
        ? 'international'
        : 'domestic';
  }

  // Checked baggage: "Hành lý ... 20Kg" (largest kg figure, so a 7kg carry-on never replaces it)
  if (/h[àa]nh\s*l[ýy]/i.test(raw)) {
    const kgValues = Array.from(raw.matchAll(/\b(\d{1,2})\s?kg\b/gi)).map((m) => Number(m[1]));
    if (kgValues.length > 0) {
      flightUpdates.baggageChecked = `${Math.max(...kgValues)}KG`;
      filledFieldsCount += 1;
    }
  }

  // 5. Times & Duration
  let times: string[] | null = raw.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/g);
  if (!times || times.length < 2) {
    // "7h30 - 9h45" style
    const hStyle = Array.from(raw.matchAll(/\b([01]?\d|2[0-3])h([0-5]\d)\b/gi)).map(
      (m) => `${m[1]}:${m[2]}`,
    );
    if (hStyle.length >= 2) {
      times = hStyle;
    } else {
      // compact "0830-1040"
      const compact = raw.match(/\b([01]\d|2[0-3])([0-5]\d)\s*[-–]\s*([01]\d|2[0-3])([0-5]\d)\b/);
      if (compact) times = [`${compact[1]}:${compact[2]}`, `${compact[3]}:${compact[4]}`];
    }
  }
  if (times && times.length >= 2) {
    const dep = times[0].trim().padStart(5, '0');
    const arr = times[1].trim().padStart(5, '0');
    flightUpdates.depTime = dep;
    flightUpdates.arrTime = arr;
    filledFieldsCount += 2;
    const dur = computeFlightDuration(dep, arr);
    if (dur) {
      flightUpdates.duration = dur;
      filledFieldsCount += 1;
    }
  }

  // 6. Departure Date (prioritize explicit "ngày ..." over birth dates like 12/05/1988)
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

  const explicitDateMatch = raw.match(
    /(?:ngày|ngay|date|bay)(?!\s*sinh)[:\s]*(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\b/i,
  );
  if (explicitDateMatch) {
    const token = explicitDateMatch[1].replace(/-/g, '/');
    flightUpdates.date = token.split('/').length === 3 ? `Ngày ${token}` : resolveShortFlightDate(token);
    filledFieldsCount += 1;
  } else {
    // Fallback: look for any DD/MM/YYYY with a recent/future flight year (>= 2024) not preceded by DOB keywords
    const allFullDates = Array.from(raw.matchAll(/\b(\d{1,2}[/-]\d{1,2}[/-](\d{4}))\b/g));
    const flightDateCandidate = allFullDates.find((m) => {
      const year = parseInt(m[2], 10);
      if (year < 2024) return false;
      const idx = m.index ?? 0;
      const prefix = raw.slice(Math.max(0, idx - 18), idx).toLowerCase();
      return !/(?:ns|sinh|dob|hsd|hết hạn)[:\s#-]*$/.test(prefix);
    });
    if (flightDateCandidate) {
      flightUpdates.date = `Ngày ${flightDateCandidate[1].replace(/-/g, '/')}`;
      filledFieldsCount += 1;
    } else {
      // Last resort: a bare DD/MM (e.g. "bay VJ150 15/02") that is not part of a longer date or a time
      const shortCandidate = Array.from(raw.matchAll(/(?<![\d/:.-])(\d{1,2})[/-](\d{1,2})(?![\d/:.-]|\d)/g)).find(
        (m) => {
          const day = parseInt(m[1], 10);
          const month = parseInt(m[2], 10);
          return day >= 1 && day <= 31 && month >= 1 && month <= 12;
        },
      );
      if (shortCandidate) {
        flightUpdates.date = resolveShortFlightDate(`${shortCandidate[1]}/${shortCandidate[2]}`);
        filledFieldsCount += 1;
      }
    }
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

  // 8. Pricing (handles Vietnamese slang: 4tr250, 250k, giảm 250k, giảm 10%)
  const pricingUpdates: SmartParseNormalizedResult['pricingUpdates'] = {};
  const discountPctMatch = raw.match(/(?:giảm|giam|ưu đãi|uu dai)\s*(\d{1,2}(?:\.\d+)?)\s*%/i);
  const discountAmtMatch = raw.match(
    /(?:giảm|giam|ưu đãi|uu dai|km)\s*(\d+(?:[.,]\d+)?(?:tr\d*|triệu\d*|trieu\d*|k)|(?:\d{1,3}(?:[.,]\d{3})+))/i,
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
    /(?:giá(?:\s*vé)?|gia(?:\s*ve)?|tổng|tong|tiền|tien|vnd|vnđ)[:\s]*(\d+(?:[.,]\d+)?(?:tr\d*|triệu\d*|trieu\d*|k)|(?:\d{1,3}(?:[.,]\d{3}){1,3}))/i,
  );
  const genericPrice = !basePriceExplicit
    ? raw.match(/(?:^|[\s,|])(\d+(?:[.,]\d+)?(?:tr\d*|triệu\d*|trieu\d*)|\d{1,3}(?:[.,]\d{3}){2,3})(?:\s*(?:VNĐ|VND|Đ))?/i)
    : null;
  let priceToken = basePriceExplicit?.[1];
  if (!priceToken && genericPrice) {
    const matchIdx = genericPrice.index ?? 0;
    const beforeToken = raw.slice(Math.max(0, matchIdx - 16), matchIdx).toLowerCase();
    if (!/(?:giảm|giam|ưu đãi|uu dai|km|phí|phi)[:\s]*$/.test(beforeToken)) {
      priceToken = genericPrice[1];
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
    /(?:phí(?:\s*dv|\s*dịch vụ|\s*xuất vé)?|phi)[:\s]*(\d+(?:[.,]\d+)?(?:tr\d*|k)|(?:\d{1,3}(?:[.,]\d{3})+))/i,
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
  const cccdMatch = raw.match(/(?:cccd|cmnd|căn cước|id)[:\s#-]*(\d{9,12})\b/i);
  const passportMatch = raw.match(/(?:hộ chiếu|ho chieu|passport|hc)[:\s#-]*([A-Z]\d{6,8})\b/i);
  const phoneMatch = raw.match(/(?:sđt|sdt|đt|dt|phone|zalo|liên hệ)[:\s#-]*((?:0|\+84)(?:[\s.-]?\d){8,10})(?=$|[\s,.;:!?()])/i)
    || raw.match(/(?<![\d])((?:\+84[\s.-]?|0)[35789](?:[\s.-]?\d){8})(?!\d)/);
  const dobMatch = raw.match(/(?:ns|sinh|ngày sinh|dob)[:\s#-]*(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/i);
  const ticketMatch = raw.match(/\b(\d{13})\b/);
  const passportExpiryMatch = raw.match(
    /(?:hết hạn|het han|hsd|exp(?:ire|iry)?)[:\s#-]*(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/i,
  );

  // Try to detect passenger name after "khách" / "hành khách" / "MR" / "MS" / "MRS" or uppercase 2-4 words
  const nameAfterKeyword = raw.match(
    /(?:hành khách|hanh khach|khách|khach|tên|ten|mr\.?|mrs\.?|ms\.?)[:\s]+([A-ZÀ-Ỹ][a-zà-ỹA-ZÀ-Ỹ]+(?:[\s,;&+]+[A-ZÀ-Ỹa-zà-ỹ]+){1,9})/i,
  );
  const uppercaseNameMatch = !nameAfterKeyword
    ? raw.match(/\b([A-Z]{2,}(?:\s+[A-Z]{2,}){1,4})\b/)
    : null;

  let extractedName = '';
  let nameList: string[] = [];
  if (nameAfterKeyword) {
    // A trailing 3-letter token followed by "-XXX" is the origin airport of the route, not part of the name
    const afterName = raw.slice((nameAfterKeyword.index ?? 0) + nameAfterKeyword[0].length);
    const nameCapture = /^\s*[-–→>]+\s*[A-Za-z]{3}\b/.test(afterName)
      ? nameAfterKeyword[1].replace(/\s+[A-Za-z]{3}$/, '')
      : nameAfterKeyword[1];
    // Stop before numbers or Vietnamese field keywords like CCCD, SĐT, ngày sinh, giá
    const rawSegment = nameCapture.split(
      /(?:^|\s)(?:cccd|cmnd|sdt|sđt|điện thoại|dien thoai|zalo|hc|passport|hộ chiếu|ho chieu|ns|ngày sinh|ngay sinh|sinh|dob|giá|gia|giảm|giam|đi|di|bay|từ|tu|về|ve|vé|ngày|ngay|đến|den|\d)(?=$|[\s:/.-])/i,
    )[0];
    // "A và B", "A, B", "A & B" → several passengers
    nameList = rawSegment
      .split(/\s+(?:và|va|and)\s+|\s*[,;&+]\s*/i)
      .map((part) => stripNameFillers(toUnsignedUpperName(part)))
      .filter((part) => part.split(' ').length >= 2 && part.split(' ').length <= 5);
    extractedName = nameList[0] || stripNameFillers(toUnsignedUpperName(rawSegment));
  } else if (uppercaseNameMatch) {
    const candidate = uppercaseNameMatch[1];
    if (!/\b(PNR|VND|VNĐ|HAN|SGN|DAD|LPQ|ECO|FLEX|LITE|DELUXE)\b/.test(candidate)) {
      extractedName = candidate;
    }
  }

  // Fallback DOB: any full date that is clearly a birth year (1930-2022) and differs from flight date
  let dob = dobMatch?.[1]?.replace(/-/g, '/');
  if (!dob) {
    const allDates = raw.match(/\b\d{1,2}[/-]\d{1,2}[/-](19\d{2}|20[01]\d|202[0-2])\b/g);
    if (allDates && allDates.length > 0) {
      dob = allDates[0].replace(/-/g, '/');
    }
  }

  if (extractedName || cccdMatch || passportMatch || phoneMatch || dob || ticketMatch) {
    passengers.push({
      name: extractedName || undefined,
      gender: inferGenderFromNameOrText(extractedName, nameAfterKeyword?.[0]),
      idNumber: cccdMatch?.[1],
      passportNumber: passportMatch?.[1]?.toUpperCase(),
      passportExpiry: passportExpiryMatch?.[1]?.replace(/-/g, '/'),
      dob,
      phone: phoneMatch?.[1],
      ticketNumber: ticketMatch?.[1],
    });
    filledFieldsCount += 1;
    // Extra names listed in the same message become additional passengers (identity fields stay on the first)
    nameList.slice(1).forEach((extraName) => {
      passengers.push({ name: extraName, gender: inferGenderFromNameOrText(extraName) });
      filledFieldsCount += 1;
    });
    if (passportMatch && !routeType) {
      routeType = 'international';
    }
  }

  if (requestedPassengerCount === 0 && passengers.length > 0) {
    requestedPassengerCount = passengers.length;
  }

  return {
    source: 'regex',
    documentKind: cccdMatch && !flightUpdates.flightNo ? 'cccd' : passportMatch && !flightUpdates.flightNo ? 'passport' : 'chat',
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

function normalizeGeminiPayload(
  raw: GeminiRawResponse,
  fallbackAirline: AirlineCode,
): SmartParseNormalizedResult {
  let filledFieldsCount = 0;
  const airline = normalizeAirlineCode(raw.airline);
  const effectiveAirline = airline || fallbackAirline;
  const cfg = AIRLINES[effectiveAirline];

  const flightUpdates: Partial<FlightInfo> = {};
  if (airline) {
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

  const f = raw.flight || {};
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
  } else if (origCode && AIRPORT_DICTIONARY[origCode]) {
    flightUpdates.originCity = AIRPORT_DICTIONARY[origCode][0];
    filledFieldsCount += 1;
  }
  if (f.destCity?.trim()) {
    flightUpdates.destCity = f.destCity.trim();
    filledFieldsCount += 1;
  } else if (destCode && AIRPORT_DICTIONARY[destCode]) {
    flightUpdates.destCity = AIRPORT_DICTIONARY[destCode][0];
    filledFieldsCount += 1;
  }

  if (f.originAirport?.trim()) {
    flightUpdates.originAirport = f.originAirport.trim();
    filledFieldsCount += 1;
  } else if (origCode && AIRPORT_DICTIONARY[origCode]) {
    flightUpdates.originAirport = AIRPORT_DICTIONARY[origCode][1];
    filledFieldsCount += 1;
  }
  if (f.destAirport?.trim()) {
    flightUpdates.destAirport = f.destAirport.trim();
    filledFieldsCount += 1;
  } else if (destCode && AIRPORT_DICTIONARY[destCode]) {
    flightUpdates.destAirport = AIRPORT_DICTIONARY[destCode][1];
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
    const cleanDate = f.date.trim();
    flightUpdates.date = /^\d{1,2}[/-]\d{1,2}/.test(cleanDate) ? `Ngày ${cleanDate}` : cleanDate;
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
      flightUpdates.baggageChecked = f.baggageChecked?.trim() || cfg.fareClasses[idx].checked;
      flightUpdates.baggageCarry = f.baggageCarry?.trim() || cfg.fareClasses[idx].carry;
      filledFieldsCount += 3;
    }
  }
  if (f.cabin?.trim() && !flightUpdates.cabin) {
    flightUpdates.cabin = f.cabin.trim();
    filledFieldsCount += 1;
  }
  if (f.baggageChecked?.trim() && !flightUpdates.baggageChecked) {
    flightUpdates.baggageChecked = f.baggageChecked.trim();
    filledFieldsCount += 1;
  }
  if (f.baggageCarry?.trim() && !flightUpdates.baggageCarry) {
    flightUpdates.baggageCarry = f.baggageCarry.trim();
    filledFieldsCount += 1;
  }

  let routeType: RouteType | undefined;
  if (raw.routeType === 'domestic' || raw.routeType === 'international') {
    routeType = raw.routeType;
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
        passportExpiry: p.passportExpiry?.trim() || undefined,
        dob: p.dob?.trim() || undefined,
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
  } | null;
  fallbackAirline: AirlineCode;
}

export async function runSmartQuickFillParse(
  input: SmartParseInput,
): Promise<SmartParseNormalizedResult> {
  const trimmedText = input.text.trim();
  const hasImage = Boolean(input.image?.data && input.image?.mimeType);

  try {
    const response = await fetch('/api/smart-parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: trimmedText,
        image: hasImage ? input.image : undefined,
        fallbackAirline: input.fallbackAirline,
      }),
    });

    if (response.ok) {
      const payload = (await response.json()) as { data?: GeminiRawResponse };
      if (payload?.data) {
        return normalizeGeminiPayload(payload.data, input.fallbackAirline);
      }
    } else {
      const errBody = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
      if (hasImage && !trimmedText) {
        throw new Error(
          errBody.error || 'Không thể đọc thông tin từ ảnh lúc này. Vui lòng thử lại.',
        );
      }
    }
  } catch (err) {
    if (hasImage && !trimmedText) {
      throw err instanceof Error
        ? err
        : new Error('Không thể đọc ảnh khi mất kết nối máy chủ AI.');
    }
  }

  // Offline / fallback smart regex parser for text
  return parseSmartTextOffline(trimmedText, input.fallbackAirline);
}
