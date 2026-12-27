import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  Send,
  Truck,
  Users,
  X,
} from 'lucide-react';
import {
  BillReconciliationRecord,
  buildCustomerReminderMessage,
  buildCustomerReminderWaUrl,
  buildVendorBriefingMessage,
  buildVendorBriefingWaUrl,
  computeVendorSettlementNumbers,
  extractStartCityLabel,
  formatPaidOffDateLabel,
  getKnownVendorNames,
  isVendorBriefingSent,
  markVendorBriefingSent,
  normalizeWhatsAppPhone,
  resolveCustomerPhone,
  updateBookingCustomerPhone,
  updateBookingVendorInfo,
} from '../../services/billSyncService';
import {
  isWorkspaceAuthError,
  normalizeIsoDate,
  syncAllActiveTripsToGoogleCalendar,
  syncTripToGoogleCalendar,
} from '../../services/googleWorkspaceService';
import {
  OFFICIAL_VENDORS,
  buildApiWhatsAppUrl,
  findVendorContact,
  normalizeWaDigits,
  resolveVendorWaDigits,
} from '../../data/vendorDirectory';
import { formatRupiah } from '../../utils/kwitansiExport';
import { VendorWaDirectoryCard } from './VendorWaDirectoryCard';

interface ReminderScheduleTabProps {
  records: BillReconciliationRecord[];
  isOwnerUnlocked: boolean;
  workspaceAccessToken: string | null;
  isConnectingWorkspace: boolean;
  onConnectWorkspace: () => Promise<string | null>;
  onFeedback: (msg: string) => void;
}

export function getTripDayDiffFromToday(tripDateStr: string): number | null {
  const cleanIso = normalizeIsoDate(tripDateStr);
  if (!cleanIso) return null;
  const [y, m, d] = cleanIso.split('-').map(Number);

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const tripMidnight = new Date(y, m - 1, d).getTime();
  return Math.round((tripMidnight - todayMidnight) / 86400000);
}

export function countUrgentReminders(records: BillReconciliationRecord[]): number {
  let count = 0;
  for (const r of records) {
    if (r.bookingStatus === 'cancelled') continue;
    const diff = getTripDayDiffFromToday(r.tripDate);
    if (diff === 0 || diff === 1) count += 1;
  }
  return count;
}

export const ReminderScheduleTab: React.FC<ReminderScheduleTabProps> = ({
  records,
  isOwnerUnlocked,
  workspaceAccessToken,
  isConnectingWorkspace,
  onConnectWorkspace,
  onFeedback,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterVendor, setFilterVendor] = useState('all');
  const [filterStart, setFilterStart] = useState('all');
  const [syncingCalId, setSyncingCalId] = useState<string | null>(null);
  const [showBulkCalConfirm, setShowBulkCalConfirm] = useState(false);
  const [isBulkSyncingCal, setIsBulkSyncingCal] = useState(false);
  const [bulkCalProgress, setBulkCalProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [calError, setCalError] = useState<string | null>(null);
  const [waPreviewModal, setWaPreviewModal] = useState<{
    mode: 'customer' | 'vendor';
    record: BillReconciliationRecord;
  } | null>(null);
  const [manualPhoneInput, setManualPhoneInput] = useState('');
  const [selectedVendorName, setSelectedVendorName] = useState('');
  const [copiedModalText, setCopiedModalText] = useState(false);
  const [localSentIds, setLocalSentIds] = useState<Record<string, boolean>>({});

  const openWaModal = (mode: 'customer' | 'vendor', rec: BillReconciliationRecord) => {
    setCopiedModalText(false);
    setWaPreviewModal({ mode, record: rec });
    if (mode === 'customer') {
      setManualPhoneInput(resolveCustomerPhone(rec) || '');
      setSelectedVendorName('');
    } else {
      const matched = findVendorContact(rec.vendorName);
      setSelectedVendorName(matched?.name || rec.vendorName || '');
      setManualPhoneInput(matched?.phoneDisplay || resolveVendorWaDigits(rec.vendorName) || '');
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedModalText(true);
      setTimeout(() => setCopiedModalText(false), 2000);
      onFeedback(`Format pesan ${label} berhasil disalin ke clipboard.`);
    } catch {
      onFeedback(`Gagal menyalin otomatis. Silakan salin manual dari kotak teks.`);
    }
  };

  const handleVendorSentMark = async (rec: BillReconciliationRecord, vendorNameToSave?: string) => {
    setLocalSentIds((prev) => ({ ...prev, [rec.id]: true }));
    if (
      vendorNameToSave &&
      vendorNameToSave.trim() &&
      vendorNameToSave.trim().toLowerCase() !== (rec.vendorName || '').trim().toLowerCase() &&
      rec.status !== 'finalized' &&
      rec.bookingStatus !== 'cancelled'
    ) {
      try {
        await updateBookingVendorInfo(rec, {
          vendorName: vendorNameToSave.trim(),
          vendorLumpSum: rec.vendorLumpSum || rec.totalVendor || 0,
        });
      } catch {
        // Ignore vendor save error if locked
      }
    }
    await markVendorBriefingSent(rec, true);
    onFeedback(`"${rec.customerName || rec.receiptNumber}" ditandai: Sudah Kirim ke Vendor.`);
  };

  const vendorOptions = useMemo(() => getKnownVendorNames(records), [records]);

  const startOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      if (r.bookingStatus === 'cancelled') continue;
      set.add(extractStartCityLabel(r.tripOrigin, r.title));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [records]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || filterDate || filterVendor !== 'all' || filterStart !== 'all'
  );

  const activeWithDateCount = useMemo(
    () =>
      records.filter(
        (r) => r.bookingStatus !== 'cancelled' && Boolean(normalizeIsoDate(r.tripDate))
      ).length,
    [records]
  );

  const { todayList, tomorrowList, next14List, dateFilteredList } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today: Array<{ record: BillReconciliationRecord; diff: number }> = [];
    const tomorrow: Array<{ record: BillReconciliationRecord; diff: number }> = [];
    const next14: Array<{ record: BillReconciliationRecord; diff: number }> = [];
    const byExactDate: Array<{ record: BillReconciliationRecord; diff: number }> = [];

    for (const rec of records) {
      if (rec.bookingStatus === 'cancelled') continue;

      const recIsoDate = normalizeIsoDate(rec.tripDate);
      if (filterDate && recIsoDate !== filterDate) continue;

      if (isOwnerUnlocked && filterVendor !== 'all') {
        const cleanVendor = (rec.vendorName || '').trim();
        if (filterVendor === '__NONE__') {
          if (cleanVendor) continue;
        } else if (cleanVendor.toLowerCase() !== filterVendor.toLowerCase()) {
          continue;
        }
      }

      if (filterStart !== 'all') {
        const recStart = extractStartCityLabel(rec.tripOrigin, rec.title);
        if (recStart !== filterStart) continue;
      }

      if (q) {
        const hay = isOwnerUnlocked
          ? `${rec.customerName} ${rec.vendorName} ${rec.title} ${rec.tripOrigin} ${rec.receiptNumber} ${rec.tripDate}`.toLowerCase()
          : `${rec.customerName} ${rec.title} ${rec.tripOrigin} ${rec.receiptNumber} ${rec.tripDate}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const diff = getTripDayDiffFromToday(rec.tripDate);
      if (filterDate) {
        byExactDate.push({ record: rec, diff: diff ?? 0 });
        continue;
      }

      if (diff === null || diff < 0 || diff > 14) continue;
      if (diff === 0) today.push({ record: rec, diff });
      else if (diff === 1) tomorrow.push({ record: rec, diff });
      else next14.push({ record: rec, diff });
    }

    // Order strictly by latest booking first (urgent to process & send to vendor)
    const byLatestBooking = (
      a: { record: BillReconciliationRecord; diff: number },
      b: { record: BillReconciliationRecord; diff: number }
    ) => {
      const timeA = a.record.createdAtMs || a.record.updatedAtMs || 0;
      const timeB = b.record.createdAtMs || b.record.updatedAtMs || 0;
      if (timeB !== timeA) return timeB - timeA;
      return (b.record.receiptNumber || '').localeCompare(a.record.receiptNumber || '');
    };

    today.sort(byLatestBooking);
    tomorrow.sort(byLatestBooking);
    next14.sort(byLatestBooking);
    byExactDate.sort(byLatestBooking);

    return {
      todayList: today,
      tomorrowList: tomorrow,
      next14List: next14,
      dateFilteredList: byExactDate,
    };
  }, [records, searchQuery, filterDate, filterVendor, filterStart, isOwnerUnlocked]);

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
          ? `Acara Google Calendar untuk ${rec.customerName || rec.receiptNumber} diperbarui.`
          : `Acara Google Calendar untuk ${rec.customerName || rec.receiptNumber} dibuat.`
      );
    } catch (err) {
      if (isWorkspaceAuthError(err)) {
        setCalError(err.message);
      } else {
        setCalError(
          err instanceof Error ? err.message : 'Gagal menyinkronkan ke Google Calendar.'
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
    setBulkCalProgress({ current: 0, total: activeWithDateCount });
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

  const renderTripCard = (rec: BillReconciliationRecord, diff: number) => {
    const { pelunasanLapangan, isFullTransferToUs } = computeVendorSettlementNumbers(rec);
    const isPaidOff = rec.customerPaidOff || isFullTransferToUs;
    const resolvedCustomerWa = resolveCustomerPhone(rec);
    const customerDigits = normalizeWhatsAppPhone(resolvedCustomerWa);
    const vendorContact = findVendorContact(rec.vendorName);
    const vendorDigits = resolveVendorWaDigits(rec.vendorName);
    const isSentToVendor = Boolean(localSentIds[rec.id]) || isVendorBriefingSent(rec);
    const customerWaUrl = buildCustomerReminderWaUrl(rec, customerDigits);
    const vendorWaUrl = buildVendorBriefingWaUrl(rec, vendorDigits);
    const isSyncingCal = syncingCalId === rec.id;
    const dayBadge =
      diff === 0
        ? { text: 'H-0 · HARI INI', cls: 'bg-red-100 text-red-700 border-red-200' }
        : diff === 1
        ? { text: 'H-1 · BESOK', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
        : diff > 1
        ? { text: `H+${diff}`, cls: 'bg-sky-100 text-sky-800 border-sky-200' }
        : { text: `H${diff}`, cls: 'bg-slate-100 text-slate-700 border-slate-200' };

    return (
      <div
        key={rec.id}
        className="bg-white border border-neutral-200 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="space-y-2 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10.5px] font-extrabold tracking-wide ${dayBadge.cls}`}
            >
              {dayBadge.text}
            </span>
            {isPaidOff ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10.5px] font-bold">
                <CheckCircle2 className="w-3 h-3" />
                LUNAS
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold">
                Sisa Tagihan: {formatRupiah(pelunasanLapangan)}
              </span>
            )}
            {isSentToVendor ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[10.5px] font-bold">
                <Send className="w-2.5 h-2.5" />
                Sudah Kirim ke Vendor
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[10.5px] font-semibold">
                Belum Kirim ke Vendor
              </span>
            )}
            {rec.bookingStatus === 'rescheduled' && (
              <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-700 text-[10.5px] font-bold">
                Rescheduled
              </span>
            )}
            <span className="text-[11px] font-mono text-slate-400">
              {rec.receiptNumber || rec.publicInvoiceCode}
            </span>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                {rec.customerName || 'Customer WisataBromo.co'}
              </span>
              {customerDigits ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500">
                  <Phone className="w-3 h-3 text-emerald-600" />
                  <span>{resolvedCustomerWa}</span>
                </span>
              ) : (
                <span className="text-[10.5px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                  No. WA Tamu belum diisi
                </span>
              )}
            </div>
            <div className="text-xs font-medium text-slate-600 mt-0.5">{rec.title || '-'}</div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-slate-600">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="w-3.5 h-3.5 text-[#0996F5]" />
              <strong className="text-slate-800">
                {formatPaidOffDateLabel(rec.tripDate) || rec.tripDate}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>{rec.tripTime || '00:00 (Sunrise)'}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-slate-400" />
              <span>{rec.paxCount || 1} Pax</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>{rec.tripOrigin || 'Kota Malang'}</span>
            </span>
            {isOwnerUnlocked && (
              <span className="inline-flex items-center gap-1">
                <Truck className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  Vendor: {rec.vendorName || 'Belum diisi'}
                  {vendorContact ? (
                    <span className="ml-1 font-mono text-[10.5px] font-semibold text-emerald-700">
                      ({vendorContact.phoneDisplay})
                    </span>
                  ) : null}
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {customerDigits ? (
            <a
              href={customerWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap transition-colors"
              title={`Kirim pengingat WA ke ${resolvedCustomerWa}`}
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>WA Customer</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => openWaModal('customer', rec)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
              title="Isi nomor WA tamu lalu kirim pengingat"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>WA Customer</span>
            </button>
          )}

          {isOwnerUnlocked &&
            (vendorDigits ? (
              <a
                href={vendorWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handleVendorSentMark(rec)}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-semibold text-white whitespace-nowrap transition-colors ${
                  isSentToVendor
                    ? 'bg-teal-700 hover:bg-teal-800'
                    : 'bg-[#071A2B] hover:bg-[#0f2c47]'
                }`}
                title={
                  vendorContact
                    ? `Kirim WA langsung ke ${vendorContact.name} (${vendorContact.phoneDisplay})`
                    : `Kirim briefing WA ke vendor (${vendorDigits})`
                }
              >
                {isSentToVendor ? (
                  <Check className="w-3.5 h-3.5 text-teal-200 shrink-0" />
                ) : (
                  <Truck className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                )}
                <span>
                  {vendorContact
                    ? `WA ${vendorContact.name}${isSentToVendor ? ' ✓' : ''}`
                    : isSentToVendor
                    ? 'WA Vendor ✓'
                    : 'WA Vendor'}
                </span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => openWaModal('vendor', rec)}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
                title="Pilih vendor tujuan & kirim format briefing WA"
              >
                <Truck className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>Pilih &amp; WA Vendor</span>
              </button>
            ))}

          <button
            type="button"
            onClick={() => openWaModal(isOwnerUnlocked ? 'vendor' : 'customer', rec)}
            className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
            title="Lihat & salin teks format WA Customer / Vendor"
          >
            <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="hidden sm:inline">Format WA</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSyncSingleCalendar(rec)}
            disabled={isSyncingCal}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 disabled:opacity-60 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors cursor-pointer"
          >
            {isSyncingCal ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0996F5] shrink-0" />
            ) : (
              <CalendarPlus className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            <span>{isSyncingCal ? 'Sync...' : 'Calendar'}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderSection = (
    title: string,
    subtitle: string,
    badgeColor: string,
    items: Array<{ record: BillReconciliationRecord; diff: number }>,
    emptyText: string
  ) => (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${badgeColor}`}>
              {items.length} trip
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white/70 px-4 py-6 text-center text-xs text-slate-500">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-3">{items.map((item) => renderTripCard(item.record, item.diff))}</div>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-[11px] font-semibold tracking-wide text-red-600">
            H-0 · Hari Ini
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {todayList.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 hidden sm:block">Trip berangkat hari ini</div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-[11px] font-semibold tracking-wide text-amber-700">
            H-1 · Besok
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {tomorrowList.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 hidden sm:block">Siap kirim pengingat WA</div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-[11px] font-semibold tracking-wide text-sky-700">
            14 Hari Ke Depan
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {next14List.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 hidden sm:block">Jadwal H+2 s/d H+14</div>
        </div>
      </div>

      {/* Search & Google Calendar Sync Bar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <BellRing className="w-4 h-4 text-[#0996F5] shrink-0" />
            <span>
              {isOwnerUnlocked
                ? 'Pengingat WA 1-klik untuk tamu & briefing langsung ke nomor WA vendor, sekaligus sinkron jadwal ke Google Calendar.'
                : 'Pengingat WA 1-klik untuk tamu & sinkron jadwal ke Google Calendar (kontak WA vendor terkunci di Mode Owner).'}
            </span>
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
              disabled={isBulkSyncingCal || activeWithDateCount === 0}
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
                  : `Sinkron Calendar (${activeWithDateCount})`}
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2.5">
          <div className="relative w-full lg:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isOwnerUnlocked ? 'Cari tamu, vendor, lokasi...' : 'Cari nama tamu, paket, lokasi...'
              }
              className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none transition-colors"
            />
          </div>

          <input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            aria-label="Filter tanggal trip"
            className="w-full lg:w-auto h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 focus:border-[#0996F5] focus:outline-none transition-colors"
          />

          {isOwnerUnlocked && (
            <select
              value={filterVendor}
              onChange={(e) => setFilterVendor(e.target.value)}
              aria-label="Filter nama vendor"
              className="w-full lg:w-auto h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 focus:border-[#0996F5] focus:outline-none transition-colors"
            >
              <option value="all">Semua Vendor</option>
              <option value="__NONE__">Tanpa Vendor / Belum Diisi</option>
              {vendorOptions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          )}

          <select
            value={filterStart}
            onChange={(e) => setFilterStart(e.target.value)}
            aria-label="Filter keberangkatan start"
            className="w-full lg:w-auto h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 focus:border-[#0996F5] focus:outline-none transition-colors"
          >
            <option value="all">Semua Start</option>
            {startOptions.map((s) => (
              <option key={s} value={s}>
                Start {s}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilterDate('');
                setFilterVendor('all');
                setFilterStart('all');
              }}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 px-3 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5 text-slate-500" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>
        <div className="text-[11px] text-slate-500">
          Urutan otomatis: <strong>booking terbaru lebih dulu</strong> agar pesanan baru segera dikirim ke vendor.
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

      {/* Chronological / Date-Filtered Sections */}
      {filterDate ? (
        <div className="space-y-6">
          {renderSection(
            `Jadwal Trip Tanggal ${formatPaidOffDateLabel(filterDate) || filterDate}`,
            'Menampilkan seluruh trip aktif pada tanggal yang dipilih, diurutkan dari booking terbaru lebih dulu.',
            'bg-sky-100 text-sky-800',
            dateFilteredList,
            'Tidak ada jadwal trip yang cocok dengan filter tanggal & pilihan Anda.'
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {renderSection(
            'Berangkat Hari Ini (H-0)',
            'Pastikan driver sudah siaga di titik penjemputan & tamu menerima info final (booking terbaru di atas).',
            'bg-red-100 text-red-700',
            todayList,
            'Tidak ada jadwal trip berangkat hari ini.'
          )}

          {renderSection(
            'Berangkat Besok (H-1)',
            'Kirim pengingat jadwal jemput, status pelunasan, dan briefing armada ke vendor (booking terbaru di atas).',
            'bg-amber-100 text-amber-800',
            tomorrowList,
            'Tidak ada jadwal trip berangkat besok.'
          )}

          {renderSection(
            'Jadwal 14 Hari Ke Depan (H+2 s/d H+14)',
            isOwnerUnlocked
              ? 'Pantau kesiapan armada, vendor, dan konfirmasi pelunasan (booking terbaru di atas).'
              : 'Pantau jadwal keberangkatan tamu dan konfirmasi pelunasan (booking terbaru di atas).',
            'bg-sky-100 text-sky-800',
            next14List,
            'Belum ada jadwal trip aktif dalam 14 hari ke depan.'
          )}
        </div>
      )}

      {/* Owner-Only 11-Vendor WhatsApp Quick Directory */}
      {isOwnerUnlocked && (
        <VendorWaDirectoryCard
          defaultOpen
          subtitle="Klik WA untuk langsung menghubungi salah satu dari 11 mitra vendor Bromo terkait jadwal & kesiapan armada."
        />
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
                <strong className="text-slate-900">{activeWithDateCount} trip aktif</strong> ke
                Google Calendar utama akun admin Anda tanpa membuat duplikat.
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
      {/* WA Quick Send & Format Preview Modal */}
      {waPreviewModal && (() => {
        const { mode, record } = waPreviewModal;
        const messageText =
          mode === 'vendor'
            ? buildVendorBriefingMessage(record)
            : buildCustomerReminderMessage(record);
        const targetDigits = normalizeWaDigits(manualPhoneInput);
        const directUrl = buildApiWhatsAppUrl(targetDigits, messageText);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Kirim & Salin Format WhatsApp"
          >
            <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50">
                <div className="flex items-center gap-2">
                  {mode === 'vendor' ? (
                    <Truck className="w-4 h-4 text-[#071A2B]" />
                  ) : (
                    <MessageCircle className="w-4 h-4 text-emerald-600" />
                  )}
                  <h3 className="text-sm font-bold text-slate-900">
                    {mode === 'vendor' ? 'Kirim Format WA Vendor' : 'Kirim Pengingat WA Customer'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setWaPreviewModal(null)}
                  aria-label="Tutup"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto">
                {/* Switcher between Customer & Vendor preview when Owner unlocked */}
                {isOwnerUnlocked && (
                  <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => openWaModal('customer', record)}
                      className={`h-7 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        mode === 'customer'
                          ? 'bg-white text-emerald-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Format WA Customer
                    </button>
                    <button
                      type="button"
                      onClick={() => openWaModal('vendor', record)}
                      className={`h-7 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        mode === 'vendor'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Format WA Vendor
                    </button>
                  </div>
                )}

                {mode === 'vendor' ? (
                  <div className="space-y-2.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Pilih Vendor Tujuan (11 Mitra Resmi)
                    </label>
                    <select
                      value={selectedVendorName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedVendorName(val);
                        const match = findVendorContact(val);
                        if (match) setManualPhoneInput(match.phoneDisplay);
                      }}
                      className="w-full h-9 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 focus:border-[#0996F5] focus:outline-none"
                    >
                      <option value="">-- Pilih Vendor atau isi nomor manual di bawah --</option>
                      {OFFICIAL_VENDORS.map((v) => (
                        <option key={v.id} value={v.name}>
                          {v.name} ({v.area}) — {v.phoneDisplay}
                        </option>
                      ))}
                    </select>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Nomor WhatsApp Vendor Tujuan
                      </label>
                      <input
                        type="tel"
                        value={manualPhoneInput}
                        onChange={(e) => setManualPhoneInput(e.target.value)}
                        placeholder="Contoh: 0812-3030-9032"
                        className="w-full h-9 rounded-xl border border-slate-300 bg-white px-3 text-xs font-mono text-slate-900 focus:border-[#0996F5] focus:outline-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Nomor WhatsApp Customer Tujuan
                    </label>
                    <input
                      type="tel"
                      value={manualPhoneInput}
                      onChange={(e) => setManualPhoneInput(e.target.value)}
                      placeholder="Contoh: 081234567890"
                      className="w-full h-9 rounded-xl border border-slate-300 bg-white px-3 text-xs font-mono text-slate-900 focus:border-[#0996F5] focus:outline-none"
                    />
                    {!targetDigits && (
                      <p className="text-[11px] text-amber-700 mt-1">
                        Isi nomor WA tamu (min. 8 digit) agar WhatsApp langsung membuka chat tujuan.
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Pratinjau Pesan WhatsApp
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(messageText, mode === 'vendor' ? 'WA Vendor' : 'WA Customer')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      {copiedModalText ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3 text-slate-500" />
                      )}
                      <span>{copiedModalText ? 'Tersalin!' : 'Salin Teks'}</span>
                    </button>
                  </div>
                  <pre className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11.5px] leading-relaxed text-slate-800 whitespace-pre-wrap font-sans max-h-60 overflow-y-auto">
                    {messageText}
                  </pre>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setWaPreviewModal(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Tutup
                </button>
                <a
                  href={directUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    if (mode === 'customer' && targetDigits && manualPhoneInput.trim()) {
                      void updateBookingCustomerPhone(record.id, manualPhoneInput.trim());
                    }
                    if (mode === 'vendor') {
                      void handleVendorSentMark(record, selectedVendorName);
                    }
                    setWaPreviewModal(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white transition-colors ${
                    mode === 'vendor'
                      ? 'bg-[#071A2B] hover:bg-[#0f2c47]'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>
                    {targetDigits
                      ? `Buka WhatsApp (+${targetDigits})`
                      : 'Buka WhatsApp (Pilih Kontak)'}
                  </span>
                </a>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
