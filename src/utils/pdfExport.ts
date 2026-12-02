import { jsPDF } from 'jspdf';
import { AgencyConfig, AirlineConfig, AppMode } from '../types/airline';

const DOC_MODE_TITLES: Record<AppMode, string> = {
  quote: 'Phiếu báo giá chặng bay',
  confirm: 'Phiếu xác nhận đặt vé',
  pnr: 'Phiếu thông tin mã đặt chỗ',
  eticket: 'Vé điện tử (E-Ticket)',
  boarding: 'Thẻ lên máy bay (Boarding Pass)',
  invoice: 'Hóa đơn thanh toán',
};

function formatIssueDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}

function renderFormalFooterImage(options: {
  agency: AgencyConfig;
  airline: AirlineConfig;
  mode: AppMode;
  pnr: string;
  issueTimestamp: string;
  pageNum: number;
  totalPages: number;
}): string {
  const widthPx = 1820; // 182 mm @ 10 px/mm (~254 DPI)
  const heightPx = 110; // 11 mm
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return '';
  }

  // Crisp white page background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Subtle 1px hairline divider at top of footer
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 4, widthPx, 2);

  // Brand accent marker on left edge of divider
  ctx.fillStyle = options.airline.primary;
  ctx.fillRect(0, 4, 140, 3);

  const safePnr = options.pnr.trim().toUpperCase() || 'PENDING';
  const docLabel = DOC_MODE_TITLES[options.mode];
  const pageSuffix = options.totalPages > 1 ? ` · Trang ${options.pageNum}/${options.totalPages}` : '';

  // Left column: Agency & Airline reference
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 24px "Be Vietnam Pro", "Inter", -apple-system, sans-serif';
  ctx.fillText(options.agency.name, 0, 22);

  ctx.fillStyle = '#475569';
  ctx.font = '500 20px "Be Vietnam Pro", "Inter", -apple-system, sans-serif';
  ctx.fillText(
    `Hotline: ${options.agency.phone} · ${options.airline.name} (${options.airline.iata} · ${options.airline.ticketPrefix}) · PNR: ${safePnr}`,
    0,
    56,
  );

  // Right column: Formal document type & issue date/time
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 22px "Be Vietnam Pro", "Inter", -apple-system, sans-serif';
  ctx.fillText(`${docLabel}${pageSuffix}`, widthPx, 22);

  ctx.fillStyle = '#475569';
  ctx.font = '500 20px "Be Vietnam Pro", "Inter", -apple-system, sans-serif';
  ctx.fillText(`Ngày xuất phiếu: ${options.issueTimestamp}`, widthPx, 56);

  return canvas.toDataURL('image/png');
}

export interface ExportTicketPdfParams {
  cardCanvas: HTMLCanvasElement;
  airline: AirlineConfig;
  mode: AppMode;
  pnr: string;
  agency: AgencyConfig;
}

export function exportTicketToPdf({
  cardCanvas,
  airline,
  mode,
  pnr,
  agency,
}: ExportTicketPdfParams): string {
  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const marginXMm = 14;
  const marginTopMm = 14;
  const marginBottomMm = 12;
  const footerWidthMm = pageWidthMm - marginXMm * 2; // 182 mm
  const footerHeightMm = 11;
  const footerGapMm = 5;
  const maxCardHeightMm =
    pageHeightMm - marginTopMm - marginBottomMm - footerHeightMm - footerGapMm; // 255 mm

  const defaultCardWidthMm = 142;
  const naturalHeightMm = (cardCanvas.height / cardCanvas.width) * defaultCardWidthMm;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const issueTimestamp = formatIssueDateTime(new Date());
  const safePnr = pnr.trim().toUpperCase() || 'VE';
  const fileName = `AgentDesk_${airline.code}_${safePnr}.pdf`;

  const stampFooter = (pageNum: number, totalPages: number) => {
    const footerDataUrl = renderFormalFooterImage({
      agency,
      airline,
      mode,
      pnr: safePnr,
      issueTimestamp,
      pageNum,
      totalPages,
    });
    if (footerDataUrl) {
      const footerY = pageHeightMm - marginBottomMm - footerHeightMm;
      pdf.addImage(footerDataUrl, 'PNG', marginXMm, footerY, footerWidthMm, footerHeightMm);
    }
  };

  // Single-page fit when natural height fits cleanly or stays >= 70% readable scale
  const scaleToFit = maxCardHeightMm / naturalHeightMm;
  if (naturalHeightMm <= maxCardHeightMm || scaleToFit >= 0.7) {
    const appliedScale = Math.min(1, scaleToFit);
    const renderWidthMm = defaultCardWidthMm * appliedScale;
    const renderHeightMm = naturalHeightMm * appliedScale;
    const xMm = (pageWidthMm - renderWidthMm) / 2;
    const availableAreaHeight = pageHeightMm - marginBottomMm - footerHeightMm - footerGapMm - marginTopMm;
    const yMm = marginTopMm + Math.max(0, (availableAreaHeight - renderHeightMm) * 0.35);

    const cardImgData = cardCanvas.toDataURL('image/png');
    pdf.addImage(cardImgData, 'PNG', xMm, yMm, renderWidthMm, renderHeightMm, undefined, 'FAST');
    stampFooter(1, 1);
  } else {
    // Multi-page slice for very large passenger groups
    const pxPerMm = cardCanvas.width / defaultCardWidthMm;
    const sliceHeightPx = Math.floor(maxCardHeightMm * pxPerMm);
    const totalPages = Math.ceil(cardCanvas.height / sliceHeightPx);
    const xMm = (pageWidthMm - defaultCardWidthMm) / 2;

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      if (pageIdx > 0) {
        pdf.addPage('a4', 'portrait');
      }
      const srcY = pageIdx * sliceHeightPx;
      const currentSlicePx = Math.min(sliceHeightPx, cardCanvas.height - srcY);
      const currentSliceMm = currentSlicePx / pxPerMm;

      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = cardCanvas.width;
      sliceCanvas.height = currentSlicePx;
      const sliceCtx = sliceCanvas.getContext('2d');
      if (sliceCtx) {
        sliceCtx.fillStyle = '#FFFFFF';
        sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        sliceCtx.drawImage(
          cardCanvas,
          0,
          srcY,
          cardCanvas.width,
          currentSlicePx,
          0,
          0,
          cardCanvas.width,
          currentSlicePx,
        );
        const sliceDataUrl = sliceCanvas.toDataURL('image/png');
        pdf.addImage(
          sliceDataUrl,
          'PNG',
          xMm,
          marginTopMm,
          defaultCardWidthMm,
          currentSliceMm,
          undefined,
          'FAST',
        );
      }
      stampFooter(pageIdx + 1, totalPages);
    }
  }

  pdf.save(fileName);
  return fileName;
}
