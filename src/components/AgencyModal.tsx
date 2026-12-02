import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { AgencyConfig } from '../types/airline';

interface AgencyModalProps {
  isOpen: boolean;
  agency: AgencyConfig;
  onClose: () => void;
  onSave: (next: AgencyConfig) => void;
}

export const AgencyModal: React.FC<AgencyModalProps> = ({
  isOpen,
  agency,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(agency.name);
  const [phone, setPhone] = useState(agency.phone);
  const [bankName, setBankName] = useState(agency.bankName);
  const [bankAccountNumber, setBankAccountNumber] = useState(agency.bankAccountNumber);
  const [bankAccountHolder, setBankAccountHolder] = useState(agency.bankAccountHolder);

  useEffect(() => {
    if (isOpen) {
      setName(agency.name);
      setPhone(agency.phone);
      setBankName(agency.bankName);
      setBankAccountNumber(agency.bankAccountNumber);
      setBankAccountHolder(agency.bankAccountHolder);
    }
  }, [isOpen, agency]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      name: name.trim() || 'Phòng Vé Hàng Không',
      phone: phone.trim() || '1900 6868',
      bankName: bankName.trim() || 'Vietcombank - CN TP.HCM',
      bankAccountNumber: bankAccountNumber.trim() || '0071 0012 34567',
      bankAccountHolder: bankAccountHolder.trim().toUpperCase() || 'PHONG VE HANG KHONG SKYLINE',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(28, 25, 23, 0.4)' }}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="surface-white rounded-[6px] max-w-md w-full p-5 space-y-4 border border-[#E4DFD4] max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-[#E4DFD4] pb-3">
          <h3 className="text-base font-semibold text-slate-900">Thông tin phòng vé / đại lý</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#1C1917] mb-1">
              Tên phòng vé / đại lý
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
              placeholder="Phòng Vé Hàng Không SkyLine"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#1C1917] mb-1">
              Số điện thoại hỗ trợ (Hotline / Zalo)
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white font-tabular text-[#1C1917]"
              placeholder="0909 888 999"
            />
          </div>

          <div className="pt-2 border-t border-[#E4DFD4] space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">
              Tài khoản ngân hàng nhận thanh toán (dùng cho mẫu Email)
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1C1917] mb-1">
                Tên ngân hàng & Chi nhánh
              </label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="Vietcombank - CN TP.HCM"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Số tài khoản
                </label>
                <input
                  type="text"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white font-tabular font-medium text-[#1C1917]"
                  placeholder="0071 0012 34567"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Chủ tài khoản
                </label>
                <input
                  type="text"
                  value={bankAccountHolder}
                  onChange={(e) => setBankAccountHolder(e.target.value.toUpperCase())}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                  placeholder="CONG TY SKYLINE"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-medium text-[#1C1917] cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-[6px] surface-brand text-xs font-semibold cursor-pointer"
          >
            Lưu cấu hình
          </button>
        </div>
      </form>
    </div>
  );
};
