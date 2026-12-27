import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, type User } from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  getDocFromServer,
  collection,
  query,
  getDocs,
  where,
  orderBy,
  limit,
  onSnapshot
} from 'firebase/firestore';
import firebaseConfig from './firebaseConfig';
import { triggerBookingEmailNotification } from './emailNotificationService';

export const ADMIN_TARGET_EMAIL = 'wisatabromo.co@gmail.com';

// Initialize Firebase App safely (singleton)
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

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
  selectedMenuGroups?: Record<string, string>;
  selectedMenus?: Record<string, any>;
  selectedMenuItems?: string[];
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
}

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
    const raw = localStorage.getItem('wisatabromo_bookings_db');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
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
export const saveBookingToFirestore = async (record: StoredBookingRecord): Promise<{ success: boolean; id: string; error?: string }> => {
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
    if (record.selectedMenuGroups) rawCleanRecord.selectedMenuGroups = record.selectedMenuGroups;
    if (record.selectedMenus) rawCleanRecord.selectedMenus = record.selectedMenus;
    if (record.selectedMenuItems) rawCleanRecord.selectedMenuItems = record.selectedMenuItems;
    if (record.addons) rawCleanRecord.addons = record.addons;
    if (record.birthdayDetails) rawCleanRecord.birthdayDetails = record.birthdayDetails;
    if (typeof record.packageSubtotal === 'number') rawCleanRecord.packageSubtotal = record.packageSubtotal;
    if (typeof record.surcharge === 'number') rawCleanRecord.surcharge = record.surcharge;
    if (typeof record.locationTransportFee === 'number') rawCleanRecord.locationTransportFee = record.locationTransportFee;
    if (typeof record.addonsSubtotal === 'number') rawCleanRecord.addonsSubtotal = record.addonsSubtotal;

    // Deep sanitize to guarantee absolutely NO undefined value reaches Firestore
    const cleanRecord = sanitizeForFirestore(rawCleanRecord);

    // Guarantee immediate email notification dispatch to admin & customer
    triggerBookingEmailNotification(cleanRecord as any).catch(err => {
      console.warn('Booking email dispatch notice:', err);
    });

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
    const q = query(colRef, orderBy('createdAt', 'desc'), limit(250));
    const snapshot = await getDocs(q);

    const bookings: StoredBookingRecord[] = [];
    snapshot.forEach(docSnap => {
      bookings.push(docSnap.data() as StoredBookingRecord);
    });

    // Update local cache safely (without heavy base64 proof blobs)
    if (bookings.length > 0) {
      cacheBookingsSafely(bookings);
    }

    return bookings;
  } catch (err: any) {
    console.warn('Error fetching all bookings from Firestore:', err?.code || err?.message);
    return getStoredBookingsFromDb();
  }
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
      const q = query(colRef, orderBy('createdAt', 'desc'), limit(250));

      snapshotUnsub = onSnapshot(
        q,
        (snapshot) => {
          const bookings: StoredBookingRecord[] = [];
          snapshot.forEach(docSnap => {
            bookings.push(docSnap.data() as StoredBookingRecord);
          });

          // Sync to local cache safely (without heavy base64 proof blobs)
          cacheBookingsSafely(bookings);
          callback(bookings);
        },
        (error) => {
          if (error?.code === 'permission-denied') {
            console.warn('Realtime bookings listener skipped (permission-denied for current session).');
            detachSnapshot();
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
  grandTotal: number;
  paidAmount: number;
  isPaidOff: boolean;
  paymentMethod?: string;
  notes?: string;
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
      wnaCount: 0,
      pickupAddress: safePickup.length >= 3 ? safePickup : 'Kota Malang',
      paymentMethod: params.paymentMethod || 'bca',
      paymentProofName: `Kwitansi ${rawReceipt}`,
      grandTotal: safeGrandTotal,
      downPayment: safeDownPayment,
      specialNotes: (params.notes || '').slice(0, 500),
      createdAt: new Date().toISOString(),
      status: 'DP_SUBMITTED',
    };
    const saveRes = await saveBookingToFirestore(newRecord);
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


