import React, { useEffect, useLayoutEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AgencyConfig,
  AirlineConfig,
  AppMode,
  BoardingPassInfo,
  FlightInfo,
  FlightSegment,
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
import { bankBinFromName, buildVietQrPayload, officialBankLabel } from '../utils/vietqr';
import { formatPaymentCountdown, parsePaymentDeadline } from '../utils/paymentDeadline';
import { computePriceBreakdown, resolvePayment } from '../utils/payment';
import { code128Width, encodeCode128B } from '../utils/code128';
import {
  buildDocNumber,
  buildInternalRef,
  buildTransferNote,
  formatDateTimeVN,
  formatDateVN,
  summarizeFareRules,
} from '../utils/documents';
import { isAgencyConfigured } from '../utils/agencyProfiles';
import { AIRLINES, buildAirlineVerifyUrl } from '../data/airlines';
import { boardingTimeFor, isInternationalLeg, itineraryAirlines, segmentAirline } from '../utils/itinerary';
import { passengerTitle, passengerTypeOf } from '../utils/passengers';
import { toUnsignedUpperName } from '../utils/smartParser';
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
  /** Moment the document is issued; set again at export so a short quote validity starts when it is sent. */
  issuedAtMs?: number;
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

// Section bands follow AirlineConfig.theme: solid brand bar, tinted bar, or outline.
function bandStyle(airline: AirlineConfig, flush = false): React.CSSProperties {
  const theme = airline.theme;
  const radius = flush ? '0' : `${theme.radius}px`;
  const shared = {
    borderRadius: radius,
    minHeight: '38px',
    boxSizing: 'border-box' as const,
  };
  if (theme.band === 'solid') {
    return {
      ...shared,
      backgroundColor: airline.primary,
      color: '#FFFFFF',
      '--band-fg': '#FFFFFF',
      '--band-pill-bg': 'rgba(255,255,255,0.16)',
      '--band-pill-fg': '#FFFFFF',
      '--band-pill-bd': 'rgba(255,255,255,0.5)',
    } as React.CSSProperties;
  }
  if (theme.band === 'tint') {
    return {
      ...shared,
      backgroundColor: airline.soft,
      color: '#1C1917',
      borderLeft: `4px solid ${airline.accent}`,
      '--band-fg': '#1C1917',
      '--band-pill-bg': '#FFFFFF',
      '--band-pill-fg': '#1C1917',
      '--band-pill-bd': airline.border,
    } as React.CSSProperties;
  }
  return {
    ...shared,
    backgroundColor: '#FFFFFF',
    color: '#1C1917',
    border: `1px solid ${airline.primary}`,
    '--band-fg': '#1C1917',
    '--band-pill-bg': airline.soft,
    '--band-pill-fg': '#1C1917',
    '--band-pill-bd': airline.border,
  } as React.CSSProperties;
}

function titleFontStyle(airline: AirlineConfig): React.CSSProperties {
  if (airline.theme.titleFont === 'serif') {
    return { fontFamily: '"Source Serif 4", Georgia, serif', fontWeight: 700 };
  }
  return { fontFamily: '"Be Vietnam Pro", Arial, "Helvetica Neue", sans-serif', fontWeight: 700 };
}

function ruledSheet(radiusPx = 0): React.CSSProperties {
  return {
    border: '1px solid #1C1917',
    borderRadius: radiusPx,
    backgroundColor: '#FFFFFF',
    color: '#1C1917',
    overflow: 'hidden',
  };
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

// VNPAY brand colors (not airline colors), used only for the VNPAY-QR frame and the text lockup.
const VNPAY_BLUE = '#005BAA';
const VNPAY_RED = '#ED1C24';

// Red corner brackets of the VNPAY-QR frame, drawn with plain borders so html2canvas renders them.
const VnpayQrCorners: React.FC = () => {
  const arm = '18px';
  const line = `3px solid ${VNPAY_RED}`;
  const corners: React.CSSProperties[] = [
    { top: -2, left: -2, borderTop: line, borderLeft: line, borderTopLeftRadius: '8px' },
    { top: -2, right: -2, borderTop: line, borderRight: line, borderTopRightRadius: '8px' },
    { bottom: -2, left: -2, borderBottom: line, borderLeft: line, borderBottomLeftRadius: '8px' },
    { bottom: -2, right: -2, borderBottom: line, borderRight: line, borderBottomRightRadius: '8px' },
  ];
  return (
    <>
      {corners.map((c, i) => (
        <span key={i} aria-hidden="true" className="absolute" style={{ width: arm, height: arm, ...c }} />
      ))}
    </>
  );
};

const VnpayMark: React.FC<{ height?: number }> = ({ height = 18 }) =>
  vnpayLogoUrl ? (
    <img src={vnpayLogoUrl} alt="VNPAY" style={{ height: `${height}px`, width: 'auto', display: 'block' }} />
  ) : (
    <span
      aria-label="VNPAY"
      className="font-bold leading-none"
      style={{ fontSize: `${height}px`, letterSpacing: '0.01em', fontStyle: 'italic' }}
    >
      <span style={{ color: VNPAY_RED }}>VN</span>
      <span style={{ color: VNPAY_BLUE }}>PAY</span>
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

const napasLogoFiles = import.meta.glob('../assets/logos/napas.png', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;
const napasLogoUrl = Object.values(napasLogoFiles)[0];

const NapasMark: React.FC<{ height?: number }> = ({ height = 16 }) =>
  napasLogoUrl ? (
    <img src={napasLogoUrl} alt="NAPAS 247" style={{ height: `${height}px`, width: 'auto', display: 'block' }} />
  ) : null;

const bankBinLogoFiles = import.meta.glob('../assets/logos/banks/*.png', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

function bankBinLogoUrl(bin: string): string | undefined {
  if (!bin) return undefined;
  return Object.entries(bankBinLogoFiles).find(([path]) => path.endsWith(`/${bin}.png`))?.[1];
}

const BankMark: React.FC<{ bin: string; name: string; height?: number }> = ({ bin, name, height = 18 }) => {
  const url = bankBinLogoUrl(bin);
  if (!url) return null;
  return (
    <img
      src={url}
      alt={name}
      style={{ height: `${height}px`, width: 'auto', maxWidth: '88px', objectFit: 'contain', display: 'block' }}
    />
  );
};

const PaymentCountdown: React.FC<{ deadlineMs: number | null }> = ({ deadlineMs }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadlineMs == null) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs]);
  if (deadlineMs == null) return null;
  const remaining = deadlineMs - now;
  const urgent = remaining <= 60 * 60 * 1000;
  return (
    <div className="min-w-0">
      <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
        Thời gian thanh toán
      </div>
      <div
        className="font-tabular text-scale-base font-normal leading-snug"
        style={{ color: urgent ? '#B91C1C' : '#1C1917' }}
      >
        {formatPaymentCountdown(remaining)}
      </div>
    </div>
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
  payStatus: 'unpaid' | 'partial' | 'paid';
  deadlineText: string;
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
  payStatus,
  deadlineText,
}) => {
  const gatewayUrl = payment?.gatewayUrl?.trim() || '';
  const isVnpay = /vnpay/i.test(payment?.method || '');
  const gatewayReady = Boolean(gatewayUrl) && payment?.gatewayAmount === amountDue && amountDue > 0;
  const hasLink = showOnlinePayment && gatewayReady;
  const gatewayVerified = payment?.gatewayResponseCode === '00';
  const gatewayExpiry = formatGatewayExpiry(payment?.gatewayExpires);
  if (!showBankTransfer && !hasLink) return null;
  const bankName = agency.bankName.trim();
  const account = agency.bankAccountNumber.trim();
  const holder = agency.bankAccountHolder.trim();
  const hasBank = Boolean(bankName && account);
  // Customer-facing sheet: with neither a bank account nor a signed VNPay link there is nothing the
  // customer can act on, so the whole block is left out instead of printing setup hints for staff.
  if (!(showBankTransfer && hasBank) && !hasLink) return null;
  const bankBin = bankBinFromName(bankName);
  const qrPayload = hasBank ? buildVietQrPayload(bankName, account) : '';
  const isSample = account.replace(/\D/g, '') === SAMPLE_BANK_ACCOUNT_DIGITS;
  const activeQrPayload = hasLink ? gatewayUrl : qrPayload;
  const usesGatewayQr = hasLink;
  const showQrColumn = (showBankTransfer && hasBank && Boolean(qrPayload)) || hasLink;
  const showVnpayChannel = isVnpay || hasLink;
  const deadlineMs = parsePaymentDeadline([payment?.gatewayExpires, deadlineText]);
  const statusTone =
    gatewayVerified || payStatus === 'paid'
      ? { dot: '#059669', text: gatewayVerified ? 'Đã được VNPAY xác thực' : 'Đã thanh toán' }
      : payStatus === 'partial'
        ? { dot: '#D97706', text: 'Thanh toán một phần' }
        : payment?.gatewayResponseCode
          ? { dot: '#DC2626', text: 'Thanh toán VNPay chưa thành công' }
          : showVnpayChannel
            ? { dot: '#D97706', text: 'Chờ thanh toán qua VNPay' }
            : { dot: '#D97706', text: 'Chờ thanh toán' };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-md" style={bandStyle(airline)}>
        <SectionTitle color={airline.primary}>Thông tin thanh toán</SectionTitle>
      </div>
      <div
        className="px-4 py-3.5"
        style={ruledSheet()}
      >
        <div className="flex flex-col @min-[520px]:flex-row items-stretch justify-between gap-4">
          <div className="min-w-0 w-full @min-[520px]:flex-1 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-scale-base font-bold shrink-0" style={{ color: '#1C1917' }}>
                  CỔNG THANH TOÁN TỰ ĐỘNG
                </span>
                <span className="flex items-center gap-2 min-w-0">
                  <VnpayMark height={18} />
                </span>
              </div>

              {((showBankTransfer && hasBank) || hasLink) && (
                <div className="grid grid-cols-1 @min-[520px]:grid-cols-2 gap-x-5 gap-y-3">
                  {showBankTransfer && hasBank && (
                    <>
                      {holder ? <BpField label="Chủ tài khoản" value={holder} /> : null}
                      <div className="min-w-0">
                        <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
                          Ngân hàng thụ hưởng
                        </div>
                        <div className="flex items-center gap-2 min-w-0">
                          {bankBin ? <BankMark bin={bankBin} name={officialBankLabel(bankName)} height={18} /> : null}
                          <span className="text-scale-base font-semibold leading-snug break-words" style={{ color: '#1C1917' }}>
                            {officialBankLabel(bankName)}
                          </span>
                        </div>
                      </div>
                      <BpField label="Số tài khoản" value={account} mono />
                      <BpField
                        label="Số tiền"
                        value={amountDue > 0 ? `${formatCurrency(amountDue)} VNĐ` : '—'}
                        tabular
                      />
                      <BpField label="Nội dung chuyển khoản" value={transferNote} />
                    </>
                  )}
                  <div className="min-w-0">
                    <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
                      Trạng thái thanh toán
                    </div>
                    <div
                      className="inline-flex items-center gap-1.5 text-scale-base font-normal leading-snug break-words"
                      style={{ color: '#1C1917' }}
                    >
                      <span
                        aria-hidden="true"
                        className="shrink-0 rounded-full"
                        style={{ width: '8px', height: '8px', backgroundColor: statusTone.dot }}
                      />
                      <span>{statusTone.text}</span>
                    </div>
                  </div>
                  <PaymentCountdown deadlineMs={payStatus === 'paid' || gatewayVerified ? null : deadlineMs} />
                  {hasLink && (() => {
                    return (
                      <>
                        {gatewayExpiry ? <BpField label="Link thanh toán hiệu lực đến" value={gatewayExpiry} tabular /> : null}
                        {payment?.gatewayTxnRef ? <BpField label="Mã giao dịch VNPAY" value={payment.gatewayTxnRef} mono /> : null}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>

            {showVnpayChannel && (
              <div className="space-y-2 pt-2.5" style={{ borderTop: '1px solid #1C1917' }}>
                <div className="flex flex-wrap items-center gap-1.5">
                  {['Thẻ ATM nội địa', 'QR ngân hàng', 'Visa / Master / JCB'].map((m) => (
                    <span
                      key={m}
                      className="text-scale-base font-semibold px-2 py-0.5"
                      style={{ color: '#1C1917', backgroundColor: '#FFFFFF', border: '1px solid #1C1917' }}
                    >
                      {m}
                    </span>
                  ))}
                </div>
                <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  {gatewayVerified
                    ? 'Giao dịch đã được VNPay xác thực thành công; vé được xuất sau khi đại lý kiểm tra lại.'
                    : payment?.gatewayResponseCode
                      ? `Giao dịch chưa thành công (${payment.gatewayResponseCode}${payment.gatewayMessage ? ` - ${payment.gatewayMessage}` : ''}). Vui lòng thanh toán lại hoặc liên hệ đại lý.`
                      : hasLink
                        ? 'Quét mã QR VNPay bên cạnh. Sau khi thanh toán thành công, đại lý kiểm tra giao dịch và xuất vé.'
                        : 'Đại lý sẽ gửi link thanh toán VNPay khi Quý khách yêu cầu; Quý khách cũng có thể chuyển khoản theo số tài khoản bên trên.'}
                </p>
              </div>
            )}
          </div>

          {showQrColumn && usesGatewayQr && (
            <div
              className="shrink-0 w-full flex flex-col items-center justify-center gap-2.5 px-3 py-3 @min-[520px]:w-[248px]"
              style={{ backgroundColor: '#FFFFFF', border: `2px solid ${VNPAY_BLUE}`, borderRadius: '12px' }}
            >
              <span className="flex items-center justify-center gap-2">
                <VnpayMark height={22} />
                <span className="text-scale-base font-bold leading-none" style={{ color: VNPAY_BLUE }}>
                  QR
                </span>
              </span>
              <span className="text-scale-base font-bold text-center leading-tight" style={{ color: '#1C1917' }}>
                Quét VNPay để thanh toán
              </span>
              <div
                className="relative p-2"
                style={{ border: `2px solid ${VNPAY_BLUE}`, borderRadius: '8px', backgroundColor: '#FFFFFF' }}
              >
                <VnpayQrCorners />
                <TicketQrCodeSvg payload={activeQrPayload} px={196} />
              </div>
              <span className="flex items-center justify-center gap-1.5">
                <VietQrMark height={14} />
                <NapasMark height={14} />
              </span>
            </div>
          )}
          {showQrColumn && !usesGatewayQr && (
            <div
              className="shrink-0 w-full flex flex-col items-center justify-center gap-2 p-3 @min-[520px]:w-[196px]"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #1C1917',
                borderTop: `3px solid ${airline.primary}`,
              }}
            >
              <span className="text-scale-base font-bold text-center leading-tight" style={{ color: '#1C1917' }}>
                QR chuyển khoản
              </span>
              <div className="p-2" style={{ border: '1px solid #1C1917', backgroundColor: '#FFFFFF' }}>
                <TicketQrCodeSvg payload={activeQrPayload} px={148} />
              </div>
              <span className="flex items-center justify-center gap-1.5">
                <VietQrMark height={14} />
                <NapasMark height={14} />
              </span>
              {isSample && qrPayload ? (
                <span className="text-scale-base font-bold text-center leading-tight" style={{ color: '#B91C1C' }}>
                  QR mẫu, không dùng để chuyển khoản
                </span>
              ) : null}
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
  airline: bookingAirline,
  flight,
  passenger,
  paxIndex,
  boardingPass,
  qrPayload,
  visibility,
}) => {
  const title = passengerTitle(passenger, flight.date);
  const fullName = `${passenger.name.toUpperCase()} ${title}`;
  // The boarding pass is for the first leg, which may be operated by another airline than leg 2.
  const airline = AIRLINES[segmentAirline(flight, bookingAirline.code)];
  const seat = passenger.seatOutbound?.trim() || boardingPass?.seatNumber?.trim() || '';
  const gate = boardingPass?.boardingGate?.trim() || '';
  const boardingTime =
    boardingPass?.boardingTime?.trim() || boardingTimeFor(flight.depTime, isInternationalLeg(flight));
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
    <div style={{ border: '1px solid #1C1917', backgroundColor: '#FFFFFF', color: '#1C1917' }}>
      <div
        className="flex items-center justify-between gap-3 px-3 py-2"
        style={{ backgroundColor: airline.primary, color: '#FFFFFF' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span style={{ backgroundColor: '#FFFFFF', padding: '2px', lineHeight: 0 }}>
            <AirlineLogoMini airline={airline.code} size={22} />
          </span>
          <span className="text-scale-base font-semibold truncate" style={{ color: '#FFFFFF' }}>
            {airline.name}
          </span>
        </div>
        <span className="text-scale-base font-semibold shrink-0" style={{ color: '#FFFFFF' }}>
          Thẻ lên máy bay
        </span>
      </div>
      <div className="grid grid-cols-1 @min-[640px]:grid-cols-[1fr_200px]">
        <div className="p-4 space-y-3 min-w-0">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>Hành khách</div>
              <div
                className="font-bold leading-tight break-words"
                style={{ ...titleFontStyle(airline), fontSize: '22px', color: '#1C1917' }}
              >
                {fullName}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>SEQ</div>
              <div className="font-tabular font-bold leading-none" style={{ fontSize: '18px', color: '#1C1917' }}>
                {seqNo}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3" style={{ borderTop: '1px solid #1C1917', borderBottom: '1px solid #1C1917' }}>
            {[
              { label: 'Ghế', value: seat || BP_SEAT_PENDING, mono: Boolean(seat) },
              { label: 'Cửa', value: gate || BP_GATE_PENDING, mono: Boolean(gate) },
              { label: 'Lên tàu', value: boardingTime || BP_BOARDING_PENDING, mono: false },
            ].map((cell, cellIndex) => (
              <div
                key={cell.label}
                className="min-w-0 px-2 py-2"
                style={{ borderLeft: cellIndex === 0 ? undefined : '1px solid #1C1917' }}
              >
                <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
                  {cell.label}
                </div>
                <div
                  className={`${cell.mono ? 'font-mono-num' : 'font-tabular'} font-bold leading-tight mt-0.5 text-[18px] @min-[520px]:text-[22px]`}
                  style={{ color: '#1C1917' }}
                >
                  {cell.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
            <div className="min-w-0">
              <div className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>Nơi đi</div>
              <div className="font-mono-num font-bold leading-none text-[28px] @min-[520px]:text-[34px]" style={{ color: '#1C1917' }}>
                {flight.originCode.toUpperCase()}
              </div>
              <div className="text-scale-base font-semibold mt-1 break-words" style={{ color: '#1C1917' }}>{flight.originCity}</div>
              <div className="font-tabular font-bold text-2xl leading-none mt-1" style={{ color: '#1C1917' }}>{flight.depTime}</div>
            </div>
            <div className="shrink-0 text-center pt-4" style={{ width: '76px' }}>
              <div className="font-mono-num font-bold text-scale-base" style={{ color: '#1C1917' }}>{flightNo}</div>
              <div style={{ height: 0, borderTop: `2px solid ${airline.accent}`, margin: '6px 0' }} />
              <div className="text-scale-base font-normal leading-tight" style={{ color: '#1C1917' }}>{shortDate}</div>
            </div>
            <div className="min-w-0 text-right">
              <div className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>Nơi đến</div>
              <div className="font-mono-num font-bold leading-none text-[28px] @min-[520px]:text-[34px]" style={{ color: '#1C1917' }}>
                {flight.destCode.toUpperCase()}
              </div>
              <div className="text-scale-base font-semibold mt-1 break-words" style={{ color: '#1C1917' }}>{flight.destCity}</div>
              <div className="font-tabular font-bold text-2xl leading-none mt-1" style={{ color: '#1C1917' }}>{flight.arrTime}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 @min-[520px]:grid-cols-3 gap-x-4 gap-y-2">
            <BpField label="Hạng ghế" value={classCode || cabinShort} mono />
            <BpField label="PNR" value={pnr} mono />
            {visibility.baggage ? <BpField label="Hành lý" value={bagSummary} /> : null}
            {visibility.terminalInfo ? <BpField label="Sân bay đi" value={airportFieldValue(flight.originAirport)} /> : null}
            {visibility.terminalInfo ? <BpField label="Sân bay đến" value={airportFieldValue(flight.destAirport)} /> : null}
            {boardingGroup ? <BpField label="Nhóm lên tàu" value={boardingGroup} mono /> : null}
            {checkInCounter ? <BpField label="Quầy thủ tục" value={checkInCounter} mono /> : null}
            {visibility.ticketNumber && passenger.ticketNumber?.trim() ? (
              <BpField label="Số vé" value={passenger.ticketNumber} mono />
            ) : null}
          </div>

          <div className="flex flex-col @min-[520px]:flex-row items-center gap-3">
            <div className="min-w-0 w-full @min-[520px]:flex-1">
              <Code128Barcode value={barcodeValue} height={52} />
            </div>
            {visibility.qr && (
              <div className="shrink-0 p-1" style={{ backgroundColor: '#FFFFFF', border: '1px solid #1C1917' }}>
                <TicketQrCodeSvg payload={qrPayload} px={74} />
              </div>
            )}
          </div>
          <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
            <span className="font-semibold">Cửa ra máy bay đóng 15 phút trước giờ khởi hành.</span> Hành khách đến
            muộn có thể không được vận chuyển.
          </p>
        </div>

        <div
          className="relative p-4 space-y-2.5 min-w-0 border-t-2 border-dashed @min-[640px]:border-t-0 @min-[640px]:border-l-2"
          style={{ borderColor: '#1C1917', backgroundColor: '#FFFFFF' }}
        >
          <div aria-hidden="true" className="@min-[640px]:hidden" style={tearNotchStyle({ left: -9, top: -9 })} />
          <div aria-hidden="true" className="@min-[640px]:hidden" style={tearNotchStyle({ right: -9, top: -9 })} />
          <div aria-hidden="true" className="hidden @min-[640px]:block" style={tearNotchStyle({ left: -9, top: -9 })} />
          <div aria-hidden="true" className="hidden @min-[640px]:block" style={tearNotchStyle({ left: -9, bottom: -9 })} />
          <div className="@min-[640px]:hidden text-center text-scale-base font-semibold" style={{ color: '#1C1917' }}>
            Cắt tại đây
          </div>
          <AirlineLogoMini airline={airline.code} size={22} />
          {/* Below the pass the stub has the full width, so its fields run in three columns. */}
          <div className="grid grid-cols-3 gap-x-4 gap-y-2.5 @min-[640px]:grid-cols-1">
            <BpField label="Tên" value={fullName} />
            <BpField label="Chặng" value={route} mono />
            <BpField label="Ghế" value={seat || BP_SEAT_PENDING} mono={Boolean(seat)} />
            <BpField label="Giờ bay" value={flight.depTime} tabular />
            <BpField label="Lên tàu" value={boardingTime || BP_BOARDING_PENDING} tabular />
          </div>
        </div>
      </div>
    </div>
  );
};

function airportFieldValue(raw: string): string {
  const { airport, terminal } = splitAirportTerminal(raw);
  return terminal ? `${airport} • Nhà ga ${terminal}` : airport || '—';
}

function tearNotchStyle(position: React.CSSProperties): React.CSSProperties {
  return {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: '50%',
    backgroundColor: '#FFFFFF',
    border: '1px solid #1C1917',
    ...position,
  };
}


function passengerScope(pricing: PricingInfo, totalPassengers: number): string {
  const { adultCount = 1, childCount = 0, infantCount = 0 } = pricing;
  const parts: string[] = [];
  if (adultCount > 0) parts.push(`${adultCount} Người lớn`);
  if (childCount > 0) parts.push(`${childCount} Trẻ em`);
  if (infantCount > 0) parts.push(`${infantCount} Em bé`);
  return parts.length ? parts.join(', ') : `${totalPassengers} hành khách`;
}

function splitAirportTerminal(raw: string): { airport: string; terminal: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { airport: '', terminal: '' };
  const parts = trimmed.split(/\s*[•·]\s*/).filter(Boolean);
  if (parts.length <= 1) return { airport: trimmed, terminal: '' };
  // Terminal value chỉ là mã (vd "T3"), bỏ chữ "Nhà ga" nếu nguồn đã ghi kèm.
  const terminal = parts.slice(1).join(' · ').replace(/^Nhà ga\s*/i, '').trim();
  return { airport: parts[0], terminal };
}

interface FlightCouponProps {
  airline: AirlineConfig;
  segment: FlightSegment;
  index: number;
  segmentCount: number;
  placeStatus: string;
  showTerminal: boolean;
  showBaggage: boolean;
  aircraft: string;
  checkInLine?: string;
  /** Mixed-carrier itinerary: name the operating airline on every leg. */
  showCarrier?: boolean;
}

const FlightCoupon: React.FC<FlightCouponProps> = ({
  airline,
  segment,
  index,
  segmentCount,
  placeStatus,
  showTerminal,
  showBaggage,
  aircraft,
  checkInLine,
  showCarrier = false,
}) => {
  const legAirline = AIRLINES[segmentAirline(segment, airline.code)];
  const checkedBag = parseBaggageAllowance(segment.baggageChecked || '1 KIỆN / 23KG');
  const carryBag = parseBaggageAllowance(segment.baggageCarry || '1 KIỆN / 10KG');
  const origMeta = splitAirportTerminal(segment.originAirport);
  const destMeta = splitAirportTerminal(segment.destAirport);
  const flightNo = segment.flightNo.toUpperCase();
  const leg = segmentCount > 1 ? segmentLabel(index, segmentCount) : '';
  const codeClass = 'font-mono-num font-bold leading-none text-[26px] @min-[640px]:text-[32px]';
  const timeClass = 'font-tabular font-bold leading-none text-2xl @min-[640px]:text-3xl';
  const cells: Array<{ label: string; value?: string; baggage?: boolean }> = [
    { label: 'Ngày', value: segment.date?.replace(/^Ngày\s+/i, '') || '—' },
    { label: 'Hạng ghế', value: segment.cabin || '—' },
    { label: 'Trạng thái chỗ', value: placeStatus || '—' },
  ];
  if (showBaggage) cells.push({ label: 'Hành lý', baggage: true });

  const renderCells = (wide: boolean) => (
    <div
      className={wide ? 'hidden @min-[640px]:grid grid-cols-[1fr_1.2fr_1fr_1.9fr]' : 'grid grid-cols-3 @min-[640px]:hidden'}
      style={{ borderTop: '1px solid #1C1917' }}
    >
      {cells.map((cell, cellIndex) => (
        <div
          key={cell.label}
          className={`min-w-0 px-3 py-1.5 ${!wide && cell.baggage ? 'col-span-3' : ''}`}
          style={{
            color: '#1C1917',
            borderLeft: cellIndex > 0 && (wide || !cell.baggage) ? `1px solid ${airline.border}` : undefined,
            borderTop: !wide && cell.baggage ? `1px solid ${airline.border}` : undefined,
          }}
        >
          {wide && cell.baggage ? null : <div className="text-scale-base font-semibold leading-tight">{cell.label}</div>}
          {cell.baggage ? (
            <div className={`text-scale-base font-normal leading-snug ${wide ? '' : 'flex flex-wrap gap-x-4'}`}>
              <div className="flex items-center gap-1.5">
                <CarryOnBagSvg color={airline.primary} size={16} excluded={!carryBag.included} />
                <span>Xách tay: {segment.baggageCarry}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckedLuggageSvg color={airline.primary} size={16} excluded={!checkedBag.included} />
                <span>Ký gửi: {segment.baggageChecked}</span>
              </div>
            </div>
          ) : (
            <div className="text-scale-base font-normal leading-snug break-words">{cell.value}</div>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div style={{ borderTop: index > 0 ? '1px dashed #1C1917' : undefined, backgroundColor: '#FFFFFF', color: '#1C1917' }}>
      {leg || showCarrier ? (
        <div className={`px-3.5 pt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-scale-base font-semibold ${showCarrier ? '' : '@min-[560px]:hidden'}`} style={{ color: '#1C1917' }}>
          {leg ? <span>{leg}</span> : null}
          {showCarrier ? (
            <span className="inline-flex items-center gap-1.5">
              <AirlineLogoMini airline={legAirline.code} size={20} />
              <span>{legAirline.name}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="px-3.5 py-2 flex items-start gap-2 @min-[520px]:gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-col @min-[560px]:flex-row @min-[560px]:items-end @min-[560px]:gap-3">
            <div className={codeClass} style={{ color: '#1C1917' }}>{segment.originCode.toUpperCase()}</div>
            <div className={`${timeClass} mt-1 @min-[560px]:mt-0`} style={{ color: '#1C1917' }}>{segment.depTime}</div>
          </div>
          <div className="text-scale-base mt-1 break-words">
            <span className="block font-semibold">{segment.originCity}</span>
            {showTerminal ? (
              <span className="block font-normal">
                {origMeta.airport || '—'}
                {origMeta.terminal ? ` · Nhà ga ${origMeta.terminal}` : ''}
              </span>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 flex flex-col items-center text-center w-[108px] @min-[560px]:w-[160px]">
          <div className="text-scale-base" style={{ color: '#1C1917' }}>
            {leg && !showCarrier ? <span className="hidden font-semibold @min-[560px]:inline">{leg} · </span> : null}
            <span className="font-mono-num font-bold">{flightNo || '—'}</span>
          </div>
          <div className="my-1 @min-[560px]:hidden"><AirlineRouteAccent code={legAirline.code} /></div>
          <div className="text-scale-base font-normal leading-tight @min-[560px]:mt-1">{segment.duration}</div>
          {showTerminal && aircraft ? (
            <div className="text-scale-base font-normal leading-tight mt-1">{aircraft}</div>
          ) : null}
        </div>
        <div className="min-w-0 flex-1 text-right">
          <div className="flex flex-col @min-[560px]:flex-row @min-[560px]:items-end @min-[560px]:gap-3 items-end @min-[560px]:flex-row-reverse @min-[560px]:justify-start">
            <div className={codeClass} style={{ color: '#1C1917' }}>{segment.destCode.toUpperCase()}</div>
            <div className={`${timeClass} mt-1 @min-[560px]:mt-0`} style={{ color: '#1C1917' }}>{segment.arrTime}</div>
          </div>
          <div className="text-scale-base mt-1 break-words">
            <span className="block font-semibold">{segment.destCity}</span>
            {showTerminal ? (
              <span className="block font-normal">
                {destMeta.airport || '—'}
                {destMeta.terminal ? ` · Nhà ga ${destMeta.terminal}` : ''}
              </span>
            ) : null}
          </div>
        </div>
      </div>
      {renderCells(false)}
      {renderCells(true)}
      {checkInLine ? (
        <div className="px-3.5 py-2 text-scale-base" style={{ borderTop: `1px solid ${airline.border}`, color: '#1C1917' }}>
          <span className="font-semibold">Check-in: </span><span className="font-normal">{checkInLine}</span>
        </div>
      ) : null}
    </div>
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
  payment,
  agency,
  passengerPrivacy = { showIdNumber: true, showPhone: true, maskSensitive: false },
  boardingPass,
  visibility = DEFAULT_TICKET_VISIBILITY,
  issuedAtMs,
}) => {
  const segments = effectiveSegments(flight);
  const multiSegment = segments.length > 1;
  const carriers = itineraryAirlines(segments, airline.code).map((code) => AIRLINES[code]);
  const mixedCarriers = carriers.length > 1;
  const carrierNames = carriers.map((c) => c.name).join(' · ');
  const ageLabel = (p: Passenger) => {
    const type = passengerTypeOf(p, flight.date);
    return type === 'child' ? ' (Trẻ em)' : type === 'infant' ? ' (Em bé)' : '';
  };
  const isQuote = mode === 'quote';
  const isBoarding = mode === 'boarding';
  const isConfirm = mode === 'confirm';
  const isEticket = mode === 'eticket';
  const isPnr = mode === 'pnr';
  const isInvoice = mode === 'invoice';
  const isIntl = routeType === 'international';
  const fareRules = summarizeFareRules(flight.cabin);
  // Legs on different fares (often two airlines) carry different conditions.
  const legFareRules = segments
    .map((segment, index) => ({
      label: `${segmentLabel(index, segments.length)} · ${AIRLINES[segmentAirline(segment, airline.code)].name} · ${segment.cabin}`,
      key: `${segmentAirline(segment, airline.code)}|${segment.cabin}`,
      rules: summarizeFareRules(segment.cabin),
    }))
    .filter((item, index, list) => list.findIndex((other) => other.key === item.key) === index);

  const selectedAddOns = pricing.addOns.filter((item) => item.selected && item.quantity > 0);
  // One formula for the whole app: see computePriceBreakdown in utils/payment.ts.
  const {
    adultUnitPrice,
    childUnitPrice,
    adultTotal,
    childTotal,
    infantTotal,
    serviceFee,
    addOns: addOnsTotal,
    subtotal,
    discount: discountAmount,
    finalPrice,
  } = computePriceBreakdown(pricing);
  const rawPromoCode = pricing.promoCode.trim().toUpperCase();
  const adultCount = Math.max(0, pricing.adultCount || 0);
  const childCount = Math.max(0, pricing.childCount || 0);
  const infantCount = Math.max(0, pricing.infantCount || 0);

  const { status: payStatus, paid: paidNum, remaining: remainingNum } = resolvePayment(payment, mode, finalPrice);
  const PAY_PALETTE = {
    unpaid: { bg: '#FEF2F2', fg: '#B91C1C', bd: '#FECACA', text: 'Chưa thanh toán' },
    partial: { bg: '#FFFBEB', fg: '#92400E', bd: '#FDE68A', text: 'Thanh toán một phần' },
    paid: { bg: '#ECFDF5', fg: '#047857', bd: '#A7F3D0', text: 'Đã thanh toán' },
  }[payStatus];
  // Only print explicit payment method when confirmed or explicitly set (never auto-label VNPay on e-ticket).
  const payMethod =
    payStatus !== 'unpaid' && payment?.status !== 'auto' ? payment?.method || '' : '';
  // Booking status in the words each document type promises the customer.
  const isIssued = /xuất vé điện tử/i.test(flight.status) || payStatus === 'paid';
  const docStatus = isConfirm
    ? payStatus === 'paid' || /xác nhận|xuất vé điện tử/i.test(flight.status)
      ? 'Đã xác nhận'
      : 'Đã giữ chỗ — Chờ thanh toán'
    : isPnr
      ? isIssued || /\(HK\)/.test(flight.status)
        ? 'HK / Confirmed'
        : 'Chờ xuất vé'
      : isEticket
        ? 'Đã xuất vé / Confirmed (HK)'
        : flight.status === 'Giữ chỗ'
          ? 'Giữ ghế'
          : flight.status;
  const issuedNow = React.useMemo(() => new Date(issuedAtMs ?? Date.now()), [mode, flight.pnr, issuedAtMs]);
  const issueDate = formatDateVN(issuedNow);
  const issuedAt = formatDateTimeVN(issuedNow);
  const docNumber = buildDocNumber(mode, flight.pnr, issuedNow);
  const internalRef = React.useMemo(() => buildInternalRef(issuedNow), [issuedNow]);
  const invoiceNo = docNumber;
  const validityMinutes = agency.quoteValidityMinutes || 30;
  const validityLabel = validityMinutes % 60 === 0 ? `${validityMinutes / 60} giờ` : `${validityMinutes} phút`;
  const quoteValidUntil = formatDateTimeVN(new Date(issuedNow.getTime() + validityMinutes * 60 * 1000));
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
      <div className="w-full" style={{ height: airline.theme.topStripe, backgroundColor: airline.primary }} />
      {airline.theme.accentStripe > 0 ? (
        <div className="w-full" style={{ height: airline.theme.accentStripe, backgroundColor: airline.accent }} />
      ) : null}
      <div
        className="px-4 pt-3 lg:px-5 lg:pt-4 flex items-start justify-between gap-3 lg:gap-4"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#1C1917',
          paddingLeft: 'var(--space-4)',
          paddingRight: 'var(--space-4)',
          paddingTop: 'var(--space-3)',
        }}
      >
        <div className="flex items-center min-w-0 flex-1">
          <div className="max-w-[250px] @max-[520px]:max-w-[150px]">
            <AirlineLogoFull airline={airline.code} />
          </div>
        </div>
        <div className="text-right shrink-0 max-w-[62%] leading-snug">
          {showAgency && agency.logo && (
            <img
              src={agency.logo}
              alt={agency.name}
              style={{ height: '34px', width: 'auto', maxWidth: '150px', objectFit: 'contain', marginLeft: 'auto', marginBottom: '4px', display: 'block' }}
            />
          )}
          {showAgency && (
            <div className="text-scale-base font-semibold break-words" style={{ color: '#1C1917' }}>
              {agency.name}
            </div>
          )}
          {!isInvoice && (
            <div className="text-scale-base font-tabular whitespace-nowrap" style={{ color: '#1C1917' }}>
              Số: <b style={{ color: '#1C1917' }}>{docNumber}</b>
            </div>
          )}
          <div className="text-scale-base font-tabular whitespace-nowrap" style={{ color: '#1C1917' }}>
            Mã nội bộ: <b style={{ color: '#1C1917' }}>{internalRef}</b>
          </div>
          <div className="text-scale-base font-tabular whitespace-nowrap" style={{ color: '#1C1917' }}>
            Lập lúc {issuedAt}
          </div>
        </div>
      </div>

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
            color: airline.primary,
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
            height: airline.theme.accentRule ? '2px' : '1px',
            margin: 'var(--space-2) auto 0',
            backgroundColor: airline.theme.accentRule ? airline.accent : airline.primary,
          }}
        />
        {isQuote && visibility.quoteRecipient && (
          <div className="mt-2 text-left text-scale-base flex flex-col gap-y-0.5 @min-[560px]:flex-row @min-[560px]:flex-wrap @min-[560px]:justify-between @min-[560px]:gap-x-6" style={{ color: '#1C1917' }}>
            <div>
              <span className="font-semibold">Kính gửi: </span>
              <span className="font-bold">{pricing.quoteRecipient?.trim() || 'Quý khách hàng'}</span>
            </div>
            <div>
              <span className="font-semibold">Phạm vi báo giá: </span>
              <span className="font-normal">
                {passengerScope(pricing, passengers.length)} · Hành trình {isIntl ? 'Quốc tế' : 'Nội địa'}{multiSegment ? ' (Khứ hồi)' : ''}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Main white ticket body (strict dark ink on crisp white) */}
      <div className="p-4 space-y-3 lg:p-5" style={{
        backgroundColor: '#FFFFFF',
        color: '#1C1917',
        padding: 'var(--space-4) var(--space-5) var(--space-5)',
      }}>
        {/* Booking panel: PNR, status, deadline/issue date and lookup QR (Confirm / PNR / E-Ticket) */}
        {(isConfirm || isPnr || isEticket) && (() => {
          const cleanPnr = flight.pnr.trim().toUpperCase();
          const defaultVerifyUrl = buildAirlineVerifyUrl(airline.code, cleanPnr);
          const customData = flight.qrCustomData.trim();
          const effectivePayload = customData || defaultVerifyUrl;
          const isUrlPayload = /^https?:\/\//i.test(effectivePayload);
          const labelStyle = { color: '#1C1917', letterSpacing: '0' } as const;

          return (
            <div
              className="px-3 py-3 @min-[520px]:px-4 flex flex-col @min-[520px]:flex-row items-start @min-[520px]:items-center justify-between gap-3 @min-[520px]:gap-4"
              style={{
                border: '1px solid #1C1917',
                backgroundColor: '#FFFFFF',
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
                        {docStatus}
                      </span>
                    </div>
                  )}
                  {visibility.paymentStatus && !isPnr && (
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
                  {(isEticket || (visibility.holdDeadline && !(isConfirm && payStatus === 'paid'))) && (
                    <div>
                      <span className="font-semibold" style={{ color: '#1C1917' }}>
                        {isEticket ? 'Ngày xuất vé' : isConfirm ? 'Hạn thanh toán (Ticket Time Limit)' : 'Hạn giữ chỗ'}:
                      </span>{' '}
                      <span className="font-tabular text-scale-base font-normal" style={{ color: '#1C1917' }}>
                        {isEticket ? issueDate : flight.timeLimit || 'Theo quy định hãng'}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  {carriers.map((c) => (
                    <span key={c.code} className="inline-flex items-center gap-1.5">
                      <AirlineLogoMini airline={c.code} size={22} />
                      <span className="font-semibold">{c.name}</span>
                      <span className="font-normal">
                        {isEticket ? `· Đầu số vé ${c.ticketPrefix}` : `· Mã hãng ${c.iata}`}
                      </span>
                    </span>
                  ))}
                </div>
                {visibility.qr && !isConfirm && (isUrlPayload || customData) ? (
                  <div className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                    {isUrlPayload ? `Quét QR để tra cứu đặt chỗ trên website ${airline.name}` : customData}
                  </div>
                ) : null}
              </div>

              {visibility.qr && !isConfirm && (
                <div className="shrink-0 flex flex-col items-center gap-1 self-center @min-[520px]:self-auto">
                  <div
                    className="p-1.5"
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #1C1917',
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

        {/* Invoice sheet: booking facts in the same rows an airline payment slip uses */}
        {isInvoice && (
          <div className="space-y-3">
            <div
              style={ruledSheet()}
            >
              <div className="flex items-start justify-between gap-3 px-4 py-3" style={{ borderBottom: '1px solid #1C1917', backgroundColor: '#FFFFFF' }}>
                <div className="min-w-0">
                  <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>Số hóa đơn</div>
                  <div className="font-mono-num font-bold leading-tight text-[18px]" style={{ color: '#1C1917' }}>{invoiceNo}</div>
                </div>
                {visibility.invoiceStamp && (
                  <div
                    className="shrink-0 text-center px-3 py-1.5"
                    style={{ border: `2px solid ${PAY_PALETTE.fg}`, color: PAY_PALETTE.fg, backgroundColor: PAY_PALETTE.bg }}
                  >
                    <div className="font-bold uppercase text-scale-base whitespace-nowrap" style={{ color: PAY_PALETTE.fg }}>{PAY_PALETTE.text}</div>
                    <div className="text-scale-base font-semibold" style={{ color: PAY_PALETTE.fg }}>{payMethod || 'VNPay'}</div>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 @min-[520px]:grid-cols-2 gap-x-5 gap-y-3 px-4 py-3">
                <BpField label="Ngày lập" value={issueDate} tabular />
                <BpField label="Mã đặt chỗ" value={flight.pnr.trim().toUpperCase() || '—'} mono />
                <BpField label="Hãng khai thác" value={carriers.map((c) => `${c.iata} · ${c.name}`).join(', ')} />
                <BpField label="Hình thức thanh toán" value={payMethod || 'VNPay'} />
                <BpField label="Hạn thanh toán" value={invoiceDueDate || 'Theo xác nhận hãng'} tabular />
                <BpField label="Hành trình" value={multiSegment ? 'Khứ hồi' : 'Một chiều'} />
              </div>
            </div>

            {visibility.buyerInfo &&
              (payment?.buyerName?.trim() || payment?.buyerTaxCode?.trim() || payment?.buyerAddress?.trim() || payment?.buyerEmail?.trim()) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-3.5 py-2 rounded-md" style={bandStyle(airline)}>
                  <SectionTitle color={airline.primary}>Bên mua hàng</SectionTitle>
                </div>
                <div
                  className="px-4 py-3 grid grid-cols-1 @min-[520px]:grid-cols-2 gap-x-5 gap-y-2"
                  style={ruledSheet()}
                >
                  {payment?.buyerName?.trim() ? <BpField label="Đơn vị / Người mua" value={payment.buyerName.trim()} /> : null}
                  {payment?.buyerTaxCode?.trim() ? <BpField label="Mã số thuế" value={payment.buyerTaxCode.trim()} mono /> : null}
                  {payment?.buyerAddress?.trim() ? <BpField label="Địa chỉ" value={payment.buyerAddress.trim()} /> : null}
                  {payment?.buyerEmail?.trim() ? <BpField label="Email nhận hóa đơn" value={payment.buyerEmail.trim()} /> : null}
                </div>
              </div>
            )}

            <div style={ruledSheet()}>
              <div
                className="grid grid-cols-[1.4fr_1fr] gap-3 px-4 py-2 text-scale-base font-semibold"
                style={{ backgroundColor: '#FFFFFF', borderBottom: '1px solid #1C1917', color: '#1C1917' }}
              >
                <span>Hành khách</span>
                <span>Số vé</span>
              </div>
              {passengers.map((p) => (
                <div
                  key={p.id}
                  className="grid grid-cols-[1.4fr_1fr] gap-3 px-4 py-2 text-scale-base"
                  style={{ borderTop: '1px solid #1C1917', color: '#1C1917' }}
                >
                  <span className="font-semibold break-words">
                    {passengerTitle(p, flight.date)} {p.name.toUpperCase()}{ageLabel(p)}
                  </span>
                  <span className="font-mono-num font-normal break-all">
                    {visibility.ticketNumber && p.ticketNumber?.trim() ? p.ticketNumber.trim() : '—'}
                  </span>
                </div>
              ))}
              {passengerPrivacy.showPhone && passengers[0]?.phone ? (
                <div className="px-4 py-2 text-scale-base" style={{ borderTop: '1px solid #1C1917', color: '#1C1917' }}>
                  <span className="font-semibold">Điện thoại: </span>
                  <span className="font-tabular">
                    {passengerPrivacy.maskSensitive ? maskPhoneNumber(passengers[0].phone) : passengers[0].phone}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between px-3.5 py-2" style={bandStyle(airline)}>
                <SectionTitle color={airline.primary}>Thông tin chuyến bay</SectionTitle>
                <BandPill>{multiSegment ? 'Khứ Hồi' : 'Một Chiều'}</BandPill>
              </div>
              <div style={ruledSheet()}>
                {segments.map((segment, index) => (
                  <FlightCoupon
                    key={`${segment.flightNo}-${index}`}
                    airline={airline}
                    segment={segment}
                    index={index}
                    segmentCount={segments.length}
                    placeStatus={flight.status === 'Giữ chỗ' ? 'Giữ ghế' : flight.status}
                    showTerminal={visibility.terminalInfo}
                    showBaggage={visibility.baggage}
                    aircraft={segment.aircraft || flight.aircraft}
                    showCarrier={mixedCarriers}
                  />
                ))}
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
                  border: '1px solid #1C1917',
                  backgroundColor: '#FFFFFF',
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
                const titlePrefix = passengerTitle(p, flight.date);
                const paxType = passengerTypeOf(p, flight.date);
                const paxCode = paxType === 'child' ? 'CHD' : paxType === 'infant' ? 'INF' : 'ADT';
                const detailItems: Array<{ label: string; value: string; mono?: boolean; upper?: boolean }> = [];

                // The PNR card is a compact summary: names only, no documents, contacts or seats.
                if (passengerPrivacy.showIdNumber && !isPnr) {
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

                // Airlines require the date of birth of every child and infant on the booking.
                if (!isPnr && paxType !== 'adult') {
                  detailItems.push({ label: 'Ngày sinh', value: p.dob?.trim() || 'Cần bổ sung' });
                } else if (!isPnr && visibility.dob && p.dob?.trim()) {
                  detailItems.push({ label: 'Ngày sinh', value: p.dob });
                }

                if (passengerPrivacy.showPhone && p.phone?.trim() && !isPnr) {
                  const phoneDisplay = passengerPrivacy.maskSensitive
                    ? maskPhoneNumber(p.phone)
                    : p.phone;
                  detailItems.push({ label: 'Điện thoại', value: phoneDisplay });
                }

                const filledDetails = detailItems.filter((item) => item.value?.trim());
                const legItems = [
                  {
                    leg: 'Chiều đi',
                    seat: isConfirm ? '' : p.seatOutbound?.trim() || '',
                    bag: p.baggageOutbound?.trim() || '',
                  },
                  {
                    leg: 'Chiều về',
                    seat: isConfirm ? '' : p.seatReturn?.trim() || '',
                    bag: p.baggageReturn?.trim() || '',
                  },
                ].filter((item) => item.seat || item.bag);

                return (
                  <div
                    key={p.id}
                    className="p-3 text-scale-base space-y-2"
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #1C1917',
                      color: '#1C1917',
                    }}
                  >
                    <div>
                      <div className="font-bold text-scale-base" style={{ color: '#1C1917' }}>
                        {idx + 1}. {toUnsignedUpperName(p.name)} {titlePrefix}
                        <span className="font-normal"> · {paxCode}{ageLabel(p)}</span>
                      </div>
                      {isEticket && visibility.ticketNumber && p.ticketNumber?.trim() && (
                        <div className="mt-1">
                          <div className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>Số vé</div>
                          <div className="font-mono-num font-bold leading-tight" style={{ fontSize: '18px', color: '#1C1917' }}>
                            {p.ticketNumber.trim()}
                          </div>
                        </div>
                      )}
                    </div>
                    {filledDetails.length > 0 && (
                    <div
                      className={`grid ${
                        filledDetails.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                      } gap-x-4 gap-y-1.5 pt-2 text-scale-base`}
                      style={{ borderTop: '1px solid #1C1917' }}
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
                    {visibility.paxExtras && (isConfirm || isEticket) && legItems.length > 0 && (
                      <div
                        className={`grid ${legItems.length > 1 ? 'grid-cols-1 @min-[520px]:grid-cols-2' : 'grid-cols-1'} gap-3 pt-2.5`}
                        style={{ borderTop: '1px solid #1C1917' }}
                      >
                        {legItems.map(({ leg, seat, bag }) => (
                          <div key={leg} className="min-w-0">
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
            className="flex items-center justify-between px-3.5 py-2"
            style={bandStyle(airline)}
          >
            <div className="flex items-center gap-2">
              <AirlineLogoMini airline={airline.code} size={30} />
              <SectionTitle color={airline.primary}>Thông tin chuyến bay</SectionTitle>
            </div>
            <BandPill>{multiSegment ? 'Khứ Hồi' : 'Một Chiều'}</BandPill>
          </div>

          <div style={ruledSheet()}>
            {segments.map((segment, index) => {
              // Gate and boarding time belong on the boarding pass only; the e-ticket keeps the seat.
              const hasPaxSeats = passengers.some((p) => (index === 0 ? p.seatOutbound : p.seatReturn)?.trim());
              const checkInLine =
                isEticket && index === 0 && !hasPaxSeats && boardingPass?.seatNumber?.trim()
                  ? `Ghế ${boardingPass.seatNumber.trim()}`
                  : '';
              return (
                <FlightCoupon
                  key={`${segment.flightNo}-${index}`}
                  airline={airline}
                  segment={segment}
                  index={index}
                  segmentCount={segments.length}
                  placeStatus={isConfirm || isPnr || isEticket ? docStatus : flight.status === 'Giữ chỗ' ? 'Giữ ghế' : flight.status}
                  showTerminal={visibility.terminalInfo}
                  showBaggage={visibility.baggage && !isPnr}
                  aircraft={isPnr ? '' : segment.aircraft || flight.aircraft}
                  checkInLine={checkInLine}
                  showCarrier={mixedCarriers}
                />
              );
            })}

            {!isConfirm && !isPnr && !pricing.showPrice && selectedAddOns.length > 0 && (
              <div
                className="px-3.5 py-2 flex flex-wrap items-center gap-1.5 text-scale-base"
                style={{
                  backgroundColor: '#FFFFFF',
                  borderTop: '1px solid #1C1917',
                  color: '#1C1917',
                }}
              >
                <span className="font-semibold">Dịch vụ gia tăng:</span>
                {selectedAddOns.map((item) => (
                  <span
                    key={item.id}
                    className="px-2 py-0.5 font-normal"
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #1C1917',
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
        {(pricing.showPrice || isInvoice) && !isBoarding && !isPnr && (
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

            <div className="space-y-1 text-scale-base">
              {adultCount > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-normal" style={{ color: '#1C1917' }}>
                    • Người lớn: {adultCount}
                    {/* A group total that does not divide evenly gets no "× unit", which would be off by a few đồng. */}
                    {adultUnitPrice > 0 && adultUnitPrice * adultCount === adultTotal ? ` × ${formatCurrency(adultUnitPrice)}` : ''}
                  </span>
                  <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                    {formatCurrency(adultTotal)} VNĐ
                  </span>
                </div>
              )}
              {childCount > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-normal" style={{ color: '#1C1917' }}>
                    • Trẻ em: {childCount}
                    {childUnitPrice > 0 && childUnitPrice * childCount === childTotal ? ` × ${formatCurrency(childUnitPrice)}` : ''} (70%)
                  </span>
                  <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                    {formatCurrency(childTotal)} VNĐ
                  </span>
                </div>
              )}
              {infantCount > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-normal" style={{ color: '#1C1917' }}>
                    • Em bé ×{infantCount} (Miễn phí)
                  </span>
                  <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                    {formatCurrency(infantTotal)} VNĐ
                  </span>
                </div>
              )}
              {isInvoice && passengers.length > 1 && adultUnitPrice > 0 && childCount === 0 && infantCount === 0 && (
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
                <div className="pt-1.5 mt-1 space-y-0.5" style={{ borderTop: '1px solid #1C1917' }}>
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
                borderTop: '1px dashed #1C1917',
                backgroundColor: '#FFFFFF',
              }}
            >
              <div>
                <div className="text-scale-base font-bold" style={{ color: '#1C1917' }}>
                  {selectedAddOns.length > 0 ? 'Tổng thanh toán' : discountAmount > 0 ? 'Giá vé sau giảm' : 'Tổng cộng'}
                </div>
                <div className="text-scale-base font-normal" style={{ color: '#1C1917' }}>
                  {discountAmount > 0 ? 'Giá trọn gói đã áp dụng ưu đãi' : 'Giá trọn gói cho toàn bộ hành khách'}
                  {adultUnitPrice > 0 ? ', gồm thuế, phí sân bay' : ''}
                  {isInvoice && passengers.length > 0 ? ` · ${passengers.length} vé` : ''}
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
            style={{ border: '1px solid #1C1917', backgroundColor: '#FFFFFF', color: '#1C1917' }}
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

        {/* Confirm slip: where to pay the amount still due before the ticket time limit */}
        {isConfirm && (visibility.bankTransfer || visibility.onlinePayment) && remainingNum > 0 && (
          <BankTransferBlock
            airline={airline}
            agency={agency}
            transferNote={transferNote}
            amountDue={remainingNum}
            showBankTransfer={visibility.bankTransfer}
            showOnlinePayment={visibility.onlinePayment}
            payment={payment}
            payStatus={payStatus}
            deadlineText={flight.timeLimit.trim()}
          />
        )}

        {/* Invoice payment summary and signatures */}
        {isInvoice && (
          <div className="space-y-4">
            <div
              className="px-5 py-4 space-y-2"
              style={{ border: '1px solid #1C1917', backgroundColor: '#FFFFFF' }}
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
                style={paidNum > 0 ? { borderTop: '1px dashed #1C1917' } : undefined}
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
                payStatus={payStatus}
                deadlineText={invoiceDueDate}
              />
            )}
          </div>
        )}

        {/* Fare conditions & validity block (Quote / Confirm / E-Ticket) */}
        {visibility.fareConditions && (isQuote || isConfirm || isEticket) && (
          <div
            className="px-3 py-2.5 space-y-1"
            style={{ border: '1px solid #1C1917', backgroundColor: '#FFFFFF' }}
          >
            <div className="text-scale-base">
              <span className="font-semibold uppercase text-scale-base" style={{ color: '#1C1917', letterSpacing: '0' }}>
                {isQuote
                  ? `Báo giá có hiệu lực ${validityLabel}, đến `
                  : isConfirm
                    ? 'Lưu ý xác nhận & điều kiện vé'
                    : 'Điều kiện vé & lưu ý hành trình'}
              </span>
              {isQuote && <b className="font-tabular" style={{ color: '#1C1917' }}>{quoteValidUntil}</b>}
            </div>
            <ul className="text-scale-base leading-snug space-y-1 list-disc pl-4" style={{ color: '#1C1917' }}>
              {isQuote && <li>Giá và tình trạng chỗ có thể thay đổi cho đến khi xuất vé.</li>}
              {legFareRules.length > 1 ? legFareRules.map((item) => (
                <li key={item.key}>
                  <span className="font-semibold">{item.label}: </span>
                  {item.rules.refund}. {item.rules.change}.
                </li>
              )) : null}
              <li className={legFareRules.length > 1 ? 'hidden' : undefined}>
                <span className="font-semibold">Hoàn vé: </span>
                {fareRules.refund}.
              </li>
              <li className={legFareRules.length > 1 ? 'hidden' : undefined}>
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
            style={{ border: '1px solid #1C1917', backgroundColor: '#FFFFFF', color: '#1C1917' }}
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
          <div style={ruledSheet()}>
            <div
              className="px-3.5 py-2 flex items-center justify-between"
              style={bandStyle(airline, true)}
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
          {!isBoarding && mixedCarriers && (
            <div className="flex flex-wrap items-center gap-2">
              {carriers.map((c) => (
                <span key={c.code} className="inline-flex items-center gap-1.5">
                  <AirlineLogoMini airline={c.code} size={28} />
                  <span className="text-scale-base">{c.name}</span>
                </span>
              ))}
            </div>
          )}
          {!isBoarding && !mixedCarriers && (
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
          {isQuote && !mixedCarriers && <span className="text-scale-base">Hãng khai thác: {carrierNames}</span>}
        </div>
        <div className="min-w-0 flex items-center gap-3 @min-[520px]:justify-end">
          {showAgency && agency.logo && (
            <img src={agency.logo} alt={`Logo ${agency.name}`} className="h-7 max-w-[90px] shrink-0 object-contain" />
          )}
          <div className="min-w-0 leading-tight @min-[520px]:text-right">
            {showAgency ? (
              <>
                <div className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>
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
