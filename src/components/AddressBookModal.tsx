import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookUser,
  Check,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { BulkPassengerType, RouteType, SavedContact } from '../types/airline';
import {
  BulkSaveEntry,
  DuplicateAction,
  findDuplicateContact,
} from '../utils/addressBook';
import {
  parseBulkPassengers,
  parseSinglePassengerLine,
  resolveBulkPassengerType,
  validateBulkPassengerFields,
} from '../utils/smartParser';
import { parseFlightDate, passengerTitle } from '../utils/passengers';

interface AddressBookModalProps {
  isOpen: boolean;
  contacts: SavedContact[];
  routeType: RouteType;
  /** Departure date of the current itinerary: age class is measured on the day of travel. */
  flightDate?: string;
  /** When non-null, selecting a contact fills that specific passenger row instead of appending */
  targetPassengerIndex: number | null;
  onClose: () => void;
  onImportContacts: (selected: SavedContact[], targetIndex: number | null) => void;
  onSaveContact: (contact: Omit<SavedContact, 'id' | 'updatedAt'>, editingId: string | null) => void;
  onSaveContactsBulk: (entries: BulkSaveEntry[]) => void;
  onDeleteContact: (id: string) => void;
}

interface BulkContactDraft {
  id: string;
  lineNumber: number;
  originalLine: string;
  name: string;
  gender: 'Nam' | 'Nữ';
  idNumber: string;
  passportNumber: string;
  passportExpiry: string;
  dob: string;
  phone: string;
  note: string;
  duplicateAction: DuplicateAction;
  isEditing: boolean;
}

const PASSENGER_TYPE_LABELS: Record<BulkPassengerType, string> = {
  adult: 'Người lớn',
  child: 'Trẻ em',
  infant: 'Em bé',
};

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
  flightDate,
  targetPassengerIndex,
  onClose,
  onImportContacts,
  onSaveContact,
  onSaveContactsBulk,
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
  const [bulkDrafts, setBulkDrafts] = useState<BulkContactDraft[] | null>(null);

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
      setBulkDrafts(null);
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

  const bulkMeta = useMemo(() => {
    if (!bulkDrafts) return null;
    const rows = bulkDrafts.map((draft) => {
      const errors = validateBulkPassengerFields(draft);
      const passengerType = resolveBulkPassengerType(
        draft.dob,
        draft.note ? `${draft.note} ${draft.originalLine}` : draft.originalLine,
        parseFlightDate(flightDate) ?? new Date(),
      );
      const duplicateContact = findDuplicateContact(draft, contacts);
      return { draft, errors, passengerType, duplicateContact };
    });

    const errorCount = rows.filter((r) => r.errors.length > 0).length;
    const duplicateCount = rows.filter((r) => Boolean(r.duplicateContact)).length;
    const saveableEntries: BulkSaveEntry[] = rows
      .filter(
        (r) =>
          r.errors.length === 0 &&
          (!r.duplicateContact || r.draft.duplicateAction === 'overwrite'),
      )
      .map((r) => ({
        contact: {
          name: r.draft.name.trim().toUpperCase(),
          gender: r.draft.gender,
          idNumber: r.draft.idNumber.trim(),
          passportNumber: r.draft.passportNumber.trim().toUpperCase(),
          passportExpiry: r.draft.passportExpiry.trim(),
          dob: r.draft.dob.trim(),
          phone: r.draft.phone.trim(),
          note: r.draft.note.trim(),
        },
        duplicateAction: r.draft.duplicateAction,
      }));

    return {
      rows,
      errorCount,
      duplicateCount,
      saveableEntries,
    };
  }, [bulkDrafts, contacts, flightDate]);

  if (!isOpen) return null;

  const isSlotFillMode = targetPassengerIndex !== null;
  const isIntl = routeType === 'international';
  const isBulkMode = bulkDrafts !== null && editingId === null;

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
    setBulkDrafts(null);
    setShowEditor(true);
  };

  const applyQuickFill = (raw: string) => {
    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      setFormError('Dán họ tên, CCCD, hộ chiếu hoặc số điện thoại rồi bấm Điền nhanh.');
      setQuickHint(null);
      setBulkDrafts(null);
      return;
    }

    if (lines.length >= 2 && editingId === null) {
      const result = parseBulkPassengers(lines.join('\n'), 'VNA');
      if (result.total === 0) {
        // Flight / fare text belongs in "Nhập nhanh thông tin vé", not in the passenger book.
        setBulkDrafts(null);
        setQuickHint(null);
        setFormError(
          'Nội dung có lịch bay hoặc giá vé, không phải danh sách hành khách. Hãy dán vào ô "Nhập nhanh thông tin vé".',
        );
        return;
      }
      const drafts: BulkContactDraft[] = result.items.map((item) => ({
        id: item.id,
        lineNumber: item.lineNumber,
        originalLine: item.originalLine,
        name: item.passenger.name?.trim() ? item.passenger.name.trim().toUpperCase() : '',
        gender: item.passenger.gender || 'Nam',
        idNumber: item.passenger.idNumber || '',
        passportNumber: (item.passenger.passportNumber || '').toUpperCase(),
        passportExpiry: item.passenger.passportExpiry || '',
        dob: item.passenger.dob || '',
        phone: item.passenger.phone || '',
        note: item.passenger.note || '',
        duplicateAction: 'skip',
        isEditing: false,
      }));
      setBulkDrafts(drafts);
      setFormError(null);
      setQuickHint(
        `Đã nhận diện ${drafts.length} hành khách. Kiểm tra hoặc sửa nhanh trước khi lưu hàng loạt.`,
      );
      return;
    }

    // Single line: preserve classic single-contact quick-fill workflow
    setBulkDrafts(null);
    const { passenger: pax } = parseSinglePassengerLine(lines[0], 'VNA');
    const hasIdentity = Boolean(
      pax.name || pax.idNumber || pax.passportNumber || pax.phone || pax.dob,
    );
    if (!hasIdentity) {
      setFormError(
        'Chưa nhận ra thông tin. Thử: NGUYEN VAN AN nam, CCCD 001090012345, HC C9123456 hết hạn 15/08/2033, sinh 12/05/1988, SĐT 0912345678.',
      );
      setQuickHint(null);
      return;
    }
    setFormData((prev) => ({
      ...prev,
      name: pax.name?.trim() ? pax.name.trim().toUpperCase() : prev.name,
      gender: pax.gender || prev.gender,
      idNumber: pax.idNumber || prev.idNumber,
      passportNumber: (pax.passportNumber || prev.passportNumber).toUpperCase(),
      passportExpiry: pax.passportExpiry || prev.passportExpiry,
      dob: pax.dob || prev.dob,
      phone: pax.phone || prev.phone,
      note: pax.note || prev.note,
    }));
    setFormError(null);
    setQuickHint('Đã điền các ô nhận ra được. Kiểm tra lại trước khi lưu vào sổ.');
  };

  const updateBulkDraft = (id: string, patch: Partial<BulkContactDraft>) => {
    setBulkDrafts((prev) =>
      prev ? prev.map((item) => (item.id === id ? { ...item, ...patch } : item)) : null,
    );
  };

  const removeBulkDraft = (id: string) => {
    setBulkDrafts((prev) => {
      if (!prev) return null;
      const next = prev.filter((item) => item.id !== id);
      return next.length > 0 ? next : null;
    });
  };

  const setAllDuplicateAction = (action: DuplicateAction) => {
    setBulkDrafts((prev) =>
      prev ? prev.map((item) => ({ ...item, duplicateAction: action })) : null,
    );
  };

  const openEditForm = (contact: SavedContact) => {
    setEditingId(contact.id);
    setBulkDrafts(null);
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
    setQuickHint(null);
    setShowEditor(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBulkMode && bulkMeta) {
      if (bulkMeta.saveableEntries.length === 0) {
        setFormError('Chưa có hành khách hợp lệ nào để lưu. Hãy sửa dòng lỗi hoặc chọn cập nhật đè.');
        return;
      }
      onSaveContactsBulk(bulkMeta.saveableEntries);
      setShowEditor(false);
      setBulkDrafts(null);
      setQuickText('');
      setQuickHint(null);
      setFormError(null);
      onClose();
      return;
    }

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
                  {editingId
                    ? 'Cập nhật thông tin hành khách'
                    : isBulkMode
                      ? 'Nhập hàng loạt hành khách vào sổ'
                      : 'Lưu hành khách mới vào sổ'}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowEditor(false);
                    setEditingId(null);
                    setBulkDrafts(null);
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
                  Nhập nhanh (1 dòng hoặc nhiều dòng)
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
                  placeholder={
                    'Dán 1 dòng để điền form hoặc mỗi dòng 1 hành khách để lưu hàng loạt:\nNGUYEN VAN AN nam, CCCD 001090012345, HC C9123456 hết hạn 15/08/2033, sinh 12/05/1988, SĐT 0912345678, Lotusmiles Gold'
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-2 text-xs text-[#1C1917] leading-snug"
                  style={{ minHeight: '76px' }}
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

              {/* Bulk Preview UI (2+ lines) */}
              {isBulkMode && bulkMeta ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#1C1917]">
                        Đã nhận diện {bulkMeta.rows.length} hành khách
                      </span>
                      {bulkMeta.errorCount > 0 && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-[6px] border border-[#F59E0B] bg-[#FFFBEB] text-[#92400E]">
                          {bulkMeta.errorCount} dòng cần kiểm tra
                        </span>
                      )}
                      {bulkMeta.duplicateCount > 0 && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-[6px] border border-[#E4DFD4] bg-[#F7F4EC] text-[#1C1917]">
                          {bulkMeta.duplicateCount} đã có trong sổ
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setBulkDrafts(null);
                        setQuickHint(null);
                      }}
                      className="text-xs text-[#1C1917] underline underline-offset-2 cursor-pointer"
                    >
                      Chuyển về nhập 1 khách
                    </button>
                  </div>

                  {bulkMeta.duplicateCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#E4DFD4] bg-[#F7F4EC] px-3 py-2 text-xs text-[#1C1917]">
                      <span>Xử lý khách đã có trong sổ:</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAllDuplicateAction('skip')}
                          className="btn btn-sm btn-secondary"
                        >
                          Bỏ qua tất cả
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllDuplicateAction('overwrite')}
                          className="btn btn-sm btn-secondary"
                        >
                          Cập nhật đè tất cả
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    {bulkMeta.rows.map(({ draft, errors, passengerType, duplicateContact }) => {
                      const hasErrors = errors.length > 0;
                      const isSkippedDuplicate =
                        Boolean(duplicateContact) && draft.duplicateAction === 'skip';
                      const docParts = [
                        draft.idNumber ? `CCCD ${draft.idNumber}` : '',
                        draft.passportNumber
                          ? `HC ${draft.passportNumber}${draft.passportExpiry ? ` (HSD ${draft.passportExpiry})` : ''}`
                          : '',
                      ].filter(Boolean);

                      return (
                        <div
                          key={draft.id}
                          className={`rounded-[6px] border p-3 space-y-2 transition-colors ${
                            hasErrors
                              ? 'border-[#F59E0B] bg-[#FFFBEB]'
                              : isSkippedDuplicate
                                ? 'border-[#E4DFD4] bg-[#F7F4EC]'
                                : 'border-[#E4DFD4] bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-sm font-bold break-words ${
                                    draft.name.trim() ? 'text-[#1C1917]' : 'text-[#B91C1C]'
                                  }`}
                                >
                                  {draft.name.trim() || 'Chưa có họ tên'}
                                </span>
                                <span className="text-xs px-2 py-0.5 rounded-[6px] border border-[#E4DFD4] bg-[#F7F4EC] text-[#1C1917]">
                                  {PASSENGER_TYPE_LABELS[passengerType]}
                                </span>
                                {duplicateContact && (
                                  <span className="text-xs font-semibold px-2 py-0.5 rounded-[6px] border border-[#FCD34D] bg-[#FEF3C7] text-[#92400E]">
                                    Đã có trong sổ
                                  </span>
                                )}
                              </div>

                              {/* Compact mobile-first summary of all fields */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-xs text-[#1C1917]">
                                <div>
                                  <span className="font-semibold">Giới tính:</span> {draft.gender}
                                </div>
                                <div>
                                  <span className="font-semibold">Ngày sinh:</span>{' '}
                                  <span className="font-tabular">{draft.dob || '—'}</span>
                                </div>
                                <div className="sm:col-span-2">
                                  <span className="font-semibold">CCCD/Hộ chiếu:</span>{' '}
                                  <span className="font-tabular">
                                    {docParts.length > 0 ? docParts.join(' · ') : '—'}
                                  </span>
                                </div>
                                <div>
                                  <span className="font-semibold">SĐT:</span>{' '}
                                  <span className="font-tabular">{draft.phone || '—'}</span>
                                </div>
                                <div>
                                  <span className="font-semibold">Ghi chú:</span>{' '}
                                  {draft.note || '—'}
                                </div>
                              </div>

                              {hasErrors && (
                                <div className="flex items-start gap-1.5 text-xs text-[#B91C1C]">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{errors.join(' · ')}</span>
                                </div>
                              )}

                              {duplicateContact && (
                                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-[#1C1917]">
                                  <span>Trùng với {duplicateContact.name}:</span>
                                  <div className="inline-flex rounded-[6px] border border-[#D4CFC3] bg-white overflow-hidden">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateBulkDraft(draft.id, { duplicateAction: 'skip' })
                                      }
                                      className={`px-2.5 py-1 text-xs cursor-pointer ${
                                        draft.duplicateAction === 'skip'
                                          ? 'surface-brand font-bold'
                                          : 'bg-white text-[#1C1917]'
                                      }`}
                                    >
                                      Bỏ qua
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateBulkDraft(draft.id, { duplicateAction: 'overwrite' })
                                      }
                                      className={`px-2.5 py-1 text-xs border-l border-[#D4CFC3] cursor-pointer ${
                                        draft.duplicateAction === 'overwrite'
                                          ? 'surface-brand font-bold'
                                          : 'bg-white text-[#1C1917]'
                                      }`}
                                    >
                                      Cập nhật đè
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  updateBulkDraft(draft.id, { isEditing: !draft.isEditing })
                                }
                                aria-label={`Sửa nhanh ${draft.name || `dòng ${draft.lineNumber}`}`}
                                className="btn btn-sm btn-secondary"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{draft.isEditing ? 'Xong' : 'Sửa'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => removeBulkDraft(draft.id)}
                                aria-label={`Xóa ${draft.name || `dòng ${draft.lineNumber}`}`}
                                className="p-1.5 rounded-[6px] border border-[#E4DFD4] bg-white text-[#B91C1C] cursor-pointer min-h-[30px] min-w-[30px] flex items-center justify-center"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Inline Quick Edit Form */}
                          {draft.isEditing && (
                            <div className="pt-2.5 mt-1 border-t border-[#E4DFD4] grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Họ và tên (không dấu) *
                                </label>
                                <input
                                  type="text"
                                  value={draft.name}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, {
                                      name: e.target.value.toUpperCase(),
                                    })
                                  }
                                  placeholder="NGUYEN VAN AN"
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                                />
                              </div>
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Giới tính
                                </label>
                                <select
                                  value={draft.gender}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, {
                                      gender: e.target.value as 'Nam' | 'Nữ',
                                    })
                                  }
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                                >
                                  <option value="Nam">Nam</option>
                                  <option value="Nữ">Nữ</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Ngày sinh
                                </label>
                                <input
                                  type="text"
                                  value={draft.dob}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, { dob: e.target.value })
                                  }
                                  placeholder="15/03/1990"
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                                />
                              </div>
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Số CCCD
                                </label>
                                <input
                                  type="text"
                                  value={draft.idNumber}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, { idNumber: e.target.value })
                                  }
                                  placeholder="001090012345"
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                                />
                              </div>
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Số hộ chiếu
                                </label>
                                <input
                                  type="text"
                                  value={draft.passportNumber}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, {
                                      passportNumber: e.target.value.toUpperCase(),
                                    })
                                  }
                                  placeholder="C9123456"
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-mono-num text-[#1C1917]"
                                />
                              </div>
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Hết hạn hộ chiếu
                                </label>
                                <input
                                  type="text"
                                  value={draft.passportExpiry}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, { passportExpiry: e.target.value })
                                  }
                                  placeholder="15/08/2033"
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                                />
                              </div>
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Số điện thoại
                                </label>
                                <input
                                  type="text"
                                  value={draft.phone}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, { phone: e.target.value })
                                  }
                                  placeholder="0909 123 456"
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                                />
                              </div>
                              <div>
                                <label className="block text-xs text-[#1C1917] mb-1">
                                  Ghi chú / Thẻ hội viên
                                </label>
                                <input
                                  type="text"
                                  value={draft.note}
                                  onChange={(e) =>
                                    updateBulkDraft(draft.id, { note: e.target.value })
                                  }
                                  placeholder="Lotusmiles, Trẻ em, VIP..."
                                  className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 text-[#1C1917]"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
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
                </>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditor(false);
                    setEditingId(null);
                    setBulkDrafts(null);
                  }}
                  className="btn btn-secondary"
                >
                  Đóng biểu mẫu
                </button>
                {isBulkMode && bulkMeta ? (
                  <button
                    type="submit"
                    disabled={bulkMeta.saveableEntries.length === 0}
                    className="btn btn-primary"
                  >
                    Lưu tất cả ({bulkMeta.saveableEntries.length} hành khách)
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn btn-primary"
                  >
                    {editingId ? 'Lưu thay đổi' : 'Lưu vào sổ'}
                  </button>
                )}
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
                const titlePrefix = passengerTitle(contact, flightDate);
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
