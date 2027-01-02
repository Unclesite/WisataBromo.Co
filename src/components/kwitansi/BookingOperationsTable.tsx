import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  BellRing,
  Calendar,
  CalendarClock,
  CalendarPlus,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Compass,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  RotateCcw,
  Search,
  Send,
  Sun,
  Trash2,
  Truck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  BillReconciliationRecord,
  OFFICIAL_START_CITIES,
  PACKAGE_CATEGORY_OPTIONS,
  type PackageCategoryFilterKey,
  buildCanonicalPublicInvoiceUrl,
  buildCustomerDirectWaUrl,
  buildCustomerWhatsAppUrl,
  buildDocumentationDeliveryWaUrl,
  buildOperationalManifestText,
  buildVendorBriefingWaUrl,
  buildVendorUnsentReminderForOwnerText,
  computeVendorSettlementNumbers,
  deleteBookingFromBill,
  extractPackageCategoryKey,
  extractStartCityLabel,
  extractTripSessionType,
  extractVendorBriefingExtras,
  formatPaidOffDateLabel,
  getBookingDateInfo,
  getBookingTimestampMs,
  getDocumentationDoneAt,
  getDocumentationLink,
  getKnownVendorNames,
  getTodayIsoDate,
  getVendorBriefingSentAt,
  isDocumentationCompleted,
  isDocumentationDueVisible,
  isMissingVendorInfo,
  isVendorBriefingSent,
  markDocumentationCompleted,
  markVendorBriefingSent,
  normalizeWhatsAppPhone,
  resolveCustomerPhone,
} from '../../services/billSyncService';
import { findVendorContact } from '../../data/vendorDirectory';
import {
  addDaysToIsoDate,
  deleteTripFromGoogleCalendar,
  isWorkspaceAuthError,
  normalizeIsoDate,
  syncAllActiveTripsToGoogleCalendar,
  syncTripToGoogleCalendar,
} from '../../services/googleWorkspaceService';
import { formatRupiah } from '../../utils/kwitansiExport';
import {
  formatResolvedBookingDateTime,
  verifyDeleteBookingPassword,
} from '../../services/deletePasswordService';
import { BookingActionModalType } from './BookingActionModals';
import { InlineVendorEditBox } from './InlineVendorEditBox';

type OperationsSortOption =
  | 'booking_newest'
  | 'booking_oldest'
  | 'trip_upcoming'
  | 'trip_newest'
  | 'trip_oldest';
type OperationsStatusFilter =
  | 'all'
  | 'vendor_unsent'
  | 'vendor_sent'
  | 'doc_pending'
  | 'doc_done'
  | 'missing_vendor'
  | 'dp'
  | 'paid'
  | 'rescheduled'
  | 'cancelled';
type QuickSchedulePreset =
  | 'all'
  | 'trip_today'
  | 'trip_tomorrow'
  | 'trip_next7'
  | 'trip_this_month'
  | 'booked_today';
type SessionFilterOption = 'all' | 'sunrise' | 'panorama';

function formatLocalIsoDate(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatLocalBookingDateTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const datePart = d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart}, ${hh}:${mm}`;
}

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
  onRecordDeleted?: (recordId: string, receiptNumber?: string) => void;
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
  onRecordDeleted,
  onFeedback,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [tripDateFilter, setTripDateFilter] = useState('');
  const [bookingDateFilter, setBookingDateFilter] = useState('');
  const [quickSchedule, setQuickSchedule] = useState<QuickSchedulePreset>('all');
  const [startFilter, setStartFilter] = useState<string>('all');
  const [packageFilter, setPackageFilter] = useState<'all' | PackageCategoryFilterKey>('all');
  const [sessionFilter, setSessionFilter] = useState<SessionFilterOption>('all');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<OperationsSortOption>('booking_newest');
  const [statusFilter, setStatusFilter] = useState<OperationsStatusFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [revealedPhoneIds, setRevealedPhoneIds] = useState<Record<string, boolean>>({});
  const [localVendorSentOverrides, setLocalVendorSentOverrides] = useState<
    Record<string, string | null>
  >({});
  const [localDocStatusOverrides, setLocalDocStatusOverrides] = useState<
    Record<string, string | null>
  >({});
  const [localDocLinkOverrides, setLocalDocLinkOverrides] = useState<Record<string, string>>({});
  const [docModalTarget, setDocModalTarget] = useState<BillReconciliationRecord | null>(null);
  const [docModalDraftDone, setDocModalDraftDone] = useState(false);
  const [docModalDraftLink, setDocModalDraftLink] = useState('');
  const [isSavingDocModal, setIsSavingDocModal] = useState(false);
  const [copiedManifest, setCopiedManifest] = useState(false);
  const [copiedOwnerReminder, setCopiedOwnerReminder] = useState(false);

  // Immediately clear any revealed vendor phone numbers when Owner mode is locked
  useEffect(() => {
    if (!isOwnerUnlocked) {
      setRevealedPhoneIds({});
      setEditingVendorId(null);
    }
  }, [isOwnerUnlocked]);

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
      const verifyResult = await verifyDeleteBookingPassword(trimmed);
      if (!verifyResult.verified) {
        setDeleteError(verifyResult.message || 'Sandi verifikasi hapus salah.');
        return;
      }

      const targetId = deleteTarget.id;
      const targetReceipt = deleteTarget.receiptNumber;
      const targetSnapshot = deleteTarget;
      const deleteResult = await deleteBookingFromBill(targetSnapshot);
      const removedFromCalendar = workspaceAccessToken
        ? await deleteTripFromGoogleCalendar(targetSnapshot, workspaceAccessToken)
        : false;
      const label = targetSnapshot.receiptNumber || targetSnapshot.customerName || 'Transaksi';
      onRecordDeleted?.(targetId, targetReceipt);
      setDeleteTarget(null);
      setDeletePassword('');
      onFeedback(
        deleteResult.deletedFromAdminPortal
          ? `Transaksi "${label}" berhasil dihapus permanen dari Admin Kwitansi, Admin Portal${
              removedFromCalendar ? ', & Google Calendar' : ''
            }.`
          : `Transaksi "${label}" berhasil dihapus permanen dari Admin Kwitansi${
              removedFromCalendar ? ' & Google Calendar' : ''
            } (sinkron hapus Admin Portal aktif).`
      );
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Gagal menghapus transaksi dari database.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const knownVendors = useMemo(() => getKnownVendorNames(records), [records]);

  const vendorFilterOptions = useMemo(() => {
    const countMap = new Map<string, { label: string; count: number }>();
    let unassignedCount = 0;
    for (const v of knownVendors) {
      countMap.set(v.toLowerCase(), { label: v, count: 0 });
    }
    for (const r of records) {
      const clean = (r.vendorName || '').trim();
      if (!clean) {
        unassignedCount += 1;
        continue;
      }
      const key = clean.toLowerCase();
      const existing = countMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        countMap.set(key, { label: clean, count: 1 });
      }
    }
    const list = Array.from(countMap.values()).sort((a, b) => {
      if (b.count > 0 && a.count === 0) return 1;
      if (a.count > 0 && b.count === 0) return -1;
      return a.label.localeCompare(b.label, 'id-ID');
    });
    return { list, unassignedCount };
  }, [records, knownVendors]);

  const todayIso = getTodayIsoDate();
  const tomorrowIso = useMemo(() => addDaysToIsoDate(todayIso, 1), [todayIso]);
  const next7Iso = useMemo(() => addDaysToIsoDate(todayIso, 7), [todayIso]);
  const currentMonthPrefix = todayIso.slice(0, 7);

  const startFilterOptions = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const city of OFFICIAL_START_CITIES) {
      countMap.set(city, 0);
    }
    for (const r of records) {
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
  }, [records]);

  const packageFilterOptions = useMemo(() => {
    const countsByPkg = new Map<PackageCategoryFilterKey, number>();
    for (const r of records) {
      const key = extractPackageCategoryKey(r.title);
      countsByPkg.set(key, (countsByPkg.get(key) || 0) + 1);
    }
    return PACKAGE_CATEGORY_OPTIONS.map((opt) => ({
      ...opt,
      count: countsByPkg.get(opt.id) || 0,
    }));
  }, [records]);

  const sessionCounts = useMemo(() => {
    let sunrise = 0;
    let panorama = 0;
    for (const r of records) {
      if (extractTripSessionType(r.tripTime, r.title) === 'panorama') panorama += 1;
      else sunrise += 1;
    }
    return { sunrise, panorama };
  }, [records]);

  const quickScheduleCounts = useMemo(() => {
    let tripToday = 0;
    let tripTodayPax = 0;
    let tripTomorrow = 0;
    let tripTomorrowPax = 0;
    let tripNext7 = 0;
    let tripThisMonth = 0;
    let bookedToday = 0;
    for (const r of records) {
      const bookingIso = formatLocalIsoDate(getBookingTimestampMs(r));
      if (bookingIso === todayIso) bookedToday += 1;

      if (r.bookingStatus === 'cancelled') continue;
      const tripIso = normalizeIsoDate(r.tripDate);
      if (!tripIso) continue;
      const pax = Math.max(1, Number(r.paxCount) || 1);
      if (tripIso === todayIso) {
        tripToday += 1;
        tripTodayPax += pax;
      }
      if (tripIso === tomorrowIso) {
        tripTomorrow += 1;
        tripTomorrowPax += pax;
      }
      if (tripIso >= todayIso && tripIso <= next7Iso) tripNext7 += 1;
      if (tripIso.startsWith(currentMonthPrefix)) tripThisMonth += 1;
    }
    return {
      tripToday,
      tripTodayPax,
      tripTomorrow,
      tripTomorrowPax,
      tripNext7,
      tripThisMonth,
      bookedToday,
    };
  }, [records, todayIso, tomorrowIso, next7Iso, currentMonthPrefix]);

  const counts = useMemo(() => {
    let missingVendor = 0;
    let vendorSent = 0;
    let vendorUnsent = 0;
    let vendorUnsentUpcoming = 0;
    let vendorUnsentUrgent = 0;
    let docPending = 0;
    let docDone = 0;
    let dp = 0;
    let dpRemainingTotal = 0;
    let paid = 0;
    let rescheduled = 0;
    let cancelled = 0;
    let activeWithDate = 0;
    for (const r of records) {
      if (r.bookingStatus === 'cancelled') {
        cancelled += 1;
      } else {
        const tripIso = normalizeIsoDate(r.tripDate);
        if (tripIso) activeWithDate += 1;
        if (isMissingVendorInfo(r)) missingVendor += 1;
        if (isVendorBriefingSent(r, localVendorSentOverrides)) {
          vendorSent += 1;
        } else {
          vendorUnsent += 1;
          if (!tripIso || tripIso >= todayIso) {
            vendorUnsentUpcoming += 1;
            if (tripIso === todayIso || tripIso === tomorrowIso) {
              vendorUnsentUrgent += 1;
            }
          }
        }
        if (isDocumentationDueVisible(r, todayIso)) {
          if (isDocumentationCompleted(r, localDocStatusOverrides)) docDone += 1;
          else docPending += 1;
        }
        if (r.customerPaidOff) {
          paid += 1;
        } else {
          dp += 1;
          dpRemainingTotal += Math.max(0, (Number(r.totalCustomer) || 0) - (Number(r.dpPaidAmount) || 0));
        }
        if (r.bookingStatus === 'rescheduled' || Boolean(r.rescheduleFromDate)) rescheduled += 1;
      }
    }
    return {
      all: records.length,
      vendorSent,
      vendorUnsent,
      vendorUnsentUpcoming,
      vendorUnsentUrgent,
      docPending,
      docDone,
      missingVendor,
      dp,
      dpRemainingTotal,
      paid,
      rescheduled,
      cancelled,
      activeWithDate,
    };
  }, [records, localVendorSentOverrides, localDocStatusOverrides, todayIso, tomorrowIso]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    Boolean(tripDateFilter) ||
    Boolean(bookingDateFilter) ||
    quickSchedule !== 'all' ||
    startFilter !== 'all' ||
    packageFilter !== 'all' ||
    sessionFilter !== 'all' ||
    vendorFilter !== 'all' ||
    statusFilter !== 'all' ||
    sortBy !== 'booking_newest';

  const handleResetFilters = () => {
    setSearchQuery('');
    setTripDateFilter('');
    setBookingDateFilter('');
    setQuickSchedule('all');
    setStartFilter('all');
    setPackageFilter('all');
    setSessionFilter('all');
    setVendorFilter('all');
    setStatusFilter('all');
    setSortBy('booking_newest');
  };

  const handleMarkVendorWaSent = async (rec: BillReconciliationRecord, sent = true) => {
    const stamp = sent ? getTodayIsoDate() : null;
    setLocalVendorSentOverrides((prev) => ({ ...prev, [rec.id]: stamp }));
    await markVendorBriefingSent(rec, sent);
    const label = rec.customerName || rec.receiptNumber || 'Transaksi';
    onFeedback(
      sent
        ? `"${label}" ditandai: Sudah Kirim ke Vendor.`
        : `"${label}" dikembalikan ke: Belum Kirim ke Vendor.`
    );
  };

  const openDocStatusModal = (rec: BillReconciliationRecord) => {
    const currentlyDone = isDocumentationCompleted(rec, localDocStatusOverrides);
    const currentLink = getDocumentationLink(rec, localDocLinkOverrides);
    setDocModalTarget(rec);
    setDocModalDraftDone(currentlyDone);
    setDocModalDraftLink(currentLink);
  };

  const closeDocStatusModal = () => {
    if (isSavingDocModal) return;
    setDocModalTarget(null);
  };

  const handleSaveDocStatusModal = async () => {
    if (!docModalTarget) return;
    setIsSavingDocModal(true);
    try {
      const target = docModalTarget;
      const completed = docModalDraftDone;
      const cleanLink = docModalDraftLink.trim();
      const stamp = completed ? getTodayIsoDate() : null;
      setLocalDocStatusOverrides((prev) => ({ ...prev, [target.id]: stamp }));
      setLocalDocLinkOverrides((prev) => ({ ...prev, [target.id]: cleanLink }));
      await markDocumentationCompleted(target, completed, cleanLink);
      const label = target.customerName || target.receiptNumber || 'Transaksi';
      setDocModalTarget(null);
      onFeedback(
        completed
          ? `Dokumentasi "${label}" disimpan sebagai: Dokumentasi Selesai.`
          : `Dokumentasi "${label}" disimpan sebagai: Dokumentasi Belum.`
      );
    } finally {
      setIsSavingDocModal(false);
    }
  };

  const handleCopyOperationalManifest = async () => {
    const filterParts: string[] = [];
    if (quickSchedule !== 'all') filterParts.push(quickSchedule.replace(/_/g, ' '));
    if (tripDateFilter) filterParts.push(`Trip ${tripDateFilter}`);
    if (startFilter !== 'all') filterParts.push(`Start ${startFilter}`);
    if (statusFilter !== 'all') filterParts.push(`Status ${statusFilter}`);
    const manifestText = buildOperationalManifestText(filteredRecords, {
      todayIso,
      isOwnerUnlocked,
      localDocStatusOverrides,
      localVendorSentOverrides,
      filterSummary: filterParts.join(' · ') || 'Semua Transaksi',
    });
    try {
      await navigator.clipboard.writeText(manifestText);
      setCopiedManifest(true);
      setTimeout(() => setCopiedManifest(false), 2400);
      onFeedback(`Rekap WA (${filteredRecords.length} trip) tersalin! Siap paste ke grup operasional.`);
    } catch {
      onFeedback('Gagal menyalin otomatis. Coba izinkan akses clipboard di browser.');
    }
  };

  const handleCopyVendorReminderForOwner = async () => {
    const reminderText = buildVendorUnsentReminderForOwnerText(records, {
      todayIso,
      localVendorSentOverrides,
    });
    try {
      await navigator.clipboard.writeText(reminderText);
      setCopiedOwnerReminder(true);
      setTimeout(() => setCopiedOwnerReminder(false), 2500);
      onFeedback('Daftar pengingat "Belum WA Vendor" tersalin! Siap dikirim ke Owner via WA.');
    } catch {
      onFeedback('Gagal menyalin otomatis. Coba izinkan akses clipboard di browser.');
    }
  };

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const targetVendor = vendorFilter.trim().toLowerCase();

    const matched = records.filter((r) => {
      const isCancelled = r.bookingStatus === 'cancelled';
      const isRescheduled =
        !isCancelled && (r.bookingStatus === 'rescheduled' || Boolean(r.rescheduleFromDate));
      const isSentToVendor = !isCancelled && isVendorBriefingSent(r, localVendorSentOverrides);
      const isDocVisible = !isCancelled && isDocumentationDueVisible(r, todayIso);
      const isDocDone = isDocVisible && isDocumentationCompleted(r, localDocStatusOverrides);
      const tripIso = normalizeIsoDate(r.tripDate);
      const endIso = normalizeIsoDate(r.tripEndDate);
      const bookingIso = formatLocalIsoDate(getBookingTimestampMs(r));

      if (statusFilter === 'vendor_sent' && !isSentToVendor) return false;
      if (statusFilter === 'vendor_unsent' && (isCancelled || isSentToVendor)) return false;
      if (statusFilter === 'doc_pending' && (!isDocVisible || isDocDone)) return false;
      if (statusFilter === 'doc_done' && (!isDocVisible || !isDocDone)) return false;
      if (isOwnerUnlocked && statusFilter === 'missing_vendor' && !isMissingVendorInfo(r)) return false;
      if (statusFilter === 'dp' && (isCancelled || r.customerPaidOff)) return false;
      if (statusFilter === 'paid' && (isCancelled || !r.customerPaidOff)) return false;
      if (statusFilter === 'rescheduled' && !isRescheduled) return false;
      if (statusFilter === 'cancelled' && !isCancelled) return false;

      if (quickSchedule === 'trip_today') {
        if (isCancelled || tripIso !== todayIso) return false;
      } else if (quickSchedule === 'trip_tomorrow') {
        if (isCancelled || tripIso !== tomorrowIso) return false;
      } else if (quickSchedule === 'trip_next7') {
        if (isCancelled || !tripIso || tripIso < todayIso || tripIso > next7Iso) return false;
      } else if (quickSchedule === 'trip_this_month') {
        if (isCancelled || !tripIso || !tripIso.startsWith(currentMonthPrefix)) return false;
      } else if (quickSchedule === 'booked_today') {
        if (bookingIso !== todayIso) return false;
      }

      if (startFilter !== 'all') {
        const recStart = extractStartCityLabel(r.tripOrigin, r.title);
        if (recStart !== startFilter) return false;
      }

      if (packageFilter !== 'all') {
        if (extractPackageCategoryKey(r.title) !== packageFilter) return false;
      }

      if (sessionFilter !== 'all') {
        if (extractTripSessionType(r.tripTime, r.title) !== sessionFilter) return false;
      }

      if (vendorFilter === '__unassigned__') {
        if ((r.vendorName || '').trim()) return false;
      } else if (vendorFilter !== 'all') {
        if ((r.vendorName || '').trim().toLowerCase() !== targetVendor) return false;
      }

      if (tripDateFilter) {
        if (tripIso !== tripDateFilter && endIso !== tripDateFilter) {
          return false;
        }
      }

      if (bookingDateFilter) {
        if (bookingIso !== bookingDateFilter) {
          return false;
        }
      }

      if (q) {
        const formattedTripDate = formatPaidOffDateLabel(r.tripDate);
        const formattedBookingDate = formatPaidOffDateLabel(bookingIso);
        const startLabel = extractStartCityLabel(r.tripOrigin, r.title);
        const hay = `${r.customerName} ${r.customerPhone} ${r.receiptNumber} ${r.publicInvoiceCode} ${r.title} ${r.tripOrigin} ${startLabel} ${r.vendorName} ${r.tripDate} ${formattedTripDate} ${bookingIso} ${formattedBookingDate} ${r.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'booking_newest') {
        const diff = getBookingTimestampMs(b) - getBookingTimestampMs(a);
        if (diff !== 0) return diff;
        return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
      }
      if (sortBy === 'booking_oldest') {
        const diff = getBookingTimestampMs(a) - getBookingTimestampMs(b);
        if (diff !== 0) return diff;
        return (a.updatedAtMs || 0) - (b.updatedAtMs || 0);
      }
      const aTrip = normalizeIsoDate(a.tripDate);
      const bTrip = normalizeIsoDate(b.tripDate);
      if (sortBy === 'trip_upcoming') {
        const aUpcoming = Boolean(aTrip && aTrip >= todayIso);
        const bUpcoming = Boolean(bTrip && bTrip >= todayIso);
        if (aUpcoming && !bUpcoming) return -1;
        if (!aUpcoming && bUpcoming) return 1;
        if (aTrip && bTrip) {
          const cmp = aUpcoming ? aTrip.localeCompare(bTrip) : bTrip.localeCompare(aTrip);
          if (cmp !== 0) return cmp;
        }
        return getBookingTimestampMs(b) - getBookingTimestampMs(a);
      }
      if (aTrip && !bTrip) return -1;
      if (!aTrip && bTrip) return 1;
      if (aTrip && bTrip) {
        const cmp = sortBy === 'trip_newest' ? bTrip.localeCompare(aTrip) : aTrip.localeCompare(bTrip);
        if (cmp !== 0) return cmp;
      }
      return getBookingTimestampMs(b) - getBookingTimestampMs(a);
    });
  }, [
    records,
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
    localDocStatusOverrides,
    todayIso,
    tomorrowIso,
    next7Iso,
    currentMonthPrefix,
  ]);

  const filteredActivePaxTotal = useMemo(() => {
    let total = 0;
    for (const r of filteredRecords) {
      if (r.bookingStatus !== 'cancelled') {
        total += Math.max(1, Number(r.paxCount) || 1);
      }
    }
    return total;
  }, [filteredRecords]);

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
                ? 'Mode Owner aktif — harga setor, edit vendor, nomor/WA vendor, status WA vendor, serta dokumentasi Hari H terbuka.'
                : 'Mode Admin: pantau status Sudah/Belum WA Vendor untuk mengingatkan Owner, chat WA Customer, & ubah status Dokumentasi Hari H. Nomor WA Vendor & Harga Setor tetap rahasia khusus Owner.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyOperationalManifest()}
              disabled={filteredRecords.length === 0}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 disabled:opacity-50 text-xs font-semibold text-slate-800 whitespace-nowrap cursor-pointer transition-colors"
              title="Salin ringkasan manifest trip sesuai filter saat ini untuk langsung ditempel ke grup WA tim"
            >
              {copiedManifest ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <ClipboardList className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>{copiedManifest ? 'Rekap Tersalin' : 'Salin Rekap WA'}</span>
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

        {/* Live 5-Card Operational Summary Strip (Safe for both Admin & Owner — zero vendor phone/cost) */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
          <button
            type="button"
            onClick={() => {
              setQuickSchedule((prev) => (prev === 'trip_today' ? 'all' : 'trip_today'));
              setTripDateFilter('');
              setBookingDateFilter('');
              setStatusFilter('all');
            }}
            className={`text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer ${
              quickSchedule === 'trip_today'
                ? 'bg-[#071A2B] border-[#071A2B] text-white shadow-xs'
                : 'bg-white border-slate-200 hover:border-sky-300 text-slate-900'
            }`}
          >
            <div
              className={`text-[10px] font-bold uppercase tracking-wider ${
                quickSchedule === 'trip_today' ? 'text-sky-300' : 'text-slate-500'
              }`}
            >
              Berangkat Hari Ini
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-base font-extrabold">{quickScheduleCounts.tripToday} Trip</span>
              <span
                className={`text-[11px] font-semibold ${
                  quickSchedule === 'trip_today' ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {quickScheduleCounts.tripTodayPax} Pax
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickSchedule((prev) => (prev === 'trip_tomorrow' ? 'all' : 'trip_tomorrow'));
              setTripDateFilter('');
              setBookingDateFilter('');
              setStatusFilter('all');
            }}
            className={`text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer ${
              quickSchedule === 'trip_tomorrow'
                ? 'bg-[#071A2B] border-[#071A2B] text-white shadow-xs'
                : 'bg-white border-slate-200 hover:border-sky-300 text-slate-900'
            }`}
          >
            <div
              className={`text-[10px] font-bold uppercase tracking-wider ${
                quickSchedule === 'trip_tomorrow' ? 'text-sky-300' : 'text-slate-500'
              }`}
            >
              Besok (H-1)
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-base font-extrabold">{quickScheduleCounts.tripTomorrow} Trip</span>
              <span
                className={`text-[11px] font-semibold ${
                  quickSchedule === 'trip_tomorrow' ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {quickScheduleCounts.tripTomorrowPax} Pax
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              const nextStatus = statusFilter === 'vendor_unsent' ? 'all' : 'vendor_unsent';
              setStatusFilter(nextStatus);
              if (nextStatus === 'vendor_unsent') {
                setSortBy('trip_upcoming');
              }
              setQuickSchedule('all');
              setTripDateFilter('');
              setBookingDateFilter('');
            }}
            className={`text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer ${
              statusFilter === 'vendor_unsent'
                ? 'bg-orange-600 border-orange-600 text-white shadow-xs'
                : counts.vendorUnsentUpcoming > 0
                ? 'bg-orange-50/85 border-orange-200 hover:border-orange-400 text-orange-950'
                : 'bg-white border-slate-200 hover:border-teal-300 text-slate-900'
            }`}
          >
            <div
              className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                statusFilter === 'vendor_unsent'
                  ? 'text-orange-100'
                  : counts.vendorUnsentUpcoming > 0
                  ? 'text-orange-700'
                  : 'text-teal-700'
              }`}
            >
              <BellRing className="w-3 h-3 shrink-0" />
              <span className="truncate">Belum WA Vendor</span>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
              <span className="text-base font-extrabold">{counts.vendorUnsent} Trip</span>
              <span
                className={`text-[11px] font-semibold truncate ${
                  statusFilter === 'vendor_unsent'
                    ? 'text-orange-100'
                    : counts.vendorUnsentUpcoming > 0
                    ? 'text-orange-700'
                    : 'text-teal-700'
                }`}
              >
                {counts.vendorSent} Sudah WA
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) => (prev === 'dp' ? 'all' : 'dp'));
              setQuickSchedule('all');
            }}
            className={`text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer ${
              statusFilter === 'dp'
                ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                : 'bg-white border-slate-200 hover:border-amber-300 text-slate-900'
            }`}
          >
            <div
              className={`text-[10px] font-bold uppercase tracking-wider ${
                statusFilter === 'dp' ? 'text-amber-100' : 'text-amber-700'
              }`}
            >
              DP / Sisa Tagihan
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
              <span className="text-base font-extrabold">{counts.dp} Trip</span>
              <span
                className={`text-[10.5px] font-mono font-bold truncate ${
                  statusFilter === 'dp' ? 'text-amber-50' : 'text-amber-700'
                }`}
              >
                {formatRupiah(counts.dpRemainingTotal)}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) => (prev === 'doc_pending' ? 'all' : 'doc_pending'));
              setQuickSchedule('all');
              setTripDateFilter('');
              setBookingDateFilter('');
            }}
            className={`col-span-2 md:col-span-1 text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer ${
              statusFilter === 'doc_pending'
                ? 'bg-violet-700 border-violet-700 text-white shadow-xs'
                : counts.docPending > 0
                ? 'bg-violet-50/80 border-violet-200 hover:border-violet-400 text-violet-950'
                : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900'
            }`}
          >
            <div
              className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                statusFilter === 'doc_pending'
                  ? 'text-violet-100'
                  : counts.docPending > 0
                  ? 'text-violet-700'
                  : 'text-slate-500'
              }`}
            >
              <Camera className="w-3 h-3 shrink-0" />
              <span className="truncate">Dokumentasi Belum</span>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-base font-extrabold">{counts.docPending} Trip</span>
              <span
                className={`text-[11px] font-semibold ${
                  statusFilter === 'doc_pending'
                    ? 'text-violet-100'
                    : counts.docPending > 0
                    ? 'text-violet-700'
                    : 'text-emerald-600'
                }`}
              >
                {counts.docDone} Selesai
              </span>
            </div>
          </button>
        </div>

        {/* Pengingat WA Vendor Alert Strip (Admin can monitor & remind Owner; Vendor Phone remains strictly Owner-only) */}
        {counts.vendorUnsentUpcoming > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-orange-200 bg-orange-50/85 px-3.5 py-2.5 text-xs text-orange-950">
            <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
              <BellRing className="w-4 h-4 text-orange-600 shrink-0 mt-0.5 sm:mt-0" />
              <span className="leading-snug">
                {isOwnerUnlocked ? (
                  <>
                    Ada <strong>{counts.vendorUnsentUpcoming} trip aktif mendatang</strong>
                    {counts.vendorUnsentUrgent > 0
                      ? ` (${counts.vendorUnsentUrgent} berangkat Hari Ini / Besok)`
                      : ''}{' '}
                    yang <strong>Belum WA Vendor</strong>. Klik tombol <strong>WA Vendor</strong> agar
                    status otomatis berubah ke <strong>Sudah WA Vendor</strong>.
                  </>
                ) : (
                  <>
                    <strong>Pengingat Admin → Owner:</strong> Ada{' '}
                    <strong>{counts.vendorUnsentUpcoming} trip aktif mendatang</strong>
                    {counts.vendorUnsentUrgent > 0
                      ? ` (${counts.vendorUnsentUrgent} berangkat Hari Ini / Besok)`
                      : ''}{' '}
                    yang masih berstatus <strong>Belum WA Vendor</strong>. Ingatkan Owner agar
                    segera mengirim order ke vendor (No. WA Vendor tetap rahasia khusus Owner).
                  </>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {statusFilter !== 'vendor_unsent' && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('vendor_unsent');
                    setSortBy('trip_upcoming');
                    setQuickSchedule('all');
                    setTripDateFilter('');
                    setBookingDateFilter('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-[11px] font-bold text-white whitespace-nowrap cursor-pointer transition-colors"
                >
                  Lihat Belum WA ({counts.vendorUnsent})
                </button>
              )}
              {!isOwnerUnlocked && (
                <button
                  type="button"
                  onClick={() => void handleCopyVendorReminderForOwner()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-orange-300 bg-white hover:bg-orange-100 text-[11px] font-bold text-orange-900 whitespace-nowrap cursor-pointer transition-colors"
                  title="Salin daftar trip yang belum dikirim ke vendor untuk langsung dikirim ke Owner via WA (tanpa nomor vendor)"
                >
                  {copiedOwnerReminder ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-orange-600" />
                  )}
                  <span>{copiedOwnerReminder ? 'Pengingat Tersalin' : 'Salin Pengingat ke Owner'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Pending Documentation Queue Alert Strip (Hari H & Past Dates) */}
        {counts.docPending > 0 && statusFilter !== 'doc_pending' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50/80 px-3.5 py-2 text-xs text-violet-950">
            <div className="flex items-center gap-2 min-w-0">
              <Camera className="w-4 h-4 text-violet-600 shrink-0" />
              <span className="font-medium">
                Ada <strong>{counts.docPending} trip</strong> (Hari H / tanggal sebelumnya) dengan status{' '}
                <strong>Dokumentasi Belum</strong> selesai.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('doc_pending');
                setQuickSchedule('all');
                setTripDateFilter('');
                setBookingDateFilter('');
              }}
              className="px-2.5 py-1 rounded-lg bg-violet-700 hover:bg-violet-800 text-[11px] font-bold text-white whitespace-nowrap cursor-pointer transition-colors"
            >
              Lihat Antrean ({counts.docPending})
            </button>
          </div>
        )}

        {/* Quick Schedule Presets (1-tap operational filters) */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `Semua Jadwal (${counts.all})` },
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
              {
                id: 'trip_next7',
                label: `7 Hari Ke Depan (${quickScheduleCounts.tripNext7})`,
              },
              {
                id: 'trip_this_month',
                label: `Bulan Ini (${quickScheduleCounts.tripThisMonth})`,
              },
              {
                id: 'booked_today',
                label: `Booking Hari Ini (${quickScheduleCounts.bookedToday})`,
                accent: quickScheduleCounts.bookedToday > 0,
              },
            ] as Array<{
              id: QuickSchedulePreset;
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
                className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer truncate ${
                  active
                    ? 'bg-[#071A2B] border-[#071A2B] text-white shadow-xs'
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

        {/* Row 1: Search + Tanggal Keberangkatan/Sunrise + Tanggal Booking */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          {/* Search Nama / Kwitansi / WA / Lokasi / Paket / Vendor */}
          <div className="md:col-span-6">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Pencarian Cepat
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama tamu, WA, no. kwitansi, paket, lokasi, vendor..."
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

          {/* Dedicated Date Pickers (2 cols side-by-side on mobile & desktop) */}
          <div className="md:col-span-6 grid grid-cols-2 gap-2">
            {/* Tanggal Keberangkatan / Sunrise */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 truncate">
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
                  title="Filter berdasarkan tanggal keberangkatan / sunrise"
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

            {/* Tanggal Booking */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 truncate">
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
                  title="Filter berdasarkan tanggal transaksi dibuat / booking"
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

        {/* Row 2: Start Keberangkatan, Jenis Paket, Sesi (Sunrise/Panorama), Vendor, Urutkan */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          {/* Filter Keberangkatan / Start (Sukapura, Tosari, Gubugklakah, Malang, Batu, Surabaya, Savana) */}
          <div className="lg:col-span-3">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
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
                <option value="all">Semua Start ({counts.all})</option>
                {startFilterOptions.map((opt) => (
                  <option key={opt.label} value={opt.label}>
                    Start {opt.label} ({opt.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Filter Jenis Paket */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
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
                <option value="all">Semua Paket ({counts.all})</option>
                {packageFilterOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Filter Sesi Trip (Sunrise / Panorama) */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Sesi Trip
            </label>
            <div className="relative">
              <Sun className="w-3.5 h-3.5 text-amber-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value as SessionFilterOption)}
                aria-label="Filter sesi sunrise atau panorama"
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="all">Semua Sesi ({counts.all})</option>
                <option value="sunrise">Sunrise ({sessionCounts.sunrise})</option>
                <option value="panorama">Panorama ({sessionCounts.panorama})</option>
              </select>
            </div>
          </div>

          {/* Filter Nama Vendor */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Vendor / Armada
            </label>
            <div className="relative">
              <Truck className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
                aria-label="Filter berdasarkan nama vendor"
                className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-[#0996F5] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="all">Semua Vendor ({counts.all})</option>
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

          {/* Sort: Booking Terbaru/Terlama & Sunrise/Keberangkatan Terdekat/Terbaru/Terlama */}
          <div className="lg:col-span-3">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Urutkan Daftar
            </label>
            <div className="relative">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as OperationsSortOption)}
                aria-label="Urutkan daftar transaksi"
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

        {/* Row 3: Status & Pengiriman Vendor Tabs + Live Summary */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
          <div className="grid grid-cols-2 sm:inline-flex sm:flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-1">
            {(
              [
                { id: 'all', label: `Semua (${counts.all})` },
                {
                  id: 'vendor_unsent',
                  label: `Belum Kirim Vendor (${counts.vendorUnsent})`,
                  highlight: counts.vendorUnsent > 0,
                },
                {
                  id: 'vendor_sent',
                  label: `Sudah Kirim Vendor (${counts.vendorSent})`,
                  tone: 'emerald' as const,
                },
                {
                  id: 'doc_pending',
                  label: `Dokumentasi Belum (${counts.docPending})`,
                  highlight: counts.docPending > 0,
                },
                {
                  id: 'doc_done',
                  label: `Dokumentasi Selesai (${counts.docDone})`,
                  tone: 'emerald' as const,
                },
                ...(isOwnerUnlocked
                  ? [
                      {
                        id: 'missing_vendor' as const,
                        label: `Belum Isi Harga (${counts.missingVendor})`,
                        highlight: counts.missingVendor > 0,
                      },
                    ]
                  : []),
                { id: 'dp', label: `DP (${counts.dp})` },
                { id: 'paid', label: `Lunas (${counts.paid})` },
                { id: 'rescheduled', label: `Reschedule (${counts.rescheduled})` },
                { id: 'cancelled', label: `Batal (${counts.cancelled})` },
              ] as Array<{
                id: OperationsStatusFilter;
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
                  className={`h-8 sm:h-7 px-2.5 rounded-lg text-[11px] font-semibold truncate transition-all duration-150 cursor-pointer ${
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
            <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700">
              <Users className="w-3.5 h-3.5 text-[#0996F5]" />
              <span>
                {filteredRecords.length} Trip · {filteredActivePaxTotal} Pax Aktif
              </span>
            </span>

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
            const vendorSentAt = getVendorBriefingSentAt(rec, localVendorSentOverrides);
            const isVendorSent = !isCancelled && Boolean(vendorSentAt);
            const showDocStatus = !isCancelled && isDocumentationDueVisible(rec, todayIso);
            const docDoneAt = showDocStatus
              ? getDocumentationDoneAt(rec, localDocStatusOverrides)
              : '';
            const isDocDone = showDocStatus && Boolean(docDoneAt);
            const bookingDateInfo = getBookingDateInfo(rec);
            const bookingMs = bookingDateInfo.ms;
            const bookingIsoDate = formatLocalIsoDate(bookingMs);
            const bookingDateTimeLabel =
              formatResolvedBookingDateTime(bookingDateInfo) || formatLocalBookingDateTime(bookingMs);
            const resolvedCustomerWa = resolveCustomerPhone(rec);
            const customerWaDigits = normalizeWhatsAppPhone(resolvedCustomerWa);
            const directCustomerWaUrl = customerWaDigits
              ? buildCustomerDirectWaUrl(resolvedCustomerWa, rec)
              : '';
            const isSelected = activeReconciliationId === rec.id;
            const isEditingVendor = editingVendorId === rec.id;
            const isSyncingCal = syncingCalId === rec.id;
            const extras = extractVendorBriefingExtras(rec);
            const calc = computeVendorSettlementNumbers(rec);
            const remaining = rec.customerPaidOff
              ? 0
              : Math.max(0, rec.totalCustomer - rec.dpPaidAmount);
            const canonicalUrl = rec.publicInvoiceCode
              ? buildCanonicalPublicInvoiceUrl(rec.publicInvoiceCode)
              : '';
            const waLunasUrl = rec.publicInvoiceCode
              ? buildCustomerWhatsAppUrl({
                  customerPhone: resolvedCustomerWa || rec.customerPhone,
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
                    <div className="flex flex-wrap items-center gap-1.5">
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

                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-900 text-[10.5px] font-bold">
                        <MapPin className="w-2.5 h-2.5 text-[#0996F5]" />
                        <span>Start {extractStartCityLabel(rec.tripOrigin, rec.title)}</span>
                      </span>

                      {!isCancelled &&
                        (() => {
                          const tripIso = normalizeIsoDate(rec.tripDate);
                          const isUpcomingTrip = Boolean(!tripIso || tripIso >= todayIso);
                          const sentDateLabel =
                            vendorSentAt && vendorSentAt !== 'sent'
                              ? formatPaidOffDateLabel(vendorSentAt) || vendorSentAt
                              : '';

                          if (isVendorSent) {
                            return isOwnerUnlocked ? (
                              <button
                                type="button"
                                onClick={() => void handleMarkVendorWaSent(rec, false)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 hover:bg-teal-100 text-[10.5px] font-bold cursor-pointer transition-colors"
                                title={`Sudah WA vendor${
                                  sentDateLabel ? ` (${sentDateLabel})` : ''
                                }. Klik untuk kembalikan ke Belum WA Vendor.`}
                              >
                                <Send className="w-2.5 h-2.5" />
                                <span>Sudah WA Vendor ✓</span>
                              </button>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[10.5px] font-bold"
                                title={`Order ini sudah dikirim ke vendor oleh Owner${
                                  sentDateLabel ? ` pada ${sentDateLabel}` : ''
                                } (No. Vendor khusus Owner).`}
                              >
                                <Send className="w-2.5 h-2.5" />
                                <span>Sudah WA Vendor ✓</span>
                              </span>
                            );
                          }

                          return isOwnerUnlocked ? (
                            <button
                              type="button"
                              onClick={() => void handleMarkVendorWaSent(rec, true)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-bold cursor-pointer transition-colors ${
                                isUpcomingTrip
                                  ? 'bg-orange-50 border-orange-300 text-orange-800 hover:bg-orange-100'
                                  : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                              }`}
                              title="Belum kirim WA ke vendor. Klik untuk tandai manual Sudah WA Vendor (atau klik tombol WA Vendor)."
                            >
                              <BellRing className="w-2.5 h-2.5" />
                              <span>Belum WA Vendor</span>
                            </button>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-bold ${
                                isUpcomingTrip
                                  ? 'bg-orange-50 border-orange-300 text-orange-800'
                                  : 'bg-slate-100 border-slate-200 text-slate-600'
                              }`}
                              title="Owner belum mengirim WA order ke vendor. Silakan ingatkan Owner (No. Vendor tetap rahasia khusus Owner)."
                            >
                              <BellRing className="w-2.5 h-2.5" />
                              <span>
                                {isUpcomingTrip
                                  ? 'Belum WA Vendor · Ingatkan Owner'
                                  : 'Belum WA Vendor'}
                              </span>
                            </span>
                          );
                        })()}

                      {/* Status Dokumentasi (Muncul mulai Hari H & tanggal terlewat — klik membuka konfirmasi aman 2 langkah tanpa password) */}
                      {showDocStatus &&
                        (isDocDone ? (
                          <button
                            type="button"
                            onClick={() => openDocStatusModal(rec)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-[10.5px] font-bold cursor-pointer transition-colors"
                            title={`Dokumentasi selesai${
                              docDoneAt && docDoneAt !== 'done'
                                ? ` (${formatPaidOffDateLabel(docDoneAt) || docDoneAt})`
                                : ''
                            }. Klik untuk melihat / ubah status dokumentasi.`}
                          >
                            <Camera className="w-2.5 h-2.5 text-emerald-600" />
                            <span>Dokumentasi Selesai</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openDocStatusModal(rec)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-violet-800 hover:bg-violet-100 text-[10.5px] font-bold cursor-pointer transition-colors"
                            title="Trip sudah masuk / melewati Hari H & memakai paket dokumentasi. Klik untuk ubah status dokumentasi."
                          >
                            <Camera className="w-2.5 h-2.5 text-violet-600" />
                            <span>Dokumentasi Belum</span>
                          </button>
                        ))}

                      {/* Read-only package documentation/add-on indicator BEFORE Hari H so Admin & Owner see exact Dokumentasi/Fotografer/Drone matching Kwitansi & WA Vendor */}
                      {!isCancelled && !showDocStatus && extras.hasDocumentation && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10.5px] font-bold"
                          title={`Paket ini memakai dokumentasi (${extras.dokumentasiLabel}) — otomatis tertulis Ya di WA Vendor. Status Dokumentasi Belum/Selesai akan aktif mulai Hari H.`}
                        >
                          <Camera className="w-2.5 h-2.5 text-indigo-600" />
                          <span>Doc: {extras.dokumentasiLabel}</span>
                        </span>
                      )}

                      {!isCancelled && extras.hasWna && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold">
                          {extras.wniWnaLabel}
                        </span>
                      )}

                      {!isCancelled && extras.picnicAddonPax > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold">
                          + Piknik ({extras.picnicAddonPax} Pax)
                        </span>
                      )}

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
                      {bookingIsoDate && (
                        <span className="text-slate-500">
                          Booking:{' '}
                          <span className="font-medium text-slate-700">
                            {bookingDateTimeLabel || formatPaidOffDateLabel(bookingIsoDate) || bookingIsoDate}
                          </span>
                        </span>
                      )}
                      {isRescheduled && rec.rescheduleFromDate && (
                        <span className="text-sky-700 font-semibold">
                          dari {formatPaidOffDateLabel(rec.rescheduleFromDate)}
                        </span>
                      )}
                      <span>
                        {rec.paxCount || 1} Pax
                        {extras.jeepCount > 1
                          ? ` (${extras.jeepCount} ${extras.isLongJeep ? 'Long Jeep' : 'Jeep'})`
                          : ''}
                      </span>

                      {/* Customer WhatsApp (Visible & Direct Clickable for BOTH Admin & Owner) */}
                      {directCustomerWaUrl ? (
                        <a
                          href={directCustomerWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 font-mono text-[10.5px] font-bold text-emerald-800 transition-colors"
                          title={`Chat langsung WA Customer ${rec.customerName || ''} (${resolvedCustomerWa})`}
                        >
                          <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                          <span>WA Cust: {resolvedCustomerWa}</span>
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          WA Cust: <span className="italic">Belum ada</span>
                        </span>
                      )}

                      <span className="inline-flex items-center flex-wrap gap-1.5">
                        <span>
                          Vendor:{' '}
                          <strong className={rec.vendorName ? 'text-slate-900' : 'text-amber-700'}>
                            {rec.vendorName || 'Belum diisi'}
                          </strong>
                        </span>
                        {/* STRICTLY OWNER ONLY: No. Vendor never rendered for non-owner Admin */}
                        {isOwnerUnlocked &&
                          (() => {
                            const vc = findVendorContact(rec.vendorName);
                            if (!vc) return null;
                            const isPhoneShown = Boolean(revealedPhoneIds[rec.id]);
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
                                onClick={() =>
                                  setRevealedPhoneIds((prev) => ({ ...prev, [rec.id]: true }))
                                }
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-200 text-[10.5px] font-semibold text-slate-500 hover:text-amber-900 cursor-pointer transition-colors"
                                title="Tampilkan nomor WA vendor (khusus Owner)"
                              >
                                <Eye className="w-2.5 h-2.5" />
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
                          onClick={() => void handleMarkVendorWaSent(rec, true)}
                          className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                            isVendorSent
                              ? 'bg-teal-700 hover:bg-teal-800 text-white'
                              : 'bg-[#071A2B] hover:bg-[#0f2c47] text-white'
                          }`}
                          title={
                            isVendorSent
                              ? 'Sudah dikirim ke WA Vendor — klik lagi jika ingin kirim ulang'
                              : 'Kirim briefing WA ke vendor (otomatis masuk label Sudah Kirim ke Vendor)'
                          }
                        >
                          {isVendorSent ? (
                            <Check className="w-3.5 h-3.5 text-teal-200" />
                          ) : (
                            <Truck className="w-3.5 h-3.5 text-sky-300" />
                          )}
                          <span>{isVendorSent ? 'WA Vendor ✓' : 'WA Vendor'}</span>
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

                    {/* Direct WA Customer Button (Visible & Clickable for Admin & Owner) */}
                    {directCustomerWaUrl && (
                      <a
                        href={directCustomerWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800 whitespace-nowrap transition-colors"
                        title={`Direct chat WhatsApp Customer (${resolvedCustomerWa})`}
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>WA Cust</span>
                      </a>
                    )}

                    {/* Accidental-Tap-Proof Documentation Status Switch (Hari H & past trips — Admin & Owner, 2-step confirmation without password) */}
                    {showDocStatus && (
                      <button
                        type="button"
                        onClick={() => openDocStatusModal(rec)}
                        className={`inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                          isDocDone
                            ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                            : 'border-violet-200 bg-violet-50 hover:bg-violet-100 text-violet-800'
                        }`}
                        title="Buka saklar aman ubah status Dokumentasi Belum / Selesai (konfirmasi 2 langkah tanpa password)"
                      >
                        {isDocDone ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Camera className="w-3.5 h-3.5 text-violet-600" />
                        )}
                        <span>{isDocDone ? 'Doc: Selesai ▾' : 'Status Doc ▾'}</span>
                      </button>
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
      {/* Accidental-Tap-Proof Documentation Status Confirmation Modal (No Password — Admin & Owner) */}
      {docModalTarget && (() => {
        const waDocDeliveryUrl = buildDocumentationDeliveryWaUrl(docModalTarget, docModalDraftLink);
        const currentSavedDone = isDocumentationCompleted(docModalTarget, localDocStatusOverrides);
        const currentSavedLink = getDocumentationLink(docModalTarget, localDocLinkOverrides);
        const hasChanges =
          docModalDraftDone !== currentSavedDone || docModalDraftLink.trim() !== currentSavedLink;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeDocStatusModal();
            }}
          >
            <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Status Dokumentasi Trip</h3>
                    <p className="text-[11px] text-slate-500">
                      Konfirmasi 2 langkah agar tidak terpencet tidak sengaja (tanpa sandi)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeDocStatusModal}
                  disabled={isSavingDocModal}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs text-slate-700">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-0.5">
                  <div className="font-bold text-slate-900">
                    {docModalTarget.customerName || 'Customer WisataBromo.co'}
                  </div>
                  <div className="text-[11px] text-slate-600">{docModalTarget.title || '-'}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {docModalTarget.receiptNumber || docModalTarget.publicInvoiceCode} · Trip{' '}
                    {formatPaidOffDateLabel(docModalTarget.tripDate) || docModalTarget.tripDate || '-'}
                  </div>
                </div>

                {/* Deliberate 2-option Switch (Saklar Aman) */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Pilih Status Dokumentasi
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setDocModalDraftDone(false)}
                      disabled={isSavingDocModal}
                      className={`flex flex-col items-start gap-1 rounded-xl border-2 p-3 text-left transition-all cursor-pointer ${
                        !docModalDraftDone
                          ? 'border-violet-600 bg-violet-50 text-violet-950 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-xs font-extrabold">Dokumentasi Belum</span>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            !docModalDraftDone
                              ? 'border-violet-600 bg-violet-600'
                              : 'border-slate-300'
                          }`}
                        >
                          {!docModalDraftDone && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </span>
                      </div>
                      <span className="text-[10.5px] opacity-80">
                        Foto/video masih proses atau belum dikirim
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDocModalDraftDone(true)}
                      disabled={isSavingDocModal}
                      className={`flex flex-col items-start gap-1 rounded-xl border-2 p-3 text-left transition-all cursor-pointer ${
                        docModalDraftDone
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-950 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-xs font-extrabold">Dokumentasi Selesai</span>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            docModalDraftDone
                              ? 'border-emerald-600 bg-emerald-600'
                              : 'border-slate-300'
                          }`}
                        >
                          {docModalDraftDone && <Check className="w-2.5 h-2.5 text-white" />}
                        </span>
                      </div>
                      <span className="text-[10.5px] opacity-80">
                        Foto/video selesai &amp; siap / sudah dikirim
                      </span>
                    </button>
                  </div>
                </div>

                {/* Optional Google Drive / Gallery Link */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Link Google Drive / Galeri Foto (Opsional)
                  </label>
                  <div className="relative">
                    <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="url"
                      value={docModalDraftLink}
                      onChange={(e) => setDocModalDraftLink(e.target.value)}
                      placeholder="https://drive.google.com/drive/folders/..."
                      disabled={isSavingDocModal}
                      className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
                    />
                  </div>
                  {waDocDeliveryUrl && (
                    <a
                      href={waDocDeliveryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Kirim Hasil / Link Dokumentasi via WA Customer</span>
                    </a>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeDocStatusModal}
                  disabled={isSavingDocModal}
                  className="px-3.5 py-2 rounded-xl border border-neutral-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveDocStatusModal()}
                  disabled={isSavingDocModal || !hasChanges}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl disabled:opacity-50 text-xs font-bold text-white cursor-pointer transition-colors ${
                    docModalDraftDone
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-violet-700 hover:bg-violet-800'
                  }`}
                >
                  {isSavingDocModal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isSavingDocModal
                      ? 'Menyimpan...'
                      : docModalDraftDone
                      ? 'Simpan: Dokumentasi Selesai'
                      : 'Simpan: Dokumentasi Belum'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
};
