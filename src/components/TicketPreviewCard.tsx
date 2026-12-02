import React, { useLayoutEffect } from 'react';
import { Plane } from 'lucide-react';
import QRCode from 'qrcode';
import { buildVietQrPayload, bankBinFromName } from '../utils/vietqr';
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
  parseCurrency,
} from '../utils/formatters';
import { parseBaggageAllowance } from '../utils/baggage';
import { code128Width, encodeCode128B } from '../utils/code128';
import { buildDocNumber, DEFAULT_BANK_ACCOUNT, formatDateTimeVN, formatDateVN } from '../utils/documents';
import { AirlineLogoCompact, AirlineLogoFull, AirlineLogoMini } from './AirlineLogos';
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

const TicketQrCodeSvg: React.FC<{ payload: string; px?: number }> = ({ payload, px = 78 }) => {
  const matrix = React.useMemo(() => buildQrMatrix(payload), [payload]);
  const size = matrix.length;
  const quiet = 2;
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
  return { ...bandBase(airline), minHeight: '46px', boxSizing: 'border-box' };
}

function bandBase(airline: AirlineConfig): React.CSSProperties {
  const t = airline.theme;
  if (t.band === 'outline') {
    return {
      backgroundColor: '#FFFFFF',
      color: '#1C1917',
      border: `2px solid ${airline.primary}`,
      borderRadius: `${t.radius}px`,
      '--band-fg': '#1C1917',
      '--band-pill-bg': airline.accent,
      '--band-pill-fg': '#1C1917',
      '--band-pill-bd': airline.accent,
    } as React.CSSProperties;
  }
  if (t.band === 'tint') {
    return {
      backgroundColor: airline.soft,
      color: '#1C1917',
      borderLeft: `5px solid ${airline.primary}`,
      borderRadius: `${t.radius}px`,
      '--band-fg': '#1C1917',
      '--band-pill-bg': '#FFFFFF',
      '--band-pill-fg': airline.primary,
      '--band-pill-bd': airline.border,
    } as React.CSSProperties;
  }
  return {
    backgroundColor: airline.primary,
    color: '#FFFFFF',
    borderBottom: t.accentRule ? `3px solid ${airline.accent}` : 'none',
    borderRadius: `${t.radius}px`,
    '--band-fg': '#FFFFFF',
    '--band-pill-bg': 'rgba(255,255,255,0.18)',
    '--band-pill-fg': '#FFFFFF',
    '--band-pill-bd': 'rgba(255,255,255,0.45)',
  } as React.CSSProperties;
}

function titleFontStyle(airline: AirlineConfig): React.CSSProperties {
  return airline.theme.titleFont === 'serif'
    ? { fontFamily: '"Source Serif 4", Georgia, serif', fontWeight: 700 }
    : { fontFamily: '"Be Vietnam Pro", sans-serif', fontWeight: 800 };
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
    className="text-scale-base font-bold uppercase"
    style={{ color: 'var(--band-fg, #FFFFFF)', letterSpacing: '0.06em' }}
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

// Same convention for VietQR / NAPAS: drop the official files into src/assets/logos/ to use them.
const bankLogoFiles = import.meta.glob('../assets/logos/{vietqr,napas}.{svg,png}', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;
const bankLogoUrl = (name: 'vietqr' | 'napas'): string | undefined =>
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

const NapasMark: React.FC<{ height?: number }> = ({ height = 16 }) => {
  const url = bankLogoUrl('napas');
  return url ? (
    <img src={url} alt="NAPAS" style={{ height: `${height}px`, width: 'auto', display: 'block' }} />
  ) : (
    <span aria-label="NAPAS 247" className="font-extrabold leading-none" style={{ fontSize: `${height}px` }}>
      <span style={{ color: '#0B5CAD' }}>napas</span>
      <span style={{ color: '#00A650' }}> 247</span>
    </span>
  );
};

// Bank logos: drop src/assets/logos/banks/<BIN>.(svg|png), e.g. 970436.svg for Vietcombank.
const bankBrandFiles = import.meta.glob('../assets/logos/banks/*.{svg,png}', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

const BankMark: React.FC<{ bankName: string }> = ({ bankName }) => {
  const bin = bankBinFromName(bankName);
  const url = bin ? Object.entries(bankBrandFiles).find(([path]) => path.includes(`/${bin}.`))?.[1] : undefined;
  return (
    <span
      className="flex items-center justify-center gap-2 px-2 py-1 text-scale-base font-semibold leading-tight text-center"
      style={{ border: '1px solid #E4DFD4', borderRadius: '6px', backgroundColor: '#FFFFFF', color: '#1C1917' }}
    >
      {url ? <img src={url} alt="" style={{ height: '20px', width: 'auto', display: 'block' }} /> : null}
      {bankName}
    </span>
  );
};

interface PaymentBlockProps {
  airline: AirlineConfig;
  agency: AgencyConfig;
  orderRef: string;
  amountDue: number;
  gatewayUrl?: string;
  gatewayAmount?: number;
  gatewayTxnRef?: string;
  gatewayExpires?: string;
  method?: string;
  orderInfo: string;
}

function formatGatewayExpiry(value?: string): string {
  if (!value || !/^\d{14}$/.test(value)) return '';
  return `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)} ${value.slice(8, 10)}:${value.slice(10, 12)}`;
}

// Online payment via the VNPay gateway: scan the QR (or open the link) to pay automatically.
const PaymentInfoBlock: React.FC<PaymentBlockProps> = ({
  airline,
  agency,
  orderRef,
  amountDue,
  gatewayUrl,
  gatewayAmount,
  gatewayTxnRef,
  gatewayExpires,
  method,
  orderInfo,
}) => {
  const hasLink = Boolean(gatewayUrl) && gatewayAmount === amountDue && amountDue > 0;
  // Static bank-transfer QR: bank + account only, the payer types the amount and note.
  const bankQrPayload = buildVietQrPayload(agency.bankName, agency.bankAccountNumber);
  const showBankQr = amountDue > 0 && Boolean(bankQrPayload);
  const isSampleBank = agency.bankAccountNumber.trim() === DEFAULT_BANK_ACCOUNT;
  const bankQrHint =
    'Chưa nhận diện được ngân hàng hoặc số tài khoản. Hãy kiểm tra tên ngân hàng (ví dụ "Vietcombank") và số tài khoản trong "Cấu hình đại lý".';
  return (
    <div className="space-y-2">
      <div
        className="flex items-center justify-between px-3.5 py-2 rounded-md"
        style={bandStyle(airline)}
      >
        <SectionTitle color={airline.primary}>Thanh toán trực tuyến</SectionTitle>
        <span
          className="flex items-center gap-2 px-2.5 py-1 rounded-md"
          style={{ backgroundColor: '#FFFFFF' }}
        >
          <VnpayMark height={16} />
        </span>
      </div>
      <div
        className="flex flex-col @min-[520px]:flex-row items-center justify-between gap-4 @min-[520px]:gap-5 px-4 py-3"
        style={{ border: '1px solid #E4DFD4', borderRadius: '8px', backgroundColor: '#FFFFFF', ['--scale-base' as string]: '16px' }}
      >
        <div className="min-w-0 w-full @min-[520px]:w-auto @min-[520px]:flex-1 space-y-3">
          {amountDue > 0 ? (
            <>
              <div className="grid grid-cols-1 @min-[520px]:grid-cols-2 gap-x-5 gap-y-3">
                <BpField label="Người thụ hưởng" value={agency.name} />
                <BpField label="Mã thanh toán" value={gatewayTxnRef || orderRef} mono />
                <BpField label="Số tiền" value={`${formatCurrency(amountDue)} VND`} />
                <BpField label="Nội dung" value={orderInfo} />
                {hasLink && formatGatewayExpiry(gatewayExpires) ? (
                  <BpField label="Hiệu lực thanh toán đến" value={formatGatewayExpiry(gatewayExpires)} />
                ) : null}
                <BpField label="Cổng thanh toán" value="VNPay (xác nhận tự động)" />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {['Thẻ ATM nội địa', 'QR ngân hàng', 'Visa / Master / JCB'].map((m) => (
                  <span
                    key={m}
                    className="text-scale-base font-semibold px-2 py-0.5 rounded-full"
                    style={{ color: '#1C1917', backgroundColor: '#F7F4EC', border: '1px solid #E4DFD4' }}
                  >
                    {m}
                  </span>
                ))}
              </div>
              {hasLink && (
                <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  Quét mã QR bằng ứng dụng ngân hàng hoặc camera điện thoại để mở cổng <b>VNPay</b> và thanh toán
                  bằng thẻ ATM nội địa, QR ngân hàng hoặc thẻ quốc tế. Hệ thống xác nhận tự động, vé được xuất ngay
                  sau khi thanh toán thành công.
                </p>
              )}
              {showBankQr && (
                <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  <b>Chuyển khoản bằng QR:</b> quét mã bên cạnh, ứng dụng ngân hàng sẽ hiện tên ngân hàng và chủ tài
                  khoản. Quý khách <b>nhập số tiền {formatCurrency(amountDue)} VND</b> và <b>nội dung &quot;{orderInfo}&quot;</b>{' '}
                  như trên hóa đơn.
                </p>
              )}
              <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                Hoặc chuyển khoản thủ công: {agency.bankName} · STK{' '}
                <b className="font-mono-num" style={{ color: '#1C1917' }}>{agency.bankAccountNumber}</b> ·{' '}
                {agency.bankAccountHolder}.
              </p>
            </>
          ) : (
            <p className="text-scale-base" style={{ color: '#1C1917' }}>
              <b>Đã thanh toán đủ</b>
              {method ? ` qua ${method}` : ''}. Cảm ơn quý khách. Mọi thắc mắc vui lòng liên hệ {agency.phone}.
            </p>
          )}
        </div>
        {amountDue > 0 && !showBankQr && (
          <div
            className="shrink-0 flex flex-col items-center justify-center gap-1 px-3 py-3 text-center"
            style={{ width: '150px', minHeight: '150px', border: '1px dashed #D4CFC3', borderRadius: '8px', backgroundColor: '#F7F4EC' }}
          >
            <span className="text-scale-base font-semibold" style={{ color: '#1C1917' }}>QR chuyển khoản</span>
            <span className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>{bankQrHint}</span>
          </div>
        )}
        {(hasLink || showBankQr) && (
          <div className="shrink-0 flex flex-row items-start justify-center gap-4">
            {showBankQr && (
              <div className="flex flex-col items-center gap-1" style={{ maxWidth: '200px' }}>
                <div className="p-1.5" style={{ border: '1px solid #D4CFC3', borderRadius: '8px', backgroundColor: '#FFFFFF' }}>
                  <TicketQrCodeSvg payload={bankQrPayload} px={176} />
                </div>
                <span className="text-scale-base font-semibold text-center leading-tight" style={{ color: '#1C1917' }}>
                  QR chuyển khoản
                </span>
                <BankMark bankName={agency.bankName} />
                <span className="text-scale-base text-center leading-tight" style={{ color: '#1C1917' }}>
                  {agency.bankAccountHolder}
                </span>
                <span
                  className="flex items-center justify-center gap-2 px-2 py-1"
                  style={{ border: '1px solid #E4DFD4', borderRadius: '6px', backgroundColor: '#FFFFFF' }}
                >
                  <VietQrMark height={14} />
                  <span style={{ width: '1px', height: '14px', backgroundColor: '#D4CFC3' }} />
                  <NapasMark height={14} />
                </span>
                {isSampleBank && (
                  <span className="text-scale-base font-semibold text-center leading-tight" style={{ color: '#1C1917' }}>
                    QR mẫu, không dùng để chuyển khoản
                  </span>
                )}
              </div>
            )}
            {hasLink && (
              <div className="flex flex-col items-center gap-1" style={{ maxWidth: '150px' }}>
                <div className="p-1.5" style={{ border: '1px solid #D4CFC3', borderRadius: '8px', backgroundColor: '#FFFFFF' }}>
                  <TicketQrCodeSvg payload={gatewayUrl as string} px={128} />
                </div>
                <span className="flex items-center gap-1.5 text-scale-base font-semibold" style={{ color: '#1C1917' }}>
                  Quét để thanh toán qua <VnpayMark height={13} />
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface BoardingCardProps {
  airline: AirlineConfig;
  flight: FlightInfo;
  passenger: Passenger;
  boardingPass?: BoardingPassInfo;
}

const BpField: React.FC<{ label: string; value: string; mono?: boolean; accent?: string }> = ({
  label,
  value,
  mono,
  accent,
}) => (
  <div className="min-w-0">
    <div className="text-scale-base font-semibold leading-tight" style={{ color: '#1C1917' }}>
      {label}
    </div>
    <div
      className={`text-scale-base font-normal leading-snug break-words ${mono ? 'font-mono-num' : ''}`}
      style={{ color: accent || '#1C1917' }}
    >
      {value || '—'}
    </div>
  </div>
);

// Boarding card modelled on a real airline boarding pass: main body + tear-off stub.
const BoardingPassCard: React.FC<BoardingCardProps> = ({ airline, flight, passenger, boardingPass }) => {
  const title = passenger.gender === 'Nam' ? 'MR' : 'MS';
  const fullName = `${passenger.name.toUpperCase()} ${title}`;
  const seat = passenger.seatOutbound?.trim() || boardingPass?.seatNumber?.trim() || '';
  const gate = boardingPass?.boardingGate?.trim() || '';
  const boardingTime = boardingPass?.boardingTime?.trim() || '';
  const pnr = flight.pnr.trim().toUpperCase();
  const cabinShort = flight.cabin.replace(/\s*\(.*\)\s*/, '').trim() || flight.cabin;
  const classCode = (flight.cabin.match(/\(([^)]+)\)/)?.[1] || '').trim();
  const flightNo = flight.flightNo.toUpperCase();
  const route = `${flight.originCode.toUpperCase()} → ${flight.destCode.toUpperCase()}`;
  const shortDate = flight.date.replace(/^[^,]+,\s*/, '');
  const barcodeValue = `${pnr}${flight.originCode.toUpperCase()}${flight.destCode.toUpperCase()}${flightNo}${seat ? `S${seat}` : ''}`;

  return (
    <div
      className="@container overflow-hidden"
      style={{ border: '1px solid #D4CFC3', borderRadius: '10px', backgroundColor: '#FFFFFF' }}
    >
      <div className="grid grid-cols-1 @min-[640px]:grid-cols-[1fr_232px]">
        {/* Main body */}
        <div className="p-4 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <AirlineLogoCompact airline={airline.code} height={26} />
            <div className="text-center leading-tight whitespace-nowrap">
              <div className="text-scale-base font-bold uppercase" style={{ color: '#1C1917', letterSpacing: '0.04em' }}>
                Thẻ lên máy bay
              </div>
              <div className="text-scale-base font-semibold uppercase" style={{ color: '#1C1917', letterSpacing: '0.1em' }}>
                Boarding pass
              </div>
            </div>
            <div
              className="text-right leading-tight text-[15px] @min-[520px]:text-[20px]"
              style={{ ...titleFontStyle(airline), color: '#1C1917' }}
            >
              {cabinShort}
            </div>
          </div>

          <BpField label="Họ và tên / Name" value={fullName} />

          <div
            className="grid grid-cols-2 @min-[520px]:grid-cols-4 gap-x-4 gap-y-3 px-3 py-2.5"
            style={{ backgroundColor: airline.soft, borderRadius: '6px' }}
          >
            <BpField label="Nơi đi / From" value={`${flight.originCity} (${flight.originCode.toUpperCase()})`} />
            <BpField label="Nơi đến / To" value={`${flight.destCity} (${flight.destCode.toUpperCase()})`} />
            <BpField label="Ngày / Date" value={shortDate} />
            <BpField label="Cửa / Gate" value={gate} mono />
          </div>

          <div className="grid grid-cols-2 @min-[520px]:grid-cols-4 gap-x-4 gap-y-3">
            <BpField label="Giờ khởi hành / Departure" value={flight.depTime} />
            <BpField label="Chỗ ngồi / Seat" value={seat} mono />
            <BpField label="Hạng ghế / Class" value={classCode || cabinShort} mono />
            <BpField label="Chuyến bay / Flight" value={flightNo} mono />
          </div>

          <div
            className="grid grid-cols-2 @min-[520px]:grid-cols-3 gap-x-4 gap-y-3 pt-3"
            style={{ borderTop: '1px solid #E4DFD4' }}
          >
            <BpField label="Giờ có mặt tại cửa ra / Boarding" value={boardingTime} />
            <BpField label="PNR" value={pnr} mono />
            <BpField label="Số vé / E-Ticket" value={passenger.ticketNumber} mono />
          </div>

          <div className="flex items-center gap-3 pt-1">
            <div className="shrink-0" style={{ width: '210px' }}>
              <Code128Barcode value={barcodeValue} height={52} />
              <div className="text-center font-mono-num text-scale-base mt-1" style={{ color: '#1C1917' }}>
                {barcodeValue}
              </div>
            </div>
            <p className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
              <span className="font-semibold">Cửa ra máy bay đóng 15 phút trước giờ khởi hành.</span> Hành khách đến
              muộn có thể không được vận chuyển. Gate closes 15 minutes before departure.
            </p>
          </div>
        </div>

        {/* Tear-off stub */}
        <div
          className="p-4 space-y-3 min-w-0 relative"
          style={{ backgroundColor: '#F7F4EC', borderTop: '2px dashed #C9C3B6' }}
        >
          <div className="@min-[640px]:hidden text-scale-base text-center" style={{ color: '#1C1917', marginTop: '-6px' }}>
            ✂ cắt tại đây / tear here
          </div>
          <div className="flex items-center justify-between gap-2">
            <AirlineLogoMini airline={airline.code} size={28} />
            <span className="text-scale-base font-semibold uppercase" style={{ color: '#1C1917', letterSpacing: '0.08em' }}>
              Boarding pass
            </span>
          </div>
          <BpField label="Tên / Name" value={fullName} />
          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
            <div className="col-span-2">
              <BpField label="Chặng / From-To" value={route} mono />
            </div>
            <BpField label="Chuyến bay / Flight" value={flightNo} mono />
            <BpField label="Ghế / Seat" value={seat} mono />
            <BpField label="Ngày / Date" value={shortDate} />
            <BpField label="Giờ / Time" value={flight.depTime} />
            <BpField label="Cửa / Gate" value={gate} mono />
          </div>
          <div>
            <Code128Barcode value={barcodeValue} height={44} />
          </div>
        </div>
      </div>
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
}) => {
  const isQuote = mode === 'quote';
  const isBoarding = mode === 'boarding';
  // Confirmation ticket shows only passenger and flight details.
  const isConfirm = mode === 'confirm';
  const isInvoice = mode === 'invoice';
  const isIntl = routeType === 'international';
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

  const payStatus: 'unpaid' | 'partial' | 'paid' =
    !payment || payment.status === 'auto'
      ? mode === 'pnr' || mode === 'invoice'
        ? 'unpaid'
        : 'paid'
      : payment.status;
  const paidNum =
    payStatus === 'paid'
      ? finalPrice
      : payStatus === 'partial'
        ? Math.min(finalPrice, parseCurrency(payment?.paidAmount || ''))
        : 0;
  const remainingNum = Math.max(0, finalPrice - paidNum);
  const PAY_PALETTE = {
    unpaid: { bg: '#FEF2F2', fg: '#B91C1C', bd: '#FECACA', text: 'Chưa thanh toán' },
    partial: { bg: '#FFFBEB', fg: '#92400E', bd: '#FDE68A', text: 'Thanh toán một phần' },
    paid: { bg: '#ECFDF5', fg: '#047857', bd: '#A7F3D0', text: 'Đã thanh toán' },
  }[payStatus];
  const payMethod = payStatus !== 'unpaid' ? payment?.method || '' : '';
  const issuedNow = new Date();
  const issueDate = formatDateVN(issuedNow);
  const issuedAt = formatDateTimeVN(issuedNow);
  const docNumber = buildDocNumber(mode, flight.pnr, issuedNow);
  const invoiceNo = docNumber;
  const validityHours = agency.quoteValidityHours || 24;
  const quoteValidUntil = formatDateTimeVN(new Date(issuedNow.getTime() + validityHours * 60 * 60 * 1000));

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
      <div className="w-full" style={{ height: `${airline.theme.topStripe}px`, backgroundColor: airline.primary }} />
      {airline.theme.accentStripe > 0 && (
        <div className="w-full" style={{ height: `${airline.theme.accentStripe}px`, backgroundColor: airline.accent }} />
      )}
      {/* Airline identity header: white ground preserves the full-colour logo in captures. */}
      <div
        className="px-5 pt-3.5 lg:px-7 lg:pt-5 flex items-center justify-between gap-3 lg:gap-5"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#1C1917',
          paddingLeft: 'var(--space-5)',
          paddingRight: 'var(--space-5)',
          paddingTop: 'var(--space-4)',
        }}
      >
        <div className="flex items-center min-w-0">
          <AirlineLogoFull airline={airline.code} />
        </div>
        <div className="text-right shrink-0 leading-snug">
          {agency.logo && (
            <img
              src={agency.logo}
              alt={agency.name}
              style={{ height: '34px', width: 'auto', maxWidth: '150px', objectFit: 'contain', marginLeft: 'auto', marginBottom: '4px', display: 'block' }}
            />
          )}
          <div
            className="text-scale-base font-serif"
            style={{
              color: '#1C1917',
              fontFamily: '"Source Serif 4", Georgia, serif',
              fontWeight: 600,
            }}
          >
            {agency.name}
          </div>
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
        className="px-5 pb-2 lg:px-7 lg:pb-3 text-center"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#1C1917',
          paddingLeft: 'var(--space-5)',
          paddingRight: 'var(--space-5)',
          paddingBottom: 'var(--space-2)',
          paddingTop: 'var(--space-2)',
        }}
      >
        <h2
          style={{
            ...titleFontStyle(airline),
            fontSize: '32px',
            color: '#1C1917',
            lineHeight: 1.15,
            letterSpacing: airline.theme.titleFont === 'serif' ? '-0.01em' : '-0.02em',
            margin: 0,
          }}
        >
          {DOC_TYPE_LABELS[mode]}
        </h2>
        <div
          aria-hidden="true"
          style={{
            width: '72px',
            height: '3px',
            margin: 'var(--space-3) auto 0',
            backgroundColor: airline.accent,
            borderRadius: '999px',
          }}
        />
      </div>

      {/* Main white ticket body (strict dark ink on crisp white) */}
      <div className="p-5 space-y-4 lg:p-7 lg:space-y-5" style={{
        backgroundColor: '#FFFFFF',
        color: '#1C1917',
        padding: 'var(--space-3) var(--space-6) var(--space-6)',
      }}>
        {/* Booking panel: PNR, status, deadline and lookup QR in one block (not shown on quotes) */}
        {!isQuote && !isConfirm && !isBoarding && !isInvoice && (() => {
          const cleanPnr = flight.pnr.trim().toUpperCase();
          const defaultPayload = `${airline.ticketPrefix}-${cleanPnr || 'PENDING'}`;
          const customData = flight.qrCustomData.trim();
          const effectivePayload = customData || defaultPayload;
          const isUrlPayload = /^https?:\/\//i.test(customData);
          const statusOk = /xuất vé|đã xác nhận|confirmed|issued/i.test(String(flight.status));
          const labelStyle = { color: '#1C1917', letterSpacing: '0.06em' } as const;

          return (
            <div
              className="px-5 py-4 flex items-center justify-between gap-5"
              style={{
                border: '1px solid #E4DFD4',
                borderLeft: `4px solid ${airline.accent}`,
                borderRadius: '8px',
                backgroundColor: '#F7F4EC',
              }}
            >
              <div className="min-w-0 flex-1 space-y-2.5">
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
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-scale-base" style={{ color: '#1C1917' }}>
                  {visibility.bookingStatus && (
                  <div className="flex items-center gap-1.5">
                    <span>Trạng thái:</span>
                    <span
                      className="px-2 py-0.5 rounded-full font-semibold"
                      style={
                        statusOk
                          ? { backgroundColor: '#ECFDF5', color: '#1C1917', border: '1px solid #A7F3D0' }
                          : { backgroundColor: '#FFFBEB', color: '#1C1917', border: '1px solid #FDE68A' }
                      }
                    >
                      {flight.status}
                    </span>
                  </div>
                  )}
                  {visibility.paymentStatus && (mode === 'pnr' || mode === 'eticket' || isBoarding) && (
                    <div className="flex items-center gap-1.5">
                      <span>Thanh toán:</span>
                      <span
                        className="px-2 py-0.5 rounded-full font-semibold"
                        style={{ backgroundColor: PAY_PALETTE.bg, color: '#1C1917', border: `1px solid ${PAY_PALETTE.bd}` }}
                      >
                        {PAY_PALETTE.text}
                        {payStatus === 'partial' && payment?.paidAmount ? ` · đã trả ${payment.paidAmount} VND` : ''}
                        {payMethod ? ` · ${payMethod}` : ''}
                      </span>
                    </div>
                  )}
                  {visibility.holdDeadline && (
                  <div>
                    <span className="font-semibold uppercase" style={labelStyle}>
                      {isBoarding ? 'Giờ khởi hành' : 'Hạn giữ chỗ'}:
                    </span>{' '}
                    <span className="font-tabular text-scale-base font-normal" style={{ color: '#1C1917' }}>
                      {isBoarding ? `${flight.depTime} · ${flight.date}` : flight.timeLimit}
                    </span>
                  </div>
                  )}
                </div>
                <div className="text-scale-base leading-snug" style={{ color: '#1C1917' }}>
                  {isUrlPayload ? `Liên kết ${airline.name} · ` : ''}
                  {airline.name} · Đầu số vé {airline.ticketPrefix}
                  {customData ? (
                    <>
                      {' '}·{' '}
                      <span className="font-mono-num break-all" style={{ color: '#1C1917' }}>
                        {customData}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

{visibility.qr && (
              <div className="shrink-0 flex flex-col items-center gap-1">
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
                <span className="text-scale-base" style={{ color: '#1C1917' }}>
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
              className="px-5 py-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-3"
              style={{
                border: '1px solid #E4DFD4',
                borderLeft: `4px solid ${airline.accent}`,
                borderRadius: '8px',
                backgroundColor: '#F7F4EC',
              }}
            >
              <div className="min-w-0 space-y-2">
                <div>
                  <div className="text-scale-base font-semibold uppercase" style={{ color: '#1C1917', letterSpacing: '0.06em' }}>
                    Số hóa đơn
                  </div>
                  <div className="font-mono-num font-bold leading-tight text-[15px] @min-[520px]:text-[22px]" style={{ color: '#1C1917', letterSpacing: '0.02em' }}>
                    {invoiceNo}
                  </div>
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
                </div>
              </div>
              {visibility.invoiceStamp && (
              <div
                className="shrink-0 text-center px-4 py-2"
                style={{ border: `2px solid ${PAY_PALETTE.fg}`, borderRadius: '8px', color: '#1C1917', backgroundColor: PAY_PALETTE.bg }}
              >
                <div className="font-bold uppercase text-scale-base" style={{ letterSpacing: '0.04em' }}>
                  {PAY_PALETTE.text}
                </div>
                {payMethod ? <div className="text-scale-base font-semibold">{payMethod}</div> : null}
              </div>
              )}
            </div>

            <div className="space-y-2">
              <div
                className="flex items-center justify-between px-3.5 py-2 rounded-md"
                style={bandStyle(airline)}
              >
                <SectionTitle color={airline.primary}>Khách hàng</SectionTitle>
                <BandPill>{passengers.length} hành khách</BandPill>
              </div>
              <div className="px-1 space-y-1 text-scale-base">
                {passengers.map((p, idx) => (
                  <div key={p.id} className="flex items-baseline justify-between gap-3">
                    <span className="font-bold">
                      {idx + 1}. {p.gender === 'Nam' ? 'MR' : 'MS'} {p.name.toUpperCase()}
                    </span>
                    {idx === 0 && p.phone ? (
                      <span className="font-tabular text-scale-base" style={{ color: '#1C1917' }}>
                        {passengerPrivacy.maskSensitive ? maskPhoneNumber(p.phone) : p.phone}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div
                className="flex items-center justify-between px-3.5 py-2 rounded-md"
                style={bandStyle(airline)}
              >
                <SectionTitle color={airline.primary}>Hành trình</SectionTitle>
                <BandPill>{flight.flightNo.toUpperCase()}</BandPill>
              </div>
              <div className="px-1 text-scale-base space-y-0.5">
                <div className="font-bold">
                  {flight.originCity} ({flight.originCode.toUpperCase()}) → {flight.destCity} ({flight.destCode.toUpperCase()})
                </div>
                <div style={{ color: '#1C1917' }}>
                  {flight.date} · {flight.depTime} – {flight.arrTime} · {flight.cabin}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* One real-style boarding card (body + stub) per passenger */}
        {isBoarding && (
          <div className="space-y-5">
            {passengers.map((p) => (
              <BoardingPassCard
                key={p.id}
                airline={airline}
                flight={flight}
                passenger={p}
                boardingPass={boardingPass}
              />
            ))}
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
                const hasReturnLeg = Boolean(p.seatReturn?.trim() || p.baggageReturn?.trim());

                return (
                  <div
                    key={p.id}
                    className="p-3 text-scale-base space-y-2"
                    style={{
                      backgroundColor: '#F7F4EC',
                      border: '1px solid #E4DFD4',
                      borderRadius: '8px',
                      color: '#1C1917',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-scale-base" style={{ color: '#1C1917' }}>
                        {idx + 1}. {titlePrefix} {p.name.toUpperCase()}
                      </div>
                      <div className="font-normal text-scale-base" style={{ color: '#1C1917' }}>
                        <span className="font-semibold">Giới tính:</span>{' '}
                        <span className="font-normal" style={{ color: '#1C1917' }}>
                          {p.gender}
                        </span>
                      </div>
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
                    {visibility.paxExtras && (mode === 'pnr' || mode === 'eticket') && (
                      <div
                        className={`grid ${hasReturnLeg ? 'grid-cols-2' : 'grid-cols-1'} gap-3 pt-2.5`}
                        style={{ borderTop: '1px solid #E4DFD4' }}
                      >
                        {(
                          [
                            ['Chiều đi', p.seatOutbound, p.baggageOutbound],
                            ...(hasReturnLeg ? [['Chiều về', p.seatReturn, p.baggageReturn]] : []),
                          ] as unknown as Array<readonly [string, string | undefined, string | undefined]>
                        ).map(([leg, seat, bag]) => (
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
                              style={{ color: '#1C1917', letterSpacing: '0.06em' }}
                            >
                              {leg}
                            </div>
                            <div className="flex items-baseline justify-between gap-2 text-scale-base">
                              <span className="font-semibold" style={{ color: '#1C1917' }}>Ghế</span>
                              <span className="font-mono-num font-normal" style={{ color: '#1C1917' }}>
                                {seat?.trim() || '—'}
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-2 text-scale-base mt-0.5">
                              <span className="font-semibold" style={{ color: '#1C1917' }}>Hành lý</span>
                              <span className="font-tabular font-normal" style={{ color: '#1C1917' }}>
                                {bag?.trim() || '—'}
                              </span>
                            </div>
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
            <SectionTitle color={airline.primary}>Thông tin chuyến bay</SectionTitle>
            <BandPill>{flight.flightNo.toUpperCase()}</BandPill>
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
              className="px-3.5 py-3 lg:px-5 lg:py-3.5 flex items-center justify-center gap-3 lg:gap-5"
              style={{ backgroundColor: airline.secondary, color: '#FFFFFF' }}
            >
              <div className="min-w-0 flex-1 flex items-center justify-center gap-3 lg:gap-5">
                <span
                  className="min-w-0 flex-1 text-right leading-tight text-[17px] @min-[640px]:text-[22px]"
                  style={{ ...titleFontStyle(airline), color: '#FFFFFF', letterSpacing: '0.01em' }}
                >
                  {flight.originCity}
                </span>
                <span className="shrink-0 flex items-center gap-2" aria-hidden="true">
                  <span className="block @max-[520px]:hidden" style={{ width: '36px', height: 0, borderTop: '2px dashed rgba(255,255,255,0.55)' }} />
                  <span
                    className="flex items-center justify-center rounded-full"
                    style={{ width: '32px', height: '32px', backgroundColor: airline.accent }}
                  >
                    <Plane
                      className="w-[18px] h-[18px]"
                      style={{ color: airline.secondary, transform: 'rotate(45deg)' }}
                    />
                  </span>
                  <span className="block @max-[520px]:hidden" style={{ width: '36px', height: 0, borderTop: '2px dashed rgba(255,255,255,0.55)' }} />
                </span>
                <span
                  className="min-w-0 flex-1 text-left leading-tight text-[17px] @min-[640px]:text-[22px]"
                  style={{ ...titleFontStyle(airline), color: '#FFFFFF', letterSpacing: '0.01em' }}
                >
                  {flight.destCity}
                </span>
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
                  <div className="text-scale-base font-semibold truncate" style={{ color: '#1C1917' }}>
                    {flight.date}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0 shrink-0 flex flex-col items-start">
                      <span
                        className="text-2xl @min-[640px]:text-3xl font-tabular font-bold leading-none"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.depTime}
                      </span>
                      <span
                        className="text-scale-base font-tabular font-bold leading-none mt-2"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.originCode.toUpperCase()}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 flex flex-col items-center text-center px-1">
                      <span
                        className="text-scale-base font-normal leading-tight break-words"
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
                        className="text-2xl @min-[640px]:text-3xl font-tabular font-bold leading-none"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.arrTime}
                      </span>
                      <span
                        className="text-scale-base font-tabular font-bold leading-none mt-2"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.destCode.toUpperCase()}
                      </span>
                    </div>
                  </div>
                </div>

                <div
                  className="grid grid-cols-2 gap-3 pt-0.5 text-scale-base min-w-0"
                  style={{ color: '#1C1917' }}
                >
                  <div className="min-w-0 leading-snug break-words">{flight.originAirport}</div>
                  <div className="min-w-0 text-right leading-snug break-words">{flight.destAirport}</div>
                </div>

                <div
                  className="pt-2 text-scale-base leading-snug min-w-0 break-words"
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
                className="w-[38%] min-w-0 flex flex-col justify-between space-y-2.5 lg:space-y-3 text-scale-base overflow-hidden"
                style={{ color: '#1C1917' }}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="break-words">
                    <span style={{ color: '#1C1917' }}>Tàu bay: </span>
                    <span className="font-normal">{flight.aircraft}</span>
                  </div>
                  <div className="break-words">
                    <span style={{ color: '#1C1917' }}>Hạng ghế: </span>
                    <span className="font-normal">{flight.cabin}</span>
                  </div>
                </div>

{visibility.baggage && (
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
                      <div className="text-scale-base leading-tight" style={{ color: '#1C1917' }}>
                        Hành lý ký gửi:
                      </div>
                      <div
                        className="font-tabular font-normal leading-snug break-words"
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
                      <div className="text-scale-base leading-tight" style={{ color: '#1C1917' }}>
                        Hành lý xách tay:
                      </div>
                      <div
                        className="font-tabular font-normal leading-snug break-words"
                        style={{ color: '#1C1917' }}
                      >
                        {flight.baggageCarry}
                      </div>
                    </div>
                  </div>
                </div>
                )}
              </div>
            </div>

            {/* Registered Add-On Services strip when pricing block is hidden */}
            {!isConfirm && !pricing.showPrice && selectedAddOns.length > 0 && (
              <div
                className="px-3.5 py-2 flex flex-wrap items-center gap-1.5 text-scale-base"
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
        {(pricing.showPrice || isInvoice) && !isConfirm && !isBoarding && (
          <div className="pt-1" style={{ backgroundColor: '#FFFFFF', color: '#1C1917' }}>
            <div
              className="px-3.5 py-2 mb-2 rounded-md flex items-center justify-between gap-2"
              style={bandStyle(airline)}
            >
              <SectionTitle color={airline.primary}>Chi tiết giá vé & ưu đãi</SectionTitle>
            </div>

            <div className="space-y-2 text-scale-base">
              <div className="flex items-baseline justify-between gap-3">
                <span style={{ color: '#1C1917' }}>Giá vé gốc hãng (đã gồm thuế, phí):</span>
                <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                  {formatCurrency(basePrice)} VND
                </span>
              </div>

              {serviceFee > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span style={{ color: '#1C1917' }}>Phí dịch vụ xuất vé:</span>
                  <span className="font-tabular font-normal shrink-0" style={{ color: '#1C1917' }}>
                    + {formatCurrency(serviceFee)} VND
                  </span>
                </div>
              )}

              {selectedAddOns.length > 0 && (
                <div className="pt-1.5 mt-1 space-y-1" style={{ borderTop: '1px solid #E4DFD4' }}>
                  <div className="flex items-baseline justify-between gap-3 font-normal">
                    <span style={{ color: '#1C1917' }}>
                      Dịch vụ gia tăng ({selectedAddOns.length}):
                    </span>
                    <span className="font-tabular shrink-0" style={{ color: '#1C1917' }}>
                      + {formatCurrency(addOnsTotal)} VND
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
                        <span className="truncate">
                          • {item.name}
                          {item.quantity > 1 ? ` (×${item.quantity})` : ''}
                        </span>
                        <span className="font-tabular shrink-0" style={{ color: '#1C1917' }}>
                          + {formatCurrency(lineTotal)} VND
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
                    className="font-tabular font-normal shrink-0"
                    style={{ color: '#1C1917' }}
                  >
                    - {formatCurrency(discountAmount)} VND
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
                <div className="text-scale-base" style={{ color: '#1C1917' }}>
                  {selectedAddOns.length > 0
                    ? 'Giá trọn gói đã gồm dịch vụ & mã ưu đãi'
                    : 'Giá trọn gói đã áp dụng mã ưu đãi'}
                </div>
              </div>
              <div className="text-right shrink-0">
                {discountAmount > 0 && (
                  <div
                    className="text-scale-base font-tabular line-through leading-tight"
                    style={{ color: '#1C1917', opacity: 0.7 }}
                  >
                    {formatCurrency(subtotal)} VND
                  </div>
                )}
                <div
                  className="text-[22px] font-tabular font-bold leading-tight mt-0.5"
                  style={{ color: '#1C1917' }}
                >
                  {formatCurrency(finalPrice)} VND
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Invoice payment summary and signatures */}
        {isInvoice && (
          <div className="space-y-4">
            <div
              className="px-5 py-4 space-y-2"
              style={{ border: '1px solid #E4DFD4', borderRadius: '8px', backgroundColor: '#F7F4EC' }}
            >
              <div className="flex items-baseline justify-between text-scale-base">
                <span className="font-semibold" style={{ color: '#1C1917' }}>Tổng giá trị hóa đơn</span>
                <span className="font-tabular font-normal">{formatCurrency(finalPrice)} VND</span>
              </div>
              <div className="flex items-baseline justify-between text-scale-base">
                <span className="font-semibold" style={{ color: '#1C1917' }}>Đã thanh toán{payMethod ? ` (${payMethod})` : ''}</span>
                <span className="font-tabular font-normal">
                  {formatCurrency(paidNum)} VND
                </span>
              </div>
              <div
                className="flex items-baseline justify-between pt-2"
                style={{ borderTop: '1px dashed #C9C3B6' }}
              >
                <span className="font-bold uppercase text-scale-base" style={{ letterSpacing: '0.06em' }}>
                  Còn phải thanh toán
                </span>
                <span
                  className="font-tabular font-bold"
                  style={{ fontSize: '22px', color: '#1C1917' }}
                >
                  {formatCurrency(remainingNum)} VND
                </span>
              </div>
            </div>

            {visibility.onlinePayment && (
            <PaymentInfoBlock
              airline={airline}
              agency={agency}
              orderRef={invoiceNo}
              amountDue={remainingNum}
              gatewayUrl={payment?.gatewayUrl}
              gatewayAmount={payment?.gatewayAmount}
              gatewayTxnRef={payment?.gatewayTxnRef}
              gatewayExpires={payment?.gatewayExpires}
              method={payMethod}
              orderInfo={
                payment?.transferNote?.trim() || `Thanh toan ve may bay ${flight.pnr.trim().toUpperCase()}`.trim()
              }
            />
            )}
          </div>
        )}

        {/* Quote validity and terms */}
        {isQuote && (
          <div
            className="px-4 py-3 space-y-1.5"
            style={{ border: '1px solid #E4DFD4', borderLeft: `4px solid ${airline.accent}`, borderRadius: '8px', backgroundColor: '#F7F4EC' }}
          >
            <div className="text-scale-base">
              <span className="font-semibold uppercase text-scale-base" style={{ color: '#1C1917', letterSpacing: '0.06em' }}>
                Báo giá có hiệu lực đến{' '}
              </span>
              <b className="font-tabular" style={{ color: '#1C1917' }}>{quoteValidUntil}</b>
            </div>
            <ul className="text-scale-base leading-snug space-y-0.5 list-disc pl-4" style={{ color: '#1C1917' }}>
              <li>Giá và tình trạng chỗ có thể thay đổi cho đến khi xuất vé.</li>
              <li>Điều kiện hoàn, đổi vé theo quy định của hãng và từng hạng vé.</li>
              <li>Vui lòng kiểm tra họ tên, hành trình và ngày giờ bay trước khi xác nhận xuất vé.</li>
            </ul>
          </div>
        )}

        {/* Check-in & Airport Procedure Notices (Flat Document Notice — Confirm / PNR / E-Ticket) */}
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
              <BandPill>{airline.name}</BandPill>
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
        className="px-5 py-2.5 lg:px-7 lg:py-3.5 flex items-center justify-between gap-3 lg:gap-5"
        style={{ backgroundColor: '#F7F4EC', borderTop: '1px solid #E4DFD4', color: '#1C1917' }}
      >
        <div className="min-w-0 flex items-center gap-3">
          {/* Official airline wordmark keeps the footer brand genuine in exports. */}
          <AirlineLogoCompact
            airline={airline.code}
            height={22}
            className="shrink-0 max-w-[112px] @max-[520px]:hidden"
          />
          <span className="hidden shrink-0 items-center justify-center @max-[520px]:flex">
            <AirlineLogoMini airline={airline.code} size={36} />
          </span>
          <div className="min-w-0 leading-tight">
            <div className="font-serif text-scale-base" style={{ fontFamily: '"Source Serif 4", Georgia, serif', fontWeight: 600 }}>
              {agency.name}
            </div>
            <div className="font-tabular text-scale-base" style={{ color: '#1C1917' }}>
              {airline.iata} · {airline.name}
            </div>
          </div>
        </div>
        <span className="font-tabular font-semibold text-scale-base shrink-0">Hotline: {agency.phone}</span>
      </div>
      {(agency.legalName || agency.address || agency.taxCode || agency.license || agency.email || agency.website) && (
        <div
          className="px-5 pb-3 lg:px-7 text-scale-base leading-relaxed"
          style={{ backgroundColor: '#F7F4EC', color: '#1C1917' }}
        >
          {[
            agency.legalName,
            agency.address,
            agency.taxCode ? `MST: ${agency.taxCode}` : '',
            agency.license ? `GP/ĐKKD: ${agency.license}` : '',
            agency.email ? `Email: ${agency.email}` : '',
            agency.website ? `Website: ${agency.website}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}
    </div>
  );
};
