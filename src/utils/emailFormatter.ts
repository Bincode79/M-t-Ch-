import {
  AgencyConfig,
  AirlineConfig,
  AppMode,
  BoardingPassInfo,
  FlightInfo,
  Passenger,
  PassengerPrivacyConfig,
  PricingInfo,
  RouteType,
} from '../types/airline';
import { formatCurrency, maskDocumentNumber, maskPhoneNumber, numberToVietnameseWords, parseCurrency } from './formatters';
import { buildTransferNote } from './documents';
import { computePriceBreakdown } from './payment';
import { AIRLINES } from '../data/airlines';
import { effectiveSegments, segmentLabel } from './segments';
import { itineraryAirlines, segmentAirline } from './itinerary';
import { passengerTitle, passengerTypeOf } from './passengers';

interface BuildCustomerEmailParams {
  mode: AppMode;
  airline: AirlineConfig;
  routeType: RouteType;
  flight: FlightInfo;
  passengers: Passenger[];
  pricing: PricingInfo;
  agency: AgencyConfig;
  passengerPrivacy?: PassengerPrivacyConfig;
  boardingPass?: BoardingPassInfo;
}

const EMAIL_MODE_LABELS: Record<AppMode, string> = {
  quote: 'BÁO GIÁ CHẶNG BAY',
  confirm: 'XÁC NHẬN ĐẶT VÉ',
  pnr: 'THÔNG TIN MÃ ĐẶT CHỖ (PNR)',
  eticket: 'VÉ ĐIỆN TỬ (E-TICKET)',
  boarding: 'THẺ LÊN MÁY BAY (BOARDING PASS)',
  invoice: 'HÓA ĐƠN THANH TOÁN',
};

export function buildCustomerEmailContent({
  mode,
  airline,
  routeType,
  flight,
  passengers,
  pricing,
  agency,
  passengerPrivacy = { showIdNumber: true, showPhone: true, maskSensitive: false },
  boardingPass,
}: BuildCustomerEmailParams): string {
  const isQuote = mode === 'quote';
  const isEticket = mode === 'eticket' || mode === 'boarding';
  const isBoarding = mode === 'boarding';
  const isIntl = routeType === 'international';

  const originCode = flight.originCode.trim().toUpperCase();
  const destCode = flight.destCode.trim().toUpperCase();
  const safePnr = flight.pnr.trim().toUpperCase() || 'PENDING';
  const docLabel = EMAIL_MODE_LABELS[mode];

  const agencyPrefix = agency.name.trim() ? `[${agency.name.trim()}] ` : '';
  const agencyDisplay = agency.name.trim() || 'Chúng tôi';
  const subject = isQuote
    ? `${agencyPrefix}Báo giá vé máy bay ${airline.name}: ${originCode} - ${destCode} (${flight.flightNo.toUpperCase()})`
    : `${agencyPrefix}${docLabel} ${airline.name}: ${originCode} - ${destCode} · PNR ${safePnr}`;

  const lines: string[] = [];

  lines.push(`Tiêu đề: ${subject}`);
  lines.push('');
  lines.push('Kính gửi Quý khách,');
  lines.push(
    isQuote
      ? `${agencyDisplay} xin trân trọng gửi Quý khách thông tin báo giá chặng bay dự kiến như sau:`
      : `${agencyDisplay} xin trân trọng gửi Quý khách thông tin chi tiết đặt chỗ & hướng dẫn thanh toán như sau:`,
  );
  lines.push('');

  // I. Flight info
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('1. THÔNG TIN CHUYẾN BAY');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  const segments = effectiveSegments(flight);
  const carriers = itineraryAirlines(segments, airline.code).map((code) => AIRLINES[code]);
  lines.push(
    `• Hãng khai thác: ${carriers
      .map((c) => `${c.name} (${c.iata} · Đầu số vé ${c.ticketPrefix})`)
      .join(', ')}`,
  );
  if (!isQuote) {
    lines.push(`• Mã đặt chỗ (PNR): ${safePnr}`);
    lines.push(`• Trạng thái: ${flight.status}`);
    lines.push(`• Thời hạn giữ chỗ: ${flight.timeLimit}`);
  }
  segments.forEach((segment, index) => {
    const from = segment.originCode.trim().toUpperCase();
    const to = segment.destCode.trim().toUpperCase();
    if (segments.length > 1) {
      lines.push('');
      lines.push(`${segmentLabel(index, segments.length).toUpperCase()} · ${AIRLINES[segmentAirline(segment, airline.code)].name}`);
    }
    lines.push(`• Hành trình: ${segment.originCity} (${from}) ✈ ${segment.destCity} (${to})`);
    lines.push(`• Ngày khởi hành: ${segment.date}`);
    lines.push(`• Giờ bay: ${segment.depTime} (${from}) → ${segment.arrTime} (${to}) · Thời gian bay: ${segment.duration}`);
    lines.push(`• Số hiệu chuyến bay: ${segment.flightNo.toUpperCase()} · Tàu bay: ${segment.aircraft || flight.aircraft}`);
    lines.push(`• Sân bay đi: ${segment.originAirport}`);
    lines.push(`• Sân bay đến: ${segment.destAirport}`);
    lines.push(`• Hạng ghế: ${segment.cabin}`);
    lines.push(`• Hành lý xách tay: ${segment.baggageCarry}`);
    lines.push(`• Hành lý ký gửi: ${segment.baggageChecked}`);
  });
  if (
    isBoarding ||
    (isEticket &&
      boardingPass &&
      (boardingPass.seatNumber.trim() ||
        boardingPass.boardingGate.trim() ||
        boardingPass.boardingTime.trim()))
  ) {
    lines.push(`• Số ghế (Seat): ${boardingPass?.seatNumber.trim().toUpperCase() || '---'}`);
    lines.push(`• Cửa ra tàu bay (Gate): ${boardingPass?.boardingGate.trim().toUpperCase() || '---'}`);
    lines.push(`• Giờ lên máy bay (Boarding): ${boardingPass?.boardingTime.trim() || '---'}`);
  }
  lines.push('');

  // II. Passengers
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`2. THÔNG TIN HÀNH KHÁCH (${passengers.length} hành khách · ${isIntl ? 'Quốc tế' : 'Nội địa'})`);
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  if (isQuote) {
    lines.push(
      `• Số lượng dự kiến: ${[
        pricing.adultCount > 0 ? `${pricing.adultCount} Người lớn` : '',
        pricing.childCount > 0 ? `${pricing.childCount} Trẻ em` : '',
        pricing.infantCount > 0 ? `${pricing.infantCount} Em bé` : '',
      ].filter(Boolean).join(', ') || `${passengers.length} hành khách`} (Báo giá tham khảo, chưa giữ chỗ)`,
    );
  } else {
    passengers.forEach((p, idx) => {
      const title = passengerTitle(p, flight.date);
      const type = passengerTypeOf(p, flight.date);
      const typeLabel = type === 'child' ? 'Trẻ em' : type === 'infant' ? 'Em bé' : 'Người lớn';
      const parts: string[] = [];
      if (p.dob.trim()) {
        parts.push(`NS: ${p.dob.trim()}`);
      }

      if (passengerPrivacy.showIdNumber) {
        if (isIntl) {
          const rawPassport = p.passportNumber.trim().toUpperCase();
          if (rawPassport) {
            const passportDisplay = passengerPrivacy.maskSensitive
              ? maskDocumentNumber(rawPassport)
              : rawPassport;
            const expirySuffix = p.passportExpiry.trim() ? ` (HSD: ${p.passportExpiry.trim()})` : '';
            parts.push(`Hộ chiếu: ${passportDisplay}${expirySuffix}`);
          }
        } else {
          const rawId = p.idNumber.trim();
          if (rawId) {
            const idDisplay = passengerPrivacy.maskSensitive ? maskDocumentNumber(rawId) : rawId;
            parts.push(`CCCD: ${idDisplay}`);
          }
        }
      }

      if (passengerPrivacy.showPhone && p.phone.trim()) {
        const phoneDisplay = passengerPrivacy.maskSensitive
          ? maskPhoneNumber(p.phone)
          : p.phone.trim();
        parts.push(`SĐT: ${phoneDisplay}`);
      }

      if (isEticket && p.ticketNumber.trim()) {
        parts.push(`Số vé: ${p.ticketNumber.trim()}`);
      }

      const suffix = parts.length > 0 ? ` | ${parts.join(' | ')}` : '';
      lines.push(`${idx + 1}. ${title} ${p.name.toUpperCase()} (${p.gender} · ${typeLabel})${suffix}`);
    });
  }
  lines.push('');

  // III. Pricing & Add-ons
  const {
    adultUnitPrice,
    childUnitPrice,
    adultTotal,
    childTotal,
    serviceFee,
    addOns: addOnsTotal,
    discount: discountAmount,
    finalPrice,
  } = computePriceBreakdown(pricing);
  const selectedAddOns = pricing.addOns.filter((item) => item.selected && item.quantity > 0);
  const promoCode = pricing.promoCode.trim().toUpperCase();

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('3. CHI TIẾT GIÁ VÉ & DỊCH VỤ GIA TĂNG');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  if (pricing.showPrice) {
    // Same lines as the ticket: a unit price alone hid the passenger count from the customer.
    if (pricing.adultCount > 0) {
      lines.push(`• Người lớn ×${pricing.adultCount}: ${formatCurrency(adultTotal)} VNĐ (${formatCurrency(adultUnitPrice)} VNĐ/khách, đã gồm thuế, phí)`);
    }
    if (pricing.childCount > 0) {
      lines.push(`• Trẻ em ×${pricing.childCount} (70%): ${formatCurrency(childTotal)} VNĐ (${formatCurrency(childUnitPrice)} VNĐ/khách)`);
    }
    if (pricing.infantCount > 0) lines.push(`• Em bé ×${pricing.infantCount}: Miễn phí`);
    if (serviceFee > 0) {
      lines.push(`• Phí dịch vụ xuất vé: +${formatCurrency(serviceFee)} VNĐ`);
    }
    if (selectedAddOns.length > 0) {
      lines.push(`• Dịch vụ gia tăng (${selectedAddOns.length}): +${formatCurrency(addOnsTotal)} VNĐ`);
      selectedAddOns.forEach((item) => {
        const lineTotal = parseCurrency(item.unitPrice) * item.quantity;
        const qtySuffix = item.quantity > 1 ? ` (×${item.quantity})` : '';
        lines.push(`   - ${item.name}${qtySuffix}: +${formatCurrency(lineTotal)} VNĐ`);
      });
    }
    if (discountAmount > 0) {
      lines.push(
        promoCode
          ? `• Ưu đãi áp mã (${promoCode}): -${formatCurrency(discountAmount)} VNĐ`
          : `• Ưu đãi giảm giá: -${formatCurrency(discountAmount)} VNĐ`,
      );
    }
    lines.push(`=> TỔNG THANH TOÁN: ${formatCurrency(finalPrice)} VNĐ (${numberToVietnameseWords(finalPrice)})`);
  } else {
    lines.push('• Giá vé: Đã thỏa thuận trực tiếp cùng Quý khách.');
    if (selectedAddOns.length > 0) {
      lines.push(
        `• Dịch vụ gia tăng đi kèm: ${selectedAddOns
          .map((item) => `${item.name}${item.quantity > 1 ? ` ×${item.quantity}` : ''}`)
          .join(', ')}`,
      );
    }
  }
  lines.push('');

  // IV. Agency Bank Account Info
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('4. THÔNG TIN CHUYỂN KHOẢN ĐẠI LÝ');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  if (agency.bankName.trim() || agency.bankAccountNumber.trim()) {
    if (agency.bankName.trim()) lines.push(`• Ngân hàng: ${agency.bankName.trim()}`);
    if (agency.bankAccountNumber.trim()) lines.push(`• Số tài khoản: ${agency.bankAccountNumber.trim()}`);
    if (agency.bankAccountHolder.trim()) lines.push(`• Chủ tài khoản: ${agency.bankAccountHolder.trim()}`);
  } else {
    lines.push('• Tài khoản ngân hàng: Vui lòng liên hệ trực tiếp để nhận thông tin chuyển khoản.');
  }
  lines.push(
    `• Nội dung chuyển khoản: ${buildTransferNote(flight.pnr, originCode, destCode, flight.flightNo, isQuote)}`,
  );
  lines.push('');

  // V. Check-in notices & closing
  lines.push('Lưu ý làm thủ tục:');
  lines.push(
    '• Quý khách vui lòng có mặt tại sân bay trước giờ khởi hành 90–120 phút (nội địa) và 180 phút (quốc tế).',
  );
  lines.push(
    '• Mang theo giấy tờ tùy thân hợp lệ: CCCD / VNeID mức 2 (nội địa) hoặc Hộ chiếu bản gốc còn hạn trên 6 tháng (quốc tế).',
  );
  lines.push(
    '• Vui lòng kiểm tra kỹ họ tên hành khách, hành trình và ngày giờ bay trước khi xác nhận xuất vé.',
  );
  lines.push('');
  lines.push('Trân trọng cảm ơn Quý khách đã tin tưởng sử dụng dịch vụ!');
  if (agency.name.trim()) lines.push(agency.name.trim());
  if (agency.phone.trim()) lines.push(`Hotline / Zalo hỗ trợ: ${agency.phone.trim()}`);

  return lines.join('\n');
}
