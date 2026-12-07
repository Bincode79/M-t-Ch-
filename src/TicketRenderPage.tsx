// Ticket-only page opened by the server's headless browser (Telegram bot). It draws the same
// TicketPreviewCard at the export width and exports with the web's own PNG/PDF code.
import React, { useEffect, useRef, useState } from 'react';
import { TicketPreviewCard } from './components/TicketPreviewCard';
import { TICKET_EXPORT_WIDTH_PX } from './constants/ticketLayout';
import { AIRLINES } from './data/airlines';
import { captureTicketElement } from './utils/ticketCapture';
import type { TicketRenderPayload } from './utils/telegramFormat';

declare global {
  interface Window {
    __ticketReady?: boolean;
    __ticketError?: string;
    __exportTicket?: (kind: 'png' | 'pdf') => Promise<string>;
  }
}

export const TicketRenderPage: React.FC<{ token: string }> = ({ token }) => {
  const [payload, setPayload] = useState<TicketRenderPayload | null>(null);
  const captureRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch(`/api/telegram/render/${encodeURIComponent(token)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((data: TicketRenderPayload) => setPayload(data))
      .catch((err: unknown) => {
        window.__ticketError = err instanceof Error ? err.message : String(err);
      });
  }, [token]);

  useEffect(() => {
    if (!payload) return;
    const airline = AIRLINES[payload.booking.airlineCode];
    window.__exportTicket = async (kind) => {
      const card = captureRef.current;
      if (!card) throw new Error('Không tìm thấy khung phiếu');
      const canvas = await captureTicketElement(card);
      if (kind === 'png') return canvas.toDataURL('image/png').split(',')[1];
      const { buildTicketPdf } = await import('./utils/pdfExport');
      const { pdf } = buildTicketPdf({
        cardCanvas: canvas,
        airline,
        mode: payload.mode,
        pnr: payload.booking.flight.pnr,
        agency: payload.agency,
      });
      return pdf.output('datauristring').split(',')[1];
    };
    window.__ticketReady = true;
  }, [payload]);

  if (!payload) return null;
  const { booking } = payload;
  return (
    <div style={{ width: `${TICKET_EXPORT_WIDTH_PX}px`, backgroundColor: '#FFFFFF' }}>
      <TicketPreviewCard
        captureRef={captureRef}
        mode={payload.mode}
        airline={AIRLINES[booking.airlineCode]}
        routeType={booking.routeType}
        flight={booking.flight}
        passengers={booking.passengers}
        pricing={{ ...booking.pricing, showPrice: payload.showPrice }}
        agency={payload.agency}
        boardingPass={booking.boardingPass}
      />
    </div>
  );
};
