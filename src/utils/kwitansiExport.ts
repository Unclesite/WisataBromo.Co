// jspdf and html2canvas are dynamically imported on demand when exporting PDF/PNG
// to keep initial page load fast and minimize HTTP requests.

export type KwitansiStatus = 'LUNAS' | 'DP' | 'CICILAN';
export type TripDateType = 'sunrise' | 'panorama';
export type KwitansiAdminKey = 'achmad' | 'fila';
export type KwitansiLang = 'id' | 'en' | 'zh';

export interface KwitansiItem {
  id: string;
  description: string;
  qty: number;
  unitPrice: number;
  source?: 'package' | 'wna' | 'pickup' | 'location' | 'drone' | 'photographer' | 'picnic' | 'custom';
}

export interface KwitansiData {
  language: KwitansiLang;
  receiptNumber: string;
  receiptDate: string; // YYYY-MM-DD
  status: KwitansiStatus;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  tripDateType: TripDateType;
  tripDate: string;
  pickupLocation: string;
  items: KwitansiItem[];
  discount: number;
  useManualTotal: boolean;
  manualTotal: number;
  paidAmount: number;
  customTerbilang: string;
  paymentMethod: string;
  notes: string;
  adminKey: KwitansiAdminKey;
  issuerName: string;
  issuerTitle: string;
  // Optional real-time sync metadata from wisatabromo.co bill
  paidOffAt?: string;
  bookingStatus?: string;
  rescheduleFromDate?: string;
  cancelPolicy?: string;
  refundAmount?: number;
  publicInvoiceCode?: string;
  departureScheduleText?: string;
}

export const KWITANSI_LANGUAGE_OPTIONS: Array<{
  code: KwitansiLang;
  shortLabel: string;
  label: string;
}> = [
  { code: 'id', shortLabel: 'ID', label: 'Indonesia' },
  { code: 'en', shortLabel: 'EN', label: 'English' },
  { code: 'zh', shortLabel: '中文', label: '中文' },
];

export const ADMIN_SIGNATURES: Record<
  KwitansiAdminKey,
  { key: KwitansiAdminKey; label: string; defaultIssuerName: string; signaturePath: string }
> = {
  achmad: {
    key: 'achmad',
    label: 'Admin Achmad',
    defaultIssuerName: 'Admin Achmad',
    signaturePath: '/assets/aistudio/SITE._20261221_014140_0000_9d82a3fd.png',
  },
  fila: {
    key: 'fila',
    label: 'Admin Fila',
    defaultIssuerName: 'Admin Fila',
    signaturePath: '/assets/aistudio/SITE._20261221_023858_0000_fc366452.png',
  },
};

export function getAdminSignaturePath(adminKey: KwitansiAdminKey): string {
  return ADMIN_SIGNATURES[adminKey]?.signaturePath || ADMIN_SIGNATURES.achmad.signaturePath;
}

export const KWITANSI_PAYMENT_PRESETS: Record<
  KwitansiLang,
  Array<{ id: 'bca' | 'ewallet' | 'cash'; label: string; value: string }>
> = {
  id: [
    {
      id: 'bca',
      label: 'TF Bank BCA',
      value: 'Transfer Bank BCA (5200888415 a/n PT Global Travel Healing)',
    },
    {
      id: 'ewallet',
      label: 'E-Wallet',
      value: 'E-Wallet DANA / OVO (08113212318 a/n Achmad J)',
    },
    {
      id: 'cash',
      label: 'Tunai/TF di Lapangan',
      value: 'Tunai/TF di Lapangan',
    },
  ],
  en: [
    {
      id: 'bca',
      label: 'TF Bank BCA',
      value: 'Bank Transfer BCA (5200888415 — PT Global Travel Healing)',
    },
    {
      id: 'ewallet',
      label: 'E-Wallet',
      value: 'E-Wallet DANA / OVO (08113212318 — Achmad J)',
    },
    {
      id: 'cash',
      label: 'Cash / On-Site TF',
      value: 'Cash / Transfer On-Site',
    },
  ],
  zh: [
    {
      id: 'bca',
      label: 'TF Bank BCA',
      value: 'BCA 银行转账（5200888415 — PT Global Travel Healing）',
    },
    {
      id: 'ewallet',
      label: 'E-Wallet',
      value: '电子钱包 DANA / OVO（08113212318 — Achmad J）',
    },
    {
      id: 'cash',
      label: '现场现金/转账',
      value: '现场现金 / 转账支付',
    },
  ],
};

export interface KwitansiLabels {
  docTitle: string;
  docSubtitle: string;
  noPrefix: string;
  filePrefix: string;
  receivedFrom: string;
  customerFallback: string;
  guestFallback: string;
  receiptDateLabel: string;
  sunriseDateLabel: string;
  panoramaDateLabel: string;
  pickupPrefix: string;
  statusBadge: Record<KwitansiStatus, string>;
  stampText: Record<KwitansiStatus, { title: string; subTitle: string }>;
  amountInWordsLabel: string;
  itemsSectionTitle: string;
  colNo: string;
  colDesc: string;
  colQty: string;
  colUnitPrice: string;
  colSubtotal: string;
  paymentMethodLabel: string;
  paymentFallback: string;
  officialAccountsHeading: string;
  officialAccounts: readonly [string, string];
  subtotalLabel: string;
  discountLabel: string;
  grandTotalLabel: string;
  amountReceivedLabel: string;
  remainingBalanceLabel: string;
  paidZeroLabel: string;
  notesLabel: string;
  defaultNote: string;
  cityPrefix: string;
  receiverRole: string;
  termsHeading: string;
  terms: readonly string[];
  footerLine: string;
}

export const KWITANSI_LABELS: Record<KwitansiLang, KwitansiLabels> = {
  id: {
    docTitle: 'KWITANSI',
    docSubtitle: 'TANDA TERIMA PEMBAYARAN',
    noPrefix: 'No. ',
    filePrefix: 'Kwitansi',
    receivedFrom: 'SUDAH TERIMA DARI',
    customerFallback: 'Nama Pelanggan / Instansi',
    guestFallback: 'Pelanggan WisataBromo.co',
    receiptDateLabel: 'TANGGAL KWITANSI',
    sunriseDateLabel: 'Tanggal Sunrise',
    panoramaDateLabel: 'Tanggal Panorama',
    pickupPrefix: 'Start',
    statusBadge: {
      LUNAS: 'LUNAS',
      DP: 'DP / UANG MUKA',
      CICILAN: 'CICILAN',
    },
    stampText: {
      LUNAS: { title: 'LUNAS', subTitle: 'PEMBAYARAN SAH' },
      DP: { title: 'DP', subTitle: 'UANG MUKA SAH' },
      CICILAN: { title: 'CICILAN', subTitle: 'PEMBAYARAN SAH' },
    },
    amountInWordsLabel: 'UANG SEJUMLAH (TERBILANG)',
    itemsSectionTitle: 'UNTUK PEMBAYARAN / RINCIAN ITEM',
    colNo: 'NO',
    colDesc: 'DESKRIPSI PAKET / LAYANAN',
    colQty: 'QTY',
    colUnitPrice: 'HARGA SATUAN',
    colSubtotal: 'SUBTOTAL',
    paymentMethodLabel: 'METODE PEMBAYARAN',
    paymentFallback: 'Transfer Bank BCA',
    officialAccountsHeading: 'REKENING PEMBAYARAN RESMI WISATABROMO.CO:',
    officialAccounts: [
      'BANK BCA: 5200888415 a/n PT Global Travel Healing',
      'E-WALLET DANA & OVO: 08113212318 a/n Achmad J',
    ],
    subtotalLabel: 'Subtotal Item',
    discountLabel: 'Diskon / Potongan',
    grandTotalLabel: 'Total Tagihan',
    amountReceivedLabel: 'DITERIMA SEKARANG',
    remainingBalanceLabel: 'Sisa Pembayaran',
    paidZeroLabel: 'Rp 0 (Lunas)',
    notesLabel: 'CATATAN / KETERANGAN',
    defaultNote:
      'Kwitansi ini merupakan bukti tanda terima pembayaran resmi yang sah dari WisataBromo.co (PT Global Travel Healing).',
    cityPrefix: 'Malang, ',
    receiverRole: 'Penerima Pembayaran,',
    termsHeading: 'SYARAT & KETENTUAN PENTING:',
    terms: [
      '1. DP di bayar saat pendaftaran.',
      '2. Apabila terjadi pembatalan dari peserta maka DP dinyatakan hangus, Apabila terjadi pembatalan dari wisatabromo.co karena cuaca atau bencana alam atau kondisi lain dalam bentuk apapun maka DP di kembalikan 100%.',
      '3. Ketentuan Sisa Pembayaran: Untuk keberangkatan Start Surabaya wajib dilunasi maksimal H-1 sebelum keberangkatan. Untuk Start Malang dan Basecamp Jeep (Tosari, Sukapura, Gubugklakah) pelunasan dapat dilakukan pada hari H saat penjemputan (khusus di luar periode High Season), sedangkan pada periode High Season wajib lunas maksimal H-2 sebelum keberangkatan.',
      '4. Kwitansi ini adalah bukti pemesanan resmi yang dikonfirmasi oleh sistem WisataBromo.co.',
      '5. Mohon persiapkan pakaian hangat (jaket tebal, sarung tangan, syal, masker) karena suhu fajar Bromo mencapai 2°C – 10°C.',
    ],
    footerLine:
      'WisataBromo.co · PT Global Travel Healing · Jl. Raya Gubugklakah No. 147, Malang · Hotline +62 812 2229 0318',
  },
  en: {
    docTitle: 'RECEIPT',
    docSubtitle: 'OFFICIAL PAYMENT CONFIRMATION',
    noPrefix: 'No. ',
    filePrefix: 'Receipt-EN',
    receivedFrom: 'RECEIVED FROM',
    customerFallback: 'Customer / Company Name',
    guestFallback: 'WisataBromo.co Guest',
    receiptDateLabel: 'RECEIPT DATE',
    sunriseDateLabel: 'Sunrise Date',
    panoramaDateLabel: 'Panorama Date',
    pickupPrefix: 'Pickup',
    statusBadge: {
      LUNAS: 'PAID IN FULL',
      DP: 'DEPOSIT (DP)',
      CICILAN: 'INSTALLMENT',
    },
    stampText: {
      LUNAS: { title: 'PAID', subTitle: 'VERIFIED PAYMENT' },
      DP: { title: 'DEPOSIT', subTitle: 'VERIFIED DP' },
      CICILAN: { title: 'PARTIAL', subTitle: 'INSTALLMENT PAID' },
    },
    amountInWordsLabel: 'AMOUNT IN WORDS',
    itemsSectionTitle: 'PAYMENT FOR / ITEMIZED DETAILS',
    colNo: 'NO',
    colDesc: 'PACKAGE / SERVICE DESCRIPTION',
    colQty: 'QTY',
    colUnitPrice: 'UNIT PRICE',
    colSubtotal: 'SUBTOTAL',
    paymentMethodLabel: 'PAYMENT METHOD',
    paymentFallback: 'Bank Transfer BCA',
    officialAccountsHeading: 'OFFICIAL PAYMENT ACCOUNTS (WISATABROMO.CO):',
    officialAccounts: [
      'BANK BCA: 5200888415 — PT Global Travel Healing',
      'E-WALLET DANA & OVO: 08113212318 — Achmad J',
    ],
    subtotalLabel: 'Items Subtotal',
    discountLabel: 'Discount / Voucher',
    grandTotalLabel: 'Total Amount',
    amountReceivedLabel: 'AMOUNT RECEIVED',
    remainingBalanceLabel: 'Balance Due',
    paidZeroLabel: 'Rp 0 (Paid in Full)',
    notesLabel: 'NOTES / REMARKS',
    defaultNote:
      'This receipt serves as an official and valid proof of payment issued by WisataBromo.co (PT Global Travel Healing).',
    cityPrefix: 'Malang, ',
    receiverRole: 'Received By,',
    termsHeading: 'IMPORTANT TERMS & CONDITIONS:',
    terms: [
      '1. Down Payment (DP) is required upon registration/booking.',
      '2. In the event of cancellation by the participant, the DP is non-refundable. If cancellation is made by WisataBromo.co due to severe weather, natural disasters, or any unforeseen operational conditions, the DP will be refunded 100%.',
      '3. Remaining Balance Policy: For Surabaya departures, full payment must be settled no later than 1 day before departure (D-1). For Malang City and Jeep Basecamp departures (Tosari, Sukapura, Gubugklakah), balance settlement can be made on the departure day upon pickup (outside High Season), whereas during High Season full payment is required no later than 2 days prior (D-2).',
      '4. This receipt is an official booking confirmation verified by the WisataBromo.co system.',
      '5. Please prepare warm clothing (thick jacket, gloves, scarf, mask) as Bromo dawn temperatures range from 2°C to 10°C.',
    ],
    footerLine:
      'WisataBromo.co · PT Global Travel Healing · Jl. Raya Gubugklakah No. 147, Malang · Hotline +62 812 2229 0318',
  },
  zh: {
    docTitle: '正式收据',
    docSubtitle: 'OFFICIAL PAYMENT RECEIPT · 付款凭证',
    noPrefix: '编号：',
    filePrefix: 'Receipt-ZH',
    receivedFrom: '付款人 / 客户名称',
    customerFallback: '客户姓名 / 公司名称',
    guestFallback: 'WisataBromo.co 贵宾',
    receiptDateLabel: '收据日期',
    sunriseDateLabel: '日出行程日期',
    panoramaDateLabel: '全景行程日期',
    pickupPrefix: '出发地点',
    statusBadge: {
      LUNAS: '已全额付清',
      DP: '已付定金 (DP)',
      CICILAN: '分期付款',
    },
    stampText: {
      LUNAS: { title: '已付清', subTitle: '官方认证收据' },
      DP: { title: '已付定金', subTitle: '官方定金凭证' },
      CICILAN: { title: '分期已付', subTitle: '官方认证收据' },
    },
    amountInWordsLabel: '实收金额大写（印尼盾 IDR）',
    itemsSectionTitle: '付款明细 / 行程服务项目',
    colNo: '序号',
    colDesc: '行程套餐 / 服务描述',
    colQty: '数量',
    colUnitPrice: '单价',
    colSubtotal: '小计',
    paymentMethodLabel: '付款方式',
    paymentFallback: 'BCA 银行转账',
    officialAccountsHeading: 'WISATABROMO.CO 官方收款账户：',
    officialAccounts: [
      'BCA 银行：5200888415（户名：PT Global Travel Healing）',
      '电子钱包 DANA & OVO：08113212318（户名：Achmad J）',
    ],
    subtotalLabel: '项目小计',
    discountLabel: '优惠 / 折扣',
    grandTotalLabel: '应付总额',
    amountReceivedLabel: '本次实收金额',
    remainingBalanceLabel: '待付尾款',
    paidZeroLabel: 'Rp 0（已付清）',
    notesLabel: '备注 / 说明',
    defaultNote:
      '本收据为 WisataBromo.co（PT Global Travel Healing）出具的官方有效付款凭证。',
    cityPrefix: '玛琅（Malang），',
    receiverRole: '收款方确认签章：',
    termsHeading: '重要条款与须知：',
    terms: [
      '1. 报名预订时需支付定金（DP）。',
      '2. 若因游客个人原因取消行程，定金不予退还；若因天气、自然灾害或其他不可抗力因素由 WisataBromo.co 取消行程，定金将 100% 全额退还。',
      '3. 尾款支付规定：泗水（Surabaya）出发的行程须最迟于出发前1天（H-1）结清尾款；玛琅（Malang）及吉普车大本营（Tosari、Sukapura、Gubugklakah）出发的行程在非旺季期间可于出发当日接送时支付尾款，旺季（High Season）期间须最迟于出发前2天（H-2）全额结清。',
      '4. 本收据为 WisataBromo.co 系统官方确认的正规预订凭证。',
      '5. 布罗莫火山清晨气温低至 2°C – 10°C，请务必自备保暖衣物（厚外套、手套、围巾、口罩）。',
    ],
    footerLine:
      'WisataBromo.co · PT Global Travel Healing · Jl. Raya Gubugklakah No. 147, Malang · 客服热线 +62 812 2229 0318',
  },
};

export const KWITANSI_OFFICIAL_ACCOUNTS = KWITANSI_LABELS.id.officialAccounts;
export const KWITANSI_TERMS = KWITANSI_LABELS.id.terms;

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatTanggalIndonesia(dateStr: string): string {
  return formatReceiptDate(dateStr, 'id');
}

export function formatReceiptDate(dateStr: string, lang: KwitansiLang = 'id'): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const monthIndex = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11 || !Number.isFinite(day)) {
    return dateStr;
  }

  if (lang === 'zh') {
    return `${year}年${monthIndex + 1}月${day}日`;
  }

  if (lang === 'en') {
    const enMonths = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    return `${enMonths[monthIndex]} ${day}, ${year}`;
  }

  const idMonths = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  return `${day} ${idMonths[monthIndex]} ${year}`;
}

function terbilangCore(n: number): string {
  const units = [
    '', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima',
    'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas',
  ];
  const val = Math.floor(Math.abs(n));
  if (val < 12) return units[val];
  if (val < 20) return `${terbilangCore(val - 10)} Belas`;
  if (val < 100) {
    const rest = val % 10;
    return `${terbilangCore(Math.floor(val / 10))} Puluh${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (val < 200) {
    const rest = val - 100;
    return `Seratus${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (val < 1000) {
    const rest = val % 100;
    return `${terbilangCore(Math.floor(val / 100))} Ratus${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (val < 2000) {
    const rest = val - 1000;
    return `Seribu${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (val < 1_000_000) {
    const rest = val % 1000;
    return `${terbilangCore(Math.floor(val / 1000))} Ribu${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (val < 1_000_000_000) {
    const rest = val % 1_000_000;
    return `${terbilangCore(Math.floor(val / 1_000_000))} Juta${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (val < 1_000_000_000_000) {
    const rest = val % 1_000_000_000;
    return `${terbilangCore(Math.floor(val / 1_000_000_000))} Miliar${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  const rest = val % 1_000_000_000_000;
  return `${terbilangCore(Math.floor(val / 1_000_000_000_000))} Triliun${rest ? ` ${terbilangCore(rest)}` : ''}`;
}

export function terbilangRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  if (safe === 0) return 'Nol Rupiah';
  return `${terbilangCore(safe).replace(/\s+/g, ' ').trim()} Rupiah`;
}

function englishWordsCore(n: number): string {
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const val = Math.floor(Math.abs(n));
  if (val < 20) return ones[val];
  if (val < 100) {
    const rest = val % 10;
    return `${tens[Math.floor(val / 10)]}${rest ? ` ${ones[rest]}` : ''}`;
  }
  if (val < 1000) {
    const rest = val % 100;
    return `${ones[Math.floor(val / 100)]} Hundred${rest ? ` ${englishWordsCore(rest)}` : ''}`;
  }
  if (val < 1_000_000) {
    const rest = val % 1000;
    return `${englishWordsCore(Math.floor(val / 1000))} Thousand${rest ? ` ${englishWordsCore(rest)}` : ''}`;
  }
  if (val < 1_000_000_000) {
    const rest = val % 1_000_000;
    return `${englishWordsCore(Math.floor(val / 1_000_000))} Million${rest ? ` ${englishWordsCore(rest)}` : ''}`;
  }
  if (val < 1_000_000_000_000) {
    const rest = val % 1_000_000_000;
    return `${englishWordsCore(Math.floor(val / 1_000_000_000))} Billion${rest ? ` ${englishWordsCore(rest)}` : ''}`;
  }
  const rest = val % 1_000_000_000_000;
  return `${englishWordsCore(Math.floor(val / 1_000_000_000_000))} Trillion${rest ? ` ${englishWordsCore(rest)}` : ''}`;
}

function chineseSectionCore(n: number): string {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const units = ['', '十', '百', '千'];
  let result = '';
  let zeroFlag = false;
  let num = n;
  let pos = 0;
  while (num > 0) {
    const d = num % 10;
    if (d === 0) {
      if (result && !zeroFlag) {
        zeroFlag = true;
        result = `零${result}`;
      }
    } else {
      zeroFlag = false;
      result = `${digits[d]}${units[pos]}${result}`;
    }
    num = Math.floor(num / 10);
    pos++;
  }
  return result.replace(/^一十/, '十');
}

function chineseNumberCore(n: number): string {
  if (n === 0) return '零';
  const bigUnits = ['', '万', '亿', '兆'];
  let num = Math.floor(Math.abs(n));
  let sectionIdx = 0;
  let result = '';
  let needZero = false;

  while (num > 0) {
    const section = num % 10000;
    if (section > 0) {
      let secStr = chineseSectionCore(section);
      if (needZero && !secStr.endsWith('零')) {
        result = `零${result}`;
      }
      result = `${secStr}${bigUnits[sectionIdx]}${result}`;
      needZero = section < 1000;
    } else if (result) {
      needZero = true;
    }
    num = Math.floor(num / 10000);
    sectionIdx++;
  }
  return result.replace(/零+/g, '零').replace(/零$/, '');
}

export function formatAmountInWords(amount: number, lang: KwitansiLang = 'id'): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  if (lang === 'en') {
    if (safe === 0) return 'Zero Indonesian Rupiah';
    return `${englishWordsCore(safe).replace(/\s+/g, ' ').trim()} Indonesian Rupiah`;
  }
  if (lang === 'zh') {
    if (safe === 0) return '零印尼盾';
    return `印尼盾${chineseNumberCore(safe)}整`;
  }
  return terbilangRupiah(safe);
}

export function computeKwitansiTotals(data: KwitansiData) {
  const itemsSubtotal = data.items.reduce((sum, item) => {
    const qty = Math.max(0, Number(item.qty) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    return sum + qty * price;
  }, 0);
  const safeDiscount = Math.max(0, Number(data.discount) || 0);
  const calculatedTotal = Math.max(0, itemsSubtotal - safeDiscount);
  const grandTotal = data.useManualTotal
    ? Math.max(0, Number(data.manualTotal) || 0)
    : calculatedTotal;
  const paidAmount = Math.max(0, Number(data.paidAmount) || 0);
  const remainingAmount = Math.max(0, grandTotal - paidAmount);

  return {
    itemsSubtotal,
    safeDiscount,
    grandTotal,
    paidAmount,
    remainingAmount,
  };
}

function getSafeFilename(receiptNumber: string, ext: 'pdf' | 'png', lang: KwitansiLang = 'id'): string {
  const clean = (receiptNumber || 'KWITANSI')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'KWITANSI';
  const prefix = KWITANSI_LABELS[lang]?.filePrefix || 'Kwitansi';
  return `${prefix}-${clean}.${ext}`;
}

async function loadImageAsDataUrl(src: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    return await new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve({
            dataUrl: canvas.toDataURL('image/png'),
            width: canvas.width,
            height: canvas.height,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  } catch {
    return null;
  }
}

function hashReceiptPayload(
  data: Pick<KwitansiData, 'receiptNumber' | 'receiptDate' | 'customerName' | 'paidAmount' | 'status' | 'adminKey'>
) {
  const payload = [
    'GTH-WB-SEAL-V2-2026',
    data.receiptNumber.trim().toUpperCase(),
    data.receiptDate,
    data.customerName.trim().toUpperCase(),
    String(Math.round(Number(data.paidAmount) || 0)),
    data.status,
    data.adminKey.toUpperCase(),
  ].join('|');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x243f6a88;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i + 1) * 31;
    h2 = Math.imul(h2, 0x85ebca6b);
    h3 ^= (ch << 3) ^ (i * 17);
    h3 = Math.imul(h3, 0xc2b2ae35);
  }
  const u1 = h1 >>> 0;
  const u2 = h2 >>> 0;
  const u3 = h3 >>> 0;

  const part1 = (u1 % 0xffff).toString(16).toUpperCase().padStart(4, '0');
  const part2 = (u2 % 0xffff).toString(16).toUpperCase().padStart(4, '0');

  // Generate 55 deterministic bits for the 5x11 micro security matrix
  const bits: number[] = [];
  let seed = u1 ^ u2 ^ u3;
  for (let i = 0; i < 55; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    bits.push((seed >>> 28) & 1);
  }

  // Deterministic slight organic stamp tilt between -15.5 deg and -9.5 deg
  const tiltDeg = -15.5 + ((u3 % 600) / 100);

  return {
    code: `WB-${part1}-${part2}`,
    bits,
    u1,
    u2,
    u3,
    tiltDeg,
  };
}

export function computeKwitansiSecurityCode(
  data: Pick<KwitansiData, 'receiptNumber' | 'receiptDate' | 'customerName' | 'paidAmount' | 'status' | 'adminKey'>
): string {
  return hashReceiptPayload(data).code;
}

function drawArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  radius: number,
  startAngle: number,
  endAngle: number,
  isBottom: boolean
) {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const step = chars.length > 1 ? (endAngle - startAngle) / (chars.length - 1) : 0;

  chars.forEach((char, idx) => {
    const angle = isBottom ? endAngle - idx * step : startAngle + idx * step;
    ctx.save();
    ctx.rotate(angle);
    if (isBottom) {
      ctx.translate(0, radius);
      ctx.rotate(Math.PI);
    } else {
      ctx.translate(0, -radius);
    }
    ctx.fillText(char, 0, 0);
    ctx.restore();
  });
}

function drawFullCircleMicroText(
  ctx: CanvasRenderingContext2D,
  phrase: string,
  radius: number
) {
  const repeated = `${phrase}${phrase}${phrase}`;
  const chars = Array.from(repeated);
  const step = (Math.PI * 2) / chars.length;
  chars.forEach((ch, idx) => {
    const angle = idx * step;
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(0, -radius);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
}

function drawBromoCalderaEmblem(
  ctx: CanvasRenderingContext2D,
  primaryInk: string,
  accentInk: string
) {
  ctx.save();
  ctx.translate(0, -112);

  // Subtle sunrise rays behind Mount Bromo peaks
  ctx.strokeStyle = accentInk;
  ctx.lineWidth = 1.6;
  for (let i = -4; i <= 4; i++) {
    const angle = -Math.PI / 2 + i * 0.24;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * 16, Math.sin(angle) * 16 + 8);
    ctx.lineTo(Math.cos(angle) * 32, Math.sin(angle) * 32 + 8);
    ctx.stroke();
  }

  // Rising sun arc
  ctx.strokeStyle = primaryInk;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 8, 12, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();

  // Dual-peak silhouette: Mount Batok + Mount Bromo caldera + Semeru ridge
  ctx.strokeStyle = primaryInk;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-48, 18);
  ctx.lineTo(-27, -2); // Batok peak
  ctx.lineTo(-14, 9);
  ctx.lineTo(-3, -6); // Bromo crater left rim
  ctx.lineTo(6, -4); // Crater depression
  ctx.lineTo(13, -10); // Semeru distant peak
  ctx.lineTo(28, 7);
  ctx.lineTo(48, 18);
  ctx.stroke();

  // Base contour line
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-54, 22);
  ctx.lineTo(54, 22);
  ctx.stroke();

  ctx.restore();
}

export function createSecurityStampDataUrl(
  data: Pick<KwitansiData, 'receiptNumber' | 'receiptDate' | 'customerName' | 'paidAmount' | 'status' | 'adminKey'> & {
    language?: KwitansiLang;
  }
): string | null {
  try {
    if (typeof document === 'undefined') return null;
    const size = 640;
    const cx = size / 2;
    const cy = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const lang: KwitansiLang = data.language || 'id';
    const stampCopy = KWITANSI_LABELS[lang].stampText[data.status];
    const hash = hashReceiptPayload(data);

    // Dual-tone security ink system: corporate navy seal + status semantic ink
    const navyInk = 'rgba(7, 26, 43, 0.86)';
    const navySoft = 'rgba(7, 26, 43, 0.24)';

    const palette =
      data.status === 'LUNAS'
        ? {
            ink: 'rgba(15, 118, 82, 0.92)',
            soft: 'rgba(15, 118, 82, 0.26)',
            faint: 'rgba(15, 118, 82, 0.065)',
            ribbonFill: 'rgba(255, 255, 255, 0.68)',
            title: stampCopy.title,
            subTitle: stampCopy.subTitle,
          }
        : data.status === 'DP'
        ? {
            ink: 'rgba(180, 83, 9, 0.93)',
            soft: 'rgba(180, 83, 9, 0.27)',
            faint: 'rgba(180, 83, 9, 0.07)',
            ribbonFill: 'rgba(255, 255, 255, 0.70)',
            title: stampCopy.title,
            subTitle: stampCopy.subTitle,
          }
        : {
            ink: 'rgba(3, 105, 161, 0.92)',
            soft: 'rgba(3, 105, 161, 0.26)',
            faint: 'rgba(3, 105, 161, 0.065)',
            ribbonFill: 'rgba(255, 255, 255, 0.68)',
            title: stampCopy.title,
            subTitle: stampCopy.subTitle,
          };

    const adminTag = data.adminKey === 'fila' ? 'ADM: FILA' : 'ADM: ACHMAD';
    const receiptShort = (data.receiptNumber || '').trim().slice(-6).toUpperCase() || '0000';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((hash.tiltDeg * Math.PI) / 180);

    // 1. Subtle radial tint
    const grad = ctx.createRadialGradient(0, 0, 30, 0, 0, 275);
    grad.addColorStop(0, palette.faint);
    grad.addColorStop(0.75, 'rgba(7, 26, 43, 0.03)');
    grad.addColorStop(1, 'rgba(7, 26, 43, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 275, 0, Math.PI * 2);
    ctx.fill();

    // 2. Triple-Layer Banknote Guilloché Lattice (virtually impossible to redraw by hand)
    const steps = 960;
    // Outer rosette curve A
    ctx.strokeStyle = palette.soft;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = 162 + 19 * Math.sin(24 * t) + 7 * Math.cos(48 * t);
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // Counter-phase rosette curve B (creates interlocking braided weave)
    ctx.strokeStyle = navySoft;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = 162 + 19 * Math.sin(24 * t + Math.PI / 24) - 6 * Math.cos(36 * t);
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // Inner fine harmonic wave C
    ctx.strokeStyle = palette.soft;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = 122 + 10 * Math.cos(18 * t) + 4 * Math.sin(36 * t);
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // Anti-scan fine radial sunburst hairlines in inner seal
    ctx.strokeStyle = 'rgba(7, 26, 43, 0.08)';
    ctx.lineWidth = 0.9;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 58, Math.sin(a) * 58);
      ctx.lineTo(Math.cos(a) * 182, Math.sin(a) * 182);
      ctx.stroke();
    }

    // 3. 96-Tooth Security Gear Rim with Hash-Seeded Verification Notches
    const notchA = hash.u1 % 96;
    const notchB = (notchA + 31) % 96;
    const notchC = (notchA + 63) % 96;
    for (let i = 0; i < 96; i++) {
      // Intentional deterministic security micro-gaps bound to receipt hash
      if (i === notchA || i === notchB || i === notchC) continue;
      const a = (i / 96) * Math.PI * 2;
      const isMajor = i % 4 === 0;
      const innerR = isMajor ? 255 : 261;
      const outerR = isMajor ? 275 : 271;
      ctx.strokeStyle = isMajor ? navyInk : palette.ink;
      ctx.lineWidth = isMajor ? 2.5 : 1.7;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
      ctx.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
      ctx.stroke();
    }

    // 4. Outer Corporate Double Frame (Dual-Tone Navy + Status Ink)
    ctx.strokeStyle = navyInk;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(0, 0, 250, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 240, 0, Math.PI * 2);
    ctx.stroke();

    // 5. 360-degree Micro-Print Anti-Counterfeit Channel
    ctx.fillStyle = navyInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    drawFullCircleMicroText(ctx, 'WISATABROMO.CO•PTGLOBALTRAVELHEALING•ASLI•', 231);

    // Middle & Inner Structural Seal Rings
    ctx.strokeStyle = navyInk;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 222, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 184, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = navySoft;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 177, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 6. Curved Official Corporate Ring Typography
    ctx.fillStyle = navyInk;
    ctx.font = '800 20px "Plus Jakarta Sans", Arial, sans-serif';
    drawArcText(ctx, '★ PT GLOBAL TRAVEL HEALING ★', 203, -Math.PI * 0.44, Math.PI * 0.44, false);

    ctx.fillStyle = palette.ink;
    ctx.font = '800 18.5px "Plus Jakarta Sans", Arial, sans-serif';
    drawArcText(ctx, '• WISATABROMO.CO • OFFICIAL SEAL •', 203, Math.PI * 0.56, Math.PI * 1.44, true);

    // 7. Upper Inner Dome: Custom Engraved Mount Bromo Caldera Emblem + Receipt Date
    drawBromoCalderaEmblem(ctx, navyInk, palette.ink);

    ctx.fillStyle = navyInk;
    ctx.font = '800 15.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(formatReceiptDate(data.receiptDate, lang).toUpperCase(), 0, -76);

    // 8. Lower Inner Dome: Admin Code + Deterministic 5x11 2D Security Matrix + Unique Hash Serial
    ctx.fillStyle = navyInk;
    ctx.font = '800 14.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${adminTag} · #${receiptShort}`, 0, 74);

    // 5x11 Deterministic Binary Verification Matrix (unique cryptographic fingerprint)
    const cols = 11;
    const rows = 5;
    const cell = 6.2;
    const gap = 2.2;
    const matrixW = cols * cell + (cols - 1) * gap;
    const startX = -matrixW / 2;
    const startY = 88;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const bit = hash.bits[r * cols + c];
        const isCornerFinder =
          (r === 0 && (c === 0 || c === cols - 1)) ||
          (r === rows - 1 && (c === 0 || c === cols - 1));
        if (bit === 1 || isCornerFinder) {
          ctx.fillStyle = isCornerFinder ? navyInk : palette.ink;
          ctx.fillRect(
            startX + c * (cell + gap),
            startY + r * (cell + gap),
            cell,
            cell
          );
        }
      }
    }

    ctx.fillStyle = palette.ink;
    ctx.font = '900 15.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(hash.code, 0, 144);

    // 9. Translucent Double-Framed Notched Central Status Ribbon (lets signature bleed through naturally)
    const bw = 460;
    const bh = 114;
    const bx = -bw / 2;
    const by = -bh / 2 - 4;
    const chamfer = 16;

    const drawChamferedRect = (x: number, y: number, w: number, h: number, cut: number) => {
      ctx.beginPath();
      ctx.moveTo(x + cut, y);
      ctx.lineTo(x + w - cut, y);
      ctx.lineTo(x + w, y + cut);
      ctx.lineTo(x + w, y + h - cut);
      ctx.lineTo(x + w - cut, y + h);
      ctx.lineTo(x + cut, y + h);
      ctx.lineTo(x, y + h - cut);
      ctx.lineTo(x, y + cut);
      ctx.closePath();
    };

    ctx.fillStyle = palette.ribbonFill;
    drawChamferedRect(bx, by, bw, bh, chamfer);
    ctx.fill();

    // Outer ribbon frame (Status ink)
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 6;
    drawChamferedRect(bx, by, bw, bh, chamfer);
    ctx.stroke();

    // Inner pinstripe frame (Corporate Navy dual-tone)
    ctx.strokeStyle = navyInk;
    ctx.lineWidth = 2;
    drawChamferedRect(bx + 9, by + 9, bw - 18, bh - 18, chamfer - 4);
    ctx.stroke();

    // Left & Right Security Diamond Anchors inside ribbon
    const drawDiamond = (dx: number, dy: number, r: number) => {
      ctx.fillStyle = navyInk;
      ctx.beginPath();
      ctx.moveTo(dx, dy - r);
      ctx.lineTo(dx + r, dy);
      ctx.lineTo(dx, dy + r);
      ctx.lineTo(dx - r, dy);
      ctx.closePath();
      ctx.fill();
    };
    drawDiamond(bx + 32, by + bh / 2, 7.5);
    drawDiamond(bx + bw - 32, by + bh / 2, 7.5);

    // Main Status Typography
    ctx.fillStyle = palette.ink;
    const titleFontSize =
      lang === 'zh'
        ? palette.title.length >= 4
          ? 48
          : 54
        : palette.title.length >= 7
        ? 48
        : 62;
    ctx.font = `900 ${titleFontSize}px "Plus Jakarta Sans", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", Arial, sans-serif`;
    ctx.fillText(palette.title, 0, -14);

    ctx.fillStyle = navyInk;
    ctx.font = '800 16.5px "Plus Jakarta Sans", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", Arial, sans-serif';
    ctx.fillText(`◆  ${palette.subTitle}  ◆`, 0, 29);

    ctx.restore();

    // 10. Subtle Deterministic Wet-Ink Micro-Grain Pass (authentic stamped texture, zero flicker)
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    let speckSeed = (hash.u1 ^ 0x5f3759df) >>> 0;
    for (let i = 0; i < 420; i++) {
      speckSeed = (Math.imul(speckSeed, 1664525) + 1013904223) >>> 0;
      const sx = (speckSeed % size);
      speckSeed = (Math.imul(speckSeed, 1664525) + 1013904223) >>> 0;
      const sy = (speckSeed % size);
      const radius = 0.6 + ((speckSeed >>> 28) % 3) * 0.45;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function containsNonLatinScript(data: KwitansiData): boolean {
  const cjkRegex = /[\u3000-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;
  if (data.language === 'zh') return true;
  const combined = [
    data.customerName,
    data.pickupLocation,
    data.paymentMethod,
    data.notes,
    data.customTerbilang,
    data.issuerName,
    data.issuerTitle,
    ...data.items.map((i) => i.description),
  ].join(' ');
  return cjkRegex.test(combined);
}

async function waitForImagesLoaded(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      try {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            setTimeout(done, 2500);
          });
        }
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => {});
        }
      } catch {
        // Ignore decode errors on individual images so export still proceeds
      }
    })
  );
}

async function captureReceiptCanvas(element: HTMLElement): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas');
  const EXPORT_WIDTH = 680;

  // Wait briefly for web fonts to settle before measuring layout
  if (typeof document !== 'undefined' && 'fonts' in document && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  }

  // Mount an isolated, completely unscaled 680px clone outside any responsive mobile transform wrapper
  const host = document.createElement('div');
  host.setAttribute('data-kwitansi-export-host', 'true');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = `${EXPORT_WIDTH}px`;
  host.style.margin = '0';
  host.style.padding = '0';
  host.style.backgroundColor = '#ffffff';
  host.style.transform = 'none';
  host.style.zIndex = '-1';
  host.style.pointerEvents = 'none';
  host.style.boxSizing = 'border-box';

  const clone = element.cloneNode(true) as HTMLElement;
  clone.style.width = `${EXPORT_WIDTH}px`;
  clone.style.minWidth = `${EXPORT_WIDTH}px`;
  clone.style.maxWidth = `${EXPORT_WIDTH}px`;
  clone.style.margin = '0';
  clone.style.transform = 'none';
  clone.style.boxSizing = 'border-box';
  clone.style.boxShadow = 'none';

  host.appendChild(clone);
  document.body.appendChild(host);

  try {
    await waitForImagesLoaded(clone);
    // Allow 2 animation frames for browser layout engine to compute exact unscaled 680px dimensions
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );

    const targetHeight = Math.max(
      100,
      Math.ceil(clone.scrollHeight || clone.getBoundingClientRect().height || 960)
    );

    return await html2canvas(clone, {
      scale: 2,
      width: EXPORT_WIDTH,
      height: targetHeight,
      windowWidth: EXPORT_WIDTH + 160,
      windowHeight: targetHeight + 160,
      scrollX: 0,
      scrollY: 0,
      x: 0,
      y: 0,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      logging: false,
      onclone: (clonedDoc, clonedElement) => {
        // Remove Tailwind v4 stylesheets containing oklch/oklab rules inside cloned document
        // so html2canvas does not throw color-parsing errors, while preserving Google Fonts links.
        const styleTags = clonedDoc.querySelectorAll('style, link[rel="stylesheet"]');
        styleTags.forEach((tag) => {
          const href = tag.getAttribute('href') || '';
          if (tag.tagName === 'LINK' && href.includes('fonts.googleapis.com')) {
            return;
          }
          tag.remove();
        });

        // Re-inject clean CSS baseline (box-sizing: border-box) that Tailwind Preflight normally provides,
        // preventing padding + percentage widths from overflowing right edges in the rendered canvas.
        const baselineStyle = clonedDoc.createElement('style');
        baselineStyle.textContent = `
          *, *::before, *::after { box-sizing: border-box; }
          html, body { margin: 0; padding: 0; background: #ffffff; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
          img { max-width: 100%; }
          table { border-collapse: collapse; }
        `;
        clonedDoc.head.appendChild(baselineStyle);

        // Strip any CSS transform on clonedElement and every ancestor
        let cursor: HTMLElement | null = clonedElement;
        while (cursor && cursor !== clonedDoc.documentElement) {
          cursor.style.transform = 'none';
          cursor = cursor.parentElement;
        }

        const clonedHost = clonedDoc.querySelector(
          '[data-kwitansi-export-host="true"]'
        ) as HTMLElement | null;
        if (clonedHost) {
          clonedHost.style.position = 'absolute';
          clonedHost.style.left = '0';
          clonedHost.style.top = '0';
          clonedHost.style.width = `${EXPORT_WIDTH}px`;
          clonedHost.style.zIndex = '2147483647';
          clonedHost.style.transform = 'none';
        }

        if (clonedElement) {
          clonedElement.style.width = `${EXPORT_WIDTH}px`;
          clonedElement.style.minWidth = `${EXPORT_WIDTH}px`;
          clonedElement.style.maxWidth = `${EXPORT_WIDTH}px`;
          clonedElement.style.margin = '0';
          clonedElement.style.transform = 'none';
          clonedElement.style.boxSizing = 'border-box';
        }
      },
    });
  } finally {
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
}

async function downloadCanvasAsA4Pdf(
  element: HTMLElement,
  receiptNumber: string,
  lang: KwitansiLang
): Promise<void> {
  const canvas = await captureReceiptCanvas(element);
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 8;
  const marginY = 8;
  const maxW = pageWidth - marginX * 2;
  const maxH = pageHeight - marginY * 2;

  const imgData = canvas.toDataURL('image/png', 1.0);
  const aspectRatio = canvas.height / canvas.width;
  let drawW = maxW;
  let drawH = drawW * aspectRatio;

  if (drawH <= maxH) {
    doc.addImage(imgData, 'PNG', marginX, marginY, drawW, drawH, undefined, 'FAST');
  } else {
    // Fit cleanly on a single crisp A4 page if within 1.28x height; otherwise slice cleanly across pages
    if (drawH <= maxH * 1.28) {
      drawH = maxH;
      drawW = drawH / aspectRatio;
      const offsetX = (pageWidth - drawW) / 2;
      doc.addImage(imgData, 'PNG', offsetX, marginY, drawW, drawH, undefined, 'FAST');
    } else {
      const pageCanvasH = Math.floor((maxH / drawW) * canvas.width);
      let renderedY = 0;
      let pageIndex = 0;
      while (renderedY < canvas.height) {
        if (pageIndex > 0) doc.addPage();
        const sliceH = Math.min(pageCanvasH, canvas.height - renderedY);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = sliceH;
        const sCtx = sliceCanvas.getContext('2d');
        if (sCtx) {
          sCtx.fillStyle = '#ffffff';
          sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          sCtx.drawImage(canvas, 0, renderedY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
          const sliceImg = sliceCanvas.toDataURL('image/png', 1.0);
          const sliceDrawH = (sliceH / canvas.width) * drawW;
          doc.addImage(sliceImg, 'PNG', marginX, marginY, drawW, sliceDrawH, undefined, 'FAST');
        }
        renderedY += sliceH;
        pageIndex++;
      }
    }
  }

  doc.save(getSafeFilename(receiptNumber, 'pdf', lang));
}

export async function downloadKwitansiPDF(
  data: KwitansiData,
  whiteLogoSrc?: string,
  receiptElement?: HTMLElement | null
): Promise<void> {
  const lang: KwitansiLang = data.language || 'id';

  // For Chinese (or any receipt containing CJK characters), render high-DPI canvas to A4 PDF
  // because jsPDF's built-in Helvetica font only supports Latin characters.
  if (containsNonLatinScript(data) && receiptElement) {
    await downloadCanvasAsA4Pdf(receiptElement, data.receiptNumber, lang);
    return;
  }

  const labels = KWITANSI_LABELS[lang];
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  const totals = computeKwitansiTotals(data);
  const terbilangText = data.customTerbilang.trim() || formatAmountInWords(totals.paidAmount, lang);
  const tripDateLabel =
    data.tripDateType === 'panorama' ? labels.panoramaDateLabel : labels.sunriseDateLabel;
  const signatureSrc = getAdminSignaturePath(data.adminKey);

  // Header Banner (Dark Navy Kop with White Logo)
  doc.setFillColor(7, 26, 43); // #071A2B
  doc.rect(0, 0, pageWidth, 40, 'F');
  doc.setFillColor(9, 150, 245); // #0996F5 accent strip
  doc.rect(0, 40, pageWidth, 1.5, 'F');

  const [loadedLogo, loadedSignature] = await Promise.all([
    whiteLogoSrc ? loadImageAsDataUrl(whiteLogoSrc) : Promise.resolve(null),
    signatureSrc ? loadImageAsDataUrl(signatureSrc) : Promise.resolve(null),
  ]);

  if (loadedLogo && loadedLogo.width > 0 && loadedLogo.height > 0) {
    const targetH = 14.5;
    const targetW = Math.min(48, (loadedLogo.width / loadedLogo.height) * targetH);
    doc.addImage(loadedLogo.dataUrl, 'PNG', margin, 6.5, targetW, targetH);
    doc.setTextColor(226, 232, 240);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text('PT Global Travel Healing', margin, 26.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(184, 198, 212);
    doc.text('WhatsApp: +62 812 2229 0318  |  Email: cs@wisatabromo.co  |  wisatabromo.co', margin, 32.5);
  } else {
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text('WISATABROMO.CO', margin, 16);
    doc.setTextColor(203, 213, 225);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text('PT Global Travel Healing', margin, 24);
    doc.text('WhatsApp: +62 812 2229 0318  |  Email: cs@wisatabromo.co  |  wisatabromo.co', margin, 30.5);
  }

  // Right-aligned Document Title in Header
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(labels.docTitle, pageWidth - margin, 16, { align: 'right' });
  doc.setTextColor(147, 197, 253);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(labels.docSubtitle, pageWidth - margin, 22.5, { align: 'right' });
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`${labels.noPrefix}${data.receiptNumber || '-'}`, pageWidth - margin, 30.5, { align: 'right' });

  // Status & Meta Row
  let y = 48;
  const hasDepartureLine = Boolean(data.departureScheduleText?.trim());
  const metaBoxH = hasDepartureLine ? 33.5 : 29;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, metaBoxH, 2, 2, 'FD');

  // Left: Customer Info
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(labels.receivedFrom, margin + 5, y + 6.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(data.customerName.trim() || '-', margin + 5, y + 12.5);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const contactParts = [
    data.customerPhone.trim() ? `WA: ${data.customerPhone.trim()}` : '',
    data.customerEmail.trim() ? data.customerEmail.trim() : '',
  ].filter(Boolean);
  doc.text(contactParts.join('  ·  ') || labels.guestFallback, margin + 5, y + 18.5);

  const tripParts = [
    data.tripDate ? `${tripDateLabel}: ${formatReceiptDate(data.tripDate, lang)}` : '',
    data.pickupLocation.trim() ? `${labels.pickupPrefix}: ${data.pickupLocation.trim()}` : '',
  ].filter(Boolean);
  if (tripParts.length > 0) {
    doc.text(tripParts.join('  ·  '), margin + 5, y + 24.3);
  }
  if (hasDepartureLine && data.departureScheduleText) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 64, 175);
    const depPrefix = lang === 'en' ? 'Pickup/Departure: ' : 'Berangkat/Jemput: ';
    doc.text(`${depPrefix}${data.departureScheduleText.trim()}`, margin + 5, y + 29.8);
  }

  // Right: Date & Status Badge
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(labels.receiptDateLabel, pageWidth - margin - 5, y + 6.5, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(formatReceiptDate(data.receiptDate, lang), pageWidth - margin - 5, y + 12.2, { align: 'right' });

  const isCancelledBooking = data.bookingStatus === 'cancelled';
  const statusColor = isCancelledBooking
    ? {
        bg: [254, 226, 226] as [number, number, number],
        text: [185, 28, 28] as [number, number, number],
        label: lang === 'en' ? 'CANCELLED' : 'DIBATALKAN',
      }
    : data.status === 'LUNAS'
    ? { bg: [220, 252, 231] as [number, number, number], text: [22, 101, 52] as [number, number, number], label: labels.statusBadge.LUNAS }
    : data.status === 'DP'
    ? { bg: [254, 243, 199] as [number, number, number], text: [146, 64, 14] as [number, number, number], label: labels.statusBadge.DP }
    : { bg: [224, 242, 254] as [number, number, number], text: [7, 89, 133] as [number, number, number], label: labels.statusBadge.CICILAN };

  const badgeW = 38;
  const badgeH = 7;
  const badgeX = pageWidth - margin - 5 - badgeW;
  const badgeY = y + 17;
  doc.setFillColor(...statusColor.bg);
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.5, 1.5, 'F');
  doc.setTextColor(...statusColor.text);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(statusColor.label, badgeX + badgeW / 2, badgeY + 4.8, { align: 'center' });

  if (!isCancelledBooking && data.status === 'LUNAS' && data.paidOffAt) {
    doc.setTextColor(22, 101, 52);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    const paidPrefix = lang === 'en' ? 'Paid off: ' : 'Lunas tgl: ';
    doc.text(`${paidPrefix}${formatReceiptDate(data.paidOffAt.split('T')[0], lang)}`, pageWidth - margin - 5, y + 27.8, {
      align: 'right',
    });
  }

  // Terbilang Highlight Box
  y += 35;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, 'FD');

  doc.setTextColor(30, 64, 175);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(labels.amountInWordsLabel, margin + 5, y + 5.8);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(9.5);
  const splitTerbilang = doc.splitTextToSize(`"${terbilangText}"`, contentWidth - 10);
  doc.text(splitTerbilang.slice(0, 2), margin + 5, y + 11.4);

  // Itemized Table Header
  y += 22;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(labels.itemsSectionTitle, margin, y);
  y += 3.5;

  const colNoX = margin + 3;
  const colDescX = margin + 12;
  const colQtyX = margin + contentWidth - 68;
  const colUnitX = margin + contentWidth - 34;
  const colSubX = margin + contentWidth - 3;

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(labels.colNo, colNoX, y + 5.3);
  doc.text(labels.colDesc, colDescX, y + 5.3);
  doc.text(labels.colQty, colQtyX, y + 5.3, { align: 'right' });
  doc.text(labels.colUnitPrice, colUnitX, y + 5.3, { align: 'right' });
  doc.text(labels.colSubtotal, colSubX, y + 5.3, { align: 'right' });
  y += 8;

  // Table Rows
  const validItems = data.items.length > 0 ? data.items : [{ id: 'empty', description: '-', qty: 1, unitPrice: 0 }];
  validItems.forEach((item, index) => {
    const descLines = doc.splitTextToSize(item.description.trim() || '-', contentWidth - 95);
    const rowHeight = Math.max(9, descLines.length * 4.5 + 4.5);

    if (y + rowHeight > pageHeight - 72) {
      doc.addPage();
      y = 20;
    }

    if (index % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowHeight, margin + contentWidth, y + rowHeight);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(String(index + 1), colNoX, y + 5.8);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text(descLines, colDescX, y + 5.8);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const qty = Math.max(0, Number(item.qty) || 0);
    const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
    const rowSub = qty * unitPrice;

    doc.text(String(qty), colQtyX, y + 5.8, { align: 'right' });
    doc.text(formatRupiah(unitPrice), colUnitX, y + 5.8, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatRupiah(rowSub), colSubX, y + 5.8, { align: 'right' });

    y += rowHeight;
  });

  // Summary + Payment Info Split
  y += 7;
  if (y > pageHeight - 85) {
    doc.addPage();
    y = 20;
  }

  const leftColW = contentWidth * 0.48;
  const rightColX = margin + contentWidth * 0.52;
  const rightColW = contentWidth * 0.48;

  // Left: Payment Method & Official Account
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, leftColW, 40, 2, 2, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(labels.paymentMethodLabel, margin + 4.5, y + 6.2);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const methodLines = doc.splitTextToSize(data.paymentMethod.trim() || labels.paymentFallback, leftColW - 9);
  doc.text(methodLines.slice(0, 2), margin + 4.5, y + 11.2);

  doc.setDrawColor(226, 232, 240);
  doc.line(margin + 4.5, y + 18.8, margin + leftColW - 4.5, y + 18.8);

  doc.setTextColor(30, 64, 175);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(labels.officialAccountsHeading, margin + 4.5, y + 23.6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  const accLine1 = doc.splitTextToSize(`• ${labels.officialAccounts[0]}`, leftColW - 9);
  doc.text(accLine1, margin + 4.5, y + 28.4);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  const accLine2 = doc.splitTextToSize(`• ${labels.officialAccounts[1]}`, leftColW - 9);
  doc.text(accLine2, margin + 4.5, y + 34.0);

  // Right: Totals Table
  let sumY = y + 4;
  const labelX = rightColX + 2;
  const valX = rightColX + rightColW - 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(labels.subtotalLabel, labelX, sumY);
  doc.setTextColor(15, 23, 42);
  doc.text(formatRupiah(totals.itemsSubtotal), valX, sumY, { align: 'right' });
  sumY += 6;

  if (totals.safeDiscount > 0) {
    doc.setTextColor(22, 163, 74);
    doc.text(labels.discountLabel, labelX, sumY);
    doc.text(`-${formatRupiah(totals.safeDiscount)}`, valX, sumY, { align: 'right' });
    sumY += 6;
  }

  doc.setDrawColor(226, 232, 240);
  doc.line(rightColX, sumY - 2, rightColX + rightColW, sumY - 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(labels.grandTotalLabel, labelX, sumY + 2.5);
  doc.text(formatRupiah(totals.grandTotal), valX, sumY + 2.5, { align: 'right' });
  sumY += 8;

  // Highlighted Paid Amount Box
  doc.setFillColor(7, 26, 43);
  doc.roundedRect(rightColX, sumY - 2, rightColW, 11, 1.5, 1.5, 'F');
  doc.setTextColor(184, 198, 212);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(labels.amountReceivedLabel, labelX + 2, sumY + 4.8);
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(formatRupiah(totals.paidAmount), valX - 2, sumY + 5, { align: 'right' });
  sumY += 13;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(
    totals.remainingAmount > 0 ? 180 : 22,
    totals.remainingAmount > 0 ? 83 : 101,
    totals.remainingAmount > 0 ? 9 : 52
  );
  doc.text(labels.remainingBalanceLabel, labelX, sumY + 1);
  doc.text(
    totals.remainingAmount > 0 ? formatRupiah(totals.remainingAmount) : labels.paidZeroLabel,
    valX,
    sumY + 1,
    { align: 'right' }
  );

  // Notes & Electronic Signature + Overlapping Anti-Counterfeit Stamp Row
  y = Math.max(y + 46, sumY + 10);
  if (y > pageHeight - 54) {
    doc.addPage();
    y = 20;
  }

  // Notes on left
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(labels.notesLabel, margin, y);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const noteText = data.notes.trim() || labels.defaultNote;
  const noteLines = doc.splitTextToSize(noteText, contentWidth * 0.52);
  doc.text(noteLines, margin, y + 5.2);

  // Signature Block on right with Electronic Signature PNG + Overlapping Anti-Counterfeit Stamp
  const sigCenterX = pageWidth - margin - 28;
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`${labels.cityPrefix}${formatReceiptDate(data.receiptDate, lang)}`, sigCenterX, y, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(labels.receiverRole, sigCenterX, y + 5, { align: 'center' });

  if (loadedSignature && loadedSignature.width > 0 && loadedSignature.height > 0) {
    const maxW = 42;
    const maxH = 20;
    const ratio = loadedSignature.width / loadedSignature.height;
    let drawW = maxW;
    let drawH = drawW / ratio;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * ratio;
    }
    doc.addImage(
      loadedSignature.dataUrl,
      'PNG',
      sigCenterX - drawW / 2 + 4,
      y + 7 + (maxH - drawH) / 2,
      drawW,
      drawH
    );
  }

  // Anti-counterfeit circular security stamp overlapping left edge of electronic signature
  const stampDataUrl = createSecurityStampDataUrl({
    ...data,
    language: lang,
    paidAmount: totals.paidAmount,
  });
  if (stampDataUrl) {
    doc.addImage(stampDataUrl, 'PNG', sigCenterX - 35, y + 0.5, 34, 34);
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(sigCenterX - 25, y + 29, sigCenterX + 25, y + 29);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(data.issuerName.trim() || ADMIN_SIGNATURES[data.adminKey].defaultIssuerName, sigCenterX, y + 34, { align: 'center' });
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(data.issuerTitle.trim() || 'PT Global Travel Healing', sigCenterX, y + 38.5, { align: 'center' });

  // Syarat & Ketentuan Penting Box
  let termsY = y + 43;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  const termBlocks = labels.terms.map((line) => doc.splitTextToSize(line, contentWidth - 9));
  const totalTermLines = termBlocks.reduce((sum, blk) => sum + blk.length, 0);
  const termsBoxHeight = 9 + totalTermLines * 3.25 + (termBlocks.length - 1) * 1.1;

  if (termsY + termsBoxHeight > pageHeight - 19) {
    doc.addPage();
    termsY = 18;
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, termsY, contentWidth, termsBoxHeight, 2, 2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text(labels.termsHeading, margin + 4.5, termsY + 5.3);

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  let cursorY = termsY + 9.4;
  termBlocks.forEach((lines) => {
    doc.text(lines, margin + 4.5, cursorY);
    cursorY += lines.length * 3.25 + 1.1;
  });

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(labels.footerLine, pageWidth / 2, pageHeight - 9.2, { align: 'center' });

  doc.save(getSafeFilename(data.receiptNumber, 'pdf', lang));
}

export async function downloadKwitansiPNG(
  element: HTMLElement,
  receiptNumber: string,
  lang: KwitansiLang = 'id'
): Promise<void> {
  const canvas = await captureReceiptCanvas(element);
  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = getSafeFilename(receiptNumber, 'png', lang);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadKwitansiElementPDF(
  element: HTMLElement,
  receiptNumber: string,
  lang: KwitansiLang = 'id'
): Promise<void> {
  await downloadCanvasAsA4Pdf(element, receiptNumber, lang);
}
