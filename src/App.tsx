import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import {
  BookmarkPlus,
  BookUser,
  Building2,
  Check,
  Copy,
  Download,
  FileText,
  Link2,
  Mail,
  Plus,
  QrCode,
  Redo2,
  RotateCcw,
  Share2,
  Shield,
  Trash2,
  Undo2,
  UserCheck,
} from 'lucide-react';
import { AddOnServicesPanel } from './components/AddOnServicesPanel';
import { AddressBookModal } from './components/AddressBookModal';
import { AgencyModal } from './components/AgencyModal';
import { AirlineLogoMini } from './components/AirlineLogos';
import { BaggageAllowanceStrip } from './components/BaggageAllowanceStrip';
import { PastedImageAsset, SmartQuickFillPanel } from './components/SmartQuickFillPanel';
import { TicketPreviewCard } from './components/TicketPreviewCard';
import { useFlightHistory } from './hooks/useFlightHistory';
import { buildCustomerEmailContent } from './utils/emailFormatter';
import { exportTicketToPdf } from './utils/pdfExport';
import { runSmartQuickFillParse } from './utils/smartParser';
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
  const [airlineCode, setAirlineCode] = useState<AirlineCode>('VNA');
  const [routeType, setRouteType] = useState<RouteType>('domestic');
  const [selectedFareIdx, setSelectedFareIdx] = useState<number>(1);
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
  const [passengers, setPassengers] = useState<Passenger[]>(INITIAL_PASSENGERS);
  const [passengerPrivacy, setPassengerPrivacy] = useState<PassengerPrivacyConfig>({
    showIdNumber: true,
    showPhone: true,
    maskSensitive: false,
  });
  const [pricing, setPricing] = useState<PricingInfo>(INITIAL_PRICING);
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
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [emailCopied, setEmailCopied] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const emailCopiedTimerRef = useRef<number | null>(null);
  const previewWrapperRef = useRef<HTMLDivElement | null>(null);
  const scaleWrapperRef = useRef<HTMLDivElement | null>(null);
  const captureRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState<number>(1);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);

  const airline = AIRLINES[airlineCode];

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  }, []);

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

  // Fit 460px ticket preview cleanly inside its container across desktop, tablet, and mobile
  const updatePreviewScale = useCallback(() => {
    const wrapper = previewWrapperRef.current;
    const card = captureRef.current;
    if (!wrapper || !card) return;

    const availableWidth = wrapper.clientWidth - 20;
    const cardWidth = 460;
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

  // Select airline & synchronize flight defaults, fare class, and e-ticket prefixes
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
      if (nextMode === 'quote') {
        setPricing((prev) => ({ ...prev, showPrice: true }));
      } else {
        setPricing((prev) => ({ ...prev, showPrice: false }));
      }

      if (nextMode === 'eticket') {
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
    setIsExporting(true);
    showToast('Đang tạo tài liệu PDF A4...');
    try {
      const cardCanvas = await captureTicketCanvas();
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

  const handleCopyImage = async () => {
    if (isExporting) return;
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
  const isEticket = mode === 'eticket';
  const isIntl = routeType === 'international';

  return (
    <div className="min-h-screen flex flex-col bg-[#F1F5F9] text-slate-900">
      {/* HEADER ỨNG DỤNG */}
      <header
        className="sticky top-0 z-40 shadow-md transition-all duration-200 text-white"
        style={{ background: airline.headerGradient }}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-10 h-9 rounded-lg bg-white/12 border border-white/25 flex items-center justify-center shrink-0"
              style={{ borderBottom: `2px solid ${airline.accent}` }}
            >
              <AirlineLogoMini airline={airlineCode} />
            </div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white leading-tight whitespace-nowrap shrink-0">
              AgentDesk
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openAddressBook(null)}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookUser className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sổ hành khách ({savedContacts.length})</span>
              <span className="sm:hidden">Sổ HK</span>
            </button>
            <button
              type="button"
              onClick={() => setAgencyModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cấu hình đại lý</span>
              <span className="sm:hidden">Đại lý</span>
            </button>
          </div>
        </div>

        {/* THANH 4 PHÂN HỆ NGHIỆP VỤ */}
        <div className="bg-black/15 border-t border-white/15">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 flex overflow-x-auto scroll-smooth no-scrollbar gap-1 pr-4 sm:pr-6">
            {MODE_TABS.map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSwitchMode(tab.id)}
                  className={`flex-1 min-w-max py-2.5 px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] font-semibold border-b-[3px] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-white border-white bg-white/15'
                      : 'text-white/80 hover:text-white border-transparent'
                  }`}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
        {/* 3px signature brand accent stripe */}
        <div className="h-[3px] w-full brand-accent-bg transition-colors duration-200" />
      </header>

      {/* THANH CHUYỂN NHANH TRÊN MOBILE / TABLET */}
      <div className="lg:hidden sticky top-[91px] z-30 bg-white border-b border-slate-200 px-3 py-2 flex gap-2 shadow-sm">
        <button
          type="button"
          onClick={() => setMobileView('form')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold text-center transition-colors cursor-pointer ${
            mobileView === 'form' ? 'surface-brand' : 'bg-slate-100 text-slate-900'
          }`}
        >
          1. Nhập dữ liệu
        </button>
        <button
          type="button"
          onClick={() => setMobileView('preview')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold text-center transition-colors cursor-pointer ${
            mobileView === 'preview' ? 'surface-brand' : 'bg-slate-100 text-slate-900'
          }`}
        >
          2. Xem & Xuất phiếu
        </button>
      </div>

      {/* KHÔNG GIAN LÀM VIỆC CHÍNH */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* CỘT TRÁI: BIỂU MẪU NGHIỆP VỤ (7 CỘT) */}
        <section
          className={`lg:col-span-7 space-y-4 ${
            mobileView === 'preview' ? 'hidden lg:block' : 'block'
          }`}
        >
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

          {isDetailedFormOpen && (
            <div className="space-y-4">
              {/* CHỌN HÃNG HÀNG KHÔNG (KÈM LOGO MINI & MÀU THỰC TẾ) */}
              <div className="surface-white rounded-xl border border-slate-200 p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm font-bold text-slate-900">Hãng hàng không khai thác</h2>
                  <span className="text-xs font-mono-num font-bold text-slate-700">
                    {airline.iata} · {airline.ticketPrefix}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {AIRLINE_ORDER.map((code, idx) => {
                    const cfg = AIRLINES[code];
                    const isSelected = airlineCode === code;
                    const colSpan = idx === 4 ? 'col-span-2 sm:col-span-1' : '';
                    return (
                      <button
                        key={cfg.code}
                        type="button"
                        onClick={() => handleSelectAirline(cfg.code, true)}
                        style={{
                          borderColor: isSelected ? cfg.primary : '#E2E8F0',
                          backgroundColor: isSelected ? cfg.soft : '#FFFFFF',
                        }}
                        className={`p-2.5 rounded-lg text-left transition-all cursor-pointer ${
                          isSelected ? 'border-2 shadow-xs' : 'border hover:border-slate-300'
                        } ${colSpan}`}
                      >
                        <div className="flex items-center gap-2 mb-1.5">
                          <div
                            className="w-9 h-7 rounded-md flex items-center justify-center shrink-0"
                            style={{
                              background: cfg.headerGradient,
                              borderBottom: `2px solid ${cfg.accent}`,
                            }}
                          >
                            <AirlineLogoMini airline={cfg.code} />
                          </div>
                          <span
                            className="text-[11px] font-mono-num font-bold whitespace-nowrap"
                            style={{ color: isSelected ? cfg.primary : '#0F172A' }}
                          >
                            {cfg.iata} · {cfg.ticketPrefix}
                          </span>
                        </div>
                        <div className="font-bold text-xs text-slate-900 leading-tight truncate">
                          {cfg.name}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                  <span>Đội bay chính: {airline.fleet.join(', ')}</span>
                  <span className="font-tabular font-bold text-slate-900">
                    Tổng đài hãng: {airline.hotline}
                  </span>
                </div>

                {airlineCode === 'VNA' && (
                  <div className="mt-2.5 pt-2.5 border-t border-sky-100 flex items-center justify-between gap-3">
                    <img
                      src="/assets/aistudio/Vietnam_Airlines_logo_PNG__4__91e09065.png"
                      alt="Vietnam Airlines Reach Further SkyTeam"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="h-7 w-auto object-contain"
                    />
                    <img
                      src="/assets/aistudio/Vietnam_Airlines_logo_PNG__14__4fdac2be.png"
                      alt="Đuôi tàu bay Vietnam Airlines Bông Sen Vàng"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="h-8 w-auto object-contain"
                    />
                  </div>
                )}

                {airlineCode === 'VJ' && (
                  <div className="mt-2.5 pt-2.5 border-t border-red-100 flex items-center justify-between gap-3">
                    <img
                      src="/assets/aistudio/VietJet_Air_logo_PNG__3__9200ac45.png"
                      alt="Fly into the future with Vietjet"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="h-7 w-auto object-contain"
                    />
                    <img
                      src="/assets/aistudio/VietJet_Air_logo_PNG__2__2514248a.png"
                      alt="Tàu bay Vietjet Air"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="h-8 w-auto object-contain"
                    />
                  </div>
                )}
              </div>

          {/* KHỐI 3: CÔNG CỤ TẠO & QUẢN LÝ MÃ ĐẶT CHỖ (CHỈ HIỆN Ở TAB 3) */}
          {isPnr && (
            <div className="surface-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Tạo & lưu sổ mã đặt chỗ (PNR)</h2>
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
                  <label className="block text-xs font-bold text-slate-900 mb-1">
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
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num font-bold uppercase bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-900 mb-1">
                    Thời hạn xuất vé (Time Limit)
                  </label>
                  <input
                    type="text"
                    value={flight.timeLimit}
                    onChange={(e) =>
                      setFlight((prev) => ({ ...prev, timeLimit: e.target.value }), 'timeLimit')
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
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
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {savedBookings.length === 0 ? (
                    <div className="text-xs text-slate-700 p-3 bg-slate-50 rounded-lg border border-slate-200">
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
                          <div className="text-[11px] text-slate-700 truncate">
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
                            className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-slate-200/70 transition-colors cursor-pointer"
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
          {!isQuote && (
            <div className="surface-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900 mb-3">
                Thông tin đặt chỗ & trạng thái vé
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-900 mb-1">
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
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num font-bold uppercase bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-900 mb-1">
                    Trạng thái đặt chỗ
                  </label>
                  <select
                    value={flight.status}
                    onChange={(e) =>
                      setFlight((prev) => ({ ...prev, status: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-900 mb-1">
                    Thời hạn giữ chỗ
                  </label>
                  <input
                    type="text"
                    value={flight.timeLimit}
                    onChange={(e) =>
                      setFlight((prev) => ({ ...prev, timeLimit: e.target.value }), 'timeLimit')
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* THÔNG TIN HÀNH KHÁCH (NỘI ĐỊA / QUỐC TẾ) - HIỆN Ở TAB 2, 3, 4 */}
          {!isQuote && (
            <div className="surface-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Thông tin hành khách đặt vé</h2>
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
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold border flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    passengerPrivacy.maskSensitive
                      ? 'brand-border brand-bg-soft brand-text'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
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
                          className="text-xs font-bold text-slate-700 hover:text-slate-900 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>Lưu vào sổ</span>
                        </button>
                        {passengers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePassenger(p.id)}
                            className="text-xs font-bold text-slate-600 hover:text-red-600 transition-colors cursor-pointer"
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
                          Họ và tên (không dấu)
                        </label>
                        <input
                          type="text"
                          value={p.name}
                          onChange={(e) =>
                            updatePassengerField(p.id, 'name', e.target.value.toUpperCase())
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 uppercase font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
                          Giới tính
                        </label>
                        <select
                          value={p.gender}
                          onChange={(e) =>
                            updatePassengerField(p.id, 'gender', e.target.value as 'Nam' | 'Nữ')
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        >
                          <option value="Nam">Nam</option>
                          <option value="Nữ">Nữ</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {!isIntl ? (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
                            Số CCCD
                          </label>
                          <input
                            type="text"
                            value={p.idNumber}
                            onChange={(e) => updatePassengerField(p.id, 'idNumber', e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-tabular"
                          />
                        </div>
                      ) : (
                        <>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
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
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num uppercase"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
                              Ngày hết hạn hộ chiếu
                            </label>
                            <input
                              type="text"
                              value={p.passportExpiry}
                              onChange={(e) =>
                                updatePassengerField(p.id, 'passportExpiry', e.target.value)
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-tabular"
                            />
                          </div>
                        </>
                      )}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
                          Ngày tháng năm sinh
                        </label>
                        <input
                          type="text"
                          value={p.dob}
                          onChange={(e) => updatePassengerField(p.id, 'dob', e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-tabular"
                        />
                      </div>
                      <div className={isIntl ? 'sm:col-span-3' : ''}>
                        <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
                          Số điện thoại
                        </label>
                        <input
                          type="text"
                          value={p.phone}
                          onChange={(e) => updatePassengerField(p.id, 'phone', e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-tabular"
                        />
                      </div>
                    </div>

                    {isEticket && (
                      <div>
                        <label className="block text-[11px] font-bold text-slate-900 mb-0.5">
                          Số vé điện tử (13 số IATA)
                        </label>
                        <input
                          type="text"
                          value={p.ticketNumber}
                          onChange={(e) =>
                            updatePassengerField(p.id, 'ticketNumber', e.target.value)
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num font-bold"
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
                    <BookUser className="w-3.5 h-3.5" />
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
          <div className="surface-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-bold text-slate-900">Thông tin chi tiết chặng bay</h2>
                <span className="hidden sm:inline text-xs text-slate-500">·</span>
                <span className="hidden sm:inline text-xs font-semibold text-slate-600 truncate">
                  {airline.name}
                </span>
              </div>

              {/* Thanh Hoàn tác / Làm lại lịch sử chỉnh sửa (tối đa 5 bước) */}
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-tabular text-slate-500 mr-0.5">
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
                <div className="text-[11px] font-bold text-slate-900">
                  Chọn nhanh hạng vé & tiêu chuẩn hành lý của hãng:
                </div>
                <span className="text-[11px] font-mono-num text-slate-600">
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
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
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
                <label className="block text-xs font-bold text-slate-900 mb-1">Thành phố đi</label>
                <input
                  type="text"
                  value={flight.originCity}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, originCity: e.target.value }), 'originCity')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">Thành phố đến</label>
                <input
                  type="text"
                  value={flight.destCity}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, destCity: e.target.value }), 'destCity')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num font-bold uppercase bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Giờ khởi hành
                </label>
                <input
                  type="text"
                  value={flight.depTime}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, depTime: e.target.value }), 'depTime')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-tabular font-semibold bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num font-bold uppercase bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">Giờ hạ cánh</label>
                <input
                  type="text"
                  value={flight.arrTime}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, arrTime: e.target.value }), 'arrTime')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-tabular font-semibold bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Ngày khởi hành
                </label>
                <input
                  type="text"
                  value={flight.date}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, date: e.target.value }), 'date')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Thời gian bay
                </label>
                <input
                  type="text"
                  value={flight.duration}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, duration: e.target.value }), 'duration')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num font-bold uppercase bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">Sân bay đi</label>
                <input
                  type="text"
                  value={flight.originAirport}
                  onChange={(e) =>
                    setFlight(
                      (prev) => ({ ...prev, originAirport: e.target.value }),
                      'originAirport',
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Sân bay đến & Nhà ga
                </label>
                <input
                  type="text"
                  value={flight.destAirport}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, destAirport: e.target.value }), 'destAirport')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">Tàu bay</label>
                <input
                  type="text"
                  list="aircraft-suggestions"
                  value={flight.aircraft}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, aircraft: e.target.value }), 'aircraft')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
                <datalist id="aircraft-suggestions">
                  {airline.fleet.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">Hạng ghế</label>
                <input
                  type="text"
                  value={flight.cabin}
                  onChange={(e) =>
                    setFlight((prev) => ({ ...prev, cabin: e.target.value }), 'cabin')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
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
                    className="px-2 py-1 rounded-md border brand-border brand-bg-soft brand-text hover:opacity-90 text-[11px] font-bold flex items-center gap-1 transition-opacity whitespace-nowrap cursor-pointer"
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
                    className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Tóm tắt chuyến bay
                  </button>
                  {flight.qrCustomData.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        setFlight((prev) => ({ ...prev, qrCustomData: '' }), 'qrCustomData')
                      }
                      className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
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
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num text-slate-900"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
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

          {/* BẢNG GIÁ & MÃ GIẢM GIÁ */}
          <div className="surface-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Chiết tính giá vé & áp mã giảm giá
              </h2>
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 cursor-pointer">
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
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Giá vé gốc hãng (VNĐ)
                </label>
                <input
                  type="text"
                  value={pricing.basePrice}
                  onChange={(e) => handleCurrencyFieldChange('basePrice', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-tabular font-bold bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Phí dịch vụ xuất vé (VNĐ)
                </label>
                <input
                  type="text"
                  value={pricing.serviceFee}
                  onChange={(e) => handleCurrencyFieldChange('serviceFee', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-tabular bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Mã giảm giá (Promo Code)
                </label>
                <input
                  type="text"
                  value={pricing.promoCode}
                  onChange={(e) =>
                    setPricing((prev) => ({ ...prev, promoCode: e.target.value.toUpperCase() }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num font-bold uppercase bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Loại ưu đãi giảm giá
                </label>
                <select
                  value={pricing.discountType}
                  onChange={(e) => handleDiscountTypeChange(e.target.value as DiscountType)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                >
                  <option value="amount">Giảm trực tiếp (VNĐ)</option>
                  <option value="percent">Giảm theo phần trăm (%)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 mb-1">
                  Mức giảm áp dụng
                </label>
                <input
                  type="text"
                  value={pricing.discountVal}
                  onChange={(e) => handleDiscountValChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-tabular font-bold bg-white"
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
                  <div className="text-slate-700 space-y-0.5">
                    <div>
                      Tạm tính:{' '}
                      <span className="font-tabular font-bold text-slate-900">
                        {formatCurrency(subVal)} đ
                      </span>
                      {addOnVal > 0 && (
                        <span className="text-slate-600">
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
          </div>
          )}
        </section>

        {/* CỘT PHẢI: XEM TRƯỚC PHIẾU & XUẤT ẢNH (5 CỘT) */}
        <section
          className={`lg:col-span-5 space-y-3 lg:sticky lg:top-[108px] ${
            mobileView === 'form' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* THANH CÔNG CỤ XUẤT ẢNH & PDF */}
          <div className="surface-white rounded-xl border border-slate-200 p-3 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 whitespace-nowrap">
              Xuất phiếu gửi khách:
            </span>
            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleShareImage}
                className="flex-1 sm:flex-initial px-3 py-2 rounded-lg surface-brand text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 disabled:opacity-60 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Gửi Zalo / Chia sẻ</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleCopyImage}
                className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-bold flex items-center gap-1 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy ảnh</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadPng}
                className="px-2.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải PNG</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadPdf}
                className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold flex items-center gap-1 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Tải PDF</span>
              </button>
              <button
                type="button"
                onClick={handleCopyEmailContent}
                className="px-2.5 py-2 rounded-lg border brand-border brand-bg-soft brand-text hover:opacity-90 text-xs font-bold flex items-center gap-1.5 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                {emailCopied ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Mail className="w-3.5 h-3.5" />
                )}
                <span>{emailCopied ? 'Đã sao chép email' : 'Sao chép nội dung email'}</span>
              </button>
            </div>
          </div>

          {/* KHUNG CO GIÃN ĐA THIẾT BỊ */}
          <div
            ref={previewWrapperRef}
            className="w-full flex justify-center overflow-hidden bg-slate-200/70 rounded-xl p-2 sm:p-3 border border-slate-300"
          >
            <div
              className="flex justify-center"
              style={{ height: scaledHeight ? `${scaledHeight}px` : 'auto' }}
            >
              <div
                ref={scaleWrapperRef}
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
                  agency={agency}
                  passengerPrivacy={passengerPrivacy}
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
        <div className="fixed bottom-4 right-4 z-50 surface-brand px-4 py-2.5 rounded-lg shadow-lg text-xs font-bold text-white">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
