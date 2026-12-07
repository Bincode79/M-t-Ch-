import React from 'react';
import { Maximize2, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import {
  TICKET_EXPORT_WIDTH_PX,
  TICKET_PREVIEW_WIDTH_MAX_PX,
  TICKET_PREVIEW_WIDTH_MIN_PX,
} from '../constants/ticketLayout';
import {
  TICKET_PREVIEW_ZOOM_STEP_PERCENT,
  TicketPreviewFitMode,
  bumpZoomPercent,
  clampPreviewLayoutWidth,
  zoomScaleToPercent,
} from '../utils/ticketPreviewLayout';

const WIDTH_PRESETS = [460, 600, 700, 900] as const;

interface TicketPreviewControlsProps {
  layoutWidthPx: number;
  onLayoutWidthChange: (widthPx: number) => void;
  zoomPercent: number;
  onZoomPercentChange: (percent: number) => void;
  fitMode: TicketPreviewFitMode;
  onFitModeChange: (mode: TicketPreviewFitMode) => void;
  displayScale: number;
}

export const TicketPreviewControls: React.FC<TicketPreviewControlsProps> = ({
  layoutWidthPx,
  onLayoutWidthChange,
  zoomPercent,
  onZoomPercentChange,
  fitMode,
  onFitModeChange,
  displayScale,
}) => {
  const effectiveZoomPercent =
    fitMode === 'auto' ? zoomScaleToPercent(displayScale) : zoomPercent;

  const setManualZoomPercent = (percent: number) => {
    onFitModeChange('manual');
    onZoomPercentChange(zoomScaleToPercent(percent / 100));
  };

  const handleWidthInput = (raw: number) => {
    onLayoutWidthChange(clampPreviewLayoutWidth(raw));
  };

  return (
    <div className="bg-white rounded-[6px] border border-[#E4DFD4] px-3 py-2.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="form-title whitespace-nowrap">Xem trước phiếu</span>
        <span className="text-xs text-[#6B655C] font-tabular">
          Hiển thị {layoutWidthPx}px · {Math.round(displayScale * 100)}% · Xuất PNG {TICKET_EXPORT_WIDTH_PX}px
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label htmlFor="ticket-preview-width" className="text-xs font-semibold text-[#44403C] shrink-0">
            Chiều rộng phiếu
          </label>
          <span className="text-xs font-tabular font-semibold text-[#1C1917]">{layoutWidthPx}px</span>
          <div className="flex flex-wrap gap-1 ml-auto">
            {WIDTH_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={layoutWidthPx === preset}
                className={`btn btn-sm ${layoutWidthPx === preset ? 'btn-chip-on' : 'btn-secondary'}`}
                onClick={() => handleWidthInput(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
        <input
          id="ticket-preview-width"
          type="range"
          min={TICKET_PREVIEW_WIDTH_MIN_PX}
          max={TICKET_PREVIEW_WIDTH_MAX_PX}
          step={10}
          value={layoutWidthPx}
          onChange={(e) => handleWidthInput(Number(e.target.value))}
          className="w-full accent-[var(--brand-primary)]"
          aria-valuemin={TICKET_PREVIEW_WIDTH_MIN_PX}
          aria-valuemax={TICKET_PREVIEW_WIDTH_MAX_PX}
          aria-valuenow={layoutWidthPx}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label htmlFor="ticket-preview-zoom" className="text-xs font-semibold text-[#44403C] shrink-0">
            Tỷ lệ hiển thị
          </label>
          <span className="text-xs font-tabular font-semibold text-[#1C1917]">{effectiveZoomPercent}%</span>
          {fitMode === 'auto' && (
            <span className="text-xs text-[#1D4ED8] font-medium">(Tự động vừa khung)</span>
          )}
        </div>
        <input
          id="ticket-preview-zoom"
          type="range"
          min={70}
          max={150}
          step={TICKET_PREVIEW_ZOOM_STEP_PERCENT}
          value={effectiveZoomPercent}
          disabled={fitMode === 'auto'}
          onChange={(e) => setManualZoomPercent(Number(e.target.value))}
          className="w-full accent-[var(--brand-primary)] disabled:opacity-50"
          aria-valuemin={70}
          aria-valuemax={150}
          aria-valuenow={effectiveZoomPercent}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            aria-label="Thu nhỏ hiển thị"
            onClick={() =>
              setManualZoomPercent(
                bumpZoomPercent(effectiveZoomPercent, -TICKET_PREVIEW_ZOOM_STEP_PERCENT),
              )
            }
          >
            <ZoomOut className="w-4 h-4" />
            <span>Thu nhỏ</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            aria-label="Phóng to hiển thị"
            onClick={() =>
              setManualZoomPercent(
                bumpZoomPercent(effectiveZoomPercent, TICKET_PREVIEW_ZOOM_STEP_PERCENT),
              )
            }
          >
            <ZoomIn className="w-4 h-4" />
            <span>Phóng to</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              onFitModeChange('manual');
              onZoomPercentChange(100);
            }}
          >
            <RotateCcw className="w-4 h-4" />
            <span>100%</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm ${fitMode === 'auto' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={fitMode === 'auto'}
            onClick={() => onFitModeChange('auto')}
          >
            <Maximize2 className="w-4 h-4" />
            <span>Vừa khung</span>
          </button>
        </div>
      </div>

      <p className="text-xs text-[#6B655C] leading-snug m-0">
        Chiều rộng và tỷ lệ chỉ ảnh hưởng màn hình. File PNG ({TICKET_EXPORT_WIDTH_PX}px, độ phân giải ×3) và khổ PDF
        A4 không đổi khi bạn phóng to hay thu nhỏ xem trước.
      </p>
    </div>
  );
};