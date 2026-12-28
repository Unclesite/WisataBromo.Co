/**
 * Shared password verification for permanent booking deletion & 2-way delete sync queue
 * between Admin Portal (bookings) and Admin Kwitansi (reconciliations + public_invoices).
 */

const FALLBACK_DELETE_SALT = 'wb_del_v1:';
const FALLBACK_DELETE_SHA256_HEX =
  '9639028bc11a836bbb18c155c38e33afd0791f73defd1e966d27b8ee2b357358';

const DELETED_BOOKING_TOMBSTONES_KEY = 'wisatabromo_deleted_booking_keys_v1';
const PENDING_WEB_DELETES_KEY = 'wisatabromo_pending_web_deletes_v1';
const PENDING_BILL_DELETES_KEY = 'wisatabromo_pending_bill_deletes_v1';
const MAX_TOMBSTONES = 500;

export interface VerifyDeletePasswordResult {
  verified: boolean;
  message?: string;
}

async function sha256Hex(input: string): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Web Crypto unavailable (e.g. non-secure HTTP context)
  }
  return null;
}

/**
 * Verifies the permanent-delete password.
 * Primary path: server-side POST /api/auth/verify-delete-password (rate-limited, scrypt).
 * Resilient fallback: ONLY if the backend API is unreachable or returns a static-host 404/HTML
 * (never bypasses an explicit 400/401/429 server rejection), verifies via salted SHA-256 digest.
 */
export async function verifyDeleteBookingPassword(
  rawPassword: string
): Promise<VerifyDeletePasswordResult> {
  const trimmed = (rawPassword || '').trim();
  if (!trimmed) {
    return {
      verified: false,
      message: 'Masukkan sandi verifikasi terlebih dahulu.',
    };
  }

  let shouldUseStaticFallback = false;

  try {
    const res = await fetch('/api/auth/verify-delete-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: trimmed }),
    });

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.toLowerCase().includes('application/json');

    if (isJson) {
      const data = (await res.json().catch(() => null)) as {
        verified?: boolean;
        message?: string;
      } | null;

      if (res.ok && data?.verified === true) {
        return { verified: true };
      }

      // Explicit server rejection (wrong password, rate limit, bad request) -> trust server
      if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 429) {
        return {
          verified: false,
          message: data?.message || 'Sandi verifikasi hapus salah. Penghapusan dibatalkan.',
        };
      }
    }

    // 404 / 405 / 5xx / HTML SPA fallback on static hosting
    if (res.status === 404 || res.status === 405 || res.status >= 500 || !isJson) {
      shouldUseStaticFallback = true;
    }
  } catch {
    // Network error / offline / static host without Node backend
    shouldUseStaticFallback = true;
  }

  if (shouldUseStaticFallback) {
    const computed = await sha256Hex(`${FALLBACK_DELETE_SALT}${trimmed}`);
    if (computed && computed === FALLBACK_DELETE_SHA256_HEX) {
      return { verified: true };
    }
    return {
      verified: false,
      message: 'Sandi verifikasi hapus salah. Penghapusan dibatalkan.',
    };
  }

  return {
    verified: false,
    message: 'Sandi verifikasi hapus salah. Penghapusan dibatalkan.',
  };
}

/**
 * Canonical sync key shared between Admin Portal `bookingCode` (e.g. WB-2026-001)
 * and Admin Kwitansi `receiptNumber` (e.g. KWT-WB-2026-001 or KWT-2026-001).
 */
export function normalizeBookingSyncKey(codeOrReceipt: string | null | undefined): string {
  const raw = String(codeOrReceipt || '').trim();
  if (!raw) return '';
  const stripped = raw.replace(/^KWT[-_\s]*/i, '').trim() || raw;
  return stripped
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
}

/**
 * Generates all plausible Firestore document IDs / bookingCode candidates for a receipt or booking code.
 */
export function getCandidateBookingCodes(codeOrReceipt: string | null | undefined): string[] {
  const raw = String(codeOrReceipt || '').trim();
  if (!raw) return [];

  const set = new Set<string>();
  const add = (val: string) => {
    const clean = val.trim();
    if (clean && clean.length <= 128) set.add(clean);
  };

  add(raw);
  const stripped = raw.replace(/^KWT[-_\s]*/i, '').trim();
  if (stripped) {
    add(stripped);
    const sanitized = stripped
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    if (sanitized) {
      add(sanitized);
      add(sanitized.toUpperCase());
    }
  }

  const sanitizedRaw = raw
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (sanitizedRaw) {
    add(sanitizedRaw);
    add(sanitizedRaw.toUpperCase());
  }

  return Array.from(set);
}

function readStringArrayStorage(storageKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  } catch {
    return [];
  }
}

function writeStringArrayStorage(storageKey: string, list: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const unique = Array.from(new Set(list.filter(Boolean))).slice(0, MAX_TOMBSTONES);
    window.localStorage.setItem(storageKey, JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}

export function markBookingDeletedTombstone(
  codes: string[],
  pendingSide?: 'web' | 'bill'
): void {
  const normalizedKeys = codes
    .map((c) => normalizeBookingSyncKey(c))
    .filter(Boolean);
  if (normalizedKeys.length === 0) return;

  const existing = readStringArrayStorage(DELETED_BOOKING_TOMBSTONES_KEY);
  writeStringArrayStorage(DELETED_BOOKING_TOMBSTONES_KEY, [...normalizedKeys, ...existing]);

  if (pendingSide === 'web') {
    const pendingWeb = readStringArrayStorage(PENDING_WEB_DELETES_KEY);
    writeStringArrayStorage(PENDING_WEB_DELETES_KEY, [...codes.filter(Boolean), ...pendingWeb]);
  } else if (pendingSide === 'bill') {
    const pendingBill = readStringArrayStorage(PENDING_BILL_DELETES_KEY);
    writeStringArrayStorage(PENDING_BILL_DELETES_KEY, [...normalizedKeys, ...pendingBill]);
  }
}

export function isBookingDeletedTombstone(codeOrReceipt: string | null | undefined): boolean {
  const key = normalizeBookingSyncKey(codeOrReceipt);
  if (!key) return false;
  const list = readStringArrayStorage(DELETED_BOOKING_TOMBSTONES_KEY);
  return list.includes(key);
}

export function removeBookingDeletedTombstone(codeOrReceipt: string | null | undefined): void {
  const key = normalizeBookingSyncKey(codeOrReceipt);
  if (!key) return;
  const existing = readStringArrayStorage(DELETED_BOOKING_TOMBSTONES_KEY);
  if (existing.includes(key)) {
    writeStringArrayStorage(
      DELETED_BOOKING_TOMBSTONES_KEY,
      existing.filter((item) => item !== key)
    );
  }
  clearPendingWebDelete(key);
  clearPendingBillDelete(key);
}

export function getPendingWebDeletes(): string[] {
  return readStringArrayStorage(PENDING_WEB_DELETES_KEY);
}

export function clearPendingWebDelete(codeOrReceipt: string): void {
  const targetKey = normalizeBookingSyncKey(codeOrReceipt);
  if (!targetKey) return;
  const current = readStringArrayStorage(PENDING_WEB_DELETES_KEY);
  const next = current.filter(
    (item) => normalizeBookingSyncKey(item) !== targetKey && item !== codeOrReceipt
  );
  if (next.length !== current.length) {
    writeStringArrayStorage(PENDING_WEB_DELETES_KEY, next);
  }
}

export function getPendingBillDeletes(): string[] {
  return readStringArrayStorage(PENDING_BILL_DELETES_KEY);
}

export function clearPendingBillDelete(codeOrReceipt: string): void {
  const targetKey = normalizeBookingSyncKey(codeOrReceipt);
  if (!targetKey) return;
  const current = readStringArrayStorage(PENDING_BILL_DELETES_KEY);
  const next = current.filter(
    (item) => normalizeBookingSyncKey(item) !== targetKey && item !== codeOrReceipt
  );
  if (next.length !== current.length) {
    writeStringArrayStorage(PENDING_BILL_DELETES_KEY, next);
  }
}
