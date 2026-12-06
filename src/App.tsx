import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BANK_SUGGESTIONS, buildVietQrPayload } from './utils/vietqr';
import {
  BookmarkPlus,
  BookUser,
  Building2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Link2,
  Loader2,
  Plus,
  QrCode,
  Redo2,
  RotateCcw,
  Share2,
  Shield,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
  Users,
  Wallet,
  Plane,
  Zap,
  Settings2,
} from 'lucide-react';
import { AddOnServicesPanel } from './components/AddOnServicesPanel';
import { AddressBookModal } from './components/AddressBookModal';
import { AgencyModal } from './components/AgencyModal';
import { AirlineLogoMini, AirlineTailFin } from './components/AirlineLogos';
import { BaggageAllowanceStrip } from './components/BaggageAllowanceStrip';
import { PastedImageAsset, SmartQuickFillPanel, ZALO_CHAT_SAMPLE } from './components/SmartQuickFillPanel';
import { TicketPreviewCard } from './components/TicketPreviewCard';
import { TicketPreviewControls } from './components/TicketPreviewControls';
import { AccChevron, accHeadClick } from './components/Accordion';
import { FORM_GROUPS_BY_MODE, FormGroup, FormGroupId, defaultFormGroup } from './components/FormGroup';
import { useFlightHistory } from './hooks/useFlightHistory';
import { buildCustomerEmailContent } from './utils/emailFormatter';
import {
  computeFlightDuration,
  KNOWN_AIRPORT_CODES,
  resolveAirportMeta,
  runSmartQuickFillParse,
} from './utils/smartParser';
import {
  TICKET_EXPORT_CANVAS_SCALE,
  TICKET_EXPORT_WIDTH_PX,
  TICKET_PREVIEW_WIDTH_DEFAULT_PX,
} from './constants/ticketLayout';
import {
  computePreviewDisplayScale,
  computePreviewStageSize,
  TicketPreviewFitMode,
} from './utils/ticketPreviewLayout';
import {
  addReturnSegment,
  effectiveSegments,
  removeSegmentAt,
  segmentLabel,
  updateSegmentAt,
} from './utils/segments';
import { computeFinalPrice, computePriceBreakdown, resolvePayment } from './utils/payment';
import {
  boardingTimeFor,
  carrierChangePatch,
  carrierFromFlightNo,
  isInternationalLeg,
  itineraryAirlines,
  segmentAirline,
} from './utils/itinerary';
import {
  assignTypesFromCounts,
  countPassengers,
  fitPassengersToCounts,
  isPlaceholderPassenger,
  passengerTypeOf,
  type PassengerCounts,
} from './utils/passengers';
import {
  clearVnpayReturnParams,
  describeVnpayResult,
  extractVnpayReturnParams,
  isVnpaySuccess,
  loadVnpayResults,
  saveVnpayResult,
  verifyVnpayReturnWithServer,
  type VnpayReturnResult,
} from './utils/vnpayReturn';
import { applyVnpayResult, saveVnpayDraft, takeVnpayDraft } from './utils/vnpayDraft';
import {
  EMPTY_AGENCY_CONFIG,
  isAgencyConfigured,
  loadAgencyState,
  persistAgencyState,
} from './utils/agencyProfiles';
import {
  AIRLINE_ORDER,
  AIRLINES,
  AIRPORT_DICTIONARY,
  DOMESTIC_AIRPORT_CODES,
  buildAirlineVerifyUrl,
  DEFAULT_ADD_ON_SERVICES,
  INITIAL_FLIGHT_INFO,
  INITIAL_PASSENGERS,
  INITIAL_PRICING,
  SAMPLE_GDS_TEXT,
  STATUS_OPTIONS,
} from './data/airlines';
import {
  AgencyConfig,
  AgencyProfile,
  AirlineCode,
  BulkPassengerType,
  AppMode,
  DiscountType,
  FlightInfo,
  FlightSegment,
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
  BulkSaveEntry,
  loadSavedContacts,
  persistSavedContacts,
  saveContactsBulk,
  upsertContactFromPassenger,
} from './utils/addressBook';
import {
  formatCurrency,
  generateRandomPNR,
  generateTicketNumbers,
  normalizeTicketNumber,
  parseCurrency,
  parsePercentValue,
  sanitizePercentInput,
} from './utils/formatters';

// Age class is computed from the date of birth on the flight date; picked by hand only without one.
const PASSENGER_TYPE_SHORT: Record<BulkPassengerType, string> = {
  adult: 'Người lớn (ADT)',
  child: 'Trẻ em (CHD)',
  infant: 'Em bé (INF)',
};

type TabGroupId = 'quote' | 'booking' | 'ticket' | 'invoice';

interface ModeTabGroup {
  id: TabGroupId;
  label: string;
  defaultMode: AppMode;
  modes: { id: AppMode; label: string }[];
}

const MODE_TABS: ModeTabGroup[] = [
  {
    id: 'quote',
    label: '1. Báo giá',
    defaultMode: 'quote',
    modes: [{ id: 'quote', label: 'Phiếu báo giá chặng bay' }],
  },
  {
    id: 'booking',
    label: '2. Đặt chỗ & Xác nhận',
    defaultMode: 'confirm',
    modes: [
      { id: 'confirm', label: 'Xác nhận đặt vé' },
      { id: 'pnr', label: 'Mã đặt chỗ (PNR)' },
    ],
  },
  {
    id: 'ticket',
    label: '3. Vé điện tử & Thẻ lên bay',
    defaultMode: 'eticket',
    modes: [
      { id: 'eticket', label: 'Vé điện tử (E-Ticket)' },
      { id: 'boarding', label: 'Thẻ lên máy bay' },
    ],
  },
  {
    id: 'invoice',
    label: '4. Hóa đơn thanh toán',
    defaultMode: 'invoice',
    modes: [{ id: 'invoice', label: 'Hóa đơn thanh toán' }],
  },
];

const MODE_TO_TAB_GROUP: Record<AppMode, TabGroupId> = {
  quote: 'quote',
  confirm: 'booking',
  pnr: 'booking',
  eticket: 'ticket',
  boarding: 'ticket',
  invoice: 'invoice',
};

function loadInitialSavedBookings(): SavedBooking[] {
  try {
    const raw = localStorage.getItem('agentdesk_bookings');
    return raw ? (JSON.parse(raw) as SavedBooking[]) : [];
  } catch {
    return [];
  }
}

function applyPnrWithVerifySync(prev: FlightInfo, code: AirlineCode, nextPnr: string): FlightInfo {
  const verifyPrefix = AIRLINES[code].verifyUrl;
  const shouldSyncQr = Boolean(prev.qrCustomData) && prev.qrCustomData.startsWith(verifyPrefix);
  return {
    ...prev,
    pnr: nextPnr,
    ...(shouldSyncQr ? { qrCustomData: buildAirlineVerifyUrl(code, nextPnr) } : {}),
  };
}

function airportFieldsForCode(rawCode: string, leg: 'origin' | 'dest'): Partial<FlightSegment> {
  const code = rawCode.toUpperCase();
  if (!KNOWN_AIRPORT_CODES.has(code)) {
    return leg === 'origin' ? { originCode: code } : { destCode: code };
  }
  const [city, airport] = resolveAirportMeta(code);
  return leg === 'origin'
    ? { originCode: code, originCity: city, originAirport: airport }
    : { destCode: code, destCity: city, destAirport: airport };
}

function flightTimePatch(
  segment: FlightSegment,
  field: 'depTime' | 'arrTime',
  value: string,
): Partial<FlightSegment> {
  const depTime = field === 'depTime' ? value : segment.depTime;
  const arrTime = field === 'arrTime' ? value : segment.arrTime;
  const duration = computeFlightDuration(depTime.trim(), arrTime.trim());
  return duration ? { [field]: value, duration } : { [field]: value };
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('quote');
  const lastModeByGroupRef = useRef<Record<TabGroupId, AppMode>>({
    quote: 'quote',
    booking: 'confirm',
    ticket: 'eticket',
    invoice: 'invoice',
  });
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
  const [activeSegmentIdx, setActiveSegmentIdx] = useState<number>(0);
  const segments = effectiveSegments(flight);
  // Derive every read/write from the same clamped index so a leg that disappeared
  // (remove, smart fill) can never route an edit to an out-of-range segment.
  const activeSegmentIndex = Math.min(activeSegmentIdx, segments.length - 1);
  const activeSegment = segments[activeSegmentIndex];
  const flightCardSubtitle = ['Thông tin chi tiết chặng bay', activeSegment.flightNo.trim().toUpperCase(), AIRLINES[segmentAirline(activeSegment, airlineCode)].name]
    .filter(Boolean)
    .join(' · ');

  // Keep the leg selector state in sync with the clamped index.
  useEffect(() => {
    if (activeSegmentIdx !== activeSegmentIndex) {
      setActiveSegmentIdx(activeSegmentIndex);
    }
  }, [activeSegmentIdx, activeSegmentIndex]);

  // A fare preset only counts as selected while the cabin still matches it, so
  // switching airline or loading a booking never highlights another fare's chip.
  const farePreset = selectedFareIdx >= 0 ? airline.fareClasses[selectedFareIdx] : undefined;
  const isFarePresetActive = Boolean(
    farePreset && farePreset.cabin === activeSegment.cabin &&
    farePreset.checked === activeSegment.baggageChecked && farePreset.carry === activeSegment.baggageCarry,
  );
  const activeFarePresetIdx = isFarePresetActive ? selectedFareIdx : -1;
  const fareLabel =
    (isFarePresetActive && farePreset ? farePreset.label : activeSegment.cabin.trim()) ||
    airline.fareClasses[0]?.label ||
    'vé';

  const updateActiveSegment = useCallback(
    (patch: Partial<FlightSegment>, coalesceKey?: string) => {
      setFlight((prev) => updateSegmentAt(prev, activeSegmentIndex, patch), coalesceKey);
    },
    [activeSegmentIndex, setFlight],
  );

  const handleAddSegment = useCallback(() => {
    setFlight((prev) => addReturnSegment(prev, airlineCode), 'segments');
    // The new leg is appended at the current end of the itinerary.
    setActiveSegmentIdx(segments.length);
  }, [segments.length, setFlight]);

  const handleRemoveActiveSegment = useCallback(() => {
    if (segments.length <= 1) return;
    const removeIdx = Math.min(activeSegmentIdx, segments.length - 1);
    setFlight((prev) => removeSegmentAt(prev, removeIdx), 'segments');
    setActiveSegmentIdx(Math.min(removeIdx, segments.length - 2));
  }, [activeSegmentIdx, segments.length, setFlight]);

  const handleSelectAirline = useCallback(
    (code: AirlineCode, applyDefaults: boolean) => {
      const prevVerifyPrefix = AIRLINES[airlineCode].verifyUrl;
      const cfg = AIRLINES[code];
      const defaultFareIdx = code === 'VNA' ? 1 : 0;
      setAirlineCode(code);
      if (applyDefaults) {
        // Fare presets belong to the airline: keep the chip state in the event
        // handler, not inside a state updater that React may run more than once.
        setSelectedFareIdx(defaultFareIdx);
      }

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

        const preset = cfg.fareClasses[defaultFareIdx];

        const numMatch = prev.flightNo.trim().toUpperCase().match(/^(?:VN|VJ|QH|9G|VU|BL)(\d+)$/);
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

  const makeEmptyPassenger = useCallback(
    (type: BulkPassengerType, index: number, prefix = airline.ticketPrefix): Passenger => ({
      id: `pax-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      name: `HANH KHACH ${index + 1}`,
      gender: 'Nam',
      idNumber: '',
      passportNumber: '',
      passportExpiry: '',
      dob: '',
      phone: '',
      ticketNumber: generateTicketNumbers(prefix, 1)[0],
      type,
    }),
    [airline.ticketPrefix],
  );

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
  const [savedBookings, setSavedBookings] = useState<SavedBooking[]>(loadInitialSavedBookings);
  const [savedContacts, setSavedContacts] = useState<SavedContact[]>(loadSavedContacts);
  const [addressBookOpen, setAddressBookOpen] = useState<boolean>(false);
  const [addressBookTargetIdx, setAddressBookTargetIdx] = useState<number | null>(null);
  const initialAgencyState = useRef(loadAgencyState());
  const [agencyProfiles, setAgencyProfiles] = useState<AgencyProfile[]>(
    initialAgencyState.current.profiles,
  );
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(
    initialAgencyState.current.activeId,
  );
  const [agency, setAgency] = useState<AgencyConfig>(() => {
    const { profiles, activeId } = initialAgencyState.current;
    return profiles.find((p) => p.id === activeId)?.config ?? EMPTY_AGENCY_CONFIG;
  });
  const [agencyModalOpen, setAgencyModalOpen] = useState<boolean>(false);
  const [mobileView, setMobileView] = useState<'form' | 'preview'>('form');
  const [seatNumber, setSeatNumber] = useState<string>('');
  const [boardingGate, setBoardingGate] = useState<string>('');
  const [boardingTime, setBoardingTime] = useState<string>('');
  const [boardingGroup, setBoardingGroup] = useState<string>('');
  const [checkInCounter, setCheckInCounter] = useState<string>('');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [vnpayResults, setVnpayResults] = useState<VnpayReturnResult[]>(loadVnpayResults);

  // VNPay sends the payer back with signed vnp_* params and a full page load that resets the form.
  // Verify the params server-side once, reopen the ticket saved for that vnp_TxnRef, apply the
  // verified result to it, then strip the params so a refresh cannot replay the result.
  useEffect(() => {
    const params = extractVnpayReturnParams(window.location.search);
    if (!params) return;
    let cancelled = false;
    void (async () => {
      const result = await verifyVnpayReturnWithServer(params);
      if (cancelled) return;
      setVnpayResults(saveVnpayResult(result));
      const draft = result.txnRef ? takeVnpayDraft(result.txnRef) : null;
      if (draft) {
        const nextPayment = applyVnpayResult(draft.payment, computeFinalPrice(draft.pricing), result);
        setRouteType(draft.routeType);
        setAirlineCode(draft.airlineCode);
        setSelectedFareIdx(draft.selectedFareIdx);
        setFlight(draft.flight);
        setPassengers(draft.passengers);
        setPassengerPrivacy(draft.passengerPrivacy);
        setPricing(draft.pricing);
        setPayment(nextPayment);
        setTicketVisibility(draft.ticketVisibility);
        setSeatNumber(draft.boardingPass.seatNumber);
        setBoardingGate(draft.boardingPass.boardingGate);
        setBoardingTime(draft.boardingPass.boardingTime);
        setBoardingGroup(draft.boardingPass.boardingGroup);
        setCheckInCounter(draft.boardingPass.checkInCounter);
        setMode(draft.mode);
        lastModeByGroupRef.current[MODE_TO_TAB_GROUP[draft.mode]] = draft.mode;
      }
      setToastMessage(
        draft || !result.valid
          ? describeVnpayResult(result)
          : `${describeVnpayResult(result)} Không tìm thấy phiếu của giao dịch này trên máy, mở lại phiếu và đối chiếu mã giao dịch.`,
      );
      clearVnpayReturnParams();
    })();
    return () => {
      cancelled = true;
    };
    // Runs once on load; setters are stable.
  }, []);

  // While a VNPay link is open (not yet paid), keep a snapshot of the ticket under its vnp_TxnRef so
  // the return redirect can reopen it. Edits made after creating the link are kept too.
  useEffect(() => {
    const txnRef = payment.gatewayTxnRef;
    if (!txnRef || !payment.gatewayUrl || payment.gatewayResponseCode === '00') return;
    saveVnpayDraft(txnRef, {
      mode,
      routeType,
      airlineCode,
      selectedFareIdx,
      flight,
      passengers,
      passengerPrivacy,
      pricing,
      payment,
      ticketVisibility,
      boardingPass: { seatNumber, boardingGate, boardingTime, boardingGroup, checkInCounter },
    });
  }, [
    mode,
    routeType,
    airlineCode,
    selectedFareIdx,
    flight,
    passengers,
    passengerPrivacy,
    pricing,
    payment,
    ticketVisibility,
    seatNumber,
    boardingGate,
    boardingTime,
    boardingGroup,
    checkInCounter,
  ]);

  const toastTimerRef = useRef<number | null>(null);
  const previewWrapperRef = useRef<HTMLDivElement | null>(null);
  const scaleWrapperRef = useRef<HTMLDivElement | null>(null);
  const captureRef = useRef<HTMLDivElement | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [previewLayoutWidth, setPreviewLayoutWidth] = useState<number>(TICKET_PREVIEW_WIDTH_DEFAULT_PX);
  const [previewZoomPercent, setPreviewZoomPercent] = useState<number>(100);
  const [previewFitMode, setPreviewFitMode] = useState<TicketPreviewFitMode>('auto');
  const [previewScale, setPreviewScale] = useState<number>(1);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);
  const previewLayoutWidthRef = useRef(previewLayoutWidth);
  previewLayoutWidthRef.current = previewLayoutWidth;

  // Four form groups (accordion, one open at a time). Which groups exist depends on the document
  // type; the group that opens by default follows the tab so the agent lands on what that tab needs.
  const visibleGroups = FORM_GROUPS_BY_MODE[mode];
  const [openGroup, setOpenGroup] = useState<FormGroupId | null>('quick');
  const toggleGroup = (id: FormGroupId) => setOpenGroup((prev) => (prev === id ? null : id));
  const hasQuickFillDataRef = useRef(false);
  useEffect(() => {
    setOpenGroup(defaultFormGroup(mode, hasQuickFillDataRef.current));
  }, [mode]);

  // Display settings popover beside the export buttons: closes on Escape or a click outside it.
  const [displayPanelOpen, setDisplayPanelOpen] = useState(false);
  const displayPanelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!displayPanelOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!displayPanelRef.current?.contains(e.target as Node)) setDisplayPanelOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDisplayPanelOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [displayPanelOpen]);

  // Sub-cards inside a group: open by default, each can still be folded from its title bar.
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({
    savedBookings: true,
    airline: false,
    pnr: false,
    booking: false,
    boarding: false,
    passengers: false,
    flight: false,
    pricing: false,
    payment: false,
  });
  const toggleCard = (key: string) => setCollapsedCards((prev) => ({ ...prev, [key]: !prev[key] }));
  // Controls inside the title bar (undo/redo, route switch, checkboxes) must not fold the card.
  const handleAccHeadClick = (e: React.MouseEvent<HTMLElement>, key: string) =>
    accHeadClick(e, () => toggleCard(key));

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
    const { status, remaining } = resolvePayment(payment, mode, total);
    if (remaining < 5000) {
      const enteredPaid = parseCurrency(payment.paidAmount || '');
      showToast(
        status === 'paid'
          ? 'Phiếu đang ở trạng thái "Đã thanh toán", không cần tạo link VNPay'
          : status === 'partial' && enteredPaid >= total
            ? `Số tiền đã thanh toán (${formatCurrency(enteredPaid)} đ) không nhỏ hơn tổng hóa đơn (${formatCurrency(total)} đ). Kiểm tra lại số tiền.`
            : 'Số tiền còn phải thanh toán dưới 5.000 đ, VNPay không nhận giao dịch này',
      );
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

  const updatePreviewMeasure = useCallback(() => {
    const wrapper = previewWrapperRef.current;
    const card = captureRef.current;
    if (!wrapper || !card) return;

    const style = window.getComputedStyle(wrapper);
    const availableWidth =
      wrapper.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (availableWidth <= 0) return;

    const nextScale = computePreviewDisplayScale({
      fitMode: previewFitMode,
      layoutWidthPx: previewLayoutWidth,
      manualZoomScale: previewZoomPercent / 100,
      availableWidthPx: availableWidth,
    });

    setPreviewScale(nextScale);
    setScaledHeight(computePreviewStageSize(previewLayoutWidth, card.offsetHeight, nextScale).heightPx);
  }, [previewFitMode, previewLayoutWidth, previewZoomPercent]);

  useLayoutEffect(() => {
    updatePreviewMeasure();
    const raf = requestAnimationFrame(updatePreviewMeasure);
    return () => cancelAnimationFrame(raf);
  }, [
    updatePreviewMeasure,
    mode,
    routeType,
    passengers,
    passengerPrivacy,
    flight,
    pricing,
    payment,
    ticketVisibility,
    airlineCode,
    mobileView,
  ]);

  useEffect(() => {
    const wrapper = previewWrapperRef.current;
    if (!wrapper || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updatePreviewMeasure);
      return () => window.removeEventListener('resize', updatePreviewMeasure);
    }
    const observer = new ResizeObserver(() => updatePreviewMeasure());
    observer.observe(wrapper);
    window.addEventListener('resize', updatePreviewMeasure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePreviewMeasure);
    };
  }, [updatePreviewMeasure]);

  const handleApplyFarePreset = useCallback(
    (idx: number) => {
      const preset = airline.fareClasses[idx];
      if (!preset) return;
      setSelectedFareIdx(idx);
      updateActiveSegment({ cabin: preset.cabin, baggageChecked: preset.checked, baggageCarry: preset.carry });
      showToast(`Đã áp hạng vé ${preset.label} (${airline.name})`);
    },
    [airline, updateActiveSegment, showToast],
  );

  const handleSwitchMode = useCallback(
    (nextMode: AppMode, overrideAirlineCode?: AirlineCode) => {
      if (mode === 'quote' && nextMode !== 'quote') {
        const typed = assignTypesFromCounts(passengers, pricing, flight.date);
        setPassengers(fitPassengersToCounts(typed, pricing, flight.date, (type, i) => makeEmptyPassenger(type, i)).passengers);
      }
      setMode(nextMode);
      lastModeByGroupRef.current[MODE_TO_TAB_GROUP[nextMode]] = nextMode;
      if (nextMode === 'quote' || nextMode === 'confirm' || nextMode === 'invoice') {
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

      if (nextMode === 'boarding') {
        setCollapsedCards((prev) => ({ ...prev, boarding: false }));
      } else if (nextMode === 'invoice') {
        setCollapsedCards((prev) => ({ ...prev, payment: false }));
      }
    },
    [airlineCode, flight.date, makeEmptyPassenger, mode, passengers, pricing, setFlight],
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
            ? { mimeType: imageToParse.mimeType, data: imageToParse.data, qrText: imageToParse.qrText }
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
        } else if (effectiveFlightUpdates.cabin || effectiveFlightUpdates.baggageChecked) {
          // Text named a cabin/baggage that does not match a preset: keep the preset buttons inactive.
          setSelectedFareIdx(-1);
        } else if (airlineChanged) {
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

        const incomingPnrRaw = effectiveFlightUpdates.pnr?.trim().toUpperCase();
        const prevPnrRaw = flight.pnr.trim().toUpperCase();
        if (
          (airlineChanged || (incomingPnrRaw !== undefined && incomingPnrRaw !== prevPnrRaw)) &&
          flight.qrCustomData &&
          flight.qrCustomData.startsWith(AIRLINES[airlineCode].verifyUrl)
        ) {
          const nextPnr = effectiveFlightUpdates.pnr ?? flight.pnr;
          effectiveFlightUpdates.qrCustomData = buildAirlineVerifyUrl(nextAirlineCode, nextPnr);
        }

        if (result.routeType) {
          setRouteType(result.routeType);
        }

        // Round trip / multi-city: the parser returns the whole itinerary in
        // `segments`. The flat fields are the ticket's view of leg 0, so mirror
        // that leg here as well and never leave a stale leg list behind.
        const parsedSegments = Array.isArray(effectiveFlightUpdates.segments)
          ? effectiveFlightUpdates.segments
          : undefined;
        if (parsedSegments && parsedSegments.length > 0) {
          const firstLeg = parsedSegments[0];
          effectiveFlightUpdates.originCity = firstLeg.originCity;
          effectiveFlightUpdates.destCity = firstLeg.destCity;
          effectiveFlightUpdates.originCode = firstLeg.originCode;
          effectiveFlightUpdates.destCode = firstLeg.destCode;
          effectiveFlightUpdates.depTime = firstLeg.depTime;
          effectiveFlightUpdates.arrTime = firstLeg.arrTime;
          effectiveFlightUpdates.duration = firstLeg.duration;
          effectiveFlightUpdates.originAirport = firstLeg.originAirport;
          effectiveFlightUpdates.destAirport = firstLeg.destAirport;
          if (firstLeg.flightNo) effectiveFlightUpdates.flightNo = firstLeg.flightNo;
          if (firstLeg.aircraft) effectiveFlightUpdates.aircraft = firstLeg.aircraft;
          if (firstLeg.date) effectiveFlightUpdates.date = firstLeg.date;
        } else if (
          effectiveFlightUpdates.segments === undefined &&
          (effectiveFlightUpdates.originCode ||
            effectiveFlightUpdates.destCode ||
            effectiveFlightUpdates.flightNo ||
            effectiveFlightUpdates.depTime ||
            effectiveFlightUpdates.date)
        ) {
          // A one-way result must clear the previous round trip's extra legs.
          effectiveFlightUpdates.segments = [];
        }

        // Prevent stale flight & deadline fields from leaking onto a new booking
        const incomingPnr = effectiveFlightUpdates.pnr?.trim().toUpperCase();
        const previousPnr = flight.pnr.trim().toUpperCase();
        const pnrChanged = Boolean(incomingPnr && incomingPnr !== previousPnr);
        const routeChanged = Boolean(
          (effectiveFlightUpdates.originCode &&
            effectiveFlightUpdates.originCode.toUpperCase() !== flight.originCode.toUpperCase()) ||
            (effectiveFlightUpdates.destCode &&
              effectiveFlightUpdates.destCode.toUpperCase() !== flight.destCode.toUpperCase()),
        );
        const flightNoChanged = Boolean(
          effectiveFlightUpdates.flightNo &&
            effectiveFlightUpdates.flightNo.toUpperCase() !== flight.flightNo.toUpperCase(),
        );
        const isNewBooking = pnrChanged || routeChanged || flightNoChanged;
        if (isNewBooking) {
          if (effectiveFlightUpdates.timeLimit === undefined) {
            effectiveFlightUpdates.timeLimit = '';
          }
          if (
            effectiveFlightUpdates.depTime !== undefined &&
            effectiveFlightUpdates.arrTime === undefined
          ) {
            effectiveFlightUpdates.arrTime = '';
            if (effectiveFlightUpdates.duration === undefined) {
              effectiveFlightUpdates.duration = '';
            }
          }
          if (
            !incomingPnr &&
            previousPnr === INITIAL_FLIGHT_INFO.pnr &&
            effectiveFlightUpdates.pnr === undefined
          ) {
            effectiveFlightUpdates.pnr = '';
          }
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
        // Always come back to the outbound leg after a parse, whichever leg was open.
        setActiveSegmentIdx(0);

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
          const parsedName = parsedPax.name?.trim().toUpperCase() || '';
          const firstName = nextPassengers[0]?.name.trim().toUpperCase() || '';
          const isSameFirst =
            Boolean(nextPassengers[0]) && (!parsedName || parsedName === firstName);
          const updatedFirst: Passenger = {
            id: nextPassengers[0]?.id || `pax-${Date.now()}-0`,
            name: parsedName || nextPassengers[0]?.name || 'HANH KHACH 1',
            gender: parsedPax.gender || (isSameFirst ? nextPassengers[0]?.gender : undefined) || 'Nam',
            idNumber: parsedPax.idNumber ?? (isSameFirst ? nextPassengers[0]?.idNumber : '') ?? '',
            passportNumber:
              parsedPax.passportNumber ?? (isSameFirst ? nextPassengers[0]?.passportNumber : '') ?? '',
            passportExpiry:
              parsedPax.passportExpiry ?? (isSameFirst ? nextPassengers[0]?.passportExpiry : '') ?? '',
            dob: parsedPax.dob ?? (isSameFirst ? nextPassengers[0]?.dob : '') ?? '',
            phone: parsedPax.phone ?? (isSameFirst ? nextPassengers[0]?.phone : '') ?? '',
            ticketNumber:
              parsedPax.ticketNumber ||
              normalizeTicketNumber(
                isSameFirst ? nextPassengers[0]?.ticketNumber || '' : '',
                cfg.ticketPrefix,
                0,
              ),
          };
          const wasInitialSampleList =
            nextPassengers.length === INITIAL_PASSENGERS.length &&
            nextPassengers.every(
              (p, i) => p.name.trim().toUpperCase() === INITIAL_PASSENGERS[i].name.trim().toUpperCase(),
            );
          nextPassengers =
            !isSameFirst && wasInitialSampleList
              ? [updatedFirst]
              : [updatedFirst, ...nextPassengers.slice(1)];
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
            // Sample / empty rows never carry over to a new booking as if they were its customers.
            const keepExistingExtraSlot =
              Boolean(existing) && !isDifferentFirstCustomer && !(isNewBooking && isPlaceholderPassenger(existing));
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
        // Apply pricing updates (reset old booking's fee/promo/discount when a new basePrice arrives)
        const hasPricingUpdate = Object.keys(result.pricingUpdates).length > 0;
        const hasNewBasePrice = result.pricingUpdates.basePrice !== undefined;
        const hasExtractedPaxCounts =
          result.pricingUpdates.adultCount !== undefined ||
          result.pricingUpdates.childCount !== undefined ||
          result.pricingUpdates.infantCount !== undefined;
        const resolvedAdultCount = hasExtractedPaxCounts
          ? (result.pricingUpdates.adultCount ?? 0)
          : isNewBooking
            ? Math.max(1, result.requestedPassengerCount || 1)
            : pricing.adultCount;
        const resolvedChildCount = hasExtractedPaxCounts
          ? (result.pricingUpdates.childCount ?? 0)
          : isNewBooking
            ? 0
            : pricing.childCount;
        const resolvedInfantCount = hasExtractedPaxCounts
          ? (result.pricingUpdates.infantCount ?? 0)
          : isNewBooking
            ? 0
            : pricing.infantCount;

        // The passenger list and the priced head count describe the same people: undated names take the
        // age class the counts still need, and the list grows or shrinks (empty seats only) to match.
        const parsedCounts: PassengerCounts = {
          adultCount: resolvedAdultCount,
          childCount: resolvedChildCount,
          infantCount: resolvedInfantCount,
        };
        if (isNewBooking) {
          nextPassengers = nextPassengers.map((p, i) =>
            isPlaceholderPassenger(p) ? { ...makeEmptyPassenger(p.type ?? 'adult', i, cfg.ticketPrefix), id: p.id } : p,
          );
        }
        if (hasExtractedPaxCounts || isNewBooking) {
          nextPassengers = fitPassengersToCounts(
            assignTypesFromCounts(nextPassengers, parsedCounts, mergedFlight.date),
            parsedCounts,
            mergedFlight.date,
            (type, i) => makeEmptyPassenger(type, i, cfg.ticketPrefix),
          ).passengers;
        }
        setPassengers(nextPassengers);

        const parsedFirstPaxName = result.passengers[0]?.name?.trim();
        const currentRecipient = pricing.quoteRecipient?.trim() || '';
        const prevFirstPaxName = passengers[0]?.name?.trim().toUpperCase() || '';
        const shouldSyncQuoteRecipient =
          mode === 'quote' &&
          Boolean(parsedFirstPaxName) &&
          (!currentRecipient || (Boolean(prevFirstPaxName) && currentRecipient.toUpperCase() === prevFirstPaxName));

        const stalePricingReset: Partial<PricingInfo> =
          isNewBooking && result.pricingUpdates.basePrice === undefined
            ? {
                basePrice: '',
                serviceFee: '0',
                promoCode: '',
                discountType: 'amount',
                discountVal: '0',
                totalFare: '',
                adultCount: resolvedAdultCount,
                childCount: resolvedChildCount,
                infantCount: resolvedInfantCount,
                addOns: DEFAULT_ADD_ON_SERVICES.map((item) => ({ ...item })),
              }
            : {};
        const nextPricing: PricingInfo = hasNewBasePrice
          ? {
              ...pricing,
              basePrice: result.pricingUpdates.basePrice!,
              serviceFee: result.pricingUpdates.serviceFee ?? '0',
              promoCode: result.pricingUpdates.promoCode ?? '',
              discountType: result.pricingUpdates.discountType ?? 'amount',
              discountVal: result.pricingUpdates.discountVal ?? '0',
              totalFare: result.pricingUpdates.totalFare ?? '',
              adultCount: resolvedAdultCount,
              childCount: resolvedChildCount,
              infantCount: resolvedInfantCount,
              ...(shouldSyncQuoteRecipient ? { quoteRecipient: parsedFirstPaxName } : {}),
              showPrice: true,
            }
          : {
              ...pricing,
              ...stalePricingReset,
              ...result.pricingUpdates,
              adultCount: resolvedAdultCount,
              childCount: resolvedChildCount,
              infantCount: resolvedInfantCount,
              ...(shouldSyncQuoteRecipient ? { quoteRecipient: parsedFirstPaxName } : {}),
              showPrice: mode === 'quote' || mode === 'invoice' || hasPricingUpdate ? true : pricing.showPrice,
            };
        if (
          hasPricingUpdate ||
          hasExtractedPaxCounts ||
          Object.keys(stalePricingReset).length > 0 ||
          shouldSyncQuoteRecipient ||
          ((mode === 'quote' || mode === 'invoice') && !pricing.showPrice)
        ) {
          setPricing(nextPricing);
        }
        if (pnrChanged || isNewBooking) {
          setPayment((prev) => {
            if (!pnrChanged && !prev.gatewayTxnRef && !prev.gatewayUrl) {
              return prev;
            }
            return {
              ...prev,
              status: 'auto',
              paidAmount: '',
              gatewayUrl: undefined,
              gatewayAmount: undefined,
              gatewayTxnRef: undefined,
              gatewayExpires: undefined,
              gatewayResponseCode: undefined,
              gatewayMessage: undefined,
              gatewayTransactionNo: undefined,
            };
          });
        }

        // A new itinerary without a fare must not silently inherit the previous customer's price.
        const clearedOldPrice =
          Object.keys(stalePricingReset).length > 0 && computeFinalPrice(pricing) > 0;
        const priceWarning = clearedOldPrice
          ? 'Hành trình mới chưa có giá vé: đã xóa giá của booking trước. Vui lòng nhập giá trước khi gửi khách.'
          : undefined;
        const combinedWarning = [result.warning, priceWarning].filter(Boolean).join(' ') || undefined;

        // Compute summary for the 2-second check bar & badge
        const finalVal = computeFinalPrice(nextPricing);
        const totalFormatted = `${formatCurrency(finalVal)}đ`;
        const pnrDisplay = isQuote ? '' : (mergedFlight.pnr.trim().toUpperCase() || 'CHƯA CÓ');
        const routeDisplay = `${mergedFlight.originCode.toUpperCase()}-${mergedFlight.destCode.toUpperCase()}`;
        const summaryPaxCount = isQuote
          ? Math.max(0, nextPricing.adultCount) +
            Math.max(0, nextPricing.childCount) +
            Math.max(0, nextPricing.infantCount) || nextPassengers.length
          : nextPassengers.length;

        const noticeText = isIdentityDocOnly
          ? `Đã đọc giấy tờ: ${nextPassengers[0]?.name || 'Hành khách'} · ${
              nextPassengers[0]?.passportNumber || nextPassengers[0]?.idNumber || 'Đã điền thông tin'
            }`
          : `Đã điền tự động: ${cfg.name}${pnrDisplay ? ` · PNR ${pnrDisplay}` : ''} · ${summaryPaxCount} hành khách · ${totalFormatted}`;

        setLastQuickFillSummary({
          source: result.source,
          documentKind: result.documentKind,
          airlineName: cfg.name,
          pnr: pnrDisplay,
          routeLabel: routeDisplay,
          passengerCount: summaryPaxCount,
          totalFormatted,
          filledFieldsCount: result.filledFieldsCount,
          noticeText,
          warning: combinedWarning,
        });

        setParseStatus(
          combinedWarning
            ? combinedWarning
            : result.source === 'gemini'
              ? `AI Gemini đã bóc tách & điền ${result.filledFieldsCount} trường dữ liệu.`
              : `Đã bóc tách ngoại tuyến & điền ${result.filledFieldsCount} trường dữ liệu.`,
        );
        // Filled: fold quick fill away and open the group the agent checks next on this tab.
        hasQuickFillDataRef.current = true;
        setOpenGroup(defaultFormGroup(mode, true));
        showToast(combinedWarning || noticeText);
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
    [airlineCode, flight, makeEmptyPassenger, mode, passengers, pastedImage, pricing, rawPaste, setFlight, showToast],
  );

  const handleImageAssetSelected = useCallback(
    (asset: PastedImageAsset | null, autoRun = true) => {
      setPastedImage(asset);
      setParseError(null);
      if (asset && autoRun) {
        const trimmed = rawPaste.trim();
        const isSampleText =
          trimmed === ZALO_CHAT_SAMPLE || Object.values(SAMPLE_GDS_TEXT).includes(trimmed);
        const effectiveText = isSampleText ? '' : rawPaste;
        if (isSampleText) {
          setRawPaste('');
        }
        void runSmartQuickFill(effectiveText, asset);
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

  // Validation dữ liệu đặt chỗ trước khi lưu/xuất.
  // Báo giá (quote) in phiếu trước khi khách chốt: không đòi PNR/CCCD/ngày sinh, và form hành khách
  // bị ẩn ở chế độ này nên đòi sẽ chặn cứng người dùng. Hóa đơn chỉ cần PNR + tên để đối chiếu.
  const validateBookingData = (): boolean => {
    const isQuoteMode = mode === 'quote';
    const isInvoiceMode = mode === 'invoice';
    const pnr = flight.pnr.trim().toUpperCase();
    if (!pnr && !isQuoteMode) {
      showToast('Vui lòng nhập mã đặt chỗ (PNR) trước khi tiếp tục');
      return false;
    }
    if (pnr && !isQuoteMode && !/^[A-Z0-9]{6}$/.test(pnr)) {
      showToast(`Mã đặt chỗ "${pnr}" phải gồm đúng 6 ký tự chữ hoặc số`);
      return false;
    }
    if (isQuoteMode) return true;
    for (const p of passengers) {
      // An unfilled seat ("HANH KHACH 3") must not be printed as a customer name.
      if (!p.name.trim() || /^(?:MR\s+|MS\s+)?HANH KHACH(?:\s+\d+)?$/i.test(p.name.trim())) {
        showToast(`Vui lòng nhập họ tên thật cho hành khách #${passengers.indexOf(p) + 1}`);
        return false;
      }
      if (isInvoiceMode) continue;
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
      segments: effectiveSegments(flight),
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
        (b: SavedBooking) =>
          b &&
          typeof b.pnr === 'string' &&
          b.pnr.trim() &&
          // An unknown carrier code makes AIRLINES[code] undefined and crashes the form on apply.
          typeof b.airline === 'string' &&
          AIRLINE_ORDER.includes(b.airline as AirlineCode) &&
          typeof b.route === 'string' &&
          b.route.trim(),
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
    // Defensive: old localStorage records or hand-edited backups can carry a carrier code we dropped.
    if (!AIRLINES[booking.airline]) {
      showToast(`Hãng ${booking.airline} không còn được hỗ trợ, không thể mở mã đặt chỗ này`);
      return;
    }
    handleSelectAirline(booking.airline, false);
    setActiveSegmentIdx(0);
    const [orig, dest] = booking.route.split('-').map((s) => s.trim().toUpperCase());
    setFlight((prev) => ({
      ...prev,
      pnr: booking.pnr,
      timeLimit: booking.timeLimit,
      flightNo: booking.flightNo || prev.flightNo,
      segments: Array.isArray(booking.segments) ? booking.segments : [],
      ...(Array.isArray(booking.segments) && booking.segments[0] ? booking.segments[0] : {}),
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

  // A new row is an empty seat, never a made-up customer that could be printed by mistake.
  const handleAddPassenger = () => {
    setPassengers((prev) => [...prev, makeEmptyPassenger('adult', prev.length)]);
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
                type: undefined,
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

    // Real customers take the place of sample / empty rows instead of being appended after them.
    setPassengers((prev) => {
      const next = [...prev];
      for (const incoming of importedPassengers) {
        const slot = next.findIndex((p) => isPlaceholderPassenger(p));
        if (slot >= 0) next[slot] = { ...incoming, id: next[slot].id };
        else next.push(incoming);
      }
      return next;
    });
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

  const handleSaveContactsBulk = (entries: BulkSaveEntry[]) => {
    const { contacts, addedCount, updatedCount, skippedCount } = saveContactsBulk(
      savedContacts,
      entries,
    );
    setSavedContacts(contacts);
    const totalSaved = addedCount + updatedCount;
    if (totalSaved === 0) {
      showToast(
        skippedCount > 0
          ? `Đã bỏ qua ${skippedCount} hành khách trùng trong sổ`
          : 'Không có hành khách hợp lệ để lưu',
      );
      return;
    }
    const parts: string[] = [];
    if (addedCount > 0 && updatedCount > 0) {
      parts.push(`Đã lưu ${addedCount} mới và cập nhật ${updatedCount} hành khách vào sổ`);
    } else if (updatedCount > 0) {
      parts.push(`Đã cập nhật ${updatedCount} hành khách trong sổ`);
    } else {
      parts.push(`Đã lưu ${addedCount} hành khách vào sổ`);
    }
    if (skippedCount > 0) {
      parts.push(`bỏ qua ${skippedCount} trùng`);
    }
    showToast(parts.join(' · '));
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
    setPricing((prev) => ({
      ...prev,
      [field]: formatCurrency(num),
      // Sửa tay đơn giá thì bỏ tổng cả đoàn đã đọc từ nguồn, nếu không tổng đó sẽ đè lại giá vừa nhập.
      ...(field === 'basePrice' ? { totalFare: '' } : {}),
    }));
  };

  // Head count: total is always adult + child + infant. Outside the quote the passenger list is the
  // source, so a count change adds empty seats or removes empty ones, never a named customer.
  const handleCountChange = (key: keyof PassengerCounts, rawValue: string) => {
    const value = Math.max(0, Math.min(9, Math.floor(Number(rawValue || 0))));
    const wanted: PassengerCounts = {
      adultCount: pricing.adultCount,
      childCount: pricing.childCount,
      infantCount: pricing.infantCount,
      [key]: value,
    };
    let counts = wanted;
    if (mode !== 'quote') {
      const fitted = fitPassengersToCounts(passengers, wanted, flight.date, (type, i) => makeEmptyPassenger(type, i));
      setPassengers(fitted.passengers);
      counts = fitted.counts;
      if (fitted.clamped) showToast('Không thể giảm số khách dưới số hành khách đã có tên. Xóa hành khách trong danh sách trước.');
    }
    // A group total belongs to the old head count: keep the adult price, drop the stale total.
    const { adultUnitPrice } = computePriceBreakdown(pricing);
    setPricing((prev) => ({
      ...prev,
      ...counts,
      ...(prev.totalFare ? { totalFare: '', basePrice: formatCurrency(adultUnitPrice) } : {}),
    }));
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
      const pctNum = Math.round(parsePercentValue(prev.discountVal));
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

  // Multi-agency profile management
  const handleSelectAgencyProfile = (profileId: string | null) => {
    setActiveAgencyId(profileId);
    if (!profileId) {
      setAgency(EMPTY_AGENCY_CONFIG);
      persistAgencyState(agencyProfiles, null);
      showToast('Đã chuyển sang chế độ phiếu trung lập (không gắn đại lý)');
      return;
    }
    const found = agencyProfiles.find((p) => p.id === profileId);
    if (found) {
      setAgency(found.config);
      persistAgencyState(agencyProfiles, profileId);
      showToast(`Đã chọn đại lý: ${found.config.name}`);
    }
  };

  const handleSaveAgencyProfile = (next: AgencyConfig, targetProfileId: string | null) => {
    const now = Date.now();
    let nextProfiles: AgencyProfile[];
    let nextActiveId: string;
    if (targetProfileId && agencyProfiles.some((p) => p.id === targetProfileId)) {
      nextActiveId = targetProfileId;
      nextProfiles = agencyProfiles.map((p) =>
        p.id === targetProfileId ? { ...p, config: next, updatedAt: now } : p,
      );
    } else {
      nextActiveId = `agency-${now}-${Math.random().toString(36).slice(2, 6)}`;
      nextProfiles = [{ id: nextActiveId, config: next, updatedAt: now }, ...agencyProfiles];
    }
    setAgencyProfiles(nextProfiles);
    setActiveAgencyId(nextActiveId);
    setAgency(next);
    persistAgencyState(nextProfiles, nextActiveId);
    setAgencyModalOpen(false);
    showToast(`Đã lưu hồ sơ đại lý: ${next.name}`);
  };

  const handleDeleteAgencyProfile = (id: string) => {
    const remaining = agencyProfiles.filter((p) => p.id !== id);
    const nextActiveId = activeAgencyId === id ? remaining[0]?.id ?? null : activeAgencyId;
    setAgencyProfiles(remaining);
    setActiveAgencyId(nextActiveId);
    setAgency(remaining.find((p) => p.id === nextActiveId)?.config ?? EMPTY_AGENCY_CONFIG);
    persistAgencyState(remaining, nextActiveId);
    showToast('Đã xóa hồ sơ đại lý');
  };

  const handleImportAgencyProfiles = (imported: AgencyProfile[]) => {
    const byName = new Map<string, AgencyProfile>();
    for (const p of agencyProfiles) {
      byName.set(p.config.name.trim().toLowerCase(), p);
    }
    for (const p of imported) {
      byName.set(p.config.name.trim().toLowerCase(), p);
    }
    const merged = Array.from(byName.values());
    const nextActiveId = activeAgencyId && merged.some((p) => p.id === activeAgencyId)
      ? activeAgencyId
      : merged[0]?.id ?? null;
    setAgencyProfiles(merged);
    setActiveAgencyId(nextActiveId);
    setAgency(merged.find((p) => p.id === nextActiveId)?.config ?? EMPTY_AGENCY_CONFIG);
    persistAgencyState(merged, nextActiveId);
    showToast(`Đã nhập ${imported.length} hồ sơ đại lý`);
  };

  const handleInlineAgencyUpdate = (next: AgencyConfig) => {
    setAgency(next);
    if (activeAgencyId) {
      const updated = agencyProfiles.map((p) =>
        p.id === activeAgencyId ? { ...p, config: next, updatedAt: Date.now() } : p,
      );
      setAgencyProfiles(updated);
      persistAgencyState(updated, activeAgencyId);
    }
  };

  // High-res 3x PNG export via html2canvas
  const captureTicketCanvas = async (): Promise<HTMLCanvasElement> => {
    const card = captureRef.current;
    const scaleWrapper = scaleWrapperRef.current;
    if (!card) {
      throw new Error('Không tìm thấy khung phiếu xem trước');
    }
    const prevTransform = scaleWrapper ? scaleWrapper.style.transform : '';
    const prevWidth = scaleWrapper ? scaleWrapper.style.width : '';
    const flushLayout = () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
    if (scaleWrapper) {
      scaleWrapper.style.transform = 'scale(1)';
      scaleWrapper.style.width = `${TICKET_EXPORT_WIDTH_PX}px`;
    }
    try {
      await flushLayout();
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
        scale: TICKET_EXPORT_CANVAS_SCALE,
        useCORS: true,
        backgroundColor: '#FFFFFF',
        logging: false,
      });
      return canvas;
    } finally {
      if (scaleWrapper) {
        scaleWrapper.style.transform = prevTransform;
        scaleWrapper.style.width = prevWidth || `${previewLayoutWidthRef.current}px`;
      }
      updatePreviewMeasure();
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

  const handleShareImage = async () => {
    if (isExporting) return;
    // Same gate as PNG/PDF/copy so every export path behaves identically.
    if (!validateBookingData()) return;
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

  useEffect(() => {
    if (mode === 'quote') return;
    const counts = countPassengers(passengers, flight.date);
    setPricing((prev) =>
      prev.adultCount === counts.adultCount && prev.childCount === counts.childCount && prev.infantCount === counts.infantCount
        ? prev
        : { ...prev, ...counts },
    );
  }, [mode, passengers, flight.date]);

  const isQuote = mode === 'quote';
  const isBoarding = mode === 'boarding';
  const isEticket = mode === 'eticket' || isBoarding;
  const activeTabGroupId = MODE_TO_TAB_GROUP[mode];
  const activeTabGroup = MODE_TABS.find((tab) => tab.id === activeTabGroupId) ?? MODE_TABS[0];
  // One-line state of the booking for the pinned summary bar and the folded group titles.
  const formSummary = (() => {
    const legs = effectiveSegments(flight);
    const total = computeFinalPrice(pricing);
    const payStatus = resolvePayment(payment, mode, total).status;
    return {
      carriers: itineraryAirlines(legs, airlineCode).map((code) => AIRLINES[code].name).join(' + '),
      pnr: isQuote ? '' : flight.pnr.trim().toUpperCase(),
      flightNos: legs.map((leg) => leg.flightNo.trim().toUpperCase()).filter(Boolean).join('/') || 'Chưa có chuyến',
      route: `${flight.originCode.toUpperCase() || '---'}-${flight.destCode.toUpperCase() || '---'}`,
      paxCount: isQuote
        ? Math.max(0, pricing.adultCount) + Math.max(0, pricing.childCount) + Math.max(0, pricing.infantCount)
        : passengers.length,
      total: `${formatCurrency(total)}đ`,
      payLabel: payStatus === 'paid' ? 'Đã thanh toán' : payStatus === 'partial' ? 'Thanh toán một phần' : 'Chưa thanh toán',
    };
  })();
  // Ticket type follows the route: any known non-Vietnamese airport makes it international.
  // A manual pick in the passenger panel must win, otherwise the button looks broken: the agent
  // toggles it and the next keystroke in the airport code snaps it back. We remember which route the
  // auto value was derived from, and only re-apply the automatic value when the route actually changes.
  const autoRouteTypeRef = useRef<{ route: string } | null>(null);
  useEffect(() => {
    const orig = flight.originCode.trim().toUpperCase();
    const dest = flight.destCode.trim().toUpperCase();
    if (!KNOWN_AIRPORT_CODES.has(orig) || !KNOWN_AIRPORT_CODES.has(dest)) return;
    const autoValue: RouteType =
      DOMESTIC_AIRPORT_CODES.has(orig) && DOMESTIC_AIRPORT_CODES.has(dest)
        ? 'domestic'
        : 'international';
    const routeKey = `${orig}-${dest}`;
    const previous = autoRouteTypeRef.current;
    autoRouteTypeRef.current = { route: routeKey };
    // Same route as last time means the agent overrode the value on purpose: leave it alone.
    if (previous && previous.route === routeKey) return;
    setRouteType(autoValue);
  }, [flight.originCode, flight.destCode]);

  const isIntl = routeType === 'international';

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F5F6] text-slate-900">
      {/* HEADER ỨNG DỤNG */}
      <header
        className="sticky top-0 z-40 border-b border-[#D7DBDF]"
        style={{ backgroundColor: '#FFFFFF' }}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-10 h-9 rounded-[4px] bg-white flex items-center justify-center shrink-0"
            >
              <AirlineLogoMini airline={airlineCode} />
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-[#1C1917] leading-tight whitespace-nowrap shrink-0">
              AgentDesk
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {agencyProfiles.length > 0 && (
              <select
                aria-label="Chọn nhanh hồ sơ đại lý"
                value={activeAgencyId ?? ''}
                onChange={(e) => handleSelectAgencyProfile(e.target.value || null)}
                title={
                  activeAgencyId
                    ? agencyProfiles.find((p) => p.id === activeAgencyId)?.config.name
                    : 'Phiếu trung lập — không in thông tin đại lý'
                }
                className="rounded-[6px] px-2.5 py-1.5 text-xs font-semibold bg-white text-[#1C1917] min-w-0 max-w-[min(100vw-10rem,280px)] sm:max-w-[min(100vw-12rem,340px)] cursor-pointer truncate"
                style={{ minHeight: '36px', border: '1px solid #D7DBDF' }}
              >
                {agencyProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.config.name}
                  </option>
                ))}
                <option value="">— Phiếu trung lập —</option>
              </select>
            )}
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
              <span className="hidden sm:inline">
                {agencyProfiles.length > 0 ? `Hồ sơ đại lý (${agencyProfiles.length})` : 'Thiết lập đại lý'}
              </span>
              <span className="sm:hidden">Đại lý</span>
            </button>
          </div>
        </div>

        {/* THANH 4 PHÂN HỆ NGHIỆP VỤ */}
        <div className="border-t border-[#E5E7EB]">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 flex overflow-x-auto scroll-smooth no-scrollbar gap-1 pr-4 sm:pr-6">
            {MODE_TABS.map((tab) => {
              const active = activeTabGroupId === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (active) return;
                    handleSwitchMode(lastModeByGroupRef.current[tab.id] ?? tab.defaultMode);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`flex-1 min-w-max py-3 px-3 sm:px-4 text-sm font-semibold border-b-[3px] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-[#1C1917] border-[#374151] bg-[#F3F4F6]'
                      : 'text-[#52525B] hover:text-[#1C1917] border-transparent'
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

      {/* KẾT QUẢ THANH TOÁN VNPAY: hiện ngay dưới header vì sau khi redirect app trở về tab báo giá,
          nơi khối thanh toán bị ẩn, nên kết quả phải nhìn thấy được ở cấp trang. */}
      {vnpayResults.length > 0 && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-3">
          {vnpayResults.slice(0, 2).map((item) => {
            const ok = item.valid && isVnpaySuccess(item);
            return (
              <div
                key={`${item.txnRef}-${item.responseCode}-${item.transactionNo}`}
                className="mb-2 px-3 py-2 rounded-[6px] text-xs leading-snug"
                style={{
                  backgroundColor: ok ? '#ECFDF5' : '#FEF2F2',
                  color: ok ? '#065F46' : '#991B1B',
                  border: `1px solid ${ok ? '#A7F3D0' : '#FECACA'}`,
                }}
              >
                <b>{ok ? 'VNPay xác thực giao dịch thành công' : 'Có kết quả VNPay chưa thành công'}</b>
                {' · '}
                <span className="font-mono-num">{item.txnRef}</span>
                {item.valid
                  ? ` · ${item.responseCode} · ${item.message}`
                  : ' · chữ ký không hợp lệ'}
                {item.amount > 0 ? ` · ${formatCurrency(item.amount)} đ` : ''}
              </div>
            );
          })}
        </div>
      )}

      {/* THANH CHUYỂN NHANH TRÊN MOBILE / TABLET */}
      <div className="lg:hidden sticky top-[114px] z-30 bg-white border-b border-[#E4DFD4] px-3 py-2 flex gap-2">
        <button
          type="button"
          onClick={() => setMobileView('form')}
          className={`flex-1 min-h-[44px] py-2 px-3 rounded-[6px] border text-xs font-bold text-center transition-colors cursor-pointer ${
            mobileView === 'form' ? 'surface-brand border-transparent' : 'bg-white border-[#E4DFD4] text-slate-900'
          }`}
        >
          1. Nhập dữ liệu
        </button>
        <button
          type="button"
          onClick={() => setMobileView('preview')}
          className={`flex-1 min-h-[44px] py-2 px-3 rounded-[6px] border text-xs font-bold text-center transition-colors cursor-pointer ${
            mobileView === 'preview' ? 'surface-brand border-transparent' : 'bg-white border-[#E4DFD4] text-slate-900'
          }`}
        >
          2. Xem & Xuất phiếu
        </button>
      </div>

      {/* KHÔNG GIAN LÀM VIỆC CHÍNH */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 grid grid-cols-1 lg:grid-cols-[minmax(360px,0.68fr)_minmax(0,1.32fr)] xl:grid-cols-[minmax(380px,0.58fr)_minmax(0,1.42fr)] lg:items-start gap-5 lg:gap-6">
        {/* CỘT TRÁI: BIỂU MẪU NGHIỆP VỤ */}
        <section
          className={`@container min-w-0 space-y-4 lg:sticky lg:top-[118px] lg:max-h-[calc(100vh-130px)] lg:overflow-y-auto lg:overflow-x-hidden lg:pr-2 scroll-thin ${
            mobileView === 'preview' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* THANH TÓM TẮT GHIM ĐẦU CỘT: luôn thấy dữ liệu đang nhập khi cuộn */}
          <div className="sticky top-[175px] lg:top-0 z-20 -mx-0.5 px-3 py-2 rounded-[6px] border border-[#E4DFD4] bg-white flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" style={{ color: 'var(--ink)' }}>
            <span className="font-bold">{formSummary.carriers}</span>
            {formSummary.pnr ? (
              <>
                <span aria-hidden="true">·</span>
                <span>PNR <span className="font-mono-num font-bold">{formSummary.pnr}</span></span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{formSummary.route}</span>
            <span aria-hidden="true">·</span>
            <span className="font-tabular">{formSummary.paxCount} khách</span>
            <span aria-hidden="true">·</span>
            <span className="font-tabular font-bold">{formSummary.total}</span>
          </div>

          {lastQuickFillSummary?.warning && openGroup !== 'quick' && (
            <div
              className="p-2.5 rounded-[6px] border text-xs leading-snug"
              style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', color: '#92400E' }}
            >
              {lastQuickFillSummary.warning}
            </div>
          )}

          {/* NHÓM 1: NHẬP NHANH (AI) */}
          <FormGroup
            icon={<Zap className="w-4 h-4" />}
            title="Nhập nhanh (AI)"
            summary={lastQuickFillSummary ? `Đã điền ${lastQuickFillSummary.filledFieldsCount} trường` : 'Dán tin nhắn hoặc ảnh booking'}
            open={openGroup === 'quick'}
            onToggle={() => toggleGroup('quick')}
            keepMounted
          >
            <SmartQuickFillPanel
              rawPaste={rawPaste}
              onRawPasteChange={setRawPaste}
              pastedImage={pastedImage}
              onImageSelected={handleImageAssetSelected}
              onImageError={(msg) => {
                setParseError(msg);
                showToast(msg);
              }}
              onAnalyze={(overrideTxt, overrideImg) =>
                void runSmartQuickFill(overrideTxt, overrideImg)
              }
              onLoadSampleGds={handleLoadSample}
              isAnalyzing={isAnalyzingQuickFill}
              parseStatus={parseStatus}
              parseError={parseError}
              lastSummary={lastQuickFillSummary}
              onGoToPreview={handleGoToPreview}
              fallbackAirline={airlineCode}
            />
          </FormGroup>

          {/* NHÓM 2: CHUYẾN BAY & HÃNG (+ THÔNG TIN LÊN MÁY BAY Ở THẺ LÊN MÁY BAY) */}
          <FormGroup
            icon={<Plane className="w-4 h-4" />}
            title="Chuyến bay & Hãng"
            summary={`${formSummary.flightNos} · ${formSummary.route}`}
            open={openGroup === 'flight'}
            onToggle={() => toggleGroup('flight')}
          >
              {/* CHỌN HÃNG HÀNG KHÔNG (KÈM LOGO MINI & MÀU THỰC TẾ) */}
              {(
              <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4" data-collapsed={collapsedCards.airline ? 'true' : 'false'}>
                <div className="acc-head flex items-center justify-between gap-2 mb-3" onClick={(e) => handleAccHeadClick(e, 'airline')}>
                  <div className="flex items-center gap-2">
                    <h2 className="form-title">Hãng hàng không khai thác</h2>
                    <AccChevron open={!collapsedCards.airline} />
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
                        className={`relative overflow-hidden p-2 rounded-[6px] text-left transition-colors duration-150 cursor-pointer ${
                          isSelected ? 'border-2' : 'border hover:border-[#CFC8B8]'
                        }`}
                      >
                        {isSelected && (
                          <span
                            className="absolute inset-x-0 top-0 h-1"
                            style={{ backgroundColor: cfg.primary }}
                          />
                        )}
                                                <div className="relative z-10 flex items-center gap-2 mb-1">
                          <div
                            className="w-8 h-8 rounded-[6px] flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: '#FFFFFF',
                              border: `2px solid ${cfg.primary}`,
                              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06)',
                            }}
                          >
                            <AirlineLogoMini airline={cfg.code} size={28} />
                          </div>
                          <span
                            className={`text-scale-sm font-mono-num ${isSelected ? 'font-bold' : 'font-normal'} whitespace-nowrap`}
                            style={{ color: '#1C1917' }}
                          >
                            {cfg.iata} · {cfg.ticketPrefix}
                          </span>
                        </div>
                        <div className={`relative z-10 ${isSelected ? 'font-bold' : 'font-normal'} text-scale-base text-[#1C1917] leading-tight`}>
                          {cfg.name}
                        </div>
                      </button>
                    );
                  })}
                  <div
                    className="relative col-span-2 overflow-hidden rounded-[6px] border border-[#E4DFD4] bg-[#F7F4EC] px-2.5 py-2"
                    style={{ borderLeftColor: airline.primary, borderLeftWidth: '3px' }}
                  >
                                        <div className="relative z-10">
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
              )}

          {(
            <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3" data-collapsed={collapsedCards.flight ? 'true' : 'false'}>
            <div className="acc-head flex items-center justify-between gap-2 min-w-0" onClick={(e) => handleAccHeadClick(e, 'flight')}>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="form-title flex-1 min-w-0 truncate">{flightCardSubtitle}</h2>
                    {segments.length > 1 && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-bold brand-bg-soft brand-text border brand-border whitespace-nowrap">
                        Khứ hồi · {segments.length} chặng
                      </span>
                    )}
                  </div>
                  <AccChevron open={!collapsedCards.flight} />
                </div>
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

            <div className="space-y-3">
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
              <div className="flex gap-1.5 overflow-x-auto pb-1 scroll-thin">
                {airline.fareClasses.map((fc, idx) => {
                  const active = idx === activeFarePresetIdx;
                  return (
                    <button
                      key={fc.label}
                      type="button"
                      onClick={() => handleApplyFarePreset(idx)}
                      className={`shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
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
                fareLabel={fareLabel}
                baggageChecked={activeSegment.baggageChecked}
                baggageCarry={activeSegment.baggageCarry}
              />
            </div>

            {/* CHỌN CHẶNG ĐỂ SỬA: một chiều, khứ hồi hoặc nhiều chặng */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">
                  Hành trình {segments.length > 1 ? `(${segments.length} chặng)` : '(một chiều)'}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddSegment}
                    className="btn btn-secondary btn-sm"
                    title="Thêm chặng về / chặng tiếp theo"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm chặng</span>
                  </button>
                  {segments.length > 1 && (
                    <button
                      type="button"
                      onClick={handleRemoveActiveSegment}
                      className="btn btn-secondary btn-sm"
                      title="Xóa chặng đang chọn"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Xóa chặng</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {segments.map((segment, idx) => {
                  const active = idx === activeSegmentIndex;
                  return (
                    <button
                      key={`${segment.flightNo}-${idx}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveSegmentIdx(idx)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'surface-brand shadow-xs'
                          : 'bg-white border border-slate-300 text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {segmentLabel(idx, segments.length)}
                      {segment.flightNo.trim() ? ` · ${segment.flightNo.trim().toUpperCase()}` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Thành phố đi</label>
                <input
                  type="text"
                  value={activeSegment.originCity}
                  onChange={(e) => updateActiveSegment({ originCity: e.target.value }, 'originCity')}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Thành phố đến</label>
                <input
                  type="text"
                  value={activeSegment.destCity}
                  onChange={(e) => updateActiveSegment({ destCity: e.target.value }, 'destCity')}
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
                  value={activeSegment.originCode}
                  onChange={(e) =>
                    updateActiveSegment(airportFieldsForCode(e.target.value, 'origin'), 'originCode')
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
                  value={activeSegment.depTime}
                  onChange={(e) =>
                    updateActiveSegment(flightTimePatch(activeSegment, 'depTime', e.target.value), 'depTime')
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
                  value={activeSegment.destCode}
                  onChange={(e) =>
                    updateActiveSegment(airportFieldsForCode(e.target.value, 'dest'), 'destCode')
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Giờ hạ cánh</label>
                <input
                  type="text"
                  value={activeSegment.arrTime}
                  onChange={(e) =>
                    updateActiveSegment(flightTimePatch(activeSegment, 'arrTime', e.target.value), 'arrTime')
                  }
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-semibold bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-2.5">
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Ngày khởi hành
                </label>
                <input
                  type="text"
                  value={activeSegment.date}
                  onChange={(e) => updateActiveSegment({ date: e.target.value }, 'date')}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Thời gian bay
                </label>
                <input
                  type="text"
                  value={activeSegment.duration}
                  onChange={(e) => updateActiveSegment({ duration: e.target.value }, 'duration')}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Số hiệu chuyến bay
                </label>
                <input
                  type="text"
                  value={activeSegment.flightNo}
                  onChange={(e) => {
                    const nextFlightNo = e.target.value.toUpperCase();
                    const nextCarrier = carrierFromFlightNo(nextFlightNo);
                    updateActiveSegment(carrierChangePatch(activeSegment, nextFlightNo, airlineCode), 'flightNo');
                    // The first leg names the booking airline (ticket prefix, lookup QR).
                    if (activeSegmentIndex === 0 && nextCarrier && nextCarrier !== airlineCode) {
                      handleSelectAirline(nextCarrier, false);
                    }
                  }}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">Sân bay đi</label>
                <input
                  type="text"
                  value={activeSegment.originAirport}
                  onChange={(e) =>
                    updateActiveSegment({ originAirport: e.target.value }, 'originAirport')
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
                  value={activeSegment.destAirport}
                  onChange={(e) =>
                    updateActiveSegment({ destAirport: e.target.value }, 'destAirport')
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
                  value={activeSegment.aircraft}
                  onChange={(e) => updateActiveSegment({ aircraft: e.target.value }, 'aircraft')}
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
                  value={activeSegment.cabin}
                  onChange={(e) => {
                    setSelectedFareIdx(-1);
                    updateActiveSegment({ cabin: e.target.value }, 'cabin');
                  }}
                className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Hành lý ký gửi
                </label>
                <input
                  type="text"
                  value={activeSegment.baggageChecked}
                  onChange={(e) =>
                    updateActiveSegment(
                      { baggageChecked: e.target.value },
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
                  value={activeSegment.baggageCarry}
                  onChange={(e) =>
                    updateActiveSegment(
                      { baggageCarry: e.target.value },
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
          </div>
          )}

          {/* THÔNG TIN THẺ LÊN MÁY BAY (BOARDING PASS) - HIỆN Ở TAB 4 & 5 */}
          {isBoarding && (
            <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3" data-collapsed={collapsedCards.boarding ? 'true' : 'false'}>
              <div className="acc-head flex items-center justify-between gap-2" onClick={(e) => handleAccHeadClick(e, 'boarding')}>
                <div className="flex items-center gap-2">
                  <h2 className="form-title">
                    Thẻ lên máy bay (Boarding Pass)
                  </h2>
                  <AccChevron open={!collapsedCards.boarding} />
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  {isBoarding ? 'Thẻ lên máy bay' : 'Tùy chọn thêm'}
                </span>
              </div>
              <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-3">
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
                    placeholder={
                      boardingTimeFor(flight.depTime, isInternationalLeg(flight))
                        ? `Tự tính: ${boardingTimeFor(flight.depTime, isInternationalLeg(flight))} (trước giờ bay ${isInternationalLeg(flight) ? 60 : 40} phút)`
                        : 'VD: 18:45'
                    }
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num bg-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Nhóm lên tàu (Zone / Group)
                  </label>
                  <input
                    type="text"
                    value={boardingGroup}
                    onChange={(e) => setBoardingGroup(e.target.value.toUpperCase())}
                    placeholder="VD: ZONE 1 / SKYPRIORITY"
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Quầy thủ tục (Check-in Counter)
                  </label>
                  <input
                    type="text"
                    value={checkInCounter}
                    onChange={(e) => setCheckInCounter(e.target.value.toUpperCase())}
                    placeholder="VD: C01-C12"
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-mono-num font-medium uppercase bg-white"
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
          </FormGroup>

          {/* NHÓM 3: HÀNH KHÁCH & ĐẶT CHỖ (PNR) */}
          {visibleGroups.includes('booking') && (
          <FormGroup
            icon={<Users className="w-4 h-4" />}
            title="Hành khách & Đặt chỗ (PNR)"
            summary={`${passengers.length} khách · ${formSummary.pnr ? `PNR ${formSummary.pnr}` : 'chưa có PNR'}`}
            open={openGroup === 'booking'}
            onToggle={() => toggleGroup('booking')}
          >
          {/* KHỐI 3: CÔNG CỤ TẠO & QUẢN LÝ MÃ ĐẶT CHỖ (HIỆN Ở TAB ĐẶT CHỖ & XÁC NHẬN) */}
          {(
            <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3" data-collapsed={collapsedCards.pnr ? 'true' : 'false'}>
              <div className="acc-head flex flex-wrap items-center justify-between gap-2" onClick={(e) => handleAccHeadClick(e, 'pnr')}>
                <div className="flex items-center gap-2">
                  <h2 className="form-title">Tạo & lưu sổ mã đặt chỗ (PNR)</h2>
                  <AccChevron open={!collapsedCards.pnr} />
                </div>
                <button
                  type="button"
                  onClick={handleGeneratePNR}
                  className="btn btn-primary btn-sm"
                >
                  + Tạo mã PNR mới
                </button>
              </div>
              <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Mã đặt chỗ (PNR)
                  </label>
                  <input
                    type="text"
                    value={flight.pnr}
                    onChange={(e) =>
                      setFlight((prev) => applyPnrWithVerifySync(prev, airlineCode, e.target.value.toUpperCase()), 'pnr')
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
                    className="btn btn-primary w-full"
                  >
                    Lưu vào sổ booking
                  </button>
                </div>
              </div>
              <div className="acc-inline" data-collapsed={collapsedCards.savedBookings ? 'true' : 'false'}>
                <h3
                  className="acc-head flex items-center justify-between gap-2 text-xs font-bold text-slate-900 mb-1.5"
                  onClick={(e) => handleAccHeadClick(e, 'savedBookings')}
                >
                  <span>Danh sách mã đặt chỗ đã lưu ({savedBookings.length})</span>
                  <AccChevron open={!collapsedCards.savedBookings} />
                </h3>
                <div className="flex items-center gap-2 mb-1.5">
                  <button
                    type="button"
                    disabled={savedBookings.length === 0}
                    onClick={handleExportBookings}
                    className="btn btn-secondary btn-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Xuất JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => importFileRef.current?.click()}
                    className="btn btn-secondary btn-sm"
                  >
                    <Upload className="w-3.5 h-3.5" />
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
          {(
            <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4" data-collapsed={collapsedCards.booking ? 'true' : 'false'}>
              <div className="acc-head flex items-center justify-between gap-2 mb-3" onClick={(e) => handleAccHeadClick(e, 'booking')}>
                <div className="flex items-center gap-2">
                  <h2 className="form-title">
                    Đặt chỗ & trạng thái vé
                  </h2>
                  <AccChevron open={!collapsedCards.booking} />
                </div>
                <span className="text-xs font-semibold text-slate-500">PNR / Trạng thái</span>
              </div>
              <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Mã đặt chỗ (PNR)
                  </label>
                  <input
                    type="text"
                    value={flight.pnr}
                    onChange={(e) =>
                      setFlight((prev) => applyPnrWithVerifySync(prev, airlineCode, e.target.value.toUpperCase()), 'pnr')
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
              {(mode === 'pnr' || mode === 'eticket') && (
                <div className="mt-3 pt-3 border-t border-[#E4DFD4]">
                  <div className="block text-xs font-medium text-slate-900 mb-1.5">
                    Trạng thái thanh toán
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Trạng thái thanh toán">
                    <button
                      type="button"
                      aria-pressed={payment.status === 'unpaid' || payment.status === 'auto'}
                      className={`btn btn-sm ${payment.status === 'unpaid' || payment.status === 'auto' ? 'btn-chip-on' : 'btn-secondary'}`}
                      onClick={() => setPayment((prev) => ({ ...prev, status: 'unpaid' }))}
                    >
                      Chưa thanh toán
                    </button>
                    <button
                      type="button"
                      aria-pressed={payment.status === 'paid'}
                      className={`btn btn-sm ${payment.status === 'paid' ? 'btn-chip-on' : 'btn-secondary'}`}
                      onClick={() => setPayment((prev) => ({ ...prev, status: 'paid' }))}
                    >
                      Đã thanh toán
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-[#1C1917]">
                    Hiển thị trên phiếu bên cạnh mã đặt chỗ. Chỉ ghi đã thanh toán khi đã nhận tiền hoặc cổng xác nhận.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* THÔNG TIN HÀNH KHÁCH (NỘI ĐỊA / QUỐC TẾ) - HIỆN Ở TAB 2, 3, 4 */}
          {(
            <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3" data-collapsed={collapsedCards.passengers ? 'true' : 'false'}>
              <div className="acc-head flex flex-wrap items-center justify-between gap-2" onClick={(e) => handleAccHeadClick(e, 'passengers')}>
                <div className="flex items-center gap-2">
                  <h2 className="form-title">Thông tin hành khách đặt vé</h2>
                  <AccChevron open={!collapsedCards.passengers} />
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
                      <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        Hành khách #{idx + 1}
                        {p.dob.trim() ? (
                          <span className="font-semibold">· {PASSENGER_TYPE_SHORT[passengerTypeOf(p, flight.date)]}</span>
                        ) : (
                          <select
                            aria-label={`Loại khách #${idx + 1}`}
                            value={p.type ?? 'adult'}
                            onChange={(e) =>
                              setPassengers((prev) =>
                                prev.map((item) =>
                                  item.id === p.id ? { ...item, type: e.target.value as BulkPassengerType } : item,
                                ),
                              )
                            }
                            className="rounded-[6px] border border-[#E4DFD4] bg-white px-2 py-1 text-xs font-semibold"
                          >
                            {(Object.keys(PASSENGER_TYPE_SHORT) as BulkPassengerType[]).map((type) => (
                              <option key={type} value={type}>{PASSENGER_TYPE_SHORT[type]}</option>
                            ))}
                          </select>
                        )}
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

                    <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-2">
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

                    <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-2">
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

                    {(activeTabGroupId === 'booking' || isEticket) && (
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
          </FormGroup>
          )}

          {/* NHÓM 4: GIÁ VÉ & THANH TOÁN (BÁO GIÁ: CHỈ GIÁ VÉ & DỊCH VỤ THÊM) */}
          {visibleGroups.includes('pricing') && (
          <FormGroup
            icon={<Wallet className="w-4 h-4" />}
            title={isQuote ? 'Giá vé & Dịch vụ thêm' : 'Giá vé & Thanh toán'}
            summary={isQuote ? formSummary.total : `${formSummary.total} · ${formSummary.payLabel}`}
            open={openGroup === 'pricing'}
            onToggle={() => toggleGroup('pricing')}
          >
          {/* BẢNG GIÁ & MÃ GIẢM GIÁ */}
          {(
            <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3" data-collapsed={collapsedCards.pricing ? 'true' : 'false'}>
            <div className="acc-head flex items-center justify-between gap-2" onClick={(e) => handleAccHeadClick(e, 'pricing')}>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <h2 className="form-title flex-1 min-w-0 truncate">
                  Chi tiết giá vé & mã giảm giá
                </h2>
                <AccChevron open={!collapsedCards.pricing} />
              </div>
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

            {isQuote && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Kính gửi khách hàng / Công ty (trên báo giá)
                  </label>
                  <input
                    type="text"
                    value={pricing.quoteRecipient ?? ''}
                    onChange={(e) =>
                      setPricing((prev) => ({ ...prev, quoteRecipient: e.target.value }))
                    }
                    placeholder="VD: Anh Minh / Công ty TNHH ABC"
                    className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Số lượng hành khách báo giá
                  </label>
                  <div className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-[#F7F4EC] text-sm font-tabular font-semibold text-[#1C1917] min-h-[40px] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>
                      {Math.max(0, pricing.adultCount) +
                        Math.max(0, pricing.childCount) +
                        Math.max(0, pricing.infantCount)}{' '}
                      hành khách
                    </span>
                    <span className="text-xs font-normal text-[#6B655C]">
                      (tự động từ Người lớn / Trẻ em / Em bé)
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-2.5">
              <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                  Giá vé gốc hãng — 1 người lớn (VNĐ)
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
            {/* CƠ CẤU KHÁCH (NGƯỜI LỚN / TRẺ EM / EM BÉ) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">
                  Người lớn
                </label>
                <input
                  type="number"
                  min="0"
                  value={pricing.adultCount}
                  onChange={(e) => handleCountChange('adultCount', e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-medium bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">
                  Trẻ em (70%)
                </label>
                <input
                  type="number"
                  min="0"
                  value={pricing.childCount}
                  onChange={(e) => handleCountChange('childCount', e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-medium bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">
                  Em bé (miễn phí)
                </label>
                <input
                  type="number"
                  min="0"
                  value={pricing.infantCount}
                  onChange={(e) => handleCountChange('infantCount', e.target.value)}
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular font-medium bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 @min-[440px]:grid-cols-3 gap-2.5 items-end">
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
              <div className="flex flex-wrap gap-1.5">
                {[
                  { code: 'KM1', type: 'amount' as const, val: '50.000', label: 'KM1 (-50k)' },
                  { code: 'KM2', type: 'amount' as const, val: '100.000', label: 'KM2 (-100k)' },
                  { code: 'KM3', type: 'percent' as const, val: '5', label: 'KM3 (-5%)' },
                ].map((preset) => (
                  <button
                    key={preset.code}
                    type="button"
                    onClick={() => applyQuickPromo(preset.code, preset.type, preset.val)}
                    title={preset.label}
                    className="flex-1 py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {(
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
            )}

            {(() => {
              const { subtotal: subVal, addOns: addOnVal, finalPrice: grandTotal } =
                computePriceBreakdown(pricing);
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
          {mode !== 'quote' && (
            <div className="acc-card bg-white rounded-[6px] border border-[#E4DFD4] p-4 space-y-3" data-collapsed={collapsedCards.payment ? 'true' : 'false'}>
              <div className="acc-head flex items-center gap-2" onClick={(e) => handleAccHeadClick(e, 'payment')}>
                <h2 className="form-title">Thanh toán</h2>
                <AccChevron open={!collapsedCards.payment} />
              </div>

            <div className="grid grid-cols-1 @min-[440px]:grid-cols-2 gap-2.5">
                <div>
                  <div className="block text-xs font-medium text-slate-900 mb-1">
                    Trạng thái thanh toán
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Trạng thái thanh toán">
                    <button
                      type="button"
                      aria-pressed={payment.status === 'unpaid' || payment.status === 'auto'}
                      className={`btn btn-sm ${payment.status === 'unpaid' || payment.status === 'auto' ? 'btn-chip-on' : 'btn-secondary'}`}
                      onClick={() => setPayment((prev) => ({ ...prev, status: 'unpaid' }))}
                    >
                      Chưa thanh toán
                    </button>
                    <button
                      type="button"
                      aria-pressed={payment.status === 'paid'}
                      className={`btn btn-sm ${payment.status === 'paid' ? 'btn-chip-on' : 'btn-secondary'}`}
                      onClick={() => setPayment((prev) => ({ ...prev, status: 'paid' }))}
                    >
                      Đã thanh toán
                    </button>
                  </div>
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
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-900 mb-1">
                  Hạn thanh toán (hiện trên hóa đơn chưa thanh toán)
                </label>
                <input
                  type="text"
                  value={payment.paymentDueDate ?? ''}
                  onChange={(e) =>
                    setPayment((prev) => ({ ...prev, paymentDueDate: e.target.value }))
                  }
                  placeholder="VD: Trước 18:00 ngày 24/12/2026 (để trống sẽ lấy theo Hạn giữ chỗ)"
                  className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                />
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                  Thông tin tạo mã QR chuyển khoản
                </div>
                <div className="grid grid-cols-1 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">Ngân hàng</label>
                    <input
                      type="text"
                      list="agentdesk-bank-suggestions-inline"
                      value={agency.bankName}
                      onChange={(e) => handleInlineAgencyUpdate({ ...agency, bankName: e.target.value })}
                      placeholder="Ví dụ: Vietcombank"
                      className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                    />
                    <datalist id="agentdesk-bank-suggestions-inline">
                      {BANK_SUGGESTIONS.map((b) => (
                        <option key={b} value={b} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">Số tài khoản</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={agency.bankAccountNumber}
                      onChange={(e) => handleInlineAgencyUpdate({ ...agency, bankAccountNumber: e.target.value })}
                      placeholder="Số tài khoản nhận tiền"
                      className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 font-tabular bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">Chủ tài khoản</label>
                    <input
                      type="text"
                      value={agency.bankAccountHolder}
                      onChange={(e) => handleInlineAgencyUpdate({ ...agency, bankAccountHolder: e.target.value.toUpperCase() })}
                      placeholder="TEN CHU TAI KHOAN"
                      className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">Nội dung chuyển khoản</label>
                    <input
                      type="text"
                      maxLength={80}
                      value={payment.transferNote ?? ''}
                      onChange={(e) => setPayment((prev) => ({ ...prev, transferNote: e.target.value }))}
                      placeholder={`Để trống: Thanh toan ve may bay ${flight.pnr.trim().toUpperCase()}`}
                      className="w-full rounded-[6px] border border-[#E4DFD4] px-3 py-2 bg-white"
                    />
                  </div>
                </div>
                <div className="text-xs" style={{ color: buildVietQrPayload(agency.bankName, agency.bankAccountNumber) ? 'var(--success)' : 'var(--danger)' }}>
                  {buildVietQrPayload(agency.bankName, agency.bankAccountNumber)
                    ? 'Đã nhận diện ngân hàng, mã QR hiện trên phiếu. Khách tự nhập số tiền và nội dung.'
                    : 'Chưa nhận diện được ngân hàng hoặc số tài khoản, mã QR chưa hiện trên phiếu.'}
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
                {payment.gatewayUrl ? (() => {
                  const currentRemaining = resolvePayment(payment, mode, computeFinalPrice(pricing)).remaining;
                  return payment.gatewayAmount !== currentRemaining ? (
                    <span className="text-xs leading-snug" style={{ color: 'var(--warning)' }}>
                      Số tiền cần thu đã đổi thành{' '}
                      <b className="font-tabular">{formatCurrency(currentRemaining)} đ</b> — link VNPay cũ (
                      {formatCurrency(payment.gatewayAmount ?? 0)} đ) đã ẩn trên phiếu. Bấm &ldquo;Tạo link thanh toán VNPay&rdquo; để cập nhật.
                    </span>
                  ) : (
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
                  );
                })() : (
                  <span className="text-xs" style={{ color: '#6B655C' }}>
                    Tạo link theo số tiền còn phải thanh toán; mã QR hiện trên phiếu mã đặt chỗ và hóa đơn.
                  </span>
                )}
              </div>

              {vnpayResults.length > 0 && (
                <div className="pt-2 border-t border-[#E4DFD4] space-y-1.5">
                  <div className="text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                    Kết quả thanh toán VNPay đã xác thực chữ ký
                  </div>
                  {vnpayResults.slice(0, 3).map((item) => (
                    <div
                      key={`${item.txnRef}-${item.responseCode}-${item.transactionNo}`}
                      className="text-xs px-2 py-1.5 rounded-[6px]"
                      style={{
                        backgroundColor: item.valid && isVnpaySuccess(item) ? '#ECFDF5' : '#FEF2F2',
                        color: item.valid && isVnpaySuccess(item) ? '#065F46' : '#991B1B',
                      }}
                    >
                      <b className="font-mono-num">{item.txnRef}</b>
                      {item.valid ? ` · ${item.responseCode} · ${item.message}` : ' · chữ ký không hợp lệ'}
                      {item.amount > 0 ? ` · ${formatCurrency(item.amount)} đ` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          </FormGroup>
          )}
        </section>

        {/* CỘT PHẢI: XEM TRƯỚC PHIẾU & XUẤT ẢNH */}
        <section
          className={`min-w-0 space-y-3 lg:sticky lg:top-[118px] lg:max-h-[calc(100vh-130px)] lg:overflow-y-auto lg:pr-2 ${
            mobileView === 'form' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* CHỌN LOẠI PHIẾU TRONG TAB ĐANG MỞ (KHI TAB GỒM NHIỀU MẪU PHIẾU) */}
          {activeTabGroup.modes.length > 1 && (
            <div className="bg-white rounded-[6px] border border-[#E4DFD4] px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="form-title whitespace-nowrap">Loại phiếu:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeTabGroup.modes.map((sub) => {
                  const selected = mode === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSwitchMode(sub.id)}
                      className={`btn btn-sm ${selected ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* NHẮC CHỌN / THIẾT LẬP HỒ SƠ ĐẠI LÝ KHI CHƯA CÓ ĐẠI LÝ ĐANG CHỌN */}
          {!isAgencyConfigured(agency) && ticketVisibility.agencyBranding && (
            <div
              className="rounded-[6px] border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', color: '#92400E' }}
            >
              <span>
                {agencyProfiles.length > 0
                  ? 'Đang ở chế độ phiếu trung lập (chưa gắn tên đại lý). Chọn hồ sơ đại lý ở góc trên nếu muốn in tên & hotline phòng vé.'
                  : 'Chưa thiết lập hồ sơ đại lý — phiếu hiện chỉ hiển thị thông tin hãng bay. Mỗi đại lý tự nhập hồ sơ riêng để in lên phiếu.'}
              </span>
              <button
                type="button"
                onClick={() => setAgencyModalOpen(true)}
                className="btn btn-sm btn-secondary"
              >
                {agencyProfiles.length > 0 ? 'Chọn / Quản lý đại lý' : 'Thiết lập đại lý'}
              </button>
            </div>
          )}

          {/* THANH XUẤT PHIẾU GHIM CỐ ĐỊNH + POPOVER TÙY CHỈNH HIỂN THỊ */}
          <div
            ref={displayPanelRef}
            className="sticky top-[175px] lg:top-0 z-20 bg-white rounded-[6px] border border-[#E4DFD4] px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleCopyImage}
                className="btn btn-secondary"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}
                <span>Copy ảnh</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadPng}
                className="btn btn-secondary"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>Tải PNG</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadPdf}
                className="btn btn-secondary"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                <span>Tải PDF</span>
              </button>

              <button
                type="button"
                aria-expanded={displayPanelOpen}
                aria-haspopup="dialog"
                onClick={() => setDisplayPanelOpen((prev) => !prev)}
                className={`btn ${displayPanelOpen ? 'btn-chip-on' : 'btn-secondary'}`}
              >
                <Settings2 className="w-4 h-4" />
                <span>Tùy chỉnh hiển thị</span>
              </button>
            </div>
            {displayPanelOpen && (
              <div
                role="dialog"
                aria-label="Tùy chỉnh hiển thị phiếu"
                className="absolute left-0 right-0 top-full mt-2 z-30 bg-white rounded-[6px] border border-[#E4DFD4] p-3 space-y-3 max-h-[max(240px,calc(100dvh-320px))] overflow-y-auto scroll-thin"
                style={{ boxShadow: '0 12px 32px rgba(28, 25, 23, 0.18)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="form-title">Tùy chỉnh hiển thị</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDisplayPanelOpen(false)}>
                    Đóng
                  </button>
                </div>
              {/* NÚT ẨN / HIỆN THÔNG TIN TRÊN PHIẾU */}
              {(() => {
                type VisItem = { id: string; label: string; modes: AppMode[]; on: boolean; toggle: () => void; locked?: boolean };
                const flip = (key: keyof TicketVisibility) =>
                  setTicketVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
                const items: VisItem[] = [
                  {
                    id: 'quoteRecipient',
                    label: 'Khách & SL dự kiến',
                    modes: ['quote'],
                    on: ticketVisibility.quoteRecipient,
                    toggle: () => flip('quoteRecipient'),
                  },
                  {
                    id: 'bookingStatus',
                    label: 'Trạng thái',
                    modes: ['confirm', 'pnr', 'eticket'],
                    on: ticketVisibility.bookingStatus,
                    toggle: () => flip('bookingStatus'),
                  },
                  {
                    id: 'paymentStatus',
                    label: 'Tình trạng thanh toán',
                    modes: ['confirm', 'eticket'],
                    on: ticketVisibility.paymentStatus,
                    toggle: () => flip('paymentStatus'),
                  },
                  {
                    id: 'holdDeadline',
                    label: mode === 'confirm' ? 'Hạn thanh toán (TTL)' : 'Hạn giữ chỗ',
                    modes: ['confirm', 'pnr'],
                    on: ticketVisibility.holdDeadline,
                    toggle: () => flip('holdDeadline'),
                  },
                  {
                    id: 'qr',
                    label: 'Mã QR tra cứu',
                    modes: ['pnr', 'eticket', 'boarding'],
                    on: ticketVisibility.qr,
                    toggle: () => flip('qr'),
                  },
                  {
                    id: 'ticketNumber',
                    label: 'Số vé (13 số)',
                    modes: ['eticket', 'boarding', 'invoice'],
                    on: ticketVisibility.ticketNumber,
                    toggle: () => flip('ticketNumber'),
                  },
                  {
                    id: 'id',
                    label: 'CCCD / Hộ chiếu',
                    modes: ['confirm', 'eticket'],
                    on: passengerPrivacy.showIdNumber,
                    toggle: () => setPassengerPrivacy((prev) => ({ ...prev, showIdNumber: !prev.showIdNumber })),
                  },
                  {
                    id: 'dob',
                    label: 'Ngày sinh',
                    modes: ['confirm', 'eticket'],
                    on: ticketVisibility.dob,
                    toggle: () => flip('dob'),
                  },
                  {
                    id: 'phone',
                    label: 'Điện thoại',
                    modes: ['confirm', 'eticket', 'invoice'],
                    on: passengerPrivacy.showPhone,
                    toggle: () => setPassengerPrivacy((prev) => ({ ...prev, showPhone: !prev.showPhone })),
                  },
                  {
                    id: 'paxExtras',
                    label: 'Ghế & hành lý từng khách',
                    modes: ['confirm', 'eticket'],
                    on: ticketVisibility.paxExtras,
                    toggle: () => flip('paxExtras'),
                  },
                  {
                    id: 'terminalInfo',
                    label: 'Sân bay, nhà ga & tàu bay',
                    modes: ['quote', 'confirm', 'pnr', 'eticket', 'boarding', 'invoice'],
                    on: ticketVisibility.terminalInfo,
                    toggle: () => flip('terminalInfo'),
                  },
                  {
                    id: 'baggage',
                    label: 'Hành lý',
                    modes: ['quote', 'confirm', 'eticket', 'boarding', 'invoice'],
                    on: ticketVisibility.baggage,
                    toggle: () => flip('baggage'),
                  },
                  {
                    id: 'price',
                    label: mode === 'eticket' ? 'Hiển thị giá vé' : 'Giá vé',
                    modes: ['quote', 'confirm', 'eticket', 'invoice'],
                    on: pricing.showPrice || mode === 'invoice',
                    locked: mode === 'invoice',
                    toggle: () => setPricing((prev) => ({ ...prev, showPrice: !prev.showPrice })),
                  },
                  {
                    id: 'amountInWords',
                    label: 'Số tiền bằng chữ',
                    modes: ['quote', 'confirm', 'eticket', 'invoice'],
                    on: ticketVisibility.amountInWords,
                    toggle: () => flip('amountInWords'),
                  },
                  {
                    id: 'fareConditions',
                    label: 'Điều kiện vé & hiệu lực',
                    modes: ['quote', 'confirm', 'eticket'],
                    on: ticketVisibility.fareConditions,
                    toggle: () => flip('fareConditions'),
                  },
                  {
                    id: 'notices',
                    label: 'Lưu ý làm thủ tục',
                    modes: ['pnr', 'eticket', 'boarding'],
                    on: ticketVisibility.notices,
                    toggle: () => flip('notices'),
                  },
                  {
                    id: 'boardingDisclaimer',
                    label: 'Khuyến cáo thẻ lên máy bay',
                    modes: ['boarding'],
                    on: ticketVisibility.boardingDisclaimer,
                    toggle: () => flip('boardingDisclaimer'),
                  },
                  {
                    id: 'invoiceStamp',
                    label: 'Dấu trạng thái thanh toán',
                    modes: ['invoice'],
                    on: ticketVisibility.invoiceStamp,
                    toggle: () => flip('invoiceStamp'),
                  },
                  {
                    id: 'buyerInfo',
                    label: 'Thông tin xuất hóa đơn',
                    modes: ['invoice'],
                    on: ticketVisibility.buyerInfo,
                    toggle: () => flip('buyerInfo'),
                  },
                  {
                    id: 'bankTransfer',
                    label: 'Chuyển khoản & VietQR',
                    modes: ['confirm', 'invoice'],
                    on: ticketVisibility.bankTransfer,
                    toggle: () => flip('bankTransfer'),
                  },
                  {
                    id: 'onlinePayment',
                    label: 'Cổng VNPAY',
                    modes: ['confirm', 'invoice'],
                    on: ticketVisibility.onlinePayment,
                    toggle: () => flip('onlinePayment'),
                  },
                  {
                    id: 'signatures',
                    label: 'Chữ ký & xác nhận',
                    modes: ['confirm'],
                    on: ticketVisibility.signatures,
                    toggle: () => flip('signatures'),
                  },
                  {
                    id: 'agencyBranding',
                    label: 'Thông tin đại lý',
                    modes: ['quote', 'confirm', 'pnr', 'eticket', 'boarding', 'invoice'],
                    on: ticketVisibility.agencyBranding,
                    toggle: () => flip('agencyBranding'),
                  },
                  {
                    id: 'legalFooter',
                    label: 'Pháp lý chân phiếu',
                    modes: ['quote', 'confirm', 'pnr', 'eticket', 'boarding', 'invoice'],
                    on: ticketVisibility.legalFooter,
                    toggle: () => flip('legalFooter'),
                  },
                ];
                const visible = items.filter((item) => item.modes.includes(mode));
                if (visible.length === 0) return null;
                const hiddenCount = visible.filter((item) => !item.on).length;
                return (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="form-title whitespace-nowrap w-full">Ẩn / hiện trên phiếu</span>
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

                <TicketPreviewControls
                  layoutWidthPx={previewLayoutWidth}
                  onLayoutWidthChange={setPreviewLayoutWidth}
                  zoomPercent={previewZoomPercent}
                  onZoomPercentChange={setPreviewZoomPercent}
                  fitMode={previewFitMode}
                  onFitModeChange={setPreviewFitMode}
                  displayScale={previewScale}
                />
              </div>
            )}
          </div>

          {/* KHUNG CO GIÃN ĐA THIẾT BỊ */}
          <div
            ref={previewWrapperRef}
            className="w-full overflow-auto bg-[#E9ECEF] rounded-[6px] p-3 sm:p-4 border border-[#E4DFD4] min-h-[200px] max-h-[min(72vh,920px)] lg:max-h-[min(68vh,880px)] scroll-thin"
          >
            <div
              className="relative mx-auto"
              style={{
                width: `${computePreviewStageSize(previewLayoutWidth, 0, previewScale).widthPx}px`,
                height: scaledHeight ? `${scaledHeight}px` : undefined,
                boxShadow: '0 8px 28px rgba(28, 25, 23, 0.14), 0 0 0 1px #E4DFD4',
                borderRadius: '6px',
              }}
            >
              <div
                ref={scaleWrapperRef}
                className="absolute left-0 top-0 overflow-hidden rounded-[6px]"
                style={{
                  width: `${previewLayoutWidth}px`,
                  transform: `scale(${previewScale})`,
                  transformOrigin: 'top left',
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
                  boardingPass={{
                    seatNumber,
                    boardingGate,
                    boardingTime,
                    boardingGroup,
                    checkInCounter,
                  }}
                  visibility={ticketVisibility}
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* MODAL QUẢN LÝ HỒ SƠ NHIỀU ĐẠI LÝ / PHÒNG VÉ */}
      <AgencyModal
        isOpen={agencyModalOpen}
        profiles={agencyProfiles}
        activeProfileId={activeAgencyId}
        currentAgency={agency}
        onClose={() => setAgencyModalOpen(false)}
        onSelectProfile={handleSelectAgencyProfile}
        onSaveProfile={handleSaveAgencyProfile}
        onDeleteProfile={handleDeleteAgencyProfile}
        onImportProfiles={handleImportAgencyProfiles}
      />

      {/* MODAL SỔ HÀNH KHÁCH THÂN THIẾT (ADDRESS BOOK) */}
      <AddressBookModal
        isOpen={addressBookOpen}
        contacts={savedContacts}
        routeType={routeType}
        flightDate={flight.date}
        targetPassengerIndex={addressBookTargetIdx}
        onClose={() => setAddressBookOpen(false)}
        onImportContacts={handleImportContacts}
        onSaveContact={handleSaveContactInModal}
        onSaveContactsBulk={handleSaveContactsBulk}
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
