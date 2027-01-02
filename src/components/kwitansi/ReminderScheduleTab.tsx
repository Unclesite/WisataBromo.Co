import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  BellRing,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  Search,
  Send,
  Sun,
  Truck,
  Users,
  X,
} from 'lucide-react';
import {
  BillReconciliationRecord,
  OFFICIAL_START_CITIES,
  PACKAGE_CATEGORY_OPTIONS,
  type PackageCategoryFilterKey,
  buildCustomerReminderMessage,
  buildCustomerReminderWaUrl,
  buildVendorBriefingMessage,
  buildVendorBriefingWaUrl,
  computeVendorSettlementNumbers,
  extractPackageCategoryKey,
  extractStartCityLabel,
  extractTripSessionType,
  extractVendorBriefingExtras,
  formatLocalIsoDate,
  formatPaidOffDateLabel,
  getBookingTimestampMs,
  getKnownVendorNames,
  getTodayIsoDate,
  isCustomerReminderSent,
  isVendorBriefingSent,
  markCustomerReminderSent,
  markVendorBriefingSent,
  normalizeWhatsAppPhone,
  resolveCustomerPhone,
  updateBookingCustomerPhone,
  updateBookingVendorInfo,
} from '../../services/billSyncService';
import {
  addDaysToIsoDate,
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

type ReminderQuickPreset =
  | 'upcoming14'
  | 'trip_today'
  | 'trip_tomorrow'
  | 'trip_next7'
  | 'trip_this_month'
  | 'booked_today'
  | 'all_active';

type ReminderSortOption =
  | 'booking_newest'
  | 'booking_oldest'
  | 'trip_upcoming'
  | 'trip_newest'
  | 'trip_oldest';

type ReminderStatusFilter =
  | 'all'
  | 'vendor_unsent'
  | 'vendor_sent'
  | 'customer_unsent'
  | 'customer_sent'
  | 'dp'
  | 'paid'
  | 'rescheduled'
  | 'missing_phone';

type SessionFilterOption = 'all' | 'sunrise' | 'panorama';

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
  // Full filter & sort parity with Admin Kwitansi
  const [searchQuery, setSearchQuery] = useState('');
  const [tripDateFilter, setTripDateFilter] = useState('');
  const [bookingDateFilter, setBookingDateFilter] = useState('');
  const [quickSchedule, setQuickSchedule] = useState<ReminderQuickPreset>('upcoming14');
  const [startFilter, setStartFilter] = useState('all');
  const [packageFilter, setPackageFilter] = useState<'all' | PackageCategoryFilterKey>('all');
  const [sessionFilter, setSessionFilter] = useState<SessionFilterOption>('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [sortBy, setSortBy] = useState<ReminderSortOption>('booking_newest');
  const [statusFilter, setStatusFilter] = useState<ReminderStatusFilter>('all');

  // Calendar sync & modal states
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
  const [copiedManifest, setCopiedManifest] = useState(false);

  // Instant local overrides for Vendor WA & Customer WA sent tracking
  const [localVendorSentOverrides, setLocalVendorSentOverrides] = useState<
    Record<string, string | null>
  >({});
  const [localCustomerSentOverrides, setLocalCustomerSentOverrides] = useState<
    Record<string, string | null>
  >({});

  const activeRecords = useMemo(
    () => records.filter((r) => r.bookingStatus !== 'cancelled'),
    [records]
  );

  const todayIso = getTodayIsoDate();
  const tomorrowIso = useMemo(() => addDaysToIsoDate(todayIso, 1), [todayIso]);
  const next7Iso = useMemo(() => addDaysToIsoDate(todayIso, 7), [todayIso]);
  const currentMonthPrefix = todayIso.slice(0, 7);

  const knownVendors = useMemo(() => getKnownVendorNames(records), [records]);

  const vendorFilterOptions = useMemo(() => {
    const countMap = new Map<string, { label: string; count: number }>();
    let unassignedCount = 0;
    for (const v of knownVendors) {
      countMap.set(v.toLowerCase(), { label: v, count: 0 });
    }
    for (const r of activeRecords) {
      const clean = (r.vendorName || '').trim();
      if (!clean) {
        unassignedCount += 1;
        continue;
      }
      const key = clean.toLowerCase();
      const existing = countMap.get(key);
      if (existing) existing.count += 1;
      else countMap.set(key, { label: clean, count: 1 });
    }
    const list = Array.from(countMap.values()).sort((a, b) => {
      if (b.count > 0 && a.count === 0) return 1;
      if (a.count > 0 && b.count === 0) return -1;
      return a.label.localeCompare(b.label, 'id-ID');
    });
    return { list, unassignedCount };
  }, [activeRecords, knownVendors]);

  const startFilterOptions = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const city of OFFICIAL_START_CITIES) {
      countMap.set(city, 0);
    }
    for (const r of activeRecords) {
      const label = extractStartCityLabel(r.tripOrigin, r.title);
      countMap.set(label, (countMap.get(label) || 0) + 1);
    }
    const officialSet = new Set<string>(OFFICIAL_START_CITIES);
    const officialList = OFFICIAL_START_CITIES.map((label) => ({
      label,
      count: countMap.get(label) || 0,
    }));
    const extraList = Array.from(countMap.entries())
      .filter(([label, count]) => !officialSet.has(label) && count > 0)
      .sort((a, b) => a[0].localeCompare(b[0], 'id-ID'))
      .map(([label, count]) => ({ label, count }));
    return [...officialList, ...extraList];
  }, [activeRecords]);

  const packageFilterOptions = useMemo(() => {
    const countsByPkg = new Map<PackageCategoryFilterKey, number>();
    for (const r of activeRecords) {
      const key = extractPackageCategoryKey(r.title);
      countsByPkg.set(key, (countsByPkg.get(key) || 0) + 1);
    }
    return PACKAGE_CATEGORY_OPTIONS.map((opt) => ({
      ...opt,
      count: countsByPkg.get(opt.id) || 0,
    }));
  }, [activeRecords]);

  const sessionCounts = useMemo(() => {
    let sunrise = 0;
    let panorama = 0;
    for (const r of activeRecords) {
      if (extractTripSessionType(r.tripTime, r.title) === 'panorama') panorama += 1;
      else sunrise += 1;
    }
    return { sunrise, panorama };
  }, [activeRecords]);

  const quickCounts = useMemo(() => {
    let upcoming14 = 0;
    let tripToday = 0;
    let tripTomorrow = 0;
    let tripNext7 = 0;
    let tripThisMonth = 0;
    let bookedToday = 0;
    let activeWithDate = 0;

    for (const r of activeRecords) {
      const bookingIso = formatLocalIsoDate(getBookingTimestampMs(r));
      if (bookingIso === todayIso) bookedToday += 1;

      const tripIso = normalizeIsoDate(r.tripDate);
      if (!tripIso) continue;
      activeWithDate += 1;

      const diff = getTripDayDiffFromToday(r.tripDate);
      if (diff !== null && diff >= 0 && diff <= 14) upcoming14 += 1;
      if (tripIso === todayIso) tripToday += 1;
      if (tripIso === tomorrowIso) tripTomorrow += 1;
      if (tripIso >= todayIso && tripIso <= next7Iso) tripNext7 += 1;
      if (tripIso.startsWith(currentMonthPrefix)) tripThisMonth += 1;
    }

    return {
      upcoming14,
      tripToday,
      tripTomorrow,
      tripNext7,
      tripThisMonth,
      bookedToday,
      activeWithDate,
    };
  }, [activeRecords, todayIso, tomorrowIso, next7Iso, currentMonthPrefix]);

  const statusCounts = useMemo(() => {
    let vendorSent = 0;
    let vendorUnsent = 0;
    let customerSent = 0;
    let customerUnsent = 0;
    let dp = 0;
    let paid = 0;
    let rescheduled = 0;
    let missingPhone = 0;

    for (const r of activeRecords) {
      if (isVendorBriefingSent(r, localVendorSentOverrides)) vendorSent += 1;
      else vendorUnsent += 1;

      if (isCustomerReminderSent(r, localCustomerSentOverrides)) customerSent += 1;
      else customerUnsent += 1;

      if (r.customerPaidOff) paid += 1;
      else dp += 1;

      if (r.bookingStatus === 'rescheduled' || Boolean(r.rescheduleFromDate)) rescheduled += 1;
      if (!normalizeWhatsAppPhone(resolveCustomerPhone(r))) missingPhone += 1;
    }

    return {
      all: activeRecords.length,
      vendorSent,
      vendorUnsent,
      customerSent,
      customerUnsent,
      dp,
      paid,
      rescheduled,
      missingPhone,
    };
  }, [activeRecords, localVendorSentOverrides, localCustomerSentOverrides]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      tripDateFilter ||
      bookingDateFilter ||
      quickSchedule !== 'upcoming14' ||
      startFilter !== 'all' ||
      packageFilter !== 'all' ||
      sessionFilter !== 'all' ||
      vendorFilter !== 'all' ||
      statusFilter !== 'all' ||
      sortBy !== 'booking_newest'
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setTripDateFilter('');
    setBookingDateFilter('');
    setQuickSchedule('upcoming14');
    setStartFilter('all');
    setPackageFilter('all');
    setSessionFilter('all');
    setVendorFilter('all');
    setStatusFilter('all');
    setSortBy('booking_newest');
  };

  const openWaModal = (mode: 'customer' | 'vendor', rec: BillReconciliationRecord) => {
    const safeMode = mode === 'vendor' && !isOwnerUnlocked ? 'customer' : mode;
    setCopiedModalText(false);
    setWaPreviewModal({ mode: safeMode, record: rec });
    if (safeMode === 'customer') {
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

  const handleVendorSentMark = async (
    rec: BillReconciliationRecord,
    sent = true,
    vendorNameToSave?: string
  ) => {
    const stamp = sent ? getTodayIsoDate() : null;
    setLocalVendorSentOverrides((prev) => ({ ...prev, [rec.id]: stamp }));
    if (
      sent &&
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
    await markVendorBriefingSent(rec, sent);
    const label = rec.customerName || rec.receiptNumber || 'Transaksi';
    onFeedback(
      sent
        ? `"${label}" ditandai: Sudah Kirim ke Vendor.`
        : `"${label}" dikembalikan ke: Belum Kirim ke Vendor.`
    );
  };

  const handleCustomerSentMark = (rec: BillReconciliationRecord, sent = true, silent = false) => {
    const { key, stamp } = markCustomerReminderSent(rec, sent);
    setLocalCustomerSentOverrides((prev) => ({ ...prev, [key]: stamp }));
    if (!silent) {
      const label = rec.customerName || rec.receiptNumber || 'Tamu';
      onFeedback(
        sent
          ? `"${label}" ditandai: Pengingat WA Tamu Terkirim.`
          : `"${label}" dikembalikan ke: Belum Kirim WA Tamu.`
      );
    }
  };

  // Unified filter + sort pipeline matching BookingOperationsTable
  const {
    isGroupedMode,
    todayList,
    tomorrowList,
    next14List,
    unifiedFilteredList,
    visibleItems,
    visiblePaxTotal,
  } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const targetVendor = vendorFilter.trim().toLowerCase();

    // Grouped H-0 / H-1 / H+2..H+14 mode applies when quickSchedule is upcoming14 and no specific date pickers are set
    const grouped = quickSchedule === 'upcoming14' && !tripDateFilter && !bookingDateFilter;

    const matched: Array<{ record: BillReconciliationRecord; diff: number }> = [];

    for (const rec of activeRecords) {
      const tripIso = normalizeIsoDate(rec.tripDate);
      const endIso = normalizeIsoDate(rec.tripEndDate);
      const bookingIso = formatLocalIsoDate(getBookingTimestampMs(rec));
      const diff = getTripDayDiffFromToday(rec.tripDate);
      const isVendorSent = isVendorBriefingSent(rec, localVendorSentOverrides);
      const isCustSent = isCustomerReminderSent(rec, localCustomerSentOverrides);
      const isRescheduled = rec.bookingStatus === 'rescheduled' || Boolean(rec.rescheduleFromDate);
      const hasPhone = Boolean(normalizeWhatsAppPhone(resolveCustomerPhone(rec)));

      // Status filter
      if (statusFilter === 'vendor_sent' && !isVendorSent) continue;
      if (statusFilter === 'vendor_unsent' && isVendorSent) continue;
      if (statusFilter === 'customer_sent' && !isCustSent) continue;
      if (statusFilter === 'customer_unsent' && isCustSent) continue;
      if (statusFilter === 'dp' && rec.customerPaidOff) continue;
      if (statusFilter === 'paid' && !rec.customerPaidOff) continue;
      if (statusFilter === 'rescheduled' && !isRescheduled) continue;
      if (statusFilter === 'missing_phone' && hasPhone) continue;

      // Schedule / date range filter
      if (tripDateFilter) {
        if (tripIso !== tripDateFilter && endIso !== tripDateFilter) continue;
      } else if (bookingDateFilter) {
        // Specific booking date overrides 14-day window
      } else if (quickSchedule === 'upcoming14') {
        if (diff === null || diff < 0 || diff > 14) continue;
      } else if (quickSchedule === 'trip_today') {
        if (tripIso !== todayIso) continue;
      } else if (quickSchedule === 'trip_tomorrow') {
        if (tripIso !== tomorrowIso) continue;
      } else if (quickSchedule === 'trip_next7') {
        if (!tripIso || tripIso < todayIso || tripIso > next7Iso) continue;
      } else if (quickSchedule === 'trip_this_month') {
        if (!tripIso || !tripIso.startsWith(currentMonthPrefix)) continue;
      } else if (quickSchedule === 'booked_today') {
        if (bookingIso !== todayIso) continue;
      }
      // 'all_active' includes every non-cancelled booking

      if (bookingDateFilter && bookingIso !== bookingDateFilter) continue;

      // Start city filter
      if (startFilter !== 'all') {
        const recStart = extractStartCityLabel(rec.tripOrigin, rec.title);
        if (recStart !== startFilter) continue;
      }

      // Package category filter
      if (packageFilter !== 'all') {
        if (extractPackageCategoryKey(rec.title) !== packageFilter) continue;
      }

      // Session filter (Sunrise / Panorama)
      if (sessionFilter !== 'all') {
        if (extractTripSessionType(rec.tripTime, rec.title) !== sessionFilter) continue;
      }

      // Vendor filter (owner unlocked)
      if (isOwnerUnlocked && vendorFilter !== 'all') {
        const cleanVendor = (rec.vendorName || '').trim();
        if (vendorFilter === '__unassigned__') {
          if (cleanVendor) continue;
        } else if (cleanVendor.toLowerCase() !== targetVendor) {
          continue;
        }
      }

      // Free-text search
      if (q) {
        const formattedTripDate = formatPaidOffDateLabel(rec.tripDate);
        const formattedBookingDate = formatPaidOffDateLabel(bookingIso);
        const startLabel = extractStartCityLabel(rec.tripOrigin, rec.title);
        const hay = (
          isOwnerUnlocked
            ? `${rec.customerName} ${rec.customerPhone} ${rec.receiptNumber} ${rec.publicInvoiceCode} ${rec.title} ${rec.tripOrigin} ${startLabel} ${rec.vendorName} ${rec.tripDate} ${formattedTripDate} ${bookingIso} ${formattedBookingDate} ${rec.notes}`
            : `${rec.customerName} ${rec.customerPhone} ${rec.receiptNumber} ${rec.publicInvoiceCode} ${rec.title} ${rec.tripOrigin} ${startLabel} ${rec.tripDate} ${formattedTripDate} ${bookingIso} ${formattedBookingDate} ${rec.notes}`
        ).toLowerCase();
        if (!hay.includes(q)) continue;
      }

      matched.push({ record: rec, diff: diff ?? 999 });
    }

    const comparator = (
      a: { record: BillReconciliationRecord; diff: number },
      b: { record: BillReconciliationRecord; diff: number }
    ) => {
      if (sortBy === 'booking_newest') {
        const d = getBookingTimestampMs(b.record) - getBookingTimestampMs(a.record);
        if (d !== 0) return d;
        return (b.record.updatedAtMs || 0) - (a.record.updatedAtMs || 0);
      }
      if (sortBy === 'booking_oldest') {
        const d = getBookingTimestampMs(a.record) - getBookingTimestampMs(b.record);
        if (d !== 0) return d;
        return (a.record.updatedAtMs || 0) - (b.record.updatedAtMs || 0);
      }
      const aTrip = normalizeIsoDate(a.record.tripDate);
      const bTrip = normalizeIsoDate(b.record.tripDate);
      if (sortBy === 'trip_upcoming') {
        const aUp = Boolean(aTrip && aTrip >= todayIso);
        const bUp = Boolean(bTrip && bTrip >= todayIso);
        if (aUp && !bUp) return -1;
        if (!aUp && bUp) return 1;
        if (aTrip && bTrip) {
          const cmp = aUp ? aTrip.localeCompare(bTrip) : bTrip.localeCompare(aTrip);
          if (cmp !== 0) return cmp;
        }
        return getBookingTimestampMs(b.record) - getBookingTimestampMs(a.record);
      }
      if (aTrip && !bTrip) return -1;
      if (!aTrip && bTrip) return 1;
      if (aTrip && bTrip) {
        const cmp =
          sortBy === 'trip_newest' ? bTrip.localeCompare(aTrip) : aTrip.localeCompare(bTrip);
        if (cmp !== 0) return cmp;
      }
      return getBookingTimestampMs(b.record) - getBookingTimestampMs(a.record);
    };

    matched.sort(comparator);

    const today: Array<{ record: BillReconciliationRecord; diff: number }> = [];
    const tomorrow: Array<{ record: BillReconciliationRecord; diff: number }> = [];
    const next14: Array<{ record: BillReconciliationRecord; diff: number }> = [];

    if (grouped) {
      for (const item of matched) {
        if (item.diff === 0) today.push(item);
        else if (item.diff === 1) tomorrow.push(item);
        else next14.push(item);
      }
    }

    let paxSum = 0;
    for (const item of matched) {
      paxSum += Math.max(1, Number(item.record.paxCount) || 1);
    }

    return {
      isGroupedMode: grouped,
      todayList: today,
      tomorrowList: tomorrow,
      next14List: next14,
      unifiedFilteredList: matched,
      visibleItems: matched,
      visiblePaxTotal: paxSum,
    };
  }, [
    activeRecords,
    searchQuery,
    tripDateFilter,
    bookingDateFilter,
    quickSchedule,
    startFilter,
    packageFilter,
    sessionFilter,
    vendorFilter,
    statusFilter,
    sortBy,
    isOwnerUnlocked,
    localVendorSentOverrides,
    localCustomerSentOverrides,
    todayIso,
    tomorrowIso,
    next7Iso,
    currentMonthPrefix,
  ]);

  const handleCopyDispatchManifest = async () => {
    if (visibleItems.length === 0) return;
    const headerTitle = tripDateFilter
      ? `Tanggal Sunrise ${formatPaidOffDateLabel(tripDateFilter) || tripDateFilter}`
      : bookingDateFilter
      ? `Tanggal Booking ${formatPaidOffDateLabel(bookingDateFilter) || bookingDateFilter}`
      : quickSchedule === 'trip_today'
      ? `Keberangkatan Hari Ini (${formatPaidOffDateLabel(todayIso)})`
      : quickSchedule === 'trip_tomorrow'
      ? `Keberangkatan Besok H-1 (${formatPaidOffDateLabel(tomorrowIso)})`
      : quickSchedule === 'trip_next7'
      ? 'Jadwal 7 Hari Ke Depan'
      : quickSchedule === 'trip_this_month'
      ? 'Jadwal Bulan Ini'
      : quickSchedule === 'booked_today'
      ? `Booking Masuk Hari Ini (${formatPaidOffDateLabel(todayIso)})`
      : quickSchedule === 'all_active'
      ? 'Seluruh Jadwal Aktif'
      : 'Jadwal H-0 s/d H+14';

    const lines: string[] = [
      `*MANIFEST OPERASIONAL WISATABROMO.CO*`,
      `${headerTitle}${startFilter !== 'all' ? ` · Start ${startFilter}` : ''}`,
      `Total: *${visibleItems.length} Trip · ${visiblePaxTotal} Pax*`,
      '',
    ];

    visibleItems.forEach(({ record }, idx) => {
      const { pelunasanLapangan, isFullTransferToUs } = computeVendorSettlementNumbers(record);
      const isPaid = record.customerPaidOff || isFullTransferToUs || pelunasanLapangan <= 0;
      const startCity = extractStartCityLabel(record.tripOrigin, record.title);
      const session =
        extractTripSessionType(record.tripTime, record.title) === 'panorama'
          ? 'Panorama'
          : 'Sunrise';
      const waPhone = resolveCustomerPhone(record) || '-';
      const extras = extractVendorBriefingExtras(record);
      lines.push(
        `${idx + 1}. *${record.customerName || 'Tamu'}* (${record.paxCount || 1} Pax${
          extras.jeepCount > 1
            ? `, ${extras.jeepCount} ${extras.isLongJeep ? 'Long Jeep' : 'Jeep'}`
            : ''
        }) — Start ${startCity} (${session})`
      );
      lines.push(
        `   Tgl: ${formatPaidOffDateLabel(record.tripDate) || record.tripDate || '-'} · Jam: ${
          record.tripTime || '23:00'
        }`
      );
      lines.push(`   Paket: ${record.title || '-'}`);
      lines.push(`   Dokumentasi: ${extras.dokumentasiLabel} · WNI/WNA: ${extras.wniWnaLabel}`);
      lines.push(`   Jemput: ${record.tripOrigin || '-'} · WA: ${waPhone}`);
      if (isOwnerUnlocked) {
        lines.push(`   Vendor: ${record.vendorName || 'Belum diisi'}`);
      }
      lines.push(
        `   Tagihan: ${isPaid ? 'LUNAS AGEN' : `Sisa Lapangan ${formatRupiah(pelunasanLapangan)}`}`
      );
    });

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedManifest(true);
      setTimeout(() => setCopiedManifest(false), 2200);
      onFeedback(
        `Manifest WA (${visibleItems.length} trip · ${visiblePaxTotal} pax) berhasil disalin.`
      );
    } catch {
      onFeedback('Gagal menyalin manifest ke clipboard.');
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
    setBulkCalProgress({ current: 0, total: quickCounts.activeWithDate });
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
    const isSentToVendor = isVendorBriefingSent(rec, localVendorSentOverrides);
    const isSentToCustomer = isCustomerReminderSent(rec, localCustomerSentOverrides);
    const customerWaUrl = buildCustomerReminderWaUrl(rec, customerDigits);
    const vendorWaUrl = buildVendorBriefingWaUrl(rec, vendorDigits);
    const isSyncingCal = syncingCalId === rec.id;
    const startCity = extractStartCityLabel(rec.tripOrigin, rec.title);
    const sessionLabel =
      extractTripSessionType(rec.tripTime, rec.title) === 'panorama' ? 'Panorama' : 'Sunrise';
    const bookingIso = formatLocalIsoDate(getBookingTimestampMs(rec));
    const extras = extractVendorBriefingExtras(rec);

    const dayBadge =
      diff === 0
        ? { text: 'H-0 · Hari Ini', cls: 'bg-red-50 text-red-700 border-red-200' }
        : diff === 1
        ? { text: 'H-1 · Besok', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
        : diff > 1 && diff < 999
        ? { text: `H+${diff}`, cls: 'bg-sky-50 text-sky-800 border-sky-200' }
        : diff < 0
        ? { text: `Lewat ${Math.abs(diff)}h`, cls: 'bg-slate-100 text-slate-600 border-slate-200' }
        : { text: 'Tanpa Tgl', cls: 'bg-slate-100 text-slate-600 border-slate-200' };

    return (
      <div
        key={rec.id}
        className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300/90 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="space-y-2 min-w-0 flex-1">
          {/* Primary Heading + Key State */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${dayBadge.cls}`}
            >
              {dayBadge.text}
            </span>
            <span className="text-sm font-bold text-slate-900">
              {rec.customerName || 'Customer WisataBromo.co'}
            </span>
            {isPaidOff ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Lunas
              </span>
            ) : (
              <span className="text-[11px] font-bold text-amber-700 font-mono tabular-nums">
                Sisa {formatRupiah(pelunasanLapangan)}
              </span>
            )}
            {rec.bookingStatus === 'rescheduled' && (
              <span className="text-[11px] font-semibold text-sky-700">· Rescheduled</span>
            )}
          </div>

          {/* Package Title & Clean Unboxed Inline Metadata */}
          <div className="text-xs font-medium text-slate-700 leading-snug">
            {rec.title || '-'}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-600">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
              <CalendarDays className="w-3.5 h-3.5 text-[#0996F5]" />
              {formatPaidOffDateLabel(rec.tripDate) || rec.tripDate || '-'}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              {rec.tripTime || '23:00'} ({sessionLabel})
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-semibold text-slate-800">Start {startCity}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="tabular-nums">
              {rec.paxCount || 1} Pax
              {extras.jeepCount > 1
                ? ` (${extras.jeepCount} ${extras.isLongJeep ? 'Long Jeep' : 'Jeep'})`
                : ''}
            </span>
            {extras.hasDocumentation && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-violet-800 text-[10.5px] font-bold">
                <Camera className="w-3 h-3 text-violet-600 shrink-0" />
                <span>Dokumentasi: {extras.dokumentasiLabel}</span>
              </span>
            )}
            {extras.hasWna && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold">
                {extras.wniWnaLabel}
              </span>
            )}
            {extras.picnicAddonPax > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold">
                Add-on Piknik ({extras.picnicAddonPax} Pax)
              </span>
            )}
            {bookingIso && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-slate-500">
                  Booking {formatPaidOffDateLabel(bookingIso)}
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {rec.receiptNumber || rec.publicInvoiceCode || '-'}
            </span>
          </div>

          {/* Secondary Line: Pickup, Phone, Vendor, Delivery Checkboxes */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-slate-600 pt-0.5">
            <span className="inline-flex items-center gap-1 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate max-w-[260px]">{rec.tripOrigin || 'Kota Malang'}</span>
            </span>

            {customerDigits ? (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600">
                <Phone className="w-3 h-3 text-emerald-600 shrink-0" />
                {resolvedCustomerWa}
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-amber-700">
                No. WA tamu belum diisi
              </span>
            )}

            {isOwnerUnlocked && (
              <span className="inline-flex items-center gap-1 text-slate-700">
                <Truck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  {rec.vendorName || 'Vendor belum diisi'}
                  {vendorContact ? (
                    <span className="ml-1 font-mono text-[10.5px] text-emerald-700">
                      ({vendorContact.phoneDisplay})
                    </span>
                  ) : null}
                </span>
              </span>
            )}
          </div>

          {/* Interactive Tracking Toggles (WA Tamu & WA Vendor) */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleCustomerSentMark(rec, !isSentToCustomer)}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                isSentToCustomer
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
              title={
                isSentToCustomer
                  ? 'Klik untuk kembalikan ke Belum WA Tamu'
                  : 'Klik untuk tandai WA Tamu sudah terkirim'
              }
            >
              {isSentToCustomer ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <MessageCircle className="w-3 h-3 text-slate-400" />
              )}
              <span>{isSentToCustomer ? 'WA Tamu Terkirim' : 'Belum WA Tamu'}</span>
            </button>

            {isOwnerUnlocked ? (
              <button
                type="button"
                onClick={() => void handleVendorSentMark(rec, !isSentToVendor)}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                  isSentToVendor
                    ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
                title={
                  isSentToVendor
                    ? 'Klik untuk kembalikan ke Belum Kirim Vendor'
                    : 'Klik untuk tandai Sudah Kirim ke Vendor'
                }
              >
                {isSentToVendor ? (
                  <Send className="w-3 h-3 text-teal-600" />
                ) : (
                  <Truck className="w-3 h-3 text-slate-400" />
                )}
                <span>{isSentToVendor ? 'Sudah Kirim Vendor' : 'Belum Kirim Vendor'}</span>
              </button>
            ) : (
              <span className="text-[11px] font-medium text-slate-500">
                {isSentToVendor ? '· Vendor sudah dikonfirmasi' : '· Menunggu kirim vendor'}
              </span>
            )}
          </div>
        </div>

        {/* Right: Primary Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {customerDigits ? (
            <a
              href={customerWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => handleCustomerSentMark(rec, true, true)}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-semibold text-white whitespace-nowrap transition-colors ${
                isSentToCustomer
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
              title={`Kirim pengingat WA ke ${resolvedCustomerWa}`}
            >
              {isSentToCustomer ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isSentToCustomer ? 'WA Customer ✓' : 'WA Customer'}</span>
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
                onClick={() => void handleVendorSentMark(rec, true)}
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
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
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
    items: Array<{ record: BillReconciliationRecord; diff: number }>,
    emptyText: string,
    accentClass = 'text-slate-900'
  ) => {
    const sectionPax = items.reduce((acc, it) => acc + Math.max(1, Number(it.record.paxCount) || 1), 0);
    return (
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className={`text-sm font-extrabold ${accentClass}`}>{title}</h3>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {items.length} trip · {sectionPax} pax
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-4 py-6 text-center text-xs text-slate-500">
            {emptyText}
          </div>
        ) : (
          <div className="space-y-2.5">{items.map((item) => renderTripCard(item.record, item.diff))}</div>
        )}
      </section>
    );
  };

  const unifiedSectionTitle = tripDateFilter
    ? `Jadwal Sunrise / Trip: ${formatPaidOffDateLabel(tripDateFilter) || tripDateFilter}`
    : bookingDateFilter
    ? `Jadwal Booking Masuk: ${formatPaidOffDateLabel(bookingDateFilter) || bookingDateFilter}`
    : quickSchedule === 'trip_today'
    ? `Berangkat Hari Ini (${formatPaidOffDateLabel(todayIso)})`
    : quickSchedule === 'trip_tomorrow'
    ? `Berangkat Besok H-1 (${formatPaidOffDateLabel(tomorrowIso)})`
    : quickSchedule === 'trip_next7'
    ? 'Jadwal 7 Hari Ke Depan'
    : quickSchedule === 'trip_this_month'
    ? 'Jadwal Trip Bulan Ini'
    : quickSchedule === 'booked_today'
    ? `Booking Masuk Hari Ini (${formatPaidOffDateLabel(todayIso)})`
    : 'Seluruh Jadwal Trip Aktif';

  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setQuickSchedule('trip_today');
            setTripDateFilter('');
            setBookingDateFilter('');
          }}
          className={`text-left bg-white border rounded-2xl p-4 transition-colors cursor-pointer ${
            quickSchedule === 'trip_today'
              ? 'border-red-400 ring-1 ring-red-200'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-semibold text-red-600">H-0 · Hari Ini</div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {quickCounts.tripToday}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Trip berangkat hari ini</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickSchedule('trip_tomorrow');
            setTripDateFilter('');
            setBookingDateFilter('');
          }}
          className={`text-left bg-white border rounded-2xl p-4 transition-colors cursor-pointer ${
            quickSchedule === 'trip_tomorrow'
              ? 'border-amber-400 ring-1 ring-amber-200'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-semibold text-amber-700">H-1 · Besok</div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {quickCounts.tripTomorrow}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Prioritas pengingat WA</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickSchedule('upcoming14');
            setTripDateFilter('');
            setBookingDateFilter('');
          }}
          className={`text-left bg-white border rounded-2xl p-4 transition-colors cursor-pointer ${
            quickSchedule === 'upcoming14' && !tripDateFilter && !bookingDateFilter
              ? 'border-[#0996F5] ring-1 ring-sky-200'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-semibold text-sky-700">14 Hari Ke Depan</div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {quickCounts.upcoming14}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Total H-0 s/d H+14</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter(isOwnerUnlocked ? 'vendor_unsent' : 'customer_unsent');
          }}
          className={`text-left bg-white border rounded-2xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'vendor_unsent' || statusFilter === 'customer_unsent'
              ? 'border-slate-900 ring-1 ring-slate-200'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-semibold text-slate-600">
            {isOwnerUnlocked ? 'Belum Kirim Vendor' : 'Belum WA Tamu'}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {isOwnerUnlocked ? statusCounts.vendorUnsent : statusCounts.customerUnsent}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {statusCounts.customerUnsent} belum WA tamu
          </div>
        </button>
      </div>

      {/* Unified Filter & Toolbar Panel (Full Parity with Admin Kwitansi) */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-600">
            <BellRing className="w-4 h-4 text-[#0996F5] shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-slate-900">
                Pengingat WA &amp; Operasional Keberangkatan
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isOwnerUnlocked
                  ? 'Filter lengkap sesuai Kwitansi, kirim WA 1-klik ke Tamu & Vendor, salin Manifest WA, dan sinkron Google Calendar.'
                  : 'Filter lengkap sesuai Kwitansi, kirim pengingat WA tamu 1-klik, salin Manifest WA, dan sinkron Google Calendar.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyDispatchManifest()}
              disabled={visibleItems.length === 0}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 text-xs font-semibold text-slate-800 whitespace-nowrap cursor-pointer transition-colors"
              title="Salin ringkasan jadwal terfilter siap tempel ke grup WA tim"
            >
              {copiedManifest ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <ClipboardList className="w-3.5 h-3.5 text-[#0996F5]" />
              )}
              <span>{copiedManifest ? 'Manifest Tersalin' : 'Salin Manifest WA'}</span>
            </button>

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
                <span>Hubungkan Calendar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowBulkCalConfirm(true)}
              disabled={isBulkSyncingCal || quickCounts.activeWithDate === 0}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
            >
              {isBulkSyncingCal ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
              ) : (
                <CalendarPlus className="w-3.5 h-3.5 text-sky-300" />
              )}
              <span>
                {isBulkSyncingCal && bulkCalProgress
                  ? `Sync (${bulkCalProgress.current}/${bulkCalProgress.total})...`
                  : `Sinkron Calendar (${quickCounts.activeWithDate})`}
              </span>
            </button>
          </div>
        </div>

        {/* Quick Schedule Presets */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'upcoming14', label: `H-0 s/d H+14 (${quickCounts.upcoming14})` },
              {
                id: 'trip_today',
                label: `Hari Ini (${quickCounts.tripToday})`,
                urgent: quickCounts.tripToday > 0,
              },
              {
                id: 'trip_tomorrow',
                label: `Besok H-1 (${quickCounts.tripTomorrow})`,
                urgent: quickCounts.tripTomorrow > 0,
              },
              { id: 'trip_next7', label: `7 Hari (${quickCounts.tripNext7})` },
              { id: 'trip_this_month', label: `Bulan Ini (${quickCounts.tripThisMonth})` },
              {
                id: 'booked_today',
                label: `Booking Hari Ini (${quickCounts.bookedToday})`,
                accent: quickCounts.bookedToday > 0,
              },
              { id: 'all_active', label: `Semua Aktif (${activeRecords.length})` },
            ] as Array<{
              id: ReminderQuickPreset;
              label: string;
              urgent?: boolean;
              accent?: boolean;
            }>
          ).map((preset) => {
            const active = quickSchedule === preset.id && !tripDateFilter && !bookingDateFilter;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setQuickSchedule(preset.id);
                  setTripDateFilter('');
                  setBookingDateFilter('');
                }}
                className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer truncate ${
                  active
                    ? 'bg-[#071A2B] border-[#071A2B] text-white'
                    : preset.urgent
                    ? 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                    : preset.accent
                    ? 'bg-sky-50 border-sky-200 text-sky-900 hover:bg-sky-100'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Row 1: Search + Tgl Sunrise/Trip + Tgl Booking */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-6">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Pencarian Cepat
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isOwnerUnlocked
                    ? 'Cari nama tamu, WA, no. kwitansi, paket, lokasi, vendor...'
                    : 'Cari nama tamu, WA, no. kwitansi, paket, lokasi...'
                }
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-6 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1 truncate">
                Tgl Sunrise / Trip
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-[#0996F5] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={tripDateFilter}
                  onChange={(e) => setTripDateFilter(e.target.value)}
                  aria-label="Filter tanggal keberangkatan atau sunrise"
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-6 text-xs text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors"
                />
                {tripDateFilter && (
                  <button
                    type="button"
                    onClick={() => setTripDateFilter('')}
                    aria-label="Hapus tanggal sunrise"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded bg-white text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1 truncate">
                Tgl Booking
              </label>
              <div className="relative">
                <CalendarClock className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={bookingDateFilter}
                  onChange={(e) => setBookingDateFilter(e.target.value)}
                  aria-label="Filter tanggal booking"
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-6 text-xs text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors"
                />
                {bookingDateFilter && (
                  <button
                    type="button"
                    onClick={() => setBookingDateFilter('')}
                    aria-label="Hapus tanggal booking"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded bg-white text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: Start, Jenis Paket, Sesi, Vendor (Owner), Urutkan */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          <div className={isOwnerUnlocked ? 'lg:col-span-3' : 'lg:col-span-3'}>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Keberangkatan / Start
            </label>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-[#0996F5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={startFilter}
                onChange={(e) => setStartFilter(e.target.value)}
                aria-label="Filter keberangkatan start"
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="all">Semua Start ({activeRecords.length})</option>
                {startFilterOptions.map((opt) => (
                  <option key={opt.label} value={opt.label}>
                    Start {opt.label} ({opt.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={isOwnerUnlocked ? 'lg:col-span-2' : 'lg:col-span-3'}>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Jenis Paket
            </label>
            <div className="relative">
              <Compass className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={packageFilter}
                onChange={(e) => setPackageFilter(e.target.value as 'all' | PackageCategoryFilterKey)}
                aria-label="Filter jenis paket"
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="all">Semua Paket ({activeRecords.length})</option>
                {packageFilterOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Sesi Trip</label>
            <div className="relative">
              <Sun className="w-3.5 h-3.5 text-amber-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value as SessionFilterOption)}
                aria-label="Filter sesi sunrise atau panorama"
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="all">Semua Sesi ({activeRecords.length})</option>
                <option value="sunrise">Sunrise ({sessionCounts.sunrise})</option>
                <option value="panorama">Panorama ({sessionCounts.panorama})</option>
              </select>
            </div>
          </div>

          {isOwnerUnlocked && (
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Vendor / Armada
              </label>
              <div className="relative">
                <Truck className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={vendorFilter}
                  onChange={(e) => setVendorFilter(e.target.value)}
                  aria-label="Filter nama vendor"
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
                >
                  <option value="all">Semua Vendor ({activeRecords.length})</option>
                  <option value="__unassigned__">
                    Belum Diisi ({vendorFilterOptions.unassignedCount})
                  </option>
                  {vendorFilterOptions.list.map((v) => (
                    <option key={v.label} value={v.label}>
                      {v.label} ({v.count})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className={isOwnerUnlocked ? 'lg:col-span-3' : 'lg:col-span-4'}>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Urutkan Daftar
            </label>
            <div className="relative">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ReminderSortOption)}
                aria-label="Urutkan daftar pengingat"
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-semibold text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="booking_newest">Urutkan: Booking Terbaru</option>
                <option value="booking_oldest">Urutkan: Booking Terlama</option>
                <option value="trip_upcoming">Urutkan: Keberangkatan / Sunrise Terdekat</option>
                <option value="trip_newest">Urutkan: Keberangkatan / Sunrise Terbaru</option>
                <option value="trip_oldest">Urutkan: Keberangkatan / Sunrise Terlama</option>
              </select>
            </div>
          </div>
        </div>

        {/* Row 3: Status Tabs + Live Summary & Reset */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
          <div className="grid grid-cols-2 sm:inline-flex sm:flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-1">
            {(
              [
                { id: 'all', label: `Semua (${statusCounts.all})` },
                ...(isOwnerUnlocked
                  ? [
                      {
                        id: 'vendor_unsent' as const,
                        label: `Belum Kirim Vendor (${statusCounts.vendorUnsent})`,
                        highlight: statusCounts.vendorUnsent > 0,
                      },
                      {
                        id: 'vendor_sent' as const,
                        label: `Sudah Kirim Vendor (${statusCounts.vendorSent})`,
                        tone: 'emerald' as const,
                      },
                    ]
                  : []),
                {
                  id: 'customer_unsent',
                  label: `Belum WA Tamu (${statusCounts.customerUnsent})`,
                  highlight: statusCounts.customerUnsent > 0,
                },
                {
                  id: 'customer_sent',
                  label: `Sudah WA Tamu (${statusCounts.customerSent})`,
                  tone: 'emerald' as const,
                },
                { id: 'dp', label: `DP (${statusCounts.dp})` },
                { id: 'paid', label: `Lunas (${statusCounts.paid})` },
                { id: 'rescheduled', label: `Reschedule (${statusCounts.rescheduled})` },
                ...(statusCounts.missingPhone > 0
                  ? [
                      {
                        id: 'missing_phone' as const,
                        label: `WA Kosong (${statusCounts.missingPhone})`,
                        highlight: true,
                      },
                    ]
                  : []),
              ] as Array<{
                id: ReminderStatusFilter;
                label: string;
                highlight?: boolean;
                tone?: 'emerald';
              }>
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`h-8 sm:h-7 px-2.5 rounded-lg text-[11px] font-semibold truncate transition-colors cursor-pointer ${
                    active
                      ? opt.tone === 'emerald'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80'
                      : opt.tone === 'emerald'
                      ? 'text-emerald-700 hover:bg-emerald-50'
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

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 tabular-nums">
              <Users className="w-3.5 h-3.5 text-[#0996F5]" />
              <span>
                {visibleItems.length} Trip · {visiblePaxTotal} Pax
              </span>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Filter</span>
              </button>
            )}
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

      {/* Grouped Urgent Sections (Default) or Unified Filtered View */}
      {isGroupedMode ? (
        <div className="space-y-6">
          {renderSection(
            'Berangkat Hari Ini (H-0)',
            'Pastikan driver sudah siaga di titik penjemputan & tamu menerima info final.',
            todayList,
            'Tidak ada jadwal trip berangkat hari ini yang cocok dengan filter.',
            'text-red-700'
          )}

          {renderSection(
            'Berangkat Besok (H-1)',
            'Kirim pengingat jadwal jemput, status pelunasan, dan briefing armada ke vendor.',
            tomorrowList,
            'Tidak ada jadwal trip berangkat besok yang cocok dengan filter.',
            'text-amber-800'
          )}

          {renderSection(
            'Jadwal 14 Hari Ke Depan (H+2 s/d H+14)',
            isOwnerUnlocked
              ? 'Pantau kesiapan armada, vendor, dan konfirmasi pelunasan.'
              : 'Pantau jadwal keberangkatan tamu dan konfirmasi pelunasan.',
            next14List,
            'Belum ada jadwal trip aktif dalam 14 hari ke depan yang cocok dengan filter.',
            'text-sky-800'
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {renderSection(
            unifiedSectionTitle,
            'Menampilkan seluruh trip aktif sesuai filter & urutan yang dipilih.',
            unifiedFilteredList,
            'Tidak ada jadwal trip yang cocok dengan filter saat ini.',
            'text-slate-900'
          )}
        </div>
      )}

      {/* Owner-Only 11-Vendor WhatsApp Quick Directory */}
      {isOwnerUnlocked && (
        <VendorWaDirectoryCard
          defaultOpen={false}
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
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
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
                <strong className="text-slate-900">{quickCounts.activeWithDate} trip aktif</strong>{' '}
                ke Google Calendar utama akun admin Anda tanpa membuat duplikat.
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkCalConfirm(false)}
                disabled={isBulkSyncingCal}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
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
      {waPreviewModal &&
        (() => {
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
                      {mode === 'vendor'
                        ? 'Kirim Format WA Vendor'
                        : 'Kirim Pengingat WA Customer'}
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

                  {mode === 'vendor' && isOwnerUnlocked ? (
                    <div className="space-y-2.5">
                      <label className="block text-xs font-semibold text-slate-700">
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
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                      <span className="text-xs font-semibold text-slate-700">
                        Pratinjau Pesan WhatsApp
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            messageText,
                            mode === 'vendor' ? 'WA Vendor' : 'WA Customer'
                          )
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
                      if (mode === 'customer') {
                        if (targetDigits && manualPhoneInput.trim()) {
                          void updateBookingCustomerPhone(record.id, manualPhoneInput.trim());
                        }
                        handleCustomerSentMark(record, true, true);
                      }
                      if (mode === 'vendor') {
                        void handleVendorSentMark(record, true, selectedVendorName);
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
