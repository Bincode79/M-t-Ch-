import {
  AddOnServiceItem,
  AirlineCode,
  AirlineConfig,
  FlightInfo,
  Passenger,
  PricingInfo,
} from '../types/airline';

export const AIRLINE_ORDER: AirlineCode[] = ['VNA', 'VJ', 'QH', 'VU', 'BL'];

export const AIRLINES: Record<AirlineCode, AirlineConfig> = {
  VNA: {
    code: 'VNA',
    iata: 'VN',
    ticketPrefix: '738',
    name: 'Vietnam Airlines',
    hotline: '1900 1100',
    fleet: ['Airbus A321', 'Airbus A350-900', 'Boeing 787-9', 'Boeing 787-10'],
    defaultFlight: 'VN930',
    defaultPromo: 'VNA250',
    verifyUrl: 'https://www.vietnamairlines.com/vn/vi/travel-information/manage-booking',
    airlineNote:
      '• Vietnam Airlines: Quầy thủ tục đóng trước 40 phút (nội địa) / 50–60 phút (quốc tế). Hỗ trợ check-in online trước 24 giờ qua vietnamairlines.com.',
    fareClasses: [
      { label: 'Super Lite', cabin: 'Economy Super Lite (P)', checked: '0 KIỆN (MUA THÊM)', carry: '1 KIỆN / 10KG' },
      { label: 'Economy Lite', cabin: 'Economy Lite (NOXAS)', checked: '1 KIỆN / 23KG', carry: '1 KIỆN / 10KG' },
      { label: 'Economy Flex', cabin: 'Economy Flex (M/Y)', checked: '1 KIỆN / 23KG', carry: '1 KIỆN / 12KG' },
      { label: 'Business', cabin: 'Thương gia (Business)', checked: '1 KIỆN / 32KG', carry: '2 KIỆN / 18KG' },
    ],
    primary: '#006885',
    secondary: '#004459',
    accent: '#DCA226',
    accentLight: '#F4CE59',
    soft: '#EEF7FA',
    border: '#9ED3E3',
    headerGradient: 'linear-gradient(135deg, #006885 0%, #004459 100%)',
  },
  VJ: {
    code: 'VJ',
    iata: 'VJ',
    ticketPrefix: '978',
    name: 'Vietjet Air',
    hotline: '1900 1886',
    fleet: ['Airbus A320', 'Airbus A321neo', 'Airbus A330-300'],
    defaultFlight: 'VJ132',
    defaultPromo: 'VJ150',
    verifyUrl: 'https://www.vietjetair.com/vi/my/search-booking',
    airlineNote:
      '• Vietjet Air: Quầy thủ tục đóng trước 40 phút (nội địa) / 50 phút (quốc tế). Hạng Eco chưa gồm ký gửi; vui lòng cân đúng 7KG xách tay.',
    fareClasses: [
      { label: 'Eco', cabin: 'Eco (Phổ thông)', checked: '0KG (MUA THÊM)', carry: '7KG XÁCH TAY' },
      { label: 'Deluxe', cabin: 'Deluxe', checked: '20KG KÝ GỬI', carry: '7KG XÁCH TAY' },
      { label: 'SkyBoss', cabin: 'SkyBoss', checked: '30KG KÝ GỬI', carry: '10KG XÁCH TAY' },
      { label: 'Business', cabin: 'Business', checked: '40KG KÝ GỬI', carry: '18KG XÁCH TAY' },
    ],
    primary: '#E11B22',
    secondary: '#AC0D14',
    accent: '#FFF200',
    accentLight: '#FFF566',
    soft: '#FFF1F2',
    border: '#FCA5A5',
    headerGradient: 'linear-gradient(135deg, #E61C24 0%, #B30E15 100%)',
  },
  QH: {
    code: 'QH',
    iata: 'QH',
    ticketPrefix: '926',
    name: 'Bamboo Airways',
    hotline: '1900 1166',
    fleet: ['Airbus A320', 'Airbus A321', 'Embraer E190'],
    defaultFlight: 'QH102',
    defaultPromo: 'QH200',
    verifyUrl: 'https://www.bambooairways.com/vn/vi/booking/manage-booking',
    airlineNote:
      '• Bamboo Airways: Quầy thủ tục đóng trước 40 phút (nội địa) / 50 phút (quốc tế). Kiểm tra điều kiện đổi vé và hành lý theo từng gói Saver/Smart/Flex.',
    fareClasses: [
      { label: 'Saver Max', cabin: 'Economy Saver Max', checked: '0KG (MUA THÊM)', carry: '7KG XÁCH TAY' },
      { label: 'Saver / Smart', cabin: 'Economy Smart', checked: '20KG KÝ GỬI', carry: '7KG XÁCH TAY' },
      { label: 'Economy Flex', cabin: 'Economy Flex', checked: '25KG KÝ GỬI', carry: '7KG XÁCH TAY' },
      { label: 'Business', cabin: 'Business Smart', checked: '30KG KÝ GỬI', carry: '14KG XÁCH TAY' },
    ],
    primary: '#003D79',
    secondary: '#00264D',
    accent: '#65B32E',
    accentLight: '#8EE052',
    soft: '#EDF7EB',
    border: '#A7DBA0',
    headerGradient: 'linear-gradient(135deg, #00468C 0%, #002852 100%)',
  },
  VU: {
    code: 'VU',
    iata: 'VU',
    ticketPrefix: '954',
    name: 'Vietravel Airlines',
    hotline: '1900 6686',
    fleet: ['Airbus A321', 'Airbus A320'],
    defaultFlight: 'VU308',
    defaultPromo: 'VU200',
    verifyUrl: 'https://www.vietravelairlines.com/vn/vi/manage-booking',
    airlineNote:
      '• Vietravel Airlines: Quầy làm thủ tục đóng trước 40 phút (nội địa) / 50 phút (quốc tế). Hỗ trợ check-in online qua vietravelairlines.com.',
    fareClasses: [
      { label: 'Phổ thông Eco', cabin: 'Phổ thông (Eco)', checked: '0KG (MUA THÊM)', carry: '7KG XÁCH TAY' },
      { label: 'Tiêu chuẩn', cabin: 'Phổ thông Tiêu chuẩn', checked: '20KG KÝ GỬI', carry: '7KG XÁCH TAY' },
      { label: 'Linh hoạt', cabin: 'Phổ thông Linh hoạt', checked: '25KG KÝ GỬI', carry: '12KG XÁCH TAY' },
    ],
    primary: '#0D1F3C',
    secondary: '#061124',
    accent: '#E0A326',
    accentLight: '#F7CE68',
    soft: '#FAF6EB',
    border: '#E5CFA0',
    headerGradient: 'linear-gradient(135deg, #122B52 0%, #071326 100%)',
  },
  BL: {
    code: 'BL',
    iata: 'BL',
    ticketPrefix: '550',
    name: 'Pacific Airlines',
    hotline: '1900 1550',
    fleet: ['Airbus A320', 'Airbus A321'],
    defaultFlight: 'BL6420',
    defaultPromo: 'BL150',
    verifyUrl: 'https://www.pacificairlines.com/vn/vi/manage-booking',
    airlineNote:
      '• Pacific Airlines: Quầy thủ tục đóng trước 40 phút (nội địa). Hành khách mang theo giấy tờ gốc và kiểm tra kỹ hạng hành lý ký gửi đã mua.',
    fareClasses: [
      { label: 'Tiết kiệm', cabin: 'Phổ thông Tiết kiệm', checked: '0KG (MUA THÊM)', carry: '7KG XÁCH TAY' },
      { label: 'Tiêu chuẩn', cabin: 'Phổ thông Tiêu chuẩn', checked: '20KG KÝ GỬI', carry: '7KG XÁCH TAY' },
      { label: 'Linh hoạt', cabin: 'Phổ thông Linh hoạt', checked: '23KG KÝ GỬI', carry: '10KG XÁCH TAY' },
    ],
    primary: '#002F6C',
    secondary: '#001B40',
    accent: '#F36F21',
    accentLight: '#FF9A52',
    soft: '#FFF4EE',
    border: '#FBC7A8',
    headerGradient: 'linear-gradient(135deg, #00387E 0%, #001D45 100%)',
  },
};

export const SAMPLE_GDS_TEXT: Record<AirlineCode, string> = {
  VNA: 'Vietnam Airlines VN245 | Economy Lite | PNR: K8M9P2 | HAN - SGN | 08:30 - 10:40 | 25/12/2026 | Giá vé: 2.890.000 VND',
  VJ: 'Vietjet Air VJ132 | Deluxe | PNR: VJ94KL | SGN - HAN | 14:15 - 16:25 | 28/12/2026 | Giá vé: 1.950.000 VND',
  QH: 'Bamboo Airways QH102 | Saver / Smart | PNR: QH72MN | SGN - DAD | 09:45 - 11:05 | 30/12/2026 | Giá vé: 1.680.000 VND',
  VU: 'Vietravel Airlines VU308 | Tiêu chuẩn | PNR: VU55TR | HAN - BKK | 11:20 - 13:15 | 05/01/2027 | Giá vé: 3.450.000 VND',
  BL: 'Pacific Airlines BL6420 | Tiêu chuẩn | PNR: BL81PQ | SGN - CXR | 07:10 - 08:20 | 12/01/2027 | Giá vé: 1.420.000 VND',
};

export const AIRPORT_DICTIONARY: Record<string, [string, string]> = {
  HAN: ['Hà Nội', 'Sân bay Nội Bài'],
  SGN: ['TP. Hồ Chí Minh', 'Sân bay Tân Sơn Nhất'],
  DAD: ['Đà Nẵng', 'Sân bay Quốc tế Đà Nẵng'],
  CXR: ['Nha Trang', 'Sân bay Cam Ranh'],
  PQC: ['Phú Quốc', 'Sân bay Quốc tế Phú Quốc'],
  HPH: ['Hải Phòng', 'Sân bay Cát Bi'],
  VII: ['Vinh', 'Sân bay Quốc tế Vinh'],
  HUI: ['Huế', 'Sân bay Phú Bài'],
  DLI: ['Đà Lạt', 'Sân bay Liên Khương'],
  VCA: ['Cần Thơ', 'Sân bay Quốc tế Cần Thơ'],
  UIH: ['Quy Nhơn', 'Sân bay Phù Cát'],
  THD: ['Thanh Hóa', 'Sân bay Thọ Xuân'],
  VDH: ['Đồng Hới', 'Sân bay Đồng Hới'],
  VCL: ['Chu Lai', 'Sân bay Chu Lai'],
  PXU: ['Pleiku', 'Sân bay Pleiku'],
  BMV: ['Buôn Ma Thuột', 'Sân bay Buôn Ma Thuột'],
  TBB: ['Tuy Hòa', 'Sân bay Tuy Hòa'],
  VCS: ['Côn Đảo', 'Sân bay Côn Đảo'],
  DIN: ['Điện Biên', 'Sân bay Điện Biên Phủ'],
  LPQ: ['Luang Prabang', 'Sân bay Quốc tế Luang Prabang'],
  BKK: ['Bangkok', 'Sân bay Suvarnabhumi'],
  ICN: ['Seoul', 'Sân bay Quốc tế Incheon'],
  NRT: ['Tokyo', 'Sân bay Quốc tế Narita'],
  SIN: ['Singapore', 'Sân bay Changi'],
};

export const DOMESTIC_AIRPORT_CODES = new Set([
  'HAN', 'SGN', 'DAD', 'CXR', 'PQC', 'HPH', 'VII', 'HUI', 'DLI', 'VCA',
  'UIH', 'THD', 'VDH', 'VCL', 'PXU', 'BMV', 'TBB', 'VCS', 'DIN',
]);

export const INITIAL_FLIGHT_INFO: FlightInfo = {
  pnr: 'D3C6W6',
  status: 'Giữ chỗ',
  timeLimit: 'Trước 18:00 ngày 24/12/2026',
  originCity: 'Luang Prabang',
  destCity: 'Hà Nội',
  originCode: 'LPQ',
  destCode: 'HAN',
  depTime: '19:25',
  arrTime: '20:30',
  date: 'Thứ 6, 25 tháng 12 2026',
  duration: '01 giờ 05 phút',
  flightNo: 'VN930',
  originAirport: 'Sân bay Quốc tế Luang Prabang',
  destAirport: 'Sân bay Nội Bài • Nhà ga T2',
  aircraft: 'Airbus A321',
  cabin: 'Economy Lite (NOXAS)',
  baggageChecked: '1 KIỆN / 23KG',
  baggageCarry: '1 KIỆN / 10KG',
  qrCustomData: '',
};

export function buildAirlineVerifyUrl(airlineCode: AirlineCode, pnr: string): string {
  const baseUrl = AIRLINES[airlineCode].verifyUrl;
  const cleanPnr = pnr.trim().toUpperCase();
  return cleanPnr ? `${baseUrl}?pnr=${encodeURIComponent(cleanPnr)}` : baseUrl;
}

export const DEFAULT_ADD_ON_SERVICES: AddOnServiceItem[] = [
  {
    id: 'addon-meal',
    name: 'Suất ăn nóng & đồ uống',
    category: 'meal',
    unitPrice: '120.000',
    quantity: 1,
    selected: false,
  },
  {
    id: 'addon-seat',
    name: 'Chọn chỗ ngồi ưu tiên',
    category: 'seat',
    unitPrice: '150.000',
    quantity: 1,
    selected: false,
  },
  {
    id: 'addon-insurance',
    name: 'Bảo hiểm trễ/hủy chuyến',
    category: 'insurance',
    unitPrice: '85.000',
    quantity: 1,
    selected: false,
  },
  {
    id: 'addon-baggage',
    name: 'Mua thêm 20kg ký gửi',
    category: 'baggage',
    unitPrice: '260.000',
    quantity: 1,
    selected: false,
  },
  {
    id: 'addon-lounge',
    name: 'Phòng chờ Thương gia',
    category: 'lounge',
    unitPrice: '350.000',
    quantity: 1,
    selected: false,
  },
];

export const INITIAL_PRICING: PricingInfo = {
  showPrice: true,
  basePrice: '4.250.000',
  serviceFee: '0',
  promoCode: 'VNA250',
  discountType: 'amount',
  discountVal: '250.000',
  addOns: DEFAULT_ADD_ON_SERVICES,
};

export const INITIAL_PASSENGERS: Passenger[] = [
  {
    id: 'pax-1',
    name: 'DO THI HOE',
    gender: 'Nữ',
    idNumber: '001188012345',
    passportNumber: 'C8912345',
    passportExpiry: '15/08/2031',
    dob: '12/05/1988',
    phone: '0912 345 678',
    ticketNumber: '7382401928374',
  },
  {
    id: 'pax-2',
    name: 'TRAN THI THU LAN',
    gender: 'Nữ',
    idNumber: '001192056789',
    passportNumber: 'C9045678',
    passportExpiry: '20/10/2032',
    dob: '24/09/1992',
    phone: '0987 654 321',
    ticketNumber: '7382401928375',
  },
];

export const STATUS_OPTIONS = [
  'Giữ chỗ',
  'Đã xác nhận đặt chỗ (HK)',
  'Chờ thanh toán xuất vé',
  'Đã xuất vé điện tử',
];
