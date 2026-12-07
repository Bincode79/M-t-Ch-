import {
  assignTypesFromCounts,
  countPassengers,
  fitPassengersToCounts,
  isPlaceholderPassenger,
  passengerTitle,
  passengerTypeOf,
} from './passengers';
import { INITIAL_PASSENGERS } from '../data/airlines';
import type { BulkPassengerType, Passenger } from '../types/airline';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

const pax = (name: string, dob = '', gender: 'Nam' | 'Nữ' = 'Nam', type?: BulkPassengerType): Passenger => ({
  id: name, name, gender, idNumber: '', passportNumber: '', passportExpiry: '', dob, phone: '', ticketNumber: '', type,
});
const flightDate = 'Ngày 25/12/2026';

// Age is measured on the flight date, not today.
check('12th birthday on flight day is adult', passengerTypeOf(pax('A', '25/12/2014'), flightDate), 'adult');
check('one day before 12 is child', passengerTypeOf(pax('A', '26/12/2014'), flightDate), 'child');
check('2nd birthday on flight day is child', passengerTypeOf(pax('A', '25/12/2024'), flightDate), 'child');
check('under 2 is infant', passengerTypeOf(pax('A', '26/12/2024'), flightDate), 'infant');
check('long Vietnamese date is read', passengerTypeOf(pax('A', '01/01/2020'), 'Thứ 6, 25 tháng 12 2026'), 'child');
check('no dob uses picked type', passengerTypeOf(pax('A', '', 'Nam', 'infant'), flightDate), 'infant');

check('adult man MR', passengerTitle(pax('A', '01/01/1990', 'Nam'), flightDate), 'MR');
check('adult woman MS', passengerTitle(pax('A', '01/01/1990', 'Nữ'), flightDate), 'MS');
check('boy MSTR', passengerTitle(pax('A', '01/01/2020', 'Nam'), flightDate), 'MSTR');
check('girl MISS', passengerTitle(pax('A', '01/01/2025', 'Nữ'), flightDate), 'MISS');

check('sample passenger is a placeholder', isPlaceholderPassenger(INITIAL_PASSENGERS[0]), true);
check('HANH KHACH 3 is a placeholder', isPlaceholderPassenger(pax('MR HANH KHACH 3')), true);
check('real name is not a placeholder', isPlaceholderPassenger(pax('DO THI HOE')), false);

check(
  'counts follow the list',
  countPassengers([pax('A', '01/01/1990'), pax('B', '01/01/2020'), pax('C', '01/06/2026')], flightDate),
  { adultCount: 1, childCount: 1, infantCount: 1 },
);

const typed = assignTypesFromCounts([pax('A'), pax('B'), pax('C')], { adultCount: 2, childCount: 1, infantCount: 0 }, flightDate);
check('undated names fill adults first then children', typed.map((p) => p.type), ['adult', 'adult', 'child']);

let slot = 0;
const makeSlot = (type: BulkPassengerType) => pax(`HANH KHACH ${++slot}`, '', 'Nam', type);
const grown = fitPassengersToCounts([pax('REAL ONE', '01/01/1990')], { adultCount: 2, childCount: 1, infantCount: 0 }, flightDate, makeSlot);
check('fit adds empty seats', grown.passengers.length, 3);
check('fit reports matching counts', grown.counts, { adultCount: 2, childCount: 1, infantCount: 0 });
const shrunk = fitPassengersToCounts([...INITIAL_PASSENGERS, pax('REAL ONE', '01/01/1990')], { adultCount: 1, childCount: 0, infantCount: 0 }, flightDate, makeSlot);
check('fit drops sample passengers first', shrunk.passengers.map((p) => p.name), ['REAL ONE']);
const kept = fitPassengersToCounts([pax('REAL ONE', '01/01/1990'), pax('REAL TWO', '01/01/1991')], { adultCount: 1, childCount: 0, infantCount: 0 }, flightDate, makeSlot);
check('fit never removes a named customer', kept.passengers.length, 2);
check('fit says when it could not shrink', kept.clamped, true);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
