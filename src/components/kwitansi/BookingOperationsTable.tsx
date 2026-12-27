import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MessageCircle,
  Pencil,
  Phone,
  Search,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import {
  BillReconciliationRecord,
  buildCanonicalPublicInvoiceUrl,
  buildCustomerWhatsAppUrl,
  buildVendorBriefingWaUrl,
  computeVendorSettlementNumbers,
  deleteBookingFromBill,
  formatPaidOffDateLabel,
  getKnownVendorNames,
  isMissingVendorInfo,
} from '../../services/billSyncService';
import { findVendorContact } from '../../data/vendorDirectory';
import {
  isWorkspaceAuthError,
  normalizeIsoDate,
  syncAllActiveTripsToGoogleCalendar,
  syncTripToGoogleCalendar,
} from '../../services/googleWorkspaceService';
import { formatRupiah } from '../../utils/kwitansiExport';
import { BookingActionModalType } from './BookingActionModals';
import { InlineVendorEditBox } from './InlineVendorEditBox';

interface BookingOperationsTableProps {
  records: BillReconciliationRecord[];
  activeReconciliationId: string | null;
  isOwnerUnlocked: boolean;
  workspaceAccessToken: string | null;
  isConnectingWorkspace: boolean;
  onConnectWorkspace: () => Promise<string | null>;
  onRequestOwnerUnlock: (reason?: string, onUnlocked?: () => void) => void;
  onLoadRecord: (record: BillReconciliationRecord) => void;
  onOpenModal: (type: Exclude<BookingActionModalType, null>, record: BillReconciliationRecord) => void;
  onFeedback: (msg: string) => void;
}

export const BookingOperationsTable: React.FC<BookingOperationsTableProps> = ({
  records,
  activeReconciliationId,
  isOwnerUnlocked,
  workspaceAccessToken,
  isConnectingWorkspace,
  onConnectWorkspace,
  onRequestOwnerUnlock,
  onLoadRecord,
  onOpenModal,
  onFeedback,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'missing_vendor' | 'dp' | 'paid' | 'rescheduled' | 'cancelled'
  >('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [revealedPhoneIds, setRevealedPhoneIds] = useState<Record<string, boolean>>({});

  // Google Calendar sync state
  const [syncingCalId, setSyncingCalId] = useState<string | null>(null);
  const [showBulkCalConfirm, setShowBulkCalConfirm] = useState(false);
  const [isBulkSyncingCal, setIsBulkSyncingCal] = useState(false);
  const [bulkCalProgress, setBulkCalProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [calError, setCalError] = useState<string | null>(null);

  // Password-verified delete state
  const [deleteTarget, setDeleteTarget] = useState<BillReconciliationRecord | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeletePassword, setShowDeletePassword] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const openDeleteModal = (rec: BillReconciliationRecord) => {
    setDeleteTarget(rec);
    setDeletePassword('');
    setShowDeletePassword(false);
    setDeleteError(null);
  };

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setDeleteTarget(null);
    setDeletePassword('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    const trimmed = deletePassword.trim();
    if (!trimmed) {
      setDeleteError('Masukkan sandi verifikasi terlebih dahulu.');
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);
    try {
      const verifyRes = await fetch('/api/auth/verify-delete-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: trimmed }),
      });
      const verifyData = (await verifyRes.json().catch(() => ({}))) as {
        verified?: boolean;
        message?: string;
      };
      if (!verifyRes.ok || !verifyData.verified) {
        setDeleteError(verifyData.message || 'Sandi verifikasi hapus salah.');
        return;
      }

      await deleteBookingFromBill(deleteTarget);
      const label = deleteTarget.receiptNumber || deleteTarget.customerName || 'Transaksi';
      setDeleteTarget(null);
      setDeletePassword('');
      onFeedback(`Transaksi "${label}" berhasil dihapus permanen dari daftar operasional & pembukuan.`);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Gagal menghapus transaksi dari database.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const knownVendors = useMemo(() => getKnownVendorNames(records), [records]);

  const counts = useMemo(() => {
    let missingVendor = 0;
    let dp = 0;
    let paid = 0;
    let rescheduled = 0;
    let cancelled = 0;
    let activeWithDate = 0;
    for (const r of records) {
      if (r.bookingStatus === 'cancelled') {
        cancelled += 1;
      } else {
        if (normalizeIsoDate(r.tripDate)) activeWithDate += 1;
        if (isMissingVendorInfo(r)) missingVendor += 1;
        if (r.customerPaidOff) paid += 1;
        else dp += 1;
        if (r.bookingStatus === 'rescheduled' || Boolean(r.rescheduleFromDate)) rescheduled += 1;
      }
    }
    return { all: records.length, missingVendor, dp, paid, rescheduled, cancelled, activeWithDate };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      const isCancelled = r.bookingStatus === 'cancelled';
      const isRescheduled =
        !isCancelled && (r.bookingStatus === 'rescheduled' || Boolean(r.rescheduleFromDate));

      if (isOwnerUnlocked && statusFilter === 'missing_vendor' && !isMissingVendorInfo(r)) return false;
      if (statusFilter === 'dp' && (isCancelled || r.customerPaidOff)) return false;
      if (statusFilter === 'paid' && (isCancelled || !r.customerPaidOff)) return false;
      if (statusFilter === 'rescheduled' && !isRescheduled) return false;
      if (statusFilter === 'cancelled' && !isCancelled) return false;

      if (q) {
        const hay = `${r.customerName} ${r.customerPhone} ${r.receiptNumber} ${r.publicInvoiceCode} ${r.title} ${r.vendorName} ${r.tripDate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, searchQuery, statusFilter, isOwnerUnlocked]);

  const handleCopyLink = async (rec: BillReconciliationRecord) => {
    if (!rec.publicInvoiceCode) return;
    const url = buildCanonicalPublicInvoiceUrl(rec.publicInvoiceCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(rec.id);
      setTimeout(() => setCopiedId((prev) => (prev === rec.id ? null : prev)), 2200);
      onFeedback(`Link kwitansi online tersalin: ${url}`);
    } catch {
      onFeedback(`Link kwitansi online: ${url}`);
    }
  };

  const handleSyncSingleCalendar = async (rec: BillReconciliationRecord) => {
    setCalError(null);
    const token = workspaceAccessToken;
    if (!token) {
      setCalError(
        'Token Google Sheets & Calendar belum tersedia di sesi ini. Klik tombol "Hubungkan Google Sheets & Calendar" terlebih dahulu untuk memicu login Google sekali.'
      );
      return;
    }

    setSyncingCalId(rec.id);
    try {
      const res = await syncTripToGoogleCalendar(rec, { accessToken: token });
      onFeedback(
        res.action === 'updated'
          ? `Acara Google Calendar untuk ${rec.customerName || rec.receiptNumber} berhasil diperbarui.`
          : `Acara Google Calendar untuk ${rec.customerName || rec.receiptNumber} berhasil dibuat.`
      );
    } catch (err) {
      if (isWorkspaceAuthError(err)) {
        setCalError(err.message);
      } else {
        setCalError(
          err instanceof Error ? err.message : 'Gagal menyinkronkan trip ke Google Calendar.'
        );
      }
    } finally {
      setSyncingCalId(null);
    }
  };

  const handleConfirmBulkCalendarSync = async () => {
    setCalError(null);
    const token = workspaceAccessToken;
    if (!token) {
      setShowBulkCalConfirm(false);
      setCalError(
        'Token Google Sheets & Calendar belum tersedia di sesi ini. Klik tombol "Hubungkan Google Sheets & Calendar" terlebih dahulu untuk memicu login Google sekali.'
      );
      return;
    }

    setIsBulkSyncingCal(true);
    setBulkCalProgress({ current: 0, total: counts.activeWithDate });
    try {
      const res = await syncAllActiveTripsToGoogleCalendar(records, token, (current, total) => {
        setBulkCalProgress({ current, total });
      });
      setShowBulkCalConfirm(false);
      const succeeded = res.created + res.updated;
      onFeedback(
        `Google Calendar tersinkron: ${succeeded} berhasil (${res.created} baru, ${res.updated} diperbarui)${
          res.skipped > 0 ? `, ${res.skipped} dilewati (tanggal tidak valid / gagal)` : ''
        }.`
      );
    } catch (err) {
      setShowBulkCalConfirm(false);
      setCalError(
        err instanceof Error ? err.message : 'Gagal menyinkronkan semua trip ke Google Calendar.'
      );
    } finally {
      setIsBulkSyncingCal(false);
      setBulkCalProgress(null);
    }
  };

  return (
    <section className="mt-6 bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200/80 bg-slate-50/70 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Daftar Transaksi &amp; Operasional Trip ({filteredRecords.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isOwnerUnlocked
                ? 'Mode Owner aktif — harga setor, edit vendor, dan WA vendor terbuka (nomor WA tetap disembunyikan sampai diklik).'
                : 'Admin hanya melihat nama vendor. Harga setor, nomor WA, edit vendor, dan tombol WA vendor terkunci (khusus sandi Owner).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!workspaceAccessToken && (
              <button
                type="button"
                onClick={() => void onConnectWorkspace()}
                disabled={isConnectingWorkspace}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-sky-50 hover:border-sky-300 disabled:opacity-60 text-xs font-semibold text-slate-800 whitespace-nowrap cursor-pointer transition-colors"
              >
                {isConnectingWorkspace ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0996F5]" />
                ) : (
                  <CalendarPlus className="w-3.5 h-3.5 text-[#0996F5]" />
                )}
                <span>Hubungkan Google Sheets &amp; Calendar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowBulkCalConfirm(true)}
              disabled={isBulkSyncingCal || counts.activeWithDate === 0}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
            >
              {isBulkSyncingCal ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
              ) : (
                <CalendarPlus className="w-3.5 h-3.5 text-sky-300" />
              )}
              <span>
                {isBulkSyncingCal && bulkCalProgress
                  ? `Menyinkronkan (${bulkCalProgress.current}/${bulkCalProgress.total})...`
                  : `Sinkron Calendar (${counts.activeWithDate})`}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari tamu, kwitansi, nama vendor, tanggal..."
              className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none transition-colors"
            />
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-1">
            {(
              [
                { id: 'all', label: `Semua (${counts.all})` },
                ...(isOwnerUnlocked
                  ? [
                      {
                        id: 'missing_vendor' as const,
                        label: `Belum Isi Harga Vendor (${counts.missingVendor})`,
                        highlight: counts.missingVendor > 0,
                      },
                    ]
                  : []),
                { id: 'dp', label: `DP (${counts.dp})` },
                { id: 'paid', label: `Lunas (${counts.paid})` },
                { id: 'rescheduled', label: `Reschedule (${counts.rescheduled})` },
                { id: 'cancelled', label: `Batal (${counts.cancelled})` },
              ] as Array<{
                id: 'all' | 'missing_vendor' | 'dp' | 'paid' | 'rescheduled' | 'cancelled';
                label: string;
                highlight?: boolean;
              }>
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80'
                      : opt.highlight
                      ? 'text-amber-800 hover:bg-amber-50'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {calError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{calError}</span>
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
      </div>

      {filteredRecords.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          Tidak ada transaksi yang cocok dengan filter saat ini.
        </div>
      ) : (
        <div className="divide-y divide-neutral-200">
          {filteredRecords.map((rec) => {
            const isCancelled = rec.bookingStatus === 'cancelled';
            const isFinalized = rec.status === 'finalized';
            const isRescheduled =
              !isCancelled &&
              (rec.bookingStatus === 'rescheduled' || Boolean(rec.rescheduleFromDate));
            const missingVendor = isMissingVendorInfo(rec);
            const isSelected = activeReconciliationId === rec.id;
            const isEditingVendor = editingVendorId === rec.id;
            const isSyncingCal = syncingCalId === rec.id;
            const calc = computeVendorSettlementNumbers(rec);
            const remaining = rec.customerPaidOff
              ? 0
              : Math.max(0, rec.totalCustomer - rec.dpPaidAmount);
            const canonicalUrl = rec.publicInvoiceCode
              ? buildCanonicalPublicInvoiceUrl(rec.publicInvoiceCode)
              : '';
            const waLunasUrl = rec.publicInvoiceCode
              ? buildCustomerWhatsAppUrl({
                  customerPhone: rec.customerPhone,
                  customerName: rec.customerName,
                  receiptNumber: rec.receiptNumber || rec.publicInvoiceCode,
                  tripTitle: rec.title,
                  tripDate: rec.tripDate,
                  totalAmount: rec.totalCustomer,
                  dpPaidAmount: rec.dpPaidAmount,
                  remainingBalance: remaining,
                  isPaidOff: Boolean(rec.customerPaidOff) && !isCancelled,
                  paidOffAt: rec.paidOffAt,
                  bookingStatus: rec.bookingStatus,
                  rescheduleFromDate: rec.rescheduleFromDate,
                  publicInvoiceCode: rec.publicInvoiceCode,
                })
              : '';

            return (
              <div
                key={rec.id}
                className={`p-4 sm:px-5 transition-colors ${
                  isSelected
                    ? 'bg-sky-50/60'
                    : isCancelled
                    ? 'bg-red-50/25'
                    : 'bg-white hover:bg-slate-50/50'
                }`}
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
                  {/* Left: Booking Info */}
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold ${
                          isCancelled
                            ? 'bg-red-100 text-red-700'
                            : rec.customerPaidOff
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isCancelled ? 'DIBATALKAN' : rec.customerPaidOff ? 'LUNAS' : 'DP / BELUM LUNAS'}
                      </span>

                      {isRescheduled && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 text-[10.5px] font-bold">
                          RESCHEDULED
                        </span>
                      )}

                      {isOwnerUnlocked && missingVendor && (
                        <span className="px-2 py-0.5 rounded-md bg-orange-100 text-orange-800 text-[10.5px] font-bold">
                          Belum Isi Harga Vendor
                        </span>
                      )}

                      {isOwnerUnlocked && !isCancelled && rec.vendorSettled && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-semibold">
                          Vendor Disetor
                        </span>
                      )}

                      {isFinalized && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10.5px] font-bold">
                          Finalized
                        </span>
                      )}

                      <span className="text-[11px] font-mono font-semibold text-slate-500">
                        {rec.receiptNumber || rec.publicInvoiceCode}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="text-sm font-extrabold text-slate-900">
                        {rec.customerName || 'Customer'}
                      </span>
                      <span className="text-xs font-medium text-slate-600">{rec.title}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
                      <span>
                        Trip:{' '}
                        <strong className="text-slate-900">
                          {formatPaidOffDateLabel(rec.tripDate) || rec.tripDate || '-'}
                        </strong>
                        {rec.tripTime ? ` (${rec.tripTime})` : ''}
                      </span>
                      {isRescheduled && rec.rescheduleFromDate && (
                        <span className="text-sky-700 font-semibold">
                          dari {formatPaidOffDateLabel(rec.rescheduleFromDate)}
                        </span>
                      )}
                      <span>{rec.paxCount || 1} Pax</span>
                      <span className="inline-flex items-center flex-wrap gap-1.5">
                        <span>
                          Vendor:{' '}
                          <strong className={rec.vendorName ? 'text-slate-900' : 'text-amber-700'}>
                            {rec.vendorName || 'Belum diisi'}
                          </strong>
                        </span>
                        {(() => {
                          const vc = findVendorContact(rec.vendorName);
                          if (!vc) return null;
                          const isPhoneShown = isOwnerUnlocked && Boolean(revealedPhoneIds[rec.id]);
                          if (isPhoneShown) {
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedPhoneIds((prev) => ({ ...prev, [rec.id]: false }))
                                }
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 font-mono text-[10.5px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                                title="Klik untuk sembunyikan nomor WA vendor"
                              >
                                <Phone className="w-2.5 h-2.5" />
                                <span>{vc.phoneDisplay}</span>
                                <EyeOff className="w-2.5 h-2.5 ml-0.5 text-emerald-600" />
                              </button>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                if (!isOwnerUnlocked) {
                                  onRequestOwnerUnlock(
                                    'Masukkan sandi Owner untuk melihat nomor WA vendor.',
                                    () =>
                                      setRevealedPhoneIds((prev) => ({ ...prev, [rec.id]: true }))
                                  );
                                  return;
                                }
                                setRevealedPhoneIds((prev) => ({ ...prev, [rec.id]: true }));
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-200 text-[10.5px] font-semibold text-slate-500 hover:text-amber-900 cursor-pointer transition-colors"
                              title={
                                isOwnerUnlocked
                                  ? 'Tampilkan nomor WA vendor'
                                  : 'Nomor WA vendor disembunyikan (buka dengan sandi Owner)'
                              }
                            >
                              {isOwnerUnlocked ? (
                                <Eye className="w-2.5 h-2.5" />
                              ) : (
                                <Lock className="w-2.5 h-2.5 text-amber-600" />
                              )}
                              <span>No. Vendor</span>
                            </button>
                          );
                        })()}
                      </span>
                      <span>
                        Tagihan:{' '}
                        <strong className="font-mono text-slate-900">
                          {formatRupiah(rec.totalCustomer)}
                        </strong>
                      </span>
                      {!isCancelled && !rec.customerPaidOff && (
                        <span className="text-amber-700 font-semibold">
                          DP {formatRupiah(rec.dpPaidAmount)} · Sisa {formatRupiah(remaining)}
                        </span>
                      )}
                      {!isCancelled && rec.customerPaidOff && rec.paidOffAt && (
                        <span className="text-emerald-700 font-semibold">
                          Lunas {formatPaidOffDateLabel(rec.paidOffAt)}
                          {rec.paidOffMethod === 'cash_onsite_vendor'
                            ? ' (Tunai Driver)'
                            : ' (Transfer Kita)'}
                        </span>
                      )}
                      {!isCancelled && (
                        isOwnerUnlocked ? (
                          <span className={calc.hargaVendor > 0 ? 'text-slate-600' : 'text-amber-700 font-semibold'}>
                            Harga Vendor:{' '}
                            <strong className="font-mono text-slate-800">
                              {formatRupiah(calc.hargaVendor)}
                            </strong>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <span>Harga Vendor:</span>
                            <button
                              type="button"
                              onClick={() =>
                                onRequestOwnerUnlock(
                                  'Masukkan sandi Owner untuk membuka harga setor vendor.'
                                )
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 text-[10.5px] font-semibold text-amber-900 cursor-pointer transition-colors"
                              title="Buka harga setor vendor dengan sandi Owner"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              <span>Terkunci</span>
                            </button>
                          </span>
                        )
                      )}
                      {isCancelled && (
                        <span className="text-red-700 font-semibold">
                          {rec.cancelPolicy === 'refunded'
                            ? `Refund ${formatRupiah(rec.refundAmount)}`
                            : 'DP Hangus'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Quick Action Buttons — Clean Uniform Hierarchy */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isCancelled && !isFinalized && (
                      isOwnerUnlocked ? (
                        <button
                          type="button"
                          onClick={() => setEditingVendorId(isEditingVendor ? null : rec.id)}
                          className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                            missingVendor
                              ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900'
                              : 'border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700'
                          }`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{missingVendor ? 'Isi Vendor' : 'Edit Vendor'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestOwnerUnlock(
                              'Masukkan sandi Owner untuk mengisi atau mengedit vendor & harga setor.',
                              () => setEditingVendorId(rec.id)
                            )
                          }
                          className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-200 text-[11px] font-semibold text-slate-600 hover:text-amber-900 whitespace-nowrap cursor-pointer transition-colors"
                          title="Edit vendor & harga setor terkunci (khusus sandi Owner)"
                        >
                          <Lock className="w-3 h-3 text-amber-600" />
                          <span>Edit Vendor</span>
                        </button>
                      )
                    )}

                    {!isCancelled && (
                      isOwnerUnlocked ? (
                        <a
                          href={buildVendorBriefingWaUrl(rec)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg bg-[#071A2B] hover:bg-[#0f2c47] text-[11px] font-semibold text-white whitespace-nowrap transition-colors"
                          title="Kirim briefing WA ke vendor (Khusus Owner)"
                        >
                          <Truck className="w-3.5 h-3.5 text-sky-300" />
                          <span>WA Vendor</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestOwnerUnlock(
                              'Akses chat WA Vendor khusus Owner. Masukkan sandi Owner untuk membuka tombol WA Vendor.'
                            )
                          }
                          className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-200 text-[11px] font-semibold text-slate-600 hover:text-amber-900 whitespace-nowrap cursor-pointer transition-colors"
                          title="Chat WA Vendor terkunci (khusus sandi Owner)"
                        >
                          <Lock className="w-3 h-3 text-amber-600" />
                          <span>WA Vendor</span>
                        </button>
                      )
                    )}

                    {!isCancelled && !rec.customerPaidOff && (
                      <button
                        type="button"
                        onClick={() => onOpenModal('pay', rec)}
                        className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Tandai Lunas</span>
                      </button>
                    )}

                    {!isCancelled && rec.customerPaidOff && waLunasUrl && (
                      <a
                        href={waLunasUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-semibold text-white whitespace-nowrap transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WA Lunas</span>
                      </a>
                    )}

                    {!isCancelled && (
                      <button
                        type="button"
                        onClick={() => onOpenModal('reschedule', rec)}
                        className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <CalendarClock className="w-3.5 h-3.5 text-slate-500" />
                        <span>Reschedule</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleSyncSingleCalendar(rec)}
                      disabled={isSyncingCal || !rec.tripDate}
                      className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
                      title="Sinkronkan acara trip ini ke Google Calendar (anti-duplikat)"
                    >
                      {isSyncingCal ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0996F5]" />
                      ) : (
                        <CalendarPlus className="w-3.5 h-3.5 text-slate-500" />
                      )}
                      <span>{isSyncingCal ? 'Sync...' : 'Calendar'}</span>
                    </button>

                    {rec.publicInvoiceCode && (
                      <button
                        type="button"
                        onClick={() => void handleCopyLink(rec)}
                        className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
                        title={`Salin ${canonicalUrl}`}
                      >
                        {copiedId === rec.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span>{copiedId === rec.id ? 'Tersalin' : 'Link'}</span>
                      </button>
                    )}

                    {canonicalUrl && (
                      <a
                        href={`/?invoice=${encodeURIComponent(rec.publicInvoiceCode)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-600 hover:text-[#0996F5] shrink-0 transition-colors"
                        title="Buka halaman kwitansi online"
                        aria-label="Buka halaman kwitansi online"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => onLoadRecord(rec)}
                      className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
                      title="Muat ke form & pratinjau kwitansi"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                      <span>Muat</span>
                    </button>

                    {!isCancelled && (
                      <button
                        type="button"
                        onClick={() => onOpenModal('cancel', rec)}
                        className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-[11px] font-semibold text-slate-600 hover:text-red-700 whitespace-nowrap cursor-pointer transition-colors"
                        title="Batalkan booking ini"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Batal</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openDeleteModal(rec)}
                      className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-400 hover:text-red-600 shrink-0 cursor-pointer transition-colors"
                      title="Hapus transaksi ini (butuh sandi verifikasi)"
                      aria-label={`Hapus transaksi ${rec.receiptNumber || rec.customerName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Vendor & Price Editor (Owner Only) */}
                {isOwnerUnlocked && isEditingVendor && !isCancelled && !isFinalized && (
                  <InlineVendorEditBox
                    record={rec}
                    knownVendors={knownVendors}
                    onClose={() => setEditingVendorId(null)}
                    onSaved={(msg) => onFeedback(msg)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Bulk Google Calendar Confirmation Modal */}
      {showBulkCalConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-slate-50">
              <div className="flex items-center gap-2">
                <CalendarPlus className="w-4 h-4 text-[#0996F5]" />
                <h3 className="text-sm font-bold text-slate-900">
                  Konfirmasi Sinkron Google Calendar
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkCalConfirm(false)}
                disabled={isBulkSyncingCal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                Sistem akan menyinkronkan{' '}
                <strong className="text-slate-900">{counts.activeWithDate} trip aktif</strong> ke
                Google Calendar utama akun admin Anda.
              </p>
              <p>
                Acara yang sudah ada (berdasarkan No. Kwitansi / nama customer pada tanggal yang
                sama) akan <strong>diperbarui (PATCH)</strong> agar tidak duplikat, sedangkan trip
                baru akan dibuatkan acara baru.
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-neutral-100 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkCalConfirm(false)}
                disabled={isBulkSyncingCal}
                className="px-3.5 py-2 rounded-xl border border-neutral-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmBulkCalendarSync()}
                disabled={isBulkSyncingCal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isBulkSyncingCal ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CalendarPlus className="w-3.5 h-3.5 text-sky-300" />
                )}
                <span>
                  {isBulkSyncingCal && bulkCalProgress
                    ? `Menyinkronkan ${bulkCalProgress.current}/${bulkCalProgress.total}...`
                    : 'Ya, Sinkron Sekarang'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Password-Verified Delete Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmDelete(e)}
            className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-red-100 bg-red-50/80">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-red-600 text-white flex items-center justify-center">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-red-950">Hapus Transaksi Operasional</h3>
                  <p className="text-[11px] text-red-700">Tindakan ini permanen &amp; butuh sandi verifikasi</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeleting}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              <div className="rounded-xl border border-neutral-200 bg-slate-50 p-3 space-y-1">
                <div className="font-bold text-slate-900">
                  {deleteTarget.customerName || 'Customer WisataBromo.co'}
                </div>
                <div className="text-[11px] text-slate-600">{deleteTarget.title || '-'}</div>
                <div className="text-[11px] font-mono text-slate-500">
                  {deleteTarget.receiptNumber || deleteTarget.publicInvoiceCode} ·{' '}
                  {formatPaidOffDateLabel(deleteTarget.tripDate) || deleteTarget.tripDate || '-'}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Masukkan Sandi Verifikasi Hapus
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showDeletePassword ? 'text' : 'password'}
                    value={deletePassword}
                    onChange={(e) => {
                      setDeletePassword(e.target.value);
                      if (deleteError) setDeleteError(null);
                    }}
                    placeholder="Masukkan sandi verifikasi..."
                    autoFocus
                    disabled={isDeleting}
                    className="w-full rounded-xl border border-neutral-300 bg-white pl-9 pr-9 py-2.5 text-xs text-slate-900 focus:border-red-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeletePassword((v) => !v)}
                    className="p-1 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label="Tampilkan atau sembunyikan sandi"
                  >
                    {showDeletePassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {deleteError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{deleteError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-neutral-100 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeleting}
                className="px-3.5 py-2 rounded-xl border border-neutral-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isDeleting || !deletePassword.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isDeleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{isDeleting ? 'Menghapus...' : 'Verifikasi & Hapus'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
