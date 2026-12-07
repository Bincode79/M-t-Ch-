// Telegram bot messages. Pure functions (no network, no storage) so they run in Node and in tests.
import { AIRLINES, INITIAL_FLIGHT_INFO, INITIAL_PRICING } from '../data/airlines';
import type {
  AgencyConfig,
  AirlineCode,
  AppMode,
  BoardingPassInfo,
  FlightInfo,
  Passenger,
  PricingInfo,
  RouteType,
  SmartParseNormalizedResult,
} from '../types/airline';
import { formatCurrency, maskDocumentNumber, maskPhoneNumber, parseCurrency } from './formatters';
import { isInternationalLeg, segmentAirline } from './itinerary';
import { assignTypesFromCounts, countPassengers, passengerTitle, passengerTypeOf } from './passengers';
import { computePriceBreakdown } from './payment';
import { effectiveSegments, segmentFromFlight, segmentLabel } from './segments';

/** Telegram rejects messages over 4096 characters; keep a margin for the part counter. */
export const TELEGRAM_MESSAGE_LIMIT = 3900;

export const TICKET_MODE_BUTTONS: Array<{ mode: AppMode; label: string }> = [
  { mode: 'quote', label: 'Báo giá' },
  { mode: 'confirm', label: 'Xác nhận đặt vé' },
  { mode: 'pnr', label: 'Mã đặt chỗ' },
  { mode: 'eticket', label: 'Vé điện tử' },
  { mode: 'boarding', label: 'Thẻ lên máy bay' },
  { mode: 'invoice', label: 'Hóa đơn' },
];

export function isTicketMode(value: string): value is AppMode {
  return TICKET_MODE_BUTTONS.some((item) => item.mode === value);
}

/** "123, -456 ;789" -> {"123", "-456", "789"}. Group chats have negative ids. */
export function parseAllowedChatIds(raw?: string): Set<string> {
  return new Set(
    (raw || '')
      .split(/[\s,;]+/)
      .map((item) => item.trim())
      .filter((item) => /^-?\d+$/.test(item)),
  );
}

export interface DraftBooking {
  airlineCode: AirlineCode;
  routeType: RouteType;
  flight: FlightInfo;
  passengers: Passenger[];
  pricing: PricingInfo;
  boardingPass: BoardingPassInfo;
}

/** What the server hands the headless "?render=" page to draw one ticket. */
export interface TicketRenderPayload {
  mode: AppMode;
  booking: DraftBooking;
  agency: AgencyConfig;
  showPrice: boolean;
}

export const BLANK_FLIGHT: FlightInfo = {
  ...INITIAL_FLIGHT_INFO,
  pnr: '',
  timeLimit: '',
  segments: [],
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
  qrCustomData: '',
};

export const BLANK_PRICING: PricingInfo = {
  ...INITIAL_PRICING,
  basePrice: '',
  discountVal: '0',
  addOns: INITIAL_PRICING.addOns.map((item) => ({ ...item, selected: false })),
};

export function emptyBooking(airlineCode: AirlineCode): DraftBooking {
  return {
    airlineCode,
    routeType: 'domestic',
    flight: { ...BLANK_FLIGHT },
    passengers: [],
    pricing: { ...BLANK_PRICING },
    boardingPass: { seatNumber: '', boardingGate: '', boardingTime: '' },
  };
}

/**
 * Builds a whole booking from one parse result, starting from blank fields (never the demo
 * booking), so a field the message did not mention stays empty instead of showing sample data.
 */
export function buildBookingFromParse(result: SmartParseNormalizedResult, fallbackAirline: AirlineCode): DraftBooking {
  const airlineCode = result.airline ?? fallbackAirline;
  const merged: FlightInfo = { ...BLANK_FLIGHT, ...result.flightUpdates };
  const segments = merged.segments?.length ? merged.segments : [segmentFromFlight(merged)];
  const flight: FlightInfo = { ...merged, ...segments[0], segments };

  const parsedPassengers: Passenger[] = result.passengers.map((p, index) => ({
    id: `tg-${index + 1}`,
    name: (p.name || '').trim().toUpperCase(),
    gender: p.gender ?? 'Nam',
    idNumber: p.idNumber || '',
    passportNumber: p.passportNumber || '',
    passportExpiry: p.passportExpiry || '',
    dob: p.dob || '',
    phone: p.phone || '',
    ticketNumber: p.ticketNumber || '',
  }));

  const updates = result.pricingUpdates;
  const statedCounts = updates.adultCount !== undefined || updates.childCount !== undefined || updates.infantCount !== undefined;
  const counts = statedCounts
    ? {
        adultCount: updates.adultCount ?? 0,
        childCount: updates.childCount ?? 0,
        infantCount: updates.infantCount ?? 0,
      }
    : parsedPassengers.length > 0
      ? countPassengers(parsedPassengers, flight.date)
      : { adultCount: Math.max(1, result.requestedPassengerCount), childCount: 0, infantCount: 0 };

  const pricing: PricingInfo = { ...BLANK_PRICING, ...updates, ...counts };

  return {
    airlineCode,
    routeType: result.routeType ?? (segments.some(isInternationalLeg) ? 'international' : 'domestic'),
    flight,
    passengers: assignTypesFromCounts(parsedPassengers, counts, flight.date),
    pricing,
    boardingPass: { seatNumber: '', boardingGate: '', boardingTime: '' },
  };
}

const PAX_CODE = { adult: 'ADT', child: 'CHD', infant: 'INF' } as const;

/** Parsed dates are stored as "Ngày 25/12/2026"; the bot adds its own label, so drop that prefix. */
const plainDate = (date: string) => date.replace(/^\s*ngày\s+/i, '').trim();

function airportLine(airport: string, code: string): string {
  const clean = code.trim().toUpperCase();
  return [clean, airport.trim()].filter(Boolean).join(' · ') || '—';
}

/** Review of everything entered so far, shown before the agent creates the image or PDF. */
export function formatBookingSummary(mode: AppMode, booking: DraftBooking): string {
  const { flight, passengers, pricing } = booking;
  const legs = effectiveSegments(flight).filter((leg) => leg.flightNo || leg.originCode || leg.destCode);
  const lines: string[] = [];

  lines.push(`📋 ${TICKET_MODE_BUTTONS.find((item) => item.mode === mode)?.label ?? mode}`);

  if (mode !== 'quote' && flight.pnr.trim()) lines.push(`Mã đặt chỗ: ${flight.pnr.trim().toUpperCase()}`);
  if ((mode === 'confirm' || mode === 'pnr') && flight.timeLimit.trim()) lines.push(`Hạn giữ chỗ: ${flight.timeLimit.trim()}`);

  if (legs.length === 0) {
    lines.push('Chưa đọc được chuyến bay.');
  }
  legs.forEach((leg, index) => {
    const carrier = AIRLINES[segmentAirline(leg, booking.airlineCode)];
    lines.push('');
    lines.push(`✈️ ${legs.length > 1 ? `${segmentLabel(index, legs.length)} · ` : ''}${carrier.name} ${leg.flightNo.toUpperCase()}`.trim());
    lines.push(`Ngày ${plainDate(leg.date) || '—'} · ${leg.depTime || '--:--'} → ${leg.arrTime || '--:--'}`);
    lines.push(`Đi: ${airportLine(leg.originAirport, leg.originCode)}`);
    lines.push(`Đến: ${airportLine(leg.destAirport, leg.destCode)}`);
    const extras = [leg.cabin && `Hạng ${leg.cabin}`, leg.baggageChecked && `Ký gửi ${leg.baggageChecked}`].filter(Boolean);
    if (extras.length) lines.push(extras.join(' · '));
  });

  lines.push('');
  if (passengers.length === 0) {
    const total = pricing.adultCount + pricing.childCount + pricing.infantCount;
    lines.push(mode === 'quote' ? `Số khách: ${total}` : 'Chưa có hành khách.');
  } else {
    lines.push(`Hành khách (${passengers.length}):`);
    passengers.forEach((p, index) => {
      const type = passengerTypeOf(p, flight.date);
      const docs = [
        p.idNumber && `CCCD ${maskDocumentNumber(p.idNumber)}`,
        p.passportNumber && `HC ${maskDocumentNumber(p.passportNumber)}`,
        p.dob && `NS ${p.dob}`,
        p.phone && `ĐT ${maskPhoneNumber(p.phone)}`,
        p.ticketNumber && `Số vé ${p.ticketNumber}`,
      ].filter(Boolean);
      lines.push(`${index + 1}. ${p.name || 'CHƯA CÓ TÊN'} ${passengerTitle(p, flight.date)} · ${PAX_CODE[type]}${docs.length ? ` · ${docs.join(' · ')}` : ''}`);
      if (type !== 'adult' && !p.dob) lines.push('   ⚠️ Thiếu ngày sinh (bắt buộc với trẻ em/em bé).');
    });
  }

  const price = computePriceBreakdown(pricing);
  lines.push('');
  if (price.finalPrice > 0) {
    const mix = [
      pricing.adultCount && `${pricing.adultCount} người lớn`,
      pricing.childCount && `${pricing.childCount} trẻ em`,
      pricing.infantCount && `${pricing.infantCount} em bé`,
    ].filter(Boolean);
    lines.push(`Giá vé (${mix.join(', ')}):`);
    if (pricing.adultCount) lines.push(`• Người lớn: ${formatCurrency(price.adultUnitPrice)}đ/khách`);
    if (pricing.childCount) lines.push(`• Trẻ em: ${formatCurrency(price.childUnitPrice)}đ/khách`);
    if (pricing.infantCount) lines.push('• Em bé: miễn phí');
    if (price.serviceFee > 0) lines.push(`• Phí dịch vụ: ${formatCurrency(price.serviceFee)}đ`);
    if (price.discount > 0) lines.push(`• Giảm giá: -${formatCurrency(price.discount)}đ`);
    lines.push(`Tổng cộng: ${formatCurrency(price.finalPrice)}đ`);
  } else if (mode === 'quote' || mode === 'confirm' || mode === 'invoice') {
    lines.push('Chưa có giá vé.');
  }

  const bp = booking.boardingPass;
  if (mode === 'boarding') {
    lines.push('');
    lines.push(`Ghế ${bp.seatNumber || 'tại quầy'} · Cửa ${bp.boardingGate || 'xem bảng điện tử'} · Lên tàu ${bp.boardingTime || 'tự tính'}`);
  }
  return lines.join('\n');
}

/** Ticket type that best fits what was pasted: ticket numbers → e-ticket, a PNR → confirmation, else a quote. */
export function suggestMode(booking: DraftBooking): AppMode {
  if (booking.passengers.some((p) => p.ticketNumber.trim())) return 'eticket';
  if (booking.flight.pnr.trim()) return 'confirm';
  return 'quote';
}

/**
 * What one quick fill read and what is still missing, shown before the ticket type is chosen.
 * Document and phone numbers are masked, as in the review.
 */
export function formatQuickFillReport(booking: DraftBooking): string {
  const { flight, passengers, pricing } = booking;
  const legs = effectiveSegments(flight).filter((leg) => leg.flightNo || leg.originCode || leg.destCode);
  const read: string[] = [];
  const missing: string[] = [];

  legs.forEach((leg, index) => {
    const route = leg.originCode || leg.destCode ? `${leg.originCode || '???'}→${leg.destCode || '???'}` : '';
    const times = leg.depTime ? `${leg.depTime}${leg.arrTime ? `–${leg.arrTime}` : ''}` : '';
    const parts = [leg.flightNo.toUpperCase(), route, plainDate(leg.date), times].filter(Boolean).join(' · ');
    read.push(`• ${legs.length > 1 ? `${segmentLabel(index, legs.length)}: ` : 'Chuyến: '}${parts}`);
    const gaps = [!leg.flightNo && 'số hiệu', !route && 'hành trình', !leg.date && 'ngày', !leg.depTime && 'giờ bay'].filter(Boolean);
    if (gaps.length) missing.push(`${legs.length > 1 ? segmentLabel(index, legs.length) : 'Chuyến bay'}: ${gaps.join(', ')}`);
  });
  if (legs.length === 0) missing.push('Chuyến bay');

  if (flight.pnr.trim()) read.push(`• Mã đặt chỗ: ${flight.pnr.trim().toUpperCase()}`);
  if (flight.timeLimit.trim()) read.push(`• Hạn giữ chỗ: ${flight.timeLimit.trim()}`);

  const named = passengers.filter((p) => p.name.trim());
  named.forEach((p) => {
    const docs = [
      p.idNumber && `CCCD ${maskDocumentNumber(p.idNumber)}`,
      p.passportNumber && `HC ${maskDocumentNumber(p.passportNumber)}`,
      p.dob && `NS ${p.dob}`,
      p.phone && `ĐT ${maskPhoneNumber(p.phone)}`,
      p.ticketNumber && `Số vé ${p.ticketNumber}`,
    ].filter(Boolean);
    read.push(`• Khách: ${p.name}${docs.length ? ` · ${docs.join(' · ')}` : ''}`);
  });
  const unnamed = passengers.length - named.length;
  const headCount = pricing.adultCount + pricing.childCount + pricing.infantCount;
  // One adult is the default head count, not something read; list it only when stated or with other data.
  if (named.length === 0 && (headCount > 1 || (headCount === 1 && read.length > 0))) read.push(`• Số khách: ${headCount}`);
  if (unnamed > 0) missing.push(`Tên ${unnamed} khách`);
  else if (passengers.length === 0) missing.push('Hành khách');

  const price = computePriceBreakdown(pricing);
  if (price.finalPrice > 0) {
    read.push(
      parseCurrency(pricing.totalFare || '') > 0 && !parseCurrency(pricing.basePrice)
        ? `• Tổng giá: ${formatCurrency(price.finalPrice)}đ`
        : `• Giá vé: ${formatCurrency(price.adultUnitPrice)}đ/người lớn`,
    );
  } else {
    missing.push('Giá vé');
  }

  const lines = read.length ? ['✅ Đã đọc được:', ...read] : ['Chưa đọc được thông tin nào.'];
  if (missing.length) lines.push('', `❔ Còn thiếu: ${missing.join('; ')}.`, 'Bot sẽ hỏi các mục cần cho loại phiếu bạn chọn.');
  return lines.join('\n');
}

/** Splits on line breaks so no part exceeds the Telegram limit; a single overlong line is cut hard. */
export function splitTelegramMessage(text: string, limit = TELEGRAM_MESSAGE_LIMIT): string[] {
  const parts: string[] = [];
  let current = '';
  for (const rawLine of text.split('\n')) {
    let line = rawLine;
    while (line.length > limit) {
      if (current) {
        parts.push(current);
        current = '';
      }
      parts.push(line.slice(0, limit));
      line = line.slice(limit);
    }
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > limit) {
      parts.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) parts.push(current);
  return parts.length > 1 ? parts.map((part, index) => `(${index + 1}/${parts.length})\n${part}`) : parts;
}
