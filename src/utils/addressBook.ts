import { Passenger, SavedContact } from '../types/airline';
import { normalizeSlashDate, toUnsignedUpperName } from './smartParser';

const STORAGE_KEY = 'agentdesk_passenger_address_book';

export type DuplicateAction = 'skip' | 'overwrite';

export interface BulkSaveEntry {
  contact: Omit<SavedContact, 'id' | 'updatedAt'>;
  duplicateAction: DuplicateAction;
}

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

  // Same rule as bulk import: ID card or passport, else name + date of birth. A name alone is not
  // enough: two customers called NGUYEN VAN AN would overwrite each other.
  const duplicate = findDuplicateContact(
    { name: normName, idNumber: normId, passportNumber: normPassport, dob: passenger.dob },
    existing,
  );
  const matchIdx = duplicate ? existing.findIndex((c) => c.id === duplicate.id) : -1;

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

/**
 * Find an existing contact matching a candidate:
 * 1) Match by ID card (CCCD/CMND) if provided
 * 2) Match by Passport number if provided
 * 3) If neither ID nor Passport is provided, match by normalized Name + DOB
 */
export function findDuplicateContact(
  candidate: {
    name?: string;
    idNumber?: string;
    passportNumber?: string;
    dob?: string;
  },
  existing: SavedContact[],
): SavedContact | undefined {
  const normId = (candidate.idNumber || '').replace(/\s+/g, '');
  const normPassport = (candidate.passportNumber || '').trim().toUpperCase();
  const normName = candidate.name ? toUnsignedUpperName(candidate.name) : '';
  const normDob = candidate.dob ? normalizeSlashDate(candidate.dob) : '';

  if (normId) {
    const byId = existing.find((c) => c.idNumber.replace(/\s+/g, '') === normId);
    if (byId) return byId;
  }

  if (normPassport) {
    const byPassport = existing.find(
      (c) => c.passportNumber.trim().toUpperCase() === normPassport,
    );
    if (byPassport) return byPassport;
  }

  if (!normId && !normPassport && normName && normDob) {
    return existing.find(
      (c) =>
        toUnsignedUpperName(c.name) === normName &&
        normalizeSlashDate(c.dob) === normDob,
    );
  }

  return undefined;
}

/** Save or overwrite multiple contacts in one pass and persist once. */
export function saveContactsBulk(
  existing: SavedContact[],
  entries: BulkSaveEntry[],
): {
  contacts: SavedContact[];
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
} {
  const now = Date.now();
  const working = [...existing];
  const createdContacts: SavedContact[] = [];
  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  entries.forEach((entry, idx) => {
    const cleanName = toUnsignedUpperName(entry.contact.name || '');
    if (!cleanName) return;

    const cleanId = entry.contact.idNumber.replace(/\s+/g, '');
    const cleanPassport = entry.contact.passportNumber.trim().toUpperCase();
    const cleanPassportExpiry = normalizeSlashDate(entry.contact.passportExpiry);
    const cleanDob = normalizeSlashDate(entry.contact.dob);
    const cleanPhone = entry.contact.phone.trim();
    const cleanNote = (entry.contact.note || '').trim();

    const dup = findDuplicateContact(
      {
        name: cleanName,
        idNumber: cleanId,
        passportNumber: cleanPassport,
        dob: cleanDob,
      },
      [...createdContacts, ...working],
    );

    if (dup) {
      if (entry.duplicateAction === 'skip') {
        skippedCount += 1;
        return;
      }

      const mergeContact = (target: SavedContact): SavedContact => ({
        ...target,
        name: cleanName || target.name,
        gender: entry.contact.gender || target.gender,
        idNumber: cleanId || target.idNumber,
        passportNumber: cleanPassport || target.passportNumber,
        passportExpiry: cleanPassportExpiry || target.passportExpiry,
        dob: cleanDob || target.dob,
        phone: cleanPhone || target.phone,
        note: cleanNote || target.note,
        updatedAt: now,
      });

      const createdIdx = createdContacts.findIndex((c) => c.id === dup.id);
      if (createdIdx !== -1) {
        createdContacts[createdIdx] = mergeContact(createdContacts[createdIdx]);
      } else {
        const workingIdx = working.findIndex((c) => c.id === dup.id);
        if (workingIdx !== -1) {
          working[workingIdx] = mergeContact(working[workingIdx]);
        }
      }
      updatedCount += 1;
      return;
    }

    const created: SavedContact = {
      id: `contact-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      gender: entry.contact.gender || 'Nam',
      idNumber: cleanId,
      passportNumber: cleanPassport,
      passportExpiry: cleanPassportExpiry,
      dob: cleanDob,
      phone: cleanPhone,
      note: cleanNote,
      updatedAt: now,
    };
    createdContacts.push(created);
    addedCount += 1;
  });

  const next = [...createdContacts, ...working];
  if (addedCount > 0 || updatedCount > 0) {
    persistSavedContacts(next);
  }
  return { contacts: next, addedCount, updatedCount, skippedCount };
}
