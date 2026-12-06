import React, { useEffect, useMemo, useState } from 'react';
import { BookUser, Check, Pencil, Plus, Search, Sparkles, Trash2, UserPlus, X } from 'lucide-react';
import { RouteType, SavedContact } from '../types/airline';
import { parseSmartTextOffline } from '../utils/smartParser';

interface AddressBookModalProps {
  isOpen: boolean;
  contacts: SavedContact[];
  routeType: RouteType;
  /** When non-null, selecting a contact fills that specific passenger row instead of appending */
  targetPassengerIndex: number | null;
  onClose: () => void;
  onImportContacts: (selected: SavedContact[], targetIndex: number | null) => void;
  onSaveContact: (contact: Omit<SavedContact, 'id' | 'updatedAt'>, editingId: string | null) => void;
  onDeleteContact: (id: string) => void;
}

const EMPTY_FORM: Omit<SavedContact, 'id' | 'updatedAt'> = {
  name: '',
  gender: 'Nam',
  idNumber: '',
  passportNumber: '',
  passportExpiry: '',
  dob: '',
  phone: '',
  note: '',
};

export const AddressBookModal: React.FC<AddressBookModalProps> = ({
  isOpen,
  contacts,
  routeType,
  targetPassengerIndex,
  onClose,
  onImportContacts,
  onSaveContact,
  onDeleteContact,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Omit<SavedContact, 'id' | 'updatedAt'>>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [quickText, setQuickText] = useState('');
  const [quickHint, setQuickHint] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setSelectedIds([]);
      setShowEditor(false);
      setEditingId(null);
      setFormData(EMPTY_FORM);
      setFormError(null);
      setQuickText('');
      setQuickHint(null);
    }
  }, [isOpen]);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => {
      return (
        c.name.toLowerCase().includes(q) ||
        c.idNumber.toLowerCase().includes(q) ||
        c.passportNumber.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.note || '').toLowerCase().includes(q)
      );
    });
  }, [contacts, searchQuery]);

  if (!isOpen) return null;

  const isSlotFillMode = targetPassengerIndex !== null;
  const isIntl = routeType === 'international';

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const openCreateForm = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setFormError(null);
    setQuickText('');
    setQuickHint(null);
    setShowEditor(true);
  };

  const applyQuickFill = (raw: string) => {
    const text = raw.trim();
    if (!text) {
      setFormError('Dán họ tên, CCCD, hộ chiếu hoặc số điện thoại rồi bấm Điền nhanh.');
      setQuickHint(null);
      return;
    }
    const parsed = parseSmartTextOffline(text, 'VNA');
    const pax = parsed.passengers[0];
    const hasIdentity = Boolean(
      pax?.name || pax?.idNumber || pax?.passportNumber || pax?.phone || pax?.dob,
    );
    if (!pax || !hasIdentity) {
      setFormError(
        'Chưa nhận ra thông tin. Thử: NGUYEN VAN AN nam, CCCD 001090012345, HC C9123456 hết hạn 15/08/2033, sinh 12/05/1988, SĐT 0912345678.',
      );
      setQuickHint(null);
      return;
    }
    const noteMatch = text.match(
      /(?:ghi\s*chú|ghi\s*chu|thẻ\s*hội\s*viên|the\s*hoi\s*vien|lotusmiles|bông\s*sen)\s*[:\-–]?\s*([^\n]{2,80})/i,
    );
    setFormData((prev) => ({
      ...prev,
      name: pax.name?.trim() ? pax.name.trim().toUpperCase() : prev.name,
      gender: pax.gender || prev.gender,
      idNumber: pax.idNumber || prev.idNumber,
      passportNumber: (pax.passportNumber || prev.passportNumber).toUpperCase(),
      passportExpiry: pax.passportExpiry || prev.passportExpiry,
      dob: pax.dob || prev.dob,
      phone: pax.phone || prev.phone,
      note: noteMatch?.[1]?.trim() || prev.note,
    }));
    setFormError(null);
    setQuickHint('Đã điền các ô nhận ra được. Kiểm tra lại trước khi lưu vào sổ.');
  };

  const openEditForm = (contact: SavedContact) => {
    setEditingId(contact.id);
    setFormData({
      name: contact.name,
      gender: contact.gender,
      idNumber: contact.idNumber,
      passportNumber: contact.passportNumber,
      passportExpiry: contact.passportExpiry,
      dob: contact.dob,
      phone: contact.phone,
      note: contact.note || '',
    });
    setFormError(null);
    setShowEditor(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setFormError('Vui lòng nhập họ và tên hành khách.');
      return;
    }
    onSaveContact(
      {
        ...formData,
        name: formData.name.trim().toUpperCase(),
        idNumber: formData.idNumber.trim(),
        passportNumber: formData.passportNumber.trim().toUpperCase(),
        passportExpiry: formData.passportExpiry.trim(),
        dob: formData.dob.trim(),
        phone: formData.phone.trim(),
        note: (formData.note || '').trim(),
      },
      editingId,
    );
    setShowEditor(false);
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setFormError(null);
  };

  const handleConfirmMultiImport = () => {
    const picked = contacts.filter((c) => selectedIds.includes(c.id));
    if (picked.length === 0) return;
    onImportContacts(picked, null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(28, 25, 23, 0.4)' }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="surface-white rounded-[6px] max-w-2xl w-full max-h-[88vh] flex flex-col border border-[#E4DFD4] overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E4DFD4] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[6px] surface-brand flex items-center justify-center shrink-0">
              <BookUser className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#1C1917] truncate">
                {isSlotFillMode
                  ? `Chọn khách điền vào Hành khách #${targetPassengerIndex + 1}`
                  : 'Sổ hành khách thân thiết'}
              </h3>
              <p className="text-xs text-[#1C1917] truncate">
                {contacts.length} khách hàng đã lưu · Tự động điền thông tin {isIntl ? 'quốc tế' : 'nội địa'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!showEditor && (
              <button
                type="button"
                onClick={openCreateForm}
                className="px-3 py-1.5 rounded-[6px] surface-brand text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm khách mới</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng sổ hành khách"
              className="p-1.5 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {/* Create / Edit Contact Form */}
          {showEditor && (
            <form
              onSubmit={handleFormSubmit}
              className="p-4 rounded-[6px] border border-[#E4DFD4] bg-white space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[#1C1917]">
                  {editingId ? 'Cập nhật thông tin hành khách' : 'Lưu hành khách mới vào sổ'}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowEditor(false);
                    setEditingId(null);
                    setFormError(null);
                  }}
                  className="px-3 py-1 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-normal text-[#1C1917] cursor-pointer"
                >
                  Hủy
                </button>
              </div>

              {formError && (
                <div className="text-xs font-normal text-[#1C1917] bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
                  {formError}
                </div>
              )}

              <div className="rounded-[6px] border border-[#E4DFD4] bg-[#F7F4EC] p-3 space-y-2">
                <label htmlFor="address-book-quick-fill" className="block text-xs font-semibold text-[#1C1917]">
                  Nhập nhanh
                </label>
                <textarea
                  id="address-book-quick-fill"
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (!pasted.trim()) return;
                    e.preventDefault();
                    setQuickText(pasted);
                    applyQuickFill(pasted);
                  }}
                  rows={3}
                  placeholder="Dán một dòng: NGUYEN VAN AN nam, CCCD 001090012345, hộ chiếu C9123456 hết hạn 15/08/2033, sinh 12/05/1988, SĐT 0912345678, thẻ hội viên VN123456"
                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-2 text-xs text-[#1C1917] leading-snug"
                  style={{ minHeight: '72px' }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applyQuickFill(quickText)}
                    className="btn btn-sm btn-primary"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Điền nhanh
                  </button>
                  {quickHint && <span className="text-xs text-[#047857]">{quickHint}</span>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">
                    Họ và tên (không dấu) *
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, name: e.target.value.toUpperCase() }))
                    }
                    placeholder="NGUYEN VAN AN"
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">
                    Giới tính
                  </label>
                  <select
                    value={formData.gender}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        gender: e.target.value as 'Nam' | 'Nữ',
                      }))
                    }
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                  >
                    <option value="Nam">Nam</option>
                    <option value="Nữ">Nữ</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">Số CCCD</label>
                  <input
                    type="text"
                    value={formData.idNumber}
                    onChange={(e) => setFormData((prev) => ({ ...prev, idNumber: e.target.value }))}
                    placeholder="001090012345"
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">
                    Số hộ chiếu (Passport)
                  </label>
                  <input
                    type="text"
                    value={formData.passportNumber}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        passportNumber: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="C9123456"
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-mono-num text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">
                    Hết hạn hộ chiếu
                  </label>
                  <input
                    type="text"
                    value={formData.passportExpiry}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, passportExpiry: e.target.value }))
                    }
                    placeholder="15/08/2033"
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">
                    Ngày sinh
                  </label>
                  <input
                    type="text"
                    value={formData.dob}
                    onChange={(e) => setFormData((prev) => ({ ...prev, dob: e.target.value }))}
                    placeholder="15/03/1990"
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">
                    Số điện thoại
                  </label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="0909 123 456"
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-normal text-[#1C1917] mb-1">
                    Ghi chú / Thẻ hội viên
                  </label>
                  <input
                    type="text"
                    value={formData.note || ''}
                    onChange={(e) => setFormData((prev) => ({ ...prev, note: e.target.value }))}
                    placeholder="Lotusmiles, VIP..."
                    className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditor(false);
                    setEditingId(null);
                  }}
                  className="px-3.5 py-2 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-normal text-[#1C1917] cursor-pointer"
                >
                  Đóng biểu mẫu
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[6px] surface-brand text-xs font-bold cursor-pointer"
                >
                  {editingId ? 'Lưu thay đổi' : 'Lưu vào sổ'}
                </button>
              </div>
            </form>
          )}

          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#1C1917] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên hành khách, số CCCD, hộ chiếu, SĐT hoặc ghi chú..."
              className="w-full rounded-[6px] border border-[#E4DFD4] bg-white pl-9 pr-3 py-2 text-sm text-[#1C1917]"
            />
          </div>

          {/* Contact List */}
          {contacts.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-[6px] border border-dashed border-[#E4DFD4] bg-white space-y-2.5">
              <p className="text-sm font-normal text-[#1C1917]">Sổ hành khách đang trống</p>
              <p className="text-xs text-[#1C1917] max-w-sm mx-auto">
                Lưu thông tin khách bay thường xuyên tại đây hoặc nhấn &ldquo;Lưu vào sổ&rdquo; trên thẻ hành khách để tự động điền nhanh cho các đơn sau.
              </p>
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] surface-brand text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm hành khách đầu tiên</span>
              </button>
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-[6px] border border-[#E4DFD4] bg-white text-xs text-[#1C1917]">
              Không tìm thấy hành khách nào khớp với &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            <div className="divide-y divide-[#E4DFD4] border border-[#E4DFD4] rounded-[6px] overflow-hidden bg-white">
              {filteredContacts.map((contact) => {
                const isSelected = selectedIds.includes(contact.id);
                const titlePrefix = contact.gender === 'Nam' ? 'MR' : 'MS';
                return (
                  <div
                    key={contact.id}
                    className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${isSelected ? 'bg-white border-[#E4DFD4]' : ''}`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {!isSlotFillMode && (
                        <button
                          type="button"
                          onClick={() => toggleSelect(contact.id)}
                          aria-label={`Chọn ${contact.name}`}
                          className={`mt-0.5 w-5 h-5 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] flex items-center justify-center shrink-0 cursor-pointer ${
                            isSelected ? 'surface-brand border-[#E4DFD4] text-white' : ''
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                        </button>
                      )}

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-bold text-[#1C1917]">
                            {titlePrefix} {contact.name}
                          </span>
                          <span className="text-xs text-[#1C1917]">·</span>
                          <span className="text-xs text-[#1C1917]">{contact.gender}</span>
                          {contact.note && (
                            <>
                              <span className="text-xs text-[#1C1917]">·</span>
                              <span className="text-xs font-normal text-[#1C1917]">
                                {contact.note}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#1C1917]">
                          {contact.idNumber && (
                            <span>
                              CCCD:{' '}
                              <span className="font-tabular font-normal text-[#1C1917]">
                                {contact.idNumber}
                              </span>
                            </span>
                          )}
                          {contact.passportNumber && (
                            <span>
                              Hộ chiếu:{' '}
                              <span className="font-mono-num font-normal text-[#1C1917]">
                                {contact.passportNumber}
                              </span>
                              {contact.passportExpiry && (
                                <span className="font-tabular text-[#1C1917]">
                                  {' '}
                                  (HSD {contact.passportExpiry})
                                </span>
                              )}
                            </span>
                          )}
                          {contact.dob && (
                            <span>
                              NS:{' '}
                              <span className="font-tabular font-normal text-[#1C1917]">
                                {contact.dob}
                              </span>
                            </span>
                          )}
                          {contact.phone && (
                            <span>
                              SĐT:{' '}
                              <span className="font-tabular font-normal text-[#1C1917]">
                                {contact.phone}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => {
                          onImportContacts([contact], targetPassengerIndex);
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-[6px] surface-brand text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>
                          {isSlotFillMode ? `Điền vào HK #${targetPassengerIndex + 1}` : 'Nhập khách'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(contact)}
                        aria-label={`Sửa ${contact.name}`}
                        className="p-2 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteContact(contact.id)}
                        aria-label={`Xóa ${contact.name}`}
                        className="p-2 rounded-[6px] border border-[#E4DFD4] bg-white text-[#1C1917] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#E4DFD4] bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-[#1C1917]">
            {!isSlotFillMode && selectedIds.length > 0
              ? `Đã chọn ${selectedIds.length} hành khách để thêm vào danh sách`
              : 'Dữ liệu lưu cục bộ trên trình duyệt đại lý (localStorage)'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-[6px] border border-[#E4DFD4] bg-white text-xs font-normal text-[#1C1917] cursor-pointer"
            >
              Đóng
            </button>
            {!isSlotFillMode && selectedIds.length > 0 && (
              <button
                type="button"
                onClick={handleConfirmMultiImport}
                className="px-4 py-2 rounded-[6px] surface-brand text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                Nhập {selectedIds.length} hành khách đã chọn
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
