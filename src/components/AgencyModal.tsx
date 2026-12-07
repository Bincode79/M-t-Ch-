import React, { useEffect, useRef, useState } from 'react';
import { Building2, Check, Download, ImagePlus, Plus, Trash2, Upload, X } from 'lucide-react';
import { AgencyConfig, AgencyProfile } from '../types/airline';
import { EMPTY_AGENCY_CONFIG, parseImportedAgencyProfiles } from '../utils/agencyProfiles';
import { BANK_SUGGESTIONS, buildVietQrPayload } from '../utils/vietqr';

interface AgencyModalProps {
  isOpen: boolean;
  profiles: AgencyProfile[];
  activeProfileId: string | null;
  currentAgency: AgencyConfig;
  onClose: () => void;
  onSelectProfile: (id: string | null) => void;
  onSaveProfile: (config: AgencyConfig, targetProfileId: string | null) => void;
  onDeleteProfile: (id: string) => void;
  onImportProfiles: (imported: AgencyProfile[]) => void;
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
  profiles,
  activeProfileId,
  currentAgency,
  onClose,
  onSelectProfile,
  onSaveProfile,
  onDeleteProfile,
  onImportProfiles,
}) => {
  const [editingId, setEditingId] = useState<string | null>(activeProfileId);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [legalName, setLegalName] = useState('');
  const [address, setAddress] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [license, setLicense] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [issuerName, setIssuerName] = useState('');
  const [quoteMinutes, setQuoteMinutes] = useState('30');
  const [logo, setLogo] = useState('');
  const [logoError, setLogoError] = useState('');
  const [formError, setFormError] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadIntoFields = (cfg: AgencyConfig) => {
    setName(cfg.name);
    setPhone(cfg.phone);
    setBankName(cfg.bankName);
    setBankAccountNumber(cfg.bankAccountNumber);
    setBankAccountHolder(cfg.bankAccountHolder);
    setLegalName(cfg.legalName || '');
    setAddress(cfg.address || '');
    setTaxCode(cfg.taxCode || '');
    setLicense(cfg.license || '');
    setEmail(cfg.email || '');
    setWebsite(cfg.website || '');
    setIssuerName(cfg.issuerName || '');
    setQuoteMinutes(String(cfg.quoteValidityMinutes || 30));
    setLogo(cfg.logo || '');
    setLogoError('');
    setFormError('');
  };

  useEffect(() => {
    if (!isOpen) return;
    setEditingId(activeProfileId);
    const active = profiles.find((p) => p.id === activeProfileId);
    loadIntoFields(active ? active.config : currentAgency);
  }, [isOpen, activeProfileId, profiles, currentAgency]);

  if (!isOpen) return null;

  const handleStartNew = () => {
    setEditingId(null);
    loadIntoFields(EMPTY_AGENCY_CONFIG);
  };

  const handlePickProfile = (profile: AgencyProfile) => {
    setEditingId(profile.id);
    loadIntoFields(profile.config);
    onSelectProfile(profile.id);
  };

  const handleExportProfiles = () => {
    const payload = JSON.stringify({ profiles }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'AgentDesk_HoSoDaiLy.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseImportedAgencyProfiles(text);
      if (imported.length === 0) {
        setFormError('Tệp JSON không chứa hồ sơ đại lý hợp lệ (cần có tên đại lý).');
        return;
      }
      setFormError('');
      onImportProfiles(imported);
    } catch {
      setFormError('Không đọc được tệp JSON hồ sơ đại lý.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Vui lòng nhập tên phòng vé / đại lý.');
      return;
    }
    setFormError('');
    onSaveProfile(
      {
        name: name.trim(),
        phone: phone.trim(),
        bankName: bankName.trim(),
        bankAccountNumber: bankAccountNumber.trim(),
        bankAccountHolder: bankAccountHolder.trim().toUpperCase(),
        legalName: legalName.trim(),
        address: address.trim(),
        taxCode: taxCode.trim(),
        license: license.trim(),
        email: email.trim(),
        website: website.trim(),
        issuerName: issuerName.trim(),
        logo,
        quoteValidityMinutes: Math.min(43200, Math.max(5, Math.round(Number(quoteMinutes)) || 30)),
      },
      editingId,
    );
  };

  const hasBankInput = Boolean(bankName.trim() || bankAccountNumber.trim());
  const validBankQr = Boolean(buildVietQrPayload(bankName, bankAccountNumber));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(28, 25, 23, 0.4)' }}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="surface-white rounded-[6px] max-w-xl w-full p-5 space-y-4 border border-[#E4DFD4] max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-[#E4DFD4] pb-3">
          <div>
            <h3 className="text-base font-bold text-[#1C1917]">Quản lý hồ sơ đại lý / phòng vé</h3>
            <p className="text-xs text-[#6B655C] mt-0.5">
              Lưu riêng từng hồ sơ cho nhiều đại lý (5–6+ đơn vị) và chuyển nhanh khi xuất phiếu.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Multi-agency profile switcher */}
        <div className="p-3 rounded-[6px] border border-[#E4DFD4] bg-[#F7F4EC] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#1C1917] uppercase tracking-wider">
              Danh sách đại lý ({profiles.length})
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={handleStartNew} className="btn btn-sm btn-primary">
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm đại lý mới</span>
              </button>
              {profiles.length > 0 && (
                <button type="button" onClick={handleExportProfiles} className="btn btn-sm btn-secondary">
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất JSON</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="btn btn-sm btn-secondary"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Nhập JSON</span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) await handleImportFile(f);
                }}
              />
            </div>
          </div>

          {profiles.length === 0 ? (
            <div className="text-xs text-[#44403C]">
              Chưa có hồ sơ đại lý nào được lưu. Điền biểu mẫu bên dưới rồi bấm &ldquo;Lưu hồ sơ đại lý&rdquo;, hoặc nhập tệp JSON danh sách đại lý.
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {profiles.map((p) => {
                const isSelected = p.id === editingId;
                const isActive = p.id === activeProfileId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePickProfile(p)}
                    className={`btn btn-sm ${isSelected ? 'btn-chip-on' : 'btn-secondary'}`}
                  >
                    {isActive ? <Check className="w-3.5 h-3.5" /> : <Building2 className="w-3.5 h-3.5" />}
                    <span>{p.config.name}</span>
                  </button>
                );
              })}
              {activeProfileId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    loadIntoFields(EMPTY_AGENCY_CONFIG);
                    onSelectProfile(null);
                  }}
                  className="btn btn-sm btn-secondary"
                  title="Tạm bỏ chọn đại lý để xuất phiếu trung lập chỉ theo hãng bay"
                >
                  Phiếu trung lập (không đại lý)
                </button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <div className="block text-xs font-medium text-[#1C1917] mb-1">
              Logo đại lý (in ở đầu phiếu)
            </div>
            <div className="flex items-center gap-3">
              <div
                className="flex items-center justify-center rounded-[6px] border border-[#E4DFD4] bg-white"
                style={{ width: '120px', height: '56px' }}
              >
                {logo ? (
                  <img src={logo} alt="Logo đại lý" style={{ maxWidth: '110px', maxHeight: '48px' }} />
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-[#1C1917] mb-1">
                Tên phòng vé / đại lý <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="VD: Phòng Vé Minh Anh"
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
                placeholder="VD: 090x xxx xxx"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#E4DFD4] space-y-2.5">
            <div className="text-xs font-semibold text-[#1C1917]">
              Tài khoản ngân hàng nhận thanh toán (dùng cho VietQR & Email)
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1C1917] mb-1">
                Tên ngân hàng & Chi nhánh
              </label>
              <input
                type="text"
                value={bankName}
                list="agentdesk-bank-suggestions"
                onChange={(e) => setBankName(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="Chọn hoặc gõ tên ngân hàng (VD: Vietcombank)"
              />
            </div>
            <datalist id="agentdesk-bank-suggestions">
              {BANK_SUGGESTIONS.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Số tài khoản
                </label>
                <input
                  type="text"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white font-tabular font-normal text-[#1C1917]"
                  placeholder="Nhập số tài khoản đại lý"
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
                  placeholder="TEN CHU TAI KHOAN"
                />
              </div>
            </div>
            {hasBankInput && (
              <div className="text-xs" style={{ color: validBankQr ? 'var(--success)' : 'var(--danger)' }}>
                {validBankQr
                  ? 'Đã nhận diện ngân hàng: phiếu sẽ tạo được mã QR chuyển khoản.'
                  : 'Chưa nhận diện được ngân hàng hoặc số tài khoản: chọn tên ngân hàng trong gợi ý và kiểm tra STK (6–19 ký tự).'}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-[#E4DFD4] space-y-2.5">
            <div className="text-xs font-semibold text-[#1C1917]">
              Thông tin pháp lý & chuyên viên phụ trách (để trống mục nào sẽ không in mục đó)
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1C1917] mb-1">
                Tên pháp nhân / công ty
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="VD: CÔNG TY TNHH DU LỊCH & VÉ MÁY BAY..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1C1917] mb-1">
                Địa chỉ
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                placeholder="Số nhà, đường, quận/huyện, tỉnh/thành phố"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Mã số thuế
                </label>
                <input
                  type="text"
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917] font-tabular"
                  placeholder="Mã số thuế"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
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
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Email
                </label>
                <input
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                  placeholder="Email đại lý"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Website
                </label>
                <input
                  type="text"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                  placeholder="tenmien.vn"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Người lập phiếu / Chuyên viên phụ trách
                </label>
                <input
                  type="text"
                  value={issuerName}
                  onChange={(e) => setIssuerName(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white text-[#1C1917]"
                  placeholder="VD: Nguyễn Minh Anh"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1C1917] mb-1">
                  Hiệu lực báo giá (phút)
                </label>
                <input
                  type="number"
                  min={5}
                  max={43200}
                  value={quoteMinutes}
                  onChange={(e) => setQuoteMinutes(e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white font-tabular text-[#1C1917]"
                />
              </div>
            </div>
          </div>
        </div>

        {formError && (
          <div className="text-xs font-semibold" style={{ color: 'var(--danger)' }}>
            {formError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E4DFD4]">
          <div>
            {editingId && profiles.some((p) => p.id === editingId) && (
              <button
                type="button"
                onClick={() => {
                  const target = editingId;
                  setEditingId(null);
                  loadIntoFields(EMPTY_AGENCY_CONFIG);
                  onDeleteProfile(target);
                }}
                className="btn btn-sm btn-secondary"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa hồ sơ này</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn btn-secondary">
              Đóng
            </button>
            <button type="submit" className="btn btn-primary">
              {editingId ? 'Lưu & chọn đại lý này' : 'Thêm & chọn đại lý mới'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
