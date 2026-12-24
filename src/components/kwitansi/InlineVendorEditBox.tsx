import React, { useId, useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2, Phone, X } from 'lucide-react';
import {
  BillReconciliationRecord,
  computeVendorSettlementNumbers,
  updateBookingVendorInfo,
} from '../../services/billSyncService';
import { findVendorContact } from '../../data/vendorDirectory';
import { formatRupiah } from '../../utils/kwitansiExport';

interface InlineVendorEditBoxProps {
  record: BillReconciliationRecord;
  knownVendors: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
  compact?: boolean;
}

function parseNumericDigits(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

export const InlineVendorEditBox: React.FC<InlineVendorEditBoxProps> = ({
  record,
  knownVendors,
  onClose,
  onSaved,
  compact = false,
}) => {
  const datalistId = useId();
  const initialVendorCost = Math.max(
    0,
    Math.round(Number(record.vendorLumpSum || record.totalVendor || 0))
  );

  const [vendorName, setVendorName] = useState<string>(record.vendorName || '');
  const [vendorLumpSum, setVendorLumpSum] = useState<number>(initialVendorCost);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewCalc = useMemo(() => {
    const extraCost = Math.max(0, Math.round(Number(record.extraCost) || 0));
    const totalVendor = Math.max(0, vendorLumpSum) + extraCost;
    const calc = computeVendorSettlementNumbers({
      ...record,
      vendorMode: 'lump_sum',
      vendorLumpSum: Math.max(0, vendorLumpSum),
      totalVendor,
    });
    const netIncome = Math.max(0, Number(record.totalCustomer) || 0) - calc.hargaVendor;
    return { calc, netIncome };
  }, [record, vendorLumpSum]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (record.status === 'finalized') {
      setErrorMsg('Transaksi sudah difinalisasi dan tidak dapat diubah.');
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await updateBookingVendorInfo(record, {
        vendorName,
        vendorLumpSum,
      });
      onSaved(
        `Vendor & harga untuk ${record.customerName || record.receiptNumber} disimpan (${
          vendorName.trim() || 'Tanpa Vendor'
        } · ${formatRupiah(vendorLumpSum)}).`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data vendor.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className={`rounded-xl border border-sky-200 bg-sky-50/70 ${
        compact ? 'p-3 space-y-2.5' : 'mt-3 p-3.5 space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-extrabold text-[#071A2B]">
          Isi / Edit Nama Vendor &amp; Harga Setor Vendor
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          aria-label="Tutup editor vendor"
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-white/80 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <div className="sm:col-span-5">
          <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
            Nama Vendor / Operator
          </label>
          <input
            type="text"
            list={datalistId}
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
            placeholder="Contoh: Bagus Malang"
            className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
          />
          <datalist id={datalistId}>
            {knownVendors.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {(() => {
            const matched = findVendorContact(vendorName);
            return matched ? (
              <div className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold text-emerald-700">
                <Phone className="w-3 h-3" />
                <span>WA Terhubung: {matched.phoneDisplay}</span>
              </div>
            ) : null;
          })()}
        </div>

        <div className="sm:col-span-4">
          <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
            Harga / Setor Vendor (Rp)
          </label>
          <input
            type="text"
            inputMode="numeric"
            value={vendorLumpSum > 0 ? vendorLumpSum.toLocaleString('id-ID') : ''}
            onChange={(e) => setVendorLumpSum(parseNumericDigits(e.target.value))}
            placeholder="0"
            className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
          />
        </div>

        <div className="sm:col-span-3 flex items-center gap-1.5">
          <button
            type="submit"
            disabled={isSaving}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>{isSaving ? 'Simpan...' : 'Simpan'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-2.5 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-semibold text-slate-600 cursor-pointer"
          >
            Batal
          </button>
        </div>
      </div>

      {/* Quick-pick chips from previously used vendors */}
      {knownVendors.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold text-slate-500">Pilih cepat:</span>
          {knownVendors.slice(0, 14).map((v) => {
            const selected = vendorName.trim().toLowerCase() === v.toLowerCase();
            return (
              <button
                key={v}
                type="button"
                onClick={() => setVendorName(v)}
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#071A2B] text-white border-[#071A2B]'
                    : 'bg-white text-slate-700 border-neutral-300 hover:border-[#0996F5] hover:text-[#0996F5]'
                }`}
              >
                {v}
              </button>
            );
          })}
        </div>
      )}

      {/* Live calculation preview */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 border-t border-sky-200/80 text-[11px] text-slate-600">
        <span>
          Sisa Bayar Vendor:{' '}
          <strong
            className={`font-mono ${
              previewCalc.calc.sisaBayarVendor < 0
                ? 'text-emerald-700'
                : previewCalc.calc.sisaBayarVendor > 0
                ? 'text-amber-700'
                : 'text-slate-700'
            }`}
          >
            {previewCalc.calc.sisaBayarVendor < 0
              ? `-${formatRupiah(Math.abs(previewCalc.calc.sisaBayarVendor))}`
              : formatRupiah(previewCalc.calc.sisaBayarVendor)}
          </strong>
        </span>
        <span>
          Pemasukan Bersih:{' '}
          <strong
            className={`font-mono ${
              previewCalc.netIncome < 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {previewCalc.netIncome < 0
              ? `-${formatRupiah(Math.abs(previewCalc.netIncome))}`
              : formatRupiah(previewCalc.netIncome)}
          </strong>
        </span>
        {(Number(record.extraCost) || 0) > 0 && (
          <span className="text-slate-500">
            (Termasuk biaya tambahan {formatRupiah(record.extraCost)})
          </span>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
    </form>
  );
};
