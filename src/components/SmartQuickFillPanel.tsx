import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  MessageSquareText,
  FileText,
  Upload,
  X,
} from 'lucide-react';
import { AIRLINE_ORDER, SAMPLE_GDS_TEXT } from '../data/airlines';
import {
  AirlineCode,
  SmartQuickFillSummary,
} from '../types/airline';
import { AccChevron, accHeadClick } from './Accordion';

export interface PastedImageAsset {
  mimeType: string;
  data: string;
  previewUrl: string;
  name: string;
  qrText?: string;
}

interface SmartQuickFillPanelProps {
  rawPaste: string;
  onRawPasteChange: (val: string) => void;
  pastedImage: PastedImageAsset | null;
  onImageSelected: (asset: PastedImageAsset | null, autoRun?: boolean) => void;
  onImageError?: (message: string) => void;
  onAnalyze: (overrideText?: string, overrideImage?: PastedImageAsset | null) => void;
  onLoadSampleGds: (code: AirlineCode) => void;
  isAnalyzing: boolean;
  parseStatus: string;
  parseError: string | null;
  lastSummary: SmartQuickFillSummary | null;
  isDetailedFormOpen: boolean;
  onToggleDetailedForm: () => void;
  onGoToPreview: () => void;
  /** Mã hãng hiện tại */
  fallbackAirline: AirlineCode;
  compactSummary: {
    airlineName: string;
    pnr: string;
    routeLabel: string;
    passengerCount: number;
    totalFormatted: string;
  };
}

export const ZALO_CHAT_SAMPLE =
  'Đặt 2 vé VN930 ngày 25/12 LPQ-HAN 19:25-20:30, khách DO THI HOE 12/05/1988 CCCD 001188012345 SĐT 0912345678, giá 4tr250 giảm 250k';

const SUPPORTED_SERVER_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function isImageFileLike(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  if (!file.type && /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(file.name)) return true;
  return false;
}

async function detectQrPayloadFromImage(source: HTMLImageElement): Promise<string | undefined> {
  try {
    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (img: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;
    if (!DetectorCtor) return undefined;
    const detector = new DetectorCtor({ formats: ['qr_code'] });
    const hits = await detector.detect(source);
    const val = hits.find((item) => typeof item.rawValue === 'string' && item.rawValue.trim())?.rawValue?.trim();
    return val || undefined;
  } catch {
    return undefined;
  }
}

async function fileToCompressedImageAsset(file: File): Promise<PastedImageAsset> {
  if (file.size === 0) {
    throw new Error('Tệp ảnh rỗng hoặc không đọc được.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh'));
    reader.readAsDataURL(file);
  });

  const normalizedMime = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();

  // Downscale only oversized images using a pixel budget so tall mobile booking screenshots keep legible width
  return new Promise<PastedImageAsset>((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      const qrText = await detectQrPayloadFromImage(img);
      const maxLongEdge = 3200;
      const maxPixels = 3_200_000;
      const pixelCount = Math.max(1, img.width * img.height);
      const edgeScale = maxLongEdge / Math.max(img.width, img.height);
      const areaScale = Math.sqrt(maxPixels / pixelCount);
      const scale = Math.min(1, edgeScale, areaScale);
      const serverSafeMime = SUPPORTED_SERVER_IMAGE_MIMES.has(normalizedMime);

      if (scale === 1 && serverSafeMime && rawDataUrl.length < 4 * 1024 * 1024) {
        const [, base64 = ''] = rawDataUrl.split(',');
        resolve({
          mimeType: normalizedMime,
          data: base64,
          previewUrl: rawDataUrl,
          name: file.name || 'anh-dan.png',
          qrText,
        });
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        if (!serverSafeMime) {
          reject(new Error('Trình duyệt không thể chuyển đổi ảnh này sang JPG.'));
          return;
        }
        const [, base64 = ''] = rawDataUrl.split(',');
        resolve({
          mimeType: normalizedMime,
          data: base64,
          previewUrl: rawDataUrl,
          name: file.name || 'anh-dan.png',
          qrText,
        });
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outMime = 'image/jpeg';
      let quality = 0.88;
      let outUrl = canvas.toDataURL(outMime, quality);
      // Keep base64 safely under the 10MB server limit even on high-res complex documents
      while (outUrl.length > 9 * 1024 * 1024 && quality > 0.5) {
        quality -= 0.14;
        outUrl = canvas.toDataURL(outMime, quality);
      }
      const [, base64 = ''] = outUrl.split(',');
      resolve({
        mimeType: outMime,
        data: base64,
        previewUrl: outUrl,
        name: file.name || 'anh-dan.jpg',
        qrText,
      });
    };
    img.onerror = () => {
      if (SUPPORTED_SERVER_IMAGE_MIMES.has(normalizedMime)) {
        const [, base64 = ''] = rawDataUrl.split(',');
        if (base64) {
          resolve({
            mimeType: normalizedMime,
            data: base64,
            previewUrl: rawDataUrl,
            name: file.name || 'anh-dan.png',
          });
          return;
        }
      }
      reject(new Error('Định dạng ảnh không được hỗ trợ hoặc tệp bị hỏng. Vui lòng dùng PNG, JPG hoặc WEBP.'));
    };
    img.src = rawDataUrl;
  });
}

export const SmartQuickFillPanel: React.FC<SmartQuickFillPanelProps> = ({
  rawPaste,
  onRawPasteChange,
  pastedImage,
  onImageSelected,
  onImageError,
  onAnalyze,
  onLoadSampleGds,
  isAnalyzing,
  parseStatus,
  parseError,
  lastSummary,
  isDetailedFormOpen,
  onToggleDetailedForm,
  onGoToPreview,
  compactSummary,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const handleImageFile = useCallback(
    async (file: File, autoRun = true) => {
      if (!isImageFileLike(file)) {
        onImageError?.('Vui lòng chọn hoặc thả tệp ảnh hợp lệ (PNG, JPG, WEBP).');
        return;
      }
      try {
        const asset = await fileToCompressedImageAsset(file);
        onImageSelected(asset, autoRun);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể xử lý ảnh đã chọn. Vui lòng thử ảnh PNG, JPG hoặc WEBP.';
        onImageError?.(msg);
      }
    },
    [onImageError, onImageSelected],
  );

  const handlePaste = async (e: React.ClipboardEvent<HTMLElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    const imgFileFromFiles = Array.from(e.clipboardData?.files || []).find((f) => isImageFileLike(f));
    const file = imgItem?.getAsFile() || imgFileFromFiles;
    if (file) {
      e.preventDefault();
      await handleImageFile(file, true);
    }
  };

  // Allow Ctrl+V / Cmd+V pasting of an image anywhere on the page (not only inside the textarea)
  useEffect(() => {
    const handleWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && containerRef.current?.contains(target)) {
        return;
      }
      if (target && target.closest('input, textarea, [contenteditable="true"]')) {
        return;
      }
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((item) => item.type.startsWith('image/'));
      const file =
        imgItem?.getAsFile() ||
        Array.from(e.clipboardData?.files || []).find((f) => isImageFileLike(f));
      if (file) {
        e.preventDefault();
        setCollapsed(false);
        void handleImageFile(file, true);
      }
    };
    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [handleImageFile]);

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;
    const imgFile = files.find((f) => isImageFileLike(f));
    if (imgFile) {
      await handleImageFile(imgFile, true);
    } else {
      onImageError?.('Tệp vừa thả không phải ảnh hợp lệ. Vui lòng dùng PNG, JPG hoặc WEBP.');
    }
  };

  return (
    <div className="space-y-3">
      {/* KHỐI 1: TRUNG TÂM NHẬP LIỆU NHANH THÔNG MINH */}
      <div
        ref={containerRef}
        onPaste={handlePaste}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`acc-inline surface-white rounded-[6px] border p-3.5 space-y-2.5 ${
          isDragging ? 'border-[#0F766E] bg-[#F7F4EC]' : 'border-[#E4DFD4]'
        }`}
        data-collapsed={collapsed ? 'true' : 'false'}
      >
        <div
          className="acc-head flex flex-wrap items-center justify-between gap-2"
          onClick={(e) => accHeadClick(e, () => setCollapsed((prev) => !prev))}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-[4px] bg-[#F1F3F5] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-[#52525B]" />
            </div>
            <div>
              <h2 className="form-title leading-tight">
                Nhập nhanh thông tin vé
              </h2>
              <p className="text-xs text-[#1C1917] leading-snug">
                Dán tin nhắn Zalo, mã GDS hoặc dán trực tiếp ảnh booking / CCCD / Hộ chiếu (Ctrl+V)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onRawPasteChange(ZALO_CHAT_SAMPLE);
                onAnalyze(ZALO_CHAT_SAMPLE, null);
              }}
              className="btn btn-secondary btn-sm"
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              <span>Mẫu Zalo</span>
            </button>
            {AIRLINE_ORDER.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onLoadSampleGds(code)}
                title={SAMPLE_GDS_TEXT[code]}
                className="btn btn-secondary btn-sm"
              >
                {code === 'QH' ? 'Sun PhuQuoc' : code}
              </button>
            ))}
            <AccChevron open={!collapsed} />
          </div>
        </div>

        {/* 2 CÁCH DÁN SIÊU TỐC: VĂN BẢN TỰ DO + HÌNH ẢNH */}
        <div className="grid grid-cols-1 2xl:grid-cols-12 gap-2.5">
          <div className="2xl:col-span-8">
            <textarea
              rows={3}
              value={rawPaste}
              onChange={(e) => onRawPasteChange(e.target.value)}
              placeholder='Dán tin nhắn khách (VD: "Đặt 2 vé VN930 ngày 25/12 LPQ-HAN 19:25-20:30, khách DO THI HOE 12/05/1988 CCCD 001188012345 SĐT 0912345678, giá 4tr250 giảm 250k"), mã GDS Sabre/Amadeus hoặc nhấn Ctrl+V dán ảnh...'
              className="w-full h-full min-h-[88px] rounded-[6px] border border-[#E4DFD4] p-2.5 text-sm text-[#1C1917] bg-white resize-y"
            />
          </div>

          <div className="2xl:col-span-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  await handleImageFile(file, true);
                }
                e.target.value = '';
              }}
            />

            {pastedImage ? (
              <div className="relative h-full min-h-[88px] rounded-[6px] border border-[#E4DFD4] bg-white overflow-hidden flex items-center justify-center p-1.5">
                <img
                  src={pastedImage.previewUrl}
                  alt="Ảnh chứng từ đã dán"
                  className="max-h-[92px] w-auto object-contain rounded-[6px]"
                />
                <button
                  type="button"
                  onClick={() => onImageSelected(null, false)}
                  aria-label="Xóa ảnh"
                  className="absolute top-1.5 right-1.5 p-1 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <span className="absolute bottom-1 left-1.5 right-1.5 truncate text-xs font-normal bg-white border border-[#E4DFD4] text-[#1C1917] rounded-[6px] px-1.5 py-0.5">
                  {pastedImage.name}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-full min-h-[88px] rounded-[6px] border border-dashed border-[#E4DFD4] bg-white px-3 py-2 flex flex-col items-center justify-center text-center gap-1 cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[#1C1917]">
                  <ImagePlus className="w-4 h-4 brand-text" />
                  <Upload className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-normal text-[#1C1917] leading-tight">
                  Dán ảnh (Ctrl+V) / Tải ảnh
                </span>
                <span className="text-xs text-[#1C1917] leading-tight">
                  Booking web, CCCD, Hộ chiếu
                </span>
              </button>
            )}
          </div>
        </div>

        {/* THANH TRẠNG THÁI & NÚT PHÂN TÍCH */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 text-xs">
            {parseError ? (
              <span className="font-semibold text-[#B91C1C]">{parseError}</span>
            ) : (
              <span className="text-[#1C1917]">{parseStatus}</span>
            )}
          </div>
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => onAnalyze()}
            className="btn btn-primary shrink-0"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Đang bóc tách...</span>
              </>
            ) : (
              <>
                <FileText className="w-3.5 h-3.5" />
                <span>Đọc và điền thông tin</span>
              </>
            )}
          </button>
        </div>

        {lastSummary?.warning && (
          <div
            className="p-2.5 rounded-[6px] border flex items-start gap-2 text-xs"
            style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', color: '#92400E' }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{lastSummary.warning}</span>
          </div>
        )}

        {/* BADGE THÔNG BÁO KẾT QUẢ TỰ ĐỘNG ĐIỀN + NÚT XEM & XUẤT PHIẾU */}
        {lastSummary && (
          <div className="p-2.5 rounded-[6px] border border-[#E4DFD4] bg-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 brand-text shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0 text-xs text-[#1C1917]">
                <span className="font-normal">{lastSummary.noticeText}</span>
                <span className="ml-1.5 text-xs text-[#1C1917] font-tabular">
                  ({lastSummary.filledFieldsCount} trường ·{' '}
                  {lastSummary.source === 'gemini' ? 'AI Gemini' : 'Bóc tách nhanh'})
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToPreview}
              className="btn btn-primary btn-sm shrink-0"
            >
              <span>Xem & Xuất phiếu ngay</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* THANH TÓM TẮT NHANH 2 GIÂY + NÚT HIỆN/ẨN FORM CHỈNH SỬA CHI TIẾT */}
      <div className="surface-white rounded-[6px] border border-[#E4DFD4] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#1C1917]">
          <span className="font-bold text-[#1C1917]">{compactSummary.airlineName}</span>
          <span className="text-[#1C1917]">·</span>
          {compactSummary.pnr ? (
            <>
              <span>PNR <span className="font-mono-num font-bold text-[#1C1917]">{compactSummary.pnr}</span></span>
              <span className="text-[#1C1917]">·</span>
            </>
          ) : null}
          <span className="font-mono-num font-normal">{compactSummary.routeLabel}</span>
          <span className="text-[#1C1917]">·</span>
          <span className="font-tabular">{compactSummary.passengerCount} hành khách</span>
          <span className="text-[#1C1917]">·</span>
          <span className="font-tabular font-bold text-[#1C1917]">{compactSummary.totalFormatted}</span>
        </div>

        <button
          type="button"
          onClick={onToggleDetailedForm}
          className="btn btn-secondary btn-sm shrink-0"
        >
          {isDetailedFormOpen ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Thu gọn form chỉnh sửa chi tiết</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Hiện form chỉnh sửa chi tiết</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
