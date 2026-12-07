// Rasterises the ticket element exactly as the export buttons do (html2canvas, 3x).
import { TICKET_EXPORT_CANVAS_SCALE } from '../constants/ticketLayout';

/** Waits for fonts and images, then draws the element. The caller sets the export width first. */
export async function captureTicketElement(card: HTMLElement): Promise<HTMLCanvasElement> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => undefined);
  }
  const images = Array.from(card.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        });
      }
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
      }
    }),
  );
  const { default: html2canvas } = await import('html2canvas');
  return html2canvas(card, {
    scale: TICKET_EXPORT_CANVAS_SCALE,
    useCORS: true,
    backgroundColor: '#FFFFFF',
    logging: false,
  });
}
