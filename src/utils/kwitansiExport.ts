import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

export type KwitansiStatus = 'LUNAS' | 'DP' | 'CICILAN';
export type TripDateType = 'sunrise' | 'panorama';
export type KwitansiAdminKey = 'achmad' | 'fila';

export interface KwitansiItem {
  id: string;
  description: string;
  qty: number;
  unitPrice: number;
  source?: 'package' | 'wna' | 'pickup' | 'location' | 'drone' | 'photographer' | 'picnic' | 'custom';
}

export interface KwitansiData {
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
}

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

export const KWITANSI_OFFICIAL_ACCOUNTS = [
  'BANK BCA: 5200888415 a/n PT Global Travel Healing',
  'E-WALLET DANA & OVO: 08113212318 a/n Achmad J',
] as const;

export const KWITANSI_TERMS = [
  '1. DP di bayar saat pendaftaran.',
  '2. Apabila terjadi pembatalan dari peserta maka DP dinyatakan hangus, Apabila terjadi pembatalan dari wisatabromo.co karena cuaca atau bencana alam atau kondisi lain dalam bentuk apapun maka DP di kembalikan 100%.',
  '3. Ketentuan Sisa Pembayaran: Untuk keberangkatan Start Surabaya wajib dilunasi maksimal H-1 sebelum keberangkatan. Untuk Start Malang dan Basecamp Jeep (Tosari, Sukapura, Gubugklakah) pelunasan dapat dilakukan pada hari H saat penjemputan (khusus di luar periode High Season), sedangkan pada periode High Season wajib lunas maksimal H-2 sebelum keberangkatan.',
  '4. Kwitansi ini adalah bukti pemesanan resmi yang dikonfirmasi oleh sistem WisataBromo.co.',
  '5. Mohon persiapkan pakaian hangat (jaket tebal, sarung tangan, syal, masker) karena suhu fajar Bromo mencapai 2°C – 10°C.',
] as const;

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatTanggalIndonesia(dateStr: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const monthIndex = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11 || !Number.isFinite(day)) {
    return dateStr;
  }
  return `${day} ${months[monthIndex]} ${year}`;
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

function getSafeFilename(receiptNumber: string, ext: 'pdf' | 'png'): string {
  const clean = (receiptNumber || 'KWITANSI')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'KWITANSI';
  return `Kwitansi-${clean}.${ext}`;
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

export function computeKwitansiSecurityCode(data: Pick<KwitansiData, 'receiptNumber' | 'receiptDate' | 'customerName' | 'paidAmount' | 'status' | 'adminKey'>): string {
  const payload = [
    'GTH-WB-SEAL-2026',
    data.receiptNumber.trim().toUpperCase(),
    data.receiptDate,
    data.customerName.trim().toUpperCase(),
    String(Math.round(Number(data.paidAmount) || 0)),
    data.status,
    data.adminKey.toUpperCase(),
  ].join('|');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = ((h1 >>> 0) % 0xffff).toString(16).toUpperCase().padStart(4, '0');
  const part2 = ((h2 >>> 0) % 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `WB-${part1}-${part2}`;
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

export function createSecurityStampDataUrl(
  data: Pick<KwitansiData, 'receiptNumber' | 'receiptDate' | 'customerName' | 'paidAmount' | 'status' | 'adminKey'>
): string | null {
  try {
    if (typeof document === 'undefined') return null;
    const size = 520;
    const cx = size / 2;
    const cy = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const palette =
      data.status === 'LUNAS'
        ? {
            ink: 'rgba(21, 128, 61, 0.88)',
            soft: 'rgba(21, 128, 61, 0.22)',
            tint: 'rgba(21, 128, 61, 0.05)',
            bannerFill: 'rgba(255, 255, 255, 0.86)',
            title: 'LUNAS',
            subTitle: 'PEMBAYARAN SAH',
          }
        : data.status === 'DP'
        ? {
            ink: 'rgba(180, 83, 9, 0.90)',
            soft: 'rgba(180, 83, 9, 0.22)',
            tint: 'rgba(180, 83, 9, 0.055)',
            bannerFill: 'rgba(255, 255, 255, 0.88)',
            title: 'DP',
            subTitle: 'UANG MUKA SAH',
          }
        : {
            ink: 'rgba(3, 105, 161, 0.88)',
            soft: 'rgba(3, 105, 161, 0.22)',
            tint: 'rgba(3, 105, 161, 0.05)',
            bannerFill: 'rgba(255, 255, 255, 0.88)',
            title: 'CICILAN',
            subTitle: 'PEMBAYARAN SAH',
          };

    const securityCode = computeKwitansiSecurityCode(data);
    const adminTag = data.adminKey === 'fila' ? 'ADM: FILA' : 'ADM: ACHMAD';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-13 * Math.PI) / 180);

    // Subtle circular tint
    ctx.fillStyle = palette.tint;
    ctx.beginPath();
    ctx.arc(0, 0, 212, 0, Math.PI * 2);
    ctx.fill();

    // Anti-counterfeit Guilloché Rosette Security Pattern (fine harmonic spirograph wave)
    ctx.strokeStyle = palette.soft;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    const steps = 720;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = 132 + 16 * Math.sin(18 * t) + 7 * Math.cos(36 * t);
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // Secondary inner harmonic wave
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = 98 + 9 * Math.cos(12 * t);
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // Outer micro-serrated security gear ring (72 radial security ticks)
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const innerR = i % 3 === 0 ? 202 : 206;
      const outerR = 216;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
      ctx.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
      ctx.stroke();
    }

    // Double outer & inner official seal rings
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.arc(0, 0, 200, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 190, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 148, 0, Math.PI * 2);
    ctx.stroke();

    // Curved perimeter text
    ctx.fillStyle = palette.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 19px "Plus Jakarta Sans", Arial, sans-serif';
    drawArcText(ctx, '★ PT GLOBAL TRAVEL HEALING ★', 169, -Math.PI * 0.43, Math.PI * 0.43, false);

    ctx.font = '800 17px "Plus Jakarta Sans", Arial, sans-serif';
    drawArcText(ctx, '• WISATABROMO.CO • VERIFIED •', 169, Math.PI * 0.56, Math.PI * 1.44, true);

    // Date & Admin Verification inside upper/lower inner seal
    ctx.font = '800 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(formatTanggalIndonesia(data.receiptDate).toUpperCase(), 0, -78);

    ctx.font = '800 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(adminTag, 0, 68);
    ctx.font = '900 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(securityCode, 0, 90);

    // Central Official Status Ribbon Banner
    const bw = 372;
    const bh = 96;
    ctx.fillStyle = palette.bannerFill;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2 - 4, bw, bh, 12);
    ctx.fill();

    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2 - 4, bw, bh, 12);
    ctx.stroke();

    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-bw / 2 + 7, -bh / 2 + 3, bw - 14, bh - 14, 7);
    ctx.stroke();

    // Main Status Text
    ctx.fillStyle = palette.ink;
    ctx.font = data.status === 'CICILAN' ? '900 44px "Plus Jakarta Sans", Arial, sans-serif' : '900 54px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(palette.title, 0, -14);

    ctx.font = '800 15px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(palette.subTitle, 0, 22);

    ctx.restore();
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export async function downloadKwitansiPDF(
  data: KwitansiData,
  whiteLogoSrc?: string
): Promise<void> {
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
  const terbilangText = data.customTerbilang.trim() || terbilangRupiah(totals.paidAmount);
  const tripDateLabel = data.tripDateType === 'panorama' ? 'Tanggal Panorama' : 'Tanggal Sunrise';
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
  doc.text('KWITANSI', pageWidth - margin, 16, { align: 'right' });
  doc.setTextColor(147, 197, 253);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('TANDA TERIMA PEMBAYARAN', pageWidth - margin, 22.5, { align: 'right' });
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`No. ${data.receiptNumber || '-'}`, pageWidth - margin, 30.5, { align: 'right' });

  // Status & Meta Row
  let y = 48;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, 29, 2, 2, 'FD');

  // Left: Customer Info
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('SUDAH TERIMA DARI', margin + 5, y + 6.5);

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
  doc.text(contactParts.join('  ·  ') || 'Pelanggan WisataBromo.co', margin + 5, y + 18.5);

  const tripParts = [
    data.tripDate ? `${tripDateLabel}: ${formatTanggalIndonesia(data.tripDate)}` : '',
    data.pickupLocation.trim() ? `Start: ${data.pickupLocation.trim()}` : '',
  ].filter(Boolean);
  if (tripParts.length > 0) {
    doc.text(tripParts.join('  ·  '), margin + 5, y + 24.3);
  }

  // Right: Date & Status Badge
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('TANGGAL KWITANSI', pageWidth - margin - 5, y + 6.5, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(formatTanggalIndonesia(data.receiptDate), pageWidth - margin - 5, y + 12.2, { align: 'right' });

  const statusColor =
    data.status === 'LUNAS'
      ? { bg: [220, 252, 231] as [number, number, number], text: [22, 101, 52] as [number, number, number], label: 'LUNAS' }
      : data.status === 'DP'
      ? { bg: [254, 243, 199] as [number, number, number], text: [146, 64, 14] as [number, number, number], label: 'DP / UANG MUKA' }
      : { bg: [224, 242, 254] as [number, number, number], text: [7, 89, 133] as [number, number, number], label: 'CICILAN' };

  const badgeW = 36;
  const badgeH = 7;
  const badgeX = pageWidth - margin - 5 - badgeW;
  const badgeY = y + 17;
  doc.setFillColor(...statusColor.bg);
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.5, 1.5, 'F');
  doc.setTextColor(...statusColor.text);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(statusColor.label, badgeX + badgeW / 2, badgeY + 4.8, { align: 'center' });

  // Terbilang Highlight Box
  y += 35;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, 'FD');

  doc.setTextColor(30, 64, 175);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('UANG SEJUMLAH (TERBILANG)', margin + 5, y + 5.8);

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
  doc.text('UNTUK PEMBAYARAN / RINCIAN ITEM', margin, y);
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
  doc.text('NO', colNoX, y + 5.3);
  doc.text('DESKRIPSI PAKET / LAYANAN', colDescX, y + 5.3);
  doc.text('QTY', colQtyX, y + 5.3, { align: 'right' });
  doc.text('HARGA SATUAN', colUnitX, y + 5.3, { align: 'right' });
  doc.text('SUBTOTAL', colSubX, y + 5.3, { align: 'right' });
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
  doc.text('METODE PEMBAYARAN', margin + 4.5, y + 6.2);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const methodLines = doc.splitTextToSize(data.paymentMethod.trim() || 'Transfer Bank BCA', leftColW - 9);
  doc.text(methodLines.slice(0, 2), margin + 4.5, y + 11.2);

  doc.setDrawColor(226, 232, 240);
  doc.line(margin + 4.5, y + 18.8, margin + leftColW - 4.5, y + 18.8);

  doc.setTextColor(30, 64, 175);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('REKENING PEMBAYARAN RESMI WISATABROMO.CO:', margin + 4.5, y + 23.6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  const accLine1 = doc.splitTextToSize(`• ${KWITANSI_OFFICIAL_ACCOUNTS[0]}`, leftColW - 9);
  doc.text(accLine1, margin + 4.5, y + 28.4);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  const accLine2 = doc.splitTextToSize(`• ${KWITANSI_OFFICIAL_ACCOUNTS[1]}`, leftColW - 9);
  doc.text(accLine2, margin + 4.5, y + 34.0);

  // Right: Totals Table
  let sumY = y + 4;
  const labelX = rightColX + 2;
  const valX = rightColX + rightColW - 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Subtotal Item', labelX, sumY);
  doc.setTextColor(15, 23, 42);
  doc.text(formatRupiah(totals.itemsSubtotal), valX, sumY, { align: 'right' });
  sumY += 6;

  if (totals.safeDiscount > 0) {
    doc.setTextColor(22, 163, 74);
    doc.text('Diskon / Potongan', labelX, sumY);
    doc.text(`-${formatRupiah(totals.safeDiscount)}`, valX, sumY, { align: 'right' });
    sumY += 6;
  }

  doc.setDrawColor(226, 232, 240);
  doc.line(rightColX, sumY - 2, rightColX + rightColW, sumY - 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Total Tagihan', labelX, sumY + 2.5);
  doc.text(formatRupiah(totals.grandTotal), valX, sumY + 2.5, { align: 'right' });
  sumY += 8;

  // Highlighted Paid Amount Box
  doc.setFillColor(7, 26, 43);
  doc.roundedRect(rightColX, sumY - 2, rightColW, 11, 1.5, 1.5, 'F');
  doc.setTextColor(184, 198, 212);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('DITERIMA SEKARANG', labelX + 2, sumY + 4.8);
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(formatRupiah(totals.paidAmount), valX - 2, sumY + 5, { align: 'right' });
  sumY += 13;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(totals.remainingAmount > 0 ? 180 : 22, totals.remainingAmount > 0 ? 83 : 101, totals.remainingAmount > 0 ? 9 : 52);
  doc.text('Sisa Pembayaran', labelX, sumY + 1);
  doc.text(
    totals.remainingAmount > 0 ? formatRupiah(totals.remainingAmount) : 'Rp 0 (Lunas)',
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
  doc.text('CATATAN / KETERANGAN', margin, y);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const noteText =
    data.notes.trim() ||
    'Kwitansi ini merupakan bukti tanda terima pembayaran resmi yang sah dari WisataBromo.co (PT Global Travel Healing).';
  const noteLines = doc.splitTextToSize(noteText, contentWidth * 0.52);
  doc.text(noteLines, margin, y + 5.2);

  // Signature Block on right with Electronic Signature PNG + Overlapping Anti-Counterfeit Stamp
  const sigCenterX = pageWidth - margin - 28;
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Malang, ${formatTanggalIndonesia(data.receiptDate)}`, sigCenterX, y, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Penerima Pembayaran,', sigCenterX, y + 5, { align: 'center' });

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
    paidAmount: totals.paidAmount,
  });
  if (stampDataUrl) {
    doc.addImage(stampDataUrl, 'PNG', sigCenterX - 34, y + 1.5, 30, 30);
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
  const termBlocks = KWITANSI_TERMS.map((line) => doc.splitTextToSize(line, contentWidth - 9));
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
  doc.text('SYARAT & KETENTUAN PENTING:', margin + 4.5, termsY + 5.3);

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
  doc.text(
    'WisataBromo.co · PT Global Travel Healing · Jl. Raya Gubugklakah No. 147, Malang · Hotline +62 812 2229 0318',
    pageWidth / 2,
    pageHeight - 9.2,
    { align: 'center' }
  );

  doc.save(getSafeFilename(data.receiptNumber, 'pdf'));
}

export async function downloadKwitansiPNG(element: HTMLElement, receiptNumber: string): Promise<void> {
  const canvas = await html2canvas(element, {
    scale: 2.5,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#ffffff',
    logging: false,
    onclone: (clonedDoc) => {
      // Remove Tailwind v4 stylesheets containing oklch/oklab rules inside cloned document
      // so html2canvas renders strictly from our inline hex styles on the receipt node.
      const styleTags = clonedDoc.querySelectorAll('style, link[rel="stylesheet"]');
      styleTags.forEach((tag) => tag.remove());
    },
  });

  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = getSafeFilename(receiptNumber, 'png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
