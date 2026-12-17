import React, { useState } from 'react';
import { Ticket, CheckCircle2, AlertCircle, X, Loader2 } from 'lucide-react';
import { validateVoucherCode } from '../services/voucherService';
import { useLanguage } from '../i18n/LanguageContext';
import { BOOKING_MODAL_TRANSLATIONS } from '../i18n/bookingTranslations';
import { formatCurrencyByLang } from '../i18n/packageTranslations';

export interface AppliedVoucherState {
  code: string;
  discountAmount: number;
}

interface VoucherInputSectionProps {
  appliedVoucher: AppliedVoucherState | null;
  effectiveDiscount: number;
  onApplyVoucher: (voucher: AppliedVoucherState) => void;
  onRemoveVoucher: () => void;
}

export const VoucherInputSection: React.FC<VoucherInputSectionProps> = ({
  appliedVoucher,
  effectiveDiscount,
  onApplyVoucher,
  onRemoveVoucher,
}) => {
  const { language } = useLanguage();
  const bLabels = BOOKING_MODAL_TRANSLATIONS[language] || BOOKING_MODAL_TRANSLATIONS.id;
  const [inputCode, setInputCode] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleApply = async () => {
    const trimmed = inputCode.trim();
    if (!trimmed) {
      setErrorMsg(
        language === 'en'
          ? 'Please enter a voucher code first.'
          : language === 'zh'
          ? '请先输入优惠码。'
          : 'Masukkan kode voucher terlebih dahulu.'
      );
      return;
    }

    setIsChecking(true);
    setErrorMsg(null);

    const res = await validateVoucherCode(trimmed);
    setIsChecking(false);

    if (!res.valid || !res.code || !res.discountAmount) {
      setErrorMsg(
        language === 'en'
          ? 'Invalid or unrecognized voucher code.'
          : language === 'zh'
          ? '优惠码无效或不存在。'
          : 'Kode voucher tidak valid atau tidak terdaftar.'
      );
      return;
    }

    onApplyVoucher({
      code: res.code,
      discountAmount: res.discountAmount,
    });
    setInputCode('');
    setErrorMsg(null);
  };

  return (
    <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
          <Ticket className="w-3.5 h-3.5 text-slate-400" />
          <span>{bLabels.voucherSectionLabel}</span>
        </label>
      </div>

      {appliedVoucher ? (
        <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-black text-emerald-900 flex items-center gap-1.5 flex-wrap">
                <span className="font-mono tracking-wide">{appliedVoucher.code}</span>
                <span className="text-emerald-700 font-bold">
                  (-{formatCurrencyByLang(effectiveDiscount || appliedVoucher.discountAmount, language)})
                </span>
              </div>
              <div className="text-[11px] text-emerald-700 font-medium">
                {bLabels.voucherAppliedMsg}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onRemoveVoucher();
              setErrorMsg(null);
            }}
            className="px-2.5 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50 bg-white border border-rose-200 rounded-lg transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>{bLabels.voucherRemoveBtn}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={inputCode}
              onChange={(e) => {
                setInputCode(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApply();
                }
              }}
              maxLength={64}
              autoComplete="off"
              aria-label={bLabels.voucherSectionLabel}
              className="flex-1 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs sm:text-sm text-[#111318] font-mono uppercase focus:outline-none focus:border-slate-400"
            />
            <button
              type="button"
              onClick={handleApply}
              disabled={isChecking}
              className="px-3.5 py-2 bg-slate-700 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              {isChecking ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{bLabels.voucherCheckingBtn}</span>
                </>
              ) : (
                <span>{bLabels.voucherApplyBtn}</span>
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="text-[11px] text-rose-600 font-semibold flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
