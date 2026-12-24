import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  FileDown,
  ImageDown,
  Loader2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import whiteLogoImg from '../assets/images/wisatabromo-footer-logo.png';
import {
  BillPublicInvoiceRecord,
  formatPaidOffDateLabel,
  subscribePublicInvoice,
} from '../services/billSyncService';
import {
  ADMIN_SIGNATURES,
  KWITANSI_LABELS,
  KWITANSI_LANGUAGE_OPTIONS,
  KwitansiLang,
  KwitansiStatus,
  createSecurityStampDataUrl,
  downloadKwitansiElementPDF,
  downloadKwitansiPNG,
  formatAmountInWords,
  formatReceiptDate,
  formatRupiah,
  getAdminSignaturePath,
} from '../utils/kwitansiExport';

interface PublicInvoicePageProps {
  invoiceCode: string;
  onBackToHome: () => void;
}

const PUBLIC_STATUS_COPY: Record<
  KwitansiLang,
  {
    liveTitle: string;
    liveSubtitle: string;
    paidOffBanner: string;
    paidOffDateLabel: string;
    rescheduleBanner: string;
    rescheduleFromLabel: string;
    cancelBanner: string;
    cancelPolicyLabel: string;
    refundLabel: string;
    notFoundTitle: string;
    notFoundDesc: string;
    loadingText: string;
    backHome: string;
    paxUnit: string;
    tripDetailsLabel: string;
    invoiceCodeLabel: string;
    downloadPng: string;
    downloadPdf: string;
    preparing: string;
    cancelledBadge: string;
    rescheduledBadge: string;
    paidMethodLabel: string;
  }
> = {
  id: {
    liveTitle: 'Kwitansi Resmi Real-Time',
    liveSubtitle: 'Terhubung langsung dengan sistem pembukuan WisataBromo.co',
    paidOffBanner: 'Pembayaran Telah Lunas & Terverifikasi',
    paidOffDateLabel: 'Tanggal Pelunasan',
    rescheduleBanner: 'Jadwal Trip Telah Di-Reschedule',
    rescheduleFromLabel: 'Jadwal sebelumnya',
    cancelBanner: 'Pemesanan Dibatalkan',
    cancelPolicyLabel: 'Kebijakan Pembatalan',
    refundLabel: 'Nominal Refund',
    notFoundTitle: 'Kwitansi Tidak Ditemukan',
    notFoundDesc: 'Kode kwitansi tidak valid atau belum terdaftar di sistem WisataBromo.co.',
    loadingText: 'Memuat status kwitansi real-time...',
    backHome: 'Ke Beranda WisataBromo.co',
    paxUnit: 'Pax',
    tripDetailsLabel: 'RINCIAN PAKET & LAYANAN',
    invoiceCodeLabel: 'Kode Verifikasi',
    downloadPng: 'Unduh PNG',
    downloadPdf: 'Unduh PDF',
    preparing: 'Menyiapkan...',
    cancelledBadge: 'DIBATALKAN',
    rescheduledBadge: 'RESCHEDULED',
    paidMethodLabel: 'Metode Pelunasan',
  },
  en: {
    liveTitle: 'Live Official Receipt',
    liveSubtitle: 'Synced in real time with WisataBromo.co accounting system',
    paidOffBanner: 'Payment Verified & Paid in Full',
    paidOffDateLabel: 'Paid Off Date',
    rescheduleBanner: 'Trip Schedule Has Been Rescheduled',
    rescheduleFromLabel: 'Previous date',
    cancelBanner: 'Booking Cancelled',
    cancelPolicyLabel: 'Cancellation Policy',
    refundLabel: 'Refund Amount',
    notFoundTitle: 'Receipt Not Found',
    notFoundDesc: 'The invoice code is invalid or not yet registered in WisataBromo.co.',
    loadingText: 'Loading live receipt status...',
    backHome: 'Back to WisataBromo.co',
    paxUnit: 'Pax',
    tripDetailsLabel: 'PACKAGE & SERVICE DETAILS',
    invoiceCodeLabel: 'Verification Code',
    downloadPng: 'Download PNG',
    downloadPdf: 'Download PDF',
    preparing: 'Preparing...',
    cancelledBadge: 'CANCELLED',
    rescheduledBadge: 'RESCHEDULED',
    paidMethodLabel: 'Settlement Method',
  },
  zh: {
    liveTitle: '官方实时电子收据',
    liveSubtitle: '与 WisataBromo.co 财务系统实时同步',
    paidOffBanner: '款项已付清并通过官方核验',
    paidOffDateLabel: '付清日期',
    rescheduleBanner: '行程日期已改期',
    rescheduleFromLabel: '原定日期',
    cancelBanner: '订单已取消',
    cancelPolicyLabel: '取消政策',
    refundLabel: '退款金额',
    notFoundTitle: '未找到电子收据',
    notFoundDesc: '收据编号无效或尚未在 WisataBromo.co 系统中登记。',
    loadingText: '正在加载实时收据状态...',
    backHome: '返回 WisataBromo.co 首页',
    paxUnit: '人',
    tripDetailsLabel: '套餐与服务明细',
    invoiceCodeLabel: '官方核验码',
    downloadPng: '下载 PNG',
    downloadPdf: '下载 PDF',
    preparing: '正在生成...',
    cancelledBadge: '已取消',
    rescheduledBadge: '已改期',
    paidMethodLabel: '结清方式',
  },
};

function formatPaidMethodDisplay(method: string, lang: KwitansiLang): string {
  const m = (method || '').toLowerCase();
  if (m === 'transfer_to_us') {
    return lang === 'zh' ? '银行转账至 WisataBromo.co' : lang === 'en' ? 'Bank Transfer to WisataBromo.co' : 'Transfer ke WisataBromo.co';
  }
  if (
    m === 'cash_onsite_vendor' ||
    m === 'cash_onsite' ||
    m === 'cash_to_vendor' ||
    m === 'transfer_to_vendor' ||
    m === 'cash' ||
    m.includes('vendor') ||
    m.includes('driver')
  ) {
    return lang === 'zh'
      ? '现场现金 / 转账支付'
      : lang === 'en'
      ? 'Cash / Transfer On-Site'
      : 'Tunai/TF di Lapangan';
  }
  if (!m || m === 'none') {
    return KWITANSI_LABELS[lang].paymentFallback;
  }
  return method;
}

export const PublicInvoicePage: React.FC<PublicInvoicePageProps> = ({
  invoiceCode,
  onBackToHome,
}) => {
  const [invoice, setInvoice] = useState<BillPublicInvoiceRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lang, setLang] = useState<KwitansiLang>('id');
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const receiptRef = useRef<HTMLDivElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [receiptNaturalHeight, setReceiptNaturalHeight] = useState(0);

  useEffect(() => {
    const prevBodyBg = document.body.style.backgroundColor;
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const prevHtmlOverflowX = document.documentElement.style.overflowX;
    document.body.style.backgroundColor = '#F8FAFC';
    document.documentElement.style.backgroundColor = '#F8FAFC';
    document.documentElement.style.overflowX = 'hidden';
    return () => {
      document.body.style.backgroundColor = prevBodyBg;
      document.documentElement.style.backgroundColor = prevHtmlBg;
      document.documentElement.style.overflowX = prevHtmlOverflowX;
    };
  }, []);

  useEffect(() => {
    setIsLoading(true);
    setLoadError(null);
    const unsubscribe = subscribePublicInvoice(
      invoiceCode,
      (record) => {
        setInvoice(record);
        setIsLoading(false);
      },
      (errMsg) => {
        setLoadError(errMsg);
        setIsLoading(false);
      }
    );
    return unsubscribe;
  }, [invoiceCode]);

  useEffect(() => {
    const container = previewContainerRef.current;
    const sheet = receiptRef.current;
    if (!container || !sheet || !invoice) return;

    const updateMetrics = () => {
      const availableW = container.clientWidth;
      if (availableW > 0) {
        setPreviewScale(Math.min(1, availableW / 680));
      }
      const h = sheet.offsetHeight;
      if (h > 0) {
        setReceiptNaturalHeight(h);
      }
    };

    updateMetrics();
    const ro = new ResizeObserver(updateMetrics);
    ro.observe(container);
    ro.observe(sheet);
    window.addEventListener('resize', updateMetrics);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [invoice, lang]);

  const labels = KWITANSI_LABELS[lang];
  const copy = PUBLIC_STATUS_COPY[lang];

  const derivedStatus: KwitansiStatus = invoice?.isPaidOff ? 'LUNAS' : 'DP';
  const effectivePaidAmount = invoice
    ? invoice.isPaidOff
      ? invoice.totalAmount
      : invoice.dpPaidAmount
    : 0;
  const effectiveRemaining = invoice
    ? invoice.isPaidOff
      ? 0
      : Math.max(0, invoice.remainingBalance)
    : 0;
  const isCancelled = invoice?.bookingStatus === 'cancelled';
  const isRescheduled =
    !isCancelled &&
    (invoice?.bookingStatus === 'rescheduled' || Boolean(invoice?.rescheduleFromDate));

  const stampDateSource = useMemo(() => {
    if (!invoice) return '';
    if (invoice.isPaidOff && invoice.paidOffAt) {
      return invoice.paidOffAt.split('T')[0];
    }
    return invoice.tripDate || new Date().toISOString().split('T')[0];
  }, [invoice]);

  const securityStampDataUrl = useMemo(() => {
    if (!invoice || isCancelled) return '';
    return createSecurityStampDataUrl({
      receiptNumber: invoice.receiptNumber || invoice.invoiceCode,
      receiptDate: stampDateSource,
      customerName: invoice.customerName,
      paidAmount: effectivePaidAmount,
      status: derivedStatus,
      adminKey: 'achmad',
      language: lang,
    });
  }, [invoice, isCancelled, stampDateSource, effectivePaidAmount, derivedStatus, lang]);

  const handleDownloadPng = async () => {
    if (!receiptRef.current || !invoice) return;
    setIsExportingPng(true);
    try {
      await downloadKwitansiPNG(receiptRef.current, invoice.receiptNumber || invoice.invoiceCode, lang);
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!receiptRef.current || !invoice) return;
    setIsExportingPdf(true);
    try {
      await downloadKwitansiElementPDF(receiptRef.current, invoice.receiptNumber || invoice.invoiceCode, lang);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const statusBadgeStyle = isCancelled
    ? { backgroundColor: '#FEE2E2', color: '#B91C1C', borderColor: '#FECACA', label: copy.cancelledBadge }
    : invoice?.isPaidOff
    ? { backgroundColor: '#DCFCE7', color: '#166534', borderColor: '#BBF7D0', label: labels.statusBadge.LUNAS }
    : { backgroundColor: '#FEF3C7', color: '#92400E', borderColor: '#FDE68A', label: labels.statusBadge.DP };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 w-full bg-white/95 backdrop-blur-md border-b border-neutral-200">
        <div className="max-w-4xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-lg border border-neutral-200 text-xs font-semibold text-slate-700 hover:bg-neutral-50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">WisataBromo.co</span>
            </button>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">{copy.liveTitle}</div>
              <div className="text-[11px] text-slate-500 hidden sm:block truncate">{copy.liveSubtitle}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="inline-flex items-center rounded-lg border border-neutral-300 bg-white p-0.5"
              role="radiogroup"
              aria-label="Pilih bahasa kwitansi"
            >
              {KWITANSI_LANGUAGE_OPTIONS.map((opt) => {
                const active = lang === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setLang(opt.code)}
                    className={`px-2 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                      active ? 'bg-[#071A2B] text-white' : 'text-slate-600 hover:bg-neutral-100'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
            {invoice && (
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  disabled={isExportingPng}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 disabled:opacity-60 text-xs font-semibold text-slate-900 cursor-pointer"
                >
                  <ImageDown className="w-3.5 h-3.5 text-[#0996F5]" />
                  <span>{isExportingPng ? copy.preparing : copy.downloadPng}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isExportingPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#071A2B] hover:bg-[#0f2c47] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>{isExportingPdf ? copy.preparing : copy.downloadPdf}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-4xl w-full mx-auto px-3.5 sm:px-6 pt-5 pb-24 sm:pb-10 flex-1">
        {isLoading ? (
          <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center shadow-xs">
            <Loader2 className="w-8 h-8 animate-spin text-[#0996F5] mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-700">{copy.loadingText}</p>
            <p className="text-xs font-mono text-slate-400 mt-1">{invoiceCode}</p>
          </div>
        ) : loadError ? (
          <div className="bg-white border border-red-200 rounded-2xl p-8 text-center shadow-xs">
            <AlertCircle className="w-9 h-9 text-red-500 mx-auto mb-3" />
            <h1 className="text-base font-bold text-slate-900">Gagal Memuat Kwitansi</h1>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">{loadError}</p>
            <button
              type="button"
              onClick={onBackToHome}
              className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#071A2B] text-white text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{copy.backHome}</span>
            </button>
          </div>
        ) : !invoice ? (
          <div className="bg-white border border-neutral-200 rounded-2xl p-8 sm:p-10 text-center shadow-xs">
            <ShieldCheck className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h1 className="text-lg font-bold text-slate-900">{copy.notFoundTitle}</h1>
            <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto">{copy.notFoundDesc}</p>
            <div className="mt-3 inline-block rounded-lg bg-slate-100 px-3 py-1 text-xs font-mono text-slate-600">
              {invoiceCode}
            </div>
            <div className="mt-6">
              <button
                type="button"
                onClick={onBackToHome}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#071A2B] hover:bg-[#0f2c47] text-white text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{copy.backHome}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Live Status Banner */}
            {isCancelled ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-3">
                <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm text-red-900">
                  <div className="font-bold">{copy.cancelBanner}</div>
                  {(invoice.cancelPolicy && invoice.cancelPolicy !== 'none') || invoice.refundAmount > 0 ? (
                    <div className="text-red-700 mt-0.5">
                      {invoice.cancelPolicy && invoice.cancelPolicy !== 'none'
                        ? `${copy.cancelPolicyLabel}: ${invoice.cancelPolicy}`
                        : ''}
                      {invoice.refundAmount > 0
                        ? `${invoice.cancelPolicy && invoice.cancelPolicy !== 'none' ? ' · ' : ''}${copy.refundLabel}: ${formatRupiah(invoice.refundAmount)}`
                        : ''}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : invoice.isPaidOff ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm text-emerald-950">
                  <div className="font-bold">{copy.paidOffBanner}</div>
                  <div className="text-emerald-800 mt-0.5">
                    {invoice.paidOffAt
                      ? `${copy.paidOffDateLabel}: ${formatReceiptDate(invoice.paidOffAt.split('T')[0], lang)}`
                      : `${copy.paidMethodLabel}: ${formatPaidMethodDisplay(invoice.paidOffMethod, lang)}`}
                  </div>
                </div>
              </div>
            ) : null}

            {isRescheduled && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 flex items-start gap-3">
                <CalendarClock className="w-5 h-5 text-[#0996F5] shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm text-sky-950">
                  <div className="font-bold">{copy.rescheduleBanner}</div>
                  {invoice.rescheduleFromDate && (
                    <div className="text-sky-800 mt-0.5">
                      {copy.rescheduleFromLabel}: {formatReceiptDate(invoice.rescheduleFromDate, lang)} →{' '}
                      <span className="font-bold">{formatReceiptDate(invoice.tripDate, lang)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Auto-Scaled Live Receipt Sheet */}
            <div
              ref={previewContainerRef}
              data-kwitansi-preview-frame="true"
              className="w-full overflow-hidden rounded-xl"
              style={{
                height:
                  previewScale < 1 && receiptNaturalHeight > 0
                    ? `${Math.ceil(receiptNaturalHeight * previewScale)}px`
                    : 'auto',
              }}
            >
              <div
                data-kwitansi-preview-scaler="true"
                style={{
                  width: previewScale < 1 ? '680px' : '100%',
                  transform: previewScale < 1 ? `scale(${previewScale})` : 'none',
                  transformOrigin: 'top left',
                }}
              >
                <div
                  ref={receiptRef}
                  lang={lang === 'zh' ? 'zh-CN' : lang}
                  style={{
                    width: previewScale < 1 ? '680px' : '100%',
                    minWidth: '680px',
                    backgroundColor: '#FFFFFF',
                    color: '#0F172A',
                    border: '1px solid #E2E8F0',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    fontFamily:
                      "'Plus Jakarta Sans', 'PingFang SC', 'Noto Sans SC', 'Hiragino Sans GB', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
                    boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
                  }}
                >
                  {/* Kop Navy + White Logo */}
                  <div
                    style={{
                      backgroundColor: '#071A2B',
                      color: '#FFFFFF',
                      padding: '24px 28px 22px 28px',
                      borderBottom: '4px solid #0996F5',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '16px',
                    }}
                  >
                    <div>
                      <img
                        src={whiteLogoImg || '/wisatabromo-footer-logo.png'}
                        alt="WisataBromo.co"
                        style={{ height: '46px', width: 'auto', objectFit: 'contain', display: 'block', marginBottom: '8px' }}
                      />
                      <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#E2E8F0', lineHeight: 1.5 }}>
                        PT Global Travel Healing
                      </div>
                      <div style={{ fontSize: '11px', color: '#94A3B8', lineHeight: 1.5 }}>
                        WA: +62 812 2229 0318 · cs@wisatabromo.co · wisatabromo.co
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: '24px', fontWeight: 800, letterSpacing: '0.06em', color: '#FFFFFF', lineHeight: 1.1 }}>
                        {labels.docTitle}
                      </div>
                      <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.12em', color: '#7DD3FC', marginTop: '4px' }}>
                        {labels.docSubtitle}
                      </div>
                      <div
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#FFFFFF',
                          marginTop: '8px',
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        }}
                      >
                        {labels.noPrefix}
                        {invoice.receiptNumber || invoice.invoiceCode}
                      </div>
                    </div>
                  </div>

                  {/* Body */}
                  <div style={{ padding: '24px 28px 26px 28px', backgroundColor: '#FFFFFF' }}>
                    {/* Customer & Status Box */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '20px',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        padding: '16px 18px',
                        marginBottom: '16px',
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '4px' }}>
                          {labels.receivedFrom}
                        </div>
                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', marginBottom: '4px' }}>
                          {invoice.customerName || labels.customerFallback}
                        </div>
                        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#1E293B', lineHeight: 1.5 }}>
                          {invoice.tripTitle}
                        </div>
                        <div style={{ fontSize: '12px', color: '#334155', marginTop: '4px', lineHeight: 1.5, fontWeight: 600 }}>
                          {[
                            invoice.tripDate
                              ? `${
                                  (invoice.tripTime || '').toLowerCase().includes('panorama')
                                    ? labels.panoramaDateLabel
                                    : labels.sunriseDateLabel
                                }: ${formatReceiptDate(invoice.tripDate, lang)}`
                              : '',
                            invoice.tripOrigin ? `${labels.pickupPrefix}: ${invoice.tripOrigin}` : '',
                            invoice.paxCount ? `${invoice.paxCount} ${copy.paxUnit}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                        {invoice.tripTime && (
                          <div style={{ fontSize: '11.5px', color: '#0369A1', marginTop: '3px', fontWeight: 700 }}>
                            {lang === 'zh'
                              ? '出发 / 接送时间: '
                              : lang === 'en'
                              ? 'Pickup / Departure: '
                              : 'Berangkat / Jemput: '}
                            {invoice.tripTime}
                          </div>
                        )}
                        {isRescheduled && invoice.rescheduleFromDate && (
                          <div style={{ fontSize: '11.5px', color: '#0369A1', marginTop: '4px', fontWeight: 700 }}>
                            {copy.rescheduleFromLabel}: {formatReceiptDate(invoice.rescheduleFromDate, lang)}
                          </div>
                        )}
                      </div>

                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '4px' }}>
                          {copy.invoiceCodeLabel}
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 700,
                            color: '#0F172A',
                            marginBottom: '10px',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          }}
                        >
                          {invoice.invoiceCode}
                        </div>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '5px 12px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 800,
                            letterSpacing: '0.06em',
                            backgroundColor: statusBadgeStyle.backgroundColor,
                            color: statusBadgeStyle.color,
                            border: `1px solid ${statusBadgeStyle.borderColor}`,
                          }}
                        >
                          {statusBadgeStyle.label}
                        </span>
                        {!isCancelled && invoice.isPaidOff && invoice.paidOffAt && (
                          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#166534', marginTop: '6px' }}>
                            {copy.paidOffDateLabel}: {formatPaidOffDateLabel(invoice.paidOffAt)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Amount in Words */}
                    <div
                      style={{
                        backgroundColor: '#EFF6FF',
                        border: '1px solid #BFDBFE',
                        borderRadius: '8px',
                        padding: '12px 16px',
                        marginBottom: '20px',
                      }}
                    >
                      <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#1E40AF', marginBottom: '4px' }}>
                        {labels.amountInWordsLabel}
                      </div>
                      <div
                        style={{
                          fontSize: '13.5px',
                          fontWeight: 700,
                          fontStyle: lang === 'zh' ? 'normal' : 'italic',
                          color: '#0F172A',
                          lineHeight: 1.45,
                        }}
                      >
                        "{formatAmountInWords(effectivePaidAmount, lang)}"
                      </div>
                    </div>

                    {/* Items Summary */}
                    <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color: '#334155', marginBottom: '8px' }}>
                      {copy.tripDetailsLabel}
                    </div>
                    <div
                      style={{
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        overflow: 'hidden',
                        marginBottom: '20px',
                      }}
                    >
                      {(invoice.itemsSummary.length > 0
                        ? invoice.itemsSummary
                        : [`1. ${invoice.tripTitle} (${invoice.paxCount} ${copy.paxUnit}) — ${formatRupiah(invoice.totalAmount)}`]
                      ).map((line, idx) => (
                        <div
                          key={idx}
                          style={{
                            padding: '10px 14px',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            color: '#0F172A',
                            backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                            borderBottom:
                              idx === (invoice.itemsSummary.length > 0 ? invoice.itemsSummary.length : 1) - 1
                                ? 'none'
                                : '1px solid #E2E8F0',
                          }}
                        >
                          {line}
                        </div>
                      ))}
                    </div>

                    {/* Payment Info & Totals Split */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '20px',
                        marginBottom: '22px',
                      }}
                    >
                      <div
                        style={{
                          width: '48%',
                          backgroundColor: '#F8FAFC',
                          border: '1px solid #E2E8F0',
                          borderRadius: '8px',
                          padding: '14px 16px',
                        }}
                      >
                        <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '4px' }}>
                          {labels.paymentMethodLabel}
                        </div>
                        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', paddingBottom: '10px', borderBottom: '1px solid #E2E8F0', lineHeight: 1.45 }}>
                          {formatPaidMethodDisplay(invoice.paidOffMethod, lang)}
                        </div>
                        <div style={{ fontSize: '10px', fontWeight: 800, letterSpacing: '0.06em', color: '#1E40AF', marginTop: '10px', marginBottom: '6px' }}>
                          {labels.officialAccountsHeading}
                        </div>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.55 }}>
                          • {labels.officialAccounts[0]}
                        </div>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155', lineHeight: 1.55, marginTop: '2px' }}>
                          • {labels.officialAccounts[1]}
                        </div>
                      </div>

                      <div style={{ width: '48%' }}>
                        {invoice.discountAmount > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', padding: '5px 4px', color: '#16A34A' }}>
                            <span>{labels.discountLabel}</span>
                            <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontWeight: 700 }}>
                              -{formatRupiah(invoice.discountAmount)}
                            </span>
                          </div>
                        )}

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '13px',
                            fontWeight: 700,
                            padding: '8px 4px',
                            borderTop: invoice.discountAmount > 0 ? '1px solid #E2E8F0' : 'none',
                            color: '#0F172A',
                          }}
                        >
                          <span>{labels.grandTotalLabel}</span>
                          <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                            {formatRupiah(invoice.totalAmount)}
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            backgroundColor: '#071A2B',
                            color: '#FFFFFF',
                            borderRadius: '8px',
                            padding: '11px 14px',
                            marginTop: '6px',
                          }}
                        >
                          <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', color: '#CBD5E1' }}>
                            {labels.amountReceivedLabel}
                          </span>
                          <span
                            style={{
                              fontSize: '15px',
                              fontWeight: 800,
                              color: '#FFFFFF',
                              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                            }}
                          >
                            {formatRupiah(effectivePaidAmount)}
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            padding: '8px 4px 2px 4px',
                            color: effectiveRemaining > 0 ? '#B45309' : '#166534',
                          }}
                        >
                          <span>{labels.remainingBalanceLabel}</span>
                          <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                            {effectiveRemaining > 0 ? formatRupiah(effectiveRemaining) : labels.paidZeroLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Notes & Electronic Signature + Security Stamp */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '20px',
                        paddingTop: '18px',
                        borderTop: '1px solid #E2E8F0',
                      }}
                    >
                      <div style={{ width: '53%' }}>
                        <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: '#64748B', marginBottom: '6px' }}>
                          {labels.notesLabel}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#475569', lineHeight: 1.6 }}>
                          {labels.defaultNote}
                        </div>
                      </div>

                      <div style={{ width: '43%', textAlign: 'center', position: 'relative' }}>
                        <div style={{ fontSize: '11.5px', color: '#475569' }}>
                          {labels.cityPrefix}
                          {formatReceiptDate(stampDateSource, lang)}
                        </div>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0F172A', marginTop: '2px' }}>
                          {labels.receiverRole}
                        </div>

                        <div
                          style={{
                            position: 'relative',
                            height: '78px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            margin: '4px 0',
                          }}
                        >
                          {securityStampDataUrl && (
                            <img
                              src={securityStampDataUrl}
                              alt={`Stempel Resmi ${labels.stampText[derivedStatus].title}`}
                              style={{
                                position: 'absolute',
                                left: '2px',
                                top: '-22px',
                                width: '120px',
                                height: '120px',
                                objectFit: 'contain',
                                pointerEvents: 'none',
                                zIndex: 2,
                                opacity: 0.94,
                              }}
                            />
                          )}
                          <img
                            src={getAdminSignaturePath('achmad')}
                            alt="Tanda Tangan Elektronik WisataBromo.co"
                            style={{
                              maxHeight: '68px',
                              maxWidth: '165px',
                              width: 'auto',
                              height: 'auto',
                              objectFit: 'contain',
                              display: 'block',
                              position: 'relative',
                              zIndex: 1,
                              marginLeft: '22px',
                            }}
                          />
                        </div>

                        <div style={{ borderTop: '1px solid #94A3B8', paddingTop: '6px', position: 'relative', zIndex: 3 }}>
                          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>
                            {ADMIN_SIGNATURES.achmad.defaultIssuerName}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748B', marginTop: '1px' }}>
                            PT Global Travel Healing
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Terms & Conditions */}
                    <div
                      style={{
                        marginTop: '20px',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        padding: '14px 16px',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 800,
                          letterSpacing: '0.06em',
                          color: '#0F172A',
                          marginBottom: '8px',
                        }}
                      >
                        {labels.termsHeading}
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#334155', lineHeight: 1.55 }}>
                        {labels.terms.map((term, index) => (
                          <div key={index} style={{ marginBottom: index === labels.terms.length - 1 ? '0px' : '4px' }}>
                            {term}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Footer */}
                  <div
                    style={{
                      backgroundColor: '#F8FAFC',
                      borderTop: '1px solid #E2E8F0',
                      padding: '10px 28px',
                      textAlign: 'center',
                      fontSize: '10.5px',
                      color: '#64748B',
                    }}
                  >
                    {labels.footerLine}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Download Bar */}
      {invoice && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-neutral-200 px-3.5 py-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={isExportingPng}
              className="inline-flex items-center justify-center gap-1.5 h-11 px-3 rounded-xl border border-neutral-300 bg-white active:scale-[0.98] disabled:opacity-60 text-xs font-bold text-slate-900 whitespace-nowrap cursor-pointer"
            >
              <ImageDown className="w-4 h-4 text-[#0996F5] shrink-0" />
              <span>{isExportingPng ? copy.preparing : copy.downloadPng}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center justify-center gap-1.5 h-11 px-3 rounded-xl bg-[#071A2B] active:scale-[0.98] disabled:opacity-60 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span>{isExportingPdf ? copy.preparing : copy.downloadPdf}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
