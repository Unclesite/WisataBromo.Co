import {
  clearGoogleWorkspaceAccessToken,
  getGoogleWorkspaceAccessToken,
} from './billFirebase';
import {
  BillExpenseRecord,
  BillReconciliationRecord,
  buildCanonicalPublicInvoiceUrl,
  computeTripNetIncome,
  computeVendorSettlementNumbers,
  formatPaidOffDateLabel,
  getTodayIsoDate,
} from './billSyncService';
import { formatRupiah } from '../utils/kwitansiExport';

export const SPREADSHEET_ID_STORAGE_KEY = 'wisatabromo_bill_spreadsheet_id';

export const REQUIRED_SHEET_TABS = [
  'Laba_Rugi',
  'Rekap_Bulanan',
  'Pemasukan_Trip',
  'Pengeluaran_Usaha',
] as const;

export class WorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'WorkspaceAuthError';
    this.status = status;
  }
}

export function isWorkspaceAuthError(err: unknown): err is WorkspaceAuthError {
  return err instanceof WorkspaceAuthError;
}

export function extractSpreadsheetId(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  const idOnlyMatch = trimmed.match(/^[a-zA-Z0-9-_]{15,120}$/);
  if (idOnlyMatch) {
    return trimmed;
  }
  return '';
}

export function buildSpreadsheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
}

export function loadSavedSpreadsheetId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(SPREADSHEET_ID_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveSpreadsheetId(rawInput: string): string {
  const id = extractSpreadsheetId(rawInput);
  if (typeof window !== 'undefined') {
    try {
      if (id) {
        window.localStorage.setItem(SPREADSHEET_ID_STORAGE_KEY, id);
      } else {
        window.localStorage.removeItem(SPREADSHEET_ID_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }
  return id;
}

function getJakartaTimestampLabel(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date()) + ' WIB';
  } catch {
    return new Date().toISOString();
  }
}

function extractYearMonth(isoDate: string | undefined, fallbackMs: number): string {
  if (isoDate && /^\d{4}-\d{2}/.test(isoDate.trim())) {
    return isoDate.trim().slice(0, 7);
  }
  if (fallbackMs > 0) {
    const d = new Date(fallbackMs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }
  return getTodayIsoDate().slice(0, 7);
}

const MONTH_NAMES_ID = [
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

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (m >= 1 && m <= 12) return `${MONTH_NAMES_ID[m - 1]} ${y}`;
  return ym;
}

const EXPENSE_CAT_LABEL: Record<string, string> = {
  iklan: 'Iklan',
  hosting_domain: 'Hosting & Domain',
  operasional: 'Operasional',
};

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  transfer_bank: 'Transfer Bank',
  dana_ewallet: 'DANA / E-Wallet',
  kartu_kredit: 'Kartu Kredit',
  tunai_lainnya: 'Tunai / Lainnya',
};

async function googleApiFetch<T>(
  url: string,
  accessToken: string | null | undefined,
  init?: RequestInit
): Promise<T> {
  const token = (accessToken ?? getGoogleWorkspaceAccessToken() ?? '').trim();
  if (!token) {
    throw new WorkspaceAuthError(
      'Sesi Google Sheets & Calendar belum terhubung. Klik "Hubungkan Google Sheets & Calendar" terlebih dahulu.',
      401
    );
  }

  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    let detail = '';
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      detail = body?.error?.message || '';
    } catch {
      // ignore json parse error
    }
    clearGoogleWorkspaceAccessToken();
    throw new WorkspaceAuthError(
      detail
        ? `Akses Google Workspace ditolak atau sesi habis (${res.status}): ${detail}. Silakan klik "Hubungkan Google Sheets & Calendar" ulang.`
        : `Sesi Google Workspace habis (${res.status}). Silakan klik "Hubungkan Google Sheets & Calendar" ulang.`,
      res.status
    );
  }

  if (!res.ok) {
    let errText = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) errText = body.error.message;
    } catch {
      // ignore
    }
    throw new Error(`Google API error: ${errText}`);
  }

  if (res.status === 204) {
    return {} as T;
  }
  return (await res.json()) as T;
}

// ============================================================================
// GOOGLE SHEETS SYNC (4 IDENTICAL TABS, INDONESIAN-SAFE FORMULAS ONLY)
// ============================================================================

export async function createAccountingSpreadsheet(
  accessToken?: string | null
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const data = await googleApiFetch<{ spreadsheetId: string; spreadsheetUrl?: string }>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title: 'Akuntansi Laba Rugi wisatabromo.co',
          locale: 'id_ID',
          timeZone: 'Asia/Jakarta',
        },
        sheets: REQUIRED_SHEET_TABS.map((title, idx) => ({
          properties: {
            title,
            index: idx,
          },
        })),
      }),
    }
  );

  const spreadsheetId = data.spreadsheetId;
  saveSpreadsheetId(spreadsheetId);
  return {
    spreadsheetId,
    spreadsheetUrl: data.spreadsheetUrl || buildSpreadsheetUrl(spreadsheetId),
  };
}

export interface SheetSyncResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  tripRows: number;
  expenseRows: number;
  monthRows: number;
}

export async function syncAccountingToGoogleSheets(
  rawSpreadsheetInput: string,
  records: BillReconciliationRecord[],
  expenses: BillExpenseRecord[],
  accessToken?: string | null
): Promise<SheetSyncResult> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetInput);
  if (!spreadsheetId) {
    throw new Error(
      'Link atau ID Google Spreadsheet tidak valid. Tempel link Google Sheets atau buat spreadsheet baru.'
    );
  }

  // 1. Ensure all 4 required tabs exist
  const meta = await googleApiFetch<{
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=sheets.properties`,
    accessToken,
    { method: 'GET' }
  );

  const existingTitles = new Set(
    (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean)
  );
  const missingTabs = REQUIRED_SHEET_TABS.filter((t) => !existingTitles.has(t));

  if (missingTabs.length > 0) {
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      }
    );
  }

  // 2. Clear A1:Z1000 on all 4 tabs
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: REQUIRED_SHEET_TABS.map((tab) => `${tab}!A1:Z1000`),
      }),
    }
  );

  const syncTimeLabel = getJakartaTimestampLabel();

  // Sort trips chronologically ascending (oldest -> newest) for clean ledger
  const sortedTrips = [...records].sort((a, b) => {
    const dCmp = (a.tripDate || '').localeCompare(b.tripDate || '');
    if (dCmp !== 0) return dCmp;
    return (a.createdAtMs || 0) - (b.createdAtMs || 0);
  });

  // Sort expenses chronologically ascending
  const sortedExpenses = [...expenses].sort((a, b) => {
    const dCmp = (a.expenseDate || '').localeCompare(b.expenseDate || '');
    if (dCmp !== 0) return dCmp;
    return (a.createdAtMs || 0) - (b.createdAtMs || 0);
  });

  // --------------------------------------------------------------------------
  // TAB 3: Pemasukan_Trip
  // Columns:
  // A: No, B: Tanggal Trip, C: No. Kwitansi, D: Customer, E: Paket / Trip,
  // F: Vendor, G: Total Tagihan, H: Uang Masuk Kita, I: Pelunasan Lapangan,
  // J: Total Setor Vendor, K: Sisa Bayar ke Vendor (=J{r}-I{r} or 0),
  // L: Pemasukan Bersih (=G{r}-J{r} or =H{r} for cancelled),
  // M: Status Bayar, N: Status Vendor, O: Status Trip
  // --------------------------------------------------------------------------
  const pemasukanRows: Array<Array<string | number>> = [
    ['PEMASUKAN TRIP & SETORAN VENDOR — WISATABROMO.CO'],
    ['Sinkron Terakhir', syncTimeLabel, '', 'Total Transaksi', sortedTrips.length],
    [],
    [
      'No',
      'Tanggal Trip',
      'No. Kwitansi',
      'Nama Customer',
      'Paket / Judul Trip',
      'Vendor',
      'Total Tagihan',
      'Uang Masuk Kita',
      'Pelunasan Lapangan',
      'Total Setor Vendor',
      'Sisa Bayar ke Vendor',
      'Pemasukan Bersih',
      'Status Bayar',
      'Status Vendor',
      'Status Trip',
    ],
  ];

  interface VendorRecapAgg {
    vendorLabel: string;
    tripCount: number;
    settledCount: number;
    unsettledCount: number;
    totalHargaVendor: number;
    totalPelunasanLapangan: number;
    totalSisaBayarVendor: number;
    sisaBelumDisetor: number;
  }
  const vendorAggMap = new Map<string, VendorRecapAgg>();
  let sumUnsettledVendorSisa = 0;
  let sumSettledVendorSisa = 0;

  sortedTrips.forEach((rec, idx) => {
    const r = 5 + idx;
    const isCancelled = rec.bookingStatus === 'cancelled';
    const isRescheduled =
      !isCancelled && (rec.bookingStatus === 'rescheduled' || Boolean(rec.rescheduleFromDate));
    const calc = computeVendorSettlementNumbers(rec);

    const statusTrip = isCancelled ? 'Dibatalkan' : isRescheduled ? 'Rescheduled' : 'Aktif';
    let statusBayar = 'DP / Belum Lunas';
    if (isCancelled) {
      statusBayar = rec.cancelPolicy === 'refunded' ? 'Batal - Refund' : 'Batal - DP Hangus';
    } else if (rec.customerPaidOff) {
      statusBayar =
        rec.paidOffMethod === 'cash_onsite_vendor' ? 'LUNAS (Tunai Driver)' : 'LUNAS (Transfer)';
    }

    const statusVendor = isCancelled
      ? '-'
      : rec.vendorSettled
      ? 'Sudah Disetor'
      : 'Belum Disetor';

    let colG: number;
    let colH: number;
    let colI: number;
    let colJ: number;
    let colK: string | number;
    let colL: string | number;

    if (isCancelled) {
      const netCancelled = computeTripNetIncome(rec);
      colG = 0;
      colH = netCancelled;
      colI = 0;
      colJ = 0;
      colK = 0;
      colL = `=H${r}`;
    } else {
      colG = Math.max(0, Math.round(Number(rec.totalCustomer) || 0));
      colH = calc.isFullTransferToUs
        ? colG
        : Math.max(0, Math.round(Number(rec.dpPaidAmount) || 0));
      colI = Math.max(0, Math.round(calc.pelunasanLapangan));
      colJ = Math.max(0, Math.round(calc.hargaVendor));
      colK = colJ > 0 ? `=J${r}-I${r}` : 0;
      colL = `=G${r}-J${r}`;

      if (rec.vendorSettled) {
        sumSettledVendorSisa += calc.sisaBayarVendor;
      } else {
        sumUnsettledVendorSisa += calc.sisaBayarVendor;
      }

      const vLabel = (rec.vendorName || '').trim() || 'Tanpa Vendor / Belum Diisi';
      const vKey = vLabel.toLowerCase();
      let agg = vendorAggMap.get(vKey);
      if (!agg) {
        agg = {
          vendorLabel: vLabel,
          tripCount: 0,
          settledCount: 0,
          unsettledCount: 0,
          totalHargaVendor: 0,
          totalPelunasanLapangan: 0,
          totalSisaBayarVendor: 0,
          sisaBelumDisetor: 0,
        };
        vendorAggMap.set(vKey, agg);
      }
      agg.tripCount += 1;
      agg.totalHargaVendor += colJ;
      agg.totalPelunasanLapangan += colI;
      agg.totalSisaBayarVendor += calc.sisaBayarVendor;
      if (rec.vendorSettled) {
        agg.settledCount += 1;
      } else {
        agg.unsettledCount += 1;
        agg.sisaBelumDisetor += calc.sisaBayarVendor;
      }
    }

    pemasukanRows.push([
      idx + 1,
      rec.tripDate || '',
      rec.receiptNumber || rec.publicInvoiceCode || '',
      rec.customerName || '',
      rec.title || '',
      (rec.vendorName || '').trim() || '-',
      colG,
      colH,
      colI,
      colJ,
      colK,
      colL,
      statusBayar,
      statusVendor,
      statusTrip,
    ]);
  });

  const tripTotalRow = sortedTrips.length > 0 ? 5 + sortedTrips.length : 5;
  if (sortedTrips.length > 0) {
    const lastTripRow = 4 + sortedTrips.length;
    pemasukanRows.push([
      'TOTAL',
      '',
      '',
      '',
      '',
      '',
      `=SUM(G5:G${lastTripRow})`,
      `=SUM(H5:H${lastTripRow})`,
      `=SUM(I5:I${lastTripRow})`,
      `=SUM(J5:J${lastTripRow})`,
      `=SUM(K5:K${lastTripRow})`,
      `=SUM(L5:L${lastTripRow})`,
      '',
      '',
      '',
    ]);
  } else {
    pemasukanRows.push(['TOTAL', '', '', '', '', '', 0, 0, 0, 0, 0, 0, '', '', '']);
  }

  // Ringkasan Total Setor Vendor
  pemasukanRows.push([]);
  pemasukanRows.push(['RINGKASAN TOTAL SETOR VENDOR', '', 'Nominal (Rp)', 'Keterangan']);
  pemasukanRows.push([
    'Total Harga / Setor Vendor (Aktif)',
    '',
    `=J${tripTotalRow}`,
    'Akumulasi seluruh komponen harga vendor',
  ]);
  pemasukanRows.push([
    'Total Sisa Bayar ke Vendor (Semua)',
    '',
    `=K${tripTotalRow}`,
    'Positif = transfer ke vendor, Negatif = komisi kembali',
  ]);
  pemasukanRows.push([
    'Sisa Bayar ke Vendor (Belum Disetor)',
    '',
    Math.round(sumUnsettledVendorSisa),
    'Checklist vendor yang masih belum ditandai setor',
  ]);
  pemasukanRows.push([
    'Sisa Bayar ke Vendor (Sudah Disetor)',
    '',
    Math.round(sumSettledVendorSisa),
    'Checklist vendor yang sudah selesai disetor',
  ]);

  // Rekap Total Setor per Vendor
  const vendorAggList = Array.from(vendorAggMap.values()).sort((a, b) =>
    a.vendorLabel.localeCompare(b.vendorLabel, 'id-ID')
  );
  pemasukanRows.push([]);
  pemasukanRows.push(['REKAP TOTAL SETOR PER VENDOR']);
  pemasukanRows.push([
    'Nama Vendor',
    'Jumlah Trip',
    'Sudah Disetor',
    'Belum Disetor',
    'Total Harga Vendor',
    'Total Bayar Lapangan',
    'Total Sisa Bayar Vendor',
    'Sisa Belum Disetor',
  ]);
  const vendorRecapStartRow = pemasukanRows.length + 1;
  for (const v of vendorAggList) {
    pemasukanRows.push([
      v.vendorLabel,
      v.tripCount,
      v.settledCount,
      v.unsettledCount,
      Math.round(v.totalHargaVendor),
      Math.round(v.totalPelunasanLapangan),
      Math.round(v.totalSisaBayarVendor),
      Math.round(v.sisaBelumDisetor),
    ]);
  }
  if (vendorAggList.length > 0) {
    const vendorRecapEndRow = vendorRecapStartRow + vendorAggList.length - 1;
    pemasukanRows.push([
      'TOTAL PER VENDOR',
      `=SUM(B${vendorRecapStartRow}:B${vendorRecapEndRow})`,
      `=SUM(C${vendorRecapStartRow}:C${vendorRecapEndRow})`,
      `=SUM(D${vendorRecapStartRow}:D${vendorRecapEndRow})`,
      `=SUM(E${vendorRecapStartRow}:E${vendorRecapEndRow})`,
      `=SUM(F${vendorRecapStartRow}:F${vendorRecapEndRow})`,
      `=SUM(G${vendorRecapStartRow}:G${vendorRecapEndRow})`,
      `=SUM(H${vendorRecapStartRow}:H${vendorRecapEndRow})`,
    ]);
  }

  // --------------------------------------------------------------------------
  // TAB 4: Pengeluaran_Usaha
  // Columns A..I: No, Tanggal, Judul, Merchant, Kategori, Metode, Referensi, Nominal, Catatan
  // --------------------------------------------------------------------------
  const pengeluaranRows: Array<Array<string | number>> = [
    ['PENGELUARAN USAHA — WISATABROMO.CO'],
    ['Sinkron Terakhir', syncTimeLabel, '', 'Total Item', sortedExpenses.length],
    [],
    [
      'No',
      'Tanggal',
      'Judul Pengeluaran',
      'Merchant',
      'Kategori',
      'Metode Pembayaran',
      'No. Referensi',
      'Nominal (Rp)',
      'Catatan',
    ],
  ];

  let sumIklan = 0;
  let sumHosting = 0;
  let sumOps = 0;

  sortedExpenses.forEach((exp, idx) => {
    const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
    if (exp.category === 'iklan') sumIklan += amt;
    else if (exp.category === 'hosting_domain') sumHosting += amt;
    else sumOps += amt;

    pengeluaranRows.push([
      idx + 1,
      exp.expenseDate || '',
      exp.title || '',
      exp.merchant || '',
      EXPENSE_CAT_LABEL[exp.category] || exp.category,
      PAYMENT_METHOD_LABEL[exp.paymentMethod] || exp.paymentMethod,
      exp.referenceNumber || '',
      amt,
      exp.notes || '',
    ]);
  });

  const expTotalRow = sortedExpenses.length > 0 ? 5 + sortedExpenses.length : 5;
  if (sortedExpenses.length > 0) {
    const lastExpRow = 4 + sortedExpenses.length;
    pengeluaranRows.push([
      'TOTAL',
      '',
      '',
      '',
      '',
      '',
      '',
      `=SUM(H5:H${lastExpRow})`,
      '',
    ]);
  } else {
    pengeluaranRows.push(['TOTAL', '', '', '', '', '', '', 0, '']);
  }

  pengeluaranRows.push([]);
  pengeluaranRows.push(['REKAP PENGELUARAN PER KATEGORI', 'Nominal (Rp)']);
  const catStartRow = pengeluaranRows.length + 1;
  pengeluaranRows.push(['Iklan', sumIklan]);
  pengeluaranRows.push(['Hosting & Domain', sumHosting]);
  pengeluaranRows.push(['Operasional', sumOps]);
  pengeluaranRows.push(['TOTAL KATEGORI', `=SUM(B${catStartRow}:B${catStartRow + 2})`]);

  // --------------------------------------------------------------------------
  // TAB 2: Rekap_Bulanan
  // Columns A..I: Bulan, Periode, Trip Aktif, Trip Batal, Tagihan Aktif,
  //               Setor Vendor, Pemasukan Bersih Trip, Pengeluaran Usaha, Laba Bersih (=G{r}-H{r})
  // --------------------------------------------------------------------------
  const monthMap = new Map<
    string,
    {
      month: string;
      activeTrips: number;
      cancelledTrips: number;
      tagihanAktif: number;
      hargaVendor: number;
      pemasukanBersih: number;
      pengeluaranUsaha: number;
    }
  >();

  const ensureMonth = (ym: string) => {
    let row = monthMap.get(ym);
    if (!row) {
      row = {
        month: ym,
        activeTrips: 0,
        cancelledTrips: 0,
        tagihanAktif: 0,
        hargaVendor: 0,
        pemasukanBersih: 0,
        pengeluaranUsaha: 0,
      };
      monthMap.set(ym, row);
    }
    return row;
  };

  for (const rec of sortedTrips) {
    const ym = extractYearMonth(rec.tripDate, rec.createdAtMs);
    const m = ensureMonth(ym);
    if (rec.bookingStatus === 'cancelled') {
      m.cancelledTrips += 1;
    } else {
      m.activeTrips += 1;
      m.tagihanAktif += Math.max(0, Math.round(Number(rec.totalCustomer) || 0));
      m.hargaVendor += Math.max(0, Math.round(computeVendorSettlementNumbers(rec).hargaVendor));
    }
    m.pemasukanBersih += Math.round(computeTripNetIncome(rec));
  }

  for (const exp of sortedExpenses) {
    const ym = extractYearMonth(exp.expenseDate, exp.createdAtMs);
    const m = ensureMonth(ym);
    m.pengeluaranUsaha += Math.max(0, Math.round(Number(exp.amount) || 0));
  }

  const monthlyList = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  const rekapBulananRows: Array<Array<string | number>> = [
    ['REKAP LABA RUGI BULANAN — WISATABROMO.CO'],
    ['Sinkron Terakhir', syncTimeLabel],
    [],
    [
      'Bulan (YYYY-MM)',
      'Periode',
      'Trip Aktif',
      'Trip Batal',
      'Total Tagihan Aktif',
      'Total Setor Vendor',
      'Pemasukan Bersih Trip',
      'Pengeluaran Usaha',
      'Laba Bersih',
    ],
  ];

  monthlyList.forEach((m, idx) => {
    const r = 5 + idx;
    rekapBulananRows.push([
      m.month,
      formatMonthLabel(m.month),
      m.activeTrips,
      m.cancelledTrips,
      m.tagihanAktif,
      m.hargaVendor,
      m.pemasukanBersih,
      m.pengeluaranUsaha,
      `=G${r}-H${r}`,
    ]);
  });

  if (monthlyList.length > 0) {
    const lastMRow = 4 + monthlyList.length;
    rekapBulananRows.push([
      'TOTAL GLOBAL',
      '',
      `=SUM(C5:C${lastMRow})`,
      `=SUM(D5:D${lastMRow})`,
      `=SUM(E5:E${lastMRow})`,
      `=SUM(F5:F${lastMRow})`,
      `=SUM(G5:G${lastMRow})`,
      `=SUM(H5:H${lastMRow})`,
      `=SUM(I5:I${lastMRow})`,
    ]);
  } else {
    rekapBulananRows.push(['TOTAL GLOBAL', '', 0, 0, 0, 0, 0, 0, 0]);
  }

  // --------------------------------------------------------------------------
  // TAB 1: Laba_Rugi (linked to Pemasukan_Trip & Pengeluaran_Usaha + Buku Kas Gabungan)
  // --------------------------------------------------------------------------
  const labaRugiRows: Array<Array<string | number>> = [
    ['LAPORAN LABA RUGI & BUKU KAS GABUNGAN — WISATABROMO.CO'],
    ['Sinkron Terakhir', syncTimeLabel],
    [],
    ['RINGKASAN LABA RUGI (TERHUBUNG OTOMATIS)', 'Nominal (Rp)', 'Sumber Rumus'],
    ['Total Tagihan Kwitansi Aktif', `=Pemasukan_Trip!G${tripTotalRow}`, 'Tab Pemasukan_Trip'],
    ['Total Uang Masuk Kita', `=Pemasukan_Trip!H${tripTotalRow}`, 'DP & Transfer ke rekening kita'],
    ['Total Pelunasan Lapangan', `=Pemasukan_Trip!I${tripTotalRow}`, 'Tunai langsung ke driver/vendor'],
    ['Total Harga / Setor Vendor', `=Pemasukan_Trip!J${tripTotalRow}`, 'Total biaya vendor aktif'],
    ['Total Sisa Bayar ke Vendor', `=Pemasukan_Trip!K${tripTotalRow}`, 'Positif = transfer, Negatif = komisi'],
    ['Total Pemasukan Bersih Trip', `=Pemasukan_Trip!L${tripTotalRow}`, 'Tab Pemasukan_Trip'],
    ['Total Pengeluaran Usaha', `=Pengeluaran_Usaha!H${expTotalRow}`, 'Tab Pengeluaran_Usaha'],
    ['LABA BERSIH AKUNTANSI', '=B10-B11', 'Pemasukan Bersih Trip - Pengeluaran Usaha'],
    [],
    ['BUKU KAS GABUNGAN (KRONOLOGIS)'],
    [
      'Tanggal',
      'Jenis',
      'Uraian Mutasi',
      'Kategori / Referensi',
      'Masuk (+)',
      'Keluar (-)',
      'Saldo Kumulatif',
    ],
  ];

  interface CashEntry {
    date: string;
    sortMs: number;
    jenis: string;
    uraian: string;
    kategori: string;
    masuk: number;
    keluar: number;
  }

  const cashEntries: CashEntry[] = [];
  for (const rec of sortedTrips) {
    const net = Math.round(computeTripNetIncome(rec));
    const dateStr =
      (rec.tripDate || '').split('T')[0] ||
      (rec.createdAtMs > 0 ? new Date(rec.createdAtMs).toISOString().split('T')[0] : getTodayIsoDate());
    cashEntries.push({
      date: dateStr,
      sortMs: rec.createdAtMs || 0,
      jenis: rec.bookingStatus === 'cancelled' ? 'Trip Batal' : 'Pemasukan Trip',
      uraian: `${rec.customerName || 'Customer'} - ${rec.title || 'Trip Bromo'}`,
      kategori: rec.receiptNumber || rec.publicInvoiceCode || '-',
      masuk: net >= 0 ? net : 0,
      keluar: net < 0 ? Math.abs(net) : 0,
    });
  }

  for (const exp of sortedExpenses) {
    const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
    const dateStr =
      (exp.expenseDate || '').split('T')[0] ||
      (exp.createdAtMs > 0 ? new Date(exp.createdAtMs).toISOString().split('T')[0] : getTodayIsoDate());
    cashEntries.push({
      date: dateStr,
      sortMs: exp.createdAtMs || 0,
      jenis: 'Pengeluaran',
      uraian: `${exp.title}${exp.merchant ? ` (${exp.merchant})` : ''}`,
      kategori: EXPENSE_CAT_LABEL[exp.category] || exp.category,
      masuk: 0,
      keluar: amt,
    });
  }

  cashEntries.sort((a, b) => {
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    return a.sortMs - b.sortMs;
  });

  const cbStartRow = 16;
  cashEntries.forEach((entry, idx) => {
    const r = cbStartRow + idx;
    const balanceFormula = idx === 0 ? `=E${r}-F${r}` : `=G${r - 1}+E${r}-F${r}`;
    labaRugiRows.push([
      entry.date,
      entry.jenis,
      entry.uraian,
      entry.kategori,
      entry.masuk,
      entry.keluar,
      balanceFormula,
    ]);
  });

  if (cashEntries.length > 0) {
    const lastCbRow = cbStartRow + cashEntries.length - 1;
    const totalCbRow = lastCbRow + 1;
    labaRugiRows.push([
      'TOTAL BUKU KAS',
      '',
      '',
      '',
      `=SUM(E${cbStartRow}:E${lastCbRow})`,
      `=SUM(F${cbStartRow}:F${lastCbRow})`,
      `=E${totalCbRow}-F${totalCbRow}`,
    ]);
  } else {
    labaRugiRows.push(['TOTAL BUKU KAS', '', '', '', 0, 0, 0]);
  }

  // 3. Batch write all 4 tabs with USER_ENTERED
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: 'Laba_Rugi!A1', values: labaRugiRows },
          { range: 'Rekap_Bulanan!A1', values: rekapBulananRows },
          { range: 'Pemasukan_Trip!A1', values: pemasukanRows },
          { range: 'Pengeluaran_Usaha!A1', values: pengeluaranRows },
        ],
      }),
    }
  );

  saveSpreadsheetId(spreadsheetId);

  return {
    spreadsheetId,
    spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId),
    tripRows: sortedTrips.length,
    expenseRows: sortedExpenses.length,
    monthRows: monthlyList.length,
  };
}

// ============================================================================
// GOOGLE CALENDAR API v3 SYNC (DEDUP VIA timeMin..timeMax +07:00)
// ============================================================================

interface GoogleCalendarEventItem {
  id: string;
  summary?: string;
  description?: string;
  status?: string;
  htmlLink?: string;
}

function parseTripStartHours(tripTime: string | undefined): { hour: number; minute: number } {
  const raw = (tripTime || '').trim();
  const match = raw.match(/(\d{1,2})[:.](\d{2})/);
  if (match) {
    const h = Math.min(23, Math.max(0, Number(match[1])));
    const m = Math.min(59, Math.max(0, Number(match[2])));
    return { hour: h, minute: m };
  }
  if (raw.toLowerCase().includes('panorama')) {
    return { hour: 8, minute: 0 };
  }
  return { hour: 0, minute: 0 };
}

function formatIsoDateTimeJakarta(dateIso: string, hour: number, minute: number): string {
  const hh = String(Math.min(23, Math.max(0, hour))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, minute))).padStart(2, '0');
  return `${dateIso}T${hh}:${mm}:00+07:00`;
}

function buildCalendarEventBody(record: BillReconciliationRecord) {
  const cleanTripDate = (record.tripDate || '').trim().split('T')[0];
  const cleanEndDate = (record.tripEndDate || '').trim().split('T')[0] || cleanTripDate;
  const isCancelled = record.bookingStatus === 'cancelled';
  const isRescheduled =
    !isCancelled && (record.bookingStatus === 'rescheduled' || Boolean(record.rescheduleFromDate));

  const tags: string[] = [];
  if (isCancelled) {
    tags.push('[BATAL]');
  } else {
    if (record.customerPaidOff) tags.push('[LUNAS]');
    if (isRescheduled) tags.push('[RESCHEDULE]');
    if (tags.length === 0) tags.push('[DP]');
  }

  const destination = (record.tripDestination || '').trim() || 'Gunung Bromo';
  const customer = (record.customerName || '').trim() || 'Customer';
  const pax = Math.max(1, Number(record.paxCount) || 1);
  const summary = `${tags.join(' ')} ${destination} - ${customer} (${pax} pax)`;

  const { hour, minute } = parseTripStartHours(record.tripTime);
  const startDateTime = formatIsoDateTimeJakarta(cleanTripDate, hour, minute);

  let endDateTime: string;
  if (cleanEndDate > cleanTripDate) {
    endDateTime = formatIsoDateTimeJakarta(cleanEndDate, 16, 0);
  } else {
    const endHour = Math.min(23, hour + 8);
    const endMinute = endHour === 23 && hour + 8 >= 24 ? 59 : minute;
    endDateTime = formatIsoDateTimeJakarta(cleanTripDate, endHour, endMinute);
  }

  const calc = computeVendorSettlementNumbers(record);
  const publicUrl = record.publicInvoiceCode
    ? buildCanonicalPublicInvoiceUrl(record.publicInvoiceCode)
    : '-';

  const descLines: string[] = [
    `No. Kwitansi: ${record.receiptNumber || '-'}`,
    `Kode Publik: ${record.publicInvoiceCode || '-'}`,
    `Paket: ${record.title || '-'}`,
    `Tanggal Trip: ${formatPaidOffDateLabel(cleanTripDate) || cleanTripDate}${
      cleanEndDate && cleanEndDate !== cleanTripDate
        ? ` s/d ${formatPaidOffDateLabel(cleanEndDate) || cleanEndDate}`
        : ''
    }`,
    `Jam Jemput: ${record.tripTime || '00:00 (Sunrise)'}`,
    `Rute: ${record.tripOrigin || '-'} -> ${destination}`,
    `Peserta: ${pax} Pax`,
    `WA Customer: ${record.customerPhone || '-'}`,
    `Vendor / Armada: ${(record.vendorName || '').trim() || 'Belum diisi'}`,
    '',
    '--- RINCIAN PEMBAYARAN ---',
    `Total Tagihan: ${formatRupiah(record.totalCustomer)}`,
    `DP Dibayar: ${formatRupiah(record.dpPaidAmount)}`,
    `Pelunasan Lapangan: ${formatRupiah(calc.pelunasanLapangan)}`,
    `Harga Vendor: ${formatRupiah(calc.hargaVendor)}`,
    `Sisa Bayar ke Vendor: ${
      calc.sisaBayarVendor < 0
        ? `-${formatRupiah(Math.abs(calc.sisaBayarVendor))} (Komisi kembali)`
        : formatRupiah(calc.sisaBayarVendor)
    }`,
    `Status Bayar: ${
      isCancelled
        ? record.cancelPolicy === 'refunded'
          ? `DIBATALKAN (Refund ${formatRupiah(record.refundAmount)})`
          : 'DIBATALKAN (DP Hangus)'
        : record.customerPaidOff
        ? `LUNAS (${
            record.paidOffMethod === 'cash_onsite_vendor' ? 'Tunai Driver' : 'Transfer Kita'
          }${record.paidOffAt ? ` · ${formatPaidOffDateLabel(record.paidOffAt)}` : ''})`
        : 'DP / Belum Lunas'
    }`,
  ];

  if (isRescheduled && record.rescheduleFromDate) {
    descLines.push(
      `Reschedule dari tanggal: ${formatPaidOffDateLabel(record.rescheduleFromDate) || record.rescheduleFromDate}`
    );
  }
  if (record.notes) {
    descLines.push(`Catatan: ${record.notes}`);
  }
  descLines.push('');
  descLines.push(`Kwitansi Publik Online: ${publicUrl}`);

  const colorId = isCancelled
    ? '11' // Red
    : record.customerPaidOff
    ? '10' // Green
    : isRescheduled
    ? '9' // Blue
    : '5'; // Amber

  return {
    summary,
    location: `${record.tripOrigin || 'Malang'} -> ${destination}`,
    description: descLines.join('\n'),
    start: {
      dateTime: startDateTime,
      timeZone: 'Asia/Jakarta',
    },
    end: {
      dateTime: endDateTime,
      timeZone: 'Asia/Jakarta',
    },
    colorId,
  };
}

async function findMatchingCalendarEventOnDate(
  dateIso: string,
  record: BillReconciliationRecord,
  accessToken?: string | null
): Promise<GoogleCalendarEventItem | null> {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;

  const timeMin = encodeURIComponent(`${dateIso}T00:00:00+07:00`);
  const timeMax = encodeURIComponent(`${dateIso}T23:59:59+07:00`);
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${timeMin}&timeMax=${timeMax}&singleEvents=true&maxResults=100`;

  const list = await googleApiFetch<{ items?: GoogleCalendarEventItem[] }>(url, accessToken, {
    method: 'GET',
  });

  const items = (list.items || []).filter((e) => e.status !== 'cancelled');
  const receiptNeedle = (record.receiptNumber || '').trim().toLowerCase();
  const codeNeedle = (record.publicInvoiceCode || '').trim().toLowerCase();
  const customerNeedle = (record.customerName || '').trim().toLowerCase();

  for (const ev of items) {
    const haystack = `${ev.summary || ''}\n${ev.description || ''}`.toLowerCase();
    if (receiptNeedle && haystack.includes(receiptNeedle)) {
      return ev;
    }
    if (codeNeedle && haystack.includes(codeNeedle)) {
      return ev;
    }
  }

  if (customerNeedle.length >= 3) {
    for (const ev of items) {
      const summaryLower = (ev.summary || '').toLowerCase();
      if (summaryLower.includes(customerNeedle)) {
        return ev;
      }
    }
  }

  return null;
}

export interface CalendarSyncResult {
  action: 'created' | 'updated';
  eventId: string;
  htmlLink?: string;
}

export async function syncTripToGoogleCalendar(
  record: BillReconciliationRecord,
  options?: {
    accessToken?: string | null;
    previousTripDate?: string;
  }
): Promise<CalendarSyncResult> {
  const cleanTripDate = (record.tripDate || '').trim().split('T')[0];
  if (!cleanTripDate || !/^\d{4}-\d{2}-\d{2}$/.test(cleanTripDate)) {
    throw new Error(
      `Tanggal trip untuk ${record.customerName || record.receiptNumber} tidak valid (wajib YYYY-MM-DD).`
    );
  }

  const candidateDates: string[] = [];
  const prevDate = (options?.previousTripDate || record.rescheduleFromDate || '').trim().split('T')[0];
  if (prevDate && /^\d{4}-\d{2}-\d{2}$/.test(prevDate) && prevDate !== cleanTripDate) {
    candidateDates.push(prevDate);
  }
  candidateDates.push(cleanTripDate);

  let existingEvent: GoogleCalendarEventItem | null = null;
  for (const d of candidateDates) {
    existingEvent = await findMatchingCalendarEventOnDate(d, record, options?.accessToken);
    if (existingEvent) break;
  }

  const eventBody = buildCalendarEventBody(record);

  if (existingEvent?.id) {
    const updated = await googleApiFetch<GoogleCalendarEventItem>(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
        existingEvent.id
      )}`,
      options?.accessToken,
      {
        method: 'PATCH',
        body: JSON.stringify(eventBody),
      }
    );
    return {
      action: 'updated',
      eventId: updated.id || existingEvent.id,
      htmlLink: updated.htmlLink || existingEvent.htmlLink,
    };
  }

  const created = await googleApiFetch<GoogleCalendarEventItem>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    options?.accessToken,
    {
      method: 'POST',
      body: JSON.stringify(eventBody),
    }
  );
  return {
    action: 'created',
    eventId: created.id,
    htmlLink: created.htmlLink,
  };
}

export async function syncAllActiveTripsToGoogleCalendar(
  records: BillReconciliationRecord[],
  accessToken?: string | null,
  onProgress?: (current: number, total: number) => void
): Promise<{ created: number; updated: number; skipped: number }> {
  const activeWithDate = records.filter(
    (r) =>
      r.bookingStatus !== 'cancelled' &&
      Boolean((r.tripDate || '').trim().match(/^\d{4}-\d{2}-\d{2}/))
  );

  let created = 0;
  let updated = 0;
  let skipped = records.filter((r) => r.bookingStatus !== 'cancelled').length - activeWithDate.length;

  for (let i = 0; i < activeWithDate.length; i++) {
    onProgress?.(i + 1, activeWithDate.length);
    const res = await syncTripToGoogleCalendar(activeWithDate[i], { accessToken });
    if (res.action === 'created') created += 1;
    else updated += 1;
  }

  return { created, updated, skipped };
}
