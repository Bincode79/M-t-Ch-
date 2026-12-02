import {
  parseSmartTextOffline,
  stripNameFillers,
  findRouteFromPlaceNames,
  toUnsignedUpperName,
} from './smartParser';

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

const webBooking = parseSmartTextOffline(
  'Mã đặt chỗ\tJN536J\nQuý Danh\tHọ Tên\tHành lý\nAnh\t\nNGUYEN VAN TOAI\n20Kg\nT.ba 26/01/2027\tVietjet Air\nVJ622\nTP Hồ Chí Minh (Tân Sơn Nhất)\nViet Nam\nGiờ đi: 18:30\nNhà ga: T1\tĐà Nẵng (Đà Nẵng)\nViet Nam\nGiờ đến: 19:50',
  'VJ',
);
check('route from Vietnamese place names', [webBooking.flightUpdates.originCode, webBooking.flightUpdates.destCode], ['SGN', 'DAD']);
check('place-name route is domestic', webBooking.routeType, 'domestic');
check('checked baggage from "Hành lý 20Kg"', webBooking.flightUpdates.baggageChecked, '20KG');
check('name from web booking table', webBooking.passengers[0]?.name, 'NGUYEN VAN TOAI');
check('place names Hà Nội to Đà Nẵng', findRouteFromPlaceNames('bay từ Hà Nội đi Đà Nẵng'), ['HAN', 'DAD']);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
