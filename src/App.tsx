import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  BookUser,
  Building2,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Link2,
  Mail,
  Plus,
  Printer,
  QrCode,
  ChevronUp,
  ChevronDown,
  Redo2,
  RotateCcw,
  Share2,
  Shield,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { AddOnServicesPanel } from './components/AddOnServicesPanel';
import { AddressBookModal } from './components/AddressBookModal';
import { AgencyModal } from './components/AgencyModal';
import { AirlineLogoMini, AirlineTailFin } from './components/AirlineLogos';
import { BaggageAllowanceStrip } from './components/BaggageAllowanceStrip';
import { PastedImageAsset, SmartQuickFillPanel } from './components/SmartQuickFillPanel';
import { TicketPreviewCard } from './components/TicketPreviewCard';
import { useFlightHistory } from './hooks/useFlightHistory';
import { useAirlineSelection } from './hooks/useAirlineSelection';
import { buildCustomerEmailContent } from './utils/emailFormatter';
import { runSmartQuickFillParse } from './utils/smartParser';
import { computeFinalPrice, resolvePayment } from './utils/payment';
import { detectSampleData } from './utils/documents';
import {
  AIRLINE_ORDER,
  AIRLINES,
  AIRPORT_DICTIONARY,
  buildAirlineVerifyUrl,
  INITIAL_FLIGHT_INFO,
  INITIAL_PASSENGERS,
  INITIAL_PRICING,
  SAMPLE_GDS_TEXT,
  STATUS_OPTIONS,
} from './data/airlines';
import {
  AgencyConfig,
  AirlineCode,
  AppMode,
  DiscountType,
  FlightInfo,
  Passenger,
  PassengerPrivacyConfig,
  TicketVisibility,
  DEFAULT_TICKET_VISIBILITY,
  PaymentInfo,
  PricingInfo,
  RouteType,
  SavedBooking,
  SavedContact,
  SmartQuickFillSummary,
} from './types/airline';
import {
  loadSavedContacts,
  persistSavedContacts,
  upsertContactFromPassenger,
} from './utils/addressBook';
import {
  formatCurrency,
  generateRandomPNR,
  generateTicketNumbers,
  normalizeTicketNumber,
  parseCurrency,
  sanitizePercentInput,
} from './utils/formatters';

const MODE_TABS: { id: AppMode; label: string }[] = [
  { id: 'quote', label: '1. Báo giá chặng bay' },
  { id: 'confirm', label: '2. Xác nhận đặt vé' },
  { id: 'pnr', label: '3. Tạo mã đặt chỗ' },
  { id: 'eticket', label: '4. Xuất vé điện tử' },
  { id: 'boarding', label: '5. Thẻ lên máy bay' },
  { id: 'invoice', label: '6. Hóa đơn thanh toán' },
];

function loadInitialAgency(): AgencyConfig {
  try {
    return {
      name: localStorage.getItem('agentdesk_agency_name') || 'Phòng Vé Hàng Không SkyLine',
      phone: localStorage.getItem('agentdesk_agency_phone') || '0909 888 999',
      bankName: localStorage.getItem('agentdesk_agency_bank_name') || 'Vietcombank - CN TP.HCM',
      bankAccountNumber: localStorage.getItem('agentdesk_agency_bank_account') || '0071 0012 34567',
      bankAccountHolder:
        localStorage.getItem('agentdesk_agency_bank_holder') || 'PHONG VE HANG KHONG SKYLINE',
      legalName: localStorage.getItem('agentdesk_agency_legal_name') || '',
      address: localStorage.getItem('agentdesk_agency_address') || '',
      taxCode: localStorage.getItem('agentdesk_agency_tax_code') || '',
      license: localStorage.getItem('agentdesk_agency_license') || '',
      email: localStorage.getItem('agentdesk_agency_email') || '',
      website: localStorage.getItem('agentdesk_agency_website') || '',
      quoteValidityHours: Number(localStorage.getItem('agentdesk_agency_quote_hours')) || 24,
    };
  } catch {
    return {
      name: 'Phòng Vé Hàng Không SkyLine',
      phone: '0909 888 999',
      bankName: 'Vietcombank - CN TP.HCM',
      bankAccountNumber: '0071 0012 34567',
      bankAccountHolder: 'PHONG VE HANG KHONG SKYLINE',
    };
  }
}

function loadInitialSavedBookings(): SavedBooking[] {
  try {
    const raw = localStorage.getItem('agentdesk_bookings');
    return raw ? (JSON.parse(raw) as SavedBooking[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('quote');
  const [routeType, setRouteType] = useState<RouteType>('domestic');
  const {
    flight,
    updateFlight: setFlight,
    undo: undoFlight,
    redo: redoFlight,
    canUndo: canUndoFlight,
    canRedo: canRedoFlight,
    undoCount: flightUndoCount,
    redoCount: flightRedoCount,
    maxHistory: flightMaxHistory,
  } = useFlightHistory(INITIAL_FLIGHT_INFO);
  const [airlineCode, setAirlineCode] = useState<AirlineCode>('VNA');
  const [selectedFareIdx, setSelectedFareIdx] = useState<number>(1);
  const airline = AIRLINES[airlineCode];

  const handleSelectAirline = useCallback(
    (code: AirlineCode, applyDefaults: boolean) => {
      const prevVerifyPrefix = AIRLINES[airlineCode].verifyUrl;
      const cfg = AIRLINES[code];
      setAirlineCode(code);

      setPassengers((prev) =>
        prev.map((p, idx) => ({
          ...p,
          ticketNumber: normalizeTicketNumber(p.ticketNumber, cfg.ticketPrefix, idx),
        })),
      );

      setFlight((prev) => {
        const shouldSyncVerifyUrl =
          Boolean(prev.qrCustomData) && prev.qrCustomData.startsWith(prevVerifyPrefix);
        const nextQr = shouldSyncVerifyUrl
          ? buildAirlineVerifyUrl(code, prev.pnr)
          : prev.qrCustomData;

        if (!applyDefaults) {
          return nextQr === prev.qrCustomData ? prev : { ...prev, qrCustomData: nextQr };
        }

        const defaultFareIdx = code === 'VNA' ? 1 : 0;
        const preset = cfg.fareClasses[defaultFareIdx];
        setSelectedFareIdx(defaultFareIdx);

        const numMatch = prev.flightNo.trim().toUpperCase().match(/^(?:VN|VJ|QH|VU|BL)(\d+)$/);
        return {
          ...prev,
          flightNo: numMatch ? `${cfg.iata}${numMatch[1]}` : cfg.defaultFlight,
          aircraft: cfg.fleet[0],
          cabin: preset ? preset.cabin : prev.cabin,
          baggageChecked: preset ? preset.checked : prev.baggageChecked,
          baggageCarry: preset ? preset.carry : prev.baggageCarry,
          qrCustomData: nextQr,
        };
      });
    },
    [airlineCode, setFlight],
  );

  const [passengers, setPassengers] = useState<Passenger[]>(INITIAL_PASSENGERS);
  const [passengerPrivacy, setPassengerPrivacy] = useState<PassengerPrivacyConfig>({
    showIdNumber: true,
    showPhone: true,
    maskSensitive: false,
  });
  const [pricing, setPricing] = useState<PricingInfo>(INITIAL_PRICING);
  const [payment, setPayment] = useState<PaymentInfo>({ status: 'auto', method: 'VNPay', paidAmount: '' });
  const [vnpayLoading, setVnpayLoading] = useState(false);
  const [ticketVisibility, setTicketVisibility] = useState<TicketVisibility>(DEFAULT_TICKET_VISIBILITY);
  const [rawPaste, setRawPaste] = useState<string>('');
  const [pastedImage, setPastedImage] = useState<PastedImageAsset | null>(null);
  const [isAnalyzingQuickFill, setIsAnalyzingQuickFill] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseStatus, setParseStatus] = useState<string>(
    'Hỗ trợ tin nhắn Zalo/Facebook, mã GDS hoặc dán trực tiếp ảnh booking / CCCD / Hộ chiếu.',
  );
  const [lastQuickFillSummary, setLastQuickFillSummary] = useState<SmartQuickFillSummary | null>(
    null,
  );
  const [isDetailedFormOpen, setIsDetailedFormOpen] = useState<boolean>(true);
  const [savedBookings, setSavedBookings] = useState<SavedBooking[]>(loadInitialSavedBookings);
  const [savedContacts, setSavedContacts] = useState<SavedContact[]>(loadSavedContacts);
  const [addressBookOpen, setAddressBookOpen] = useState<boolean>(false);
  const [addressBookTargetIdx, setAddressBookTargetIdx] = useState<number | null>(null);
  const [agency, setAgency] = useState<AgencyConfig>(loadInitialAgency);
  const [agencyModalOpen, setAgencyModalOpen] = useState<boolean>(false);
  const [mobileView, setMobileView] = useState<'form' | 'preview'>('form');
  const [seatNumber, setSeatNumber] = useState<string>('');
  const [boardingGate, setBoardingGate] = useState<string>('');
  const [boardingTime, setBoardingTime] = useState<string>('');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [emailCopied, setEmailCopied] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const emailCopiedTimerRef = useRef<number | null>(null);
  const previewWrapperRef = useRef<HTMLDivElement | null>(null);
  const scaleWrapperRef = useRef<HTMLDivElement | null>(null);
  const captureRef = useRef<HTMLDivElement | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [previewScale, setPreviewScale] = useState<number>(1);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);

  // Trạng thái ẩn/hiển các mục chính trong form
  const [sectionVisibility, setSectionVisibility] = useState<Record<string, boolean>>({
    quickFill: true,
    airline: true,
    passengers: true,
    boarding: true,
    flight: true,
    pricing: true,
    addOns: true,
    pnr: true,
    booking: true,
    payment: true,
  });

  const SECTION_LABELS: Record<string, string> = {
    quickFill: 'Nhập nhanh',
    airline: 'Hãng bay',
    passengers: 'Hành khách',
    boarding: 'Lên máy bay',
    flight: 'Chuyến bay',
    pricing: 'Giá vé',
    addOns: 'Dịch vụ thêm',
    pnr: 'Mã PNR',
    booking: 'Đặt chỗ',
    payment: 'Thanh toán',
  };

  const toggleSection = (key: string) => {
    setSectionVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAllSections = (next: boolean) => {
    setSectionVisibility({
      quickFill: next,
      airline: next,
      passengers: next,
      boarding: next,
      flight: next,
      pricing: next,
      addOns: next,
      pnr: next,
      booking: next,
      payment: next,
    });
  };

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  }, []);

  const handleCreateVnpayLink = async () => {
    const total = computeFinalPrice(pricing);
    const { remaining } = resolvePayment(payment, mode, total);
    if (remaining < 5000) {
      showToast('Không có số tiền cần thanh toán (tối thiểu 5.000 đ)');
      return;
    }
    const pnr = flight.pnr.trim().toUpperCase();
    const payer = (passengers[0]?.name || '').toUpperCase();
    setVnpayLoading(true);
    try {
      const res = await fetch('/api/vnpay/create-payment-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: remaining,
          txnRef: `${pnr || 'AD'}${Date.now().toString().slice(-8)}`,
          orderInfo: `Thanh toan ve may bay ${pnr} ${payer}`.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        txnRef?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!res.ok || !data.url) throw new Error(data.error || 'Không tạo được link VNPay');
      setPayment((prev) => ({
        ...prev,
        gatewayUrl: data.url,
        gatewayAmount: remaining,
        gatewayTxnRef: data.txnRef,
        gatewayExpires: data.expiresAt,
      }));
      showToast('Đã tạo link thanh toán VNPay');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không tạo được link VNPay');
    } finally {
      setVnpayLoading(false);
    }
  };

  const handleUndoFlight = useCallback(() => {
    if (!canUndoFlight) return;
    undoFlight();
    showToast('Đã hoàn tác thay đổi thông tin chuyến bay');
  }, [canUndoFlight, undoFlight, showToast]);

  const handleRedoFlight = useCallback(() => {
    if (!canRedoFlight) return;
    redoFlight();
    showToast('Đã làm lại thay đổi thông tin chuyến bay');
  }, [canRedoFlight, redoFlight, showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (agencyModalOpen || addressBookOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'TEXTAREA') return;

      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndoFlight) {
          e.preventDefault();
          handleUndoFlight();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (canRedoFlight) {
          e.preventDefault();
          handleRedoFlight();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agencyModalOpen, addressBookOpen, canUndoFlight, canRedoFlight, handleUndoFlight, handleRedoFlight]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (emailCopiedTimerRef.current) {
        window.clearTimeout(emailCopiedTimerRef.current);
      }
    };
  }, []);

  // Sync brand CSS custom properties whenever selected airline changes
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--brand-primary', airline.primary);
    root.style.setProperty('--brand-secondary', airline.secondary);
    root.style.setProperty('--brand-accent', airline.accent);
    root.style.setProperty('--brand-soft', airline.soft);
    root.style.setProperty('--brand-border', airline.border);
  }, [airline]);

  // Fit the responsive ticket canvas cleanly inside its container across desktop, tablet, and mobile.
  const updatePreviewScale = useCallback(() => {
    const wrapper = previewWrapperRef.current;
    const card = captureRef.current;
    if (!wrapper || !card) return;

    const availableWidth = wrapper.clientWidth - 20;
    const cardWidth = card.offsetWidth;
    if (availableWidth < cardWidth && availableWidth > 180) {
      const nextScale = availableWidth / cardWidth;
      setPreviewScale(nextScale);
      setScaledHeight(Math.ceil(card.offsetHeight * nextScale));
    } else {
      setPreviewScale(1);
      setScaledHeight(undefined);
    }
  }, []);

  useLayoutEffect(() => {
    updatePreviewScale();
    const raf = requestAnimationFrame(updatePreviewScale);
    return () => cancelAnimationFrame(raf);
  }, [
    updatePreviewScale,
    mode,
    routeType,
    passengers,
    passengerPrivacy,
    flight,
    pricing,
    airlineCode,
    mobileView,
  ]);

  useEffect(() => {
    const wrapper = previewWrapperRef.current;
    if (!wrapper || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updatePreviewScale);
      return () => window.removeEventListener('resize', updatePreviewScale);
    }
    const observer = new ResizeObserver(() => updatePreviewScale());
    observer.observe(wrapper);
    window.addEventListener('resize', updatePreviewScale);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePreviewScale);
    };
  }, [updatePreviewScale]);

  const handleApplyFarePreset = useCallback(
    (idx: number) => {
      const preset = airline.fareClasses[idx];
      if (!preset) return;
      setSelectedFareIdx(idx);
      setFlight((prev) => ({
        ...prev,
        cabin: preset.cabin,
        baggageChecked: preset.checked,
        baggageCarry: preset.carry,
      }));
      showToast(`Đã áp hạng vé ${preset.label} (${airline.name})`);
    },
    [airline, setFlight, showToast],
  );

  const handleSwitchMode = useCallback(
    (nextMode: AppMode, overrideAirlineCode?: AirlineCode) => {
      setMode(nextMode);
      if (nextMode === 'quote' || nextMode === 'invoice') {
        setPricing((prev) => ({ ...prev, showPrice: true }));
      } else {
        setPricing((prev) => ({ ...prev, showPrice: false }));
      }

      if (nextMode === 'eticket' || nextMode === 'boarding') {
        const effectiveCode = overrideAirlineCode ?? airlineCode;
        const prefix = AIRLINES[effectiveCode].ticketPrefix;
        setFlight((prev) => ({ ...prev, status: 'Đã xuất vé điện tử' }));
        setPassengers((prev) =>
          prev.map((p, idx) => ({
            ...p,
            ticketNumber: normalizeTicketNumber(p.ticketNumber, prefix, idx),
          })),
        );
      }
    },
    [airlineCode, setFlight],
  );

  // Smart Quick-Fill: Gemini API multimodal extraction + offline Regex fallback
  const runSmartQuickFill = useCallback(
    async (overrideText?: string, overrideImage?: PastedImageAsset | null) => {
      const textToParse = (overrideText !== undefined ? overrideText : rawPaste).trim();
      const imageToParse = overrideImage !== undefined ? overrideImage : pastedImage;

      if (!textToParse && !imageToParse) {
        showToast('Vui lòng dán tin nhắn, mã GDS hoặc dán/tải ảnh để tự động điền');
        return;
      }

      setIsAnalyzingQuickFill(true);
      setParseError(null);
      setParseStatus('Đang phân tích thông minh dữ liệu & tự động điền toàn bộ biểu mẫu...');

      try {
        const result = await runSmartQuickFillParse({
          text: textToParse,
          image: imageToParse
            ? { mimeType: imageToParse.mimeType, data: imageToParse.data }
            : null,
          fallbackAirline: airlineCode,
        });

        const nextAirlineCode = result.airline || airlineCode;
        const airlineChanged = Boolean(result.airline && result.airline !== airlineCode);
        const cfg = AIRLINES[nextAirlineCode];

        if (result.airline) {
          setAirlineCode(nextAirlineCode);
        }

        const effectiveFlightUpdates: Partial<FlightInfo> = { ...result.flightUpdates };
        if (result.fareIdx !== undefined) {
          setSelectedFareIdx(result.fareIdx);
        } else if (airlineChanged && !effectiveFlightUpdates.cabin) {
          const defaultFareIdx = nextAirlineCode === 'VNA' ? 1 : 0;
          const preset = cfg.fareClasses[defaultFareIdx];
          if (preset) {
            setSelectedFareIdx(defaultFareIdx);
            effectiveFlightUpdates.cabin = preset.cabin;
            effectiveFlightUpdates.baggageChecked =
              effectiveFlightUpdates.baggageChecked || preset.checked;
            effectiveFlightUpdates.baggageCarry =
              effectiveFlightUpdates.baggageCarry || preset.carry;
          }
        }

        if (
          airlineChanged &&
          flight.qrCustomData &&
          flight.qrCustomData.startsWith(AIRLINES[airlineCode].verifyUrl)
        ) {
          const nextPnr = effectiveFlightUpdates.pnr ?? flight.pnr;
          effectiveFlightUpdates.qrCustomData = buildAirlineVerifyUrl(nextAirlineCode, nextPnr);
        }

        if (result.routeType) {
          setRouteType(result.routeType);
        }

        const mergedFlight: FlightInfo = {
          ...flight,
          ...effectiveFlightUpdates,
        };
        if (Object.keys(effectiveFlightUpdates).length > 0) {
          setFlight((prev) => ({
            ...prev,
            ...effectiveFlightUpdates,
          }));
        }

        // Update passengers list cleanly (never leak previous customer's ID/DOB/phone onto a different name)
        let nextPassengers: Passenger[] = passengers.map((p, idx) => ({
          ...p,
          ticketNumber: normalizeTicketNumber(p.ticketNumber, cfg.ticketPrefix, idx),
        }));

        const isIdentityDocOnly =
          (result.documentKind === 'cccd' || result.documentKind === 'passport') &&
          Object.keys(result.flightUpdates).length === 0 &&
          result.passengers.length === 1;

        if (isIdentityDocOnly) {
          const parsedPax = result.passengers[0];
          nextPassengers = nextPassengers.map((p, idx) =>
            idx === 0
              ? {
                  ...p,
                  name: parsedPax.name || p.name,
                  gender: parsedPax.gender || p.gender,
                  idNumber: parsedPax.idNumber || p.idNumber,
                  passportNumber: parsedPax.passportNumber || p.passportNumber,
                  passportExpiry: parsedPax.passportExpiry || p.passportExpiry,
                  dob: parsedPax.dob || p.dob,
                  phone: parsedPax.phone || p.phone,
                  ticketNumber: parsedPax.ticketNumber || p.ticketNumber,
                }
              : p,
          );
        } else if (result.passengers.length > 0 || result.requestedPassengerCount > 0) {
          const targetCount = Math.max(
            result.passengers.length,
            result.requestedPassengerCount || 0,
            1,
          );
          const firstExistingName = passengers[0]?.name.trim().toUpperCase() || '';
          const firstParsedName = result.passengers[0]?.name?.trim().toUpperCase() || '';
          const isDifferentFirstCustomer =
            Boolean(firstParsedName) && Boolean(firstExistingName) && firstParsedName !== firstExistingName;

          nextPassengers = Array.from({ length: targetCount }, (_, idx) => {
            const parsedPax = result.passengers[idx];
            const existing = passengers[idx];
            if (parsedPax) {
              const parsedName = parsedPax.name?.trim().toUpperCase() || '';
              const existingName = existing?.name.trim().toUpperCase() || '';
              const isSamePerson =
                Boolean(existing) && (!parsedName || parsedName === existingName);
              return {
                id: existing?.id || `pax-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                name: parsedName || existing?.name || `HANH KHACH ${idx + 1}`,
                gender: parsedPax.gender || (isSamePerson ? existing?.gender : undefined) || 'Nam',
                idNumber: parsedPax.idNumber ?? (isSamePerson ? existing?.idNumber : '') ?? '',
                passportNumber:
                  parsedPax.passportNumber ?? (isSamePerson ? existing?.passportNumber : '') ?? '',
                passportExpiry:
                  parsedPax.passportExpiry ?? (isSamePerson ? existing?.passportExpiry : '') ?? '',
                dob: parsedPax.dob ?? (isSamePerson ? existing?.dob : '') ?? '',
                phone: parsedPax.phone ?? (isSamePerson ? existing?.phone : '') ?? '',
                ticketNumber:
                  parsedPax.ticketNumber ||
                  normalizeTicketNumber(isSamePerson ? existing?.ticketNumber || '' : '', cfg.ticketPrefix, idx),
              };
            }
            const keepExistingExtraSlot = Boolean(existing) && !isDifferentFirstCustomer;
            return {
              id: existing?.id || `pax-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              name: keepExistingExtraSlot ? existing.name : `HANH KHACH ${idx + 1}`,
              gender: keepExistingExtraSlot ? existing.gender : 'Nam',
              idNumber: keepExistingExtraSlot ? existing.idNumber : '',
              passportNumber: keepExistingExtraSlot ? existing.passportNumber : '',
              passportExpiry: keepExistingExtraSlot ? existing.passportExpiry : '',
              dob: keepExistingExtraSlot ? existing.dob : '',
              phone: keepExistingExtraSlot ? existing.phone : '',
              ticketNumber: normalizeTicketNumber(
                keepExistingExtraSlot ? existing.ticketNumber : '',
                cfg.ticketPrefix,
                idx,
              ),
            };
          });
        }
        setPassengers(nextPassengers);

        // Apply pricing updates
        const hasPricingUpdate = Object.keys(result.pricingUpdates).length > 0;
        const nextPricing: PricingInfo = {
          ...pricing,
          ...result.pricingUpdates,
          showPrice: hasPricingUpdate ? true : pricing.showPrice,
        };
        if (hasPricingUpdate) {
          setPricing(nextPricing);
        }

        // If passenger/PNR info was extracted while in quote mode, switch to confirm so passenger block shows cleanly
        const hasBookingOrPaxInfo =
          Boolean(result.flightUpdates.pnr) || result.passengers.length > 0 || result.requestedPassengerCount > 0;
        if (mode === 'quote' && hasBookingOrPaxInfo) {
          setMode('confirm');
          if (!hasPricingUpdate) {
            setPricing((prev) => ({ ...prev, showPrice: false }));
          }
        }

        // Compute summary for the 2-second check bar & badge
        const baseVal = parseCurrency(nextPricing.basePrice);
        const feeVal = parseCurrency(nextPricing.serviceFee);
        const addOnVal = nextPricing.addOns
          .filter((a) => a.selected && a.quantity > 0)
          .reduce((sum, a) => sum + parseCurrency(a.unitPrice) * a.quantity, 0);
        const subVal = baseVal + feeVal + addOnVal;
        const discVal =
          nextPricing.discountType === 'amount'
            ? parseCurrency(nextPricing.discountVal)
            : Math.round(
                subVal *
                  (Math.min(
                    100,
                    parseFloat(String(nextPricing.discountVal).replace(/[^\d.]/g, '')) || 0,
                  ) /
                    100),
              );
        const finalVal = Math.max(0, subVal - discVal);
        const totalFormatted = `${formatCurrency(finalVal)}đ`;
        const pnrDisplay = mergedFlight.pnr.trim().toUpperCase() || 'CHƯA CÓ';
        const routeDisplay = `${mergedFlight.originCode.toUpperCase()}-${mergedFlight.destCode.toUpperCase()}`;

        const noticeText = isIdentityDocOnly
          ? `Đã đọc giấy tờ: ${nextPassengers[0]?.name || 'Hành khách'} · ${
              nextPassengers[0]?.passportNumber || nextPassengers[0]?.idNumber || 'Đã điền thông tin'
            }`
          : `Đã điền tự động: ${cfg.name} · PNR ${pnrDisplay} · ${nextPassengers.length} hành khách · ${totalFormatted}`;

        setLastQuickFillSummary({
          source: result.source,
          documentKind: result.documentKind,
          airlineName: cfg.name,
          pnr: pnrDisplay,
          routeLabel: routeDisplay,
          passengerCount: nextPassengers.length,
          totalFormatted,
          filledFieldsCount: result.filledFieldsCount,
          noticeText,
        });

        setParseStatus(
          result.source === 'gemini'
            ? `AI Gemini đã bóc tách & điền ${result.filledFieldsCount} trường dữ liệu.`
            : `Đã bóc tách ngoại tuyến & điền ${result.filledFieldsCount} trường dữ liệu.`,
        );
        setIsDetailedFormOpen(false);
        showToast(noticeText);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể phân tích nội dung này. Vui lòng thử lại hoặc nhập thủ công.';
        setParseError(msg);
        showToast(msg);
      } finally {
        setIsAnalyzingQuickFill(false);
      }
    },
    [airlineCode, flight, mode, passengers, pastedImage, pricing, rawPaste, setFlight, showToast],
  );

  const handleImageAssetSelected = useCallback(
    (asset: PastedImageAsset | null, autoRun = true) => {
      setPastedImage(asset);
      setParseError(null);
      if (asset && autoRun) {
        void runSmartQuickFill(rawPaste, asset);
      }
    },
    [rawPaste, runSmartQuickFill],
  );

  const handleLoadSample = useCallback(
    (code: AirlineCode) => {
      const sample = SAMPLE_GDS_TEXT[code];
      setRawPaste(sample);
      setPastedImage(null);
      void runSmartQuickFill(sample, null);
    },
    [runSmartQuickFill],
  );

  const handleGoToPreview = useCallback(() => {
    if (window.innerWidth < 1024) {
      setMobileView('preview');
    } else {
      previewWrapperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, []);

  // PNR Management
  const handleGeneratePNR = () => {
    const nextCode = generateRandomPNR();
    setFlight((prev) => ({ ...prev, pnr: nextCode }));
    showToast(`Đã tạo mã đặt chỗ mới: ${nextCode}`);
  };

  // Validation dữ liệu đặt chỗ trước khi lưu/xuất
  const validateBookingData = (): boolean => {
    const pnr = flight.pnr.trim().toUpperCase();
    if (!pnr) {
      showToast('Vui lòng nhập mã đặt chỗ (PNR) trước khi tiếp tục');
      return false;
    }
    for (const p of passengers) {
      if (!p.name.trim()) {
        showToast(`Vui lòng nhập họ tên hành khách #${passengers.indexOf(p) + 1}`);
        return false;
      }
      if (!p.dob.trim()) {
        showToast(`Vui lòng nhập ngày sinh cho ${p.name}`);
        return false;
      }
      const isIntl = routeType === 'international';
      if (isIntl && !p.passportNumber.trim()) {
        showToast(`Vui lòng nhập số hộ chiếu cho ${p.name} (chuyến quốc tế)`);
        return false;
      }
      if (!isIntl && !p.idNumber.trim()) {
        showToast(`Vui lòng nhập số CCCD cho ${p.name} (chuyến nội địa)`);
        return false;
      }
      if (!p.phone.trim()) {
        showToast(`Vui lòng nhập số điện thoại cho ${p.name}`);
        return false;
      }
    }
    return true;
  };

  const handleSaveBookingRecord = () => {
    const pnr = flight.pnr.trim().toUpperCase();
    if (!pnr) {
      showToast('Vui lòng nhập mã đặt chỗ (PNR) trước khi lưu');
      return;
    }
    const record: SavedBooking = {
      pnr,
      airline: airlineCode,
      route: `${flight.originCode.toUpperCase()}-${flight.destCode.toUpperCase()}`,
      flightNo: flight.flightNo.toUpperCase(),
      pax: passengers[0]?.name || 'KHACH HANG',
      timeLimit: flight.timeLimit,
    };
    const nextList = [record, ...savedBookings.filter((item) => item.pnr !== pnr)].slice(0, 15);
    setSavedBookings(nextList);
    try {
      localStorage.setItem('agentdesk_bookings', JSON.stringify(nextList));
    } catch {
      // Ignore storage quota errors
    }
    showToast(`Đã lưu mã đặt chỗ ${pnr}`);
  };

  const handleDeleteSavedBooking = (pnr: string) => {
    const nextList = savedBookings.filter((b) => b.pnr !== pnr);
    setSavedBookings(nextList);
    try {
      localStorage.setItem('agentdesk_bookings', JSON.stringify(nextList));
    } catch {
      // Ignore storage errors
    }
    showToast(`Đã xóa mã đặt chỗ ${pnr} khỏi sổ`);
  };

  // Export/Import danh sách đặt chỗ (JSON backup)
  const handleExportBookings = () => {
    if (savedBookings.length === 0) {
      showToast('Không có mã đặt chỗ nào để xuất');
      return;
    }
    const data = {
      exportedAt: new Date().toISOString(),
      agency: agency.name,
      bookings: savedBookings,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `AgentDesk_bookings_${new Date().toISOString().slice(0, 10)}.json`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`Đã xuất ${savedBookings.length} mã đặt chỗ ra file JSON`);
  };

  const handleImportBookings = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const bookings = parsed.bookings || parsed;
      if (!Array.isArray(bookings) || bookings.length === 0) {
        showToast('File không chứa danh sách đặt chỗ hợp lệ');
        return;
      }
      const validBookings = bookings.filter(
        (b: SavedBooking) => b && b.pnr && b.airline && b.route,
      );
      if (validBookings.length === 0) {
        showToast('Không tìm thấy mã đặt chỗ hợp lệ trong file');
        return;
      }
      const merged = [...validBookings, ...savedBookings].filter(
        (b, idx, self) => idx === self.findIndex((x) => x.pnr === b.pnr),
      ).slice(0, 15);
      setSavedBookings(merged);
      try {
        localStorage.setItem('agentdesk_bookings', JSON.stringify(merged));
      } catch {
        // Ignore storage quota errors
      }
      showToast(`Đã nhập ${validBookings.length} mã đặt chỗ từ file`);
    } catch {
      showToast('Không thể đọc file JSON, vui lòng kiểm tra lại định dạng');
    }
  };

  const handleApplySavedBooking = (booking: SavedBooking, targetMode: AppMode) => {
    handleSelectAirline(booking.airline, false);
    const [orig, dest] = booking.route.split('-').map((s) => s.trim().toUpperCase());
    setFlight((prev) => ({
      ...prev,
      pnr: booking.pnr,
      timeLimit: booking.timeLimit,
      flightNo: booking.flightNo || prev.flightNo,
      ...(orig && dest
        ? {
            originCode: orig,
            destCode: dest,
            ...(AIRPORT_DICTIONARY[orig]
              ? {
                  originCity: AIRPORT_DICTIONARY[orig][0],
                  originAirport: AIRPORT_DICTIONARY[orig][1],
                }
              : {}),
            ...(AIRPORT_DICTIONARY[dest]
              ? {
                  destCity: AIRPORT_DICTIONARY[dest][0],
                  destAirport: AIRPORT_DICTIONARY[dest][1],
                }
              : {}),
          }
        : {}),
    }));
    handleSwitchMode(targetMode, booking.airline);
  };

  // Passenger management
  const updatePassengerField = (id: string, field: keyof Passenger, value: string) => {
    setPassengers((prev) =>
      prev.map((p) => (p.id === id ? { ...p, [field]: value } : p)),
    );
  };

  const handleAddPassenger = () => {
    const prefix = airline.ticketPrefix;
    const [ticketNumber] = generateTicketNumbers(prefix, 1);
    setPassengers((prev) => [
      ...prev,
      {
        id: `pax-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: 'NGUYEN VAN AN',
        gender: 'Nam',
        idNumber: '079090012345',
        passportNumber: 'C9123456',
        passportExpiry: '10/05/2033',
        dob: '15/03/1990',
        phone: '0903 111 222',
        ticketNumber,
      },
    ]);
  };

  const handleRemovePassenger = (id: string) => {
    if (passengers.length <= 1) return;
    setPassengers((prev) => prev.filter((p) => p.id !== id));
  };

  const handleGenerateAllETickets = () => {
    const nums = generateTicketNumbers(airline.ticketPrefix, passengers.length);
    setPassengers((prev) =>
      prev.map((p, idx) => ({
        ...p,
        ticketNumber: nums[idx],
      })),
    );
    showToast('Đã cấp tự động số vé điện tử 13 số theo đầu số hãng');
  };

  // Passenger Address Book handlers
  const openAddressBook = (targetIdx: number | null = null) => {
    setAddressBookTargetIdx(targetIdx);
    setAddressBookOpen(true);
  };

  const handleImportContacts = (selected: SavedContact[], targetIdx: number | null) => {
    if (selected.length === 0) return;

    if (targetIdx !== null) {
      const contact = selected[0];
      setPassengers((prev) =>
        prev.map((p, idx) =>
          idx === targetIdx
            ? {
                ...p,
                name: contact.name,
                gender: contact.gender,
                idNumber: contact.idNumber,
                passportNumber: contact.passportNumber,
                passportExpiry: contact.passportExpiry,
                dob: contact.dob,
                phone: contact.phone,
              }
            : p,
        ),
      );
      showToast(`Đã điền thông tin ${contact.name} vào Hành khách #${targetIdx + 1}`);
      return;
    }

    const ticketNums = generateTicketNumbers(airline.ticketPrefix, selected.length);
    const importedPassengers: Passenger[] = selected.map((contact, idx) => ({
      id: `pax-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: contact.name,
      gender: contact.gender,
      idNumber: contact.idNumber,
      passportNumber: contact.passportNumber,
      passportExpiry: contact.passportExpiry,
      dob: contact.dob,
      phone: contact.phone,
      ticketNumber: ticketNums[idx],
    }));

    setPassengers((prev) => [...prev, ...importedPassengers]);
    if (mode === 'quote') {
      handleSwitchMode('confirm');
    }
    showToast(
      selected.length === 1
        ? `Đã nhập hành khách ${selected[0].name} từ sổ`
        : `Đã nhập ${selected.length} hành khách từ sổ địa chỉ`,
    );
  };

  const handleSaveContactInModal = (
    data: Omit<SavedContact, 'id' | 'updatedAt'>,
    editingId: string | null,
  ) => {
    if (editingId) {
      const next = savedContacts.map((c) =>
        c.id === editingId ? { ...c, ...data, updatedAt: Date.now() } : c,
      );
      setSavedContacts(next);
      persistSavedContacts(next);
      showToast(`Đã cập nhật thông tin ${data.name} trong sổ hành khách`);
      return;
    }

    const created: SavedContact = {
      id: `contact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...data,
      updatedAt: Date.now(),
    };
    const next = [created, ...savedContacts];
    setSavedContacts(next);
    persistSavedContacts(next);
    showToast(`Đã lưu ${data.name} vào sổ hành khách`);
  };

  const handleDeleteContact = (id: string) => {
    const target = savedContacts.find((c) => c.id === id);
    const next = savedContacts.filter((c) => c.id !== id);
    setSavedContacts(next);
    persistSavedContacts(next);
    if (target) {
      showToast(`Đã xóa ${target.name} khỏi sổ hành khách`);
    }
  };

  const handleSavePassengerToAddressBook = (passenger: Passenger) => {
    if (!passenger.name.trim()) {
      showToast('Vui lòng nhập họ tên hành khách trước khi lưu vào sổ');
      return;
    }
    const { contacts, updated } = upsertContactFromPassenger(savedContacts, passenger);
    setSavedContacts(contacts);
    showToast(
      updated
        ? `Đã cập nhật ${passenger.name.toUpperCase()} trong sổ hành khách`
        : `Đã lưu ${passenger.name.toUpperCase()} vào sổ hành khách`,
    );
  };

  // Pricing handlers
  const handleCurrencyFieldChange = (field: 'basePrice' | 'serviceFee', rawVal: string) => {
    const num = parseCurrency(rawVal);
    setPricing((prev) => ({ ...prev, [field]: formatCurrency(num) }));
  };

  const handleDiscountTypeChange = (nextType: DiscountType) => {
    setPricing((prev) => {
      if (nextType === prev.discountType) return prev;
      if (nextType === 'percent') {
        const amountNum = parseCurrency(prev.discountVal);
        return {
          ...prev,
          discountType: nextType,
          discountVal: amountNum > 100 ? '10' : String(amountNum),
        };
      }
      const pctNum = Math.round(parseFloat(String(prev.discountVal).replace(/[^\d.]/g, '')) || 0);
      return {
        ...prev,
        discountType: nextType,
        discountVal: formatCurrency(pctNum),
      };
    });
  };

  const handleDiscountValChange = (rawVal: string) => {
    setPricing((prev) => ({
      ...prev,
      discountVal:
        prev.discountType === 'amount'
          ? formatCurrency(parseCurrency(rawVal))
          : sanitizePercentInput(rawVal),
    }));
  };

  const applyQuickPromo = (code: string, type: DiscountType, val: string) => {
    setPricing((prev) => ({
      ...prev,
      promoCode: code,
      discountType: type,
      discountVal: val,
    }));
  };

  // Add-on ancillary service handlers
  const handleToggleAddOn = (id: string) => {
    setPricing((prev) => ({
      ...prev,
      addOns: prev.addOns.map((item) =>
        item.id === id ? { ...item, selected: !item.selected } : item,
      ),
    }));
  };

  const handleUpdateAddOnPrice = (id: string, formattedPrice: string) => {
    setPricing((prev) => ({
      ...prev,
      addOns: prev.addOns.map((item) =>
        item.id === id ? { ...item, unitPrice: formattedPrice } : item,
      ),
    }));
  };

  const handleUpdateAddOnQuantity = (id: string, nextQty: number) => {
    setPricing((prev) => ({
      ...prev,
      addOns: prev.addOns.map((item) =>
        item.id === id ? { ...item, quantity: Math.max(1, nextQty) } : item,
      ),
    }));
  };

  const handleAddCustomAddOn = (name: string, formattedPrice: string, quantity: number) => {
    setPricing((prev) => ({
      ...prev,
      addOns: [
        ...prev.addOns,
        {
          id: `addon-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          category: 'other',
          unitPrice: formattedPrice,
          quantity: Math.max(1, quantity),
          selected: true,
          isCustom: true,
        },
      ],
    }));
    showToast(`Đã thêm dịch vụ "${name}"`);
  };

  const handleRemoveCustomAddOn = (id: string) => {
    setPricing((prev) => ({
      ...prev,
      addOns: prev.addOns.filter((item) => item.id !== id),
    }));
  };

  const handleClearSelectedAddOns = () => {
    setPricing((prev) => ({
      ...prev,
      addOns: prev.addOns.map((item) => ({ ...item, selected: false })),
    }));
  };

  const handleSyncAddOnQtyWithPassengers = () => {
    const paxCount = Math.max(1, passengers.length);
    setPricing((prev) => ({
      ...prev,
      addOns: prev.addOns.map((item) =>
        item.selected ? { ...item, quantity: paxCount } : item,
      ),
    }));
    showToast(`Đã đồng bộ số lượng dịch vụ theo ${paxCount} hành khách`);
  };

  // Agency config persistence
  const handleSaveAgency = (next: AgencyConfig) => {
    setAgency(next);
    try {
      localStorage.setItem('agentdesk_agency_name', next.name);
      localStorage.setItem('agentdesk_agency_phone', next.phone);
      localStorage.setItem('agentdesk_agency_bank_name', next.bankName);
      localStorage.setItem('agentdesk_agency_bank_account', next.bankAccountNumber);
      localStorage.setItem('agentdesk_agency_bank_holder', next.bankAccountHolder);
      localStorage.setItem('agentdesk_agency_legal_name', next.legalName || '');
      localStorage.setItem('agentdesk_agency_address', next.address || '');
      localStorage.setItem('agentdesk_agency_tax_code', next.taxCode || '');
      localStorage.setItem('agentdesk_agency_license', next.license || '');
      localStorage.setItem('agentdesk_agency_email', next.email || '');
      localStorage.setItem('agentdesk_agency_website', next.website || '');
      localStorage.setItem('agentdesk_agency_quote_hours', String(next.quoteValidityHours || 24));
    } catch {
      // Ignore storage errors
    }
    setAgencyModalOpen(false);
    showToast('Đã lưu thông tin phòng vé & tài khoản ngân hàng');
  };

  // High-res 3x PNG export via html2canvas
  const captureTicketCanvas = async (): Promise<HTMLCanvasElement> => {
    const card = captureRef.current;
    const scaleWrapper = scaleWrapperRef.current;
    if (!card) {
      throw new Error('Không tìm thấy khung phiếu xem trước');
    }
    const prevTransform = scaleWrapper ? scaleWrapper.style.transform : '';
    if (scaleWrapper) {
      scaleWrapper.style.transform = 'scale(1)';
    }
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready.catch(() => undefined);
      }
      const images = Array.from(card.querySelectorAll('img'));
      await Promise.all(
        images.map(async (img) => {
          if (!img.complete) {
            await new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
            });
          }
          if (typeof img.decode === 'function') {
            await img.decode().catch(() => undefined);
          }
        }),
      );
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(card, {
        scale: 3,
        useCORS: true,
        backgroundColor: '#FFFFFF',
        logging: false,
      });
      return canvas;
    } finally {
      if (scaleWrapper) {
        scaleWrapper.style.transform = prevTransform;
      }
    }
  };

  const canvasToPngBlob = (canvas: HTMLCanvasElement): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Không thể tạo ảnh PNG'));
      }, 'image/png');
    });
  };

  const handleDownloadPng = async () => {
    if (isExporting) return;
    if (!validateBookingData()) return;
    setIsExporting(true);
    showToast('Đang xuất ảnh phiếu chất lượng cao 3x...');
    try {
      const canvas = await captureTicketCanvas();
      const link = document.createElement('a');
      const pnr = flight.pnr.trim().toUpperCase() || 'VE';
      link.download = `AgentDesk_${airlineCode}_${pnr}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast('Đã tải ảnh phiếu PNG 3x về máy');
    } catch {
      showToast('Không thể xuất ảnh phiếu, vui lòng thử lại');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (isExporting) return;
    if (!validateBookingData()) return;
    setIsExporting(true);
    showToast('Đang tạo tài liệu PDF A4...');
    try {
      const cardCanvas = await captureTicketCanvas();
      const { exportTicketToPdf } = await import('./utils/pdfExport');
      exportTicketToPdf({
        cardCanvas,
        airline,
        mode,
        pnr: flight.pnr,
        agency,
      });
      showToast('Đã tải tài liệu PDF về máy');
    } catch {
      showToast('Không thể xuất tài liệu PDF, vui lòng thử lại');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintTicket = async () => {
    if (isExporting) return;
    if (!validateBookingData()) return;
    setIsExporting(true);
    showToast('Đang mở cửa sổ in phiếu vé...');
    try {
      const canvas = await captureTicketCanvas();
      const printWindow = window.open('', '_blank', 'width=800,height=1000');
      if (!printWindow) {
        throw new Error('Trình duyệt chặn cửa sổ pop-up. Vui lòng cho phép pop-up để in.');
      }
      const dataUrl = canvas.toDataURL('image/png');
      printWindow.document.write(`
        <!DOCTYPE html>
        <html lang="vi">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>AgentDesk - Phieu Ve ${flight.pnr.trim().toUpperCase() || 'VE'}</title>
          <style>
            @page { size: A4; margin: 10mm; }
            body { margin: 0; font-family: 'Be Vietnam Pro', sans-serif; background: #FFFFFF; }
            .ticket { width: 100%; max-width: 210mm; margin: 0 auto; }
            img { width: 100%; height: auto; display: block; }
            @media print {
              body { background: #FFFFFF; }
              .no-print { display: none !important; }
            }
          </style>
        </head>
        <body>
          <div class="ticket">
            <img src="${dataUrl}" alt="Phiếu vé máy bay" />
          </div>
          <script>
            window.onload = function() {
              window.focus();
              window.print();
              setTimeout(() => window.close(), 500);
            };
          </script>
        </body>
        </html>
      `);
      printWindow.document.close();
      showToast('Đã gửi phiếu vé đến máy in');
    } catch {
      showToast('Không thể in phiếu vé, vui lòng thử lại');
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyImage = async () => {
    if (isExporting) return;
    if (!validateBookingData()) return;
    setIsExporting(true);
    showToast('Đang sao chép ảnh vào bộ nhớ tạm...');
    try {
      const canvas = await captureTicketCanvas();
      const blob = await canvasToPngBlob(canvas);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Đã copy ảnh — có thể dán trực tiếp vào Zalo/Messenger');
    } catch {
      showToast('Trình duyệt chưa hỗ trợ copy ảnh trực tiếp, vui lòng dùng nút Tải PNG');
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyEmailContent = async () => {
    const emailText = buildCustomerEmailContent({
      mode,
      airline,
      routeType,
      flight,
      passengers,
      pricing,
      agency,
      passengerPrivacy,
      boardingPass: { seatNumber, boardingGate, boardingTime },
    });

    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(emailText);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = emailText;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setEmailCopied(true);
      if (emailCopiedTimerRef.current) {
        window.clearTimeout(emailCopiedTimerRef.current);
      }
      emailCopiedTimerRef.current = window.setTimeout(() => {
        setEmailCopied(false);
      }, 2200);
      showToast('Đã sao chép nội dung email gồm chuyến bay, hành khách, giá vé & STK đại lý');
    } else {
      showToast('Không thể sao chép tự động, vui lòng kiểm tra quyền clipboard của trình duyệt');
    }
  };

  const handleShareImage = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const canvas = await captureTicketCanvas();
      const blob = await canvasToPngBlob(canvas);
      const file = new File([blob], `AgentDesk_${airlineCode}_${flight.pnr || 'VE'}.png`, {
        type: 'image/png',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Thông tin vé máy bay',
          text: 'Gửi Quý khách thông tin chi tiết vé máy bay.',
        });
      } else {
        const link = document.createElement('a');
        link.download = `AgentDesk_${airlineCode}_${flight.pnr || 'VE'}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        showToast('Đã tải ảnh phiếu PNG để gửi qua Zalo');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        // User cancelled share sheet
      } else {
        showToast('Không thể chia sẻ trực tiếp, vui lòng dùng nút Tải PNG');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const isQuote = mode === 'quote';
  const isPnr = mode === 'pnr';
  const isBoarding = mode === 'boarding';
  const isEticket = mode === 'eticket' || isBoarding;
  const isIntl = routeType === 'international';

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F0E8] text-slate-900">
      {/* HEADER ỨNG DỤNG */}
      <header
        className="sticky top-0 z-40 transition-all duration-200 text-white"
        style={{ backgroundColor: airline.primary }}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-10 h-9 rounded-[4px] bg-white flex items-center justify-center shrink-0"
            >
              <AirlineLogoMini airline={airlineCode} />
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-white leading-tight whitespace-nowrap shrink-0">
              AgentDesk
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openAddressBook(null)}
              className="btn btn-header"
            >
              <BookUser className="w-4 h-4" />
              <span className="hidden sm:inline">Sổ hành khách ({savedContacts.length})</span>
              <span className="sm:hidden">Sổ HK</span>
            </button>
            <button
              type="button"
              onClick={() => setAgencyModalOpen(true)}
              className="btn btn-header"
            >
              <Building2 className="w-4 h-4" />
              <span className="hidden sm:inline">Cấu hình đại lý</span>
              <span className="sm:hidden">Đại lý</span>
            </button>
          </div>
        </div>

        {/* THANH 4 PHÂN HỆ NGHIỆP VỤ */}
        <div className="border-t border-white/30">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 flex overflow-x-auto scroll-smooth no-scrollbar gap-1 pr-4 sm:pr-6">
            {MODE_TABS.map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSwitchMode(tab.id)}
                  className={`flex-1 min-w-max py-3 px-3 sm:px-4 text-sm font-semibold border-b-[3px] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-white border-white bg-white/10'
                      : 'text-white/80 hover:text-white border-transparent'
                  }`}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="h-[2px] w-full transition-colors duration-200" style={{ backgroundColor: airline.accent }} />
      </header>

      {/* THANH CHUYỂN NHANH TRÊN MOBILE / TABLET */}
      <div className="lg:hidden sticky top-[114px] z-30 bg-white border-b border-[#E4DFD4] px-3 py-2 flex gap-2">
        <button
          type="button"
          onClick={() => setMobileView('form')}
          className={`flex-1 py-2 px-3 rounded-[6px] border text-xs font-bold text-center transition-colors cursor-pointer ${
            mobileView === 'form' ? 'surface-brand border-transparent' : 'bg-white border-[#E4DFD4] text-slate-900'
          }`}
        >
          1. Nhập dữ liệu
        </button>
        <button
          type="button"
          onClick={() => setMobileView('preview')}
          className={`flex-1 py-2 px-3 rounded-[6px] border text-xs font-bold text-center transition-colors cursor-pointer ${
            mobileView === 'preview' ? 'surface-brand border-transparent' : 'bg-white border-[#E4DFD4] text-slate-900'
          }`}
        >
          2. Xem & Xuất phiếu
        </button>
      </div>

      {/* KHÔNG GIAN LÀM VIỆC CHÍNH */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 grid grid-cols-1 lg:grid-cols-[minmax(360px,0.7fr)_minmax(0,1.3fr)] xl:grid-cols-[minmax(420px,0.7fr)_minmax(0,1.3fr)] lg:items-start gap-5 lg:gap-6">
        {/* CỘT TRÁI: BIỂU MẪU NGHIỆP VỤ */}
        <section
          className={`min-w-0 space-y-4 ${
            mobileView === 'preview' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* TOOLBAR ĐIỀU KHIỂN ẨN/HIỂN TOÀN BỘ MỤC FORM */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 mb-3 p-3 rounded-lg bg-slate-50 border border-slate-200"
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Hiển thị mục
              </span>
              <button
                type="button"
                onClick={() => toggleAllSections(true)}
                className="btn btn-secondary btn-sm"
              >
                Mở rộng tất cả
              </button>
              <button
                type="button"
                onClick={() => toggleAllSections(false)}
                className="btn btn-secondary btn-sm"
              >
                Thu gọn tất cả
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {Object.entries(sectionVisibility).map(([key, visible]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleSection(key)}
                  className={`btn btn-sm ${visible ? 'btn-chip-on' : 'btn-secondary'}`}
                >
                  {visible ? <ChevronUp className="w-3 h-3 mr-1" /> : <ChevronDown className="w-3 h-3 mr-1" />}
                  {SECTION_LABELS[key] ?? key}
                </button>
              ))}
            </div>
          </div>

          {sectionVisibility.quickFill && (
            <>
              {/* TRUNG TÂM NHẬP LIỆU NHANH THÔNG MINH (ĐẦU TRANG) */}
              {(() => {
            const baseVal = parseCurrency(pricing.basePrice);
            const feeVal = parseCurrency(pricing.serviceFee);
            const addOnVal = pricing.addOns
              .filter((a) => a.selected && a.quantity > 0)
              .reduce((sum, a) => sum + parseCurrency(a.unitPrice) * a.quantity, 0);
            const subVal = baseVal + feeVal + addOnVal;
            const discVal =
              pricing.discountType === 'amount'
                ? parseCurrency(pricing.discountVal)
                : Math.round(
                    subVal *
                      (Math.min(
                        100,
                        parseFloat(String(pricing.discountVal).replace(/[^\d.]/g, '')) || 0,
                      ) /
                        100),
                  );
            const grandTotal = Math.max(0, subVal - discVal);
            return (
              <SmartQuickFillPanel
                rawPaste={rawPaste}
                onRawPasteChange={setRawPaste}
                pastedImage={pastedImage}
                onImageSelected={handleImageAssetSelected}
                onAnalyze={(overrideTxt, overrideImg) =>
                  void runSmartQuickFill(overrideTxt, overrideImg)
                }
                onLoadSampleGds={handleLoadSample}
                isAnalyzing={isAnalyzingQuickFill}
                parseStatus={parseStatus}
                parseError={parseError}
                lastSummary={lastQuickFillSummary}
                isDetailedFormOpen={isDetailedFormOpen}
                onToggleDetailedForm={() => setIsDetailedFormOpen((prev) => !prev)}
                onGoToPreview={handleGoToPreview}
                compactSummary={{
                  airlineName: airline.name,
                  pnr: flight.pnr.trim().toUpperCase() || 'CHƯA CÓ',
                  routeLabel: `${flight.originCode.toUpperCase()}-${flight.destCode.toUpperCase()}`,
                  passengerCount: passengers.length,
                  totalFormatted: `${formatCurrency(grandTotal)}đ`,
                }}
              />
            );
          })()}
            </>
          )}

          {isDetailedFormOpen && (
            <div className="space-y-4">
              {/* CHỌN HÃNG HÀNG KHÔNG (KÈM LOGO MINI & MÀU THỰC TẾ) */}
              <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <h2 className="form-title">Hãng hàng không khai thác</h2>
                    <button
                      type="button"
                      onClick={() => toggleSection('airline')}
                      className={`p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        sectionVisibility.airline
                          ? 'border-brand-border brand-bg-soft brand-text'
                          : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {sectionVisibility.airline ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                  <span className="text-xs font-mono-num font-bold text-[#1C1917]">
                    {airline.iata} · {airline.ticketPrefix}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {AIRLINE_ORDER.map((code) => {
                    const cfg = AIRLINES[code];
                    const isSelected = airlineCode === code;
                    return (
                      <button
                        key={cfg.code}
                        type="button"
                        onClick={() => handleSelectAirline(cfg.code, true)}
                        style={{
                          borderColor: isSelected ? cfg.primary : '#E4DFD4',
                          backgroundColor: isSelected ? cfg.soft : '#FFFFFF',
                          boxShadow: isSelected ? `0 0 0 1px ${cfg.primary}` : 'none',
                        }}
                        className={`relative min-h-[96px] overflow-hidden p-2.5 rounded-[6px] text-left transition-colors duration-150 cursor-pointer ${
                          isSelected ? 'border-2' : 'border hover:border-[#CFC8B8]'
                        }`}
                      >
                        {isSelected && (
                          <span
                            className="absolute inset-x-0 top-0 h-1"
                            style={{ backgroundColor: cfg.primary }}
                          />
                        )}
                        <AirlineTailFin
                          code={cfg.code}
                          size="sm"
                          className="absolute right-1 bottom-1 opacity-100"
                        />
                        <div className="relative z-10 flex items-center gap-2 mb-2">
                          <div
                            className="w-11 h-11 rounded-[6px] flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: '#FFFFFF',
                              border: `2px solid ${cfg.primary}`,
                              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06)',
                            }}
                          >
                            <AirlineLogoMini airline={cfg.code} size={44} />
                          </div>
                          <span
                            className={`text-scale-sm font-mono-num ${isSelected ? 'font-bold' : 'font-normal'} whitespace-nowrap`}
                            style={{ color: '#1C1917' }}
                          >
                            {cfg.iata} · {cfg.ticketPrefix}
                          </span>
                        </div>
                        <div className={`relative z-10 max-w-[calc(100%-48px)] ${isSelected ? 'font-bold' : 'font-normal'} text-scale-base text-[#1C1917] leading-tight`}>
                          {cfg.name}
                        </div>
                      </button>
                    );
                  })}
                  <div
                    className="relative min-h-[96px] overflow-hidden rounded-[6px] border border-[#E4DFD4] bg-[#F7F4EC] p-2.5"
                    style={{ borderLeftColor: airline.primary, borderLeftWidth: '3px' }}
                  >
                    <AirlineTailFin
                      code={airline.code}
                      size="sm"
                      className="absolute right-2 bottom-1 opacity-90"
                      style={{ width: '46px', height: '34px' }}
                    />
                    <div className="relative z-10 pr-10">
                      <div className="text-xs font-normal uppercase tracking-[0.08em] text-[#1C1917]">
                        Thông tin hãng đang chọn
                      </div>
                      <div className="mt-1 text-xs font-normal leading-snug text-[#1C1917]">
                        Đội bay chính: <span className="font-normal">{airline.fleet.slice(0, 2).join(', ')}</span>
                      </div>
                      <div className="mt-1.5 text-xs font-normal text-[#1C1917]">
                        Tổng đài hãng: <span className="font-mono-num font-bold text-[#1C1917]">{airline.hotline}</span>
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* KHỐI 3: CÔNG CỤ TẠO & QUẢN LÝ MÃ ĐẶT CHỖ (CHỈ HIỆN Ở TAB 3) */}
          {isPnr && sectionVisibility.pnr && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="form-title">Tạo & lưu sổ mã đặt chỗ (PNR)</h2>
                  <button
                    type="button"
                    onClick={() => toggleSection('pnr')}
                    className={`p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      sectionVisibility.pnr
                        ? 'border-brand-border brand-bg-soft brand-text'
                        : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {sectionVisibility.pnr ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleGeneratePNR}
                  className="px-3 py-1.5 rounded-lg surface-brand text-xs font-bold hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer"
                >
                  + Tạo mã PNR mới
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Mã đặt chỗ (PNR)
                  </label>
                  <input
                    type="text"
                    value={flight.pnr}
                    onChange={(e) =>
                      setFlight(
                        (prev) => ({ ...prev, pnr: e.target.value.toUpperCase() }),
                        'pnr',
                      )
                    }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Thời hạn xuất vé (Time Limit)
                  </label>
                  <input
                    type="text"
                    value={flight.timeLimit}
                    onChange={(e) =>
                      setFlight((prev) => ({ ...prev, timeLimit: e.target.value }), 'timeLimit')
                    }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleSaveBookingRecord}
                    className="w-full py-2 px-3 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Lưu vào sổ booking
                  </button>
                </div>
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900 mb-1.5">
                  Danh sách mã đặt chỗ đã lưu
                </h3>
                <div className="flex items-center gap-2 mb-1.5">
                  <button
                    type="button"
                    disabled={savedBookings.length === 0}
                    onClick={handleExportBookings}
                    className="px-2 py-1 rounded bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3 h-3" />
                    <span>Xuất JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => importFileRef.current?.click()}
                    className="px-2 py-1 rounded bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Nhập JSON</span>
                  </button>
                  <input
                    ref={importFileRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        await handleImportBookings(file);
                      }
                      e.target.value = '';
                    }}
                  />
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {savedBookings.length === 0 ? (
                    <div className="text-xs text-[#1C1917] p-3 bg-slate-50 rounded-lg border border-slate-200">
                      Chưa có mã đặt chỗ nào được lưu. Nhấn &ldquo;Lưu vào sổ booking&rdquo; để lưu mã hiện tại.
                    </div>
                  ) : (
                    savedBookings.map((b) => (
                      <div
                        key={b.pnr}
                        className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs text-slate-900"
                      >
                        <div className="min-w-0">
                          <div className="truncate">
                            <span className="font-mono-num font-bold">{b.pnr}</span> ·{' '}
                            <span className="font-bold">{b.flightNo}</span> ({b.route})
                          </div>
                          <div className="text-xs text-[#1C1917] truncate">
                            {b.pax} · Hạn: {b.timeLimit}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleApplySavedBooking(b, 'confirm')}
                            className="px-2 py-1 rounded bg-white border border-slate-300 hover:bg-slate-100 font-bold transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Xác nhận
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplySavedBooking(b, 'eticket')}
                            className="px-2 py-1 rounded surface-brand font-bold hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer"
                          >
                            Xuất vé
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSavedBooking(b.pnr)}
                            aria-label={`Xóa mã ${b.pnr}`}
                            className="p-1.5 rounded text-[#1C1917] hover:text-[#1C1917] hover:bg-slate-200/70 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* THÔNG TIN MÃ ĐẶT CHỖ & TRẠNG THÁI (HIỆN Ở TAB 2, 3, 4) */}
          {!isQuote && sectionVisibility.booking && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <h2 className="form-title">
                    Thông tin đặt chỗ & trạng thái vé
                  </h2>
                  <button
                    type="button"
                    onClick={() => toggleSection('booking')}
                    className={`p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      sectionVisibility.booking
                        ? 'border-brand-border brand-bg-soft brand-text'
                        : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {sectionVisibility.booking ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>
                <span className="text-xs font-semibold text-slate-500">PNR / Trạng thái</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Mã đặt chỗ (PNR)
                  </label>
                  <input
                    type="text"
                    value={flight.pnr}
                    onChange={(e) =>
                      setFlight(
                        (prev) => ({ ...prev, pnr: e.target.value.toUpperCase() }),
                        'pnr',
                      )
                    }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Trạng thái đặt chỗ
                  </label>
                  <select
                    value={flight.status}
                    onChange={(e) =>
                      setFlight((prev) => ({ ...prev, status: e.target.value }))
                    }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Thời hạn giữ chỗ
                  </label>
                  <input
                    type="text"
                    value={flight.timeLimit}
                    onChange={(e) =>
                      setFlight((prev) => ({ ...prev, timeLimit: e.target.value }), 'timeLimit')
                    }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* THÔNG TIN THẺ LÊN MÁY BAY (BOARDING PASS) - HIỆN Ở TAB 4 & 5 */}
          {isEticket && sectionVisibility.boarding && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="form-title">
                    Thông tin thẻ lên máy bay (Boarding Pass)
                  </h2>
                  <button
                    type="button"
                    onClick={() => toggleSection('boarding')}
                    className={`p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      sectionVisibility.boarding
                        ? 'border-brand-border brand-bg-soft brand-text'
                        : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {sectionVisibility.boarding ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  {isBoarding ? 'Thẻ lên máy bay' : 'Tùy chọn thêm'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Số ghế (Seat)
                  </label>
                  <input
                    type="text"
                    value={seatNumber}
                    onChange={(e) => setSeatNumber(e.target.value.toUpperCase())}
                    placeholder="VD: 12A"
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Cửa ra tàu bay (Gate)
                  </label>
                  <input
                    type="text"
                    value={boardingGate}
                    onChange={(e) => setBoardingGate(e.target.value.toUpperCase())}
                    placeholder="VD: 14 hoặc A4"
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Giờ lên máy bay (Boarding)
                  </label>
                  <input
                    type="text"
                    value={boardingTime}
                    onChange={(e) => setBoardingTime(e.target.value)}
                    placeholder="VD: 18:45"
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num bg-white"
                  />
                </div>
              </div>
              <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-600">
                  Chặng bay: {flight.flightNo.toUpperCase()} · {flight.originCity}-{flight.destCity}
                </span>
                <span className="text-xs text-slate-600 font-mono-num">
                  PNR: {flight.pnr.toUpperCase() || '---'}
                </span>
              </div>
            </div>
          )}

          {/* THÔNG TIN HÀNH KHÁCH (NỘI ĐỊA / QUỐC TẾ) - HIỆN Ở TAB 2, 3, 4 */}
          {!isQuote && sectionVisibility.passengers && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="form-title">Thông tin hành khách đặt vé</h2>
                  <button
                    type="button"
                    onClick={() => toggleSection('passengers')}
                    className={`p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      sectionVisibility.passengers
                        ? 'border-brand-border brand-bg-soft brand-text'
                        : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {sectionVisibility.passengers ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setRouteType('domestic')}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      !isIntl ? 'surface-brand' : 'text-slate-900 hover:bg-slate-200/70'
                    }`}
                  >
                    Vé nội địa (CCCD)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRouteType('international')}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      isIntl ? 'surface-brand' : 'text-slate-900 hover:bg-slate-200/70'
                    }`}
                  >
                    Vé quốc tế (Hộ chiếu)
                  </button>
                </div>
              </div>

              {/* CÔNG TẮC ẨN/HIỆN & CHE BẢO MẬT THÔNG TIN TRÊN PHIẾU & FILE XUẤT */}
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={passengerPrivacy.showIdNumber}
                      onChange={(e) =>
                        setPassengerPrivacy((prev) => ({
                          ...prev,
                          showIdNumber: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 rounded"
                    />
                    <span>Hiện số CCCD / Hộ chiếu</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={passengerPrivacy.showPhone}
                      onChange={(e) =>
                        setPassengerPrivacy((prev) => ({
                          ...prev,
                          showPhone: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 rounded"
                    />
                    <span>Hiện số điện thoại</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={!passengerPrivacy.showIdNumber && !passengerPrivacy.showPhone}
                  onClick={() =>
                    setPassengerPrivacy((prev) => ({
                      ...prev,
                      maskSensitive: !prev.maskSensitive,
                    }))
                  }
                  title="Che một phần số giữa khi gửi ảnh công khai/Zalo (VD: 0011****2345 / 0912***678)"
                  className={`px-2.5 py-1 rounded-md text-xs font-bold border flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    passengerPrivacy.maskSensitive
                      ? 'brand-border brand-bg-soft brand-text'
                      : 'border-slate-300 bg-white text-[#1C1917] hover:bg-slate-100'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>
                    {passengerPrivacy.maskSensitive
                      ? 'Đang che một phần (0011****2345)'
                      : 'Che một phần'}
                  </span>
                </button>
              </div>

              <div className="space-y-3">
                {passengers.map((p, idx) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        Hành khách #{idx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openAddressBook(idx)}
                          className="text-xs font-bold brand-text hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Điền từ sổ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSavePassengerToAddressBook(p)}
                          className="text-xs font-bold text-[#1C1917] hover:text-[#1C1917] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>Lưu vào sổ</span>
                        </button>
                        {passengers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePassenger(p.id)}
                            className="text-xs font-bold text-[#1C1917] hover:text-[#1C1917] transition-colors cursor-pointer"
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                          Họ và tên (không dấu)
                        </label>
                        <input
                          type="text"
                          value={p.name}
                          onChange={(e) =>
                            updatePassengerField(p.id, 'name', e.target.value.toUpperCase())
                          }
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 uppercase font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                          Giới tính
                        </label>
                        <select
                          value={p.gender}
                          onChange={(e) =>
                            updatePassengerField(p.id, 'gender', e.target.value as 'Nam' | 'Nữ')
                          }
                          className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5"
                        >
                          <option value="Nam">Nam</option>
                          <option value="Nữ">Nữ</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {!isIntl ? (
                        <div>
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                            Số CCCD
                          </label>
                          <input
                            type="text"
                            value={p.idNumber}
                            onChange={(e) => updatePassengerField(p.id, 'idNumber', e.target.value)}
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                          />
                        </div>
                      ) : (
                        <>
                          <div>
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                              Số hộ chiếu (Passport)
                            </label>
                            <input
                              type="text"
                              value={p.passportNumber}
                              onChange={(e) =>
                                updatePassengerField(
                                  p.id,
                                  'passportNumber',
                                  e.target.value.toUpperCase(),
                                )
                              }
                              className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-mono-num uppercase"
                            />
                          </div>
                          <div>
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                              Ngày hết hạn hộ chiếu
                            </label>
                            <input
                              type="text"
                              value={p.passportExpiry}
                              onChange={(e) =>
                                updatePassengerField(p.id, 'passportExpiry', e.target.value)
                              }
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                            />
                          </div>
                        </>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                          Ngày tháng năm sinh
                        </label>
                        <input
                          type="text"
                          value={p.dob}
                          onChange={(e) => updatePassengerField(p.id, 'dob', e.target.value)}
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                        />
                      </div>
                      <div className={isIntl ? 'sm:col-span-3' : ''}>
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                          Số điện thoại
                        </label>
                        <input
                          type="text"
                          value={p.phone}
                          onChange={(e) => updatePassengerField(p.id, 'phone', e.target.value)}
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                        />
                      </div>
                    </div>

                    {(isPnr || mode === 'eticket') && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-medium text-slate-900 mb-0.5">
                            Ghế chiều đi
                          </label>
                          <input
                            type="text"
                            value={p.seatOutbound ?? ''}
                            placeholder="VD: 12A"
                            onChange={(e) =>
                              updatePassengerField(p.id, 'seatOutbound', e.target.value.toUpperCase())
                            }
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-900 mb-0.5">
                            Ghế chiều về
                          </label>
                          <input
                            type="text"
                            value={p.seatReturn ?? ''}
                            placeholder="VD: 14C"
                            onChange={(e) =>
                              updatePassengerField(p.id, 'seatReturn', e.target.value.toUpperCase())
                            }
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-900 mb-0.5">
                            Hành lý chiều đi (kg)
                          </label>
                          <input
                            type="text"
                            value={p.baggageOutbound ?? ''}
                            placeholder="VD: 23KG"
                            onChange={(e) =>
                              updatePassengerField(p.id, 'baggageOutbound', e.target.value.toUpperCase())
                            }
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-900 mb-0.5">
                            Hành lý chiều về (kg)
                          </label>
                          <input
                            type="text"
                            value={p.baggageReturn ?? ''}
                            placeholder="VD: 23KG"
                            onChange={(e) =>
                              updatePassengerField(p.id, 'baggageReturn', e.target.value.toUpperCase())
                            }
                            className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-tabular"
                          />
                        </div>
                      </div>
                    )}

                    {isEticket && (
                      <div>
                        <label className="block text-xs font-medium text-slate-900 mb-0.5">
                          Số vé điện tử (13 số IATA)
                        </label>
                        <input
                          type="text"
                          value={p.ticketNumber}
                          onChange={(e) =>
                            updatePassengerField(p.id, 'ticketNumber', e.target.value)
                          }
                          className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-2.5 py-1.5 font-mono-num font-medium"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddPassenger}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-900 flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm hành khách</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddressBook(null)}
                    className="px-3 py-1.5 rounded-lg border brand-border brand-bg-soft brand-text hover:opacity-90 text-xs font-bold flex items-center gap-1.5 transition-opacity whitespace-nowrap cursor-pointer"
                  >
                    <BookUser className="w-4 h-4" />
                    <span>Nhập hành khách ({savedContacts.length})</span>
                  </button>
                </div>
                {isEticket && (
                  <button
                    type="button"
                    onClick={handleGenerateAllETickets}
                    className="px-3 py-1.5 rounded-lg surface-brand text-xs font-bold hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer"
                  >
                    Cấp tự động số vé 13 số
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CHI TIẾT CHẶNG BAY */}
          {sectionVisibility.flight && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="form-title">Thông tin chi tiết chặng bay</h2>
                  <button
                    type="button"
                    onClick={() => toggleSection('flight')}
                    className={`p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      sectionVisibility.flight
                        ? 'border-brand-border brand-bg-soft brand-text'
                        : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {sectionVisibility.flight ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>
                <span className="hidden sm:inline text-xs text-[#1C1917]">·</span>
                <span className="hidden sm:inline text-xs text-[#1C1917]">·</span>
                <span className="hidden sm:inline text-xs font-normal text-[#1C1917] truncate">
                  {airline.name}
                </span>
              </div>

              {/* Thanh Hoàn tác / Làm lại lịch sử chỉnh sửa (tối đa 5 bước) */}
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-tabular text-[#1C1917] mr-0.5">
                  Lịch sử: {flightUndoCount}/{flightMaxHistory}
                </span>
                <button
                  type="button"
                  onClick={handleUndoFlight}
                  disabled={!canUndoFlight}
                  title="Hoàn tác thay đổi thông tin chuyến bay (Ctrl+Z)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-slate-900 flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Hoàn tác</span>
                </button>
                <button
                  type="button"
                  onClick={handleRedoFlight}
                  disabled={!canRedoFlight}
                  title="Làm lại thay đổi thông tin chuyến bay (Ctrl+Y)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-slate-900 flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                  <span>Làm lại{flightRedoCount > 0 ? ` (${flightRedoCount})` : ''}</span>
                </button>
              </div>
            </div>

            {/* CHỌN NHANH HẠNG VÉ & HÀNH LÝ THEO TỪNG HÃNG */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">
                  Chọn nhanh hạng vé & tiêu chuẩn hành lý của hãng:
                </div>
                <span className="text-xs font-mono-num text-[#1C1917]">
                  {airline.iata} · {airline.ticketPrefix}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {airline.fareClasses.map((fc, idx) => {
                  const active = idx === selectedFareIdx;
                  return (
                    <button
                      key={fc.label}
                      type="button"
                      onClick={() => handleApplyFarePreset(idx)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'surface-brand shadow-xs'
                          : 'bg-white border border-slate-300 text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {fc.label}
                    </button>
                  );
                })}
              </div>

              {/* Biểu tượng hành lý ký gửi & xách tay động theo hãng và hạng vé */}
              <BaggageAllowanceStrip
                airline={airline}
                fareLabel={airline.fareClasses[selectedFareIdx]?.label || flight.cabin}
                baggageChecked={flight.baggageChecked}
                baggageCarry={flight.baggageCarry}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Thành phố đi</label>
                <input
                  type="text"
                  value={flight.originCity}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, originCity: e.target.value }), 'originCity')
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Thành phố đến</label>
                <input
                  type="text"
                  value={flight.destCity}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, destCity: e.target.value }), 'destCity')
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Mã sân bay đi
                </label>
                <input
                  type="text"
                  value={flight.originCode}
                  onChange={(e) =>
                    setFlight(
                      (prev) => ({ ...prev, originCode: e.target.value.toUpperCase() }),
                      'originCode',
                    )
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Giờ khởi hành
                </label>
                <input
                  type="text"
                  value={flight.depTime}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, depTime: e.target.value }), 'depTime')
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-semibold bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Mã sân bay đến
                </label>
                <input
                  type="text"
                  value={flight.destCode}
                  onChange={(e) =>
                    setFlight(
                      (prev) => ({ ...prev, destCode: e.target.value.toUpperCase() }),
                      'destCode',
                    )
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Giờ hạ cánh</label>
                <input
                  type="text"
                  value={flight.arrTime}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, arrTime: e.target.value }), 'arrTime')
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-semibold bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Ngày khởi hành
                </label>
                <input
                  type="text"
                  value={flight.date}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, date: e.target.value }), 'date')
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Thời gian bay
                </label>
                <input
                  type="text"
                  value={flight.duration}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, duration: e.target.value }), 'duration')
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Số hiệu chuyến bay
                </label>
                <input
                  type="text"
                  value={flight.flightNo}
                  onChange={(e) =>
                    setFlight(
                      (prev) => ({ ...prev, flightNo: e.target.value.toUpperCase() }),
                      'flightNo',
                    )
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Sân bay đi</label>
                <input
                  type="text"
                  value={flight.originAirport}
                  onChange={(e) =>
                    setFlight(
                      (prev) => ({ ...prev, originAirport: e.target.value }),
                      'originAirport',
                    )
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Sân bay đến & Nhà ga
                </label>
                <input
                  type="text"
                  value={flight.destAirport}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, destAirport: e.target.value }), 'destAirport')
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Tàu bay</label>
                <input
                  type="text"
                  list="aircraft-suggestions"
                  value={flight.aircraft}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, aircraft: e.target.value }), 'aircraft')
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
                <datalist id="aircraft-suggestions">
                  {airline.fleet.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Hạng ghế</label>
                <input
                  type="text"
                  value={flight.cabin}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, cabin: e.target.value }), 'cabin')
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Hành lý ký gửi
                </label>
                <input
                  type="text"
                  value={flight.baggageChecked}
                  onChange={(e) =>
                    setFlight(
                      (prev) => ({ ...prev, baggageChecked: e.target.value }),
                      'baggageChecked',
                    )
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Hành lý xách tay
                </label>
                <input
                  type="text"
                  value={flight.baggageCarry}
                  onChange={(e) =>
                    setFlight(
                      (prev) => ({ ...prev, baggageCarry: e.target.value }),
                      'baggageCarry',
                    )
                  }
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
            </div>

            {/* TÙY CHỈNH DỮ LIỆU MÃ QR TRÊN PHIẾU */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <QrCode className="w-3.5 h-3.5 brand-text shrink-0" />
                  <span>Tùy chỉnh dữ liệu mã QR trên phiếu</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setFlight(
                        (prev) => ({
                          ...prev,
                          qrCustomData: buildAirlineVerifyUrl(airlineCode, prev.pnr),
                        }),
                        'qrCustomData',
                      )
                    }
                    className="px-2 py-1 rounded-md border brand-border brand-bg-soft brand-text hover:opacity-90 text-xs font-bold flex items-center gap-1 transition-opacity whitespace-nowrap cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>Link tra cứu {airline.iata}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFlight(
                        (prev) => ({
                          ...prev,
                          qrCustomData: `${airline.iata} ${prev.flightNo.toUpperCase()} | ${prev.originCode.toUpperCase()}-${prev.destCode.toUpperCase()} | PNR ${prev.pnr.toUpperCase()} | ${prev.depTime}`,
                        }),
                        'qrCustomData',
                      )
                    }
                    className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Tóm tắt chuyến bay
                  </button>
                  {flight.qrCustomData.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        setFlight((prev) => ({ ...prev, qrCustomData: '' }), 'qrCustomData')
                      }
                      className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-[#1C1917] flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Mặc định</span>
                    </button>
                  )}
                </div>
              </div>

              <input
                type="text"
                value={flight.qrCustomData}
                onChange={(e) =>
                  setFlight(
                    (prev) => ({ ...prev, qrCustomData: e.target.value }),
                    'qrCustomData',
                  )
                }
                placeholder={`Để trống để dùng mặc định (${airline.ticketPrefix}-${flight.pnr.trim().toUpperCase() || 'PENDING'}) hoặc dán URL tra cứu...`}
                className="w-full rounded-[6px] border border-[#E4DFD4] bg-white px-3 py-2 text-xs font-mono-num text-slate-900"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#1C1917]">
                <span className="truncate">
                  Đang mã hóa vào QR:{' '}
                  <span className="font-mono-num font-bold text-slate-900">
                    {flight.qrCustomData.trim() ||
                      `${airline.ticketPrefix}-${flight.pnr.trim().toUpperCase() || 'PENDING'}`}
                  </span>
                </span>
                <span className="shrink-0">
                  {flight.qrCustomData.trim() ? 'Tùy chỉnh (quét được)' : 'Mặc định theo hãng'}
                </span>
              </div>
            </div>
          </div>
          )}

          {/* BẢNG GIÁ & MÃ GIẢM GIÁ */}
          {sectionVisibility.pricing && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="form-title">
                Chiết tính giá vé & áp mã giảm giá
              </h2>
                <button
                  type="button"
                  onClick={() => toggleSection('pricing')}
                  className={`p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    sectionVisibility.pricing
                      ? 'border-brand-border brand-bg-soft brand-text'
                      : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {sectionVisibility.pricing ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pricing.showPrice}
                  onChange={(e) =>
                    setPricing((prev) => ({ ...prev, showPrice: e.target.checked }))
                  }
                  className="w-4 h-4 rounded"
                />
                <span>Hiển thị giá trên phiếu</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Giá vé gốc hãng (VNĐ)
                </label>
                <input
                  type="text"
                  value={pricing.basePrice}
                  onChange={(e) => handleCurrencyFieldChange('basePrice', e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-medium bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Phí dịch vụ xuất vé (VNĐ)
                </label>
                <input
                  type="text"
                  value={pricing.serviceFee}
                  onChange={(e) => handleCurrencyFieldChange('serviceFee', e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Mã giảm giá (Promo Code)
                </label>
                <input
                  type="text"
                  value={pricing.promoCode}
                  onChange={(e) =>
                    setPricing((prev) => ({ ...prev, promoCode: e.target.value.toUpperCase() }))
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Loại ưu đãi giảm giá
                </label>
                <select
                  value={pricing.discountType}
                  onChange={(e) => handleDiscountTypeChange(e.target.value as DiscountType)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                >
                  <option value="amount">Giảm trực tiếp (VNĐ)</option>
                  <option value="percent">Giảm theo phần trăm (%)</option>
                </select>
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Mức giảm áp dụng
                </label>
                <input
                  type="text"
                  value={pricing.discountVal}
                  onChange={(e) => handleDiscountValChange(e.target.value)}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-medium bg-white"
                />
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => applyQuickPromo('UUDAI150', 'amount', '150.000')}
                  className="flex-1 py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
                >
                  UUDAI150
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPromo('VNA250', 'amount', '250.000')}
                  className="flex-1 py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
                >
                  VNA250
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPromo('VIP10', 'percent', '10')}
                  className="flex-1 py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
                >
                  VIP 10%
                </button>
              </div>
            </div>

            <AddOnServicesPanel
              addOns={pricing.addOns}
              passengerCount={passengers.length}
              onToggleAddOn={handleToggleAddOn}
              onUpdateAddOnPrice={handleUpdateAddOnPrice}
              onUpdateAddOnQuantity={handleUpdateAddOnQuantity}
              onAddCustomAddOn={handleAddCustomAddOn}
              onRemoveCustomAddOn={handleRemoveCustomAddOn}
              onClearSelectedAddOns={handleClearSelectedAddOns}
              onSyncQtyWithPassengers={handleSyncAddOnQtyWithPassengers}
            />

            {(() => {
              const baseVal = parseCurrency(pricing.basePrice);
              const feeVal = parseCurrency(pricing.serviceFee);
              const addOnVal = pricing.addOns
                .filter((a) => a.selected && a.quantity > 0)
                .reduce((sum, a) => sum + parseCurrency(a.unitPrice) * a.quantity, 0);
              const subVal = baseVal + feeVal + addOnVal;
              const discVal =
                pricing.discountType === 'amount'
                  ? parseCurrency(pricing.discountVal)
                  : Math.round(
                      subVal *
                        (Math.min(
                          100,
                          parseFloat(String(pricing.discountVal).replace(/[^\d.]/g, '')) || 0,
                        ) /
                          100),
                    );
              const grandTotal = Math.max(0, subVal - discVal);
              return (
                <div className="p-3 rounded-lg brand-bg-soft border brand-border flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-[#1C1917] space-y-0.5">
                    <div>
                      Tạm tính:{' '}
                      <span className="font-tabular font-bold text-slate-900">
                        {formatCurrency(subVal)} đ
                      </span>
                      {addOnVal > 0 && (
                        <span className="text-[#1C1917]">
                          {' '}
                          (gồm +{formatCurrency(addOnVal)} đ dịch vụ)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-bold text-slate-900">Tổng thu khách:</span>
                    <span className="text-base font-tabular font-bold brand-text">
                      {formatCurrency(grandTotal)} đ
                    </span>
                  </div>
                </div>
              );
            })()}
            </div>
          )}

          {/* THANH TOÁN */}
          {sectionVisibility.payment && mode !== 'quote' && mode !== 'confirm' && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <h2 className="form-title">Thanh toán</h2>
                <button
                  type="button"
                  onClick={() => toggleSection('payment')}
                  className="p-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer border-brand-border brand-bg-soft brand-text"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Trạng thái thanh toán
                  </label>
                  <select
                    value={payment.status}
                    onChange={(e) =>
                      setPayment((prev) => ({ ...prev, status: e.target.value as PaymentInfo['status'] }))
                    }
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                  >
                    <option value="auto">Tự động theo loại phiếu</option>
                    <option value="unpaid">Chưa thanh toán</option>
                    <option value="partial">Thanh toán một phần</option>
                    <option value="paid">Đã thanh toán</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Hình thức thanh toán
                  </label>
                  <select
                    value={payment.method}
                    onChange={(e) => setPayment((prev) => ({ ...prev, method: e.target.value }))}
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                  >
                    <option>VNPay</option>
                    <option>Tiền mặt</option>
                    <option>Chuyển khoản</option>
                    <option>Thẻ ATM / Visa / Master</option>
                    <option>Ví điện tử (MoMo / ZaloPay)</option>
                    <option>Công nợ đại lý</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Số tiền đã thanh toán (VNĐ)
                  </label>
                  <input
                    type="text"
                    value={payment.paidAmount}
                    disabled={payment.status !== 'partial'}
                    placeholder={payment.status === 'partial' ? 'VD: 2.000.000' : 'Chỉ nhập khi thanh toán một phần'}
                    onChange={(e) =>
                      setPayment((prev) => ({
                        ...prev,
                        paidAmount: e.target.value.replace(/[^\d]/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
                      }))
                    }
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular bg-white disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleCreateVnpayLink}
                  disabled={vnpayLoading}
                  className="btn btn-primary"
                >
                  {vnpayLoading ? 'Đang tạo link...' : 'Tạo link thanh toán VNPay'}
                </button>
                {payment.gatewayUrl ? (
                  <>
                    <span className="text-xs" style={{ color: '#44403C' }}>
                      Đã tạo link cho{' '}
                      <b className="font-tabular">{formatCurrency(payment.gatewayAmount ?? 0)} đ</b> · mã{' '}
                      <span className="font-mono-num">{payment.gatewayTxnRef}</span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(payment.gatewayUrl as string);
                        showToast('Đã sao chép link thanh toán VNPay');
                      }}
                    >
                      Sao chép link
                    </button>
                  </>
                ) : (
                  <span className="text-xs" style={{ color: '#6B655C' }}>
                    Tạo link theo số tiền còn phải thanh toán; mã QR hiện trên phiếu mã đặt chỗ và hóa đơn.
                  </span>
                )}
              </div>
            </div>
          )}
        </section>

        {/* CỘT PHẢI: XEM TRƯỚC PHIẾU & XUẤT ẢNH */}
        <section
          className={`min-w-0 space-y-3 lg:sticky lg:top-[118px] lg:max-h-[calc(100vh-130px)] lg:overflow-y-auto lg:pr-2 ${
            mobileView === 'form' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* CẢNH BÁO DỮ LIỆU MẪU TRƯỚC KHI GỬI KHÁCH */}
          {(() => {
            const sampleIssues = detectSampleData({ mode, agency, flight, passengers });
            if (sampleIssues.length === 0) return null;
            return (
              <div
                role="alert"
                className="rounded-[6px] p-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                style={{ backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E' }}
              >
                <span>
                  <b>Phiếu đang dùng dữ liệu mẫu:</b> {sampleIssues.join(', ')}. Hãy thay bằng thông tin thật trước khi
                  gửi khách.
                </span>
                {sampleIssues.some((i) => i.includes('phòng vé') || i.includes('ngân hàng')) && (
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => setAgencyModalOpen(true)}>
                    Cấu hình đại lý
                  </button>
                )}
              </div>
            );
          })()}

          {/* THANH CÔNG CỤ XUẤT ẢNH & PDF */}
          <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-3 flex flex-col items-start gap-2 2xl:flex-row 2xl:items-center 2xl:justify-between">
            <span className="form-title whitespace-nowrap">
              Xuất phiếu gửi khách:
            </span>
            <div className="flex flex-wrap items-center gap-2 w-full 2xl:w-auto">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleShareImage}
              className="btn btn-primary flex-1 sm:flex-initial"
              >
                <Share2 className="w-4 h-4" />
                <span>Gửi Zalo / Chia sẻ</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleCopyImage}
                className="btn btn-secondary"
              >
                <Copy className="w-4 h-4" />
                <span>Copy ảnh</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadPng}
                className="btn btn-secondary"
              >
                <Download className="w-4 h-4" />
                <span>Tải PNG</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadPdf}
                className="btn btn-secondary"
              >
                <FileText className="w-4 h-4" />
                <span>Tải PDF</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handlePrintTicket}
                className="btn btn-secondary"
              >
                <Printer className="w-4 h-4" />
                <span>In vé</span>
              </button>
              <button
                type="button"
                onClick={handleCopyEmailContent}
                className="btn btn-secondary"
              >
                {emailCopied ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <Mail className="w-4 h-4" />
                )}
                <span>{emailCopied ? 'Đã sao chép' : 'Sao chép email'}</span>
              </button>
            </div>
          </div>

          {/* NÚT ẨN / HIỆN THÔNG TIN TRÊN PHIẾU */}
          {(() => {
            type VisItem = { id: string; label: string; modes: AppMode[]; on: boolean; toggle: () => void; locked?: boolean };
            const flip = (key: keyof TicketVisibility) =>
              setTicketVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
            const items: VisItem[] = [
              {
                id: 'price',
                label: 'Giá vé',
                modes: ['quote', 'pnr', 'eticket', 'invoice'],
                on: pricing.showPrice || mode === 'invoice',
                locked: mode === 'invoice',
                toggle: () => setPricing((prev) => ({ ...prev, showPrice: !prev.showPrice })),
              },
              {
                id: 'id',
                label: 'CCCD / Hộ chiếu',
                modes: ['confirm', 'pnr', 'eticket'],
                on: passengerPrivacy.showIdNumber,
                toggle: () => setPassengerPrivacy((prev) => ({ ...prev, showIdNumber: !prev.showIdNumber })),
              },
              {
                id: 'phone',
                label: 'Điện thoại',
                modes: ['confirm', 'pnr', 'eticket'],
                on: passengerPrivacy.showPhone,
                toggle: () => setPassengerPrivacy((prev) => ({ ...prev, showPhone: !prev.showPhone })),
              },
              { id: 'dob', label: 'Ngày sinh', modes: ['confirm', 'pnr', 'eticket'], on: ticketVisibility.dob, toggle: () => flip('dob') },
              { id: 'qr', label: 'Mã QR', modes: ['pnr', 'eticket'], on: ticketVisibility.qr, toggle: () => flip('qr') },
              {
                id: 'baggage',
                label: 'Hành lý',
                modes: ['quote', 'confirm', 'pnr', 'eticket'],
                on: ticketVisibility.baggage,
                toggle: () => flip('baggage'),
              },
              {
                id: 'paxExtras',
                label: 'Ghế & hành lý từng khách',
                modes: ['pnr', 'eticket'],
                on: ticketVisibility.paxExtras,
                toggle: () => flip('paxExtras'),
              },
              {
                id: 'notices',
                label: 'Lưu ý làm thủ tục',
                modes: ['pnr', 'eticket', 'boarding'],
                on: ticketVisibility.notices,
                toggle: () => flip('notices'),
              },
              {
                id: 'onlinePayment',
                label: 'Thanh toán VNPay',
                modes: ['invoice'],
                on: ticketVisibility.onlinePayment,
                toggle: () => flip('onlinePayment'),
              },
            ];
            const visible = items.filter((item) => item.modes.includes(mode));
            if (visible.length === 0) return null;
            const hiddenCount = visible.filter((item) => !item.on).length;
            return (
              <div className="bg-white rounded-[6px] border border-[#E4DFD4] p-3 flex flex-wrap items-center gap-2">
                <span className="form-title whitespace-nowrap">Ẩn / hiện trên phiếu</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {visible.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={item.locked}
                      aria-pressed={item.on}
                      title={item.locked ? 'Hóa đơn luôn hiển thị giá' : item.on ? 'Bấm để ẩn' : 'Bấm để hiện'}
                      onClick={item.toggle}
                      className={`btn btn-sm ${item.on ? 'btn-chip-on' : 'btn-secondary'}`}
                    >
                      {item.on ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span style={item.on ? undefined : { textDecoration: 'line-through', opacity: 0.7 }}>
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary ml-auto"
                    onClick={() => {
                      setTicketVisibility(DEFAULT_TICKET_VISIBILITY);
                      setPassengerPrivacy((prev) => ({ ...prev, showIdNumber: true, showPhone: true }));
                      setPricing((prev) => ({ ...prev, showPrice: true }));
                    }}
                  >
                    Hiện tất cả
                  </button>
                )}
              </div>
            );
          })()}

          {/* KHUNG CO GIÃN ĐA THIẾT BỊ */}
          <div
            ref={previewWrapperRef}
            className="w-full flex justify-center overflow-hidden bg-[#ECE7DC] rounded-[6px] p-2 sm:p-4 lg:p-5 border border-[#E4DFD4]"
          >
            <div
              className="flex justify-center w-full"
              style={{ height: scaledHeight ? `${scaledHeight}px` : 'auto' }}
            >
              <div
                ref={scaleWrapperRef}
                className="w-[460px] lg:w-[820px] shrink-0"
                style={{
                  transform: `scale(${previewScale})`,
                  transformOrigin: 'top center',
                }}
              >
                <TicketPreviewCard
                  captureRef={captureRef}
                  mode={mode}
                  airline={airline}
                  routeType={routeType}
                  flight={flight}
                  passengers={passengers}
                  pricing={pricing}
                  payment={payment}
                  agency={agency}
                  passengerPrivacy={passengerPrivacy}
                  boardingPass={{ seatNumber, boardingGate, boardingTime }}
                  visibility={ticketVisibility}
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* MODAL CẤU HÌNH PHÒNG VÉ / ĐẠI LÝ */}
      <AgencyModal
        isOpen={agencyModalOpen}
        agency={agency}
        onClose={() => setAgencyModalOpen(false)}
        onSave={handleSaveAgency}
      />

      {/* MODAL SỔ HÀNH KHÁCH THÂN THIẾT (ADDRESS BOOK) */}
      <AddressBookModal
        isOpen={addressBookOpen}
        contacts={savedContacts}
        routeType={routeType}
        targetPassengerIndex={addressBookTargetIdx}
        onClose={() => setAddressBookOpen(false)}
        onImportContacts={handleImportContacts}
        onSaveContact={handleSaveContactInModal}
        onDeleteContact={handleDeleteContact}
      />

      {/* TOAST THÔNG BÁO */}
      {toastMessage && (
        <div className="fixed bottom-4 right-4 z-50 surface-brand px-4 py-2.5 rounded-[6px] text-xs font-medium text-white">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
