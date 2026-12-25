import {
  addDoc,
  collection,
  deleteDoc,
  doc,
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
import { KwitansiData, computeKwitansiTotals, formatRupiah } from '../utils/kwitansiExport';
import { calculateBromoTripSchedule } from '../utils/highSeasonCalendar';
import { OFFICIAL_VENDORS, buildVendorDirectWaUrl } from '../data/vendorDirectory';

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
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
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

  const encodedText = encodeURIComponent(lines.join('\n'));
  return phone ? `https://wa.me/${phone}?text=${encodedText}` : `https://wa.me/?text=${encodedText}`;
}

export function buildCustomerReminderWaUrl(record: BillReconciliationRecord): string {
  const phone = normalizeWhatsAppPhone(record.customerPhone);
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

  const encodedText = encodeURIComponent(lines.join('\n'));
  return phone ? `https://wa.me/${phone}?text=${encodedText}` : `https://wa.me/?text=${encodedText}`;
}

export function buildVendorBriefingWaUrl(record: BillReconciliationRecord): string {
  const { pelunasanLapangan, isFullTransferToUs } = computeVendorSettlementNumbers(record);
  const tagihLapangan = record.customerPaidOff && isFullTransferToUs ? 0 : pelunasanLapangan;

  const lines: string[] = [
    `*BRIEFING TRIP WISATABROMO.CO* 🚙`,
    '',
    `• Vendor / Driver: ${record.vendorName || '-'}`,
    `• No. Kwitansi: ${record.receiptNumber || '-'}`,
    `• Nama Tamu: *${record.customerName || '-'}*`,
    `• WA Tamu: ${record.customerPhone || '-'}`,
    `• Jumlah Peserta: *${record.paxCount || 1} Pax*`,
    `• Tanggal Trip: *${formatPaidOffDateLabel(record.tripDate) || record.tripDate}*`,
    `• Jam Jemput: *${record.tripTime || '00:00 (Sunrise)'}*`,
    `• Rute: ${record.tripOrigin || '-'} → ${record.tripDestination || 'Gunung Bromo'}`,
    `• Paket: ${record.title || '-'}`,
    `• Tagihan Pelunasan Tunai di Lapangan: *${
      tagihLapangan > 0
        ? formatRupiah(tagihLapangan)
        : 'Rp 0 (Sudah LUNAS Transfer ke WisataBromo.co)'
    }*`,
  ];

  if (record.notes) {
    lines.push(`• Catatan: ${record.notes}`);
  }

  lines.push('');
  lines.push(`Mohon konfirmasi kesiapan armada & driver. Terima kasih! 🙏`);

  return buildVendorDirectWaUrl(record.vendorName, lines.join('\n'));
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

export function normalizeIsoDateOrEmpty(raw?: string): string {
  const clean = (raw || '').trim().slice(0, 40);
  if (!clean) return '';
  const isoPrefix = clean.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) return isoPrefix[1];
  const dmy = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${mm}-${dd}`;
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
    vendorFileNames: [] as string[],
    notes: clampStr(formData.notes, 500),
    createdAt: serverTimestamp(),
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
    createdAt: serverTimestamp(),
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
    // empty paidOffAt (matching initial schema) and strict HH:MM tripTime
    const fallbackPaidOffAt = '';
    const fallbackTripTime = normalizeTripTimeHHMM(safeTripTime, fallbackHHMM);
    const retryBatch = writeBatch(billDb);
    retryBatch.set(reconciliationRef, {
      ...reconciliationPayload,
      paidOffAt: fallbackPaidOffAt,
      tripTime: fallbackTripTime,
    });
    retryBatch.set(publicInvoiceRef, {
      ...publicInvoicePayload,
      paidOffAt: fallbackPaidOffAt,
      tripTime: fallbackTripTime,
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
    vendorFileNames: [],
    notes: clampStr(formData.notes, 500),
    createdAtMs: nowMs,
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
            d.customerPhone || d.customerWhatsapp || d.whatsapp || d.phone || ''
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

      list.sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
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
