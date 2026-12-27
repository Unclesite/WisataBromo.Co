import React, { useState } from 'react';
import { 
  Menu, X, PhoneCall, Compass, ShieldCheck, ChevronDown, Mountain, 
  Sparkles, MapPin, Users, Sun, Thermometer, BookOpen, Utensils, User 
} from 'lucide-react';
import { TripCategory } from '../types';
import { WeatherData } from '../services/weatherService';
import { PWAInstallButton } from './PWAInstallButton';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useLanguage } from '../i18n/LanguageContext';
import topLogoImg from '../assets/images/wisatabromo-top-logo.png';

interface NavbarProps {
  onOpenBooking: (packageId?: string) => void;
  onFilterCategory?: (category: TripCategory) => void;
  onOpenLiveStatus?: () => void;
  onOpenArticles?: () => void;
  onOpenAbout?: () => void;
  onOpenPicnic?: () => void;
  onOpenKwitansi?: () => void;
  weather?: WeatherData;
}

export const Navbar: React.FC<NavbarProps> = ({ 
  onOpenBooking, 
  onFilterCategory,
  onOpenLiveStatus,
  onOpenArticles,
  onOpenAbout,
  onOpenPicnic,
  onOpenKwitansi,
  weather,
}) => {
  const { t } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [packagesDropdownOpen, setPackagesDropdownOpen] = useState(false);
  const [guidesDropdownOpen, setGuidesDropdownOpen] = useState(false);

  const scrollTo = (id: string, categoryFilter?: TripCategory) => {
    setMobileMenuOpen(false);
    setPackagesDropdownOpen(false);
    setGuidesDropdownOpen(false);
    if (categoryFilter && onFilterCategory) {
      onFilterCategory(categoryFilter);
    }
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header 
      className="sticky top-0 z-40 w-full bg-white/98 backdrop-blur-xs border-b border-slate-200/90 shadow-2xs will-change-transform"
      style={{ transform: 'translateZ(0)' }}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-15 sm:h-18 gap-2 sm:gap-4 lg:gap-6">
          {/* Brand Wordmark & Official Mountain Logo — Bounded on mobile so right controls never shift */}
          <div className="flex items-center min-w-0 flex-1 lg:flex-initial lg:shrink-0 sm:pr-4 lg:pr-6 sm:border-r sm:border-slate-200/80 sm:mr-2 lg:mr-4">
            <a
              href="/"
              className="inline-flex items-center min-w-0 max-w-full group transition-transform active:scale-95 py-1"
              aria-label="WisataBromo.co - Beranda"
            >
              <img
                src={topLogoImg || "/wisatabromo-top-logo.png"}
                alt="WisataBromo.co"
                className="h-7.5 min-[390px]:h-8.5 sm:h-12 w-auto max-w-[124px] min-[390px]:max-w-[146px] sm:max-w-none max-h-12 object-contain object-left transition-transform group-hover:scale-105"
              />
            </a>
          </div>

          {/* Desktop Navigation Links */}
          <nav className="hidden lg:flex items-center gap-2 xl:gap-3.5 text-xs xl:text-sm font-bold text-[#111318]/90 whitespace-nowrap min-w-0">
            {/* Dropdown Paket Wisata */}
            <div
              className="relative"
              onMouseEnter={() => setPackagesDropdownOpen(true)}
              onMouseLeave={() => setPackagesDropdownOpen(false)}
            >
              <button
                type="button"
                onClick={() => scrollTo('paket-wisata', 'all')}
                className="hover:text-[#0996f5] transition-colors flex items-center gap-1 py-2 cursor-pointer whitespace-nowrap"
              >
                <span>{t('navbar.tourPackages', 'Paket Wisata')}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {/* Dropdown Panel */}
              {packagesDropdownOpen && (
                <div className="absolute top-full left-0 w-64 bg-white border border-slate-200 rounded-2xl p-2.5 shadow-xl space-y-1 animate-fadeIn z-50">
                  <button
                    onClick={() => scrollTo('paket-wisata', 'open_trip')}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
                    <div>
                      <div>Open Trip (Sharing Hemat)</div>
                      <div className="text-[10px] text-slate-500 font-normal">Mulai Rp 275rb / orang</div>
                    </div>
                  </button>
                  <button
                    onClick={() => scrollTo('paket-wisata', 'private_trip')}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
                    <div>
                      <div>{t('navbar.privateTrip', 'Private Trip (Jeep FJ40)')}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{t('navbar.privateTripSub', 'Mulai Rp 950rb / rombongan')}</div>
                    </div>
                  </button>
                  <button
                    onClick={() => scrollTo('paket-wisata', 'long_jeep')}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#fff700] bg-slate-900 rounded p-0.5 shrink-0" />
                    <div>
                      <div>{t('navbar.longJeep', 'Long Jeep (9 Peserta)')}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{t('navbar.longJeepSub', 'Kapasitas 9 orang eksklusif')}</div>
                    </div>
                  </button>
                  <button
                    onClick={() => {
                      setPackagesDropdownOpen(false);
                      if (onOpenPicnic) {
                        onOpenPicnic();
                      } else {
                        window.location.href = '/picnic';
                      }
                    }}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <Utensils className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
                    <div>
                      <div>{t('navbar.picnicBromo', 'Bromo Picnic Experience')}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{t('navbar.picnicBromoSub', '8 Paket Kuliner mulai Rp 75rb/pax')}</div>
                    </div>
                  </button>
                  <button
                    onClick={() => scrollTo('piknik-dan-trail')}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <Mountain className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <div>
                      <div>{t('navbar.trailSukapura', 'Sewa Motor Trail Sukapura')}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{t('navbar.trailSukapuraSub', 'KLX / CRF / WR155 half-day')}</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Dropdown Panduan Bromo & Info */}
            <div
              className="relative"
              onMouseEnter={() => setGuidesDropdownOpen(true)}
              onMouseLeave={() => setGuidesDropdownOpen(false)}
            >
              <button
                type="button"
                onClick={() => scrollTo('spot-sunrise')}
                className="hover:text-[#0996f5] transition-colors flex items-center gap-1 py-2 cursor-pointer whitespace-nowrap"
              >
                <span>{t('navbar.guides', 'Panduan Bromo')}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {/* Dropdown Panel */}
              {guidesDropdownOpen && (
                <div className="absolute top-full left-0 w-64 bg-white border border-slate-200 rounded-2xl p-2.5 shadow-xl space-y-1 animate-fadeIn z-50">
                  <button
                    onClick={() => scrollTo('spot-sunrise')}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <Sun className="w-3.5 h-3.5 text-[#fff700] bg-slate-900 rounded p-0.5 shrink-0" />
                    <div>
                      <div>{t('navbar.spotsTitle', '8 Spot Kaldera & Sunrise')}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{t('navbar.spotsSub', 'Ketinggian MDPL & Akses')}</div>
                    </div>
                  </button>
                  <button
                    onClick={() => scrollTo('titik-start')}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
                    <div>
                      <div>{t('navbar.startPointsTitle', 'Titik Start & Penjemputan')}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{t('navbar.startPointsSub', 'Malang, Batu, Surabaya, Tosari')}</div>
                    </div>
                  </button>
                  <button
                    onClick={() => scrollTo('tips-dan-panduan')}
                    className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                  >
                    <Thermometer className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <div>
                      <div>{t('navbar.clothesTempTitle', 'Panduan Pakaian & Suhu')}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{t('navbar.clothesTempSub', 'Persiapan suhu 2°C – 10°C')}</div>
                    </div>
                  </button>
                  {onOpenArticles && (
                    <button
                      onClick={() => {
                        setGuidesDropdownOpen(false);
                        onOpenArticles();
                      }}
                      className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer border-t border-slate-100 pt-2"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
                      <div>
                        <div>{t('navbar.articlesTitle', 'Artikel & Riset Budaya')}</div>
                        <div className="text-[10px] text-slate-500 font-normal">{t('navbar.articlesSub', 'Panduan & Tradisi Bromo')}</div>
                      </div>
                    </button>
                  )}
                  {onOpenAbout && (
                    <button
                      onClick={() => {
                        setGuidesDropdownOpen(false);
                        onOpenAbout();
                      }}
                      className="w-full text-left p-2 rounded-xl hover:bg-[#e5f4ff] text-xs font-bold text-[#111318] flex items-center gap-2 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <div>
                        <div>{t('navbar.aboutUsTitle', 'Tentang Kami')}</div>
                        <div className="text-[10px] text-slate-500 font-normal">{t('navbar.aboutUsSub', 'PT Global Travel Healing')}</div>
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Picnic Experience Top-Level Link */}
            {onOpenPicnic && (
              <button
                type="button"
                onClick={onOpenPicnic}
                className="hover:text-[#0996f5] transition-colors cursor-pointer flex items-center gap-1 py-2 whitespace-nowrap"
              >
                <Utensils className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
                <span>{t('navbar.picnicBromo', 'Picnic Bromo')}</span>
                <span className="hidden xl:inline text-[10px] bg-[#0996f5]/15 text-[#0996f5] font-black px-1.5 py-0.5 rounded-full whitespace-nowrap">
                  {t('navbar.picnicBromoBadge', '8 Paket')}
                </span>
              </button>
            )}

            {/* Bukti VVIP Menteri RI */}
            <button
              onClick={() => scrollTo('vip-kementerian')}
              className="hover:text-[#0996f5] transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap"
            >
              <span>{t('navbar.vvipProof', 'Bukti VVIP')}</span>
              <span className="text-[10px] bg-[#fff700] text-black font-black px-1.5 py-0.5 rounded whitespace-nowrap">
                {t('navbar.ministerBadge', 'Menteri RI')}
              </span>
            </button>

            {/* Artikel Link - Shown on extra large screens */}
            {onOpenArticles && (
              <button
                type="button"
                onClick={onOpenArticles}
                className="hidden 2xl:flex hover:text-[#0996f5] transition-colors cursor-pointer items-center gap-1.5 whitespace-nowrap"
              >
                <span>{t('navbar.articles', 'Artikel')}</span>
                <span className="text-[10px] bg-[#0996f5]/10 text-[#0996f5] font-black px-1.5 py-0.5 rounded whitespace-nowrap">
                  Edukasi
                </span>
              </button>
            )}

            {/* Tentang Kami Link - Shown on extra large screens */}
            {onOpenAbout && (
              <button
                type="button"
                onClick={onOpenAbout}
                className="hidden 2xl:flex hover:text-[#0996f5] transition-colors cursor-pointer items-center gap-1.5 whitespace-nowrap"
              >
                <span>{t('navbar.aboutUs', 'Tentang Kami')}</span>
              </button>
            )}
          </nav>

          {/* Zone 3: OTA Hotline, Language Switcher & Quick Book */}
          <div className="hidden lg:flex items-center gap-1.5 xl:gap-2.5 shrink-0 whitespace-nowrap ml-auto">
            {/* Language Switcher: Compact on lg, Segmented on xl+ */}
            <div className="hidden lg:block xl:hidden">
              <LanguageSwitcher variant="compact" />
            </div>
            <div className="hidden xl:block">
              <LanguageSwitcher variant="segmented" />
            </div>

            {/* Hotline Phone */}
            <a
              href="https://wa.me/6281222290318?text=Halo%20Admin%20WisataBromo.co,%20saya%20mau%20tanya%20informasi%20paket%20trip%20ke%20Bromo"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-xs font-bold text-[#111318] hover:text-[#0996f5] p-2 xl:px-2.5 xl:py-2 rounded-xl bg-[#e5f4ff] border border-[#0996f5]/25 hover:border-[#0996f5]/50 transition-colors whitespace-nowrap shrink-0"
              title="Hubungi Hotline WhatsApp 0812-2229-0318"
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
              <span className="hidden 2xl:inline font-mono tabular-nums whitespace-nowrap">0812-2229-0318</span>
            </a>

            {/* Primary Booking Button - Guaranteed neat, never clipped */}
            <button
              onClick={() => onOpenBooking()}
              className="px-3.5 xl:px-5 py-2 xl:py-2.5 text-xs xl:text-sm font-black text-white bg-[#0996f5] hover:bg-[#0782d6] rounded-xl transition-all shadow-md shadow-[#0996f5]/20 whitespace-nowrap cursor-pointer active:scale-95 shrink-0 min-w-fit"
            >
              {t('navbar.bookingButton', 'Booking Online')}
            </button>

            {/* Discreet Icon-Only Link to Kwitansi */}
            <a
              href="/kwitansi"
              onClick={(e) => {
                if (onOpenKwitansi) {
                  e.preventDefault();
                  onOpenKwitansi();
                }
              }}
              aria-label="Kwitansi"
              title="Kwitansi"
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0996f5] hover:bg-slate-100 transition-colors shrink-0 flex items-center justify-center"
            >
              <User className="w-4 h-4" />
            </a>
          </div>

          {/* Mobile & Tablet Header Right Controls — Unified h-9 Geometry, Guaranteed Fit >= 320px */}
          <div className="flex lg:hidden items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Compact Language Switcher aligned at exact h-9 */}
            <LanguageSwitcher variant="compact" />

            {onOpenLiveStatus && (
              <button
                type="button"
                onClick={onOpenLiveStatus}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 bg-[#e5f4ff] text-[#0996f5] px-2.5 rounded-xl border border-[#0996f5]/25 text-[11px] font-bold whitespace-nowrap cursor-pointer"
              >
                <span>{t('navbar.liveWeather', 'Cuaca')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenBooking()}
              className="inline-flex items-center justify-center h-9 px-2.5 sm:px-3.5 text-[11.5px] sm:text-xs font-extrabold text-white bg-[#0996f5] hover:bg-[#0782d6] rounded-xl border border-[#0996f5] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <span className="sm:hidden">Booking</span>
              <span className="hidden sm:inline">{t('navbar.bookingButton', 'Booking')}</span>
            </button>

            <a
              href="/kwitansi"
              onClick={(e) => {
                if (onOpenKwitansi) {
                  e.preventDefault();
                  onOpenKwitansi();
                }
              }}
              aria-label="Kwitansi"
              title="Kwitansi"
              className="inline-flex items-center justify-center h-9 w-9 rounded-xl border border-slate-200/90 bg-white text-slate-500 hover:text-[#0996f5] hover:border-[#0996f5]/40 hover:bg-slate-50 transition-colors shrink-0"
            >
              <User className="w-4 h-4" />
            </a>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className={`inline-flex items-center justify-center h-9 w-9 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                mobileMenuOpen
                  ? 'bg-[#071A2B] text-white border-[#071A2B]'
                  : 'bg-white text-[#111318] border-slate-200/90 hover:text-[#0996f5] hover:border-[#0996f5]/40 hover:bg-slate-50'
              }`}
              aria-label="Buka menu navigasi"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer — Crisp Framed Card Groups & Locked Borders */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-[#F8FAFC] border-t border-slate-200/90 border-b border-slate-200 px-3.5 py-3.5 space-y-3 shadow-xl max-h-[82vh] overflow-y-auto overflow-x-hidden animate-fadeIn">
          {/* Mobile Drawer Language Switcher */}
          <div className="rounded-2xl bg-white border border-slate-200/90 p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <LanguageSwitcher variant="drawer" />
          </div>

          {/* Group 1: Tour Packages */}
          <div className="rounded-2xl bg-white border border-slate-200/90 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold text-slate-500 tracking-wide">
              {t('navbar.tourPackages', 'Pilihan Paket Wisata')}
            </div>
            <div className="divide-y divide-slate-100">
              <button
                type="button"
                onClick={() => scrollTo('paket-wisata', 'open_trip')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#0996f5] shrink-0" />
                <span className="truncate">{t('navbar.drawerOpenTrip', 'Open Trip (Sharing Hemat Mulai Rp 275rb)')}</span>
              </button>
              <button
                type="button"
                onClick={() => scrollTo('paket-wisata', 'private_trip')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Compass className="w-4 h-4 text-[#0996f5] shrink-0" />
                <span className="truncate">{t('navbar.drawerPrivateTrip', 'Private Trip & Sewa Jeep FJ40')}</span>
              </button>
              <button
                type="button"
                onClick={() => scrollTo('paket-wisata', 'long_jeep')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="truncate">{t('navbar.drawerLongJeep', 'Paket Long Jeep (9 Peserta)')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (onOpenPicnic) {
                    onOpenPicnic();
                  } else {
                    window.location.href = '/picnic';
                  }
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Utensils className="w-4 h-4 text-[#0996f5] shrink-0" />
                <span className="truncate">{t('navbar.drawerPicnic', 'Bromo Picnic Experience (8 Pilihan Menu)')}</span>
              </button>
              <button
                type="button"
                onClick={() => scrollTo('piknik-dan-trail')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Mountain className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate">{t('navbar.drawerTrail', 'Sewa Trail Sukapura (Adventure)')}</span>
              </button>
            </div>
          </div>

          {/* Group 2: Info & Guides */}
          <div className="rounded-2xl bg-white border border-slate-200/90 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold text-slate-500 tracking-wide">
              {t('navbar.infoGuides', 'Informasi & Panduan')}
            </div>

            <div className="p-2.5 space-y-2 border-b border-slate-100">
              <PWAInstallButton variant="mobile-menu" />

              {onOpenLiveStatus && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenLiveStatus();
                  }}
                  className="w-full min-h-[42px] px-3 py-2 text-left text-xs font-bold text-white bg-[#071A2B] hover:bg-[#0D2E4D] rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="truncate">{t('navbar.drawerLiveStatus', 'Status Buka TNBTS & Cuaca Live')}</span>
                  <span className="text-[10px] bg-emerald-500 text-white font-bold px-2 py-0.5 rounded-md shrink-0">
                    {t('navbar.normalOpen', 'Buka Normal')}
                  </span>
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              <button
                type="button"
                onClick={() => scrollTo('vip-kementerian')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="truncate">{t('navbar.drawerVvipProof', 'Bukti Layanan VVIP Menteri RI')}</span>
                <span className="text-[10px] bg-[#fff700] text-slate-900 font-extrabold px-2 py-0.5 rounded-md shrink-0">
                  {t('navbar.officialBadge', 'Resmi')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => scrollTo('spot-sunrise')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="truncate">{t('navbar.drawerSpots', '8 Spot Sunrise & Kaldera (Ketinggian MDPL)')}</span>
              </button>

              <button
                type="button"
                onClick={() => scrollTo('titik-start')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-[#0996f5] shrink-0" />
                <span className="truncate">{t('navbar.drawerStartPoints', 'Titik Start (Malang, Batu, Surabaya, Tosari)')}</span>
              </button>

              <button
                type="button"
                onClick={() => scrollTo('tips-dan-panduan')}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#111318] hover:bg-[#EAF6FF]/70 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Thermometer className="w-4 h-4 text-indigo-500 shrink-0" />
                <span className="truncate">{t('navbar.drawerTips', 'Tips Pakaian & Suhu 2°C - 10°C')}</span>
              </button>

              {onOpenArticles && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenArticles();
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#0996f5] hover:bg-[#EAF6FF]/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <BookOpen className="w-4 h-4 text-[#0996f5] shrink-0" />
                    <span className="truncate">{t('navbar.drawerArticles', 'Artikel Riset & Ensiklopedia Bromo')}</span>
                  </span>
                  <span className="text-[10px] bg-[#0996f5]/12 text-[#0996f5] font-bold px-2 py-0.5 rounded-md shrink-0">
                    {t('navbar.articlesCount', 'Artikel')}
                  </span>
                </button>
              )}

              {onOpenAbout && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAbout();
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-bold text-[#102a56] hover:bg-[#EAF6FF]/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate">{t('navbar.drawerAbout', 'Tentang Kami (PT Global Travel Healing)')}</span>
                  </span>
                  <span className="text-[10px] bg-slate-100 text-slate-600 font-bold px-2 py-0.5 rounded-md shrink-0">
                    {t('navbar.profileBadge', 'Profil')}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Primary Actions */}
          <div className="grid grid-cols-1 gap-2 pt-0.5">
            <a
              href="https://wa.me/6281222290318?text=Halo%20Admin%20WisataBromo.co,%20saya%20mau%20konsultasi%20trip%20Bromo"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[44px] py-2.5 px-3.5 text-xs font-bold text-[#102a56] bg-white hover:bg-[#EAF6FF] border border-[#0996f5]/30 rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <PhoneCall className="w-4 h-4 text-[#0996f5] shrink-0" />
              <span>{t('navbar.drawerWa', 'WhatsApp Admin (0812-2229-0318)')}</span>
            </a>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenBooking();
              }}
              className="w-full min-h-[44px] py-3 px-3.5 text-xs font-extrabold text-white bg-[#0996f5] hover:bg-[#0782d6] rounded-xl transition-all shadow-sm shadow-[#0996f5]/25 text-center cursor-pointer"
            >
              {t('navbar.drawerCalc', 'Buka Kalkulator & Booking Online')}
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
