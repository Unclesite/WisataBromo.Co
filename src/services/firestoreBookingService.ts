import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, type User } from 'firebase/auth';
import { 
  getFirestore,
  initializeFirestore,
  type Firestore,
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  deleteDoc,
  collection,
  query,
  getDocs,
  where,
  orderBy,
  limit,
  onSnapshot,
  arrayUnion
} from 'firebase/firestore';
import firebaseConfig from './firebaseConfig';
import { triggerBookingEmailNotification } from './emailNotificationService';
import {
  clearPendingWebDelete,
  getCandidateBookingCodes,
  getPendingWebDeletes,
  mergeCloudDeletedKeys,
  normalizeBookingSyncKey,
  resolveEffectiveBookingTimestampMs,
} from './deletePasswordService';

export const ADMIN_TARGET_EMAIL = 'wisatabromo.co@gmail.com';

// Initialize Firebase App safely (singleton)
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

function getOrCreatePrimaryDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Already initialized on this app instance
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db: Firestore = getOrCreatePrimaryDb();

export function isWebBookingAdminUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.email &&
      user.email.toLowerCase().trim() === ADMIN_TARGET_EMAIL.toLowerCase()
  );
}

// Safe test connection helper without aggressive boot block
export const testFirestoreConnection = async () => {
  try {
    const docRef = doc(db, 'test', 'connection');
    await getDoc(docRef);
  } catch (error) {
    // Graceful offline degradation - no throw
    if (error instanceof Error && error.message.includes('offline')) {
      console.warn('Firestore operating in offline/cached mode');
    }
  }
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface BookingPayload {
  bookingCode: string;
  tripDate: string; // Tanggal Perjalanan / Sunrise (YYYY-MM-DD)
  tripTimeMode?: 'sunrise' | 'panorama';
  pickupDate?: string;
  pickupTime?: string;
  sunriseDate?: string;
  sunriseTime?: string;
  pickupScheduleFull?: string;
  sunriseScheduleFull?: string;
  startCity?: string;
  fullName: string;
  whatsappNumber: string;
  email: string;
  packageTitle: string;
  packageId?: string;
  paxCount: number;
  wnaCount: number;
  pickupAddress: string;
  paymentMethod: string;
  paymentProofName: string;
  paymentProofDataUrl?: string;
  grandTotal: number;
  downPayment: number;
  specialNotes?: string;
  includeDocumentation?: boolean;
  photographerCount?: number;
  documentationPrice?: number;
  includeDrone?: boolean;
  droneCount?: number;
  dronePrice?: number;
  voucherCode?: string;
  voucherDiscount?: number;
  bookingType?: string;
  packageName?: string;
  packagePrice?: number;
  locationId?: string;
  locationName?: string;
  decorationColor?: string;
  breakfastTime?: string;
  selectedMenuGroups?: Record<string, string>;
  selectedMenus?: Record<string, any>;
  selectedMenuItems?: string[];
  includedMenus?: Array<{ sectionTitle: string; items: string[] }>;
  addons?: any[];
  birthdayDetails?: any;
  packageSubtotal?: number;
  surcharge?: number;
  locationTransportFee?: number;
  addonsSubtotal?: number;
  [key: string]: any;
}

export interface StoredBookingRecord extends BookingPayload {
  createdAt: string;
  status: 'WAITING_DP' | 'DP_SUBMITTED' | 'VERIFIED' | 'CANCELLED';
  driveLink?: string;
  calendarEventId?: string;
  syncedToGoogle?: boolean;
  syncedToKwitansi?: boolean;
  deletedByAdmin?: boolean;
  vendorFileNames?: string[];
}

const DELETED_REGISTRY_DOC_ID = 'deleted_bookings_registry';
const WEB_BOOKINGS_QUERY_LIMIT = 200;
const DELETED_KEYS_CACHE_TTL_MS = 60 * 1000;

let lastDeletedKeysFetchAt = 0;
let cachedCloudDeletedKeys: string[] = [];
let webFirestoreQuotaExceeded = false;

export function isFirestoreQuotaExceededError(err: unknown): boolean {
  const code = String((err as { code?: string } | null)?.code || '').toLowerCase();
  const msg = String((err as { message?: string } | null)?.message || err || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded')
  );
}

export function isWebFirestoreQuotaExceeded(): boolean {
  return webFirestoreQuotaExceeded;
}

export function sortBookingsNewestFirst(records: StoredBookingRecord[]): StoredBookingRecord[] {
  return [...records].sort((a, b) => {
    const aMs = resolveEffectiveBookingTimestampMs({
      createdAt: a.createdAt,
      bookingCode: a.bookingCode,
      tripDate: a.tripDate,
      pickupTime: a.pickupTime,
      packageTitle: a.packageTitle,
      vendorFileNames: a.vendorFileNames,
    });
    const bMs = resolveEffectiveBookingTimestampMs({
      createdAt: b.createdAt,
      bookingCode: b.bookingCode,
      tripDate: b.tripDate,
      pickupTime: b.pickupTime,
      packageTitle: b.packageTitle,
      vendorFileNames: b.vendorFileNames,
    });
    if (bMs !== aMs) return bMs - aMs;
    return String(b.bookingCode || '').localeCompare(String(a.bookingCode || ''));
  });
}

/**
 * Reads the cloud-synced deleted booking registry (`website_content/deleted_bookings_registry`,
 * public-read allowed by Firestore rules) and merges keys into local tombstones so deletions
 * propagate permanently across every phone & browser. Cached 60s to conserve Firestore read quota.
 */
export const loadCloudDeletedBookingKeys = async (forceRefresh = false): Promise<string[]> => {
  const now = Date.now();
  if (!forceRefresh && lastDeletedKeysFetchAt > 0 && now - lastDeletedKeysFetchAt < DELETED_KEYS_CACHE_TTL_MS) {
    return cachedCloudDeletedKeys;
  }
  try {
    const ref = doc(db, 'website_content', DELETED_REGISTRY_DOC_ID);
    const snap = await getDoc(ref);
    lastDeletedKeysFetchAt = Date.now();
    if (!snap.exists()) {
      cachedCloudDeletedKeys = [];
      return [];
    }
    const rawKeys = snap.data()?.deletedKeys;
    if (!Array.isArray(rawKeys)) {
      cachedCloudDeletedKeys = [];
      return [];
    }
    const cleanKeys = rawKeys
      .map((k) => normalizeBookingSyncKey(typeof k === 'string' ? k : ''))
      .filter(Boolean);
    cachedCloudDeletedKeys = cleanKeys;
    if (cleanKeys.length > 0) {
      mergeCloudDeletedKeys(cleanKeys);
    }
    return cleanKeys;
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      webFirestoreQuotaExceeded = true;
      lastDeletedKeysFetchAt = Date.now();
    }
    console.warn('loadCloudDeletedBookingKeys notice:', err);
    return cachedCloudDeletedKeys;
  }
};

/**
 * Persists deleted booking keys into `website_content/deleted_bookings_registry`
 * so no device can ever resurrect a deleted booking.
 */
export const recordCloudDeletedBookingKeys = async (codes: string[]): Promise<boolean> => {
  const normalized = Array.from(
    new Set(codes.map((c) => normalizeBookingSyncKey(c)).filter(Boolean))
  );
  if (normalized.length === 0) return false;
  if (!isWebBookingAdminUser(auth.currentUser)) return false;

  try {
    const ref = doc(db, 'website_content', DELETED_REGISTRY_DOC_ID);
    await setDoc(
      ref,
      {
        deletedKeys: arrayUnion(...normalized),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('recordCloudDeletedBookingKeys notice:', err);
    return false;
  }
};

/**
 * Marks a web booking as already synced to Admin Kwitansi once so auto-sync
 * never re-creates it later if deleted in Kwitansi from another device.
 */
export const markWebBookingSyncedToKwitansi = async (bookingCode: string): Promise<void> => {
  const cleanCode = (bookingCode || '').trim();
  if (!cleanCode || !isWebBookingAdminUser(auth.currentUser)) return;
  try {
    await updateDoc(doc(db, 'bookings', cleanCode), {
      syncedToKwitansi: true,
    });
  } catch {
    // Non-fatal: ignore if doc was already deleted or rules reject extra field
  }
};

const LOCAL_BOOKINGS_CACHE_KEY = 'wisatabromo_bookings_db';
const MAX_CACHED_BOOKINGS = 100;

function stripLargeBlobsForCache(record: StoredBookingRecord): StoredBookingRecord {
  const copy: Record<string, any> = { ...record };
  delete copy.paymentProofDataUrl;
  delete copy.paymentProofPreview;
  for (const key of Object.keys(copy)) {
    const val = copy[key];
    if (typeof val === 'string' && val.startsWith('data:') && val.length > 1024) {
      delete copy[key];
    }
  }
  return copy as StoredBookingRecord;
}

function cacheBookingsSafely(records: StoredBookingRecord[]): void {
  try {
    const slim = records.slice(0, MAX_CACHED_BOOKINGS).map(stripLargeBlobsForCache);
    localStorage.setItem(LOCAL_BOOKINGS_CACHE_KEY, JSON.stringify(slim));
  } catch {
    // Fallback: keep a smaller slice or clear stale cache if browser storage is full
    try {
      const tiny = records.slice(0, 20).map(stripLargeBlobsForCache);
      localStorage.setItem(LOCAL_BOOKINGS_CACHE_KEY, JSON.stringify(tiny));
    } catch {
      try {
        localStorage.removeItem(LOCAL_BOOKINGS_CACHE_KEY);
      } catch {
        // Ignore completely when storage is unavailable/full
      }
    }
  }
}

export const saveBookingToLocalDb = (record: StoredBookingRecord) => {
  try {
    const existingRaw = localStorage.getItem(LOCAL_BOOKINGS_CACHE_KEY);
    const list: StoredBookingRecord[] = existingRaw ? JSON.parse(existingRaw) : [];
    const slimRecord = stripLargeBlobsForCache(record);
    const idx = list.findIndex(b => b.bookingCode === slimRecord.bookingCode);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...slimRecord };
    } else {
      list.unshift(slimRecord);
    }
    cacheBookingsSafely(list);
  } catch (e) {
    console.warn('Failed to save booking to local storage cache:', e);
  }
};

export const getStoredBookingsFromDb = (): StoredBookingRecord[] => {
  try {
    const raw = localStorage.getItem(LOCAL_BOOKINGS_CACHE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const removeBookingFromLocalDb = (
  codeOrCodes: string | string[],
  fallbackMatch?: { customerName?: string; tripDate?: string; grandTotal?: number }
): void => {
  try {
    const list = getStoredBookingsFromDb();
    if (list.length === 0) return;

    const codeArr = Array.isArray(codeOrCodes) ? codeOrCodes : [codeOrCodes];
    const targetKeys = new Set(
      codeArr.map((c) => normalizeBookingSyncKey(c)).filter(Boolean)
    );
    const rawSet = new Set(codeArr.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean));
    const matchName = (fallbackMatch?.customerName || '').trim().toLowerCase();
    const matchDate = (fallbackMatch?.tripDate || '').trim();
    const matchTotal = typeof fallbackMatch?.grandTotal === 'number' ? Math.round(fallbackMatch.grandTotal) : null;

    const filtered = list.filter((item) => {
      const code = String(item?.bookingCode || '').trim();
      const norm = normalizeBookingSyncKey(code);
      if (rawSet.has(code.toUpperCase()) || (norm && targetKeys.has(norm))) {
        return false;
      }
      if (
        matchName &&
        matchDate &&
        (item.fullName || '').trim().toLowerCase() === matchName &&
        (item.tripDate || '').trim() === matchDate &&
        (matchTotal === null || Math.round(Number(item.grandTotal) || 0) === matchTotal)
      ) {
        return false;
      }
      return true;
    });

    if (filtered.length !== list.length) {
      cacheBookingsSafely(filtered);
    }
  } catch (e) {
    console.warn('Failed to purge deleted booking from local cache:', e);
  }
};

/**
 * Recursively remove `undefined` values from an object or array.
 * Firestore strictly rejects `undefined` anywhere in document data at any depth.
 */
export function sanitizeForFirestore<T = any>(val: T): T {
  if (val === undefined) {
    return null as any;
  }
  if (val === null || typeof val !== 'object') {
    return val;
  }
  if (val instanceof Date) {
    return val;
  }
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as any;
  }

  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(val as Record<string, any>)) {
    if (value !== undefined) {
      result[key] = sanitizeForFirestore(value);
    }
  }
  return result as T;
}

/**
 * Save booking document directly to Firestore collection 'bookings'
 */
export const saveBookingToFirestore = async (
  record: StoredBookingRecord,
  options?: { skipEmail?: boolean }
): Promise<{ success: boolean; id: string; error?: string }> => {
  // Always update local cache for resilience
  saveBookingToLocalDb(record);

  const path = `bookings/${record.bookingCode}`;
  try {
    const rawCleanRecord: Record<string, any> = {
      bookingCode: record.bookingCode || '',
      tripDate: record.tripDate || '',
      fullName: record.fullName || '',
      whatsappNumber: record.whatsappNumber || '',
      email: record.email || '',
      packageTitle: record.packageTitle || record.packageName || 'Paket Wisata Bromo',
      paxCount: typeof record.paxCount === 'number' ? record.paxCount : (Number(record.paxCount) || 1),
      wnaCount: typeof record.wnaCount === 'number' ? record.wnaCount : (Number(record.wnaCount) || 0),
      pickupAddress: record.pickupAddress || (record.locationName ? `Lokasi: ${record.locationName}` : 'Bromo Area'),
      paymentMethod: record.paymentMethod || 'bca',
      grandTotal: typeof record.grandTotal === 'number' ? record.grandTotal : (Number(record.grandTotal) || 0),
      downPayment: typeof record.downPayment === 'number' ? record.downPayment : (Number(record.downPayment) || 0),
      status: record.status || 'WAITING_DP',
      createdAt: record.createdAt || new Date().toISOString()
    };

    if (record.specialNotes) rawCleanRecord.specialNotes = record.specialNotes;
    if (record.packageId) rawCleanRecord.packageId = record.packageId;
    if (record.tripTimeMode) rawCleanRecord.tripTimeMode = record.tripTimeMode;
    if (record.startCity) rawCleanRecord.startCity = record.startCity;
    if (record.pickupDate) rawCleanRecord.pickupDate = record.pickupDate;
    if (record.pickupTime) rawCleanRecord.pickupTime = record.pickupTime;
    if (record.sunriseDate) rawCleanRecord.sunriseDate = record.sunriseDate;
    if (record.sunriseTime) rawCleanRecord.sunriseTime = record.sunriseTime;
    if (record.pickupScheduleFull) rawCleanRecord.pickupScheduleFull = record.pickupScheduleFull;
    if (record.sunriseScheduleFull) rawCleanRecord.sunriseScheduleFull = record.sunriseScheduleFull;
    if (typeof record.includeDocumentation === 'boolean') rawCleanRecord.includeDocumentation = record.includeDocumentation;
    if (typeof record.photographerCount === 'number' && record.photographerCount >= 0) rawCleanRecord.photographerCount = record.photographerCount;
    if (typeof record.documentationPrice === 'number' && record.documentationPrice >= 0) rawCleanRecord.documentationPrice = record.documentationPrice;
    if (typeof record.includeDrone === 'boolean') rawCleanRecord.includeDrone = record.includeDrone;
    if (typeof record.droneCount === 'number' && record.droneCount >= 0) rawCleanRecord.droneCount = record.droneCount;
    if (typeof record.dronePrice === 'number' && record.dronePrice >= 0) rawCleanRecord.dronePrice = record.dronePrice;
    if (record.voucherCode) rawCleanRecord.voucherCode = String(record.voucherCode).trim().slice(0, 64);
    if (typeof record.voucherDiscount === 'number' && record.voucherDiscount > 0) {
      rawCleanRecord.voucherDiscount = record.voucherDiscount;
    }
    if (record.paymentProofName) rawCleanRecord.paymentProofName = record.paymentProofName;
    if (record.paymentProofDataUrl) rawCleanRecord.paymentProofDataUrl = record.paymentProofDataUrl;
    if (record.driveLink) rawCleanRecord.driveLink = record.driveLink;
    if (record.calendarEventId) rawCleanRecord.calendarEventId = record.calendarEventId;
    if (record.bookingType) rawCleanRecord.bookingType = record.bookingType;
    if (record.packageName) rawCleanRecord.packageName = record.packageName;
    if (typeof record.packagePrice === 'number') rawCleanRecord.packagePrice = record.packagePrice;
    if (record.locationId) rawCleanRecord.locationId = record.locationId;
    if (record.locationName) rawCleanRecord.locationName = record.locationName;
    if (record.decorationColor) rawCleanRecord.decorationColor = record.decorationColor;
    if (record.breakfastTime) rawCleanRecord.breakfastTime = record.breakfastTime;
    if (record.selectedMenuGroups) rawCleanRecord.selectedMenuGroups = record.selectedMenuGroups;
    if (record.selectedMenus) rawCleanRecord.selectedMenus = record.selectedMenus;
    if (record.selectedMenuItems) rawCleanRecord.selectedMenuItems = record.selectedMenuItems;
    if (record.includedMenus) rawCleanRecord.includedMenus = record.includedMenus;
    if (record.addons) rawCleanRecord.addons = record.addons;
    if (record.birthdayDetails) rawCleanRecord.birthdayDetails = record.birthdayDetails;
    if (typeof record.packageSubtotal === 'number') rawCleanRecord.packageSubtotal = record.packageSubtotal;
    if (typeof record.surcharge === 'number') rawCleanRecord.surcharge = record.surcharge;
    if (typeof record.locationTransportFee === 'number') rawCleanRecord.locationTransportFee = record.locationTransportFee;
    if (typeof record.addonsSubtotal === 'number') rawCleanRecord.addonsSubtotal = record.addonsSubtotal;

    // Deep sanitize to guarantee absolutely NO undefined value reaches Firestore
    const cleanRecord = sanitizeForFirestore(rawCleanRecord);

    // Guarantee immediate email notification dispatch to admin & customer unless caller triggers it directly
    if (!options?.skipEmail) {
      triggerBookingEmailNotification(cleanRecord as any).catch(err => {
        console.warn('Booking email dispatch notice:', err);
      });
    }

    const docRef = doc(db, 'bookings', record.bookingCode);
    await setDoc(docRef, cleanRecord, { merge: true });

    return { success: true, id: record.bookingCode };
  } catch (err: any) {
    console.error('Error saving booking to Firestore:', err);
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch (e) {
      // return structured response
    }
    return { success: false, id: record.bookingCode, error: err.message || 'Gagal menyimpan ke Firestore' };
  }
};

/**
 * Update booking in Firestore collection 'bookings'
 */
export const updateBookingInFirestore = async (
  bookingCode: string, 
  updates: Partial<StoredBookingRecord>
): Promise<{ success: boolean; error?: string }> => {
  const path = `bookings/${bookingCode}`;
  try {
    const docRef = doc(db, 'bookings', bookingCode);
    const cleanUpdates = sanitizeForFirestore({ ...updates });

    await updateDoc(docRef, cleanUpdates);

    // Update local cache as well
    const existing = getStoredBookingsFromDb().find(b => b.bookingCode === bookingCode);
    if (existing) {
      saveBookingToLocalDb({ ...existing, ...cleanUpdates });
    }

    return { success: true };
  } catch (err: any) {
    console.error('Error updating booking in Firestore:', err);
    try {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } catch (e) {
      // return structured response
    }
    return { success: false, error: err.message || 'Gagal memperbarui Firestore' };
  }
};

/**
 * Get booking from Firestore
 */
export const getBookingFromFirestore = async (bookingCode: string): Promise<StoredBookingRecord | null> => {
  const path = `bookings/${bookingCode}`;
  try {
    const docRef = doc(db, 'bookings', bookingCode);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as StoredBookingRecord;
    }
    return null;
  } catch (err: any) {
    console.error('Error getting booking from Firestore:', err);
    try {
      handleFirestoreError(err, OperationType.GET, path);
    } catch (e) {
      // fallback
    }
    const local = getStoredBookingsFromDb().find(b => b.bookingCode === bookingCode);
    return local || null;
  }
};

/**
 * Fetch all bookings from Firestore collection 'bookings'
 * (Restricted to authenticated Admins by Security Rules)
 */
export const getAllBookingsFromFirestore = async (): Promise<StoredBookingRecord[]> => {
  try {
    if (!auth.currentUser && typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
  } catch {
    // ignore authStateReady error
  }
  if (!isWebBookingAdminUser(auth.currentUser)) {
    return getStoredBookingsFromDb();
  }
  try {
    const colRef = collection(db, 'bookings');
    const q = query(colRef, limit(WEB_BOOKINGS_QUERY_LIMIT));
    const snapshot = await getDocs(q);
    webFirestoreQuotaExceeded = false;

    const bookings: StoredBookingRecord[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data() as StoredBookingRecord;
      if (data?.deletedByAdmin) return;
      bookings.push({
        ...data,
        bookingCode: data?.bookingCode || docSnap.id,
      });
    });

    const sorted = sortBookingsNewestFirst(bookings);

    // Always refresh local cache (including empty array when last booking is deleted)
    cacheBookingsSafely(sorted);

    return sorted;
  } catch (err: any) {
    if (isFirestoreQuotaExceededError(err)) {
      webFirestoreQuotaExceeded = true;
    }
    console.warn('Error fetching all bookings from Firestore:', err?.code || err?.message);
    return sortBookingsNewestFirst(getStoredBookingsFromDb());
  }
};

export interface DeleteWebBookingResult {
  success: boolean;
  deletedFromCloud: boolean;
  deletedCodes: string[];
  needsWebAdminAuth: boolean;
  error?: string;
}

/**
 * Permanently deletes a booking from Website Firestore `bookings` collection
 * and purges it from local browser cache so it never reappears on refresh.
 * Accepts one or more candidate bookingCode/receiptNumber strings plus an optional
 * (customerName + tripDate + grandTotal) fallback matcher for legacy records.
 */
export const deleteBookingFromFirestore = async (
  bookingCodeOrCandidates: string | string[],
  fallbackMatch?: { customerName?: string; tripDate?: string; grandTotal?: number }
): Promise<DeleteWebBookingResult> => {
  const rawList = Array.isArray(bookingCodeOrCandidates)
    ? bookingCodeOrCandidates
    : [bookingCodeOrCandidates];

  const candidateIds = Array.from(
    new Set(rawList.flatMap((c) => getCandidateBookingCodes(c)).filter(Boolean))
  );
  const targetKeys = new Set(
    rawList.map((c) => normalizeBookingSyncKey(c)).filter(Boolean)
  );

  // Immediately purge local cache
  removeBookingFromLocalDb(candidateIds.length > 0 ? candidateIds : rawList, fallbackMatch);

  try {
    if (!auth.currentUser && typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
  } catch {
    // ignore authStateReady error
  }

  if (!isWebBookingAdminUser(auth.currentUser)) {
    return {
      success: false,
      deletedFromCloud: false,
      deletedCodes: [],
      needsWebAdminAuth: true,
      error: 'Sesi Google Admin Website belum aktif untuk menghapus data dari Admin Portal.',
    };
  }

  const deletedCodes: string[] = [];
  let lastError: string | undefined;

  // Record in cloud deleted registry immediately so no other phone/browser resurrects it
  void recordCloudDeletedBookingKeys([...rawList, ...candidateIds]);

  const hardDeleteOrTombstoneDoc = async (docId: string, docCode?: string) => {
    const docRef = doc(db, 'bookings', docId);
    try {
      await deleteDoc(docRef);
      deletedCodes.push(docId);
      removeBookingFromLocalDb([docId, docCode || docId]);
      clearPendingWebDelete(docId);
      if (docCode) clearPendingWebDelete(docCode);
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.warn(`deleteBookingFromFirestore deleteDoc failed (${docId}):`, lastError);
      // Fallback: if delete rule is temporarily restricted, soft-delete in cloud so it stays gone
      try {
        await updateDoc(docRef, {
          status: 'CANCELLED',
          deletedByAdmin: true,
        });
        deletedCodes.push(docId);
        removeBookingFromLocalDb([docId, docCode || docId]);
        clearPendingWebDelete(docId);
        if (docCode) clearPendingWebDelete(docCode);
        lastError = undefined;
      } catch (updateErr: any) {
        console.warn(`deleteBookingFromFirestore fallback tombstone failed (${docId}):`, updateErr?.message);
      }
    }
  };

  // 1. Delete any directly matching document IDs
  for (const id of candidateIds) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) continue;
    try {
      const docRef = doc(db, 'bookings', id);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const snapData = snap.data() as StoredBookingRecord;
        await hardDeleteOrTombstoneDoc(id, snapData?.bookingCode);
      }
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.warn(`deleteBookingFromFirestore direct lookup notice (${id}):`, lastError);
    }
  }

  // 2. Fallback scan ONLY if direct document ID lookup found nothing (avoids burning collection reads on every delete)
  if (deletedCodes.length === 0) {
    try {
      const colRef = collection(db, 'bookings');
      const q = query(colRef, limit(WEB_BOOKINGS_QUERY_LIMIT));
      const snapshot = await getDocs(q);
      const matchName = (fallbackMatch?.customerName || '').trim().toLowerCase();
      const matchDate = (fallbackMatch?.tripDate || '').trim();
      const matchTotal =
        typeof fallbackMatch?.grandTotal === 'number' ? Math.round(fallbackMatch.grandTotal) : null;

      for (const docSnap of snapshot.docs) {
        const data = docSnap.data() as StoredBookingRecord;
        const docId = docSnap.id;
        if (deletedCodes.includes(docId)) continue;

        const docCode = String(data?.bookingCode || docId).trim();
        const docNorm = normalizeBookingSyncKey(docCode);
        const docIdNorm = normalizeBookingSyncKey(docId);

        const matchedByKey =
          (docNorm && targetKeys.has(docNorm)) || (docIdNorm && targetKeys.has(docIdNorm));

        const matchedByFallback =
          !matchedByKey &&
          deletedCodes.length === 0 &&
          Boolean(matchName) &&
          Boolean(matchDate) &&
          (data?.fullName || '').trim().toLowerCase() === matchName &&
          (data?.tripDate || '').trim() === matchDate &&
          (matchTotal === null || Math.round(Number(data?.grandTotal) || 0) === matchTotal);

        if (matchedByKey || matchedByFallback) {
          await hardDeleteOrTombstoneDoc(docId, docCode);
          if (docCode) {
            void recordCloudDeletedBookingKeys([docId, docCode]);
          }
        }
      }
    } catch (err: any) {
      if (isFirestoreQuotaExceededError(err)) {
        webFirestoreQuotaExceeded = true;
      }
      lastError = err?.message || String(err);
      console.warn('deleteBookingFromFirestore collection scan notice:', lastError);
    }
  }

  // Clear pending markers for all candidate keys once cloud check finished cleanly without auth failure
  if (!lastError) {
    for (const c of rawList) {
      clearPendingWebDelete(c);
    }
  }

  return {
    success: !lastError || deletedCodes.length > 0,
    deletedFromCloud: !lastError || deletedCodes.length > 0,
    deletedCodes,
    needsWebAdminAuth: false,
    ...(lastError && deletedCodes.length === 0 ? { error: lastError } : {}),
  };
};

/**
 * Flushes any deletions queued from Admin Kwitansi while Website Firebase Auth was not yet connected.
 */
export const flushPendingWebDeletes = async (): Promise<string[]> => {
  const pending = getPendingWebDeletes();
  if (pending.length === 0) return [];
  if (!isWebBookingAdminUser(auth.currentUser)) return [];

  const deletedAll: string[] = [];
  for (const code of pending) {
    const res = await deleteBookingFromFirestore(code);
    if (res.deletedFromCloud) {
      deletedAll.push(...res.deletedCodes);
      clearPendingWebDelete(code);
    }
  }
  return deletedAll;
};

/**
 * Listen to realtime updates of bookings collection
 * Only attaches the Firestore listener once Firebase Auth confirms the admin email
 * (prevents Missing or insufficient permissions errors when signed in on another Firebase app or via local passkey).
 */
export const listenToBookingsRealtime = (
  callback: (bookings: StoredBookingRecord[]) => void,
  errorCallback?: (error: Error) => void
): (() => void) => {
  const path = 'bookings';
  let snapshotUnsub: (() => void) | null = null;
  let cancelled = false;

  const detachSnapshot = () => {
    if (snapshotUnsub) {
      snapshotUnsub();
      snapshotUnsub = null;
    }
  };

  const authUnsub = onAuthStateChanged(auth, (user) => {
    if (cancelled) return;
    detachSnapshot();

    if (!isWebBookingAdminUser(user)) {
      return;
    }

    try {
      const colRef = collection(db, 'bookings');
      const q = query(colRef, limit(WEB_BOOKINGS_QUERY_LIMIT));

      snapshotUnsub = onSnapshot(
        q,
        (snapshot) => {
          webFirestoreQuotaExceeded = false;
          const bookings: StoredBookingRecord[] = [];
          snapshot.forEach(docSnap => {
            const data = docSnap.data() as StoredBookingRecord;
            if (data?.deletedByAdmin) return;
            bookings.push({
              ...data,
              bookingCode: data?.bookingCode || docSnap.id,
            });
          });

          const sorted = sortBookingsNewestFirst(bookings);
          // Sync to local cache safely (without heavy base64 proof blobs)
          cacheBookingsSafely(sorted);
          callback(sorted);
        },
        (error) => {
          if (error?.code === 'permission-denied') {
            console.warn('Realtime bookings listener skipped (permission-denied for current session).');
            detachSnapshot();
            return;
          }
          if (isFirestoreQuotaExceededError(error)) {
            webFirestoreQuotaExceeded = true;
            console.warn('Website Firestore daily read quota reached; falling back to local/Kwitansi sync.');
            detachSnapshot();
            if (errorCallback) {
              errorCallback(new Error('RESOURCE_EXHAUSTED: Kuota baca harian database Website sedang penuh.'));
            }
            return;
          }
          console.error('Realtime bookings listener error:', error);
          try {
            handleFirestoreError(error, OperationType.LIST, path);
          } catch (e: any) {
            if (errorCallback) errorCallback(e);
          }
        }
      );
    } catch (err: any) {
      console.error('Failed to attach realtime booking listener:', err);
      if (errorCallback) errorCallback(err);
    }
  });

  return () => {
    cancelled = true;
    detachSnapshot();
    authUnsub();
  };
};

/**
 * Syncs an issued Kwitansi (DP / CICILAN / LUNAS) back into the website Admin Dashboard
 * `bookings` collection so a created DP receipt immediately reflects as "DP Diterima" (DP_SUBMITTED)
 * and a paid receipt reflects as "Terverifikasi" (VERIFIED).
 */
export const syncKwitansiToAdminBooking = async (params: {
  receiptNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  packageTitle: string;
  packageId?: string;
  startCity?: string;
  tripDate: string;
  tripDateType?: 'sunrise' | 'panorama';
  pickupAddress: string;
  paxCount: number;
  wnaCount?: number;
  includeDocumentation?: boolean;
  photographerCount?: number;
  includeDrone?: boolean;
  droneCount?: number;
  grandTotal: number;
  paidAmount: number;
  isPaidOff: boolean;
  paymentMethod?: string;
  notes?: string;
  createdAt?: string;
  vendorFileNames?: string[];
}): Promise<{ success: boolean; bookingCode: string; status: 'DP_SUBMITTED' | 'VERIFIED' }> => {
  const rawReceipt = (params.receiptNumber || `KWT-${Date.now()}`).trim();
  const strippedCode = rawReceipt.replace(/^KWT[-_\s]*/i, '').trim() || rawReceipt;
  const bookingCode = strippedCode.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 64) || `WB-${Date.now()}`;
  const targetStatus: 'DP_SUBMITTED' | 'VERIFIED' = params.isPaidOff ? 'VERIFIED' : 'DP_SUBMITTED';

  const safeGrandTotal = Math.max(0, Math.round(Number(params.grandTotal) || 0));
  const safeDownPayment = Math.max(0, Math.round(Number(params.paidAmount) || 0));
  const safePhone = (params.customerPhone || '081222290318').trim();
  const safeEmail = (params.customerEmail || '').trim();
  const validEmail = safeEmail.length >= 5 && safeEmail.includes('@') ? safeEmail : 'wisatabromo.co@gmail.com';
  const safeName = (params.customerName || 'Pelanggan WisataBromo.co').trim().slice(0, 150);
  const safePickup = (params.pickupAddress || 'Kota Malang').trim().slice(0, 500);
  const safePkg = (params.packageTitle || 'Paket Wisata Bromo').trim().slice(0, 200);
  const safeDate = (params.tripDate || new Date().toISOString().split('T')[0]).trim().slice(0, 32);
  const safePax = Math.max(1, Math.min(100, Math.round(Number(params.paxCount) || 1)));
  const safeWna = Math.max(0, Math.min(100, Math.round(Number(params.wnaCount) || 0)));
  const safeFgCount = Math.max(0, Math.round(Number(params.photographerCount) || 0));
  const safeDroneCount = Math.max(0, Math.round(Number(params.droneCount) || 0));
  const safeIncludeDrone = Boolean(params.includeDrone || safeDroneCount > 0);
  const safeIncludeDoc = Boolean(params.includeDocumentation || safeFgCount > 0 || safeIncludeDrone);
  const safeCreatedAt =
    params.createdAt && Number.isFinite(Date.parse(params.createdAt))
      ? params.createdAt
      : new Date().toISOString();

  try {
    const docRef = doc(db, 'bookings', bookingCode);
    const snap = await getDoc(docRef);

    if (snap.exists()) {
      const existingData = snap.data() as StoredBookingRecord;
      const isWebAdmin = isWebBookingAdminUser(auth.currentUser);
      // Preserve higher VERIFIED status if already verified; otherwise reflect DP_SUBMITTED / VERIFIED
      const nextStatus: 'DP_SUBMITTED' | 'VERIFIED' =
        existingData.status === 'VERIFIED' || targetStatus === 'VERIFIED'
          ? 'VERIFIED'
          : 'DP_SUBMITTED';

      if (isWebAdmin) {
        const res = await updateBookingInFirestore(bookingCode, {
          status: nextStatus,
          grandTotal: safeGrandTotal,
          downPayment: safeDownPayment,
          ...(safeName.length >= 2 ? { fullName: safeName } : {}),
          ...(safePhone.length >= 8 ? { whatsappNumber: safePhone } : {}),
          tripDate: safeDate,
          pickupAddress: safePickup.length >= 3 ? safePickup : existingData.pickupAddress,
          paxCount: safePax,
          wnaCount: safeWna,
          includeDocumentation: safeIncludeDoc,
          ...(safeFgCount > 0 ? { photographerCount: safeFgCount } : {}),
          includeDrone: safeIncludeDrone,
          ...(safeDroneCount > 0 ? { droneCount: safeDroneCount } : {}),
          ...(params.vendorFileNames ? { vendorFileNames: params.vendorFileNames } : {}),
          syncedToKwitansi: true,
        });
        return { success: res.success, bookingCode, status: nextStatus };
      }

      // Public security rule allows transitioning WAITING_DP -> DP_SUBMITTED while keeping
      // bookingCode, grandTotal, and downPayment unchanged.
      if (existingData.status === 'WAITING_DP') {
        const res = await updateBookingInFirestore(bookingCode, {
          status: 'DP_SUBMITTED',
          paymentProofName: existingData.paymentProofName || `Kwitansi ${rawReceipt}`,
        });
        return { success: res.success, bookingCode, status: 'DP_SUBMITTED' };
      }

      // Already DP_SUBMITTED or VERIFIED in Firestore; no public write needed
      return {
        success: true,
        bookingCode,
        status: existingData.status === 'VERIFIED' ? 'VERIFIED' : 'DP_SUBMITTED',
      };
    }

    // Create rule allows WAITING_DP or DP_SUBMITTED for public/admin
    const newRecord: StoredBookingRecord = {
      bookingCode,
      tripDate: safeDate,
      tripTimeMode: params.tripDateType === 'panorama' ? 'panorama' : 'sunrise',
      startCity: params.startCity || 'malang',
      fullName: safeName.length >= 2 ? safeName : 'Customer',
      whatsappNumber: safePhone.length >= 8 ? safePhone : '081222290318',
      email: validEmail,
      packageTitle: safePkg,
      packageId: params.packageId,
      paxCount: safePax,
      wnaCount: safeWna,
      includeDocumentation: safeIncludeDoc,
      ...(safeFgCount > 0 ? { photographerCount: safeFgCount } : {}),
      includeDrone: safeIncludeDrone,
      ...(safeDroneCount > 0 ? { droneCount: safeDroneCount } : {}),
      pickupAddress: safePickup.length >= 3 ? safePickup : 'Kota Malang',
      paymentMethod: params.paymentMethod || 'bca',
      paymentProofName: `Kwitansi ${rawReceipt}`,
      grandTotal: safeGrandTotal,
      downPayment: safeDownPayment,
      specialNotes: (params.notes || '').slice(0, 500),
      createdAt: safeCreatedAt,
      status: 'DP_SUBMITTED',
      syncedToKwitansi: true,
      ...(params.vendorFileNames ? { vendorFileNames: params.vendorFileNames } : {}),
    };
    const saveRes = await saveBookingToFirestore(newRecord, { skipEmail: true });
    if (saveRes.success && targetStatus === 'VERIFIED' && isWebBookingAdminUser(auth.currentUser)) {
      await updateBookingInFirestore(bookingCode, { status: 'VERIFIED' });
    }
    return {
      success: saveRes.success,
      bookingCode,
      status: targetStatus,
    };
  } catch (err) {
    console.warn('syncKwitansiToAdminBooking notice:', err);
    return { success: false, bookingCode, status: targetStatus };
  }
};


