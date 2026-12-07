import { AgencyConfig, AppMode, FlightInfo, Passenger } from '../types/airline';
import { INITIAL_FLIGHT_INFO, INITIAL_PASSENGERS } from '../data/airlines';

const pad = (n: number) => String(n).padStart(2, '0');

/** dd/MM/yyyy (always zero-padded). */
export function formatDateVN(d: Date): string {
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** HH:mm dd/MM/yyyy */
export function formatDateTimeVN(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${formatDateVN(d)}`;
}

const DOC_PREFIX: Record<AppMode, string> = {
  quote: 'BG',
  confirm: 'XN',
  pnr: 'MDC',
  eticket: 'VE',
  boarding: 'TLMB',
  invoice: 'HD',
};

/** Document number such as VE-20261202-D3C6W6. Quotes have no PNR yet, so they use the issue time. */
export function buildDocNumber(mode: AppMode, pnr: string, d: Date): string {
  const day = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const cleanPnr = pnr.trim().toUpperCase();
  const suffix = mode !== 'quote' && cleanPnr ? cleanPnr : `${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${DOC_PREFIX[mode]}-${day}-${suffix}`;
}

/** Internal reference number printed on every slip so desk staff can look up a ticket
 *  without asking the customer for the airline PNR. Format: AD-YYYYMMDD-XXXXXX. */
export function buildInternalRef(d: Date): string {
  const day = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const seq = Math.floor(Math.random() * 900000 + 100000).toString();
  return `AD-${day}-${seq}`;
}

/** Shared unsigned bank-transfer memo used consistently on invoices and emails. */
export function buildTransferNote(
  pnr: string,
  originCode = '',
  destCode = '',
  flightNo = '',
  isQuote = false,
): string {
  const route = `${originCode.trim().toUpperCase()}${destCode.trim().toUpperCase()}`;
  const ref = isQuote ? flightNo.trim().toUpperCase() : pnr.trim().toUpperCase();
  return ['TT VE', route, ref].filter(Boolean).join(' ');
}

export interface FareRuleSummary {
  refund: string;
  change: string;
  nameChange: string;
}

/** Concise fare-rule expectations derived from cabin class name. */
export function summarizeFareRules(cabin: string): FareRuleSummary {
  const upper = (cabin || '').toUpperCase();
  if (/BUSINESS|THƯƠNG GIA|SKYBOSS/.test(upper)) {
    return {
      refund: 'Hỗ trợ hoàn vé (thu phí theo quy định hạng Thương gia / SkyBoss)',
      change: 'Đổi ngày/giờ bay linh hoạt (phí ưu đãi hoặc miễn phí + chênh lệch)',
      nameChange: 'Hỗ trợ điều chỉnh theo chính sách hãng trước giờ bay',
    };
  }
  if (/FLEX|LINH HOẠT/.test(upper)) {
    return {
      refund: 'Được phép hoàn vé có thu phí theo quy định hạng Linh hoạt',
      change: 'Được đổi ngày/giờ bay (phí đổi + chênh lệch giá nếu có)',
      nameChange: 'Kiểm tra kỹ họ tên; đổi tên có thu phí theo quy định hãng',
    };
  }
  if (/DELUXE|TIÊU CHUẨN|SMART|LITE/.test(upper)) {
    return {
      refund: 'Hạn chế hoàn vé (hoặc bảo lưu định danh tùy chính sách từng hãng)',
      change: 'Đổi chuyến/ngày bay mất phí đổi + chênh lệch giá vé tại thời điểm đổi',
      nameChange: 'Hạn chế đổi tên; vui lòng đối chiếu đúng từng ký tự theo CCCD/Hộ chiếu',
    };
  }
  return {
    refund: 'Vé khuyến mãi / tiết kiệm: không hoàn hủy sau khi xuất vé',
    change: 'Đổi ngày/chặng áp dụng phí đổi cao + chênh lệch giá (tùy hạng vé)',
    nameChange: 'Không hỗ trợ đổi tên; kiểm tra chính xác họ tên trước khi xuất vé',
  };
}
