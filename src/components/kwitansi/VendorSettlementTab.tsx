import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCheck,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Pencil,
  Phone,
  Search,
  Truck,
  X,
} from 'lucide-react';
import {
  BillReconciliationRecord,
  computeVendorSettlementNumbers,
  extractStartCityLabel,
  formatPaidOffDateLabel,
  getKnownVendorNames,
  isMissingVendorInfo,
  setVendorSettlement,
  setVendorSettlementBatch,
} from '../../services/billSyncService';
import { buildVendorSettlementWaUrl, findVendorContact } from '../../data/vendorDirectory';
import { formatRupiah } from '../../utils/kwitansiExport';
import { InlineVendorEditBox } from './InlineVendorEditBox';
import { VendorWaDirectoryCard } from './VendorWaDirectoryCard';

interface VendorSettlementTabProps {
  records: BillReconciliationRecord[];
  onFeedback: (msg: string) => void;
}

interface VendorGroup {
  vendorKey: string;
  vendorLabel: string;
  items: Array<{
    record: BillReconciliationRecord;
    calc: ReturnType<typeof computeVendorSettlementNumbers>;
  }>;
  totalHargaVendor: number;
  totalPelunasanLapangan: number;
  totalSisaBayarVendor: number;
  unsettledSisaBayarVendor: number;
  unsettledIds: string[];
  settledCount: number;
}

export const VendorSettlementTab: React.FC<VendorSettlementTabProps> = ({
  records,
  onFeedback,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterVendor, setFilterVendor] = useState('all');
  const [filterStart, setFilterStart] = useState('all');
  const [filterStatus, setFilterStatus] = useState<
    'all' | 'missing_vendor' | 'unsettled' | 'settled'
  >('all');
  const [busyRecordIds, setBusyRecordIds] = useState<Record<string, boolean>>({});
  const [busyVendorKey, setBusyVendorKey] = useState<string | null>(null);
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeRecords = useMemo(
    () => records.filter((r) => r.bookingStatus !== 'cancelled'),
    [records]
  );

  const knownVendors = useMemo(() => getKnownVendorNames(records), [records]);

  const startOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of activeRecords) {
      set.add(extractStartCityLabel(r.tripOrigin, r.title));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [activeRecords]);

  const hasExtraFilters = Boolean(
    searchQuery.trim() || filterVendor !== 'all' || filterStart !== 'all'
  );

  const summary = useMemo(() => {
    let totalHargaVendor = 0;
    let totalBelumDisetor = 0;
    let totalSudahDisetor = 0;
    let countBelum = 0;
    let countSudah = 0;
    let countMissingVendor = 0;

    for (const r of activeRecords) {
      const calc = computeVendorSettlementNumbers(r);
      totalHargaVendor += calc.hargaVendor;
      if (isMissingVendorInfo(r)) {
        countMissingVendor += 1;
      }
      if (r.vendorSettled) {
        totalSudahDisetor += calc.sisaBayarVendor;
        countSudah += 1;
      } else {
        totalBelumDisetor += calc.sisaBayarVendor;
        countBelum += 1;
      }
    }

    return {
      totalActiveTrips: activeRecords.length,
      totalHargaVendor,
      totalBelumDisetor,
      totalSudahDisetor,
      countBelum,
      countSudah,
      countMissingVendor,
    };
  }, [activeRecords]);

  const vendorGroups = useMemo<VendorGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const map = new Map<string, VendorGroup>();

    for (const rec of activeRecords) {
      if (filterStatus === 'missing_vendor' && !isMissingVendorInfo(rec)) continue;
      if (filterStatus === 'unsettled' && rec.vendorSettled) continue;
      if (filterStatus === 'settled' && !rec.vendorSettled) continue;

      const rawVendor = (rec.vendorName || '').trim();
      const vendorLabel = rawVendor || 'Tanpa Vendor / Belum Diisi';
      const vendorKey = vendorLabel.toLowerCase();

      if (filterVendor !== 'all') {
        if (filterVendor === '__NONE__') {
          if (rawVendor) continue;
        } else if (rawVendor.toLowerCase() !== filterVendor.toLowerCase()) {
          continue;
        }
      }

      if (filterStart !== 'all') {
        const recStart = extractStartCityLabel(rec.tripOrigin, rec.title);
        if (recStart !== filterStart) continue;
      }

      if (q) {
        const hay = `${vendorLabel} ${rec.customerName} ${rec.receiptNumber} ${rec.title} ${rec.tripOrigin} ${rec.tripDate}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const calc = computeVendorSettlementNumbers(rec);
      let group = map.get(vendorKey);
      if (!group) {
        group = {
          vendorKey,
          vendorLabel,
          items: [],
          totalHargaVendor: 0,
          totalPelunasanLapangan: 0,
          totalSisaBayarVendor: 0,
          unsettledSisaBayarVendor: 0,
          unsettledIds: [],
          settledCount: 0,
        };
        map.set(vendorKey, group);
      }

      group.items.push({ record: rec, calc });
      group.totalHargaVendor += calc.hargaVendor;
      group.totalPelunasanLapangan += calc.pelunasanLapangan;
      group.totalSisaBayarVendor += calc.sisaBayarVendor;
      if (rec.vendorSettled) {
        group.settledCount += 1;
      } else {
        group.unsettledIds.push(rec.id);
        group.unsettledSisaBayarVendor += calc.sisaBayarVendor;
      }
    }

    const list = Array.from(map.values());
    for (const g of list) {
      g.items.sort((a, b) => (b.record.tripDate || '').localeCompare(a.record.tripDate || ''));
    }
    list.sort((a, b) => {
      // Prioritize missing vendor group on top so admin can fill it quickly
      const aMissing = a.vendorKey === 'tanpa vendor / belum diisi' ? 1 : 0;
      const bMissing = b.vendorKey === 'tanpa vendor / belum diisi' ? 1 : 0;
      if (aMissing !== bMissing) return bMissing - aMissing;
      if (b.unsettledIds.length !== a.unsettledIds.length) {
        return b.unsettledIds.length - a.unsettledIds.length;
      }
      return a.vendorLabel.localeCompare(b.vendorLabel);
    });
    return list;
  }, [activeRecords, filterStatus, filterVendor, filterStart, searchQuery]);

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

  const formatSignedSisa = (amount: number) => {
    if (amount > 0) return formatRupiah(amount);
    if (amount < 0) return `-${formatRupiah(Math.abs(amount))}`;
    return formatRupiah(0);
  };

  return (
    <div className="space-y-5">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-neutral-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Trip Aktif
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900 tabular-nums">
            {summary.totalActiveTrips}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {summary.countBelum} belum disetor ·{' '}
            <span className={summary.countMissingVendor > 0 ? 'font-bold text-orange-700' : ''}>
              {summary.countMissingVendor} belum isi harga
            </span>
          </div>
        </div>

        <div className="bg-white border border-neutral-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Total Harga Vendor
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-900 font-mono tabular-nums">
            {formatRupiah(summary.totalHargaVendor)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Seluruh booking aktif</div>
        </div>

        <div className="bg-white border border-amber-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
            Sisa Belum Disetor
          </div>
          <div
            className={`mt-1.5 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${
              summary.totalBelumDisetor < 0 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {formatSignedSisa(summary.totalBelumDisetor)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {summary.totalBelumDisetor < 0
              ? 'Neto komisi kembali dari vendor'
              : 'Neto kewajiban transfer ke vendor'}
          </div>
        </div>

        <div className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            Sudah Disetor
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-emerald-700 font-mono tabular-nums">
            {formatSignedSisa(summary.totalSudahDisetor)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{summary.countSudah} trip lunas vendor</div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-neutral-200 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama vendor, customer, atau no. kwitansi..."
              className="w-full rounded-xl border border-neutral-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
            />
          </div>

          <select
            value={filterVendor}
            onChange={(e) => setFilterVendor(e.target.value)}
            aria-label="Filter berdasarkan vendor"
            className="w-full lg:w-auto rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
          >
            <option value="all">Semua Vendor</option>
            <option value="__NONE__">Tanpa Vendor / Belum Diisi</option>
            {knownVendors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select
            value={filterStart}
            onChange={(e) => setFilterStart(e.target.value)}
            aria-label="Filter berdasarkan start keberangkatan"
            className="w-full lg:w-auto rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
          >
            <option value="all">Semua Start</option>
            {startOptions.map((s) => (
              <option key={s} value={s}>
                Start {s}
              </option>
            ))}
          </select>

          {hasExtraFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilterVendor('all');
                setFilterStart('all');
              }}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-neutral-200 bg-slate-50 p-1 self-start lg:self-auto">
          {(
            [
              { id: 'all', label: `Semua (${activeRecords.length})` },
              {
                id: 'missing_vendor',
                label: `Belum Isi Harga Vendor (${summary.countMissingVendor})`,
                highlight: summary.countMissingVendor > 0,
              },
              { id: 'unsettled', label: `Belum Disetor (${summary.countBelum})` },
              { id: 'settled', label: `Sudah Disetor (${summary.countSudah})` },
            ] as Array<{
              id: 'all' | 'missing_vendor' | 'unsettled' | 'settled';
              label: string;
              highlight?: boolean;
            }>
          ).map((tab) => {
            const active = filterStatus === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#071A2B] text-white'
                    : tab.highlight
                    ? 'bg-orange-50 text-orange-800 hover:bg-orange-100'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {actionError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Formula Legend */}
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-[11px] text-sky-900 leading-relaxed">
        <strong>Rumus Setoran Vendor:</strong> Jika lunas transfer ke rekening kita,{' '}
        <span className="font-mono">Pelunasan Lapangan = Rp 0</span> dan{' '}
        <span className="font-mono">Sisa Bayar = Harga Vendor</span>. Jika skema DP + Lapangan,{' '}
        <span className="font-mono">Sisa Bayar = Harga Vendor - Pelunasan Lapangan</span> (positif =
        sisa transfer kita ke vendor, negatif = komisi kembali dari vendor). Klik{' '}
        <strong>Isi/Edit Harga</strong> pada baris mana pun untuk mengubah nama vendor &amp; nominal
        setor secara real-time.
      </div>

      {/* Grouped Vendor Cards */}
      {vendorGroups.length === 0 ? (
        <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center">
          <Truck className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
          <div className="text-sm font-bold text-slate-800">Belum ada data setoran vendor</div>
          <p className="text-xs text-slate-500 mt-1">
            Booking aktif yang cocok dengan filter akan dikelompokkan otomatis berdasarkan nama
            vendor di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {vendorGroups.map((group) => {
            const isVendorBusy = busyVendorKey === group.vendorKey;
            const allSettled = group.unsettledIds.length === 0;
            const matchedVendor = findVendorContact(group.vendorLabel);
            const unsettledLines = group.items
              .filter(({ record }) => !record.vendorSettled)
              .map(
                ({ record, calc }) =>
                  `• ${record.tripDate || '-'} — ${record.customerName || '-'} (${record.paxCount || 1} Pax): Sisa ${formatSignedSisa(calc.sisaBayarVendor)}`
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
                className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs"
              >
                {/* Vendor Group Header */}
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-neutral-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#071A2B] text-white flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900 truncate">
                          {group.vendorLabel}
                        </h3>
                        {matchedVendor && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10.5px] font-mono font-bold">
                            <Phone className="w-3 h-3" />
                            {matchedVendor.phoneDisplay}
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-slate-500">
                          {group.items.length} trip ({group.settledCount} selesai)
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                        <span>
                          Harga Vendor:{' '}
                          <strong className="font-mono text-slate-900">
                            {formatRupiah(group.totalHargaVendor)}
                          </strong>
                        </span>
                        <span>
                          Pelunasan Lapangan:{' '}
                          <strong className="font-mono text-slate-900">
                            {formatRupiah(group.totalPelunasanLapangan)}
                          </strong>
                        </span>
                        <span>
                          Sisa Belum Disetor:{' '}
                          <strong
                            className={`font-mono ${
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

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {group.vendorKey !== 'tanpa vendor / belum diisi' && (
                      <a
                        href={vendorSettlementWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white transition-colors"
                        title={
                          matchedVendor
                            ? `Kirim rekap setoran ke WA ${matchedVendor.name} (${matchedVendor.phoneDisplay})`
                            : `Kirim rekap setoran ke WA ${group.vendorLabel}`
                        }
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WA Rekap Setoran</span>
                      </a>
                    )}

                    {allSettled ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Semua Sudah Disetor
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSettleAllForVendor(group)}
                        disabled={isVendorBusy}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
                      >
                        {isVendorBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        <span>
                          {isVendorBusy
                            ? 'Menyimpan...'
                            : `Tandai Semua Sudah Disetor (${group.unsettledIds.length})`}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Vendor Trips Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[820px]">
                    <thead>
                      <tr className="border-b border-neutral-200 bg-white text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-4 w-36">Setoran</th>
                        <th className="py-2.5 px-3">Trip &amp; Customer</th>
                        <th className="py-2.5 px-3">Skema</th>
                        <th className="py-2.5 px-3 text-right">Tagihan</th>
                        <th className="py-2.5 px-3 text-right">Vendor &amp; Harga Setor</th>
                        <th className="py-2.5 px-3 text-right">Bayar Lapangan</th>
                        <th className="py-2.5 px-4 text-right">Sisa Bayar Vendor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 text-xs">
                      {group.items.map(({ record, calc }) => {
                        const isBusy = Boolean(busyRecordIds[record.id]);
                        const isNegative = calc.sisaBayarVendor < 0;
                        const isPositive = calc.sisaBayarVendor > 0;
                        const isFinalized = record.status === 'finalized';
                        const missingVendor = isMissingVendorInfo(record);
                        const isEditing = editingVendorId === record.id;

                        return (
                          <React.Fragment key={record.id}>
                            <tr
                              className={
                                record.vendorSettled
                                  ? 'bg-emerald-50/35'
                                  : isEditing
                                  ? 'bg-sky-50/50'
                                  : 'bg-white hover:bg-slate-50/70'
                              }
                            >
                              <td className="py-3 px-4 align-top">
                                <label className="inline-flex items-start gap-2 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={record.vendorSettled}
                                    disabled={isBusy}
                                    onChange={(e) => handleToggleSettled(record, e.target.checked)}
                                    className="mt-0.5 w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                                  />
                                  <div>
                                    <div
                                      className={`text-xs font-bold ${
                                        record.vendorSettled ? 'text-emerald-800' : 'text-slate-700'
                                      }`}
                                    >
                                      {isBusy
                                        ? 'Menyimpan...'
                                        : record.vendorSettled
                                        ? 'Sudah Disetor'
                                        : 'Belum Disetor'}
                                    </div>
                                    {record.vendorSettled && record.vendorSettledAt && (
                                      <div className="text-[10px] text-emerald-700 mt-0.5">
                                        {formatPaidOffDateLabel(record.vendorSettledAt)}
                                      </div>
                                    )}
                                  </div>
                                </label>
                              </td>

                              <td className="py-3 px-3 align-top">
                                <div className="font-bold text-slate-900">
                                  {record.customerName || '-'}
                                </div>
                                <div className="text-[11px] text-slate-600 mt-0.5">
                                  {record.title || '-'}
                                </div>
                                <div className="text-[10.5px] text-slate-500 mt-0.5 font-mono">
                                  {record.tripDate || '-'} · {record.paxCount} Pax ·{' '}
                                  {record.receiptNumber || '-'}
                                </div>
                              </td>

                              <td className="py-3 px-3 align-top">
                                {calc.isFullTransferToUs ? (
                                  <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10.5px] font-bold">
                                    Lunas Transfer Kita
                                  </span>
                                ) : (
                                  <span className="inline-block px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10.5px] font-bold">
                                    DP + Lapangan
                                  </span>
                                )}
                                {record.customerPaidOff &&
                                  record.paidOffMethod === 'cash_onsite_vendor' && (
                                    <div className="text-[10px] text-emerald-700 font-semibold mt-1">
                                      Lunas Tunai ke Vendor
                                    </div>
                                  )}
                              </td>

                              <td className="py-3 px-3 align-top text-right font-mono font-semibold text-slate-800 tabular-nums">
                                {formatRupiah(record.totalCustomer)}
                                {!calc.isFullTransferToUs && (
                                  <div className="text-[10px] text-slate-500 font-normal">
                                    DP {formatRupiah(record.dpPaidAmount)}
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3 align-top text-right">
                                <div
                                  className={`font-mono font-bold tabular-nums ${
                                    calc.hargaVendor > 0 ? 'text-slate-900' : 'text-orange-700'
                                  }`}
                                >
                                  {formatRupiah(calc.hargaVendor)}
                                </div>
                                <div className="text-[10.5px] text-slate-500 truncate max-w-[160px] ml-auto">
                                  {record.vendorName || 'Vendor belum diisi'}
                                </div>
                                {!isFinalized ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingVendorId(isEditing ? null : record.id)
                                    }
                                    className={`mt-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10.5px] font-bold cursor-pointer transition-colors ${
                                      missingVendor
                                        ? 'border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800'
                                        : 'border-neutral-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-700 hover:text-sky-800'
                                    }`}
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>{missingVendor ? 'Isi Harga' : 'Edit Vendor'}</span>
                                  </button>
                                ) : (
                                  <span className="mt-1 inline-block text-[10px] font-semibold text-slate-400">
                                    Finalized
                                  </span>
                                )}
                              </td>

                              <td className="py-3 px-3 align-top text-right font-mono font-semibold text-slate-700 tabular-nums">
                                {formatRupiah(calc.pelunasanLapangan)}
                              </td>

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
                                  {formatSignedSisa(calc.sisaBayarVendor)}
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  {isNegative
                                    ? 'Komisi kembali ke kita'
                                    : isPositive
                                    ? 'Transfer kita ke vendor'
                                    : 'Impas'}
                                </div>
                              </td>
                            </tr>

                            {isEditing && !isFinalized && (
                              <tr className="bg-sky-50/40">
                                <td colSpan={7} className="px-4 py-3">
                                  <InlineVendorEditBox
                                    record={record}
                                    knownVendors={knownVendors}
                                    onClose={() => setEditingVendorId(null)}
                                    onSaved={(msg) => onFeedback(msg)}
                                    compact
                                  />
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Owner-Only 11-Vendor WhatsApp Directory */}
      <VendorWaDirectoryCard
        defaultOpen={false}
        subtitle="Daftar nomor WhatsApp resmi 11 mitra vendor Bromo untuk konfirmasi setoran & koordinasi armada."
      />
    </div>
  );
};
