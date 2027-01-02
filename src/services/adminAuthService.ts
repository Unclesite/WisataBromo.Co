import { 
  signInWithPopup, 
  signInWithCredential,
  GoogleAuthProvider, 
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut, 
  onAuthStateChanged,
  browserPopupRedirectResolver,
  User 
} from 'firebase/auth';
import { auth, db, isWebBookingAdminUser } from './firestoreBookingService';
import {
  billAuth,
  bridgeBillFirebaseAuthWithGoogleToken,
  isAuthorizedBillAdmin,
} from './billFirebase';
import { doc, getDoc } from 'firebase/firestore';
import { AdminUser } from '../types/admin';

// The primary authorized admin email
export const PRIMARY_ADMIN_EMAIL = 'wisatabromo.co@gmail.com';
export const ADMIN_PORTAL_ACCOUNT = 'wisatabromo.co';
export const WEB_FIREBASE_AUTH_SETTINGS_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0855003686/authentication/settings';
export const WEB_FIREBASE_PROVIDERS_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0855003686/authentication/providers';
const WEB_GOOGLE_OAUTH_CLIENT_ID =
  '576694647352-qv8b4eo4gsg23s1o5shrbss774pn776t.apps.googleusercontent.com';

const FALLBACK_ADMIN_PORTAL_SALT = 'wb_adm_v1:';
const FALLBACK_ADMIN_PORTAL_SHA256_HEX =
  '286a944d24a545902cac68cd48204ce3216c1aaf2b6e59fc92c1d8d4f72f90b4';
const LOCAL_STORAGE_ADMIN_KEY = 'wisatabromo_admin_session';

const isAuthorizedAdminLoginIdentifier = (emailOrAccount: string | null | undefined): boolean => {
  const clean = String(emailOrAccount || '').toLowerCase().trim();
  return clean === PRIMARY_ADMIN_EMAIL.toLowerCase() || clean === ADMIN_PORTAL_ACCOUNT.toLowerCase();
};

async function sha256HexClient(input: string): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Web Crypto unavailable
  }
  return null;
}

export const getStoredAdminSession = (): AdminUser | null => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_ADMIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && isAuthorizedAdminLoginIdentifier(parsed.email)) {
      return parsed;
    }
  } catch {}
  return null;
};

export const setStoredAdminSession = (user: AdminUser) => {
  try {
    localStorage.setItem(LOCAL_STORAGE_ADMIN_KEY, JSON.stringify(user));
  } catch {}
};

export const clearStoredAdminSession = () => {
  try {
    localStorage.removeItem(LOCAL_STORAGE_ADMIN_KEY);
  } catch {}
};

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

let gsiLoaderPromise: Promise<boolean> | null = null;

const ensureGoogleIdentityScriptLoaded = (): Promise<boolean> => {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as any).google?.accounts?.oauth2) return Promise.resolve(true);
  if (gsiLoaderPromise) return gsiLoaderPromise;

  gsiLoaderPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      const checkTimer = window.setInterval(() => {
        if ((window as any).google?.accounts?.oauth2) {
          window.clearInterval(checkTimer);
          resolve(true);
        }
      }, 100);
      window.setTimeout(() => {
        window.clearInterval(checkTimer);
        resolve(Boolean((window as any).google?.accounts?.oauth2));
      }, 4000);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean((window as any).google?.accounts?.oauth2));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gsiLoaderPromise;
};

/**
 * Checks whether a given email or UID has admin privileges
 */
export const checkIsAdmin = async (user: User | null): Promise<boolean> => {
  if (!user || !user.email) return false;

  const emailClean = user.email.toLowerCase().trim();

  // Primary administrator match
  if (emailClean === PRIMARY_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }

  // Fallback to Firestore `/admins/{uid}` document check
  try {
    const adminDocRef = doc(db, 'admins', user.uid);
    const snap = await getDoc(adminDocRef);
    if (snap.exists() && snap.data()?.active === true) {
      return true;
    }
  } catch (err) {
    console.warn('Error checking admin document in Firestore:', err);
  }

  return false;
};

/**
 * Format Firebase User into AdminUser structure
 */
export const formatAdminUser = (user: User): AdminUser => {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName || user.email?.split('@')[0] || 'Admin',
    photoURL: user.photoURL,
    role: user.email?.toLowerCase().trim() === PRIMARY_ADMIN_EMAIL.toLowerCase() ? 'super_admin' : 'admin',
    lastLogin: new Date().toISOString()
  };
};

/**
 * Authenticate the Website Bookings Firebase Auth (`gen-lang-client-0855003686`)
 * directly via a Google OAuth2 access token using `signInWithCredential`.
 * Because this uses the Firebase REST IDP endpoint directly, it bypasses
 * `auth/unauthorized-domain` on custom production domains like wisatabromo.co.
 */
export const bridgeWebFirebaseAuthWithGoogleToken = async (
  accessToken: string | null | undefined
): Promise<boolean> => {
  if (isWebBookingAdminUser(auth.currentUser)) {
    return true;
  }
  const cleanToken = (accessToken || '').trim();
  if (!cleanToken) return false;

  try {
    const credential = GoogleAuthProvider.credential(null, cleanToken);
    const fbResult = await signInWithCredential(auth, credential);
    const isAdmin = await checkIsAdmin(fbResult.user);
    if (!isAdmin) {
      await signOut(auth);
      return false;
    }
    const adminUser = formatAdminUser(fbResult.user);
    setStoredAdminSession(adminUser);
    return true;
  } catch (err) {
    console.warn('bridgeWebFirebaseAuthWithGoogleToken notice:', err);
    return false;
  }
};

/**
 * Best-effort silent Firebase Email/Password sign-in on the Website Bookings project
 * when an admin authenticates using Email & Password.
 */
export const trySilentWebAuthWithPassword = async (
  email: string,
  pass: string
): Promise<boolean> => {
  if (isWebBookingAdminUser(auth.currentUser)) return true;
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanPass = (pass || '').trim();
  if (!cleanEmail || !cleanPass) return false;

  try {
    const res = await signInWithEmailAndPassword(auth, cleanEmail, cleanPass);
    if (await checkIsAdmin(res.user)) {
      setStoredAdminSession(formatAdminUser(res.user));
      return true;
    }
    await signOut(auth);
    return false;
  } catch {
    return false;
  }
};

export interface AdminLoginResult {
  success: boolean;
  user?: AdminUser;
  error?: string;
  needsAuthorizedDomain?: boolean;
  firebaseAuthConnected?: boolean;
}

/**
 * Log in using Google Sign-In Popup with resilient cross-project + GIS token bridging
 */
export const loginAdminWithGoogle = async (): Promise<AdminLoginResult> => {
  // 1. Try Website Firebase Popup Auth directly
  try {
    const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    const user = result.user;

    const isAdmin = await checkIsAdmin(user);
    if (!isAdmin) {
      await signOut(auth);
      clearStoredAdminSession();
      return {
        success: false,
        error: 'Akses ditolak. Akun ini tidak memiliki hak akses administrator.'
      };
    }

    const adminUser = formatAdminUser(user);
    setStoredAdminSession(adminUser);

    // Best-effort bridge to Kwitansi/Pembukuan Firebase Auth so 2-way sync is active immediately
    const accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    if (accessToken) {
      void bridgeBillFirebaseAuthWithGoogleToken(accessToken);
    }

    // Sync session with backend
    try {
      await fetch('/api/auth/verify-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email, user: adminUser })
      });
    } catch {}

    return { success: true, user: adminUser, firebaseAuthConnected: true };
  } catch (error: any) {
    console.warn('Firebase Popup Sign-in notice:', error?.code, error?.message);

    // If user explicitly closed the popup, do not spam a second popup
    if (error?.code === 'auth/popup-closed-by-user') {
      return {
        success: false,
        error: 'Jendela pop-up login Google tertutup sebelum selesai.'
      };
    }

    // 2. Fallback A: Cross-project Google popup via Pembukuan Firebase (`analog-mason-183d0`)
    // then bridge the Google OAuth access_token into Website Firebase Auth via `signInWithCredential`.
    // This completely bypasses `auth/unauthorized-domain` on wisatabromo.co!
    if (error?.code === 'auth/unauthorized-domain' || error?.code === 'auth/operation-not-supported-in-this-environment') {
      try {
        const bridgeProvider = new GoogleAuthProvider();
        bridgeProvider.setCustomParameters({
          prompt: 'select_account'
        });
        const billResult = await signInWithPopup(billAuth, bridgeProvider, browserPopupRedirectResolver);
        if (!isAuthorizedBillAdmin(billResult.user)) {
          await signOut(billAuth);
          return {
            success: false,
            error: 'Akses ditolak. Akun ini tidak memiliki hak akses administrator.'
          };
        }

        const oauthAccessToken = GoogleAuthProvider.credentialFromResult(billResult)?.accessToken;
        const bridged = await bridgeWebFirebaseAuthWithGoogleToken(oauthAccessToken);
        if (bridged && auth.currentUser) {
          const adminUser = formatAdminUser(auth.currentUser);
          setStoredAdminSession(adminUser);
          return { success: true, user: adminUser, firebaseAuthConnected: true };
        }
      } catch (bridgeErr: any) {
        console.warn('Cross-project Google Auth bridge notice:', bridgeErr?.code, bridgeErr?.message);
        if (bridgeErr?.code === 'auth/popup-closed-by-user') {
          return {
            success: false,
            error: 'Jendela pop-up login Google tertutup sebelum selesai.'
          };
        }
      }
    }

    // 3. Fallback B: Google Identity Services (GIS) Token Client + `signInWithCredential`
    const gsiReady = await ensureGoogleIdentityScriptLoaded();
    if (gsiReady && typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
      try {
        const gisResult = await new Promise<AdminLoginResult>((resolve) => {
          const client = (window as any).google.accounts.oauth2.initTokenClient({
            client_id: WEB_GOOGLE_OAUTH_CLIENT_ID,
            scope: 'email profile openid',
            callback: async (tokenResponse: any) => {
              if (tokenResponse?.access_token) {
                try {
                  const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                    headers: { Authorization: `Bearer ${tokenResponse.access_token}` }
                  });
                  const userInfo = await userInfoRes.json();
                  if (userInfo?.email?.toLowerCase().trim() === PRIMARY_ADMIN_EMAIL.toLowerCase()) {
                    const bridgedWeb = await bridgeWebFirebaseAuthWithGoogleToken(tokenResponse.access_token);
                    void bridgeBillFirebaseAuthWithGoogleToken(tokenResponse.access_token);

                    const adminUser: AdminUser =
                      bridgedWeb && auth.currentUser
                        ? formatAdminUser(auth.currentUser)
                        : {
                            uid: 'gis_admin_' + (userInfo.sub || 'wisatabromo'),
                            email: PRIMARY_ADMIN_EMAIL,
                            displayName: userInfo.name || 'Super Administrator (Google)',
                            photoURL: userInfo.picture || null,
                            role: 'super_admin',
                            lastLogin: new Date().toISOString()
                          };
                    setStoredAdminSession(adminUser);
                    resolve({
                      success: true,
                      user: adminUser,
                      firebaseAuthConnected: bridgedWeb
                    });
                    return;
                  } else {
                    resolve({
                      success: false,
                      error: 'Akses ditolak. Akun Google yang dipilih tidak memiliki hak akses administrator.'
                    });
                    return;
                  }
                } catch (e: any) {
                  resolve({ success: false, error: 'Gagal mengambil profil akun Google: ' + e.message });
                  return;
                }
              }
              resolve({ success: false, error: 'Otorisasi Google dibatalkan.' });
            },
            error_callback: () => {
              resolve({ success: false, error: 'Popup Google Identity tidak dapat dibuka pada domain ini.' });
            }
          });
          client.requestAccessToken();
        });

        if (gisResult.success) {
          return gisResult;
        }
      } catch (gisErr) {
        console.warn('GIS Token client fallback error:', gisErr);
      }
    }

    // 4. Informative error message with direct Firebase Authorized Domains instructions
    const currentHost =
      typeof window !== 'undefined' && window.location.hostname
        ? window.location.hostname
        : 'wisatabromo.co';
    let msg = 'Gagal login via Google.';
    let needsAuthorizedDomain = false;

    if (error?.code === 'auth/unauthorized-domain') {
      needsAuthorizedDomain = true;
      msg = `Domain ${currentHost} belum ditambahkan ke Firebase Authorized Domains (project gen-lang-client-0855003686). Tambahkan ${currentHost} di Firebase Console agar data 116+ booking & sinkronisasi Kwitansi aktif penuh.`;
    } else if (error?.code === 'auth/popup-blocked') {
      msg = 'Pop-up login Google diblokir browser HP. Silakan izinkan pop-up atau gunakan Kata Sandi Master.';
    }

    return {
      success: false,
      error: msg,
      needsAuthorizedDomain
    };
  }
};

/**
 * Log in using Email and Password (for credential login)
 * Attempts real Firebase Auth first so Firestore Realtime & Kwitansi sync stay active,
 * then falls back to Master Passkey offline mode if Email/Password auth is not enabled yet.
 */
export const loginAdminWithEmail = async (
  email: string, 
  pass: string
): Promise<AdminLoginResult> => {
  const cleanEmail = email.trim().toLowerCase();
  const cleanPass = pass.trim();

  if (!cleanEmail || !cleanPass) {
    return {
      success: false,
      error: 'Masukkan email dan kata sandi terlebih dahulu.'
    };
  }

  // 1. If a full email address is entered, attempt real Firebase Email/Password authentication first
  if (cleanEmail.includes('@')) {
    try {
      const result = await signInWithEmailAndPassword(auth, cleanEmail, cleanPass);
      const user = result.user;

      const isAdmin = await checkIsAdmin(user);
      if (!isAdmin) {
        await signOut(auth);
        clearStoredAdminSession();
        return {
          success: false,
          error: `Akses ditolak. Akun ${cleanEmail} bukan administrator resmi.`
        };
      }

      const adminUser = formatAdminUser(user);
      setStoredAdminSession(adminUser);
      return { success: true, user: adminUser, firebaseAuthConnected: true };
    } catch {
      // Proceed to backend /api/auth/admin-login verification
    }
  }

  // 2. Primary verification via server-side POST /api/auth/admin-login (rate-limited, scrypt)
  let shouldUseStaticFallback = false;
  try {
    const res = await fetch('/api/auth/admin-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password: cleanPass })
    });

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.toLowerCase().includes('application/json');

    if (isJson) {
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data?.user) {
        setStoredAdminSession(data.user);
        return {
          success: true,
          user: data.user,
          firebaseAuthConnected: isWebBookingAdminUser(auth.currentUser)
        };
      }

      // Explicit server rejection (wrong credentials / rate limit) -> trust server
      if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 429) {
        return {
          success: false,
          error: data?.error || 'Email atau kata sandi tidak valid.'
        };
      }
    }

    if (res.status === 404 || res.status === 405 || res.status >= 500 || !isJson) {
      shouldUseStaticFallback = true;
    }
  } catch {
    shouldUseStaticFallback = true;
  }

  // 3. Static-host resilient fallback (ONLY when backend API is unavailable — never bypasses 401/429)
  if (shouldUseStaticFallback && isAuthorizedAdminLoginIdentifier(cleanEmail)) {
    const computed = await sha256HexClient(`${FALLBACK_ADMIN_PORTAL_SALT}${cleanPass}`);
    if (computed && computed === FALLBACK_ADMIN_PORTAL_SHA256_HEX) {
      const adminUser: AdminUser = {
        uid: 'admin_portal_wisatabromo',
        email: cleanEmail === ADMIN_PORTAL_ACCOUNT ? ADMIN_PORTAL_ACCOUNT : PRIMARY_ADMIN_EMAIL,
        displayName: 'Admin WisataBromo.co',
        photoURL: null,
        role: 'admin',
        lastLogin: new Date().toISOString()
      };
      setStoredAdminSession(adminUser);
      return {
        success: true,
        user: adminUser,
        firebaseAuthConnected: isWebBookingAdminUser(auth.currentUser)
      };
    }
  }

  return {
    success: false,
    error: 'Email atau kata sandi tidak valid.'
  };
};

/**
 * Send password reset email
 */
export const requestPasswordReset = async (email: string): Promise<{ success: boolean; message: string }> => {
  try {
    const targetEmail = (email || '').trim();
    if (!targetEmail) {
      return {
        success: false,
        message: 'Masukkan email terlebih dahulu untuk mengirim link reset kata sandi.'
      };
    }
    await sendPasswordResetEmail(auth, targetEmail);
    return {
      success: true,
      message: `Link reset kata sandi telah dikirim ke ${targetEmail}. Silakan periksa inbox atau spam email Anda.`
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Gagal mengirim email reset kata sandi.'
    };
  }
};

/**
 * Sign out current admin user
 */
export const logoutAdmin = async (): Promise<void> => {
  clearStoredAdminSession();
  try {
    await signOut(auth);
  } catch (err) {
    console.error('Error logging out admin:', err);
  }
};

/**
 * Listen to admin authentication state changes
 */
export const onAdminAuthStateChanged = (
  callback: (user: AdminUser | null, isAdmin: boolean) => void
): (() => void) => {
  // Check stored active session first
  const stored = getStoredAdminSession();
  if (stored) {
    callback(stored, true);
  }

  return onAuthStateChanged(auth, async (firebaseUser) => {
    if (!firebaseUser) {
      const activeStored = getStoredAdminSession();
      if (activeStored) {
        callback(activeStored, true);
      } else {
        callback(null, false);
      }
      return;
    }

    const isAdmin = await checkIsAdmin(firebaseUser);
    if (!isAdmin) {
      clearStoredAdminSession();
      callback(null, false);
    } else {
      const adminUser = formatAdminUser(firebaseUser);
      setStoredAdminSession(adminUser);
      callback(adminUser, true);
    }
  });
};
