import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  billAuth,
  billDb,
  BillOperationType,
  buildBillFirestoreErrorInfo,
  handleBillFirestoreError,
  isAuthorizedBillAdmin,
} from './billFirebase';
import { KwitansiData, computeKwitansiTotals, formatRupiah } from '../utils/kwitansiExport';

export type BillPaymentScheme = 'dp_onsite' | 'full_to_us';
export type BillBookingStatus = 'active' | 'rescheduled' | 'cancelled';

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
  vendorMode: 'lump_sum';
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

export interface SaveKwitansiToBillInput {
  formData: KwitansiData;
  packageTitle: string;
  paxCount: number;
  existingReconciliationId?: string | null;
  existingPublicInvoiceCode?: string | null;
}

export interface SaveKwitansiToBillResult {
  reconciliationId: string;
  publicInvoiceCode: string;
  publicUrl: string;
}

function clampStr(raw: string | undefined | null, maxLen: number): string {
  const s = (raw ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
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

export function buildPublicInvoiceUrl(publicInvoiceCode: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://wisatabromo.co';
  return `${origin}/?invoice=${encodeURIComponent(publicInvoiceCode)}`;
}

export function normalizeWhatsAppPhone(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function formatPaidOffDateLabel(rawDate: string | undefined | null): string {
  if (!rawDate) return '';
  const trimmed = rawDate.trim();
  if (!trimmed) return '';
  // Accept YYYY-MM-DD or ISO datetime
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
  const publicUrl = buildPublicInvoiceUrl(params.publicInvoiceCode);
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

export async function saveKwitansiToBill(
  input: SaveKwitansiToBillInput
): Promise<SaveKwitansiToBillResult> {
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) {
    throw new Error('Silakan login Google Admin (wisatabromo.co@gmail.com) terlebih dahulu untuk sinkronisasi ke pembukuan.');
  }

  const { formData, packageTitle, paxCount } = input;
  const totals = computeKwitansiTotals(formData);

  const safeCustomerName = clampStr(formData.customerName, 140) || 'Customer WisataBromo.co';
  const safeCustomerPhone = clampStr(formData.customerPhone, 40);
  const safeReceiptNumber = clampStr(formData.receiptNumber, 64) || `KWT-${Date.now()}`;
  const safePackageTitle = clampStr(packageTitle, 140) || 'Paket Wisata Bromo';
  const combinedTitle = clampStr(`${safePackageTitle} - ${safeCustomerName}`, 200);
  const safeTripDate = clampStr(formData.tripDate, 20) || formData.receiptDate || '';
  const safeTripEndDate = safeTripDate;
  const safeTripTime = formData.tripDateType === 'panorama' ? '08:00 (Panorama)' : '00:00 (Sunrise)';
  const safeTripOrigin = clampStr(formData.pickupLocation, 140) || 'Kota Malang';
  const safeTripDestination = 'Gunung Bromo';
  const safePaxCount = Math.max(1, Math.min(500, Math.round(Number(paxCount) || 1)));

  const totalCustomer = Math.max(0, Math.round(totals.grandTotal));
  const discountAmount = Math.max(0, Math.round(totals.safeDiscount));
  const dpPaidAmount = Math.max(0, Math.round(totals.paidAmount));
  const remainingBalance = Math.max(0, totalCustomer - dpPaidAmount);

  const paymentScheme: BillPaymentScheme =
    formData.status === 'LUNAS' || (totalCustomer > 0 && remainingBalance === 0)
      ? 'full_to_us'
      : 'dp_onsite';
  const isPaidOff = paymentScheme === 'full_to_us';
  const paidOffMethod = isPaidOff ? 'transfer_to_us' : 'none';
  const paidOffAt = '';

  const itemsSummary: string[] = formData.items
    .slice(0, 25)
    .map((item, idx) => {
      const desc = clampStr(item.description, 100) || `Item #${idx + 1}`;
      const qty = Math.max(0, Math.round(Number(item.qty) || 0));
      const subtotal = Math.max(0, Math.round(qty * (Number(item.unitPrice) || 0)));
      return clampStr(`${idx + 1}. ${desc} (${qty}x) — ${formatRupiah(subtotal)}`, 160);
    });

  const reconciliationRef = input.existingReconciliationId
    ? doc(billDb, 'reconciliations', input.existingReconciliationId)
    : doc(collection(billDb, 'reconciliations'));

  const reconciliationId = reconciliationRef.id;
  const publicInvoiceCode =
    input.existingPublicInvoiceCode && /^[a-zA-Z0-9_-]{4,96}$/.test(input.existingPublicInvoiceCode)
      ? input.existingPublicInvoiceCode
      : generatePublicInvoiceCode(safeReceiptNumber);

  const publicInvoiceRef = doc(billDb, 'public_invoices', publicInvoiceCode);

  const reconciliationPayload = {
    ownerId: user.uid,
    title: combinedTitle,
    customerName: safeCustomerName,
    customerPhone: safeCustomerPhone,
    receiptNumber: safeReceiptNumber,
    vendorName: '',
    tripDate: safeTripDate,
    tripEndDate: safeTripEndDate,
    tripTime: safeTripTime,
    tripOrigin: safeTripOrigin,
    tripDestination: safeTripDestination,
    paxCount: safePaxCount,
    vendorMode: 'lump_sum' as const,
    vendorLumpSum: 0,
    paymentScheme,
    dpPaidAmount,
    taxRate: 0,
    discountAmount,
    extraCost: 0,
    totalCustomer,
    totalVendor: 0,
    netMargin: totalCustomer,
    itemCount: 1,
    matchedCount: 1,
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
    rescheduleFromDate: '',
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
    rescheduleFromDate: '',
    itemsSummary,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(billDb);
  batch.set(reconciliationRef, reconciliationPayload);
  batch.set(publicInvoiceRef, publicInvoicePayload);

  try {
    await batch.commit();
  } catch (error) {
    handleBillFirestoreError(
      error,
      BillOperationType.WRITE,
      `reconciliations/${reconciliationId} + public_invoices/${publicInvoiceCode}`
    );
  }

  return {
    reconciliationId,
    publicInvoiceCode,
    publicUrl: buildPublicInvoiceUrl(publicInvoiceCode),
  };
}

export function subscribeBillReconciliations(
  ownerUid: string,
  onData: (records: BillReconciliationRecord[]) => void,
  onError?: (errMsg: string) => void
): () => void {
  const path = 'reconciliations';
  const q = query(
    collection(billDb, path),
    where('ownerId', '==', ownerUid),
    limit(60)
  );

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
          customerPhone: String(d.customerPhone || ''),
          receiptNumber: String(d.receiptNumber || ''),
          vendorName: String(d.vendorName || ''),
          tripDate: String(d.tripDate || ''),
          tripEndDate: String(d.tripEndDate || ''),
          tripTime: String(d.tripTime || ''),
          tripOrigin: String(d.tripOrigin || ''),
          tripDestination: String(d.tripDestination || ''),
          paxCount: Number(d.paxCount) || 1,
          vendorMode: 'lump_sum',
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
          customerFileNames: Array.isArray(d.customerFileNames) ? d.customerFileNames.map(String) : [],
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
      const info = buildBillFirestoreErrorInfo(error, BillOperationType.LIST, path);
      console.error('Bill Firestore Error:', JSON.stringify(info));
      if (onError) onError(info.error);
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
