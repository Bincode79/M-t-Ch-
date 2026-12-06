import { AirlineCode, FlightInfo, FlightSegment } from '../types/airline';import { AIRLINES } from '../data/airlines';
/**
 * A booking keeps its first leg in the flat FlightInfo fields for backward
 * compatibility (tickets, QR payloads and saved bookings all read them), while
 * `segments` carries the full itinerary. These helpers keep both views in sync.
 */

export function segmentFromFlight(flight: FlightInfo): FlightSegment {
  return {
    originCity: flight.originCity,
    destCity: flight.destCity,
    originCode: flight.originCode,
    destCode: flight.destCode,
    depTime: flight.depTime,
    arrTime: flight.arrTime,
    date: flight.date,
    duration: flight.duration,
    flightNo: flight.flightNo,
    originAirport: flight.originAirport,
    destAirport: flight.destAirport,
    aircraft: flight.aircraft,
    cabin: flight.cabin,
    baggageChecked: flight.baggageChecked,
    baggageCarry: flight.baggageCarry,
  };
}

/**
 * Segments are canonical. Flat fields are only a compatibility adapter for
 * saved bookings from before the itinerary model.
 */
export function effectiveSegments(flight: FlightInfo): FlightSegment[] {
  const stored = Array.isArray(flight.segments) ? flight.segments : [];
  return stored.length ? stored : [segmentFromFlight(flight)];
}

/** Adapt legacy flat-field edits at the state boundary, then mirror canonical leg 0. */
export function reconcileFlight(next: FlightInfo, previous?: FlightInfo): FlightInfo {
  let list = effectiveSegments(next);
  if (previous && next.segments === previous.segments) {
    const flat = segmentFromFlight(next);
    const oldFlat = segmentFromFlight(previous);
    const patch: Partial<FlightSegment> = {};
    for (const key of Object.keys(flat) as (keyof FlightSegment)[]) {
      if (flat[key] !== oldFlat[key]) patch[key] = flat[key];
    }
    if (Object.keys(patch).length) list = [{ ...list[0], ...patch }, ...list.slice(1)];
  }
  return { ...next, ...list[0], segments: list };
}

export function isRoundTripFlight(flight: FlightInfo): boolean {
  return effectiveSegments(flight).length > 1;
}

/** Label shown on the form tabs and on each ticket leg. */
export function segmentLabel(index: number, total: number): string {
  if (total === 2) return index === 0 ? 'Chặng đi' : 'Chặng về';
  return `Chặng ${index + 1}`;
}

/**
 * Applies a patch to one leg. Editing leg 0 also writes the flat fields so the
 * rest of the app (QR, saved bookings, single-leg blocks) stays in sync.
 */
export function updateSegmentAt(
  flight: FlightInfo,
  index: number,
  patch: Partial<FlightSegment>,
): FlightInfo {
  const list = effectiveSegments(flight);
  if (index < 0 || index >= list.length) return flight;

  const nextList = list.map((segment, idx) =>
    idx === index ? { ...segment, ...patch } : segment,
  );

  if (index === 0) {
    return {
      ...flight,
      ...patch,
      segments: nextList,
    };
  }
  return { ...flight, segments: nextList };
}

/** Adds an empty return leg that mirrors the last leg's airports. */
export function addReturnSegment(flight: FlightInfo, airlineCode?: AirlineCode): FlightInfo {
  const list = effectiveSegments(flight);
  const last = list[list.length - 1];
  const defaults = airlineCode && AIRLINES[airlineCode]?.defaultBaggageChecked
    ? {
        baggageChecked: AIRLINES[airlineCode].defaultBaggageChecked,
        baggageCarry: AIRLINES[airlineCode].defaultBaggageCarry,
      }
    : {};
  const next: FlightSegment = {
    originCity: last.destCity,
    destCity: last.originCity,
    originCode: last.destCode,
    destCode: last.originCode,
    originAirport: last.destAirport.split(' • Nhà ga')[0],
    destAirport: last.originAirport.split(' • Nhà ga')[0],
    depTime: '',
    arrTime: '',
    date: '',
    duration: '',
    flightNo: '',
    aircraft: last.aircraft,
    cabin: last.cabin,
    baggageChecked: last.baggageChecked || defaults.baggageChecked || '1 KIỆN / 23KG',
    baggageCarry: last.baggageCarry || defaults.baggageCarry || '1 KIỆN / 10KG',
  };
  return { ...flight, segments: [...list, next] };
}

export function removeSegmentAt(flight: FlightInfo, index: number): FlightInfo {
  const list = effectiveSegments(flight);
  if (list.length <= 1 || index < 0 || index >= list.length) return flight;

  const nextList = list.filter((_, idx) => idx !== index);
  if (index === 0) {
    const [first] = nextList;
    return {
      ...flight,
      ...first,
      segments: nextList,
    };
  }
  return { ...flight, segments: nextList };
}

/** Resets the itinerary to the single leg described by the flat fields. */
export function resetToSingleSegment(flight: FlightInfo): FlightInfo {
  return { ...flight, segments: [segmentFromFlight(flight)] };
}
