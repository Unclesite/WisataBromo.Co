import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { TourPackage, StartCity, TripCategory } from './types';
import { TOUR_PACKAGES } from './data/packagesData';
import { Navbar } from './components/Navbar';
import { LiveTnbtsWeatherBar } from './components/LiveTnbtsWeatherBar';
import { HeroSection } from './components/HeroSection';
import { PackageExplorer } from './components/PackageExplorer';
import { FlightRouteMapSection } from './components/FlightRouteMapSection';
import { StartCityGuideSection } from './components/StartCityGuideSection';
import { ElevationSpotGuide } from './components/ElevationSpotGuide';
import { VipTestimonialVideoSection } from './components/VipTestimonialVideoSection';
import { PeakSeasonBannerSection } from './components/PeakSeasonBannerSection';
import { TipsAndPreparationSection } from './components/TipsAndPreparationSection';
import { TestimonialsAndFaqSection } from './components/TestimonialsAndFaqSection';
import { Footer } from './components/Footer';
import { PicnicHomeTeaser } from './components/picnic/PicnicHomeTeaser';
import { PicnicPackage } from './types/picnic';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { FloatingWhatsApp } from './components/FloatingWhatsApp';
import { LanguageGateway } from './components/LanguageGateway';
import { fetchLiveBromoWeather, WeatherData } from './services/weatherService';
import { getOfficialTnbtsStatus, TnbtsStatusData } from './services/tnbtsStatusService';
import { getStoredAdminSession, clearStoredAdminSession } from './services/adminAuthService';
import { AdminUser } from './types/admin';
import { JournalHomeSection } from './components/JournalHomeSection';

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  retries = 2
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  });
}

const BookingCalculatorModal = lazyWithRetry(() =>
  import('./components/BookingCalculatorModal').then((m) => ({ default: m.BookingCalculatorModal }))
);
const PackageDetailPage = lazyWithRetry(() =>
  import('./components/PackageDetailPage').then((m) => ({ default: m.PackageDetailPage }))
);
const PackageDetailModal = lazyWithRetry(() =>
  import('./components/PackageDetailModal').then((m) => ({ default: m.PackageDetailModal }))
);
const LiveStatusModal = lazyWithRetry(() =>
  import('./components/LiveStatusModal').then((m) => ({ default: m.LiveStatusModal }))
);
const TentangKamiPage = lazyWithRetry(() =>
  import('./components/TentangKamiPage').then((m) => ({ default: m.TentangKamiPage }))
);
const BlogDirectoryPage = lazyWithRetry(() =>
  import('./components/BlogDirectoryPage').then((m) => ({ default: m.BlogDirectoryPage }))
);
const PicnicDedicatedPage = lazyWithRetry(() =>
  import('./components/picnic/PicnicDedicatedPage').then((m) => ({ default: m.PicnicDedicatedPage }))
);
const PicnicBookingModal = lazyWithRetry(() =>
  import('./components/picnic/PicnicBookingModal').then((m) => ({ default: m.PicnicBookingModal }))
);
const AdminLoginModal = lazyWithRetry(() =>
  import('./components/admin/AdminLoginModal').then((m) => ({ default: m.AdminLoginModal }))
);
const AdminLayout = lazyWithRetry(() =>
  import('./components/admin/AdminLayout').then((m) => ({ default: m.AdminLayout }))
);
const KwitansiPage = lazyWithRetry(() =>
  import('./components/KwitansiPage').then((m) => ({ default: m.KwitansiPage }))
);
const PublicInvoicePage = lazyWithRetry(() =>
  import('./components/PublicInvoicePage').then((m) => ({ default: m.PublicInvoicePage }))
);

type AppView = 'home' | 'package-detail' | 'about' | 'blogs' | 'picnic' | 'admin' | 'kwitansi' | 'public-invoice';

const parseInitialRoute = (): {
  view: AppView;
  pkg: TourPackage | null;
  adminLogin: boolean;
  articleId?: string;
  invoiceCode?: string;
} => {
  if (typeof window === 'undefined') return { view: 'home', pkg: null, adminLogin: false };
  const params = new URLSearchParams(window.location.search);
  const invoiceParam = params.get('invoice')?.trim();
  if (invoiceParam) {
    return { view: 'public-invoice', pkg: null, adminLogin: false, invoiceCode: invoiceParam };
  }
  const pathname = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  const hash = window.location.hash.toLowerCase();

  if (pathname === '/kwitansi' || pathname === '/receipt' || hash === '#kwitansi' || hash === '#receipt') {
    return { view: 'kwitansi', pkg: null, adminLogin: false };
  }
  if (pathname === '/admin' || hash === '#admin') {
    const storedAdmin = getStoredAdminSession();
    return storedAdmin ? { view: 'admin', pkg: null, adminLogin: false } : { view: 'home', pkg: null, adminLogin: true };
  }
  if (pathname === '/tentang-kami' || pathname === '/about' || hash === '#tentang-kami' || hash === '#about') {
    return { view: 'about', pkg: null, adminLogin: false };
  }
  if (
    pathname === '/artikel' || 
    pathname === '/blog' || 
    pathname === '/panduan' || 
    pathname === '/journal' ||
    pathname.startsWith('/artikel/') ||
    pathname.startsWith('/blog/') ||
    pathname.startsWith('/journal/') ||
    hash === '#artikel' || 
    hash === '#blog' || 
    hash === '#panduan' ||
    hash === '#journal'
  ) {
    let artId: string | undefined = undefined;
    if (
      pathname.includes('balita-difabel-lansia') ||
      pathname.includes('aman-ke-bromo') ||
      pathname.includes('aman-nggak-ke-bromo') ||
      hash.includes('balita-difabel-lansia') ||
      hash.includes('aman-ke-bromo')
    ) {
      artId = 'aman-ke-bromo-balita-difabel-lansia';
    } else if (
      pathname.includes('toilet-di-bromo') ||
      pathname.includes('toilet') ||
      hash.includes('toilet-di-bromo') ||
      hash.includes('toilet')
    ) {
      artId = 'toilet-di-bromo';
    } else if (
      pathname.includes('open-trip-bromo-start-kota-batu') ||
      pathname.includes('open-trip-bromo-start-batu') ||
      pathname.includes('open-trip-start-kota-batu') ||
      hash.includes('open-trip-bromo-start-kota-batu') ||
      hash.includes('open-trip-bromo-start-batu') ||
      hash.includes('open-trip-start-kota-batu')
    ) {
      artId = 'open-trip-bromo-start-kota-batu';
    } else if (
      pathname.includes('open-trip-bromo-start-kota-malang') ||
      pathname.includes('open-trip-start-kota-malang') ||
      hash.includes('open-trip-bromo-start-kota-malang') ||
      hash.includes('open-trip-start-kota-malang')
    ) {
      artId = 'open-trip-bromo-start-kota-malang';
    } else if (
      pathname.includes('open-trip-bromo-start-surabaya') ||
      pathname.includes('open-trip-bromo-start-kota-surabaya') ||
      pathname.includes('open-trip-start-kota-surabaya') ||
      hash.includes('open-trip-bromo-start-surabaya') ||
      hash.includes('open-trip-bromo-start-kota-surabaya') ||
      hash.includes('open-trip-start-kota-surabaya')
    ) {
      artId = 'open-trip-bromo-start-surabaya';
    } else if (
      pathname.includes('start-gubugklakah') ||
      pathname.includes('gubugklakah-kab-malang') ||
      hash.includes('start-gubugklakah') ||
      hash.includes('gubugklakah-kab-malang')
    ) {
      artId = 'private-trip-bromo-start-gubugklakah';
    } else if (
      pathname.includes('start-tosari') ||
      pathname.includes('tosari-pasuruan') ||
      hash.includes('start-tosari') ||
      hash.includes('tosari-pasuruan')
    ) {
      artId = 'private-trip-bromo-start-tosari';
    } else if (
      pathname.includes('start-sukapura') ||
      pathname.includes('sukapura-probolinggo') ||
      hash.includes('start-sukapura') ||
      hash.includes('sukapura-probolinggo')
    ) {
      artId = 'private-trip-bromo-start-sukapura';
    } else if (
      pathname.includes('start-batu') ||
      pathname.includes('start-kota-batu') ||
      hash.includes('start-batu') ||
      hash.includes('start-kota-batu')
    ) {
      artId = 'private-trip-bromo-start-batu';
    } else if (
      pathname.includes('start-surabaya') ||
      hash.includes('start-surabaya')
    ) {
      artId = 'private-trip-bromo-start-surabaya';
    } else if (
      pathname.includes('open-trip-bromo-start-malang') ||
      pathname.includes('private-trip-bromo-start') ||
      pathname.includes('start-kota-malang') ||
      hash.includes('open-trip-bromo-start-malang') ||
      hash.includes('private-trip-bromo-start') ||
      hash.includes('start-kota-malang')
    ) {
      artId = 'private-trip-bromo-start-kota-malang';
    } else if (pathname.includes('pintu-masuk') || pathname.includes('harga-sewa-jeep') || hash.includes('pintu-masuk')) {
      artId = 'pintu-masuk-bromo-harga-jeep';
    } else if (pathname.includes('kereta') || pathname.includes('train') || hash.includes('kereta') || hash.includes('train')) {
      artId = 'naik-kereta-ke-bromo';
    } else if (pathname.includes('kuda') || pathname.includes('horse') || hash.includes('kuda') || hash.includes('horse')) {
      artId = 'biaya-kuda-bromo';
    } else if (pathname.includes('jeep') || pathname.includes('kapasitas') || hash.includes('jeep') || hash.includes('kapasitas')) {
      artId = 'kapasitas-jeep-bromo';
    } else if (pathname.includes('waktu') || pathname.includes('musim') || hash.includes('waktu') || hash.includes('musim')) {
      artId = 'waktu-terbaik-ke-bromo';
    } else if (pathname.includes('barang') || pathname.includes('7-') || hash.includes('barang')) {
      artId = 'barang-wajib-bawaan-ke-bromo';
    }
    return { view: 'blogs', pkg: null, adminLogin: false, articleId: artId };
  }
  if (pathname === '/picnic' || pathname === '/piknik' || hash === '#picnic' || hash === '#piknik') {
    return { view: 'picnic', pkg: null, adminLogin: false };
  }
  if (pathname.startsWith('/paket/') || pathname.startsWith('/paket-') || hash.startsWith('#paket-')) {
    let pkgParam = '';
    if (pathname.startsWith('/paket/')) {
      pkgParam = pathname.replace(/^\/paket\//, '').trim();
    } else if (pathname.startsWith('/paket-')) {
      pkgParam = pathname.replace(/^\/paket-/, '').trim();
    } else if (hash.startsWith('#paket-')) {
      pkgParam = hash.replace(/^#paket-/, '').trim();
    }
    const targetPkg = TOUR_PACKAGES.find(
      p => p.id === pkgParam || 
           p.slug === pkgParam || 
           p.id === `paket-${pkgParam}` || 
           `paket-${p.id}` === pkgParam ||
           (p.slug && p.slug === `paket-${pkgParam}`)
    );
    if (targetPkg) {
      return { view: 'package-detail', pkg: targetPkg, adminLogin: false };
    }
  }
  return { view: 'home', pkg: null, adminLogin: false };
};

export default function App() {
  const initialRoute = parseInitialRoute();
  const [currentView, setCurrentView] = useState<AppView>(initialRoute.view);
  const [selectedPackage, setSelectedPackage] = useState<TourPackage | null>(initialRoute.pkg);
  const [selectedArticlePostId, setSelectedArticlePostId] = useState<string | undefined>(initialRoute.articleId);
  const [publicInvoiceCode, setPublicInvoiceCode] = useState<string | undefined>(initialRoute.invoiceCode);
  
  // Filter states
  const [selectedCategory, setSelectedCategory] = useState<TripCategory>('all');
  const [selectedCity, setSelectedCity] = useState<StartCity>('all');
  
  // Modals state
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [bookingPackageId, setBookingPackageId] = useState<string | undefined>('open-trip-malang');
  const [detailModalPackage, setDetailModalPackage] = useState<TourPackage | null>(null);
  const [isLiveStatusModalOpen, setIsLiveStatusModalOpen] = useState(false);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(initialRoute.adminLogin);
  const [selectedPicnicPackage, setSelectedPicnicPackage] = useState<PicnicPackage | null>(null);
  const [isPicnicBookingOpen, setIsPicnicBookingOpen] = useState(false);
  
  // Admin state
  const [adminUser, setAdminUser] = useState<AdminUser | null>(() => getStoredAdminSession());
  
  // Weather & TNBTS Status
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [isLoadingWeather, setIsLoadingWeather] = useState(false);
  const [tnbtsStatus] = useState<TnbtsStatusData>(() => getOfficialTnbtsStatus());

  const loadWeather = useCallback(async () => {
    setIsLoadingWeather(true);
    try {
      const data = await fetchLiveBromoWeather();
      setWeather(data);
    } catch (err) {
      console.warn('Gagal memuat cuaca:', err);
    } finally {
      setIsLoadingWeather(false);
    }
  }, []);

  useEffect(() => {
    loadWeather();
  }, [loadWeather]);

  // Path-based and Hash-based routing handler for Google Ads Sitelinks compatibility
  useEffect(() => {
    const handleRoute = () => {
      const params = new URLSearchParams(window.location.search);
      const invoiceParam = params.get('invoice')?.trim();
      if (invoiceParam) {
        setPublicInvoiceCode(invoiceParam);
        setCurrentView('public-invoice');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const pathname = window.location.pathname.toLowerCase().replace(/\/$/, '');
      const hash = window.location.hash.toLowerCase();

      if (pathname === '/kwitansi' || pathname === '/receipt' || hash === '#kwitansi' || hash === '#receipt') {
        setCurrentView('kwitansi');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (pathname === '/admin' || hash === '#admin') {
        const storedAdmin = getStoredAdminSession();
        if (storedAdmin) {
          setAdminUser(storedAdmin);
          setCurrentView('admin');
        } else {
          setIsAdminLoginOpen(true);
        }
      } else if (
        pathname === '/tentang-kami' || 
        pathname === '/about' || 
        hash === '#tentang-kami' || 
        hash === '#about'
      ) {
        setCurrentView('about');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (
        pathname === '/artikel' || 
        pathname === '/blog' || 
        pathname === '/panduan' || 
        pathname === '/journal' ||
        pathname.startsWith('/artikel/') ||
        pathname.startsWith('/blog/') ||
        pathname.startsWith('/journal/') ||
        hash === '#artikel' || 
        hash === '#blog' || 
        hash === '#panduan' ||
        hash === '#journal'
      ) {
        if (
          pathname.includes('balita-difabel-lansia') ||
          pathname.includes('aman-ke-bromo') ||
          pathname.includes('aman-nggak-ke-bromo') ||
          hash.includes('balita-difabel-lansia') ||
          hash.includes('aman-ke-bromo')
        ) {
          setSelectedArticlePostId('aman-ke-bromo-balita-difabel-lansia');
        } else if (
          pathname.includes('toilet-di-bromo') ||
          pathname.includes('toilet') ||
          hash.includes('toilet-di-bromo') ||
          hash.includes('toilet')
        ) {
          setSelectedArticlePostId('toilet-di-bromo');
        } else if (
          pathname.includes('open-trip-bromo-start-kota-batu') ||
          pathname.includes('open-trip-bromo-start-batu') ||
          pathname.includes('open-trip-start-kota-batu') ||
          hash.includes('open-trip-bromo-start-kota-batu') ||
          hash.includes('open-trip-bromo-start-batu') ||
          hash.includes('open-trip-start-kota-batu')
        ) {
          setSelectedArticlePostId('open-trip-bromo-start-kota-batu');
        } else if (
          pathname.includes('open-trip-bromo-start-kota-malang') ||
          pathname.includes('open-trip-start-kota-malang') ||
          hash.includes('open-trip-bromo-start-kota-malang') ||
          hash.includes('open-trip-start-kota-malang')
        ) {
          setSelectedArticlePostId('open-trip-bromo-start-kota-malang');
        } else if (
          pathname.includes('open-trip-bromo-start-surabaya') ||
          pathname.includes('open-trip-bromo-start-kota-surabaya') ||
          pathname.includes('open-trip-start-kota-surabaya') ||
          hash.includes('open-trip-bromo-start-surabaya') ||
          hash.includes('open-trip-bromo-start-kota-surabaya') ||
          hash.includes('open-trip-start-kota-surabaya')
        ) {
          setSelectedArticlePostId('open-trip-bromo-start-surabaya');
        } else if (
          pathname.includes('start-gubugklakah') ||
          pathname.includes('gubugklakah-kab-malang') ||
          hash.includes('start-gubugklakah') ||
          hash.includes('gubugklakah-kab-malang')
        ) {
          setSelectedArticlePostId('private-trip-bromo-start-gubugklakah');
        } else if (
          pathname.includes('start-tosari') ||
          pathname.includes('tosari-pasuruan') ||
          hash.includes('start-tosari') ||
          hash.includes('tosari-pasuruan')
        ) {
          setSelectedArticlePostId('private-trip-bromo-start-tosari');
        } else if (
          pathname.includes('start-sukapura') ||
          pathname.includes('sukapura-probolinggo') ||
          hash.includes('start-sukapura') ||
          hash.includes('sukapura-probolinggo')
        ) {
          setSelectedArticlePostId('private-trip-bromo-start-sukapura');
        } else if (
          pathname.includes('start-batu') ||
          pathname.includes('start-kota-batu') ||
          hash.includes('start-batu') ||
          hash.includes('start-kota-batu')
        ) {
          setSelectedArticlePostId('private-trip-bromo-start-batu');
        } else if (
          pathname.includes('start-surabaya') ||
          hash.includes('start-surabaya')
        ) {
          setSelectedArticlePostId('private-trip-bromo-start-surabaya');
        } else if (
          pathname.includes('open-trip-bromo-start-malang') ||
          pathname.includes('private-trip-bromo-start') ||
          pathname.includes('start-kota-malang') ||
          hash.includes('open-trip-bromo-start-malang') ||
          hash.includes('private-trip-bromo-start') ||
          hash.includes('start-kota-malang')
        ) {
          setSelectedArticlePostId('private-trip-bromo-start-kota-malang');
        } else if (pathname.includes('pintu-masuk') || pathname.includes('harga-sewa-jeep') || hash.includes('pintu-masuk')) {
          setSelectedArticlePostId('pintu-masuk-bromo-harga-jeep');
        } else if (pathname.includes('kereta') || pathname.includes('train') || hash.includes('kereta') || hash.includes('train')) {
          setSelectedArticlePostId('naik-kereta-ke-bromo');
        } else if (pathname.includes('kuda') || pathname.includes('horse') || hash.includes('kuda') || hash.includes('horse')) {
          setSelectedArticlePostId('biaya-kuda-bromo');
        } else if (pathname.includes('jeep') || pathname.includes('kapasitas') || hash.includes('jeep') || hash.includes('kapasitas')) {
          setSelectedArticlePostId('kapasitas-jeep-bromo');
        } else if (pathname.includes('waktu') || pathname.includes('musim') || hash.includes('waktu') || hash.includes('musim')) {
          setSelectedArticlePostId('waktu-terbaik-ke-bromo');
        } else if (pathname.includes('barang') || pathname.includes('7-') || hash.includes('barang')) {
          setSelectedArticlePostId('barang-wajib-bawaan-ke-bromo');
        }
        setCurrentView('blogs');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (
        pathname === '/picnic' || 
        pathname === '/piknik' || 
        hash === '#picnic' || 
        hash === '#piknik'
      ) {
        setCurrentView('picnic');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (
        pathname.startsWith('/paket/') || 
        pathname.startsWith('/paket-') || 
        hash.startsWith('#paket-')
      ) {
        let pkgParam = '';
        if (pathname.startsWith('/paket/')) {
          pkgParam = pathname.replace('/paket/', '').trim();
        } else if (pathname.startsWith('/paket-')) {
          pkgParam = pathname.replace('/paket-', '').trim();
        } else if (hash.startsWith('#paket-')) {
          pkgParam = hash.replace('#paket-', '').trim();
        }

        const targetPkg = TOUR_PACKAGES.find(
          p => p.id === pkgParam || 
               p.slug === pkgParam || 
               p.id === `paket-${pkgParam}` || 
               `paket-${p.id}` === pkgParam ||
               (p.slug && p.slug === `paket-${pkgParam}`)
        );
        if (targetPkg) {
          setSelectedPackage(targetPkg);
          setCurrentView('package-detail');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    };

    handleRoute();
    window.addEventListener('popstate', handleRoute);
    window.addEventListener('hashchange', handleRoute);
    return () => {
      window.removeEventListener('popstate', handleRoute);
      window.removeEventListener('hashchange', handleRoute);
    };
  }, []);

  const handleOpenBooking = (pkgId?: string) => {
    setBookingPackageId(pkgId || 'open-trip-malang');
    setIsBookingModalOpen(true);
  };

  const handleViewPackageDetails = (pkg: TourPackage) => {
    setSelectedPackage(pkg);
    setCurrentView('package-detail');
    const newPath = `/paket/${pkg.slug || pkg.id}`;
    if (window.location.pathname !== newPath) {
      window.history.pushState({}, '', newPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAdminLoginSuccess = (admin: AdminUser) => {
    setAdminUser(admin);
    setIsAdminLoginOpen(false);
    setCurrentView('admin');
  };

  const handleAdminLogout = () => {
    clearStoredAdminSession();
    setAdminUser(null);
    setCurrentView('home');
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
  };

  const isAnyModalOpen = isBookingModalOpen || isPicnicBookingOpen || isLiveStatusModalOpen || !!detailModalPackage || isAdminLoginOpen;

  // Render Public Live Invoice View (/?invoice={invoiceCode} — no login required)
  if (currentView === 'public-invoice' && publicInvoiceCode) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
        <PublicInvoicePage
          invoiceCode={publicInvoiceCode}
          onBackToHome={() => {
            setPublicInvoiceCode(undefined);
            setCurrentView('home');
            window.history.pushState({}, '', '/');
          }}
        />
      </Suspense>
    );
  }

  // Render Kwitansi View (Password-Protected Receipt Generator)
  if (currentView === 'kwitansi') {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
        <KwitansiPage
          onBackToHome={() => {
            setCurrentView('home');
            window.history.pushState({}, '', '/');
          }}
        />
      </Suspense>
    );
  }

  // Render Admin View
  if (currentView === 'admin' && adminUser) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#071A2B]" />}>
        <AdminLayout
          admin={adminUser}
          onLogout={handleAdminLogout}
          onBackToWebsite={() => {
            setCurrentView('home');
            window.history.pushState({}, '', '/');
          }}
        />
      </Suspense>
    );
  }

  // Render Package Detail Page View
  if (currentView === 'package-detail' && selectedPackage) {
    return (
      <div className="min-h-screen bg-[#ffffff] text-[#0B1220] flex flex-col font-sans">
        <LiveTnbtsWeatherBar
          weather={weather || ({} as any)}
          tnbtsStatus={tnbtsStatus}
          isLoadingWeather={isLoadingWeather}
          onRefreshWeather={loadWeather}
          onOpenDetails={() => setIsLiveStatusModalOpen(true)}
        />
        <Navbar
          onOpenBooking={handleOpenBooking}
          onFilterCategory={(cat) => {
            setSelectedCategory(cat);
            setCurrentView('home');
            setTimeout(() => {
              const el = document.getElementById('paket-wisata');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }, 100);
          }}
          onOpenLiveStatus={() => setIsLiveStatusModalOpen(true)}
          onOpenArticles={() => {
            setCurrentView('blogs');
            window.history.pushState({}, '', '/journal');
          }}
          onOpenAbout={() => {
            setCurrentView('about');
            window.history.pushState({}, '', '/tentang-kami');
          }}
          onOpenPicnic={() => {
            setCurrentView('picnic');
            window.history.pushState({}, '', '/picnic');
          }}
          onOpenKwitansi={() => {
            setCurrentView('kwitansi');
            window.history.pushState({}, '', '/kwitansi');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
          weather={weather || undefined}
        />
        <main className="flex-1">
          <Suspense fallback={<div className="min-h-[60vh] bg-white" />}>
            <PackageDetailPage
              packageItem={selectedPackage}
              onBackToHome={() => {
                setCurrentView('home');
                window.history.pushState({}, '', '/');
              }}
              onBookNow={(pkg) => handleOpenBooking(pkg.id)}
            />
          </Suspense>
        </main>
        <Footer />
        {isBookingModalOpen && (
          <Suspense fallback={null}>
            <BookingCalculatorModal
              isOpen={isBookingModalOpen}
              onClose={() => setIsBookingModalOpen(false)}
              packages={TOUR_PACKAGES}
              initialPackageId={bookingPackageId}
            />
          </Suspense>
        )}
        {isLiveStatusModalOpen && (
          <Suspense fallback={null}>
            <LiveStatusModal
              isOpen={isLiveStatusModalOpen}
              onClose={() => setIsLiveStatusModalOpen(false)}
              weather={weather || ({} as any)}
              isLoadingWeather={isLoadingWeather}
              onRefreshWeather={loadWeather}
            />
          </Suspense>
        )}
        {isAdminLoginOpen && (
          <Suspense fallback={null}>
            <AdminLoginModal
              isOpen={isAdminLoginOpen}
              onSuccess={handleAdminLoginSuccess}
              onBackToWebsite={() => {
                setIsAdminLoginOpen(false);
                window.history.pushState({}, '', '/');
              }}
            />
          </Suspense>
        )}
        {/* Floating WhatsApp Bubble (Elevated above sticky mobile booking bar, hidden when modal open) */}
        <FloatingWhatsApp hasBottomBar={true} hidden={isAnyModalOpen} />
        {/* Language Gateway Modal on First Visit */}
        <LanguageGateway />
      </div>
    );
  }

  // Render Tentang Kami Page View
  if (currentView === 'about') {
    return (
      <div className="min-h-screen bg-[#ffffff] text-[#0B1220] flex flex-col font-sans">
        <LiveTnbtsWeatherBar
          weather={weather || ({} as any)}
          tnbtsStatus={tnbtsStatus}
          isLoadingWeather={isLoadingWeather}
          onRefreshWeather={loadWeather}
          onOpenDetails={() => setIsLiveStatusModalOpen(true)}
        />
        <Navbar
          onOpenBooking={handleOpenBooking}
          onFilterCategory={(cat) => {
            setSelectedCategory(cat);
            setCurrentView('home');
          }}
          onOpenLiveStatus={() => setIsLiveStatusModalOpen(true)}
          onOpenArticles={() => {
            setCurrentView('blogs');
            window.history.pushState({}, '', '/journal');
          }}
          onOpenAbout={() => {
            setCurrentView('about');
            window.history.pushState({}, '', '/tentang-kami');
          }}
          onOpenPicnic={() => {
            setCurrentView('picnic');
            window.history.pushState({}, '', '/picnic');
          }}
          onOpenKwitansi={() => {
            setCurrentView('kwitansi');
            window.history.pushState({}, '', '/kwitansi');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
          weather={weather || undefined}
        />
        <main className="flex-1">
          <Suspense fallback={<div className="min-h-[60vh] bg-white" />}>
            <TentangKamiPage
              onBackToHome={() => {
                setCurrentView('home');
                window.history.pushState({}, '', '/');
              }}
              onOpenBooking={handleOpenBooking}
              onOpenArticles={() => setCurrentView('blogs')}
            />
          </Suspense>
        </main>
        <Footer />
        {isBookingModalOpen && (
          <Suspense fallback={null}>
            <BookingCalculatorModal
              isOpen={isBookingModalOpen}
              onClose={() => setIsBookingModalOpen(false)}
              packages={TOUR_PACKAGES}
              initialPackageId={bookingPackageId}
            />
          </Suspense>
        )}
        {isLiveStatusModalOpen && (
          <Suspense fallback={null}>
            <LiveStatusModal
              isOpen={isLiveStatusModalOpen}
              onClose={() => setIsLiveStatusModalOpen(false)}
              weather={weather || ({} as any)}
              isLoadingWeather={isLoadingWeather}
              onRefreshWeather={loadWeather}
            />
          </Suspense>
        )}
        {/* Floating WhatsApp Bubble */}
        <FloatingWhatsApp />
        {/* Language Gateway Modal on First Visit */}
        <LanguageGateway />
      </div>
    );
  }

  // Render Blogs / Articles Directory View
  if (currentView === 'blogs') {
    return (
      <div className="min-h-screen bg-[#ffffff] text-[#0B1220] flex flex-col font-sans">
        <LiveTnbtsWeatherBar
          weather={weather || ({} as any)}
          tnbtsStatus={tnbtsStatus}
          isLoadingWeather={isLoadingWeather}
          onRefreshWeather={loadWeather}
          onOpenDetails={() => setIsLiveStatusModalOpen(true)}
        />
        <Navbar
          onOpenBooking={handleOpenBooking}
          onFilterCategory={(cat) => {
            setSelectedCategory(cat);
            setCurrentView('home');
          }}
          onOpenLiveStatus={() => setIsLiveStatusModalOpen(true)}
          onOpenArticles={() => {
            setCurrentView('blogs');
            window.history.pushState({}, '', '/journal');
          }}
          onOpenAbout={() => {
            setCurrentView('about');
            window.history.pushState({}, '', '/tentang-kami');
          }}
          onOpenPicnic={() => {
            setCurrentView('picnic');
            window.history.pushState({}, '', '/picnic');
          }}
          onOpenKwitansi={() => {
            setCurrentView('kwitansi');
            window.history.pushState({}, '', '/kwitansi');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
          weather={weather || undefined}
        />
        <main className="flex-1">
          <Suspense fallback={<div className="min-h-[60vh] bg-white" />}>
            <BlogDirectoryPage
              onBackToHome={() => {
                setCurrentView('home');
                window.history.pushState({}, '', '/');
              }}
              onOpenBooking={handleOpenBooking}
              initialPostId={selectedArticlePostId}
            />
          </Suspense>
        </main>
        <Footer />
        {isBookingModalOpen && (
          <Suspense fallback={null}>
            <BookingCalculatorModal
              isOpen={isBookingModalOpen}
              onClose={() => setIsBookingModalOpen(false)}
              packages={TOUR_PACKAGES}
              initialPackageId={bookingPackageId}
            />
          </Suspense>
        )}
        {isLiveStatusModalOpen && (
          <Suspense fallback={null}>
            <LiveStatusModal
              isOpen={isLiveStatusModalOpen}
              onClose={() => setIsLiveStatusModalOpen(false)}
              weather={weather || ({} as any)}
              isLoadingWeather={isLoadingWeather}
              onRefreshWeather={loadWeather}
            />
          </Suspense>
        )}
        {/* Floating WhatsApp Bubble */}
        <FloatingWhatsApp />
        {/* Language Gateway Modal on First Visit */}
        <LanguageGateway />
      </div>
    );
  }

  // Render Picnic Dedicated Page View
  if (currentView === 'picnic') {
    return (
      <div className="min-h-screen bg-[#ffffff] text-[#0B1220] flex flex-col font-sans">
        <LiveTnbtsWeatherBar
          weather={weather || ({} as any)}
          tnbtsStatus={tnbtsStatus}
          isLoadingWeather={isLoadingWeather}
          onRefreshWeather={loadWeather}
          onOpenDetails={() => setIsLiveStatusModalOpen(true)}
        />
        <Navbar
          onOpenBooking={handleOpenBooking}
          onFilterCategory={(cat) => {
            setSelectedCategory(cat);
            setCurrentView('home');
          }}
          onOpenLiveStatus={() => setIsLiveStatusModalOpen(true)}
          onOpenArticles={() => {
            setCurrentView('blogs');
            window.history.pushState({}, '', '/journal');
          }}
          onOpenAbout={() => {
            setCurrentView('about');
            window.history.pushState({}, '', '/tentang-kami');
          }}
          onOpenPicnic={() => {
            setCurrentView('picnic');
            window.history.pushState({}, '', '/picnic');
          }}
          onOpenKwitansi={() => {
            setCurrentView('kwitansi');
            window.history.pushState({}, '', '/kwitansi');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
          weather={weather || undefined}
        />
        <main className="flex-1">
          <Suspense fallback={<div className="min-h-[60vh] bg-white" />}>
            <PicnicDedicatedPage
              onBackToHome={() => {
                setCurrentView('home');
                window.history.pushState({}, '', '/');
              }}
              onOpenJeepBooking={() => handleOpenBooking('open-trip-malang')}
            />
          </Suspense>
        </main>
        <Footer />
        {isLiveStatusModalOpen && (
          <Suspense fallback={null}>
            <LiveStatusModal
              isOpen={isLiveStatusModalOpen}
              onClose={() => setIsLiveStatusModalOpen(false)}
              weather={weather || ({} as any)}
              isLoadingWeather={isLoadingWeather}
              onRefreshWeather={loadWeather}
            />
          </Suspense>
        )}
        {/* Floating WhatsApp Bubble */}
        <FloatingWhatsApp />
        {/* Language Gateway Modal on First Visit */}
        <LanguageGateway />
      </div>
    );
  }

  // Default: Main Portal Home View
  return (
    <div className="min-h-screen bg-[#ffffff] text-[#0B1220] flex flex-col font-sans selection:bg-[#0996F5] selection:text-white">
      {/* 1. Live Weather & TNBTS Operational Status Top Bar */}
      <LiveTnbtsWeatherBar
        weather={weather || ({} as any)}
        tnbtsStatus={tnbtsStatus}
        isLoadingWeather={isLoadingWeather}
        onRefreshWeather={loadWeather}
        onOpenDetails={() => setIsLiveStatusModalOpen(true)}
      />

      {/* 2. Official Sticky Header Navbar */}
      <Navbar
        onOpenBooking={handleOpenBooking}
        onFilterCategory={(cat) => {
          setSelectedCategory(cat);
          const el = document.getElementById('paket-wisata');
          if (el) el.scrollIntoView({ behavior: 'smooth' });
        }}
        onOpenLiveStatus={() => setIsLiveStatusModalOpen(true)}
        onOpenArticles={() => {
          setCurrentView('blogs');
          window.history.pushState({}, '', '/journal');
        }}
        onOpenAbout={() => {
          setCurrentView('about');
          window.history.pushState({}, '', '/tentang-kami');
        }}
        onOpenPicnic={() => {
          setCurrentView('picnic');
          window.history.pushState({}, '', '/picnic');
        }}
        onOpenKwitansi={() => {
          setCurrentView('kwitansi');
          window.history.pushState({}, '', '/kwitansi');
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
        weather={weather || undefined}
      />

      <main className="flex-1">
        {/* 3. Hero Section with Carousel & Search Filter */}
        <HeroSection
          onSearch={(city, category) => {
            setSelectedCity(city);
            setSelectedCategory(category);
          }}
          onOpenBooking={() => handleOpenBooking('open-trip-malang')}
          onExplorePackages={() => {
            const el = document.getElementById('paket-wisata');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
          }}
          onOpenLiveStatus={() => setIsLiveStatusModalOpen(true)}
          weather={weather || undefined}
          tnbtsStatus={tnbtsStatus}
        />

        {/* 4. Peak Season Natal & Tahun Baru Alert Banner */}
        <PeakSeasonBannerSection onOpenBooking={() => handleOpenBooking('open-trip-malang')} />

        {/* 5. Bukti Layanan VVIP Dipercaya Kementerian RI & Korporat */}
        <VipTestimonialVideoSection />

        {/* 5. Core Section: Card-Based Previews of Available Trip Packages with Title, Description, Starting Price, and Hover Effects */}
        <PackageExplorer
          packages={TOUR_PACKAGES}
          selectedCategory={selectedCategory}
          selectedCity={selectedCity}
          onSelectCategory={setSelectedCategory}
          onSelectCity={setSelectedCity}
          onViewDetails={handleViewPackageDetails}
          onBookPackage={(pkg) => handleOpenBooking(pkg.id)}
        />

        {/* 6. Bromo Picnic Experience - Banner Menuju Dedicated Picnic Page */}
        <PicnicHomeTeaser
          onOpenPicnicPage={() => {
            setCurrentView('picnic');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />

        {/* Animated Flight & Overland Route Map to Mt. Bromo */}
        <FlightRouteMapSection />

        {/* 7. Start City Gate Guide */}
        <StartCityGuideSection
          onSelectCityFilter={(city) => {
            setSelectedCity(city);
            const el = document.getElementById('paket-wisata');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        {/* 8. Elevation & Spot Guide */}
        <ElevationSpotGuide />

        {/* 9. The Journal - Inspirasi & Panduan Perjalanan (Luxury Editorial Magazine Grid) */}
        <JournalHomeSection
          onOpenAllArticles={() => {
            setCurrentView('blogs');
            window.history.pushState({}, '', '/journal');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onSelectArticle={(artSlugOrId) => {
            let matchedId = artSlugOrId;
            if (
              artSlugOrId.includes('balita-difabel-lansia') ||
              artSlugOrId.includes('aman-ke-bromo') ||
              artSlugOrId.includes('aman-nggak-ke-bromo')
            ) {
              matchedId = 'aman-ke-bromo-balita-difabel-lansia';
            } else if (artSlugOrId.includes('toilet-di-bromo') || artSlugOrId.includes('toilet')) {
              matchedId = 'toilet-di-bromo';
            } else if (
              artSlugOrId.includes('open-trip-bromo-start-kota-batu') ||
              artSlugOrId.includes('open-trip-bromo-start-batu') ||
              artSlugOrId.includes('open-trip-start-kota-batu')
            ) {
              matchedId = 'open-trip-bromo-start-kota-batu';
            } else if (
              artSlugOrId.includes('open-trip-bromo-start-kota-malang') ||
              artSlugOrId.includes('open-trip-start-kota-malang')
            ) {
              matchedId = 'open-trip-bromo-start-kota-malang';
            } else if (
              artSlugOrId.includes('open-trip-bromo-start-surabaya') ||
              artSlugOrId.includes('open-trip-bromo-start-kota-surabaya') ||
              artSlugOrId.includes('open-trip-start-kota-surabaya')
            ) {
              matchedId = 'open-trip-bromo-start-surabaya';
            } else if (artSlugOrId.includes('start-gubugklakah') || artSlugOrId.includes('gubugklakah-kab-malang')) {
              matchedId = 'private-trip-bromo-start-gubugklakah';
            } else if (artSlugOrId.includes('start-tosari') || artSlugOrId.includes('tosari-pasuruan')) {
              matchedId = 'private-trip-bromo-start-tosari';
            } else if (artSlugOrId.includes('start-sukapura') || artSlugOrId.includes('sukapura-probolinggo')) {
              matchedId = 'private-trip-bromo-start-sukapura';
            } else if (artSlugOrId.includes('start-batu') || artSlugOrId.includes('start-kota-batu')) {
              matchedId = 'private-trip-bromo-start-batu';
            } else if (artSlugOrId.includes('start-surabaya')) {
              matchedId = 'private-trip-bromo-start-surabaya';
            } else if (
              artSlugOrId.includes('open-trip-bromo-start-malang') ||
              artSlugOrId.includes('private-trip-bromo-start') ||
              artSlugOrId.includes('start-kota-malang')
            ) {
              matchedId = 'private-trip-bromo-start-kota-malang';
            } else if (artSlugOrId.includes('pintu-masuk') || artSlugOrId.includes('harga-sewa-jeep')) {
              matchedId = 'pintu-masuk-bromo-harga-jeep';
            } else if (artSlugOrId.includes('kereta') || artSlugOrId.includes('train')) {
              matchedId = 'naik-kereta-ke-bromo';
            } else if (artSlugOrId.includes('kuda') || artSlugOrId.includes('horse')) {
              matchedId = 'biaya-kuda-bromo';
            } else if (artSlugOrId.includes('jeep') || artSlugOrId.includes('kapasitas')) {
              matchedId = 'kapasitas-jeep-bromo';
            } else if (artSlugOrId.includes('waktu') || artSlugOrId.includes('musim')) {
              matchedId = 'waktu-terbaik-ke-bromo';
            } else if (artSlugOrId.includes('barang') || artSlugOrId.includes('7-')) {
              matchedId = 'barang-wajib-bawaan-ke-bromo';
            }
            setSelectedArticlePostId(matchedId);
            setCurrentView('blogs');
            window.history.pushState({}, '', `/journal/${artSlugOrId}`);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />

        {/* 11. Packing Checklist & High-Altitude Cold Tips */}
        <TipsAndPreparationSection />

        {/* 12. Google Reviews Testimonials & FAQ Accordion */}
        <TestimonialsAndFaqSection />
      </main>

      {/* Official Footer */}
      <Footer />

      {/* Interactive Booking Modal with Form, Down Payment & Email Notifications */}
      {isBookingModalOpen && (
        <Suspense fallback={null}>
          <BookingCalculatorModal
            isOpen={isBookingModalOpen}
            onClose={() => setIsBookingModalOpen(false)}
            packages={TOUR_PACKAGES}
            initialPackageId={bookingPackageId}
          />
        </Suspense>
      )}

      {/* Picnic Experience Booking Modal */}
      {isPicnicBookingOpen && (
        <Suspense fallback={null}>
          <PicnicBookingModal
            packageItem={selectedPicnicPackage}
            isOpen={isPicnicBookingOpen}
            onClose={() => setIsPicnicBookingOpen(false)}
            onOpenJeepBooking={() => handleOpenBooking('open-trip-malang')}
          />
        </Suspense>
      )}

      {/* Quick Package Detail Modal */}
      {detailModalPackage && (
        <Suspense fallback={null}>
          <PackageDetailModal
            packageItem={detailModalPackage}
            onClose={() => setDetailModalPackage(null)}
            onProceedToBooking={(pkg) => {
              setDetailModalPackage(null);
              handleOpenBooking(pkg.id);
            }}
          />
        </Suspense>
      )}

      {/* 15. Live Weather & Operational Status Modal */}
      {isLiveStatusModalOpen && (
        <Suspense fallback={null}>
          <LiveStatusModal
            isOpen={isLiveStatusModalOpen}
            onClose={() => setIsLiveStatusModalOpen(false)}
            weather={weather || ({} as any)}
            isLoadingWeather={isLoadingWeather}
            onRefreshWeather={loadWeather}
          />
        </Suspense>
      )}

      {/* 16. Admin Login Modal for Authorized Operators */}
      {isAdminLoginOpen && (
        <Suspense fallback={null}>
          <AdminLoginModal
            isOpen={isAdminLoginOpen}
            onSuccess={handleAdminLoginSuccess}
            onBackToWebsite={() => {
              setIsAdminLoginOpen(false);
              window.history.pushState({}, '', '/');
            }}
          />
        </Suspense>
      )}

      {/* 17. Progressive Web App Offline Banner */}
      <PWAInstallBanner />

      {/* 18. Floating WhatsApp Customer Service Bubble */}
      <FloatingWhatsApp
        hasBottomBar={currentView === 'package-detail'}
        hidden={isAnyModalOpen}
      />

      {/* 19. Language Gateway Modal on First Visit */}
      <LanguageGateway />
    </div>
  );
}
