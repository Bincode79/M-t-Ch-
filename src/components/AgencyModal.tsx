import React, { useEffect, useState } from 'react';
import { ImagePlus, Trash2, X } from 'lucide-react';
import { AgencyConfig } from '../types/airline';
import { BANK_SUGGESTIONS, buildVietQrPayload } from '../utils/vietqr';

interface AgencyModalProps {
  isOpen: boolean;
  agency: AgencyConfig;
  onClose: () => void;
  onSave: (next: AgencyConfig) => void;
}

// Downscale an uploaded logo to a small PNG so it stays light in localStorage and sharp in exports
async function fileToLogoDataUrl(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('read'));
    reader.readAsDataURL(file);
  });
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 480 / img.width, 192 / img.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(raw);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve('');
    img.src = raw;
  });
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
  const [legalName, setLegalName] = useState(agency.legalName || '');
  const [address, setAddress] = useState(agency.address || '');
  const [taxCode, setTaxCode] = useState(agency.taxCode || '');
  const [license, setLicense] = useState(agency.license || '');
  const [email, setEmail] = useState(agency.email || '');
  const [website, setWebsite] = useState(agency.website || '');
  const [quoteHours, setQuoteHours] = useState(String(agency.quoteValidityHours || 24));
  const [logo, setLogo] = useState(agency.logo || '');
  const [logoError, setLogoError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName(agency.name);
      setPhone(agency.phone);
      setBankName(agency.bankName);
      setBankAccountNumber(agency.bankAccountNumber);
      setBankAccountHolder(agency.bankAccountHolder);
      setLegalName(agency.legalName || '');
      setAddress(agency.address || '');
      setTaxCode(agency.taxCode || '');
      setLicense(agency.license || '');
      setEmail(agency.email || '');
      setWebsite(agency.website || '');
      setQuoteHours(String(agency.quoteValidityHours || 24));
      setLogo(agency.logo || '');
      setLogoError('');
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
      legalName: legalName.trim(),
      address: address.trim(),
      taxCode: taxCode.trim(),
      license: license.trim(),
      email: email.trim(),
      website: website.trim(),
      logo,
      quoteValidityHours: Math.min(720, Math.max(1, Math.round(Number(quoteHours)) || 24)),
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
          <h3 className="text-base font-bold text-[#1C1917]">Thông tin phòng vé / đại lý</h3>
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
            <div className="block text-xs font-normal text-[#1C1917] mb-1">
              Logo phòng vé (in ở đầu phiếu)
            </div>
            <div className="flex items-center gap-3">
              <div
                className="flex items-center justify-center rounded-[6px] border border-[#E4DFD4] bg-white"
                style={{ width: '120px', height: '56px' }}
              >
                {logo ? (
                  <img src={logo} alt="Logo phòng vé" style={{ maxWidth: '110px', maxHeight: '48px' }} />
                ) : (
                  <span className="text-xs text-[#6B655C]">Chưa có logo</span>
                )}
              </div>
              <label className="btn btn-secondary btn-sm cursor-pointer">
                <ImagePlus className="w-4 h-4" />
                <span>{logo ? 'Đổi logo' : 'Tải logo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const url = await fileToLogoDataUrl(file);
                    if (url) {
                      setLogo(url);
                      setLogoError('');
                    } else {
                      setLogoError('Không đọc được ảnh này. Vui lòng chọn tệp PNG hoặc JPG.');
                    }
                  }}
                />
              </label>
              {logo && (
                <button type="button" onClick={() => setLogo('')} className="btn btn-secondary btn-sm">
                  <Trash2 className="w-4 h-4" />
                  <span>Xóa</span>
                </button>
              )}
            </div>
            {logoError && <div className="text-xs mt-1" style={{ color: 'var(--danger)' }}>{logoError}</div>}
            <div className="text-xs text-[#6B655C] mt-1">Nên dùng ảnh nền trong suốt hoặc nền trắng, tỉ lệ ngang.</div>
          </div>
          <div>
            <label className="block text-xs font-normal text-[#1C1917] mb-1">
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
            <label className="block text-xs font-normal text-[#1C1917] mb-1">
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
            <div className="text-xs font-normal text-[#1C1917]">
              Tài khoản ngân hàng nhận thanh toán (dùng cho mẫu Email)
            </div>
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Tên ngân hàng & Chi nhánh
              </label>
              <input
                type="text"
                value={bankName}
                list="agentdesk-bank-suggestions"
                onChange={(e) => setBankName(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="Vietcombank - CN TP.HCM"
              />
            </div>
            <datalist id="agentdesk-bank-suggestions">
              {BANK_SUGGESTIONS.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-normal text-[#1C1917] mb-1">
                  Số tài khoản
                </label>
                <input
                  type="text"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white font-tabular font-normal text-[#1C1917]"
                  placeholder="0071 0012 34567"
                />
              </div>
              <div>
                <label className="block text-xs font-normal text-[#1C1917] mb-1">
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

          <div className="text-xs" style={{ color: buildVietQrPayload(bankName, bankAccountNumber) ? 'var(--success)' : 'var(--danger)' }}>
            {buildVietQrPayload(bankName, bankAccountNumber)
              ? 'Đã nhận diện ngân hàng: hóa đơn sẽ in QR chuyển khoản.'
              : 'Chưa nhận diện được ngân hàng hoặc số tài khoản: hóa đơn sẽ không có QR chuyển khoản. Chọn tên ngân hàng trong danh sách gợi ý.'}
          </div>

          <div className="pt-2 border-t border-[#E4DFD4] space-y-2.5">
            <div className="text-xs font-normal text-[#1C1917]">
              Thông tin pháp lý in ở chân phiếu (để trống mục nào thì không in mục đó)
            </div>
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Tên pháp nhân / công ty
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="CÔNG TY TNHH DU LỊCH SKYLINE"
              />
            </div>
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Địa chỉ
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="12 Nguyễn Huệ, Quận 1, TP.HCM"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Mã số thuế
              </label>
              <input
                type="text"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917] font-tabular"
                placeholder="0312345678"
              />
            </div>
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Giấy phép / ĐKKD
              </label>
              <input
                type="text"
                value={license}
                onChange={(e) => setLicense(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="Số ĐKKD / giấy phép đại lý"
              />
            </div>
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Email
              </label>
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="ve@skyline.vn"
              />
            </div>
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Website
              </label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="skyline.vn"
              />
            </div>
            </div>
            <div>
              <label className="block text-xs font-normal text-[#1C1917] mb-1">
                Hiệu lực báo giá (giờ)
              </label>
              <input
                type="number"
                min={1}
                max={720}
                value={quoteHours}
                onChange={(e) => setQuoteHours(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white font-tabular text-[#1C1917]"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-normal text-[#1C1917] cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-[6px] surface-brand text-xs font-bold cursor-pointer"
          >
            Lưu cấu hình
          </button>
        </div>
      </form>
    </div>
  );
};
