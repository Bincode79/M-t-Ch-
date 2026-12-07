import {
  TICKET_PREVIEW_WIDTH_MAX_PX,
  TICKET_PREVIEW_WIDTH_MIN_PX,
  TICKET_PREVIEW_ZOOM_DEFAULT,
  TICKET_PREVIEW_ZOOM_MAX,
  TICKET_PREVIEW_ZOOM_MIN,
} from '../constants/ticketLayout';

export type TicketPreviewFitMode = 'auto' | 'manual';

export function clampPreviewLayoutWidth(widthPx: number): number {
  return Math.round(
    Math.min(TICKET_PREVIEW_WIDTH_MAX_PX, Math.max(TICKET_PREVIEW_WIDTH_MIN_PX, widthPx)),
  );
}

export function clampManualPreviewZoom(scale: number): number {
  return Math.min(TICKET_PREVIEW_ZOOM_MAX, Math.max(TICKET_PREVIEW_ZOOM_MIN, scale));
}

export function zoomPercentToScale(percent: number): number {
  return clampManualPreviewZoom(percent / 100);
}

export function zoomScaleToPercent(scale: number): number {
  return Math.round(clampManualPreviewZoom(scale) * 100);
}

export function computePreviewDisplayScale(options: {
  fitMode: TicketPreviewFitMode;
  layoutWidthPx: number;
  manualZoomScale: number;
  availableWidthPx: number;
}): number {
  const { fitMode, layoutWidthPx, manualZoomScale, availableWidthPx } = options;
  if (layoutWidthPx <= 0) return 1;

  if (fitMode === 'auto') {
    if (availableWidthPx <= 0) return TICKET_PREVIEW_ZOOM_DEFAULT;
    const fitScale = availableWidthPx / layoutWidthPx;
    return Math.min(fitScale, TICKET_PREVIEW_ZOOM_MAX);
  }

  return clampManualPreviewZoom(manualZoomScale);
}

/**
 * Painted size of the preview stage after a uniform scale.
 * The stage element must be exactly this box, with the ticket scaled from
 * the top-left corner. Center it with auto margins — not flexbox centering —
 * so a stage wider than the frame stays reachable by scrolling from the left.
 */
export function computePreviewStageSize(
  layoutWidthPx: number,
  layoutHeightPx: number,
  scale: number,
): { widthPx: number; heightPx: number } {
  const safeScale = scale > 0 && Number.isFinite(scale) ? scale : 1;
  return {
    widthPx: Math.ceil(Math.max(0, layoutWidthPx) * safeScale),
    heightPx: Math.ceil(Math.max(0, layoutHeightPx) * safeScale),
  };
}

export const TICKET_PREVIEW_ZOOM_STEP_PERCENT = 5;

export function bumpZoomPercent(currentPercent: number, deltaPercent: number): number {
  const next = currentPercent + deltaPercent;
  return zoomScaleToPercent(next / 100);
}