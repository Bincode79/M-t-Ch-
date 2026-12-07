// Checks a booking before any ticket is exported (web buttons and Telegram bot share these rules).
import type { AppMode, FlightInfo, Passenger, RouteType } from '../types/airline';

/** Returns the first problem as a Vietnamese message, or null when the ticket can be exported. */
export function validateTicketData(
  mode: AppMode,
  flight: Pick<FlightInfo, 'pnr'>,
  passengers: Passenger[],
  routeType: RouteType,
): string | null {
  const isQuoteMode = mode === 'quote';
  const pnr = flight.pnr.trim().toUpperCase();
  if (isQuoteMode) return null;
  if (!pnr) return 'Vui lòng nhập mã đặt chỗ (PNR) trước khi tiếp tục';
  if (!/^[A-Z0-9]{6}$/.test(pnr)) return `Mã đặt chỗ "${pnr}" phải gồm đúng 6 ký tự chữ hoặc số`;
  for (const [index, p] of passengers.entries()) {
    // An unfilled seat ("HANH KHACH 3") must not be printed as a customer name.
    if (!p.name.trim() || /^(?:MR\s+|MS\s+)?HANH KHACH(?:\s+\d+)?$/i.test(p.name.trim())) {
      return `Vui lòng nhập họ tên thật cho hành khách #${index + 1}`;
    }
    if (mode === 'invoice') continue;
    if (!p.dob.trim()) return `Vui lòng nhập ngày sinh cho ${p.name}`;
    const isIntl = routeType === 'international';
    if (isIntl && !p.passportNumber.trim()) return `Vui lòng nhập số hộ chiếu cho ${p.name} (chuyến quốc tế)`;
    if (!isIntl && !p.idNumber.trim()) return `Vui lòng nhập số CCCD cho ${p.name} (chuyến nội địa)`;
    if (!p.phone.trim()) return `Vui lòng nhập số điện thoại cho ${p.name}`;
  }
  return null;
}
