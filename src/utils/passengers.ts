// Age class, courtesy title and head count. The passenger list and the priced counts must always
// describe the same people, so both are derived and reconciled here.
import { INITIAL_PASSENGERS } from '../data/airlines';
import type { BulkPassengerType, Passenger } from '../types/airline';

export type PassengerCounts = { adultCount: number; childCount: number; infantCount: number };

const COUNT_KEY: Record<BulkPassengerType, keyof PassengerCounts> = {
  adult: 'adultCount',
  child: 'childCount',
  infant: 'infantCount',
};

/** Reads "25/12/2026", "Ngày 25/12/2026" or "Thứ 6, 25 tháng 12 2026". */
export function parseFlightDate(raw?: string): Date | undefined {
  const match =
    raw?.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/) ?? raw?.match(/(\d{1,2})\s*tháng\s*(\d{1,2})\s*(?:năm\s*)?(\d{4})/i);
  if (!match) return undefined;
  return new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
}

/** Age is measured on the flight date: under 2 = infant, 2 to under 12 = child, otherwise adult. */
export function passengerTypeOf(passenger: Pick<Passenger, 'dob' | 'type'>, flightDate?: string): BulkPassengerType {
  const born = passenger.dob.trim() ? parseFlightDate(passenger.dob) : undefined;
  if (!born) return passenger.type ?? 'adult';
  const on = parseFlightDate(flightDate) ?? new Date();
  const birthday = (age: number) => new Date(born.getFullYear() + age, born.getMonth(), born.getDate());
  if (on < birthday(2)) return 'infant';
  return on < birthday(12) ? 'child' : 'adult';
}

export function passengerTitle(passenger: Pick<Passenger, 'dob' | 'type' | 'gender'>, flightDate?: string): string {
  const isAdult = passengerTypeOf(passenger, flightDate) === 'adult';
  if (passenger.gender === 'Nam') return isAdult ? 'MR' : 'MSTR';
  return isAdult ? 'MS' : 'MISS';
}

/** Empty slots, "HANH KHACH n" fillers and the untouched demo passengers hold no real customer. */
export function isPlaceholderPassenger(passenger: Pick<Passenger, 'name' | 'idNumber'>): boolean {
  const name = passenger.name.trim().toUpperCase();
  if (!name || /^(?:MR\s+|MS\s+)?HANH KHACH(?:\s+\d+)?$/.test(name)) return true;
  return INITIAL_PASSENGERS.some((sample) => sample.name === name && sample.idNumber === passenger.idNumber);
}

export function countPassengers(passengers: Passenger[], flightDate?: string): PassengerCounts {
  const counts: PassengerCounts = { adultCount: 0, childCount: 0, infantCount: 0 };
  for (const passenger of passengers) counts[COUNT_KEY[passengerTypeOf(passenger, flightDate)]] += 1;
  return counts;
}

/**
 * Makes the list match the requested counts. Missing seats become empty slots; only placeholders are
 * ever removed, so a count lower than the number of named customers is raised back to that number.
 */
export function fitPassengersToCounts(
  passengers: Passenger[],
  wanted: PassengerCounts,
  flightDate: string | undefined,
  makeSlot: (type: BulkPassengerType, index: number) => Passenger,
): { passengers: Passenger[]; counts: PassengerCounts; clamped: boolean } {
  let next = [...passengers];
  let clamped = false;
  for (const type of Object.keys(COUNT_KEY) as BulkPassengerType[]) {
    const target = wanted[COUNT_KEY[type]];
    let have = next.filter((p) => passengerTypeOf(p, flightDate) === type).length;
    for (let i = next.length - 1; i >= 0 && have > target; i -= 1) {
      if (passengerTypeOf(next[i], flightDate) === type && isPlaceholderPassenger(next[i])) {
        next.splice(i, 1);
        have -= 1;
      }
    }
    if (have > target) clamped = true;
    for (; have < target; have += 1) next = [...next, makeSlot(type, next.length)];
  }
  return { passengers: next, counts: countPassengers(next, flightDate), clamped };
}

/**
 * Passengers without a date of birth take the age class the counts still need, in list order
 * (adults first), so "2 người lớn, 1 trẻ em" with three undated names keeps one child.
 */
export function assignTypesFromCounts(passengers: Passenger[], wanted: PassengerCounts, flightDate?: string): Passenger[] {
  const remaining: PassengerCounts = { ...wanted };
  for (const p of passengers) {
    if (p.dob.trim()) remaining[COUNT_KEY[passengerTypeOf(p, flightDate)]] -= 1;
  }
  const order: BulkPassengerType[] = ['adult', 'child', 'infant'];
  return passengers.map((p) => {
    if (p.dob.trim()) return p;
    const type = order.find((t) => remaining[COUNT_KEY[t]] > 0) ?? p.type ?? 'adult';
    remaining[COUNT_KEY[type]] -= 1;
    return { ...p, type };
  });
}
