import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  FileDown,
  ImageDown,
  Plus,
  Trash2,
  RotateCcw,
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Calculator,
  Sun,
  Mountain,
  Camera,
  Plane,
  UtensilsCrossed,
  Globe,
  CloudUpload,
  Link2,
  Copy,
  Check,
  ExternalLink,
  MessageCircle,
  LogOut,
  CalendarClock,
  XCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  FileText,
  Truck,
  BellRing,
  BarChart3,
  Briefcase,
  KeyRound,
  Unlock,
  X,
  CalendarPlus,
  Clock,
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import topLogoImg from '../assets/images/wisatabromo-top-logo.png';
import whiteLogoImg from '../assets/images/wisatabromo-footer-logo.png';
import { TOUR_PACKAGES } from '../data/packagesData';
import { PICNIC_PACKAGES, PICNIC_LOCATIONS, PICNIC_DECORATION_OPTIONS } from '../data/picnicData';
import { calculatePicnicSurcharge } from '../utils/picnicPricingEngine';
import {
  PICNIC_BREAKFAST_TIMES,
  encodePicnicNotesTag,
  normalizePicnicLocationLabel,
} from '../utils/picnicMenuHelpers';
import {
  calculateBromoTripSchedule,
  checkIsHighSeason,
  getOpenTripSurabayaSchedule,
} from '../utils/highSeasonCalendar';
import {
  BILL_ADMIN_EMAIL,
  FIREBASE_PROVIDERS_CONSOLE_URL,
  billAuth,
  clearGoogleWorkspaceAccessToken,
  connectGoogleWorkspaceWithConsent,
  ensureFreshBillAdminToken,
  hasBillPasswordProvider,
  isAuthorizedBillAdmin,
  sendBillAdminPasswordResetEmail,
  sendBillAdminVerificationEmail,
  setOrLinkBillAdminPassword,
  signInBillAdminWithGoogle,
  signInBillAdminWithPassword,
  signOutBillAdmin,
  subscribeGoogleWorkspaceAccessToken,
} from '../services/billFirebase';
import {
  ADDON_DRONE_MARKER_PREFIX,
  ADDON_FG_MARKER_PREFIX,
  ADDON_WNA_MARKER_PREFIX,
  BillExpenseRecord,
  BillPaymentScheme,
  BillPublicInvoiceRecord,
  BillReconciliationRecord,
  BillVendorMode,
  DOC_REQUIRED_MARKER_PREFIX,
  buildCanonicalPublicInvoiceUrl,
  buildCustomerWhatsAppUrl,
  buildPublicInvoiceUrl,
  extractVendorBriefingExtras,
  fetchBillPublicInvoicesItemsMap,
  flushPendingBillDeletes,
  formatPaidOffDateLabel,
  getBookingDateInfo,
  healReconciliationCreatedAt,
  normalizeWhatsAppPhone,
  resolveCustomerPhone,
  saveKwitansiToBill,
  subscribeBillExpenses,
  subscribeBillReconciliations,
  subscribePublicInvoice,
  syncWebBookingToBill,
} from '../services/billSyncService';
import {
  isWorkspaceAuthError,
  loadSavedSpreadsheetId,
  syncAccountingToGoogleSheets,
  syncTripToGoogleCalendar,
} from '../services/googleWorkspaceService';
import {
  auth as webBookingAuth,
  deleteBookingFromFirestore,
  flushPendingWebDeletes,
  isWebBookingAdminUser,
  listenToBookingsRealtime,
  loadCloudDeletedBookingKeys,
  markWebBookingSyncedToKwitansi,
  syncKwitansiToAdminBooking,
  type StoredBookingRecord,
} from '../services/firestoreBookingService';
import {
  BOOKED_AT_MARKER_PREFIX,
  isBookingDeletedTombstone,
  normalizeBookingSyncKey,
  parseFlexibleTimestampMs,
  removeBookingDeletedTombstone,
  resolveEffectiveBookingDateInfo,
} from '../services/deletePasswordService';
import {
  WEB_FIREBASE_AUTH_SETTINGS_URL,
  bridgeWebFirebaseAuthWithGoogleToken,
  loginAdminWithGoogle,
  trySilentWebAuthWithPassword,
} from '../services/adminAuthService';
import { BookingActionModals, BookingActionModalType } from './kwitansi/BookingActionModals';
import { BookingOperationsTable } from './kwitansi/BookingOperationsTable';
import { VendorSettlementTab } from './kwitansi/VendorSettlementTab';
import { ReminderScheduleTab, countUrgentReminders } from './kwitansi/ReminderScheduleTab';
import { AccountingLedgerTab } from './kwitansi/AccountingLedgerTab';
import { OFFICIAL_VENDORS } from '../data/vendorDirectory';
import {
  ADMIN_SIGNATURES,
  KWITANSI_LABELS,
  KWITANSI_LANGUAGE_OPTIONS,
  KWITANSI_PAYMENT_PRESETS,
  KwitansiAdminKey,
  KwitansiData,
  KwitansiItem,
  KwitansiLang,
  KwitansiStatus,
  TripDateType,
  computeKwitansiTotals,
  createSecurityStampDataUrl,
  downloadKwitansiPDF,
  downloadKwitansiPNG,
  formatAmountInWords,
  formatReceiptDate,
  formatRupiah,
  getAdminSignaturePath,
} from '../utils/kwitansiExport';

interface KwitansiPageProps {
  onBackToHome: () => void;
}

interface CalculatorState {
  selectedPackageKey: string; // tour id OR 'picnic:<picnicId>'
  customPackageTitle: string;
  paxCount: number;
  wnaCount: number;
  isHighSeason: boolean;
  openTripStartCity: 'malang' | 'batu';
  openTripIncludeDoc: boolean;
  longJeepPickupExtra: 'none' | 'malang' | 'batu';
  picnicLocationId: string;
  picnicDecorationColor: string;
  picnicBreakfastTime: string;
  picnicMenuMakanan: string;
  picnicMenuSnack: string;
  picnicMenuDessert: string;
  picnicMenuMinuman: string;
  // Add-ons: 1. Drone, 2. Fotografer Foto Video, 3. Piknik
  addonDroneEnabled: boolean;
  addonDroneQty: number;
  addonPhotographerEnabled: boolean;
  addonPhotographerQty: number;
  addonPicnicEnabled: boolean;
  addonPicnicPackageId: string;
  addonPicnicPax: number;
  addonPicnicLocationId: string;
}

const TOUR_SELECT_OPTIONS = TOUR_PACKAGES.filter((p) => p.id !== 'bromo-picnic-savana');

function generateReceiptNumber(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `KWT-WB-${y}${m}${d}-${suffix}`;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTomorrowIso(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const y = tomorrow.getFullYear();
  const m = String(tomorrow.getMonth() + 1).padStart(2, '0');
  const d = String(tomorrow.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseNumericInput(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getDefaultPackageTitle(packageKey: string): string {
  if (packageKey.startsWith('picnic:')) {
    const pid = packageKey.replace('picnic:', '');
    const pPkg = PICNIC_PACKAGES.find((p) => p.id === pid);
    return pPkg ? `Bromo Picnic Experience — ${pPkg.name}` : 'Bromo Picnic Experience';
  }
  const tPkg = TOUR_SELECT_OPTIONS.find((p) => p.id === packageKey);
  return tPkg ? tPkg.title : 'Paket Wisata Bromo';
}

function getDayTypeFromDate(dateStr: string, isHighSeason: boolean): 'weekday' | 'weekend' | 'highseason' {
  if (isHighSeason) return 'highseason';
  if (!dateStr) return 'weekday';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return 'weekday';
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const dow = d.getDay();
  return dow === 0 || dow === 6 ? 'weekend' : 'weekday';
}

function buildCalculatedItems(
  calc: CalculatorState,
  tripDate: string,
  tripDateType: TripDateType,
  existingCustomItems: KwitansiItem[] = []
): KwitansiItem[] {
  const items: KwitansiItem[] = [];
  const pax = Math.max(1, Number(calc.paxCount) || 1);
  const isPicnicMain = calc.selectedPackageKey.startsWith('picnic:');
  const titleBase = calc.customPackageTitle.trim() || getDefaultPackageTitle(calc.selectedPackageKey);
  const modeSuffix = tripDateType === 'panorama' ? 'Panorama' : 'Sunrise';
  const dayType = getDayTypeFromDate(tripDate, calc.isHighSeason);

  if (isPicnicMain) {
    const pid = calc.selectedPackageKey.replace('picnic:', '');
    const picnicPkg = PICNIC_PACKAGES.find((p) => p.id === pid) || PICNIC_PACKAGES[0];
    items.push({
      id: 'calc-package',
      description: `${titleBase} (${pax} Pax)`,
      qty: pax,
      unitPrice: picnicPkg.pricePerPax,
      source: 'package',
    });

    const surchargeFee = calculatePicnicSurcharge(pax);
    if (surchargeFee > 0) {
      items.push({
        id: 'calc-picnic-surcharge',
        description: `Penyesuaian Kuota Minimum Operasional Piknik (${pax} Pax)`,
        qty: 1,
        unitPrice: surchargeFee,
        source: 'package',
      });
    }

    const loc = PICNIC_LOCATIONS.find((l) => l.id === calc.picnicLocationId);
    const locFee = loc?.transportFee ?? 0;
    if (loc && locFee > 0) {
      const locDisplay = loc.id === 'widodaren' ? 'View Widodaren' : loc.name;
      items.push({
        id: 'calc-picnic-location',
        description: `Biaya Spot Lokasi Piknik — ${locDisplay}`,
        qty: 1,
        unitPrice: locFee,
        source: 'location',
      });
    }
  } else {
    const pkg = TOUR_SELECT_OPTIONS.find((p) => p.id === calc.selectedPackageKey) || TOUR_SELECT_OPTIONS[0];
    const pkgId = pkg.id;

    if (pkgId === 'open-trip-malang') {
      const isBatu = calc.openTripStartCity === 'batu';
      let unitPrice = 275000;
      if (calc.isHighSeason) {
        unitPrice = isBatu
          ? calc.openTripIncludeDoc ? 425000 : 375000
          : calc.openTripIncludeDoc ? 375000 : 325000;
      } else {
        unitPrice = isBatu
          ? calc.openTripIncludeDoc ? 375000 : 325000
          : calc.openTripIncludeDoc ? 325000 : 275000;
      }
      const docNote = calc.openTripIncludeDoc ? ' + Dokumentasi' : '';
      const cityNote = isBatu ? 'Start Batu' : 'Start Malang';
      items.push({
        id: 'calc-package',
        description: `${titleBase} (${cityNote}${docNote})`,
        qty: pax,
        unitPrice,
        source: 'package',
      });
    } else if (pkgId === 'open-trip-surabaya') {
      const sbySchedule = getOpenTripSurabayaSchedule(tripDate, calc.isHighSeason);
      const unitPrice = sbySchedule.isSaturday
        ? (calc.isHighSeason ? 450000 : 400000)
        : (calc.isHighSeason ? 800000 : 750000);
      const routeNote = sbySchedule.isSaturday ? 'Weekend via Tosari' : 'Harian via Malang';
      items.push({
        id: 'calc-package',
        description: `${titleBase} (${routeNote}, Include Doc)`,
        qty: pax,
        unitPrice,
        source: 'package',
      });
    } else if (pkgId === 'private-jeep-wonokitri') {
      const jeepCount = Math.ceil(pax / 6) || 1;
      const singleJeepPrice = calc.isHighSeason ? 1250000 : 950000;
      items.push({
        id: 'calc-package',
        description: `${titleBase} — ${modeSuffix} (${pax} Pax, ${jeepCount} Jeep)`,
        qty: jeepCount,
        unitPrice: singleJeepPrice,
        source: 'package',
      });
    } else if (pkgId === 'private-jeep-sukapura') {
      const jeepCount = Math.ceil(pax / 6) || 1;
      const singleJeepPrice = calc.isHighSeason ? 1300000 : 1000000;
      items.push({
        id: 'calc-package',
        description: `${titleBase} — ${modeSuffix} (${pax} Pax, ${jeepCount} Jeep)`,
        qty: jeepCount,
        unitPrice: singleJeepPrice,
        source: 'package',
      });
    } else if (pkgId === 'private-jeep-tumpang') {
      const jeepCount = Math.ceil(pax / 6) || 1;
      const singleJeepPrice = calc.isHighSeason ? 1700000 : 1400000;
      items.push({
        id: 'calc-package',
        description: `${titleBase} — ${modeSuffix} (${pax} Pax, ${jeepCount} Jeep)`,
        qty: jeepCount,
        unitPrice: singleJeepPrice,
        source: 'package',
      });
    } else if (pkgId === 'private-jeep-malang') {
      const jeepCount = Math.ceil(pax / 6) || 1;
      const singleJeepPrice = calc.isHighSeason ? 2000000 : 1700000;
      items.push({
        id: 'calc-package',
        description: `${titleBase} — ${modeSuffix} (${pax} Pax, ${jeepCount} Jeep)`,
        qty: jeepCount,
        unitPrice: singleJeepPrice,
        source: 'package',
      });
    } else if (pkgId === 'private-jeep-batu') {
      const jeepCount = Math.ceil(pax / 6) || 1;
      const singleJeepPrice = calc.isHighSeason ? 2100000 : 1800000;
      items.push({
        id: 'calc-package',
        description: `${titleBase} — ${modeSuffix} (${pax} Pax, ${jeepCount} Jeep)`,
        qty: jeepCount,
        unitPrice: singleJeepPrice,
        source: 'package',
      });
    } else if (pkgId === 'private-jeep-surabaya') {
      let perPax = 570000;
      if (pax <= 2) perPax = 1550000;
      else if (pax === 3) perPax = 1100000;
      else if (pax === 4) perPax = 800000;
      else if (pax === 5) perPax = 680000;
      else if (pax === 6) perPax = 570000;
      else if (pax === 7) perPax = 700000;
      else if (pax === 8) perPax = 650000;
      else if (pax <= 10) perPax = 600000;
      else if (pax <= 12) perPax = 470000;
      else if (pax <= 14) perPax = 480000;
      else if (pax <= 16) perPax = 450000;
      else if (pax <= 18) perPax = 400000;
      else perPax = 370000;

      if (calc.isHighSeason) {
        perPax = Math.round(perPax * 1.2);
      }

      items.push({
        id: 'calc-package',
        description: `${titleBase} — ${modeSuffix} (Include Foto & Video)`,
        qty: pax,
        unitPrice: perPax,
        source: 'package',
      });
    } else if (pkgId === 'long-jeep') {
      const unitCount = Math.ceil(pax / 9) || 1;
      let singleUnitPrice = 1900000;
      if (calc.isHighSeason) {
        singleUnitPrice = 2650000;
      } else if (dayType === 'weekend') {
        singleUnitPrice = 2150000;
      }
      items.push({
        id: 'calc-package',
        description: `${titleBase} — ${modeSuffix} (${pax} Pax, ${unitCount} Unit)`,
        qty: unitCount,
        unitPrice: singleUnitPrice,
        source: 'package',
      });

      if (calc.longJeepPickupExtra !== 'none') {
        const shuttleCars = Math.ceil(pax / 6) || 1;
        const unitFee =
          calc.longJeepPickupExtra === 'malang'
            ? (calc.isHighSeason ? 400000 : 300000)
            : (calc.isHighSeason ? 500000 : 400000);
        items.push({
          id: 'calc-pickup',
          description: `Shuttle Penjemputan ${calc.longJeepPickupExtra === 'malang' ? 'Kota Malang' : 'Kota Batu'} (${shuttleCars} Mobil)`,
          qty: shuttleCars,
          unitPrice: unitFee,
          source: 'pickup',
        });
      }
    } else if (pkgId === 'sewa-trail-sukapura') {
      const unitPrice = calc.isHighSeason ? 350000 : pkg.price;
      items.push({
        id: 'calc-package',
        description: `${titleBase} (${pax} Unit Motor)`,
        qty: pax,
        unitPrice,
        source: 'package',
      });
    } else {
      items.push({
        id: 'calc-package',
        description: titleBase,
        qty: pax,
        unitPrice: pkg.price,
        source: 'package',
      });
    }

    // WNA Surcharge
    if (calc.wnaCount > 0 && pkgId !== 'sewa-trail-sukapura') {
      items.push({
        id: 'calc-wna',
        description: 'Surcharge Tiket Masuk WNA (TNBTS)',
        qty: calc.wnaCount,
        unitPrice: pkg.wnaChargePerPax || 255000,
        source: 'wna',
      });
    }
  }

  // Add-on 1: Drone
  if (calc.addonDroneEnabled && calc.addonDroneQty > 0) {
    items.push({
      id: 'addon-drone',
      description: 'Add-on Drone Pilot & Aerial Video',
      qty: calc.addonDroneQty,
      unitPrice: 1500000,
      source: 'drone',
    });
  }

  // Add-on 2: Fotografer Foto Video
  if (calc.addonPhotographerEnabled && calc.addonPhotographerQty > 0) {
    const isLongJeep = calc.selectedPackageKey === 'long-jeep';
    const photoRate = isLongJeep
      ? (calc.isHighSeason || dayType === 'weekend' ? 350000 : 200000)
      : (calc.isHighSeason ? 600000 : 500000);
    items.push({
      id: 'addon-photographer',
      description: 'Add-on Fotografer (Foto & Video DSLR/Mirrorless)',
      qty: calc.addonPhotographerQty,
      unitPrice: photoRate,
      source: 'photographer',
    });
  }

  // Add-on 3: Piknik
  if (calc.addonPicnicEnabled && calc.addonPicnicPax > 0) {
    const picnicAddonPkg = PICNIC_PACKAGES.find((p) => p.id === calc.addonPicnicPackageId) || PICNIC_PACKAGES[0];
    items.push({
      id: 'addon-picnic',
      description: `Add-on Piknik Bromo — ${picnicAddonPkg.name} (${calc.addonPicnicPax} Pax)`,
      qty: calc.addonPicnicPax,
      unitPrice: picnicAddonPkg.pricePerPax,
      source: 'picnic',
    });

    const addonLoc = PICNIC_LOCATIONS.find((l) => l.id === calc.addonPicnicLocationId);
    const addonLocFee = addonLoc?.transportFee ?? 0;
    if (addonLoc && addonLocFee > 0) {
      const addonLocDisplay = addonLoc.id === 'widodaren' ? 'View Widodaren' : addonLoc.name;
      items.push({
        id: 'addon-picnic-location',
        description: `Spot Lokasi Piknik — ${addonLocDisplay}`,
        qty: 1,
        unitPrice: addonLocFee,
        source: 'location',
      });
    }
  }

  // Preserve custom manually added rows
  return [...items, ...existingCustomItems];
}

function createInitialCalculator(): CalculatorState {
  const defaultPkgKey = 'private-jeep-malang';
  const tomorrow = getTomorrowIso();
  const hs = checkIsHighSeason(tomorrow);
  return {
    selectedPackageKey: defaultPkgKey,
    customPackageTitle: getDefaultPackageTitle(defaultPkgKey),
    paxCount: 4,
    wnaCount: 0,
    isHighSeason: hs.isHighSeason,
    openTripStartCity: 'malang',
    openTripIncludeDoc: true,
    longJeepPickupExtra: 'none',
    picnicLocationId: 'view-bromo',
    picnicDecorationColor: 'Coklat Putih',
    picnicBreakfastTime: '07:00',
    picnicMenuMakanan: '',
    picnicMenuSnack: '',
    picnicMenuDessert: '',
    picnicMenuMinuman: '',
    addonDroneEnabled: false,
    addonDroneQty: 1,
    addonPhotographerEnabled: false,
    addonPhotographerQty: 1,
    addonPicnicEnabled: false,
    addonPicnicPackageId: 'paket-3',
    addonPicnicPax: 4,
    addonPicnicLocationId: 'view-bromo',
  };
}

function createInitialData(calc: CalculatorState): KwitansiData {
  const tripDate = getTomorrowIso();
  const items = buildCalculatedItems(calc, tripDate, 'sunrise');
  const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  return {
    language: 'id',
    receiptNumber: generateReceiptNumber(),
    receiptDate: getTodayIso(),
    status: 'LUNAS',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    tripDateType: 'sunrise',
    tripDate,
    pickupLocation: 'Kota Malang',
    items,
    discount: 0,
    useManualTotal: false,
    manualTotal: subtotal,
    paidAmount: subtotal,
    customTerbilang: '',
    paymentMethod: KWITANSI_PAYMENT_PRESETS.id[0].value,
    notes: KWITANSI_LABELS.id.defaultNote,
    adminKey: 'achmad',
    issuerName: ADMIN_SIGNATURES.achmad.defaultIssuerName,
    issuerTitle: 'PT Global Travel Healing',
  };
}

export const KwitansiPage: React.FC<KwitansiPageProps> = ({ onBackToHome }) => {
  // Auth state kept strictly in memory (never localStorage / sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Separate Owner-only Finance & Vendor lock state (strictly in memory)
  const [ownerFinanceToken, setOwnerFinanceToken] = useState<string | null>(null);
  const [ownerPasswordInput, setOwnerPasswordInput] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [isAuthenticatingOwner, setIsAuthenticatingOwner] = useState(false);
  const [ownerAuthError, setOwnerAuthError] = useState<string | null>(null);
  const [showOwnerUnlockModal, setShowOwnerUnlockModal] = useState(false);
  const [ownerUnlockReason, setOwnerUnlockReason] = useState<string | null>(null);
  const pendingOwnerActionRef = useRef<(() => void) | null>(null);

  // Calculator + Receipt editor state
  const [calcState, setCalcState] = useState<CalculatorState>(() => createInitialCalculator());
  const [formData, setFormData] = useState<KwitansiData>(() => createInitialData(createInitialCalculator()));
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Real-time 2-way sync state with wisatabromo.co bill (analog-mason-183d0)
  const [billAuthReady, setBillAuthReady] = useState(false);
  const [billAdminUser, setBillAdminUser] = useState<User | null>(null);
  const [isSigningInBill, setIsSigningInBill] = useState(false);
  const [billEmailInput, setBillEmailInput] = useState<string>(BILL_ADMIN_EMAIL);
  const [billPasswordInput, setBillPasswordInput] = useState('');
  const [showBillPassword, setShowBillPassword] = useState(false);
  const [isSigningInBillPass, setIsSigningInBillPass] = useState(false);
  const [isSendingBillReset, setIsSendingBillReset] = useState(false);
  const [isBillEmailUnverified, setIsBillEmailUnverified] = useState(false);
  const [isSendingBillVerify, setIsSendingBillVerify] = useState(false);
  const [showBillSetupModal, setShowBillSetupModal] = useState(false);
  const [billSetupPassword, setBillSetupPassword] = useState('');
  const [billSetupConfirm, setBillSetupConfirm] = useState('');
  const [showBillSetupPassword, setShowBillSetupPassword] = useState(false);
  const [isSettingBillPass, setIsSettingBillPass] = useState(false);
  const [billSetupError, setBillSetupError] = useState<string | null>(null);
  const [workspaceAccessToken, setWorkspaceAccessToken] = useState<string | null>(null);
  const [isConnectingWorkspace, setIsConnectingWorkspace] = useState(false);
  const [billError, setBillError] = useState<string | null>(null);
  const [isSyncingBill, setIsSyncingBill] = useState(false);
  const [isSyncingCurrentCalendar, setIsSyncingCurrentCalendar] = useState(false);
  const [autoSyncOnDownload, setAutoSyncOnDownload] = useState(true);
  const [showSyncedList, setShowSyncedList] = useState(false);
  const [syncedRecords, setSyncedRecords] = useState<BillReconciliationRecord[]>([]);
  const [publicInvoicesItemsMap, setPublicInvoicesItemsMap] = useState<Record<string, string[]>>({});
  const [webBookingsList, setWebBookingsList] = useState<StoredBookingRecord[]>([]);
  const [webBookingAuthConnected, setWebBookingAuthConnected] = useState<boolean>(() =>
    isWebBookingAdminUser(webBookingAuth.currentUser)
  );
  const [isConnectingWebBookingSync, setIsConnectingWebBookingSync] = useState(false);
  const [expenses, setExpenses] = useState<BillExpenseRecord[]>([]);
  const [activeTab, setActiveTab] = useState<'kwitansi' | 'vendor' | 'reminder' | 'accounting'>(
    'kwitansi'
  );
  const [actionModal, setActionModal] = useState<{
    type: BookingActionModalType;
    record: BillReconciliationRecord | null;
  }>({ type: null, record: null });

  // Optional operational booking fields synced to reconciliations
  const [showOperationalFields, setShowOperationalFields] = useState(false);
  const [vendorName, setVendorName] = useState('');
  const [calendarVendorNote, setCalendarVendorNote] = useState('');
  const [vendorMode, setVendorMode] = useState<BillVendorMode>('lump_sum');
  const [vendorLumpSum, setVendorLumpSum] = useState<number>(0);
  const [paymentSchemeChoice, setPaymentSchemeChoice] = useState<'auto' | BillPaymentScheme>('auto');
  const [tripTimeCustom, setTripTimeCustom] = useState('');

  const [activeSyncMeta, setActiveSyncMeta] = useState<{
    reconciliationId: string;
    publicInvoiceCode: string;
  } | null>(null);
  const [livePublicInvoice, setLivePublicInvoice] = useState<BillPublicInvoiceRecord | null>(null);
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);

  const receiptRef = useRef<HTMLDivElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [receiptNaturalHeight, setReceiptNaturalHeight] = useState(0);
  const [hasLoadedBillRecords, setHasLoadedBillRecords] = useState(false);
  const [webSyncInFlightCount, setWebSyncInFlightCount] = useState(0);
  const [cloudTombstoneVersion, setCloudTombstoneVersion] = useState(0);
  const syncedWebBookingCodesRef = useRef<Set<string>>(new Set());
  const markedSyncedWebCodesRef = useRef<Set<string>>(new Set());
  const healedRecIdsRef = useRef<Set<string>>(new Set());
  const syncedRecordsRef = useRef<BillReconciliationRecord[]>([]);
  const expensesRef = useRef<BillExpenseRecord[]>([]);
  const workspaceTokenRef = useRef<string | null>(null);

  useEffect(() => {
    syncedRecordsRef.current = syncedRecords;
  }, [syncedRecords]);

  useEffect(() => {
    expensesRef.current = expenses;
  }, [expenses]);

  useEffect(() => {
    workspaceTokenRef.current = workspaceAccessToken;
  }, [workspaceAccessToken]);

  // Subscribe to in-memory Google Workspace OAuth access token
  useEffect(() => {
    return subscribeGoogleWorkspaceAccessToken((token) => {
      setWorkspaceAccessToken(token);
    });
  }, []);

  // Subscribe to Google Admin auth state on shared bill Firebase app
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(billAuth, (user) => {
      if (user && isAuthorizedBillAdmin(user)) {
        setBillAdminUser(user);
        setBillError(null);
      } else {
        setBillAdminUser(null);
        clearGoogleWorkspaceAccessToken();
      }
      setBillAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Track Website Bookings Firebase Auth (`gen-lang-client-0855003686`) so admin sees live 2-way sync status
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(webBookingAuth, (user) => {
      setWebBookingAuthConnected(isWebBookingAdminUser(user));
    });
    return unsubscribe;
  }, []);

  // Dual login gate: unlocked via either Kwitansi password OR authorized Google Admin (Gmail)
  const isKwitansiUnlocked = Boolean(authToken || billAdminUser);
  const isOwnerUnlocked = Boolean(ownerFinanceToken);

  // Real-time onSnapshot listeners on /reconciliations & (Owner-only) /expenses (where ownerId == uid)
  const billAdminUid = billAdminUser?.uid || null;
  useEffect(() => {
    if (!isKwitansiUnlocked || !billAuthReady || !billAdminUid) {
      setSyncedRecords([]);
      setExpenses([]);
      setIsBillEmailUnverified(false);
      setHasLoadedBillRecords(false);
      return;
    }

    let cancelled = false;
    let unsubReconciliations: (() => void) | null = null;
    let unsubExpenses: (() => void) | null = null;

    const startListeners = async () => {
      try {
        const { user, emailVerified } = await ensureFreshBillAdminToken();
        if (cancelled) return;

        if (!emailVerified) {
          setIsBillEmailUnverified(true);
          setSyncedRecords([]);
          setExpenses([]);
          setHasLoadedBillRecords(false);
          setBillError(
            `Email akun (${user.email || user.uid}) belum terverifikasi (emailVerified: false). Klik "Kirim Email Verifikasi" atau login ulang dengan Google Admin agar data pembukuan & pengeluaran dapat dimuat. (UID: ${user.uid})`
          );
          return;
        }

        setIsBillEmailUnverified(false);
        const verifiedUid = user.uid;

        unsubReconciliations = subscribeBillReconciliations(
          verifiedUid,
          (records) => {
            setSyncedRecords(records);
            setHasLoadedBillRecords(true);
          },
          (errMsg) => {
            setBillError(`Gagal sinkronisasi daftar pembukuan: ${errMsg}`);
          }
        );

        if (isOwnerUnlocked) {
          unsubExpenses = subscribeBillExpenses(
            verifiedUid,
            (expenseList) => {
              setExpenses(expenseList);
            },
            (errMsg) => {
              setBillError(`Gagal sinkronisasi daftar pengeluaran: ${errMsg}`);
            }
          );
        } else {
          setExpenses([]);
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setBillError(
          `Gagal menyegarkan token login Firebase sebelum membaca pembukuan: ${msg} (UID: ${billAdminUid})`
        );
      }
    };

    void startListeners();

    return () => {
      cancelled = true;
      if (unsubReconciliations) unsubReconciliations();
      if (unsubExpenses) unsubExpenses();
    };
  }, [isKwitansiUnlocked, isOwnerUnlocked, billAuthReady, billAdminUid]);

  // Load cross-device cloud deleted booking registry on unlock so deletions from another device apply immediately
  useEffect(() => {
    if (!isKwitansiUnlocked) return;
    let cancelled = false;
    void loadCloudDeletedBookingKeys().then((keys) => {
      if (!cancelled && keys.length > 0) {
        setCloudTombstoneVersion((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isKwitansiUnlocked]);

  // Flush any deletions queued from Admin Portal while Admin Kwitansi was not yet signed in
  // + load public_invoices itemsSummary once so historical manual Kwitansi doc add-ons are detected accurately
  useEffect(() => {
    if (!isKwitansiUnlocked || !billAdminUid || isBillEmailUnverified || !hasLoadedBillRecords) {
      return;
    }
    void flushPendingBillDeletes();
    let cancelled = false;
    void fetchBillPublicInvoicesItemsMap(billAdminUid).then((itemsMap) => {
      if (!cancelled && Object.keys(itemsMap).length > 0) {
        setPublicInvoicesItemsMap(itemsMap);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isKwitansiUnlocked, billAdminUid, isBillEmailUnverified, hasLoadedBillRecords]);

  // Real-time auto-sync bridge: listen to submitted package-card bookings (DP_SUBMITTED / VERIFIED)
  // and sync new ones straight to Dashboard (/reconciliations + /public_invoices), Calendar & Sheets.
  // Respects cloud & local deletion tombstones + syncedToKwitansi flag so deleted records NEVER reappear on refresh.
  useEffect(() => {
    if (!isKwitansiUnlocked || !billAdminUid || isBillEmailUnverified || !hasLoadedBillRecords) {
      return;
    }

    let cancelled = false;
    const unsubscribe = listenToBookingsRealtime(
      async (webBookings: StoredBookingRecord[]) => {
        if (cancelled) return;

        // Pull cross-device cloud deletion tombstones before deciding what to sync
        const cloudKeys = await loadCloudDeletedBookingKeys().catch(() => []);
        if (cloudKeys.length > 0 && !cancelled) {
          setCloudTombstoneVersion((v) => v + 1);
        }

        // First flush any pending deletes toward Website Admin Portal Firestore
        await flushPendingWebDeletes().catch(() => {
          // ignore silent flush notice
        });

        // Purge any tombstoned booking still lingering in Website Firestore instead of resurrecting it
        const tombstonedWebBookings = webBookings.filter(
          (b) =>
            Boolean(b.deletedByAdmin) ||
            (Boolean(b.bookingCode) && isBookingDeletedTombstone(b.bookingCode))
        );
        if (tombstonedWebBookings.length > 0) {
          for (const dead of tombstonedWebBookings) {
            if (!dead.deletedByAdmin && dead.bookingCode) {
              void deleteBookingFromFirestore(dead.bookingCode, {
                customerName: dead.fullName,
                tripDate: dead.tripDate,
                grandTotal: dead.grandTotal,
              });
            }
          }
        }

        const activeWebBookings = webBookings.filter(
          (b) =>
            !b.deletedByAdmin &&
            (!b.bookingCode || !isBookingDeletedTombstone(b.bookingCode))
        );
        setWebBookingsList(activeWebBookings);

        const eligible = activeWebBookings.filter(
          (b) =>
            (b.status === 'DP_SUBMITTED' || b.status === 'VERIFIED') &&
            Boolean(b.bookingCode?.trim()) &&
            Boolean(b.fullName?.trim()) &&
            Number(b.grandTotal) > 0
        );

        const existingKeys = new Set(
          syncedRecordsRef.current
            .map((r) => normalizeBookingSyncKey(r.receiptNumber))
            .filter(Boolean)
        );

        const pending = eligible.filter((b) => {
          const code = b.bookingCode.trim();
          const normKey = normalizeBookingSyncKey(code);
          if (!normKey || isBookingDeletedTombstone(code) || b.deletedByAdmin) return false;

          // If this booking already exists in Kwitansi, stamp syncedToKwitansi once so deleting it later NEVER resurrects it!
          if (existingKeys.has(normKey)) {
            syncedWebBookingCodesRef.current.add(normKey);
            if (!b.syncedToKwitansi && !markedSyncedWebCodesRef.current.has(normKey)) {
              markedSyncedWebCodesRef.current.add(normKey);
              void markWebBookingSyncedToKwitansi(code);
            }
            return false;
          }

          // Already imported once before (so missing from reconciliations means it was deleted intentionally!)
          if (b.syncedToKwitansi) {
            syncedWebBookingCodesRef.current.add(normKey);
            return false;
          }

          if (syncedWebBookingCodesRef.current.has(normKey)) return false;
          return true;
        });

        if (pending.length === 0) return;

        // Guard immediately before awaiting to avoid duplicate writes across snapshots
        pending.forEach((b) => {
          const key = normalizeBookingSyncKey(b.bookingCode.trim());
          if (key) syncedWebBookingCodesRef.current.add(key);
        });
        setWebSyncInFlightCount((c) => c + pending.length);

        const newlySyncedRecords: BillReconciliationRecord[] = [];
        let calSyncedCount = 0;

        for (const booking of pending) {
          if (cancelled) break;
          try {
            const saved = await syncWebBookingToBill(booking);
            newlySyncedRecords.push(saved.record);
            const normKey = normalizeBookingSyncKey(booking.bookingCode.trim());
            if (saved.itemsSummary.length > 0) {
              setPublicInvoicesItemsMap((prev) => ({
                ...prev,
                [saved.reconciliationId]: saved.itemsSummary,
                [saved.publicInvoiceCode]: saved.itemsSummary,
                ...(normKey ? { [`receipt:${normKey}`]: saved.itemsSummary } : {}),
              }));
            }
            if (normKey) markedSyncedWebCodesRef.current.add(normKey);
            void markWebBookingSyncedToKwitansi(booking.bookingCode);

            const token = workspaceTokenRef.current;
            if (token && saved.record.tripDate) {
              try {
                await syncTripToGoogleCalendar(saved.record, {
                  accessToken: token,
                  itemsSummary: saved.itemsSummary,
                });
                calSyncedCount += 1;
              } catch {
                // Skip calendar failure silently so dashboard sync still completes
              }
            }
          } catch (err) {
            const failKey = normalizeBookingSyncKey(booking.bookingCode.trim());
            if (failKey) syncedWebBookingCodesRef.current.delete(failKey);
            console.warn('Auto-sync web booking skipped:', booking.bookingCode, err);
          }
        }

        // Best-effort Google Sheets sync when admin has linked a spreadsheet & active OAuth token
        const token = workspaceTokenRef.current;
        const spreadsheetId = loadSavedSpreadsheetId();
        let sheetsUpdated = false;
        if (newlySyncedRecords.length > 0 && token && spreadsheetId) {
          try {
            const merged = [
              ...newlySyncedRecords,
              ...syncedRecordsRef.current.filter(
                (r) => !newlySyncedRecords.some((n) => n.id === r.id)
              ),
            ];
            await syncAccountingToGoogleSheets(spreadsheetId, merged, expensesRef.current, token);
            sheetsUpdated = true;
          } catch {
            // Leave sheets sync manual if token expired or spreadsheet inaccessible
          }
        }

        setWebSyncInFlightCount((c) => Math.max(0, c - pending.length));

        if (!cancelled && newlySyncedRecords.length > 0) {
          const extras: string[] = [];
          if (calSyncedCount > 0) extras.push(`${calSyncedCount} masuk Google Calendar`);
          if (sheetsUpdated) extras.push('Google Sheets diperbarui');
          setExportFeedback({
            type: 'success',
            text: `${newlySyncedRecords.length} booking web baru otomatis masuk pembukuan${
              extras.length > 0 ? ` (${extras.join(', ')})` : ''
            }.`,
          });
        }
      },
      () => {
        // Ignore silent listener errors on secondary web-bookings project if unauthenticated
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isKwitansiUnlocked, billAdminUid, isBillEmailUnverified, hasLoadedBillRecords]);

  // Real-time onSnapshot listener on active /public_invoices/{invoiceCode}
  const activePublicInvoiceCode = activeSyncMeta?.publicInvoiceCode || null;
  useEffect(() => {
    if (!activePublicInvoiceCode) {
      setLivePublicInvoice(null);
      return;
    }
    const unsubscribe = subscribePublicInvoice(
      activePublicInvoiceCode,
      (record) => {
        setLivePublicInvoice(record);
      },
      (errMsg) => {
        setBillError(`Gagal memuat status kwitansi publik: ${errMsg}`);
      }
    );
    return unsubscribe;
  }, [activePublicInvoiceCode]);

  // Apply real-time 2-way updates from wisatabromo.co bill (LUNAS / RESCHEDULE / BATAL) onto live preview
  const activeReconciliation = useMemo(() => {
    if (!activeSyncMeta) return null;
    return (
      syncedRecords.find(
        (r) =>
          r.id === activeSyncMeta.reconciliationId ||
          (activeSyncMeta.publicInvoiceCode && r.publicInvoiceCode === activeSyncMeta.publicInvoiceCode)
      ) || null
    );
  }, [activeSyncMeta, syncedRecords]);

  useEffect(() => {
    const liveStatusSource = livePublicInvoice || activeReconciliation;
    if (!liveStatusSource) return;

    const isPaidOff =
      'isPaidOff' in liveStatusSource
        ? liveStatusSource.isPaidOff
        : liveStatusSource.customerPaidOff;
    const liveTotal =
      'totalAmount' in liveStatusSource
        ? liveStatusSource.totalAmount
        : liveStatusSource.totalCustomer;
    const liveDpPaid = liveStatusSource.dpPaidAmount;
    const livePaidOffAt = liveStatusSource.paidOffAt || '';
    const livePaidOffMethod = (liveStatusSource.paidOffMethod || '').toLowerCase();
    const liveBookingStatus = liveStatusSource.bookingStatus || 'active';
    const liveTripDate = liveStatusSource.tripDate || '';
    const liveRescheduleFrom = liveStatusSource.rescheduleFromDate || '';
    const liveCancelPolicy = liveStatusSource.cancelPolicy || 'none';
    const liveRefundAmount = Number(liveStatusSource.refundAmount) || 0;
    const liveInvoiceCode =
      'invoiceCode' in liveStatusSource
        ? liveStatusSource.invoiceCode
        : liveStatusSource.publicInvoiceCode;

    setFormData((prev) => {
      const nextStatus: KwitansiStatus = isPaidOff ? 'LUNAS' : 'DP';
      const nextPaidAmount = isPaidOff ? liveTotal || computeKwitansiTotals(prev).grandTotal : liveDpPaid;
      const nextTripDate = liveTripDate || prev.tripDate;
      const isOnsitePaid =
        isPaidOff &&
        (livePaidOffMethod === 'cash_onsite_vendor' ||
          livePaidOffMethod === 'cash_onsite' ||
          livePaidOffMethod.includes('vendor'));
      const onsiteLabel =
        prev.language === 'zh'
          ? '现场现金 / 转账支付'
          : prev.language === 'en'
          ? 'Cash / Transfer On-Site'
          : 'Tunai/TF di Lapangan';
      const nextPaymentMethod = isOnsitePaid ? onsiteLabel : prev.paymentMethod;

      const unchanged =
        prev.status === nextStatus &&
        prev.paidAmount === nextPaidAmount &&
        prev.tripDate === nextTripDate &&
        prev.paymentMethod === nextPaymentMethod &&
        (prev.paidOffAt || '') === livePaidOffAt &&
        (prev.bookingStatus || 'active') === liveBookingStatus &&
        (prev.rescheduleFromDate || '') === liveRescheduleFrom &&
        (prev.cancelPolicy || 'none') === liveCancelPolicy &&
        (prev.refundAmount || 0) === liveRefundAmount &&
        (prev.publicInvoiceCode || '') === liveInvoiceCode;

      if (unchanged) return prev;
      return {
        ...prev,
        status: nextStatus,
        paidAmount: nextPaidAmount,
        paymentMethod: nextPaymentMethod,
        tripDate: nextTripDate,
        paidOffAt: livePaidOffAt,
        bookingStatus: liveBookingStatus,
        rescheduleFromDate: liveRescheduleFrom,
        cancelPolicy: liveCancelPolicy,
        refundAmount: liveRefundAmount,
        publicInvoiceCode: liveInvoiceCode,
      };
    });
  }, [livePublicInvoice, activeReconciliation]);

  // Ensure light full-bleed background & zero horizontal overflow on mobile while on /kwitansi
  useEffect(() => {
    const prevBodyBg = document.body.style.backgroundColor;
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const prevHtmlOverflowX = document.documentElement.style.overflowX;
    document.body.style.backgroundColor = '#F8FAFC';
    document.documentElement.style.backgroundColor = '#F8FAFC';
    document.documentElement.style.overflowX = 'hidden';
    return () => {
      document.body.style.backgroundColor = prevBodyBg;
      document.documentElement.style.backgroundColor = prevHtmlBg;
      document.documentElement.style.overflowX = prevHtmlOverflowX;
    };
  }, []);

  // Dynamically scale the 680px receipt preview to fit narrow mobile screens cleanly
  useEffect(() => {
    if (!isKwitansiUnlocked || activeTab !== 'kwitansi') return;
    const container = previewContainerRef.current;
    const sheet = receiptRef.current;
    if (!container || !sheet) return;

    const updateMetrics = () => {
      const availableW = container.clientWidth;
      if (availableW > 0) {
        setPreviewScale(Math.min(1, availableW / 680));
      }
      const h = sheet.offsetHeight;
      if (h > 0) {
        setReceiptNaturalHeight(h);
      }
    };

    updateMetrics();
    const ro = new ResizeObserver(updateMetrics);
    ro.observe(container);
    ro.observe(sheet);
    window.addEventListener('resize', updateMetrics);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [isKwitansiUnlocked, activeTab]);

  const enrichedSyncedRecords = useMemo(() => {
    type WebMeta = {
      phone: string;
      createdAtMs: number;
      hasDoc?: boolean;
      fgCount?: number;
      droneCount?: number;
      wnaCount?: number;
    };
    const byCode = new Map<string, WebMeta>();
    const byNameDate = new Map<string, WebMeta>();
    const byName = new Map<string, string>();

    for (const b of webBookingsList) {
      const phone = (b.whatsappNumber || '').trim();
      const validPhone = phone && normalizeWhatsAppPhone(phone).length >= 8 ? phone : '';
      const webCreatedMs = parseFlexibleTimestampMs(b.createdAt);
      const fgCount = Math.max(0, Math.round(Number(b.photographerCount) || 0));
      const droneCount = Math.max(
        0,
        Math.round(Number(b.droneCount ?? (b.includeDrone ? 1 : 0)) || 0)
      );
      const wnaCount = Math.max(0, Math.round(Number(b.wnaCount) || 0));
      const hasDocFlag =
        typeof b.includeDocumentation === 'boolean' ||
        typeof b.includeDrone === 'boolean' ||
        typeof b.photographerCount === 'number'
          ? Boolean(b.includeDocumentation || fgCount > 0 || droneCount > 0)
          : undefined;
      const normCode = normalizeBookingSyncKey(b.bookingCode);
      if (normCode) {
        byCode.set(normCode, {
          phone: validPhone,
          createdAtMs: webCreatedMs,
          hasDoc: hasDocFlag,
          fgCount,
          droneCount,
          wnaCount,
        });
      }
      const cleanName = (b.fullName || '').trim().toLowerCase();
      const cleanDate = (b.tripDate || '').trim().split('T')[0];
      if (cleanName && cleanDate) {
        const key = `${cleanName}|${cleanDate}`;
        const existingEntry = byNameDate.get(key);
        if (!existingEntry || webCreatedMs > existingEntry.createdAtMs) {
          byNameDate.set(key, {
            phone: validPhone || existingEntry?.phone || '',
            createdAtMs: webCreatedMs || existingEntry?.createdAtMs || 0,
            hasDoc: hasDocFlag !== undefined ? hasDocFlag : existingEntry?.hasDoc,
            fgCount: fgCount || existingEntry?.fgCount || 0,
            droneCount: droneCount || existingEntry?.droneCount || 0,
            wnaCount: wnaCount || existingEntry?.wnaCount || 0,
          });
        }
      }
      if (cleanName && validPhone && !byName.has(cleanName)) {
        byName.set(cleanName, validPhone);
      }
    }

    // Reference cloudTombstoneVersion so cross-device cloud deletions re-evaluate immediately
    void cloudTombstoneVersion;

    const alive = syncedRecords.filter(
      (rec) =>
        !isBookingDeletedTombstone(rec.receiptNumber) &&
        !isBookingDeletedTombstone(rec.publicInvoiceCode)
    );

    const enriched = alive.map((rec) => {
      const existingPhone = resolveCustomerPhone(rec);
      const hasValidPhone = Boolean(existingPhone && normalizeWhatsAppPhone(existingPhone).length >= 8);
      const normReceipt = normalizeBookingSyncKey(rec.receiptNumber);
      const nameKey = (rec.customerName || '').trim().toLowerCase();
      const dateKey = (rec.tripDate || '').trim().split('T')[0];

      const matchedByCode = normReceipt ? byCode.get(normReceipt) : undefined;
      const matchedByNameDate = nameKey && dateKey ? byNameDate.get(`${nameKey}|${dateKey}`) : undefined;
      const matchedWeb = matchedByCode || matchedByNameDate;

      const finalPhone = hasValidPhone
        ? existingPhone
        : matchedByCode?.phone ||
          matchedByNameDate?.phone ||
          (nameKey ? byName.get(nameKey) : '') ||
          rec.customerPhone ||
          '';

      const linkedWebCreatedAtMs = matchedByCode?.createdAtMs || matchedByNameDate?.createdAtMs || 0;
      const dateInfo = resolveEffectiveBookingDateInfo(rec, linkedWebCreatedAtMs);
      const effectiveCreatedAtMs = dateInfo.ms;

      const matchedItemsSummary =
        publicInvoicesItemsMap[rec.id] ||
        (rec.publicInvoiceCode ? publicInvoicesItemsMap[rec.publicInvoiceCode] : undefined) ||
        (normReceipt ? publicInvoicesItemsMap[`receipt:${normReceipt}`] : undefined);
      const linkedHasDoc =
        matchedByCode?.hasDoc !== undefined ? matchedByCode.hasDoc : matchedByNameDate?.hasDoc;

      let nextVendorFiles = rec.vendorFileNames;
      if (dateInfo.isDateOnly && effectiveCreatedAtMs > 0) {
        const d = new Date(effectiveCreatedAtMs);
        const dateOnlyIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const existingFiles = Array.isArray(nextVendorFiles) ? nextVendorFiles : [];
        if (!existingFiles.some((f) => typeof f === 'string' && f.startsWith(BOOKED_AT_MARKER_PREFIX))) {
          nextVendorFiles = [...existingFiles, `${BOOKED_AT_MARKER_PREFIX}${dateOnlyIso}`];
        }
      }

      if (linkedHasDoc !== undefined) {
        const existingFiles = Array.isArray(nextVendorFiles) ? nextVendorFiles : [];
        if (!existingFiles.some((f) => typeof f === 'string' && f.startsWith(DOC_REQUIRED_MARKER_PREFIX))) {
          nextVendorFiles = [
            ...existingFiles,
            `${DOC_REQUIRED_MARKER_PREFIX}${linkedHasDoc ? 'yes' : 'no'}`,
          ];
        }
      }

      if (matchedWeb) {
        const existingFiles = Array.isArray(nextVendorFiles) ? nextVendorFiles : [];
        const extraMarkers: string[] = [];
        if (
          (matchedWeb.fgCount || 0) > 0 &&
          !existingFiles.some((f) => typeof f === 'string' && f.startsWith(ADDON_FG_MARKER_PREFIX))
        ) {
          extraMarkers.push(`${ADDON_FG_MARKER_PREFIX}${matchedWeb.fgCount}`);
        }
        if (
          (matchedWeb.droneCount || 0) > 0 &&
          !existingFiles.some((f) => typeof f === 'string' && f.startsWith(ADDON_DRONE_MARKER_PREFIX))
        ) {
          extraMarkers.push(`${ADDON_DRONE_MARKER_PREFIX}${matchedWeb.droneCount}`);
        }
        if (
          (matchedWeb.wnaCount || 0) > 0 &&
          !existingFiles.some((f) => typeof f === 'string' && f.startsWith(ADDON_WNA_MARKER_PREFIX))
        ) {
          extraMarkers.push(`${ADDON_WNA_MARKER_PREFIX}${matchedWeb.wnaCount}`);
        }
        if (extraMarkers.length > 0) {
          nextVendorFiles = [...existingFiles, ...extraMarkers];
        }
      }

      if (
        finalPhone === rec.customerPhone &&
        effectiveCreatedAtMs === rec.createdAtMs &&
        nextVendorFiles === rec.vendorFileNames &&
        matchedItemsSummary === rec.itemsSummary
      ) {
        return rec;
      }
      return {
        ...rec,
        customerPhone: finalPhone,
        createdAtMs: effectiveCreatedAtMs,
        vendorFileNames: nextVendorFiles,
        itemsSummary: matchedItemsSummary ?? rec.itemsSummary,
      };
    });

    return enriched.sort((a, b) => {
      const diff = (b.createdAtMs || 0) - (a.createdAtMs || 0);
      if (diff !== 0) return diff;
      return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
    });
  }, [syncedRecords, webBookingsList, publicInvoicesItemsMap, cloudTombstoneVersion]);

  // Silently heal any Firestore reconciliations doc whose createdAt was wrongly stamped on re-sync
  // by saving the authentic original Admin Portal booking timestamp into `vendorFileNames` (`booked_at:...`)
  useEffect(() => {
    if (!billAdminUid || isBillEmailUnverified || syncedRecords.length === 0 || webBookingsList.length === 0) return;

    const webCreatedByCode = new Map<string, number>();
    for (const b of webBookingsList) {
      const norm = normalizeBookingSyncKey(b.bookingCode);
      const ms = parseFlexibleTimestampMs(b.createdAt);
      if (norm && ms > Date.UTC(2020, 0, 1)) {
        webCreatedByCode.set(norm, ms);
      }
    }

    for (const raw of syncedRecords) {
      if (healedRecIdsRef.current.has(raw.id)) continue;
      const norm = normalizeBookingSyncKey(raw.receiptNumber);
      const authenticWebMs = norm ? webCreatedByCode.get(norm) || 0 : 0;
      if (!authenticWebMs) continue;

      const hasBookedAtMarker = (raw.vendorFileNames || []).some(
        (entry) => typeof entry === 'string' && entry.startsWith('booked_at:')
      );
      if (
        !hasBookedAtMarker &&
        Math.abs((raw.createdAtMs || 0) - authenticWebMs) > 60 * 60 * 1000
      ) {
        healedRecIdsRef.current.add(raw.id);
        void healReconciliationCreatedAt(raw.id, authenticWebMs, raw.vendorFileNames);
      }
    }
  }, [billAdminUid, isBillEmailUnverified, syncedRecords, webBookingsList]);

  const unsettledVendorCount = useMemo(
    () => enrichedSyncedRecords.filter((r) => r.bookingStatus !== 'cancelled' && !r.vendorSettled).length,
    [enrichedSyncedRecords]
  );
  const urgentReminderCount = useMemo(
    () => countUrgentReminders(enrichedSyncedRecords),
    [enrichedSyncedRecords]
  );

  const totals = useMemo(() => computeKwitansiTotals(formData), [formData]);
  const displayTerbilang = useMemo(() => {
    return formData.customTerbilang.trim() || formatAmountInWords(totals.paidAmount, formData.language);
  }, [formData.customTerbilang, formData.language, totals.paidAmount]);

  const isPicnicMainSelected = calcState.selectedPackageKey.startsWith('picnic:');
  const isPrivateSurabaya = calcState.selectedPackageKey === 'private-jeep-surabaya';
  const isTrailPackage = calcState.selectedPackageKey === 'sewa-trail-sukapura';
  const highSeasonInfo = useMemo(() => checkIsHighSeason(formData.tripDate), [formData.tripDate]);

  // Exact Home-Page Booking Calculator schedule (strictly from scheduleHelper.ts & packagesData.ts)
  const resolvedCalcStartCity = useMemo(() => {
    if (calcState.selectedPackageKey === 'open-trip-malang') {
      return calcState.openTripStartCity;
    }
    if (calcState.selectedPackageKey.startsWith('picnic:')) {
      return 'all';
    }
    const matchedPkg = TOUR_PACKAGES.find((p) => p.id === calcState.selectedPackageKey);
    return matchedPkg?.startCity || 'malang';
  }, [calcState.selectedPackageKey, calcState.openTripStartCity]);

  const kwitansiTripSchedule = useMemo(
    () =>
      calculateBromoTripSchedule(
        formData.tripDate,
        {
          startCity: resolvedCalcStartCity,
          packageId: calcState.selectedPackageKey,
          pickupAddress: formData.pickupLocation,
          pickupAreaExtra: calcState.longJeepPickupExtra,
          tripTimeMode: formData.tripDateType,
        },
        formData.language
      ),
    [
      formData.tripDate,
      formData.pickupLocation,
      formData.tripDateType,
      formData.language,
      resolvedCalcStartCity,
      calcState.selectedPackageKey,
      calcState.longJeepPickupExtra,
    ]
  );

  const kwitansiTripScheduleId = useMemo(
    () =>
      calculateBromoTripSchedule(
        formData.tripDate,
        {
          startCity: resolvedCalcStartCity,
          packageId: calcState.selectedPackageKey,
          pickupAddress: formData.pickupLocation,
          pickupAreaExtra: calcState.longJeepPickupExtra,
          tripTimeMode: formData.tripDateType,
        },
        'id'
      ),
    [
      formData.tripDate,
      formData.pickupLocation,
      formData.tripDateType,
      resolvedCalcStartCity,
      calcState.selectedPackageKey,
      calcState.longJeepPickupExtra,
    ]
  );

  const defaultTripTimeForBill = useMemo(() => {
    const rawTime = kwitansiTripScheduleId.pickupTime;
    if (!rawTime) return '';
    if (formData.tripDateType === 'panorama') {
      return `${rawTime} (Panorama)`;
    }
    if (isTrailPackage || isPicnicMainSelected) {
      return rawTime;
    }
    const isPrevNight = Boolean(
      kwitansiTripScheduleId.pickupDateStr &&
        kwitansiTripScheduleId.sunriseDateStr &&
        kwitansiTripScheduleId.pickupDateStr !== kwitansiTripScheduleId.sunriseDateStr
    );
    return isPrevNight ? `${rawTime} (Malam H-1)` : `${rawTime} (Dini Hari)`;
  }, [kwitansiTripScheduleId, formData.tripDateType, isTrailPackage, isPicnicMainSelected]);

  const effectiveTripTime = useMemo(
    () => tripTimeCustom.trim() || defaultTripTimeForBill,
    [tripTimeCustom, defaultTripTimeForBill]
  );

  const isPrevNightPickup = Boolean(
    kwitansiTripSchedule.pickupDateStr &&
      kwitansiTripSchedule.sunriseDateStr &&
      kwitansiTripSchedule.pickupDateStr !== kwitansiTripSchedule.sunriseDateStr
  );

  const departureScheduleDisplay = useMemo(() => {
    const timeText = tripTimeCustom.trim() || kwitansiTripSchedule.pickupTime;
    if (!formData.tripDate) return timeText;
    if (kwitansiTripSchedule.pickupDateFormatted && timeText) {
      if (isPrevNightPickup) {
        const suffix =
          formData.language === 'zh'
            ? '（前一晚）'
            : formData.language === 'en'
            ? '(Night Before)'
            : '(Malam H-1)';
        return `${kwitansiTripSchedule.pickupDateFormatted} — ${timeText} ${suffix}`;
      }
      return `${kwitansiTripSchedule.pickupDateFormatted} — ${timeText}`;
    }
    return timeText;
  }, [
    formData.tripDate,
    formData.language,
    tripTimeCustom,
    kwitansiTripSchedule.pickupDateFormatted,
    kwitansiTripSchedule.pickupTime,
    isPrevNightPickup,
  ]);

  const activeSignaturePath = useMemo(
    () => getAdminSignaturePath(formData.adminKey),
    [formData.adminKey]
  );

  const securityStampDataUrl = useMemo(
    () =>
      createSecurityStampDataUrl({
        receiptNumber: formData.receiptNumber,
        receiptDate: formData.receiptDate,
        customerName: formData.customerName,
        paidAmount: totals.paidAmount,
        status: formData.status,
        adminKey: formData.adminKey,
        language: formData.language,
      }),
    [
      formData.receiptNumber,
      formData.receiptDate,
      formData.customerName,
      totals.paidAmount,
      formData.status,
      formData.adminKey,
      formData.language,
    ]
  );

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim()) {
      setAuthError('Masukkan password untuk mengakses halaman kwitansi.');
      return;
    }

    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const response = await fetch('/api/auth/kwitansi-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const result = await response.json().catch(() => null);

      if (!response.ok || !result?.authenticated || !result?.token) {
        setAuthError(result?.message || 'Password salah. Akses ditolak.');
        return;
      }

      setAuthToken(result.token);
      setPasswordInput('');
      setAuthError(null);
    } catch {
      setAuthError('Gagal terhubung ke server verifikasi. Coba lagi.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleRequestOwnerUnlock = (reason?: string, onUnlocked?: () => void) => {
    setOwnerAuthError(null);
    setOwnerUnlockReason(reason || null);
    pendingOwnerActionRef.current = onUnlocked || null;
    setShowOwnerUnlockModal(true);
  };

  const handleCloseOwnerUnlockModal = () => {
    setShowOwnerUnlockModal(false);
    setOwnerUnlockReason(null);
    setOwnerAuthError(null);
    pendingOwnerActionRef.current = null;
  };

  const handleOwnerFinanceLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerPasswordInput.trim()) {
      setOwnerAuthError('Masukkan password pembukuan owner terlebih dahulu.');
      return;
    }

    setIsAuthenticatingOwner(true);
    setOwnerAuthError(null);
    try {
      const response = await fetch('/api/auth/finance-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: ownerPasswordInput }),
      });
      const result = await response.json().catch(() => null);

      if (!response.ok || !result?.authenticated || !result?.token) {
        setOwnerAuthError(result?.message || 'Password pembukuan salah. Akses Owner ditolak.');
        return;
      }

      setOwnerFinanceToken(result.token);
      setOwnerPasswordInput('');
      setOwnerAuthError(null);
      setShowOwnerUnlockModal(false);
      setOwnerUnlockReason(null);
      const pendingAction = pendingOwnerActionRef.current;
      pendingOwnerActionRef.current = null;
      if (pendingAction) {
        pendingAction();
      }
      setExportFeedback({
        type: 'success',
        text: 'Mode Owner aktif — Harga Setor, No. WA Vendor, Edit Vendor, WA Vendor, Pengingat WA, Setoran Vendor & Pembukuan terbuka.',
      });
    } catch {
      setOwnerAuthError('Gagal terhubung ke server verifikasi. Coba lagi.');
    } finally {
      setIsAuthenticatingOwner(false);
    }
  };

  const handleLockOwnerFinance = () => {
    setOwnerFinanceToken(null);
    setOwnerPasswordInput('');
    setOwnerAuthError(null);
    setOwnerUnlockReason(null);
    pendingOwnerActionRef.current = null;
    setShowOwnerUnlockModal(false);
    if (activeTab === 'vendor' || activeTab === 'reminder' || activeTab === 'accounting') {
      setActiveTab('kwitansi');
    }
    setExportFeedback({
      type: 'success',
      text: 'Harga Setor, No. WA Vendor, Edit Vendor, WA Vendor & Pembukuan dikunci kembali (Mode Admin).',
    });
  };

  const handleLockPage = async () => {
    setAuthToken(null);
    setPasswordInput('');
    setAuthError(null);
    setOwnerFinanceToken(null);
    setOwnerPasswordInput('');
    setOwnerAuthError(null);
    setOwnerUnlockReason(null);
    pendingOwnerActionRef.current = null;
    setShowOwnerUnlockModal(false);
    setActiveTab('kwitansi');
    if (billAdminUser) {
      try {
        await signOutBillAdmin();
      } catch {
        // ignore sign-out error
      }
    }
  };

  const syncPaidByStatus = (next: KwitansiData): KwitansiData => {
    const nextTotals = computeKwitansiTotals(next);
    if (next.status === 'LUNAS') {
      return { ...next, paidAmount: nextTotals.grandTotal };
    }
    if (next.status === 'DP') {
      return { ...next, paidAmount: Math.round(nextTotals.grandTotal * 0.3) };
    }
    return next;
  };

  const applyCalculatorUpdate = (
    updater: (prev: CalculatorState) => CalculatorState,
    overrideTripDate?: string,
    overrideTripDateType?: TripDateType,
    overridePickup?: string
  ) => {
    setCalcState((prevCalc) => {
      const nextCalc = updater(prevCalc);
      setFormData((prevForm) => {
        const targetDate = overrideTripDate ?? prevForm.tripDate;
        const targetDateType = overrideTripDateType ?? prevForm.tripDateType;
        const customRows = prevForm.items.filter((i) => i.source === 'custom');
        const nextItems = buildCalculatedItems(nextCalc, targetDate, targetDateType, customRows);
        const nextForm: KwitansiData = {
          ...prevForm,
          tripDate: targetDate,
          tripDateType: targetDateType,
          pickupLocation: overridePickup !== undefined ? overridePickup : prevForm.pickupLocation,
          items: nextItems,
        };
        return syncPaidByStatus(nextForm);
      });
      return nextCalc;
    });
  };

  const handleSelectPackage = (newKey: string) => {
    const defaultTitle = getDefaultPackageTitle(newKey);
    let suggestedPickup: string | undefined = undefined;
    if (newKey.startsWith('picnic:')) {
      suggestedPickup = 'Savana / Kaldera Gunung Bromo';
    } else {
      const found = TOUR_SELECT_OPTIONS.find((p) => p.id === newKey);
      if (found) suggestedPickup = found.startLocationName;
    }

    applyCalculatorUpdate(
      (prev) => ({
        ...prev,
        selectedPackageKey: newKey,
        customPackageTitle: defaultTitle,
        paxCount: newKey.startsWith('picnic:') ? Math.max(4, prev.paxCount) : Math.max(1, prev.paxCount),
        addonPicnicEnabled: newKey.startsWith('picnic:') ? false : prev.addonPicnicEnabled,
        addonPhotographerEnabled: newKey === 'private-jeep-surabaya' ? false : prev.addonPhotographerEnabled,
      }),
      undefined,
      undefined,
      suggestedPickup
    );
  };

  const handleEditPackageTitleOnly = (newTitle: string) => {
    setCalcState((prev) => ({ ...prev, customPackageTitle: newTitle }));
    setFormData((prev) => {
      const modeSuffix = prev.tripDateType === 'panorama' ? 'Panorama' : 'Sunrise';
      const updatedItems = prev.items.map((item) => {
        if (item.source !== 'package') return item;
        const cleanTitle = newTitle.trim() || getDefaultPackageTitle(calcState.selectedPackageKey);
        // Replace only the package title prefix while keeping unitPrice & qty untouched
        const parenIdx = item.description.indexOf(' (');
        const dashIdx = item.description.indexOf(` — ${modeSuffix}`);
        if (dashIdx !== -1) {
          return { ...item, description: `${cleanTitle}${item.description.slice(dashIdx)}` };
        }
        if (parenIdx !== -1) {
          return { ...item, description: `${cleanTitle}${item.description.slice(parenIdx)}` };
        }
        return { ...item, description: cleanTitle };
      });
      return { ...prev, items: updatedItems };
    });
  };

  const handleTripDateChange = (newDate: string) => {
    const hs = checkIsHighSeason(newDate);
    applyCalculatorUpdate((prev) => ({ ...prev, isHighSeason: hs.isHighSeason }), newDate, undefined);
  };

  const handleTripDateTypeChange = (newType: TripDateType) => {
    applyCalculatorUpdate((prev) => prev, undefined, newType);
  };

  const handleStatusChange = (status: KwitansiStatus) => {
    setFormData((prev) => {
      const nextTotals = computeKwitansiTotals(prev);
      let nextPaid = prev.paidAmount;
      if (status === 'LUNAS') {
        nextPaid = nextTotals.grandTotal;
      } else if (status === 'DP') {
        nextPaid = Math.round(nextTotals.grandTotal * 0.3);
      }
      return { ...prev, status, paidAmount: nextPaid };
    });
  };

  const handleOutputLanguageChange = (nextLang: KwitansiLang) => {
    setFormData((prev) => {
      if (prev.language === nextLang) return prev;
      const defaultNotesAll = Object.values(KWITANSI_LABELS).map((l) => l.defaultNote.trim());
      const trimmedNote = prev.notes.trim();
      const shouldUpdateNote = !trimmedNote || defaultNotesAll.includes(trimmedNote);

      // If paymentMethod matches any preset across languages, update to matching preset in nextLang
      let nextPaymentMethod = prev.paymentMethod;
      const langs: KwitansiLang[] = ['id', 'en', 'zh'];
      for (const lg of langs) {
        const matched = KWITANSI_PAYMENT_PRESETS[lg].find((p) => p.value === prev.paymentMethod);
        if (matched) {
          const translated = KWITANSI_PAYMENT_PRESETS[nextLang].find((p) => p.id === matched.id);
          if (translated) nextPaymentMethod = translated.value;
          break;
        }
      }

      return {
        ...prev,
        language: nextLang,
        paymentMethod: nextPaymentMethod,
        notes: shouldUpdateNote ? KWITANSI_LABELS[nextLang].defaultNote : prev.notes,
      };
    });
  };

  const handleItemChange = (id: string, field: 'description' | 'qty' | 'unitPrice', value: string | number) => {
    setFormData((prev) => {
      const updatedItems = prev.items.map((item) => {
        if (item.id !== id) return item;
        if (field === 'description') {
          return { ...item, description: String(value) };
        }
        const num = typeof value === 'number' ? value : parseNumericInput(value);
        return { ...item, [field]: num };
      });
      const next = { ...prev, items: updatedItems };
      if (next.status === 'LUNAS') {
        return { ...next, paidAmount: computeKwitansiTotals(next).grandTotal };
      }
      return next;
    });
  };

  const handleAddCustomItem = () => {
    const newItem: KwitansiItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      description: '',
      qty: 1,
      unitPrice: 0,
      source: 'custom',
    };
    setFormData((prev) => {
      const next = { ...prev, items: [...prev.items, newItem] };
      if (next.status === 'LUNAS') {
        return { ...next, paidAmount: computeKwitansiTotals(next).grandTotal };
      }
      return next;
    });
  };

  const handleRemoveItem = (id: string) => {
    setFormData((prev) => {
      if (prev.items.length <= 1) return prev;
      const filtered = prev.items.filter((item) => item.id !== id);
      const next = { ...prev, items: filtered };
      if (next.status === 'LUNAS') {
        return { ...next, paidAmount: computeKwitansiTotals(next).grandTotal };
      }
      return next;
    });
  };

  const handleResetForm = () => {
    const freshCalc = createInitialCalculator();
    setCalcState(freshCalc);
    setFormData(createInitialData(freshCalc));
    setVendorName('');
    setCalendarVendorNote('');
    setVendorMode('lump_sum');
    setVendorLumpSum(0);
    setPaymentSchemeChoice('auto');
    setTripTimeCustom('');
    setActiveSyncMeta(null);
    setLivePublicInvoice(null);
    setExportFeedback(null);
    setBillError(null);
  };

  const handleBillGoogleSignIn = async () => {
    setIsSigningInBill(true);
    setBillError(null);
    try {
      const res = await signInBillAdminWithGoogle();
      // Immediately bridge the Google OAuth token into Website Bookings Firebase Auth
      // so web bookings -> Kwitansi 2-way sync works automatically on wisatabromo.co too!
      if (res.accessToken) {
        await bridgeWebFirebaseAuthWithGoogleToken(res.accessToken);
      }
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Gagal login Google Admin.');
    } finally {
      setIsSigningInBill(false);
    }
  };

  const handleConnectWebBookingSync = async () => {
    setIsConnectingWebBookingSync(true);
    setBillError(null);
    try {
      // First try silent token bridge if Google Workspace token is already active in memory
      if (workspaceAccessToken) {
        const bridged = await bridgeWebFirebaseAuthWithGoogleToken(workspaceAccessToken);
        if (bridged) {
          setExportFeedback({
            type: 'success',
            text: 'Sinkronisasi 2 arah dengan Booking Website berhasil diaktifkan!',
          });
          return;
        }
      }
      const res = await loginAdminWithGoogle();
      if (res.success && res.firebaseAuthConnected) {
        setExportFeedback({
          type: 'success',
          text: 'Sinkronisasi 2 arah dengan Booking Website berhasil diaktifkan!',
        });
      } else {
        setBillError(
          res.error ||
            'Gagal mengaktifkan sinkronisasi Booking Website. Pastikan domain wisatabromo.co terdaftar di Authorized Domains Firebase.'
        );
      }
    } catch (err) {
      setBillError(
        err instanceof Error ? err.message : 'Gagal menghubungkan sinkronisasi Booking Website.'
      );
    } finally {
      setIsConnectingWebBookingSync(false);
    }
  };

  const handleBillPasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = billEmailInput.trim() || BILL_ADMIN_EMAIL;
    if (!billPasswordInput.trim()) {
      setBillError(`Masukkan password admin untuk ${cleanEmail}.`);
      return;
    }
    setIsSigningInBillPass(true);
    setBillError(null);
    try {
      const rawPassword = billPasswordInput;
      await signInBillAdminWithPassword(rawPassword, cleanEmail);
      void trySilentWebAuthWithPassword(cleanEmail, rawPassword);
      setBillPasswordInput('');
      setExportFeedback({
        type: 'success',
        text: `Berhasil terhubung ke pembukuan (${cleanEmail}) via Email & Password tanpa popup Google.`,
      });
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Gagal login dengan Email & Password.');
    } finally {
      setIsSigningInBillPass(false);
    }
  };

  const handleSendBillPasswordReset = async () => {
    const cleanEmail = billEmailInput.trim() || BILL_ADMIN_EMAIL;
    setIsSendingBillReset(true);
    setBillError(null);
    try {
      await sendBillAdminPasswordResetEmail(cleanEmail);
      setExportFeedback({
        type: 'success',
        text: `Link atur/reset password telah dikirim ke ${cleanEmail}. Cek kotak masuk / spam email tersebut.`,
      });
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Gagal mengirim email reset password.');
    } finally {
      setIsSendingBillReset(false);
    }
  };

  const handleSendBillEmailVerification = async () => {
    setIsSendingBillVerify(true);
    setBillError(null);
    try {
      await sendBillAdminVerificationEmail();
      setExportFeedback({
        type: 'success',
        text: `Email verifikasi telah dikirim ke ${billAdminUser?.email || BILL_ADMIN_EMAIL}. Buka kotak masuk / spam, klik link verifikasi, lalu muat ulang halaman atau login ulang dengan Google.`,
      });
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Gagal mengirim email verifikasi.');
    } finally {
      setIsSendingBillVerify(false);
    }
  };

  const handleSetBillAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBillSetupError(null);
    const clean = billSetupPassword.trim();
    if (clean.length < 6) {
      setBillSetupError('Password minimal 6 karakter.');
      return;
    }
    if (clean !== billSetupConfirm.trim()) {
      setBillSetupError('Konfirmasi password tidak sama.');
      return;
    }
    setIsSettingBillPass(true);
    try {
      await setOrLinkBillAdminPassword(clean);
      setBillSetupPassword('');
      setBillSetupConfirm('');
      setShowBillSetupModal(false);
      setExportFeedback({
        type: 'success',
        text: `Password login admin (${BILL_ADMIN_EMAIL}) berhasil diaktifkan! Sekarang HP lain bisa masuk tanpa popup Google.`,
      });
    } catch (err) {
      setBillSetupError(err instanceof Error ? err.message : 'Gagal menyimpan password admin.');
    } finally {
      setIsSettingBillPass(false);
    }
  };

  const handleConnectGoogleWorkspace = async (): Promise<string | null> => {
    setIsConnectingWorkspace(true);
    setBillError(null);
    try {
      const { accessToken } = await connectGoogleWorkspaceWithConsent();
      if (accessToken) {
        void bridgeWebFirebaseAuthWithGoogleToken(accessToken);
      }
      setExportFeedback({
        type: 'success',
        text: 'Google Sheets & Google Calendar berhasil terhubung untuk sesi ini.',
      });
      return accessToken;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menghubungkan Google Sheets & Calendar. Pastikan pop-up browser diizinkan.';
      setBillError(msg);
      setExportFeedback({ type: 'error', text: msg });
      return null;
    } finally {
      setIsConnectingWorkspace(false);
    }
  };

  const handleBillGoogleSignOut = async () => {
    try {
      await signOutBillAdmin();
      setActiveSyncMeta(null);
      setLivePublicInvoice(null);
    } catch {
      // ignore sign-out error
    }
  };

  const requiredFieldsMissing = useMemo(() => {
    const missing: string[] = [];
    if (formData.customerName.trim().length < 2) {
      missing.push('Nama Customer');
    }
    const waDigits = (formData.customerPhone || '').replace(/\D/g, '');
    if (waDigits.length < 8) {
      missing.push('No. WhatsApp Customer');
    }
    if (!formData.tripDate?.trim()) {
      missing.push(
        formData.tripDateType === 'panorama' ? 'Tanggal Panorama' : 'Tanggal Sunrise'
      );
    }
    if (formData.pickupLocation.trim().length < 3) {
      missing.push('Lokasi Penjemputan');
    }
    if (formData.items.length === 0 || totals.grandTotal <= 0) {
      missing.push('Minimal 1 Item / Total Tagihan > Rp 0');
    }
    if ((formData.status === 'DP' || formData.status === 'CICILAN') && totals.paidAmount <= 0) {
      missing.push('Nominal DP / Cicilan Diterima');
    }
    return missing;
  }, [
    formData.customerName,
    formData.customerPhone,
    formData.tripDate,
    formData.tripDateType,
    formData.pickupLocation,
    formData.items.length,
    formData.status,
    totals.grandTotal,
    totals.paidAmount,
  ]);

  const handleSaveToBill = async (silentOnAlreadySynced = false): Promise<string | null> => {
    if (!billAdminUser) {
      if (!silentOnAlreadySynced) {
        setBillError(`Silakan login Google Admin (${BILL_ADMIN_EMAIL}) terlebih dahulu.`);
      }
      return null;
    }

    if (requiredFieldsMissing.length > 0) {
      if (!silentOnAlreadySynced) {
        const msg = `Tidak bisa menyimpan kwitansi kosong. Lengkapi kolom wajib: ${requiredFieldsMissing.join(', ')}.`;
        setBillError(msg);
        setExportFeedback({ type: 'error', text: msg });
      }
      return null;
    }

    setIsSyncingBill(true);
    setBillError(null);
    try {
      const packageTitle =
        calcState.customPackageTitle.trim() || getDefaultPackageTitle(calcState.selectedPackageKey);
      const totalPax = Math.max(1, (Number(calcState.paxCount) || 1) + (Number(calcState.wnaCount) || 0));
      const matchedPicnicPkg = isPicnicMainSelected
        ? PICNIC_PACKAGES.find((p) => p.id === calcState.selectedPackageKey.replace('picnic:', ''))
        : undefined;
      const picnicEncodedNotes = isPicnicMainSelected
        ? encodePicnicNotesTag(
            {
              paket: matchedPicnicPkg?.name || packageTitle,
              makanan: calcState.picnicMenuMakanan.trim(),
              snack: calcState.picnicMenuSnack.trim(),
              dessert: calcState.picnicMenuDessert.trim(),
              minuman: calcState.picnicMenuMinuman.trim(),
              decor: calcState.picnicDecorationColor || 'Coklat Putih',
              lokasi: normalizePicnicLocationLabel(
                PICNIC_LOCATIONS.find((l) => l.id === calcState.picnicLocationId)?.name || formData.pickupLocation
              ),
              jam: calcState.picnicBreakfastTime || '07:00',
            },
            formData.notes
          )
        : formData.notes;

      const existingEditingRec = syncedRecords.find(
        (r) => r.id === activeSyncMeta?.reconciliationId
      );
      const existingOriginalMs = existingEditingRec
        ? getBookingDateInfo(existingEditingRec).ms
        : 0;

      const result = await saveKwitansiToBill({
        formData: {
          ...formData,
          notes: picnicEncodedNotes,
          departureScheduleText: departureScheduleDisplay,
        },
        packageTitle,
        packageId: calcState.selectedPackageKey,
        startCity: isPicnicMainSelected ? 'piknik' : resolvedCalcStartCity,
        pickupAreaExtra: calcState.longJeepPickupExtra,
        paxCount: totalPax,
        vendorName,
        vendorMode,
        vendorLumpSum,
        paymentSchemeOverride: paymentSchemeChoice === 'auto' ? undefined : paymentSchemeChoice,
        tripTimeOverride: isPicnicMainSelected
          ? calcState.picnicBreakfastTime || '07:00'
          : effectiveTripTime || undefined,
        existingReconciliationId: activeSyncMeta?.reconciliationId ?? null,
        existingPublicInvoiceCode: activeSyncMeta?.publicInvoiceCode ?? null,
        existingVendorFileNames: existingEditingRec?.vendorFileNames ?? [],
        originalCreatedAtIso:
          existingOriginalMs > 0 ? new Date(existingOriginalMs).toISOString() : undefined,
      });

      setActiveSyncMeta({
        reconciliationId: result.reconciliationId,
        publicInvoiceCode: result.publicInvoiceCode,
      });
      setFormData((prev) => ({
        ...prev,
        publicInvoiceCode: result.publicInvoiceCode,
      }));
      if (result.itemsSummary.length > 0) {
        const normSavedKey = normalizeBookingSyncKey(result.record.receiptNumber);
        setPublicInvoicesItemsMap((prev) => ({
          ...prev,
          [result.reconciliationId]: result.itemsSummary,
          [result.publicInvoiceCode]: result.itemsSummary,
          ...(normSavedKey ? { [`receipt:${normSavedKey}`]: result.itemsSummary } : {}),
        }));
      }

      // Clear any prior tombstone if this receipt number is intentionally created/saved again
      removeBookingDeletedTombstone(result.record.receiptNumber);

      const resolvedSavedMs = getBookingDateInfo(result.record).ms;
      const savedExtras = extractVendorBriefingExtras(result.record);

      // Best-effort reverse sync to Dashboard Admin Booking (DP_SUBMITTED / VERIFIED)
      void syncKwitansiToAdminBooking({
        receiptNumber: result.record.receiptNumber,
        customerName: result.record.customerName,
        customerPhone: result.record.customerPhone,
        customerEmail: formData.customerEmail,
        packageTitle,
        packageId: calcState.selectedPackageKey,
        startCity: resolvedCalcStartCity,
        tripDate: result.record.tripDate,
        tripDateType: formData.tripDateType,
        pickupAddress: result.record.tripOrigin,
        paxCount: totalPax,
        wnaCount: savedExtras.wnaCount,
        includeDocumentation: savedExtras.hasDocumentation,
        photographerCount: savedExtras.photographerCount,
        includeDrone: savedExtras.droneCount > 0,
        droneCount: savedExtras.droneCount,
        grandTotal: result.record.totalCustomer,
        paidAmount: result.record.dpPaidAmount,
        isPaidOff: Boolean(result.record.customerPaidOff),
        paymentMethod: formData.paymentMethod,
        notes: formData.notes,
        createdAt: resolvedSavedMs > 0 ? new Date(resolvedSavedMs).toISOString() : undefined,
        vendorFileNames: result.record.vendorFileNames,
      });

      // Best-effort background Google Sheets refresh when linked & connected
      const linkedSheetId = loadSavedSpreadsheetId();
      if (workspaceAccessToken && linkedSheetId) {
        const mergedForSheet = [
          result.record,
          ...syncedRecordsRef.current.filter((r) => r.id !== result.record.id),
        ];
        void syncAccountingToGoogleSheets(
          linkedSheetId,
          mergedForSheet,
          expensesRef.current,
          workspaceAccessToken
        ).catch(() => {
          // Keep save successful if Sheets token expired
        });
      }

      if (!silentOnAlreadySynced) {
        // Auto-sync to Google Calendar when Google Workspace token is active
        if (workspaceAccessToken && result.record.tripDate) {
          try {
            const calRes = await syncTripToGoogleCalendar(result.record, {
              accessToken: workspaceAccessToken,
              itemsSummary: result.itemsSummary,
              scheduleOverride: {
                packageId: calcState.selectedPackageKey,
                startCity: resolvedCalcStartCity,
                pickupAreaExtra: calcState.longJeepPickupExtra,
                tripTimeMode: formData.tripDateType,
              },
              calendarVendorNote: calendarVendorNote.trim() || undefined,
            });
            setExportFeedback({
              type: 'success',
              text: `Kwitansi tersimpan ke pembukuan (${result.publicInvoiceCode}) & otomatis ${
                calRes.action === 'updated' ? 'diperbarui' : 'ditambahkan'
              } di Google Calendar${linkedSheetId ? ' + Sheets' : ''}.`,
            });
          } catch (calErr) {
            setExportFeedback({
              type: 'success',
              text: `Kwitansi tersimpan ke pembukuan (${result.publicInvoiceCode}). Sinkron Calendar dilewati: ${
                calErr instanceof Error ? calErr.message : 'hubungkan ulang Google Workspace.'
              }`,
            });
          }
        } else {
          setExportFeedback({
            type: 'success',
            text: `Kwitansi berhasil disinkronkan ke pembukuan (Kode Publik: ${result.publicInvoiceCode}).`,
          });
        }
      }
      return result.publicInvoiceCode;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan ke database pembukuan.';
      setBillError(msg);
      return null;
    } finally {
      setIsSyncingBill(false);
    }
  };

  const handleSyncCurrentKwitansiToCalendar = async () => {
    if (!billAdminUser) {
      setBillError(`Silakan login Google Admin (${BILL_ADMIN_EMAIL}) terlebih dahulu.`);
      return;
    }
    if (requiredFieldsMissing.length > 0) {
      const msg = `Tidak bisa sinkron ke Google Calendar. Lengkapi kolom wajib terlebih dahulu: ${requiredFieldsMissing.join(', ')}.`;
      setBillError(msg);
      setExportFeedback({ type: 'error', text: msg });
      return;
    }

    setIsSyncingCurrentCalendar(true);
    setBillError(null);
    setExportFeedback(null);

    try {
      const token = workspaceAccessToken;
      if (!token) {
        const msg =
          'Token Google Sheets & Calendar belum tersedia di sesi ini. Klik tombol "Hubungkan Google Sheets & Calendar" terlebih dahulu untuk memicu login Google sekali.';
        setBillError(msg);
        setExportFeedback({ type: 'error', text: msg });
        return;
      }

      const packageTitle =
        calcState.customPackageTitle.trim() || getDefaultPackageTitle(calcState.selectedPackageKey);
      const totalPax = Math.max(1, (Number(calcState.paxCount) || 1) + (Number(calcState.wnaCount) || 0));

      const matchedPicnicPkgCal = isPicnicMainSelected
        ? PICNIC_PACKAGES.find((p) => p.id === calcState.selectedPackageKey.replace('picnic:', ''))
        : undefined;
      const picnicEncodedNotesCal = isPicnicMainSelected
        ? encodePicnicNotesTag(
            {
              paket: matchedPicnicPkgCal?.name || packageTitle,
              makanan: calcState.picnicMenuMakanan.trim(),
              snack: calcState.picnicMenuSnack.trim(),
              dessert: calcState.picnicMenuDessert.trim(),
              minuman: calcState.picnicMenuMinuman.trim(),
              decor: calcState.picnicDecorationColor || 'Coklat Putih',
              lokasi: normalizePicnicLocationLabel(
                PICNIC_LOCATIONS.find((l) => l.id === calcState.picnicLocationId)?.name || formData.pickupLocation
              ),
              jam: calcState.picnicBreakfastTime || '07:00',
            },
            formData.notes
          )
        : formData.notes;

      const existingCalRec = syncedRecords.find(
        (r) => r.id === activeSyncMeta?.reconciliationId
      );
      const existingCalMs = existingCalRec ? getBookingDateInfo(existingCalRec).ms : 0;

      // Save to Pembukuan first so Kwitansi, Pembukuan, Link Publik & Google Calendar are 100% integral
      const saved = await saveKwitansiToBill({
        formData: {
          ...formData,
          notes: picnicEncodedNotesCal,
          departureScheduleText: departureScheduleDisplay,
        },
        packageTitle,
        packageId: calcState.selectedPackageKey,
        startCity: isPicnicMainSelected ? 'piknik' : resolvedCalcStartCity,
        pickupAreaExtra: calcState.longJeepPickupExtra,
        paxCount: totalPax,
        vendorName,
        vendorMode,
        vendorLumpSum,
        paymentSchemeOverride: paymentSchemeChoice === 'auto' ? undefined : paymentSchemeChoice,
        tripTimeOverride: isPicnicMainSelected
          ? calcState.picnicBreakfastTime || '07:00'
          : effectiveTripTime || undefined,
        existingReconciliationId: activeSyncMeta?.reconciliationId ?? null,
        existingPublicInvoiceCode: activeSyncMeta?.publicInvoiceCode ?? null,
        existingVendorFileNames: existingCalRec?.vendorFileNames ?? [],
        originalCreatedAtIso:
          existingCalMs > 0 ? new Date(existingCalMs).toISOString() : undefined,
      });

      setActiveSyncMeta({
        reconciliationId: saved.reconciliationId,
        publicInvoiceCode: saved.publicInvoiceCode,
      });
      setFormData((prev) => ({
        ...prev,
        publicInvoiceCode: saved.publicInvoiceCode,
      }));
      if (saved.itemsSummary.length > 0) {
        const normSavedCalKey = normalizeBookingSyncKey(saved.record.receiptNumber);
        setPublicInvoicesItemsMap((prev) => ({
          ...prev,
          [saved.reconciliationId]: saved.itemsSummary,
          [saved.publicInvoiceCode]: saved.itemsSummary,
          ...(normSavedCalKey ? { [`receipt:${normSavedCalKey}`]: saved.itemsSummary } : {}),
        }));
      }

      // Clear any prior tombstone if this receipt number is intentionally created/saved again
      removeBookingDeletedTombstone(saved.record.receiptNumber);

      const resolvedSavedCalMs = getBookingDateInfo(saved.record).ms;
      const savedCalExtras = extractVendorBriefingExtras(saved.record);

      // Best-effort reverse sync to Dashboard Admin Booking (DP_SUBMITTED / VERIFIED)
      void syncKwitansiToAdminBooking({
        receiptNumber: saved.record.receiptNumber,
        customerName: saved.record.customerName,
        customerPhone: saved.record.customerPhone,
        customerEmail: formData.customerEmail,
        packageTitle,
        packageId: calcState.selectedPackageKey,
        startCity: resolvedCalcStartCity,
        tripDate: saved.record.tripDate,
        tripDateType: formData.tripDateType,
        pickupAddress: saved.record.tripOrigin,
        paxCount: totalPax,
        wnaCount: savedCalExtras.wnaCount,
        includeDocumentation: savedCalExtras.hasDocumentation,
        photographerCount: savedCalExtras.photographerCount,
        includeDrone: savedCalExtras.droneCount > 0,
        droneCount: savedCalExtras.droneCount,
        grandTotal: saved.record.totalCustomer,
        paidAmount: saved.record.dpPaidAmount,
        isPaidOff: Boolean(saved.record.customerPaidOff),
        paymentMethod: formData.paymentMethod,
        notes: formData.notes,
        createdAt: resolvedSavedCalMs > 0 ? new Date(resolvedSavedCalMs).toISOString() : undefined,
        vendorFileNames: saved.record.vendorFileNames,
      });

      const calRes = await syncTripToGoogleCalendar(saved.record, {
        accessToken: token,
        itemsSummary: saved.itemsSummary,
        scheduleOverride: {
          packageId: calcState.selectedPackageKey,
          startCity: resolvedCalcStartCity,
          pickupAreaExtra: calcState.longJeepPickupExtra,
          tripTimeMode: formData.tripDateType,
        },
        calendarVendorNote: calendarVendorNote.trim() || undefined,
      });

      const linkedSheetIdCal = loadSavedSpreadsheetId();
      if (linkedSheetIdCal) {
        const mergedCalSheet = [
          saved.record,
          ...syncedRecordsRef.current.filter((r) => r.id !== saved.record.id),
        ];
        void syncAccountingToGoogleSheets(
          linkedSheetIdCal,
          mergedCalSheet,
          expensesRef.current,
          token
        ).catch(() => {
          // Non-fatal
        });
      }

      setExportFeedback({
        type: 'success',
        text: `Berhasil! Kwitansi ${saved.record.receiptNumber} (${
          departureScheduleDisplay || saved.record.tripTime
        }) telah ${
          calRes.action === 'updated' ? 'diperbarui' : 'dibuat'
        } di Google Calendar${linkedSheetIdCal ? ' & Google Sheets' : ''} sesuai jadwal paket & rincian pembayaran.`,
      });
    } catch (err) {
      if (isWorkspaceAuthError(err)) {
        const msg = `${err.message} Klik "Hubungkan Google Sheets & Calendar" lalu coba lagi.`;
        setBillError(msg);
        setExportFeedback({ type: 'error', text: msg });
      } else {
        const msg =
          err instanceof Error ? err.message : 'Gagal menyinkronkan kwitansi ke Google Calendar.';
        setBillError(msg);
        setExportFeedback({ type: 'error', text: msg });
      }
    } finally {
      setIsSyncingCurrentCalendar(false);
    }
  };

  const handleLoadSyncedRecord = (record: BillReconciliationRecord) => {
    const isPanorama = record.tripTime.toLowerCase().includes('panorama');
    const isPaid = Boolean(record.customerPaidOff);
    const derivedTotal = Math.max(0, record.totalCustomer);
    const derivedPaid = isPaid ? derivedTotal : Math.max(0, record.dpPaidAmount);
    const pkgTitle = record.title.includes(' - ')
      ? record.title.split(' - ').slice(0, -1).join(' - ')
      : record.title || 'Paket Wisata Bromo';

    setCalcState((prev) => ({
      ...prev,
      customPackageTitle: pkgTitle,
      paxCount: Math.max(1, record.paxCount || 1),
      wnaCount: 0,
    }));

    setFormData((prev) => ({
      ...prev,
      receiptNumber: record.receiptNumber || prev.receiptNumber,
      status: isPaid ? 'LUNAS' : 'DP',
      customerName: record.customerName || '',
      customerPhone: record.customerPhone || '',
      tripDateType: isPanorama ? 'panorama' : 'sunrise',
      tripDate: record.tripDate || prev.tripDate,
      pickupLocation: record.tripOrigin || prev.pickupLocation,
      items: [
        {
          id: `synced-${record.id}`,
          description: `${pkgTitle} (${record.paxCount || 1} Pax)`,
          qty: 1,
          unitPrice: derivedTotal + (record.discountAmount || 0),
          source: 'custom',
        },
      ],
      discount: record.discountAmount || 0,
      useManualTotal: false,
      manualTotal: derivedTotal,
      paidAmount: derivedPaid,
      paymentMethod:
        isPaid && (record.paidOffMethod || '').toLowerCase().includes('onsite')
          ? prev.language === 'zh'
            ? '现场现金 / 转账支付'
            : prev.language === 'en'
            ? 'Cash / Transfer On-Site'
            : 'Tunai/TF di Lapangan'
          : prev.paymentMethod,
      customTerbilang: '',
      notes: record.notes || prev.notes,
      paidOffAt: record.paidOffAt || '',
      bookingStatus: record.bookingStatus || 'active',
      rescheduleFromDate: record.rescheduleFromDate || '',
      cancelPolicy: record.cancelPolicy || 'none',
      refundAmount: record.refundAmount || 0,
      publicInvoiceCode: record.publicInvoiceCode || '',
    }));

    setVendorName(record.vendorName || '');
    setVendorMode(record.vendorMode === 'itemized' ? 'itemized' : 'lump_sum');
    setVendorLumpSum(Math.max(0, Number(record.vendorLumpSum || record.totalVendor || 0)));
    setPaymentSchemeChoice(record.paymentScheme === 'full_to_us' ? 'full_to_us' : 'dp_onsite');
    setTripTimeCustom(record.tripTime || '');

    setActiveSyncMeta({
      reconciliationId: record.id,
      publicInvoiceCode: record.publicInvoiceCode || '',
    });
    setShowSyncedList(false);
    setActiveTab('kwitansi');
    setExportFeedback({
      type: 'success',
      text: `Kwitansi ${record.receiptNumber || record.customerName} dimuat dengan sinkronisasi real-time aktif.`,
    });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCopyPublicLink = async (code: string) => {
    const url = buildCanonicalPublicInvoiceUrl(code);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPublicLink(true);
      setTimeout(() => setCopiedPublicLink(false), 2200);
    } catch {
      setExportFeedback({ type: 'success', text: `Link publik: ${url}` });
    }
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    setExportFeedback(null);
    try {
      let syncedCode: string | null = activeSyncMeta?.publicInvoiceCode ?? null;
      if (billAdminUser && autoSyncOnDownload && !activeSyncMeta) {
        syncedCode = await handleSaveToBill(true);
      }
      await downloadKwitansiPDF(
        {
          ...formData,
          departureScheduleText: departureScheduleDisplay,
        },
        whiteLogoImg || '/wisatabromo-footer-logo.png',
        receiptRef.current
      );
      setExportFeedback({
        type: 'success',
        text: syncedCode
          ? `Kwitansi PDF diunduh & tersinkron ke pembukuan (${syncedCode}).`
          : 'Kwitansi PDF berhasil diunduh.',
      });
    } catch {
      setExportFeedback({ type: 'error', text: 'Gagal membuat file PDF. Silakan coba lagi.' });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadPng = async () => {
    if (!receiptRef.current) return;
    setIsExportingPng(true);
    setExportFeedback(null);
    try {
      let syncedCode: string | null = activeSyncMeta?.publicInvoiceCode ?? null;
      if (billAdminUser && autoSyncOnDownload && !activeSyncMeta) {
        syncedCode = await handleSaveToBill(true);
      }
      await downloadKwitansiPNG(receiptRef.current, formData.receiptNumber, formData.language);
      setExportFeedback({
        type: 'success',
        text: syncedCode
          ? `Kwitansi PNG diunduh & tersinkron ke pembukuan (${syncedCode}).`
          : 'Kwitansi PNG berhasil diunduh.',
      });
    } catch {
      setExportFeedback({ type: 'error', text: 'Gagal membuat file PNG. Silakan coba lagi.' });
    } finally {
      setIsExportingPng(false);
    }
  };

  // Locked Screen (Dual Login Gate: Google Gmail Admin OR Kwitansi Password)
  if (!isKwitansiUnlocked) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F8FAFC] text-[#0F172A] flex flex-col justify-between px-4 py-8">
        <div className="max-w-md w-full mx-auto my-auto">
          <div className="bg-white border border-neutral-200 rounded-2xl p-6 sm:p-8 shadow-sm">
            <div className="flex items-center justify-between mb-6 pb-5 border-b border-neutral-100">
              <img
                src={topLogoImg || '/wisatabromo-top-logo.png'}
                alt="WisataBromo.co"
                className="h-9 w-auto object-contain"
              />
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Lock className="w-3.5 h-3.5 text-[#0996F5]" />
                Akses Admin
              </span>
            </div>

            {/* Option 1: Login with Google / Gmail */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Pilihan 1 — Akun Google
              </div>
              <button
                type="button"
                onClick={() => void handleBillGoogleSignIn()}
                disabled={isSigningInBill || !billAuthReady}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-neutral-300 bg-white hover:bg-slate-50 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors cursor-pointer shadow-2xs"
              >
                {isSigningInBill ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#0996F5]" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.08.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.25 14.27A7.2 7.2 0 0 1 4.88 12c0-.79.14-1.56.37-2.27V6.63H1.25A12 12 0 0 0 0 12c0 1.94.46 3.77 1.25 5.37l4-3.1z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1C6.2 6.88 8.86 4.76 12 4.76z"
                    />
                  </svg>
                )}
                <span>
                  {isSigningInBill ? 'Menghubungkan Google...' : 'Masuk dengan Gmail'}
                </span>
              </button>
              {billError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 space-y-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words whitespace-pre-wrap leading-relaxed">{billError}</span>
                  </div>
                  {billError.includes('Email/Password belum diaktifkan') && (
                    <a
                      href={FIREBASE_PROVIDERS_CONSOLE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-red-300 text-[11px] font-bold text-red-800 hover:bg-red-100"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Buka Firebase Console (Aktifkan Email/Password)</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Divider */}
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-neutral-200" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                atau
              </span>
              <div className="h-px flex-1 bg-neutral-200" />
            </div>

            {/* Option 2: Login with Password */}
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label htmlFor="kwitansi-password" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Pilihan 2 — Password
                </label>
                <div className="relative">
                  <input
                    id="kwitansi-password"
                    type={showPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="Masukkan password"
                    autoComplete="current-password"
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {authError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isAuthenticating}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{isAuthenticating ? 'Memverifikasi...' : 'Masuk dengan Password'}</span>
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-neutral-100 flex items-center justify-between">
              <button
                type="button"
                onClick={onBackToHome}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0996F5] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Beranda</span>
              </button>
              <span className="text-[11px] text-slate-400">PT Global Travel Healing</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const labels = KWITANSI_LABELS[formData.language];
  const activePaymentPresets = KWITANSI_PAYMENT_PRESETS[formData.language];

  const isBookingCancelled = formData.bookingStatus === 'cancelled';
  const isBookingRescheduled =
    !isBookingCancelled &&
    (formData.bookingStatus === 'rescheduled' || Boolean(formData.rescheduleFromDate));

  const statusBadgeStyle = isBookingCancelled
    ? {
        backgroundColor: '#FEE2E2',
        color: '#B91C1C',
        borderColor: '#FECACA',
        label: formData.language === 'zh' ? '已取消' : formData.language === 'en' ? 'CANCELLED' : 'DIBATALKAN',
      }
    : formData.status === 'LUNAS'
    ? { backgroundColor: '#DCFCE7', color: '#166534', borderColor: '#BBF7D0', label: labels.statusBadge.LUNAS }
    : formData.status === 'DP'
    ? { backgroundColor: '#FEF3C7', color: '#92400E', borderColor: '#FDE68A', label: labels.statusBadge.DP }
    : { backgroundColor: '#E0F2FE', color: '#075985', borderColor: '#BAE6FD', label: labels.statusBadge.CICILAN };

  const tripDateDisplayLabel = formData.tripDateType === 'panorama' ? 'Tanggal Panorama' : 'Tanggal Sunrise';
  const receiptTripDateLabel =
    formData.tripDateType === 'panorama' ? labels.panoramaDateLabel : labels.sunriseDateLabel;

  const activePublicUrl = activeSyncMeta?.publicInvoiceCode
    ? buildPublicInvoiceUrl(activeSyncMeta.publicInvoiceCode)
    : null;

  const activeWhatsAppUrl = activeSyncMeta?.publicInvoiceCode
    ? buildCustomerWhatsAppUrl({
        customerPhone: formData.customerPhone,
        customerName: formData.customerName,
        receiptNumber: formData.receiptNumber,
        tripTitle:
          calcState.customPackageTitle.trim() || getDefaultPackageTitle(calcState.selectedPackageKey),
        tripDate: formData.tripDate,
        totalAmount: totals.grandTotal,
        dpPaidAmount: totals.paidAmount,
        remainingBalance: totals.remainingAmount,
        isPaidOff: formData.status === 'LUNAS' && !isBookingCancelled,
        paidOffAt: formData.paidOffAt,
        bookingStatus: formData.bookingStatus,
        rescheduleFromDate: formData.rescheduleFromDate,
        publicInvoiceCode: activeSyncMeta.publicInvoiceCode,
      })
    : null;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Top Workspace Header — Compact, Locked Borders & Zero Horizontal Shift on Mobile */}
      <header className="sticky top-0 z-30 w-full bg-white/95 backdrop-blur-md border-b border-slate-200/90">
        <div className="max-w-[1440px] w-full mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBackToHome}
              aria-label="Kembali ke Beranda"
              className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3 rounded-xl border border-slate-200/90 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:border-slate-300 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Beranda</span>
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">WisataBromo.co</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-bold text-slate-900 tracking-tight truncate sm:hidden">Admin Kwitansi</span>
              <span className="font-bold text-slate-900 tracking-tight truncate hidden sm:inline">Dashboard Admin &amp; Kwitansi</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {activeTab === 'kwitansi' && (
              <>
                <button
                  type="button"
                  onClick={handleResetForm}
                  aria-label="Reset formulir kwitansi"
                  className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  title="Reset formulir kwitansi"
                >
                  <RotateCcw className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-500" />
                  <span className="hidden lg:inline">Reset</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  disabled={isExportingPng}
                  className="hidden md:inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 hover:border-slate-300 disabled:opacity-60 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <ImageDown className="w-3.5 h-3.5 text-[#0996F5]" />
                  <span>{isExportingPng ? 'Menyiapkan...' : 'PNG'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isExportingPdf}
                  className="hidden md:inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <FileDown className="w-3.5 h-3.5 text-sky-300" />
                  <span>{isExportingPdf ? 'Menyiapkan...' : 'Download PDF'}</span>
                </button>
              </>
            )}
            {isOwnerUnlocked ? (
              <button
                type="button"
                onClick={handleLockOwnerFinance}
                className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                title="Kunci kembali Harga Vendor, Edit Vendor, WA Vendor & Pembukuan"
              >
                <Unlock className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Owner Aktif · Kunci</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleRequestOwnerUnlock()}
                className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                title="Buka akses Owner (Harga Setor, No. WA Vendor, Edit Vendor, WA Vendor & Pembukuan)"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Kunci Owner</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLockPage()}
              aria-label="Kunci halaman kwitansi"
              className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3 rounded-xl border border-slate-200/90 bg-white text-xs font-semibold text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              title="Kunci & keluar dari halaman kwitansi"
            >
              <Lock className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>

        {/* 4-Tab Admin Dashboard Navigation — Symmetrical 2x2 Framed Grid on Mobile (Zero Horizontal Scroll) */}
        <div className="border-t border-slate-200/75 bg-slate-50/85">
          <div className="max-w-[1440px] w-full mx-auto px-3 sm:px-6 py-2 sm:py-1.5">
            <nav
              className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-1.5 p-1 sm:p-0 rounded-2xl sm:rounded-none bg-slate-200/55 sm:bg-transparent border border-slate-200/90 sm:border-0"
              aria-label="Menu Dashboard Admin"
            >
              {(
                [
                  {
                    id: 'kwitansi',
                    label: 'Kwitansi & Operasional',
                    mobileLabel: 'Kwitansi',
                    icon: FileText,
                    ownerOnly: false,
                    badge: billAdminUser ? syncedRecords.length : null,
                    badgeClass: 'bg-slate-200/90 text-slate-700',
                  },
                  {
                    id: 'reminder',
                    label: 'Pengingat WA H-1',
                    mobileLabel: 'Pengingat WA',
                    icon: BellRing,
                    ownerOnly: true,
                    badge:
                      isOwnerUnlocked && billAdminUser && urgentReminderCount > 0
                        ? urgentReminderCount
                        : null,
                    badgeClass: 'bg-red-100 text-red-700',
                  },
                  {
                    id: 'vendor',
                    label: 'Setoran Vendor',
                    mobileLabel: 'Setor Vendor',
                    icon: Truck,
                    ownerOnly: true,
                    badge:
                      isOwnerUnlocked && billAdminUser && unsettledVendorCount > 0
                        ? unsettledVendorCount
                        : null,
                    badgeClass: 'bg-amber-100 text-amber-800',
                  },
                  {
                    id: 'accounting',
                    label: 'Laba Rugi & Pengeluaran',
                    mobileLabel: 'Laba Rugi',
                    icon: BarChart3,
                    ownerOnly: true,
                    badge: null,
                    badgeClass: '',
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                const locked = tab.ownerOnly && !isOwnerUnlocked;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`w-full sm:w-auto inline-flex items-center justify-between sm:justify-center gap-1.5 sm:gap-2 min-h-[40px] sm:min-h-0 sm:h-9 px-2.5 sm:px-3.5 rounded-xl text-[11.5px] sm:text-xs font-semibold transition-all duration-150 cursor-pointer min-w-0 ${
                      active
                        ? 'bg-white text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-slate-200/90'
                        : locked
                        ? 'text-slate-600 border border-transparent hover:bg-amber-50/80 hover:text-amber-900'
                        : 'text-slate-600 border border-transparent hover:bg-white/75 hover:text-slate-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#0996F5]' : 'text-slate-400'}`} />
                      <span className="truncate sm:hidden">{tab.mobileLabel}</span>
                      <span className="hidden sm:inline whitespace-nowrap">{tab.label}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      {locked && (
                        <Lock
                          className={`w-3 h-3 shrink-0 ${active ? 'text-amber-600' : 'text-amber-500'}`}
                          aria-label="Khusus Owner"
                        />
                      )}
                      {tab.badge !== null && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none tabular-nums ${
                            active ? 'bg-slate-900 text-white' : tab.badgeClass
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="max-w-[1440px] w-full mx-auto px-3.5 sm:px-6 pt-4 sm:py-6 pb-24 md:pb-8 flex-1 min-w-0">
        {exportFeedback && (
          <div
            className={`mb-4 sm:mb-5 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm font-medium ${
              exportFeedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {exportFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{exportFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setExportFeedback(null)}
              className="text-xs font-bold opacity-60 hover:opacity-100 cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {activeTab === 'kwitansi' ? (
          <>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* LEFT: Structured Receipt Editor + Calculator */}
          <section className="lg:col-span-5 xl:col-span-5 space-y-4 sm:space-y-5 min-w-0">
            {/* Real-Time Sync Panel: wisatabromo.co bill */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CloudUpload className="w-4 h-4 text-[#0996F5] shrink-0" />
                  <h2 className="text-sm font-bold text-slate-900 truncate tracking-tight">
                    Sinkronisasi Pembukuan (wisatabromo.co bill)
                  </h2>
                </div>
                {billAdminUser && (
                  <button
                    type="button"
                    onClick={handleBillGoogleSignOut}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                    title="Putuskan sesi Google Admin"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Keluar</span>
                  </button>
                )}
              </div>

              {!billAdminUser ? (
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 space-y-3">
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Hubungkan akun pembukuan{' '}
                    <span className="font-mono font-bold text-slate-900">{BILL_ADMIN_EMAIL}</span> untuk
                    menyimpan kwitansi real-time &amp; membuat link publik.
                  </p>
                  <button
                    type="button"
                    onClick={handleBillGoogleSignIn}
                    disabled={isSigningInBill || isSigningInBillPass || !billAuthReady}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white transition-colors cursor-pointer"
                  >
                    {isSigningInBill ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-sky-300" />
                    )}
                    <span>
                      {isSigningInBill ? 'Menghubungkan Google...' : 'Login Google Admin'}
                    </span>
                  </button>

                  <div className="flex items-center gap-2">
                    <div className="h-px flex-1 bg-sky-200/80" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      atau Email &amp; Password (HP)
                    </span>
                    <div className="h-px flex-1 bg-sky-200/80" />
                  </div>

                  <form onSubmit={handleBillPasswordSignIn} className="space-y-2">
                    <input
                      type="email"
                      value={billEmailInput}
                      onChange={(e) => {
                        setBillEmailInput(e.target.value);
                        if (billError) setBillError(null);
                      }}
                      placeholder={BILL_ADMIN_EMAIL}
                      autoComplete="email"
                      className="w-full rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
                    />
                    <div className="relative">
                      <input
                        type={showBillPassword ? 'text' : 'password'}
                        value={billPasswordInput}
                        onChange={(e) => {
                          setBillPasswordInput(e.target.value);
                          if (billError) setBillError(null);
                        }}
                        placeholder="Password admin pembukuan"
                        autoComplete="current-password"
                        className="w-full rounded-lg border border-sky-200 bg-white px-3 py-2 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBillPassword((p) => !p)}
                        aria-label={showBillPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showBillPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={isSigningInBillPass || isSigningInBill || !billAuthReady}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0996F5] hover:bg-[#0284c7] disabled:opacity-60 text-xs font-bold text-white transition-colors cursor-pointer"
                    >
                      {isSigningInBillPass ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isSigningInBillPass ? 'Memverifikasi...' : 'Masuk dengan Email & Password'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSendBillPasswordReset()}
                      disabled={isSendingBillReset || !billAuthReady}
                      className="w-full text-center text-[10.5px] font-semibold text-sky-800 hover:underline disabled:opacity-60 cursor-pointer"
                    >
                      {isSendingBillReset ? 'Mengirim link reset...' : 'Lupa / Reset Password?'}
                    </button>
                  </form>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3 space-y-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-emerald-950 truncate">
                          Terhubung: {billAdminUser.email}
                        </div>
                        <div className="text-[11px] text-emerald-700 leading-snug">
                          {isBillEmailUnverified
                            ? 'Email belum terverifikasi — data belum dimuat'
                            : `Real-time 2 arah aktif (${syncedRecords.length} data pembukuan)`}
                        </div>
                        <div className="text-[10px] font-mono text-emerald-800/75 truncate mt-0.5">
                          UID: {billAdminUser.uid}
                        </div>
                      </div>
                    </div>
                    <div className="pt-2.5 border-t border-emerald-200/60 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => {
                          setBillSetupError(null);
                          setBillSetupPassword('');
                          setBillSetupConfirm('');
                          setShowBillSetupModal(true);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-white hover:bg-amber-50/80 border border-slate-200 hover:border-amber-300 text-xs font-semibold text-slate-800 whitespace-nowrap cursor-pointer transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                        title="Atur / ubah password agar bisa login di HP lain tanpa popup Google"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{hasBillPasswordProvider(billAdminUser) ? 'Ubah Password HP' : 'Atur Password HP'}</span>
                      </button>
                      {workspaceAccessToken ? (
                        <span className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-white border border-emerald-200/90 text-xs font-semibold text-emerald-800 whitespace-nowrap shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>Sheets &amp; Calendar Aktif</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleConnectGoogleWorkspace()}
                          disabled={isConnectingWorkspace}
                          className="sm:flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-white hover:bg-sky-50/80 border border-sky-200 hover:border-sky-300 disabled:opacity-60 text-xs font-semibold text-sky-900 cursor-pointer transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0"
                        >
                          {isConnectingWorkspace ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0996F5] shrink-0" />
                          ) : (
                            <CalendarPlus className="w-3.5 h-3.5 text-[#0996F5] shrink-0" />
                          )}
                          <span className="truncate">
                            {isConnectingWorkspace
                              ? 'Menghubungkan...'
                              : 'Hubungkan Sheets & Calendar'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {webBookingAuthConnected ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900">
                      <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
                        <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                        <span className="truncate">
                          Sync Booking Website aktif ({webBookingsList.length} booking)
                        </span>
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-300/90 bg-amber-50/85 p-3 space-y-2 text-xs text-amber-950">
                      <p className="font-semibold leading-snug text-[11.5px]">
                        Sinkronisasi otomatis dari Booking Website belum terhubung di sesi ini. Klik tombol di bawah agar reservasi web otomatis masuk ke Kwitansi &amp; Operasional.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleConnectWebBookingSync()}
                          disabled={isConnectingWebBookingSync}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#071A2B] hover:bg-[#0D2E4D] disabled:opacity-60 text-[11px] font-bold text-white cursor-pointer transition"
                        >
                          {isConnectingWebBookingSync ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          <span>
                            {isConnectingWebBookingSync
                              ? 'Menghubungkan...'
                              : 'Aktifkan Sync Booking Web'}
                          </span>
                        </button>
                        <a
                          href={WEB_FIREBASE_AUTH_SETTINGS_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white hover:bg-amber-100/70 border border-amber-300 text-[11px] font-semibold text-amber-950 transition"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Authorized Domains</span>
                        </a>
                      </div>
                    </div>
                  )}

                  {isBillEmailUnverified && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-950">
                      <p className="font-semibold leading-relaxed">
                        Email akun <span className="font-mono">{billAdminUser.email}</span> belum terverifikasi (<span className="font-mono">emailVerified: false</span>). Verifikasi email atau login ulang dengan Google agar data pembukuan &amp; pengeluaran tampil normal.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSendBillEmailVerification()}
                          disabled={isSendingBillVerify}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-[11px] font-bold text-white cursor-pointer"
                        >
                          {isSendingBillVerify && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>{isSendingBillVerify ? 'Mengirim...' : 'Kirim Email Verifikasi'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBillGoogleSignIn()}
                          disabled={isSigningInBill}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 border border-amber-300 text-[11px] font-bold text-amber-950 cursor-pointer"
                        >
                          <span>Login Ulang dengan Google</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isOwnerUnlocked && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-950">
                          <Truck className="w-3.5 h-3.5 text-amber-700" />
                          <span>Catatan Vendor (Khusus Google Calendar)</span>
                        </span>
                        <span className="text-[10px] font-semibold text-amber-800">
                          Tidak tampil di kwitansi
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          list="calendar-vendor-quick-list"
                          value={vendorName}
                          onChange={(e) => setVendorName(e.target.value)}
                          placeholder="Pilih / ketik vendor (mis. Bagus Malang)"
                          className="w-full rounded-md border border-amber-300/80 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={calendarVendorNote}
                          onChange={(e) => setCalendarVendorNote(e.target.value)}
                          placeholder="Catatan vendor opsional (hanya di Calendar)"
                          className="w-full rounded-md border border-amber-300/80 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
                        />
                      </div>
                      <datalist id="calendar-vendor-quick-list">
                        {OFFICIAL_VENDORS.map((v) => (
                          <option key={v.id} value={v.name} />
                        ))}
                      </datalist>
                    </div>
                  )}

                  {requiredFieldsMissing.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-900 leading-relaxed">
                      <strong>Lengkapi kolom wajib untuk simpan pembukuan:</strong>{' '}
                      {requiredFieldsMissing.join(', ')}.
                    </div>
                  )}

                  {webSyncInFlightCount > 0 && (
                    <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0996F5] shrink-0" />
                      <span>
                        Menyinkronkan otomatis {webSyncInFlightCount} booking web baru ke dashboard, Calendar &amp; Sheets...
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveToBill(false)}
                      disabled={
                        isSyncingBill ||
                        isSyncingCurrentCalendar ||
                        requiredFieldsMissing.length > 0
                      }
                      title={
                        requiredFieldsMissing.length > 0
                          ? `Lengkapi dulu: ${requiredFieldsMissing.join(', ')}`
                          : 'Simpan kwitansi ke pembukuan & dashboard'
                      }
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#0996F5] hover:bg-[#0284c7] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {isSyncingBill ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudUpload className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isSyncingBill
                          ? 'Menyimpan...'
                          : activeSyncMeta
                          ? 'Perbarui Pembukuan'
                          : 'Simpan Pembukuan'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSyncCurrentKwitansiToCalendar()}
                      disabled={
                        isSyncingCurrentCalendar ||
                        isSyncingBill ||
                        isConnectingWorkspace ||
                        requiredFieldsMissing.length > 0
                      }
                      title="Simpan kwitansi & sinkronkan jadwal keberangkatan, WA, total, DP, dan sisa tagihan ke Google Calendar"
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {isSyncingCurrentCalendar ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                      ) : (
                        <CalendarPlus className="w-3.5 h-3.5 text-sky-300" />
                      )}
                      <span>
                        {isSyncingCurrentCalendar ? 'Menyinkron...' : 'Sinkron ke Calendar'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowSyncedList((prev) => !prev)}
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 hover:border-slate-300 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <span>Daftar Tersinkron ({syncedRecords.length})</span>
                      {showSyncedList ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </button>
                  </div>

                  <label className="flex items-center justify-between gap-2 text-xs text-slate-600 cursor-pointer">
                    <span>Otomatis simpan ke pembukuan saat unduh PNG / PDF</span>
                    <input
                      type="checkbox"
                      checked={autoSyncOnDownload}
                      onChange={(e) => setAutoSyncOnDownload(e.target.checked)}
                      className="h-4 w-4 rounded border-neutral-300 accent-[#0996F5]"
                    />
                  </label>

                  {/* Active Synced Link Box */}
                  {activeSyncMeta && activePublicUrl && (
                    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                          <Link2 className="w-3.5 h-3.5 text-[#0996F5]" />
                          <span>Link Kwitansi Publik Real-Time</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 truncate max-w-[160px]">
                          {activeSyncMeta.publicInvoiceCode}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyPublicLink(activeSyncMeta.publicInvoiceCode)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          {copiedPublicLink ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          <span>{copiedPublicLink ? 'Tersalin!' : 'Salin Link'}</span>
                        </button>
                        <a
                          href={activePublicUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-semibold text-[#0996F5]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Buka</span>
                        </a>
                      </div>
                    </div>
                  )}

                  {/* Synced Reconciliations Real-Time List */}
                  {showSyncedList && (
                    <div className="rounded-lg border border-neutral-200 divide-y divide-neutral-200 max-h-64 overflow-y-auto">
                      {syncedRecords.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500 text-center">
                          Belum ada data kwitansi di pembukuan.
                        </div>
                      ) : (
                        syncedRecords.map((rec) => {
                          const isSelected = activeSyncMeta?.reconciliationId === rec.id;
                          const recCancelled = rec.bookingStatus === 'cancelled';
                          const recRescheduled =
                            !recCancelled &&
                            (rec.bookingStatus === 'rescheduled' || Boolean(rec.rescheduleFromDate));
                          return (
                            <button
                              key={rec.id}
                              type="button"
                              onClick={() => handleLoadSyncedRecord(rec)}
                              className={`w-full text-left p-2.5 transition-colors cursor-pointer ${
                                isSelected ? 'bg-sky-50' : 'bg-white hover:bg-neutral-50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-900 truncate">
                                    {rec.customerName || rec.title}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {rec.receiptNumber || rec.publicInvoiceCode} · {rec.tripDate || '-'}
                                  </div>
                                </div>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                    recCancelled
                                      ? 'bg-red-100 text-red-700'
                                      : rec.customerPaidOff
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {recCancelled ? 'BATAL' : rec.customerPaidOff ? 'LUNAS' : 'DP'}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-mono font-semibold text-slate-700">
                                  {formatRupiah(rec.totalCustomer)}
                                </span>
                                {recRescheduled && (
                                  <span className="text-[10px] font-semibold text-sky-700">
                                    Rescheduled
                                  </span>
                                )}
                                {!recCancelled && rec.customerPaidOff && rec.paidOffAt && (
                                  <span className="text-[10px] font-semibold text-emerald-700">
                                    Lunas {formatPaidOffDateLabel(rec.paidOffAt)}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              )}

              {billError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 space-y-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words whitespace-pre-wrap leading-relaxed">{billError}</span>
                  </div>
                  {billError.includes('Email/Password belum diaktifkan') && (
                    <a
                      href={FIREBASE_PROVIDERS_CONSOLE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-red-300 text-[11px] font-bold text-red-800 hover:bg-red-100"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Buka Firebase Console (Aktifkan Email/Password)</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Block 1: Bahasa Output, Identitas & Stempel Status */}
            <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h2 className="text-sm font-bold text-slate-900">1. Bahasa Output, Identitas &amp; Stempel</h2>
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({ ...prev, receiptNumber: generateReceiptNumber() }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0996F5] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Buat Nomor Baru</span>
                </button>
              </div>

              {/* 3-Language Output Switch (ID | EN | ZH) */}
              <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50/70 p-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Globe className="w-3.5 h-3.5 text-[#0996F5]" />
                    <span>Bahasa Output Kwitansi (Preview, PNG &amp; PDF)</span>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Pilih bahasa output kwitansi">
                  {KWITANSI_LANGUAGE_OPTIONS.map((opt) => {
                    const active = formData.language === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleOutputLanguageChange(opt.code)}
                        className={`min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#071A2B] text-white border-[#071A2B] shadow-xs'
                            : 'bg-white text-slate-700 border-neutral-300 hover:bg-neutral-50'
                        }`}
                      >
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <span
                            className={`text-[10px] font-mono px-1 py-0.5 rounded ${
                              active ? 'bg-sky-500/30 text-sky-200' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {opt.shortLabel}
                          </span>
                          <span>{opt.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Nomor Kwitansi
                  </label>
                  <input
                    type="text"
                    value={formData.receiptNumber}
                    onChange={(e) => setFormData((prev) => ({ ...prev, receiptNumber: e.target.value }))}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Tanggal Kwitansi
                  </label>
                  <input
                    type="date"
                    value={formData.receiptDate}
                    onChange={(e) => setFormData((prev) => ({ ...prev, receiptDate: e.target.value }))}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Status & Stempel Kwitansi
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'LUNAS', label: 'Stempel LUNAS' },
                      { value: 'DP', label: 'Stempel DP' },
                      { value: 'CICILAN', label: 'Cicilan' },
                    ] as const
                  ).map((option) => {
                    const active = formData.status === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => handleStatusChange(option.value)}
                        className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? option.value === 'LUNAS'
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : option.value === 'DP'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-[#071A2B] text-white border-[#071A2B]'
                            : 'bg-white text-slate-700 border-neutral-300 hover:bg-neutral-50'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Block 2: Kalkulator Paket, Jadwal Sunrise/Panorama & Add-on */}
            <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Calculator className="w-4 h-4 text-[#0996F5] shrink-0" />
                  <h2 className="text-sm font-bold text-slate-900">2. Pilih Paket &amp; Kalkulator Otomatis</h2>
                </div>
              </div>

              {/* Package Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Pilih Paket Wisata / Piknik
                </label>
                <select
                  value={calcState.selectedPackageKey}
                  onChange={(e) => handleSelectPackage(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                >
                  <optgroup label="Paket Tour & Jeep Bromo">
                    {TOUR_SELECT_OPTIONS.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.title} — {formatRupiah(pkg.price)}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Paket Bromo Picnic Experience">
                    {PICNIC_PACKAGES.map((pPkg) => (
                      <option key={`picnic:${pPkg.id}`} value={`picnic:${pPkg.id}`}>
                        Bromo Picnic — {pPkg.name} ({formatRupiah(pPkg.pricePerPax)}/pax)
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              {/* Edit Package Title Only */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Edit Judul Paket di Kwitansi (Khusus Judul Paket)
                </label>
                <input
                  type="text"
                  value={calcState.customPackageTitle}
                  onChange={(e) => handleEditPackageTitleOnly(e.target.value)}
                  placeholder="Edit judul paket jika ingin disesuaikan..."
                  className="w-full rounded-lg border border-neutral-300 bg-neutral-50/60 px-3 py-2 text-sm text-slate-900 focus:bg-white focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                />
              </div>

              {/* Tanggal Sunrise / Panorama Selector */}
              <div className="rounded-lg border border-neutral-200 bg-neutral-50/70 p-3 sm:p-3.5 space-y-3">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Pilih Jenis Tanggal
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleTripDateTypeChange('sunrise')}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-2.5 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        formData.tripDateType === 'sunrise'
                          ? 'bg-[#071A2B] text-white border-[#071A2B]'
                          : 'bg-white text-slate-700 border-neutral-300 hover:bg-neutral-50'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5 shrink-0" />
                      <span>Tanggal Sunrise</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTripDateTypeChange('panorama')}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-2.5 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        formData.tripDateType === 'panorama'
                          ? 'bg-[#071A2B] text-white border-[#071A2B]'
                          : 'bg-white text-slate-700 border-neutral-300 hover:bg-neutral-50'
                      }`}
                    >
                      <Mountain className="w-3.5 h-3.5 shrink-0" />
                      <span>Tanggal Panorama</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tripDateDisplayLabel}
                    </label>
                    <input
                      type="date"
                      value={formData.tripDate}
                      onChange={(e) => handleTripDateChange(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                    />
                  </div>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 cursor-pointer">
                    <span className="text-xs font-semibold text-slate-700">
                      Tarif High Season
                    </span>
                    <input
                      type="checkbox"
                      checked={calcState.isHighSeason}
                      onChange={(e) =>
                        applyCalculatorUpdate((prev) => ({ ...prev, isHighSeason: e.target.checked }))
                      }
                      className="h-4 w-4 rounded accent-[#0996F5]"
                    />
                  </label>
                </div>

                {highSeasonInfo.isHighSeason && (
                  <div className="text-[11px] font-medium text-amber-800">
                    Tanggal terdeteksi High Season ({highSeasonInfo.seasonName || 'Periode Liburan'}). Tarif otomatis disesuaikan.
                  </div>
                )}

                {/* Jadwal Otomatis dari Kalkulator Paket Home (Sinkron 100% ke Kwitansi & Google Calendar) */}
                {formData.tripDate && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-950">
                        <Clock className="w-3.5 h-3.5 text-[#0996F5]" />
                        <span>Jadwal Paket (Sesuai Kalkulator Home)</span>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-sky-200 text-[10px] font-bold text-sky-800">
                        {isPrevNightPickup
                          ? 'Jemput Malam H-1'
                          : formData.tripDateType === 'panorama'
                          ? 'Trip Panorama'
                          : isTrailPackage || isPicnicMainSelected
                          ? 'Trip Pagi'
                          : 'Jemput Dini Hari'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-md bg-white border border-sky-100 px-2.5 py-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          {formData.tripDateType === 'panorama' || isTrailPackage || isPicnicMainSelected
                            ? 'Jadwal Berangkat / Jemput'
                            : 'Jadwal Penjemputan'}
                        </div>
                        <div className="font-bold text-slate-900 mt-0.5 leading-snug">
                          {kwitansiTripScheduleId.pickupDateFormatted || '-'}
                        </div>
                        <div className="text-[11.5px] font-mono font-bold text-[#0996F5]">
                          {tripTimeCustom.trim() || kwitansiTripScheduleId.pickupTime || '-'}
                        </div>
                      </div>

                      {formData.tripDateType === 'sunrise' && !isTrailPackage && !isPicnicMainSelected && (
                        <div className="rounded-md bg-white border border-amber-100 px-2.5 py-2">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700">
                            Jadwal Golden Sunrise
                          </div>
                          <div className="font-bold text-slate-900 mt-0.5 leading-snug">
                            {kwitansiTripScheduleId.sunriseDateFormatted || '-'}
                          </div>
                          <div className="text-[11.5px] font-mono font-bold text-amber-600">
                            05.00 WIB
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pt-1 border-t border-sky-200/70">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Jam Keberangkatan / Jemput (Opsional Ubah Manual)
                        </label>
                        {tripTimeCustom.trim() && (
                          <button
                            type="button"
                            onClick={() => setTripTimeCustom('')}
                            className="text-[10.5px] font-bold text-[#0996F5] hover:underline cursor-pointer"
                          >
                            Reset ke Jadwal Paket ({kwitansiTripScheduleId.pickupTime})
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={tripTimeCustom}
                        onChange={(e) => setTripTimeCustom(e.target.value)}
                        placeholder={`Otomatis dari paket: ${kwitansiTripScheduleId.pickupTime || '23.00 WIB'}`}
                        className="w-full rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Pax, WNA & Package-specific options */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {calcState.selectedPackageKey === 'sewa-trail-sukapura' ? 'Jumlah Motor' : 'Jumlah Peserta (Pax)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={calcState.paxCount}
                    onChange={(e) => {
                      const nextPax = Math.max(1, Number(e.target.value) || 1);
                      applyCalculatorUpdate((prev) => ({
                        ...prev,
                        paxCount: nextPax,
                        wnaCount: Math.min(prev.wnaCount, nextPax),
                      }));
                    }}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                </div>
                {!isPicnicMainSelected && calcState.selectedPackageKey !== 'sewa-trail-sukapura' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Peserta WNA (+255rb/org)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={calcState.paxCount}
                      value={calcState.wnaCount}
                      onChange={(e) => {
                        const nextWna = Math.max(0, Math.min(calcState.paxCount, Number(e.target.value) || 0));
                        applyCalculatorUpdate((prev) => ({ ...prev, wnaCount: nextWna }));
                      }}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                    />
                  </div>
                )}
              </div>

              {/* Conditional options: Open Trip Malang/Batu */}
              {calcState.selectedPackageKey === 'open-trip-malang' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Area Penjemputan</label>
                    <select
                      value={calcState.openTripStartCity}
                      onChange={(e) =>
                        applyCalculatorUpdate((prev) => ({
                          ...prev,
                          openTripStartCity: e.target.value as 'malang' | 'batu',
                        }))
                      }
                      className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="malang">Start Kota Malang</option>
                      <option value="batu">Start Kota Batu (+50rb/org)</option>
                    </select>
                  </div>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 self-end cursor-pointer">
                    <span className="text-xs font-semibold text-slate-700">Include Foto DSLR</span>
                    <input
                      type="checkbox"
                      checked={calcState.openTripIncludeDoc}
                      onChange={(e) =>
                        applyCalculatorUpdate((prev) => ({ ...prev, openTripIncludeDoc: e.target.checked }))
                      }
                      className="h-4 w-4 rounded accent-[#0996F5]"
                    />
                  </label>
                </div>
              )}

              {/* Conditional options: Long Jeep pickup */}
              {calcState.selectedPackageKey === 'long-jeep' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Opsi Penjemputan Long Jeep</label>
                  <select
                    value={calcState.longJeepPickupExtra}
                    onChange={(e) =>
                      applyCalculatorUpdate((prev) => ({
                        ...prev,
                        longJeepPickupExtra: e.target.value as 'none' | 'malang' | 'batu',
                      }))
                    }
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="none">Start Basecamp Gubugklakah (Rp 0)</option>
                    <option value="malang">Tambah Jemput Kota Malang (+300rb/mobil)</option>
                    <option value="batu">Tambah Jemput Kota Batu (+400rb/mobil)</option>
                  </select>
                </div>
              )}

              {/* Conditional options: Main Picnic Spot Location, Tema Decor, Jam Breakfast & Menu */}
              {isPicnicMainSelected && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-3">
                  <div className="text-xs font-bold text-emerald-900">
                    Detail Order Piknik (Otomatis masuk ke Format WA Vendor Piknik)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Spot Lokasi Piknik</label>
                      <select
                        value={calcState.picnicLocationId}
                        onChange={(e) =>
                          applyCalculatorUpdate((prev) => ({ ...prev, picnicLocationId: e.target.value }))
                        }
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        {PICNIC_LOCATIONS.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.id === 'widodaren' ? 'Widodaren' : loc.name} (+{formatRupiah(loc.transportFee ?? 0)})
                          </option>
                        ))}
                        <option value="none">Tanpa Biaya Lokasi (Rp 0)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Tema Dekorasi</label>
                      <select
                        value={calcState.picnicDecorationColor}
                        onChange={(e) =>
                          setCalcState((prev) => ({ ...prev, picnicDecorationColor: e.target.value }))
                        }
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        {PICNIC_DECORATION_OPTIONS.map((dec) => (
                          <option key={dec.id} value={dec.name}>
                            {dec.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Jam Breakfast</label>
                      <select
                        value={calcState.picnicBreakfastTime}
                        onChange={(e) =>
                          setCalcState((prev) => ({ ...prev, picnicBreakfastTime: e.target.value }))
                        }
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        {PICNIC_BREAKFAST_TIMES.map((tOpt) => (
                          <option key={tOpt} value={tOpt}>
                            Jam {tOpt.replace(':', '.')} WIB
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Pilihan Makanan &amp; Jumlah
                      </label>
                      <input
                        type="text"
                        value={calcState.picnicMenuMakanan}
                        onChange={(e) =>
                          setCalcState((prev) => ({ ...prev, picnicMenuMakanan: e.target.value }))
                        }
                        placeholder="Contoh: 2x Nasi Rawon, 2x Nasi Goreng"
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Pilihan Minuman &amp; Jumlah
                      </label>
                      <input
                        type="text"
                        value={calcState.picnicMenuMinuman}
                        onChange={(e) =>
                          setCalcState((prev) => ({ ...prev, picnicMenuMinuman: e.target.value }))
                        }
                        placeholder="Contoh: 2x Kopi, 2x Jahe"
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Pilihan Snack &amp; Jumlah (Jika paket ada snack)
                      </label>
                      <input
                        type="text"
                        value={calcState.picnicMenuSnack}
                        onChange={(e) =>
                          setCalcState((prev) => ({ ...prev, picnicMenuSnack: e.target.value }))
                        }
                        placeholder="Contoh: 2x Dimsum, 2x Kentang Goreng"
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Pilihan Dessert &amp; Jumlah (Opsional / Paket 3)
                      </label>
                      <input
                        type="text"
                        value={calcState.picnicMenuDessert}
                        onChange={(e) =>
                          setCalcState((prev) => ({ ...prev, picnicMenuDessert: e.target.value }))
                        }
                        placeholder="Contoh: 2x Brownies, 2x Buah Potong"
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 3 Dedicated Add-ons: 1. Drone, 2. Fotografer Foto Video, 3. Piknik */}
              <div className="pt-2 border-t border-neutral-100 space-y-2.5">
                <div className="text-xs font-bold text-slate-800">
                  Add-on Tambahan (Harga Bisa Diedit di Kolom Rincian)
                </div>

                {/* Add-on 1: Drone */}
                <div className="rounded-lg border border-neutral-200 p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={calcState.addonDroneEnabled}
                      onChange={(e) =>
                        applyCalculatorUpdate((prev) => ({
                          ...prev,
                          addonDroneEnabled: e.target.checked,
                          addonDroneQty: Math.max(1, prev.addonDroneQty),
                        }))
                      }
                      className="h-4 w-4 rounded accent-[#0996F5]"
                    />
                    <Plane className="w-4 h-4 text-[#0996F5]" />
                    <div>
                      <div className="text-xs font-bold text-slate-900">1. Drone</div>
                      <div className="text-[11px] text-slate-500">Default Rp 1.500.000 / unit</div>
                    </div>
                  </label>
                  {calcState.addonDroneEnabled && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">Qty:</span>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={calcState.addonDroneQty}
                        onChange={(e) =>
                          applyCalculatorUpdate((prev) => ({
                            ...prev,
                            addonDroneQty: Math.max(1, Number(e.target.value) || 1),
                          }))
                        }
                        className="w-16 rounded-md border border-neutral-300 px-2 py-1 text-xs font-mono tabular-nums text-slate-900"
                      />
                    </div>
                  )}
                </div>

                {/* Add-on 2: Fotografer Foto Video */}
                <div className="rounded-lg border border-neutral-200 p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={calcState.addonPhotographerEnabled}
                      onChange={(e) =>
                        applyCalculatorUpdate((prev) => ({
                          ...prev,
                          addonPhotographerEnabled: e.target.checked,
                          addonPhotographerQty: Math.max(1, prev.addonPhotographerQty),
                        }))
                      }
                      className="h-4 w-4 rounded accent-[#0996F5]"
                    />
                    <Camera className="w-4 h-4 text-[#0996F5]" />
                    <div>
                      <div className="text-xs font-bold text-slate-900">2. Fotografer Foto Video</div>
                      <div className="text-[11px] text-slate-500">
                        {isPrivateSurabaya
                          ? 'Paket Surabaya sudah include (centang jika tambah fotografer ekstra)'
                          : 'Default Rp 500.000 (High Season Rp 600.000)'}
                      </div>
                    </div>
                  </label>
                  {calcState.addonPhotographerEnabled && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">Qty:</span>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={calcState.addonPhotographerQty}
                        onChange={(e) =>
                          applyCalculatorUpdate((prev) => ({
                            ...prev,
                            addonPhotographerQty: Math.max(1, Number(e.target.value) || 1),
                          }))
                        }
                        className="w-16 rounded-md border border-neutral-300 px-2 py-1 text-xs font-mono tabular-nums text-slate-900"
                      />
                    </div>
                  )}
                </div>

                {/* Add-on 3: Piknik */}
                <div className="rounded-lg border border-neutral-200 p-3 space-y-2.5">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={calcState.addonPicnicEnabled}
                      onChange={(e) =>
                        applyCalculatorUpdate((prev) => ({
                          ...prev,
                          addonPicnicEnabled: e.target.checked,
                          addonPicnicPax: Math.max(1, prev.paxCount),
                        }))
                      }
                      className="h-4 w-4 rounded accent-[#0996F5]"
                    />
                    <UtensilsCrossed className="w-4 h-4 text-[#0996F5]" />
                    <div>
                      <div className="text-xs font-bold text-slate-900">3. Piknik</div>
                      <div className="text-[11px] text-slate-500">Tambahkan set menu Bromo Picnic Experience</div>
                    </div>
                  </label>
                  {calcState.addonPicnicEnabled && (
                    <div className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-8">
                          <select
                            value={calcState.addonPicnicPackageId}
                            onChange={(e) =>
                              applyCalculatorUpdate((prev) => ({
                                ...prev,
                                addonPicnicPackageId: e.target.value,
                              }))
                            }
                            className="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                          >
                            {PICNIC_PACKAGES.map((pPkg) => (
                              <option key={pPkg.id} value={pPkg.id}>
                                {pPkg.name} ({formatRupiah(pPkg.pricePerPax)}/pax)
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-4 flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 shrink-0">Pax:</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={calcState.addonPicnicPax}
                            onChange={(e) =>
                              applyCalculatorUpdate((prev) => ({
                                ...prev,
                                addonPicnicPax: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="w-full rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                          />
                        </div>
                      </div>

                      {/* Spot Lokasi / View Piknik (View Bromo 150rb / View Widodaren 200rb) */}
                      <div>
                        <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                          Pilih Spot View Piknik
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'view-bromo', title: 'View Bromo', price: '+150rb' },
                              { id: 'widodaren', title: 'View Widodaren', price: '+200rb' },
                              { id: 'none', title: 'Tanpa View', price: 'Rp 0' },
                            ] as const
                          ).map((spot) => {
                            const active = calcState.addonPicnicLocationId === spot.id;
                            return (
                              <button
                                key={spot.id}
                                type="button"
                                onClick={() =>
                                  applyCalculatorUpdate((prev) => ({
                                    ...prev,
                                    addonPicnicLocationId: spot.id,
                                  }))
                                }
                                className={`px-2 py-2 rounded-lg border text-center transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#071A2B] text-white border-[#071A2B]'
                                    : 'bg-white text-slate-700 border-neutral-300 hover:bg-neutral-50'
                                }`}
                              >
                                <div className="text-[11px] font-bold leading-tight">{spot.title}</div>
                                <div
                                  className={`text-[10px] font-mono mt-0.5 ${
                                    active ? 'text-sky-300' : 'text-slate-500'
                                  }`}
                                >
                                  {spot.price}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Block 3: Data Pelanggan */}
            <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-4">3. Data Pelanggan &amp; Titik Start</h2>
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Sudah Terima Dari (Nama Pelanggan / Instansi)
                  </label>
                  <input
                    type="text"
                    value={formData.customerName}
                    onChange={(e) => setFormData((prev) => ({ ...prev, customerName: e.target.value }))}
                    placeholder="Contoh: Bpk. Budi Santoso / PT Maju Bersama"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      No. Telp / WhatsApp Cust (Jadi link klik WA di Calendar)
                    </label>
                    <input
                      type="text"
                      value={formData.customerPhone}
                      onChange={(e) => setFormData((prev) => ({ ...prev, customerPhone: e.target.value }))}
                      placeholder="0812-xxxx-xxxx"
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Email (Opsional)
                    </label>
                    <input
                      type="email"
                      value={formData.customerEmail}
                      onChange={(e) => setFormData((prev) => ({ ...prev, customerEmail: e.target.value }))}
                      placeholder="pelanggan@email.com"
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Titik Start / Penjemputan
                  </label>
                  <input
                    type="text"
                    value={formData.pickupLocation}
                    onChange={(e) => setFormData((prev) => ({ ...prev, pickupLocation: e.target.value }))}
                    placeholder="Kota Malang / Surabaya"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                </div>

                {/* Collapsible Optional Operational Fields for wisatabromo.co bill */}
                <div className="pt-2 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => setShowOperationalFields((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 text-xs font-bold text-slate-700 hover:text-[#0996F5] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-[#0996F5]" />
                      <span>
                        {isOwnerUnlocked
                          ? 'Data Operasional & Vendor (Jam Jemput, Vendor, Harga Setor — Owner)'
                          : 'Data Operasional Trip (Jam Jemput & Skema Pembayaran — Opsional)'}
                      </span>
                    </span>
                    {showOperationalFields ? (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>

                  {showOperationalFields && (
                    <div className="mt-3 rounded-lg border border-neutral-200 bg-slate-50/70 p-3 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {isOwnerUnlocked ? (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Nama Vendor / Armada (Khusus Owner)
                            </label>
                            <input
                              type="text"
                              list="official-vendor-form-list"
                              value={vendorName}
                              onChange={(e) => setVendorName(e.target.value)}
                              placeholder="Pilih atau ketik (mis. Bagus Malang)"
                              className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                            />
                            <datalist id="official-vendor-form-list">
                              {OFFICIAL_VENDORS.map((v) => (
                                <option key={v.id} value={v.name} />
                              ))}
                            </datalist>
                          </div>
                        ) : (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Nama Vendor (Hanya Lihat)
                            </label>
                            <div className="w-full rounded-lg border border-slate-200 bg-slate-100/80 px-2.5 py-2 text-xs font-semibold text-slate-700">
                              {vendorName.trim() || 'Belum diisi'}
                            </div>
                          </div>
                        )}
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Jam Penjemputan (Sesuai Paket Home)
                          </label>
                          <input
                            type="text"
                            value={tripTimeCustom}
                            onChange={(e) => setTripTimeCustom(e.target.value)}
                            placeholder={defaultTripTimeForBill || kwitansiTripScheduleId.pickupTime || '23.00 WIB'}
                            className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                          />
                        </div>
                      </div>

                      {isOwnerUnlocked ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Mode Harga Vendor
                            </label>
                            <select
                              value={vendorMode}
                              onChange={(e) => setVendorMode(e.target.value as BillVendorMode)}
                              className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                            >
                              <option value="lump_sum">Lump Sum (Borongan)</option>
                              <option value="itemized">Itemized (Per Item)</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Harga / Setoran Vendor (Rp)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={vendorLumpSum > 0 ? vendorLumpSum.toLocaleString('id-ID') : ''}
                              onChange={(e) => setVendorLumpSum(parseNumericInput(e.target.value))}
                              placeholder="0"
                              className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs font-mono font-bold text-slate-900 focus:border-[#0996F5] focus:outline-none"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
                          <span className="inline-flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                            <span>Edit Vendor, Harga Setor Vendor &amp; No. WA Vendor terkunci (Khusus Owner).</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleRequestOwnerUnlock(
                                'Masukkan sandi Owner untuk mengubah vendor & harga setor.'
                              )
                            }
                            className="px-2.5 py-1 rounded-md bg-amber-800 hover:bg-amber-900 text-[10.5px] font-bold text-white cursor-pointer shrink-0"
                          >
                            Buka Kunci Owner
                          </button>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Skema Pembayaran Pembukuan
                        </label>
                        <select
                          value={paymentSchemeChoice}
                          onChange={(e) =>
                            setPaymentSchemeChoice(e.target.value as 'auto' | BillPaymentScheme)
                          }
                          className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                        >
                          <option value="auto">
                            Otomatis (Ikuti Status Kwitansi:{' '}
                            {formData.status === 'LUNAS' ? 'Full Transfer ke Kita' : 'DP + Lapangan'})
                          </option>
                          <option value="full_to_us">Full Transfer ke Rekening Kita (full_to_us)</option>
                          <option value="dp_onsite">DP + Pelunasan di Lapangan (dp_onsite)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Block 4: Editable Item & Manual Price Table */}
            <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">4. Rincian Item &amp; Edit Harga Manual</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Semua nominal hasil kalkulator tetap bisa diubah manual kapan saja.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomItem}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0996F5] hover:bg-[#0284c7] text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Baris</span>
                </button>
              </div>

              <div className="space-y-3">
                {formData.items.map((item, idx) => {
                  const rowTotal = (Number(item.qty) || 0) * (Number(item.unitPrice) || 0);
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-neutral-200 bg-neutral-50/70 p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Item #{idx + 1}
                        </span>
                        {formData.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Deskripsi Item
                        </label>
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) => handleItemChange(item.id, 'description', e.target.value)}
                          placeholder="Deskripsi paket atau layanan"
                          className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="col-span-1 sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Qty
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.qty}
                            onChange={(e) =>
                              handleItemChange(item.id, 'qty', Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                          />
                        </div>
                        <div className="col-span-1 sm:col-span-5">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Harga Satuan (Rp)
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={item.unitPrice === 0 ? '' : item.unitPrice.toLocaleString('id-ID')}
                            onChange={(e) => handleItemChange(item.id, 'unitPrice', e.target.value)}
                            placeholder="0"
                            className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-4 flex items-center justify-between sm:block sm:text-right pt-2 sm:pt-0 border-t border-neutral-200/80 sm:border-t-0">
                          <div className="text-[11px] font-semibold text-slate-500 sm:mb-1">Subtotal</div>
                          <div className="sm:py-2 text-sm font-mono font-bold tabular-nums text-slate-900">
                            {formatRupiah(rowTotal)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Block 5: Metode Pembayaran, Diskon & Nominal Diterima */}
            <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-900">5. Pembayaran, Diskon &amp; Pengesahan</h2>

              {/* Payment Method Presets (BCA, E-Wallet, Cash) + Editable Field */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Pilih Metode Pembayaran (Bisa Diedit Setelah Dipilih)
                </label>
                <div className="grid grid-cols-3 gap-2 mb-2.5">
                  {activePaymentPresets.map((preset) => {
                    const isSelected = formData.paymentMethod === preset.value;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({ ...prev, paymentMethod: preset.value }))
                        }
                        className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#071A2B] text-white border-[#071A2B]'
                            : 'bg-white text-slate-700 border-neutral-300 hover:bg-neutral-50'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={formData.paymentMethod}
                  onChange={(e) => setFormData((prev) => ({ ...prev, paymentMethod: e.target.value }))}
                  placeholder="Edit teks metode pembayaran..."
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Diskon / Potongan Voucher (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formData.discount === 0 ? '' : formData.discount.toLocaleString('id-ID')}
                  onChange={(e) => {
                    const val = parseNumericInput(e.target.value);
                    setFormData((prev) => syncPaidByStatus({ ...prev, discount: val }));
                  }}
                  placeholder="0"
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                />
              </div>

              {/* Manual Grand Total Override + Paid Amount */}
              <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3.5 space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-semibold text-slate-700">
                    Edit Total Tagihan Secara Manual
                  </span>
                  <input
                    type="checkbox"
                    checked={formData.useManualTotal}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormData((prev) => {
                        const currentTotals = computeKwitansiTotals(prev);
                        const next = {
                          ...prev,
                          useManualTotal: checked,
                          manualTotal: checked ? currentTotals.grandTotal : prev.manualTotal,
                        };
                        return syncPaidByStatus(next);
                      });
                    }}
                    className="h-4 w-4 rounded border-neutral-300 accent-[#0996F5]"
                  />
                </label>

                {formData.useManualTotal && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Total Tagihan Custom (Rp)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formData.manualTotal === 0 ? '' : formData.manualTotal.toLocaleString('id-ID')}
                      onChange={(e) => {
                        const val = parseNumericInput(e.target.value);
                        setFormData((prev) => syncPaidByStatus({ ...prev, manualTotal: val }));
                      }}
                      className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-mono font-bold tabular-nums text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                    />
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      Nominal Diterima Sekarang (Rp)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            status: 'DP',
                            paidAmount: Math.round(totals.grandTotal * 0.3),
                          }))
                        }
                        className="px-2 py-0.5 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        30% DP
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            status: 'DP',
                            paidAmount: Math.round(totals.grandTotal * 0.5),
                          }))
                        }
                        className="px-2 py-0.5 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        50%
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            status: 'LUNAS',
                            paidAmount: totals.grandTotal,
                          }))
                        }
                        className="px-2 py-0.5 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        100% Lunas
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formData.paidAmount === 0 ? '' : formData.paidAmount.toLocaleString('id-ID')}
                    onChange={(e) => {
                      const val = parseNumericInput(e.target.value);
                      setFormData((prev) => ({ ...prev, paidAmount: val }));
                    }}
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base font-mono font-bold tabular-nums text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Sisa Pembayaran:</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        totals.remainingAmount > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {totals.remainingAmount > 0 ? formatRupiah(totals.remainingAmount) : 'Rp 0 (Lunas)'}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Terbilang (Otomatis sesuai bahasa output, kosongkan untuk otomatis)
                </label>
                <input
                  type="text"
                  value={formData.customTerbilang}
                  onChange={(e) => setFormData((prev) => ({ ...prev, customTerbilang: e.target.value }))}
                  placeholder={formatAmountInWords(totals.paidAmount, formData.language)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                />
              </div>

              {/* Admin Selector (Achmad / Fila) with automatic signature switch */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Pilih Admin &amp; Tanda Tangan Elektronik
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['achmad', 'fila'] as KwitansiAdminKey[]).map((key) => {
                    const active = formData.adminKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            adminKey: key,
                            issuerName: ADMIN_SIGNATURES[key].defaultIssuerName,
                          }))
                        }
                        className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#071A2B] text-white border-[#071A2B]'
                            : 'bg-white text-slate-700 border-neutral-300 hover:bg-neutral-50'
                        }`}
                      >
                        {ADMIN_SIGNATURES[key].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Nama Penerima / Admin
                  </label>
                  <input
                    type="text"
                    value={formData.issuerName}
                    onChange={(e) => {
                      const val = e.target.value;
                      const lower = val.toLowerCase();
                      setFormData((prev) => ({
                        ...prev,
                        issuerName: val,
                        adminKey: lower.includes('fila')
                          ? 'fila'
                          : lower.includes('achmad') || lower.includes('ahmad')
                          ? 'achmad'
                          : prev.adminKey,
                      }));
                    }}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Jabatan / Perusahaan
                  </label>
                  <input
                    type="text"
                    value={formData.issuerTitle}
                    onChange={(e) => setFormData((prev) => ({ ...prev, issuerTitle: e.target.value }))}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Catatan Kwitansi
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                />
              </div>
            </div>
          </section>

          {/* RIGHT: Live Official Receipt Preview + Export Bar */}
          <section className="lg:col-span-7 xl:col-span-7 lg:sticky lg:top-22 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">Pratinjau Kwitansi Resmi</h2>
                <p className="text-xs text-slate-500">
                  Output bahasa{' '}
                  <span className="font-semibold text-slate-700">
                    {KWITANSI_LANGUAGE_OPTIONS.find((o) => o.code === formData.language)?.label}
                  </span>{' '}
                  · stempel {labels.stampText[formData.status].title} &amp; tanda tangan elektronik.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  className="inline-flex items-center rounded-lg border border-neutral-300 bg-white p-0.5"
                  role="radiogroup"
                  aria-label="Saklar bahasa output kwitansi"
                >
                  {KWITANSI_LANGUAGE_OPTIONS.map((opt) => {
                    const active = formData.language === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleOutputLanguageChange(opt.code)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#071A2B] text-white'
                            : 'text-slate-600 hover:bg-neutral-100'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <div className="hidden md:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadPng}
                    disabled={isExportingPng}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 disabled:opacity-60 text-xs font-semibold text-slate-900 cursor-pointer"
                  >
                    <ImageDown className="w-4 h-4 text-[#0996F5]" />
                    <span>{isExportingPng ? 'Menyiapkan PNG...' : 'Simpan PNG'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    disabled={isExportingPdf}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0996F5] hover:bg-[#0284c7] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>{isExportingPdf ? 'Menyiapkan PDF...' : 'Simpan PDF'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Live 2-Way Sync Status Bar + Kirim Kwitansi Lunas ke WA Customer */}
            {activeSyncMeta && (
              <div
                className={`mb-3 rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                  isBookingCancelled
                    ? 'border-red-200 bg-red-50'
                    : formData.status === 'LUNAS'
                    ? 'border-emerald-200 bg-emerald-50'
                    : isBookingRescheduled
                    ? 'border-sky-200 bg-sky-50'
                    : 'border-amber-200 bg-amber-50'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {isBookingCancelled ? (
                    <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  ) : formData.status === 'LUNAS' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : isBookingRescheduled ? (
                    <CalendarClock className="w-5 h-5 text-[#0996F5] shrink-0 mt-0.5" />
                  ) : (
                    <RefreshCw className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 text-xs">
                    <div className="font-bold text-slate-900">
                      {isBookingCancelled
                        ? 'Status Pembukuan: DIBATALKAN'
                        : formData.status === 'LUNAS'
                        ? 'Status Pembukuan: LUNAS (Sinkron Real-Time)'
                        : isBookingRescheduled
                        ? 'Status Pembukuan: RESCHEDULED'
                        : 'Tersinkron Real-Time dengan wisatabromo.co bill'}
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      {isBookingCancelled && formData.refundAmount
                        ? `Refund: ${formatRupiah(formData.refundAmount)}`
                        : formData.status === 'LUNAS' && formData.paidOffAt
                        ? `Tanggal Pelunasan: ${formatPaidOffDateLabel(formData.paidOffAt)}`
                        : isBookingRescheduled && formData.rescheduleFromDate
                        ? `Dipindah dari ${formatPaidOffDateLabel(formData.rescheduleFromDate)} → ${formatPaidOffDateLabel(formData.tripDate)}`
                        : `Kode Publik: ${activeSyncMeta.publicInvoiceCode}`}
                    </div>
                  </div>
                </div>

                {activeWhatsAppUrl && (
                  <a
                    href={activeWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold text-white whitespace-nowrap shrink-0 transition-colors ${
                      formData.status === 'LUNAS' && !isBookingCancelled
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-[#071A2B] hover:bg-[#0f2c47]'
                    }`}
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>
                      {formData.status === 'LUNAS' && !isBookingCancelled
                        ? 'Kirim Kwitansi Lunas ke WA Customer'
                        : 'Kirim Link Kwitansi ke WA Customer'}
                    </span>
                  </a>
                )}
              </div>
            )}

            {/* Responsive Auto-Scaled Frame: Fits 100% full-width on Mobile with Zero Overflow */}
            <div
              ref={previewContainerRef}
              data-kwitansi-preview-frame="true"
              className="w-full overflow-hidden rounded-xl"
              style={{
                height:
                  previewScale < 1 && receiptNaturalHeight > 0
                    ? `${Math.ceil(receiptNaturalHeight * previewScale)}px`
                    : 'auto',
              }}
            >
              <div
                data-kwitansi-preview-scaler="true"
                style={{
                  width: previewScale < 1 ? '680px' : '100%',
                  transform: previewScale < 1 ? `scale(${previewScale})` : 'none',
                  transformOrigin: 'top left',
                }}
              >
                {/*
                  IMPORTANT: Everything inside receiptRef uses explicit hex/rgba inline styles
                  (zero Tailwind v4 oklch/oklab dependencies) so html2canvas PNG export renders
                  cleanly and identically across all browsers.
                */}
                <div
                  ref={receiptRef}
                  lang={formData.language === 'zh' ? 'zh-CN' : formData.language}
                  style={{
                    width: previewScale < 1 ? '680px' : '100%',
                    minWidth: '680px',
                    backgroundColor: '#FFFFFF',
                    color: '#0F172A',
                    border: '1px solid #E2E8F0',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    fontFamily:
                      "'Plus Jakarta Sans', 'PingFang SC', 'Noto Sans SC', 'Hiragino Sans GB', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
                    boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
                  }}
                >
                {/* Receipt Header (Dark Navy Kop + High-Contrast White Logo) */}
                <div
                  style={{
                    backgroundColor: '#071A2B',
                    color: '#FFFFFF',
                    padding: '24px 28px 22px 28px',
                    borderBottom: '4px solid #0996F5',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '16px',
                  }}
                >
                  <div>
                    <img
                      src={whiteLogoImg || '/wisatabromo-footer-logo.png'}
                      alt="WisataBromo.co"
                      style={{ height: '46px', width: 'auto', objectFit: 'contain', display: 'block', marginBottom: '8px' }}
                    />
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#E2E8F0', lineHeight: 1.5 }}>
                      PT Global Travel Healing
                    </div>
                    <div style={{ fontSize: '11px', color: '#94A3B8', lineHeight: 1.5 }}>
                      WA: +62 812 2229 0318 · cs@wisatabromo.co · wisatabromo.co
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: '24px', fontWeight: 800, letterSpacing: '0.06em', color: '#FFFFFF', lineHeight: 1.1 }}>
                      {labels.docTitle}
                    </div>
                    <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.12em', color: '#7DD3FC', marginTop: '4px' }}>
                      {labels.docSubtitle}
                    </div>
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#FFFFFF',
                        marginTop: '8px',
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      }}
                    >
                      {labels.noPrefix}
                      {formData.receiptNumber || '-'}
                    </div>
                  </div>
                </div>

                {/* Receipt Body */}
                <div style={{ padding: '24px 28px 26px 28px', backgroundColor: '#FFFFFF' }}>
                  {/* Customer & Date Strip */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '20px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      padding: '16px 18px',
                      marginBottom: '16px',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '4px' }}>
                        {labels.receivedFrom}
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', marginBottom: '4px' }}>
                        {formData.customerName.trim() || labels.customerFallback}
                      </div>
                      <div style={{ fontSize: '12px', color: '#475569', lineHeight: 1.5 }}>
                        {[
                          formData.customerPhone.trim() ? `WA: ${formData.customerPhone.trim()}` : '',
                          formData.customerEmail.trim() ? formData.customerEmail.trim() : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || labels.guestFallback}
                      </div>
                      {(formData.tripDate || formData.pickupLocation.trim()) && (
                        <div style={{ fontSize: '12px', color: '#334155', marginTop: '4px', lineHeight: 1.5, fontWeight: 600 }}>
                          {[
                            formData.tripDate
                              ? `${receiptTripDateLabel}: ${formatReceiptDate(formData.tripDate, formData.language)}`
                              : '',
                            formData.pickupLocation.trim()
                              ? `${labels.pickupPrefix}: ${formData.pickupLocation.trim()}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                      {departureScheduleDisplay && (
                        <div style={{ fontSize: '11.5px', color: '#0369A1', marginTop: '3px', lineHeight: 1.45, fontWeight: 700 }}>
                          {formData.language === 'zh'
                            ? '出发 / 接送时间: '
                            : formData.language === 'en'
                            ? 'Pickup / Departure: '
                            : 'Berangkat / Jemput: '}
                          {departureScheduleDisplay}
                        </div>
                      )}
                      {isBookingRescheduled && formData.rescheduleFromDate && (
                        <div style={{ fontSize: '11px', color: '#0369A1', marginTop: '3px', fontWeight: 700 }}>
                          Reschedule: {formatReceiptDate(formData.rescheduleFromDate, formData.language)} →{' '}
                          {formatReceiptDate(formData.tripDate, formData.language)}
                        </div>
                      )}
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '4px' }}>
                        {labels.receiptDateLabel}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', marginBottom: '10px' }}>
                        {formatReceiptDate(formData.receiptDate, formData.language)}
                      </div>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '5px 12px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 800,
                          letterSpacing: '0.06em',
                          backgroundColor: statusBadgeStyle.backgroundColor,
                          color: statusBadgeStyle.color,
                          border: `1px solid ${statusBadgeStyle.borderColor}`,
                        }}
                      >
                        {statusBadgeStyle.label}
                      </span>
                      {!isBookingCancelled && formData.status === 'LUNAS' && formData.paidOffAt && (
                        <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#166534', marginTop: '6px' }}>
                          {formData.language === 'zh'
                            ? '付清日期: '
                            : formData.language === 'en'
                            ? 'Paid off: '
                            : 'Tgl. Pelunasan: '}
                          {formatReceiptDate(formData.paidOffAt.split('T')[0], formData.language)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Terbilang / Amount in Words Box */}
                  <div
                    style={{
                      backgroundColor: '#EFF6FF',
                      border: '1px solid #BFDBFE',
                      borderRadius: '8px',
                      padding: '12px 16px',
                      marginBottom: '20px',
                    }}
                  >
                    <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#1E40AF', marginBottom: '4px' }}>
                      {labels.amountInWordsLabel}
                    </div>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        fontStyle: formData.language === 'zh' ? 'normal' : 'italic',
                        color: '#0F172A',
                        lineHeight: 1.45,
                      }}
                    >
                      "{displayTerbilang}"
                    </div>
                  </div>

                  {/* Itemized Table */}
                  <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color: '#334155', marginBottom: '8px' }}>
                    {labels.itemsSectionTitle}
                  </div>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      marginBottom: '20px',
                      fontSize: '12.5px',
                    }}
                  >
                    <thead>
                      <tr style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}>
                        <th style={{ padding: '10px 10px', textAlign: 'left', fontWeight: 700, fontSize: '10.5px', width: '36px' }}>
                          {labels.colNo}
                        </th>
                        <th style={{ padding: '10px 10px', textAlign: 'left', fontWeight: 700, fontSize: '10.5px' }}>
                          {labels.colDesc}
                        </th>
                        <th style={{ padding: '10px 10px', textAlign: 'right', fontWeight: 700, fontSize: '10.5px', width: '54px' }}>
                          {labels.colQty}
                        </th>
                        <th style={{ padding: '10px 10px', textAlign: 'right', fontWeight: 700, fontSize: '10.5px', width: '130px' }}>
                          {labels.colUnitPrice}
                        </th>
                        <th style={{ padding: '10px 10px', textAlign: 'right', fontWeight: 700, fontSize: '10.5px', width: '135px' }}>
                          {labels.colSubtotal}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {formData.items.map((item, idx) => {
                        const rowSub = (Number(item.qty) || 0) * (Number(item.unitPrice) || 0);
                        return (
                          <tr
                            key={item.id}
                            style={{
                              backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                              borderBottom: '1px solid #E2E8F0',
                            }}
                          >
                            <td style={{ padding: '10px 10px', color: '#64748B', verticalAlign: 'top' }}>{idx + 1}</td>
                            <td style={{ padding: '10px 10px', color: '#0F172A', fontWeight: 600, verticalAlign: 'top', lineHeight: 1.45 }}>
                              {item.description.trim() || '-'}
                            </td>
                            <td
                              style={{
                                padding: '10px 10px',
                                textAlign: 'right',
                                color: '#334155',
                                verticalAlign: 'top',
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              }}
                            >
                              {item.qty}
                            </td>
                            <td
                              style={{
                                padding: '10px 10px',
                                textAlign: 'right',
                                color: '#334155',
                                verticalAlign: 'top',
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              }}
                            >
                              {formatRupiah(item.unitPrice)}
                            </td>
                            <td
                              style={{
                                padding: '10px 10px',
                                textAlign: 'right',
                                color: '#0F172A',
                                fontWeight: 700,
                                verticalAlign: 'top',
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              }}
                            >
                              {formatRupiah(rowSub)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {/* Bottom Split: Payment Method + Totals */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '20px',
                      marginBottom: '22px',
                    }}
                  >
                    <div
                      style={{
                        width: '48%',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        padding: '14px 16px',
                      }}
                    >
                      <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '4px' }}>
                        {labels.paymentMethodLabel}
                      </div>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', paddingBottom: '10px', borderBottom: '1px solid #E2E8F0', lineHeight: 1.45 }}>
                        {formData.paymentMethod.trim() || labels.paymentFallback}
                      </div>
                      <div style={{ fontSize: '10px', fontWeight: 800, letterSpacing: '0.06em', color: '#1E40AF', marginTop: '10px', marginBottom: '6px' }}>
                        {labels.officialAccountsHeading}
                      </div>
                      <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.55 }}>
                        • {labels.officialAccounts[0]}
                      </div>
                      <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155', lineHeight: 1.55, marginTop: '2px' }}>
                        • {labels.officialAccounts[1]}
                      </div>
                    </div>

                    <div style={{ width: '48%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', padding: '5px 4px', color: '#475569' }}>
                        <span>{labels.subtotalLabel}</span>
                        <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: '#0F172A', fontWeight: 600 }}>
                          {formatRupiah(totals.itemsSubtotal)}
                        </span>
                      </div>

                      {totals.safeDiscount > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', padding: '5px 4px', color: '#16A34A' }}>
                          <span>{labels.discountLabel}</span>
                          <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontWeight: 700 }}>
                            -{formatRupiah(totals.safeDiscount)}
                          </span>
                        </div>
                      )}

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '13px',
                          fontWeight: 700,
                          padding: '8px 4px',
                          marginTop: '4px',
                          borderTop: '1px solid #E2E8F0',
                          color: '#0F172A',
                        }}
                      >
                        <span>{labels.grandTotalLabel}</span>
                        <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                          {formatRupiah(totals.grandTotal)}
                        </span>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          backgroundColor: '#071A2B',
                          color: '#FFFFFF',
                          borderRadius: '8px',
                          padding: '11px 14px',
                          marginTop: '6px',
                        }}
                      >
                        <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', color: '#CBD5E1' }}>
                          {labels.amountReceivedLabel}
                        </span>
                        <span
                          style={{
                            fontSize: '15px',
                            fontWeight: 800,
                            color: '#FFFFFF',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          }}
                        >
                          {formatRupiah(totals.paidAmount)}
                        </span>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          padding: '8px 4px 2px 4px',
                          color: totals.remainingAmount > 0 ? '#B45309' : '#166534',
                        }}
                      >
                        <span>{labels.remainingBalanceLabel}</span>
                        <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                          {totals.remainingAmount > 0 ? formatRupiah(totals.remainingAmount) : labels.paidZeroLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Notes & Electronic Signature + Overlapping Anti-Counterfeit Security Stamp */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '20px',
                      paddingTop: '18px',
                      borderTop: '1px solid #E2E8F0',
                    }}
                  >
                    {/* Notes */}
                    <div style={{ width: '53%' }}>
                      <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '6px' }}>
                        {labels.notesLabel}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#475569', lineHeight: 1.6 }}>
                        {formData.notes.trim() || labels.defaultNote}
                      </div>
                    </div>

                    {/* Electronic Signature Block with Overlapping Security Stamp */}
                    <div style={{ width: '43%', textAlign: 'center', position: 'relative' }}>
                      <div style={{ fontSize: '11.5px', color: '#475569' }}>
                        {labels.cityPrefix}
                        {formatReceiptDate(formData.receiptDate, formData.language)}
                      </div>
                      <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0F172A', marginTop: '2px' }}>
                        {labels.receiverRole}
                      </div>

                      <div
                        style={{
                          position: 'relative',
                          height: '78px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          margin: '4px 0',
                        }}
                      >
                        {securityStampDataUrl && !isBookingCancelled && (
                          <img
                            src={securityStampDataUrl}
                            alt={`Stempel Resmi ${labels.stampText[formData.status].title}`}
                            style={{
                              position: 'absolute',
                              left: '2px',
                              top: '-22px',
                              width: '120px',
                              height: '120px',
                              objectFit: 'contain',
                              pointerEvents: 'none',
                              zIndex: 2,
                              opacity: 0.94,
                            }}
                          />
                        )}
                        <img
                          src={activeSignaturePath}
                          alt={`Tanda Tangan Elektronik ${formData.issuerName}`}
                          style={{
                            maxHeight: '68px',
                            maxWidth: '165px',
                            width: 'auto',
                            height: 'auto',
                            objectFit: 'contain',
                            display: 'block',
                            position: 'relative',
                            zIndex: 1,
                            marginLeft: '22px',
                          }}
                        />
                      </div>

                      <div style={{ borderTop: '1px solid #94A3B8', paddingTop: '6px', position: 'relative', zIndex: 3 }}>
                        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>
                          {formData.issuerName.trim() || ADMIN_SIGNATURES[formData.adminKey].defaultIssuerName}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748B', marginTop: '1px' }}>
                          {formData.issuerTitle.trim() || 'PT Global Travel Healing'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Terms & Conditions */}
                  <div
                    style={{
                      marginTop: '20px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      padding: '14px 16px',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 800,
                        letterSpacing: '0.06em',
                        color: '#0F172A',
                        marginBottom: '8px',
                      }}
                    >
                      {labels.termsHeading}
                    </div>
                    <div style={{ fontSize: '10.5px', color: '#334155', lineHeight: 1.55 }}>
                      {labels.terms.map((term, index) => (
                        <div key={index} style={{ marginBottom: index === labels.terms.length - 1 ? '0px' : '4px' }}>
                          {term}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Receipt Footer Strip */}
                <div
                  style={{
                    backgroundColor: '#F8FAFC',
                    borderTop: '1px solid #E2E8F0',
                    padding: '10px 28px',
                    textAlign: 'center',
                    fontSize: '10.5px',
                    color: '#64748B',
                  }}
                >
                  {labels.footerLine}
                </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Tab 1 Operational Transactions List with Quick Actions */}
        {billAdminUser && (
          <BookingOperationsTable
            records={enrichedSyncedRecords}
            activeReconciliationId={activeSyncMeta?.reconciliationId ?? null}
            isOwnerUnlocked={isOwnerUnlocked}
            workspaceAccessToken={workspaceAccessToken}
            isConnectingWorkspace={isConnectingWorkspace}
            onConnectWorkspace={handleConnectGoogleWorkspace}
            onLoadRecord={handleLoadSyncedRecord}
            onOpenModal={(type, record) => setActionModal({ type, record })}
            onRequestOwnerUnlock={handleRequestOwnerUnlock}
            onRecordDeleted={(deletedId, deletedReceipt) => {
              const normDeleted = normalizeBookingSyncKey(deletedReceipt);
              if (normDeleted) {
                syncedWebBookingCodesRef.current.add(normDeleted);
              }
              setSyncedRecords((prev) => {
                const next = prev.filter(
                  (r) =>
                    r.id !== deletedId &&
                    (!normDeleted || normalizeBookingSyncKey(r.receiptNumber) !== normDeleted)
                );
                syncedRecordsRef.current = next;
                const sheetId = loadSavedSpreadsheetId();
                const wsToken = workspaceTokenRef.current;
                if (sheetId && wsToken) {
                  void syncAccountingToGoogleSheets(
                    sheetId,
                    next,
                    expensesRef.current,
                    wsToken
                  ).catch(() => {});
                }
                return next;
              });
              setWebBookingsList((prev) =>
                prev.filter(
                  (b) => !normDeleted || normalizeBookingSyncKey(b.bookingCode) !== normDeleted
                )
              );
              setCloudTombstoneVersion((v) => v + 1);
            }}
            onFeedback={(msg) => setExportFeedback({ type: 'success', text: msg })}
          />
        )}
          </>
        ) : (activeTab === 'vendor' || activeTab === 'reminder' || activeTab === 'accounting') &&
          !isOwnerUnlocked ? (
          <div className="max-w-md mx-auto my-8 bg-white border border-neutral-200 rounded-2xl p-6 sm:p-8 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  {activeTab === 'reminder'
                    ? 'Pengingat WA Customer & Vendor (Khusus Owner)'
                    : 'Area Pembukuan & Vendor Khusus Owner'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Terproteksi dari akses admin staf (pengingat WA customer &amp; vendor, setoran vendor, nomor WA vendor, &amp; laba rugi).
                </p>
              </div>
            </div>

            <form onSubmit={handleOwnerFinanceLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="owner-finance-password-tab"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5"
                >
                  Password Pembukuan Owner
                </label>
                <div className="relative">
                  <input
                    id="owner-finance-password-tab"
                    type={showOwnerPassword ? 'text' : 'password'}
                    value={ownerPasswordInput}
                    onChange={(e) => {
                      setOwnerPasswordInput(e.target.value);
                      if (ownerAuthError) setOwnerAuthError(null);
                    }}
                    placeholder="Masukkan password pembukuan owner"
                    autoFocus
                    autoComplete="current-password"
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerPassword((prev) => !prev)}
                    aria-label={showOwnerPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {ownerAuthError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{ownerAuthError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isAuthenticatingOwner}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isAuthenticatingOwner ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4 text-amber-300" />
                )}
                <span>
                  {isAuthenticatingOwner ? 'Memverifikasi...' : 'Buka Area Pembukuan & Vendor'}
                </span>
              </button>
            </form>
          </div>
        ) : !billAdminUser ? (
          <div className="max-w-lg mx-auto my-8 bg-white border border-neutral-200 rounded-2xl p-6 sm:p-8 text-center shadow-xs space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#0996F5] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Hubungkan Akun Admin Pembukuan
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed">
                Masuk dengan akun <span className="font-mono font-bold text-slate-800">{BILL_ADMIN_EMAIL}</span> via Google atau Password (khusus HP tanpa popup) untuk mengakses data real-time Firestore wisatabromo.co bill.
              </p>
            </div>
            {billError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 text-left space-y-2">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words whitespace-pre-wrap leading-relaxed">{billError}</span>
                </div>
                {billError.includes('Email/Password belum diaktifkan') && (
                  <a
                    href={FIREBASE_PROVIDERS_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-red-300 text-[11px] font-bold text-red-800 hover:bg-red-100"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Buka Firebase Console (Aktifkan Email/Password)</span>
                  </a>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={handleBillGoogleSignIn}
              disabled={isSigningInBill || isSigningInBillPass || !billAuthReady}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
            >
              {isSigningInBill ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-sky-300" />
              )}
              <span>
                {isSigningInBill ? 'Menghubungkan Google...' : 'Login Google Admin'}
              </span>
            </button>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-neutral-200" />
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                atau Email &amp; Password (HP)
              </span>
              <div className="h-px flex-1 bg-neutral-200" />
            </div>

            <form onSubmit={handleBillPasswordSignIn} className="space-y-3 text-left">
              <input
                type="email"
                value={billEmailInput}
                onChange={(e) => {
                  setBillEmailInput(e.target.value);
                  if (billError) setBillError(null);
                }}
                placeholder={BILL_ADMIN_EMAIL}
                autoComplete="email"
                className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
              />
              <div className="relative">
                <input
                  type={showBillPassword ? 'text' : 'password'}
                  value={billPasswordInput}
                  onChange={(e) => {
                    setBillPasswordInput(e.target.value);
                    if (billError) setBillError(null);
                  }}
                  placeholder="Password admin pembukuan"
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowBillPassword((p) => !p)}
                  aria-label={showBillPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showBillPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={isSigningInBillPass || isSigningInBill || !billAuthReady}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-xl bg-[#0996F5] hover:bg-[#0284c7] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isSigningInBillPass ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                <span>
                  {isSigningInBillPass ? 'Memverifikasi...' : 'Masuk dengan Email & Password'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleSendBillPasswordReset()}
                disabled={isSendingBillReset || !billAuthReady}
                className="w-full text-center text-[11px] font-semibold text-sky-700 hover:underline disabled:opacity-60 cursor-pointer"
              >
                {isSendingBillReset ? 'Mengirim link reset...' : 'Lupa / Reset Password?'}
              </button>
            </form>
          </div>
        ) : activeTab === 'vendor' ? (
          <VendorSettlementTab
            records={enrichedSyncedRecords}
            isOwnerUnlocked={isOwnerUnlocked}
            onFeedback={(msg) => setExportFeedback({ type: 'success', text: msg })}
          />
        ) : activeTab === 'reminder' ? (
          <ReminderScheduleTab
            records={enrichedSyncedRecords}
            isOwnerUnlocked={isOwnerUnlocked}
            workspaceAccessToken={workspaceAccessToken}
            isConnectingWorkspace={isConnectingWorkspace}
            onConnectWorkspace={handleConnectGoogleWorkspace}
            onFeedback={(msg) => setExportFeedback({ type: 'success', text: msg })}
          />
        ) : (
          <AccountingLedgerTab
            records={enrichedSyncedRecords}
            expenses={expenses}
            workspaceAccessToken={workspaceAccessToken}
            isConnectingWorkspace={isConnectingWorkspace}
            onConnectWorkspace={handleConnectGoogleWorkspace}
            onFeedback={(msg) => setExportFeedback({ type: 'success', text: msg })}
          />
        )}
      </main>

      {/* Owner Finance Unlock Modal (triggered from header or operational form) */}
      {showOwnerUnlockModal && !isOwnerUnlocked && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Verifikasi Password Owner"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-slate-50">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-700" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  Buka Mode Owner (Pembukuan &amp; Vendor)
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCloseOwnerUnlockModal}
                disabled={isAuthenticatingOwner}
                aria-label="Tutup dialog"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleOwnerFinanceLogin} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                {ownerUnlockReason ? (
                  <span className="font-semibold text-slate-800">{ownerUnlockReason}</span>
                ) : (
                  <>
                    Masukkan sandi Owner untuk membuka <strong>Harga Setor Vendor</strong>, <strong>No. WA Vendor</strong>, <strong>Edit Vendor</strong>, <strong>Chat WA Vendor</strong>, <strong>Pengingat WA</strong>, <strong>Setoran Vendor</strong>, dan <strong>Laba Rugi</strong>.
                  </>
                )}
              </p>
              <div>
                <label
                  htmlFor="owner-finance-password-modal"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5"
                >
                  Password Pembukuan Owner
                </label>
                <div className="relative">
                  <input
                    id="owner-finance-password-modal"
                    type={showOwnerPassword ? 'text' : 'password'}
                    value={ownerPasswordInput}
                    onChange={(e) => {
                      setOwnerPasswordInput(e.target.value);
                      if (ownerAuthError) setOwnerAuthError(null);
                    }}
                    placeholder="Masukkan password owner"
                    autoFocus
                    autoComplete="current-password"
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none focus:ring-2 focus:ring-[#0996F5]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerPassword((prev) => !prev)}
                    aria-label={showOwnerPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {ownerAuthError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{ownerAuthError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCloseOwnerUnlockModal}
                  disabled={isAuthenticatingOwner}
                  className="px-3.5 py-2 rounded-xl border border-neutral-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isAuthenticatingOwner}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
                >
                  {isAuthenticatingOwner ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span>{isAuthenticatingOwner ? 'Memverifikasi...' : 'Buka Kunci Owner'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Atur / Ubah Password Login Admin HP (Firebase Email/Password) */}
      {showBillSetupModal && billAdminUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bill-setup-pass-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200 text-[#0996F5] flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="bill-setup-pass-title" className="text-base font-extrabold text-slate-900">
                    {hasBillPasswordProvider(billAdminUser)
                      ? 'Ubah Password Login HP'
                      : 'Atur Password Login Admin'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono">{BILL_ADMIN_EMAIL}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBillSetupModal(false)}
                aria-label="Tutup modal atur password"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11.5px] text-amber-900 leading-relaxed">
              Password ini dipakai untuk masuk sinkron pembukuan di HP lain tanpa popup Google. Pastikan fitur{' '}
              <strong>Email/Password</strong> sudah di-<strong>Enable</strong> di Firebase Console project{' '}
              <span className="font-mono font-bold">analog-mason-183d0</span>.
            </div>

            <form onSubmit={handleSetBillAdminPassword} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Password Baru (minimal 6 karakter)
                </label>
                <div className="relative">
                  <input
                    type={showBillSetupPassword ? 'text' : 'password'}
                    value={billSetupPassword}
                    onChange={(e) => {
                      setBillSetupPassword(e.target.value);
                      if (billSetupError) setBillSetupError(null);
                    }}
                    placeholder="Masukkan password baru"
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBillSetupPassword((p) => !p)}
                    aria-label={showBillSetupPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showBillSetupPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Ulangi Password Baru
                </label>
                <input
                  type={showBillSetupPassword ? 'text' : 'password'}
                  value={billSetupConfirm}
                  onChange={(e) => {
                    setBillSetupConfirm(e.target.value);
                    if (billSetupError) setBillSetupError(null);
                  }}
                  placeholder="Ketik ulang password baru"
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0996F5] focus:outline-none"
                />
              </div>

              {billSetupError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{billSetupError}</span>
                  </div>
                  {billSetupError.includes('Email/Password belum diaktifkan') && (
                    <a
                      href={FIREBASE_PROVIDERS_CONSOLE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-red-300 text-[11px] font-bold text-red-800 hover:bg-red-100"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Aktifkan Email/Password di Firebase Console</span>
                    </a>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isSettingBillPass}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isSettingBillPass ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-sky-300" />
                )}
                <span>{isSettingBillPass ? 'Menyimpan...' : 'Aktifkan Password Admin'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Operational Quick-Action Modals (Tandai Lunas, Reschedule, Batalkan Trip) */}
      <BookingActionModals
        modalType={actionModal.type}
        record={actionModal.record}
        onClose={() => setActionModal({ type: null, record: null })}
        onSuccess={(msg) => {
          setExportFeedback({ type: 'success', text: msg });
          const sheetId = loadSavedSpreadsheetId();
          const wsToken = workspaceTokenRef.current;
          if (sheetId && wsToken) {
            window.setTimeout(() => {
              void syncAccountingToGoogleSheets(
                sheetId,
                syncedRecordsRef.current,
                expensesRef.current,
                wsToken
              ).catch(() => {});
            }, 900);
          }
        }}
      />

      {/* Mobile Sticky Bottom Action Bar (Thumb Zone — Tab 1 only) */}
      {activeTab === 'kwitansi' && (
        <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/90 px-3.5 py-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.05)]">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={isExportingPng}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60 text-xs font-semibold text-slate-800 whitespace-nowrap transition-all cursor-pointer"
            >
              <ImageDown className="w-4 h-4 text-[#0996F5] shrink-0" />
              <span>{isExportingPng ? 'Menyiapkan...' : 'Download PNG'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] active:scale-[0.98] disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap transition-all cursor-pointer"
            >
              <FileDown className="w-4 h-4 text-sky-300 shrink-0" />
              <span>{isExportingPdf ? 'Menyiapkan...' : 'Download PDF'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
