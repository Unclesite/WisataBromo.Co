import React, { useState, useEffect, useMemo } from 'react';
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
  RefreshCw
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
    await logoutAdmin();
    onLogout();
  };

  const navItems = [
    {
      id: 'dashboard' as AdminTab,
      label: 'Dashboard',
      icon: LayoutDashboard,
      badge: null
    },
    {
      id: 'bookings' as AdminTab,
      label: 'Booking',
      icon: CalendarCheck,
      badge: bookings.filter(b => b.status === 'DP_SUBMITTED').length || null
    },
    {
      id: 'email' as AdminTab,
      label: 'Email',
      icon: Mail,
      badge: null
    },
    {
      id: 'content' as AdminTab,
      label: 'Konten Website',
      icon: FileEdit,
      badge: null
    },
    {
      id: 'settings' as AdminTab,
      label: 'Pengaturan',
      icon: Settings,
      badge: null
    }
  ];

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

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          aria-label={isMobileMenuOpen ? 'Tutup menu admin' : 'Buka menu admin'}
          className="h-10 w-10 inline-flex items-center justify-center text-white/90 hover:text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl focus:outline-none cursor-pointer shrink-0 transition"
        >
          {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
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
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl font-semibold text-xs transition cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30'
                      : 'text-blue-100/75 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-blue-300/70'}`} />
                    <span>{item.label}</span>
                  </div>

                  {item.badge !== null && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-amber-950">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sidebar Bottom: Admin Profile & Actions */}
        <div className="p-4 border-t border-white/10 bg-black/15 space-y-3">
          {/* User profile card */}
          <div className="flex items-center gap-3 p-2 bg-white/5 rounded-xl border border-white/5">
            <div className="w-8 h-8 rounded-full bg-blue-500 text-white flex items-center justify-center font-bold text-xs shrink-0">
              {admin.displayName ? admin.displayName.charAt(0).toUpperCase() : 'A'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-white truncate">
                {admin.displayName || 'Administrator'}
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
                    Sesi Cloud Booking &amp; Sinkronisasi Kwitansi Belum Aktif (Mode Sandi Master Lokal)
                  </div>
                  <p className="text-xs text-amber-900/90 leading-relaxed">
                    Login dengan Sandi Master hanya membuka tampilan lokal sehingga daftar reservasi cloud terlihat kosong (0 ditemukan) dan tidak tersinkronisasi dengan Kwitansi. Klik tombol di bawah untuk menghubungkan akun Google Admin (<span className="font-mono font-semibold">wisatabromo.co@gmail.com</span>).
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
                    <a
                      href={WEB_FIREBASE_AUTH_SETTINGS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-950 text-xs font-semibold transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka Authorized Domains Firebase</span>
                    </a>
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
                      Menampilkan <strong>{bookings.length}</strong> data reservasi tersinkron dari Pembukuan/Admin Kwitansi agar operasional tetap berjalan. Database Website akan normal kembali secara otomatis saat kuota harian Firebase direset.
                    </span>
                  ) : (
                    <span>
                      Database Website mencapai batas kuota baca gratis harian Firebase. Jika ingin melihat data dari Pembukuan/Kwitansi sekarang, buka tab <strong>Admin Kwitansi</strong> dan pastikan login Google Admin aktif agar data cadangan otomatis tampil di sini.
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <AdminDashboardTab
              bookings={bookings}
              onSelectBooking={handleSelectBookingFromDashboard}
              onNavigateToBookings={() => setActiveTab('bookings')}
            />
          )}

          {activeTab === 'bookings' && (
            <AdminBookingsTab
              bookings={bookings}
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

          {activeTab === 'email' && <AdminEmailTab />}

          {activeTab === 'content' && <AdminContentTab adminEmail={admin.email || 'wisatabromo.co@gmail.com'} />}

          {activeTab === 'settings' && <AdminSettingsTab />}
        </div>
      </main>
    </div>
  );
};
