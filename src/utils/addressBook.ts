import { Passenger, SavedContact } from '../types/airline';

const STORAGE_KEY = 'agentdesk_passenger_address_book';

const SEED_CONTACTS: SavedContact[] = [
  {
    id: 'contact-seed-1',
    name: 'NGUYEN MINH QUAN',
    gender: 'Nam',
    idNumber: '001085024681',
    passportNumber: 'C8821450',
    passportExpiry: '12/06/2032',
    dob: '14/04/1985',
    phone: '0904 222 888',
    note: 'Lotusmiles Gold',
    updatedAt: 1733000000000,
  },
  {
    id: 'contact-seed-2',
    name: 'LE THI HONG NHUNG',
    gender: 'Nữ',
    idNumber: '079191038472',
    passportNumber: 'C9154720',
    passportExpiry: '28/11/2033',
    dob: '03/08/1991',
    phone: '0938 666 512',
    note: 'Khách doanh nghiệp',
    updatedAt: 1732900000000,
  },
];

export function loadSavedContacts(): SavedContact[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_CONTACTS));
      return SEED_CONTACTS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedContact[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedContacts(contacts: SavedContact[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(contacts));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertContactFromPassenger(
  existing: SavedContact[],
  passenger: Passenger,
  note?: string,
): { contacts: SavedContact[]; updated: boolean } {
  const normName = passenger.name.trim().toUpperCase();
  const normId = passenger.idNumber.trim();
  const normPassport = passenger.passportNumber.trim().toUpperCase();

  const matchIdx = existing.findIndex((c) => {
    if (normId && c.idNumber.trim() === normId) return true;
    if (normPassport && c.passportNumber.trim().toUpperCase() === normPassport) return true;
    return normName.length > 0 && c.name.trim().toUpperCase() === normName;
  });

  if (matchIdx !== -1) {
    const current = existing[matchIdx];
    const updatedContact: SavedContact = {
      ...current,
      name: normName || current.name,
      gender: passenger.gender,
      idNumber: normId,
      passportNumber: normPassport,
      passportExpiry: passenger.passportExpiry.trim(),
      dob: passenger.dob.trim(),
      phone: passenger.phone.trim(),
      note: note !== undefined ? note.trim() : current.note,
      updatedAt: Date.now(),
    };
    const next = [updatedContact, ...existing.filter((_, i) => i !== matchIdx)];
    persistSavedContacts(next);
    return { contacts: next, updated: true };
  }

  const created: SavedContact = {
    id: `contact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: normName || 'KHACH HANG',
    gender: passenger.gender,
    idNumber: normId,
    passportNumber: normPassport,
    passportExpiry: passenger.passportExpiry.trim(),
    dob: passenger.dob.trim(),
    phone: passenger.phone.trim(),
    note: note?.trim() || '',
    updatedAt: Date.now(),
  };

  const next = [created, ...existing];
  persistSavedContacts(next);
  return { contacts: next, updated: false };
}
