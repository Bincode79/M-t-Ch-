import { FlightInfo, FlightSegment } from '../types/airline';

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
 * Returns the itinerary as a list. Leg 0 is always rebuilt from the flat fields
 * so every existing handler that only touches `flight.originCode` (smart fill,
 * saved bookings, airline switch...) is reflected on the ticket immediately.
 */
export function effectiveSegments(flight: FlightInfo): FlightSegment[] {
  const stored = Array.isArray(flight.segments) ? flight.segments : [];
  if (stored.length <= 1) {
    return [segmentFromFlight(flight)];
  }
  return [segmentFromFlight(flight), ...stored.slice(1)];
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
export function addReturnSegment(flight: FlightInfo): FlightInfo {
  const list = effectiveSegments(flight);
  const last = list[list.length - 1];
  const next: FlightSegment = {
    originCity: last.destCity,
    destCity: last.originCity,
    originCode: last.destCode,
    destCode: last.originCode,
    originAirport: last.destAirport,
    destAirport: last.originAirport,
    depTime: '',
    arrTime: '',
    date: '',
    duration: '',
    flightNo: '',
    aircraft: last.aircraft,
    cabin: last.cabin,
    baggageChecked: last.baggageChecked,
    baggageCarry: last.baggageCarry,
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
