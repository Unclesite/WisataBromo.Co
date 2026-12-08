import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Mountain } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { getLocalizedSlide } from '../i18n/sliderTranslations';

import header01Desktop from '../assets/images/header-hd/header_01_desktop.webp';
import header01Mobile from '../assets/images/header-hd/header_01_mobile.webp';
import header02Desktop from '../assets/images/header-hd/header_02_desktop.webp';
import header02Mobile from '../assets/images/header-hd/header_02_mobile.webp';
import header03Desktop from '../assets/images/header-hd/header_03_desktop.webp';
import header03Mobile from '../assets/images/header-hd/header_03_mobile.webp';
import header04Desktop from '../assets/images/header-hd/header_04_desktop.webp';
import header04Mobile from '../assets/images/header-hd/header_04_mobile.webp';
import header05Desktop from '../assets/images/header-hd/header_05_desktop.webp';
import header05Mobile from '../assets/images/header-hd/header_05_mobile.webp';
import header06Desktop from '../assets/images/header-hd/header_06_desktop.webp';
import header06Mobile from '../assets/images/header-hd/header_06_mobile.webp';
import header07Desktop from '../assets/images/header-hd/header_07_desktop.webp';
import header07Mobile from '../assets/images/header-hd/header_07_mobile.webp';
import header08Desktop from '../assets/images/header-hd/header_08_desktop.webp';
import header08Mobile from '../assets/images/header-hd/header_08_mobile.webp';
import header09Desktop from '../assets/images/header-hd/header_09_desktop.webp';
import header09Mobile from '../assets/images/header-hd/header_09_mobile.webp';
import header10Desktop from '../assets/images/header-hd/header_10_desktop.webp';
import header10Mobile from '../assets/images/header-hd/header_10_mobile.webp';
import header11Desktop from '../assets/images/header-hd/header_11_desktop.webp';
import header11Mobile from '../assets/images/header-hd/header_11_mobile.webp';
import header12Desktop from '../assets/images/header-hd/header_12_desktop.webp';
import header12Mobile from '../assets/images/header-hd/header_12_mobile.webp';
import header13Desktop from '../assets/images/header-hd/header_13_desktop.webp';
import header13Mobile from '../assets/images/header-hd/header_13_mobile.webp';
import header14Desktop from '../assets/images/header-hd/header_14_desktop.webp';
import header14Mobile from '../assets/images/header-hd/header_14_mobile.webp';
import header15Desktop from '../assets/images/header-hd/header_15_desktop.webp';
import header15Mobile from '../assets/images/header-hd/header_15_mobile.webp';
import header16Desktop from '../assets/images/header-hd/header_16_desktop.webp';
import header16Mobile from '../assets/images/header-hd/header_16_mobile.webp';
import header17Desktop from '../assets/images/header-hd/header_17_desktop.webp';
import header17Mobile from '../assets/images/header-hd/header_17_mobile.webp';
import header18Desktop from '../assets/images/header-hd/header_18_desktop.webp';
import header18Mobile from '../assets/images/header-hd/header_18_mobile.webp';
import header19Desktop from '../assets/images/header-hd/header_19_desktop.webp';
import header19Mobile from '../assets/images/header-hd/header_19_mobile.webp';
import header20Desktop from '../assets/images/header-hd/header_20_desktop.webp';
import header20Mobile from '../assets/images/header-hd/header_20_mobile.webp';
import header21Desktop from '../assets/images/header-hd/header_21_desktop.webp';
import header21Mobile from '../assets/images/header-hd/header_21_mobile.webp';
import header22Desktop from '../assets/images/header-hd/header_22_desktop.webp';
import header22Mobile from '../assets/images/header-hd/header_22_mobile.webp';
import header23Desktop from '../assets/images/header-hd/header_23_desktop.webp';
import header23Mobile from '../assets/images/header-hd/header_23_mobile.webp';

export interface SlideItem {
  id: string;
  title: string;
  subtitle: string;
  locationTag: string;
  elevation: string;
  highlightLabel: string;
  imageUrl: string;
  mobileImageUrl?: string;
  description: string;
}

export const DEFAULT_SLIDES: SlideItem[] = [
  {
    id: 'slide-633b7b65',
    title: 'Cakrawala Megah Kaldera Bromo Tengger',
    subtitle: 'Perspektif luas lanskap pegunungan vulkanis yang memukau di bawah langit cerah pegunungan.',
    locationTag: 'Kaldera Bromo Tengger',
    elevation: '2.329 mdpl',
    highlightLabel: 'Panorama Unggulan Bromo',
    imageUrl: header01Desktop,
    mobileImageUrl: header01Mobile,
    description: 'Panorama luas yang memperlihatkan keasrian alam pegunungan Tengger dengan perbukitan vulkanik dan kaldera pasir yang membentang mempesona.'
  },
  {
    id: 'slide-2f94bb9e',
    title: 'Eksotisme Pasir Berbisik & Kerucut Batok',
    subtitle: 'Hamparan lautan pasir purba membentang mengelilingi relief kerucut Gunung Batok nan legendaris.',
    locationTag: 'Segara Wedhi & Batok',
    elevation: '2.100 mdpl',
    highlightLabel: 'Lautan Pasir Ikonik',
    imageUrl: header02Desktop,
    mobileImageUrl: header02Mobile,
    description: 'Hamparan pasir vulkanik luas berbisik ditiup angin sejuk, dikelilingi dinding tebing purba kaldera Bromo.'
  },
  {
    id: 'slide-51c89c20',
    title: 'Sunrise Emas Menghangatkan Kaldera Tengger',
    subtitle: 'Momen magis mentari terbit menyinari puncak Semeru, Batok, dan kawah aktif Bromo.',
    locationTag: 'Penanjakan & Kingkong Hill',
    elevation: '2.770 mdpl',
    highlightLabel: 'Golden Hour Sunrise',
    imageUrl: header03Desktop,
    mobileImageUrl: header03Mobile,
    description: 'Gradasi warna fajar spektakuler yang diakui dunia sebagai salah satu momen matahari terbit paling memukau di Indonesia.'
  },
  {
    id: 'slide-5db1f48e',
    title: 'Konvoi Jeep Land Cruiser 4x4 di Lautan Pasir',
    subtitle: 'Ikon petualangan off-road melintasi padang pasir vulkanik menuju spot terbaik kaldera.',
    locationTag: 'Lautan Pasir Bromo',
    elevation: '2.150 mdpl',
    highlightLabel: 'Off-Road 4x4 Adventure',
    imageUrl: header04Desktop,
    mobileImageUrl: header04Mobile,
    description: 'Sensasi meluncur bersama armada Jeep Toyota Land Cruiser legendaris melintasi jalur off-road kaldera Tengger.'
  },
  {
    id: 'slide-mystical-temple',
    title: 'Seruni Point: Gardu Pandang Megah di Kaldera',
    subtitle: 'Destinasi wisata panorama spektakuler dengan arsitektur 4 pilar megah di kawasan Bromo.',
    locationTag: 'Seruni Point Bromo',
    elevation: '2.400 mdpl',
    highlightLabel: 'Panorama Seruni Point',
    imageUrl: header05Desktop,
    mobileImageUrl: header05Mobile,
    description: 'Gardu pandang ikonik dengan pemandangan menakjubkan menghadap langsung ke arah kawah aktif dan lautan pasir Bromo.'
  },
  {
    id: 'slide-362a1c07',
    title: 'Dinding Tebing Megah Widodaren',
    subtitle: 'Formasi tebing batu purba nan menjulang tinggi menjadi latar foto favorit para petualang.',
    locationTag: 'Tebing Widodaren Bromo',
    elevation: '2.250 mdpl',
    highlightLabel: 'Spot Foto Widodaren',
    imageUrl: header06Desktop,
    mobileImageUrl: header06Mobile,
    description: 'Pahatan alam dinding batu cadas Widodaren memberikan kesan gagah dan dramatis di setiap sudut pemotretan.'
  },
  {
    id: 'slide-f47cb8b6',
    title: 'Panorama Spektakuler Lembah Kaldera Purba',
    subtitle: 'Pemandangan tak berbatas menyajikan harmoni alam pegunungan Jawa Timur nan memesona.',
    locationTag: 'Seruni Point & Dingklik',
    elevation: '2.600 mdpl',
    highlightLabel: 'Lanskap Kaldera Luas',
    imageUrl: header07Desktop,
    mobileImageUrl: header07Mobile,
    description: 'Pandangan 360 derajat membentang ke seluruh penjuru kaldera, mengabadikan keagungan alam semesta.'
  },
  {
    id: 'slide-236c626a',
    title: 'Petualangan Eksplorasi Bromo Bersama Sahabat',
    subtitle: 'Abadikan momen kebersamaan tak terlupakan di atas kap jeep berlatar kaldera luas.',
    locationTag: 'Bukit Cinta Bromo',
    elevation: '2.680 mdpl',
    highlightLabel: 'Momen Foto Favorit',
    imageUrl: header08Desktop,
    mobileImageUrl: header08Mobile,
    description: 'Dokumentasi eksklusif gaya hidup petualang bersama fotografer profesional berlatar belakang matahari fajar.'
  },
  {
    id: 'slide-65fbd49c',
    title: 'Jejak Langkah Menuju Bibir Kawah Bromo',
    subtitle: 'Mendaki tangga kawah vulkanis untuk menyaksikan gemuruh kepulan asap belerang bumi.',
    locationTag: 'Kawah Aktif Bromo',
    elevation: '2.329 mdpl',
    highlightLabel: 'Eksplorasi Kawah Aktif',
    imageUrl: header09Desktop,
    mobileImageUrl: header09Mobile,
    description: 'Pengalaman tak tertandingi menatap langsung ke dalam kawah bergemuruh dengan aroma belerang alami khas gunung berapi.'
  },
  {
    id: 'slide-vintage-4x4',
    title: 'Klasik & Gagah: Jeep Hardtop 4x4 di Savana Hijau',
    subtitle: 'Perpaduan ketangguhan armada klasik 4x4 dengan hamparan rumput hijau bukit savana.',
    locationTag: 'Lembah Savana Watangan',
    elevation: '2.150 mdpl',
    highlightLabel: 'Vintage 4x4 Savana',
    imageUrl: header10Desktop,
    mobileImageUrl: header10Mobile,
    description: 'Keanggunan unit Land Cruiser FJ40 klasik di tengah padang rumput hijau perbukitan Teletubbies Bromo.'
  },
  {
    id: 'slide-81a01754',
    title: 'Kehangatan Budaya & Tradisi Masyarakat Tengger',
    subtitle: 'Kearifan lokal suku Tengger bersarung khas yang ramah menyambut setiap wisatawan.',
    locationTag: 'Desa Wisata Tengger',
    elevation: '2.000 mdpl',
    highlightLabel: 'Kearifan Lokal Tengger',
    imageUrl: header11Desktop,
    mobileImageUrl: header11Mobile,
    description: 'Mengenal nilai-nilai luhur dan keramahan warga asli penjaga kelestarian Gunung Suci Bromo.'
  },
  {
    id: 'slide-family-picnic',
    title: 'Picnic Experience: Momen Hangat di Kaki Bromo',
    subtitle: 'Santap hidangan hangat dengan setup meja estetik & butler service di tengah keasrian alam.',
    locationTag: 'Lembah Widodaren',
    elevation: '2.180 mdpl',
    highlightLabel: 'Picnic Experience VIP',
    imageUrl: header12Desktop,
    mobileImageUrl: header12Mobile,
    description: 'Layanan piknik sarapan mewah bergaya bohemian dengan menu lezat, kopi panas, dan udara pegunungan yang segar.'
  },
  {
    id: 'slide-9ff4f27d',
    title: 'Gradasi Sunset Menawan di Balik Gunung Batok',
    subtitle: 'Cahaya senja yang menenangkan saat langit kaldera berubah menjadi lembayung keemasan.',
    locationTag: 'Mentigen & Pasir Berbisik',
    elevation: '2.200 mdpl',
    highlightLabel: 'Sunset Magis Kaldera',
    imageUrl: header13Desktop,
    mobileImageUrl: header13Mobile,
    description: 'Suasana syahdu dan tenang saat mentari mulai tenggelam di balik dinding kaldera purba Bromo Tengger.'
  },
  {
    id: 'slide-jeep-expedition',
    title: 'Ekspedisi Grup & Gathering Seru di Kaldera',
    subtitle: 'Pilihan terbaik untuk corporate outing, trip keluarga besar, maupun private adventure.',
    locationTag: 'Blok Savana & Pasir Berbisik',
    elevation: '2.150 mdpl',
    highlightLabel: 'Ekspedisi & Gathering',
    imageUrl: header14Desktop,
    mobileImageUrl: header14Mobile,
    description: 'Keseruan jelajah alam bersama puluhan rombongan jeep dengan koordinasi profesional tim WisataBromo.co.'
  },
  {
    id: 'slide-baweantrip',
    title: 'Lautan Awan Menutupi Kaldera Seperti Permadani',
    subtitle: 'Kerapatan samudera awan putih tebal yang memanjakan mata di pagi hari yang cerah.',
    locationTag: 'Spot Sunrise Kingkong Hill',
    elevation: '2.650 mdpl',
    highlightLabel: 'Samudera Di Atas Awan',
    imageUrl: header15Desktop,
    mobileImageUrl: header15Mobile,
    description: 'Sensasi melayang di atas awan saat gumpalan kabut putih fajar menenggelamkan dasar kaldera 5.250 hektar.'
  },
  {
    id: 'slide-3760fd9b',
    title: 'Pesona Siluet Kuda & Penunggang di Pagi Buta',
    subtitle: 'Nuansa puitis tradisi berkuda masyarakat lokal menembus dinginnya kabut fajar Bromo.',
    locationTag: 'Jalur Lautan Pasir Bromo',
    elevation: '2.150 mdpl',
    highlightLabel: 'Kuda Bromo Legendaris',
    imageUrl: header16Desktop,
    mobileImageUrl: header16Mobile,
    description: 'Siluet penunggang kuda suku Tengger berselimut sarung rajut di tengah lautan pasir yang berkabut magis.'
  },
  {
    id: 'slide-1791386575556',
    title: 'Eksotisme Segara Wedhi di Bawah Tebing Purba',
    subtitle: 'Relief pasir vulkanik berbisik yang luas membentang di dasar kaldera sakral Bromo Tengger.',
    locationTag: 'Segara Wedhi & Lautan Pasir',
    elevation: '2.100 mdpl',
    highlightLabel: 'Segara Wedhi Purba',
    imageUrl: header17Desktop,
    mobileImageUrl: header17Mobile,
    description: 'Keheningan megah lautan pasir hitam vulkanis seluas ribuan hektar yang menjadi saksi bisu upacara adat Yadnya Kasada.'
  },
  {
    id: 'slide-1791387293923',
    title: 'Harmoni Lembah Kaldera & Puncak Gunung Batok',
    subtitle: 'Komposisi alam sempurna antara dinding tebing kaldera, lembah hijau, dan kerucut Batok.',
    locationTag: 'Lembah Kaldera Tengger',
    elevation: '2.250 mdpl',
    highlightLabel: 'Harmoni Batok & Lembah',
    imageUrl: header18Desktop,
    mobileImageUrl: header18Mobile,
    description: 'Kombinasi eksotis bukit hijau dan relief kaldera yang memukau dipandang dari berbagai sudut pandang terbaik Bromo.'
  },
  {
    id: 'slide-lightroom-panorama',
    title: 'Kemegahan Lanskap Fajar Bromo Beresolusi Tinggi',
    subtitle: 'Gradasi cahaya mentari terbit menyibak selimut kabut putih yang memeluk lereng-lereng vulkanik.',
    locationTag: 'Viewpoint Kingkong Hill & Penanjakan',
    elevation: '2.700 mdpl',
    highlightLabel: 'Panorama High-Definition',
    imageUrl: header19Desktop,
    mobileImageUrl: header19Mobile,
    description: 'Pemandangan spektakuler kaldera Bromo secara menyeluruh dengan ketajaman warna alam fajar yang tiada duanya.'
  },
  {
    id: 'slide-dbbd6620',
    title: 'Tebing Megah Widodaren & Savana Kaldera',
    subtitle: 'Pesona bentang dinding batuan purba Widodaren yang menjulang anggun di tepi padang rumput savana.',
    locationTag: 'Dinding Tebing Widodaren',
    elevation: '2.180 mdpl',
    highlightLabel: 'Widodaren Majestic Cliff',
    imageUrl: header20Desktop,
    mobileImageUrl: header20Mobile,
    description: 'Dinding tebing purba kaldera dengan relief vertikal dramatis yang menjadi latar foto favorit para petualang sejati.'
  },
  {
    id: 'slide-crater-steam-plume',
    title: 'Gemuruh Kepulan Asap Dramatis Kawah Vulkanik',
    subtitle: 'Dinamika hembusan uap putih belerang dari jantung magma aktif kaldera Bromo.',
    locationTag: 'Bibir Kawah Aktif Bromo',
    elevation: '2.329 mdpl',
    highlightLabel: 'Kawah Vulkanik Aktif',
    imageUrl: header21Desktop,
    mobileImageUrl: header21Mobile,
    description: 'Menyaksikan langsung tenaga alam bumi yang aktif dengan kepulan asap vulkanis membubung tinggi ke angkasa biru.'
  },
  {
    id: 'slide-horizon-9c2881fa',
    title: 'Cakrawala Lembayung Fajar di Atas Lautan Pasir',
    subtitle: 'Pergantian malam menuju fajar menyuguhkan garis cakrawala ungu keemasan yang menenangkan jiwa.',
    locationTag: 'Cakrawala Lautan Pasir Bromo',
    elevation: '2.150 mdpl',
    highlightLabel: 'Cakrawala Fajar Emas',
    imageUrl: header22Desktop,
    mobileImageUrl: header22Mobile,
    description: 'Pesona tenang mentari pagi saat perlahan memancarkan sinar hangat pertama di atas pasir vulkanik kaldera.'
  },
  {
    id: 'slide-golden-sunrise-shrine',
    title: 'Seruni Point Berselimut Kabut Pagi Emas',
    subtitle: 'Keindahan panorama gardu pandang Seruni Point di tengah lautan pasir dengan latar sinar fajar keemasan.',
    locationTag: 'Seruni Point Tengger',
    elevation: '2.400 mdpl',
    highlightLabel: 'Panorama Seruni Point',
    imageUrl: header23Desktop,
    mobileImageUrl: header23Mobile,
    description: 'Spot panorama terfavorit para wisatawan untuk menikmati keindahan fajar dan lanskap kaldera Bromo dari ketinggian.'
  }
];

export interface BromoHeroSliderProps {
  onOpenBooking?: () => void;
  onExplorePackages?: () => void;
  slides?: SlideItem[];
  photos?: (string | { id?: string; url?: string; title?: string; imageUrl?: string })[];
  images?: string[];
}

export const BromoHeroSlider: React.FC<BromoHeroSliderProps> = ({ 
  onOpenBooking, 
  onExplorePackages,
  slides,
  photos,
  images
}) => {
  const { language, t } = useLanguage();
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isAutoPlay] = useState(true);
  const [adjacentReady, setAdjacentReady] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  // 1. Defensively resolve slides/photos array with guaranteed fallback
  const rawSlides: SlideItem[] = useMemo(() => {
    if (Array.isArray(slides) && slides.length > 0) {
      return slides.filter((s): s is SlideItem => Boolean(s && typeof s === 'object'));
    }
    if (Array.isArray(photos) && photos.length > 0) {
      return photos.filter(Boolean).map((p, idx) => ({
        id: typeof p === 'object' && p?.id ? p.id : `photo-${idx}`,
        title: typeof p === 'object' && p?.title ? p.title : 'Cakrawala Megah Kaldera Bromo',
        subtitle: 'Perspektif lanskap pegunungan vulkanis yang memukau.',
        locationTag: 'Taman Nasional Bromo Tengger Semeru',
        elevation: '2.329 mdpl',
        highlightLabel: 'Panorama Eksklusif Bromo',
        imageUrl: typeof p === 'string' ? p : (p?.imageUrl || p?.url || ''),
        description: 'Panorama keindahan alam kaldera pegunungan Tengger.'
      }));
    }
    if (Array.isArray(images) && images.length > 0) {
      return images.filter(Boolean).map((img, idx) => ({
        id: `img-${idx}`,
        title: 'Panorama Indah Bromo',
        subtitle: 'Bentang alam eksotis Gunung Bromo.',
        locationTag: 'Kaldera Bromo Tengger',
        elevation: '2.329 mdpl',
        highlightLabel: 'Highlight Bromo',
        imageUrl: typeof img === 'string' ? img : '',
        description: 'Lanskap vulkanis spektakuler.'
      }));
    }
    if (Array.isArray(DEFAULT_SLIDES) && DEFAULT_SLIDES.length > 0) {
      return DEFAULT_SLIDES.filter(Boolean);
    }
    return [];
  }, [slides, photos, images]);

  // Localize each slide according to currently selected language (ID, EN, ZH)
  const safeSlides: SlideItem[] = useMemo(() => {
    return rawSlides.map((slide) => getLocalizedSlide(slide, language));
  }, [rawSlides, language]);

  const slidesCount = safeSlides.length;

  // Allow adjacent slides to preload shortly after initial mount if onLoad hasn't fired yet
  useEffect(() => {
    if (adjacentReady) return;
    const fallbackTimer = setTimeout(() => setAdjacentReady(true), 700);
    return () => clearTimeout(fallbackTimer);
  }, [adjacentReady]);

  useEffect(() => {
    if (!isAutoPlay || slidesCount <= 1) return;
    const timer = setInterval(() => {
      setAdjacentReady(true);
      setCurrentIdx((prev) => (prev + 1) % slidesCount);
    }, 6000);
    return () => clearInterval(timer);
  }, [isAutoPlay, slidesCount]);

  // Fallback UI if photos or slides data is empty or not ready
  if (!safeSlides || safeSlides.length === 0) {
    return (
      <div className="relative w-full overflow-hidden bg-[#071A2B] text-white min-h-[260px] sm:min-h-[420px] flex items-center justify-center p-6 text-center select-none">
        <div className="max-w-md mx-auto space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-white/10 flex items-center justify-center mx-auto text-[#0996f5]">
            <Mountain className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-xl font-black text-white">WisataBromo.co</h3>
            <p className="text-sm text-slate-300 mt-1">
              Data foto panorama sedang dipersiapkan. Silakan muat ulang halaman jika foto belum tampil.
            </p>
          </div>
          <div className="pt-2 flex flex-wrap justify-center gap-2.5">
            {onOpenBooking && (
              <button
                type="button"
                onClick={onOpenBooking}
                className="px-5 py-2.5 bg-[#0996f5] hover:bg-[#0782d6] text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-lg"
              >
                {t('heroSlider.bookTrip', 'Reservasi Trip')}
              </button>
            )}
            {onExplorePackages && (
              <button
                type="button"
                onClick={onExplorePackages}
                className="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                {t('heroSlider.viewPackages', 'Lihat Paket Wisata')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Safe Index accessor
  const safeIdx = (currentIdx >= 0 && currentIdx < slidesCount) ? currentIdx : 0;
  const currentSlide = safeSlides[safeIdx] || safeSlides[0];

  const prevSlide = () => {
    setAdjacentReady(true);
    setCurrentIdx((prev) => (prev === 0 ? slidesCount - 1 : prev - 1));
  };

  const nextSlide = () => {
    setAdjacentReady(true);
    setCurrentIdx((prev) => (prev + 1) % slidesCount);
  };

  // Touch Swipe Handlers for mobile
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (!touchStartX.current || !touchEndX.current) return;
    const diff = touchStartX.current - touchEndX.current;
    if (diff > 50) {
      nextSlide();
    } else if (diff < -50) {
      prevSlide();
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  return (
    <div 
      className="relative w-full overflow-hidden bg-[#071A2B] text-white select-none"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* 1. Full Bleed Background Imagery: Exact 3:2 on mobile to match 1200x800 Retina HD WebP with zero zoom blur */}
      <div className="relative w-full aspect-[3/2] min-h-[240px] sm:aspect-auto sm:h-[420px] md:h-[520px] lg:h-[600px] flex items-center justify-center overflow-hidden">
        {safeSlides.map((slide, idx) => {
          const isActive = idx === safeIdx;
          const isAdjacent =
            idx === ((safeIdx + 1) % slidesCount) ||
            idx === ((safeIdx - 1 + slidesCount) % slidesCount);

          // LCP-first windowing: render active slide immediately, then mount adjacent buffers once active finishes loading
          const shouldRender = isActive || (adjacentReady && isAdjacent);
          if (!shouldRender) return null;

          const isFirstSlide = idx === 0;

          return (
            <div
              key={slide.id || `slide-${idx}`}
              className={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
                isActive ? 'opacity-100 z-0' : 'opacity-0 -z-10 pointer-events-none'
              }`}
            >
              <picture className="block w-full h-full">
                {slide.mobileImageUrl && (
                  <source
                    media="(max-width: 639px)"
                    srcSet={slide.mobileImageUrl}
                    type="image/webp"
                  />
                )}
                <img
                  src={slide.imageUrl}
                  alt={slide.title || 'Panorama Bromo'}
                  width={1200}
                  height={800}
                  className="w-full h-full object-cover object-center select-none"
                  loading={isActive ? 'eager' : 'lazy'}
                  decoding={isFirstSlide ? 'sync' : 'async'}
                  fetchPriority={isFirstSlide ? 'high' : 'low'}
                  sizes="100vw"
                  onLoad={() => {
                    if (isActive && !adjacentReady) {
                      setAdjacentReady(true);
                    }
                  }}
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    if (target.src !== header01Desktop) {
                      target.src = header01Desktop;
                    }
                  }}
                />
              </picture>
              {/* Light, clean edge gradients so the central photo remains vivid and razor-sharp */}
              <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/30 pointer-events-none" />
            </div>
          );
        })}

        {/* Elegant Contextual Location Badge & Title (Compact on mobile so scenery stays unobstructed) */}
        <div className="absolute top-2.5 sm:top-6 left-3 sm:left-8 right-3 sm:right-auto z-10 max-w-lg pointer-events-none">
          <div className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full bg-black/55 backdrop-blur-xs border border-white/20 text-white shadow-md text-[10px] sm:text-xs max-w-full">
            <Mountain className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#fff700] shrink-0" />
            <span className="font-semibold text-white/95 truncate">{currentSlide.locationTag}</span>
            <span className="text-white/40">·</span>
            <span className="text-[#fff700] font-mono font-bold text-[10px] sm:text-[11px] shrink-0">{currentSlide.elevation}</span>
          </div>
          <h2 className="text-sm sm:text-xl md:text-2xl font-black text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)] mt-1 sm:mt-1.5 tracking-tight line-clamp-1">
            {currentSlide.title}
          </h2>
        </div>

        {/* Left & Right Navigation Arrows */}
        {slidesCount > 1 && (
          <>
            <button
              type="button"
              onClick={prevSlide}
              className="absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 z-20 w-8 h-8 sm:w-12 sm:h-12 rounded-full bg-black/45 hover:bg-black/80 text-white backdrop-blur-xs border border-white/25 flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-xl hover:border-white/60"
              aria-label={t('heroSlider.prevSlide', 'Slide Sebelumnya')}
            >
              <ChevronLeft className="w-4 h-4 sm:w-6 sm:h-6" />
            </button>

            <button
              type="button"
              onClick={nextSlide}
              className="absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 z-20 w-8 h-8 sm:w-12 sm:h-12 rounded-full bg-black/45 hover:bg-black/80 text-white backdrop-blur-xs border border-white/25 flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-xl hover:border-white/60"
              aria-label={t('heroSlider.nextSlide', 'Slide Selanjutnya')}
            >
              <ChevronRight className="w-4 h-4 sm:w-6 sm:h-6" />
            </button>
          </>
        )}

      </div>
    </div>
  );
};
