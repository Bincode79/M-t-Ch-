// Per-leg carrier, terminal and boarding-time rules. A round trip may mix two airlines, so nothing
// here assumes the booking-level airline applies to every leg.
import { AIRLINES, DOMESTIC_AIRPORT_CODES } from '../data/airlines';
import type { AirlineCode, FlightSegment } from '../types/airline';

const CARRIER_PREFIX: Record<string, AirlineCode> = {
  VN: 'VNA',
  VJ: 'VJ',
  QH: 'QH',
  '9G': 'QH',
  VU: 'VU',
  BL: 'BL',
};

export function carrierFromFlightNo(flightNo?: string): AirlineCode | undefined {
  const match = (flightNo || '').toUpperCase().replace(/\s+/g, '').match(/^(VN|VJ|QH|9G|VU|BL)\d/);
  return match ? CARRIER_PREFIX[match[1]] : undefined;
}

/** The flight number is the source of truth; the booking airline only covers a leg without one. */
export function segmentAirline(segment: { flightNo: string }, fallback: AirlineCode): AirlineCode {
  return carrierFromFlightNo(segment.flightNo) ?? fallback;
}

export function itineraryAirlines(segments: { flightNo: string }[], fallback: AirlineCode): AirlineCode[] {
  return Array.from(new Set(segments.map((segment) => segmentAirline(segment, fallback))));
}

export function isInternationalLeg(segment: { originCode: string; destCode: string }): boolean {
  return [segment.originCode, segment.destCode].some((code) => {
    const clean = code.trim().toUpperCase();
    return Boolean(clean) && !DOMESTIC_AIRPORT_CODES.has(clean);
  });
}

/** Usual terminal at SGN / HAN. Only used when the source does not state one. */
export function defaultTerminal(code: string, carrier: AirlineCode, international: boolean): string {
  const airport = code.trim().toUpperCase();
  if (airport === 'HAN') return international ? 'T2' : 'T1';
  if (airport !== 'SGN') return '';
  if (international) return 'T2';
  return carrier === 'VNA' || carrier === 'BL' ? 'T3' : 'T1';
}

const STATED_TERMINAL = /Nhà ga|Terminal|\bT[1-4]\b/i;
const TERMINAL_SUFFIX = /\s*[•·]\s*Nhà ga\s*(T[1-4])\s*$/i;

export function appendDefaultTerminal(
  airportName: string,
  code: string,
  carrier: AirlineCode,
  international: boolean,
): string {
  if (!airportName.trim() || STATED_TERMINAL.test(airportName)) return airportName;
  const terminal = defaultTerminal(code, carrier, international);
  return terminal ? `${airportName} • Nhà ga ${terminal}` : airportName;
}

export function applyDefaultTerminals(segment: FlightSegment, fallback: AirlineCode): FlightSegment {
  const carrier = segmentAirline(segment, fallback);
  const international = isInternationalLeg(segment);
  const originAirport = appendDefaultTerminal(segment.originAirport, segment.originCode, carrier, international);
  const destAirport = appendDefaultTerminal(segment.destAirport, segment.destCode, carrier, international);
  return {
    ...segment,
    originAirport,
    destAirport,
    originDepartureTerminal: originAirport.match(TERMINAL_SUFFIX)?.[1] || segment.originDepartureTerminal || '',
    destArrivalTerminal: destAirport.match(TERMINAL_SUFFIX)?.[1] || segment.destArrivalTerminal || '',
  };
}

/**
 * Patch for a leg whose flight number moved to another airline: that airline's aircraft, fare and
 * baggage apply, and a terminal that was only the old airline's default follows the new one.
 */
export function carrierChangePatch(
  segment: FlightSegment,
  nextFlightNo: string,
  fallback: AirlineCode,
): Partial<FlightSegment> {
  const next = carrierFromFlightNo(nextFlightNo);
  const previous = segmentAirline(segment, fallback);
  if (!next || next === previous) return { flightNo: nextFlightNo };
  const cfg = AIRLINES[next];
  const preset = cfg.fareClasses[next === 'VNA' ? 1 : 0];
  const international = isInternationalLeg(segment);
  const retarget = (airportName: string, code: string) => {
    const stated = airportName.match(TERMINAL_SUFFIX)?.[1];
    if (!stated || stated !== defaultTerminal(code, previous, international)) return airportName;
    return appendDefaultTerminal(airportName.replace(TERMINAL_SUFFIX, ''), code, next, international);
  };
  return {
    flightNo: nextFlightNo,
    aircraft: cfg.fleet[0],
    cabin: preset.cabin,
    baggageChecked: preset.checked,
    baggageCarry: preset.carry,
    originAirport: retarget(segment.originAirport, segment.originCode),
    destAirport: retarget(segment.destAirport, segment.destCode),
  };
}

/** Boarding starts 40 minutes before a domestic departure, 60 minutes before an international one. */
export function boardingTimeFor(depTime: string, international: boolean): string {
  const match = depTime.trim().match(/^([01]?\d|2[0-3])[:h]([0-5]\d)$/);
  if (!match) return '';
  const total = Number(match[1]) * 60 + Number(match[2]) - (international ? 60 : 40);
  const wrapped = (total + 24 * 60) % (24 * 60);
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}
