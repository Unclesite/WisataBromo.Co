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
 * Verifies the Owner password required to unlock sensitive financial data
 * (Omset, Laba Bersih, Pengaturan, Email, CMS) inside Admin Portal.
 */
export async function verifyOwnerSensitivePassword(
  rawPassword: string
): Promise<VerifyDeletePasswordResult> {
  const trimmed = (rawPassword || '').trim();
  if (!trimmed) {
    return {
      verified: false,
      message: 'Masukkan sandi Owner terlebih dahulu.',
    };
  }

  const res = await verifyDeleteBookingPassword(trimmed);
  if (res.verified) {
    return { verified: true };
  }
  return {
    verified: false,
    message:
      res.message && res.message.toLowerCase().includes('terlalu banyak')
        ? res.message
        : 'Sandi Owner salah. Data sensitif tetap terkunci.',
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

/**
 * Merges cloud-synced deleted booking keys (e.g. from website_content/deleted_bookings_registry)
 * into local tombstones so deletions stay permanent across all devices and browsers.
 */
export function mergeCloudDeletedKeys(keys: string[]): void {
  const normalized = keys.map((k) => normalizeBookingSyncKey(k)).filter(Boolean);
  if (normalized.length === 0) return;
  const existing = readStringArrayStorage(DELETED_BOOKING_TOMBSTONES_KEY);
  writeStringArrayStorage(DELETED_BOOKING_TOMBSTONES_KEY, [...normalized, ...existing]);
}

/**
 * Parses ISO strings, Firestore Timestamps, Date objects, or numeric epoch ms into epoch milliseconds.
 */
export function parseFlexibleTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return value < 1e12 ? value * 1000 : value;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'object') {
    const obj = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000;
    }
  }
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return 0;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    // Handle YYYY-MM-DD HH:mm:ss without T
    if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw)) {
      const normalized = Date.parse(raw.replace(/\s+/, 'T'));
      if (Number.isFinite(normalized) && normalized > 0) return normalized;
    }
  }
  return 0;
}

/**
 * Extracts embedded booking date (YYYY-MM-DD) from structured booking codes like:
 * - KWT-WB-20261229-3438  -> 2026-12-29
 * - WB-20261230-1122      -> 2026-12-30
 * - KWT-WB-PICNIC-261221-1638 -> 2026-12-21
 * - KWT-20261229-001      -> 2026-12-29
 */
export function extractEmbeddedDateIsoFromCode(codeOrReceipt?: string | null): string {
  const raw = String(codeOrReceipt || '').trim().toUpperCase();
  if (!raw) return '';

  // Match 8-digit YYYYMMDD segment (2024..2035)
  const m8 = raw.match(/(?:^|[-_])(202[4-9]|203[0-5])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[-_]|$)/);
  if (m8) {
    return `${m8[1]}-${m8[2]}-${m8[3]}`;
  }

  // Match 6-digit YYMMDD segment (e.g. PICNIC-261221-1638 -> 2026-12-21)
  const m6 = raw.match(/(?:^|[-_])(2[4-9]|3[0-5])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[-_]|$)/);
  if (m6) {
    return `20${m6[1]}-${m6[2]}-${m6[3]}`;
  }

  return '';
}

export const BOOKED_AT_MARKER_PREFIX = 'booked_at:';

function toLocalIsoDateString(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeIsoDateOnly(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseTripHour(tripTime?: string | null): number | null {
  const m = String(tripTime || '').trim().match(/^(\d{1,2})[:.]/);
  if (!m) return null;
  const hour = Number(m[1]);
  return Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : null;
}

/**
 * Extracts explicit preserved original booking timestamp from `vendorFileNames`
 * (e.g. `booked_at:2026-12-21T14:30:00.000Z` or `booked_at:2026-12-21`).
 */
export function extractBookedAtMarkerInfo(
  vendorFileNames?: string[] | null
): { ms: number; isDateOnly: boolean } | null {
  if (!Array.isArray(vendorFileNames)) return null;
  for (const entry of vendorFileNames) {
    if (typeof entry !== 'string' || !entry.startsWith(BOOKED_AT_MARKER_PREFIX)) continue;
    const raw = entry.slice(BOOKED_AT_MARKER_PREFIX.length).trim();
    if (!raw) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const ms = Date.parse(`${raw}T12:00:00+07:00`);
      if (Number.isFinite(ms) && ms > Date.UTC(2020, 0, 1)) {
        return { ms, isDateOnly: true };
      }
    }
    const ms = parseFlexibleTimestampMs(raw);
    if (ms > Date.UTC(2020, 0, 1)) {
      return { ms, isDateOnly: false };
    }
  }
  return null;
}

export interface EffectiveBookingDateInfo {
  ms: number;
  isDateOnly: boolean;
  isEstimatedFromTrip: boolean;
}

export interface BookingTimestampResolvable {
  createdAtMs?: number;
  updatedAtMs?: number;
  createdAt?: unknown;
  receiptNumber?: string;
  bookingCode?: string;
  tripDate?: string;
  tripTime?: string;
  pickupTime?: string;
  rescheduleFromDate?: string;
  title?: string;
  packageTitle?: string;
  vendorFileNames?: string[];
}

/**
 * Resolves the accurate original booking timestamp (ms) & precision metadata so Admin Portal
 * and Admin Kwitansi always display & sort newest-booking-first identically, even if an older
 * web booking was auto-synced into Pembukuan on a later date or after its trip already passed.
 */
export function resolveEffectiveBookingDateInfo(
  record: BookingTimestampResolvable,
  linkedWebCreatedAtMs?: number
): EffectiveBookingDateInfo {
  const tripIso = normalizeIsoDateOnly(record.tripDate);
  const rescheduleFromIso = normalizeIsoDateOnly(record.rescheduleFromDate);
  const latestTripIso =
    tripIso && rescheduleFromIso
      ? tripIso >= rescheduleFromIso
        ? tripIso
        : rescheduleFromIso
      : tripIso || rescheduleFromIso;

  const nowLimitMs = Date.now() + 10 * 60 * 1000;

  // 1. Explicit preserved `booked_at:` marker inside vendorFileNames (survives immutable createdAt rules)
  const markerInfo = extractBookedAtMarkerInfo(record.vendorFileNames);
  if (markerInfo && markerInfo.ms <= nowLimitMs) {
    return {
      ms: markerInfo.ms,
      isDateOnly: markerInfo.isDateOnly,
      isEstimatedFromTrip: false,
    };
  }

  // 2. Linked original Website Admin Portal timestamp (bookings.createdAt)
  if (
    linkedWebCreatedAtMs &&
    Number.isFinite(linkedWebCreatedAtMs) &&
    linkedWebCreatedAtMs > Date.UTC(2020, 0, 1) &&
    linkedWebCreatedAtMs <= nowLimitMs
  ) {
    const linkedIso = toLocalIsoDateString(linkedWebCreatedAtMs);
    if (!latestTripIso || !linkedIso || linkedIso <= latestTripIso) {
      return {
        ms: linkedWebCreatedAtMs,
        isDateOnly: false,
        isEstimatedFromTrip: false,
      };
    }
  }

  const baseMs =
    (record.createdAtMs && Number.isFinite(record.createdAtMs) ? record.createdAtMs : 0) ||
    parseFlexibleTimestampMs(record.createdAt) ||
    (record.updatedAtMs && Number.isFinite(record.updatedAtMs) ? record.updatedAtMs : 0);

  const baseIso = baseMs ? toLocalIsoDateString(baseMs) : '';

  // 3. Embedded booking date in structured code (e.g. WB-20261229-3438, PICNIC-261221-1638)
  const embeddedIso = extractEmbeddedDateIsoFromCode(
    record.receiptNumber || record.bookingCode || ''
  );

  if (embeddedIso && (!baseIso || baseIso > embeddedIso)) {
    const clamped = Date.parse(`${embeddedIso}T12:00:00+07:00`);
    if (Number.isFinite(clamped) && clamped > 0) {
      return {
        ms: clamped,
        isDateOnly: true,
        isEstimatedFromTrip: false,
      };
    }
  }

  // 4. Impossible-date guard: a customer booking cannot have been booked AFTER its own tripDate
  // (happens when an old booking like WB-2026-9715 for 22 Dec was auto-synced on 30 Dec while
  // Pembukuan Firestore rules forced `createdAt == request.time`).
  if (latestTripIso && baseIso && baseIso > latestTripIso) {
    const pickupHour = parseTripHour(record.tripTime || record.pickupTime);
    // Night pickup (20:00-23:59) departs on H-1 before sunrise date
    const plausibleIso =
      pickupHour !== null && pickupHour >= 20
        ? shiftIsoDateDays(latestTripIso, -1)
        : latestTripIso;
    const clamped = Date.parse(`${plausibleIso}T12:00:00+07:00`);
    if (Number.isFinite(clamped) && clamped > 0) {
      return {
        ms: clamped,
        isDateOnly: true,
        isEstimatedFromTrip: true,
      };
    }
  }

  return {
    ms: baseMs,
    isDateOnly: false,
    isEstimatedFromTrip: false,
  };
}

export function resolveEffectiveBookingTimestampMs(
  record: BookingTimestampResolvable,
  linkedWebCreatedAtMs?: number
): number {
  return resolveEffectiveBookingDateInfo(record, linkedWebCreatedAtMs).ms;
}

/**
 * Formats resolved booking timestamp for UI display.
 * When date-only (clamped from code or trip H-1 fallback), omits misleading sync clock times.
 */
export function formatResolvedBookingDateTime(info: EffectiveBookingDateInfo): string {
  if (!info.ms || !Number.isFinite(info.ms)) return '';
  const d = new Date(info.ms);
  const datePart = d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (info.isDateOnly) {
    return datePart;
  }
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart}, ${hh}:${mm}`;
}


