import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Download,
  HelpCircle,
  Layers,
  List,
  Loader2,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Sun,
  Truck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  BillReconciliationRecord,
  OFFICIAL_START_CITIES,
  PACKAGE_CATEGORY_OPTIONS,
  type PackageCategoryFilterKey,
  computeVendorSettlementNumbers,
  extractPackageCategoryKey,
  extractStartCityLabel,
  extractTripSessionType,
  formatLocalIsoDate,
  formatPaidOffDateLabel,
  getBookingTimestampMs,
  getKnownVendorNames,
  getSuggestedVendorsForStartCity,
  getTodayIsoDate,
  isMissingVendorInfo,
  setVendorSettlement,
  setVendorSettlementBatch,
  updateBookingVendorInfo,
  updateBookingVendorInfoBatch,
} from '../../services/billSyncService';
import { addDaysToIsoDate, normalizeIsoDate } from '../../services/googleWorkspaceService';
import {
  buildVendorSettlementWaUrl,
  findVendorContact,
} from '../../data/vendorDirectory';
import { formatRupiah } from '../../utils/kwitansiExport';
import { VendorWaDirectoryCard } from './VendorWaDirectoryCard';

interface VendorSettlementTabProps {
  records: BillReconciliationRecord[];
  isOwnerUnlocked?: boolean;
  onFeedback: (msg: string) => void;
}

type SettlementQuickPreset =
  | 'all'
  | 'trip_today'
  | 'trip_tomorrow'
  | 'trip_next7'
  | 'trip_this_month'
  | 'booked_today';

type SettlementSortOption =
  | 'booking_newest'
  | 'booking_oldest'
  | 'trip_upcoming'
  | 'trip_newest'
  | 'trip_oldest'
  | 'sisa_highest'
  | 'margin_highest';

type SettlementStatusFilter =
  | 'all'
  | 'missing_vendor'
  | 'unsettled'
  | 'settled'
  | 'dp_onsite'
  | 'full_to_us'
  | 'commission_back';

type SessionFilterOption = 'all' | 'sunrise' | 'panorama';
type LayoutMode = 'grouped' | 'flat';

interface DraftVendorEdit {
  vendorName: string;
  vendorLumpSum: number;
  customMode?: boolean;
}

interface EnrichedSettlementItem {
  record: BillReconciliationRecord;
  calc: ReturnType<typeof computeVendorSettlementNumbers>;
  startCity: string;
  packageKey: PackageCategoryFilterKey;
  session: 'sunrise' | 'panorama';
  bookingIso: string;
  tripIso: string;
  marginVal: number;
  marginPct: number;
  missingVendor: boolean;
}

interface VendorGroup {
  vendorKey: string;
  vendorLabel: string;
  items: EnrichedSettlementItem[];
  totalPax: number;
  totalHargaJual: number;
  totalHargaVendor: number;
  totalMargin: number;
  marginPricedCount: number;
  totalPelunasanLapangan: number;
  totalSisaBayarVendor: number;
  unsettledSisaBayarVendor: number;
  unsettledIds: string[];
  settledCount: number;
}

function parseDigitsToInt(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

function csvEscape(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatSignedSisa(amount: number): string {
  if (amount > 0) return formatRupiah(amount);
  if (amount < 0) return `-${formatRupiah(Math.abs(amount))}`;
  return formatRupiah(0);
}

export const VendorSettlementTab: React.FC<VendorSettlementTabProps> = ({
  records,
  isOwnerUnlocked = false,
  onFeedback,
}) => {
  // Full filter & sort parity with Admin Kwitansi
  const [searchQuery, setSearchQuery] = useState('');
  const [tripDateFilter, setTripDateFilter] = useState('');
  const [bookingDateFilter, setBookingDateFilter] = useState('');
  const [quickSchedule, setQuickSchedule] = useState<SettlementQuickPreset>('all');
  const [startFilter, setStartFilter] = useState('all');
  const [packageFilter, setPackageFilter] = useState<'all' | PackageCategoryFilterKey>('all');
  const [sessionFilter, setSessionFilter] = useState<SessionFilterOption>('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SettlementSortOption>('booking_newest');
  const [filterStatus, setFilterStatus] = useState<SettlementStatusFilter>('all');

  // Workbench UI states
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grouped');
  const [quickInputMode, setQuickInputMode] = useState(false);
  const [editingRowIds, setEditingRowIds] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, DraftVendorEdit>>({});
  const [collapsedVendors, setCollapsedVendors] = useState<Record<string, boolean>>({});
  const [showFormulaInfo, setShowFormulaInfo] = useState(false);

  // Async action states
  const [busyRecordIds, setBusyRecordIds] = useState<Record<string, boolean>>({});
  const [savingRowIds, setSavingRowIds] = useState<Record<string, boolean>>({});
  const [isBatchSavingDrafts, setIsBatchSavingDrafts] = useState(false);
  const [busyVendorKey, setBusyVendorKey] = useState<string | null>(null);
  const [copiedVendorKey, setCopiedVendorKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeRecords = useMemo(
    () => records.filter((r) => r.bookingStatus !== 'cancelled'),
    [records]
  );

  const todayIso = getTodayIsoDate();
  const tomorrowIso = useMemo(() => addDaysToIsoDate(todayIso, 1), [todayIso]);
  const next7Iso = useMemo(() => addDaysToIsoDate(todayIso, 7), [todayIso]);
  const currentMonthPrefix = todayIso.slice(0, 7);

  const knownVendors = useMemo(() => getKnownVendorNames(records), [records]);

  // Historical smart price lookup (matches most recent priced trip with same package + start + pax, or package + start)
  const historicalPriceHints = useMemo(() => {
    const exactMap = new Map<string, { price: number; vendorName: string }>();
    const looseMap = new Map<string, { price: number; vendorName: string }>();

    const sortedByLatest = [...activeRecords].sort(
      (a, b) => getBookingTimestampMs(b) - getBookingTimestampMs(a)
    );

    for (const r of sortedByLatest) {
      const cost = Math.round(Number(r.vendorLumpSum || r.totalVendor || 0));
      if (cost <= 0) continue;
      const start = extractStartCityLabel(r.tripOrigin, r.title);
      const pkg = extractPackageCategoryKey(r.title);
      const pax = Math.max(1, Number(r.paxCount) || 1);
      const exactKey = `${pkg}|${start}|${pax}`;
      const looseKey = `${pkg}|${start}`;
      if (!exactMap.has(exactKey)) {
        exactMap.set(exactKey, { price: cost, vendorName: (r.vendorName || '').trim() });
      }
      if (!looseMap.has(looseKey)) {
        looseMap.set(looseKey, { price: cost, vendorName: (r.vendorName || '').trim() });
      }
    }

    return { exactMap, looseMap };
  }, [activeRecords]);

  const getPriceHintForRecord = (
    item: Pick<EnrichedSettlementItem, 'packageKey' | 'startCity' | 'record'>
  ): { price: number; vendorName: string; exact: boolean } | null => {
    const pax = Math.max(1, Number(item.record.paxCount) || 1);
    const exact = historicalPriceHints.exactMap.get(`${item.packageKey}|${item.startCity}|${pax}`);
    if (exact) return { ...exact, exact: true };
    const loose = historicalPriceHints.looseMap.get(`${item.packageKey}|${item.startCity}`);
    if (loose) return { ...loose, exact: false };
    return null;
  };

  // Option lists with live counts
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

  const quickScheduleCounts = useMemo(() => {
    let tripToday = 0;
    let tripTomorrow = 0;
    let tripNext7 = 0;
    let tripThisMonth = 0;
    let bookedToday = 0;
    for (const r of activeRecords) {
      const bookingIso = formatLocalIsoDate(getBookingTimestampMs(r));
      if (bookingIso === todayIso) bookedToday += 1;

      const tripIso = normalizeIsoDate(r.tripDate);
      if (!tripIso) continue;
      if (tripIso === todayIso) tripToday += 1;
      if (tripIso === tomorrowIso) tripTomorrow += 1;
      if (tripIso >= todayIso && tripIso <= next7Iso) tripNext7 += 1;
      if (tripIso.startsWith(currentMonthPrefix)) tripThisMonth += 1;
    }
    return { tripToday, tripTomorrow, tripNext7, tripThisMonth, bookedToday };
  }, [activeRecords, todayIso, tomorrowIso, next7Iso, currentMonthPrefix]);

  // Global status tab counters
  const statusTabCounts = useMemo(() => {
    let missingVendor = 0;
    let unsettled = 0;
    let settled = 0;
    let dpOnsite = 0;
    let fullToUs = 0;
    let commissionBack = 0;
    for (const r of activeRecords) {
      const calc = computeVendorSettlementNumbers(r);
      if (isMissingVendorInfo(r)) missingVendor += 1;
      if (r.vendorSettled) settled += 1;
      else unsettled += 1;
      if (calc.isFullTransferToUs) fullToUs += 1;
      else dpOnsite += 1;
      if (calc.sisaBayarVendor < 0) commissionBack += 1;
    }
    return {
      all: activeRecords.length,
      missingVendor,
      unsettled,
      settled,
      dpOnsite,
      fullToUs,
      commissionBack,
    };
  }, [activeRecords]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      tripDateFilter ||
      bookingDateFilter ||
      quickSchedule !== 'all' ||
      startFilter !== 'all' ||
      packageFilter !== 'all' ||
      sessionFilter !== 'all' ||
      vendorFilter !== 'all' ||
      filterStatus !== 'all' ||
      sortBy !== 'booking_newest'
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setTripDateFilter('');
    setBookingDateFilter('');
    setQuickSchedule('all');
    setStartFilter('all');
    setPackageFilter('all');
    setSessionFilter('all');
    setVendorFilter('all');
    setFilterStatus('all');
    setSortBy('booking_newest');
  };

  // Filtered + Enriched items
  const filteredItems = useMemo<EnrichedSettlementItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const targetVendor = vendorFilter.trim().toLowerCase();
    const result: EnrichedSettlementItem[] = [];

    for (const rec of activeRecords) {
      const calc = computeVendorSettlementNumbers(rec);
      const missingVendor = isMissingVendorInfo(rec);
      const startCity = extractStartCityLabel(rec.tripOrigin, rec.title);
      const packageKey = extractPackageCategoryKey(rec.title);
      const session = extractTripSessionType(rec.tripTime, rec.title);
      const tripIso = normalizeIsoDate(rec.tripDate);
      const endIso = normalizeIsoDate(rec.tripEndDate);
      const bookingIso = formatLocalIsoDate(getBookingTimestampMs(rec));
      const rawVendor = (rec.vendorName || '').trim();

      if (filterStatus === 'missing_vendor' && !missingVendor) continue;
      if (filterStatus === 'unsettled' && rec.vendorSettled) continue;
      if (filterStatus === 'settled' && !rec.vendorSettled) continue;
      if (filterStatus === 'dp_onsite' && calc.isFullTransferToUs) continue;
      if (filterStatus === 'full_to_us' && !calc.isFullTransferToUs) continue;
      if (filterStatus === 'commission_back' && calc.sisaBayarVendor >= 0) continue;

      if (quickSchedule === 'trip_today' && tripIso !== todayIso) continue;
      if (quickSchedule === 'trip_tomorrow' && tripIso !== tomorrowIso) continue;
      if (quickSchedule === 'trip_next7' && (!tripIso || tripIso < todayIso || tripIso > next7Iso))
        continue;
      if (
        quickSchedule === 'trip_this_month' &&
        (!tripIso || !tripIso.startsWith(currentMonthPrefix))
      )
        continue;
      if (quickSchedule === 'booked_today' && bookingIso !== todayIso) continue;

      if (tripDateFilter && tripIso !== tripDateFilter && endIso !== tripDateFilter) continue;
      if (bookingDateFilter && bookingIso !== bookingDateFilter) continue;

      if (startFilter !== 'all' && startCity !== startFilter) continue;
      if (packageFilter !== 'all' && packageKey !== packageFilter) continue;
      if (sessionFilter !== 'all' && session !== sessionFilter) continue;

      if (vendorFilter === '__unassigned__') {
        if (rawVendor) continue;
      } else if (vendorFilter !== 'all') {
        if (rawVendor.toLowerCase() !== targetVendor) continue;
      }

      if (q) {
        const formattedTripDate = formatPaidOffDateLabel(rec.tripDate);
        const formattedBookingDate = formatPaidOffDateLabel(bookingIso);
        const vendorLabel = rawVendor || 'tanpa vendor belum diisi';
        const hay = `${vendorLabel} ${rec.customerName} ${rec.customerPhone} ${rec.receiptNumber} ${rec.publicInvoiceCode} ${rec.title} ${rec.tripOrigin} ${startCity} ${rec.tripDate} ${formattedTripDate} ${bookingIso} ${formattedBookingDate} ${rec.notes}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const hargaJual = Number(rec.totalCustomer) || 0;
      const marginVal = missingVendor ? 0 : hargaJual - calc.hargaVendor;
      const marginPct =
        !missingVendor && hargaJual > 0 ? Math.round((marginVal / hargaJual) * 100) : 0;

      result.push({
        record: rec,
        calc,
        startCity,
        packageKey,
        session,
        bookingIso,
        tripIso: tripIso || '',
        marginVal,
        marginPct,
        missingVendor,
      });
    }

    result.sort((a, b) => {
      if (sortBy === 'booking_newest') {
        const diff = getBookingTimestampMs(b.record) - getBookingTimestampMs(a.record);
        if (diff !== 0) return diff;
        return (b.record.updatedAtMs || 0) - (a.record.updatedAtMs || 0);
      }
      if (sortBy === 'booking_oldest') {
        const diff = getBookingTimestampMs(a.record) - getBookingTimestampMs(b.record);
        if (diff !== 0) return diff;
        return (a.record.updatedAtMs || 0) - (b.record.updatedAtMs || 0);
      }
      if (sortBy === 'sisa_highest') {
        const diff = Math.abs(b.calc.sisaBayarVendor) - Math.abs(a.calc.sisaBayarVendor);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'margin_highest') {
        const diff = b.marginVal - a.marginVal;
        if (diff !== 0) return diff;
      }
      const aTrip = a.tripIso;
      const bTrip = b.tripIso;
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
    });

    return result;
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
    filterStatus,
    sortBy,
    todayIso,
    tomorrowIso,
    next7Iso,
    currentMonthPrefix,
  ]);

  // Dynamic KPI summary computed from CURRENTLY FILTERED items!
  const filteredSummary = useMemo(() => {
    let totalPax = 0;
    let totalHargaJual = 0;
    let totalHargaVendor = 0;
    let totalMargin = 0;
    let totalJualPriced = 0;
    let countMarginPriced = 0;
    let totalBelumDisetor = 0;
    let totalSudahDisetor = 0;
    let countBelum = 0;
    let countSudah = 0;
    let countMissingVendor = 0;

    for (const item of filteredItems) {
      const r = item.record;
      totalPax += Math.max(1, Number(r.paxCount) || 1);
      const hargaJual = Number(r.totalCustomer) || 0;
      totalHargaJual += hargaJual;
      totalHargaVendor += item.calc.hargaVendor;
      if (item.missingVendor) {
        countMissingVendor += 1;
      } else {
        totalMargin += hargaJual - item.calc.hargaVendor;
        totalJualPriced += hargaJual;
        countMarginPriced += 1;
      }
      if (r.vendorSettled) {
        totalSudahDisetor += item.calc.sisaBayarVendor;
        countSudah += 1;
      } else {
        totalBelumDisetor += item.calc.sisaBayarVendor;
        countBelum += 1;
      }
    }

    const avgMarginPct =
      totalJualPriced > 0 ? Math.round((totalMargin / totalJualPriced) * 100) : 0;
    const settledPct =
      filteredItems.length > 0 ? Math.round((countSudah / filteredItems.length) * 100) : 0;

    return {
      tripCount: filteredItems.length,
      totalPax,
      totalHargaJual,
      totalHargaVendor,
      totalMargin,
      avgMarginPct,
      countMarginPriced,
      totalBelumDisetor,
      totalSudahDisetor,
      countBelum,
      countSudah,
      countMissingVendor,
      settledPct,
    };
  }, [filteredItems]);

  // Group filtered items by vendor
  const vendorGroups = useMemo<VendorGroup[]>(() => {
    const map = new Map<string, VendorGroup>();
    for (const item of filteredItems) {
      const rawVendor = (item.record.vendorName || '').trim();
      const vendorLabel = rawVendor || 'Tanpa Vendor / Belum Diisi';
      const vendorKey = vendorLabel.toLowerCase();

      let group = map.get(vendorKey);
      if (!group) {
        group = {
          vendorKey,
          vendorLabel,
          items: [],
          totalPax: 0,
          totalHargaJual: 0,
          totalHargaVendor: 0,
          totalMargin: 0,
          marginPricedCount: 0,
          totalPelunasanLapangan: 0,
          totalSisaBayarVendor: 0,
          unsettledSisaBayarVendor: 0,
          unsettledIds: [],
          settledCount: 0,
        };
        map.set(vendorKey, group);
      }

      const hargaJual = Number(item.record.totalCustomer) || 0;
      group.items.push(item);
      group.totalPax += Math.max(1, Number(item.record.paxCount) || 1);
      group.totalHargaJual += hargaJual;
      group.totalHargaVendor += item.calc.hargaVendor;
      if (!item.missingVendor) {
        group.totalMargin += hargaJual - item.calc.hargaVendor;
        group.marginPricedCount += 1;
      }
      group.totalPelunasanLapangan += item.calc.pelunasanLapangan;
      group.totalSisaBayarVendor += item.calc.sisaBayarVendor;
      if (item.record.vendorSettled) {
        group.settledCount += 1;
      } else {
        group.unsettledIds.push(item.record.id);
        group.unsettledSisaBayarVendor += item.calc.sisaBayarVendor;
      }
    }

    const list = Array.from(map.values());
    list.sort((a, b) => {
      const aMissing = a.vendorKey === 'tanpa vendor / belum diisi' ? 1 : 0;
      const bMissing = b.vendorKey === 'tanpa vendor / belum diisi' ? 1 : 0;
      if (aMissing !== bMissing) return bMissing - aMissing;
      if (b.unsettledIds.length !== a.unsettledIds.length) {
        return b.unsettledIds.length - a.unsettledIds.length;
      }
      return a.vendorLabel.localeCompare(b.vendorLabel, 'id-ID');
    });
    return list;
  }, [filteredItems]);

  // Draft management for ultra-fast inline & batch editing
  const getInitialDraft = (rec: BillReconciliationRecord): DraftVendorEdit => ({
    vendorName: rec.vendorName || '',
    vendorLumpSum: Math.max(0, Math.round(Number(rec.vendorLumpSum || rec.totalVendor || 0))),
  });

  const getRowDraft = (rec: BillReconciliationRecord): DraftVendorEdit =>
    drafts[rec.id] ?? getInitialDraft(rec);

  const isRowDirty = (rec: BillReconciliationRecord): boolean => {
    const d = drafts[rec.id];
    if (!d) return false;
    const origName = (rec.vendorName || '').trim();
    const origPrice = Math.max(0, Math.round(Number(rec.vendorLumpSum || rec.totalVendor || 0)));
    return d.vendorName.trim() !== origName || d.vendorLumpSum !== origPrice;
  };

  const dirtyDraftEntries = useMemo(() => {
    const entries: Array<{
      record: BillReconciliationRecord;
      vendorName: string;
      vendorLumpSum: number;
    }> = [];
    for (const rec of activeRecords) {
      if (rec.status === 'finalized') continue;
      const d = drafts[rec.id];
      if (!d) continue;
      const origName = (rec.vendorName || '').trim();
      const origPrice = Math.max(0, Math.round(Number(rec.vendorLumpSum || rec.totalVendor || 0)));
      if (d.vendorName.trim() !== origName || d.vendorLumpSum !== origPrice) {
        entries.push({
          record: rec,
          vendorName: d.vendorName.trim(),
          vendorLumpSum: d.vendorLumpSum,
        });
      }
    }
    return entries;
  }, [activeRecords, drafts]);

  const updateDraft = (rec: BillReconciliationRecord, patch: Partial<DraftVendorEdit>) => {
    setDrafts((prev) => {
      const current = prev[rec.id] ?? getInitialDraft(rec);
      return {
        ...prev,
        [rec.id]: { ...current, ...patch },
      };
    });
  };

  const clearDraft = (recordId: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[recordId];
      return next;
    });
    setEditingRowIds((prev) => {
      const next = { ...prev };
      delete next[recordId];
      return next;
    });
  };

  const handleSaveSingleDraft = async (rec: BillReconciliationRecord) => {
    if (rec.status === 'finalized') return;
    const d = getRowDraft(rec);
    setActionError(null);
    setSavingRowIds((prev) => ({ ...prev, [rec.id]: true }));
    try {
      await updateBookingVendorInfo(rec, {
        vendorName: d.vendorName.trim(),
        vendorLumpSum: d.vendorLumpSum,
      });
      clearDraft(rec.id);
      onFeedback(
        `Vendor "${rec.customerName || rec.receiptNumber}" disimpan (${
          d.vendorName.trim() || 'Tanpa Vendor'
        } · ${formatRupiah(d.vendorLumpSum)}).`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menyimpan data vendor.');
    } finally {
      setSavingRowIds((prev) => ({ ...prev, [rec.id]: false }));
    }
  };

  const handleSaveAllDrafts = async () => {
    if (dirtyDraftEntries.length === 0) return;
    setActionError(null);
    setIsBatchSavingDrafts(true);
    try {
      const count = await updateBookingVendorInfoBatch(dirtyDraftEntries);
      setDrafts({});
      setEditingRowIds({});
      onFeedback(`${count} data vendor & harga setor berhasil disimpan sekaligus.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menyimpan batch harga vendor.');
    } finally {
      setIsBatchSavingDrafts(false);
    }
  };

  const handleToggleSettled = async (rec: BillReconciliationRecord, nextSettled: boolean) => {
    setActionError(null);
    setBusyRecordIds((prev) => ({ ...prev, [rec.id]: true }));
    try {
      await setVendorSettlement(rec.id, nextSettled);
      onFeedback(
        nextSettled
          ? `Setoran vendor untuk ${rec.customerName || rec.receiptNumber} ditandai sudah disetor.`
          : `Status setoran vendor ${rec.customerName || rec.receiptNumber} dikembalikan ke belum disetor.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal memperbarui status setoran vendor.');
    } finally {
      setBusyRecordIds((prev) => ({ ...prev, [rec.id]: false }));
    }
  };

  const handleSettleAllForVendor = async (group: VendorGroup) => {
    if (group.unsettledIds.length === 0) return;
    setActionError(null);
    setBusyVendorKey(group.vendorKey);
    try {
      await setVendorSettlementBatch(group.unsettledIds, true);
      onFeedback(
        `${group.unsettledIds.length} trip pada vendor "${group.vendorLabel}" ditandai sudah disetor.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menandai semua setoran vendor.');
    } finally {
      setBusyVendorKey(null);
    }
  };

  const handleCopyVendorRecap = async (group: VendorGroup) => {
    const unsettledLines = group.items
      .filter(({ record }) => !record.vendorSettled)
      .map(
        ({ record, calc, startCity }, idx) =>
          `${idx + 1}. ${formatPaidOffDateLabel(record.tripDate) || record.tripDate || '-'} · ${
            record.customerName || '-'
          } (${record.paxCount || 1} Pax · Start ${startCity})\n   Harga Vendor: ${formatRupiah(
            calc.hargaVendor
          )} | Lapangan: ${formatRupiah(calc.pelunasanLapangan)} | Sisa: ${formatSignedSisa(
            calc.sisaBayarVendor
          )}`
      );

    const lines = [
      `*REKAP SETORAN VENDOR — ${group.vendorLabel.toUpperCase()}*`,
      `Total Trip: ${group.items.length} trip (${group.totalPax} Pax) · ${group.settledCount} sudah disetor`,
      `Total Harga Vendor: ${formatRupiah(group.totalHargaVendor)}`,
      `Total Bayar Lapangan: ${formatRupiah(group.totalPelunasanLapangan)}`,
      group.unsettledSisaBayarVendor < 0
        ? `*Neto Komisi Kembali ke WisataBromo.co: ${formatRupiah(
            Math.abs(group.unsettledSisaBayarVendor)
          )}*`
        : `*Neto Sisa Transfer ke Vendor: ${formatRupiah(group.unsettledSisaBayarVendor)}*`,
      '',
      ...(unsettledLines.length > 0
        ? ['*Rincian Belum Disetor:*', ...unsettledLines]
        : ['Semua trip pada daftar filter ini sudah disetor.']),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedVendorKey(group.vendorKey);
      setTimeout(
        () => setCopiedVendorKey((prev) => (prev === group.vendorKey ? null : prev)),
        2000
      );
      onFeedback(`Rekap setoran "${group.vendorLabel}" berhasil disalin.`);
    } catch {
      onFeedback('Gagal menyalin rekap ke clipboard.');
    }
  };

  const handleExportCsv = () => {
    if (filteredItems.length === 0) return;
    const headers = [
      'Vendor',
      'Status Setor',
      'Tgl Disetor',
      'Tgl Sunrise/Trip',
      'Tgl Booking',
      'No Kwitansi',
      'Nama Customer',
      'Start',
      'Paket',
      'Sesi',
      'Pax',
      'Skema',
      'Harga Jual',
      'DP Dibayar',
      'Harga Vendor',
      'Margin',
      'Margin %',
      'Bayar Lapangan',
      'Sisa Bayar Vendor',
    ];
    const rows = filteredItems.map((item) => {
      const r = item.record;
      return [
        r.vendorName || 'Belum Diisi',
        r.vendorSettled ? 'Sudah Disetor' : 'Belum Disetor',
        r.vendorSettledAt || '',
        item.tripIso || r.tripDate || '',
        item.bookingIso || '',
        r.receiptNumber || r.publicInvoiceCode || '',
        r.customerName || '',
        item.startCity,
        r.title || '',
        item.session === 'panorama' ? 'Panorama' : 'Sunrise',
        r.paxCount || 1,
        item.calc.isFullTransferToUs ? 'Lunas Transfer Kita' : 'DP + Lapangan',
        Number(r.totalCustomer) || 0,
        Number(r.dpPaidAmount) || 0,
        item.calc.hargaVendor,
        item.missingVendor ? 0 : item.marginVal,
        item.missingVendor ? '' : `${item.marginPct}%`,
        item.calc.pelunasanLapangan,
        item.calc.sisaBayarVendor,
      ]
        .map(csvEscape)
        .join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-setor-vendor-${todayIso}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onFeedback(`Rekap CSV (${filteredItems.length} trip) berhasil diunduh.`);
  };

  const allGroupsCollapsed =
    vendorGroups.length > 0 && vendorGroups.every((g) => Boolean(collapsedVendors[g.vendorKey]));

  const toggleAllVendorGroups = () => {
    if (allGroupsCollapsed) {
      setCollapsedVendors({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of vendorGroups) next[g.vendorKey] = true;
      setCollapsedVendors(next);
    }
  };

  // Renders inline vendor + price editor (reused cleanly in both Desktop table and Mobile card!)
  const renderInlineEditorCells = (
    item: EnrichedSettlementItem,
    variant: 'desktop' | 'mobile'
  ) => {
    const rec = item.record;
    const draft = getRowDraft(rec);
    const dirty = isRowDirty(rec);
    const isSaving = Boolean(savingRowIds[rec.id]);
    const suggestedAreaVendors = getSuggestedVendorsForStartCity(item.startCity);
    const suggestedNamesLower = new Set(suggestedAreaVendors.map((v) => v.name.toLowerCase()));
    const otherKnownVendors = knownVendors.filter(
      (name) => !suggestedNamesLower.has(name.toLowerCase())
    );
    const isKnownValue =
      !draft.vendorName.trim() ||
      knownVendors.some((v) => v.toLowerCase() === draft.vendorName.trim().toLowerCase());
    const useCustomInput = Boolean(draft.customMode) || (!isKnownValue && Boolean(draft.vendorName.trim()));
    const priceHint = draft.vendorLumpSum <= 0 ? getPriceHintForRecord(item) : null;

    return (
      <div className={variant === 'desktop' ? 'space-y-1.5 min-w-[235px]' : 'space-y-2'}>
        {/* Vendor selector / custom text */}
        <div className="flex items-center gap-1.5">
          {useCustomInput ? (
            <div className="relative flex-1">
              <input
                type="text"
                value={draft.vendorName}
                onChange={(e) =>
                  updateDraft(rec, { vendorName: e.target.value, customMode: true })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveSingleDraft(rec);
                  }
                }}
                placeholder="Ketik nama vendor..."
                className="w-full h-8 rounded-lg border border-sky-300 bg-white px-2.5 pr-7 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => updateDraft(rec, { vendorName: '', customMode: false })}
                title="Kembali ke daftar vendor"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <select
              value={draft.vendorName}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  updateDraft(rec, { vendorName: '', customMode: true });
                } else {
                  updateDraft(rec, { vendorName: e.target.value, customMode: false });
                }
              }}
              aria-label="Pilih nama vendor"
              className={`flex-1 h-8 rounded-lg border bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0996F5] focus:outline-none cursor-pointer ${
                !draft.vendorName.trim() ? 'border-amber-300 bg-amber-50/40' : 'border-slate-300'
              }`}
            >
              <option value="">-- Pilih Vendor --</option>
              {suggestedAreaVendors.length > 0 && (
                <optgroup label={`Rekomendasi Start ${item.startCity}`}>
                  {suggestedAreaVendors.map((v) => (
                    <option key={v.id} value={v.name}>
                      ★ {v.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Semua Mitra & Vendor">
                {otherKnownVendors.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </optgroup>
              <option value="__custom__">+ Ketik Nama Vendor Baru...</option>
            </select>
          )}
        </div>

        {/* Price numeric input + Save button */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10.5px] font-semibold text-slate-400 pointer-events-none">
              Rp
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={draft.vendorLumpSum > 0 ? draft.vendorLumpSum.toLocaleString('id-ID') : ''}
              onChange={(e) =>
                updateDraft(rec, { vendorLumpSum: parseDigitsToInt(e.target.value) })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveSingleDraft(rec);
                }
              }}
              placeholder="Harga setor..."
              aria-label="Harga setor vendor"
              className={`w-full h-8 rounded-lg border bg-white pl-7 pr-2 text-xs font-mono font-bold text-right text-slate-900 placeholder:text-slate-400 placeholder:font-sans placeholder:font-normal focus:border-[#0996F5] focus:outline-none tabular-nums ${
                draft.vendorLumpSum <= 0 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-300'
              }`}
            />
          </div>

          <button
            type="button"
            onClick={() => void handleSaveSingleDraft(rec)}
            disabled={isSaving || (!dirty && !editingRowIds[rec.id])}
            title="Simpan vendor & harga baris ini (Enter)"
            className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
              dirty
                ? 'bg-[#071A2B] hover:bg-[#0f2c47] text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
            } disabled:opacity-50`}
          >
            {isSaving ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Check className="w-3 h-3 text-emerald-400" />
            )}
            <span>Simpan</span>
          </button>

          {!quickInputMode && editingRowIds[rec.id] && (
            <button
              type="button"
              onClick={() => clearDraft(rec.id)}
              disabled={isSaving}
              title="Batal edit"
              className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 1-Click Historical Price Auto-Fill Suggestion */}
        {priceHint && (
          <button
            type="button"
            onClick={() =>
              updateDraft(rec, {
                vendorLumpSum: priceHint.price,
                vendorName:
                  draft.vendorName.trim() ||
                  priceHint.vendorName ||
                  suggestedAreaVendors[0]?.name ||
                  '',
              })
            }
            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-sky-700 hover:text-sky-900 cursor-pointer transition-colors"
            title="Isi otomatis dari harga terakhir paket & start serupa"
          >
            <Sparkles className="w-3 h-3 text-[#0996F5] shrink-0" />
            <span className="truncate">
              Pakai terakhir: <strong className="font-mono">{formatRupiah(priceHint.price)}</strong>
              {priceHint.vendorName && !draft.vendorName.trim()
                ? ` (${priceHint.vendorName})`
                : ''}
            </span>
          </button>
        )}
      </div>
    );
  };

  // Compute live preview numbers when a row has an unsaved draft
  const getEffectiveItemCalc = (item: EnrichedSettlementItem) => {
    const rec = item.record;
    const d = drafts[rec.id];
    if (!d) {
      return {
        calc: item.calc,
        marginVal: item.marginVal,
        marginPct: item.marginPct,
        missingVendor: item.missingVendor,
        isPreview: false,
      };
    }
    const extraCost = Math.max(0, Math.round(Number(rec.extraCost) || 0));
    const totalVendor = Math.max(0, d.vendorLumpSum) + extraCost;
    const calc = computeVendorSettlementNumbers({
      ...rec,
      vendorMode: 'lump_sum',
      vendorLumpSum: Math.max(0, d.vendorLumpSum),
      totalVendor,
    });
    const missing = !d.vendorName.trim() || totalVendor <= 0;
    const hargaJual = Number(rec.totalCustomer) || 0;
    const marginVal = missing ? 0 : hargaJual - calc.hargaVendor;
    const marginPct = !missing && hargaJual > 0 ? Math.round((marginVal / hargaJual) * 100) : 0;
    return { calc, marginVal, marginPct, missingVendor: missing, isPreview: isRowDirty(rec) };
  };

  // Renders Desktop Table + Mobile Card list for a set of items (reused by both Grouped & Flat views)
  const renderItemsCollection = (items: EnrichedSettlementItem[], showVendorColInHeader = false) => (
    <>
      {/* Desktop High-Density Financial Grid (xl+) */}
      <div className="hidden xl:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/80 bg-slate-50/50 text-[11px] font-semibold text-slate-500">
              <th className="py-2.5 px-4 w-36">Setoran</th>
              <th className="py-2.5 px-3">Trip &amp; Customer</th>
              <th className="py-2.5 px-3 w-36">Skema</th>
              <th className="py-2.5 px-3 text-right w-32">Harga Jual</th>
              <th className="py-2.5 px-3 text-right w-64">
                {showVendorColInHeader ? 'Vendor & Harga Setor' : 'Vendor & Harga Setor'}
              </th>
              <th className="py-2.5 px-3 text-right w-32">Margin</th>
              <th className="py-2.5 px-3 text-right w-32">Bayar Lapangan</th>
              <th className="py-2.5 px-4 text-right w-36">Sisa Bayar Vendor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {items.map((item) => {
              const rec = item.record;
              const isBusy = Boolean(busyRecordIds[rec.id]);
              const isFinalized = rec.status === 'finalized';
              const isEditing =
                !isFinalized &&
                (quickInputMode || Boolean(editingRowIds[rec.id]) || Boolean(drafts[rec.id]));
              const eff = getEffectiveItemCalc(item);
              const isNegative = eff.calc.sisaBayarVendor < 0;
              const isPositive = eff.calc.sisaBayarVendor > 0;

              return (
                <tr
                  key={rec.id}
                  className={`transition-colors ${
                    eff.isPreview
                      ? 'bg-sky-50/50'
                      : rec.vendorSettled
                      ? 'bg-emerald-50/30'
                      : 'bg-white hover:bg-slate-50/70'
                  }`}
                >
                  {/* Setoran Checkbox */}
                  <td className="py-3 px-4 align-top">
                    <label className="inline-flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rec.vendorSettled}
                        disabled={isBusy}
                        onChange={(e) => void handleToggleSettled(rec, e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                      />
                      <div>
                        <div
                          className={`text-xs font-bold ${
                            rec.vendorSettled ? 'text-emerald-800' : 'text-slate-700'
                          }`}
                        >
                          {isBusy
                            ? 'Menyimpan...'
                            : rec.vendorSettled
                            ? 'Sudah Disetor'
                            : 'Belum Disetor'}
                        </div>
                        {rec.vendorSettled && rec.vendorSettledAt && (
                          <div className="text-[10.5px] text-emerald-700 mt-0.5">
                            {formatPaidOffDateLabel(rec.vendorSettledAt)}
                          </div>
                        )}
                      </div>
                    </label>
                  </td>

                  {/* Trip & Customer (Zero-Pill Clean Inline Metadata) */}
                  <td className="py-3 px-3 align-top">
                    <div className="font-bold text-slate-900 leading-snug">
                      {rec.customerName || '-'}
                    </div>
                    <div className="text-[11.5px] text-slate-600 mt-0.5 line-clamp-1">
                      {rec.title || '-'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="font-semibold text-slate-700">Start {item.startCity}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatPaidOffDateLabel(rec.tripDate) || rec.tripDate || '-'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.session === 'panorama' ? 'Panorama' : 'Sunrise'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{rec.paxCount || 1} Pax</span>
                      {item.bookingIso && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Book {item.bookingIso.slice(5)}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400">
                        {rec.receiptNumber || rec.publicInvoiceCode || '-'}
                      </span>
                    </div>
                  </td>

                  {/* Skema Pembayaran */}
                  <td className="py-3 px-3 align-top">
                    <div
                      className={`text-[11px] font-bold ${
                        eff.calc.isFullTransferToUs ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {eff.calc.isFullTransferToUs ? 'Lunas Transfer Kita' : 'DP + Lapangan'}
                    </div>
                    {rec.customerPaidOff && rec.paidOffMethod === 'cash_onsite_vendor' && (
                      <div className="text-[10.5px] text-emerald-700 mt-0.5">
                        Tunai ke Vendor
                      </div>
                    )}
                    {!eff.calc.isFullTransferToUs && (
                      <div className="text-[10.5px] text-slate-500 font-mono tabular-nums mt-0.5">
                        DP {formatRupiah(rec.dpPaidAmount)}
                      </div>
                    )}
                  </td>

                  {/* Harga Jual */}
                  <td className="py-3 px-3 align-top text-right font-mono font-semibold text-slate-900 tabular-nums">
                    {formatRupiah(rec.totalCustomer)}
                  </td>

                  {/* Vendor & Harga Setor (View or Direct Inline Input) */}
                  <td className="py-3 px-3 align-top text-right">
                    {isEditing ? (
                      renderInlineEditorCells(item, 'desktop')
                    ) : (
                      <div className="flex flex-col items-end">
                        <div
                          className={`font-mono font-bold tabular-nums ${
                            eff.calc.hargaVendor > 0 ? 'text-slate-900' : 'text-amber-700'
                          }`}
                        >
                          {formatRupiah(eff.calc.hargaVendor)}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[190px]">
                          {rec.vendorName || 'Vendor belum diisi'}
                        </div>
                        {!isFinalized ? (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingRowIds((prev) => ({ ...prev, [rec.id]: true }))
                            }
                            className={`mt-1.5 inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                              item.missingVendor
                                ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900'
                                : 'border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700'
                            }`}
                          >
                            <Pencil className="w-3 h-3" />
                            <span>{item.missingVendor ? 'Isi Harga' : 'Edit'}</span>
                          </button>
                        ) : (
                          <span className="mt-1 text-[10.5px] font-medium text-slate-400">
                            Finalized
                          </span>
                        )}
                      </div>
                    )}
                  </td>

                  {/* Margin / Keuntungan (Live preview!) */}
                  <td className="py-3 px-3 align-top text-right">
                    {eff.missingVendor ? (
                      <div>
                        <span className="font-mono text-slate-400">—</span>
                        <div className="text-[10.5px] text-amber-700 mt-0.5">Belum diisi</div>
                      </div>
                    ) : (
                      <div>
                        <div
                          className={`font-mono font-bold tabular-nums ${
                            eff.marginVal > 0
                              ? 'text-emerald-700'
                              : eff.marginVal < 0
                              ? 'text-red-600'
                              : 'text-slate-600'
                          }`}
                        >
                          {eff.marginVal > 0
                            ? `+${formatRupiah(eff.marginVal)}`
                            : formatSignedSisa(eff.marginVal)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
                          {eff.marginPct}%{eff.isPreview ? ' (draft)' : ''}
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Bayar Lapangan */}
                  <td className="py-3 px-3 align-top text-right font-mono font-semibold text-slate-700 tabular-nums">
                    {formatRupiah(eff.calc.pelunasanLapangan)}
                  </td>

                  {/* Sisa Bayar Vendor */}
                  <td className="py-3 px-4 align-top text-right">
                    <div
                      className={`font-mono font-extrabold tabular-nums ${
                        isNegative
                          ? 'text-emerald-700'
                          : isPositive
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {formatSignedSisa(eff.calc.sisaBayarVendor)}
                    </div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5">
                      {isNegative
                        ? 'Komisi kembali'
                        : isPositive
                        ? 'Transfer vendor'
                        : 'Impas'}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile & Tablet Clean Stacked Settlement Cards (<xl) */}
      <div className="xl:hidden divide-y divide-slate-200/80">
        {items.map((item) => {
          const rec = item.record;
          const isBusy = Boolean(busyRecordIds[rec.id]);
          const isFinalized = rec.status === 'finalized';
          const isEditing =
            !isFinalized &&
            (quickInputMode || Boolean(editingRowIds[rec.id]) || Boolean(drafts[rec.id]));
          const eff = getEffectiveItemCalc(item);
          const isNegative = eff.calc.sisaBayarVendor < 0;
          const isPositive = eff.calc.sisaBayarVendor > 0;

          return (
            <div
              key={rec.id}
              className={`p-4 space-y-3 transition-colors ${
                eff.isPreview
                  ? 'bg-sky-50/40'
                  : rec.vendorSettled
                  ? 'bg-emerald-50/25'
                  : 'bg-white'
              }`}
            >
              {/* Top Row: Customer + Setor Checkbox */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900 leading-snug">
                    {rec.customerName || '-'}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                    {rec.title || '-'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="font-semibold text-slate-700">Start {item.startCity}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatPaidOffDateLabel(rec.tripDate) || rec.tripDate || '-'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.session === 'panorama' ? 'Panorama' : 'Sunrise'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{rec.paxCount || 1} Pax</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                    <span
                      className={
                        eff.calc.isFullTransferToUs
                          ? 'font-semibold text-emerald-700'
                          : 'font-semibold text-amber-700'
                      }
                    >
                      {eff.calc.isFullTransferToUs ? 'Lunas Transfer Kita' : 'DP + Lapangan'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-400">
                      {rec.receiptNumber || rec.publicInvoiceCode || '-'}
                    </span>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 shrink-0 h-9 px-3 rounded-xl border border-slate-200 bg-white cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rec.vendorSettled}
                    disabled={isBusy}
                    onChange={(e) => void handleToggleSettled(rec, e.target.checked)}
                    className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                  />
                  <span
                    className={`text-xs font-bold whitespace-nowrap ${
                      rec.vendorSettled ? 'text-emerald-700' : 'text-slate-700'
                    }`}
                  >
                    {isBusy ? '...' : rec.vendorSettled ? 'Disetor' : 'Setor'}
                  </span>
                </label>
              </div>

              {/* 2x2 Financial Numbers Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                <div>
                  <div className="text-[10.5px] text-slate-500">Harga Jual</div>
                  <div className="text-xs font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatRupiah(rec.totalCustomer)}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-slate-500">Harga Vendor</div>
                  <div
                    className={`text-xs font-mono font-bold tabular-nums mt-0.5 ${
                      eff.calc.hargaVendor > 0 ? 'text-slate-900' : 'text-amber-700'
                    }`}
                  >
                    {formatRupiah(eff.calc.hargaVendor)}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-slate-500">Margin</div>
                  <div
                    className={`text-xs font-mono font-bold tabular-nums mt-0.5 ${
                      eff.missingVendor
                        ? 'text-amber-700'
                        : eff.marginVal < 0
                        ? 'text-red-600'
                        : 'text-emerald-700'
                    }`}
                  >
                    {eff.missingVendor
                      ? 'Belum diisi'
                      : `${
                          eff.marginVal > 0
                            ? `+${formatRupiah(eff.marginVal)}`
                            : formatSignedSisa(eff.marginVal)
                        } (${eff.marginPct}%)`}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-slate-500">
                    {isNegative ? 'Komisi Kembali' : 'Sisa Bayar Vendor'}
                  </div>
                  <div
                    className={`text-xs font-mono font-extrabold tabular-nums mt-0.5 ${
                      isNegative
                        ? 'text-emerald-700'
                        : isPositive
                        ? 'text-amber-700'
                        : 'text-slate-600'
                    }`}
                  >
                    {formatSignedSisa(eff.calc.sisaBayarVendor)}
                  </div>
                </div>
              </div>

              {/* Inline Vendor Editor or Edit Trigger */}
              {isEditing ? (
                <div className="pt-2 border-t border-slate-100">
                  {renderInlineEditorCells(item, 'mobile')}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-600 truncate">
                    Vendor:{' '}
                    <strong className="text-slate-900">
                      {rec.vendorName || 'Belum diisi'}
                    </strong>
                    {eff.calc.pelunasanLapangan > 0 && (
                      <span className="text-slate-500 font-mono tabular-nums">
                        {' '}
                        · Lapangan {formatRupiah(eff.calc.pelunasanLapangan)}
                      </span>
                    )}
                  </div>
                  {!isFinalized ? (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingRowIds((prev) => ({ ...prev, [rec.id]: true }))
                      }
                      className={`inline-flex items-center gap-1 h-8 px-3 rounded-lg border text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                        item.missingVendor
                          ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900'
                          : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{item.missingVendor ? 'Isi Harga' : 'Edit Vendor'}</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-400">Finalized</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <div className="space-y-5">
      {/* Dynamic Filtered KPI Strip (Updates Live With Active Filters!) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="text-xs text-slate-500">
            Ringkasan keuangan{' '}
            {hasActiveFilters ? (
              <strong className="text-slate-800">
                sesuai filter ({filteredSummary.tripCount} dari {activeRecords.length} trip aktif ·{' '}
                {filteredSummary.totalPax} Pax)
              </strong>
            ) : (
              <span>
                seluruh <strong className="text-slate-800">{activeRecords.length} trip aktif</strong>{' '}
                ({filteredSummary.totalPax} Pax)
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums">
            <span>Progres setoran:</span>
            <strong className="font-mono text-slate-900">{filteredSummary.settledPct}%</strong>
            <div className="w-24 h-1.5 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                style={{ width: `${filteredSummary.settledPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="text-xs font-semibold text-slate-500">Trip Terfilter</div>
            <div className="mt-1.5 text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
              {filteredSummary.tripCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {filteredSummary.countBelum} belum setor ·{' '}
              <span
                className={
                  filteredSummary.countMissingVendor > 0 ? 'font-semibold text-amber-700' : ''
                }
              >
                {filteredSummary.countMissingVendor} belum isi harga
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="text-xs font-semibold text-slate-500">Total Harga Vendor</div>
            <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-900 font-mono tabular-nums">
              {formatRupiah(filteredSummary.totalHargaVendor)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Omzet jual {formatRupiah(filteredSummary.totalHargaJual)}
            </div>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] col-span-2 md:col-span-1">
            <div className="text-xs font-semibold text-emerald-700">Keuntungan / Margin</div>
            <div
              className={`mt-1.5 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${
                filteredSummary.totalMargin < 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {filteredSummary.totalMargin > 0
                ? `+${formatRupiah(filteredSummary.totalMargin)}`
                : formatSignedSisa(filteredSummary.totalMargin)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {filteredSummary.countMarginPriced > 0
                ? `${filteredSummary.avgMarginPct}% rata-rata (${filteredSummary.countMarginPriced} trip)`
                : 'Belum ada harga vendor terisi'}
            </div>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="text-xs font-semibold text-amber-700">Sisa Belum Disetor</div>
            <div
              className={`mt-1.5 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${
                filteredSummary.totalBelumDisetor < 0 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {formatSignedSisa(filteredSummary.totalBelumDisetor)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {filteredSummary.totalBelumDisetor < 0
                ? 'Neto komisi kembali'
                : 'Neto transfer ke vendor'}
            </div>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="text-xs font-semibold text-slate-500">Sudah Disetor</div>
            <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-emerald-700 font-mono tabular-nums">
              {formatSignedSisa(filteredSummary.totalSudahDisetor)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {filteredSummary.countSudah} trip selesai setor
            </div>
          </div>
        </div>
      </div>

      {/* Workbench Control Center (Filters + Quick Input Mode + View Switcher + Export CSV) */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        {/* Top Action Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Setor Vendor &amp; Margin Operasional
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Aktifkan Mode Input Cepat untuk mengisi banyak vendor &amp; harga sekaligus tanpa buka-tutup form.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Quick Input Mode Toggle */}
            <button
              type="button"
              onClick={() => setQuickInputMode((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                quickInputMode
                  ? 'bg-[#071A2B] border-[#071A2B] text-white'
                  : 'bg-sky-50 border-sky-200 text-sky-900 hover:bg-sky-100'
              }`}
              title="Buka input langsung Vendor & Harga di seluruh baris agar pengisian jauh lebih cepat"
            >
              <Zap
                className={`w-3.5 h-3.5 ${quickInputMode ? 'text-amber-300' : 'text-[#0996F5]'}`}
              />
              <span>{quickInputMode ? 'Mode Input Cepat: Aktif' : 'Mode Input Cepat'}</span>
            </button>

            {/* Layout Mode Switcher: Grup per Vendor vs Daftar Urut */}
            <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
              <button
                type="button"
                onClick={() => setLayoutMode('grouped')}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  layoutMode === 'grouped'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Per Vendor</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('flat')}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  layoutMode === 'flat'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Daftar Urut</span>
              </button>
            </div>

            {/* Export CSV */}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredItems.length === 0}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
              title="Unduh tabel setoran terfilter ke format Excel / CSV"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Export CSV</span>
            </button>

            {/* Collapsible Formula Toggle */}
            <button
              type="button"
              onClick={() => setShowFormulaInfo((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                showFormulaInfo
                  ? 'border-sky-300 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
              }`}
              title="Lihat rumus perhitungan Margin & Sisa Bayar Vendor"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Rumus</span>
            </button>
          </div>
        </div>

        {/* Collapsible Formula Box */}
        {showFormulaInfo && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-2.5 text-[11.5px] text-slate-600 leading-relaxed">
            <strong className="text-slate-900">Rumus Setoran &amp; Margin:</strong>{' '}
            <span className="font-mono text-emerald-800 font-semibold">
              Margin = Harga Jual − Harga Vendor
            </span>
            . Jika lunas transfer ke rekening kita,{' '}
            <span className="font-mono text-slate-800">Bayar Lapangan = Rp 0</span> dan{' '}
            <span className="font-mono text-slate-800">Sisa Bayar = Harga Vendor</span>. Jika skema
            DP + Lapangan,{' '}
            <span className="font-mono text-slate-800">
              Sisa Bayar = Harga Vendor − Bayar Lapangan
            </span>{' '}
            (positif = transfer ke vendor, negatif = komisi kembali ke kita).
          </div>
        )}

        {/* Quick Schedule Presets */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `Semua Jadwal (${activeRecords.length})` },
              {
                id: 'trip_today',
                label: `Berangkat Hari Ini (${quickScheduleCounts.tripToday})`,
                urgent: quickScheduleCounts.tripToday > 0,
              },
              {
                id: 'trip_tomorrow',
                label: `Besok H-1 (${quickScheduleCounts.tripTomorrow})`,
                urgent: quickScheduleCounts.tripTomorrow > 0,
              },
              { id: 'trip_next7', label: `7 Hari Ke Depan (${quickScheduleCounts.tripNext7})` },
              { id: 'trip_this_month', label: `Bulan Ini (${quickScheduleCounts.tripThisMonth})` },
              {
                id: 'booked_today',
                label: `Booking Hari Ini (${quickScheduleCounts.bookedToday})`,
                accent: quickScheduleCounts.bookedToday > 0,
              },
            ] as Array<{
              id: SettlementQuickPreset;
              label: string;
              urgent?: boolean;
              accent?: boolean;
            }>
          ).map((preset) => {
            const active = quickSchedule === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setQuickSchedule(preset.id);
                  if (preset.id !== 'all') {
                    setTripDateFilter('');
                    setBookingDateFilter('');
                  }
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
                placeholder="Cari vendor, nama tamu, WA, no. kwitansi, paket, lokasi..."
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
                  onChange={(e) => {
                    setTripDateFilter(e.target.value);
                    if (e.target.value) setQuickSchedule('all');
                  }}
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
                  onChange={(e) => {
                    setBookingDateFilter(e.target.value);
                    if (e.target.value) setQuickSchedule('all');
                  }}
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

        {/* Row 2: Start, Jenis Paket, Sesi, Vendor, Urutkan */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-3">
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

          <div className="lg:col-span-2">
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

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Vendor / Armada
            </label>
            <div className="relative">
              <Truck className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
                aria-label="Filter berdasarkan vendor"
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

          <div className="lg:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Urutkan Daftar
            </label>
            <div className="relative">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SettlementSortOption)}
                aria-label="Urutkan daftar setoran vendor"
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-semibold text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="booking_newest">Urutkan: Booking Terbaru</option>
                <option value="booking_oldest">Urutkan: Booking Terlama</option>
                <option value="trip_upcoming">Urutkan: Keberangkatan / Sunrise Terdekat</option>
                <option value="trip_newest">Urutkan: Keberangkatan / Sunrise Terbaru</option>
                <option value="trip_oldest">Urutkan: Keberangkatan / Sunrise Terlama</option>
                <option value="sisa_highest">Urutkan: Sisa Bayar Terbesar</option>
                <option value="margin_highest">Urutkan: Margin Terbesar</option>
              </select>
            </div>
          </div>
        </div>

        {/* Row 3: Status Tabs + Collapse/Expand + Summary + Reset */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
          <div className="grid grid-cols-2 sm:inline-flex sm:flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-1">
            {(
              [
                { id: 'all', label: `Semua (${statusTabCounts.all})` },
                {
                  id: 'missing_vendor',
                  label: `Belum Isi Harga (${statusTabCounts.missingVendor})`,
                  highlight: statusTabCounts.missingVendor > 0,
                },
                { id: 'unsettled', label: `Belum Disetor (${statusTabCounts.unsettled})` },
                {
                  id: 'settled',
                  label: `Sudah Disetor (${statusTabCounts.settled})`,
                  tone: 'emerald' as const,
                },
                { id: 'dp_onsite', label: `DP + Lapangan (${statusTabCounts.dpOnsite})` },
                { id: 'full_to_us', label: `Lunas Transfer (${statusTabCounts.fullToUs})` },
                ...(statusTabCounts.commissionBack > 0
                  ? [
                      {
                        id: 'commission_back' as const,
                        label: `Komisi Kembali (${statusTabCounts.commissionBack})`,
                        tone: 'emerald' as const,
                      },
                    ]
                  : []),
              ] as Array<{
                id: SettlementStatusFilter;
                label: string;
                highlight?: boolean;
                tone?: 'emerald';
              }>
            ).map((tab) => {
              const active = filterStatus === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFilterStatus(tab.id);
                    if (tab.id === 'missing_vendor') {
                      setQuickInputMode(true);
                    }
                  }}
                  className={`h-8 sm:h-7 px-2.5 rounded-lg text-[11px] font-semibold truncate transition-colors cursor-pointer ${
                    active
                      ? tab.tone === 'emerald'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80'
                      : tab.tone === 'emerald'
                      ? 'text-emerald-700 hover:bg-emerald-50'
                      : tab.highlight
                      ? 'text-amber-800 hover:bg-amber-50'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
            {layoutMode === 'grouped' && vendorGroups.length > 1 && (
              <button
                type="button"
                onClick={toggleAllVendorGroups}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer transition-colors"
              >
                {allGroupsCollapsed ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>{allGroupsCollapsed ? 'Buka Semua Grup' : 'Ringkas Semua Grup'}</span>
              </button>
            )}

            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 tabular-nums">
              <Users className="w-3.5 h-3.5 text-[#0996F5]" />
              <span>
                {filteredSummary.tripCount} Trip · {filteredSummary.totalPax} Pax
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
      </div>

      {/* Dirty Drafts Batch Save Bar (Appears when 1+ rows have unsaved vendor/price edits) */}
      {dirtyDraftEntries.length > 0 && (
        <div className="sticky top-2 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#071A2B] text-white px-4 py-3 shadow-lg border border-slate-800">
          <div className="flex items-center gap-2.5 text-xs">
            <Save className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong className="font-mono tabular-nums">{dirtyDraftEntries.length} baris</strong>{' '}
              perubahan vendor &amp; harga belum disimpan.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDrafts({});
                setEditingRowIds({});
              }}
              disabled={isBatchSavingDrafts}
              className="h-8 px-3 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer transition-colors"
            >
              Batalkan
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAllDrafts()}
              disabled={isBatchSavingDrafts}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-xs font-bold text-slate-950 cursor-pointer transition-colors"
            >
              {isBatchSavingDrafts ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCheck className="w-3.5 h-3.5" />
              )}
              <span>
                {isBatchSavingDrafts
                  ? 'Menyimpan...'
                  : `Simpan Semua (${dirtyDraftEntries.length})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Main Content: Empty State, Grouped per Vendor, or Flat Chronological List */}
      {filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center">
          <Truck className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
          <div className="text-sm font-bold text-slate-800">
            Tidak ada data setoran vendor yang cocok
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Coba ubah atau reset filter di atas untuk melihat daftar transaksi aktif lainnya.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-3 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] text-xs font-semibold text-white cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Semua Filter</span>
            </button>
          )}
        </div>
      ) : layoutMode === 'flat' ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Urut Setoran Vendor ({filteredItems.length} trip)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Menampilkan seluruh trip sesuai urutan &amp; filter untuk pengisian cepat.
              </p>
            </div>
            <div className="text-xs text-slate-600 font-mono tabular-nums">
              Neto Belum Disetor:{' '}
              <strong
                className={
                  filteredSummary.totalBelumDisetor < 0
                    ? 'text-emerald-700'
                    : filteredSummary.totalBelumDisetor > 0
                    ? 'text-amber-700'
                    : 'text-slate-700'
                }
              >
                {formatSignedSisa(filteredSummary.totalBelumDisetor)}
              </strong>
            </div>
          </div>
          {renderItemsCollection(filteredItems, true)}
        </div>
      ) : (
        <div className="space-y-4">
          {vendorGroups.map((group) => {
            const isVendorBusy = busyVendorKey === group.vendorKey;
            const allSettled = group.unsettledIds.length === 0;
            const isCollapsed = Boolean(collapsedVendors[group.vendorKey]);
            const matchedVendor = findVendorContact(group.vendorLabel);
            const groupSettledPct =
              group.items.length > 0
                ? Math.round((group.settledCount / group.items.length) * 100)
                : 0;
            const isUnassignedGroup = group.vendorKey === 'tanpa vendor / belum diisi';

            const unsettledLines = group.items
              .filter(({ record }) => !record.vendorSettled)
              .map(
                ({ record, calc, startCity }) =>
                  `• ${record.tripDate || '-'} — ${record.customerName || '-'} (${
                    record.paxCount || 1
                  } Pax · Start ${startCity}): Sisa ${formatSignedSisa(calc.sisaBayarVendor)}`
              );
            const vendorSettlementWaUrl = buildVendorSettlementWaUrl({
              vendorLabel: group.vendorLabel,
              tripCount: group.items.length,
              unsettledCount: group.unsettledIds.length,
              unsettledSisaBayarLabel: formatRupiah(Math.abs(group.unsettledSisaBayarVendor)),
              isNegativeCommission: group.unsettledSisaBayarVendor < 0,
              tripLines: unsettledLines,
            });

            return (
              <div
                key={group.vendorKey}
                className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                {/* Vendor Group Header */}
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50/75 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedVendors((prev) => ({
                          ...prev,
                          [group.vendorKey]: !prev[group.vendorKey],
                        }))
                      }
                      aria-label={isCollapsed ? 'Buka rincian vendor' : 'Tutup rincian vendor'}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        isUnassignedGroup
                          ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                          : 'bg-[#071A2B] text-white hover:bg-[#0f2c47]'
                      }`}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4" />
                      ) : (
                        <Building2 className="w-4 h-4" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedVendors((prev) => ({
                              ...prev,
                              [group.vendorKey]: !prev[group.vendorKey],
                            }))
                          }
                          className="text-sm font-bold text-slate-900 hover:text-[#0996F5] truncate cursor-pointer transition-colors"
                        >
                          {group.vendorLabel}
                        </button>
                        {isOwnerUnlocked && matchedVendor && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700">
                            <Phone className="w-3 h-3" />
                            {matchedVendor.phoneDisplay}
                          </span>
                        )}
                        <span className="text-[11.5px] text-slate-500 tabular-nums">
                          {group.items.length} trip · {group.totalPax} pax · {group.settledCount}/
                          {group.items.length} selesai
                        </span>
                      </div>

                      {/* Slim Settlement Progress Bar + Unboxed Financial Metrics */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
                        <div className="inline-flex items-center gap-1.5">
                          <div className="w-16 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full transition-all"
                              style={{ width: `${groupSettledPct}%` }}
                            />
                          </div>
                          <span className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                            {groupSettledPct}%
                          </span>
                        </div>
                        <span>
                          Harga Vendor:{' '}
                          <strong className="font-mono text-slate-900 tabular-nums">
                            {formatRupiah(group.totalHargaVendor)}
                          </strong>
                        </span>
                        <span>
                          Margin:{' '}
                          {group.marginPricedCount > 0 ? (
                            <strong
                              className={`font-mono tabular-nums ${
                                group.totalMargin < 0 ? 'text-red-600' : 'text-emerald-700'
                              }`}
                            >
                              {group.totalMargin > 0
                                ? `+${formatRupiah(group.totalMargin)}`
                                : formatSignedSisa(group.totalMargin)}
                            </strong>
                          ) : (
                            <span className="text-slate-400">belum dihitung</span>
                          )}
                        </span>
                        <span>
                          Lapangan:{' '}
                          <strong className="font-mono text-slate-800 tabular-nums">
                            {formatRupiah(group.totalPelunasanLapangan)}
                          </strong>
                        </span>
                        <span>
                          Belum Disetor:{' '}
                          <strong
                            className={`font-mono tabular-nums ${
                              group.unsettledSisaBayarVendor < 0
                                ? 'text-emerald-700'
                                : group.unsettledSisaBayarVendor > 0
                                ? 'text-amber-700'
                                : 'text-slate-700'
                            }`}
                          >
                            {formatSignedSisa(group.unsettledSisaBayarVendor)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Vendor Group Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isUnassignedGroup && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyVendorRecap(group)}
                          className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer transition-colors"
                          title="Salin rekap rincian setoran ke clipboard"
                        >
                          {copiedVendorKey === group.vendorKey ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          <span>
                            {copiedVendorKey === group.vendorKey ? 'Tersalin' : 'Salin Rekap'}
                          </span>
                        </button>

                        {isOwnerUnlocked && (
                          <a
                            href={vendorSettlementWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 whitespace-nowrap transition-colors"
                            title={
                              matchedVendor
                                ? `Kirim rekap setoran ke WA ${matchedVendor.name} (${matchedVendor.phoneDisplay})`
                                : `Kirim rekap setoran ke WA ${group.vendorLabel}`
                            }
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WA Rekap</span>
                          </a>
                        )}
                      </>
                    )}

                    {allSettled ? (
                      <span className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-semibold whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Semua Disetor
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSettleAllForVendor(group)}
                        disabled={isVendorBusy}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
                      >
                        {isVendorBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        <span>
                          {isVendorBusy
                            ? 'Menyimpan...'
                            : `Tandai Disetor (${group.unsettledIds.length})`}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Vendor Trips Table / Mobile Cards */}
                {!isCollapsed && renderItemsCollection(group.items)}
              </div>
            );
          })}
        </div>
      )}

      {/* Owner-Only 11-Vendor WhatsApp Directory */}
      {isOwnerUnlocked && (
        <VendorWaDirectoryCard
          defaultOpen={false}
          subtitle="Daftar nomor WhatsApp resmi 11 mitra vendor Bromo untuk konfirmasi setoran & koordinasi armada."
        />
      )}
    </div>
  );
};
