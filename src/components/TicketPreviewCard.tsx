import React, { useLayoutEffect } from 'react';
import { Plane } from 'lucide-react';
import QRCode from 'qrcode';
import {
  AgencyConfig,
  AirlineConfig,
  AppMode,
  BoardingPassInfo,
  FlightInfo,
  Passenger,
  PassengerPrivacyConfig,
  PaymentInfo,
  PricingInfo,
  RouteType,
  TicketVisibility,
  DEFAULT_TICKET_VISIBILITY,
} from '../types/airline';
import {
  formatCurrency,
  maskDocumentNumber,
  maskPhoneNumber,
  numberToVietnameseWords,
  parseCurrency,
} from '../utils/formatters';
import { effectiveSegments, segmentLabel } from '../utils/segments';
import { parseBaggageAllowance } from '../utils/baggage';
import { buildVietQrPayload } from '../utils/vietqr';
import { computePriceBreakdown, resolvePayment } from '../utils/payment';
import { code128Width, encodeCode128B } from '../utils/code128';
import {
  buildDocNumber,
  buildTransferNote,
  formatDateTimeVN,
  formatDateVN,
  summarizeFareRules,
} from '../utils/documents';
import { isAgencyConfigured } from '../utils/agencyProfiles';
import { buildAirlineVerifyUrl } from '../data/airlines';
import { AirlineLogoCompact, AirlineLogoFull, AirlineLogoMini, AirlineRouteAccent } from './AirlineLogos';
import { CarryOnBagSvg, CheckedLuggageSvg } from './BaggageAllowanceStrip';

interface TicketPreviewCardProps {
  captureRef: React.RefObject<HTMLDivElement | null>;
  mode: AppMode;
  airline: AirlineConfig;
  routeType: RouteType;
  flight: FlightInfo;
  passengers: Passenger[];
  pricing: PricingInfo;
  payment?: PaymentInfo;
  agency: AgencyConfig;
  passengerPrivacy?: PassengerPrivacyConfig;
  boardingPass?: BoardingPassInfo;
  visibility?: TicketVisibility;
}

const DOC_TYPE_LABELS: Record<AppMode, string> = {
  quote: 'Phiếu báo giá chặng bay',
  confirm: 'Phiếu xác nhận đặt vé',
  pnr: 'Phiếu thông tin mã đặt chỗ',
  eticket: 'Vé điện tử (E-Ticket)',
  boarding: 'Thẻ lên máy bay (Boarding Pass)',
  invoice: 'Hóa đơn thanh toán',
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
    // Never truncate: a clipped URL still renders a scannable-looking code that leads nowhere.
    // A version-40 / level-M QR holds ~2331 bytes, far above any VNPay or VietQR payload, so the
    // right move on overflow is to fall back to the placeholder matrix, not to cut the string.
    // Long signed URLs (VNPAY ~530 chars) use level L: 81 instead of 89 modules, so each module stays
    // large enough for a phone camera. Printed/screen tickets are clean, so L's 7% recovery is enough.
    const level = (payload || '').length > 300 ? 'L' : 'M';
    const qr = QRCode.create(payload || 'PENDING', { errorCorrectionLevel: level });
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

const TicketQrCodeSvg: React.FC<{ payload: string; px?: number }> = ({ payload, px = 78 }) => {
  const matrix = React.useMemo(() => buildQrMatrix(payload), [payload]);
  const size = matrix.length;
  // ISO/IEC 18004 quiet zone: 4 modules of white around the symbol.
  const quiet = 4;
  const viewSize = size + quiet * 2;

  return (
    <svg
      width={px}
      height={px}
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

// Section band look differs per airline (solid / outline / tint) — see AirlineConfig.theme.
function bandStyle(airline: AirlineConfig): React.CSSProperties {
  return { ...bandBase(airline), minHeight: '38px', boxSizing: 'border-box' };
}

function bandBase(airline: AirlineConfig): React.CSSProperties {
  const t = airline.theme;
  return {
    backgroundColor: '#FFFFFF',
    color: '#1C1917',
    borderBottom: `2px solid ${airline.primary}`,
    borderLeft: `3px solid ${airline.accent}`,
    borderRadius: '0',
    '--band-fg': '#1C1917',
    '--band-pill-bg': '#FFFFFF',
    '--band-pill-fg': '#1C1917',
    '--band-pill-bd': '#D6D3D1',
  } as React.CSSProperties;
}

function titleFontStyle(airline: AirlineConfig): React.CSSProperties {
  return { fontFamily: 'Arial, "Helvetica Neue", sans-serif', fontWeight: 700 };
}

const BandPill: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span
    className="text-scale-base font-semibold px-2.5 py-0.5 rounded-full whitespace-nowrap"
    style={{
      color: 'var(--band-pill-fg, #FFFFFF)',
      backgroundColor: 'var(--band-pill-bg, rgba(255,255,255,0.18))',
      border: '1px solid var(--band-pill-bd, rgba(255,255,255,0.45))',
    }}
  >
    {children}
  </span>
);

const SectionTitle: React.FC<{ color: string; children: React.ReactNode }> = ({ children }) => (
  <h3
    className="text-scale-base font-bold"
    style={{ color: 'var(--band-fg, #FFFFFF)', letterSpacing: '0' }}
  >
    <span data-sec-num aria-hidden="true" />
    {children}
  </h3>
);

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const Code128Barcode: React.FC<{ value: string; height?: number; className?: string }> = ({
  value,
  height = 44,
  className,
}) => {
  const widths = encodeCode128B(value);
  const quiet = 10;
  const total = code128Width(widths) + quiet * 2;
  const rects: React.ReactNode[] = [];
  let x = quiet;
  widths.forEach((w, i) => {
    if (i % 2 === 0) rects.push(<rect key={i} x={x} y={0} width={w} height={height} fill="#1C1917" />);
    x += w;
  });
  return (
    <svg
      viewBox={`0 0 ${total} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Barcode ${value}`}
      className={className}
      style={{ display: 'block', shapeRendering: 'crispEdges', width: '100%', height: `${height}px` }}
    >
      <rect width={total} height={height} fill="#FFFFFF" />
      {rects}
    </svg>
  );
};

// If the official VNPay logo is dropped into src/assets/logos/vnpay.(svg|png) it is used automatically;
// otherwise a plain text lockup is shown.
const vnpayLogoFiles = import.meta.glob('../assets/logos/vnpay.{svg,png}', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;
const vnpayLogoUrl = Object.values(vnpayLogoFiles)[0];

const VnpayMark: React.FC<{ height?: number }> = ({ height = 18 }) =>
  vnpayLogoUrl ? (
    <img src={vnpayLogoUrl} alt="VNPAY" style={{ height: `${height}px`, width: 'auto', display: 'block' }} />
  ) : (
    <span
      aria-label="VNPAY"
      className="font-bold leading-none"
      style={{ fontSize: `${height}px`, letterSpacing: '0.01em', fontStyle: 'italic' }}
    >
      <span style={{ color: '#ED1C24' }}>VN</span>
      <span style={{ color: '#005BAA' }}>PAY</span>
    </span>
  );

// Same convention for VietQR: drop the official file into src/assets/logos/ to use it.
const bankLogoFiles = import.meta.glob('../assets/logos/vietqr.{svg,png}', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;
const bankLogoUrl = (name: 'vietqr'): string | undefined =>
  Object.entries(bankLogoFiles).find(([path]) => path.includes(`/${name}.`))?.[1];

const VietQrMark: React.FC<{ height?: number }> = ({ height = 16 }) => {
  const url = bankLogoUrl('vietqr');
  return url ? (
    <img src={url} alt="VietQR" style={{ height: `${height}px`, width: 'auto', display: 'block' }} />
  ) : (
    <span aria-label="VietQR" className="font-extrabold leading-none" style={{ fontSize: `${height}px` }}>
      <span style={{ color: '#1A3C8E' }}>Viet</span>
      <span style={{ color: '#E31E24' }}>QR</span>
    </span>
  );
};

// Account number that shipped as sample data; a QR built from it must say it is not for real transfers.
const SAMPLE_BANK_ACCOUNT_DIGITS = '0071001234567';

function formatGatewayExpiry(value?: string): string {
  if (!value || !/^\d{14}$/.test(value)) return '';
  return `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)} ${value.slice(8, 10)}:${value.slice(10, 12)}`;
}

interface BankTransferBlockProps {
  airline: AirlineConfig;
  agency: AgencyConfig;
  transferNote: string;
  amountDue: number;
  showBankTransfer: boolean;
  showOnlinePayment: boolean;
  payment?: PaymentInfo;
}

// Bank transfer details + static VietQR from the receiving bank account (and VNPAY status when present).
const BankTransferBlock: React.FC<BankTransferBlockProps> = ({
  airline,
  agency,
  transferNote,
  amountDue,
  showBankTransfer,
  showOnlinePayment,
  payment,
}) => {
  const gatewayUrl = payment?.gatewayUrl?.trim() || '';
  const hasLink = showOnlinePayment && Boolean(gatewayUrl) && payment?.gatewayAmount === amountDue && amountDue > 0;
  // Only claim the gateway verified the payment when a signed callback came back successful.
  const gatewayVerified = payment?.gatewayResponseCode === '00';
  const gatewayExpiry = formatGatewayExpiry(payment?.gatewayExpires);
  if (!showBankTransfer && !hasLink) return null;
  const bankName = agency.bankName.trim();
  const account = agency.bankAccountNumber.trim();
  const holder = agency.bankAccountHolder.trim();
  const hasBank = Boolean(bankName && account);
  const qrPayload = hasBank ? buildVietQrPayload(bankName, account) : '';
  const isSample = account.replace(/\D/g, '') === SAMPLE_BANK_ACCOUNT_DIGITS;
  const activeQrPayload = qrPayload || (hasLink ? gatewayUrl : '');
  const usesGatewayQr = !qrPayload && hasLink;
  const showQrColumn = (showBankTransfer && hasBank) || hasLink;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-md" style={bandStyle(airline)}>
        <SectionTitle color={airline.primary}>Thông tin thanh toán</SectionTitle>
        <span className="flex items-center gap-2 px-2.5 py-1 rounded-md shrink-0" style={{ backgroundColor: '#FFFFFF' }}>
          {hasLink ? <VnpayMark height={20} /> : null}
          {hasLink && showBankTransfer ? <span style={{ width: '1px', height: '18px', backgroundColor: '#D4CFC3' }} /> : null}
          {showBankTransfer ? <VietQrMark height={18} /> : null}
        </span>
      </div>
      <div
        className="px-4 py-3.5"
        style={{ border: '1px solid #E4DFD4', borderRadius: '8px', backgroundColor: '#FFFFFF' }}
      >
        <div className="flex flex-col @min-[520px]:flex-row items-stretch justify-between gap-4">
          <div className="min-w-0 w-full @min-[520px]:flex-1 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-scale-base font-bold" style={{ color: '#1C1917' }}>
                <span>CỔNG THANH TOÁN TỰ ĐỘNG</span>
                {hasLink ? <VnpayMark height={24} /> : null}
              </div>

              {showBankTransfer && !hasBank && (
                <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  <b>Lưu ý:</b> Chưa cấu hình tài khoản ngân hàng nhận thanh toán. Hãy mở <b>Hồ sơ đại lý</b> để nhập
                  ngân hàng &amp; số tài khoản của đơn vị.
                </p>
              )}

              {((showBankTransfer && hasBank) || hasLink) && (
                <div className="grid grid-cols-1 @min-[520px]:grid-cols-2 gap-x-5 gap-y-3">
                  {showBankTransfer && hasBank && (
                    <>
                      {holder ? <BpField label="Chủ tài khoản" value={holder} /> : null}
                      <BpField label="Ngân hàng thụ hưởng" value={bankName} />
                      <BpField label="Số tài khoản" value={account} mono />
                      <BpField
                        label="Số tiền"
                        value={amountDue > 0 ? `${formatCurrency(amountDue)} VNĐ` : '—'}
                        tabular
                      />
                      <BpField label="Nội dung chuyển khoản" value={transferNote} />
                    </>
                  )}
                  {hasLink && (() => {
                    const gatewayFailed = Boolean(payment?.gatewayResponseCode) && !gatewayVerified;
                    const gwTone = gatewayVerified
                      ? { dot: '#059669', text: 'Đã được VNPAY xác thực' }
                      : gatewayFailed
                        ? { dot: '#DC2626', text: 'Thanh toán VNPAY chưa thành công' }
                        : { dot: '#D97706', text: 'Chờ thanh toán qua VNPAY' };
                    return (
                      <>
                        <div className="min-w-0">
                          <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
                            Trạng thái giao dịch
                          </div>
                          <div
                            className="inline-flex items-center gap-1.5 text-scale-base font-normal leading-snug break-words"
                            style={{ color: '#1C1917' }}
                          >
                            <span
                              aria-hidden="true"
                              className="shrink-0 rounded-full"
                              style={{ width: '8px', height: '8px', backgroundColor: gwTone.dot }}
                            />
                            <span>{gwTone.text}</span>
                          </div>
                        </div>
                        {gatewayExpiry ? <BpField label="Link thanh toán hiệu lực đến" value={gatewayExpiry} tabular /> : null}
                        {payment?.gatewayTxnRef ? <BpField label="Mã giao dịch VNPAY" value={payment.gatewayTxnRef} mono /> : null}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>

            {hasLink && (
              <div className="space-y-2 pt-2.5" style={{ borderTop: '1px solid #E4DFD4' }}>
                <div className="flex flex-wrap items-center gap-1.5">
                  {['Thẻ ATM nội địa', 'QR ngân hàng', 'Visa / Master / JCB'].map((m) => (
                    <span
                      key={m}
                      className="text-scale-base font-semibold px-2 py-0.5 rounded-full"
                      style={{ color: '#1C1917', backgroundColor: '#FAFAFA', border: '1px solid #E4DFD4' }}
                    >
                      {m}
                    </span>
                  ))}
                </div>
                <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  {gatewayVerified
                    ? 'Giao dịch đã được VNPAY xác thực thành công; vé được xuất sau khi đại lý kiểm tra lại.'
                    : payment?.gatewayResponseCode
                      ? `Giao dịch chưa thành công (${payment.gatewayResponseCode}${payment.gatewayMessage ? ` - ${payment.gatewayMessage}` : ''}). Vui lòng thanh toán lại hoặc liên hệ đại lý.`
                      : 'Quét mã QR bên cạnh hoặc mở link VNPAY để thanh toán; sau khi hoàn tất, đại lý kiểm tra giao dịch và xuất vé cho quý khách.'}
                </p>
              </div>
            )}
          </div>

          {showQrColumn && (
            <div
              className={`shrink-0 w-full flex flex-col items-center justify-center gap-2 p-3 ${usesGatewayQr ? '@min-[520px]:w-[232px]' : '@min-[520px]:w-[196px]'}`}
              style={{
                backgroundColor: '#FAFAFA',
                border: '1px solid #E4DFD4',
                borderTop: `3px solid ${airline.primary}`,
                borderRadius: '10px',
              }}
            >
              <span className="text-scale-base font-bold text-center leading-tight" style={{ color: '#1C1917' }}>
                {hasLink ? 'Quét để thanh toán' : 'QR chuyển khoản'}
              </span>
              {activeQrPayload ? (
                <div
                  className={usesGatewayQr ? 'p-1.5' : 'p-2'}
                  style={{ border: '1px solid #D4CFC3', borderRadius: '8px', backgroundColor: '#FFFFFF' }}
                >
                  <TicketQrCodeSvg payload={activeQrPayload} px={usesGatewayQr ? 196 : 148} />
                </div>
              ) : (
                <div
                  className="flex items-center justify-center px-3 py-3 text-center text-scale-base leading-snug"
                  style={{ width: '156px', minHeight: '148px', border: '1px dashed #D4CFC3', borderRadius: '8px', backgroundColor: '#FFFFFF', color: '#1C1917' }}
                >
                  Chưa nhận diện được ngân hàng. Kiểm tra tên ngân hàng trong &quot;Hồ sơ đại lý&quot;.
                </div>
              )}
              <span className="text-scale-base font-normal text-center leading-tight" style={{ color: '#1C1917' }}>
                Mở App Ngân hàng
              </span>
              {isSample && qrPayload ? (
                <span className="text-scale-base font-bold text-center leading-tight" style={{ color: '#B91C1C' }}>
                  QR mẫu, không dùng để chuyển khoản
                </span>
              ) : null}
              {hasLink ? <VnpayMark height={20} /> : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface BoardingCardProps {
  airline: AirlineConfig;
  flight: FlightInfo;
  passenger: Passenger;
  paxIndex: number;
  boardingPass?: BoardingPassInfo;
  qrPayload: string;
  visibility: TicketVisibility;
}

const BpField: React.FC<{ label: string; value: string; mono?: boolean; tabular?: boolean }> = ({
  label,
  value,
  mono,
  tabular,
}) => (
  <div className="min-w-0">
    <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
      {label}
    </div>
    <div
      className={`text-scale-base font-normal leading-snug break-words ${mono ? 'font-mono-num' : tabular ? 'font-tabular' : ''}`}
      style={{ color: '#1C1917' }}
    >
      {value || '—'}
    </div>
  </div>
);

// Boarding card modelled on a real airline boarding pass: main body + tear-off stub.
// Placeholders shown until the airline assigns seat / gate / boarding time; body and stub share them.
const BP_SEAT_PENDING = 'Tại quầy';
const BP_GATE_PENDING = 'Bảng điện tử';
const BP_BOARDING_PENDING = 'Trước 30 phút';
const BoardingPassCard: React.FC<BoardingCardProps> = ({
  airline,
  flight,
  passenger,
  paxIndex,
  boardingPass,
  qrPayload,
  visibility,
}) => {
  const title = passenger.gender === 'Nam' ? 'MR' : 'MS';
  const fullName = `${passenger.name.toUpperCase()} ${title}`;
  const seat = passenger.seatOutbound?.trim() || boardingPass?.seatNumber?.trim() || '';
  const gate = boardingPass?.boardingGate?.trim() || '';
  const boardingTime = boardingPass?.boardingTime?.trim() || '';
  const boardingGroup = boardingPass?.boardingGroup?.trim() || '';
  const checkInCounter = boardingPass?.checkInCounter?.trim() || '';
  const pnr = flight.pnr.trim().toUpperCase();
  const cabinShort = flight.cabin.replace(/\s*\(.*\)\s*/, '').trim() || flight.cabin;
  const classCode = (flight.cabin.match(/\(([^)]+)\)/)?.[1] || '').trim();
  const flightNo = flight.flightNo.toUpperCase();
  const route = `${flight.originCode.toUpperCase()} → ${flight.destCode.toUpperCase()}`;
  const shortDate = flight.date.replace(/^[^,]+,\s*/, '');
  const seqNo = String(paxIndex + 1).padStart(3, '0');
  const bagSummary = passenger.baggageOutbound?.trim() || flight.baggageCarry;
  const barcodeValue = `${pnr || 'PENDING'}-${flight.originCode.toUpperCase()}${flight.destCode.toUpperCase()}-${flightNo}${seat ? `-${seat}` : ''}`;

  return (
    <div
      className="@container overflow-hidden"
      style={{ border: '1px solid #D4CFC3', borderRadius: '10px', backgroundColor: '#FFFFFF' }}
    >
      <div className="grid grid-cols-1 @min-[640px]:grid-cols-[1fr_236px]">
        {/* Main body */}
        <div className="p-4 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AirlineLogoMini airline={airline.code} size={24} />
              <AirlineLogoCompact airline={airline.code} height={24} />
            </div>
            <div className="hidden @min-[520px]:block text-center leading-tight whitespace-nowrap">
              <div className="text-scale-base font-semibold" style={{ color: airline.primary }}>
                Thẻ lên máy bay
              </div>
            </div>
            <div
              className="text-right leading-tight whitespace-nowrap shrink-0 text-[15px] @min-[520px]:text-[19px]"
              style={{ ...titleFontStyle(airline), color: '#1C1917' }}
            >
              {cabinShort}
            </div>
          </div>

          <div className="grid grid-cols-1 @min-[520px]:grid-cols-[1fr_auto] gap-3 items-baseline">
            <BpField label="Họ và tên / Name" value={fullName} />
            <BpField label="Số thứ tự / SEQ" value={seqNo} tabular />
          </div>

          <div
            className="grid grid-cols-1 @min-[520px]:grid-cols-3 gap-2.5 p-3"
            style={{
              backgroundColor: '#FAFAFA',
              border: '1px solid #D4CFC3',
              borderLeft: '1px solid #D6D3D1',
              borderRadius: '8px',
            }}
          >
            <div className="min-w-0">
              <div className="text-scale-base font-semibold leading-tight whitespace-nowrap" style={{ color: '#1C1917' }}>
                Ghế / Seat
              </div>
              <div
                className={`${seat ? 'font-mono-num' : 'font-tabular'} font-bold leading-tight mt-0.5 text-[18px] @min-[520px]:text-[20px]`}
                style={{ color: '#1C1917' }}
              >
                {seat || BP_SEAT_PENDING}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-scale-base font-semibold leading-tight whitespace-nowrap" style={{ color: '#1C1917' }}>
                Cửa / Gate
              </div>
              <div
                className={`${gate ? 'font-mono-num' : 'font-tabular'} font-bold leading-tight mt-0.5 text-[18px] @min-[520px]:text-[20px]`}
                style={{ color: '#1C1917' }}
              >
                {gate || BP_GATE_PENDING}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-scale-base font-semibold leading-tight whitespace-nowrap" style={{ color: '#1C1917' }}>
                Lên tàu / Boarding
              </div>
              <div
                className="font-tabular font-bold leading-tight mt-0.5 text-[18px] @min-[520px]:text-[20px]"
                style={{ color: '#1C1917' }}
              >
                {boardingTime || BP_BOARDING_PENDING}
              </div>
            </div>
          </div>

          <div
            className="grid grid-cols-2 @min-[520px]:grid-cols-4 gap-x-4 gap-y-3 px-3 py-2.5"
            style={{ backgroundColor: airline.soft, borderRadius: '6px' }}
          >
            <BpField label="Nơi đi / From" value={`${flight.originCity} (${flight.originCode.toUpperCase()})`} />
            <BpField label="Nơi đến / To" value={`${flight.destCity} (${flight.destCode.toUpperCase()})`} />
            <BpField label="Ngày / Date" value={shortDate} />
            <BpField label="Chuyến bay / Flight" value={flightNo} mono />
          </div>

          <div className="grid grid-cols-2 @min-[520px]:grid-cols-4 gap-x-4 gap-y-3">
            <BpField label="Giờ khởi hành / Dep" value={flight.depTime} tabular />
            <BpField label="Giờ hạ cánh / Arr" value={flight.arrTime} tabular />
            <BpField label="Hạng ghế / Class" value={classCode || cabinShort} mono />
            <BpField label="PNR" value={pnr} mono />
          </div>

          {(visibility.terminalInfo || visibility.baggage || visibility.ticketNumber || boardingGroup || checkInCounter) && (
            <div
              className="grid grid-cols-1 @min-[520px]:grid-cols-3 gap-x-4 gap-y-2.5 pt-2.5"
              style={{ borderTop: '1px solid #E4DFD4' }}
            >
              {visibility.terminalInfo && (
                <>
                  <BpField label="Sân bay đi" value={flight.originAirport} />
                  <BpField label="Sân bay đến & Nhà ga" value={flight.destAirport} />
                </>
              )}
              {visibility.baggage && (
                <BpField label="Hành lý / Baggage" value={bagSummary} />
              )}
              {boardingGroup && (
                <BpField label="Nhóm lên tàu / Zone" value={boardingGroup} mono />
              )}
              {checkInCounter && (
                <BpField label="Quầy thủ tục / Check-in" value={checkInCounter} mono />
              )}
              {visibility.ticketNumber && (
                <BpField label="Số vé / E-Ticket" value={passenger.ticketNumber} mono />
              )}
            </div>
          )}

          <div className="flex flex-col @min-[520px]:flex-row items-start @min-[520px]:items-center gap-3 pt-1">
            <div className="shrink-0" style={{ width: '210px' }}>
              <Code128Barcode value={barcodeValue} height={48} />
            </div>
            {visibility.qr && (
              <div
                className="shrink-0 p-1"
                style={{ backgroundColor: '#FFFFFF', border: '1px solid #D4CFC3', borderRadius: '6px' }}
              >
                <TicketQrCodeSvg payload={qrPayload} px={74} />
              </div>
            )}
            <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
              <span className="font-semibold">Cửa ra máy bay đóng 15 phút trước giờ khởi hành.</span> Hành khách đến
              muộn có thể không được vận chuyển.
            </p>
          </div>
        </div>

        {/* Tear-off stub — horizontal dashed rule below 640px, vertical dashed rule from 640px up */}
        <div
          className="p-4 space-y-2.5 min-w-0 relative border-t-2 @min-[640px]:border-t-0 @min-[640px]:border-l-2 border-dashed"
          style={{ backgroundColor: '#FAFAFA', borderColor: '#C9C3B6' }}
        >
          <div className="@min-[640px]:hidden text-scale-base text-center" style={{ color: '#1C1917', marginTop: '-6px' }}>
            ✂ cắt tại đây / tear here
          </div>
          <div className="flex items-center justify-between gap-2">
            <AirlineLogoMini airline={airline.code} size={26} />
            <span className="text-scale-base font-semibold" style={{ color: airline.primary }}>
              Thẻ lên máy bay
            </span>
          </div>
          <BpField label="Tên / Name" value={fullName} />
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <div className="col-span-2">
              <BpField label="Chặng / From-To" value={route} mono />
            </div>
            <BpField label="Chuyến bay" value={flightNo} mono />
            <BpField label="Ghế / Seat" value={seat || BP_SEAT_PENDING} mono={Boolean(seat)} />
            <BpField label="Ngày / Date" value={shortDate} />
            <BpField label="Giờ bay" value={flight.depTime} tabular />
            <BpField label="Boarding" value={boardingTime || BP_BOARDING_PENDING} tabular />
            <BpField label="Cửa / Gate" value={gate || BP_GATE_PENDING} mono={Boolean(gate)} />
            <BpField label="PNR" value={pnr} mono />
            <BpField label="SEQ" value={seqNo} tabular />
            {boardingGroup && <BpField label="Zone" value={boardingGroup} mono />}
            {checkInCounter && <BpField label="Quầy" value={checkInCounter} mono />}
            {visibility.ticketNumber && passenger.ticketNumber?.trim() && (
              <div className="col-span-2">
                <BpField label="Số vé / E-Ticket" value={passenger.ticketNumber} mono />
              </div>
            )}
          </div>
          <div>
            <Code128Barcode value={barcodeValue} height={40} />
          </div>
        </div>
      </div>
    </div>
  );
};


function splitAirportTerminal(raw: string): { airport: string; terminal: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { airport: '', terminal: '' };
  const parts = trimmed.split(/\s*[•·]\s*/).filter(Boolean);
  if (parts.length <= 1) return { airport: trimmed, terminal: '' };
  return { airport: parts[0], terminal: parts.slice(1).join(' · ') };
}

export const TicketPreviewCard: React.FC<TicketPreviewCardProps> = ({
  captureRef,
  mode,
  airline,
  routeType,
  flight,
  passengers,
  pricing,
  payment,
  agency,
  passengerPrivacy = { showIdNumber: true, showPhone: true, maskSensitive: false },
  boardingPass,
  visibility = DEFAULT_TICKET_VISIBILITY,
}) => {
  const segments = effectiveSegments(flight);
  const multiSegment = segments.length > 1;
  const isQuote = mode === 'quote';
  const isBoarding = mode === 'boarding';
  const isConfirm = mode === 'confirm';
  const isEticket = mode === 'eticket';
  const isPnr = mode === 'pnr';
  const isInvoice = mode === 'invoice';
  const isIntl = routeType === 'international';
  const fareRules = summarizeFareRules(flight.cabin);

  const selectedAddOns = pricing.addOns.filter((item) => item.selected && item.quantity > 0);
  // One formula for the whole app: see computePriceBreakdown in utils/payment.ts.
  const {
    base: basePrice,
    serviceFee,
    addOns: addOnsTotal,
    subtotal,
    discount: discountAmount,
    finalPrice,
  } = computePriceBreakdown(pricing);
  const rawPromoCode = pricing.promoCode.trim().toUpperCase();

  const { status: payStatus, paid: paidNum, remaining: remainingNum } = resolvePayment(payment, mode, finalPrice);
  const PAY_PALETTE = {
    unpaid: { bg: '#FEF2F2', fg: '#B91C1C', bd: '#FECACA', text: 'Chưa thanh toán' },
    partial: { bg: '#FFFBEB', fg: '#92400E', bd: '#FDE68A', text: 'Thanh toán một phần' },
    paid: { bg: '#ECFDF5', fg: '#047857', bd: '#A7F3D0', text: 'Đã thanh toán' },
  }[payStatus];
  // Only print explicit payment method when confirmed or explicitly set (never auto-label VNPay on e-ticket).
  const payMethod =
    payStatus !== 'unpaid' && payment?.status !== 'auto' ? payment?.method || '' : '';
  const issuedNow = React.useMemo(() => new Date(), [mode, flight.pnr]);
  const issueDate = formatDateVN(issuedNow);
  const issuedAt = formatDateTimeVN(issuedNow);
  const docNumber = buildDocNumber(mode, flight.pnr, issuedNow);
  const invoiceNo = docNumber;
  const validityHours = agency.quoteValidityHours || 24;
  const quoteValidUntil = formatDateTimeVN(new Date(issuedNow.getTime() + validityHours * 60 * 60 * 1000));
  const showAgency = visibility.agencyBranding && isAgencyConfigured(agency);
  const transferNote =
    payment?.transferNote?.trim() ||
    buildTransferNote(flight.pnr, flight.originCode, flight.destCode, flight.flightNo, isQuote);
  const cleanPnrUpper = flight.pnr.trim().toUpperCase();
  const effectiveLookupQrPayload =
    flight.qrCustomData.trim() || buildAirlineVerifyUrl(airline.code, cleanPnrUpper);
  const invoiceDueDate =
    payStatus !== 'paid' ? payment?.paymentDueDate?.trim() || flight.timeLimit.trim() : '';

  // Number the section bands I, II, III... in the order they are actually shown on this document.
  useLayoutEffect(() => {
    const nums = captureRef.current?.querySelectorAll<HTMLElement>('[data-sec-num]');
    let n = 0;
    nums?.forEach((el) => {
      const hiddenAncestor = el.closest('.hidden');
      if (hiddenAncestor && captureRef.current?.contains(hiddenAncestor)) {
        el.textContent = '';
        return;
      }
      el.textContent = `${ROMAN[n] ?? n + 1}. `;
      n += 1;
    });
  });

  return (
    <div id="ticket-capture-area" ref={captureRef} className="w-full tk-bg-white tk-text-ink @container">
      <div className="w-full" style={{ height: '5px', backgroundColor: airline.primary }} />
      {/* Airline identity header: white ground preserves the full-colour logo in captures. */}
      <div
          className="px-4 pt-3 lg:px-5 lg:pt-4 flex items-center justify-between gap-3 lg:gap-4"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#1C1917',
          paddingLeft: 'var(--space-4)',
          paddingRight: 'var(--space-4)',
          paddingTop: 'var(--space-3)',
        }}
      >
        <div className="flex items-center min-w-0">
          {isBoarding ? (
            <div className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>
              {airline.iata} · {airline.name}
            </div>
          ) : (
          <AirlineLogoFull airline={airline.code} />
          )}
        </div>
        <div className="text-right min-w-0 max-w-[56%] leading-snug">
          {showAgency && agency.logo && (
            <img
              src={agency.logo}
              alt={agency.name}
              style={{ height: '34px', width: 'auto', maxWidth: '150px', objectFit: 'contain', marginLeft: 'auto', marginBottom: '4px', display: 'block' }}
            />
          )}
          {showAgency && (
            <div
              className="text-scale-base font-serif break-words"
              style={{
                color: '#1C1917',
                fontFamily: '"Source Serif 4", Georgia, serif',
                fontWeight: 600,
              }}
            >
              {agency.name}
            </div>
          )}
          {!isInvoice && (
            <div className="text-scale-base font-tabular" style={{ color: '#1C1917' }}>
              Số: <b style={{ color: '#1C1917' }}>{docNumber}</b>
            </div>
          )}
          <div className="text-scale-base font-tabular" style={{ color: '#1C1917' }}>
            Lập lúc {issuedAt}
          </div>
        </div>
      </div>

      {/* Document title centred beneath the identity row — the ticket's primary heading */}
      <div
        className="px-4 pb-2 lg:px-5 lg:pb-2.5 text-center"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#1C1917',
          paddingLeft: 'var(--space-4)',
          paddingRight: 'var(--space-4)',
          paddingBottom: 'var(--space-2)',
          paddingTop: 'var(--space-2)',
        }}
      >
        <h2
          style={{
            ...titleFontStyle(airline),
            fontSize: '23px',
            color: '#1C1917',
            lineHeight: 1.25,
            letterSpacing: '0',
            margin: 0,
          }}
        >
          {DOC_TYPE_LABELS[mode]}
        </h2>
        <div
          aria-hidden="true"
          style={{
            width: '52px',
            height: '1px',
            margin: 'var(--space-2) auto 0',
            backgroundColor: airline.border,
            borderRadius: '0',
          }}
        />
      </div>

      {/* Main white ticket body (strict dark ink on crisp white) */}
      <div className="p-4 space-y-3 lg:p-5 lg:space-y-4" style={{
        backgroundColor: '#FFFFFF',
        color: '#1C1917',
        padding: 'var(--space-2) var(--space-5) var(--space-5)',
      }}>
        {/* Quote recipient & passenger count summary */}
        {isQuote && visibility.quoteRecipient && (
          <div
            className="px-3 py-2 flex flex-col @min-[520px]:flex-row @min-[520px]:items-center justify-between gap-2"
            style={{
              border: '1px solid #E4DFD4',
              borderLeft: '1px solid #D6D3D1',
              borderRadius: '8px',
              backgroundColor: '#FAFAFA',
              color: '#1C1917',
            }}
          >
            <div className="space-y-0.5 min-w-0">
              <div className="text-scale-base">
                <span className="font-semibold">Kính gửi: </span>
                <span className="font-bold">
                  {pricing.quoteRecipient?.trim() || 'Quý khách hàng'}
                </span>
              </div>
              <div className="text-scale-base">
                <span className="font-semibold">Phạm vi báo giá: </span>
                <span className="font-normal">
                  {passengers.length} hành khách · Hành trình {isIntl ? 'Quốc tế' : 'Nội địa'}{multiSegment ? ' (Khứ hồi)' : ''}
                </span>
              </div>
            </div>
            {pricing.showPrice && finalPrice > 0 && passengers.length > 1 && (
              <div className="text-left @min-[520px]:text-right shrink-0">
                <div className="text-scale-base font-tabular font-bold">
                  {formatCurrency(Math.round(finalPrice / passengers.length))} VNĐ / Khách
                </div>
              </div>
            )}
          </div>
        )}

        {/* Booking panel: PNR, status, deadline/issue date and lookup QR (Confirm / PNR / E-Ticket) */}
        {!isQuote && !isBoarding && !isInvoice && (() => {
          const cleanPnr = flight.pnr.trim().toUpperCase();
          const defaultVerifyUrl = buildAirlineVerifyUrl(airline.code, cleanPnr);
          const customData = flight.qrCustomData.trim();
          const effectivePayload = customData || defaultVerifyUrl;
          const isUrlPayload = /^https?:\/\//i.test(effectivePayload);
          const statusOk = /xuất vé|đã xác nhận|confirmed|issued/i.test(String(flight.status));
          const labelStyle = { color: '#1C1917', letterSpacing: '0' } as const;

          return (
            <div
              className="px-3 py-3 @min-[520px]:px-4 flex flex-col @min-[520px]:flex-row items-start @min-[520px]:items-center justify-between gap-3 @min-[520px]:gap-4"
              style={{
                border: '1px solid #E4DFD4',
                borderLeft: '1px solid #D6D3D1',
                borderRadius: '8px',
                backgroundColor: '#FAFAFA',
              }}
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <div className="text-scale-base font-semibold uppercase" style={labelStyle}>
                    Mã đặt chỗ (PNR)
                  </div>
                  <div
                    className="font-mono-num font-bold leading-tight"
                    style={{ color: '#1C1917', fontSize: '30px', letterSpacing: '0.08em' }}
                  >
                    {cleanPnr || '---'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-scale-base" style={{ color: '#1C1917' }}>
                  {visibility.bookingStatus && (
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold">Trạng thái:</span>
                      <span
                        className="font-normal"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.status === 'Giữ chỗ' ? 'Giữ ghế' : flight.status}
                      </span>
                    </div>
                  )}
                  {visibility.paymentStatus && (
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold">Thanh toán:</span>
                      <span
                        className="font-normal"
                        style={{ color: '#1C1917' }}
                      >
                        {PAY_PALETTE.text}
                        {payStatus === 'partial' && payment?.paidAmount ? ` · đã trả ${payment.paidAmount} VNĐ` : ''}
                        {payMethod ? ` · ${payMethod}` : ''}
                      </span>
                    </div>
                  )}
                  {visibility.holdDeadline && (
                    <div>
                      <span className="font-semibold" style={{ color: '#1C1917' }}>
                        {isEticket ? 'Ngày xuất vé' : 'Hạn giữ ghế'}:
                      </span>{' '}
                      <span className="font-tabular text-scale-base font-normal" style={{ color: '#1C1917' }}>
                        {isEticket ? issueDate : flight.timeLimit || 'Theo quy định hãng'}
                      </span>
                    </div>
                  )}
                </div>
                <div className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  <span className="font-semibold">{airline.name}</span>
                  {isEticket
                    ? ` · Đầu số vé ${airline.ticketPrefix}`
                    : ` · Mã hãng ${airline.iata}`}
                  {isUrlPayload
                    ? ` · Quét QR để tra cứu đặt chỗ trên website ${airline.name}`
                    : customData
                      ? ` · ${customData}`
                      : null}
                </div>
              </div>

              {visibility.qr && (
                <div className="shrink-0 flex flex-col items-center gap-1 self-center @min-[520px]:self-auto">
                  <div
                    className="p-1.5"
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #D4CFC3',
                      borderRadius: '8px',
                    }}
                  >
                    <TicketQrCodeSvg payload={effectivePayload} px={104} />
                  </div>
                  <span className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>
                    Quét để tra cứu
                  </span>
                </div>
              )}
            </div>
          );
        })()}

        {/* Invoice header: number, date, customer and itinerary summary */}
        {isInvoice && (
          <div className="space-y-4">
            <div
              className="px-5 py-4 space-y-2"
              style={{
                border: '1px solid #E4DFD4',
                borderLeft: '1px solid #D6D3D1',
                borderRadius: '8px',
                backgroundColor: '#FAFAFA',
              }}
            >
              {/* Number on the left, payment stamp pinned top-right so it never wraps under the details */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-scale-base font-semibold uppercase" style={{ color: '#1C1917', letterSpacing: '0' }}>
                    Số hóa đơn
                  </div>
                  <div className="font-mono-num font-bold leading-tight text-[15px] @min-[520px]:text-[22px]" style={{ color: '#1C1917', letterSpacing: '0.02em' }}>
                    {invoiceNo}
                  </div>
                </div>
                {visibility.invoiceStamp && (
                  <div
                    className="shrink-0 text-center px-3 py-1.5 @min-[520px]:px-4 @min-[520px]:py-2"
                    style={{ border: `2px solid ${PAY_PALETTE.fg}`, borderRadius: '8px', color: PAY_PALETTE.fg, backgroundColor: PAY_PALETTE.bg }}
                  >
                    <div className="font-bold uppercase text-scale-base whitespace-nowrap" style={{ letterSpacing: '0.04em', color: PAY_PALETTE.fg }}>
                      {PAY_PALETTE.text}
                    </div>
                    {payMethod ? <div className="text-scale-base font-semibold" style={{ color: PAY_PALETTE.fg }}>{payMethod}</div> : null}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-scale-base" style={{ color: '#1C1917' }}>
                <span>
                  Ngày lập: <b className="font-tabular text-scale-base" style={{ color: '#1C1917' }}>{issueDate}</b>
                </span>
                <span>
                  Mã đặt chỗ:{' '}
                  <b className="font-mono-num text-scale-base" style={{ color: '#1C1917' }}>
                    {flight.pnr.trim().toUpperCase() || '---'}
                  </b>
                </span>
                {invoiceDueDate ? (
                  <span>
                    Hạn thanh toán: <b className="font-tabular text-scale-base" style={{ color: '#1C1917' }}>{invoiceDueDate}</b>
                  </span>
                ) : null}
              </div>
            </div>

            {visibility.buyerInfo && (
              <div className="space-y-2">
                <div
                  className="flex items-center justify-between px-3.5 py-2 rounded-md"
                  style={bandStyle(airline)}
                >
                  <SectionTitle color={airline.primary}>Thông tin bên mua / Xuất hóa đơn</SectionTitle>
                </div>
                {payment?.buyerName?.trim() ||
                payment?.buyerTaxCode?.trim() ||
                payment?.buyerAddress?.trim() ||
                payment?.buyerEmail?.trim() ? (
                  <div
                    className="px-4 py-3 grid grid-cols-1 @min-[520px]:grid-cols-2 gap-x-5 gap-y-2 text-scale-base"
                    style={{ border: '1px solid #E4DFD4', borderRadius: '8px', backgroundColor: '#FFFFFF' }}
                  >
                    {payment?.buyerName?.trim() ? (
                      <BpField label="Đơn vị / Người mua" value={payment.buyerName.trim()} />
                    ) : null}
                    {payment?.buyerTaxCode?.trim() ? (
                      <BpField label="Mã số thuế" value={payment.buyerTaxCode.trim()} mono />
                    ) : null}
                    {payment?.buyerAddress?.trim() ? (
                      <BpField label="Địa chỉ đơn vị" value={payment.buyerAddress.trim()} />
                    ) : null}
                    {payment?.buyerEmail?.trim() ? (
                      <BpField label="Email nhận hóa đơn" value={payment.buyerEmail.trim()} />
                    ) : null}
                  </div>
                ) : (
                  <div className="px-1 text-scale-base" style={{ color: '#1C1917' }}>
                    Quý khách cần xuất Hóa đơn GTGT điện tử vui lòng cung cấp Tên đơn vị, Mã số thuế và Email kế toán trong ngày.
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <div
                className="flex items-center justify-between px-3.5 py-2 rounded-md"
                style={bandStyle(airline)}
              >
                <SectionTitle color={airline.primary}>Khách hàng & Vé áp dụng</SectionTitle>
                <BandPill>{passengers.length} hành khách</BandPill>
              </div>
              <div className="px-1 space-y-1 text-scale-base">
                {passengers.map((p, idx) => (
                  <div key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="font-bold">
                      {idx + 1}. {p.gender === 'Nam' ? 'MR' : 'MS'} {p.name.toUpperCase()}
                    </span>
                    {visibility.ticketNumber && p.ticketNumber?.trim() ? (
                      <span style={{ color: '#1C1917' }}>
                        <b className="font-semibold">Số vé:</b>{' '}
                        <span className="font-mono-num">{p.ticketNumber.trim()}</span>
                      </span>
                    ) : null}
                  </div>
                ))}
                {passengerPrivacy.showPhone && passengers[0]?.phone ? (
                  <div className="pt-1" style={{ color: '#1C1917' }}>
                    <b className="font-semibold">Điện thoại liên hệ:</b>{' '}
                    <span className="font-tabular">
                      {passengerPrivacy.maskSensitive ? maskPhoneNumber(passengers[0].phone) : passengers[0].phone}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              <div
                className="flex items-center justify-between px-3.5 py-2 rounded-md"
                style={bandStyle(airline)}
              >
                <SectionTitle color={airline.primary}>Hành trình</SectionTitle>
                <BandPill>{multiSegment ? 'Khứ Hồi' : 'Một Chiều'}</BandPill>
              </div>
              <div className="px-1 text-scale-base space-y-0.5">
                <div className="font-bold">
                  {flight.flightNo.toUpperCase()} · {flight.originCity} ({flight.originCode.toUpperCase()}) → {flight.destCity} ({flight.destCode.toUpperCase()})
                </div>
                <div style={{ color: '#1C1917' }}>
                  {flight.date} · {flight.depTime} – {flight.arrTime} · {flight.cabin}
                </div>
                {visibility.terminalInfo && (
                  <div style={{ color: '#1C1917' }}>
                    {flight.originAirport} → {flight.destAirport} · Tàu bay {flight.aircraft}
                  </div>
                )}
                {visibility.baggage && (
                  <div style={{ color: '#1C1917' }}>
                    Hành lý: Ký gửi {flight.baggageChecked} · Xách tay {flight.baggageCarry}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* One real-style boarding card (body + stub) per passenger */}
        {isBoarding && (
          <div className="space-y-4">
            {passengers.map((p, idx) => (
              <BoardingPassCard
                key={p.id}
                airline={airline}
                flight={flight}
                passenger={p}
                paxIndex={idx}
                boardingPass={boardingPass}
                qrPayload={effectiveLookupQrPayload}
                visibility={visibility}
              />
            ))}
            {visibility.boardingDisclaimer && (
              <div
                className="px-4 py-3 text-scale-base leading-snug"
                style={{
                  border: '1px solid #E4DFD4',
                  borderLeft: '1px solid #D6D3D1',
                  borderRadius: '8px',
                  backgroundColor: '#FAFAFA',
                  color: '#1C1917',
                }}
              >
                <span className="font-semibold">Khuyến cáo sử dụng Thẻ lên máy bay: </span>
                Đây là bản tóm tắt thông tin check-in do đại lý hỗ trợ. Khi qua cửa kiểm soát an ninh và cửa ra tàu bay,
                Quý khách vui lòng xuất trình Thẻ lên máy bay chính thức (có mã QR 2D của hãng) trên ứng dụng/website{' '}
                {airline.name} hoặc bản in tại quầy thủ tục sân bay.
              </div>
            )}
          </div>
        )}

        {/* Passenger Information Block (Confirm / PNR / E-Ticket) */}
        {!isQuote && !isBoarding && !isInvoice && (
          <div className="space-y-2">
            <div
              className="flex items-center justify-between px-3.5 py-2 rounded-md"
              style={bandStyle(airline)}
            >
              <SectionTitle color={airline.primary}>Thông tin hành khách</SectionTitle>
              <BandPill>{isIntl ? 'Vé quốc tế' : 'Vé nội địa'}</BandPill>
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
                      mono: false,
                      upper: true,
                    });
                    detailItems.push({ label: 'Hết hạn HC', value: p.passportExpiry });
                  }
                }

                if (visibility.dob && p.dob?.trim()) detailItems.push({ label: 'Ngày sinh', value: p.dob });

                if (passengerPrivacy.showPhone && p.phone?.trim()) {
                  const phoneDisplay = passengerPrivacy.maskSensitive
                    ? maskPhoneNumber(p.phone)
                    : p.phone;
                  detailItems.push({ label: 'Điện thoại', value: phoneDisplay });
                }

                const filledDetails = detailItems.filter((item) => item.value?.trim());
                const legItems = [
                  {
                    leg: 'Chiều đi',
                    seat: p.seatOutbound?.trim() || '',
                    bag: p.baggageOutbound?.trim() || '',
                  },
                  {
                    leg: 'Chiều về',
                    seat: p.seatReturn?.trim() || '',
                    bag: p.baggageReturn?.trim() || '',
                  },
                ].filter((item) => item.seat || item.bag);

                return (
                  <div
                    key={p.id}
                    className="p-3 text-scale-base space-y-2"
                    style={{
                      backgroundColor: '#FAFAFA',
                      border: '1px solid #E4DFD4',
                      borderRadius: '8px',
                      color: '#1C1917',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-scale-base" style={{ color: '#1C1917' }}>
                        {idx + 1}. {titlePrefix} {p.name.toUpperCase()}
                      </div>
                      {isEticket && visibility.ticketNumber && p.ticketNumber?.trim() && (
                        <div
                          className="px-2.5 py-0.5 text-scale-base font-mono-num font-bold"
                          style={{
                            backgroundColor: '#FFFFFF',
                            border: `1px solid ${airline.border}`,
                            borderRadius: '6px',
                            color: '#1C1917',
                          }}
                        >
                          Số vé: {p.ticketNumber.trim()}
                        </div>
                      )}
                    </div>
                    {filledDetails.length > 0 && (
                    <div
                      className={`grid ${
                        filledDetails.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                      } gap-x-4 gap-y-1.5 pt-2 text-scale-base`}
                      style={{ borderTop: '1px solid #E4DFD4' }}
                    >
                      {filledDetails.map((item) => (
                        <div key={item.label}>
                          <span className="font-semibold" style={{ color: '#1C1917' }}>{item.label}: </span>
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
                    )}
                    {visibility.paxExtras && (isConfirm || isPnr || isEticket) && legItems.length > 0 && (
                      <div
                        className={`grid ${legItems.length > 1 ? 'grid-cols-1 @min-[520px]:grid-cols-2' : 'grid-cols-1'} gap-3 pt-2.5`}
                        style={{ borderTop: '1px solid #E4DFD4' }}
                      >
                        {legItems.map(({ leg, seat, bag }) => (
                          <div
                            key={leg}
                            className="px-3 py-2"
                            style={{
                              backgroundColor: '#FFFFFF',
                              border: '1px solid #E4DFD4',
                              borderRadius: '6px',
                            }}
                          >
                            <div
                              className="text-scale-base font-semibold uppercase mb-1"
                              style={{ color: '#1C1917', letterSpacing: '0' }}
                            >
                              {leg}
                            </div>
                            {seat && (
                              <div className="flex items-baseline justify-between gap-2 text-scale-base">
                                <span className="font-semibold" style={{ color: '#1C1917' }}>Ghế</span>
                                <span className="font-mono-num font-normal" style={{ color: '#1C1917' }}>
                                  {seat}
                                </span>
                              </div>
                            )}
                            {bag && (
                              <div className="flex items-baseline justify-between gap-2 text-scale-base mt-0.5">
                                <span className="font-semibold" style={{ color: '#1C1917' }}>Hành lý</span>
                                <span className="font-tabular font-normal" style={{ color: '#1C1917' }}>
                                  {bag}
                                </span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Flight Segment Block */}
        <div className={isBoarding || isInvoice ? 'hidden' : 'space-y-2'}>
          <div
            className="flex items-center justify-between px-3.5 py-2 rounded-md"
            style={bandStyle(airline)}
          >
            <div className="flex items-center gap-2">
              <AirlineLogoMini airline={airline.code} size={30} />
              <SectionTitle color={airline.primary}>Thông tin chuyến bay</SectionTitle>
            </div>
            <BandPill>{multiSegment ? 'Khứ Hồi' : 'Một Chiều'}</BandPill>
          </div>

          <div
            className="overflow-hidden"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #E4DFD4',
              borderRadius: '6px',
            }}
          >
            {segments.map((segment, index) => {
              const checkedBag = parseBaggageAllowance(segment.baggageChecked || '1 KIỆN / 23KG');
              const carryBag = parseBaggageAllowance(segment.baggageCarry || '1 KIỆN / 10KG');
              return (
              <React.Fragment key={index}>
                {multiSegment && (
                  <div
                    className="px-3.5 py-2 lg:px-5 flex flex-wrap items-center justify-between gap-2 text-scale-base font-semibold"
                    style={{ color: airline.primary, backgroundColor: '#FFFFFF', borderTop: index > 0 ? '1px solid #E4DFD4' : undefined }}
                  >
                    <span>{segmentLabel(index, segments.length)}</span>
                    <span className="font-tabular">{segment.flightNo.toUpperCase()}</span>
                  </div>
                )}
                {/* Route Header Bar */}
                <div
                  className="px-3.5 py-3 lg:px-5 lg:py-3.5 flex items-center justify-center gap-3 lg:gap-5"
                  style={{ backgroundColor: '#FFFFFF', color: '#1C1917', borderBottom: `1px solid ${airline.border}` }}
                >
                  <div className="min-w-0 flex-1 flex items-center justify-center gap-3 lg:gap-5">
                    <span
                      className="min-w-0 flex-1 text-right leading-tight text-[17px] @min-[640px]:text-[22px]"
                      style={{ ...titleFontStyle(airline), color: airline.primary, letterSpacing: '0' }}
                    >
                      {segment.originCity}{multiSegment ? ` (${segment.originCode.toUpperCase()})` : null}
                    </span>
                    <span className="shrink-0 flex items-center gap-2" aria-hidden="true">
                      <span className="block @max-[520px]:hidden" style={{ width: '36px', height: 0, borderTop: `2px solid ${airline.accent}` }} />
                      <span className="flex items-center justify-center" style={{ width: '34px', height: '28px' }}>{multiSegment ? <span style={{ fontSize: '22px', color: airline.primary }}>→</span> : <AirlineRouteAccent code={airline.code} />}</span>
                      <span className="block @max-[520px]:hidden" style={{ width: '36px', height: 0, borderTop: `2px solid ${airline.accent}` }} />
                    </span>
                    <span
                      className="min-w-0 flex-1 text-left leading-tight text-[17px] @min-[640px]:text-[22px]"
                      style={{ ...titleFontStyle(airline), color: airline.primary, letterSpacing: '0' }}
                    >
                      {segment.destCity}{multiSegment ? ` (${segment.destCode.toUpperCase()})` : null}
                    </span>
                  </div>
                </div>

                {/* Responsive Segment Details: stacked under 520px (460px PNG), 2-column from 520px (820px preview) */}
                <div
                  className="p-3.5 lg:p-5 flex flex-col @min-[520px]:flex-row items-stretch gap-3.5 @min-[520px]:gap-5 min-w-0"
                  style={{ backgroundColor: '#FFFFFF', color: '#1C1917' }}
                >
                  {/* Schedule & Airports */}
                  <div
                    className="w-full @min-[520px]:w-[62%] min-w-0 @min-[520px]:pr-4 @min-[520px]:border-r flex flex-col justify-between space-y-2 lg:space-y-2.5 overflow-hidden"
                    style={{ borderColor: '#E4DFD4' }}
                  >
                    <div className="min-w-0">
                      <div className="text-scale-base font-semibold truncate" style={{ color: '#1C1917' }}>
                        {segment.date}
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0 shrink-0 flex flex-col items-start">
                          <span
                            className="text-2xl @min-[640px]:text-3xl font-tabular font-bold leading-none"
                            style={{ color: '#1C1917' }}
                          >
                            {segment.depTime}
                          </span>
                          <span
                            className="text-scale-base font-tabular font-bold leading-none mt-2"
                            style={{ color: '#1C1917' }}
                          >
                            {segment.originCode.toUpperCase()}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 flex flex-col items-center text-center px-1">
                          <span
                            className="text-scale-base font-normal leading-tight break-words"
                            style={{ color: '#1C1917' }}
                          >
                            {segment.duration}
                          </span>
                          <div
                            className="w-full max-w-[68px] mx-auto mt-1.5"
                            style={{ height: '1px', backgroundColor: '#E4DFD4' }}
                          />
                        </div>

                        <div className="min-w-0 shrink-0 flex flex-col items-end text-right">
                          <span
                            className="text-2xl @min-[640px]:text-3xl font-tabular font-bold leading-none"
                            style={{ color: '#1C1917' }}
                          >
                            {segment.arrTime}
                          </span>
                          <span
                            className="text-scale-base font-tabular font-bold leading-none mt-2"
                            style={{ color: '#1C1917' }}
                          >
                            {segment.destCode.toUpperCase()}
                          </span>
                        </div>
                      </div>
                    </div>

                    {visibility.terminalInfo && (() => {
                      const origMeta = splitAirportTerminal(segment.originAirport);
                      const destMeta = splitAirportTerminal(segment.destAirport);
                      return (
                        <div
                          className="grid grid-cols-2 gap-3 pt-0.5 items-start min-w-0 text-xs"
                          style={{ color: '#1C1917' }}
                        >
                            <div className="min-w-0 leading-snug">
                              <div className="font-medium break-words">{origMeta.airport || '---'}</div>
                              {origMeta.terminal ? (
                                <div style={{ color: '#44403C' }}>{origMeta.terminal}</div>
                              ) : null}
                            </div>
                          <div className="min-w-0 text-right leading-snug">
                            <div className="font-medium break-words">{destMeta.airport || '---'}</div>
                            {destMeta.terminal ? (
                              <div style={{ color: '#44403C' }}>{destMeta.terminal}</div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Aircraft, Cabin, Baggage & optional E-ticket boarding details */}
                  <div
                    className="w-full @min-[520px]:w-[38%] pt-2.5 @min-[520px]:pt-0 border-t @min-[520px]:border-t-0 min-w-0 flex flex-col justify-between space-y-2 lg:space-y-2.5 text-scale-base overflow-hidden"
                    style={{ color: '#1C1917', borderColor: '#E4DFD4' }}
                  >
                    <div className="space-y-1 min-w-0">
                      {visibility.terminalInfo && (
                        <div className="break-words">
                          <span className="font-semibold" style={{ color: '#1C1917' }}>Tàu bay: </span>
                          <span className="font-normal">{segment.aircraft || flight.aircraft}</span>
                        </div>
                      )}
                      <div className="break-words">
                        <span className="font-semibold" style={{ color: '#1C1917' }}>Hạng ghế: </span>
                        <span className="font-normal">{segment.cabin}</span>
                      </div>
                      {isEticket &&
                        (boardingPass?.seatNumber?.trim() ||
                          boardingPass?.boardingGate?.trim() ||
                          boardingPass?.boardingTime?.trim()) && (
                          <div className="break-words">
                            <span className="font-semibold" style={{ color: '#1C1917' }}>Check-in: </span>
                            <span className="font-normal">
                              {[
                                boardingPass?.seatNumber?.trim() ? `Ghế ${boardingPass.seatNumber.trim()}` : '',
                                boardingPass?.boardingGate?.trim() ? `Cửa ${boardingPass.boardingGate.trim()}` : '',
                                boardingPass?.boardingTime?.trim() ? `Lên tàu ${boardingPass.boardingTime.trim()}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </div>
                        )}
                    </div>

                    {visibility.baggage && (
                    <div className="pt-2 space-y-1" style={{ borderTop: '1px solid #E4DFD4' }}>
                      {/* Hành lý xách tay hiện trước ký gửi */}
                      <div className="flex items-start gap-1.5">
                        <div className="flex items-center -space-x-1 pt-0.5 shrink-0">
                          {carryBag.included ? (
                            Array.from({ length: carryBag.pieces }).map((_, idx) => (
                              <CarryOnBagSvg key={idx} color={airline.primary} size={20} />
                            ))
                          ) : (
                            <CarryOnBagSvg color={airline.primary} size={20} excluded />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
                            Hành lý xách tay:
                          </div>
                          <div
                            className="font-tabular font-normal leading-snug break-words"
                            style={{ color: '#1C1917' }}
                          >
                            {segment.baggageCarry}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-start gap-1.5">
                        <div className="flex items-center -space-x-1 pt-0.5 shrink-0">
                          {checkedBag.included ? (
                            Array.from({ length: checkedBag.pieces }).map((_, idx) => (
                              <CheckedLuggageSvg key={idx} color={airline.primary} size={20} />
                            ))
                          ) : (
                            <CheckedLuggageSvg color={airline.primary} size={20} excluded />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
                            Hành lý ký gửi:
                          </div>
                          <div
                            className="font-tabular font-normal leading-snug break-words"
                            style={{ color: '#1C1917' }}
                          >
                            {segment.baggageChecked}
                          </div>
                        </div>
                      </div>
                    </div>
                    )}
                  </div>
                </div>

              </React.Fragment>
              );
            })}

            {/* Registered Add-On Services strip when pricing block is hidden */}
            {!isConfirm && !pricing.showPrice && selectedAddOns.length > 0 && (
              <div
                className="px-3.5 py-2 flex flex-wrap items-center gap-1.5 text-scale-base"
                style={{
                  backgroundColor: '#FAFAFA',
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
        {(pricing.showPrice || isInvoice) && !isBoarding && (
          <div className="pt-1" style={{ backgroundColor: '#FFFFFF', color: '#1C1917' }}>
            <div
              className="px-3.5 py-2 mb-2 rounded-md flex items-center justify-between gap-2"
              style={bandStyle(airline)}
            >
              <SectionTitle color={airline.primary}>Chi tiết giá vé & ưu đãi</SectionTitle>
              {isInvoice && passengers.length > 0 && (
                <BandPill>{passengers.length} hành khách</BandPill>
              )}
            </div>

            <div className="space-y-2 text-scale-base">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-semibold" style={{ color: '#1C1917' }}>
                  Giá vé (đã gồm thuế, phí sân bay{isInvoice && passengers.length > 0 ? ` · ${passengers.length} vé` : ''}):
                </span>
                <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                  {formatCurrency(basePrice)} VNĐ
                </span>
              </div>
              {isInvoice && passengers.length > 1 && basePrice > 0 && (
                <div className="flex items-baseline justify-between gap-3 text-scale-base" style={{ color: '#1C1917' }}>
                  <span className="font-normal">• Bình quân mỗi hành khách:</span>
                  <span className="font-tabular font-normal shrink-0">
                    khoảng {formatCurrency(Math.round(finalPrice / passengers.length))} VNĐ/khách
                  </span>
                </div>
              )}

              {serviceFee > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold" style={{ color: '#1C1917' }}>Phí dịch vụ xuất vé:</span>
                  <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                    + {formatCurrency(serviceFee)} VNĐ
                  </span>
                </div>
              )}

              {selectedAddOns.length > 0 && (
                <div className="pt-1.5 mt-1 space-y-0.5" style={{ borderTop: '1px solid #E4DFD4' }}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold" style={{ color: '#1C1917' }}>
                      Dịch vụ gia tăng ({selectedAddOns.length}):
                    </span>
                    <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                      + {formatCurrency(addOnsTotal)} VNĐ
                    </span>
                  </div>
                  {selectedAddOns.map((item) => {
                    const lineTotal = parseCurrency(item.unitPrice) * item.quantity;
                    return (
                      <div
                        key={item.id}
                        className="flex items-baseline justify-between gap-3 text-scale-base"
                        style={{ color: '#1C1917' }}
                      >
                        <span className="truncate font-normal">
                          • {item.name}
                          {item.quantity > 1 ? ` (×${item.quantity})` : ''}
                        </span>
                        <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                          + {formatCurrency(lineTotal)} VNĐ
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {discountAmount > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold" style={{ color: '#1C1917' }}>
                    {rawPromoCode ? `Ưu đãi áp mã giảm giá (${rawPromoCode}):` : 'Ưu đãi giảm giá:'}
                  </span>
                  <span
                    className="font-tabular font-normal shrink-0"
                    style={{ color: '#1C1917' }}
                  >
                    - {formatCurrency(discountAmount)} VNĐ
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
                  {selectedAddOns.length > 0 ? 'Tổng thanh toán' : discountAmount > 0 ? 'Giá vé sau giảm' : 'Tổng cộng'}
                </div>
                <div className="text-scale-base font-normal" style={{ color: '#1C1917' }}>
                  {discountAmount > 0
                    ? 'Giá trọn gói đã áp dụng ưu đãi'
                    : 'Giá trọn gói cho toàn bộ hành khách'}
                </div>
              </div>
              <div className="text-right shrink-0">
                {discountAmount > 0 && (
                  <div
                    className="text-scale-base font-tabular line-through leading-tight"
                    style={{ color: '#1C1917', opacity: 0.7 }}
                  >
                    {formatCurrency(subtotal)} VNĐ
                  </div>
                )}
                <div
                  className="text-[22px] font-tabular font-bold leading-tight mt-0.5"
                  style={{ color: airline.primary }}
                >
                  {formatCurrency(finalPrice)} VNĐ
                </div>
              </div>
            </div>
            {visibility.amountInWords && finalPrice > 0 && !isInvoice && (
              <div className="px-1 pt-1 text-scale-base" style={{ color: '#1C1917' }}>
                <span className="font-semibold">Bằng chữ: </span>
                <span className="font-normal">{numberToVietnameseWords(finalPrice)}.</span>
              </div>
            )}
          </div>
        )}

        {/* Quote fallback when price is toggled off */}
        {isQuote && !pricing.showPrice && (
          <div
            className="px-4 py-3 text-scale-base"
            style={{ border: '1px solid #E4DFD4', borderRadius: '8px', backgroundColor: '#FAFAFA', color: '#1C1917' }}
          >
            <span className="font-semibold">Giá vé: </span>
            {showAgency && agency.phone.trim() ? (
              <>
                Vui lòng liên hệ trực tiếp Hotline <b>{agency.phone.trim()}</b> để nhận báo giá cập nhật tại thời điểm xuất vé.
              </>
            ) : (
              'Vui lòng liên hệ trực tiếp nhân viên tư vấn để nhận báo giá cập nhật tại thời điểm xuất vé.'
            )}
          </div>
        )}

        {/* Invoice payment summary and signatures */}
        {isInvoice && (
          <div className="space-y-4">
            <div
              className="px-5 py-4 space-y-2"
              style={{ border: '1px solid #E4DFD4', borderRadius: '8px', backgroundColor: '#FAFAFA' }}
            >
              {paidNum > 0 && (
                <>
                  <div className="flex items-baseline justify-between text-scale-base">
                    <span className="font-semibold" style={{ color: '#1C1917' }}>Tổng giá trị hóa đơn</span>
                    <span className="font-tabular font-normal">{formatCurrency(finalPrice)} VNĐ</span>
                  </div>
                  <div className="flex items-baseline justify-between text-scale-base">
                    <span className="font-semibold" style={{ color: '#1C1917' }}>Đã thanh toán{payMethod ? ` (${payMethod})` : ''}</span>
                    <span className="font-tabular font-normal">
                      {formatCurrency(paidNum)} VNĐ
                    </span>
                  </div>
                  {payment?.gatewayResponseCode === '00' && payment.gatewayTransactionNo ? (
                    <div className="text-scale-base" style={{ color: '#1C1917' }}>
                      Giao dịch VNPAY đã xác thực · mã giao dịch{' '}
                      <span className="font-mono-num">{payment.gatewayTransactionNo}</span>
                    </div>
                  ) : null}
                </>
              )}
              <div
                className={`flex items-baseline justify-between ${paidNum > 0 ? 'pt-2' : ''}`}
                style={paidNum > 0 ? { borderTop: '1px dashed #C9C3B6' } : undefined}
              >
                <span className="font-bold uppercase text-scale-base" style={{ letterSpacing: '0' }}>
                  Còn phải thanh toán
                </span>
                <span
                  className="font-tabular font-bold"
                  style={{ fontSize: '22px', color: '#1C1917' }}
                >
                  {formatCurrency(remainingNum)} VNĐ
                </span>
              </div>
              {visibility.amountInWords && (
                <div className="pt-1 text-scale-base" style={{ color: '#1C1917' }}>
                  <span className="font-semibold">Bằng chữ: </span>
                  <span className="font-normal italic">
                    {numberToVietnameseWords(remainingNum > 0 ? remainingNum : finalPrice)}.
                  </span>
                </div>
              )}
            </div>

            {(visibility.bankTransfer || visibility.onlinePayment) && remainingNum > 0 && (
              <BankTransferBlock
                airline={airline}
                agency={agency}
                transferNote={transferNote}
                amountDue={remainingNum}
                showBankTransfer={visibility.bankTransfer}
                showOnlinePayment={visibility.onlinePayment}
                payment={payment}
              />
            )}
          </div>
        )}

        {/* Fare conditions & validity block (Quote / Confirm / E-Ticket) */}
        {visibility.fareConditions && (isQuote || isConfirm || isEticket) && (
          <div
            className="px-3 py-2.5 space-y-1"
            style={{ border: '1px solid #E4DFD4', borderLeft: '1px solid #D6D3D1', borderRadius: '8px', backgroundColor: '#FAFAFA' }}
          >
            <div className="text-scale-base">
              <span className="font-semibold uppercase text-scale-base" style={{ color: '#1C1917', letterSpacing: '0' }}>
                {isQuote
                  ? 'Báo giá có hiệu lực đến '
                  : isConfirm
                    ? 'Lưu ý xác nhận & điều kiện vé'
                    : 'Điều kiện vé & lưu ý hành trình'}
              </span>
              {isQuote && <b className="font-tabular" style={{ color: '#1C1917' }}>{quoteValidUntil}</b>}
            </div>
            <ul className="text-scale-base leading-snug space-y-1 list-disc pl-4" style={{ color: '#1C1917' }}>
              {isQuote && <li>Giá và tình trạng chỗ có thể thay đổi cho đến khi xuất vé.</li>}
              <li>
                <span className="font-semibold">Hoàn vé: </span>
                {fareRules.refund}.
              </li>
              <li>
                <span className="font-semibold">Đổi chuyến / ngày bay: </span>
                {fareRules.change}.
              </li>
              <li>
                <span className="font-semibold">Họ tên hành khách: </span>
                {fareRules.nameChange}.
              </li>
            </ul>
          </div>
        )}

        {/* Confirmation sign-off block on Confirm slip */}
        {isConfirm && visibility.signatures && (
          <div
            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-scale-base"
            style={{ border: '1px solid #E4DFD4', borderRadius: '8px', backgroundColor: '#FFFFFF', color: '#1C1917' }}
          >
            <div>
              <span className="font-semibold">Đơn vị xác nhận: </span>
              <span>{showAgency ? agency.name : airline.name}</span>
              {agency.issuerName?.trim() ? ` · Chuyên viên: ${agency.issuerName.trim()}` : ''}
            </div>
            <div className="font-tabular">
              <span className="font-semibold">Xác nhận lúc: </span>
              <span>{issuedAt}</span>
            </div>
          </div>
        )}

        {/* Check-in & Airport Procedure Notices (PNR / E-Ticket / Boarding) */}
        {!isQuote && !isConfirm && !isInvoice && visibility.notices && (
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
              style={{ ...bandStyle(airline), borderRadius: 0 }}
            >
              <SectionTitle color={airline.primary}>Lưu ý làm thủ tục</SectionTitle>
            </div>
            <div
              className="p-3 text-scale-base leading-relaxed space-y-1"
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

      </div>

      {/* Footer */}
      <div
        className="px-4 py-2 lg:px-5 lg:py-3 flex flex-col @min-[520px]:flex-row items-start @min-[520px]:items-center justify-between gap-2 lg:gap-4"
        style={{ backgroundColor: '#FFFFFF', borderTop: `2px solid ${airline.primary}`, color: '#1C1917' }}
      >
        <div className="min-w-0 flex items-center gap-3">
          {!isBoarding && (
            <>
              <AirlineLogoCompact
                airline={airline.code}
                height={28}
                className="shrink-0 max-w-[150px] @max-[520px]:hidden"
              />
              <span className="hidden shrink-0 items-center justify-center @max-[520px]:flex">
                <AirlineLogoMini airline={airline.code} size={32} />
                {!isQuote && <span className="ml-2 text-scale-base">{airline.name}</span>}
              </span>
            </>
          )}
        </div>
        {isQuote && <span className="text-scale-base">Hãng khai thác: {airline.name}</span>}
        <div className="min-w-0 flex items-center gap-3 @min-[520px]:justify-end">
          {showAgency && agency.logo && (
            <img src={agency.logo} alt={`Logo ${agency.name}`} className="h-7 max-w-[90px] shrink-0 object-contain" />
          )}
          <div className="min-w-0 leading-tight @min-[520px]:text-right">
            {showAgency ? (
              <>
                <div className="text-scale-base font-semibold" style={{ color: airline.primary }}>
                  {agency.name}
                </div>
                {agency.phone.trim() ? (
                  <a
                    href={`tel:${agency.phone.trim().replace(/[^+\d]/g, '')}`}
                    className="font-tabular font-semibold text-scale-base no-underline"
                    style={{ color: '#1C1917' }}
                  >
                    Hotline / Zalo: {agency.phone.trim()}
                  </a>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
      {visibility.legalFooter &&
        visibility.agencyBranding &&
        (agency.legalName || agency.address || agency.taxCode || agency.license || agency.email || agency.website || agency.phone) && (
          <div
            className="px-4 py-2 lg:px-5 text-scale-base leading-relaxed space-y-1"
            style={{ backgroundColor: '#FFFFFF', color: '#1C1917', borderTop: `1px solid ${airline.border}` }}
          >
            {(agency.legalName || agency.taxCode || agency.license) && (
              <div>
                {[
                  agency.legalName,
                  agency.taxCode ? `MST: ${agency.taxCode}` : '',
                  agency.license ? `GP/ĐKKD: ${agency.license}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
            {(agency.address || agency.email || agency.website) && (
              <div>
                {[
                  agency.address,
                  agency.email ? `Email: ${agency.email}` : '',
                  agency.website ? `Website: ${agency.website}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
        )}
    </div>
  );
};
