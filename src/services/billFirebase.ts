import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  Auth,
  EmailAuthProvider,
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  initializeAuth,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, initializeFirestore, Firestore } from 'firebase/firestore';

export const BILL_FIREBASE_APP_NAME = 'wisatabromo-bill-sync';
export const BILL_ADMIN_EMAIL = 'wisatabromo.co@gmail.com';
export const FIREBASE_PROVIDERS_CONSOLE_URL =
  'https://console.firebase.google.com/project/analog-mason-183d0/authentication/providers';

export const billFirebaseConfig = {
  projectId: 'analog-mason-183d0',
  appId: '1:153738678522:web:322b4d448bd843c79e3943',
  apiKey: 'AIzaSyAexTlNNsAuRPVAOvS6jhNiZ3FxpE2FdX4',
  authDomain: 'analog-mason-183d0.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-c87ebd7a-ad6d-4fc8-9c37-bcece92a9925',
  storageBucket: 'analog-mason-183d0.firebasestorage.app',
  messagingSenderId: '153738678522',
} as const;

function getOrCreateBillApp(): FirebaseApp {
  const existing = getApps().find((a) => a.name === BILL_FIREBASE_APP_NAME);
  if (existing) return existing;
  return initializeApp(billFirebaseConfig, BILL_FIREBASE_APP_NAME);
}

export const billApp: FirebaseApp = getOrCreateBillApp();

function getOrCreateBillAuth(app: FirebaseApp): Auth {
  try {
    return initializeAuth(app, {
      persistence: browserLocalPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    // Already initialized on this named app instance
    return getAuth(app);
  }
}

export const billAuth: Auth = getOrCreateBillAuth(billApp);

// CRITICAL: Explicitly point Firestore to the shared database ID and force long-polling
// so proxied/iframe/mobile environments never hang for 10s on persistent WebChannel streams.
function getOrCreateBillDb(app: FirebaseApp): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      billFirebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Already initialized on this named app instance
    return getFirestore(app, billFirebaseConfig.firestoreDatabaseId);
  }
}

export const billDb: Firestore = getOrCreateBillDb(billApp);

export enum BillOperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface BillFirestoreErrorInfo {
  error: string;
  operationType: BillOperationType;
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

export function buildBillFirestoreErrorInfo(
  error: unknown,
  operationType: BillOperationType,
  path: string | null
): BillFirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: billAuth.currentUser?.uid ?? null,
      email: billAuth.currentUser?.email ?? null,
      emailVerified: billAuth.currentUser?.emailVerified ?? null,
      isAnonymous: billAuth.currentUser?.isAnonymous ?? null,
      tenantId: billAuth.currentUser?.tenantId ?? null,
      providerInfo:
        billAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function handleBillFirestoreError(
  error: unknown,
  operationType: BillOperationType,
  path: string | null
): never {
  const errInfo = buildBillFirestoreErrorInfo(error, operationType, path);
  console.error('Bill Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

// Strictly in-memory OAuth access token cache (never stored in localStorage / sessionStorage)
let googleWorkspaceAccessToken: string | null = null;
const workspaceTokenListeners = new Set<(token: string | null) => void>();

function notifyWorkspaceTokenListeners(token: string | null) {
  workspaceTokenListeners.forEach((listener) => {
    try {
      listener(token);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function getGoogleWorkspaceAccessToken(): string | null {
  return googleWorkspaceAccessToken;
}

export function setGoogleWorkspaceAccessToken(token: string | null): void {
  googleWorkspaceAccessToken = token && token.trim() ? token.trim() : null;
  notifyWorkspaceTokenListeners(googleWorkspaceAccessToken);
}

export function clearGoogleWorkspaceAccessToken(): void {
  if (googleWorkspaceAccessToken !== null) {
    googleWorkspaceAccessToken = null;
    notifyWorkspaceTokenListeners(null);
  }
}

export function subscribeGoogleWorkspaceAccessToken(
  listener: (token: string | null) => void
): () => void {
  workspaceTokenListeners.add(listener);
  listener(googleWorkspaceAccessToken);
  return () => {
    workspaceTokenListeners.delete(listener);
  };
}

export function isAuthorizedBillAdmin(user: User | null): boolean {
  if (!user || !user.email) return false;
  return user.email.toLowerCase() === BILL_ADMIN_EMAIL.toLowerCase();
}

export function hasBillPasswordProvider(user: User | null): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export function formatBillAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Login Email/Password belum diaktifkan di Firebase Console (project analog-mason-183d0 → Authentication → Sign-in method → Email/Password → Enable).';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return `Password salah atau belum diatur untuk ${BILL_ADMIN_EMAIL}. Login Google sekali lalu klik "Atur Password HP" untuk mengaktifkan login tanpa popup.`;
    case 'auth/user-not-found':
      return `Akun ${BILL_ADMIN_EMAIL} belum memiliki password login. Login Google sekali lalu atur password di tombol "Atur Password HP".`;
    case 'auth/popup-closed-by-user':
      return 'Popup login Google ditutup sebelum selesai (sering terjadi di browser HP). Silakan gunakan login Email & Password di bawah agar bisa masuk tanpa popup.';
    case 'auth/popup-blocked':
      return 'Popup login Google diblokir oleh browser. Izinkan popup atau gunakan login Email & Password di bawah.';
    case 'auth/cancelled-popup-request':
      return 'Permintaan popup Google dibatalkan. Silakan coba lagi atau gunakan login Email & Password di bawah.';
    case 'auth/unauthorized-domain':
      return 'Domain ini belum masuk daftar Authorized Domains di Firebase Console (project analog-mason-183d0 → Authentication → Settings → Authorized domains).';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login. Tunggu beberapa menit lalu coba lagi.';
    case 'auth/weak-password':
      return 'Password minimal 6 karakter.';
    case 'auth/requires-recent-login':
      return 'Demi keamanan, silakan login ulang dengan Google terlebih dahulu sebelum menyimpan/mengubah password.';
    case 'auth/provider-already-linked':
      return 'Password sudah terhubung ke akun ini.';
    case 'auth/network-request-failed':
      return 'Koneksi internet bermasalah. Periksa jaringan lalu coba lagi.';
    default:
      return error instanceof Error ? error.message : 'Gagal masuk ke pembukuan Firebase.';
  }
}

export async function signInBillAdminWithGoogle(options?: {
  forceConsent?: boolean;
}): Promise<{ user: User; accessToken: string | null }> {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: options?.forceConsent ? 'consent' : 'select_account',
  });
  try {
    const result = await signInWithPopup(billAuth, provider, browserPopupRedirectResolver);
    const user = result.user;
    if (!isAuthorizedBillAdmin(user)) {
      clearGoogleWorkspaceAccessToken();
      await signOut(billAuth);
      throw new Error('Akses ditolak. Akun Google ini tidak memiliki hak akses admin.');
    }
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken ?? null;
    if (accessToken) {
      setGoogleWorkspaceAccessToken(accessToken);
    }
    return { user, accessToken };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code) {
      throw new Error(formatBillAuthError(err));
    }
    throw err;
  }
}

export async function bridgeBillFirebaseAuthWithGoogleToken(
  accessToken: string | null | undefined
): Promise<boolean> {
  if (isAuthorizedBillAdmin(billAuth.currentUser)) {
    return true;
  }
  const token = (accessToken || '').trim();
  if (!token) return false;
  try {
    const cred = GoogleAuthProvider.credential(null, token);
    const result = await signInWithCredential(billAuth, cred);
    if (!isAuthorizedBillAdmin(result.user)) {
      await signOut(billAuth);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('bridgeBillFirebaseAuthWithGoogleToken notice:', err);
    return false;
  }
}

export async function signInBillAdminWithPassword(
  password: string,
  email?: string
): Promise<{ user: User }> {
  const cleanEmail = (email ?? BILL_ADMIN_EMAIL).trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Masukkan email admin pembukuan terlebih dahulu.');
  }
  if (cleanEmail !== BILL_ADMIN_EMAIL.toLowerCase()) {
    throw new Error(`Akses ditolak. Gunakan email admin resmi ${BILL_ADMIN_EMAIL}.`);
  }
  const cleanPassword = (password || '').trim();
  if (!cleanPassword) {
    throw new Error('Masukkan password admin pembukuan terlebih dahulu.');
  }
  try {
    const result = await signInWithEmailAndPassword(billAuth, cleanEmail, cleanPassword);
    if (!isAuthorizedBillAdmin(result.user)) {
      await signOut(billAuth);
      throw new Error(`Akses ditolak. Gunakan akun ${BILL_ADMIN_EMAIL}.`);
    }
    return { user: result.user };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code) {
      throw new Error(formatBillAuthError(err));
    }
    throw err;
  }
}

export async function setOrLinkBillAdminPassword(newPassword: string): Promise<void> {
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) {
    throw new Error(`Login sebagai ${BILL_ADMIN_EMAIL} terlebih dahulu untuk mengatur password HP.`);
  }
  const cleanPassword = (newPassword || '').trim();
  if (cleanPassword.length < 6) {
    throw new Error('Password minimal 6 karakter.');
  }

  try {
    if (hasBillPasswordProvider(user)) {
      await updatePassword(user, cleanPassword);
    } else {
      const cred = EmailAuthProvider.credential(BILL_ADMIN_EMAIL, cleanPassword);
      await linkWithCredential(user, cred);
    }
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/provider-already-linked') {
      try {
        await updatePassword(user, cleanPassword);
        return;
      } catch (updateErr) {
        throw new Error(formatBillAuthError(updateErr));
      }
    }
    if (code) {
      throw new Error(formatBillAuthError(err));
    }
    throw err;
  }
}

export async function sendBillAdminPasswordResetEmail(email?: string): Promise<void> {
  const cleanEmail = (email ?? BILL_ADMIN_EMAIL).trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Masukkan email admin terlebih dahulu.');
  }
  if (cleanEmail !== BILL_ADMIN_EMAIL.toLowerCase()) {
    throw new Error(`Reset password hanya tersedia untuk akun admin resmi ${BILL_ADMIN_EMAIL}.`);
  }
  try {
    await sendPasswordResetEmail(billAuth, cleanEmail);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code) {
      throw new Error(formatBillAuthError(err));
    }
    throw err;
  }
}

export async function sendBillAdminVerificationEmail(): Promise<void> {
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) {
    throw new Error(`Login sebagai ${BILL_ADMIN_EMAIL} terlebih dahulu.`);
  }
  try {
    await sendEmailVerification(user);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code) {
      throw new Error(formatBillAuthError(err));
    }
    throw err;
  }
}

export async function ensureFreshBillAdminToken(): Promise<{
  user: User;
  emailVerified: boolean;
}> {
  const user = billAuth.currentUser;
  if (!user || !isAuthorizedBillAdmin(user)) {
    throw new Error(
      `Silakan login Google Admin (${BILL_ADMIN_EMAIL}) terlebih dahulu untuk sinkronisasi ke pembukuan.`
    );
  }
  await user.getIdToken(true);
  await user.reload().catch(() => {
    // ignore reload error and keep token check result
  });
  const current = billAuth.currentUser || user;
  return { user: current, emailVerified: Boolean(current.emailVerified) };
}

export async function connectGoogleWorkspaceWithConsent(): Promise<{
  user: User;
  accessToken: string;
}> {
  const res = await signInBillAdminWithGoogle({ forceConsent: true });
  if (!res.accessToken) {
    throw new Error(
      'Izin Google Sheets & Calendar tidak diterima dari popup Google. Silakan coba lagi dan centang izin aksesnya.'
    );
  }
  return { user: res.user, accessToken: res.accessToken };
}

export async function signOutBillAdmin(): Promise<void> {
  clearGoogleWorkspaceAccessToken();
  await signOut(billAuth);
}

let connectionCheckStarted = false;

export async function testBillFirestoreConnection(): Promise<void> {
  if (connectionCheckStarted) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  connectionCheckStarted = true;
  try {
    await getDocFromServer(doc(billDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Bill Firestore (analog-mason-183d0) currently unreachable; operating in offline/cached mode.');
    }
  }
}
