import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  initializeAuth,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, Firestore } from 'firebase/firestore';

export const BILL_FIREBASE_APP_NAME = 'wisatabromo-bill-sync';
export const BILL_ADMIN_EMAIL = 'wisatabromo.co@gmail.com';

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

// CRITICAL: Explicitly point Firestore to the shared database ID
export const billDb: Firestore = getFirestore(billApp, billFirebaseConfig.firestoreDatabaseId);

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

export async function signInBillAdminWithGoogle(options?: {
  forceConsent?: boolean;
}): Promise<{ user: User; accessToken: string | null }> {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    login_hint: BILL_ADMIN_EMAIL,
    prompt: options?.forceConsent ? 'consent' : 'select_account',
  });
  const result = await signInWithPopup(billAuth, provider, browserPopupRedirectResolver);
  const user = result.user;
  if (!isAuthorizedBillAdmin(user)) {
    clearGoogleWorkspaceAccessToken();
    await signOut(billAuth);
    throw new Error(
      `Akun ${user.email || '(tidak diketahui)'} bukan admin resmi. Gunakan akun Google ${BILL_ADMIN_EMAIL}.`
    );
  }
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken ?? null;
  if (accessToken) {
    setGoogleWorkspaceAccessToken(accessToken);
  }
  return { user, accessToken };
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
  connectionCheckStarted = true;
  try {
    await getDocFromServer(doc(billDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration for analog-mason-183d0.');
    }
  }
}

// Run startup connectivity probe in browser contexts
if (typeof window !== 'undefined') {
  void testBillFirestoreConnection();
}
