import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  BillExpenseInput,
  BillExpenseRecord,
  BillReconciliationRecord,
  ExpenseCategory,
  ExpensePaymentMethod,
  computeTripNetIncome,
  computeVendorSettlementNumbers,
  createBillExpense,
  deleteBillExpense,
  formatPaidOffDateLabel,
  getBookingTimestampMs,
  getTodayIsoDate,
  updateBillExpense,
} from '../../services/billSyncService';
import {
  buildSpreadsheetUrl,
  createAccountingSpreadsheet,
  extractSpreadsheetId,
  loadSavedSpreadsheetId,
  saveSpreadsheetId,
  syncAccountingToGoogleSheets,
} from '../../services/googleWorkspaceService';
import { formatRupiah } from '../../utils/kwitansiExport';

interface AccountingLedgerTabProps {
  records: BillReconciliationRecord[];
  expenses: BillExpenseRecord[];
  workspaceAccessToken: string | null;
  isConnectingWorkspace: boolean;
  onConnectWorkspace: () => Promise<string | null>;
  onFeedback: (msg: string) => void;
}

const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  iklan: 'Iklan',
  hosting_domain: 'Hosting & Domain',
  operasional: 'Operasional',
};

const PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  transfer_bank: 'Transfer Bank',
  dana_ewallet: 'DANA / E-Wallet',
  kartu_kredit: 'Kartu Kredit',
  tunai_lainnya: 'Tunai / Lainnya',
};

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

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (m >= 1 && m <= 12) {
    return `${MONTH_NAMES_ID[m - 1]} ${y}`;
  }
  return ym;
}

function parseNumericDigits(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

function formatSignedRupiah(val: number): string {
  if (val < 0) return `-${formatRupiah(Math.abs(val))}`;
  return formatRupiah(val);
}

const EMPTY_EXPENSE_FORM: BillExpenseInput = {
  title: '',
  merchant: '',
  category: 'iklan',
  paymentMethod: 'transfer_bank',
  expenseDate: getTodayIsoDate(),
  amount: 0,
  referenceNumber: '',
  sourceFileName: '',
  notes: '',
};

interface CashbookRow {
  id: string;
  date: string;
  sortMs: number;
  type: 'trip' | 'expense';
  title: string;
  subtitle: string;
  categoryLabel: string;
  credit: number; // pemasukan (+)
  debit: number; // pengeluaran (-)
  delta: number;
  runningBalance: number;
}

export const AccountingLedgerTab: React.FC<AccountingLedgerTabProps> = ({
  records,
  expenses,
  workspaceAccessToken,
  isConnectingWorkspace,
  onConnectWorkspace,
  onFeedback,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [cashbookNewestFirst, setCashbookNewestFirst] = useState<boolean>(true);

  // Google Sheets sync state (spreadsheet ID persisted in localStorage; accessToken strictly in memory)
  const [spreadsheetInput, setSpreadsheetInput] = useState<string>(() => loadSavedSpreadsheetId());
  const [isCreatingSheet, setIsCreatingSheet] = useState(false);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [showSheetSyncConfirm, setShowSheetSyncConfirm] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [lastSyncedSheetUrl, setLastSyncedSheetUrl] = useState<string | null>(() => {
    const saved = loadSavedSpreadsheetId();
    return saved ? buildSpreadsheetUrl(saved) : null;
  });

  // Expense Add/Edit Modal state
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expenseForm, setExpenseForm] = useState<BillExpenseInput>(EMPTY_EXPENSE_FORM);
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  const [expenseError, setExpenseError] = useState<string | null>(null);

  // 2-step inline delete confirmation (no window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const parsedSpreadsheetId = useMemo(
    () => extractSpreadsheetId(spreadsheetInput),
    [spreadsheetInput]
  );

  const handleSpreadsheetInputChange = (val: string) => {
    setSpreadsheetInput(val);
    setSheetError(null);
    const extracted = extractSpreadsheetId(val);
    if (extracted) {
      saveSpreadsheetId(extracted);
      setLastSyncedSheetUrl(buildSpreadsheetUrl(extracted));
    } else if (!val.trim()) {
      saveSpreadsheetId('');
      setLastSyncedSheetUrl(null);
    }
  };

  const handleCreateNewSpreadsheet = async () => {
    setSheetError(null);
    const token = workspaceAccessToken;
    if (!token) {
      setSheetError(
        'Token Google Sheets & Calendar belum tersedia di sesi ini. Klik tombol "Hubungkan Google Sheets & Calendar" terlebih dahulu untuk memicu login Google sekali.'
      );
      return;
    }
    setIsCreatingSheet(true);
    try {
      const created = await createAccountingSpreadsheet(token);
      setSpreadsheetInput(created.spreadsheetId);
      setLastSyncedSheetUrl(created.spreadsheetUrl);
      const synced = await syncAccountingToGoogleSheets(
        created.spreadsheetId,
        records,
        expenses,
        token
      );
      onFeedback(
        `Spreadsheet baru "Akuntansi Laba Rugi wisatabromo.co" dibuat & disinkronkan (${synced.tripRows} trip, ${synced.expenseRows} pengeluaran).`
      );
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : 'Gagal membuat spreadsheet akuntansi baru.'
      );
    } finally {
      setIsCreatingSheet(false);
    }
  };

  const handleConfirmSyncSheets = async () => {
    setSheetError(null);
    if (!parsedSpreadsheetId) {
      setShowSheetSyncConfirm(false);
      setSheetError(
        'Tempel Link / ID Google Spreadsheet terlebih dahulu, atau klik "Buat Spreadsheet Akuntansi Baru".'
      );
      return;
    }
    const token = workspaceAccessToken;
    if (!token) {
      setShowSheetSyncConfirm(false);
      setSheetError(
        'Token Google Sheets & Calendar belum tersedia di sesi ini. Klik tombol "Hubungkan Google Sheets & Calendar" terlebih dahulu untuk memicu login Google sekali.'
      );
      return;
    }
    setIsSyncingSheet(true);
    try {
      const res = await syncAccountingToGoogleSheets(parsedSpreadsheetId, records, expenses, token);
      setLastSyncedSheetUrl(res.spreadsheetUrl);
      setShowSheetSyncConfirm(false);
      onFeedback(
        `Berhasil sinkron 4 tab Google Sheets (${res.tripRows} trip, ${res.expenseRows} pengeluaran, ${res.monthRows} rekap bulan).`
      );
    } catch (err) {
      setShowSheetSyncConfirm(false);
      setSheetError(err instanceof Error ? err.message : 'Gagal sinkronisasi ke Google Sheets.');
    } finally {
      setIsSyncingSheet(false);
    }
  };

  // Collect all distinct YYYY-MM months
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      set.add(extractYearMonth(r.tripDate, getBookingTimestampMs(r)));
    }
    for (const e of expenses) {
      set.add(extractYearMonth(e.expenseDate, e.createdAtMs));
    }
    set.add(getTodayIsoDate().slice(0, 7));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records, expenses]);

  // Filtered records & expenses for selected period
  const filteredRecords = useMemo(() => {
    if (selectedMonth === 'all') return records;
    return records.filter((r) => extractYearMonth(r.tripDate, getBookingTimestampMs(r)) === selectedMonth);
  }, [records, selectedMonth]);

  const filteredExpenses = useMemo(() => {
    if (selectedMonth === 'all') return expenses;
    return expenses.filter((e) => extractYearMonth(e.expenseDate, e.createdAtMs) === selectedMonth);
  }, [expenses, selectedMonth]);

  // 6 KPI Calculations
  const kpi = useMemo(() => {
    let totalTagihanAktif = 0;
    let totalHargaVendor = 0;
    let totalSisaBayarVendorBelum = 0;
    let totalSisaBayarVendorAll = 0;
    let totalPemasukanBersihTrip = 0;
    let activeTripCount = 0;
    let cancelledTripCount = 0;

    for (const r of filteredRecords) {
      if (r.bookingStatus === 'cancelled') {
        cancelledTripCount += 1;
      } else {
        activeTripCount += 1;
        totalTagihanAktif += Math.max(0, Number(r.totalCustomer) || 0);
        const calc = computeVendorSettlementNumbers(r);
        totalHargaVendor += calc.hargaVendor;
        totalSisaBayarVendorAll += calc.sisaBayarVendor;
        if (!r.vendorSettled) {
          totalSisaBayarVendorBelum += calc.sisaBayarVendor;
        }
      }
      totalPemasukanBersihTrip += computeTripNetIncome(r);
    }

    let totalPengeluaranIklan = 0;
    let totalPengeluaranHosting = 0;
    let totalPengeluaranOperasional = 0;

    for (const e of filteredExpenses) {
      const amt = Math.max(0, Number(e.amount) || 0);
      if (e.category === 'iklan') totalPengeluaranIklan += amt;
      else if (e.category === 'hosting_domain') totalPengeluaranHosting += amt;
      else totalPengeluaranOperasional += amt;
    }

    const totalPengeluaranUsaha =
      totalPengeluaranIklan + totalPengeluaranHosting + totalPengeluaranOperasional;
    const labaBersihAkuntansi = totalPemasukanBersihTrip - totalPengeluaranUsaha;

    return {
      activeTripCount,
      cancelledTripCount,
      totalTagihanAktif,
      totalHargaVendor,
      totalSisaBayarVendorBelum,
      totalSisaBayarVendorAll,
      totalPemasukanBersihTrip,
      totalPengeluaranIklan,
      totalPengeluaranHosting,
      totalPengeluaranOperasional,
      totalPengeluaranUsaha,
      labaBersihAkuntansi,
    };
  }, [filteredRecords, filteredExpenses]);

  // Tabel Rekap Global per Bulan (all months)
  const monthlyRecap = useMemo(() => {
    const map = new Map<
      string,
      {
        month: string;
        activeTrips: number;
        cancelledTrips: number;
        tagihanAktif: number;
        hargaVendor: number;
        pemasukanBersihTrip: number;
        pengeluaranUsaha: number;
        labaBersih: number;
      }
    >();

    const ensure = (ym: string) => {
      let row = map.get(ym);
      if (!row) {
        row = {
          month: ym,
          activeTrips: 0,
          cancelledTrips: 0,
          tagihanAktif: 0,
          hargaVendor: 0,
          pemasukanBersihTrip: 0,
          pengeluaranUsaha: 0,
          labaBersih: 0,
        };
        map.set(ym, row);
      }
      return row;
    };

    for (const r of records) {
      const ym = extractYearMonth(r.tripDate, getBookingTimestampMs(r));
      const row = ensure(ym);
      if (r.bookingStatus === 'cancelled') {
        row.cancelledTrips += 1;
      } else {
        row.activeTrips += 1;
        row.tagihanAktif += Math.max(0, Number(r.totalCustomer) || 0);
        row.hargaVendor += computeVendorSettlementNumbers(r).hargaVendor;
      }
      row.pemasukanBersihTrip += computeTripNetIncome(r);
    }

    for (const e of expenses) {
      const ym = extractYearMonth(e.expenseDate, e.createdAtMs);
      const row = ensure(ym);
      row.pengeluaranUsaha += Math.max(0, Number(e.amount) || 0);
    }

    const list = Array.from(map.values()).map((r) => ({
      ...r,
      labaBersih: r.pemasukanBersihTrip - r.pengeluaranUsaha,
    }));
    list.sort((a, b) => b.month.localeCompare(a.month));
    return list;
  }, [records, expenses]);

  const monthlyRecapTotals = useMemo(() => {
    return monthlyRecap.reduce(
      (acc, r) => ({
        activeTrips: acc.activeTrips + r.activeTrips,
        cancelledTrips: acc.cancelledTrips + r.cancelledTrips,
        tagihanAktif: acc.tagihanAktif + r.tagihanAktif,
        hargaVendor: acc.hargaVendor + r.hargaVendor,
        pemasukanBersihTrip: acc.pemasukanBersihTrip + r.pemasukanBersihTrip,
        pengeluaranUsaha: acc.pengeluaranUsaha + r.pengeluaranUsaha,
        labaBersih: acc.labaBersih + r.labaBersih,
      }),
      {
        activeTrips: 0,
        cancelledTrips: 0,
        tagihanAktif: 0,
        hargaVendor: 0,
        pemasukanBersihTrip: 0,
        pengeluaranUsaha: 0,
        labaBersih: 0,
      }
    );
  }, [monthlyRecap]);

  // Buku Kas Gabungan (Combined Cashbook with exact chronological cumulative balance)
  const cashbookRows = useMemo<CashbookRow[]>(() => {
    const raw: Array<Omit<CashbookRow, 'runningBalance'>> = [];

    for (const r of filteredRecords) {
      const net = computeTripNetIncome(r);
      const bookingMs = getBookingTimestampMs(r);
      const dateStr =
        (r.tripDate || '').split('T')[0] ||
        (bookingMs > 0 ? new Date(bookingMs).toISOString().split('T')[0] : getTodayIsoDate());
      const isCancelled = r.bookingStatus === 'cancelled';

      raw.push({
        id: `trip-${r.id}`,
        date: dateStr,
        sortMs: bookingMs || 0,
        type: 'trip',
        title: `${r.customerName || 'Customer'} — ${r.title || 'Trip Bromo'}`,
        subtitle: isCancelled
          ? `Batal (${r.cancelPolicy === 'refunded' ? `Refund ${formatRupiah(r.refundAmount)}` : 'DP Hangus'}) · ${r.receiptNumber}`
          : `Tagihan ${formatRupiah(r.totalCustomer)} · Vendor ${formatRupiah(
              computeVendorSettlementNumbers(r).hargaVendor
            )} · ${r.receiptNumber}`,
        categoryLabel: isCancelled ? 'Trip Batal' : 'Pemasukan Trip',
        credit: net >= 0 ? net : 0,
        debit: net < 0 ? Math.abs(net) : 0,
        delta: net,
      });
    }

    for (const e of filteredExpenses) {
      const amt = Math.max(0, Number(e.amount) || 0);
      const dateStr =
        (e.expenseDate || '').split('T')[0] ||
        (e.createdAtMs > 0 ? new Date(e.createdAtMs).toISOString().split('T')[0] : getTodayIsoDate());

      raw.push({
        id: `exp-${e.id}`,
        date: dateStr,
        sortMs: e.createdAtMs || 0,
        type: 'expense',
        title: e.title,
        subtitle: [e.merchant, PAYMENT_METHOD_LABELS[e.paymentMethod], e.referenceNumber]
          .filter(Boolean)
          .join(' · '),
        categoryLabel: EXPENSE_CATEGORY_LABELS[e.category],
        credit: 0,
        debit: amt,
        delta: -amt,
      });
    }

    // Sort chronologically ascending first to compute true cumulative running balance
    raw.sort((a, b) => {
      const dCmp = a.date.localeCompare(b.date);
      if (dCmp !== 0) return dCmp;
      return a.sortMs - b.sortMs;
    });

    let running = 0;
    const withBalance: CashbookRow[] = raw.map((row) => {
      running += row.delta;
      return { ...row, runningBalance: running };
    });

    return cashbookNewestFirst ? [...withBalance].reverse() : withBalance;
  }, [filteredRecords, filteredExpenses, cashbookNewestFirst]);

  const visibleExpenses = useMemo(() => {
    if (expenseCategoryFilter === 'all') return filteredExpenses;
    return filteredExpenses.filter((e) => e.category === expenseCategoryFilter);
  }, [filteredExpenses, expenseCategoryFilter]);

  const openAddExpenseModal = () => {
    setEditingExpenseId(null);
    setExpenseForm({
      ...EMPTY_EXPENSE_FORM,
      expenseDate:
        selectedMonth !== 'all' && selectedMonth !== getTodayIsoDate().slice(0, 7)
          ? `${selectedMonth}-01`
          : getTodayIsoDate(),
    });
    setExpenseError(null);
    setIsExpenseModalOpen(true);
  };

  const openEditExpenseModal = (exp: BillExpenseRecord) => {
    setEditingExpenseId(exp.id);
    setExpenseForm({
      title: exp.title,
      merchant: exp.merchant,
      category: exp.category,
      paymentMethod: exp.paymentMethod,
      expenseDate: exp.expenseDate || getTodayIsoDate(),
      amount: exp.amount,
      referenceNumber: exp.referenceNumber,
      sourceFileName: exp.sourceFileName,
      notes: exp.notes,
    });
    setExpenseError(null);
    setIsExpenseModalOpen(true);
  };

  const handleExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expenseForm.title.trim()) {
      setExpenseError('Judul pengeluaran wajib diisi.');
      return;
    }
    setIsSavingExpense(true);
    setExpenseError(null);
    try {
      if (editingExpenseId) {
        await updateBillExpense(editingExpenseId, expenseForm);
        onFeedback(`Pengeluaran "${expenseForm.title.trim()}" berhasil diperbarui.`);
      } else {
        await createBillExpense(expenseForm);
        onFeedback(`Pengeluaran "${expenseForm.title.trim()}" berhasil ditambahkan ke pembukuan.`);
      }
      setIsExpenseModalOpen(false);
      setEditingExpenseId(null);
    } catch (err) {
      setExpenseError(err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.');
    } finally {
      setIsSavingExpense(false);
    }
  };

  const handleConfirmDeleteExpense = async (exp: BillExpenseRecord) => {
    setDeletingId(exp.id);
    try {
      await deleteBillExpense(exp.id);
      onFeedback(`Pengeluaran "${exp.title}" berhasil dihapus.`);
      setConfirmDeleteId(null);
    } catch (err) {
      setExpenseError(err instanceof Error ? err.message : 'Gagal menghapus pengeluaran.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Google Sheets 4-Tab Accounting Sync Card */}
      <section className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Sinkron Google Sheets (4 Tab Akuntansi)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Tulis otomatis 4 tab identik (<span className="font-mono">Laba_Rugi</span>,{' '}
                <span className="font-mono">Rekap_Bulanan</span>,{' '}
                <span className="font-mono">Pemasukan_Trip</span>,{' '}
                <span className="font-mono">Pengeluaran_Usaha</span>) dengan rumus aman Google
                Sheets Bahasa Indonesia.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {workspaceAccessToken ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Google Workspace Terhubung</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void onConnectWorkspace()}
                disabled={isConnectingWorkspace}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-300 bg-sky-50 hover:bg-sky-100 disabled:opacity-60 text-xs font-bold text-sky-900 cursor-pointer"
              >
                {isConnectingWorkspace ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#0996F5]" />
                )}
                <span>Hubungkan Google Sheets &amp; Calendar</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
          <div className="lg:col-span-6">
            <input
              type="text"
              value={spreadsheetInput}
              onChange={(e) => handleSpreadsheetInputChange(e.target.value)}
              placeholder="Tempel Link Google Sheets atau ID Spreadsheet yang sudah ada..."
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-xs font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
            />
          </div>

          <div className="lg:col-span-6 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSheetSyncConfirm(true)}
              disabled={isSyncingSheet || isCreatingSheet || !parsedSpreadsheetId}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
            >
              {isSyncingSheet ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{isSyncingSheet ? 'Menyinkronkan...' : 'Sinkron ke Google Sheets'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCreateNewSpreadsheet()}
              disabled={isCreatingSheet || isSyncingSheet}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 disabled:opacity-50 text-xs font-bold text-slate-800 cursor-pointer"
            >
              {isCreatingSheet ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5 text-[#0996F5]" />
              )}
              <span>
                {isCreatingSheet ? 'Membuat...' : 'Buat Spreadsheet Akuntansi Baru'}
              </span>
            </button>

            {lastSyncedSheetUrl && parsedSpreadsheetId && (
              <a
                href={lastSyncedSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Sheets</span>
              </a>
            )}
          </div>
        </div>

        {sheetError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sheetError}</span>
            </div>
            {!workspaceAccessToken && (
              <button
                type="button"
                onClick={() => void onConnectWorkspace()}
                disabled={isConnectingWorkspace}
                className="px-2.5 py-1 rounded-lg bg-red-700 hover:bg-red-800 text-[11px] font-bold text-white cursor-pointer"
              >
                Hubungkan Ulang
              </button>
            )}
          </div>
        )}
      </section>

      {/* Period Selector & Add Expense Bar */}
      <div className="bg-white border border-neutral-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <Calendar className="w-4 h-4 text-[#0996F5]" />
            <span>Periode Laporan:</span>
          </div>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-[#0996F5] focus:outline-none cursor-pointer"
          >
            <option value="all">Semua Bulan (Global)</option>
            {availableMonths.map((ym) => (
              <option key={ym} value={ym}>
                {formatMonthLabel(ym)} ({ym})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openAddExpenseModal}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] text-xs font-bold text-white cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4 text-sky-300" />
          <span>Tambah Pengeluaran Usaha</span>
        </button>
      </div>

      {/* 6 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {/* KPI 1 */}
        <div className="bg-white border border-neutral-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            1. Total Tagihan Kwitansi Aktif
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900 font-mono tabular-nums">
            {formatRupiah(kpi.totalTagihanAktif)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {kpi.activeTripCount} trip aktif · {kpi.cancelledTripCount} trip dibatalkan
          </div>
        </div>

        {/* KPI 2 */}
        <div className="bg-white border border-neutral-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            2. Total Harga / Setor Vendor
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900 font-mono tabular-nums">
            {formatRupiah(kpi.totalHargaVendor)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Total komponen biaya vendor aktif</div>
        </div>

        {/* KPI 3 */}
        <div className="bg-white border border-amber-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
            3. Total Sisa Bayar ke Vendor
          </div>
          <div
            className={`mt-1.5 text-xl font-extrabold font-mono tabular-nums ${
              kpi.totalSisaBayarVendorBelum < 0 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {formatSignedRupiah(kpi.totalSisaBayarVendorBelum)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Belum disetor (Total semua: {formatSignedRupiah(kpi.totalSisaBayarVendorAll)})
          </div>
        </div>

        {/* KPI 4 */}
        <div className="bg-white border border-sky-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-sky-700">
            4. Total Pemasukan Bersih Trip
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-[#071A2B] font-mono tabular-nums">
            {formatSignedRupiah(kpi.totalPemasukanBersihTrip)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Tagihan - Vendor + DP hangus / sisa batal
          </div>
        </div>

        {/* KPI 5 */}
        <div className="bg-white border border-rose-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
            5. Total Pengeluaran Usaha
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-rose-700 font-mono tabular-nums">
            {formatRupiah(kpi.totalPengeluaranUsaha)}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10.5px] text-slate-600">
            <span>
              Iklan: <strong className="font-mono">{formatRupiah(kpi.totalPengeluaranIklan)}</strong>
            </span>
            <span>
              Hosting:{' '}
              <strong className="font-mono">{formatRupiah(kpi.totalPengeluaranHosting)}</strong>
            </span>
            <span>
              Ops:{' '}
              <strong className="font-mono">{formatRupiah(kpi.totalPengeluaranOperasional)}</strong>
            </span>
          </div>
        </div>

        {/* KPI 6 */}
        <div
          className={`rounded-2xl p-4 shadow-xs border ${
            kpi.labaBersihAkuntansi >= 0
              ? 'bg-[#071A2B] border-[#071A2B] text-white'
              : 'bg-red-700 border-red-700 text-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
              6. Laba Bersih Akuntansi
            </span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold font-mono tabular-nums">
            {formatSignedRupiah(kpi.labaBersihAkuntansi)}
          </div>
          <div className="text-[11px] text-slate-300 mt-1">
            Pemasukan Bersih Trip - Pengeluaran Usaha
          </div>
        </div>
      </div>

      {/* SECTION A: Pengeluaran Usaha (CRUD) */}
      <section className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-rose-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Pengeluaran Usaha ({visibleExpenses.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Sinkron 2 arah real-time ke koleksi <span className="font-mono">expenses</span>{' '}
                wisatabromo.co bill.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'iklan', label: 'Iklan' },
                { id: 'hosting_domain', label: 'Hosting & Domain' },
                { id: 'operasional', label: 'Operasional' },
              ] as const
            ).map((cat) => {
              const active = expenseCategoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setExpenseCategoryFilter(cat.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#071A2B] text-white'
                      : 'bg-white border border-neutral-200 text-slate-600 hover:bg-neutral-50'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {visibleExpenses.length === 0 ? (
          <div className="p-8 text-center">
            <Receipt className="w-7 h-7 text-slate-300 mx-auto mb-2" />
            <div className="text-xs font-bold text-slate-700">
              Belum ada pengeluaran pada periode & kategori ini
            </div>
            <button
              type="button"
              onClick={openAddExpenseModal}
              className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0996F5] hover:bg-[#0284c7] text-xs font-bold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Catat Pengeluaran Pertama</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-white text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">Tanggal</th>
                  <th className="py-2.5 px-3">Pengeluaran & Merchant</th>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3">Metode & Ref</th>
                  <th className="py-2.5 px-3 text-right">Nominal</th>
                  <th className="py-2.5 px-4 text-right w-36">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-xs">
                {visibleExpenses.map((exp) => {
                  const isConfirming = confirmDeleteId === exp.id;
                  const isDeleting = deletingId === exp.id;
                  return (
                    <tr key={exp.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {exp.expenseDate || '-'}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{exp.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {[exp.merchant, exp.notes].filter(Boolean).join(' — ') || '-'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                            exp.category === 'iklan'
                              ? 'bg-purple-100 text-purple-800'
                              : exp.category === 'hosting_domain'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {EXPENSE_CATEGORY_LABELS[exp.category]}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-700 font-medium">
                          {PAYMENT_METHOD_LABELS[exp.paymentMethod]}
                        </div>
                        {exp.referenceNumber && (
                          <div className="text-[10.5px] font-mono text-slate-400">
                            Ref: {exp.referenceNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-rose-700 tabular-nums whitespace-nowrap">
                        -{formatRupiah(exp.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleConfirmDeleteExpense(exp)}
                              className="px-2 py-1 rounded-md bg-red-600 hover:bg-red-700 text-[10.5px] font-bold text-white cursor-pointer"
                            >
                              {isDeleting ? '...' : 'Hapus'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-md border border-neutral-300 text-[10.5px] font-semibold text-slate-600 cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditExpenseModal(exp)}
                              className="p-1.5 rounded-lg border border-neutral-200 text-slate-600 hover:text-[#0996F5] hover:border-sky-200 cursor-pointer"
                              title="Edit pengeluaran"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(exp.id)}
                              className="p-1.5 rounded-lg border border-neutral-200 text-slate-500 hover:text-red-600 hover:border-red-200 cursor-pointer"
                              title="Hapus pengeluaran"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SECTION B: Tabel Rekap Global per Bulan */}
      <section className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-900">Tabel Rekap Global per Bulan</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Klik baris bulan untuk memfilter KPI dan Buku Kas ke bulan tersebut.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-neutral-200 bg-white text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4">Bulan</th>
                <th className="py-2.5 px-3 text-center">Trip Aktif / Batal</th>
                <th className="py-2.5 px-3 text-right">Tagihan Aktif</th>
                <th className="py-2.5 px-3 text-right">Setor Vendor</th>
                <th className="py-2.5 px-3 text-right">Pemasukan Bersih Trip</th>
                <th className="py-2.5 px-3 text-right">Pengeluaran Usaha</th>
                <th className="py-2.5 px-4 text-right">Laba Bersih</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 text-xs">
              {monthlyRecap.map((row) => {
                const isSelected = selectedMonth === row.month;
                return (
                  <tr
                    key={row.month}
                    onClick={() => setSelectedMonth(isSelected ? 'all' : row.month)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                      {formatMonthLabel(row.month)}
                      <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                        {row.month}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      <span className="font-bold text-slate-900">{row.activeTrips}</span>
                      <span className="text-slate-400"> / {row.cancelledTrips}</span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums">
                      {formatRupiah(row.tagihanAktif)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600 tabular-nums">
                      {formatRupiah(row.hargaVendor)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-sky-800 tabular-nums">
                      {formatSignedRupiah(row.pemasukanBersihTrip)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-rose-700 tabular-nums">
                      -{formatRupiah(row.pengeluaranUsaha)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums ${
                        row.labaBersih >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatSignedRupiah(row.labaBersih)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-neutral-200 bg-slate-50 text-xs font-extrabold text-slate-900">
                <td className="py-3 px-4">TOTAL GLOBAL</td>
                <td className="py-3 px-3 text-center font-mono">
                  {monthlyRecapTotals.activeTrips} / {monthlyRecapTotals.cancelledTrips}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatRupiah(monthlyRecapTotals.tagihanAktif)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatRupiah(monthlyRecapTotals.hargaVendor)}
                </td>
                <td className="py-3 px-3 text-right font-mono text-sky-800 tabular-nums">
                  {formatSignedRupiah(monthlyRecapTotals.pemasukanBersihTrip)}
                </td>
                <td className="py-3 px-3 text-right font-mono text-rose-700 tabular-nums">
                  -{formatRupiah(monthlyRecapTotals.pengeluaranUsaha)}
                </td>
                <td
                  className={`py-3 px-4 text-right font-mono tabular-nums ${
                    monthlyRecapTotals.labaBersih >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatSignedRupiah(monthlyRecapTotals.labaBersih)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* SECTION C: Buku Kas Gabungan (Combined Cashbook Ledger) */}
      <section className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#0996F5]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Buku Kas Gabungan ({cashbookRows.length} mutasi)
              </h3>
              <p className="text-[11px] text-slate-500">
                Gabungan pemasukan bersih trip &amp; pengeluaran usaha dengan saldo kumulatif
                kronologis.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCashbookNewestFirst((prev) => !prev)}
            className="px-3 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-[11px] font-bold text-slate-700 cursor-pointer"
          >
            Urutan: {cashbookNewestFirst ? 'Terbaru di Atas' : 'Terlama di Atas'}
          </button>
        </div>

        {cashbookRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada mutasi kas pada periode ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-white text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">Tanggal</th>
                  <th className="py-2.5 px-3">Uraian Mutasi</th>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3 text-right">Masuk (+)</th>
                  <th className="py-2.5 px-3 text-right">Keluar (-)</th>
                  <th className="py-2.5 px-4 text-right">Saldo Kumulatif</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-xs">
                {cashbookRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {formatPaidOffDateLabel(row.date) || row.date}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-start gap-2">
                        {row.type === 'trip' ? (
                          <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-bold text-slate-900">{row.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{row.subtitle}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                          row.type === 'trip'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {row.categoryLabel}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                      {row.credit > 0 ? `+${formatRupiah(row.credit)}` : '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-rose-700 tabular-nums whitespace-nowrap">
                      {row.debit > 0 ? `-${formatRupiah(row.debit)}` : '-'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                        row.runningBalance >= 0 ? 'text-slate-900' : 'text-red-700'
                      }`}
                    >
                      {formatSignedRupiah(row.runningBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ADD / EDIT EXPENSE MODAL */}
      {isExpenseModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3.5 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-slate-50/70">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editingExpenseId ? 'Edit Pengeluaran Usaha' : 'Tambah Pengeluaran Usaha'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Tersimpan real-time ke koleksi expenses wisatabromo.co bill.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(false)}
                disabled={isSavingExpense}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-neutral-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleExpenseSubmit} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Judul Pengeluaran *
                </label>
                <input
                  type="text"
                  required
                  value={expenseForm.title}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Contoh: Google Ads Bromo April 2026"
                  className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Merchant / Penerima
                  </label>
                  <input
                    type="text"
                    value={expenseForm.merchant}
                    onChange={(e) => setExpenseForm((p) => ({ ...p, merchant: e.target.value }))}
                    placeholder="Google Ads / Meta / Niagahoster"
                    className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tanggal Pengeluaran *
                  </label>
                  <input
                    type="date"
                    required
                    value={expenseForm.expenseDate}
                    onChange={(e) => setExpenseForm((p) => ({ ...p, expenseDate: e.target.value }))}
                    className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Kategori *</label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) =>
                      setExpenseForm((p) => ({ ...p, category: e.target.value as ExpenseCategory }))
                    }
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                  >
                    <option value="iklan">Iklan</option>
                    <option value="hosting_domain">Hosting &amp; Domain</option>
                    <option value="operasional">Operasional</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Metode Pembayaran *
                  </label>
                  <select
                    value={expenseForm.paymentMethod}
                    onChange={(e) =>
                      setExpenseForm((p) => ({
                        ...p,
                        paymentMethod: e.target.value as ExpensePaymentMethod,
                      }))
                    }
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                  >
                    <option value="transfer_bank">Transfer Bank</option>
                    <option value="dana_ewallet">DANA / E-Wallet</option>
                    <option value="kartu_kredit">Kartu Kredit</option>
                    <option value="tunai_lainnya">Tunai / Lainnya</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nominal (Rp) *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={expenseForm.amount > 0 ? expenseForm.amount.toLocaleString('id-ID') : ''}
                    onChange={(e) =>
                      setExpenseForm((p) => ({ ...p, amount: parseNumericDigits(e.target.value) }))
                    }
                    placeholder="0"
                    className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-[#0996F5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    No. Referensi / Invoice
                  </label>
                  <input
                    type="text"
                    value={expenseForm.referenceNumber}
                    onChange={(e) =>
                      setExpenseForm((p) => ({ ...p, referenceNumber: e.target.value }))
                    }
                    placeholder="INV-2026-001 (opsional)"
                    className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0996F5] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama File Bukti (Opsional)
                </label>
                <input
                  type="text"
                  value={expenseForm.sourceFileName}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, sourceFileName: e.target.value }))
                  }
                  placeholder="bukti-transfer-iklan.pdf"
                  className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Catatan</label>
                <textarea
                  rows={2}
                  value={expenseForm.notes}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Keterangan tambahan (opsional)"
                  className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                />
              </div>

              {expenseError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{expenseError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsExpenseModalOpen(false)}
                  disabled={isSavingExpense}
                  className="px-4 py-2 rounded-xl border border-neutral-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingExpense}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
                >
                  {isSavingExpense && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {isSavingExpense
                      ? 'Menyimpan...'
                      : editingExpenseId
                      ? 'Simpan Perubahan'
                      : 'Simpan Pengeluaran'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM GOOGLE SHEETS SYNC MODAL */}
      {showSheetSyncConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-slate-50">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Konfirmasi Sinkron Google Sheets
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSheetSyncConfirm(false)}
                disabled={isSyncingSheet}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                Sistem akan membersihkan rentang <span className="font-mono font-bold">A1:Z1000</span>{' '}
                dan menulis ulang data terbaru pada 4 tab (
                <span className="font-mono">Laba_Rugi</span>,{' '}
                <span className="font-mono">Rekap_Bulanan</span>,{' '}
                <span className="font-mono">Pemasukan_Trip</span>,{' '}
                <span className="font-mono">Pengeluaran_Usaha</span>) di spreadsheet:
              </p>
              <div className="rounded-xl bg-slate-50 border border-neutral-200 px-3 py-2 font-mono text-[11px] text-slate-800 break-all">
                {parsedSpreadsheetId}
              </div>
              <p>
                Total data yang akan ditulis: <strong>{records.length} transaksi trip</strong> &amp;{' '}
                <strong>{expenses.length} pengeluaran usaha</strong>.
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-neutral-100 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSheetSyncConfirm(false)}
                disabled={isSyncingSheet}
                className="px-3.5 py-2 rounded-xl border border-neutral-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSyncSheets()}
                disabled={isSyncingSheet}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isSyncingSheet ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{isSyncingSheet ? 'Menyinkronkan...' : 'Ya, Sinkronkan Sekarang'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
