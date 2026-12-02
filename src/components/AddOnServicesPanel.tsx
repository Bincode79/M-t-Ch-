import React, { useState } from 'react';
import {
  Armchair,
  Crown,
  Luggage,
  Minus,
  PackagePlus,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import { AddOnServiceCategory, AddOnServiceItem } from '../types/airline';
import { formatCurrency, parseCurrency } from '../utils/formatters';

interface AddOnServicesPanelProps {
  addOns: AddOnServiceItem[];
  passengerCount: number;
  onToggleAddOn: (id: string) => void;
  onUpdateAddOnPrice: (id: string, formattedPrice: string) => void;
  onUpdateAddOnQuantity: (id: string, nextQty: number) => void;
  onAddCustomAddOn: (name: string, formattedPrice: string, quantity: number) => void;
  onRemoveCustomAddOn: (id: string) => void;
  onClearSelectedAddOns: () => void;
  onSyncQtyWithPassengers: () => void;
}

const CATEGORY_ICON_MAP: Record<AddOnServiceCategory, React.FC<{ className?: string }>> = {
  meal: Utensils,
  seat: Armchair,
  insurance: ShieldCheck,
  baggage: Luggage,
  lounge: Crown,
  other: Sparkles,
};

export const AddOnServicesPanel: React.FC<AddOnServicesPanelProps> = ({
  addOns,
  passengerCount,
  onToggleAddOn,
  onUpdateAddOnPrice,
  onUpdateAddOnQuantity,
  onAddCustomAddOn,
  onRemoveCustomAddOn,
  onClearSelectedAddOns,
  onSyncQtyWithPassengers,
}) => {
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('150.000');
  const [customQty, setCustomQty] = useState(1);

  const selectedItems = addOns.filter((item) => item.selected && item.quantity > 0);
  const totalAddOnsAmount = selectedItems.reduce(
    (sum, item) => sum + parseCurrency(item.unitPrice) * item.quantity,
    0,
  );

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = customName.trim();
    if (!trimmedName) return;
    const priceVal = formatCurrency(parseCurrency(customPrice));
    onAddCustomAddOn(trimmedName, priceVal, Math.max(1, customQty));
    setCustomName('');
    setCustomPrice('150.000');
    setCustomQty(1);
    setShowCustomForm(false);
  };

  return (
    <div className="pt-3 border-t border-slate-200 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <PackagePlus className="w-4 h-4 brand-text shrink-0" />
          <span className="text-xs font-bold text-slate-900">
            Bảng chọn dịch vụ gia tăng (cộng vào tổng vé)
          </span>
          {selectedItems.length > 0 && (
            <span className="px-2 py-0.5 rounded-md brand-bg-soft brand-text border brand-border text-[11px] font-tabular font-bold whitespace-nowrap">
              {selectedItems.length} dịch vụ · +{formatCurrency(totalAddOnsAmount)} đ
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedItems.length > 0 && passengerCount > 1 && (
            <button
              type="button"
              onClick={onSyncQtyWithPassengers}
              title={`Đặt số lượng các dịch vụ đã chọn bằng ${passengerCount} hành khách`}
              className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              ×{passengerCount} theo HK
            </button>
          )}
          {selectedItems.length > 0 && (
            <button
              type="button"
              onClick={onClearSelectedAddOns}
              className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-[11px] font-bold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              Bỏ chọn
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCustomForm((prev) => !prev)}
            className="px-2.5 py-1 rounded-md border brand-border brand-bg-soft brand-text hover:opacity-90 text-[11px] font-bold flex items-center gap-1 transition-opacity whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Thêm dịch vụ</span>
          </button>
        </div>
      </div>

      {/* Danh sách dịch vụ gia tăng */}
      <div className="grid grid-cols-1 gap-2">
        {addOns.map((item) => {
          const IconComponent = CATEGORY_ICON_MAP[item.category] || Sparkles;
          const unitNum = parseCurrency(item.unitPrice);
          const lineTotal = unitNum * item.quantity;

          return (
            <div
              key={item.id}
              className={`rounded-lg border p-2.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                item.selected
                  ? 'brand-bg-soft brand-border'
                  : 'bg-slate-50/70 border-slate-200 hover:border-slate-300'
              }`}
            >
              <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={item.selected}
                  onChange={() => onToggleAddOn(item.id)}
                  className="w-4 h-4 rounded shrink-0 cursor-pointer"
                />
                <span
                  className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                    item.selected
                      ? 'surface-brand text-white'
                      : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  <IconComponent className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{item.name}</div>
                  <div className="text-[11px] text-slate-600 font-tabular">
                    {item.selected
                      ? `Thành tiền: +${formatCurrency(lineTotal)} đ`
                      : `Đơn giá gợi ý: ${formatCurrency(unitNum)} đ`}
                  </div>
                </div>
              </label>

              <div className="flex items-center justify-end gap-2 shrink-0 pl-6 sm:pl-0">
                {/* Đơn giá (VNĐ) */}
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    aria-label={`Đơn giá ${item.name}`}
                    value={item.unitPrice}
                    onChange={(e) =>
                      onUpdateAddOnPrice(item.id, formatCurrency(parseCurrency(e.target.value)))
                    }
                    className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs font-tabular font-bold text-slate-900"
                  />
                  <span className="text-[11px] text-slate-600 font-medium">đ</span>
                </div>

                {/* Bộ tăng giảm số lượng */}
                <div className="flex items-center rounded-md border border-slate-300 bg-white overflow-hidden">
                  <button
                    type="button"
                    aria-label={`Giảm số lượng ${item.name}`}
                    onClick={() => onUpdateAddOnQuantity(item.id, Math.max(1, item.quantity - 1))}
                    disabled={item.quantity <= 1}
                    className="px-1.5 py-1 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="px-2 text-xs font-tabular font-bold text-slate-900 min-w-[24px] text-center">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    aria-label={`Tăng số lượng ${item.name}`}
                    onClick={() => onUpdateAddOnQuantity(item.id, item.quantity + 1)}
                    className="px-1.5 py-1 text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                {item.isCustom && (
                  <button
                    type="button"
                    aria-label={`Xóa dịch vụ ${item.name}`}
                    onClick={() => onRemoveCustomAddOn(item.id)}
                    className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Form thêm dịch vụ gia tăng tùy chỉnh */}
      {showCustomForm && (
        <form
          onSubmit={handleSubmitCustom}
          className="p-3 rounded-lg bg-slate-50 border border-slate-300 space-y-2"
        >
          <div className="text-xs font-bold text-slate-900">Thêm dịch vụ gia tăng tùy chỉnh</div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-6">
              <label className="block text-[11px] font-bold text-slate-800 mb-0.5">
                Tên dịch vụ
              </label>
              <input
                type="text"
                required
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="VD: Xe đưa đón sân bay, Fast-Track..."
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-slate-800 mb-0.5">
                Đơn giá (VNĐ)
              </label>
              <input
                type="text"
                value={customPrice}
                onChange={(e) => setCustomPrice(formatCurrency(parseCurrency(e.target.value)))}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-tabular font-bold text-slate-900"
              />
            </div>
            <div className="sm:col-span-3 flex gap-1.5">
              <input
                type="number"
                min={1}
                max={20}
                aria-label="Số lượng dịch vụ tùy chỉnh"
                value={customQty}
                onChange={(e) => setCustomQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-14 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-tabular font-bold text-center text-slate-900"
              />
              <button
                type="submit"
                className="flex-1 px-2.5 py-1.5 rounded-md surface-brand text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                Thêm
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
