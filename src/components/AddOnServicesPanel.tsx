import React, { Fragment, useState } from 'react';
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
import { AccChevron, accHeadClick } from './Accordion';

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
  const [collapsed, setCollapsed] = useState(true);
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
    <div className="acc-inline pt-3 border-t border-[#E4DFD4] space-y-2.5" data-collapsed={collapsed ? 'true' : 'false'}>
      <div
        className="acc-head flex flex-wrap items-center justify-between gap-2"
        onClick={(e) => accHeadClick(e, () => setCollapsed((prev) => !prev))}
      >
        <div className="flex items-center gap-2 min-w-0">
          <PackagePlus className="w-4 h-4 brand-text shrink-0" />
          <span className="text-xs font-bold text-[#1C1917]">
            Bảng chọn dịch vụ gia tăng (cộng vào tổng vé)
          </span>
          {selectedItems.length > 0 && (
            <span className="px-2 py-0.5 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] text-xs font-normal font-tabular whitespace-nowrap">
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
              className="px-2 py-1 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-normal text-[#1C1917] whitespace-nowrap cursor-pointer"
            >
              ×{passengerCount} theo HK
            </button>
          )}
          {selectedItems.length > 0 && (
            <button
              type="button"
              onClick={onClearSelectedAddOns}
              className="px-2 py-1 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-normal text-[#1C1917] whitespace-nowrap cursor-pointer"
            >
              Bỏ chọn
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCustomForm((prev) => !prev)}
            className="px-2.5 py-1 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-normal text-[#1C1917] flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Thêm dịch vụ</span>
          </button>
          <AccChevron open={!collapsed} />
        </div>
      </div>

      {/* Danh sách dịch vụ gia tăng */}
      <div className="grid grid-cols-1 gap-2">
        {addOns.map((item) => {
          const IconComponent = CATEGORY_ICON_MAP[item.category] || Sparkles;
          const unitNum = parseCurrency(item.unitPrice);
          const lineTotal = unitNum * item.quantity;

          return (
            <Fragment key={item.id}>
              {/* Hàng 1: Checkbox + Icon + Tên (trái) | Đơn giá gợi ý (phải) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.selected}
                    onChange={() => onToggleAddOn(item.id)}
                    className="w-4 h-4 rounded-[6px] shrink-0 cursor-pointer"
                  />
                  <span
                    className={`w-7 h-7 rounded-[6px] flex items-center justify-center shrink-0 ${
                      item.selected ? 'surface-brand text-white' : 'bg-white border border-[#E4DFD4] text-[#1C1917]'
                    }`}
                  >
                    <IconComponent className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-normal text-[#1C1917] truncate">{item.name}</div>
                  </div>
                </label>
                <div className="text-xs text-[#1C1917] font-tabular whitespace-nowrap">
                  {item.selected
                    ? `Thành tiền: +${formatCurrency(lineTotal)} đ`
                    : `Đơn giá gợi ý: ${formatCurrency(unitNum)} đ`}
                </div>
              </div>

              {/* Hàng 2: Ô nhập đơn giá + đ (trái) | Bộ đếm - 1 + (phải) */}
              <div className="flex items-start justify-between gap-2 min-w-0 w-full">
                <div className="flex items-center gap-1 min-w-0">
                  <input
                    type="text"
                    aria-label={`Đơn giá ${item.name}`}
                    value={item.unitPrice}
                    onChange={(e) =>
                      onUpdateAddOnPrice(item.id, formatCurrency(parseCurrency(e.target.value)))
                    }
                    className="w-24 rounded-[6px] border border-[#E4DFD4] bg-white px-2 py-1 text-right text-xs font-tabular font-normal text-[#1C1917]"
                  />
                  <span className="text-xs font-normal text-[#1C1917]">đ</span>
                </div>
                <div className="flex items-center rounded-[6px] border border-[#E4DFD4] bg-white overflow-hidden shrink-0">
                  <button
                    type="button"
                    aria-label={`Giảm số lượng ${item.name}`}
                    onClick={() => onUpdateAddOnQuantity(item.id, Math.max(1, item.quantity - 1))}
                    disabled={item.quantity <= 1}
                    className="px-1.5 py-1 text-[#1C1917] disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="px-2 text-xs font-tabular font-normal text-[#1C1917] min-w-[24px] text-center">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    aria-label={`Tăng số lượng ${item.name}`}
                    onClick={() => onUpdateAddOnQuantity(item.id, item.quantity + 1)}
                    className="px-1.5 py-1 text-[#1C1917] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {item.isCustom && (
                <button
                  type="button"
                  aria-label={`Xóa dịch vụ ${item.name}`}
                  onClick={() => onRemoveCustomAddOn(item.id)}
                  className="p-1.5 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </Fragment>
          );
        })}
      </div>
      {/* Form thêm dịch vụ gia tăng tùy chỉnh */}
      {showCustomForm && (
        <form
          onSubmit={handleSubmitCustom}
          className="p-3 rounded-[6px] bg-white border border-[#E4DFD4] space-y-2"
        >
          <div className="text-xs font-normal text-[#1C1917]">Thêm dịch vụ gia tăng tùy chỉnh</div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-6">
              <label className="block text-xs font-normal text-[#1C1917] mb-0.5">
                Tên dịch vụ
              </label>
              <input
                type="text"
                required
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="VD: Xe đưa đón sân bay, Fast-Track..."
                className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-xs text-[#1C1917]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-normal text-[#1C1917] mb-0.5">
                Đơn giá (VNĐ)
              </label>
              <input
                type="text"
                value={customPrice}
                onChange={(e) => setCustomPrice(formatCurrency(parseCurrency(e.target.value)))}
                className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-xs text-[#1C1917]"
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
                className="w-14 rounded-[6px] border border-[#E4DFD4] bg-white px-2 py-1.5 text-xs font-tabular font-normal text-center text-[#1C1917]"
              />
              <button
                type="submit"
                className="flex-1 px-2.5 py-1.5 rounded-[6px] surface-brand text-xs font-bold whitespace-nowrap cursor-pointer"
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
