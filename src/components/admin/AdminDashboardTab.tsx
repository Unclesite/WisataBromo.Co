import React from 'react';
import { 
  Users, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  TrendingUp, 
  ArrowRight,
  Wallet,
  Calendar,
  Sparkles,
  Lock,
  ShieldCheck
} from 'lucide-react';
import {
  StoredBookingRecord,
  sortBookingsNewestFirst,
} from '../../services/firestoreBookingService';
import {
  formatResolvedBookingDateTime,
  resolveEffectiveBookingDateInfo,
} from '../../services/deletePasswordService';
import {
  computeVendorSettlementNumbers,
  type BillReconciliationRecord,
} from '../../services/billSyncService';

interface AdminDashboardTabProps {
  bookings: StoredBookingRecord[];
  billReconciliations?: BillReconciliationRecord[];
  isOwnerUnlocked: boolean;
  onRequestOwnerUnlock: (reason?: string) => void;
  onSelectBooking: (booking: StoredBookingRecord) => void;
  onNavigateToBookings: () => void;
}

export const AdminDashboardTab: React.FC<AdminDashboardTabProps> = ({
  bookings,
  billReconciliations = [],
  isOwnerUnlocked,
  onRequestOwnerUnlock,
  onSelectBooking,
  onNavigateToBookings
}) => {
  const safeBookings = sortBookingsNewestFirst(
    (Array.isArray(bookings) ? bookings : []).filter((b) => b && !b.deletedByAdmin)
  );

  const formatBookingDateTime = (item: StoredBookingRecord) => {
    const info = resolveEffectiveBookingDateInfo({
      createdAt: item.createdAt,
      bookingCode: item.bookingCode,
      tripDate: item.tripDate,
      pickupTime: item.pickupTime,
      packageTitle: item.packageTitle,
      vendorFileNames: item.vendorFileNames,
    });
    return formatResolvedBookingDateTime(info) || item.createdAt || '-';
  };

  const formatRupiah = (num: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(num || 0);
  };

  const totalBookings = safeBookings.length;
  const waitingDp = safeBookings.filter(b => b.status === 'WAITING_DP').length;
  const dpSubmitted = safeBookings.filter(b => b.status === 'DP_SUBMITTED').length;
  const verified = safeBookings.filter(b => b.status === 'VERIFIED').length;
  const cancelled = safeBookings.filter(b => b.status === 'CANCELLED').length;

  // Financial aggregates (Omset, DP Terkumpul, Laba Bersih) strictly computed & rendered for Owner only
  const totalRevenue = isOwnerUnlocked
    ? safeBookings
        .filter(b => b.status !== 'CANCELLED')
        .reduce((sum, b) => sum + (Number(b.grandTotal) || 0), 0)
    : 0;

  const dpCollected = isOwnerUnlocked
    ? safeBookings
        .filter(b => b.status === 'DP_SUBMITTED' || b.status === 'VERIFIED')
        .reduce((sum, b) => sum + (Number(b.downPayment) || 0), 0)
    : 0;

  const netProfitEstimate = isOwnerUnlocked && Array.isArray(billReconciliations) && billReconciliations.length > 0
    ? billReconciliations
        .filter((r) => r && r.bookingStatus !== 'cancelled')
        .reduce((sum, r) => {
          const calc = computeVendorSettlementNumbers(r);
          if (calc.hargaVendor <= 0) return sum;
          const totalCust = Math.max(0, Number(r.totalCustomer) || 0);
          return sum + (totalCust - calc.hargaVendor);
        }, 0)
    : null;

  const recentBookings = safeBookings.slice(0, 8);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'VERIFIED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" /> Terverifikasi
          </span>
        );
      case 'DP_SUBMITTED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
            <Clock className="w-3 h-3" /> DP Terkirim
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
            <XCircle className="w-3 h-3" /> Dibatalkan
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <Clock className="w-3 h-3" /> Menunggu DP
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Banner Summary */}
      <div className="bg-gradient-to-r from-[#102a56] to-[#1e3a8a] rounded-2xl p-6 sm:p-8 text-white shadow-xl shadow-blue-950/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-blue-200 text-xs font-semibold mb-3 border border-white/15">
            {isOwnerUnlocked ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                <span>Mode Owner Aktif · Ringkasan Penuh</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Mode Admin · Pantau Booking Masuk</span>
              </>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Dashboard Reservasi</h1>
          <p className="text-blue-100/80 text-sm mt-1 max-w-xl">
            {isOwnerUnlocked
              ? 'Pantau reservasi masuk, ringkasan omset, DP terkumpul, laba bersih, dan pengelolaan sistem secara penuh.'
              : 'Pantau seluruh daftar booking masuk pelanggan dan konfirmasi status bukti transfer DP secara terpusat.'}
          </p>
        </div>

        {isOwnerUnlocked ? (
          <div className="flex items-center gap-4 bg-white/10 backdrop-blur-md p-4 rounded-xl border border-white/15 min-w-[260px]">
            <div className="p-3 bg-emerald-500/20 text-emerald-300 rounded-lg shrink-0">
              <Wallet className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-blue-200 font-medium">Estimasi Omset Reservasi</div>
              <div className="text-xl sm:text-2xl font-black text-white tracking-tight">
                {formatRupiah(totalRevenue)}
              </div>
              <div className="text-[11px] text-emerald-300 font-medium mt-0.5">
                DP Terkumpul: {formatRupiah(dpCollected)}
              </div>
              {netProfitEstimate !== null && (
                <div className="text-[11px] text-sky-200 font-semibold mt-0.5">
                  Estimasi Laba Bersih: {formatRupiah(netProfitEstimate)}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3.5 bg-white/10 backdrop-blur-md p-4 rounded-xl border border-white/15 max-w-sm">
            <div className="p-2.5 bg-amber-400/20 text-amber-300 rounded-lg shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="text-xs font-bold text-white">Omset &amp; Data Keuangan Terkunci</div>
              <p className="text-[11px] text-blue-100/80 leading-snug">
                Omset, laba bersih, info vendor, &amp; pengaturan sensitif hanya dapat dibuka oleh Owner.
              </p>
              <button
                type="button"
                onClick={() =>
                  onRequestOwnerUnlock(
                    'Masukkan sandi Owner untuk membuka data Omset, Laba Bersih, & pengaturan sensitif.'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-bold transition cursor-pointer"
              >
                <Lock className="w-3 h-3" />
                <span>Buka Mode Owner</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Metrics Grid (Booking Counts Only — Safe for Admin & Owner) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Reservasi</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
            {totalBookings}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Keseluruhan data tercatat</div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between text-amber-600 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Menunggu DP</span>
            <Clock className="w-4 h-4" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-600 tracking-tight">
            {waitingDp}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Belum setor bukti transfer</div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between text-blue-600 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">DP Terkirim</span>
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-blue-600 tracking-tight">
            {dpSubmitted}
          </div>
          <div className="text-[11px] text-blue-600/80 font-medium mt-1">Perlu diverifikasi Admin</div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between text-emerald-600 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Terverifikasi</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-600 tracking-tight">
            {verified}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Jadwal trip siap berangkat</div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Dibatalkan</span>
            <XCircle className="w-4 h-4" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-600 tracking-tight">
            {cancelled}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Pesanan tidak dilanjutkan</div>
        </div>
      </div>

      {/* Recent Bookings Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Reservasi Terbaru</h2>
            <p className="text-xs text-slate-500 mt-0.5">Daftar booking yang baru masuk dari website</p>
          </div>
          <button
            onClick={onNavigateToBookings}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 transition cursor-pointer"
          >
            Lihat Semua ({totalBookings})
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentBookings.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm">
            Belum ada data reservasi masuk di database Firestore.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100">
                <tr>
                  <th className="py-3 px-4">Kode Booking</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Paket Tour</th>
                  <th className="py-3 px-4">Tanggal Trip</th>
                  {isOwnerUnlocked && <th className="py-3 px-4">Total / DP</th>}
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {recentBookings.map((item) => (
                  <tr key={item.bookingCode} className="hover:bg-slate-50/60 transition">
                    <td className="py-3.5 px-4">
                      <div className="font-mono font-bold text-xs text-blue-900">
                        {item.bookingCode}
                      </div>
                      <div className="text-[10.5px] text-slate-400 mt-0.5 whitespace-nowrap">
                        Booking: {formatBookingDateTime(item)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{item.fullName}</div>
                      <div className="text-xs text-slate-400">{item.whatsappNumber}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs font-medium text-slate-800 line-clamp-1 max-w-[200px]">
                        {item.packageTitle}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {item.paxCount} Domestik {item.wnaCount ? `+ ${item.wnaCount} WNA` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {item.tripDate}
                      </div>
                    </td>
                    {isOwnerUnlocked && (
                      <td className="py-3.5 px-4 text-xs font-semibold">
                        <div className="text-slate-900">{formatRupiah(item.grandTotal)}</div>
                        <div className="text-[11px] text-emerald-600 font-bold">
                          DP: {formatRupiah(item.downPayment)}
                        </div>
                      </td>
                    )}
                    <td className="py-3.5 px-4">
                      {getStatusBadge(item.status)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={() => onSelectBooking(item)}
                        className="px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                      >
                        Detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
