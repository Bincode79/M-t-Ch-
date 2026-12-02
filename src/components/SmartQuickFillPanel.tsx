import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  MessageSquareText,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { AIRLINE_ORDER, SAMPLE_GDS_TEXT } from '../data/airlines';
import { AirlineCode, SmartQuickFillSummary } from '../types/airline';

export interface PastedImageAsset {
  mimeType: string;
  data: string;
  previewUrl: string;
  name: string;
}

interface SmartQuickFillPanelProps {
  rawPaste: string;
  onRawPasteChange: (val: string) => void;
  pastedImage: PastedImageAsset | null;
  onImageSelected: (asset: PastedImageAsset | null, autoRun?: boolean) => void;
  onAnalyze: (overrideText?: string, overrideImage?: PastedImageAsset | null) => void;
  onLoadSampleGds: (code: AirlineCode) => void;
  isAnalyzing: boolean;
  parseStatus: string;
  parseError: string | null;
  lastSummary: SmartQuickFillSummary | null;
  isDetailedFormOpen: boolean;
  onToggleDetailedForm: () => void;
  onGoToPreview: () => void;
  compactSummary: {
    airlineName: string;
    pnr: string;
    routeLabel: string;
    passengerCount: number;
    totalFormatted: string;
  };
}

const ZALO_CHAT_SAMPLE =
  'Đặt 2 vé VN930 ngày 25/12 LPQ-HAN 19:25-20:30, khách DO THI HOE 12/05/1988 CCCD 001188012345 SĐT 0912345678, giá 4tr250 giảm 250k';

async function fileToCompressedImageAsset(file: File): Promise<PastedImageAsset> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh'));
    reader.readAsDataURL(file);
  });

  // Downscale oversized screenshots (>1600px) so extraction stays fast under payload limits
  return new Promise<PastedImageAsset>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale === 1 && rawDataUrl.length < 4 * 1024 * 1024) {
        const [, base64 = ''] = rawDataUrl.split(',');
        resolve({
          mimeType: file.type || 'image/png',
          data: base64,
          previewUrl: rawDataUrl,
          name: file.name || 'anh-dan.png',
        });
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const [, base64 = ''] = rawDataUrl.split(',');
        resolve({
          mimeType: file.type || 'image/png',
          data: base64,
          previewUrl: rawDataUrl,
          name: file.name || 'anh-dan.png',
        });
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outMime = 'image/jpeg';
      const outUrl = canvas.toDataURL(outMime, 0.88);
      const [, base64 = ''] = outUrl.split(',');
      resolve({
        mimeType: outMime,
        data: base64,
        previewUrl: outUrl,
        name: file.name || 'anh-dan.jpg',
      });
    };
    img.onerror = () => {
      const [, base64 = ''] = rawDataUrl.split(',');
      resolve({
        mimeType: file.type || 'image/png',
        data: base64,
        previewUrl: rawDataUrl,
        name: file.name || 'anh-dan.png',
      });
    };
    img.src = rawDataUrl;
  });
}

export const SmartQuickFillPanel: React.FC<SmartQuickFillPanelProps> = ({
  rawPaste,
  onRawPasteChange,
  pastedImage,
  onImageSelected,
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleImageFile = async (file: File, autoRun = true) => {
    if (!file.type.startsWith('image/')) return;
    const asset = await fileToCompressedImageAsset(file);
    onImageSelected(asset, autoRun);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (imgItem) {
      e.preventDefault();
      const file = imgItem.getAsFile();
      if (file) {
        await handleImageFile(file, true);
      }
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith('image/'));
    if (file) {
      await handleImageFile(file, true);
    }
  };

  return (
    <div className="space-y-3">
      {/* KHỐI 1: TRUNG TÂM NHẬP LIỆU NHANH THÔNG MINH */}
      <div
        onPaste={handlePaste}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`surface-white rounded-xl border p-4 shadow-sm space-y-3 transition-colors ${
          isDragging ? 'brand-border brand-bg-soft' : 'border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg surface-brand flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 leading-tight">
                Nhập liệu nhanh thông minh (Smart Quick-Fill)
              </h2>
              <p className="text-[11px] text-slate-600">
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
              className="px-2 py-1 text-[11px] font-bold rounded border brand-border brand-bg-soft brand-text hover:opacity-90 flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <MessageSquareText className="w-3 h-3" />
              <span>Mẫu Zalo</span>
            </button>
            {AIRLINE_ORDER.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onLoadSampleGds(code)}
                title={SAMPLE_GDS_TEXT[code]}
                className="px-2 py-1 text-[11px] font-bold rounded bg-slate-100 hover:bg-slate-200 text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        {/* 2 CÁCH DÁN SIÊU TỐC: VĂN BẢN TỰ DO + HÌNH ẢNH */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-8">
            <textarea
              rows={3}
              value={rawPaste}
              onChange={(e) => onRawPasteChange(e.target.value)}
              placeholder='Dán tin nhắn khách (VD: "Đặt 2 vé VN930 ngày 25/12 LPQ-HAN 19:25-20:30, khách DO THI HOE 12/05/1988 CCCD 001188012345 SĐT 0912345678, giá 4tr250 giảm 250k"), mã GDS Sabre/Amadeus hoặc nhấn Ctrl+V dán ảnh...'
              className="w-full h-full min-h-[88px] rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900 bg-white resize-y"
            />
          </div>

          <div className="md:col-span-4">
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
              <div className="relative h-full min-h-[88px] rounded-lg border border-slate-300 bg-slate-50 overflow-hidden flex items-center justify-center p-1.5">
                <img
                  src={pastedImage.previewUrl}
                  alt="Ảnh chứng từ đã dán"
                  className="max-h-[92px] w-auto object-contain rounded"
                />
                <button
                  type="button"
                  onClick={() => onImageSelected(null, false)}
                  aria-label="Xóa ảnh"
                  className="absolute top-1.5 right-1.5 p-1 rounded-md bg-slate-900/80 text-white hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <span className="absolute bottom-1 left-1.5 right-1.5 truncate text-[10px] font-semibold bg-white/90 text-slate-700 px-1.5 py-0.5 rounded">
                  {pastedImage.name}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-full min-h-[88px] rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100/80 hover:border-slate-400 px-3 py-2 flex flex-col items-center justify-center text-center gap-1 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-slate-700">
                  <ImagePlus className="w-4 h-4 brand-text" />
                  <Upload className="w-3.5 h-3.5" />
                </div>
                <span className="text-[11.5px] font-bold text-slate-900 leading-tight">
                  Dán ảnh (Ctrl+V) / Tải ảnh
                </span>
                <span className="text-[10.5px] text-slate-500 leading-tight">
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
              <span className="text-red-700 font-semibold">{parseError}</span>
            ) : (
              <span className="text-slate-700">{parseStatus}</span>
            )}
          </div>
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => onAnalyze()}
            className="px-4 py-2 rounded-lg surface-brand text-xs font-bold shrink-0 shadow-sm hover:opacity-95 disabled:opacity-60 transition-opacity flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Đang bóc tách...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Phân tích & Tự động điền</span>
              </>
            )}
          </button>
        </div>

        {/* BADGE THÔNG BÁO KẾT QUẢ TỰ ĐỘNG ĐIỀN + NÚT XEM & XUẤT PHIẾU */}
        {lastSummary && (
          <div className="p-2.5 rounded-lg brand-bg-soft border brand-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 brand-text shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0 text-xs text-slate-900">
                <span className="font-bold">{lastSummary.noticeText}</span>
                <span className="ml-1.5 text-[11px] text-slate-600 font-tabular">
                  ({lastSummary.filledFieldsCount} trường ·{' '}
                  {lastSummary.source === 'gemini' ? 'AI Gemini' : 'Bóc tách nhanh'})
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToPreview}
              className="px-3 py-1.5 rounded-lg surface-brand text-xs font-bold flex items-center gap-1 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Xem & Xuất phiếu ngay</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* THANH TÓM TẮT NHANH 2 GIÂY + NÚT HIỆN/ẨN FORM CHỈNH SỬA CHI TIẾT */}
      <div className="surface-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-800">
          <span className="font-bold text-slate-900">{compactSummary.airlineName}</span>
          <span className="text-slate-400">·</span>
          <span>
            PNR <span className="font-mono-num font-bold text-slate-900">{compactSummary.pnr}</span>
          </span>
          <span className="text-slate-400">·</span>
          <span className="font-mono-num font-semibold">{compactSummary.routeLabel}</span>
          <span className="text-slate-400">·</span>
          <span className="font-tabular">{compactSummary.passengerCount} hành khách</span>
          <span className="text-slate-400">·</span>
          <span className="font-tabular font-bold brand-text">{compactSummary.totalFormatted}</span>
        </div>

        <button
          type="button"
          onClick={onToggleDetailedForm}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-900 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isDetailedFormOpen ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Ẩn form chỉnh sửa chi tiết</span>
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
