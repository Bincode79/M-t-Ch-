import { AgencyConfig, AgencyProfile } from '../types/airline';

const PROFILES_KEY = 'agentdesk_agency_profiles';
const ACTIVE_ID_KEY = 'agentdesk_active_agency_id';

export const DEFAULT_QUOTE_VALIDITY_MINUTES = 30;

export const EMPTY_AGENCY_CONFIG: AgencyConfig = {
  name: '',
  phone: '',
  bankName: '',
  bankAccountNumber: '',
  bankAccountHolder: '',
  legalName: '',
  address: '',
  taxCode: '',
  license: '',
  email: '',
  website: '',
  issuerName: '',
  quoteValidityMinutes: DEFAULT_QUOTE_VALIDITY_MINUTES,
  logo: '',
};

export function isAgencyConfigured(agency: AgencyConfig): boolean {
  return Boolean(agency.name.trim());
}

export function isBankConfigured(agency: AgencyConfig): boolean {
  return Boolean(
    agency.bankName.trim() &&
      agency.bankAccountNumber.trim() &&
      agency.bankAccountHolder.trim(),
  );
}

type StoredAgencyConfig = Partial<AgencyConfig> & { quoteValidityHours?: number };

/** Older profiles stored hours; 24 was the untouched default, so only a hand-picked value is carried over. */
function readQuoteValidityMinutes(raw: StoredAgencyConfig | null | undefined): number {
  const minutes =
    raw?.quoteValidityMinutes ??
    (raw?.quoteValidityHours && raw.quoteValidityHours !== 24 ? raw.quoteValidityHours * 60 : undefined);
  return typeof minutes === 'number' && minutes >= 5
    ? Math.min(43200, Math.round(minutes))
    : DEFAULT_QUOTE_VALIDITY_MINUTES;
}

function sanitizeAgencyConfig(raw: StoredAgencyConfig | null | undefined): AgencyConfig {
  return {
    name: typeof raw?.name === 'string' ? raw.name : '',
    phone: typeof raw?.phone === 'string' ? raw.phone : '',
    bankName: typeof raw?.bankName === 'string' ? raw.bankName : '',
    bankAccountNumber: typeof raw?.bankAccountNumber === 'string' ? raw.bankAccountNumber : '',
    bankAccountHolder: typeof raw?.bankAccountHolder === 'string' ? raw.bankAccountHolder : '',
    legalName: typeof raw?.legalName === 'string' ? raw.legalName : '',
    address: typeof raw?.address === 'string' ? raw.address : '',
    taxCode: typeof raw?.taxCode === 'string' ? raw.taxCode : '',
    license: typeof raw?.license === 'string' ? raw.license : '',
    email: typeof raw?.email === 'string' ? raw.email : '',
    website: typeof raw?.website === 'string' ? raw.website : '',
    issuerName: typeof raw?.issuerName === 'string' ? raw.issuerName : '',
    quoteValidityMinutes: readQuoteValidityMinutes(raw),
    logo: typeof raw?.logo === 'string' ? raw.logo : '',
  };
}

/** Loads saved agency profiles from localStorage; migrates any custom legacy agency config without hardcoding samples. */
export function loadAgencyState(): { profiles: AgencyProfile[]; activeId: string | null } {
  try {
    const rawProfiles = localStorage.getItem(PROFILES_KEY);
    if (rawProfiles) {
      const parsed = JSON.parse(rawProfiles) as AgencyProfile[];
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .filter((item) => item && typeof item.id === 'string' && item.config)
          .map((item) => ({
            id: item.id,
            config: sanitizeAgencyConfig(item.config),
            updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
          }));
        const savedActive = localStorage.getItem(ACTIVE_ID_KEY);
        const activeId =
          savedActive && cleaned.some((p) => p.id === savedActive)
            ? savedActive
            : cleaned[0]?.id ?? null;
        return { profiles: cleaned, activeId };
      }
    }

    // Migrate legacy single-agency config only if the user actually entered a custom name (never migrate sample placeholder).
    const legacyName = (localStorage.getItem('agentdesk_agency_name') || '').trim();
    if (legacyName && legacyName !== 'Phòng Vé Hàng Không SkyLine') {
      const legacyConfig = sanitizeAgencyConfig({
        name: legacyName,
        phone: localStorage.getItem('agentdesk_agency_phone') || '',
        bankName: localStorage.getItem('agentdesk_agency_bank_name') || '',
        bankAccountNumber: localStorage.getItem('agentdesk_agency_bank_account') || '',
        bankAccountHolder: localStorage.getItem('agentdesk_agency_bank_holder') || '',
        legalName: localStorage.getItem('agentdesk_agency_legal_name') || '',
        address: localStorage.getItem('agentdesk_agency_address') || '',
        taxCode: localStorage.getItem('agentdesk_agency_tax_code') || '',
        license: localStorage.getItem('agentdesk_agency_license') || '',
        email: localStorage.getItem('agentdesk_agency_email') || '',
        website: localStorage.getItem('agentdesk_agency_website') || '',
        issuerName: localStorage.getItem('agentdesk_agency_issuer_name') || '',
        quoteValidityHours: Number(localStorage.getItem('agentdesk_agency_quote_hours')) || undefined,
        logo: localStorage.getItem('agentdesk_agency_logo') || '',
      });
      const profile: AgencyProfile = {
        id: `agency-${Date.now()}`,
        config: legacyConfig,
        updatedAt: Date.now(),
      };
      persistAgencyState([profile], profile.id);
      return { profiles: [profile], activeId: profile.id };
    }
  } catch {
    // Ignore storage errors
  }
  return { profiles: [], activeId: null };
}

export function persistAgencyState(profiles: AgencyProfile[], activeId: string | null): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    if (activeId) {
      localStorage.setItem(ACTIVE_ID_KEY, activeId);
    } else {
      localStorage.removeItem(ACTIVE_ID_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function parseImportedAgencyProfiles(rawText: string): AgencyProfile[] {
  const parsed = JSON.parse(rawText) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { profiles?: unknown }).profiles)
      ? (parsed as { profiles: unknown[] }).profiles
      : [];

  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const cfgSource =
        item.config && typeof item.config === 'object'
          ? (item.config as Partial<AgencyConfig>)
          : (item as Partial<AgencyConfig>);
      const config = sanitizeAgencyConfig(cfgSource);
      return {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `agency-${Date.now()}-${idx}`,
        config,
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      };
    })
    .filter((p) => Boolean(p.config.name.trim()));
}
