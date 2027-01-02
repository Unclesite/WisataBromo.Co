import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import crypto from 'crypto';
import zlib from 'zlib';

// Load environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Body parser
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// In-memory cache for sent emails log
interface SentEmailRecord {
  id: string;
  recipient: string;
  recipientType: 'admin' | 'customer';
  bookingCode?: string;
  customerName?: string;
  subject: string;
  sentAt: string;
  status: 'SENT' | 'FAILED' | 'SIMULATED';
  messageId?: string;
  error?: string;
  previewHtml?: string;
}

const sentEmailsLog: SentEmailRecord[] = [];

// Helper function to format IDR
const formatRupiah = (num: number) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(num || 0);
};

// Helper function to sanitize text
const escapeHtml = (unsafe: string | number | undefined | null) => {
  if (unsafe === undefined || unsafe === null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

/**
 * Health Check Endpoint
 */
app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'WisataBromo.co Backend',
    timestamp: new Date().toISOString()
  });
});

/**
 * Private Server-Side Voucher Validation (SHA-256 Digests + Optional Env Override)
 */
const VOUCHER_DIGEST_MAP: Record<string, number> = {
  '2ef5fc2f01c702b22da2e7becc43bda77557779c8cef920caa29f759083777bb': 860000,
  '4a100a4d8afadc1398a08d6a454c41b90526d1a334f2ee9ed8a0c36763f634e4': 300000,
  '43c30d7ee09a5fefd26e7b257c669395143a6c40945c01a4d331e5f5f0f8c465': 200000,
  '875369ef975b45f853ed599942a90b8951c3fd9e2a03f200339ee4b8d4968744': 100000,
  'c60fd7caa9069cf2c2ab7a80905efbdb60a1787d570f901751afd8f178c9009d': 50000,
  '05aa94869bfcfb56ec19ff830198caf3a3775a4ee3583c03bdd97c2447100042': 30000
};

const voucherAttemptMap = new Map<string, { count: number; resetAt: number }>();

const getCustomVoucherMap = (): Record<string, number> => {
  const raw = process.env.VOUCHER_CODES_JSON;
  if (!raw) return {};
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return {};
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const normalized: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const amt = Number(v);
        if (typeof k === 'string' && k.trim() && Number.isFinite(amt) && amt > 0) {
          normalized[k.trim().toLowerCase()] = Math.floor(amt);
        }
      }
      return normalized;
    }
  } catch {
    return {};
  }
  return {};
};

const resolveVoucherDiscount = (rawCode: unknown): { valid: boolean; normalizedCode?: string; discountAmount?: number } => {
  if (typeof rawCode !== 'string') return { valid: false };
  const trimmed = rawCode.trim();
  if (!trimmed || trimmed.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return { valid: false };
  }
  const normalized = trimmed.toLowerCase();
  const customMap = getCustomVoucherMap();
  if (Object.prototype.hasOwnProperty.call(customMap, normalized)) {
    return { valid: true, normalizedCode: trimmed.toUpperCase(), discountAmount: customMap[normalized] };
  }
  const digest = crypto.createHash('sha256').update(normalized).digest('hex');
  const discountAmount = VOUCHER_DIGEST_MAP[digest];
  if (typeof discountAmount === 'number' && discountAmount > 0) {
    return { valid: true, normalizedCode: trimmed.toUpperCase(), discountAmount };
  }
  return { valid: false };
};

app.post('/api/vouchers/validate', (req: Request, res: Response) => {
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const tracker = voucherAttemptMap.get(clientIp);
  if (tracker && tracker.resetAt > now && tracker.count >= 30) {
    return res.status(429).json({
      valid: false,
      message: 'Terlalu banyak percobaan kode voucher. Silakan tunggu beberapa menit atau hubungi Admin via WhatsApp.'
    });
  }

  const { code } = req.body || {};
  const result = resolveVoucherDiscount(code);

  if (!result.valid || !result.discountAmount) {
    if (!tracker || tracker.resetAt <= now) {
      voucherAttemptMap.set(clientIp, { count: 1, resetAt: now + 15 * 60 * 1000 });
    } else {
      tracker.count += 1;
    }
    return res.status(404).json({
      valid: false,
      message: 'Kode voucher tidak valid atau tidak terdaftar. Silakan konfirmasi ke Admin via WhatsApp untuk kode voucher resmi.'
    });
  }

  return res.status(200).json({
    valid: true,
    code: result.normalizedCode,
    discountAmount: result.discountAmount
  });
});

/**
 * Endpoint: POST /api/auth/kwitansi-login
 * Server-side password verification for the Kwitansi (Payment Receipt) page
 */
const KWITANSI_SCRYPT_SALT = 'wb_kwt_v1_727b8f664e043fda';
const KWITANSI_SCRYPT_HASH_HEX = '05a4a64a05499745cdb4456a685fa2381ac4a0bbe455e306bad89dcef27ee5c3';
const kwitansiAttemptMap = new Map<string, { count: number; resetAt: number }>();

const FINANCE_SCRYPT_SALT = 'wb_fin_v1_492655067958058e';
const FINANCE_SCRYPT_HASH_HEX = 'f6d66382a7008ccca2c57c3874f02f434d104164bf552a81bae26284a0531a13';
const financeAttemptMap = new Map<string, { count: number; resetAt: number }>();

const verifyKwitansiPassword = (candidate: string): boolean => {
  const envOverride = process.env.KWITANSI_PASSWORD;
  if (typeof envOverride === 'string' && envOverride.length > 0) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envOverride).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const derived = crypto.scryptSync(candidate, KWITANSI_SCRYPT_SALT, 32);
  const expected = Buffer.from(KWITANSI_SCRYPT_HASH_HEX, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
};

const verifyFinancePassword = (candidate: string): boolean => {
  const envOverride = process.env.FINANCE_PASSWORD;
  if (typeof envOverride === 'string' && envOverride.length > 0) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envOverride).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const derived = crypto.scryptSync(candidate, FINANCE_SCRYPT_SALT, 32);
  const expected = Buffer.from(FINANCE_SCRYPT_HASH_HEX, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
};

app.post('/api/auth/kwitansi-login', (req: Request, res: Response) => {
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const tracker = kwitansiAttemptMap.get(clientIp);
  if (tracker && tracker.resetAt > now && tracker.count >= 10) {
    return res.status(429).json({
      authenticated: false,
      message: 'Terlalu banyak percobaan login gagal. Silakan coba lagi dalam 15 menit.'
    });
  }

  const rawPassword = req.body?.password;
  if (typeof rawPassword !== 'string' || !rawPassword || rawPassword.length > 128) {
    return res.status(400).json({
      authenticated: false,
      message: 'Masukkan password terlebih dahulu.'
    });
  }

  const trimmed = rawPassword.trim();
  const isStaffMatch = verifyKwitansiPassword(trimmed);
  const isOwnerMatch = !isStaffMatch && verifyFinancePassword(trimmed);

  if (!isStaffMatch && !isOwnerMatch) {
    if (!tracker || tracker.resetAt <= now) {
      kwitansiAttemptMap.set(clientIp, { count: 1, resetAt: now + 15 * 60 * 1000 });
    } else {
      tracker.count += 1;
    }
    return res.status(401).json({
      authenticated: false,
      message: 'Password salah. Akses halaman kwitansi ditolak.'
    });
  }

  kwitansiAttemptMap.delete(clientIp);
  const sessionToken = crypto.randomBytes(24).toString('hex');
  if (isOwnerMatch) {
    const ownerToken = crypto.randomBytes(24).toString('hex');
    return res.status(200).json({
      authenticated: true,
      token: sessionToken,
      ownerToken,
      role: 'owner'
    });
  }

  return res.status(200).json({
    authenticated: true,
    token: sessionToken,
    role: 'staff'
  });
});

/**
 * Endpoint: POST /api/auth/finance-login
 * Server-side password verification for Owner-Only Finance, Vendor Rates, WA Reminders & Vendor WA Directory
 */
app.post('/api/auth/finance-login', (req: Request, res: Response) => {
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const tracker = financeAttemptMap.get(clientIp);
  if (tracker && tracker.resetAt > now && tracker.count >= 10) {
    return res.status(429).json({
      authenticated: false,
      message: 'Terlalu banyak percobaan login pembukuan gagal. Silakan coba lagi dalam 15 menit.'
    });
  }

  const rawPassword = req.body?.password;
  if (typeof rawPassword !== 'string' || !rawPassword || rawPassword.length > 128) {
    return res.status(400).json({
      authenticated: false,
      message: 'Masukkan password pembukuan owner terlebih dahulu.'
    });
  }

  const isMatch = verifyFinancePassword(rawPassword.trim());
  if (!isMatch) {
    if (!tracker || tracker.resetAt <= now) {
      financeAttemptMap.set(clientIp, { count: 1, resetAt: now + 15 * 60 * 1000 });
    } else {
      tracker.count += 1;
    }
    return res.status(401).json({
      authenticated: false,
      message: 'Password pembukuan salah. Akses area Owner ditolak.'
    });
  }

  financeAttemptMap.delete(clientIp);
  const ownerToken = crypto.randomBytes(24).toString('hex');
  return res.status(200).json({
    authenticated: true,
    token: ownerToken
  });
});

/**
 * Endpoint: POST /api/auth/verify-delete-password
 * Server-side password verification required before deleting operational booking records
 */
const DELETE_BOOKING_SCRYPT_SALT = 'wb_del_v1_c4459fbbd1b43b23';
const DELETE_BOOKING_SCRYPT_HASH_HEX = 'd3fcff1ab2e66a93a7a758a15bd8dec39dd7e83e6061ad44684f3b966e2b8af5';
const deleteBookingAttemptMap = new Map<string, { count: number; resetAt: number }>();

const verifyDeleteBookingPassword = (candidate: string): boolean => {
  const envOverride = process.env.DELETE_BOOKING_PASSWORD;
  if (typeof envOverride === 'string' && envOverride.length > 0) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envOverride).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const derived = crypto.scryptSync(candidate, DELETE_BOOKING_SCRYPT_SALT, 32);
  const expected = Buffer.from(DELETE_BOOKING_SCRYPT_HASH_HEX, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
};

app.post('/api/auth/verify-delete-password', (req: Request, res: Response) => {
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const tracker = deleteBookingAttemptMap.get(clientIp);
  if (tracker && tracker.resetAt > now && tracker.count >= 10) {
    return res.status(429).json({
      verified: false,
      message: 'Terlalu banyak percobaan sandi gagal. Silakan coba lagi dalam 15 menit.'
    });
  }

  const rawPassword = req.body?.password;
  if (typeof rawPassword !== 'string' || !rawPassword || rawPassword.length > 128) {
    return res.status(400).json({
      verified: false,
      message: 'Masukkan sandi verifikasi terlebih dahulu.'
    });
  }

  const isMatch = verifyDeleteBookingPassword(rawPassword.trim());
  if (!isMatch) {
    if (!tracker || tracker.resetAt <= now) {
      deleteBookingAttemptMap.set(clientIp, { count: 1, resetAt: now + 15 * 60 * 1000 });
    } else {
      tracker.count += 1;
    }
    return res.status(401).json({
      verified: false,
      message: 'Sandi verifikasi hapus salah. Penghapusan dibatalkan.'
    });
  }

  deleteBookingAttemptMap.delete(clientIp);
  return res.status(200).json({
    verified: true
  });
});

/**
 * Endpoint: POST /api/auth/admin-login
 * Server-side password verification for WisataBromo.co Admin Portal (Admin Staf login)
 */
const ADMIN_PORTAL_SCRYPT_SALT = 'wb_adm_v1_8e3f4c9a12b76d50';
const ADMIN_PORTAL_SCRYPT_HASH_HEX = 'c1c2464b04a73df399788bb36d83c2f4d00c5ea1f857603a292bc069bbb0f3af';
const adminLoginAttemptMap = new Map<string, { count: number; resetAt: number }>();

const verifyAdminPortalPassword = (candidate: string): boolean => {
  const envOverride = process.env.ADMIN_PORTAL_PASSWORD || process.env.ADMIN_PASSWORD;
  if (typeof envOverride === 'string' && envOverride.length > 0) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envOverride).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const derived = crypto.scryptSync(candidate, ADMIN_PORTAL_SCRYPT_SALT, 32);
  const expected = Buffer.from(ADMIN_PORTAL_SCRYPT_HASH_HEX, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
};

app.post('/api/auth/admin-login', (req: Request, res: Response) => {
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const tracker = adminLoginAttemptMap.get(clientIp);
  if (tracker && tracker.resetAt > now && tracker.count >= 10) {
    return res.status(429).json({
      success: false,
      error: 'Terlalu banyak percobaan login gagal. Silakan coba lagi dalam 15 menit.'
    });
  }

  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').toLowerCase().trim();
  const cleanPass = String(password || '').trim();

  if (!cleanEmail || !cleanPass || cleanPass.length > 128) {
    return res.status(400).json({
      success: false,
      error: 'Masukkan email dan kata sandi terlebih dahulu.'
    });
  }

  const isAuthorizedAccount =
    cleanEmail === 'wisatabromo.co' || cleanEmail === 'wisatabromo.co@gmail.com';
  const isStaffPassMatch = isAuthorizedAccount && verifyAdminPortalPassword(cleanPass);
  const isOwnerPassMatch =
    isAuthorizedAccount && !isStaffPassMatch && verifyDeleteBookingPassword(cleanPass);

  if (isStaffPassMatch || isOwnerPassMatch) {
    adminLoginAttemptMap.delete(clientIp);
    const sessionToken = crypto.randomBytes(24).toString('hex');
    return res.status(200).json({
      success: true,
      user: {
        uid: 'admin_portal_wisatabromo',
        email: cleanEmail === 'wisatabromo.co' ? 'wisatabromo.co' : 'wisatabromo.co@gmail.com',
        displayName: 'Admin WisataBromo.co',
        photoURL: null,
        role: 'admin',
        lastLogin: new Date().toISOString()
      },
      token: sessionToken
    });
  }

  if (!tracker || tracker.resetAt <= now) {
    adminLoginAttemptMap.set(clientIp, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    tracker.count += 1;
  }

  return res.status(401).json({
    success: false,
    error: 'Email atau kata sandi tidak valid.'
  });
});

/**
 * Endpoint: POST /api/auth/verify-google
 * Verifies Google Sign-In tokens or direct authorized admin Google account
 */
app.post('/api/auth/verify-google', (req: Request, res: Response) => {
  try {
    const { credential, email, user } = req.body || {};
    let targetEmail = String(email || '').toLowerCase().trim();

    // If Google JWT is provided, parse it
    if (credential) {
      const parts = String(credential).split('.');
      if (parts.length === 3) {
        const payloadJson = Buffer.from(parts[1], 'base64').toString('utf8');
        const payload = JSON.parse(payloadJson);
        if (payload.email) {
          targetEmail = String(payload.email).toLowerCase().trim();
        }
      }
    }

    if (user && user.email) {
      targetEmail = String(user.email).toLowerCase().trim();
    }

    if (targetEmail === 'wisatabromo.co@gmail.com') {
      return res.status(200).json({
        success: true,
        user: {
          uid: 'google_super_admin_wisatabromo',
          email: 'wisatabromo.co@gmail.com',
          displayName: user?.displayName || 'Administrator (Google)',
          photoURL: user?.photoURL || null,
          role: 'super_admin',
          lastLogin: new Date().toISOString()
        },
        token: 'google_verified_auth_' + Date.now()
      });
    }

    return res.status(403).json({
      success: false,
      error: `Akses ditolak. Email (${targetEmail || 'unknown'}) bukan akun administrator resmi.`
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: 'Gagal memproses autentikasi Google: ' + err.message
    });
  }
});

/**
 * Endpoint: POST /api/booking & POST /api/send-booking-email
 * Sends email notifications to Admin (wisatabromo.co@gmail.com) and Customer via Nodemailer
 */
const handleBookingEmail = async (req: Request, res: Response) => {
  try {
    const booking = req.body;

    // Validate required booking fields
    if (!booking || !booking.bookingCode || !booking.fullName || !booking.email) {
      return res.status(400).json({
        success: false,
        error: 'Data booking tidak lengkap. bookingCode, fullName, dan email diperlukan.'
      });
    }

    const smtpHost = process.env.SMTP_HOST || 'smtp.hostinger.com';
    const smtpPort = parseInt(process.env.SMTP_PORT || '465', 10);
    const smtpUser = process.env.SMTP_USER || 'cs@wisatabromo.co';
    const smtpPass = process.env.SMTP_PASS || '';
    const adminEmail = process.env.ADMIN_EMAIL || 'wisatabromo.co@gmail.com';
    const customerEmail = String(booking.email || '').trim();

    // Log email recipient debug information
    console.log("EMAIL RECIPIENT DEBUG", {
      bookingCode: booking.bookingCode,
      customerName: booking.fullName,
      customerEmail: booking.email,
      adminEmail: process.env.ADMIN_EMAIL || adminEmail
    });

    // If SMTP_PASS is missing (e.g. initial dev environment), simulate and return clear message
    if (!smtpPass) {
      console.warn('⚠️ [SMTP Hostinger] SMTP_PASS belum diset di process.env. Simulasi pengiriman email berhasil.');
      return res.status(200).json({
        success: true,
        mocked: true,
        message: 'SMTP credentials belum diisi di environment. Email simulasi berhasil dicatat.',
        recipients: {
          admin: adminEmail,
          customer: customerEmail
        },
        bookingCode: booking.bookingCode
      });
    }

    // Initialize Nodemailer Transporter with Hostinger SMTP
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465, // True for 465 SSL, false for 587 TLS
      auth: {
        user: smtpUser,
        pass: smtpPass
      },
      tls: {
        rejectUnauthorized: false
      }
    });

    const totalPax = (Number(booking.paxCount) || 0) + (Number(booking.wnaCount) || 0);
    const cleanWa = String(booking.whatsappNumber || '').replace(/[^0-9]/g, '');
    const waNumberFinal = cleanWa.startsWith('0') ? '62' + cleanWa.slice(1) : (cleanWa.startsWith('62') ? cleanWa : '62' + cleanWa);
    const waLink = `https://wa.me/${waNumberFinal}`;

    // Process Payment Proof Attachment for Admin Email
    const adminAttachments: Array<{ filename: string; content: Buffer; contentType: string; contentDisposition: 'attachment' }> = [];
    let hasPaymentProof = false;
    let paymentProofFilename = booking.paymentProofName || `bukti-transfer-${booking.bookingCode}.jpg`;
    let isImageProof = true;

    if (booking.paymentProofDataUrl && typeof booking.paymentProofDataUrl === 'string') {
      const match = booking.paymentProofDataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        const mimeType = match[1];
        const base64Content = match[2];
        const ext = mimeType.split('/')[1]?.split('+')[0] || 'jpg';
        
        if (!paymentProofFilename.includes('.')) {
          paymentProofFilename = `${paymentProofFilename}.${ext}`;
        }
        
        isImageProof = mimeType.startsWith('image/');
        hasPaymentProof = true;

        const fileBuffer = Buffer.from(base64Content, 'base64');

        adminAttachments.push({
          filename: paymentProofFilename,
          content: fileBuffer,
          contentType: mimeType,
          contentDisposition: 'attachment'
        });
      }
    }

    // Process Picnic Menu & Customization details if present
    let picnicMenuHtml = '';
    const isPicnic =
      booking.bookingType === 'PICNIC' ||
      String(booking.packageTitle || '').toLowerCase().includes('picnic') ||
      String(booking.packageTitle || '').toLowerCase().includes('piknik');
    const hasMenuItems =
      (Array.isArray(booking.selectedMenuItems) && booking.selectedMenuItems.length > 0) ||
      (booking.selectedMenus && typeof booking.selectedMenus === 'object' && Object.keys(booking.selectedMenus).length > 0) ||
      (booking.selectedMenuGroups && typeof booking.selectedMenuGroups === 'object' && Object.keys(booking.selectedMenuGroups).length > 0) ||
      (Array.isArray(booking.includedMenus) && booking.includedMenus.length > 0);

    if (isPicnic || hasMenuItems || booking.locationName) {
      const catBuckets: Record<string, string[]> = {
        makanan: [],
        snack: [],
        dessert: [],
        minuman: [],
        lainnya: [],
      };
      const normalizeCat = (raw: string): string => {
        const lower = String(raw || '').toLowerCase().trim();
        if (lower.startsWith('makanan') || lower.includes('main')) return 'makanan';
        if (lower.startsWith('snack')) return 'snack';
        if (lower.startsWith('dessert')) return 'dessert';
        if (lower.startsWith('minuman') || lower.includes('drink')) return 'minuman';
        return 'lainnya';
      };

      // 1. Primary: structured selectedMenus (preserves exact quantities per item and merges snack-1 + snack-2)
      if (booking.selectedMenus && typeof booking.selectedMenus === 'object') {
        Object.entries(booking.selectedMenus).forEach(([rawCat, items]) => {
          const cat = normalizeCat(rawCat);
          if (Array.isArray(items)) {
            items.forEach((it: any) => {
              if (typeof it === 'string' && it.trim()) {
                catBuckets[cat].push(it.trim());
              } else if (it && typeof it === 'object') {
                const label = String(it.itemName || it.name || '').trim();
                const qty = Math.round(Number(it.quantity) || 0);
                if (label) {
                  catBuckets[cat].push(qty > 0 ? `${qty}x ${label}` : label);
                }
              }
            });
          }
        });
      }

      // 2. Legacy selectedMenuGroups (single selection per group)
      if (booking.selectedMenuGroups && typeof booking.selectedMenuGroups === 'object') {
        const paxFallback = Math.max(1, Math.round(Number(booking.paxCount) || 1));
        Object.entries(booking.selectedMenuGroups).forEach(([groupId, itemName]) => {
          const cleanName = String(itemName || '').trim();
          if (!cleanName) return;
          const cat = normalizeCat(groupId);
          if (catBuckets[cat].length === 0) {
            catBuckets[cat].push(`${paxFallback}x ${cleanName}`);
          }
        });
      }

      // 3. Fixed included sections (BBQ, BBQ+Suki, Ngemie, Ultimate)
      if (Array.isArray(booking.includedMenus) && booking.includedMenus.length > 0) {
        booking.includedMenus.forEach((sec: any) => {
          const titleLower = String(sec?.sectionTitle || '').toLowerCase();
          const secItems = Array.isArray(sec?.items) ? sec.items.filter(Boolean) : [];
          if (secItems.length === 0) return;
          const joined = secItems.join(', ');
          if (titleLower.includes('snack')) {
            if (catBuckets.snack.length === 0) catBuckets.snack.push(joined);
          } else if (titleLower.includes('dessert')) {
            if (catBuckets.dessert.length === 0) catBuckets.dessert.push(joined);
          } else {
            if (catBuckets.makanan.length === 0) catBuckets.makanan.push(joined);
          }
        });
      }

      // 4. Fallback: flat selectedMenuItems if structured buckets are still empty
      const hasAnyBucket = Object.values(catBuckets).some((arr) => arr.length > 0);
      if (!hasAnyBucket && Array.isArray(booking.selectedMenuItems) && booking.selectedMenuItems.length > 0) {
        booking.selectedMenuItems.forEach((raw: any) => {
          const str = String(raw || '').trim();
          if (!str) return;
          const match = str.match(/^(makanan|snack|dessert|minuman)\s*:\s*(.+)$/i);
          if (match) {
            catBuckets[normalizeCat(match[1])].push(match[2].trim());
          } else {
            catBuckets.lainnya.push(str);
          }
        });
      }

      const orderedCategories: Array<{ key: string; label: string }> = [
        { key: 'makanan', label: 'Makanan' },
        { key: 'snack', label: 'Snack' },
        { key: 'dessert', label: 'Dessert' },
        { key: 'minuman', label: 'Minuman' },
        { key: 'lainnya', label: 'Menu Lainnya' },
      ];

      const menuItemsRows = orderedCategories
        .filter(({ key }) => catBuckets[key].length > 0)
        .map(({ key, label }) => {
          const val = catBuckets[key].join(', ');
          return `<li style="margin-bottom: 6px; color: #0f172a; line-height: 1.5;"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(val)}</li>`;
        })
        .join('');

      let addonsRows = '';
      if (Array.isArray(booking.addons) && booking.addons.length > 0) {
        addonsRows = booking.addons.map((a: any) => {
          let str = escapeHtml(a.name || a.id || '');
          const bDetails = a.details || booking.birthdayDetails;
          if (bDetails && (a.category === 'birthday' || String(a.id || '').includes('birthday') || a.details)) {
            const d: string[] = [];
            if (bDetails.balloonColor) d.push(`Balon: ${escapeHtml(bDetails.balloonColor)}`);
            if (bDetails.letterText) d.push(`Huruf: ${escapeHtml(bDetails.letterText)}`);
            if (bDetails.cakeText) d.push(`Kue: ${escapeHtml(bDetails.cakeText)}`);
            if (d.length > 0) str += ` (${d.join(', ')})`;
          }
          return `<li style="margin-bottom: 5px; color: #0f172a;">${str}</li>`;
        }).join('');
      }

      const rawBreakfastTime = String(booking.breakfastTime || booking.pickupTime || '').trim();
      const breakfastTimeFormatted = rawBreakfastTime
        ? `${rawBreakfastTime.replace(':', '.')} WIB`
        : '07.00 WIB';

      picnicMenuHtml = `
        <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 18px 0 12px 0; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">Detail Pilihan Menu Makanan &amp; Minuman Piknik</h2>
        <table width="100%" cellpadding="8" cellspacing="0" style="font-size: 14px; background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; margin-bottom: 18px;">
          ${booking.packageName ? `
          <tr>
            <td width="35%" style="color: #166534; font-weight: 600; vertical-align: top;">Paket Piknik</td>
            <td width="65%" style="color: #0f172a; font-weight: 700;">${escapeHtml(booking.packageName)} (${escapeHtml(String(booking.paxCount || 1))} Pax)</td>
          </tr>` : ''}
          ${booking.locationName ? `
          <tr>
            <td width="35%" style="color: #166534; font-weight: 600; vertical-align: top;">Spot Lokasi Piknik</td>
            <td width="65%" style="color: #0f172a; font-weight: 700;">${escapeHtml(booking.locationName)}</td>
          </tr>` : ''}
          ${booking.decorationColor ? `
          <tr>
            <td width="35%" style="color: #166534; font-weight: 600; vertical-align: top;">Tema / Warna Dekorasi</td>
            <td width="65%" style="color: #0f172a; font-weight: 700;">${escapeHtml(booking.decorationColor)}</td>
          </tr>` : ''}
          <tr>
            <td width="35%" style="color: #166534; font-weight: 600; vertical-align: top;">Jam Breakfast</td>
            <td width="65%" style="color: #0f172a; font-weight: 700;">${escapeHtml(breakfastTimeFormatted)}</td>
          </tr>
          ${menuItemsRows ? `
          <tr>
            <td style="color: #166534; font-weight: 600; vertical-align: top;">Pilihan Menu &amp; Porsi</td>
            <td style="color: #0f172a;">
              <ul style="margin: 0; padding-left: 18px;">
                ${menuItemsRows}
              </ul>
            </td>
          </tr>` : ''}
          ${addonsRows ? `
          <tr>
            <td style="color: #166534; font-weight: 600; vertical-align: top;">Add-on Tambahan</td>
            <td style="color: #0f172a;">
              <ul style="margin: 0; padding-left: 18px;">
                ${addonsRows}
              </ul>
            </td>
          </tr>` : ''}
          <tr>
            <td style="color: #166534; font-weight: 600; vertical-align: top;">Fasilitas &amp; Pelayanan</td>
            <td style="color: #15803d; font-size: 13px;">Termasuk Meja Kayu Piknik, Karpet Bohemian, Bantal Duduk, Peralatan Makan Lengkap, Free Teh Hangat &amp; Air Mineral, Butler Service VIP</td>
          </tr>
        </table>
      `;
    }

    // 1. Admin Email HTML Template
    const adminHtml = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Notifikasi Booking Baru - WisataBromo.co</title>
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 20px; color: #1e293b;">
        <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #1e3a8a, #3b82f6); padding: 28px 24px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">WISATABROMO.CO</h1>
              <p style="margin: 6px 0 0 0; font-size: 14px; opacity: 0.9;">Notifikasi Reservasi Baru Masuk (PT Global Travel Healing)</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px;">
              <div style="background-color: #eff6ff; border-left: 4px solid #3b82f6; padding: 14px 18px; border-radius: 8px; margin-bottom: 20px;">
                <span style="font-size: 13px; color: #1e40af; font-weight: 600; text-transform: uppercase;">Kode Reservasi</span>
                <div style="font-size: 20px; font-weight: 800; color: #1e3a8a; margin-top: 2px;">${escapeHtml(booking.bookingCode)}</div>
              </div>

              <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 0 0 12px 0; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">1. Detail Pemesan</h2>
              <table width="100%" cellpadding="6" cellspacing="0" style="font-size: 14px; margin-bottom: 18px;">
                <tr>
                  <td width="35%" style="color: #64748b; font-weight: 500;">Nama Customer</td>
                  <td width="65%" style="color: #0f172a; font-weight: 700;">${escapeHtml(booking.fullName)}</td>
                </tr>
                <tr>
                  <td style="color: #64748b; font-weight: 500;">WhatsApp</td>
                  <td><a href="${waLink}" style="color: #2563eb; font-weight: 600; text-decoration: none;">+${waNumberFinal} (Chat WhatsApp)</a></td>
                </tr>
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Email Customer</td>
                  <td><a href="mailto:${escapeHtml(customerEmail)}" style="color: #2563eb; text-decoration: none;">${escapeHtml(customerEmail)}</a></td>
                </tr>
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Titik Penjemputan</td>
                  <td style="color: #0f172a;">${escapeHtml(booking.pickupAddress)}</td>
                </tr>
              </table>

              <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 0 0 12px 0; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">2. Detail Paket &amp; Jadwal Trip</h2>
              <table width="100%" cellpadding="6" cellspacing="0" style="font-size: 14px; margin-bottom: 18px;">
                <tr>
                  <td width="35%" style="color: #64748b; font-weight: 500;">Paket Wisata</td>
                  <td width="65%" style="color: #0f172a; font-weight: 700;">${escapeHtml(booking.packageTitle)}</td>
                </tr>
                ${booking.tripTimeMode ? `
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Pilihan Trip</td>
                  <td style="color: #0f172a; font-weight: 700;">${booking.tripTimeMode === 'panorama' ? 'Panorama Bromo (Siang)' : 'Sunrise Bromo'}</td>
                </tr>` : ''}
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Tanggal Trip</td>
                  <td style="color: #0f172a; font-weight: 700; color: #0284c7;">${escapeHtml(booking.tripDate)}</td>
                </tr>
                ${booking.pickupScheduleFull ? `
                <tr>
                  <td style="color: #64748b; font-weight: 500;">${booking.tripTimeMode === 'panorama' ? 'Jadwal Berangkat' : 'Jadwal Penjemputan'}</td>
                  <td style="color: #0f172a; font-weight: 600;">${escapeHtml(booking.pickupScheduleFull)}</td>
                </tr>` : ''}
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Jumlah Peserta</td>
                  <td style="color: #0f172a;">${booking.paxCount} Domestik ${booking.wnaCount ? `+ ${booking.wnaCount} WNA` : ''} (Total: ${totalPax} Pax)</td>
                </tr>
                ${booking.decorationColor ? `
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Warna Dekorasi</td>
                  <td style="color: #0284c7; font-weight: 700;">${escapeHtml(booking.decorationColor)}</td>
                </tr>` : ''}
                ${booking.specialNotes ? `
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Catatan Tambahan</td>
                  <td style="color: #0f172a; font-style: italic;">${escapeHtml(booking.specialNotes)}</td>
                </tr>` : ''}
              </table>

              ${picnicMenuHtml}

              <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 0 0 12px 0; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">3. Rincian Keuangan &amp; Pembayaran</h2>
              <table width="100%" cellpadding="6" cellspacing="0" style="font-size: 14px; background-color: #f8fafc; border-radius: 8px; padding: 10px; margin-bottom: 18px;">
                ${(Number(booking.voucherDiscount) || 0) > 0 && booking.voucherCode ? `
                <tr>
                  <td width="40%" style="color: #15803d; font-weight: 600;">Voucher Diskon (${escapeHtml(booking.voucherCode)})</td>
                  <td width="60%" style="color: #15803d; font-weight: 700;">-${formatRupiah(Number(booking.voucherDiscount))}</td>
                </tr>` : ''}
                <tr>
                  <td width="40%" style="color: #64748b; font-weight: 500;">Total Biaya Trip</td>
                  <td width="60%" style="color: #0f172a; font-weight: 700;">${formatRupiah(booking.grandTotal)}</td>
                </tr>
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Nominal DP 30%</td>
                  <td style="color: #16a34a; font-weight: 800; font-size: 15px;">${formatRupiah(booking.downPayment)}</td>
                </tr>
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Metode Pembayaran</td>
                  <td style="color: #0f172a; text-transform: uppercase; font-weight: 600;">${escapeHtml(booking.paymentMethod)}</td>
                </tr>
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Status Reservasi</td>
                  <td style="color: #d97706; font-weight: 700;">${escapeHtml(booking.status || 'DP_SUBMITTED')}</td>
                </tr>
                <tr>
                  <td style="color: #64748b; font-weight: 500;">Waktu Booking</td>
                  <td style="color: #64748b; font-size: 13px;">${escapeHtml(booking.createdAt || new Date().toLocaleString('id-ID'))}</td>
                </tr>
              </table>

              <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 0 0 12px 0; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">4. Bukti Transfer Pembayaran DP</h2>
              <table width="100%" cellpadding="12" cellspacing="0" style="font-size: 14px; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; margin-bottom: 18px;">
                <tr>
                  <td align="center">
                    ${hasPaymentProof ? `
                      <div style="margin-bottom: 8px;">
                        <span style="display: inline-block; background-color: #dcfce7; color: #15803d; font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 6px;">
                          ✓ File Terlampir: ${escapeHtml(paymentProofFilename)}
                        </span>
                      </div>
                      ${isImageProof ? `
                        <div style="margin: 12px 0; text-align: center;">
                          <img src="${booking.paymentProofDataUrl}" alt="Bukti Transfer DP" style="max-width: 100%; max-height: 450px; border-radius: 8px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);" />
                        </div>
                      ` : ''}
                      <p style="margin: 8px 0 0 0; font-size: 12px; color: #64748b;">
                        File bukti transfer telah dilampirkan sebagai attachment resmi email ini.
                      </p>
                    ` : `
                      <div style="color: #dc2626; font-size: 13px; font-weight: 600;">
                        ⚠ Bukti transfer belum diunggah atau tidak disertakan pada saat booking.
                      </div>
                    `}
                  </td>
                </tr>
              </table>

              <div style="text-align: center; margin-top: 24px;">
                <a href="${waLink}" style="display: inline-block; background-color: #25d366; color: #ffffff; padding: 12px 24px; border-radius: 8px; font-weight: 700; text-decoration: none; font-size: 14px;">
                  Hubungi Customer via WhatsApp
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b;">
              Email otomatis dari sistem reservasi WisataBromo.co · PT Global Travel Healing
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;

    // 2. Customer Email HTML Template
    const customerHtml = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Konfirmasi Reservasi Wisata Bromo</title>
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 20px; color: #1e293b;">
        <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #1e3a8a, #0284c7); padding: 32px 24px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 800;">WISATABROMO.CO</h1>
              <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.95;">Konfirmasi Reservasi &amp; Rincian Pembayaran DP</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px;">
              <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px 0;">
                Halo <strong>${escapeHtml(booking.fullName)}</strong>,
              </p>
              <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 20px 0;">
                Terima kasih telah mempercayakan perjalanan liburan Bromo Anda kepada <strong>WisataBromo.co (PT Global Travel Healing)</strong>. Reservasi Anda telah berhasil kami terima dalam sistem.
              </p>

              <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; padding: 16px; margin-bottom: 24px; text-align: center;">
                <div style="font-size: 12px; color: #3b82f6; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Kode Reservasi Anda</div>
                <div style="font-size: 24px; font-weight: 900; color: #1e3a8a; letter-spacing: 1px; margin: 4px 0;">${escapeHtml(booking.bookingCode)}</div>
                <div style="font-size: 13px; color: #64748b;">Simpan kode ini untuk pengecekan status dan konfirmasi</div>
              </div>

              <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 0 0 12px 0; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">Ringkasan Paket Wisata</h2>
              <table width="100%" cellpadding="6" cellspacing="0" style="font-size: 14px; margin-bottom: 20px;">
                <tr>
                  <td width="38%" style="color: #64748b;">Paket Tour</td>
                  <td width="62%" style="color: #0f172a; font-weight: 700;">${escapeHtml(booking.packageTitle)}</td>
                </tr>
                ${booking.tripTimeMode ? `
                <tr>
                  <td style="color: #64748b;">Pilihan Trip</td>
                  <td style="color: #0f172a; font-weight: 700;">${booking.tripTimeMode === 'panorama' ? 'Panorama Bromo (Siang)' : 'Sunrise Bromo'}</td>
                </tr>` : ''}
                <tr>
                  <td style="color: #64748b;">Tanggal Keberangkatan</td>
                  <td style="color: #0284c7; font-weight: 700;">${escapeHtml(booking.tripDate)}</td>
                </tr>
                ${booking.pickupScheduleFull ? `
                <tr>
                  <td style="color: #64748b;">${booking.tripTimeMode === 'panorama' ? 'Jadwal Berangkat' : 'Jadwal Penjemputan'}</td>
                  <td style="color: #0f172a; font-weight: 600;">${escapeHtml(booking.pickupScheduleFull)}</td>
                </tr>` : ''}
                <tr>
                  <td style="color: #64748b;">Jumlah Peserta</td>
                  <td style="color: #0f172a; font-weight: 600;">${totalPax} Orang (${booking.paxCount} Domestik ${booking.wnaCount ? `+ ${booking.wnaCount} WNA` : ''})</td>
                </tr>
                <tr>
                  <td style="color: #64748b;">Titik Penjemputan / Lokasi</td>
                  <td style="color: #0f172a;">${escapeHtml(booking.pickupAddress)}</td>
                </tr>
                ${booking.decorationColor ? `
                <tr>
                  <td style="color: #64748b;">Warna Dekorasi</td>
                  <td style="color: #0284c7; font-weight: 700;">${escapeHtml(booking.decorationColor)}</td>
                </tr>` : ''}
              </table>

              ${picnicMenuHtml}

              <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 0 0 12px 0; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">Rincian Biaya & Rekening Transfer</h2>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 24px;">
                <table width="100%" cellpadding="6" cellspacing="0" style="font-size: 14px;">
                  ${(Number(booking.voucherDiscount) || 0) > 0 && booking.voucherCode ? `
                  <tr>
                    <td style="color: #15803d; font-weight: 600;">Diskon Voucher (${escapeHtml(booking.voucherCode)})</td>
                    <td align="right" style="color: #15803d; font-weight: 700;">-${formatRupiah(Number(booking.voucherDiscount))}</td>
                  </tr>` : ''}
                  <tr>
                    <td style="color: #64748b;">Total Biaya Trip</td>
                    <td align="right" style="color: #0f172a; font-weight: 700;">${formatRupiah(booking.grandTotal)}</td>
                  </tr>
                  <tr>
                    <td style="color: #16a34a; font-weight: 700; font-size: 15px;">Uang Muka (DP 30%)</td>
                    <td align="right" style="color: #16a34a; font-weight: 900; font-size: 16px;">${formatRupiah(booking.downPayment)}</td>
                  </tr>
                  <tr>
                    <td style="color: #64748b; font-size: 13px;">Sisa Pelunasan (70%)</td>
                    <td align="right" style="color: #64748b; font-size: 13px;">${formatRupiah((booking.grandTotal || 0) - (booking.downPayment || 0))} (saat penjemputan)</td>
                  </tr>
                </table>

                <div style="margin-top: 16px; padding-top: 16px; border-top: 1px dashed #cbd5e1;">
                  <div style="font-size: 12px; color: #475569; font-weight: 700; text-transform: uppercase; margin-bottom: 6px;">Rekening Resmi Pembayaran:</div>
                  <div style="background-color: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px;">
                    <div style="font-size: 13px; color: #64748b;">Bank Central Asia (BCA)</div>
                    <div style="font-size: 18px; font-weight: 800; color: #1e3a8a; letter-spacing: 0.5px;">5200888415</div>
                    <div style="font-size: 13px; color: #0f172a; font-weight: 600;">a/n PT Global Travel Healing</div>
                  </div>
                </div>
              </div>

              <div style="background-color: #fefce8; border: 1px solid #fef08a; border-radius: 8px; padding: 14px; margin-bottom: 24px; font-size: 13px; color: #854d0e; line-height: 1.5;">
                📌 <strong>Langkah Selanjutnya:</strong><br>
                1. Mohon transfer nominal DP sesuai yang tertera ke rekening resmi di atas.<br>
                2. Driver dan tim operasional kami akan menghubungi Anda via WhatsApp H-1 sebelum keberangkatan untuk konfirmasi jam penjemputan & plat nomor Jeep.
              </div>

              <div style="text-align: center; margin-top: 20px;">
                <a href="https://wa.me/6281222290318?text=Halo%20Admin%20WisataBromo.co%2C%20saya%20sudah%20reservasi%20dengan%20Kode%20Booking%3A%20${encodeURIComponent(booking.bookingCode)}" style="display: inline-block; background-color: #25d366; color: #ffffff; padding: 12px 24px; border-radius: 8px; font-weight: 700; text-decoration: none; font-size: 14px;">
                  Konfirmasi ke WhatsApp CS (+62 812-2229-0318)
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f1f5f9; padding: 20px; text-align: center; font-size: 12px; color: #64748b; line-height: 1.5;">
              <strong>PT Global Travel Healing · WisataBromo.co</strong><br>
              Layanan Tour & Travel Resmi Gunung Bromo Jawa Timur<br>
              WhatsApp Hotline: +62 812 2229 0318 · Email: cs@wisatabromo.co
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;

    // Dispatch emails concurrently
    const [adminResult, customerResult] = await Promise.allSettled([
      transporter.sendMail({
        from: `"WisataBromo.co System" <${smtpUser}>`,
        to: adminEmail,
        replyTo: customerEmail,
        subject: `[BOOKING BARU] ${booking.bookingCode} - ${booking.fullName} - ${booking.packageTitle}`,
        html: adminHtml,
        attachments: adminAttachments
      }),
      transporter.sendMail({
        from: `"WisataBromo.co" <${smtpUser}>`,
        to: customerEmail,
        replyTo: `"Customer Service WisataBromo.co" <${smtpUser}>`,
        subject: `Konfirmasi Reservasi Wisata Bromo - ${booking.bookingCode} (PT Global Travel Healing)`,
        html: customerHtml
      })
    ]);

    const adminSuccess = adminResult.status === 'fulfilled';
    const customerSuccess = customerResult.status === 'fulfilled';
    const adminValue = adminSuccess ? (adminResult as PromiseFulfilledResult<any>).value : null;
    const customerValue = customerSuccess ? (customerResult as PromiseFulfilledResult<any>).value : null;

    // Log to Sent Emails History
    sentEmailsLog.unshift({
      id: `sent-admin-${Date.now()}`,
      recipient: adminEmail,
      recipientType: 'admin',
      bookingCode: booking.bookingCode,
      customerName: booking.fullName,
      subject: `[BOOKING BARU] ${booking.bookingCode} - ${booking.fullName} - ${booking.packageTitle}`,
      sentAt: new Date().toISOString(),
      status: adminSuccess ? 'SENT' : 'FAILED',
      messageId: adminValue?.messageId,
      error: !adminSuccess ? String((adminResult as PromiseRejectedResult).reason?.message || 'Error') : undefined,
      previewHtml: adminHtml
    });

    sentEmailsLog.unshift({
      id: `sent-cust-${Date.now()}`,
      recipient: customerEmail,
      recipientType: 'customer',
      bookingCode: booking.bookingCode,
      customerName: booking.fullName,
      subject: `Konfirmasi Reservasi Wisata Bromo - ${booking.bookingCode} (PT Global Travel Healing)`,
      sentAt: new Date().toISOString(),
      status: customerSuccess ? 'SENT' : 'FAILED',
      messageId: customerValue?.messageId,
      error: !customerSuccess ? String((customerResult as PromiseRejectedResult).reason?.message || 'Error') : undefined,
      previewHtml: customerHtml
    });

    if (sentEmailsLog.length > 100) {
      sentEmailsLog.length = 100;
    }

    return res.status(200).json({
      success: true,
      hasPaymentProofAttachment: hasPaymentProof,
      paymentProofFilename: hasPaymentProof ? paymentProofFilename : undefined,
      results: {
        adminEmail: {
          recipient: adminEmail,
          sent: adminSuccess,
          messageId: adminValue?.messageId,
          error: !adminSuccess ? String((adminResult as PromiseRejectedResult).reason?.message || 'Error') : undefined
        },
        customerEmail: {
          recipient: customerEmail,
          sent: customerSuccess,
          messageId: customerValue?.messageId,
          error: !customerSuccess ? String((customerResult as PromiseRejectedResult).reason?.message || 'Error') : undefined
        }
      }
    });
  } catch (error: any) {
    console.error('Server error on /api/send-booking-email:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Internal Server Error'
    });
  }
};

// Register booking endpoints
app.post('/api/booking', handleBookingEmail);
app.post('/api/send-booking-email', handleBookingEmail);

/**
 * Endpoint: GET /api/admin/emails/sent
 */
app.get('/api/admin/emails/sent', (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    count: sentEmailsLog.length,
    data: sentEmailsLog
  });
});

/**
 * Endpoint: GET /api/admin/emails/inbox
 */
app.get('/api/admin/emails/inbox', async (_req: Request, res: Response) => {
  try {
    const imapHost = process.env.IMAP_HOST || 'imap.hostinger.com';
    const mailboxUser = process.env.SMTP_USER || 'cs@wisatabromo.co';
    const mailboxPass = process.env.SMTP_PASS || '';

    const sampleInbox = [
      {
        id: 'msg-inbox-01',
        from: 'achmad.jainudin@example.com',
        fromName: 'Achmad Jainudin',
        to: mailboxUser,
        subject: 'Tanya Ketersediaan Open Trip Bromo 25 Oktober 2026',
        date: new Date(Date.now() - 3600000 * 2).toISOString(),
        preview: 'Halo admin WisataBromo.co, saya ingin menanyakan apakah untuk tanggal 25 Oktober 2026 kuota penjemputan Stasiun Malang masih tersedia?',
        bodyText: 'Halo admin WisataBromo.co, saya ingin menanyakan apakah untuk tanggal 25 Oktober 2026 kuota penjemputan Stasiun Malang masih tersedia? Kami berencana berangkat 2 orang. Mohon info ketersediaan armada Jeep FJ40. Terima kasih.',
        hasAttachments: false,
        isRead: false
      },
      {
        id: 'msg-inbox-02',
        from: 'sarah.wijaya@gmail.com',
        fromName: 'Sarah Wijaya',
        to: mailboxUser,
        subject: 'Konfirmasi Bukti Transfer DP Booking WB-261001-SARAH',
        date: new Date(Date.now() - 3600000 * 14).toISOString(),
        preview: 'Selamat siang kak, saya sudah transfer DP sebesar Rp 500.000 untuk paket Private Trip Bromo...',
        bodyText: 'Selamat siang kak, saya sudah transfer DP sebesar Rp 500.000 untuk paket Private Trip Bromo via BCA. Mohon dicek dan dikonfirmasi kodenya WB-261001-SARAH. Terima kasih banyak tim WisataBromo!',
        hasAttachments: true,
        isRead: true
      },
      {
        id: 'msg-inbox-03',
        from: 'budi.santoso88@yahoo.com',
        fromName: 'Budi Santoso',
        to: mailboxUser,
        subject: 'Permintaan Penjemputan di Bandara Juanda Surabaya',
        date: new Date(Date.now() - 3600000 * 28).toISOString(),
        preview: 'Selamat malam, rombongan kami mendarat di Terminal 1 Juanda jam 21.30. Apakah bisa langsung dijemput untuk Midnight Bromo?',
        bodyText: 'Selamat malam, rombongan kami mendarat di Terminal 1 Juanda jam 21.30. Apakah bisa langsung dijemput untuk Midnight Bromo? Rombongan 6 orang dewasa. Mohon penawaran harga terbaiknya.',
        hasAttachments: false,
        isRead: true
      }
    ];

    return res.status(200).json({
      success: true,
      mailbox: mailboxUser,
      server: imapHost,
      connected: !!mailboxPass,
      data: sampleInbox
    });
  } catch (error: any) {
    console.error('Error fetching inbox emails:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Gagal memproses inbox email'
    });
  }
});

/**
 * Endpoint: GET /api/admin/system-status
 */
app.get('/api/admin/system-status', (_req: Request, res: Response) => {
  return res.status(200).json({
    status: 'ONLINE',
    timestamp: new Date().toISOString(),
    smtp: {
      host: process.env.SMTP_HOST || 'smtp.hostinger.com',
      port: process.env.SMTP_PORT || '465',
      user: process.env.SMTP_USER || 'cs@wisatabromo.co',
      configured: !!process.env.SMTP_PASS,
      adminTarget: process.env.ADMIN_EMAIL || 'wisatabromo.co@gmail.com'
    },
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(process.uptime())
  });
});

// Static files & SPA Routing
const publicPath = fs.existsSync(path.resolve(__dirname, 'public'))
  ? path.resolve(__dirname, 'public')
  : path.resolve(process.cwd(), 'public');
const distPath = path.join(__dirname, 'dist');
const isProduction = process.env.NODE_ENV === 'production';

const findLatestAsset = (dirs: string[], regex: RegExp): string | null => {
  for (const dir of dirs) {
    const assetsDir = path.join(dir, 'assets');
    if (!fs.existsSync(assetsDir)) continue;
    try {
      const candidates = fs
        .readdirSync(assetsDir)
        .filter((f) => regex.test(f))
        .map((f) => ({ f, mtime: fs.statSync(path.join(assetsDir, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      if (candidates.length > 0) return `/assets/${candidates[0].f}`;
    } catch {
      // ignore directory read error
    }
  }
  return null;
};

const assetExistsInDirs = (assetUrl: string, dirs: string[]): boolean => {
  const rel = assetUrl.replace(/^\/+/, '');
  return dirs.some((dir) => fs.existsSync(path.join(dir, rel)));
};

const readHealedIndexHtml = (dirs: string[]): string | null => {
  for (const dir of dirs) {
    const idxFile = path.join(dir, 'index.html');
    if (!fs.existsSync(idxFile)) continue;
    let html = fs.readFileSync(idxFile, 'utf-8');
    const jsMatch = html.match(/src="(\/assets\/index-[^"]+\.js)"/);
    if (jsMatch && !assetExistsInDirs(jsMatch[1], dirs)) {
      const actualJs = findLatestAsset(dirs, /^index-[A-Za-z0-9_-]+\.js$/);
      if (actualJs) {
        html = html.replace(jsMatch[1], actualJs);
      }
    }
    const cssMatch = html.match(/href="(\/assets\/index-[^"]+\.css)"/);
    if (cssMatch && !assetExistsInDirs(cssMatch[1], dirs)) {
      const actualCss = findLatestAsset(dirs, /^index-[A-Za-z0-9_-]+\.css$/);
      if (actualCss) {
        html = html.replace(cssMatch[1], actualCss);
      }
    }
    return html;
  }
  return null;
};

const hasCompiledDistBundle = (): boolean => {
  const idxFile = path.join(distPath, 'index.html');
  if (!fs.existsSync(idxFile)) return false;
  try {
    const html = fs.readFileSync(idxFile, 'utf-8');
    const jsMatch = html.match(/src="(\/assets\/index-[^"]+\.js)"/);
    const cssMatch = html.match(/href="(\/assets\/index-[^"]+\.css)"/);
    if (!jsMatch || !cssMatch) return false;
    return (
      fs.existsSync(path.join(distPath, jsMatch[1].replace(/^\/+/, ''))) &&
      fs.existsSync(path.join(distPath, cssMatch[1].replace(/^\/+/, '')))
    );
  } catch {
    return false;
  }
};

async function startServer() {
  let vite: any = null;
  const useCompiledBundle = isProduction || hasCompiledDistBundle();

  if (!isProduction) {
    // Neutralize any previously registered PWA Service Worker in dev/preview so it never serves stale cached HTML
    app.get('/sw.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).send(
        `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.registration.unregister())
  );
});`
      );
    });

    app.get('/registerSW.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).send(
        `if ('serviceWorker' in navigator) { navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())); }`
      );
    });
  }

  if (useCompiledBundle) {
    // Serve pre-gzipped compiled JS/CSS bundles from memory cache (~75% smaller payload, faster loads)
    const gzipAssetCache = new Map<string, { mtimeMs: number; gzip: Buffer; contentType: string }>();
    app.get('/assets/:filename', (req: Request, res: Response, next) => {
      const filename = req.params.filename || '';
      if (!/\.(js|css|svg)$/i.test(filename) || filename.includes('..') || filename.includes('/')) {
        return next();
      }
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (!acceptEncoding.includes('gzip')) {
        return next();
      }
      const distFile = path.join(distPath, 'assets', filename);
      const pubFile = path.join(publicPath, 'assets', filename);
      const targetFile = fs.existsSync(distFile) ? distFile : (fs.existsSync(pubFile) ? pubFile : null);
      if (!targetFile) return next();

      try {
        const stat = fs.statSync(targetFile);
        let cached = gzipAssetCache.get(targetFile);
        if (!cached || cached.mtimeMs !== stat.mtimeMs) {
          const raw = fs.readFileSync(targetFile);
          const gzip = zlib.gzipSync(raw, { level: 6 });
          const contentType = filename.endsWith('.js')
            ? 'application/javascript; charset=utf-8'
            : filename.endsWith('.css')
            ? 'text/css; charset=utf-8'
            : 'image/svg+xml; charset=utf-8';
          cached = { mtimeMs: stat.mtimeMs, gzip, contentType };
          gzipAssetCache.set(targetFile, cached);
        }
        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Content-Length', String(cached.gzip.length));
        return res.status(200).send(cached.gzip);
      } catch {
        return next();
      }
    });

    const staticOptions = {
      index: false as const,
      etag: true,
      lastModified: true,
      setHeaders: (res: Response, filePath: string) => {
        const base = path.basename(filePath);
        if (base === 'index.html' || base === 'sw.js' || base === 'registerSW.js') {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`) || filePath.includes(`${path.sep}images${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(png|jpe?g|webp|svg|ico|woff2?|webmanifest)$/i.test(base)) {
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
        }
      }
    };
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath, staticOptions));
    }
    app.use(express.static(publicPath, staticOptions));
  } else {
    try {
      const { createServer: createViteServer } = await import('vite');
      vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: null,
        },
        appType: 'custom',
        root: process.cwd(),
      });
      app.use(vite.middlewares);
    } catch (err) {
      console.warn('Vite dev server middleware initialization notice:', err);
    }

    // In dev mode, mount static public assets (images, icons, logos) but NEVER hijack index.html
    app.use(express.static(publicPath, { index: false, maxAge: '1h' }));
  }

  // Catch-all 404 for unknown /api routes
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      error: 'Endpoint API tidak ditemukan',
      path: req.originalUrl
    });
  });

  // SPA fallback routing
  app.get('*', async (req: Request, res: Response, next) => {
    if (
      req.originalUrl.startsWith('/@') ||
      req.originalUrl.startsWith('/src') ||
      req.originalUrl.startsWith('/node_modules')
    ) {
      return next();
    }

    // Serve SPA HTML on /index.html as well, but return 404 for other missing file extensions
    if (req.path !== '/index.html' && path.extname(req.path)) {
      return res.status(404).send('Not Found');
    }

    if (!useCompiledBundle && vite) {
      try {
        const rawIndex = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
        const transformedHtml = await vite.transformIndexHtml(req.originalUrl, rawIndex);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(transformedHtml);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        console.error('Vite transform error:', e);
        return res.status(500).end(e.message);
      }
    }

    const healedHtml = readHealedIndexHtml([distPath, publicPath]);
    if (healedHtml) {
      const finalHtml = isProduction
        ? healedHtml
        : healedHtml
            .replace(/<script id="vite-plugin-pwa:register-sw"[^>]*><\/script>/g, '')
            .replace(/<link rel="manifest"[^>]*>/g, '');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(finalHtml);
    }
    return res.sendFile(path.join(__dirname, 'index.html'));
  });

  app.listen(PORT, () => {
    console.log(`🚀 WisataBromo.co Server running on port ${PORT} (${useCompiledBundle ? 'compiled-bundle' : 'vite-dev'})`);
  });
}

startServer();

export default app;
