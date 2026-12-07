// Step-by-step ticket entry for the Telegram bot: one question per message, then a review step.
// Pure state machine (no network, no Telegram types) so every rule is testable with npx tsx.
import { AIRLINES, AIRLINE_ORDER } from '../data/airlines';
import type { AirlineCode, AppMode, FlightSegment, Passenger, SmartParseNormalizedResult } from '../types/airline';
import { parseCurrency, parsePercentValue } from './formatters';
import {
  applyDefaultTerminals,
  boardingTimeFor,
  carrierChangePatch,
  carrierFromFlightNo,
  isInternationalLeg,
  segmentAirline,
} from './itinerary';
import { countPassengers, passengerTypeOf } from './passengers';
import {
  computeFlightDuration,
  findRouteFromPlaceNames,
  isValidCalendarSlashDate,
  normalizeSlashDate,
  parseVietnameseMoneyToken,
  resolveAirportMeta,
  toUnsignedUpperName,
} from './smartParser';
import { buildBookingFromParse, DraftBooking, emptyBooking, TICKET_MODE_BUTTONS } from './telegramFormat';

export interface WizardButton {
  label: string;
  /** Answer sent back as if typed. */
  value: string;
}

export interface WizardSession {
  mode: AppMode;
  booking: DraftBooking;
  stage: 'quickfill' | 'fields' | 'review';
  legCount: number | null;
  paxCount: number | null;
  /** Field keys the agent answered or skipped; they are not asked again unless edited. */
  answered: string[];
  /** Field keys to ask again, in order (from "Sửa"). */
  editQueue: string[];
}

export interface WizardQuestion {
  key: string;
  group: EditGroup;
  text: string;
  buttons: WizardButton[];
  optional: boolean;
}

export type EditGroup = 'flight' | 'booking' | 'passengers' | 'price' | 'boarding';

export const EDIT_GROUP_LABELS: Record<EditGroup, string> = {
  flight: 'Hãng & chuyến bay',
  booking: 'Mã đặt chỗ & hạn giữ chỗ',
  passengers: 'Hành khách',
  price: 'Giá vé',
  boarding: 'Ghế, cửa, giờ lên tàu',
};

export const SKIP_VALUE = '__skip__';
export const KEEP_VALUE = '__keep__';

interface FieldDef {
  key: string;
  group: EditGroup;
  prompt: string;
  optional?: boolean;
  buttons?: WizardButton[];
  /** Value already present (typed earlier or filled from a pasted message). */
  current: string;
  /** Applies one answer; returns an error message, or null when accepted. */
  apply: (session: WizardSession, input: string) => string | null;
}

const PRICED_MODES: AppMode[] = ['quote', 'confirm', 'invoice', 'eticket'];
const PRICE_REQUIRED: AppMode[] = ['quote', 'confirm', 'invoice'];
const LEG_NAMES = ['chặng đi', 'chặng về', 'chặng 3', 'chặng 4'];

export function startWizard(mode: AppMode, fallbackAirline: AirlineCode): WizardSession {
  return {
    mode,
    booking: emptyBooking(fallbackAirline),
    stage: 'quickfill',
    legCount: null,
    paxCount: null,
    answered: [],
    editQueue: [],
  };
}

/** Prefills from a pasted message or photo; only the fields still missing are asked afterwards. */
export function prefillFromParse(
  session: WizardSession,
  result: SmartParseNormalizedResult,
): WizardSession {
  const booking = buildBookingFromParse(result, session.booking.airlineCode);
  const legs = booking.flight.segments.filter((leg) => leg.flightNo || leg.originCode);
  const answered = new Set(session.answered);
  if (result.airline) answered.add('airline');
  const statedCounts =
    result.pricingUpdates.adultCount !== undefined ||
    result.pricingUpdates.childCount !== undefined ||
    result.pricingUpdates.infantCount !== undefined;
  if (statedCounts || booking.passengers.length > 0) answered.add('paxMix');
  booking.passengers.forEach((p, index) => {
    if (p.name) answered.add(`pax${index}.gender`);
  });
  let passengers = booking.passengers;
  // The ticket type is chosen after quick fill, so blank passengers are kept here and dropped by
  // chooseMode when the agent picks a quote.
  if (passengers.length === 0 && result.requestedPassengerCount > 0) {
    passengers = Array.from({ length: result.requestedPassengerCount }, (_, i) => blankPassenger(i));
  }
  return {
    ...session,
    booking: { ...booking, passengers, flight: { ...booking.flight, segments: legs } },
    stage: 'fields',
    legCount: legs.length > 0 ? legs.length : null,
    paxCount: passengers.length > 0 ? passengers.length : null,
    answered: Array.from(answered),
  };
}

export function skipQuickFill(session: WizardSession): WizardSession {
  return { ...session, stage: 'fields' };
}

/** Copies text fields of `extra` into `base` only where `base` is still empty. */
function fillEmpty<T extends object>(base: T, extra: T): T {
  const out = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(extra)) {
    const current = out[key];
    const empty = current === undefined || current === null || (typeof current === 'string' && !current.trim());
    if (empty && typeof value === 'string' && value.trim()) out[key] = value;
  }
  return out as T;
}

const hasLegData = (leg: FlightSegment) => Boolean(leg.flightNo || leg.originCode || leg.destCode);
const sameDoc = (a: string, b: string) => Boolean(a.trim()) && a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * Adds a further pasted message or photo (e.g. one passenger's ID card) to what was entered.
 * Only empty fields are filled: nothing the agent typed or a previous paste filled is overwritten.
 * Passengers are matched by name or document number, legs by flight number or route; otherwise the
 * data goes into the first blank slot, or is appended.
 */
export function mergeParse(session: WizardSession, result: SmartParseNormalizedResult): WizardSession {
  if (session.stage === 'quickfill') return prefillFromParse(session, result);
  const incoming = buildBookingFromParse(result, session.booking.airlineCode);
  const current = session.booking;
  const answered = new Set(session.answered);

  let airlineCode = current.airlineCode;
  if (result.airline && !answered.has('airline')) {
    airlineCode = result.airline;
    answered.add('airline');
  }

  const segments = [...current.flight.segments];
  incoming.flight.segments.filter(hasLegData).forEach((leg, index) => {
    let target = segments.findIndex(
      (s) =>
        (leg.flightNo && s.flightNo.toUpperCase() === leg.flightNo.toUpperCase()) ||
        (leg.originCode && s.originCode === leg.originCode && s.destCode === leg.destCode),
    );
    if (target < 0 && segments[index] && !hasLegData(segments[index])) target = index;
    if (target < 0) target = segments.findIndex((s) => !hasLegData(s));
    if (target >= 0) segments[target] = fillEmpty(segments[target], leg);
    else if (segments.length < LEG_NAMES.length) segments.push(leg);
  });

  const passengers = [...current.passengers];
  incoming.passengers.forEach((p) => {
    const name = toUnsignedUpperName(p.name);
    let target = passengers.findIndex(
      (q) =>
        (name && toUnsignedUpperName(q.name) === name) ||
        sameDoc(q.idNumber, p.idNumber) ||
        sameDoc(q.passportNumber, p.passportNumber),
    );
    if (target < 0) target = passengers.findIndex((q) => !q.name.trim());
    if (target >= 0) {
      const wasBlank = !passengers[target].name.trim();
      passengers[target] = { ...fillEmpty(passengers[target], p), gender: wasBlank ? p.gender : passengers[target].gender };
      if (wasBlank && p.name) answered.add(`pax${target}.gender`);
    } else if (passengers.length < 9) {
      passengers.push({ ...p, id: `tg-${passengers.length + 1}` });
      if (p.name) answered.add(`pax${passengers.length - 1}.gender`);
    }
  });

  let pricing = current.pricing;
  const extra = incoming.pricing;
  if (!parseCurrency(pricing.basePrice) && !parseCurrency(pricing.totalFare || '')) {
    pricing = { ...pricing, basePrice: extra.basePrice, totalFare: extra.totalFare };
  }
  if (!parseCurrency(pricing.serviceFee) && parseCurrency(extra.serviceFee)) pricing = { ...pricing, serviceFee: extra.serviceFee };
  if (!parseCurrency(pricing.discountVal) && parseCurrency(extra.discountVal)) {
    pricing = { ...pricing, discountType: extra.discountType, discountVal: extra.discountVal };
  }
  const statedCounts =
    result.pricingUpdates.adultCount !== undefined ||
    result.pricingUpdates.childCount !== undefined ||
    result.pricingUpdates.infantCount !== undefined;
  if (statedCounts && !answered.has('paxMix')) {
    pricing = { ...pricing, adultCount: extra.adultCount, childCount: extra.childCount, infantCount: extra.infantCount };
    answered.add('paxMix');
  }

  return finalize({
    ...session,
    booking: {
      ...current,
      airlineCode,
      flight: fillEmpty({ ...current.flight, segments }, { ...incoming.flight, segments }),
      passengers,
      pricing,
    },
    stage: 'fields',
    legCount: segments.length > 0 ? segments.length : null,
    paxCount: passengers.length > 0 ? passengers.length : null,
    answered: Array.from(answered),
  });
}

/**
 * Sets the ticket type, after quick fill or from the review ("Đổi loại phiếu"); entered data is kept.
 * A quote lists no passengers, so passengers without a name are dropped (the mix stays in pricing).
 */
export function chooseMode(session: WizardSession, mode: AppMode): WizardSession {
  let { booking, paxCount } = session;
  if (mode === 'quote') {
    const named = booking.passengers.filter((p) => p.name.trim());
    booking = { ...booking, passengers: named };
    paxCount = named.length > 0 ? named.length : null;
  }
  return { ...session, mode, booking, paxCount, stage: 'fields' };
}

function blankPassenger(index: number): Passenger {
  return {
    id: `tg-${index + 1}`,
    name: '',
    gender: 'Nam',
    idNumber: '',
    passportNumber: '',
    passportExpiry: '',
    dob: '',
    phone: '',
    ticketNumber: '',
  };
}

function blankSegment(): FlightSegment {
  return {
    originCity: '',
    destCity: '',
    originCode: '',
    destCode: '',
    depTime: '',
    arrTime: '',
    date: '',
    duration: '',
    flightNo: '',
    originAirport: '',
    destAirport: '',
    aircraft: '',
    cabin: '',
    baggageChecked: '',
    baggageCarry: '',
  };
}

// ---------- answer parsers ----------

/** "25/12/2026", "25-12-2026", or "25/12" (next occurrence of that day, counted from `today`). */
export function parseFlightDateInput(raw: string, today = new Date()): string | null {
  const text = raw.trim();
  const full = normalizeSlashDate(text);
  if (isValidCalendarSlashDate(full)) return full;
  const short = text.match(/^(\d{1,2})[/-](\d{1,2})$/);
  if (!short) return null;
  const day = Number(short[1]);
  const month = Number(short[2]);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  for (const year of [today.getFullYear(), today.getFullYear() + 1]) {
    const candidate = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
    if (isValidCalendarSlashDate(candidate) && new Date(year, month - 1, day) >= start) return candidate;
  }
  return null;
}

/** "06:00-08:10", "6h 8h10", "0600 0810". */
export function parseTimeRangeInput(raw: string): [string, string] | null {
  const times = Array.from(raw.matchAll(/(\d{1,2})\s*[:hH.]?\s*(\d{2})?/g))
    .map((m) => [Number(m[1]), Number(m[2] ?? 0)] as const)
    .filter(([h, m]) => h <= 23 && m <= 59);
  if (times.length !== 2) return null;
  const fmt = ([h, m]: readonly [number, number]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return [fmt(times[0]), fmt(times[1])];
}

/** "SGN-HAN", "sgn han", or place names "Sài Gòn - Hà Nội". */
export function parseRouteInput(raw: string): [string, string] | null {
  const codes = raw.toUpperCase().match(/\b[A-Z]{3}\b/g);
  if (codes && codes.length === 2 && codes[0] !== codes[1]) return [codes[0], codes[1]];
  return findRouteFromPlaceNames(raw);
}

export function parseMoneyInput(raw: string): number {
  const compact = raw.trim().toLowerCase().replace(/\s*(vnđ|vnd|đồng|dong|đ)\s*$/i, '');
  return parseVietnameseMoneyToken(compact) || parseCurrency(compact);
}

// ---------- field list ----------

function legField(session: WizardSession, index: number): FieldDef[] {
  const leg = session.booking.flight.segments[index] ?? blankSegment();
  const name = LEG_NAMES[index] ?? `chặng ${index + 1}`;
  const legCarrier = segmentAirline(leg, session.booking.airlineCode);
  const updateLeg = (s: WizardSession, patch: Partial<FlightSegment>) => {
    const segments = [...s.booking.flight.segments];
    segments[index] = { ...(segments[index] ?? blankSegment()), ...patch };
    s.booking = { ...s.booking, flight: { ...s.booking.flight, segments } };
  };
  const previous = index > 0 ? session.booking.flight.segments[index - 1] : undefined;
  const reverseRoute = previous?.originCode && previous.destCode ? `${previous.destCode}-${previous.originCode}` : '';
  const fares = AIRLINES[legCarrier].fareClasses;

  return [
    {
      key: `leg${index}.flightNo`,
      group: 'flight',
      prompt: `Số hiệu chuyến bay ${name}? (vd ${AIRLINES[legCarrier].iata}${index === 0 ? '132' : '141'})`,
      current: leg.flightNo,
      apply: (s, input) => {
        const typed = input.toUpperCase().replace(/\s+/g, '');
        // Digits only ("132") take the airline already chosen for this leg.
        const flightNo = /^\d{1,4}$/.test(typed) ? `${AIRLINES[legCarrier].iata}${typed}` : typed;
        if (!/^([A-Z]{2}|[A-Z]\d|\d[A-Z])\d{1,4}$/.test(flightNo)) {
          return 'Số hiệu chuyến bay gồm mã hãng 2 ký tự và 1–4 chữ số, vd VJ132.';
        }
        // A default terminal follows the new airline (SGN T1 for Vietjet, T3 for Vietnam Airlines).
        const current = s.booking.flight.segments[index] ?? blankSegment();
        const retarget = carrierChangePatch(current, flightNo, s.booking.airlineCode);
        updateLeg(s, {
          flightNo,
          originAirport: retarget.originAirport ?? current.originAirport,
          destAirport: retarget.destAirport ?? current.destAirport,
        });
        // The flight number names the operating airline; leg 1 sets the booking airline.
        const carrier = carrierFromFlightNo(flightNo);
        if (index === 0 && carrier) s.booking = { ...s.booking, airlineCode: carrier };
        return null;
      },
    },
    {
      key: `leg${index}.route`,
      group: 'flight',
      prompt: `Hành trình ${name}? (vd SGN-HAN hoặc "Sài Gòn - Hà Nội")`,
      buttons: reverseRoute ? [{ label: `${reverseRoute} (chiều ngược lại)`, value: reverseRoute }] : undefined,
      current: leg.originCode && leg.destCode ? `${leg.originCode}-${leg.destCode}` : '',
      apply: (s, input) => {
        const route = parseRouteInput(input);
        if (!route) return 'Chưa nhận ra hành trình. Nhập 2 mã sân bay, vd SGN-HAN.';
        const [originCity, originAirport] = resolveAirportMeta(route[0]);
        const [destCity, destAirport] = resolveAirportMeta(route[1]);
        updateLeg(s, { originCode: route[0], destCode: route[1], originCity, destCity, originAirport, destAirport });
        return null;
      },
    },
    {
      key: `leg${index}.date`,
      group: 'flight',
      prompt: `Ngày bay ${name}? (vd 25/12/2026 hoặc 25/12)`,
      current: leg.date,
      apply: (s, input) => {
        const date = parseFlightDateInput(input);
        if (!date) return 'Ngày chưa hợp lệ. Nhập theo dạng ngày/tháng/năm, vd 25/12/2026.';
        updateLeg(s, { date });
        return null;
      },
    },
    {
      key: `leg${index}.time`,
      group: 'flight',
      prompt: `Giờ cất cánh - giờ hạ cánh ${name}? (vd 06:00-08:10)`,
      current: leg.depTime && leg.arrTime ? `${leg.depTime}-${leg.arrTime}` : '',
      apply: (s, input) => {
        const range = parseTimeRangeInput(input);
        if (!range) return 'Nhập 2 mốc giờ, vd 06:00-08:10.';
        updateLeg(s, { depTime: range[0], arrTime: range[1], duration: computeFlightDuration(range[0], range[1]) ?? '' });
        return null;
      },
    },
    {
      key: `leg${index}.cabin`,
      group: 'flight',
      prompt: `Hạng vé ${name} (${AIRLINES[legCarrier].name})? Chọn bên dưới hoặc gõ tên hạng.`,
      buttons: fares.map((fare, fareIndex) => ({ label: fare.label, value: `#fare${fareIndex}` })),
      current: leg.cabin,
      apply: (s, input) => {
        const preset = /^#fare(\d+)$/.exec(input);
        const fare = preset ? fares[Number(preset[1])] : undefined;
        if (fare) {
          updateLeg(s, { cabin: fare.cabin, baggageChecked: fare.checked, baggageCarry: fare.carry });
        } else {
          if (input.trim().length < 2) return 'Chọn một hạng vé hoặc gõ tên hạng.';
          updateLeg(s, { cabin: input.trim() });
        }
        return null;
      },
    },
  ];
}

function passengerFields(session: WizardSession, index: number): FieldDef[] {
  const { mode, booking } = session;
  const p = booking.passengers[index] ?? blankPassenger(index);
  const n = index + 1;
  const isIntl = booking.flight.segments.some(isInternationalLeg) || booking.routeType === 'international';
  const isInvoice = mode === 'invoice';
  const adult = passengerTypeOf(p, booking.flight.segments[0]?.date) === 'adult';
  const update = (s: WizardSession, patch: Partial<Passenger>) => {
    const passengers = [...s.booking.passengers];
    passengers[index] = { ...(passengers[index] ?? blankPassenger(index)), ...patch };
    s.booking = { ...s.booking, passengers };
  };
  const fields: FieldDef[] = [
    {
      key: `pax${index}.name`,
      group: 'passengers',
      prompt: `Họ tên hành khách ${n}? (có dấu hay không dấu đều được)`,
      current: p.name,
      apply: (s, input) => {
        const name = toUnsignedUpperName(input).replace(/\s+/g, ' ').trim();
        if (name.split(' ').length < 2) return 'Nhập đủ họ và tên, vd NGUYEN VAN AN.';
        update(s, { name });
        return null;
      },
    },
    {
      key: `pax${index}.gender`,
      group: 'passengers',
      prompt: `Giới tính hành khách ${n}?`,
      buttons: [
        { label: 'Nam', value: 'Nam' },
        { label: 'Nữ', value: 'Nữ' },
      ],
      current: '',
      apply: (s, input) => {
        const value = input.trim().toLowerCase();
        const gender = /^(nam|mr|mstr|m)$/.test(value) ? 'Nam' : /^(nữ|nu|ms|mrs|miss|f)$/.test(value) ? 'Nữ' : null;
        if (!gender) return 'Chọn Nam hoặc Nữ.';
        update(s, { gender });
        return null;
      },
    },
    {
      key: `pax${index}.dob`,
      group: 'passengers',
      prompt: `Ngày sinh hành khách ${n}? (dd/mm/yyyy, bắt buộc với trẻ em và em bé)`,
      optional: isInvoice,
      current: p.dob,
      apply: (s, input) => {
        const dob = normalizeSlashDate(input);
        if (!isValidCalendarSlashDate(dob)) return 'Ngày sinh chưa hợp lệ, vd 14/04/1985.';
        update(s, { dob });
        return null;
      },
    },
    {
      key: `pax${index}.doc`,
      group: 'passengers',
      prompt: isIntl
        ? `Số hộ chiếu hành khách ${n}?`
        : adult
          ? `Số CCCD hành khách ${n}? (12 số)`
          : `Số giấy tờ của hành khách ${n}? (CCCD hoặc số giấy khai sinh)`,
      optional: isInvoice,
      current: isIntl ? p.passportNumber : p.idNumber,
      apply: (s, input) => {
        const value = input.trim().toUpperCase().replace(/\s+/g, '');
        if (isIntl) {
          if (!/^[A-Z0-9]{6,9}$/.test(value)) return 'Số hộ chiếu gồm 6–9 chữ hoặc số, vd C8912345.';
          update(s, { passportNumber: value });
        } else {
          if (adult && !/^(\d{9}|\d{12})$/.test(value)) return 'Số CCCD gồm 12 chữ số (CMND cũ 9 số).';
          if (value.length < 3) return 'Số giấy tờ quá ngắn.';
          update(s, { idNumber: value });
        }
        return null;
      },
    },
  ];
  if (isIntl) {
    fields.push({
      key: `pax${index}.passportExpiry`,
      group: 'passengers',
      prompt: `Ngày hết hạn hộ chiếu hành khách ${n}?`,
      optional: true,
      current: p.passportExpiry,
      apply: (s, input) => {
        const expiry = normalizeSlashDate(input);
        if (!isValidCalendarSlashDate(expiry)) return 'Ngày chưa hợp lệ, vd 15/08/2031.';
        update(s, { passportExpiry: expiry });
        return null;
      },
    });
  }
  const firstPhone = booking.passengers[0]?.phone;
  fields.push({
    key: `pax${index}.phone`,
    group: 'passengers',
    prompt: `Số điện thoại hành khách ${n}?`,
    optional: isInvoice,
    buttons: index > 0 && firstPhone ? [{ label: `Giống khách 1 (${firstPhone})`, value: firstPhone }] : undefined,
    current: p.phone,
    apply: (s, input) => {
      const digits = input.replace(/[^\d+]/g, '');
      if (!/^(\+?84|0)\d{8,10}$/.test(digits)) return 'Số điện thoại chưa hợp lệ, vd 0904 222 888.';
      update(s, { phone: input.trim() });
      return null;
    },
  });
  if (mode === 'eticket' || mode === 'boarding' || mode === 'invoice') {
    fields.push({
      key: `pax${index}.ticket`,
      group: 'passengers',
      prompt: `Số vé điện tử 13 số của hành khách ${n}?`,
      optional: true,
      current: p.ticketNumber,
      apply: (s, input) => {
        const ticketNumber = input.replace(/\D/g, '');
        if (ticketNumber.length !== 13) return 'Số vé gồm đúng 13 chữ số.';
        update(s, { ticketNumber });
        return null;
      },
    });
  }
  return fields;
}

function buildFields(session: WizardSession): FieldDef[] {
  const { mode, booking } = session;
  const fields: FieldDef[] = [
    {
      key: 'airline',
      group: 'flight',
      prompt: 'Hãng bay?',
      buttons: AIRLINE_ORDER.map((code) => ({ label: AIRLINES[code].name, value: code })),
      current: '',
      apply: (s, input) => {
        const code = AIRLINE_ORDER.find((c) => c === input.trim().toUpperCase());
        if (!code) return 'Chọn một hãng ở các nút bên dưới.';
        s.booking = { ...s.booking, airlineCode: code };
        return null;
      },
    },
    {
      key: 'legs',
      group: 'flight',
      prompt: 'Một chiều hay khứ hồi?',
      buttons: [
        { label: 'Một chiều', value: '1' },
        { label: 'Khứ hồi', value: '2' },
      ],
      current: session.legCount ? String(session.legCount) : '',
      apply: (s, input) => {
        const count = /^(1|một chiều|mot chieu)$/i.test(input.trim()) ? 1 : /^(2|khứ hồi|khu hoi)$/i.test(input.trim()) ? 2 : 0;
        if (!count) return 'Chọn Một chiều hoặc Khứ hồi.';
        const segments = s.booking.flight.segments.slice(0, count);
        while (segments.length < count) segments.push(blankSegment());
        s.legCount = count;
        s.booking = { ...s.booking, flight: { ...s.booking.flight, segments } };
        return null;
      },
    },
  ];
  for (let i = 0; i < (session.legCount ?? 0); i += 1) fields.push(...legField(session, i));

  if (mode !== 'quote') {
    fields.push({
      key: 'pnr',
      group: 'booking',
      prompt: 'Mã đặt chỗ (PNR)? (6 ký tự, vd D3C6W6)',
      current: booking.flight.pnr,
      apply: (s, input) => {
        const pnr = input.trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(pnr)) return 'Mã đặt chỗ gồm đúng 6 ký tự chữ hoặc số.';
        s.booking = { ...s.booking, flight: { ...s.booking.flight, pnr } };
        return null;
      },
    });
  }
  if (mode === 'confirm' || mode === 'pnr') {
    fields.push({
      key: 'timeLimit',
      group: 'booking',
      prompt: 'Hạn giữ chỗ / hạn thanh toán? (vd "18:00 24/12/2026")',
      optional: true,
      current: booking.flight.timeLimit,
      apply: (s, input) => {
        if (input.trim().length < 4) return 'Nhập giờ và ngày, vd 18:00 24/12/2026.';
        const value = /^trước/i.test(input.trim()) ? input.trim() : `Trước ${input.trim()}`;
        s.booking = { ...s.booking, flight: { ...s.booking.flight, timeLimit: value } };
        return null;
      },
    });
  }

  if (mode === 'quote') {
    fields.push({
      key: 'paxMix',
      group: 'passengers',
      prompt: 'Số khách: người lớn, trẻ em, em bé? (vd "2 1 0" = 2 người lớn, 1 trẻ em)',
      current: '',
      buttons: [
        { label: '1 người lớn', value: '1 0 0' },
        { label: '2 người lớn', value: '2 0 0' },
      ],
      apply: (s, input) => {
        const nums = (input.match(/\d+/g) ?? []).map(Number);
        const [a = 0, c = 0, i = 0] = nums;
        if (a < 1 || a + c + i > 9) return 'Cần ít nhất 1 người lớn và tối đa 9 khách, vd "2 1 0".';
        if (i > a) return 'Mỗi em bé cần đi kèm một người lớn.';
        s.booking = { ...s.booking, pricing: { ...s.booking.pricing, adultCount: a, childCount: c, infantCount: i } };
        return null;
      },
    });
  } else {
    fields.push({
      key: 'paxCount',
      group: 'passengers',
      prompt: 'Số hành khách? (1–9)',
      buttons: [1, 2, 3, 4].map((n) => ({ label: String(n), value: String(n) })),
      current: session.paxCount ? String(session.paxCount) : '',
      apply: (s, input) => {
        const count = Number(input.trim());
        if (!Number.isInteger(count) || count < 1 || count > 9) return 'Nhập số từ 1 đến 9.';
        const passengers = s.booking.passengers.slice(0, count);
        while (passengers.length < count) passengers.push(blankPassenger(passengers.length));
        s.paxCount = count;
        s.booking = { ...s.booking, passengers };
        return null;
      },
    });
    for (let i = 0; i < (session.paxCount ?? 0); i += 1) fields.push(...passengerFields(session, i));
  }

  if (PRICED_MODES.includes(mode)) {
    const price = parseCurrency(booking.pricing.basePrice) || parseCurrency(booking.pricing.totalFare || '');
    fields.push(
      {
        key: 'price',
        group: 'price',
        prompt:
          'Giá vé một người lớn (đã gồm thuế phí)? Vd 4.300.000 hoặc 4tr3.\nNếu chỉ có tổng cả đoàn, gõ "tổng 11.620.000".',
        optional: !PRICE_REQUIRED.includes(mode),
        current: price ? String(price) : '',
        apply: (s, input) => {
          const isTotal = /^\s*(tổng|tong)/i.test(input);
          const amount = parseMoneyInput(input.replace(/^\s*(tổng|tong)\s*:?/i, ''));
          if (amount < 10_000) return 'Giá chưa hợp lệ, vd 4.300.000 hoặc 4tr3.';
          s.booking = {
            ...s.booking,
            pricing: isTotal
              ? { ...s.booking.pricing, totalFare: String(amount), basePrice: '' }
              : { ...s.booking.pricing, basePrice: String(amount), totalFare: '' },
          };
          return null;
        },
      },
      {
        key: 'serviceFee',
        group: 'price',
        prompt: 'Phí dịch vụ xuất vé (tổng)? Vd 100k.',
        optional: true,
        current: parseCurrency(booking.pricing.serviceFee) ? booking.pricing.serviceFee : '',
        apply: (s, input) => {
          const fee = parseMoneyInput(input);
          if (fee <= 0) return 'Phí chưa hợp lệ, vd 100k.';
          s.booking = { ...s.booking, pricing: { ...s.booking.pricing, serviceFee: String(fee) } };
          return null;
        },
      },
      {
        key: 'discount',
        group: 'price',
        prompt: 'Giảm giá? Vd 250k hoặc 10%.',
        optional: true,
        current: parseCurrency(booking.pricing.discountVal) ? booking.pricing.discountVal : '',
        apply: (s, input) => {
          if (/%/.test(input)) {
            const percent = parsePercentValue(input.replace('%', ''));
            if (!(percent > 0 && percent <= 100)) return 'Phần trăm từ 0 đến 100, vd 10% hoặc 12,5%.';
            s.booking = { ...s.booking, pricing: { ...s.booking.pricing, discountType: 'percent', discountVal: String(percent) } };
          } else {
            const amount = parseMoneyInput(input);
            if (amount <= 0) return 'Số tiền giảm chưa hợp lệ, vd 250k.';
            s.booking = { ...s.booking, pricing: { ...s.booking.pricing, discountType: 'amount', discountVal: String(amount) } };
          }
          return null;
        },
      },
    );
  }

  if (mode === 'boarding') {
    const first = booking.flight.segments[0];
    const auto = first ? boardingTimeFor(first.depTime, isInternationalLeg(first)) : '';
    const bp = booking.boardingPass;
    const setBp = (s: WizardSession, patch: Partial<DraftBooking['boardingPass']>) => {
      s.booking = { ...s.booking, boardingPass: { ...s.booking.boardingPass, ...patch } };
    };
    fields.push(
      {
        key: 'bp.seat',
        group: 'boarding',
        prompt: 'Số ghế? (vd 12A)',
        optional: true,
        current: bp.seatNumber,
        apply: (s, input) => {
          const seat = input.trim().toUpperCase();
          if (!/^\d{1,2}[A-K]$/.test(seat)) return 'Số ghế gồm số hàng và chữ ghế, vd 12A.';
          setBp(s, { seatNumber: seat });
          return null;
        },
      },
      {
        key: 'bp.gate',
        group: 'boarding',
        prompt: 'Cửa ra máy bay? (vd 5 hoặc A12)',
        optional: true,
        current: bp.boardingGate,
        apply: (s, input) => {
          const gate = input.trim().toUpperCase();
          if (!/^[A-Z]?\d{1,3}[A-Z]?$/.test(gate)) return 'Cửa ra máy bay chưa hợp lệ, vd 5 hoặc A12.';
          setBp(s, { boardingGate: gate });
          return null;
        },
      },
      {
        key: 'bp.time',
        group: 'boarding',
        prompt: 'Giờ lên tàu bay?',
        optional: true,
        buttons: auto ? [{ label: `${auto} (tự tính)`, value: auto }] : undefined,
        current: bp.boardingTime,
        apply: (s, input) => {
          const range = parseTimeRangeInput(`${input} 00:00`);
          if (!range) return 'Nhập giờ, vd 05:20.';
          setBp(s, { boardingTime: range[0] });
          return null;
        },
      },
    );
  }
  return fields;
}

/** The next question, or null when everything needed is filled (go to review). */
export function nextQuestion(session: WizardSession): WizardQuestion | null {
  if (session.stage !== 'fields') return null;
  const fields = buildFields(session);
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const editing = session.editQueue.map((key) => byKey.get(key)).find(Boolean);
  const field =
    editing ?? fields.find((f) => !session.answered.includes(f.key) && !f.current);
  if (!field) return null;
  const buttons = [...(field.buttons ?? [])];
  if (editing && field.current) buttons.push({ label: `Giữ nguyên (${field.current})`, value: KEEP_VALUE });
  if (field.optional) buttons.push({ label: 'Bỏ qua', value: SKIP_VALUE });
  return {
    key: field.key,
    group: field.group,
    text: field.prompt,
    buttons,
    optional: Boolean(field.optional),
  };
}

/** Applies the agent's answer to the question `key`; returns the next session or an error to show. */
export function answerQuestion(
  session: WizardSession,
  key: string,
  input: string,
): { session: WizardSession; error?: string } {
  const field = buildFields(session).find((f) => f.key === key);
  if (!field) return { session, error: 'Câu hỏi này đã cũ, vui lòng trả lời câu hỏi mới nhất.' };
  const next: WizardSession = { ...session, editQueue: session.editQueue.filter((k) => k !== key) };
  const markAnswered = (s: WizardSession) => (s.answered.includes(key) ? s.answered : [...s.answered, key]);

  if (input === KEEP_VALUE || (input === SKIP_VALUE && field.optional)) {
    next.answered = markAnswered(next);
    return { session: finalize(next) };
  }
  if (input === SKIP_VALUE) return { session, error: 'Mục này bắt buộc, không bỏ qua được.' };

  const error = field.apply(next, input);
  if (error) return { session, error };
  next.answered = markAnswered(next);
  return { session: finalize(next) };
}

/** Derived values kept in step with the answers: default terminals, route type, priced head count. */
function finalize(session: WizardSession): WizardSession {
  const { booking } = session;
  const segments = booking.flight.segments.map((leg) =>
    leg.originCode && leg.destCode ? applyDefaultTerminals(leg, booking.airlineCode) : leg,
  );
  const first = segments[0];
  const flight = first ? { ...booking.flight, ...first, segments } : { ...booking.flight, segments };
  const routeType = segments.some((leg) => leg.originCode && isInternationalLeg(leg)) ? 'international' : 'domestic';
  const pricing =
    session.mode === 'quote' || booking.passengers.length === 0
      ? booking.pricing
      : { ...booking.pricing, ...countPassengers(booking.passengers, first?.date) };
  const done = !nextQuestion({ ...session, booking: { ...booking, flight, routeType, pricing } });
  return {
    ...session,
    booking: { ...booking, flight, routeType, pricing },
    stage: done ? 'review' : 'fields',
  };
}

/** "Sửa": ask every field of one group again, showing the current value with a keep button. */
export function startEdit(session: WizardSession, group: EditGroup): WizardSession {
  const keys = buildFields(session)
    .filter((field) => field.group === group)
    .map((field) => field.key);
  return { ...session, stage: 'fields', editQueue: keys };
}

/** Groups offered by "Sửa" for this document type. */
export function editGroupsFor(mode: AppMode): EditGroup[] {
  const groups: EditGroup[] = ['flight'];
  if (mode !== 'quote') groups.push('booking');
  groups.push('passengers');
  if (PRICED_MODES.includes(mode)) groups.push('price');
  if (mode === 'boarding') groups.push('boarding');
  return groups;
}

export function modeLabel(mode: AppMode): string {
  return TICKET_MODE_BUTTONS.find((item) => item.mode === mode)?.label ?? mode;
}

/** Ticket images show prices only where the document needs them (e-ticket shows them when entered). */
export function showPriceFor(mode: AppMode, booking: DraftBooking): boolean {
  if (mode === 'quote' || mode === 'confirm' || mode === 'invoice') return true;
  if (mode === 'eticket') return Boolean(parseCurrency(booking.pricing.basePrice) || parseCurrency(booking.pricing.totalFare || ''));
  return false;
}
