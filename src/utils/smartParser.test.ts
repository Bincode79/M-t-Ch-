import {
  parseSmartTextOffline,
  runSmartQuickFillParse,
  stripNameFillers,
  normalizeStatus,
  findRouteFromPlaceNames,
  toUnsignedUpperName,
} from './smartParser';
import { effectiveSegments, segmentLabel, reconcileFlight, updateSegmentAt, removeSegmentAt, addReturnSegment } from './segments';
import { AIRLINES } from '../data/airlines';
import type { FlightInfo } from '../types/airline';

// parseVietnameseMoneyToken không được export — kiểm tra thông qua pricingUpdates.basePrice của parseSmartTextOffline.

let passed = 0;
let failed = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${e}\n  actual:   ${a}`);
  }
}

// 1. Chuẩn hóa tên tiếng Việt (in hoa không dấu)
check('toUnsignedUpperName Đỗ Thị Hoè', toUnsignedUpperName('Đỗ Thị Hoè'), 'DO THI HOE');
check('toUnsignedUpperName Nguyễn Văn An', toUnsignedUpperName('Nguyễn Văn An'), 'NGUYEN VAN AN');

// 2. Quy đổi tiền qua pricingUpdates.basePrice (chỉ gán khi có từ khóa giá)
function basePriceOf(raw: string): string | undefined {
  return parseSmartTextOffline(raw, 'VNA').pricingUpdates.basePrice;
}

check('price 2.890.000 VND', basePriceOf('Giá vé: 2.890.000 VND'), '2.890.000');
check('price 4tr250', basePriceOf('Giá vé 4tr250'), '4.250.000');
check('price 4.25tr', basePriceOf('Giá vé 4.25tr'), '4.250.000');
check('price 250k with keyword', basePriceOf('Giá 250k'), '250.000');
check('price 1.500.000', basePriceOf('Giá: 1.500.000'), '1.500.000');

// 3. Chiết khấu phần trăm / số tiền
function discountOf(raw: string) {
  return parseSmartTextOffline(raw, 'VNA').pricingUpdates;
}

check('discount 10%', discountOf('Giảm 10%'), { discountType: 'percent', discountVal: '10' });
check('discount 250k amount', discountOf('Giảm 250k'), { discountType: 'amount', discountVal: '250.000' });

// 4. Phân tích chuyến bay nội địa
const vnDomestic = parseSmartTextOffline(
  'Vietnam Airlines VN245 | Economy Lite | PNR: K8M9P2 | HAN - SGN | 08:30 - 10:40 | 25/12/2026 | Giá vé: 2.890.000 VND',
  'VNA',
);
check('airline VNA', vnDomestic.airline, 'VNA');
check('flightNo', vnDomestic.flightUpdates.flightNo, 'VN245');
check('pnr', vnDomestic.flightUpdates.pnr, 'K8M9P2');
check('originCode', vnDomestic.flightUpdates.originCode, 'HAN');
check('destCode', vnDomestic.flightUpdates.destCode, 'SGN');
check('depTime', vnDomestic.flightUpdates.depTime, '08:30');
check('arrTime', vnDomestic.flightUpdates.arrTime, '10:40');
check('routeType domestic', vnDomestic.routeType, 'domestic');
check('basePrice', vnDomestic.pricingUpdates.basePrice, '2.890.000');
check('documentKind chat', vnDomestic.documentKind, 'chat');

// 5. Chuyến bay quốc tế (có hộ chiếu + chuyến bay) -> documentKind là 'chat' vì đã có flightNo
const vnIntl = parseSmartTextOffline(
  'Vietravel Airlines VU308 | Tiêu chuẩn | PNR: VU55TR | HAN - BKK | 11:20 - 13:15 | 05/01/2027 | Giá vé: 3.450.000 VND | Hộ chiếu: C8912345',
  'VU',
);
check('airline VU', vnIntl.airline, 'VU');
check('routeType international (passport)', vnIntl.routeType, 'international');
check('documentKind chat (has flightNo)', vnIntl.documentKind, 'chat');

// 5b. Chỉ có hộ chiếu (không chuyến bay) -> documentKind passport
const passportOnly = parseSmartTextOffline('Hộ chiếu: C8912345', 'VNA');
check('documentKind passport only', passportOnly.documentKind, 'passport');

// 6. Số lượng khách
check(
  'requestedPassengerCount 2 vé',
  parseSmartTextOffline('đặt 2 vé HAN SGN', 'VNA').requestedPassengerCount,
  2,
);

// 7. Fallback airline khi không nhận diện hãng
const fallback = parseSmartTextOffline('HAN - SGN 08:30 - 10:40 25/12/2026', 'VJ');
check('fallback airline VJ', fallback.airline, undefined);
check('aircraft undefined when airline not detected', fallback.flightUpdates.aircraft, undefined);


// 8. Quick-fill regressions found in the audit
const twoPax = parseSmartTextOffline(
  'Đặt 2 vé VJ132 ngày 30/12 SGN-HAN 06:00-08:10 khách NGUYEN VAN AN và TRAN THI BICH, sđt 0987654321, giá 1tr800',
  'VJ',
);
check('two passenger names split', twoPax.passengers.map((p) => p.name), ['NGUYEN VAN AN', 'TRAN THI BICH']);
check('first passenger keeps phone', twoPax.passengers[0].phone, '0987654321');

check(
  'year before "khách" is not a passenger count',
  parseSmartTextOffline('hết hạn 15/08/2031 khách LE MINH TUAN', 'VU').requestedPassengerCount,
  1,
);
check(
  'passport expiry parsed',
  parseSmartTextOffline('Hộ chiếu C8912345 hết hạn 15/08/2031', 'VU').passengers[0].passportExpiry,
  '15/08/2031',
);
check(
  'phone with +84 and spaces',
  parseSmartTextOffline('khách Tran Thi Mai +84 912 345 678 CCCD 079300012345', 'VJ').passengers[0].phone,
  '+84 912 345 678',
);
const hStyle = parseSmartTextOffline('VN240 HAN-SGN 7h30 - 9h45 ngày 25/12', 'VNA');
check('7h30 style times', [hStyle.flightUpdates.depTime, hStyle.flightUpdates.arrTime], ['07:30', '09:45']);
const compactTimes = parseSmartTextOffline('VN240 HAN-SGN 0830-1040 ngày 25/12', 'VNA');
check('compact 0830-1040 times', [compactTimes.flightUpdates.depTime, compactTimes.flightUpdates.arrTime], ['08:30', '10:40']);
check(
  'bare DD/MM flight date',
  parseSmartTextOffline('khách A B bay VJ150 15/02 HAN-SGN 20:00-22:10', 'VJ').flightUpdates.date?.startsWith('Ngày 15/02/'),
  true,
);
check(
  'DOB is not taken as flight date',
  parseSmartTextOffline('khách NGUYEN VAN A ns 12/05/1988 HAN-SGN 08:30-10:40', 'VNA').flightUpdates.date,
  undefined,
);

check(
  'filler words before the name are dropped',
  parseSmartTextOffline('Quý danh họ tên hành lý anh NGUYEN VAN TOAI SGN-HAN', 'VJ').passengers[0]?.name,
  'NGUYEN VAN TOAI',
);
check('stripNameFillers keeps real names', stripNameFillers('NGUYEN THI ANH'), 'NGUYEN THI ANH');
check('stripNameFillers drops leading MR', stripNameFillers('MR TRAN VAN BA'), 'TRAN VAN BA');
// Regression: HO (= Hồ) and LY (= Lý) are Vietnamese surnames, not only filler words
check('stripNameFillers keeps HO surname', stripNameFillers('HO THI HOE'), 'HO THI HOE');
check('stripNameFillers keeps LY surname', stripNameFillers('LY THI HONG'), 'LY THI HONG');
check('stripNameFillers drops the "họ tên" label', stripNameFillers('HO TEN NGUYEN VAN A'), 'NGUYEN VAN A');
check('stripNameFillers drops "quý danh"', stripNameFillers('QUY DANH TRAN THI B'), 'TRAN THI B');
check('stripNameFillers keeps a given name that looks like a title', stripNameFillers('ANH TUAN'), 'ANH TUAN');

// normalizeStatus: "chờ thanh toán xuất vé" is not issued yet
check('normalizeStatus exact option label', normalizeStatus('Chờ thanh toán xuất vé'), 'Chờ thanh toán xuất vé');
check('normalizeStatus paid stays pending issue', normalizeStatus('Đã thanh toán'), 'Chờ thanh toán xuất vé');
check('normalizeStatus issued', normalizeStatus('Đã xuất vé điện tử'), 'Đã xuất vé điện tử');
check('normalizeStatus unpaid keyword', normalizeStatus('chưa thanh toán'), 'Chờ thanh toán xuất vé');
check('normalizeStatus hold', normalizeStatus('đang giữ chỗ'), 'Giữ chỗ');
check('normalizeStatus unknown keeps text', normalizeStatus('Huỷ chuyến'), 'Huỷ chuyến');

// Status is now extracted by the offline parser (used to be dropped entirely)
check(
  'offline parses status after a label',
  parseSmartTextOffline('PNR ABC123 trạng thái: đã thanh toán', 'VNA').flightUpdates.status,
  'Chờ thanh toán xuất vé',
);
check(
  'offline parses a verbatim option label anywhere',
  parseSmartTextOffline('PNR ABC123 SGN-HAN Giữ chỗ', 'VNA').flightUpdates.status,
  'Giữ chỗ',
);

// Name extraction regressions: honorific + normal case (Zalo style), surname Hồ/Lý, PNR never a name.
check(
  'name after a Vietnamese honorific',
  parseSmartTextOffline('Chị Hồ Thị Hoè ơi, vé VJ622 SGN-DAD 18:30-19:50 giá 4tr250', 'VJ').passengers[0]
    ?.name,
  'HO THI HOE',
);
check(
  'honorific name without diacritics',
  parseSmartTextOffline('Chi Ho Thi Hoe oi, ve VJ622 SGN-DAD 18:30-19:50 gia 4tr250', 'VJ').passengers[0]
    ?.name,
  'HO THI HOE',
);
check(
  'name at the start of the message',
  parseSmartTextOffline('Hồ Văn Nam bay VJ150 15/02 HAN-SGN 20:00-22:10 giá 1tr200', 'VJ').passengers[0]
    ?.name,
  'HO VAN NAM',
);
check(
  'given name that looks like an honorific is kept',
  parseSmartTextOffline('Anh Tuấn ơi đặt vé VJ150 HAN-SGN 20:00-22:10', 'VJ').passengers[0]?.name,
  'ANH TUAN',
);
check(
  'uppercase surname LY survives',
  parseSmartTextOffline('Khách LÝ THỊ HỒNG, PNR ABC123, HAN-SGN 08:30-10:40', 'VNA').passengers[0]?.name,
  'LY THI HONG',
);
check(
  'PNR is not captured as a passenger name',
  parseSmartTextOffline('Khách PNR ABC123 SGN-HAN 08:30-10:40', 'VNA').passengers[0]?.name,
  undefined,
);
check(
  'a message without a name yields no name',
  parseSmartTextOffline('vé VJ622 ngày 26/01/2027 SGN-DAD 18:30-19:50 giá 4tr250', 'VJ').passengers[0]
    ?.name,
  undefined,
);

const webBooking = parseSmartTextOffline(
  'Mã đặt chỗ\tJN536J\nQuý Danh\tHọ Tên\tHành lý\nAnh\t\nNGUYEN VAN TOAI\n20Kg\nT.ba 26/01/2027\tVietjet Air\nVJ622\nTP Hồ Chí Minh (Tân Sơn Nhất)\nViet Nam\nGiờ đi: 18:30\nNhà ga: T1\tĐà Nẵng (Đà Nẵng)\nViet Nam\nGiờ đến: 19:50',
  'VJ',
);
check('route from Vietnamese place names', [webBooking.flightUpdates.originCode, webBooking.flightUpdates.destCode], ['SGN', 'DAD']);
check('place-name route is domestic', webBooking.routeType, 'domestic');
check('checked baggage from "Hành lý 20Kg"', webBooking.flightUpdates.baggageChecked, '20KG');
check('name from web booking table', webBooking.passengers[0]?.name, 'NGUYEN VAN TOAI');
check('place names Hà Nội to Đà Nẵng', findRouteFromPlaceNames('bay từ Hà Nội đi Đà Nẵng'), ['HAN', 'DAD']);

// 9. Quick-fill & image fallback fixes
const airlineAndProse = parseSmartTextOffline('VIETNAM AIRLINES VN245 SGN-HAN chị Đỗ Thị Hoè', 'VNA');
check('airline uppercase does not hijack prose name', airlineAndProse.passengers[0]?.name, 'DO THI HOE');
check('prose honorific infers female gender', airlineAndProse.passengers[0]?.gender, 'Nữ');

const holdLimitMsg = parseSmartTextOffline(
  'Giữ chỗ đến 18:00 ngày 24/12. VN245 HAN-SGN 08:30-10:40',
  'VNA',
);
check('hold time does not overwrite depTime', holdLimitMsg.flightUpdates.depTime, '08:30');
check('hold time does not overwrite arrTime', holdLimitMsg.flightUpdates.arrTime, '10:40');
check('hold deadline saved to timeLimit', holdLimitMsg.flightUpdates.timeLimit, '18:00 ngày 24/12');

const promoRoute = parseSmartTextOffline('Ưu đãi VIP-PRO bay VN245 SGN-HAN', 'VNA');
check('non-airport VIP-PRO skipped for SGN-HAN', [promoRoute.flightUpdates.originCode, promoRoute.flightUpdates.destCode], ['SGN', 'HAN']);

const tpeRoute = parseSmartTextOffline('VN570 HAN-TPE 08:30-12:30', 'VNA');
check('TPE airport resolves city and airport name', [tpeRoute.flightUpdates.destCity, tpeRoute.flightUpdates.destAirport], ['Đài Bắc', 'Sân bay Quốc tế Đào Viên']);

const gdsReal = parseSmartTextOffline(
  '1 VN 245Y 25DEC 5 HANSGN HK1 0830 1040 /K8M9P2\n1.1NGUYEN/VAN AN MR',
  'VNA',
);
check('GDS documentKind', gdsReal.documentKind, 'gds');
check('GDS flightNo', gdsReal.flightUpdates.flightNo, 'VN245');
check('GDS PNR', gdsReal.flightUpdates.pnr, 'K8M9P2');
check('GDS 6-char route', [gdsReal.flightUpdates.originCode, gdsReal.flightUpdates.destCode], ['HAN', 'SGN']);
check('GDS times', [gdsReal.flightUpdates.depTime, gdsReal.flightUpdates.arrTime], ['08:30', '10:40']);
check('GDS 25DEC date', gdsReal.flightUpdates.date?.startsWith('Ngày 25/12/'), true);
check('GDS passenger name', gdsReal.passengers[0]?.name, 'NGUYEN VAN AN');

check('price with space "4 triệu 250"', basePriceOf('giá 4 triệu 250 HAN-SGN'), '4.250.000');
check('price with grouped k "1.850k"', basePriceOf('vé 1.850k HAN-SGN'), '1.850.000');

const cccdQr = parseSmartTextOffline('001188012345||DO THI HOE|12051988|Nữ|Ha Noi|10102021', 'VNA');
check('CCCD QR documentKind', cccdQr.documentKind, 'cccd');
check('CCCD QR passenger', cccdQr.passengers[0], {
  name: 'DO THI HOE',
  gender: 'Nữ',
  idNumber: '001188012345',
  dob: '12/05/1988',
  phone: undefined,
  ticketNumber: undefined,
});

const multiPaxDocs = parseSmartTextOffline(
  'khách NGUYEN VAN AN CCCD 001190001111 sđt 0911111111 và TRAN THI BICH CCCD 001192002222 sđt 0922222222',
  'VJ',
);
check('multi-pax count', multiPaxDocs.passengers.length, 2);
check('multi-pax #2 keeps CCCD and phone', [multiPaxDocs.passengers[1]?.name, multiPaxDocs.passengers[1]?.idNumber, multiPaxDocs.passengers[1]?.phone], ['TRAN THI BICH', '001192002222', '0922222222']);

// 10. Round trip / multi-city itineraries
const roundTrip = parseSmartTextOffline(
  'Khứ hồi: VN260 SGN-HAN 08:30-10:40 ngày 25/12/2026 | VN243 HAN-SGN 14:00-16:10 ngày 28/12/2026 | Giá vé: 4.890.000 VND',
  'VNA',
);
const roundTripSegments = roundTrip.flightUpdates.segments || [];
check('round trip keeps both legs', roundTripSegments.length, 2);
check(
  'round trip outbound leg',
  [
    roundTripSegments[0]?.flightNo,
    roundTripSegments[0]?.originCode,
    roundTripSegments[0]?.destCode,
    roundTripSegments[0]?.depTime,
    roundTripSegments[0]?.arrTime,
    roundTripSegments[0]?.date,
  ],
  ['VN260', 'SGN', 'HAN', '08:30', '10:40', 'Ngày 25/12/2026'],
);
check(
  'round trip return leg',
  [
    roundTripSegments[1]?.flightNo,
    roundTripSegments[1]?.originCode,
    roundTripSegments[1]?.destCode,
    roundTripSegments[1]?.depTime,
    roundTripSegments[1]?.arrTime,
    roundTripSegments[1]?.date,
  ],
  ['VN243', 'HAN', 'SGN', '14:00', '16:10', 'Ngày 28/12/2026'],
);
check('round trip flat fields mirror leg 1', roundTrip.flightUpdates.flightNo, 'VN260');
check(
  'one-way text clears stale round-trip legs',
  parseSmartTextOffline('VN245 HAN-SGN 08:30-10:40 25/12/2026', 'VNA').flightUpdates.segments?.map(s => s.flightNo),
  ['VN245'],
);

// 10b. Vietjet web paste: City(IATA) routes, glued block time, per-leg dates
check(
  'parenthesized IATA beats city name',
  findRouteFromPlaceNames('Tokyo(HND) Hồ Chí Minh(SGN)'),
  ['HND', 'SGN'],
);
const vietjetIntl = parseSmartTextOffline(
  'Tokyo(HND) Hồ Chí Minh(SGN) T.Ba 08/12 VJ8216 giờ+50p 02:30 - 07:20\nHồ Chí Minh(SGN) Tokyo(HND) T.Năm 06/01/2027 VJ8205 giờ+40p 21:30 - 23:10',
  'VJ',
);
const vietjetSegments = vietjetIntl.flightUpdates.segments || [];
check('Vietjet intl keeps both legs', vietjetSegments.length, 2);
check(
  'Vietjet outbound uses HND not NRT',
  [vietjetSegments[0]?.originCode, vietjetSegments[0]?.originAirport, vietjetSegments[0]?.flightNo],
  ['HND', 'Sân bay Quốc tế Haneda', 'VJ821'],
);
check(
  'Vietjet outbound explicit duration',
  vietjetSegments[0]?.duration,
  '06 giờ 50 phút',
);
check(
  'Vietjet return leg',
  [vietjetSegments[1]?.flightNo, vietjetSegments[1]?.originCode, vietjetSegments[1]?.destCode, vietjetSegments[1]?.duration],
  ['VJ820', 'SGN', 'HND', '05 giờ 40 phút'],
);
check('Vietjet return date keeps its own year', vietjetSegments[1]?.date, 'Ngày 06/01/2027');
check('Vietjet flat fields mirror outbound', [vietjetIntl.flightUpdates.flightNo, vietjetIntl.flightUpdates.originCode, vietjetIntl.flightUpdates.duration], ['VJ821', 'HND', '06 giờ 50 phút']);
check('Vietjet intl route type', vietjetIntl.routeType, 'international');

// 11. Terminal stays with the airport that actually states it
const t3FromPlace = parseSmartTextOffline(
  'VN260 TP Hồ Chí Minh (T3) - Hà Nội 08:30-10:40 25/12/2026',
  'VNA',
);
check(
  'T3 attaches to Tân Sơn Nhất',
  t3FromPlace.flightUpdates.originAirport,
  'Sân bay Tân Sơn Nhất • Nhà ga T3',
);
check(
  'T3 is never copied to Nội Bài',
  t3FromPlace.flightUpdates.destAirport?.includes('T3'),
  false,
);
const t3FromCode = parseSmartTextOffline('VN260 SGN (T3) - HAN 08:30-10:40 25/12/2026', 'VNA');
check(
  'terminal after IATA code attaches to SGN',
  t3FromCode.flightUpdates.originAirport,
  'Sân bay Tân Sơn Nhất • Nhà ga T3',
);
check(
  'terminal after IATA code is not copied to HAN',
  t3FromCode.flightUpdates.destAirport?.includes('T3'),
  false,
);

// 12. Generic baggage wording is not an allowance
check(
  'generic "Có" baggage maps to VNA standard',
  parseSmartTextOffline(
    'VN245 HAN-SGN 08:30-10:40 25/12/2026. Hành lý ký gửi: Có',
    'VNA',
  ).flightUpdates.baggageChecked,
  '1 KIỆN / 23KG',
);

// 13. Segment helpers keep the flat leg and the list in sync
check('segmentLabel outbound', segmentLabel(0, 2), 'Chặng đi');
check('segmentLabel return', segmentLabel(1, 2), 'Chặng về');
check('segmentLabel multi-city', segmentLabel(2, 3), 'Chặng 3');
check('segmentLabel single leg', segmentLabel(0, 1), 'Chặng 1');

const baseFlight = {
  ...roundTrip.flightUpdates,
  segments: roundTripSegments,
  flightNo: 'VN260',
  originCity: 'TP. Hồ Chí Minh',
  destCity: 'Hà Nội',
  originCode: 'SGN',
  destCode: 'HAN',
  depTime: '08:30',
  arrTime: '10:40',
  date: 'Ngày 25/12/2026',
  duration: '02 giờ 10 phút',
  originAirport: 'Sân bay Tân Sơn Nhất • Nhà ga T3',
  destAirport: 'Sân bay Nội Bài',
  aircraft: 'Airbus A321',
  cabin: '',
  baggageChecked: '',
  baggageCarry: '',
} as unknown as FlightInfo;
const syncedSegments = effectiveSegments({ ...baseFlight, flightNo: 'VN999' });
check('canonical segments win over stale flat fields', syncedSegments[0]?.flightNo, 'VN260');
check('effectiveSegments keeps the return leg', syncedSegments[1]?.flightNo, 'VN243');

const isolatedText = 'VN260 SGN (T3) - HAN 08:30-10:40 25/12/2026\nVN243 HAN (T2) - SGN 14:00-16:10 28/12/2026';
const isolated = parseSmartTextOffline(isolatedText, 'VNA').flightUpdates.segments!;
check('terminal evidence stays in its leg', isolated.map(s => [s.originAirport, s.destAirport]), [
  ['Sân bay Tân Sơn Nhất • Nhà ga T3', 'Sân bay Nội Bài'],
  ['Sân bay Nội Bài • Nhà ga T2', 'Sân bay Tân Sơn Nhất'],
]);
check('terminal after destination does not infect origin', parseSmartTextOffline('VN260 SGN-HAN (T2)', 'VNA').flightUpdates.originAirport, 'Sân bay Tân Sơn Nhất');
const multi = parseSmartTextOffline(isolatedText + '\nVN123 SGN-DAD 19:00-20:20 29/12/2026', 'VNA').flightUpdates.segments!;
check('three legs keep sequence, dates and times', multi.map(s => [s.flightNo, s.depTime, s.date]), [['VN260','08:30','Ngày 25/12/2026'],['VN243','14:00','Ngày 28/12/2026'],['VN123','19:00','Ngày 29/12/2026']]);
check('place-name round trip', parseSmartTextOffline('VN260 TP Hồ Chí Minh (T3) - Hà Nội 08:30-10:40\nVN243 Hà Nội - TP Hồ Chí Minh 14:00-16:10', 'VNA').flightUpdates.segments?.length, 2);
check('GDS round trip', parseSmartTextOffline('1 VN 260Y 25DEC 5 SGNHAN HK1 0830 1040\n2 VN 243Y 28DEC 1 HANSGN HK1 1400 1610', 'VNA').flightUpdates.segments?.map(s => s.flightNo), ['VN260','VN243']);
check('identity text preserves itinerary', parseSmartTextOffline('CCCD 001188012345', 'VNA').flightUpdates.segments, undefined);
check('generic included wording uses VNA default', parseSmartTextOffline('VN260 SGN-HAN Đã bao gồm suất ăn & hành lý ký gửi', 'VNA').flightUpdates.baggageChecked, '1 KIỆN / 23KG');
const explicit = parseSmartTextOffline('VN260 SGN-HAN Economy Lite; Hành lý ký gửi: 2 kiện / 32kg; xách tay: 7kg', 'VNA').flightUpdates;
check('explicit checked overrides preset', explicit.baggageChecked, '2 KIỆN / 32KG');
check('explicit carry overrides preset', explicit.baggageCarry, '7KG');
check('carry-only is not checked', parseSmartTextOffline('VN260 SGN-HAN hành lý xách tay 10kg', 'VNA').flightUpdates.baggageChecked, '1 KIỆN / 23KG');
check('explicit no baggage overrides default', parseSmartTextOffline('VN260 SGN-HAN ký gửi không bao gồm', 'VNA').flightUpdates.baggageChecked, '0KG (KHÔNG BAO GỒM)');
const legacy = { ...baseFlight, segments: undefined } as unknown as FlightInfo;
check('legacy flat migration', reconcileFlight(legacy).segments[0].flightNo, 'VN260');
check('legacy handler updates canonical first leg', reconcileFlight({ ...baseFlight, flightNo: 'VN999' }, baseFlight).segments[0].flightNo, 'VN999');
for (const preset of AIRLINES.VNA.fareClasses) {
  const edited = updateSegmentAt(baseFlight, 1, { cabin: preset.cabin, baggageChecked: preset.checked, baggageCarry: preset.carry });
  check(`preset ${preset.label} updates selected leg`, [edited.segments[1].cabin, edited.segments[1].baggageChecked, edited.segments[1].baggageCarry], [preset.cabin, preset.checked, preset.carry]);
  check(`preset ${preset.label} preserves outbound`, edited.segments[0].flightNo, 'VN260');
  check(`manual cabin ${preset.label} remains editable`, updateSegmentAt(edited, 1, { cabin: 'Tùy chỉnh' }).segments[1].cabin, 'Tùy chỉnh');
}
check('remove outbound mirrors remaining leg', removeSegmentAt(baseFlight, 0).flightNo, 'VN243');
check('add leg reverses correct route', addReturnSegment(baseFlight).segments[2].originCode, 'SGN');
check('new return does not assume outbound terminal', addReturnSegment({ ...baseFlight, segments: [baseFlight.segments[0]] }).segments[1].destAirport, 'Sân bay Tân Sơn Nhất');

async function runAsyncChecks() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'Dịch vụ AI đang tạm bận' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  try {
    const imgWithText = await runSmartQuickFillParse({
      text: 'VN245 SGN-HAN 08:30-10:40 giá 2tr5',
      image: { mimeType: 'image/png', data: 'AAAA' },
      fallbackAirline: 'VNA',
    });
    check('image + text fallback still parses text', imgWithText.flightUpdates.flightNo, 'VN245');
    check('image + text fallback sets warning', Boolean(imgWithText.warning), true);

    const imgWithQr = await runSmartQuickFillParse({
      text: '',
      image: {
        mimeType: 'image/png',
        data: 'AAAA',
        qrText: '001188012345||DO THI HOE|12051988|Nữ|Ha Noi|10102021',
      },
      fallbackAirline: 'VNA',
    });
    check('image QR offline fallback reads CCCD', imgWithQr.passengers[0]?.idNumber, '001188012345');
    check('image QR offline fallback sets warning', Boolean(imgWithQr.warning), true);

    let threwOnImgOnly = false;
    try {
      await runSmartQuickFillParse({
        text: '',
        image: { mimeType: 'image/png', data: 'AAAA' },
        fallbackAirline: 'VNA',
      });
    } catch {
      threwOnImgOnly = true;
    }
    check('image-only without QR throws on 502', threwOnImgOnly, true);

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          source: 'gemini',
          data: {
            documentKind: 'booking',
            airline: '9G',
            pnr: 'AB12CD',
            flight: {
              flightNo: '9G123',
              originCode: 'SGN',
              destCode: 'TPE',
              date: '2026-12-25',
              depTime: '09:15',
              arrTime: '13:45',
            },
            pricing: {
              discountType: 'percent',
              discountVal: 12.5,
              basePrice: 5500000,
            },
            passengers: [{ name: 'NGUYEN VAN A', gender: 'Nam' }],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const geminiFlight = await runSmartQuickFillParse({
      text: '',
      image: { mimeType: 'image/png', data: 'AAAA' },
      fallbackAirline: 'VNA',
    });
    check('Gemini 9G normalizes to QH', geminiFlight.airline, 'QH');
    check('Gemini TPE resolves city', geminiFlight.flightUpdates.destCity, 'Đài Bắc');
    check('Gemini ISO date converts to Ngày DD/MM/YYYY', geminiFlight.flightUpdates.date, 'Ngày 25/12/2026');
    check('Gemini decimal discount preserves 12.5', geminiFlight.pricingUpdates.discountVal, '12.5');

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          source: 'gemini',
          data: {
            documentKind: 'cccd',
            airline: 'VNA',
            passengers: [{ name: 'LE THI B', gender: 'Nữ', idNumber: '079199001122', dob: '1999-04-02' }],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const geminiCccd = await runSmartQuickFillParse({
      text: '',
      image: { mimeType: 'image/png', data: 'AAAA' },
      fallbackAirline: 'VNA',
    });
    check('Gemini CCCD only leaves flightUpdates empty', Object.keys(geminiCccd.flightUpdates).length, 0);
    check('Gemini CCCD converts ISO dob', geminiCccd.passengers[0]?.dob, '02/04/1999');

    for (const count of [1, 2, 3]) {
      globalThis.fetch = (async () => new Response(JSON.stringify({ source: 'gemini', data: {
        airline: 'VNA', segments: multi.slice(0, count).map(s => ({ ...s, originAirport: 'Sai T3', destAirport: 'Sai T3', baggageChecked: 'Có', baggageCarry: 'Có' })),
      } }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
      const parsed = await runSmartQuickFillParse({ text: isolatedText + '\nVN123 SGN-DAD 19:00-20:20 29/12/2026', fallbackAirline: 'VNA' });
      check(`AI ${count} canonical legs`, parsed.flightUpdates.segments?.length, count);
      check(`AI ${count} first leg mirror`, parsed.flightUpdates.flightNo, 'VN260');
      check(`AI ${count} terminal isolation`, parsed.flightUpdates.segments?.[0].destAirport, 'Sân bay Nội Bài');
      check(`AI ${count} generic carry uses carry default`, parsed.flightUpdates.baggageCarry, '1 KIỆN / 10KG');
      if (count > 1) check(`AI ${count} no terminal leak to return SGN`, parsed.flightUpdates.segments?.[1].destAirport, 'Sân bay Tân Sơn Nhất');
    }
    for (const baggageChecked of ['Có', '2 kiện / 32kg']) {
      globalThis.fetch = (async () => new Response(JSON.stringify({ data: {
        airline: 'VNA', segments: [{ ...multi[0], fareLabel: 'Super Lite', cabin: '', baggageChecked }],
      } }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
      const parsed = await runSmartQuickFillParse({ text: '', image: { mimeType: 'image/png', data: 'AAAA' }, fallbackAirline: 'VNA' });
      check(`AI Super Lite baggage ${baggageChecked}`, parsed.flightUpdates.baggageChecked, baggageChecked === 'Có' ? '0KG (KHÔNG BAO GỒM)' : baggageChecked);
      check('AI image-only explicit terminal preserved', parsed.flightUpdates.originAirport, multi[0].originAirport);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
}

runAsyncChecks().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
});
