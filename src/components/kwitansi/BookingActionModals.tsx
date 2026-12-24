import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { getGoogleWorkspaceAccessToken } from '../../services/billFirebase';
import {
  BillReconciliationRecord,
  cancelBooking,
  formatPaidOffDateLabel,
  getTodayIsoDate,
  markBookingPaidOff,
  rescheduleBooking,
} from '../../services/billSyncService';
import { syncTripToGoogleCalendar } from '../../services/googleWorkspaceService';
import { formatRupiah } from '../../utils/kwitansiExport';

export type BookingActionModalType = 'pay' | 'reschedule' | 'cancel' | null;

interface BookingActionModalsProps {
  modalType: BookingActionModalType;
  record: BillReconciliationRecord | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

function parseNumericDigits(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

export const BookingActionModals: React.FC<BookingActionModalsProps> = ({
  modalType,
  record,
  onClose,
  onSuccess,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Pay modal state
  const [paidOffMethod, setPaidOffMethod] = useState<'transfer_to_us' | 'cash_onsite_vendor'>(
    'transfer_to_us'
  );
  const [paidOffAt, setPaidOffAt] = useState<string>(getTodayIsoDate());

  // Reschedule modal state
  const [newTripDate, setNewTripDate] = useState<string>('');
  const [newTripEndDate, setNewTripEndDate] = useState<string>('');
  const [newTripTime, setNewTripTime] = useState<string>('');

  // Cancel modal state
  const [cancelPolicy, setCancelPolicy] = useState<'dp_forfeited' | 'refunded'>('dp_forfeited');
  const [refundAmount, setRefundAmount] = useState<number>(0);

  useEffect(() => {
    if (!modalType || !record) return;
    setErrorMsg(null);
    setIsSubmitting(false);

    if (modalType === 'pay') {
      setPaidOffMethod(
        record.paidOffMethod === 'cash_onsite_vendor' ? 'cash_onsite_vendor' : 'transfer_to_us'
      );
      setPaidOffAt(record.paidOffAt ? record.paidOffAt.split('T')[0] : getTodayIsoDate());
    } else if (modalType === 'reschedule') {
      setNewTripDate(record.tripDate || getTodayIsoDate());
      setNewTripEndDate(record.tripEndDate || record.tripDate || '');
      setNewTripTime(record.tripTime || '');
    } else if (modalType === 'cancel') {
      setCancelPolicy('dp_forfeited');
      setRefundAmount(0);
    }
  }, [modalType, record]);

  if (!modalType || !record) return null;

  const remainingToPay = Math.max(0, record.totalCustomer - record.dpPaidAmount);
  const uangMasukSaatIni = record.customerPaidOff
    ? Math.max(0, record.totalCustomer)
    : Math.max(0, record.dpPaidAmount);

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const safePaidAt = paidOffAt || getTodayIsoDate();
      await markBookingPaidOff(record, {
        paidOffMethod,
        paidOffAt: safePaidAt,
      });

      let calNote = '';
      const wsToken = getGoogleWorkspaceAccessToken();
      if (wsToken && record.tripDate) {
        try {
          await syncTripToGoogleCalendar(
            {
              ...record,
              customerPaidOff: true,
              paidOffMethod,
              paidOffAt: safePaidAt,
            },
            { accessToken: wsToken }
          );
          calNote = ' & Google Calendar diperbarui [LUNAS]';
        } catch {
          // Keep Firestore update successful even if Calendar token expired
        }
      }

      onSuccess(
        `Booking ${record.customerName || record.receiptNumber} ditandai LUNAS (${
          paidOffMethod === 'transfer_to_us' ? 'Transfer ke Rekening Kita' : 'Tunai ke Driver/Vendor'
        })${calNote}.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pelunasan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTripDate.trim()) {
      setErrorMsg('Tanggal trip baru wajib diisi.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const cleanNewDate = newTripDate.trim();
      const cleanNewEndDate = newTripEndDate.trim() || cleanNewDate;
      const cleanNewTime = newTripTime.trim() || record.tripTime;

      await rescheduleBooking(record, {
        newTripDate: cleanNewDate,
        newTripEndDate: cleanNewEndDate,
        newTripTime: cleanNewTime,
      });

      let calNote = '';
      const wsToken = getGoogleWorkspaceAccessToken();
      if (wsToken) {
        try {
          await syncTripToGoogleCalendar(
            {
              ...record,
              tripDate: cleanNewDate,
              tripEndDate: cleanNewEndDate,
              tripTime: cleanNewTime,
              rescheduleFromDate: record.tripDate || '',
              bookingStatus: 'rescheduled',
            },
            { accessToken: wsToken, previousTripDate: record.tripDate }
          );
          calNote = ' & Google Calendar otomatis diperbarui [RESCHEDULE]';
        } catch {
          calNote = ' (Sinkron Google Calendar memerlukan hubungkan ulang)';
        }
      }

      onSuccess(
        `Jadwal ${record.customerName || record.receiptNumber} berhasil di-reschedule ke ${formatPaidOffDateLabel(
          cleanNewDate
        )}${calNote}.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan reschedule.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const safeRefund = cancelPolicy === 'refunded' ? Math.max(0, refundAmount) : 0;
      await cancelBooking(record, {
        cancelPolicy,
        refundAmount: safeRefund,
      });

      let calNote = '';
      const wsToken = getGoogleWorkspaceAccessToken();
      if (wsToken && record.tripDate) {
        try {
          await syncTripToGoogleCalendar(
            {
              ...record,
              bookingStatus: 'cancelled',
              cancelPolicy,
              refundAmount: safeRefund,
              totalVendor: 0,
              vendorLumpSum: 0,
            },
            { accessToken: wsToken }
          );
          calNote = ' & Google Calendar ditandai [BATAL]';
        } catch {
          calNote = ' (Sinkron Google Calendar memerlukan hubungkan ulang)';
        }
      }

      onSuccess(
        `Trip ${record.customerName || record.receiptNumber} dibatalkan (${
          cancelPolicy === 'dp_forfeited'
            ? 'DP Hangus'
            : `Refund ${formatRupiah(safeRefund)}`
        })${calNote}.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan trip.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3.5 sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-neutral-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            {modalType === 'pay' && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />}
            {modalType === 'reschedule' && <CalendarClock className="w-5 h-5 text-[#0996F5] shrink-0" />}
            {modalType === 'cancel' && <XCircle className="w-5 h-5 text-red-600 shrink-0" />}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                {modalType === 'pay'
                  ? 'Tandai Booking Lunas'
                  : modalType === 'reschedule'
                  ? 'Reschedule Jadwal Trip'
                  : 'Batalkan Trip'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {record.customerName || '-'} · {record.receiptNumber || record.publicInvoiceCode}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-neutral-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* PAY OFF FORM */}
        {modalType === 'pay' && (
          <form onSubmit={handlePaySubmit} className="p-5 space-y-4">
            <div className="rounded-xl bg-slate-50 border border-neutral-200 p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Tagihan</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatRupiah(record.totalCustomer)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">DP Diterima Sebelumnya</span>
                <span className="font-mono font-semibold text-slate-700">
                  {formatRupiah(record.dpPaidAmount)}
                </span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-neutral-200">
                <span className="font-semibold text-slate-700">Sisa Pelunasan</span>
                <span className="font-mono font-bold text-emerald-700">
                  {formatRupiah(remainingToPay)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Metode Pelunasan
              </label>
              <div className="space-y-2">
                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    paidOffMethod === 'transfer_to_us'
                      ? 'border-emerald-500 bg-emerald-50/70'
                      : 'border-neutral-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="paidOffMethod"
                    value="transfer_to_us"
                    checked={paidOffMethod === 'transfer_to_us'}
                    onChange={() => setPaidOffMethod('transfer_to_us')}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">Transfer ke Rekening Kita</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Pelunasan masuk ke WisataBromo.co; setoran ke vendor dihitung penuh.
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    paidOffMethod === 'cash_onsite_vendor'
                      ? 'border-emerald-500 bg-emerald-50/70'
                      : 'border-neutral-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="paidOffMethod"
                    value="cash_onsite_vendor"
                    checked={paidOffMethod === 'cash_onsite_vendor'}
                    onChange={() => setPaidOffMethod('cash_onsite_vendor')}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Tunai ke Driver/Vendor di Lapangan
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Sisa pelunasan dibayar langsung ke driver/vendor; otomatis potong sisa setoran vendor.
                    </div>
                  </div>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Tanggal Pelunasan
              </label>
              <input
                type="date"
                value={paidOffAt}
                onChange={(e) => setPaidOffAt(e.target.value)}
                required
                className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl border border-neutral-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{isSubmitting ? 'Menyimpan...' : 'Konfirmasi Lunas'}</span>
              </button>
            </div>
          </form>
        )}

        {/* RESCHEDULE FORM */}
        {modalType === 'reschedule' && (
          <form onSubmit={handleRescheduleSubmit} className="p-5 space-y-4">
            <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs text-sky-900">
              Jadwal sebelumnya:{' '}
              <span className="font-bold">
                {formatPaidOffDateLabel(record.tripDate) || record.tripDate || '-'}
              </span>{' '}
              {record.tripTime ? `(${record.tripTime})` : ''}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Tanggal Trip Baru *
              </label>
              <input
                type="date"
                value={newTripDate}
                onChange={(e) => {
                  setNewTripDate(e.target.value);
                  if (!newTripEndDate || newTripEndDate === newTripDate) {
                    setNewTripEndDate(e.target.value);
                  }
                }}
                required
                className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Tanggal Selesai (Opsional)
                </label>
                <input
                  type="date"
                  value={newTripEndDate}
                  onChange={(e) => setNewTripEndDate(e.target.value)}
                  className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Jam Jemput (Opsional)
                </label>
                <input
                  type="text"
                  value={newTripTime}
                  onChange={(e) => setNewTripTime(e.target.value)}
                  placeholder="00:00 (Sunrise)"
                  className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0996F5] focus:outline-none"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl border border-neutral-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0996F5] hover:bg-[#0284c7] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CalendarClock className="w-3.5 h-3.5" />
                )}
                <span>{isSubmitting ? 'Menyimpan...' : 'Simpan Reschedule'}</span>
              </button>
            </div>
          </form>
        )}

        {/* CANCEL FORM */}
        {modalType === 'cancel' && (
          <form onSubmit={handleCancelSubmit} className="p-5 space-y-4">
            <div className="rounded-xl bg-red-50/70 border border-red-200 p-3.5 text-xs space-y-1">
              <div className="font-bold text-red-900">Konfirmasi Pembatalan Trip</div>
              <div className="text-red-700">
                Status booking akan menjadi <strong>DIBATALKAN</strong> dan biaya vendor otomatis
                diatur ke <strong>Rp 0</strong> pada pembukuan & kwitansi online.
              </div>
              <div className="pt-1 text-slate-700">
                Uang customer diterima saat ini:{' '}
                <span className="font-mono font-bold">{formatRupiah(uangMasukSaatIni)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Kebijakan Pembatalan
              </label>
              <div className="space-y-2">
                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    cancelPolicy === 'dp_forfeited'
                      ? 'border-red-500 bg-red-50/60'
                      : 'border-neutral-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="cancelPolicy"
                    value="dp_forfeited"
                    checked={cancelPolicy === 'dp_forfeited'}
                    onChange={() => {
                      setCancelPolicy('dp_forfeited');
                      setRefundAmount(0);
                    }}
                    className="mt-0.5 accent-red-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">DP Hangus (Tanpa Refund)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Uang diterima ({formatRupiah(uangMasukSaatIni)}) tetap dicatat sebagai pemasukan
                      bersih trip.
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    cancelPolicy === 'refunded'
                      ? 'border-red-500 bg-red-50/60'
                      : 'border-neutral-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="cancelPolicy"
                    value="refunded"
                    checked={cancelPolicy === 'refunded'}
                    onChange={() => {
                      setCancelPolicy('refunded');
                      setRefundAmount(uangMasukSaatIni);
                    }}
                    className="mt-0.5 accent-red-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">Refund ke Customer</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Masukkan nominal refund; pemasukan bersih = uang masuk dikurangi refund.
                    </div>
                  </div>
                </label>
              </div>
            </div>

            {cancelPolicy === 'refunded' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Nominal Refund (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={refundAmount > 0 ? refundAmount.toLocaleString('id-ID') : ''}
                  onChange={(e) => setRefundAmount(parseNumericDigits(e.target.value))}
                  placeholder="0"
                  className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-[#0996F5] focus:outline-none"
                />
                <div className="text-[11px] text-slate-500 mt-1">
                  Sisa bersih tercatat:{' '}
                  <span className="font-mono font-bold text-slate-800">
                    {formatRupiah(uangMasukSaatIni - refundAmount)}
                  </span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl border border-neutral-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" />
                )}
                <span>{isSubmitting ? 'Memproses...' : 'Batalkan Trip'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
