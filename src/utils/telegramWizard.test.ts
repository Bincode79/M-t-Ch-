import {
  answerQuestion,
  chooseMode,
  editGroupsFor,
  mergeParse,
  nextQuestion,
  parseFlightDateInput,
  parseMoneyInput,
  parseRouteInput,
  parseTimeRangeInput,
  prefillFromParse,
  showPriceFor,
  skipQuickFill,
  SKIP_VALUE,
  KEEP_VALUE,
  startEdit,
  startWizard,
  WizardSession,
} from './telegramWizard';
import { parseAllowedChatIds, splitTelegramMessage, formatBookingSummary, formatQuickFillReport, suggestMode } from './telegramFormat';
import { parseSmartTextOffline } from './smartParser';
import { validateTicketData } from './ticketValidation';
import { computePriceBreakdown } from './payment';
import { parseCurrency } from './formatters';
import type { AppMode } from '../types/airline';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

/** Answers questions in order from a key -> answer table; fails loudly on an unexpected question. */
function run(session: WizardSession, answers: Record<string, string>, label: string): { session: WizardSession; asked: string[] } {
  const asked: string[] = [];
  let s = session;
  for (let guard = 0; guard < 80; guard += 1) {
    const q = nextQuestion(s);
    if (!q) break;
    asked.push(q.key);
    if (!(q.key in answers)) {
      check(`${label}: unexpected question ${q.key}`, q.key, 'answered');
      break;
    }
    const result = answerQuestion(s, q.key, answers[q.key]);
    if (result.error) {
      check(`${label}: answer for ${q.key} rejected`, result.error, null);
      break;
    }
    s = result.session;
  }
  return { session: s, asked };
}

// ---------- answer parsers ----------
const today = new Date(2026, 11, 7); // 07/12/2026
check('full date', parseFlightDateInput('25/12/2026', today), '25/12/2026');
check('dash date', parseFlightDateInput('5-1-2027', today), '05/01/2027');
check('short date this year', parseFlightDateInput('25/12', today), '25/12/2026');
check('short date already past rolls to next year', parseFlightDateInput('05/01', today), '05/01/2027');
check('invalid date', parseFlightDateInput('31/02/2027', today), null);
check('time range colon', parseTimeRangeInput('06:00-08:10'), ['06:00', '08:10']);
check('time range h', parseTimeRangeInput('6h 8h10'), ['06:00', '08:10']);
check('time range compact', parseTimeRangeInput('0600 0810'), ['06:00', '08:10']);
check('time range needs two times', parseTimeRangeInput('06:00'), null);
check('route codes', parseRouteInput('sgn - han'), ['SGN', 'HAN']);
check('route place names', parseRouteInput('Hà Nội - Đà Nẵng'), ['HAN', 'DAD']);
check('route same code twice is rejected', parseRouteInput('HAN HAN'), null);
check('money tr', parseMoneyInput('4tr3'), 4_300_000);
check('money k', parseMoneyInput('250k'), 250_000);
check('money grouped with unit', parseMoneyInput('4.300.000 đ'), 4_300_000);
check('chat ids', Array.from(parseAllowedChatIds('123, -456;abc 789')), ['123', '-456', '789']);
const parts = splitTelegramMessage(`${'a'.repeat(30)}\n${'b'.repeat(30)}`, 40);
check('split keeps lines whole', parts.length, 2);
check('split numbers parts', parts[0].startsWith('(1/2)'), true);

// ---------- confirm slip typed field by field ----------
const confirmAnswers: Record<string, string> = {
  airline: 'VJ',
  legs: '2',
  'leg0.flightNo': 'vj132',
  'leg0.route': 'SGN-HAN',
  'leg0.date': '25/12/2026',
  'leg0.time': '06:00-08:10',
  'leg0.cabin': '#fare0',
  'leg1.flightNo': 'VN243',
  'leg1.route': 'HAN-SGN',
  'leg1.date': '28/12/2026',
  'leg1.time': '19:00 21:10',
  'leg1.cabin': '#fare1',
  pnr: 'd3c6w6',
  timeLimit: '18:00 24/12/2026',
  paxCount: '2',
  'pax0.name': 'Nguyễn Văn An',
  'pax0.gender': 'Nam',
  'pax0.dob': '14/04/1985',
  'pax0.doc': '001085024681',
  'pax0.phone': '0904 222 888',
  'pax1.name': 'Nguyen Minh Khoi',
  'pax1.gender': 'Nam',
  'pax1.dob': '10/03/2019',
  'pax1.doc': 'KS123456',
  'pax1.phone': '0904 222 888',
  price: '4tr3',
  serviceFee: SKIP_VALUE,
  discount: SKIP_VALUE,
};
const confirm = run(skipQuickFill(startWizard('confirm', 'VNA')), confirmAnswers, 'confirm');
check('confirm asks every field once in order', confirm.asked, Object.keys(confirmAnswers));
check('confirm reaches review', confirm.session.stage, 'review');
const cb = confirm.session.booking;
check('booking airline follows leg 1 flight number', cb.airlineCode, 'VJ');
check('Vietjet at SGN defaults to T1', cb.flight.segments[0].originAirport, 'Sân bay Tân Sơn Nhất • Nhà ga T1');
check('Vietnam Airlines at SGN defaults to T3', cb.flight.segments[1].destAirport, 'Sân bay Tân Sơn Nhất • Nhà ga T3');
check('HAN domestic defaults to T1', cb.flight.segments[0].destAirport, 'Sân bay Nội Bài • Nhà ga T1');
check('flat fields mirror leg 1', [cb.flight.flightNo, cb.flight.originCode], ['VJ132', 'SGN']);
check('fare preset fills baggage', cb.flight.segments[0].baggageChecked !== '', true);
check('duration computed', cb.flight.segments[0].duration, '02 giờ 10 phút');
check('pnr upper-cased', cb.flight.pnr, 'D3C6W6');
check('time limit gets "Trước"', cb.flight.timeLimit, 'Trước 18:00 24/12/2026');
check('names unsigned upper case', cb.passengers.map((p) => p.name), ['NGUYEN VAN AN', 'NGUYEN MINH KHOI']);
check('counts follow date of birth', [cb.pricing.adultCount, cb.pricing.childCount, cb.pricing.infantCount], [1, 1, 0]);
check('total = adult + child 70%', computePriceBreakdown(cb.pricing).finalPrice, 4_300_000 + 3_010_000);
check('domestic route type', cb.routeType, 'domestic');
check('typed confirm slip passes export checks', validateTicketData('confirm', cb.flight, cb.passengers, cb.routeType), null);
check('summary names both carriers', /VietJet|Vietjet/i.test(formatBookingSummary('confirm', cb)) && /Vietnam Airlines/.test(formatBookingSummary('confirm', cb)), true);

// ---------- validation of answers ----------
const atFlightNo = answerQuestion(answerQuestion(skipQuickFill(startWizard('pnr', 'VJ')), 'airline', 'VJ').session, 'legs', '1').session;
check('bad flight number rejected', Boolean(answerQuestion(atFlightNo, 'leg0.flightNo', 'ABC').error), true);
check('digits only take the chosen airline', answerQuestion(atFlightNo, 'leg0.flightNo', '132').session.booking.flight.segments[0].flightNo, 'VJ132');
check('required field cannot be skipped', Boolean(answerQuestion(atFlightNo, 'leg0.flightNo', SKIP_VALUE).error), true);
check('stale question key rejected', Boolean(answerQuestion(atFlightNo, 'pax5.name', 'A B').error), true);
check('rejected answer keeps the question', nextQuestion(answerQuestion(atFlightNo, 'leg0.flightNo', 'ABC').session)?.key, 'leg0.flightNo');

// ---------- quote: no PNR, passenger mix instead of names ----------
const quote = run(skipQuickFill(startWizard('quote', 'VNA')), {
  airline: 'VNA',
  legs: '1',
  'leg0.flightNo': 'VN260',
  'leg0.route': 'SGN HAN',
  'leg0.date': '25/12/2026',
  'leg0.time': '07:00-09:10',
  'leg0.cabin': '#fare1',
  paxMix: '2 1 1',
  price: 'tổng 11.620.000',
  serviceFee: '100k',
  discount: '10%',
}, 'quote');
check('quote reaches review', quote.session.stage, 'review');
check('quote never asks PNR or names', quote.asked.some((k) => k === 'pnr' || /^pax\d/.test(k) || k === 'paxCount'), false);
check('quote mix', [quote.session.booking.pricing.adultCount, quote.session.booking.pricing.childCount, quote.session.booking.pricing.infantCount], [2, 1, 1]);
check('group total is not a unit price', quote.session.booking.pricing.totalFare, '11620000');
check('percent discount stored', [quote.session.booking.pricing.discountType, quote.session.booking.pricing.discountVal], ['percent', '10']);

// ---------- boarding pass: optional seat/gate, auto boarding time ----------
const boardingStart = run(skipQuickFill(startWizard('boarding', 'VJ')), {
  airline: 'VJ', legs: '1', 'leg0.flightNo': 'VJ132', 'leg0.route': 'SGN-HAN', 'leg0.date': '25/12/2026',
  'leg0.time': '06:00-08:10', 'leg0.cabin': '#fare0', pnr: 'ABC123', paxCount: '1', 'pax0.name': 'Le Thi Hoa',
  'pax0.gender': 'Nữ', 'pax0.dob': '03/08/1991', 'pax0.doc': '079191038472', 'pax0.phone': '0938666512',
  'pax0.ticket': SKIP_VALUE, 'bp.seat': '12a', 'bp.gate': SKIP_VALUE, 'bp.time': '05:20',
}, 'boarding');
check('boarding reaches review', boardingStart.session.stage, 'review');
check('boarding never asks price', boardingStart.asked.includes('price'), false);
check('seat upper-cased', boardingStart.session.booking.boardingPass.seatNumber, '12A');
const bpQuestion = (() => {
  let s = boardingStart.session;
  s = startEdit(s, 'boarding');
  return nextQuestion(s);
})();
check('boarding edit offers keep', bpQuestion?.buttons.some((b) => b.value === KEEP_VALUE), true);

// ---------- quick fill: only missing fields are asked ----------
const parsed = parseSmartTextOffline(
  'Đặt 2 vé VJ132 ngày 25/12/2026 SGN-HAN 06:00-08:10, khách NGUYEN VAN AN 14/04/1985 CCCD 001085024681 SĐT 0904222888, giá 4tr3',
  'VNA',
);
const pre = prefillFromParse(startWizard('confirm', 'VNA'), parsed);
const first = nextQuestion(pre);
check('quick fill skips airline and the filled flight', ['airline', 'legs', 'leg0.flightNo', 'leg0.route'].includes(first?.key ?? ''), false);
check('quick fill keeps the parsed passenger', pre.booking.passengers[0]?.name, 'NGUYEN VAN AN');

// ---------- ticket type chosen after quick fill ----------
const parsedFirst = prefillFromParse(startWizard('confirm', 'VNA'), parsed);
const asConfirm = chooseMode(parsedFirst, 'confirm');
check('type chosen after paste keeps the parsed passenger', asConfirm.booking.passengers[0]?.name, 'NGUYEN VAN AN');
check('type chosen after paste continues with the fields', asConfirm.stage, 'fields');
const blankPax = prefillFromParse(
  startWizard('confirm', 'VNA'),
  parseSmartTextOffline('Báo giá 3 khách VN260 SGN-HAN 25/12/2026', 'VNA'),
);
check('a stated head count keeps blank passengers until the type is chosen', blankPax.booking.passengers.length, 3);
const asQuote = chooseMode(blankPax, 'quote');
check('quote drops passengers without a name', asQuote.booking.passengers.length, 0);
check('quote never asks names after the paste', nextQuestion(asQuote)?.key.startsWith('pax'), false);
check('confirm keeps the head count to ask the names', nextQuestion(chooseMode(blankPax, 'confirm'))?.key === 'paxCount', false);
const switched = chooseMode(confirm.session, 'eticket');
check('changing type from the review keeps the PNR', switched.booking.flight.pnr, 'D3C6W6');
check('changing to e-ticket asks only the ticket numbers', nextQuestion(switched)?.key, 'pax0.ticket');

// ---------- extra pastes fill only what is empty ----------
const offline = (text: string) => parseSmartTextOffline(text, 'VNA');
let multi = chooseMode(prefillFromParse(startWizard('confirm', 'VNA'), offline('Đặt 2 vé VJ132 ngày 25/12/2026 SGN-HAN 06:00-08:10 giá 4tr3')), 'confirm');
check('booking paste leaves two blank passengers', multi.booking.passengers.map((p) => p.name), ['', '']);
multi = mergeParse(multi, offline('Họ tên: NGUYEN VAN AN, ngày sinh 14/04/1985, CCCD 001085024681'));
check('first ID card fills passenger 1', [multi.booking.passengers[0].name, multi.booking.passengers[0].idNumber], ['NGUYEN VAN AN', '001085024681']);
multi = mergeParse(multi, offline('Họ tên: TRAN THI BINH, ngày sinh 02/02/1990, CCCD 079190012345'));
check('second ID card fills passenger 2', multi.booking.passengers.map((p) => p.name), ['NGUYEN VAN AN', 'TRAN THI BINH']);
check('the flight stays as first pasted', [multi.booking.flight.segments.length, multi.booking.flight.segments[0].flightNo], [1, 'VJ132']);
check('the price stays as first pasted', parseCurrency(multi.booking.pricing.basePrice), 4_300_000);
multi = mergeParse(multi, offline('NGUYEN VAN AN SĐT 0904222888'));
check('a paste matching a name adds to that passenger', [multi.booking.passengers[0].phone, multi.booking.passengers.length], ['0904222888', 2]);
const typed = mergeParse(confirm.session, offline('PNR ABC123 VJ132 ngày 01/01/2027 06:30-08:40 giá 9tr'));
check('a paste never overwrites typed data', [typed.booking.flight.pnr, typed.booking.flight.segments[0].flightNo, typed.booking.flight.segments[0].date, parseCurrency(typed.booking.pricing.basePrice)], ['D3C6W6', 'VJ132', '25/12/2026', 4_300_000]);
check('a paste on a finished slip returns to the review', typed.stage, 'review');
const thirdLeg = mergeParse(confirm.session, offline('VN7 HAN-DAD 30/12/2026 10:00-11:20'));
check('a new flight is added as another leg', thirdLeg.booking.flight.segments.map((l) => l.flightNo), ['VJ132', 'VN243', 'VN7']);

// ---------- quick fill report and suggested ticket type ----------
const reportOf = (text: string) => prefillFromParse(startWizard('confirm', 'VNA'), offline(text)).booking;
const fullReport = formatQuickFillReport(reportOf('PNR D3C6W6 VJ132 ngày 25/12/2026 SGN-HAN 06:00-08:10, khách NGUYEN VAN AN CCCD 001085024681 SĐT 0904222888, giá 4tr3'));
check('report lists the flight', /VJ132 · SGN→HAN · 25\/12\/2026 · 06:00–08:10/.test(fullReport), true);
check('report lists the PNR and passenger', /D3C6W6/.test(fullReport) && /NGUYEN VAN AN/.test(fullReport), true);
check('report masks the ID card and phone', /001085024681|0904222888/.test(fullReport), false);
check('report shows the price', /4\.300\.000đ\/người lớn/.test(fullReport), true);
check('a complete paste has nothing missing', /Còn thiếu/.test(fullReport), false);
const thinReport = formatQuickFillReport(reportOf('Báo giá 2 khách SGN-HAN'));
check('report names what is missing', /Còn thiếu: Chuyến bay: số hiệu, ngày, giờ bay; Tên 2 khách; Giá vé\./.test(thinReport), true);
check('nothing read says so', formatQuickFillReport(reportOf('xin chào')).startsWith('Chưa đọc được'), true);
check('PNR suggests a confirmation', suggestMode(reportOf('PNR D3C6W6 VJ132 25/12/2026')), 'confirm');
check('ticket numbers suggest an e-ticket', suggestMode({ ...cb, passengers: cb.passengers.map((p) => ({ ...p, ticketNumber: '9781234567890' })) }), 'eticket');
check('no PNR suggests a quote', suggestMode(reportOf('VJ132 SGN-HAN 25/12/2026 giá 4tr3')), 'quote');

// ---------- edit groups and price display ----------
const groupsFor = (mode: AppMode) => editGroupsFor(mode);
check('quote edit groups', groupsFor('quote'), ['flight', 'passengers', 'price']);
check('boarding edit groups', groupsFor('boarding'), ['flight', 'booking', 'passengers', 'boarding']);
check('e-ticket shows price only when entered', showPriceFor('eticket', cb), true);
check('PNR card never shows price', showPriceFor('pnr', cb), false);
const edited = startEdit(confirm.session, 'booking');
check('edit asks the group again', nextQuestion(edited)?.key, 'pnr');
const kept = answerQuestion(edited, 'pnr', KEEP_VALUE).session;
check('keep moves to the next field of the group', nextQuestion(kept)?.key, 'timeLimit');
const back = answerQuestion(kept, 'timeLimit', KEEP_VALUE).session;
check('after the group the review returns', back.stage, 'review');

console.log(`${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
