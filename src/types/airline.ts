export type AirlineCode = 'VNA' | 'VJ' | 'QH' | 'VU' | 'BL';

export type AppMode = 'quote' | 'confirm' | 'pnr' | 'eticket' | 'boarding' | 'invoice';

export interface BoardingPassInfo {
  seatNumber: string;
  boardingGate: string;
  boardingTime: string;
  boardingGroup?: string;
  checkInCounter?: string;
}

export type RouteType = 'domestic' | 'international';

export type DiscountType = 'amount' | 'percent';

export interface FareClassPreset {
  label: string;
  cabin: string;
  checked: string;
  carry: string;
}

export interface AirlineTheme {
  titleFont: 'serif' | 'sans';
  band: 'solid' | 'outline' | 'tint';
  radius: number; // px, for section bands and route banner
  topStripe: number; // px height of the main top stripe
  accentStripe: number; // px height of the accent stripe under it (0 = none)
  accentRule: boolean; // accent underline on solid bands
}

export interface AirlineConfig {
  code: AirlineCode;
  iata: string;
  ticketPrefix: string;
  name: string;
  hotline: string;
  fleet: string[];
  defaultFlight: string;
  defaultPromo: string;
  verifyUrl: string;
  airlineNote: string;
  fareClasses: FareClassPreset[];
  primary: string;
  secondary: string;
  accent: string;
  accentLight: string;
  soft: string;
  border: string;
  headerGradient: string;
  primaryRgb: string; // e.g. "0, 95, 134"
  secondaryRgb: string;
  accentRgb: string;
  // Default baggage applied when source text does not specify an allowance
  defaultBaggageChecked: string; // e.g. "1 KIỆN / 23KG"
  defaultBaggageCarry: string;   // e.g. "1 KIỆN / 10KG"
  theme: AirlineTheme;
}

export interface Passenger {
  id: string;
  name: string;
  gender: 'Nam' | 'Nữ';
  idNumber: string;
  passportNumber: string;
  passportExpiry: string;
  dob: string;
  phone: string;
  ticketNumber: string;
  /** Age class used only while the date of birth is unknown. */
  type?: BulkPassengerType;
  // Per-passenger seat and baggage for the outbound / return legs (PNR ticket)
  seatOutbound?: string;
  seatReturn?: string;
  baggageOutbound?: string;
  baggageReturn?: string;
}

export interface FlightSegment {
  originCity: string;
  destCity: string;
  originCode: string;
  destCode: string;
  depTime: string;
  arrTime: string;
  date: string;
  duration: string;
  flightNo: string;
  originAirport: string;
  destAirport: string;
  aircraft: string;
  cabin: string;
  baggageChecked: string;
  baggageCarry: string;
  // Nhà ga (terminal) gắn đúng sân bay của từng điểm đi / đến; chỉ có khi nguồn ghi rõ.
  originDepartureTerminal?: string;
  originArrivalTerminal?: string;
  destDepartureTerminal?: string;
  destArrivalTerminal?: string;
}

export interface FlightInfo {
  pnr: string;
  status: string;
  timeLimit: string;
  /** Danh sách các chặng bay (1 chiều = 1 phần tử, khứ hồi = 2 phần tử, v.v.) */
  segments: FlightSegment[];
  /** Trên phiếu hiển thị chặng chính (đầu tiên) để tương thích ngược */
  originCity: string;
  destCity: string;
  originCode: string;
  destCode: string;
  depTime: string;
  arrTime: string;
  date: string;
  duration: string;
  flightNo: string;
  originAirport: string;
  destAirport: string;
  aircraft: string;
  cabin: string;
  baggageChecked: string;
  baggageCarry: string;
  // Nhà ga (terminal) gắn đúng sân bay của điểm đi / đến trên chặng chính.
  originDepartureTerminal?: string;
  originArrivalTerminal?: string;
  destDepartureTerminal?: string;
  destArrivalTerminal?: string;
  qrCustomData: string;
}

export type AddOnServiceCategory = 'meal' | 'seat' | 'insurance' | 'baggage' | 'lounge' | 'other';

export interface AddOnServiceItem {
  id: string;
  name: string;
  category: AddOnServiceCategory;
  unitPrice: string;
  quantity: number;
  selected: boolean;
  isCustom?: boolean;
}

export type PaymentStatus = 'auto' | 'unpaid' | 'partial' | 'paid';

export interface PaymentInfo {
  status: PaymentStatus; // 'auto' follows the ticket type (PNR = unpaid, e-ticket = paid)
  method: string;
  paidAmount: string;
  transferNote?: string; // custom bank-transfer note shown on the invoice; empty = auto
  paymentDueDate?: string; // due date shown on unpaid/partial invoices
  // Optional B2B / VAT buyer details for invoice
  buyerName?: string;
  buyerTaxCode?: string;
  buyerAddress?: string;
  buyerEmail?: string;
  // VNPay payment link created for the amount currently due
  gatewayUrl?: string;
  gatewayAmount?: number;
  gatewayTxnRef?: string;
  gatewayExpires?: string; // yyyyMMddHHmmss (GMT+7)
  // Result of the signed VNPay redirect, filled in after /api/vnpay/verify-return
  gatewayResponseCode?: string;
  gatewayMessage?: string;
  gatewayTransactionNo?: string;
}

export interface PricingInfo {
  showPrice: boolean;
  basePrice: string;
  serviceFee: string;
  promoCode: string;
  discountType: DiscountType;
  discountVal: string;
  quoteRecipient?: string;
  addOns: AddOnServiceItem[];
  // Cơ cấu khách cho báo giá (mỗi vé có đơn giá người lớn = basePrice)
  adultCount: number; // Người lớn
  childCount: number; // Trẻ em (70% giá người lớn)
  infantCount: number; // Em bé (miễn phí)
  /** Tổng giá vé trọn gói của cả đoàn đọc từ nguồn. Không phải đơn giá; chỉ dùng đối chiếu tổng tiền. */
  totalFare?: string;
}

export interface SavedBooking {
  pnr: string;
  airline: AirlineCode;
  route: string;
  flightNo: string;
  pax: string;
  timeLimit: string;
  /** Full itinerary; older saved records only have the first leg. */
  segments?: FlightSegment[];
}

export interface AgencyConfig {
  name: string;
  phone: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  // Legal / contact details printed in the ticket footer (all optional)
  legalName?: string;
  address?: string;
  taxCode?: string;
  license?: string;
  email?: string;
  website?: string;
  issuerName?: string;
  quoteValidityMinutes?: number;
  logo?: string; // data URL of the agency's own logo, shown in the ticket header
}

export interface AgencyProfile {
  id: string;
  config: AgencyConfig;
  updatedAt: number;
}

export interface SavedContact {
  id: string;
  name: string;
  gender: 'Nam' | 'Nữ';
  idNumber: string;
  passportNumber: string;
  passportExpiry: string;
  dob: string;
  phone: string;
  note?: string;
  updatedAt: number;
}

export interface SmartParsedPassenger {
  name?: string;
  gender?: 'Nam' | 'Nữ';
  idNumber?: string;
  passportNumber?: string;
  passportExpiry?: string;
  dob?: string;
  phone?: string;
  ticketNumber?: string;
  note?: string;
}

/** Trạng thái của một hành khách trong luồng nhập nhiều dòng */
export type BulkPassengerStatus = 'valid' | 'warning' | 'error';

/** Loại khách được tự động nhận diện từ ngày sinh hoặc ghi chú */
export type BulkPassengerType = 'adult' | 'child' | 'infant';

/** Một dòng đã được bóc tách trong chế độ nhập nhiều dòng */
export interface BulkPassengerItem {
  id: string;                     // id tạm thời (line index)
  lineNumber: number;             // vị trí dòng trong đoạn paste
  originalLine: string;           // nội dung gốc của dòng
  status: BulkPassengerStatus;    // valid / warning / error
  errorMessage?: string;          // lý do lỗi/cảnh báo (nếu có)
  passenger: SmartParsedPassenger; // thông tin đã bóc tách
  passengerType: BulkPassengerType; // Người lớn / Trẻ em / Em bé
}

/** Kết quả bóc tách nhiều dòng */
export interface BulkParseResult {
  items: BulkPassengerItem[];
  total: number;
  validCount: number;
  warningCount: number;
  errorCount: number;
}

export interface SmartParseNormalizedResult {
  source: 'gemini' | 'regex';
  documentKind: 'booking' | 'gds' | 'chat' | 'cccd' | 'passport' | 'unknown';
  airline?: AirlineCode;
  routeType?: RouteType;
  fareIdx?: number;
  flightUpdates: Partial<FlightInfo>;
  passengers: SmartParsedPassenger[];
  requestedPassengerCount: number;
  pricingUpdates: Partial<
    Pick<
      PricingInfo,
      | 'basePrice'
      | 'serviceFee'
      | 'promoCode'
      | 'discountType'
      | 'discountVal'
      | 'adultCount'
      | 'childCount'
      | 'infantCount'
      | 'totalFare'
    >
  >;
  filledFieldsCount: number;
  warning?: string;
}

export interface SmartQuickFillSummary {
  source: 'gemini' | 'regex';
  documentKind: 'booking' | 'gds' | 'chat' | 'cccd' | 'passport' | 'unknown';
  airlineName: string;
  pnr: string;
  routeLabel: string;
  passengerCount: number;
  totalFormatted: string;
  filledFieldsCount: number;
  noticeText: string;
  warning?: string;
}

// Extra show/hide switches for the ticket preview (price, ID and phone live in PricingInfo / PassengerPrivacyConfig)
export interface TicketVisibility {
  dob: boolean;
  qr: boolean;
  baggage: boolean;
  paxExtras: boolean; // per-passenger seat & baggage cards
  notices: boolean;
  bookingStatus: boolean; // "Trạng thái" badge in the booking panel (PNR / E-Ticket)
  paymentStatus: boolean; // "Thanh toán" badge in the booking panel (PNR / E-Ticket)
  holdDeadline: boolean; // "Hạn giữ chỗ" / issue date line in the booking panel (PNR / E-Ticket)
  invoiceStamp: boolean; // payment-status stamp (e.g. "CHƯA THANH TOÁN") on the invoice
  ticketNumber: boolean; // 13-digit e-ticket number on e-ticket, boarding pass & invoice
  quoteRecipient: boolean; // customer name & passenger count summary on quote
  fareConditions: boolean; // fare conditions & validity block
  terminalInfo: boolean; // airports, terminal & aircraft metadata
  amountInWords: boolean; // Vietnamese words below total amount
  buyerInfo: boolean; // buyer / VAT details block on invoice
  signatures: boolean; // confirmation / signature block on confirm
  bankTransfer: boolean; // bank account & VietQR on the invoice
  onlinePayment: boolean; // VNPAY gateway QR on the invoice
  boardingDisclaimer: boolean; // clear reference disclaimer on boarding pass
  agencyBranding: boolean; // agency name, logo & hotline on ticket header/footer
  legalFooter: boolean; // legal / contact line in ticket footer
}

export const DEFAULT_TICKET_VISIBILITY: TicketVisibility = {
  dob: true,
  qr: true,
  baggage: true,
  paxExtras: true,
  notices: true,
  bookingStatus: true,
  paymentStatus: true,
  holdDeadline: true,
  invoiceStamp: true,
  ticketNumber: true,
  quoteRecipient: true,
  fareConditions: true,
  terminalInfo: true,
  amountInWords: true,
  buyerInfo: true,
  signatures: true,
  bankTransfer: true,
  onlinePayment: true,
  boardingDisclaimer: true,
  agencyBranding: true,
  legalFooter: true,
};

export interface PassengerPrivacyConfig {
  showIdNumber: boolean;
  showPhone: boolean;
  maskSensitive: boolean;
}

