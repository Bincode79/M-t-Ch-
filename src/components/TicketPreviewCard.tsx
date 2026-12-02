import React from 'react';
import QRCode from 'qrcode';
import {
  AgencyConfig,
  AirlineConfig,
  AppMode,
  BoardingPassInfo,
  FlightInfo,
  Passenger,
  PassengerPrivacyConfig,
  PricingInfo,
  RouteType,
} from '../types/airline';
import {
  formatCurrency,
  maskDocumentNumber,
  maskPhoneNumber,
  parseCurrency,
} from '../utils/formatters';
import { parseBaggageAllowance } from '../utils/baggage';
import { AirlineLogoFull, AirlineLogoMini, AirlineRouteAccent, AirlineTailFin } from './AirlineLogos';
import { CarryOnBagSvg, CheckedLuggageSvg } from './BaggageAllowanceStrip';

interface TicketPreviewCardProps {
  captureRef: React.RefObject<HTMLDivElement | null>;
  mode: AppMode;
  airline: AirlineConfig;
  routeType: RouteType;
  flight: FlightInfo;
  passengers: Passenger[];
  pricing: PricingInfo;
  agency: AgencyConfig;
  passengerPrivacy?: PassengerPrivacyConfig;
  boardingPass?: BoardingPassInfo;
}

const DOC_TYPE_LABELS: Record<AppMode, string> = {
  quote: 'Phiếu báo giá chặng bay',
  confirm: 'Phiếu xác nhận đặt vé',
  pnr: 'Phiếu thông tin mã đặt chỗ',
  eticket: 'Vé điện tử (E-Ticket)',
  boarding: 'Thẻ lên máy bay (Boarding Pass)',
};

const FALLBACK_QR_SIZE = 21;

function buildFallbackQrMatrix(payload: string): boolean[][] {
  const grid: boolean[][] = Array.from({ length: FALLBACK_QR_SIZE }, () =>
    Array<boolean>(FALLBACK_QR_SIZE).fill(false),
  );
  const reserved: boolean[][] = Array.from({ length: FALLBACK_QR_SIZE }, () =>
    Array<boolean>(FALLBACK_QR_SIZE).fill(false),
  );

  const placeFinder = (startRow: number, startCol: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = startRow + r;
        const cc = startCol + c;
        if (rr < 0 || rr >= FALLBACK_QR_SIZE || cc < 0 || cc >= FALLBACK_QR_SIZE) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          grid[rr][cc] = false;
        } else if (r === 0 || r === 6 || c === 0 || c === 6) {
          grid[rr][cc] = true;
        } else if (r >= 2 && r <= 4 && c >= 2 && c <= 4) {
          grid[rr][cc] = true;
        } else {
          grid[rr][cc] = false;
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, FALLBACK_QR_SIZE - 7);
  placeFinder(FALLBACK_QR_SIZE - 7, 0);

  for (let i = 8; i < FALLBACK_QR_SIZE - 8; i++) {
    reserved[6][i] = true;
    grid[6][i] = i % 2 === 0;
    reserved[i][6] = true;
    grid[i][6] = i % 2 === 0;
  }

  reserved[FALLBACK_QR_SIZE - 8][8] = true;
  grid[FALLBACK_QR_SIZE - 8][8] = true;

  let seed = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    seed ^= payload.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  let state = seed >>> 0 || 1337;

  const nextBit = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % 2 === 0;
  };

  for (let r = 0; r < FALLBACK_QR_SIZE; r++) {
    for (let c = 0; c < FALLBACK_QR_SIZE; c++) {
      if (!reserved[r][c]) {
        grid[r][c] = nextBit();
      }
    }
  }

  return grid;
}

function buildQrMatrix(payload: string): boolean[][] {
  try {
    const safePayload = payload.slice(0, 600) || 'PENDING';
    const qr = QRCode.create(safePayload, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const grid: boolean[][] = [];
    for (let r = 0; r < size; r++) {
      const row: boolean[] = [];
      for (let c = 0; c < size; c++) {
        row.push(Boolean(qr.modules.get(r, c)));
      }
      grid.push(row);
    }
    return grid;
  } catch {
    return buildFallbackQrMatrix(payload);
  }
}

const TicketQrCodeSvg: React.FC<{ payload: string }> = ({ payload }) => {
  const matrix = React.useMemo(() => buildQrMatrix(payload), [payload]);
  const size = matrix.length;
  const quiet = 2;
  const viewSize = size + quiet * 2;

  return (
    <svg
      width="78"
      height="78"
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      fill="none"
      role="img"
      aria-label={`QR ${payload}`}
      style={{ display: 'block', shapeRendering: 'crispEdges' }}
    >
      <rect width={viewSize} height={viewSize} fill="#FFFFFF" />
      {matrix.map((row, r) =>
        row.map((isDark, c) => {
          if (!isDark) return null;
          return (
            <rect
              key={`${r}-${c}`}
              x={c + quiet}
              y={r + quiet}
              width="1"
              height="1"
              fill="#1C1917"
            />
          );
        }),
      )}
    </svg>
  );
};

export const TicketPreviewCard: React.FC<TicketPreviewCardProps> = ({
  captureRef,
  mode,
  airline,
  routeType,
  flight,
  passengers,
  pricing,
  agency,
  passengerPrivacy = { showIdNumber: true, showPhone: true, maskSensitive: false },
  boardingPass,
}) => {
  const isQuote = mode === 'quote';
  const isBoarding = mode === 'boarding';
  const isEticket = mode === 'eticket' || isBoarding;
  const isIntl = routeType === 'international';
  const hasBoardingPassFields = Boolean(
    boardingPass &&
      (boardingPass.seatNumber.trim() ||
        boardingPass.boardingGate.trim() ||
        boardingPass.boardingTime.trim()),
  );
  const showBoardingStrip = isBoarding || (mode === 'eticket' && hasBoardingPassFields);
  const checkedBag = parseBaggageAllowance(flight.baggageChecked);
  const carryBag = parseBaggageAllowance(flight.baggageCarry);

  const basePrice = parseCurrency(pricing.basePrice);
  const serviceFee = parseCurrency(pricing.serviceFee);
  const selectedAddOns = pricing.addOns.filter((item) => item.selected && item.quantity > 0);
  const addOnsTotal = selectedAddOns.reduce(
    (sum, item) => sum + parseCurrency(item.unitPrice) * item.quantity,
    0,
  );
  const promoCode = pricing.promoCode.trim().toUpperCase() || 'UUDAI';
  const subtotal = basePrice + serviceFee + addOnsTotal;

  let discountAmount = 0;
  if (pricing.discountType === 'amount') {
    discountAmount = parseCurrency(pricing.discountVal);
  } else {
    const pct = Math.min(100, parseFloat(String(pricing.discountVal).replace(/[^\d.]/g, '')) || 0);
    discountAmount = Math.round(subtotal * (pct / 100));
  }
  const finalPrice = Math.max(0, subtotal - discountAmount);

  return (
    <div id="ticket-capture-area" ref={captureRef} className="w-full tk-bg-white tk-text-ink">
      <div className="w-full" style={{ height: '4px', backgroundColor: airline.primary }} />
      <div className="w-full" style={{ height: '2px', backgroundColor: airline.accent }} />
      {/* Airline identity header: white ground preserves the full-colour logo in captures. */}
      <div
        className="px-5 py-3.5 lg:px-7 lg:py-5 flex items-center justify-between gap-3 lg:gap-5"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#1C1917',
          paddingLeft: 'var(--space-5)',
          paddingRight: 'var(--space-5)',
          paddingTop: 'var(--space-4)',
          paddingBottom: 'var(--space-4)',
        }}
      >
        <div className="flex items-center">
          <AirlineLogoFull airline={airline.code} />
        </div>
        <div className="text-right shrink-0">
          <div
            className="inline-block px-2.5 py-0.5 text-scale-sm font-normal font-serif"
            style={{
              backgroundColor: '#F7F4EC',
              border: '1px solid #E4DFD4',
              borderRadius: 'var(--radius-md)',
              color: '#1C1917',
              fontFamily: '"Source Serif 4", Georgia, serif',
              fontWeight: 400,
            }}
          >
            {DOC_TYPE_LABELS[mode]}
          </div>
          <div
            className="text-scale-sm mt-1 font-serif"
            style={{
              color: '#1C1917',
              fontFamily: '"Source Serif 4", Georgia, serif',
              fontWeight: 600,
              marginTop: 'var(--space-2)',
            }}
          >
            {agency.name}
          </div>
        </div>
      </div>

      {/* Main white ticket body (strict dark ink on crisp white) */}
      <div className="p-5 space-y-4 lg:p-7 lg:space-y-5" style={{
        backgroundColor: '#FFFFFF',
        color: '#1C1917',
        padding: 'var(--space-5)',
      }}>
        {/* PNR & Status Block (Confirm / PNR / E-Ticket) */}
        {!isQuote && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 pb-3"
            style={{ borderBottom: '1px solid #E4DFD4' }}
          >
            <div>
              <div
                className="px-3 py-1.5 inline-flex items-baseline gap-1.5"
                style={{
                  backgroundColor: '#F7F4EC',
                  border: `1px solid ${airline.accent}`,
                  borderRadius: '6px',
                  color: '#1C1917',
                }}
              >
                <span className="text-scale-sm font-normal" style={{ color: '#1C1917' }}>
                  Mã đặt chỗ:
                </span>
                <span
                  className="text-scale-lg font-mono-num font-bold tracking-wider"
                  style={{ color: '#1C1917' }}
                >
                  {flight.pnr.toUpperCase()}
                </span>
              </div>
              <div className="mt-1.5 text-xs" style={{ color: '#1C1917' }}>
                <span className="font-normal" style={{ color: '#1C1917' }}>
                  Trạng thái:{' '}
                </span>
                <span className="font-normal">{flight.status}</span>
              </div>
            </div>
            <div className="text-right text-xs" style={{ color: '#1C1917' }}>
              <div className="font-normal" style={{ color: '#1C1917' }}>
                {isBoarding ? 'Giờ khởi hành' : 'Thời hạn giữ chỗ'}
              </div>
              <div className="font-mono-num font-normal mt-0.5">
                {isBoarding ? `${flight.depTime} · ${flight.date}` : flight.timeLimit}
              </div>
            </div>
          </div>
        )}

        {/* Boarding Pass Gate / Seat / Time Strip */}
        {showBoardingStrip && (
          <div
            className="overflow-hidden"
            style={{
              backgroundColor: '#F7F4EC',
              border: `1px solid ${airline.accent}`,
              borderRadius: '6px',
              color: '#1C1917',
            }}
          >
            <div
              className="px-3.5 py-1.5 flex items-center justify-between gap-2"
              style={{
                backgroundColor: airline.primary,
                color: '#FFFFFF',
              }}
            >
              <span className="text-scale-xs font-bold uppercase tracking-wider">
                Boarding Pass · Thẻ lên máy bay
              </span>
              <span className="text-scale-xs font-mono-num font-bold">
                {flight.flightNo.toUpperCase()} · {flight.originCode.toUpperCase()}→
                {flight.destCode.toUpperCase()}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E4DFD4]">
              <div className="px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider" style={{ color: '#57534E' }}>
                  Số ghế · Seat
                </div>
                <div
                  className="text-scale-xl font-mono-num font-bold mt-0.5 uppercase"
                  style={{ color: '#1C1917' }}
                >
                  {boardingPass?.seatNumber.trim().toUpperCase() || '---'}
                </div>
              </div>
              <div className="px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider" style={{ color: '#57534E' }}>
                  Cửa ra · Gate
                </div>
                <div
                  className="text-scale-xl font-mono-num font-bold mt-0.5 uppercase"
                  style={{ color: '#1C1917' }}
                >
                  {boardingPass?.boardingGate.trim().toUpperCase() || '---'}
                </div>
              </div>
              <div className="px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider" style={{ color: '#57534E' }}>
                  Giờ lên tàu · Boarding
                </div>
                <div className="text-scale-xl font-mono-num font-bold mt-0.5" style={{ color: '#1C1917' }}>
                  {boardingPass?.boardingTime.trim() || '---'}
                </div>
              </div>
              <div className="px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider" style={{ color: '#57534E' }}>
                  Hạng · Class
                </div>
                <div className="text-scale-sm font-bold mt-1 leading-snug" style={{ color: '#1C1917' }}>
                  {flight.cabin}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Passenger Information Block (Confirm / PNR / E-Ticket) */}
        {!isQuote && (
          <div className="space-y-2">
            <div
              className="flex items-center justify-between pb-1.5"
              style={{ borderBottom: '1px solid #E4DFD4' }}
            >
              <h3
                className="text-scale-sm font-bold uppercase tracking-wider"
                style={{ color: '#1C1917' }}
              >
                Thông tin hành khách
              </h3>
              <span className="text-scale-sm font-normal" style={{ color: '#1C1917' }}>
                {isIntl ? 'Vé quốc tế' : 'Vé nội địa'}
              </span>
            </div>
            <div className="space-y-2">
              {passengers.map((p, idx) => {
                const titlePrefix = p.gender === 'Nam' ? 'MR' : 'MS';
                const detailItems: Array<{ label: string; value: string; mono?: boolean; upper?: boolean }> = [];

                if (passengerPrivacy.showIdNumber) {
                  if (!isIntl) {
                    const idDisplay = passengerPrivacy.maskSensitive
                      ? maskDocumentNumber(p.idNumber)
                      : p.idNumber;
                    detailItems.push({ label: 'Số CCCD', value: idDisplay });
                  } else {
                    const rawPass = p.passportNumber.toUpperCase();
                    const passDisplay = passengerPrivacy.maskSensitive
                      ? maskDocumentNumber(rawPass)
                      : rawPass;
                    detailItems.push({
                      label: 'Số hộ chiếu',
                      value: passDisplay,
                      mono: true,
                      upper: true,
                    });
                    detailItems.push({ label: 'Hết hạn HC', value: p.passportExpiry });
                  }
                }

                detailItems.push({ label: 'Ngày sinh', value: p.dob });

                if (passengerPrivacy.showPhone) {
                  const phoneDisplay = passengerPrivacy.maskSensitive
                    ? maskPhoneNumber(p.phone)
                    : p.phone;
                  detailItems.push({ label: 'Điện thoại', value: phoneDisplay });
                }

                return (
                  <div
                    key={p.id}
                    className="p-2.5 text-xs space-y-1.5"
                    style={{
                      backgroundColor: '#F7F4EC',
                      border: '1px solid #E4DFD4',
                      borderRadius: '6px',
                      color: '#1C1917',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold" style={{ color: '#1C1917' }}>
                        {idx + 1}. {titlePrefix} {p.name.toUpperCase()}
                      </div>
                      <div className="font-normal text-scale-sm" style={{ color: '#1C1917' }}>
                        Giới tính:{' '}
                        <span className="font-normal" style={{ color: '#1C1917' }}>
                          {p.gender}
                        </span>
                      </div>
                    </div>
                    <div
                      className={`grid ${
                        detailItems.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                      } gap-x-4 gap-y-1 pt-1.5 text-scale-sm`}
                      style={{ borderTop: '1px solid #E4DFD4' }}
                    >
                      {detailItems.map((item) => (
                        <div key={item.label}>
                          <span style={{ color: '#1C1917' }}>{item.label}: </span>
                          <span
                            className={`${item.mono ? 'font-mono-num ' : ''}font-normal${
                              item.upper ? ' uppercase' : ''
                            }`}
                          >
                            {item.value}
                          </span>
                        </div>
                      ))}
                    </div>
                    {isEticket && (
                      <div className="pt-1.5 text-scale-sm" style={{ borderTop: '1px solid #E4DFD4' }}>
                        <span style={{ color: '#1C1917' }}>Số vé điện tử: </span>
                        <span className="font-mono-num font-normal">{p.ticketNumber}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Flight Segment Block */}
        <div className="space-y-2">
          <div
            className="flex items-center justify-between pb-1.5"
            style={{ borderBottom: '1px solid #E4DFD4' }}
          >
            <h3
              className="text-scale-sm font-bold uppercase tracking-wider"
              style={{ color: '#1C1917' }}
            >
              Thông tin chuyến bay
            </h3>
            <span className="font-mono-num text-scale-sm font-bold" style={{ color: '#1C1917' }}>
              {flight.flightNo.toUpperCase()}
            </span>
          </div>

          <div
            className="overflow-hidden"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #E4DFD4',
              borderRadius: '6px',
            }}
          >
            {/* Route Header Bar */}
            <div
              className="px-3.5 py-2 lg:px-5 lg:py-3 flex items-center justify-between gap-3 lg:gap-5"
              style={{ backgroundColor: airline.primary, color: '#FFFFFF' }}
            >
              <div
                className="min-w-0 flex-1 text-scale-base font-bold flex items-center flex-wrap gap-x-2 gap-y-0.5"
                style={{ color: '#FFFFFF' }}
              >
                <span className="min-w-0 break-words">{flight.originCity}</span>
                <span className="shrink-0">✈</span>
                <span className="min-w-0 break-words">{flight.destCity}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-scale-sm font-mono-num font-bold tracking-wide opacity-90">
                  {airline.iata}
                </span>
                <AirlineRouteAccent code={airline.code} />
              </div>
            </div>

            {/* 2-Column Segment Details (Flexbox ~62% / ~38% with min-w-0 and gap-4 to prevent overlap) */}
            <div
              className="p-3.5 lg:p-5 flex items-stretch gap-4 lg:gap-5 min-w-0"
              style={{ backgroundColor: '#FFFFFF', color: '#1C1917' }}
            >
              {/* Left Column (~62%): Schedule & Airports */}
              <div
                className="w-[62%] min-w-0 pr-3.5 lg:pr-5 flex flex-col justify-between space-y-2.5 lg:space-y-3 overflow-hidden"
                style={{ borderRight: '1px solid #E4DFD4' }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-normal truncate" style={{ color: '#1C1917' }}>
                    {flight.date}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0 shrink-0 flex flex-col items-start">
                      <span
                        className="text-scale-xl font-mono-num font-bold leading-none"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.depTime}
                      </span>
                      <span
                        className="text-scale-sm font-mono-num font-bold leading-none mt-1.5"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.originCode.toUpperCase()}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 flex flex-col items-center text-center px-1">
                      <span
                        className="text-scale-xs font-normal leading-tight break-words"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.duration}
                      </span>
                      <div
                        className="w-full max-w-[68px] mx-auto mt-1.5"
                        style={{ height: '1px', backgroundColor: '#E4DFD4' }}
                      />
                    </div>

                    <div className="min-w-0 shrink-0 flex flex-col items-end text-right">
                      <span
                        className="text-scale-xl font-mono-num font-bold leading-none"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.arrTime}
                      </span>
                      <span
                        className="text-scale-sm font-mono-num font-bold leading-none mt-1.5"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.destCode.toUpperCase()}
                      </span>
                    </div>
                  </div>
                </div>

                <div
                  className="grid grid-cols-2 gap-3 pt-0.5 text-scale-sm min-w-0"
                  style={{ color: '#1C1917' }}
                >
                  <div className="min-w-0 leading-snug break-words">{flight.originAirport}</div>
                  <div className="min-w-0 text-right leading-snug break-words">{flight.destAirport}</div>
                </div>

                <div
                  className="pt-2 text-xs leading-snug min-w-0 break-words"
                  style={{ borderTop: '1px solid #E4DFD4', color: '#1C1917' }}
                >
                  <span className="font-normal" style={{ color: '#1C1917' }}>
                    Hãng khai thác:{' '}
                  </span>
                  <span className="font-normal">{airline.name}</span>
                </div>
              </div>

              {/* Right Column (~38%): Flight No, Aircraft, Cabin, Baggage */}
              <div
                className="w-[38%] min-w-0 flex flex-col justify-between space-y-2.5 lg:space-y-3 text-xs overflow-hidden"
                style={{ color: '#1C1917' }}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="break-words">
                    <span style={{ color: '#1C1917' }}>Chuyến bay: </span>
                    <span className="font-mono-num font-bold">{flight.flightNo.toUpperCase()}</span>
                  </div>
                  <div className="break-words">
                    <span style={{ color: '#1C1917' }}>Tàu bay: </span>
                    <span className="font-normal">{flight.aircraft}</span>
                  </div>
                  <div className="break-words">
                    <span style={{ color: '#1C1917' }}>Hạng ghế: </span>
                    <span className="font-normal">{flight.cabin}</span>
                  </div>
                </div>

                <div className="pt-2 space-y-1.5" style={{ borderTop: '1px solid #E4DFD4' }}>
                  <div className="flex items-start gap-1.5">
                    <div className="flex items-center -space-x-1 pt-0.5 shrink-0">
                      {checkedBag.included ? (
                        Array.from({ length: checkedBag.pieces }).map((_, idx) => (
                          <CheckedLuggageSvg key={idx} color={airline.primary} size={15} />
                        ))
                      ) : (
                        <CheckedLuggageSvg color={airline.primary} size={15} excluded />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-scale-sm leading-tight" style={{ color: '#1C1917' }}>
                        Hành lý ký gửi:
                      </div>
                      <div
                        className="font-mono-num font-normal leading-snug break-words"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.baggageChecked}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <div className="flex items-center -space-x-1 pt-0.5 shrink-0">
                      {carryBag.included ? (
                        Array.from({ length: carryBag.pieces }).map((_, idx) => (
                          <CarryOnBagSvg key={idx} color={airline.primary} size={15} />
                        ))
                      ) : (
                        <CarryOnBagSvg color={airline.primary} size={15} excluded />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-scale-sm leading-tight" style={{ color: '#1C1917' }}>
                        Hành lý xách tay:
                      </div>
                      <div
                        className="font-mono-num font-normal leading-snug break-words"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.baggageCarry}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Registered Add-On Services strip when pricing block is hidden */}
            {!pricing.showPrice && selectedAddOns.length > 0 && (
              <div
                className="px-3.5 py-2 flex flex-wrap items-center gap-1.5 text-scale-sm"
                style={{
                  backgroundColor: '#F7F4EC',
                  borderTop: '1px solid #E4DFD4',
                  color: '#1C1917',
                }}
              >
                <span className="font-normal">Dịch vụ gia tăng:</span>
                {selectedAddOns.map((item) => (
                  <span
                    key={item.id}
                    className="px-2 py-0.5 font-normal"
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E4DFD4',
                      borderRadius: '4px',
                      color: '#1C1917',
                    }}
                  >
                    {item.name}
                    {item.quantity > 1 ? ` ×${item.quantity}` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Pricing & Promo Breakdown Block (Flat Statement Layout — No Nested Box-in-Box) */}
        {pricing.showPrice && (
          <div className="pt-1" style={{ backgroundColor: '#FFFFFF', color: '#1C1917' }}>
            <div
              className="pb-1.5 mb-2.5 flex items-center justify-between gap-2"
              style={{ borderBottom: '1px solid #E4DFD4' }}
            >
              <h3
                className="text-scale-sm font-bold uppercase tracking-wider"
                style={{ color: '#1C1917' }}
              >
                Chi tiết giá vé & ưu đãi
              </h3>
              <span
                className="px-2 py-0.5 text-scale-sm font-mono-num font-normal"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E4DFD4',
                  borderRadius: '4px',
                  color: '#1C1917',
                }}
              >
                {promoCode}
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-baseline justify-between gap-3">
                <span style={{ color: '#1C1917' }}>Giá vé gốc hãng (đã gồm thuế, phí):</span>
                <span className="font-mono-num font-normal shrink-0" style={{ color: '#1C1917' }}>
                  {formatCurrency(basePrice)} đ
                </span>
              </div>

              {serviceFee > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span style={{ color: '#1C1917' }}>Phí dịch vụ xuất vé:</span>
                  <span className="font-mono-num font-normal shrink-0" style={{ color: '#1C1917' }}>
                    + {formatCurrency(serviceFee)} đ
                  </span>
                </div>
              )}

              {selectedAddOns.length > 0 && (
                <div className="pt-1.5 mt-1 space-y-1" style={{ borderTop: '1px solid #E4DFD4' }}>
                  <div className="flex items-baseline justify-between gap-3 font-normal">
                    <span style={{ color: '#1C1917' }}>
                      Dịch vụ gia tăng ({selectedAddOns.length}):
                    </span>
                    <span className="font-mono-num shrink-0" style={{ color: '#1C1917' }}>
                      + {formatCurrency(addOnsTotal)} đ
                    </span>
                  </div>
                  {selectedAddOns.map((item) => {
                    const lineTotal = parseCurrency(item.unitPrice) * item.quantity;
                    return (
                      <div
                        key={item.id}
                        className="flex items-baseline justify-between gap-3 text-scale-sm"
                        style={{ color: '#1C1917' }}
                      >
                        <span className="truncate">
                          • {item.name}
                          {item.quantity > 1 ? ` (×${item.quantity})` : ''}
                        </span>
                        <span className="font-mono-num shrink-0" style={{ color: '#1C1917' }}>
                          + {formatCurrency(lineTotal)} đ
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {discountAmount > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-normal" style={{ color: '#1C1917' }}>
                    Ưu đãi áp mã giảm giá ({promoCode}):
                  </span>
                  <span
                    className="font-mono-num font-normal shrink-0"
                    style={{ color: '#1C1917' }}
                  >
                    - {formatCurrency(discountAmount)} đ
                  </span>
                </div>
              )}
            </div>

            {/* Dashed Final Total Row (No inner boxed card) */}
            <div
              className="mt-2.5 pt-2.5 pb-1 px-1 flex items-end justify-between gap-3"
              style={{
                borderTop: '1px dashed #E4DFD4',
                backgroundColor: '#FFFFFF',
              }}
            >
              <div>
                <div className="text-scale-base font-bold" style={{ color: '#1C1917' }}>
                  {selectedAddOns.length > 0 ? 'Tổng thanh toán sau ưu đãi' : 'Giá vé sau giảm'}
                </div>
                <div className="text-scale-sm" style={{ color: '#1C1917' }}>
                  {selectedAddOns.length > 0
                    ? 'Giá trọn gói đã gồm dịch vụ & mã ưu đãi'
                    : 'Giá trọn gói đã áp dụng mã ưu đãi'}
                </div>
              </div>
              <div className="text-right shrink-0">
                {discountAmount > 0 && (
                  <div
                    className="text-xs font-mono-num line-through leading-tight"
                    style={{ color: '#1C1917', opacity: 0.7 }}
                  >
                    {formatCurrency(subtotal)} đ
                  </div>
                )}
                <div
                  className="text-scale-2xl font-mono-num font-bold leading-tight mt-0.5"
                  style={{ color: '#1C1917' }}
                >
                  {formatCurrency(finalPrice)} đ
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Check-in & Airport Procedure Notices (Flat Document Notice — Confirm / PNR / E-Ticket) */}
        {!isQuote && (
          <div
            className="overflow-hidden"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #E4DFD4',
              borderRadius: '6px',
            }}
          >
            <div
              className="px-3.5 py-2 flex items-center justify-between"
              style={{
                backgroundColor: '#F7F4EC',
                borderBottom: '1px solid #E4DFD4',
              }}
            >
              <h3
                className="text-scale-sm font-bold uppercase tracking-wider"
                style={{ color: '#1C1917' }}
              >
                Lưu ý làm thủ tục
              </h3>
              <span className="text-scale-sm font-normal" style={{ color: '#1C1917' }}>
                {airline.name}
              </span>
            </div>
            <div
              className="p-3 text-scale-sm leading-relaxed space-y-1"
              style={{ backgroundColor: '#FFFFFF', color: '#1C1917' }}
            >
              <p className="font-normal" style={{ color: '#1C1917' }}>
                Quý khách vui lòng có mặt tại sân bay trước giờ khởi hành 90–120 phút (nội địa) và 180 phút (quốc tế).
              </p>
              <p>{airline.airlineNote}</p>
              <p>
                • Giấy tờ tùy thân: CCCD, VNeID mức 2 (nội địa) hoặc Hộ chiếu bản gốc còn hạn trên 6 tháng (quốc tế).
              </p>
              <p>
                • Quý khách vui lòng kiểm tra kỹ họ tên, hành trình, ngày giờ bay trước khi xác nhận xuất vé.
              </p>
            </div>
          </div>
        )}

        {/* Seamless Dashed Ticket-Stub QR Code Section (No Box Container) */}
        {(() => {
          const cleanPnr = flight.pnr.trim().toUpperCase();
          const defaultPayload = `${airline.ticketPrefix}-${cleanPnr || 'PENDING'}`;
          const customData = flight.qrCustomData.trim();
          const effectivePayload = customData || defaultPayload;
          const isUrlPayload = /^https?:\/\//i.test(customData);

          return (
            <div
              className="pt-3.5 mt-1 flex items-center justify-between gap-4"
              style={{
                borderTop: '1px dashed #E4DFD4',
                backgroundColor: '#FFFFFF',
              }}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-scale-sm" style={{ color: '#1C1917' }}>
                  {customData ? 'Mã QR tra cứu & xác thực vé' : 'Mã QR tra cứu đặt chỗ'}
                </div>
                {customData ? (
                  <div
                    className="text-scale-sm font-mono-num font-bold break-all leading-snug"
                    style={{ color: '#1C1917' }}
                  >
                    {customData}
                  </div>
                ) : (
                  <div
                    className="text-scale-lg font-mono-num font-bold tracking-wider leading-snug"
                    style={{ color: '#1C1917' }}
                  >
                    {defaultPayload}
                  </div>
                )}
                <div className="text-scale-sm leading-snug" style={{ color: '#1C1917' }}>
                  {isUrlPayload ? `Liên kết ${airline.name} · ` : ''}
                  Đầu số vé {airline.iata} ({airline.ticketPrefix}) · PNR{' '}
                  <span className="font-mono-num font-bold" style={{ color: '#1C1917' }}>
                    {cleanPnr || '---'}
                  </span>
                </div>
              </div>

              <div
                className="p-1 shrink-0"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E4DFD4',
                  borderRadius: '6px',
                }}
              >
                <TicketQrCodeSvg payload={effectivePayload} />
              </div>
            </div>
          );
        })()}
      </div>

      {/* Footer */}
      <div
        className="px-5 py-2.5 lg:px-7 lg:py-3.5 flex items-center justify-between gap-3 lg:gap-5"
        style={{ backgroundColor: '#F7F4EC', borderTop: '1px solid #E4DFD4', color: '#1C1917' }}
      >
        <div className="min-w-0 flex items-center gap-3">
          <AirlineTailFin code={airline.code} size="lg" className="shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-serif truncate text-scale-base" style={{ fontFamily: '"Source Serif 4", Georgia, serif', fontWeight: 600 }}>
              {agency.name}
            </div>
            <div className="font-mono-num text-scale-xs" style={{ color: '#1C1917' }}>
              {airline.iata} · {airline.name}
            </div>
          </div>
        </div>
        <span className="font-mono-num text-scale-sm shrink-0">Hotline: {agency.phone}</span>
      </div>
    </div>
  );
};
