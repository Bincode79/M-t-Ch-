import {
  appendDefaultTerminal,
  boardingTimeFor,
  carrierChangePatch,
  carrierFromFlightNo,
  defaultTerminal,
  itineraryAirlines,
} from './itinerary';
import type { FlightSegment } from '../types/airline';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

check('carrier VJ', carrierFromFlightNo('VJ132'), 'VJ');
check('carrier VN', carrierFromFlightNo('vn 243'), 'VNA');
check('carrier 9G is Sun PhuQuoc', carrierFromFlightNo('9G1201'), 'QH');
check('carrier unknown', carrierFromFlightNo('ABC'), undefined);
check(
  'mixed itinerary lists both airlines',
  itineraryAirlines([{ flightNo: 'VJ132' }, { flightNo: 'VU750' }], 'VNA'),
  ['VJ', 'VU'],
);
check('leg without number uses booking airline', itineraryAirlines([{ flightNo: '' }], 'BL'), ['BL']);

// Terminals at SGN / HAN
check('SGN domestic VNA T3', defaultTerminal('SGN', 'VNA', false), 'T3');
check('SGN domestic Pacific T3', defaultTerminal('SGN', 'BL', false), 'T3');
check('SGN domestic Vietjet T1', defaultTerminal('SGN', 'VJ', false), 'T1');
check('SGN domestic Vietravel T1', defaultTerminal('SGN', 'VU', false), 'T1');
check('SGN domestic Sun PhuQuoc T1', defaultTerminal('SGN', 'QH', false), 'T1');
check('SGN international T2', defaultTerminal('SGN', 'VNA', true), 'T2');
check('HAN domestic T1', defaultTerminal('HAN', 'VJ', false), 'T1');
check('HAN international T2', defaultTerminal('HAN', 'VNA', true), 'T2');
check('other airport has no default', defaultTerminal('DAD', 'VNA', false), '');
check(
  'stated terminal always wins',
  appendDefaultTerminal('Sân bay Tân Sơn Nhất • Nhà ga T1', 'SGN', 'VNA', false),
  'Sân bay Tân Sơn Nhất • Nhà ga T1',
);
check(
  'missing terminal on return arrival is filled',
  appendDefaultTerminal('Sân bay Tân Sơn Nhất', 'SGN', 'VNA', false),
  'Sân bay Tân Sơn Nhất • Nhà ga T3',
);

// Boarding time
check('domestic boarding 40 minutes', boardingTimeFor('08:00', false), '07:20');
check('international boarding 60 minutes', boardingTimeFor('00:30', true), '23:30');
check('boarding time needs a departure time', boardingTimeFor('', false), '');

// Changing a leg's flight number to another airline
const leg: FlightSegment = {
  originCity: 'Hà Nội', destCity: 'TP. Hồ Chí Minh', originCode: 'HAN', destCode: 'SGN',
  depTime: '18:00', arrTime: '20:10', date: 'Ngày 30/12/2026', duration: '', flightNo: 'VN243',
  originAirport: 'Sân bay Nội Bài • Nhà ga T1', destAirport: 'Sân bay Tân Sơn Nhất • Nhà ga T3',
  aircraft: 'Airbus A321', cabin: 'Economy Lite (NOXAS)', baggageChecked: '1 KIỆN / 23KG', baggageCarry: '1 KIỆN / 10KG',
};
const toVj = carrierChangePatch(leg, 'VJ175', 'VNA');
check('carrier change keeps the number', toVj.flightNo, 'VJ175');
check('carrier change moves default SGN terminal', toVj.destAirport, 'Sân bay Tân Sơn Nhất • Nhà ga T1');
check('carrier change keeps HAN terminal', toVj.originAirport, 'Sân bay Nội Bài • Nhà ga T1');
check('carrier change applies new fleet', toVj.aircraft, 'Airbus A320');
check('same carrier keeps everything else', carrierChangePatch(leg, 'VN245', 'VNA'), { flightNo: 'VN245' });

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
