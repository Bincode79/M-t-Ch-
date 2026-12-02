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
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="surface-white rounded-xl max-w-md w-full p-5 shadow-xl space-y-4 border border-slate-200 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="text-base font-bold text-slate-900">Thông tin phòng vé / đại lý</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="text-slate-600 hover:text-slate-900 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-900 mb-1">
              Tên phòng vé / đại lý
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
              placeholder="Phòng Vé Hàng Không SkyLine"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-900 mb-1">
              Số điện thoại hỗ trợ (Hotline / Zalo)
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white font-tabular"
              placeholder="0909 888 999"
            />
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-2.5">
            <div className="text-xs font-bold text-slate-900">
              Tài khoản ngân hàng nhận thanh toán (dùng cho mẫu Email)
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                Tên ngân hàng & Chi nhánh
              </label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                placeholder="Vietcombank - CN TP.HCM"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Số tài khoản
                </label>
                <input
                  type="text"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white font-tabular font-bold"
                  placeholder="0071 0012 34567"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Chủ tài khoản
                </label>
                <input
                  type="text"
                  value={bankAccountHolder}
                  onChange={(e) => setBankAccountHolder(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white uppercase"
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
            className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-900 transition-colors cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg surface-brand hover:opacity-95 text-xs font-bold transition-opacity cursor-pointer"
          >
            Lưu cấu hình
          </button>
        </div>
      </form>
    </div>
  );
};
