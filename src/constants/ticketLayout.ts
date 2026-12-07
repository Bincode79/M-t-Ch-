/** Layout width for PNG / Zalo (html2canvas source). */
/**
 * Width of every exported image (copy, PNG, PDF, share, Telegram), chosen for phones: at 460px a round trip
 * is about three times taller than wide and cannot be seen whole; at 820px the text is too small to read.
 */
export const TICKET_EXPORT_WIDTH_PX = 600;
/** PNG raster density multiplier (independent of on-screen preview zoom). */
export const TICKET_EXPORT_CANVAS_SCALE = 3;

export const TICKET_PREVIEW_WIDTH_MIN_PX = 460;
export const TICKET_PREVIEW_WIDTH_MAX_PX = 900;
export const TICKET_PREVIEW_WIDTH_DEFAULT_PX = 700;

/** Manual display zoom bounds (70%–150%). Auto-fit may go below 70% on narrow viewports. */
export const TICKET_PREVIEW_ZOOM_MIN = 0.7;
export const TICKET_PREVIEW_ZOOM_MAX = 1.5;
export const TICKET_PREVIEW_ZOOM_DEFAULT = 1;

/** TicketPreviewCard @container switches near this inner width. */
export const TICKET_LAYOUT_BREAK_PX = 520;

/** @deprecated Use TICKET_PREVIEW_WIDTH_MAX_PX — kept for wide-layout reference in docs. */
export const TICKET_PREVIEW_WIDE_PX = 820;