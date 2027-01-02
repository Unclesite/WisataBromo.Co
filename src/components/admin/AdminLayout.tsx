import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  LayoutDashboard, 
  CalendarCheck, 
  Mail, 
  FileEdit, 
  Settings, 
  LogOut, 
  ArrowLeft, 
  Menu, 
  X, 
  ExternalLink,
  AlertTriangle,
  RefreshCw,
  Lock,
  Unlock,
  KeyRound,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  ShieldCheck
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { AdminUser } from '../../types/admin';
import {
  logoutAdmin,
  loginAdminWithGoogle,
  WEB_FIREBASE_AUTH_SETTINGS_URL,
} from '../../services/adminAuthService';
import {
  auth,
  deleteBookingFromFirestore,
  flushPendingWebDeletes,
  getStoredBookingsFromDb,
  isFirestoreQuotaExceededError,
  isWebBookingAdminUser,
  isWebFirestoreQuotaExceeded,
  listenToBookingsRealtime,
  loadCloudDeletedBookingKeys,
  sortBookingsNewestFirst,
  StoredBookingRecord,
  getAllBookingsFromFirestore,
} from '../../services/firestoreBookingService';
import { billAuth, isAuthorizedBillAdmin } from '../../services/billFirebase';
import {
  flushPendingBillDeletes,
  mapBillReconciliationToStoredBooking,
  subscribeBillReconciliations,
  type BillReconciliationRecord,
} from '../../services/billSyncService';
import {
  isBookingDeletedTombstone,
  normalizeBookingSyncKey,
  verifyOwnerSensitivePassword,
} from '../../services/deletePasswordService';
import { AdminDashboardTab } from './AdminDashboardTab';
import { AdminBookingsTab } from './AdminBookingsTab';
import { AdminEmailTab } from './AdminEmailTab';
import { AdminContentTab } from './AdminContentTab';
import { AdminSettingsTab } from './AdminSettingsTab';

interface AdminLayoutProps {
  admin: AdminUser;
  onLogout: () => void;
  onBackToWebsite: () => void;
}

export type AdminTab = 'dashboard' | 'bookings' | 'email' | 'content' | 'settings';

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  admin,
  onLogout,
  onBackToWebsite
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [webBookings, setWebBookings] = useState<StoredBookingRecord[]>(() =>
    sortBookingsNewestFirst(
      getStoredBookingsFromDb().filter(
        (b) =>
          !b.deletedByAdmin &&
          (!b.bookingCode || !isBookingDeletedTombstone(b.bookingCode))
      )
    )
  );
  const [billReconciliations, setBillReconciliations] = useState<BillReconciliationRecord[]>([]);
  const [isWebQuotaLimited, setIsWebQuotaLimited] = useState<boolean>(() =>
    isWebFirestoreQuotaExceeded()
  );
  const [selectedBookingForDetail, setSelectedBookingForDetail] = useState<StoredBookingRecord | null>(null);
  const [isFirebaseAuthReady, setIsFirebaseAuthReady] = useState(false);
  const [isFirebaseAuthConnected, setIsFirebaseAuthConnected] = useState<boolean>(() =>
    isWebBookingAdminUser(auth.currentUser)
  );
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  // Two-tier RBAC: Admin Portal defaults to locked Admin Staf mode (bookings only).
  // Sensitive data (Omset, Laba Bersih, Email, CMS Harga/Rekening, Pengaturan) requires Owner password in memory only.
  const [isOwnerUnlocked, setIsOwnerUnlocked] = useState(false);
  const [showOwnerUnlockModal, setShowOwnerUnlockModal] = useState(false);
  const [ownerUnlockReason, setOwnerUnlockReason] = useState<string | null>(null);
  const [ownerPasswordInput, setOwnerPasswordInput] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [ownerAuthError, setOwnerAuthError] = useState<string | null>(null);
  const [isVerifyingOwner, setIsVerifyingOwner] = useState(false);
  const pendingOwnerActionRef = useRef<(() => void) | null>(null);

  const handleRequestOwnerUnlock = (reason?: string, onUnlocked?: () => void) => {
    setOwnerUnlockReason(
      reason ||
        'Masukkan sandi Owner untuk membuka Omset, Laba Bersih, Email, Konten Website & Pengaturan Sistem.'
    );
    setOwnerPasswordInput('');
    setShowOwnerPassword(false);
    setOwnerAuthError(null);
    pendingOwnerActionRef.current = onUnlocked || null;
    setShowOwnerUnlockModal(true);
  };

  const handleCloseOwnerUnlockModal = () => {
    if (isVerifyingOwner) return;
    setShowOwnerUnlockModal(false);
    setOwnerPasswordInput('');
    setOwnerAuthError(null);
    setOwnerUnlockReason(null);
    pendingOwnerActionRef.current = null;
  };

  const handleSubmitOwnerUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = ownerPasswordInput.trim();
    if (!trimmed) {
      setOwnerAuthError('Masukkan sandi Owner terlebih dahulu.');
      return;
    }

    setIsVerifyingOwner(true);
    setOwnerAuthError(null);
    try {
      const result = await verifyOwnerSensitivePassword(trimmed);
      if (!result.verified) {
        setOwnerAuthError(result.message || 'Sandi Owner salah. Data sensitif tetap terkunci.');
        return;
      }

      setIsOwnerUnlocked(true);
      setOwnerPasswordInput('');
      setOwnerAuthError(null);
      setShowOwnerUnlockModal(false);
      setOwnerUnlockReason(null);
      const pendingAction = pendingOwnerActionRef.current;
      pendingOwnerActionRef.current = null;
      if (pendingAction) {
        pendingAction();
      }
    } catch {
      setOwnerAuthError('Gagal memverifikasi sandi Owner. Coba lagi.');
    } finally {
      setIsVerifyingOwner(false);
    }
  };

  const handleLockOwnerMode = () => {
    setIsOwnerUnlocked(false);
    setOwnerPasswordInput('');
    setOwnerAuthError(null);
    setOwnerUnlockReason(null);
    pendingOwnerActionRef.current = null;
    if (activeTab === 'email' || activeTab === 'content' || activeTab === 'settings') {
      setActiveTab('dashboard');
    }
  };

  // Merge Website Firestore bookings with live Kwitansi/Pembukuan Cloud records so Admin Portal
  // & Admin Kwitansi stay 100% synced and Admin Portal never drops to 0 if Website DB hits daily quota.
  const bookings = useMemo(() => {
    const byKey = new Map<string, StoredBookingRecord>();

    for (const item of webBookings) {
      if (!item || item.deletedByAdmin) continue;
      if (item.bookingCode && isBookingDeletedTombstone(item.bookingCode)) continue;
      const key = normalizeBookingSyncKey(item.bookingCode) || item.bookingCode;
      if (!key) continue;
      byKey.set(key, item);
    }

    for (const rec of billReconciliations) {
      if (!rec) continue;
      if (
        isBookingDeletedTombstone(rec.receiptNumber) ||
        isBookingDeletedTombstone(rec.publicInvoiceCode)
      ) {
        continue;
      }
      const mapped = mapBillReconciliationToStoredBooking(rec);
      const key = normalizeBookingSyncKey(mapped.bookingCode) || mapped.bookingCode;
      if (!key || isBookingDeletedTombstone(mapped.bookingCode)) continue;

      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, mapped);
      } else {
        // Keep full Website booking details while adopting verified/cancelled status & vendorFileNames from Kwitansi
        const mergedStatus: StoredBookingRecord['status'] =
          mapped.status === 'CANCELLED'
            ? 'CANCELLED'
            : existing.status === 'VERIFIED' || mapped.status === 'VERIFIED'
            ? 'VERIFIED'
            : existing.status === 'DP_SUBMITTED' || mapped.status === 'DP_SUBMITTED'
            ? 'DP_SUBMITTED'
            : existing.status;

        byKey.set(key, {
          ...existing,
          status: mergedStatus,
          downPayment: Math.max(Number(existing.downPayment) || 0, Number(mapped.downPayment) || 0),
          vendorFileNames: existing.vendorFileNames || mapped.vendorFileNames,
        });
      }
    }

    return sortBookingsNewestFirst(Array.from(byKey.values()));
  }, [webBookings, billReconciliations]);

  // Track real Firebase Auth session (needed for Firestore list rules & 2-way Kwitansi sync)
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      const connected = isWebBookingAdminUser(firebaseUser);
      setIsFirebaseAuthConnected(connected);
      setIsFirebaseAuthReady(true);
      if (connected) {
        setConnectError(null);
        void loadCloudDeletedBookingKeys()
          .catch(() => [])
          .then(() => flushPendingWebDeletes());
      }
    });
    return () => unsubAuth();
  }, []);

  // Track Pembukuan/Kwitansi Firebase Auth session to flush queued 2-way deletes AND provide resilient live mirror
  useEffect(() => {
    let unsubRecs: (() => void) | null = null;
    const unsubBillAuth = onAuthStateChanged(billAuth, (billUser) => {
      if (unsubRecs) {
        unsubRecs();
        unsubRecs = null;
      }
      if (isAuthorizedBillAdmin(billUser) && billUser) {
        void flushPendingBillDeletes();
        unsubRecs = subscribeBillReconciliations(
          billUser.uid,
          (records) => {
            setBillReconciliations(records);
          },
          () => {
            // Non-fatal fallback notice
          }
        );
      } else {
        setBillReconciliations([]);
      }
    });
    return () => {
      if (unsubRecs) unsubRecs();
      unsubBillAuth();
    };
  }, []);

  // Attach a SINGLE realtime listener for Website bookings (avoids 3x redundant collection reads on mount)
  useEffect(() => {
    void loadCloudDeletedBookingKeys().catch(() => []);

    const unsubscribe = listenToBookingsRealtime(
      (updatedList) => {
        setIsWebQuotaLimited(false);
        const deadOnes = updatedList.filter(
          (b) => !b.deletedByAdmin && b.bookingCode && isBookingDeletedTombstone(b.bookingCode)
        );
        if (deadOnes.length > 0) {
          for (const dead of deadOnes) {
            void deleteBookingFromFirestore(dead.bookingCode, {
              customerName: dead.fullName,
              tripDate: dead.tripDate,
              grandTotal: dead.grandTotal,
            });
          }
        }
        setWebBookings(
          sortBookingsNewestFirst(
            updatedList.filter(
              (b) =>
                !b.deletedByAdmin &&
                (!b.bookingCode || !isBookingDeletedTombstone(b.bookingCode))
            )
          )
        );
      },
      (err) => {
        if (isFirestoreQuotaExceededError(err) || isWebFirestoreQuotaExceeded()) {
          setIsWebQuotaLimited(true);
        }
      }
    );

    return () => {
      unsubscribe();
    };
  }, []);

  const handleConnectGoogleCloudSync = async () => {
    setIsConnectingGoogle(true);
    setConnectError(null);
    try {
      const res = await loginAdminWithGoogle();
      if (!res.success) {
        setConnectError(res.error || 'Gagal menghubungkan akun Google Admin.');
      } else {
        await flushPendingWebDeletes().catch(() => {});
        const refreshed = await getAllBookingsFromFirestore();
        setIsWebQuotaLimited(isWebFirestoreQuotaExceeded());
        setWebBookings(
          sortBookingsNewestFirst(
            (Array.isArray(refreshed) ? refreshed : []).filter(
              (b) => !b.bookingCode || !isBookingDeletedTombstone(b.bookingCode)
            )
          )
        );
      }
    } catch (err: any) {
      setConnectError(err?.message || 'Gagal menghubungkan akun Google Admin.');
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleSelectBookingFromDashboard = (booking: StoredBookingRecord) => {
    setSelectedBookingForDetail(booking);
    setActiveTab('bookings');
  };

  const handleLogout = async () => {
    setIsOwnerUnlocked(false);
    await logoutAdmin();
    onLogout();
  };

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge: number | null;
    ownerOnly?: boolean;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      badge: null
    },
    {
      id: 'bookings',
      label: 'Booking',
      icon: CalendarCheck,
      badge: bookings.filter(b => b.status === 'DP_SUBMITTED').length || null
    },
    {
      id: 'email',
      label: 'Email',
      icon: Mail,
      badge: null,
      ownerOnly: true
    },
    {
      id: 'content',
      label: 'Konten Website',
      icon: FileEdit,
      badge: null,
      ownerOnly: true
    },
    {
      id: 'settings',
      label: 'Pengaturan',
      icon: Settings,
      badge: null,
      ownerOnly: true
    }
  ];

  const handleSelectNavTab = (item: (typeof navItems)[number]) => {
    if (item.ownerOnly && !isOwnerUnlocked) {
      setIsMobileMenuOpen(false);
      handleRequestOwnerUnlock(
        `Menu "${item.label}" berisi data sensitif khusus Owner. Masukkan sandi Owner untuk membuka.`,
        () => setActiveTab(item.id)
      );
      return;
    }
    setActiveTab(item.id);
    setIsMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-slate-50 flex flex-col md:flex-row font-sans text-slate-800">
      {/* Mobile Top Header */}
      <div className="md:hidden bg-[#102a56] text-white px-3.5 py-3 flex items-center justify-between border-b border-white/10 shadow-sm sticky top-0 z-40">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center font-black text-xs text-blue-200 shrink-0">
            WB
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm leading-tight truncate">WisataBromo.co</div>
            <div className="text-[11px] text-blue-200/80 truncate">Admin Management</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isOwnerUnlocked ? (
            <button
              type="button"
              onClick={handleLockOwnerMode}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[11px] font-bold cursor-pointer"
              title="Kunci kembali Mode Owner"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Kunci Owner</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleRequestOwnerUnlock()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/20 text-blue-100 text-[11px] font-semibold cursor-pointer"
              title="Buka data sensitif khusus Owner"
            >
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              <span>Owner</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label={isMobileMenuOpen ? 'Tutup menu admin' : 'Buka menu admin'}
            className="h-10 w-10 inline-flex items-center justify-center text-white/90 hover:text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl focus:outline-none cursor-pointer shrink-0 transition"
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Backdrop */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px] md:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed md:sticky top-0 left-0 h-screen w-68 max-w-[82vw] bg-[#102a56] text-white flex flex-col justify-between z-50 transition-transform duration-200 md:translate-x-0 border-r border-white/10 ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } shadow-2xl md:shadow-none shrink-0`}
      >
        <div>
          {/* Brand Logo & Header */}
          <div className="p-6 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 p-1.5 flex items-center justify-center border border-white/20 shadow-inner">
                <img
                  src="/wisatabromo-mountain.svg"
                  alt="WisataBromo"
                  className="w-full h-full object-contain brightness-0 invert"
                />
              </div>
              <div>
                <div className="font-extrabold text-base tracking-tight leading-none text-white">
                  WISATABROMO<span className="text-[#60a5fa]">.CO</span>
                </div>
                <div className="text-[10px] text-blue-200/80 font-medium tracking-wide mt-1">
                  ADMINISTRATOR PANEL
                </div>
              </div>
            </div>

            {/* Mobile close */}
            <button
              onClick={() => setIsMobileMenuOpen(false)}
              className="md:hidden text-white/70 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Links */}
          <div className="px-3 py-6 space-y-1">
            <div className="px-3 pb-2 text-[10px] font-bold text-blue-300/60 uppercase tracking-widest">
              Menu Utama
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const isLockedItem = Boolean(item.ownerOnly && !isOwnerUnlocked);
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectNavTab(item)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl font-semibold text-xs transition cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30'
                      : isLockedItem
                      ? 'text-blue-200/55 hover:bg-white/5 hover:text-amber-200'
                      : 'text-blue-100/75 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 ${
                        isActive
                          ? 'text-white'
                          : isLockedItem
                          ? 'text-amber-300/60'
                          : 'text-blue-300/70'
                      }`}
                    />
                    <span>{item.label}</span>
                  </div>

                  {isLockedItem ? (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/10 text-[10px] font-bold text-amber-300"
                      title="Khusus Owner"
                    >
                      <Lock className="w-2.5 h-2.5" />
                      <span>Owner</span>
                    </span>
                  ) : item.badge !== null ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-amber-950">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sidebar Bottom: Admin Profile & Actions */}
        <div className="p-4 border-t border-white/10 bg-black/15 space-y-3">
          {/* Owner Mode Switcher */}
          {isOwnerUnlocked ? (
            <button
              type="button"
              onClick={handleLockOwnerMode}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/35 text-amber-200 text-xs font-bold transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-300" />
                <span>Mode Owner Aktif</span>
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-100">
                Kunci
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleRequestOwnerUnlock()}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-blue-100 text-xs font-semibold transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-300" />
                <span>Buka Mode Owner</span>
              </span>
              <span className="text-[10px] text-blue-200/80">Sandi</span>
            </button>
          )}

          {/* User profile card */}
          <div className="flex items-center gap-3 p-2 bg-white/5 rounded-xl border border-white/5">
            <div className="w-8 h-8 rounded-full bg-blue-500 text-white flex items-center justify-center font-bold text-xs shrink-0">
              {admin.displayName ? admin.displayName.charAt(0).toUpperCase() : 'A'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-white truncate">
                {isOwnerUnlocked ? 'Owner WisataBromo.co' : admin.displayName || 'Admin Operasional'}
              </div>
              <div className="text-[10px] text-blue-200/70 truncate" title={admin.email || ''}>
                {admin.email}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={onBackToWebsite}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 bg-white/10 hover:bg-white/15 text-white text-xs font-semibold rounded-lg transition cursor-pointer"
              title="Buka Website Customer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Website</span>
            </button>

            <button
              onClick={handleLogout}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-semibold rounded-lg transition cursor-pointer"
              title="Keluar dari Admin"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Top Navbar */}
        <header className="hidden md:flex items-center justify-between px-8 py-4 bg-white border-b border-slate-200/80 sticky top-0 z-30 shadow-2xs">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-medium">Panel Admin</span>
            <span className="text-slate-300">/</span>
            <span className="text-xs font-bold text-slate-800 capitalize">{activeTab}</span>
          </div>

          <div className="flex items-center gap-3">
            {isOwnerUnlocked ? (
              <button
                type="button"
                onClick={handleLockOwnerMode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 transition cursor-pointer"
                title="Kunci kembali data sensitif Owner"
              >
                <Unlock className="w-3.5 h-3.5 text-amber-600" />
                <span>Mode Owner Aktif (Kunci)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleRequestOwnerUnlock()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-900 border border-slate-200 hover:border-amber-300 transition cursor-pointer"
                title="Masukkan sandi Owner untuk membuka data omset, laba bersih, & pengaturan sensitif"
              >
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>Mode Admin · Buka Owner</span>
              </button>
            )}

            <button
              onClick={onBackToWebsite}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 hover:bg-slate-50 rounded-lg transition cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Lihat Website</span>
            </button>

            <div className="h-4 w-px bg-slate-200" />

            <div className="flex items-center gap-2 pl-1">
              {isFirebaseAuthConnected ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Live Mode
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectGoogleCloudSync}
                  disabled={isConnectingGoogle}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 cursor-pointer transition"
                >
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  {isConnectingGoogle ? 'Menghubungkan...' : 'Hubungkan Cloud Sync'}
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Tab Content */}
        <div className="p-4 sm:p-8 flex-1">
          {isFirebaseAuthReady && !isFirebaseAuthConnected && (
            <div className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="text-sm font-bold text-amber-950">
                    Sinkronisasi Cloud Booking Realtime Belum Terhubung
                  </div>
                  <p className="text-xs text-amber-900/90 leading-relaxed">
                    Hubungkan sesi Google Admin agar daftar booking masuk dari database cloud selalu tampil penuh dan tersinkron langsung dengan Admin Kwitansi.
                  </p>
                  {connectError && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800 font-medium leading-snug">
                      {connectError}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleConnectGoogleCloudSync}
                      disabled={isConnectingGoogle}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#102a56] hover:bg-[#163873] disabled:opacity-60 text-white text-xs font-bold shadow-xs cursor-pointer transition"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isConnectingGoogle ? 'animate-spin' : ''}`} />
                      <span>{isConnectingGoogle ? 'Menghubungkan Google...' : 'Hubungkan Google Admin Sekarang'}</span>
                    </button>
                    {isOwnerUnlocked && (
                      <a
                        href={WEB_FIREBASE_AUTH_SETTINGS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-950 text-xs font-semibold transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Authorized Domains Firebase</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {isWebQuotaLimited && (
            <div className="mb-6 rounded-2xl border border-sky-300 bg-sky-50 p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-sky-700 shrink-0 mt-0.5" />
                <div className="text-xs text-sky-900 leading-relaxed">
                  <div className="font-bold text-sm text-sky-950 mb-0.5">
                    Kuota Baca Harian Database Website Sedang Penuh (Mode Cadangan Aktif)
                  </div>
                  {billReconciliations.length > 0 ? (
                    <span>
                      Menampilkan <strong>{bookings.length}</strong> data reservasi tersinkron dari Admin Kwitansi agar operasional tetap berjalan. Database Website akan normal kembali secara otomatis saat kuota harian Firebase direset.
                    </span>
                  ) : (
                    <span>
                      Database Website mencapai batas kuota baca gratis harian Firebase. Jika ingin melihat data cadangan sekarang, buka halaman <strong>Admin Kwitansi</strong> dan pastikan login Google Admin aktif.
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <AdminDashboardTab
              bookings={bookings}
              billReconciliations={isOwnerUnlocked ? billReconciliations : []}
              isOwnerUnlocked={isOwnerUnlocked}
              onRequestOwnerUnlock={handleRequestOwnerUnlock}
              onSelectBooking={handleSelectBookingFromDashboard}
              onNavigateToBookings={() => setActiveTab('bookings')}
            />
          )}

          {activeTab === 'bookings' && (
            <AdminBookingsTab
              bookings={bookings}
              isOwnerUnlocked={isOwnerUnlocked}
              onRefresh={() => {
                void loadCloudDeletedBookingKeys(true)
                  .catch(() => [])
                  .then(() => flushPendingWebDeletes())
                  .finally(() => {
                    getAllBookingsFromFirestore().then((data) => {
                      setIsWebQuotaLimited(isWebFirestoreQuotaExceeded());
                      setWebBookings(
                        sortBookingsNewestFirst(
                          (Array.isArray(data) ? data : []).filter(
                            (b) =>
                              !b.deletedByAdmin &&
                              (!b.bookingCode || !isBookingDeletedTombstone(b.bookingCode))
                          )
                        )
                      );
                    });
                  });
              }}
              onBookingDeleted={(deletedCode) => {
                const norm = normalizeBookingSyncKey(deletedCode);
                setWebBookings((prev) =>
                  prev.filter(
                    (b) => !norm || normalizeBookingSyncKey(b.bookingCode) !== norm
                  )
                );
                setBillReconciliations((prev) =>
                  prev.filter(
                    (r) =>
                      !norm ||
                      (normalizeBookingSyncKey(r.receiptNumber) !== norm &&
                        normalizeBookingSyncKey(r.publicInvoiceCode) !== norm)
                  )
                );
              }}
              selectedBookingProp={selectedBookingForDetail}
              onClearSelectedProp={() => setSelectedBookingForDetail(null)}
            />
          )}

          {(activeTab === 'email' || activeTab === 'content' || activeTab === 'settings') &&
            !isOwnerUnlocked && (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-10 text-center max-w-lg mx-auto my-8 space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                  <Lock className="w-7 h-7" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Area Khusus Owner</h2>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Halaman ini berisi data bisnis sensitif dan pengaturan sistem yang dikunci pada Mode Admin. Masukkan sandi Owner untuk membukanya.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRequestOwnerUnlock()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#102a56] hover:bg-[#163873] text-white text-xs font-bold shadow-xs cursor-pointer transition"
                >
                  <KeyRound className="w-4 h-4 text-amber-300" />
                  <span>Masukkan Sandi Owner</span>
                </button>
              </div>
            )}

          {activeTab === 'email' && isOwnerUnlocked && <AdminEmailTab />}

          {activeTab === 'content' && isOwnerUnlocked && (
            <AdminContentTab adminEmail={admin.email || 'wisatabromo.co@gmail.com'} />
          )}

          {activeTab === 'settings' && isOwnerUnlocked && <AdminSettingsTab />}
        </div>
      </main>

      {/* Owner Sensitive Data Unlock Modal */}
      {showOwnerUnlockModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitOwnerUnlock(e)}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-amber-100 bg-amber-50/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#102a56] text-amber-300 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Buka Mode Owner</h3>
                  <p className="text-[11px] text-slate-600">Verifikasi sandi khusus Owner</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseOwnerUnlockModal}
                disabled={isVerifyingOwner}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              {ownerUnlockReason && (
                <p className="leading-relaxed text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  {ownerUnlockReason}
                </p>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Sandi Owner
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showOwnerPassword ? 'text' : 'password'}
                    value={ownerPasswordInput}
                    onChange={(e) => {
                      setOwnerPasswordInput(e.target.value);
                      if (ownerAuthError) setOwnerAuthError(null);
                    }}
                    placeholder="Masukkan sandi Owner..."
                    autoFocus
                    disabled={isVerifyingOwner}
                    className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-9 py-2.5 text-xs text-slate-900 focus:border-[#102a56] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerPassword((v) => !v)}
                    className="p-1 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label={showOwnerPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                  >
                    {showOwnerPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {ownerAuthError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{ownerAuthError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCloseOwnerUnlockModal}
                disabled={isVerifyingOwner}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isVerifyingOwner || !ownerPasswordInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#102a56] hover:bg-[#163873] disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {isVerifyingOwner ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Unlock className="w-3.5 h-3.5 text-amber-300" />
                )}
                <span>{isVerifyingOwner ? 'Memverifikasi...' : 'Buka Mode Owner'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
