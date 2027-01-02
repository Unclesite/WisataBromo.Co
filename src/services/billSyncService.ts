import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  billAuth,
  billDb,
  BillOperationType,
  buildBillFirestoreErrorInfo,
  ensureFreshBillAdminToken,
  handleBillFirestoreError,
  isAuthorizedBillAdmin,
} from './billFirebase';
import {
  KWITANSI_LABELS,
  KwitansiData,
  KwitansiItem,
  computeKwitansiTotals,
  formatRupiah,
} from '../utils/kwitansiExport';
import { calculateBromoTripSchedule, checkIsHighSeason } from '../utils/highSeasonCalendar';
import {
  OFFICIAL_VENDORS,
  type OfficialVendorContact,
  buildApiWhatsAppUrl,
  buildVendorDirectWaUrl,
  normalizeWaDigits,
} from '../data/vendorDirectory';
import {
  auth as webBookingAuth,
  deleteBookingFromFirestore,
  isWebBookingAdminUser,
  recordCloudDeletedBookingKeys,
  updateBookingInFirestore,
  type StoredBookingRecord,
} from './firestoreBookingService';
import {
  BOOKED_AT_MARKER_PREFIX,
  clearPendingBillDelete,
  getCandidateBookingCodes,
  getPendingBillDeletes,
  isBookingDeletedTombstone,
  markBookingDeletedTombstone,
  normalizeBookingSyncKey,
  parseFlexibleTimestampMs,
  resolveEffectiveBookingDateInfo,
  resolveEffectiveBookingTimestampMs,
  type EffectiveBookingDateInfo,
} from './deletePasswordService';
import {
  encodePicnicNotesTag,
  extractPicnicCategoriesFromBooking,
  findPicnicPackageByBooking,
  formatPicnicBreakfastTime,
  normalizePicnicLocationLabel,
  parsePicnicNotesTag,
} from '../utils/picnicMenuHelpers';

export type BillPaymentScheme = 'dp_onsite' | 'full_to_us';
export type BillBookingStatus = 'active' | 'rescheduled' | 'cancelled';
export type BillVendorMode = 'lump_sum' | 'itemized';
export type BillPaidOffMethod = 'none' | 'transfer_to_us' | 'cash_onsite_vendor';
export type BillCancelPolicy = 'none' | 'dp_forfeited' | 'refunded';

export type ExpenseCategory = 'iklan' | 'hosting_domain' | 'operasional';
export type ExpensePaymentMethod =
  | 'transfer_bank'
  | 'dana_ewallet'
  | 'kartu_kredit'
  | 'tunai_lainnya';

export const CANONICAL_PUBLIC_ORIGIN = 'https://wisatabromo.co';

export interface BillReconciliationRecord {
  id: string;
  ownerId: string;
  title: string;
  customerName: string;
  customerPhone: string;
  receiptNumber: string;
  vendorName: string;
  tripDate: string;
  tripEndDate: string;
  tripTime: string;
  tripOrigin: string;
  tripDestination: string;
  paxCount: number;
  vendorMode: BillVendorMode;
  vendorLumpSum: number;
  paymentScheme: BillPaymentScheme;
  dpPaidAmount: number;
  taxRate: number;
  discountAmount: number;
  extraCost: number;
  totalCustomer: number;
  totalVendor: number;
  netMargin: number;
  itemCount: number;
  matchedCount: number;
  status: string;
  sourceApp: string;
  bookingStatus: BillBookingStatus | string;
  customerPaidOff: boolean;
  paidOffMethod: string;
  paidOffAt: string;
  vendorSettled: boolean;
  vendorSettledAt: string;
  cancelPolicy: string;
  refundAmount: number;
  rescheduleFromDate: string;
  publicInvoiceCode: string;
  customerFileNames: string[];
  vendorFileNames: string[];
  notes: string;
  itemsSummary?: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BillPublicInvoiceRecord {
  ownerId: string;
  reconciliationId: string;
  invoiceCode: string;
  receiptNumber: string;
  customerName: string;
  tripTitle: string;
  tripDate: string;
  tripEndDate: string;
  tripTime: string;
  tripOrigin: string;
  tripDestination: string;
  paxCount: number;
  totalAmount: number;
  discountAmount: number;
  dpPaidAmount: number;
  remainingBalance: number;
  isPaidOff: boolean;
  paidOffMethod: string;
  paidOffAt: string;
  bookingStatus: BillBookingStatus | string;
  cancelPolicy: string;
  refundAmount: number;
  rescheduleFromDate: string;
  itemsSummary: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BillExpenseRecord {
  id: string;
  ownerId: string;
  title: string;
  merchant: string;
  category: ExpenseCategory;
  paymentMethod: ExpensePaymentMethod;
  expenseDate: string; // YYYY-MM-DD
  amount: number;
  referenceNumber: string;
  sourceFileName: string;
  notes: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BillExpenseInput {
  title: string;
  merchant: string;
  category: ExpenseCategory;
  paymentMethod: ExpensePaymentMethod;
  expenseDate: string; // YYYY-MM-DD
  amount: number;
  referenceNumber: string;
  sourceFileName: string;
  notes: string;
}

export interface SaveKwitansiToBillInput {
  formData: KwitansiData;
  packageTitle: string;
  packageId?: string;
  startCity?: string;
  pickupAreaExtra?: 'none' | 'malang' | 'batu';
  paxCount: number;
  vendorName?: string;
  vendorMode?: BillVendorMode;
  vendorLumpSum?: number;
  paymentSchemeOverride?: BillPaymentScheme;
  tripTimeOverride?: string;
  existingReconciliationId?: string | null;
  existingPublicInvoiceCode?: string | null;
  existingVendorFileNames?: string[];
  originalCreatedAtIso?: string;
  hasDocumentationOverride?: boolean;
  addonOverrides?: {
    photographerCount?: number;
    droneCount?: number;
    wnaCount?: number;
  };
}

export interface SaveKwitansiToBillResult {
  reconciliationId: string;
  publicInvoiceCode: string;
  publicUrl: string;
  record: BillReconciliationRecord;
  itemsSummary: string[];
}

export interface VendorSettlementCalc {
  hargaVendor: number;
  isFullTransferToUs: boolean;
  pelunasanLapangan: number;
  sisaBayarVendor: number; // >0 = transfer kita ke vendor, <0 = komisi kembali dari vendor
}

function clampStr(raw: string | undefined | null, maxLen: number): string {
  const s = (raw ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalIsoDate(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getBookingDateInfo(
  record: Pick<
    BillReconciliationRecord,
    | 'createdAtMs'
    | 'updatedAtMs'
    | 'receiptNumber'
    | 'publicInvoiceCode'
  > &
    Partial<
      Pick<
        BillReconciliationRecord,
        'tripDate' | 'tripTime' | 'rescheduleFromDate' | 'title' | 'vendorFileNames'
      >
    >
): EffectiveBookingDateInfo {
  return resolveEffectiveBookingDateInfo(record);
}

export function getBookingTimestampMs(
  record: Pick<
    BillReconciliationRecord,
    | 'createdAtMs'
    | 'updatedAtMs'
    | 'receiptNumber'
    | 'publicInvoiceCode'
  > &
    Partial<
      Pick<
        BillReconciliationRecord,
        'tripDate' | 'tripTime' | 'rescheduleFromDate' | 'title' | 'vendorFileNames'
      >
    >
): number {
  return resolveEffectiveBookingTimestampMs(record);
}

/**
 * Maps a synced Admin Kwitansi reconciliation record into a Website Admin Portal StoredBookingRecord
 * so Admin Portal remains resilient and never shows 0 bookings when Website Firestore hits daily quota.
 */
export function mapBillReconciliationToStoredBooking(
  rec: BillReconciliationRecord
): StoredBookingRecord {
  const rawReceipt = (rec.receiptNumber || rec.publicInvoiceCode || rec.id).trim();
  const bookingCode = rawReceipt.replace(/^KWT[-_\s]*/i, '').trim() || rawReceipt;
  const dateInfo = getBookingDateInfo(rec);
  const createdAtIso = dateInfo.ms
    ? new Date(dateInfo.ms).toISOString()
    : rec.tripDate
    ? `${rec.tripDate}T05:00:00.000Z`
    : new Date().toISOString();

  const status: StoredBookingRecord['status'] =
    rec.bookingStatus === 'cancelled'
      ? 'CANCELLED'
      : rec.customerPaidOff
      ? 'VERIFIED'
      : rec.dpPaidAmount > 0
      ? 'DP_SUBMITTED'
      : 'WAITING_DP';

  const isPanorama =
    String(rec.title || '').toLowerCase().includes('panorama') ||
    (rec.tripTime ? /^0[5-9]:|^1[0-5]:/.test(rec.tripTime.trim()) : false);

  const phone = resolveCustomerPhone(rec);
  const isPicnic = isPicnicReconciliationRecord(rec);

  let mappedVendorFiles = rec.vendorFileNames;
  if (dateInfo.isDateOnly && dateInfo.ms > 0) {
    const dateOnlyIso = formatLocalIsoDate(dateInfo.ms);
    const existingFiles = Array.isArray(rec.vendorFileNames) ? rec.vendorFileNames : [];
    if (
      dateOnlyIso &&
      !existingFiles.some((f) => typeof f === 'string' && f.startsWith(BOOKED_AT_MARKER_PREFIX))
    ) {
      mappedVendorFiles = [...existingFiles, `${BOOKED_AT_MARKER_PREFIX}${dateOnlyIso}`];
    }
  }

  return {
    bookingCode,
    tripDate: rec.tripDate || '',
    tripTimeMode: isPanorama ? 'panorama' : 'sunrise',
    pickupTime: rec.tripTime || '',
    startCity: getCityKeyFromOrigin(rec.tripOrigin, rec.title),
    fullName: rec.customerName || 'Customer',
    whatsappNumber: phone || '-',
    email: '-',
    packageTitle: rec.title || 'Paket Wisata Bromo',
    paxCount: Math.max(1, Math.round(Number(rec.paxCount) || 1)),
    wnaCount: 0,
    pickupAddress: rec.tripOrigin || 'Kota Malang',
    paymentMethod: rec.paidOffMethod === 'cash_onsite_vendor' ? 'tunai_lapangan' : 'bca',
    paymentProofName: `Kwitansi ${rawReceipt}`,
    grandTotal: Math.max(0, Math.round(Number(rec.totalCustomer) || 0)),
    downPayment: Math.max(0, Math.round(Number(rec.dpPaidAmount) || 0)),
    specialNotes: rec.notes || '',
    bookingType: isPicnic ? 'PICNIC' : undefined,
    createdAt: createdAtIso,
    status,
    syncedToKwitansi: true,
    vendorFileNames: mappedVendorFiles,
  };
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: unknown }).toMillis === 'function'
  ) {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function randomAlphaNum(length: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export function generatePublicInvoiceCode(receiptNumber: string): string {
  const sanitizedReceipt = receiptNumber
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const base = sanitizedReceipt || `KWT-${Date.now()}`;
  const suffix = randomAlphaNum(6);
  const code = `WB-${base}-${suffix}`;
  return code.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96);
}

/**
 * Canonical public URL for WhatsApp messages & copyable customer links.
 */
export function buildCanonicalPublicInvoiceUrl(publicInvoiceCode: string): string {
  return `${CANONICAL_PUBLIC_ORIGIN}/?invoice=${encodeURIComponent(publicInvoiceCode)}`;
}

/**
 * Current-origin preview URL (useful when opening inside preview/dev or production).
 */
export function buildPublicInvoiceUrl(publicInvoiceCode: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : CANONICAL_PUBLIC_ORIGIN;
  return `${origin}/?invoice=${encodeURIComponent(publicInvoiceCode)}`;
}

export function normalizeWhatsAppPhone(rawPhone: string): string {
  return normalizeWaDigits(rawPhone);
}

export function resolveCustomerPhone(
  record: Pick<BillReconciliationRecord, 'customerPhone' | 'notes' | 'title'>
): string {
  const direct = (record.customerPhone || '').trim();
  if (direct && normalizeWhatsAppPhone(direct).length >= 8) {
    return direct;
  }
  const haystack = `${record.notes || ''} ${record.title || ''}`;
  const match = haystack.match(/(?:\+?62|0)[\s\-().]?8[\d\s\-().]{7,15}/);
  if (match && normalizeWhatsAppPhone(match[0]).length >= 9) {
    return match[0].trim();
  }
  return direct;
}

export function formatPaidOffDateLabel(rawDate: string | undefined | null): string {
  if (!rawDate) return '';
  const trimmed = rawDate.trim();
  if (!trimmed) return '';
  const datePart = trimmed.split('T')[0];
  const parts = datePart.split('-');
  if (parts.length === 3) {
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    const months = [
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ];
    if (year > 2000 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${day} ${months[month - 1]} ${year}`;
    }
  }
  return trimmed;
}

/**
 * Shared exact vendor settlement formula matching wisatabromo.co bill:
 * - If paid in full via transfer to us (paymentScheme === 'full_to_us' OR (customerPaidOff && paidOffMethod === 'transfer_to_us')):
 *     pelunasanLapangan = 0
 *     sisaBayarVendor = hargaVendor
 * - If DP + onsite scheme:
 *     pelunasanLapangan = max(0, totalTagihan - dpPaidAmount)
 *     sisaBayarVendor = hargaVendor > 0 ? hargaVendor - pelunasanLapangan : 0
 */
export function computeVendorSettlementNumbers(
  record: Pick<
    BillReconciliationRecord,
    | 'totalCustomer'
    | 'dpPaidAmount'
    | 'totalVendor'
    | 'vendorLumpSum'
    | 'vendorMode'
    | 'paymentScheme'
    | 'customerPaidOff'
    | 'paidOffMethod'
    | 'bookingStatus'
  >
): VendorSettlementCalc {
  if (record.bookingStatus === 'cancelled') {
    return {
      hargaVendor: 0,
      isFullTransferToUs: false,
      pelunasanLapangan: 0,
      sisaBayarVendor: 0,
    };
  }

  const hargaVendor = Math.max(
    0,
    record.vendorMode === 'lump_sum'
      ? Number(record.vendorLumpSum || record.totalVendor || 0)
      : Number(record.totalVendor || record.vendorLumpSum || 0)
  );

  const isFullTransferToUs =
    record.paymentScheme === 'full_to_us' ||
    (Boolean(record.customerPaidOff) && record.paidOffMethod === 'transfer_to_us');

  const pelunasanLapangan = isFullTransferToUs
    ? 0
    : Math.max(0, (Number(record.totalCustomer) || 0) - (Number(record.dpPaidAmount) || 0));

  const sisaBayarVendor = isFullTransferToUs
    ? hargaVendor
    : hargaVendor > 0
    ? hargaVendor - pelunasanLapangan
    : 0;

  return {
    hargaVendor,
    isFullTransferToUs,
    pelunasanLapangan,
    sisaBayarVendor,
  };
}

/**
 * Shared exact net trip income formula matching wisatabromo.co bill:
 * - Active / Rescheduled: totalTagihan - hargaVendor
 * - Cancelled (dp_forfeited): uangMasuk (paidAmount)
 * - Cancelled (refunded): uangMasuk - refundAmount
 */
export function computeTripNetIncome(record: BillReconciliationRecord): number {
  if (record.bookingStatus === 'cancelled') {
    const uangMasuk = record.customerPaidOff
      ? Math.max(0, Number(record.totalCustomer) || 0)
      : Math.max(0, Number(record.dpPaidAmount) || 0);
    if (record.cancelPolicy === 'refunded') {
      return uangMasuk - Math.max(0, Number(record.refundAmount) || 0);
    }
    return uangMasuk;
  }
  const { hargaVendor } = computeVendorSettlementNumbers(record);
  return Math.max(0, Number(record.totalCustomer) || 0) - hargaVendor;
}

export function buildCustomerWhatsAppUrl(params: {
  customerPhone: string;
  customerName: string;
  receiptNumber: string;
  tripTitle: string;
  tripDate: string;
  totalAmount: number;
  dpPaidAmount: number;
  remainingBalance: number;
  isPaidOff: boolean;
  paidOffAt?: string;
  bookingStatus?: string;
  rescheduleFromDate?: string;
  publicInvoiceCode: string;
}): string {
  const phone = normalizeWhatsAppPhone(params.customerPhone);
  const publicUrl = buildCanonicalPublicInvoiceUrl(params.publicInvoiceCode);
  const customer = params.customerName.trim() || 'Pelanggan WisataBromo.co';

  const lines: string[] = [];
  if (params.bookingStatus === 'cancelled') {
    lines.push(`Halo Kak *${customer}*,`);
    lines.push('');
    lines.push(`Berikut pembaruan status pemesanan *WisataBromo.co*:`);
    lines.push(`• No. Kwitansi: *${params.receiptNumber}*`);
    lines.push(`• Paket: ${params.tripTitle}`);
    lines.push(`• Status: *DIBATALKAN*`);
  } else if (params.isPaidOff) {
    lines.push(`Halo Kak *${customer}*, terima kasih! 🙏`);
    lines.push('');
    lines.push(`Pembayaran Anda telah kami terima dan dinyatakan *LUNAS* ✅`);
    lines.push(`• No. Kwitansi: *${params.receiptNumber}*`);
    lines.push(`• Paket: ${params.tripTitle}`);
    lines.push(`• Tanggal Trip: ${formatPaidOffDateLabel(params.tripDate) || params.tripDate}`);
    if (params.rescheduleFromDate) {
      lines.push(`• Info Reschedule: dipindah dari ${formatPaidOffDateLabel(params.rescheduleFromDate)}`);
    }
    lines.push(`• Total Dibayar: *${formatRupiah(params.totalAmount)}*`);
    if (params.paidOffAt) {
      lines.push(`• Tanggal Pelunasan: ${formatPaidOffDateLabel(params.paidOffAt)}`);
    }
  } else {
    lines.push(`Halo Kak *${customer}*, terima kasih telah memesan di *WisataBromo.co*! 🙏`);
    lines.push('');
    lines.push(`Berikut kwitansi resmi pemesanan Anda:`);
    lines.push(`• No. Kwitansi: *${params.receiptNumber}*`);
    lines.push(`• Paket: ${params.tripTitle}`);
    lines.push(`• Tanggal Trip: ${formatPaidOffDateLabel(params.tripDate) || params.tripDate}`);
    if (params.rescheduleFromDate) {
      lines.push(`• Reschedule dari: ${formatPaidOffDateLabel(params.rescheduleFromDate)}`);
    }
    lines.push(`• Total Tagihan: ${formatRupiah(params.totalAmount)}`);
    lines.push(`• DP Diterima: *${formatRupiah(params.dpPaidAmount)}*`);
    lines.push(`• Sisa Pembayaran: *${formatRupiah(params.remainingBalance)}*`);
  }

  lines.push('');
  lines.push(`Lihat & unduh kwitansi resmi real-time di sini:`);
  lines.push(publicUrl);
  lines.push('');
  lines.push(`Salam hangat,`);
  lines.push(`*WisataBromo.co — PT Global Travel Healing*`);

  return buildApiWhatsAppUrl(phone, lines.join('\n'));
}

export function buildCustomerReminderMessage(record: BillReconciliationRecord): string {
  const publicUrl = record.publicInvoiceCode
    ? buildCanonicalPublicInvoiceUrl(record.publicInvoiceCode)
    : '';
  const { pelunasanLapangan, isFullTransferToUs } = computeVendorSettlementNumbers(record);
  const sisaPelunasan = record.customerPaidOff || isFullTransferToUs ? 0 : pelunasanLapangan;

  const lines: string[] = [
    `Halo Kak *${record.customerName || 'Tamu WisataBromo.co'}* 👋`,
    '',
    `Pengingat jadwal keberangkatan trip *WisataBromo.co*:`,
    `• Paket: ${record.title || '-'}`,
    `• Tanggal Trip: *${formatPaidOffDateLabel(record.tripDate) || record.tripDate}*`,
    `• Jam Penjemputan: *${record.tripTime || '00:00 (Sunrise)'}*`,
    `• Lokasi Jemput: ${record.tripOrigin || '-'}`,
    `• Jumlah Peserta: ${record.paxCount || 1} Pax`,
    `• Status Pembayaran: ${
      sisaPelunasan <= 0
        ? '*LUNAS ✅*'
        : `*DP Diterima (${formatRupiah(record.dpPaidAmount)})* — Sisa pelunasan: *${formatRupiah(sisaPelunasan)}*`
    }`,
    '',
    `Mohon persiapkan pakaian hangat (jaket tebal, sarung tangan, syal, masker) karena suhu fajar Bromo 2°C – 10°C.`,
  ];

  if (publicUrl) {
    lines.push('');
    lines.push(`Kwitansi resmi online Anda:`);
    lines.push(publicUrl);
  }

  lines.push('');
  lines.push(`Sampai bertemu di Gunung Bromo! 🌋`);
  lines.push(`*WisataBromo.co*`);

  return lines.join('\n');
}

export function buildCustomerReminderWaUrl(
  record: BillReconciliationRecord,
  overridePhone?: string | null
): string {
  const phone = normalizeWhatsAppPhone(overridePhone || resolveCustomerPhone(record));
  return buildApiWhatsAppUrl(phone, buildCustomerReminderMessage(record));
}

function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const clean = normalizeIsoDateOrEmpty(isoDate);
  if (!clean) return '';
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return clean;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export const OFFICIAL_START_CITIES = [
  'Sukapura',
  'Tosari',
  'Gubugklakah',
  'Kota Malang',
  'Kota Batu',
  'Surabaya',
  'Savana Bromo',
] as const;

export type PackageCategoryFilterKey =
  | 'open_trip'
  | 'private_trip'
  | 'long_jeep'
  | 'trail'
  | 'picnic'
  | 'other';

export const PACKAGE_CATEGORY_OPTIONS: Array<{
  id: PackageCategoryFilterKey;
  label: string;
}> = [
  { id: 'open_trip', label: 'Open Trip' },
  { id: 'private_trip', label: 'Private Trip / Jeep' },
  { id: 'long_jeep', label: 'Long Jeep (9 Pax)' },
  { id: 'trail', label: 'Sewa Trail' },
  { id: 'picnic', label: 'Piknik Bromo' },
  { id: 'other', label: 'Lainnya' },
];

/**
 * Extracts a clean canonical start-city label from tripOrigin or package title
 * so Operational Table, H-1 Reminder & Vendor Settlement filters group departures consistently.
 */
function matchStartCityFromText(text: string, isTitleFallback = false): string {
  const lower = (text || '').toLowerCase();
  if (!lower.trim()) return '';

  if (
    lower.includes('surabaya') ||
    lower.includes('sidoarjo') ||
    lower.includes('juanda') ||
    lower.includes('bungurasih') ||
    lower.includes('pasar turi') ||
    lower.includes('gubeng') ||
    /\bsby\b/.test(lower)
  ) {
    return 'Surabaya';
  }
  if (
    lower.includes('gubugklakah') ||
    lower.includes('gubukklakah') ||
    lower.includes('tumpang')
  ) {
    return 'Gubugklakah';
  }
  if (
    lower.includes('tosari') ||
    lower.includes('wonokitri') ||
    lower.includes('pasuruan')
  ) {
    return 'Tosari';
  }
  if (
    lower.includes('sukapura') ||
    lower.includes('probolinggo') ||
    lower.includes('cemoro lawang') ||
    lower.includes('cemara lawang') ||
    lower.includes('ngadisari')
  ) {
    return 'Sukapura';
  }

  // Handle combined title "Start Malang / Batu" safely: default to Kota Malang unless Batu is explicitly in origin
  const hasCombinedMalangBatu =
    isTitleFallback && /malang\s*[/&-]\s*batu|batu\s*[/&-]\s*malang/.test(lower);
  if (hasCombinedMalangBatu) {
    return 'Kota Malang';
  }

  if (
    lower.includes('kota batu') ||
    lower.includes('start batu') ||
    lower.includes('songgoriti') ||
    lower.includes('selecta') ||
    lower.includes('jatim park') ||
    lower.includes('junrejo') ||
    lower.includes('bumiaji') ||
    lower.includes('oro-oro ombo') ||
    lower.includes('pujon') ||
    /\bbatu\b/.test(lower)
  ) {
    return 'Kota Batu';
  }
  if (
    lower.includes('malang') ||
    lower.includes('kotabaru') ||
    lower.includes('arjosari') ||
    lower.includes('klojen') ||
    lower.includes('lowokwaru') ||
    lower.includes('blimbing') ||
    lower.includes('sukun') ||
    /\bmlg\b/.test(lower)
  ) {
    return 'Kota Malang';
  }
  if (
    lower.includes('picnic') ||
    lower.includes('piknik') ||
    lower.includes('savana') ||
    lower.includes('widodaren')
  ) {
    return 'Savana Bromo';
  }
  return '';
}

export function extractStartCityLabel(origin?: string | null, title?: string | null): string {
  // Always inspect explicit pickup/origin first so "Open Trip Start Malang / Batu" doesn't mislabel Malang as Batu
  const fromOrigin = matchStartCityFromText(origin || '', false);
  if (fromOrigin) return fromOrigin;

  const fromTitle = matchStartCityFromText(title || '', true);
  if (fromTitle) return fromTitle;

  const cleaned = (origin || '').trim();
  return cleaned ? cleaned.slice(0, 40) : 'Lainnya';
}

export function extractPackageCategoryKey(title?: string | null): PackageCategoryFilterKey {
  const lower = (title || '').toLowerCase();
  if (lower.includes('picnic') || lower.includes('piknik')) return 'picnic';
  if (lower.includes('trail') || lower.includes('klx') || lower.includes('crf')) return 'trail';
  if (lower.includes('long jeep') || lower.includes('long chassis')) return 'long_jeep';
  if (lower.includes('open trip') || lower.includes('sharing')) return 'open_trip';
  if (lower.includes('private') || lower.includes('jeep') || lower.includes('sewa jeep')) {
    return 'private_trip';
  }
  return 'other';
}

export function extractTripSessionType(
  tripTime?: string | null,
  title?: string | null
): 'sunrise' | 'panorama' {
  const combined = `${tripTime || ''} ${title || ''}`.toLowerCase();
  if (combined.includes('panorama')) return 'panorama';
  return 'sunrise';
}

/**
 * Recommends official vendors whose primary operational area matches a start city.
 */
export function getSuggestedVendorsForStartCity(startCity: string): OfficialVendorContact[] {
  const lower = (startCity || '').toLowerCase();
  let targetArea: OfficialVendorContact['area'] | null = null;
  if (lower.includes('sukapura')) targetArea = 'Sukapura';
  else if (lower.includes('tosari')) targetArea = 'Tosari';
  else if (lower.includes('surabaya')) targetArea = 'Surabaya';
  else if (lower.includes('savana') || lower.includes('piknik')) targetArea = 'Piknik';
  else if (
    lower.includes('malang') ||
    lower.includes('batu') ||
    lower.includes('gubugklakah')
  ) {
    targetArea = 'Malang';
  }
  if (!targetArea) return [];
  return OFFICIAL_VENDORS.filter((v) => v.area === targetArea);
}

function getCityKeyFromOrigin(origin?: string | null, title?: string | null): string {
  const label = extractStartCityLabel(origin, title).toLowerCase();
  if (label === 'surabaya') return 'surabaya';
  if (label === 'kota batu') return 'batu';
  if (label === 'gubugklakah') return 'gubugklakah';
  if (label === 'tosari') return 'tosari';
  if (label === 'sukapura') return 'sukapura';
  return 'malang';
}

function extractCustomInvoiceNote(rawNote?: string | null): string {
  const clean = (rawNote || '').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const defaultNotes = [
    KWITANSI_LABELS.id.defaultNote,
    KWITANSI_LABELS.en.defaultNote,
    KWITANSI_LABELS.zh.defaultNote,
  ].map((s) => s.trim().toLowerCase());
  if (defaultNotes.includes(lower)) return '';
  if (
    lower.includes('bukti tanda terima pembayaran resmi yang sah dari wisatabromo.co') ||
    lower.includes('official and valid proof of payment issued by wisatabromo.co') ||
    lower.includes('出具的官方有效付款凭证')
  ) {
    return '';
  }

  // Strip auto-appended web booking metadata tags so only genuine custom notes remain
  const filteredParts = clean
    .split('·')
    .map((p) => p.trim())
    .filter((p) => {
      if (!p) return false;
      if (/^dokumentasi\s*:\s*(ya|tidak)$/i.test(p)) return false;
      if (/^(wni|wna(\s*:\s*\d+\s*pax)?)$/i.test(p)) return false;
      if (/^add-on\s+(fotografer|photographer|drone)(\s*\(\d+x\))?$/i.test(p)) return false;
      if (/^bukti\s+tf\s*:/i.test(p)) return false;
      return true;
    });

  return filteredParts.join(' · ').trim();
}

export function isPicnicReconciliationRecord(
  record: Pick<BillReconciliationRecord, 'title' | 'receiptNumber' | 'tripOrigin' | 'notes'>
): boolean {
  const combined = `${record.title || ''} ${record.receiptNumber || ''} ${record.tripOrigin || ''} ${record.notes || ''}`.toLowerCase();
  return (
    combined.includes('[piknik]') ||
    combined.includes('picnic') ||
    combined.includes('piknik')
  );
}

export const ADDON_FG_MARKER_PREFIX = 'addon_fg:';
export const ADDON_DRONE_MARKER_PREFIX = 'addon_drone:';
export const ADDON_WNA_MARKER_PREFIX = 'addon_wna:';
export const ADDON_JEEP_MARKER_PREFIX = 'addon_jeep:';
export const ADDON_PICNIC_MARKER_PREFIX = 'addon_picnic:';

export interface VendorBriefingExtras {
  hasDocumentation: boolean;
  photographerCount: number;
  droneCount: number;
  wnaCount: number;
  hasWna: boolean;
  jeepCount: number;
  isLongJeep: boolean;
  picnicAddonPax: number;
  dokumentasiLabel: string;
  wniWnaLabel: string;
}

function parsePositiveIntMarker(files: string[], prefix: string): number {
  for (const entry of files) {
    if (typeof entry === 'string' && entry.startsWith(prefix)) {
      const parsed = parseInt(entry.slice(prefix.length).trim(), 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

function parseQtyFromItemLine(line: string, fallback = 1): number {
  const xMatch = line.match(/\((\d+)\s*x\)/i);
  if (xMatch) {
    const n = parseInt(xMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const suffixMatch = line.match(/\b(\d+)\s*(?:x|unit|orang|pax|fotografer|photographer|drone|jeep)\b/i);
  if (suffixMatch) {
    const n = parseInt(suffixMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallback;
}

/**
 * Single authoritative extractor for Dokumentasi, Fotografer, Drone, WNA, Jumlah Jeep,
 * and Add-on Piknik across Kwitansi, Pengingat Vendor, WA Vendor, and Operational Table.
 * Inspects itemsSummary (from public_invoices), vendorFileNames markers, title, notes,
 * Surabaya package defaults, and Open Trip Malang/Batu price-tier history.
 */
export function extractVendorBriefingExtras(
  record: Pick<
    BillReconciliationRecord,
    | 'title'
    | 'notes'
    | 'tripOrigin'
    | 'tripDate'
    | 'tripTime'
    | 'totalCustomer'
    | 'paxCount'
    | 'vendorFileNames'
  > &
    Partial<Pick<BillReconciliationRecord, 'discountAmount' | 'itemsSummary' | 'receiptNumber'>>
): VendorBriefingExtras {
  const files = Array.isArray(record.vendorFileNames) ? record.vendorFileNames : [];
  const items = Array.isArray(record.itemsSummary)
    ? record.itemsSummary.map((s) => String(s || ''))
    : [];
  const itemsText = items.join(' · ');

  const titleLower = (record.title || '').toLowerCase();
  const notesLower = (record.notes || '').toLowerCase();
  const itemsLower = itemsText.toLowerCase();
  const combinedAll = `${titleLower} ${notesLower} ${itemsLower}`;

  // 1. Parse exact add-on quantities from structured vendorFileNames markers
  let photographerCount = parsePositiveIntMarker(files, ADDON_FG_MARKER_PREFIX);
  let droneCount = parsePositiveIntMarker(files, ADDON_DRONE_MARKER_PREFIX);
  let wnaCount = parsePositiveIntMarker(files, ADDON_WNA_MARKER_PREFIX);
  let jeepCount = parsePositiveIntMarker(files, ADDON_JEEP_MARKER_PREFIX);
  let picnicAddonPax = parsePositiveIntMarker(files, ADDON_PICNIC_MARKER_PREFIX);

  const isLongJeep =
    titleLower.includes('long jeep') ||
    titleLower.includes('long chassis') ||
    itemsLower.includes('long jeep');

  // 2. Parse exact quantities from public_invoices.itemsSummary lines
  for (const rawLine of items) {
    const line = rawLine.trim();
    const lower = line.toLowerCase();
    if (!lower) continue;

    if (
      (lower.includes('fotografer') || lower.includes('photographer')) &&
      !/tanpa\s+(fotografer|photographer)/.test(lower)
    ) {
      photographerCount = Math.max(photographerCount, parseQtyFromItemLine(line, 1));
    }

    if (/\bdrone\b/.test(lower) && !/tanpa\s+drone/.test(lower)) {
      droneCount = Math.max(droneCount, parseQtyFromItemLine(line, 1));
    }

    if (
      (/\bwna\b|tiket\s+masuk\s+wna|surcharge\s+.*wna|foreign|turis\s+asing/.test(lower)) &&
      !/tanpa\s+wna|\b0\s*wna\b/.test(lower)
    ) {
      wnaCount = Math.max(wnaCount, parseQtyFromItemLine(line, 1));
    }

    const jeepMatch = lower.match(/\b(\d+)\s*jeep\b/);
    if (jeepMatch) {
      const n = parseInt(jeepMatch[1], 10);
      if (Number.isFinite(n) && n > 0) jeepCount = Math.max(jeepCount, n);
    } else if (isLongJeep) {
      const unitMatch = lower.match(/\b(\d+)\s*unit\b/);
      if (unitMatch) {
        const n = parseInt(unitMatch[1], 10);
        if (Number.isFinite(n) && n > 0) jeepCount = Math.max(jeepCount, n);
      }
    }

    if (lower.includes('add-on piknik') || lower.includes('add-on picnic')) {
      const paxMatch = lower.match(/(\d+)\s*pax\b/);
      const parsedPax = paxMatch ? parseInt(paxMatch[1], 10) : parseQtyFromItemLine(line, 1);
      if (Number.isFinite(parsedPax) && parsedPax > 0) {
        picnicAddonPax = Math.max(picnicAddonPax, parsedPax);
      }
    }
  }

  // 3. Fallback parse from notes (for web bookings or manual notes)
  if (photographerCount === 0 && !/tanpa\s+(fotografer|photographer)/i.test(notesLower)) {
    const fgNotesMatch =
      notesLower.match(/add-on\s+fotografer\s*\((\d+)\s*x\)/i) ||
      notesLower.match(/fotografer\s*[:=]\s*(\d+)/i) ||
      notesLower.match(/\b(\d+)\s*(?:x\s*)?(?:fotografer|photographer)\b/i);
    if (fgNotesMatch) {
      const n = parseInt(fgNotesMatch[1], 10);
      if (Number.isFinite(n) && n > 0) photographerCount = n;
    } else if (/\badd-on\s+fotografer\b|\bfotografer\b|\bphotographer\b/i.test(notesLower)) {
      photographerCount = 1;
    }
  }

  if (droneCount === 0 && !/tanpa\s+drone/i.test(notesLower)) {
    const droneNotesMatch =
      notesLower.match(/add-on\s+drone\s*\((\d+)\s*x\)/i) ||
      notesLower.match(/drone\s*[:=]\s*(\d+)/i) ||
      notesLower.match(/\b(\d+)\s*(?:unit\s+|x\s*)?drone\b/i);
    if (droneNotesMatch) {
      const n = parseInt(droneNotesMatch[1], 10);
      if (Number.isFinite(n) && n > 0) droneCount = n;
    } else if (/\bdrone\b/i.test(notesLower)) {
      droneCount = 1;
    }
  }

  if (wnaCount === 0 && !/tanpa\s+wna|\b0\s*wna\b/i.test(combinedAll)) {
    const wnaMatch =
      combinedAll.match(/\bwna\s*[:=]\s*(\d+)/i) ||
      combinedAll.match(/\b(\d+)\s*(?:pax\s+|orang\s+)?wna\b/i);
    if (wnaMatch) {
      const n = parseInt(wnaMatch[1], 10);
      if (Number.isFinite(n) && n > 0) wnaCount = n;
    }
  }

  const hasWna =
    wnaCount > 0 ||
    (/\bwna\b|tiket\s+wna|foreign|turis\s+asing|international/i.test(combinedAll) &&
      !/\b0\s*wna\b|tanpa\s+wna/i.test(combinedAll));

  const totalPax = Math.max(1, Math.round(Number(record.paxCount) || 1));
  let wniWnaLabel = 'WNI';
  if (hasWna) {
    if (wnaCount > 0 && wnaCount < totalPax) {
      wniWnaLabel = `WNI (${totalPax - wnaCount} Pax) & WNA (${wnaCount} Pax)`;
    } else if (wnaCount > 0) {
      wniWnaLabel = `WNA (${wnaCount} Pax)`;
    } else {
      wniWnaLabel = 'WNA';
    }
  }

  // 4. Determine hasDocumentation consistently across ALL signals
  const hasDocReqYes = files.some(
    (f) => f === `${DOC_REQUIRED_MARKER_PREFIX}yes` || (typeof f === 'string' && f.startsWith(DOC_STATUS_MARKER_PREFIX))
  );
  const hasDocReqNo = files.some((f) => f === `${DOC_REQUIRED_MARKER_PREFIX}no`);

  const isSurabayaIncludedDoc =
    (titleLower.includes('surabaya') || /\bsby\b/.test(titleLower)) &&
    (titleLower.includes('open trip') || titleLower.includes('private') || titleLower.includes('sharing'));

  const hasPositiveInItemsOrTitle =
    hasPositiveDocumentationKeyword(itemsLower) ||
    hasPositiveDocumentationKeyword(titleLower) ||
    (isSurabayaIncludedDoc && !/tanpa\s+dokumentasi|tanpa\s+doc\b/i.test(combinedAll));

  const hasPositiveInNotes = hasPositiveDocumentationKeyword(notesLower);

  const explicitNoDoc =
    /tanpa\s+dokumentasi|tanpa\s+doc\b|no\s+doc\b|without\s+doc\b|dokumentasi\s*:\s*tidak/i.test(
      combinedAll
    );

  // Historical Open Trip Malang / Batu price-tier inference (for legacy records without itemsSummary or doc_req)
  let openTripPriceTierDoc = false;
  const isOpenTripMalangBatu =
    (titleLower.includes('open trip') || titleLower.includes('sharing')) &&
    (titleLower.includes('malang') || titleLower.includes('batu')) &&
    !titleLower.includes('surabaya');

  if (isOpenTripMalangBatu && !hasDocReqNo && !explicitNoDoc) {
    const grossTotal =
      Math.max(0, Number(record.totalCustomer) || 0) +
      Math.max(0, Number(record.discountAmount) || 0);
    const adjustedGross = Math.max(0, grossTotal - wnaCount * 255000);
    const perPax = adjustedGross > 0 ? Math.round(adjustedGross / totalPax) : 0;
    const tripIso = normalizeIsoDateOrEmpty(record.tripDate);
    const isHighSeason = tripIso ? checkIsHighSeason(tripIso).isHighSeason : false;
    const startCity = extractStartCityLabel(record.tripOrigin, record.title);
    if (perPax > 0) {
      if (startCity === 'Kota Batu') {
        if ((isHighSeason && perPax >= 420000) || (!isHighSeason && perPax >= 370000)) {
          openTripPriceTierDoc = true;
        }
      } else if ((isHighSeason && perPax >= 370000) || (!isHighSeason && perPax >= 320000)) {
        openTripPriceTierDoc = true;
      }
    }
  }

  let hasDocumentation = false;
  if (photographerCount > 0 || droneCount > 0) {
    // Dedicated Fotografer or Drone add-on ALWAYS means Dokumentasi: Ya
    hasDocumentation = true;
  } else if (hasDocReqYes) {
    hasDocumentation = true;
  } else if (hasPositiveInItemsOrTitle) {
    hasDocumentation = true;
  } else if (isSurabayaIncludedDoc && !explicitNoDoc) {
    hasDocumentation = true;
  } else if (hasDocReqNo) {
    // Explicit doc_req:no (except Surabaya packages which include vendor documentation)
    hasDocumentation = false;
  } else if (!explicitNoDoc && (hasPositiveInNotes || openTripPriceTierDoc)) {
    hasDocumentation = true;
  }

  let dokumentasiLabel = 'Tidak';
  if (hasDocumentation) {
    if (photographerCount > 0 && droneCount > 0) {
      dokumentasiLabel = `Ya (${photographerCount} Fotografer + ${droneCount} Drone)`;
    } else if (photographerCount > 0) {
      dokumentasiLabel = `Ya (${photographerCount} Fotografer)`;
    } else if (droneCount > 0) {
      dokumentasiLabel = `Ya (${droneCount} Drone)`;
    } else {
      dokumentasiLabel = 'Ya';
    }
  }

  return {
    hasDocumentation,
    photographerCount,
    droneCount,
    wnaCount,
    hasWna,
    jeepCount,
    isLongJeep,
    picnicAddonPax,
    dokumentasiLabel,
    wniWnaLabel,
  };
}

export function buildVendorBriefingMessage(record: BillReconciliationRecord): string {
  // Dedicated Vendor WA format for Bromo Picnic Experience orders
  if (isPicnicReconciliationRecord(record)) {
    const parsedMeta = parsePicnicNotesTag(record.notes);
    const matchedPkg = findPicnicPackageByBooking({
      packageName: parsedMeta.paket,
      packageTitle: record.title,
    });

    const cleanCustomerName = (record.customerName || '-').trim();
    const isoTripDate = normalizeIsoDateOrEmpty(record.tripDate);
    const tanggalText = formatPaidOffDateLabel(isoTripDate) || record.tripDate || '-';
    const paxCount = Math.max(1, Math.round(Number(record.paxCount) || 1));

    const paketName =
      parsedMeta.paket ||
      matchedPkg?.name ||
      (record.title || '')
        .replace(/^bromo\s+picnic\s+experience\s*[—:-]?\s*/i, '')
        .replace(/^picnic\s+experience\s*[—:-]?\s*/i, '')
        .replace(new RegExp(`\\s*-\\s*${cleanCustomerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '')
        .trim() ||
      'Paket Piknik';

    // Fill fixed menu items from matchedPkg if not explicitly present in notes
    let makananText = parsedMeta.makanan || '';
    let snackText = parsedMeta.snack || '';
    let dessertText = parsedMeta.dessert || '';
    const minumanText = parsedMeta.minuman || '';

    if (matchedPkg?.includedSections && matchedPkg.includedSections.length > 0) {
      matchedPkg.includedSections.forEach((sec) => {
        const tLower = (sec.sectionTitle || sec.title || '').toLowerCase();
        const joined = sec.items.join(', ');
        if (!joined) return;
        if (tLower.includes('snack')) {
          if (!snackText) snackText = joined;
        } else if (tLower.includes('dessert')) {
          if (!dessertText) dessertText = joined;
        } else {
          if (!makananText) makananText = joined;
        }
      });
    }

    const hasSnackInPkg =
      Boolean(snackText) ||
      Boolean(
        matchedPkg?.selectionGroups?.some((g) => g.category === 'snack') ||
          matchedPkg?.includedSections?.some((s) => (s.sectionTitle || s.title || '').toLowerCase().includes('snack'))
      );

    const decorText = parsedMeta.decor || 'Coklat Putih';
    const lokasiText = normalizePicnicLocationLabel(parsedMeta.lokasi || record.tripOrigin);

    // Resolve Jam Breakfast (avoid default night sunrise pickup time like 23:00 on legacy records)
    const rawTimeCandidate = parsedMeta.jam || record.tripTime || '';
    const normalizedTime = normalizeTripTimeHHMM(rawTimeCandidate, '');
    const hourNum = normalizedTime ? parseInt(normalizedTime.split(':')[0], 10) : NaN;
    const jamBreakfastText =
      parsedMeta.jam
        ? formatPicnicBreakfastTime(parsedMeta.jam)
        : Number.isFinite(hourNum) && hourNum >= 5 && hourNum <= 15
        ? formatPicnicBreakfastTime(normalizedTime)
        : '07.00';

    const picnicLines: string[] = [
      'Format Order Piknik',
      '',
      `Nama peserta : ${cleanCustomerName}`,
      'Nama travel agent : wisatabromo.co',
      '(Untuk ditulis di papan decor)',
      `Tanggal : ${tanggalText}`,
      `Jumlah pesanan : ${paxCount} Pax`,
      `Paket : ${paketName}`,
      'Pilihan Menu :',
      `• Makanan : ${makananText || '-'}`,
    ];

    if (hasSnackInPkg) {
      picnicLines.push(`• Snack : ${snackText || '-'}`);
    }
    if (dessertText) {
      picnicLines.push(`• Dessert : ${dessertText}`);
    }
    picnicLines.push(`• Minuman : ${minumanText || '-'}`);
    picnicLines.push(`Tema Decor : ${decorText}`);
    picnicLines.push(`Lokasi : ${lokasiText}`);
    picnicLines.push(`Jam Breakfast : ${jamBreakfastText}`);
    picnicLines.push('Jml Driver Jeep & Guide (free makan) : -');
    picnicLines.push('NOTE : ');

    return picnicLines.join('\n');
  }

  const { pelunasanLapangan, isFullTransferToUs } = computeVendorSettlementNumbers(record);
  const isPaidOff = Boolean(record.customerPaidOff) || isFullTransferToUs || pelunasanLapangan <= 0;

  const titleLower = (record.title || '').toLowerCase();
  const timeLower = (record.tripTime || '').toLowerCase();
  const itemsLower = Array.isArray(record.itemsSummary)
    ? record.itemsSummary.join(' · ').toLowerCase()
    : '';

  // Trip type (Open Trip / Private Trip)
  const tripTypeLabel =
    titleLower.includes('open trip') || titleLower.includes('gabungan')
      ? 'Open Trip'
      : titleLower.trim()
      ? 'Private Trip'
      : 'Open Trip / Private Trip';

  // Detect Panorama vs Sunrise
  const startCityKey = getCityKeyFromOrigin(record.tripOrigin, record.title);
  const parsedTimeHHMM = normalizeTripTimeHHMM(record.tripTime || '', '');
  const parsedHour = parsedTimeHHMM ? parseInt(parsedTimeHHMM.split(':')[0], 10) : NaN;
  const isPanorama =
    titleLower.includes('panorama') ||
    timeLower.includes('panorama') ||
    itemsLower.includes('panorama') ||
    (!titleLower.includes('sunrise') &&
      !timeLower.includes('sunrise') &&
      !itemsLower.includes('sunrise') &&
      Number.isFinite(parsedHour) &&
      parsedHour >= 8 &&
      parsedHour <= 15);

  const isoTripDate = normalizeIsoDateOrEmpty(record.tripDate);
  const homeSchedule = isoTripDate
    ? calculateBromoTripSchedule(
        isoTripDate,
        {
          startCity: startCityKey,
          pickupAddress: record.tripOrigin || '',
          tripTimeMode: isPanorama ? 'panorama' : 'sunrise',
        },
        'id'
      )
    : null;

  const effectiveHHMM = normalizeTripTimeHHMM(
    record.tripTime || homeSchedule?.pickupTime || '',
    isPanorama ? '10:00' : '23:00'
  );
  const pickupHour = parseInt(effectiveHHMM.split(':')[0], 10);

  // Periode Service = actual departure/pickup date (H-1 evening for night pickup sunrise)
  const serviceIsoDate =
    !isPanorama && isoTripDate && Number.isFinite(pickupHour) && pickupHour >= 18
      ? shiftIsoDateDays(isoTripDate, -1)
      : isoTripDate;

  const periodeServiceText = formatPaidOffDateLabel(serviceIsoDate) || record.tripDate || '-';
  const sunriseDateText = formatPaidOffDateLabel(isoTripDate) || record.tripDate || '-';
  const panoramaTimeText = `${effectiveHHMM.replace(':', '.')} WIB`;

  // Unified Dokumentasi, Fotografer, Drone, WNI/WNA, Jumlah Jeep, and Add-on Piknik
  const extras = extractVendorBriefingExtras(record);

  // Custom note only (omit default legal disclaimer and auto-metadata tags)
  const customNote = extractCustomInvoiceNote(record.notes);

  // Tagih dilapangan: exact dot format e.g. 1.470.000, or "lunas agen"
  const tagihLapanganText = isPaidOff
    ? 'lunas agen'
    : Math.round(pelunasanLapangan).toLocaleString('id-ID');

  const resolvedCustomerWa = resolveCustomerPhone(record) || '-';

  const lines: string[] = [
    tripTypeLabel,
    `Periode Service: ${periodeServiceText}`,
  ];

  if (isPanorama) {
    lines.push(`Sunrise : -`);
    lines.push(`Panorama : ${sunriseDateText} (Jam ${panoramaTimeText})`);
  } else {
    lines.push(`Sunrise : ${sunriseDateText}`);
    lines.push(`Panorama : -`);
  }

  lines.push(`Nama Peserta : ${record.customerName || '-'}`);
  lines.push(`Tempat Penjemputan : ${record.tripOrigin || '-'}`);
  lines.push(`No WhatsApp : ${resolvedCustomerWa}`);
  lines.push(
    extras.jeepCount > 1
      ? `Jumlah peserta : ${record.paxCount || 1} Pax (${extras.jeepCount} ${
          extras.isLongJeep ? 'Long Jeep' : 'Jeep'
        })`
      : `Jumlah peserta : ${record.paxCount || 1} Pax`
  );
  lines.push(`WNI/WNA : ${extras.wniWnaLabel}`);
  lines.push(`Dokumentasi : ${extras.dokumentasiLabel}`);
  if (extras.picnicAddonPax > 0) {
    lines.push(`Add-on Piknik : Ya (${extras.picnicAddonPax} Pax)`);
  }
  if (customNote) {
    lines.push(`Catatan (optional) : ${customNote}`);
  }
  lines.push(`Tagih dilapangan : ${tagihLapanganText}`);

  return lines.join('\n');
}

export function buildVendorBriefingWaUrl(
  record: BillReconciliationRecord,
  overridePhone?: string | null
): string {
  return buildVendorDirectWaUrl(record.vendorName, buildVendorBriefingMessage(record), overridePhone);
}

function assertBillAdmin() {
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) {
    throw new Error(
      'Silakan login Google Admin (wisatabromo.co@gmail.com) terlebih dahulu untuk sinkronisasi ke pembukuan.'
    );
  }
  return user;
}

function extractFirestoreCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const c = String((error as { code?: unknown }).code || '').trim();
    if (c) return c;
  }
  return 'unknown';
}

function isPermissionDeniedError(error: unknown): boolean {
  const code = extractFirestoreCode(error);
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    code === 'permission-denied' ||
    msg.toLowerCase().includes('missing or insufficient permissions')
  );
}

export function sanitizeBillDocId(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
}

export function normalizeTripTimeHHMM(raw: string, fallback = '23:00'): string {
  const text = (raw || '').trim();
  const safeFallback = /^\d{2}:\d{2}$/.test(fallback) ? fallback : '23:00';
  if (!text) return safeFallback;

  // Handle 12-hour AM/PM strings such as "11:00 PM WIB" or "5:00 AM WIB"
  const ampmMatch = text.match(/\b(\d{1,2})[:.](\d{2})\s*(AM|PM)\b/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = parseInt(ampmMatch[2], 10);
    const mer = ampmMatch[3].toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  // Handle 24-hour strings such as "23.00 WIB (Malam H-1)", "10.00 - 11.00 WIB", "03:00"
  const match24 = text.match(/\b(\d{1,2})[:.](\d{2})\b/);
  if (match24) {
    const h = parseInt(match24[1], 10);
    const m = parseInt(match24[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  return safeFallback;
}

const FLEXIBLE_MONTH_MAP: Record<string, string> = {
  jan: '01',
  januari: '01',
  january: '01',
  feb: '02',
  februari: '02',
  february: '02',
  mar: '03',
  maret: '03',
  march: '03',
  apr: '04',
  april: '04',
  mei: '05',
  may: '05',
  jun: '06',
  juni: '06',
  june: '06',
  jul: '07',
  juli: '07',
  july: '07',
  agu: '08',
  agt: '08',
  agustus: '08',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  okt: '10',
  oktober: '10',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  des: '12',
  desember: '12',
  dec: '12',
  december: '12',
};

export function normalizeIsoDateOrEmpty(raw?: string): string {
  const clean = (raw || '').trim().slice(0, 48);
  if (!clean) return '';
  const isoPrefix = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoPrefix) {
    return `${isoPrefix[1]}-${isoPrefix[2].padStart(2, '0')}-${isoPrefix[3].padStart(2, '0')}`;
  }
  const dmy = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${mm}-${dd}`;
  }
  const named = clean.toLowerCase().match(/\b(\d{1,2})\s+([a-z]{3,10})\s+(\d{4})\b/);
  if (named) {
    const mm = FLEXIBLE_MONTH_MAP[named[2]];
    if (mm) {
      return `${named[3]}-${mm}-${named[1].padStart(2, '0')}`;
    }
  }
  return '';
}

function formatBillPermissionError(error: unknown, path: string): string {
  const info = buildBillFirestoreErrorInfo(error, BillOperationType.WRITE, path);
  const code = extractFirestoreCode(error);
  console.error('Bill Firestore Permission Error:', JSON.stringify({ code, ...info }));
  const providers = (info.authInfo.providerInfo || [])
    .map((p) => p.providerId)
    .filter(Boolean)
    .join(', ');
  const verifiedText =
    info.authInfo.emailVerified === false
      ? 'BELUM terverifikasi (emailVerified: false)'
      : 'terverifikasi';
  return (
    `Gagal menyimpan ke pembukuan (${code}: ${info.error}). ` +
    `Path: ${path}. UID: ${info.authInfo.userId || '-'} | Email: ${info.authInfo.email || '-'} (${verifiedText}, provider: ${providers || '-'}). ` +
    `Coba keluar lalu klik "Login Google Admin" ulang atau periksa Firestore Rules di analog-mason-183d0.`
  );
}

export async function saveKwitansiToBill(
  input: SaveKwitansiToBillInput
): Promise<SaveKwitansiToBillResult> {
  const { user, emailVerified } = await ensureFreshBillAdminToken();
  if (!emailVerified) {
    throw new Error(
      `Email akun (${user.email || user.uid}) belum terverifikasi (emailVerified: false). Klik "Kirim Email Verifikasi" atau login ulang dengan Google Admin.`
    );
  }

  const { formData, packageTitle, paxCount } = input;
  const totals = computeKwitansiTotals(formData);

  const safeCustomerName = clampStr(formData.customerName, 140) || 'Customer WisataBromo.co';
  const safeCustomerPhone = clampStr(formData.customerPhone, 40);
  const safeReceiptNumber = clampStr(formData.receiptNumber, 64) || `KWT-${Date.now()}`;
  const safePackageTitle = clampStr(packageTitle, 140) || 'Paket Wisata Bromo';
  const combinedTitle = clampStr(`${safePackageTitle} - ${safeCustomerName}`, 200);
  const safeTripDate =
    normalizeIsoDateOrEmpty(formData.tripDate) ||
    normalizeIsoDateOrEmpty(formData.receiptDate) ||
    getTodayIsoDate();
  const safeTripEndDate = safeTripDate;
  const safeTripOrigin = clampStr(formData.pickupLocation, 140) || 'Kota Malang';
  const homeSchedule = safeTripDate
    ? calculateBromoTripSchedule(
        safeTripDate,
        {
          packageId: input.packageId,
          startCity: input.startCity,
          pickupAddress: safeTripOrigin,
          pickupAreaExtra: input.pickupAreaExtra,
          tripTimeMode: formData.tripDateType === 'panorama' ? 'panorama' : 'sunrise',
        },
        'id'
      )
    : null;
  const fallbackHHMM = formData.tripDateType === 'panorama' ? '11:00' : '23:00';
  const safeTripTime = normalizeTripTimeHHMM(
    input.tripTimeOverride || homeSchedule?.pickupTime || '',
    fallbackHHMM
  ).slice(0, 20);
  const safeTripDestination = 'Gunung Bromo';
  const safePaxCount = Math.round(Math.max(1, Math.min(500, Number(paxCount) || 1)));
  const safeVendorName = clampStr(input.vendorName, 140);
  const safeVendorMode: BillVendorMode = input.vendorMode === 'itemized' ? 'itemized' : 'lump_sum';
  const safeVendorLumpSum = Math.max(0, Math.round(Number(input.vendorLumpSum) || 0));

  const totalCustomer = Math.max(0, Math.round(totals.grandTotal));
  const discountAmount = Math.max(0, Math.round(totals.safeDiscount));
  const dpPaidAmount = Math.max(0, Math.round(totals.paidAmount));
  const remainingBalance = Math.max(0, totalCustomer - dpPaidAmount);

  const paymentScheme: BillPaymentScheme =
    input.paymentSchemeOverride ??
    (formData.status === 'LUNAS' || (totalCustomer > 0 && remainingBalance === 0)
      ? 'full_to_us'
      : 'dp_onsite');
  const isPaidOff = paymentScheme === 'full_to_us';
  const paidOffMethod = isPaidOff ? 'transfer_to_us' : 'none';
  const paidOffAt = isPaidOff
    ? (
        normalizeIsoDateOrEmpty(formData.paidOffAt) ||
        normalizeIsoDateOrEmpty(formData.receiptDate) ||
        getTodayIsoDate()
      ).slice(0, 40)
    : '';
  const safeRescheduleFromDate = '';

  const totalVendor = safeVendorLumpSum;
  const netMargin = totalCustomer - totalVendor;

  const itemsSummary: string[] = formData.items.slice(0, 25).map((item, idx) => {
    const desc = clampStr(item.description, 100) || `Item #${idx + 1}`;
    const qty = Math.max(0, Math.round(Number(item.qty) || 0));
    const subtotal = Math.max(0, Math.round(qty * (Number(item.unitPrice) || 0)));
    return clampStr(`${idx + 1}. ${desc} (${qty}x) — ${formatRupiah(subtotal)}`, 160);
  });

  const existingRecId = input.existingReconciliationId
    ? sanitizeBillDocId(input.existingReconciliationId)
    : '';
  const reconciliationRef = existingRecId
    ? doc(billDb, 'reconciliations', existingRecId)
    : doc(collection(billDb, 'reconciliations'));

  const reconciliationId = reconciliationRef.id;
  const existingPubCode = input.existingPublicInvoiceCode
    ? sanitizeBillDocId(input.existingPublicInvoiceCode).slice(0, 96)
    : '';
  const publicInvoiceCode =
    existingPubCode && /^[a-zA-Z0-9_-]{4,96}$/.test(existingPubCode)
      ? existingPubCode
      : sanitizeBillDocId(generatePublicInvoiceCode(safeReceiptNumber)).slice(0, 96);

  const publicInvoiceRef = doc(billDb, 'public_invoices', publicInvoiceCode);

  const parsedOriginalMs = parseFlexibleTimestampMs(input.originalCreatedAtIso);
  const nowCheckMs = Date.now();
  const hasValidOriginalCreatedAt =
    parsedOriginalMs > Date.UTC(2020, 0, 1) && parsedOriginalMs <= nowCheckMs + 5 * 60 * 1000;
  const createdAtWriteValue = hasValidOriginalCreatedAt
    ? Timestamp.fromMillis(parsedOriginalMs)
    : serverTimestamp();

  // Preserve original booking date inside vendorFileNames (`booked_at:...`) so it survives
  // even when analog-mason-183d0 Firestore rules force `createdAt == request.time` on retry.
  const baseVendorFiles = Array.isArray(input.existingVendorFileNames)
    ? input.existingVendorFileNames.map((s) => clampStr(String(s), 120)).filter(Boolean)
    : ([] as string[]);
  const existingBookedMarker = baseVendorFiles.find((s) => s.startsWith(BOOKED_AT_MARKER_PREFIX));
  const receiptDateIso = normalizeIsoDateOrEmpty(formData.receiptDate);
  const todayIso = getTodayIsoDate();
  const resolvedBookedAtMarker = hasValidOriginalCreatedAt
    ? `${BOOKED_AT_MARKER_PREFIX}${new Date(parsedOriginalMs).toISOString()}`
    : existingBookedMarker
    ? existingBookedMarker
    : receiptDateIso && receiptDateIso < todayIso
    ? `${BOOKED_AT_MARKER_PREFIX}${receiptDateIso}`
    : '';
  const docRequiredForKwitansi = detectDocumentationRequirementFromKwitansi({
    formData,
    packageTitle: safePackageTitle,
    packageId: input.packageId,
    tripDate: safeTripDate,
    tripTime: safeTripTime,
    totalCustomer,
    paxCount: safePaxCount,
    hasDocumentationOverride: input.hasDocumentationOverride,
  });
  const docReqMarker = `${DOC_REQUIRED_MARKER_PREFIX}${docRequiredForKwitansi ? 'yes' : 'no'}`;

  // Extract compact add-on markers directly from kwitansi line items so reconciliations/{id}
  // carries complete add-on truth even before/without public_invoices enrichment.
  let savedFgQty = Math.max(0, Math.round(Number(input.addonOverrides?.photographerCount) || 0));
  let savedDroneQty = Math.max(0, Math.round(Number(input.addonOverrides?.droneCount) || 0));
  let savedWnaQty = Math.max(0, Math.round(Number(input.addonOverrides?.wnaCount) || 0));
  let savedJeepQty = 0;
  let savedPicnicAddonPax = 0;
  let rowFgQty = 0;
  let rowDroneQty = 0;
  let rowWnaQty = 0;

  for (const item of formData.items || []) {
    const desc = (item.description || '').trim();
    const lower = desc.toLowerCase();
    const qty = Math.max(0, Math.round(Number(item.qty) || 0));
    if (qty <= 0) continue;

    if (item.source === 'photographer') {
      rowFgQty += qty;
    } else if ((lower.includes('fotografer') || lower.includes('photographer')) && !lower.includes('tanpa')) {
      const m = lower.match(/\b(\d+)\s*(?:x\s*)?(?:fotografer|photographer)\b/);
      rowFgQty += m ? Math.max(1, parseInt(m[1], 10) || 1) : qty;
    }

    if (item.source === 'drone') {
      rowDroneQty += qty;
    } else if (/\bdrone\b/.test(lower) && !lower.includes('tanpa')) {
      const m = lower.match(/\b(\d+)\s*(?:unit\s+|x\s*)?drone\b/);
      rowDroneQty += m ? Math.max(1, parseInt(m[1], 10) || 1) : qty;
    }

    if (item.source === 'wna') {
      rowWnaQty += qty;
    } else if (/\bwna\b|tiket\s+masuk\s+wna/.test(lower) && !lower.includes('tanpa') && !/\b0\s*wna\b/.test(lower)) {
      const m = lower.match(/\b(\d+)\s*(?:pax\s+|orang\s+)?wna\b/);
      rowWnaQty += m ? Math.max(1, parseInt(m[1], 10) || 1) : qty;
    }

    if (
      item.source === 'picnic' &&
      (lower.includes('add-on piknik') || lower.includes('add-on picnic'))
    ) {
      savedPicnicAddonPax += qty;
    }

    const jeepMatch = lower.match(/\b(\d+)\s*jeep\b/);
    if (jeepMatch) {
      const n = parseInt(jeepMatch[1], 10);
      if (Number.isFinite(n) && n > savedJeepQty) savedJeepQty = n;
    } else if (lower.includes('long jeep')) {
      const unitMatch = lower.match(/\b(\d+)\s*unit\b/);
      if (unitMatch) {
        const n = parseInt(unitMatch[1], 10);
        if (Number.isFinite(n) && n > savedJeepQty) savedJeepQty = n;
      }
    }
  }

  savedFgQty = Math.max(savedFgQty, rowFgQty);
  savedDroneQty = Math.max(savedDroneQty, rowDroneQty);
  savedWnaQty = Math.max(savedWnaQty, rowWnaQty);

  const addonMarkers: string[] = [
    ...(savedFgQty > 0 ? [`${ADDON_FG_MARKER_PREFIX}${savedFgQty}`] : []),
    ...(savedDroneQty > 0 ? [`${ADDON_DRONE_MARKER_PREFIX}${savedDroneQty}`] : []),
    ...(savedWnaQty > 0 ? [`${ADDON_WNA_MARKER_PREFIX}${savedWnaQty}`] : []),
    ...(savedJeepQty > 1 ? [`${ADDON_JEEP_MARKER_PREFIX}${savedJeepQty}`] : []),
    ...(savedPicnicAddonPax > 0 ? [`${ADDON_PICNIC_MARKER_PREFIX}${savedPicnicAddonPax}`] : []),
  ];

  const preservedVendorFiles = baseVendorFiles.filter(
    (s) =>
      !s.startsWith(BOOKED_AT_MARKER_PREFIX) &&
      !s.startsWith(DOC_REQUIRED_MARKER_PREFIX) &&
      !s.startsWith(ADDON_FG_MARKER_PREFIX) &&
      !s.startsWith(ADDON_DRONE_MARKER_PREFIX) &&
      !s.startsWith(ADDON_WNA_MARKER_PREFIX) &&
      !s.startsWith(ADDON_JEEP_MARKER_PREFIX) &&
      !s.startsWith(ADDON_PICNIC_MARKER_PREFIX) &&
      (docRequiredForKwitansi || !s.startsWith(DOC_STATUS_MARKER_PREFIX))
  );
  const newSystemMarkers = [
    ...(resolvedBookedAtMarker ? [clampStr(resolvedBookedAtMarker, 120)] : []),
    docReqMarker,
    ...addonMarkers,
  ];
  const mergedVendorFileNames = [
    ...preservedVendorFiles.slice(0, Math.max(0, 20 - newSystemMarkers.length)),
    ...newSystemMarkers,
  ].slice(0, 20);

  const reconciliationPayload = {
    ownerId: user.uid,
    title: combinedTitle,
    customerName: safeCustomerName,
    customerPhone: safeCustomerPhone,
    receiptNumber: safeReceiptNumber,
    vendorName: safeVendorName,
    tripDate: safeTripDate,
    tripEndDate: safeTripEndDate,
    tripTime: safeTripTime,
    tripOrigin: safeTripOrigin,
    tripDestination: safeTripDestination,
    paxCount: safePaxCount,
    vendorMode: safeVendorMode,
    vendorLumpSum: safeVendorLumpSum,
    paymentScheme,
    dpPaidAmount,
    taxRate: 0,
    discountAmount,
    extraCost: 0,
    totalCustomer,
    totalVendor,
    netMargin,
    itemCount: Math.round(1),
    matchedCount: Math.round(1),
    status: 'reconciled',
    sourceApp: 'wisatabromo_web',
    bookingStatus: 'active',
    customerPaidOff: isPaidOff,
    paidOffMethod,
    paidOffAt,
    vendorSettled: false,
    vendorSettledAt: '',
    cancelPolicy: 'none',
    refundAmount: 0,
    rescheduleFromDate: safeRescheduleFromDate,
    publicInvoiceCode,
    customerFileNames: [] as string[],
    vendorFileNames: mergedVendorFileNames,
    notes: clampStr(formData.notes, 500),
    createdAt: createdAtWriteValue,
    updatedAt: serverTimestamp(),
  };

  const publicInvoicePayload = {
    ownerId: user.uid,
    reconciliationId,
    invoiceCode: publicInvoiceCode,
    receiptNumber: safeReceiptNumber,
    customerName: safeCustomerName,
    tripTitle: combinedTitle,
    tripDate: safeTripDate,
    tripEndDate: safeTripEndDate,
    tripTime: safeTripTime,
    tripOrigin: safeTripOrigin,
    tripDestination: safeTripDestination,
    paxCount: safePaxCount,
    totalAmount: totalCustomer,
    discountAmount,
    dpPaidAmount,
    remainingBalance: isPaidOff ? 0 : remainingBalance,
    isPaidOff,
    paidOffMethod,
    paidOffAt,
    bookingStatus: 'active',
    cancelPolicy: 'none',
    refundAmount: 0,
    rescheduleFromDate: safeRescheduleFromDate,
    itemsSummary,
    createdAt: createdAtWriteValue,
    updatedAt: serverTimestamp(),
  };

  const writePath = `reconciliations/${reconciliationId} + public_invoices/${publicInvoiceCode}`;

  const batch = writeBatch(billDb);
  batch.set(reconciliationRef, reconciliationPayload);
  batch.set(publicInvoiceRef, publicInvoicePayload);

  let effectivePaidOffAt = paidOffAt;
  let effectiveTripTime = safeTripTime;

  try {
    await batch.commit();
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      handleBillFirestoreError(error, BillOperationType.WRITE, writePath);
    }

    // Refresh ID token (in case claims/provider info were stale after password linking)
    try {
      await user.getIdToken(true);
    } catch {
      // ignore token refresh error and proceed to fallback diagnostic
    }

    // Retry atomically using the original create-compatible payload:
    // empty paidOffAt (matching initial schema), serverTimestamp createdAt, and strict HH:MM tripTime
    const fallbackPaidOffAt = '';
    const fallbackTripTime = normalizeTripTimeHHMM(safeTripTime, fallbackHHMM);
    const retryBatch = writeBatch(billDb);
    retryBatch.set(reconciliationRef, {
      ...reconciliationPayload,
      paidOffAt: fallbackPaidOffAt,
      tripTime: fallbackTripTime,
      createdAt: serverTimestamp(),
    });
    retryBatch.set(publicInvoiceRef, {
      ...publicInvoicePayload,
      paidOffAt: fallbackPaidOffAt,
      tripTime: fallbackTripTime,
      createdAt: serverTimestamp(),
    });

    try {
      await retryBatch.commit();
      effectivePaidOffAt = fallbackPaidOffAt;
      effectiveTripTime = fallbackTripTime;

      // Best-effort metadata update for paidOffAt if rules allow it on update
      if (isPaidOff && paidOffAt) {
        try {
          const metaBatch = writeBatch(billDb);
          metaBatch.update(reconciliationRef, {
            paidOffAt,
            updatedAt: serverTimestamp(),
          });
          metaBatch.update(publicInvoiceRef, {
            paidOffAt,
            updatedAt: serverTimestamp(),
          });
          await metaBatch.commit();
          effectivePaidOffAt = paidOffAt;
        } catch {
          // Keep saved document intact with empty paidOffAt if rules reject it on update
        }
      }
    } catch (retryError) {
      if (isPermissionDeniedError(retryError)) {
        throw new Error(formatBillPermissionError(retryError, writePath));
      }
      handleBillFirestoreError(retryError, BillOperationType.WRITE, writePath);
    }
  }

  const nowMs = Date.now();
  const savedRecord: BillReconciliationRecord = {
    id: reconciliationId,
    ownerId: user.uid,
    title: combinedTitle,
    customerName: safeCustomerName,
    customerPhone: safeCustomerPhone,
    receiptNumber: safeReceiptNumber,
    vendorName: safeVendorName,
    tripDate: safeTripDate,
    tripEndDate: safeTripEndDate,
    tripTime: effectiveTripTime,
    tripOrigin: safeTripOrigin,
    tripDestination: safeTripDestination,
    paxCount: safePaxCount,
    vendorMode: safeVendorMode,
    vendorLumpSum: safeVendorLumpSum,
    paymentScheme,
    dpPaidAmount,
    taxRate: 0,
    discountAmount,
    extraCost: 0,
    totalCustomer,
    totalVendor,
    netMargin,
    itemCount: 1,
    matchedCount: 1,
    status: 'reconciled',
    sourceApp: 'wisatabromo_web',
    bookingStatus: 'active',
    customerPaidOff: isPaidOff,
    paidOffMethod,
    paidOffAt: effectivePaidOffAt,
    vendorSettled: false,
    vendorSettledAt: '',
    cancelPolicy: 'none',
    refundAmount: 0,
    rescheduleFromDate: '',
    publicInvoiceCode,
    customerFileNames: [],
    vendorFileNames: reconciliationPayload.vendorFileNames,
    notes: clampStr(formData.notes, 500),
    itemsSummary,
    createdAtMs: hasValidOriginalCreatedAt ? parsedOriginalMs : nowMs,
    updatedAtMs: nowMs,
  };

  return {
    reconciliationId,
    publicInvoiceCode,
    publicUrl: buildCanonicalPublicInvoiceUrl(publicInvoiceCode),
    record: savedRecord,
    itemsSummary,
  };
}

/**
 * Automatically bridges a verified / DP_SUBMITTED web booking card record
 * into /reconciliations + /public_invoices (analog-mason-183d0) with KWT-{bookingCode}.
 */
export async function syncWebBookingToBill(
  booking: StoredBookingRecord
): Promise<SaveKwitansiToBillResult> {
  const safeCode = (booking.bookingCode || `WEB-${Date.now()}`).trim();
  const receiptNumber = safeCode.toUpperCase().startsWith('KWT-') ? safeCode : `KWT-${safeCode}`;
  const isPanorama = booking.tripTimeMode === 'panorama';
  const totalAmount = Math.max(0, Math.round(Number(booking.grandTotal) || 0));
  const dpAmount = Math.max(0, Math.round(Number(booking.downPayment) || 0));
  const isPaidOff = totalAmount > 0 && dpAmount >= totalAmount;
  const paxCount = Math.max(1, Math.round(Number(booking.paxCount) || 1));
  const wnaCount = Math.max(0, Math.round(Number(booking.wnaCount) || 0));
  const isPicnicBooking =
    booking.bookingType === 'PICNIC' ||
    String(booking.bookingCode || '').toUpperCase().includes('PICNIC') ||
    String(booking.packageTitle || '').toLowerCase().includes('picnic') ||
    String(booking.packageTitle || '').toLowerCase().includes('piknik');

  const fgCount = Math.max(0, Math.round(Number(booking.photographerCount) || 0));
  const droneCount = Math.max(
    0,
    Math.round(Number(booking.droneCount ?? (booking.includeDrone ? 1 : 0)) || 0)
  );
  const hasAnyDoc = Boolean(booking.includeDocumentation || fgCount > 0 || droneCount > 0);
  const docTag = hasAnyDoc ? 'Dokumentasi: Ya' : 'Dokumentasi: Tidak';
  const wnaTag = wnaCount > 0 ? `WNA: ${wnaCount} pax` : 'WNI';

  let resolvedNotes = '';
  if (isPicnicBooking) {
    const extracted = extractPicnicCategoriesFromBooking(booking);
    resolvedNotes = encodePicnicNotesTag(
      {
        paket: extracted.packageName,
        makanan: extracted.makanan,
        snack: extracted.snack,
        dessert: extracted.dessert,
        minuman: extracted.minuman,
        decor: booking.decorationColor || 'Coklat Putih',
        lokasi: booking.locationName || booking.pickupAddress || 'View Bromo',
        jam: booking.breakfastTime || booking.pickupTime || '07:00',
      },
      booking.specialNotes?.trim() || ''
    );
  } else {
    const extraParts = [
      booking.specialNotes?.trim() || '',
      docTag,
      fgCount > 0 ? `Add-on Fotografer (${fgCount}x)` : '',
      droneCount > 0 ? `Add-on Drone (${droneCount}x)` : '',
      wnaTag,
      booking.paymentProofName ? `Bukti TF: ${booking.paymentProofName}` : '',
    ].filter(Boolean);
    resolvedNotes = extraParts.join(' · ').slice(0, 500);
  }

  const packageTitle =
    (booking.packageTitle || booking.packageName || 'Paket Wisata Bromo').trim() +
    (isPanorama && !isPicnicBooking ? ' (Panorama)' : '');

  const voucherDiscount = Math.max(0, Math.round(Number(booking.voucherDiscount) || 0));
  const itemPrice = totalAmount + voucherDiscount;
  const fgPriceTotal =
    fgCount > 0 ? Math.max(0, Math.round(Number(booking.documentationPrice) || 0)) : 0;
  const dronePriceTotal =
    droneCount > 0 ? Math.max(0, Math.round(Number(booking.dronePrice) || 0)) : 0;
  const wnaUnitFee = wnaCount > 0 ? 255000 : 0;
  const wnaPriceTotal = wnaCount * wnaUnitFee;
  const canSplitAddons =
    !isPicnicBooking &&
    (fgPriceTotal > 0 || dronePriceTotal > 0 || wnaPriceTotal > 0) &&
    itemPrice > fgPriceTotal + dronePriceTotal + wnaPriceTotal;

  const items: KwitansiItem[] = [];
  if (canSplitAddons) {
    const basePkgPrice = itemPrice - fgPriceTotal - dronePriceTotal - wnaPriceTotal;
    const docSuffix =
      booking.includeDocumentation && fgCount === 0 && droneCount === 0 ? ' + Dokumentasi' : '';
    items.push({
      id: `web-${sanitizeBillDocId(safeCode)}`,
      description: `${packageTitle}${docSuffix} (${paxCount} Pax)`,
      qty: 1,
      unitPrice: basePkgPrice,
      source: 'package',
    });
    if (wnaCount > 0 && wnaPriceTotal > 0) {
      items.push({
        id: `web-wna-${sanitizeBillDocId(safeCode)}`,
        description: 'Surcharge Tiket Masuk WNA (TNBTS)',
        qty: wnaCount,
        unitPrice: wnaUnitFee,
        source: 'wna',
      });
    }
    if (fgCount > 0 && fgPriceTotal > 0) {
      items.push({
        id: `web-fg-${sanitizeBillDocId(safeCode)}`,
        description: 'Add-on Fotografer (Foto & Video DSLR/Mirrorless)',
        qty: fgCount,
        unitPrice: Math.round(fgPriceTotal / fgCount),
        source: 'photographer',
      });
    }
    if (droneCount > 0 && dronePriceTotal > 0) {
      items.push({
        id: `web-drone-${sanitizeBillDocId(safeCode)}`,
        description: 'Add-on Drone Pilot & Aerial Video',
        qty: droneCount,
        unitPrice: Math.round(dronePriceTotal / droneCount),
        source: 'drone',
      });
    }
  } else {
    const descExtras = [
      `${paxCount} Pax`,
      wnaCount > 0 ? `${wnaCount} WNA` : '',
      fgCount > 0 ? `+ ${fgCount} Fotografer` : booking.includeDocumentation ? '+ Dokumentasi' : '',
      droneCount > 0 ? `+ ${droneCount} Drone` : '',
    ].filter(Boolean);
    items.push({
      id: `web-${sanitizeBillDocId(safeCode)}`,
      description: `${packageTitle} (${descExtras.join(', ')})`,
      qty: 1,
      unitPrice: itemPrice,
      source: 'package',
    });
  }

  const webAddonMarkers: string[] = [
    ...(fgCount > 0 ? [`${ADDON_FG_MARKER_PREFIX}${fgCount}`] : []),
    ...(droneCount > 0 ? [`${ADDON_DRONE_MARKER_PREFIX}${droneCount}`] : []),
    ...(wnaCount > 0 ? [`${ADDON_WNA_MARKER_PREFIX}${wnaCount}`] : []),
  ];

  const formData: KwitansiData = {
    language: 'id',
    receiptNumber,
    receiptDate: normalizeIsoDateOrEmpty(booking.createdAt) || getTodayIsoDate(),
    status: isPaidOff ? 'LUNAS' : 'DP',
    customerName: (booking.fullName || 'Customer Web').trim(),
    customerPhone: (booking.whatsappNumber || '').trim(),
    customerEmail: (booking.email || '').trim(),
    tripDateType: isPanorama ? 'panorama' : 'sunrise',
    tripDate: normalizeIsoDateOrEmpty(booking.tripDate) || getTodayIsoDate(),
    pickupLocation: isPicnicBooking
      ? `Lokasi Piknik: ${normalizePicnicLocationLabel(booking.locationName || booking.pickupAddress)}`
      : (booking.pickupAddress || booking.locationName || booking.startCity || 'Kota Malang').trim(),
    items,
    discount: voucherDiscount,
    useManualTotal: false,
    manualTotal: totalAmount,
    paidAmount: dpAmount,
    customTerbilang: '',
    paymentMethod:
      booking.paymentMethod === 'dana'
        ? 'E-Wallet DANA (08113212318 a/n Achmad J)'
        : booking.paymentMethod === 'ovo'
        ? 'E-Wallet OVO (08113212318 a/n Achmad J)'
        : 'Transfer Bank BCA (5200888415 a/n PT Global Travel Healing)',
    notes: resolvedNotes,
    adminKey: 'achmad',
    issuerName: 'Admin Achmad',
    issuerTitle: 'WisataBromo.co',
    departureScheduleText: booking.pickupScheduleFull || '',
  };

  return saveKwitansiToBill({
    formData,
    packageTitle,
    packageId: booking.packageId,
    startCity: isPicnicBooking
      ? 'piknik'
      : booking.startCity || getCityKeyFromOrigin(booking.pickupAddress, packageTitle),
    paxCount: paxCount + wnaCount,
    tripTimeOverride: isPicnicBooking
      ? booking.breakfastTime || booking.pickupTime || '07:00'
      : booking.pickupTime || undefined,
    paymentSchemeOverride: isPaidOff ? 'full_to_us' : 'dp_onsite',
    existingVendorFileNames: webAddonMarkers,
    originalCreatedAtIso: booking.createdAt,
    hasDocumentationOverride: hasAnyDoc,
    addonOverrides: {
      photographerCount: fgCount,
      droneCount,
      wnaCount,
    },
  });
}

/**
 * Best-effort heal for older auto-synced reconciliations whose createdAt was stamped
 * with the sync date instead of the original customer booking timestamp from Admin Portal.
 * Stores `booked_at:<ISO>` inside schema-compatible `vendorFileNames` so it succeeds even
 * when Firestore rules keep `createdAt` immutable.
 */
export async function healReconciliationCreatedAt(
  reconciliationId: string,
  originalCreatedAtMs: number,
  existingVendorFileNames?: string[]
): Promise<void> {
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) return;
  if (!reconciliationId || !Number.isFinite(originalCreatedAtMs) || originalCreatedAtMs <= Date.UTC(2020, 0, 1)) {
    return;
  }
  const isoMarker = `${BOOKED_AT_MARKER_PREFIX}${new Date(Math.round(originalCreatedAtMs)).toISOString()}`;
  const baseFiles = (Array.isArray(existingVendorFileNames) ? existingVendorFileNames : []).filter(
    (entry) => typeof entry === 'string' && !entry.startsWith(BOOKED_AT_MARKER_PREFIX)
  );
  const nextFiles = [...baseFiles, isoMarker].slice(0, 20);
  try {
    await updateDoc(doc(billDb, 'reconciliations', reconciliationId), {
      vendorFileNames: nextFiles,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: UI still sorts by the resolved booking timestamp
  }
}

/**
 * Direct WhatsApp chat URL for Admin to immediately check / contact the Customer.
 * Strictly for customer contact (never vendor).
 */
export function buildCustomerDirectWaUrl(
  rawPhone: string,
  record: Pick<BillReconciliationRecord, 'customerName' | 'receiptNumber' | 'tripDate' | 'title'>
): string {
  const digits = normalizeWhatsAppPhone(rawPhone);
  if (!digits) return '';
  const name = (record.customerName || 'Kak').trim();
  const code = (record.receiptNumber || '').trim();
  const tripLabel = formatPaidOffDateLabel(record.tripDate) || record.tripDate || '';
  const greeting = [
    `Halo Kak ${name}, kami dari Admin WisataBromo.co`,
    code ? `terkait pesanan ${code}` : 'terkait pesanan wisata Bromo Anda',
    tripLabel ? `(jadwal ${tripLabel})` : '',
    '.',
  ]
    .filter(Boolean)
    .join(' ');
  return `https://wa.me/${digits}?text=${encodeURIComponent(greeting)}`;
}

export async function markBookingPaidOff(
  record: BillReconciliationRecord,
  params: {
    paidOffMethod: 'transfer_to_us' | 'cash_onsite_vendor';
    paidOffAt: string; // YYYY-MM-DD
  }
): Promise<void> {
  assertBillAdmin();
  const safePaidOffAt = clampStr(params.paidOffAt, 32) || getTodayIsoDate();
  const { hargaVendor } = computeVendorSettlementNumbers(record);
  const totalCustomer = Math.max(0, Math.round(record.totalCustomer));
  const netMargin = totalCustomer - hargaVendor;

  const batch = writeBatch(billDb);
  const recRef = doc(billDb, 'reconciliations', record.id);
  batch.update(recRef, {
    customerPaidOff: true,
    paidOffMethod: params.paidOffMethod,
    paidOffAt: safePaidOffAt,
    netMargin,
    updatedAt: serverTimestamp(),
  });

  if (record.publicInvoiceCode) {
    const pubRef = doc(billDb, 'public_invoices', record.publicInvoiceCode);
    batch.update(pubRef, {
      isPaidOff: true,
      paidOffMethod: params.paidOffMethod,
      paidOffAt: safePaidOffAt,
      remainingBalance: 0,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleBillFirestoreError(
      error,
      BillOperationType.UPDATE,
      `reconciliations/${record.id} + public_invoices/${record.publicInvoiceCode}`
    );
  }

  // Best-effort 2-way sync: mark matching Admin Portal booking as VERIFIED & paid in full
  if (isWebBookingAdminUser(webBookingAuth.currentUser) && record.receiptNumber) {
    const candidates = getCandidateBookingCodes(record.receiptNumber);
    for (const code of candidates) {
      const res = await updateBookingInFirestore(code, {
        status: 'VERIFIED',
        downPayment: totalCustomer,
      });
      if (res.success) break;
    }
  }
}

export async function rescheduleBooking(
  record: BillReconciliationRecord,
  params: {
    newTripDate: string; // YYYY-MM-DD
    newTripEndDate?: string;
    newTripTime?: string;
  }
): Promise<void> {
  const { user, emailVerified } = await ensureFreshBillAdminToken();
  if (!emailVerified) {
    throw new Error(
      `Email akun (${user.email || user.uid}) belum terverifikasi (emailVerified: false). Verifikasi email atau login ulang dengan Google Admin.`
    );
  }
  const safeNewDate = normalizeIsoDateOrEmpty(params.newTripDate);
  if (!safeNewDate) throw new Error('Tanggal trip baru wajib diisi (format YYYY-MM-DD).');
  const safeEndDate = normalizeIsoDateOrEmpty(params.newTripEndDate) || safeNewDate;
  const safeTime = normalizeTripTimeHHMM(params.newTripTime || record.tripTime || '23:00');
  const oldDate = normalizeIsoDateOrEmpty(record.tripDate).slice(0, 40);

  const batch = writeBatch(billDb);
  const recRef = doc(billDb, 'reconciliations', record.id);
  batch.update(recRef, {
    tripDate: safeNewDate,
    tripEndDate: safeEndDate,
    tripTime: safeTime,
    rescheduleFromDate: oldDate,
    bookingStatus: 'rescheduled',
    updatedAt: serverTimestamp(),
  });

  if (record.publicInvoiceCode) {
    const pubRef = doc(billDb, 'public_invoices', record.publicInvoiceCode);
    batch.update(pubRef, {
      tripDate: safeNewDate,
      tripEndDate: safeEndDate,
      tripTime: safeTime,
      rescheduleFromDate: oldDate,
      bookingStatus: 'rescheduled',
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleBillFirestoreError(
      error,
      BillOperationType.UPDATE,
      `reconciliations/${record.id} + public_invoices/${record.publicInvoiceCode}`
    );
  }

  // Best-effort 2-way sync: update rescheduled trip date/time on Admin Portal
  if (isWebBookingAdminUser(webBookingAuth.currentUser) && record.receiptNumber) {
    const candidates = getCandidateBookingCodes(record.receiptNumber);
    for (const code of candidates) {
      const res = await updateBookingInFirestore(code, {
        tripDate: safeNewDate,
        pickupTime: safeTime,
      });
      if (res.success) break;
    }
  }
}

export async function cancelBooking(
  record: BillReconciliationRecord,
  params: {
    cancelPolicy: 'dp_forfeited' | 'refunded';
    refundAmount: number;
  }
): Promise<void> {
  assertBillAdmin();
  const safeRefund =
    params.cancelPolicy === 'refunded' ? Math.max(0, Math.round(Number(params.refundAmount) || 0)) : 0;
  const uangMasuk = record.customerPaidOff
    ? Math.max(0, Math.round(record.totalCustomer))
    : Math.max(0, Math.round(record.dpPaidAmount));
  const netMargin = params.cancelPolicy === 'refunded' ? uangMasuk - safeRefund : uangMasuk;

  const batch = writeBatch(billDb);
  const recRef = doc(billDb, 'reconciliations', record.id);
  batch.update(recRef, {
    bookingStatus: 'cancelled',
    cancelPolicy: params.cancelPolicy,
    refundAmount: safeRefund,
    totalVendor: 0,
    vendorLumpSum: 0,
    netMargin,
    updatedAt: serverTimestamp(),
  });

  if (record.publicInvoiceCode) {
    const pubRef = doc(billDb, 'public_invoices', record.publicInvoiceCode);
    batch.update(pubRef, {
      bookingStatus: 'cancelled',
      cancelPolicy: params.cancelPolicy,
      refundAmount: safeRefund,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleBillFirestoreError(
      error,
      BillOperationType.UPDATE,
      `reconciliations/${record.id} + public_invoices/${record.publicInvoiceCode}`
    );
  }

  // Best-effort 2-way sync: mark matching Admin Portal booking as CANCELLED
  if (isWebBookingAdminUser(webBookingAuth.currentUser) && record.receiptNumber) {
    const candidates = getCandidateBookingCodes(record.receiptNumber);
    for (const code of candidates) {
      const res = await updateBookingInFirestore(code, {
        status: 'CANCELLED',
      });
      if (res.success) break;
    }
  }
}

export interface DeleteBookingFromBillResult {
  deletedFromBill: boolean;
  deletedFromAdminPortal: boolean;
  needsWebAdminAuth: boolean;
}

async function deleteReconciliationAndPublicInvoiceDoc(
  reconciliationId: string,
  publicInvoiceCode?: string | null
): Promise<void> {
  const recRef = doc(billDb, 'reconciliations', reconciliationId);
  const cleanPubCode = (publicInvoiceCode || '').trim();

  if (cleanPubCode) {
    const batch = writeBatch(billDb);
    batch.delete(recRef);
    batch.delete(doc(billDb, 'public_invoices', cleanPubCode));
    try {
      await batch.commit();
      return;
    } catch {
      // Fallback: never let a missing/restricted public_invoices doc block deleting reconciliations/{id}
      await deleteDoc(recRef);
      try {
        await deleteDoc(doc(billDb, 'public_invoices', cleanPubCode));
      } catch {
        // Ignore non-fatal public invoice cleanup failure
      }
      return;
    }
  }

  await deleteDoc(recRef);
}

/**
 * Permanently deletes an operational transaction from /reconciliations + /public_invoices
 * AND synchronizes the deletion to Admin Portal (/bookings) so it never resurrects on refresh.
 */
export async function deleteBookingFromBill(
  record: BillReconciliationRecord
): Promise<DeleteBookingFromBillResult> {
  const { user, emailVerified } = await ensureFreshBillAdminToken();
  if (!emailVerified) {
    throw new Error(
      `Email akun (${user.email || user.uid}) belum terverifikasi. Verifikasi email atau login ulang dengan Google Admin.`
    );
  }

  const path = record.publicInvoiceCode
    ? `reconciliations/${record.id} + public_invoices/${record.publicInvoiceCode}`
    : `reconciliations/${record.id}`;

  try {
    await deleteReconciliationAndPublicInvoiceDoc(record.id, record.publicInvoiceCode);
  } catch (error) {
    handleBillFirestoreError(error, BillOperationType.DELETE, path);
  }

  // Sweep any duplicate reconciliations owned by this admin matching receiptNumber OR exact customer+date+total
  const targetSyncKey = normalizeBookingSyncKey(record.receiptNumber);
  const matchName = (record.customerName || '').trim().toLowerCase();
  const matchDate = (record.tripDate || '').trim();
  const matchTotal = Math.round(Number(record.totalCustomer) || 0);
  try {
    const q = query(
      collection(billDb, 'reconciliations'),
      where('ownerId', '==', user.uid),
      limit(400)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      if (d.id === record.id) continue;
      const data = d.data() as Record<string, unknown>;
      const recNo = typeof data.receiptNumber === 'string' ? data.receiptNumber : '';
      const recName = typeof data.customerName === 'string' ? data.customerName.trim().toLowerCase() : '';
      const recDate = typeof data.tripDate === 'string' ? data.tripDate.trim() : '';
      const recTotal = typeof data.totalCustomer === 'number' ? Math.round(data.totalCustomer) : -1;

      const matchedByKey = Boolean(targetSyncKey && recNo && normalizeBookingSyncKey(recNo) === targetSyncKey);
      const matchedByDuplicateProfile =
        !matchedByKey &&
        Boolean(matchName && matchDate && matchTotal > 0) &&
        recName === matchName &&
        recDate === matchDate &&
        recTotal === matchTotal;

      if (matchedByKey || matchedByDuplicateProfile) {
        const pubCode =
          typeof data.publicInvoiceCode === 'string' ? data.publicInvoiceCode : undefined;
        await deleteReconciliationAndPublicInvoiceDoc(d.id, pubCode).catch(() => {
          // Best-effort duplicate cleanup
        });
      }
    }
  } catch {
    // Ignore secondary sweep error
  }

  // CRITICAL 2-WAY SYNC: Delete matching record from Admin Portal Website Firebase (/bookings)
  // AND persist into Cloud Deleted Registry so auto-sync NEVER resurrects it on any device!
  const candidateCodes = Array.from(
    new Set(
      [
        record.receiptNumber,
        record.publicInvoiceCode,
        ...getCandidateBookingCodes(record.receiptNumber),
      ].filter((v): v is string => Boolean(v && v.trim()))
    )
  );

  // Immediately register tombstone before awaiting so even a concurrent snapshot skips resurrection
  markBookingDeletedTombstone(candidateCodes);
  void recordCloudDeletedBookingKeys(candidateCodes);

  const webRes = await deleteBookingFromFirestore(candidateCodes, {
    customerName: record.customerName,
    tripDate: record.tripDate,
    grandTotal: record.totalCustomer,
  });

  if (webRes.needsWebAdminAuth || !webRes.deletedFromCloud) {
    // Queue for automatic deletion the moment Website Admin Firebase Auth connects
    markBookingDeletedTombstone(candidateCodes, 'web');
  }

  if (targetSyncKey) {
    clearPendingBillDelete(targetSyncKey);
  }

  return {
    deletedFromBill: true,
    deletedFromAdminPortal: webRes.deletedFromCloud,
    needsWebAdminAuth: webRes.needsWebAdminAuth,
  };
}

export interface DeleteBillByBookingResult {
  deletedFromBill: boolean;
  deletedCount: number;
  needsBillAdminAuth: boolean;
  error?: string;
}

/**
 * Deletes any matching Admin Kwitansi (/reconciliations + /public_invoices) records
 * corresponding to a booking deleted from Admin Portal (/bookings).
 */
export async function deleteBillRecordsByBookingCode(
  booking: Pick<StoredBookingRecord, 'bookingCode' | 'fullName' | 'tripDate' | 'grandTotal'>
): Promise<DeleteBillByBookingResult> {
  const rawCode = (booking.bookingCode || '').trim();
  const targetKey = normalizeBookingSyncKey(rawCode);
  if (!targetKey) {
    return { deletedFromBill: false, deletedCount: 0, needsBillAdminAuth: false };
  }

  // Register tombstone immediately so neither side re-creates it
  markBookingDeletedTombstone([rawCode, targetKey]);

  try {
    if (!billAuth.currentUser && typeof billAuth.authStateReady === 'function') {
      await billAuth.authStateReady();
    }
  } catch {
    // ignore authStateReady error
  }

  if (!isAuthorizedBillAdmin(billAuth.currentUser)) {
    markBookingDeletedTombstone([rawCode, targetKey], 'bill');
    return {
      deletedFromBill: false,
      deletedCount: 0,
      needsBillAdminAuth: true,
    };
  }

  try {
    const { user, emailVerified } = await ensureFreshBillAdminToken();
    if (!emailVerified) {
      markBookingDeletedTombstone([rawCode, targetKey], 'bill');
      return {
        deletedFromBill: false,
        deletedCount: 0,
        needsBillAdminAuth: true,
      };
    }

    const q = query(
      collection(billDb, 'reconciliations'),
      where('ownerId', '==', user.uid),
      limit(300)
    );
    const snap = await getDocs(q);

    const matchName = (booking.fullName || '').trim().toLowerCase();
    const matchDate = (booking.tripDate || '').trim();
    const matchTotal =
      typeof booking.grandTotal === 'number' ? Math.round(booking.grandTotal) : null;

    let deletedCount = 0;

    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const recNo = typeof data.receiptNumber === 'string' ? data.receiptNumber : '';
      const pubCode = typeof data.publicInvoiceCode === 'string' ? data.publicInvoiceCode : '';
      const recName = typeof data.customerName === 'string' ? data.customerName.trim().toLowerCase() : '';
      const recDate = typeof data.tripDate === 'string' ? data.tripDate.trim() : '';
      const recTotal = typeof data.totalCustomer === 'number' ? Math.round(data.totalCustomer) : null;

      const matchedByKey =
        (recNo && normalizeBookingSyncKey(recNo) === targetKey) ||
        (pubCode && normalizeBookingSyncKey(pubCode) === targetKey);

      const matchedByFallback =
        !matchedByKey &&
        Boolean(matchName) &&
        Boolean(matchDate) &&
        recName === matchName &&
        recDate === matchDate &&
        (matchTotal === null || recTotal === matchTotal);

      if (matchedByKey || matchedByFallback) {
        await deleteReconciliationAndPublicInvoiceDoc(d.id, pubCode || undefined);
        deletedCount += 1;
      }
    }

    clearPendingBillDelete(targetKey);
    clearPendingBillDelete(rawCode);
    return {
      deletedFromBill: true,
      deletedCount,
      needsBillAdminAuth: false,
    };
  } catch (err: any) {
    markBookingDeletedTombstone([rawCode, targetKey], 'bill');
    return {
      deletedFromBill: false,
      deletedCount: 0,
      needsBillAdminAuth: false,
      error: err?.message || String(err),
    };
  }
}

/**
 * Flushes any deletions queued from Admin Portal while Admin Kwitansi Firebase Auth was not yet connected.
 */
export async function flushPendingBillDeletes(): Promise<number> {
  const pending = getPendingBillDeletes();
  if (pending.length === 0) return 0;
  if (!isAuthorizedBillAdmin(billAuth.currentUser)) return 0;

  let totalDeleted = 0;
  for (const key of pending) {
    const res = await deleteBillRecordsByBookingCode({
      bookingCode: key,
      fullName: '',
      tripDate: '',
      grandTotal: 0,
    });
    if (res.deletedFromBill) {
      totalDeleted += res.deletedCount;
      clearPendingBillDelete(key);
    }
  }
  return totalDeleted;
}

/**
 * 2-way status sync when Admin Portal updates a booking's status (VERIFIED / DP_SUBMITTED / CANCELLED).
 */
export async function syncAdminBookingStatusToBill(
  booking: StoredBookingRecord,
  newStatus: 'WAITING_DP' | 'DP_SUBMITTED' | 'VERIFIED' | 'CANCELLED'
): Promise<boolean> {
  const targetKey = normalizeBookingSyncKey(booking.bookingCode);
  if (!targetKey || isBookingDeletedTombstone(booking.bookingCode)) return false;

  try {
    if (!billAuth.currentUser && typeof billAuth.authStateReady === 'function') {
      await billAuth.authStateReady();
    }
  } catch {
    return false;
  }

  if (!isAuthorizedBillAdmin(billAuth.currentUser)) return false;

  try {
    const { user, emailVerified } = await ensureFreshBillAdminToken();
    if (!emailVerified) return false;

    const q = query(
      collection(billDb, 'reconciliations'),
      where('ownerId', '==', user.uid),
      limit(300)
    );
    const snap = await getDocs(q);
    const existingDoc = snap.docs.find((d) => {
      const recNo = typeof d.data()?.receiptNumber === 'string' ? d.data().receiptNumber : '';
      return recNo && normalizeBookingSyncKey(recNo) === targetKey;
    });

    if (newStatus === 'CANCELLED') {
      if (existingDoc) {
        const data = existingDoc.data() as Record<string, unknown>;
        const pubCode = typeof data.publicInvoiceCode === 'string' ? data.publicInvoiceCode : '';
        const batch = writeBatch(billDb);
        batch.update(doc(billDb, 'reconciliations', existingDoc.id), {
          bookingStatus: 'cancelled',
          cancelPolicy: 'dp_forfeited',
          updatedAt: serverTimestamp(),
        });
        if (pubCode) {
          batch.update(doc(billDb, 'public_invoices', pubCode), {
            bookingStatus: 'cancelled',
            cancelPolicy: 'dp_forfeited',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit().catch(async () => {
          await updateDoc(doc(billDb, 'reconciliations', existingDoc.id), {
            bookingStatus: 'cancelled',
            cancelPolicy: 'dp_forfeited',
            updatedAt: serverTimestamp(),
          });
        });
        return true;
      }
      return false;
    }

    if (newStatus === 'DP_SUBMITTED' || newStatus === 'VERIFIED') {
      if (!existingDoc) {
        await syncWebBookingToBill({ ...booking, status: newStatus });
        return true;
      }
      // If previously cancelled in Kwitansi and restored in Admin Portal, reactivate it
      if (existingDoc.data()?.bookingStatus === 'cancelled') {
        await updateDoc(doc(billDb, 'reconciliations', existingDoc.id), {
          bookingStatus: 'active',
          updatedAt: serverTimestamp(),
        });
      }
      return true;
    }

    return false;
  } catch (err) {
    console.warn('syncAdminBookingStatusToBill notice:', err);
    return false;
  }
}

export async function setVendorSettlement(
  reconciliationId: string,
  settled: boolean,
  settledAt?: string
): Promise<void> {
  assertBillAdmin();
  const path = `reconciliations/${reconciliationId}`;
  try {
    await updateDoc(doc(billDb, 'reconciliations', reconciliationId), {
      vendorSettled: settled,
      vendorSettledAt: settled ? clampStr(settledAt, 20) || getTodayIsoDate() : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleBillFirestoreError(error, BillOperationType.UPDATE, path);
  }
}

export async function setVendorSettlementBatch(
  reconciliationIds: string[],
  settled: boolean,
  settledAt?: string
): Promise<void> {
  assertBillAdmin();
  if (reconciliationIds.length === 0) return;
  const dateVal = settled ? clampStr(settledAt, 20) || getTodayIsoDate() : '';
  const batch = writeBatch(billDb);
  for (const id of reconciliationIds) {
    batch.update(doc(billDb, 'reconciliations', id), {
      vendorSettled: settled,
      vendorSettledAt: dateVal,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleBillFirestoreError(
      error,
      BillOperationType.UPDATE,
      `reconciliations/batch(${reconciliationIds.length})`
    );
  }
}

export const VENDOR_WA_SENT_PREFIX = 'wa_sent:';
const VENDOR_WA_SENT_STORAGE_KEY = 'wisatabromo_vendor_wa_sent_v1';

export function readLocalVendorWaSentMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(VENDOR_WA_SENT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeLocalVendorWaSentMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VENDOR_WA_SENT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getVendorBriefingSentAt(
  record: Pick<BillReconciliationRecord, 'id' | 'vendorFileNames'>,
  localOverrides?: Record<string, string | null>
): string {
  if (localOverrides && Object.prototype.hasOwnProperty.call(localOverrides, record.id)) {
    return localOverrides[record.id] || '';
  }
  const files = Array.isArray(record.vendorFileNames) ? record.vendorFileNames : [];
  for (const entry of files) {
    if (typeof entry === 'string' && entry.startsWith(VENDOR_WA_SENT_PREFIX)) {
      return entry.slice(VENDOR_WA_SENT_PREFIX.length).trim() || 'sent';
    }
  }
  const localMap = readLocalVendorWaSentMap();
  return localMap[record.id] || '';
}

export function isVendorBriefingSent(
  record: Pick<BillReconciliationRecord, 'id' | 'vendorFileNames'>,
  localOverrides?: Record<string, string | null>
): boolean {
  return Boolean(getVendorBriefingSentAt(record, localOverrides));
}

/**
 * Persists "Sudah Kirim ke Vendor" / "Belum Kirim ke Vendor" status into
 * reconciliations/{id}.vendorFileNames (schema-compatible string[]) with
 * immediate localStorage mirror so it works seamlessly offline & on finalized docs.
 */
export async function markVendorBriefingSent(
  record: BillReconciliationRecord,
  sent: boolean
): Promise<string> {
  const sentStamp = sent ? getTodayIsoDate() : '';

  // Immediate localStorage mirror
  const localMap = readLocalVendorWaSentMap();
  if (sent) {
    localMap[record.id] = sentStamp;
  } else {
    delete localMap[record.id];
  }
  writeLocalVendorWaSentMap(localMap);

  // Persist to Firestore if authenticated admin and not finalized
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) {
    return sentStamp;
  }

  const baseFiles = (Array.isArray(record.vendorFileNames) ? record.vendorFileNames : []).filter(
    (entry) => typeof entry === 'string' && !entry.startsWith(VENDOR_WA_SENT_PREFIX)
  );
  const nextFiles = sent
    ? [...baseFiles.slice(-19), `${VENDOR_WA_SENT_PREFIX}${sentStamp}`]
    : baseFiles.slice(-20);

  try {
    await updateDoc(doc(billDb, 'reconciliations', record.id), {
      vendorFileNames: nextFiles.slice(-20),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Gracefully keep local persistence if doc is finalized or rules reject update
    console.warn('Could not sync vendor WA sent marker to Firestore:', error);
  }

  return sentStamp;
}

export const DOC_REQUIRED_MARKER_PREFIX = 'doc_req:';
export const DOC_STATUS_MARKER_PREFIX = 'doc_status:';
const DOC_STATUS_STORAGE_KEY = 'wisatabromo_doc_status_v1';

function readLocalDocStatusMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DOC_STATUS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeLocalDocStatusMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOC_STATUS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function getIsoWeekday(isoDate: string): number {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return -1;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? -1 : d.getDay();
}

/**
 * Checks whether a trip is Open Trip Bromo Start Surabaya via Pasuruan / Tosari
 * (excluded from Admin Kwitansi documentation tracking).
 */
export function isOpenTripSurabayaViaPasuruan(input: {
  packageId?: string;
  title?: string;
  notes?: string;
  tripOrigin?: string;
  tripDate?: string;
  tripTime?: string;
  totalCustomer?: number;
  paxCount?: number;
  itemsText?: string;
}): boolean {
  const titleLower = (input.title || '').toLowerCase();
  const fullText = `${input.title || ''} ${input.notes || ''} ${input.tripOrigin || ''} ${input.itemsText || ''}`.toLowerCase();

  const isOpenTrip =
    input.packageId === 'open-trip-surabaya' ||
    titleLower.includes('open trip') ||
    titleLower.includes('sharing trip') ||
    titleLower.includes('sharing');
  const isSurabaya =
    input.packageId === 'open-trip-surabaya' ||
    titleLower.includes('surabaya') ||
    titleLower.includes('sidoarjo') ||
    /\bsby\b/.test(titleLower);

  if (!isOpenTrip || !isSurabaya) return false;

  // Explicit via Malang route is NOT via Pasuruan
  if (fullText.includes('via malang') || fullText.includes('harian via malang')) {
    return false;
  }

  // Explicit via Pasuruan / Tosari / Wonokitri
  if (
    fullText.includes('pasuruan') ||
    fullText.includes('tosari') ||
    fullText.includes('wonokitri') ||
    fullText.includes('weekend via tosari')
  ) {
    return true;
  }

  // Open Trip Surabaya via Tosari/Pasuruan departs Saturday 22:00 (Sunday sunrise) at Rp 400k-450k/pax,
  // whereas via Malang departs 23:00 at Rp 750k-800k/pax.
  const tripTimeClean = (input.tripTime || '').trim();
  if (/^22[:.]/.test(tripTimeClean)) {
    return true;
  }

  const pax = Math.max(1, Number(input.paxCount) || 1);
  const total = Math.max(0, Number(input.totalCustomer) || 0);
  const perPax = total > 0 ? total / pax : 0;
  if (perPax > 0 && perPax <= 550000) {
    return true;
  }

  const isoDate = normalizeIsoDateOrEmpty(input.tripDate);
  const weekday = isoDate ? getIsoWeekday(isoDate) : -1;
  if (weekday === 6 || weekday === 0) {
    return true;
  }

  return false;
}

function isExcludedStandaloneDocCategory(input: {
  packageId?: string;
  title?: string;
  receiptNumber?: string;
}): boolean {
  if (input.packageId === 'sewa-trail-sukapura' || input.packageId === 'bromo-picnic-savana') {
    return true;
  }
  const cat = extractPackageCategoryKey(input.title);
  if (cat === 'trail' || cat === 'picnic') {
    return true;
  }
  const titleLower = (input.title || '').toLowerCase();
  const receiptUpper = (input.receiptNumber || '').toUpperCase();
  if (
    titleLower.includes('sewa trail') ||
    titleLower.includes('sewa motor trail') ||
    titleLower.includes('motor trail')
  ) {
    return true;
  }
  if (
    (receiptUpper.includes('PICNIC') || titleLower.includes('picnic') || titleLower.includes('piknik')) &&
    !titleLower.includes('open trip') &&
    !titleLower.includes('private') &&
    !titleLower.includes('long jeep')
  ) {
    return true;
  }
  return false;
}

function hasPositiveDocumentationKeyword(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes('dokumentasi: ya')) return true;
  if (
    /\+\s*dokumentasi|\bplus\s+dokumentasi\b|\binclude\s+doc\b|\binclude\s+dokumentasi\b|\+\s*doc\b|\bplus\s+doc\b/.test(
      lower
    )
  ) {
    return true;
  }
  if (
    /\bfotografer\b|\bphotographer\b|\bdslr\b|\bmirrorless\b|\bfoto\s*&\s*video\b|\bfoto\s+video\b|\badd-on\s+drone\b|\bdrone\b/.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

export function detectDocumentationRequirementFromKwitansi(params: {
  formData: KwitansiData;
  packageTitle: string;
  packageId?: string;
  tripDate: string;
  tripTime: string;
  totalCustomer: number;
  paxCount: number;
  hasDocumentationOverride?: boolean;
}): boolean {
  const itemsText = (params.formData.items || [])
    .map((it) => it.description || '')
    .join(' · ');

  // 1. Mandatory exclusions: Sewa Trail, Piknik, Open Trip Surabaya via Pasuruan/Tosari
  if (
    isExcludedStandaloneDocCategory({
      packageId: params.packageId,
      title: params.packageTitle,
      receiptNumber: params.formData.receiptNumber,
    })
  ) {
    return false;
  }
  if (
    isOpenTripSurabayaViaPasuruan({
      packageId: params.packageId,
      title: params.packageTitle,
      notes: params.formData.notes,
      tripOrigin: params.formData.pickupLocation,
      tripDate: params.tripDate,
      tripTime: params.tripTime,
      totalCustomer: params.totalCustomer,
      paxCount: params.paxCount,
      itemsText,
    })
  ) {
    return false;
  }

  // 2. Explicit override (e.g., from Website booking payload)
  if (typeof params.hasDocumentationOverride === 'boolean') {
    return params.hasDocumentationOverride;
  }

  // 3. Dedicated photographer / drone add-on rows in kwitansi items
  const hasDocAddonRow = (params.formData.items || []).some(
    (it) => it.source === 'photographer' || it.source === 'drone'
  );
  if (hasDocAddonRow) return true;

  // 4. Packages that inherently include documentation (Private Surabaya VIP & Open Trip Surabaya via Malang)
  if (params.packageId === 'private-jeep-surabaya' || params.packageId === 'open-trip-surabaya') {
    return true;
  }

  const combinedText = `${params.packageTitle} ${itemsText} ${params.formData.notes || ''}`;
  if (/dokumentasi:\s*tidak/i.test(combinedText) && !/\b(drone|fotografer|photographer)\b/i.test(combinedText)) {
    return false;
  }
  if (/tanpa\s+dokumentasi|tanpa\s+doc\b/i.test(combinedText) && !/\b(drone|fotografer|photographer)\b/i.test(combinedText)) {
    return false;
  }

  return hasPositiveDocumentationKeyword(combinedText);
}

/**
 * Determines if a reconciliation record qualifies for Dokumentasi Belum / Selesai tracking.
 * Excluded: Cancelled trips, Sewa Trail, standalone Piknik, and Open Trip Bromo Start Surabaya via Pasuruan / Tosari.
 */
export function requiresDocumentationTracking(
  record: Pick<
    BillReconciliationRecord,
    | 'bookingStatus'
    | 'title'
    | 'receiptNumber'
    | 'notes'
    | 'tripOrigin'
    | 'tripDate'
    | 'tripTime'
    | 'totalCustomer'
    | 'paxCount'
    | 'vendorFileNames'
  > &
    Partial<Pick<BillReconciliationRecord, 'discountAmount' | 'itemsSummary'>>
): boolean {
  if (record.bookingStatus === 'cancelled') return false;

  const itemsText = Array.isArray(record.itemsSummary) ? record.itemsSummary.join(' · ') : '';

  // Always enforce exclusions first
  if (
    isExcludedStandaloneDocCategory({
      title: record.title,
      receiptNumber: record.receiptNumber,
    })
  ) {
    return false;
  }
  if (
    isOpenTripSurabayaViaPasuruan({
      title: record.title,
      notes: record.notes,
      tripOrigin: record.tripOrigin,
      tripDate: record.tripDate,
      tripTime: record.tripTime,
      totalCustomer: record.totalCustomer,
      paxCount: record.paxCount,
      itemsText,
    })
  ) {
    return false;
  }

  const files = Array.isArray(record.vendorFileNames) ? record.vendorFileNames : [];
  for (const entry of files) {
    if (typeof entry !== 'string') continue;
    if (entry === `${DOC_REQUIRED_MARKER_PREFIX}yes`) return true;
    if (entry === `${DOC_REQUIRED_MARKER_PREFIX}no`) return false;
    if (entry.startsWith(DOC_STATUS_MARKER_PREFIX)) return true;
  }

  const titleLower = (record.title || '').toLowerCase();
  const notesLower = (record.notes || '').toLowerCase();
  const combined = `${titleLower} ${notesLower} ${itemsText.toLowerCase()}`;

  // Explicit negative flag from website booking or manual notes (unless drone/fotografer add-on exists)
  if (
    (notesLower.includes('dokumentasi: tidak') ||
      combined.includes('tanpa dokumentasi') ||
      /\btanpa\s+doc\b/.test(combined)) &&
    !/\b(drone|fotografer|photographer)\b/.test(combined)
  ) {
    return false;
  }

  if (hasPositiveDocumentationKeyword(combined)) {
    return true;
  }

  // Private Trip Start Surabaya Raya & Open Trip Start Surabaya via Malang include documentation by default
  if (
    (titleLower.includes('private') && titleLower.includes('surabaya')) ||
    (titleLower.includes('open trip') && titleLower.includes('surabaya') && combined.includes('via malang'))
  ) {
    return true;
  }

  // Historical Open Trip Start Malang / Batu price-tier inference (for legacy records without doc_req or notes tags):
  // Reguler: Malang 275k (tanpa doc) / 325k (+doc), Batu 325k (tanpa doc) / 375k (+doc)
  // High Season: Malang 325k (tanpa doc) / 375k (+doc), Batu 375k (tanpa doc) / 425k (+doc)
  const isOpenTripMalangBatu =
    (titleLower.includes('open trip') || titleLower.includes('sharing')) &&
    (titleLower.includes('malang') || titleLower.includes('batu')) &&
    !titleLower.includes('surabaya');

  if (isOpenTripMalangBatu) {
    const pax = Math.max(1, Number(record.paxCount) || 1);
    const grossTotal =
      Math.max(0, Number(record.totalCustomer) || 0) +
      Math.max(0, Number(record.discountAmount) || 0);
    const wnaMatch = notesLower.match(/wna\s*:\s*(\d+)/);
    const wnaCount = wnaMatch ? Math.max(0, parseInt(wnaMatch[1], 10) || 0) : 0;
    const adjustedGross = Math.max(0, grossTotal - wnaCount * 255000);
    const perPax = adjustedGross > 0 ? Math.round(adjustedGross / pax) : 0;

    const tripIso = normalizeIsoDateOrEmpty(record.tripDate);
    const isHighSeason = tripIso ? checkIsHighSeason(tripIso).isHighSeason : false;
    const startCity = extractStartCityLabel(record.tripOrigin, record.title);

    if (perPax > 0) {
      if (startCity === 'Kota Batu') {
        if ((isHighSeason && perPax >= 420000) || (!isHighSeason && perPax >= 370000)) {
          return true;
        }
      } else {
        // Default Kota Malang
        if ((isHighSeason && perPax >= 370000) || (!isHighSeason && perPax >= 320000)) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Dokumentasi Belum / Dokumentasi Selesai badge & controls ONLY appear once
 * the trip has reached its scheduled trip date (Hari H or later — including past dates).
 */
export function isDocumentationDueVisible(
  record: Pick<
    BillReconciliationRecord,
    | 'bookingStatus'
    | 'title'
    | 'receiptNumber'
    | 'notes'
    | 'tripOrigin'
    | 'tripDate'
    | 'tripTime'
    | 'totalCustomer'
    | 'paxCount'
    | 'vendorFileNames'
  > &
    Partial<Pick<BillReconciliationRecord, 'discountAmount' | 'itemsSummary'>>,
  todayIso: string = getTodayIsoDate()
): boolean {
  if (!requiresDocumentationTracking(record)) return false;
  const tripIso = normalizeIsoDateOrEmpty(record.tripDate);
  if (!tripIso || !todayIso) return false;
  return todayIso >= tripIso;
}

export const DOC_LINK_MARKER_PREFIX = 'doc_link:';
const DOC_LINK_STORAGE_KEY = 'wisatabromo_doc_link_v1';

function readLocalDocLinkMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DOC_LINK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeLocalDocLinkMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOC_LINK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getDocumentationLink(
  record: Pick<BillReconciliationRecord, 'id' | 'vendorFileNames'>,
  localOverrides?: Record<string, string>
): string {
  if (localOverrides && Object.prototype.hasOwnProperty.call(localOverrides, record.id)) {
    return (localOverrides[record.id] || '').trim();
  }
  const files = Array.isArray(record.vendorFileNames) ? record.vendorFileNames : [];
  for (const entry of files) {
    if (typeof entry === 'string' && entry.startsWith(DOC_LINK_MARKER_PREFIX)) {
      return entry.slice(DOC_LINK_MARKER_PREFIX.length).trim();
    }
  }
  const localMap = readLocalDocLinkMap();
  return localMap[record.id] || '';
}

export function getDocumentationDoneAt(
  record: Pick<BillReconciliationRecord, 'id' | 'vendorFileNames'>,
  localOverrides?: Record<string, string | null>
): string {
  if (localOverrides && Object.prototype.hasOwnProperty.call(localOverrides, record.id)) {
    return localOverrides[record.id] || '';
  }
  const files = Array.isArray(record.vendorFileNames) ? record.vendorFileNames : [];
  for (const entry of files) {
    if (typeof entry === 'string' && entry.startsWith(`${DOC_STATUS_MARKER_PREFIX}done:`)) {
      return entry.slice(`${DOC_STATUS_MARKER_PREFIX}done:`.length).trim() || 'done';
    }
    if (entry === `${DOC_STATUS_MARKER_PREFIX}done`) {
      return 'done';
    }
  }
  const localMap = readLocalDocStatusMap();
  return localMap[record.id] || '';
}

export function isDocumentationCompleted(
  record: Pick<BillReconciliationRecord, 'id' | 'vendorFileNames'>,
  localOverrides?: Record<string, string | null>
): boolean {
  return Boolean(getDocumentationDoneAt(record, localOverrides));
}

/**
 * Persists "Dokumentasi Selesai" / "Dokumentasi Belum" status (and optional Google Drive link)
 * into reconciliations/{id}.vendorFileNames (accessible to both Admin & Owner)
 * with immediate localStorage mirror.
 */
export async function markDocumentationCompleted(
  record: BillReconciliationRecord,
  completed: boolean,
  docLink?: string
): Promise<string> {
  const doneStamp = completed ? getTodayIsoDate() : '';
  const cleanLink = typeof docLink === 'string' ? docLink.trim() : undefined;

  const localMap = readLocalDocStatusMap();
  if (completed) {
    localMap[record.id] = doneStamp;
  } else {
    delete localMap[record.id];
  }
  writeLocalDocStatusMap(localMap);

  if (cleanLink !== undefined) {
    const linkMap = readLocalDocLinkMap();
    if (cleanLink) {
      linkMap[record.id] = cleanLink;
    } else {
      delete linkMap[record.id];
    }
    writeLocalDocLinkMap(linkMap);
  }

  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) {
    return doneStamp;
  }

  const baseFiles = (Array.isArray(record.vendorFileNames) ? record.vendorFileNames : []).filter(
    (entry) => {
      if (typeof entry !== 'string') return false;
      if (entry.startsWith(DOC_STATUS_MARKER_PREFIX)) return false;
      if (cleanLink !== undefined && entry.startsWith(DOC_LINK_MARKER_PREFIX)) return false;
      return true;
    }
  );
  const newDocMarkers: string[] = [];
  if (completed) {
    newDocMarkers.push(`${DOC_STATUS_MARKER_PREFIX}done:${doneStamp}`);
  }
  if (cleanLink && `${DOC_LINK_MARKER_PREFIX}${cleanLink}`.length <= 118) {
    newDocMarkers.push(`${DOC_LINK_MARKER_PREFIX}${cleanLink}`);
  }
  const nextFiles = [
    ...baseFiles.slice(0, Math.max(0, 20 - newDocMarkers.length)),
    ...newDocMarkers,
  ];

  try {
    await updateDoc(doc(billDb, 'reconciliations', record.id), {
      vendorFileNames: nextFiles.slice(0, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not sync documentation status marker to Firestore:', error);
  }

  return doneStamp;
}

export function buildDocumentationDeliveryWaUrl(
  record: Pick<BillReconciliationRecord, 'customerName' | 'customerPhone' | 'tripDate' | 'title' | 'notes'>,
  docLink?: string
): string {
  const phone = resolveCustomerPhone(record);
  const digits = normalizeWhatsAppPhone(phone);
  if (!digits) return '';

  const customer = (record.customerName || 'Kak').trim();
  const tripLabel = formatPaidOffDateLabel(record.tripDate) || record.tripDate || '-';
  const cleanLink = (docLink || '').trim();
  const lines = [
    `Halo Kak *${customer}*, terima kasih sudah berwisata bersama *WisataBromo.co*!`,
    '',
    `Hasil dokumentasi trip Bromo tanggal *${tripLabel}* sudah selesai diproses.`,
  ];
  if (cleanLink) {
    lines.push('', `Link Google Drive / Dokumentasi:`, cleanLink);
  } else {
    lines.push('', `Silakan konfirmasi jika link dokumentasi sudah diterima dengan baik ya Kak.`);
  }
  lines.push(
    '',
    `Jika berkenan, boleh bantu bagikan pengalaman trip-nya di ulasan Google / Instagram @wisatabromo.co ya Kak. Terima kasih banyak!`
  );
  return buildApiWhatsAppUrl(digits, lines.join('\n'));
}

export function buildOperationalManifestText(
  records: BillReconciliationRecord[],
  options: {
    todayIso: string;
    isOwnerUnlocked: boolean;
    localDocStatusOverrides?: Record<string, string | null>;
    localVendorSentOverrides?: Record<string, string | null>;
    filterSummary?: string;
  }
): string {
  const active = records.filter((r) => r.bookingStatus !== 'cancelled');
  const totalPax = active.reduce((acc, r) => acc + Math.max(1, Number(r.paxCount) || 1), 0);
  const header = [
    `*REKAP OPERASIONAL WISATABROMO.CO*`,
    `Tanggal Cetak: ${formatPaidOffDateLabel(options.todayIso) || options.todayIso}`,
    options.filterSummary ? `Filter: ${options.filterSummary}` : '',
    `Total: ${active.length} Trip Aktif (${totalPax} Pax)`,
    '----------------------------------',
  ].filter(Boolean);

  const body = active.slice(0, 40).map((rec, idx) => {
    const startCity = extractStartCityLabel(rec.tripOrigin, rec.title);
    const tripLabel = formatPaidOffDateLabel(rec.tripDate) || rec.tripDate || '-';
    const remaining = rec.customerPaidOff
      ? 0
      : Math.max(0, (Number(rec.totalCustomer) || 0) - (Number(rec.dpPaidAmount) || 0));
    const payStatus = rec.customerPaidOff
      ? 'LUNAS'
      : `DP (Sisa ${formatRupiah(remaining)})`;
    const vendorWaStatus = isVendorBriefingSent(rec, options.localVendorSentOverrides)
      ? 'WA Vendor: SUDAH'
      : 'WA Vendor: BELUM';
    const extras = extractVendorBriefingExtras(rec);
    const docVisible = isDocumentationDueVisible(rec, options.todayIso);
    const docLabel = docVisible
      ? isDocumentationCompleted(rec, options.localDocStatusOverrides)
        ? `Doc (${extras.dokumentasiLabel}): SELESAI`
        : `Doc (${extras.dokumentasiLabel}): BELUM`
      : extras.hasDocumentation
      ? `Doc: ${extras.dokumentasiLabel}`
      : '';
    const vendorLabel = rec.vendorName ? `Vendor: ${rec.vendorName}` : 'Vendor: Belum diisi';
    const waCust = resolveCustomerPhone(rec);

    const parts = [
      `${idx + 1}. *${rec.customerName || 'Customer'}* (${rec.paxCount || 1} Pax${
        extras.jeepCount > 1
          ? `, ${extras.jeepCount} ${extras.isLongJeep ? 'Long Jeep' : 'Jeep'}`
          : ''
      }) — Start ${startCity}`,
      `   Trip: ${tripLabel}${rec.tripTime ? ` (${rec.tripTime})` : ''} | ${payStatus}`,
      `   ${vendorLabel} | ${vendorWaStatus}${docLabel ? ` | ${docLabel}` : ''}`,
      waCust ? `   WA Cust: ${waCust}` : '',
    ].filter(Boolean);
    return parts.join('\n');
  });

  if (active.length > 40) {
    body.push(`...dan ${active.length - 40} trip lainnya.`);
  }

  return [...header, ...body].join('\n');
}

/**
 * Builds a clean, privacy-safe WhatsApp reminder checklist that Admin can copy
 * and send to Owner for active trips still marked "Belum WA Vendor".
 * Strictly excludes vendor phone numbers and vendor pricing.
 */
export function buildVendorUnsentReminderForOwnerText(
  records: BillReconciliationRecord[],
  options: {
    todayIso: string;
    localVendorSentOverrides?: Record<string, string | null>;
  }
): string {
  const unsentActive = records
    .filter(
      (r) =>
        r.bookingStatus !== 'cancelled' &&
        !isVendorBriefingSent(r, options.localVendorSentOverrides)
    )
    .sort((a, b) => {
      const aDate = normalizeIsoDateOrEmpty(a.tripDate);
      const bDate = normalizeIsoDateOrEmpty(b.tripDate);
      const aUpcoming = Boolean(aDate && aDate >= options.todayIso);
      const bUpcoming = Boolean(bDate && bDate >= options.todayIso);
      if (aUpcoming && !bUpcoming) return -1;
      if (!aUpcoming && bUpcoming) return 1;
      if (aDate && bDate) {
        return aUpcoming ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
      }
      return getBookingTimestampMs(b) - getBookingTimestampMs(a);
    });

  const upcomingOnly = unsentActive.filter((r) => {
    const d = normalizeIsoDateOrEmpty(r.tripDate);
    return !d || d >= options.todayIso;
  });
  const targetList = upcomingOnly.length > 0 ? upcomingOnly : unsentActive;

  const header = [
    `*PENGINGAT KIRIM ORDER KE VENDOR (ADMIN → OWNER)*`,
    `Tanggal: ${formatPaidOffDateLabel(options.todayIso) || options.todayIso}`,
    `Daftar trip yang statusnya masih *BELUM WA VENDOR* (${targetList.length} Trip):`,
    '----------------------------------',
  ];

  const lines = targetList.slice(0, 30).map((rec, idx) => {
    const tripIso = normalizeIsoDateOrEmpty(rec.tripDate);
    const tripLabel = formatPaidOffDateLabel(rec.tripDate) || rec.tripDate || '-';
    const startCity = extractStartCityLabel(rec.tripOrigin, rec.title);
    const urgency =
      tripIso === options.todayIso
        ? ' [HARI INI]'
        : tripIso && tripIso > options.todayIso
        ? ''
        : ' [TERLEWAT]';
    return [
      `${idx + 1}. *${rec.customerName || 'Customer'}* (${rec.paxCount || 1} Pax) — Start ${startCity}${urgency}`,
      `   Trip: ${tripLabel}${rec.tripTime ? ` (${rec.tripTime})` : ''} | ${rec.receiptNumber || rec.publicInvoiceCode || '-'}`,
      `   Paket: ${rec.title || '-'}`,
    ].join('\n');
  });

  if (targetList.length > 30) {
    lines.push(`...dan ${targetList.length - 30} trip lainnya.`);
  }

  lines.push(
    '----------------------------------',
    'Mohon bantu kirim briefing WA ke vendor terkait ya, nanti status di Admin Kwitansi akan otomatis berubah menjadi *Sudah WA Vendor*.'
  );

  return [...header, ...lines].join('\n');
}

/**
 * Best-effort one-time fetch of public_invoices itemsSummary in analog-mason-183d0
 * so historical manual Kwitansi records (whose "+ Dokumentasi" / "Add-on Fotografer" text
 * was saved in public_invoices.itemsSummary) are accurately detected for Hari-H documentation tracking.
 */
export async function fetchBillPublicInvoicesItemsMap(
  ownerUid: string
): Promise<Record<string, string[]>> {
  const cleanUid = (ownerUid || billAuth.currentUser?.uid || '').trim();
  if (!cleanUid) return {};
  try {
    const q = query(
      collection(billDb, 'public_invoices'),
      where('ownerId', '==', cleanUid),
      limit(500)
    );
    const snap = await getDocs(q);
    const out: Record<string, string[]> = {};
    snap.docs.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const items = Array.isArray(d.itemsSummary)
        ? d.itemsSummary.slice(0, 25).map((item) => String(item))
        : [];
      if (items.length === 0) return;
      const recId = String(d.reconciliationId || '').trim();
      const invCode = String(d.invoiceCode || docSnap.id || '').trim();
      const receiptNo = String(d.receiptNumber || '').trim();
      const normReceipt = receiptNo ? normalizeBookingSyncKey(receiptNo) : '';
      if (recId) out[recId] = items;
      if (invCode) out[invCode] = items;
      if (normReceipt) out[`receipt:${normReceipt}`] = items;
    });
    return out;
  } catch {
    return {};
  }
}

export function isMissingVendorInfo(record: BillReconciliationRecord): boolean {
  if (record.bookingStatus === 'cancelled') return false;
  const noVendorName = !(record.vendorName || '').trim();
  const noVendorCost = (Number(record.totalVendor) || 0) <= 0;
  return noVendorName || noVendorCost;
}

export function getKnownVendorNames(records: BillReconciliationRecord[]): string[] {
  const map = new Map<string, string>();
  for (const v of OFFICIAL_VENDORS) {
    map.set(v.name.toLowerCase(), v.name);
  }
  for (const r of records) {
    const clean = (r.vendorName || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!map.has(key)) {
      map.set(key, clean);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'id-ID'));
}

/**
 * Direct inline update for vendor name & vendor lump sum cost on /reconciliations/{id}.
 * Strictly sends only Firestore-rules-allowed fields and blocks finalized/cancelled docs.
 */
export async function updateBookingVendorInfo(
  record: BillReconciliationRecord,
  params: {
    vendorName: string;
    vendorLumpSum: number;
  }
): Promise<void> {
  assertBillAdmin();
  if (record.status === 'finalized') {
    throw new Error('Transaksi ini sudah difinalisasi sehingga harga vendor tidak dapat diubah.');
  }
  if (record.bookingStatus === 'cancelled') {
    throw new Error('Transaksi yang dibatalkan tidak dapat diubah harga vendornya.');
  }

  const safeVendorName = clampStr(params.vendorName, 140);
  const safeLumpSum = Math.max(0, Math.round(Number(params.vendorLumpSum) || 0));
  const extraCost = Math.max(0, Math.round(Number(record.extraCost) || 0));
  const totalVendor = safeLumpSum + extraCost;
  const totalCustomer = Math.max(0, Math.round(Number(record.totalCustomer) || 0));
  const netMargin = totalCustomer - totalVendor;

  const path = `reconciliations/${record.id}`;
  try {
    await updateDoc(doc(billDb, 'reconciliations', record.id), {
      vendorName: safeVendorName,
      vendorMode: 'lump_sum',
      vendorLumpSum: safeLumpSum,
      totalVendor,
      netMargin,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleBillFirestoreError(error, BillOperationType.UPDATE, path);
  }
}

/**
 * Atomic batch update for multiple vendor names & prices at once from Setor Vendor Quick Edit.
 */
export async function updateBookingVendorInfoBatch(
  entries: Array<{
    record: BillReconciliationRecord;
    vendorName: string;
    vendorLumpSum: number;
  }>
): Promise<number> {
  assertBillAdmin();
  const valid = entries.filter(
    ({ record }) => record.status !== 'finalized' && record.bookingStatus !== 'cancelled'
  );
  if (valid.length === 0) return 0;

  const batch = writeBatch(billDb);
  for (const { record, vendorName, vendorLumpSum } of valid) {
    const safeVendorName = clampStr(vendorName, 140);
    const safeLumpSum = Math.max(0, Math.round(Number(vendorLumpSum) || 0));
    const extraCost = Math.max(0, Math.round(Number(record.extraCost) || 0));
    const totalVendor = safeLumpSum + extraCost;
    const totalCustomer = Math.max(0, Math.round(Number(record.totalCustomer) || 0));
    const netMargin = totalCustomer - totalVendor;

    batch.update(doc(billDb, 'reconciliations', record.id), {
      vendorName: safeVendorName,
      vendorMode: 'lump_sum',
      vendorLumpSum: safeLumpSum,
      totalVendor,
      netMargin,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return valid.length;
  } catch (error) {
    handleBillFirestoreError(
      error,
      BillOperationType.UPDATE,
      `reconciliations/vendorBatch(${valid.length})`
    );
  }
}

const CUSTOMER_WA_REMINDER_STORAGE_KEY = 'wisatabromo_customer_wa_reminded_v1';

function buildCustomerReminderKey(
  record: Pick<BillReconciliationRecord, 'id' | 'tripDate'>
): string {
  return `${record.id}::${normalizeIsoDateOrEmpty(record.tripDate) || 'nodate'}`;
}

export function readLocalCustomerWaRemindedMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CUSTOMER_WA_REMINDER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) out[k] = v.trim();
    }
    return out;
  } catch {
    return {};
  }
}

export function isCustomerReminderSent(
  record: Pick<BillReconciliationRecord, 'id' | 'tripDate'>,
  localOverrides?: Record<string, string | null>
): boolean {
  const key = buildCustomerReminderKey(record);
  if (localOverrides && Object.prototype.hasOwnProperty.call(localOverrides, key)) {
    return Boolean(localOverrides[key]);
  }
  const map = readLocalCustomerWaRemindedMap();
  return Boolean(map[key]);
}

export function markCustomerReminderSent(
  record: Pick<BillReconciliationRecord, 'id' | 'tripDate'>,
  sent: boolean
): { key: string; stamp: string | null } {
  const key = buildCustomerReminderKey(record);
  const stamp = sent ? getTodayIsoDate() : null;
  const map = readLocalCustomerWaRemindedMap();
  if (sent && stamp) {
    map[key] = stamp;
  } else {
    delete map[key];
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CUSTOMER_WA_REMINDER_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors
    }
  }
  return { key, stamp };
}

export async function updateBookingCustomerPhone(
  recordId: string,
  customerPhone: string
): Promise<void> {
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) return;
  const safePhone = clampStr(customerPhone, 40);
  if (!safePhone) return;
  try {
    await updateDoc(doc(billDb, 'reconciliations', recordId), {
      customerPhone: safePhone,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not persist customerPhone to Firestore:', error);
  }
}

// ============================================================================
// EXPENSES COLLECTION (EXACT FIELD SCHEMA)
// { ownerId, title, merchant, category, paymentMethod, expenseDate, amount,
//   referenceNumber, sourceFileName, notes, createdAt, updatedAt }
// ============================================================================

export async function createBillExpense(input: BillExpenseInput): Promise<string> {
  const user = assertBillAdmin();
  const path = 'expenses';
  const payload = {
    ownerId: user.uid,
    title: clampStr(input.title, 200),
    merchant: clampStr(input.merchant, 150),
    category: input.category,
    paymentMethod: input.paymentMethod,
    expenseDate: clampStr(input.expenseDate, 20) || getTodayIsoDate(),
    amount: Math.max(0, Math.round(Number(input.amount) || 0)),
    referenceNumber: clampStr(input.referenceNumber, 100),
    sourceFileName: clampStr(input.sourceFileName, 200),
    notes: clampStr(input.notes, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (!payload.title) {
    throw new Error('Judul pengeluaran wajib diisi.');
  }

  try {
    const ref = await addDoc(collection(billDb, path), payload);
    return ref.id;
  } catch (error) {
    handleBillFirestoreError(error, BillOperationType.CREATE, path);
  }
}

export async function updateBillExpense(
  expenseId: string,
  input: BillExpenseInput
): Promise<void> {
  assertBillAdmin();
  const path = `expenses/${expenseId}`;
  const payload = {
    title: clampStr(input.title, 200),
    merchant: clampStr(input.merchant, 150),
    category: input.category,
    paymentMethod: input.paymentMethod,
    expenseDate: clampStr(input.expenseDate, 20) || getTodayIsoDate(),
    amount: Math.max(0, Math.round(Number(input.amount) || 0)),
    referenceNumber: clampStr(input.referenceNumber, 100),
    sourceFileName: clampStr(input.sourceFileName, 200),
    notes: clampStr(input.notes, 500),
    updatedAt: serverTimestamp(),
  };

  if (!payload.title) {
    throw new Error('Judul pengeluaran wajib diisi.');
  }

  try {
    await updateDoc(doc(billDb, 'expenses', expenseId), payload);
  } catch (error) {
    handleBillFirestoreError(error, BillOperationType.UPDATE, path);
  }
}

export async function deleteBillExpense(expenseId: string): Promise<void> {
  assertBillAdmin();
  const path = `expenses/${expenseId}`;
  try {
    await deleteDoc(doc(billDb, 'expenses', expenseId));
  } catch (error) {
    handleBillFirestoreError(error, BillOperationType.DELETE, path);
  }
}

export function subscribeBillReconciliations(
  ownerUid: string,
  onData: (records: BillReconciliationRecord[]) => void,
  onError?: (errMsg: string) => void
): () => void {
  const path = 'reconciliations';
  const cleanUid = (ownerUid || billAuth.currentUser?.uid || '').trim();
  if (!cleanUid) {
    if (onError) onError('UID akun admin belum tersedia. Silakan login ulang.');
    return () => {};
  }
  const q = query(collection(billDb, path), where('ownerId', '==', cleanUid), limit(250));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: BillReconciliationRecord[] = snapshot.docs.map((snap) => {
        const d = snap.data() as Record<string, unknown>;
        return {
          id: snap.id,
          ownerId: String(d.ownerId || ''),
          title: String(d.title || ''),
          customerName: String(d.customerName || ''),
          customerPhone: String(
            d.customerPhone ||
              d.whatsappNumber ||
              d.customerWhatsapp ||
              d.customer_phone ||
              d.whatsapp ||
              d.phoneNumber ||
              d.phone ||
              d.noWa ||
              d.noHp ||
              ''
          ),
          receiptNumber: String(d.receiptNumber || ''),
          vendorName: String(d.vendorName || ''),
          tripDate: String(d.tripDate || ''),
          tripEndDate: String(d.tripEndDate || ''),
          tripTime: String(d.tripTime || ''),
          tripOrigin: String(d.tripOrigin || ''),
          tripDestination: String(d.tripDestination || ''),
          paxCount: Number(d.paxCount) || 1,
          vendorMode: d.vendorMode === 'itemized' ? 'itemized' : 'lump_sum',
          vendorLumpSum: Number(d.vendorLumpSum) || 0,
          paymentScheme: d.paymentScheme === 'full_to_us' ? 'full_to_us' : 'dp_onsite',
          dpPaidAmount: Number(d.dpPaidAmount) || 0,
          taxRate: Number(d.taxRate) || 0,
          discountAmount: Number(d.discountAmount) || 0,
          extraCost: Number(d.extraCost) || 0,
          totalCustomer: Number(d.totalCustomer) || 0,
          totalVendor: Number(d.totalVendor) || 0,
          netMargin: Number(d.netMargin) || 0,
          itemCount: Number(d.itemCount) || 1,
          matchedCount: Number(d.matchedCount) || 1,
          status: String(d.status || 'reconciled'),
          sourceApp: String(d.sourceApp || ''),
          bookingStatus: String(d.bookingStatus || 'active'),
          customerPaidOff: Boolean(d.customerPaidOff),
          paidOffMethod: String(d.paidOffMethod || 'none'),
          paidOffAt: String(d.paidOffAt || ''),
          vendorSettled: Boolean(d.vendorSettled),
          vendorSettledAt: String(d.vendorSettledAt || ''),
          cancelPolicy: String(d.cancelPolicy || 'none'),
          refundAmount: Number(d.refundAmount) || 0,
          rescheduleFromDate: String(d.rescheduleFromDate || ''),
          publicInvoiceCode: String(d.publicInvoiceCode || ''),
          customerFileNames: Array.isArray(d.customerFileNames)
            ? d.customerFileNames.map(String)
            : [],
          vendorFileNames: Array.isArray(d.vendorFileNames) ? d.vendorFileNames.map(String) : [],
          notes: String(d.notes || ''),
          createdAtMs: toTimestampMs(d.createdAt),
          updatedAtMs: toTimestampMs(d.updatedAt),
        };
      });

      const visibleList = list.filter(
        (rec) => !rec.receiptNumber || !isBookingDeletedTombstone(rec.receiptNumber)
      );

      visibleList.sort((a, b) => {
        const aTime = resolveEffectiveBookingTimestampMs(a);
        const bTime = resolveEffectiveBookingTimestampMs(b);
        if (bTime !== aTime) return bTime - aTime;
        return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
      });
      onData(visibleList);
    },
    (error) => {
      const code = extractFirestoreCode(error);
      const info = buildBillFirestoreErrorInfo(error, BillOperationType.LIST, path);
      console.error('Bill Firestore Error:', JSON.stringify({ code, ...info }));
      if (onError) {
        onError(`${code}: ${info.error} (UID: ${cleanUid})`);
      }
    }
  );
}

export function subscribeBillExpenses(
  ownerUid: string,
  onData: (expenses: BillExpenseRecord[]) => void,
  onError?: (errMsg: string) => void
): () => void {
  const path = 'expenses';
  const cleanUid = (ownerUid || billAuth.currentUser?.uid || '').trim();
  if (!cleanUid) {
    if (onError) onError('UID akun admin belum tersedia. Silakan login ulang.');
    return () => {};
  }
  const q = query(collection(billDb, path), where('ownerId', '==', cleanUid), limit(250));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: BillExpenseRecord[] = snapshot.docs.map((snap) => {
        const d = snap.data() as Record<string, unknown>;
        const cat = String(d.category || 'operasional');
        const safeCategory: ExpenseCategory =
          cat === 'iklan' || cat === 'hosting_domain' || cat === 'operasional'
            ? cat
            : 'operasional';
        const pm = String(d.paymentMethod || 'transfer_bank');
        const safePaymentMethod: ExpensePaymentMethod =
          pm === 'transfer_bank' ||
          pm === 'dana_ewallet' ||
          pm === 'kartu_kredit' ||
          pm === 'tunai_lainnya'
            ? pm
            : 'transfer_bank';

        return {
          id: snap.id,
          ownerId: String(d.ownerId || ''),
          title: String(d.title || ''),
          merchant: String(d.merchant || ''),
          category: safeCategory,
          paymentMethod: safePaymentMethod,
          expenseDate: String(d.expenseDate || ''),
          amount: Math.max(0, Number(d.amount) || 0),
          referenceNumber: String(d.referenceNumber || ''),
          sourceFileName: String(d.sourceFileName || ''),
          notes: String(d.notes || ''),
          createdAtMs: toTimestampMs(d.createdAt),
          updatedAtMs: toTimestampMs(d.updatedAt),
        };
      });

      list.sort((a, b) => {
        const dateCmp = (b.expenseDate || '').localeCompare(a.expenseDate || '');
        if (dateCmp !== 0) return dateCmp;
        return (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs);
      });
      onData(list);
    },
    (error) => {
      const code = extractFirestoreCode(error);
      const info = buildBillFirestoreErrorInfo(error, BillOperationType.LIST, path);
      console.error('Bill Firestore Error:', JSON.stringify({ code, ...info }));
      if (onError) {
        onError(`${code}: ${info.error} (UID: ${cleanUid})`);
      }
    }
  );
}

export function subscribePublicInvoice(
  invoiceCode: string,
  onData: (record: BillPublicInvoiceRecord | null) => void,
  onError?: (errMsg: string) => void
): () => void {
  const cleanCode = invoiceCode.trim();
  const path = `public_invoices/${cleanCode}`;

  if (!cleanCode || !/^[a-zA-Z0-9_-]{2,128}$/.test(cleanCode)) {
    onData(null);
    return () => {};
  }

  const ref = doc(billDb, 'public_invoices', cleanCode);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      const totalAmount = Number(d.totalAmount) || 0;
      const dpPaidAmount = Number(d.dpPaidAmount) || 0;
      const isPaidOff = Boolean(d.isPaidOff);
      const remainingBalance = isPaidOff
        ? 0
        : typeof d.remainingBalance === 'number'
        ? Math.max(0, d.remainingBalance)
        : Math.max(0, totalAmount - dpPaidAmount);

      onData({
        ownerId: String(d.ownerId || ''),
        reconciliationId: String(d.reconciliationId || ''),
        invoiceCode: String(d.invoiceCode || snap.id),
        receiptNumber: String(d.receiptNumber || ''),
        customerName: String(d.customerName || ''),
        tripTitle: String(d.tripTitle || ''),
        tripDate: String(d.tripDate || ''),
        tripEndDate: String(d.tripEndDate || ''),
        tripTime: String(d.tripTime || ''),
        tripOrigin: String(d.tripOrigin || ''),
        tripDestination: String(d.tripDestination || 'Gunung Bromo'),
        paxCount: Number(d.paxCount) || 1,
        totalAmount,
        discountAmount: Number(d.discountAmount) || 0,
        dpPaidAmount,
        remainingBalance,
        isPaidOff,
        paidOffMethod: String(d.paidOffMethod || 'none'),
        paidOffAt: String(d.paidOffAt || ''),
        bookingStatus: String(d.bookingStatus || 'active'),
        cancelPolicy: String(d.cancelPolicy || 'none'),
        refundAmount: Number(d.refundAmount) || 0,
        rescheduleFromDate: String(d.rescheduleFromDate || ''),
        itemsSummary: Array.isArray(d.itemsSummary)
          ? d.itemsSummary.slice(0, 25).map((item) => String(item))
          : [],
        createdAtMs: toTimestampMs(d.createdAt),
        updatedAtMs: toTimestampMs(d.updatedAt),
      });
    },
    (error) => {
      const info = buildBillFirestoreErrorInfo(error, BillOperationType.GET, path);
      console.error('Bill Firestore Error:', JSON.stringify(info));
      if (onError) onError(info.error);
    }
  );
}
