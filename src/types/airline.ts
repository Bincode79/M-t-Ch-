export type AirlineCode = 'VNA' | 'VJ' | 'QH' | 'VU' | 'BL';

export type AppMode = 'quote' | 'confirm' | 'pnr' | 'eticket' | 'boarding' | 'invoice';

export interface BoardingPassInfo {
  seatNumber: string;
  boardingGate: string;
  boardingTime: string;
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
  // Per-airline ticket styling so each brand looks like its own document, not one template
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
  // Per-passenger seat and baggage for the outbound / return legs (PNR ticket)
  seatOutbound?: string;
  seatReturn?: string;
  baggageOutbound?: string;
  baggageReturn?: string;
}

export interface FlightInfo {
  pnr: string;
  status: string;
  timeLimit: string;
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
  transferNote?: string; // custom bank-transfer note shown on the invoice; empty = auto ("Thanh toan ve may bay <PNR>")
  // VNPay payment link created for the amount currently due
  gatewayUrl?: string;
  gatewayAmount?: number;
  gatewayTxnRef?: string;
  gatewayExpires?: string; // yyyyMMddHHmmss (GMT+7)
}

export interface PricingInfo {
  showPrice: boolean;
  basePrice: string;
  serviceFee: string;
  promoCode: string;
  discountType: DiscountType;
  discountVal: string;
  addOns: AddOnServiceItem[];
}

export interface SavedBooking {
  pnr: string;
  airline: AirlineCode;
  route: string;
  flightNo: string;
  pax: string;
  timeLimit: string;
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
  quoteValidityHours?: number;
  logo?: string; // data URL of the agency's own logo, shown in the ticket header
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
  pricingUpdates: Partial<Pick<PricingInfo, 'basePrice' | 'serviceFee' | 'promoCode' | 'discountType' | 'discountVal'>>;
  filledFieldsCount: number;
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
}

// Extra show/hide switches for the ticket preview (price, ID and phone live in PricingInfo / PassengerPrivacyConfig)
export interface TicketVisibility {
  dob: boolean;
  qr: boolean;
  baggage: boolean;
  paxExtras: boolean; // per-passenger seat & baggage cards
  notices: boolean;
  onlinePayment: boolean;
  bookingStatus: boolean; // "Trạng thái" badge in the booking panel
  paymentStatus: boolean; // "Thanh toán" badge in the booking panel
  holdDeadline: boolean; // "Hạn giữ chỗ" / departure line in the booking panel
  invoiceStamp: boolean; // payment-status stamp (e.g. "CHƯA THANH TOÁN") on the invoice
}

export const DEFAULT_TICKET_VISIBILITY: TicketVisibility = {
  dob: true,
  qr: true,
  baggage: true,
  paxExtras: true,
  notices: true,
  onlinePayment: true,
  bookingStatus: true,
  paymentStatus: true,
  holdDeadline: true,
  invoiceStamp: true,
};

export interface PassengerPrivacyConfig {
  showIdNumber: boolean;
  showPhone: boolean;
  maskSensitive: boolean;
}

