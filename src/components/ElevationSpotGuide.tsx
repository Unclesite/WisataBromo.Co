import React, { useState, useMemo } from 'react';
import { Mountain, Compass, MapPin, Eye, Sparkles, Clock, Check, ArrowRight, Shield } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { ELEVATION_SPOTS_TRANSLATIONS } from '../i18n/spotsTranslations';

interface SpotDetail {
  id: string;
  name: string;
  elevation: string;
  category: 'sunrise' | 'caldera';
  bestTime: string;
  description: string;
  highlights: string[];
  tips: string;
  jeepAccess: string;
}

const SPOTS: SpotDetail[] = [
  {
    id: 'penanjakan-1',
    name: 'Puncak Penanjakan 1 (King of Sunrise)',
    elevation: '2.770 mdpl',
    category: 'sunrise',
    bestTime: '03.30 – 06.00 WIB',
    description: 'Gardu pandang tertinggi dan paling legendaris di Bromo. Menawarkan sudut pandang 180 derajat kaldera Tengger dengan latar belakang Gunung Batok, Kawah Bromo, dan erupsi asap Gunung Semeru di kejauhan.',
    highlights: ['Sudut pandang tertinggi & terluas', 'Fasilitas lengkap: toilet, musholla, warung kopi', 'Spot foto sunrise lautan awan terbaik di dunia'],
    tips: 'Datang lebih awal (sekitar pukul 03.30 WIB) untuk mengamankan posisi terdepan di pagar pembatas.',
    jeepAccess: 'Akses langsung via Jalur Tosari (Pasuruan) & Sukapura (Probolinggo).'
  },
  {
    id: 'kingkong-hill',
    name: 'Kingkong Hill (Bukit Kedaluh)',
    elevation: '2.650 mdpl',
    category: 'sunrise',
    bestTime: '04.00 – 06.00 WIB',
    description: 'Dinamakan Kingkong Hill karena tebing batu karangnya yang menyerupai wajah kingkong. Alternatif favorit jika Penanjakan 1 sedang sangat padat pengunjung.',
    highlights: ['Bentuk tebing karang dramatis', 'Sudut foto sejajar dengan garis fajar', 'Suasana sedikit lebih tenang'],
    tips: 'Jalur jalan setapak berbatu sekitar 100 meter dari area parkir jeep, siapkan senter / headlamp.',
    jeepAccess: 'Terletak tepat di bawah Penanjakan 1.'
  },
  {
    id: 'bukit-cinta',
    name: 'Bukit Cinta (Love Hill / Lemah Pasar)',
    elevation: '2.680 mdpl',
    category: 'sunrise',
    bestTime: '04.15 – 06.00 WIB',
    description: 'Spot romantis dengan monumen bertuliskan "Love Hill Bromo". Sangat cocok untuk pasangan dan rombongan yang ingin menikmati sunrise tanpa harus trekking jauh dari parkiran jeep.',
    highlights: ['Akses sangat dekat dari parkir jeep', 'Monumen foto romantis', 'Pemandangan kawah Bromo yang jernih'],
    tips: 'Suhu di pagi hari sangat dingin, kenakan jaket gunung tebal dan sarung tangan.',
    jeepAccess: 'Berada di jalur utama menuju Penanjakan.'
  },
  {
    id: 'seruni-point',
    name: 'Seruni Point (Penanjakan 2)',
    elevation: '2.400 mdpl',
    category: 'sunrise',
    bestTime: '04.30 – 06.00 WIB',
    description: 'Gardu pandang dengan arsitektur 4 pilar megah bernuansa Kerajaan Majapahit. Terletak di atas Desa Ngadisari / Cemorolawang Sukapura.',
    highlights: ['Bangunan ikonik 4 pilar Majapahit', 'Akses mudah dari Cemorolawang', 'Pemandangan dinding tebing Widodaren yang gagah'],
    tips: 'Terdapat 256 anak tangga menuju puncak gardu pandang, bisa sewa kuda hingga pos tengah.',
    jeepAccess: 'Akses utama dari Sukapura & Ngadisari Probolinggo.'
  },
  {
    id: 'kawah-bromo',
    name: 'Kawah Aktif Bromo & Seruni Point',
    elevation: '2.329 mdpl',
    category: 'caldera',
    bestTime: '06.30 – 09.00 WIB',
    description: 'Kawah aktif vulkanik dengan tangga 250 anak tangga beton menuju bibir kawah. Di kawasan kaldera berdiri Seruni Point yang megah.',
    highlights: ['Mendengar gemuruh magma kawah aktif', 'Sensasi menaiki tangga 250 trap', 'Kemegahan panorama Seruni Point'],
    tips: 'Gunakan masker debu atau buff untuk menyaring bau belerang dan debu pasir vulkanik.',
    jeepAccess: 'Parkir jeep di Segara Wedhi (Lautan Pasir), dilanjutkan jalan kaki/sewa kuda.'
  },
  {
    id: 'tebing-widodaren',
    name: 'Lembah & Tebing Purba Widodaren',
    elevation: '2.100 mdpl',
    category: 'caldera',
    bestTime: '06.00 – 08.00 WIB',
    description: 'Tebing batu purba dengan corak tekstur vertikal yang menjulang tinggi di pinggir lautan pasir. Spot terfavorit untuk foto estetik di atas kap Jeep Land Cruiser FJ40.',
    highlights: ['Spot foto nomor 1 Jeep Hardtop', 'Latar belakang tebing batu raksasa', 'Kabut fajar yang mengalir dramatis'],
    tips: 'Minta bantuan driver/fotografer untuk mengarahkan gaya berfoto di atas ban atau kap mobil jeep.',
    jeepAccess: 'Dapat diakses langsung oleh armada Jeep 4x4.'
  },
  {
    id: 'savana-teletubbies',
    name: 'Savana Hijau & Bukit Teletubbies',
    elevation: '2.150 mdpl',
    category: 'caldera',
    bestTime: '08.00 – 11.00 WIB',
    description: 'Hamparan perbukitan hijau bergelombang yang menyerupai lembah Teletubbies. Kontras yang menyejukkan setelah menjelajahi kawah dan lautan pasir.',
    highlights: ['Hamparan rumput hijau asri', 'Spot terbaik untuk paket piknik santai', 'Banyak tanaman edelweiss & bunga liar'],
    tips: 'Musim terbaik untuk warna hijau paling segar adalah bulan Januari hingga Agustus.',
    jeepAccess: 'Terhubung langsung dari lautan pasir menuju jalur Jemplang Malang.'
  },
  {
    id: 'pasir-berbisik',
    name: 'Segara Wedhi (Lautan Pasir Berbisik)',
    elevation: '2.100 mdpl',
    category: 'caldera',
    bestTime: '08.30 – 11.00 WIB',
    description: 'Hamparan pasir vulkanik seluas 5.250 hektar. Disebut pasir berbisik karena hembusan angin fajar menciptakan gesekan pasir halus yang terdengar seperti bisikan alam.',
    highlights: ['Hamparan pasir hitam vulkanik tanpa batas', 'Lokasi syuting film legendaris "Pasir Berbisik"', 'Area bermain motor trail & kuda'],
    tips: 'Kacamata hitam (sunglasses) sangat disarankan untuk melindungi mata dari silau matahari dan butiran pasir.',
    jeepAccess: 'Jalur utama penghubung antar destinasi kaldera.'
  }
];

export const ElevationSpotGuide: React.FC = () => {
  const { language, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'all' | 'sunrise' | 'caldera'>('all');
  const [selectedSpotId, setSelectedSpotId] = useState<string>('penanjakan-1');

  const localizedSpots = useMemo(() => {
    return SPOTS.map((spot) => {
      const trans = ELEVATION_SPOTS_TRANSLATIONS[spot.id]?.[language];
      if (!trans) return spot;
      return {
        ...spot,
        name: trans.name || spot.name,
        bestTime: trans.bestTime || spot.bestTime,
        description: trans.description || spot.description,
        highlights: trans.highlights || spot.highlights,
        tips: trans.tips || spot.tips,
        jeepAccess: trans.jeepAccess || spot.jeepAccess,
      };
    });
  }, [language]);

  const filteredSpots = localizedSpots.filter((s) => (activeTab === 'all' ? true : s.category === activeTab));
  const currentSpot = localizedSpots.find((s) => s.id === selectedSpotId) || filteredSpots[0] || localizedSpots[0];

  return (
    <section id="spot-sunrise" className="py-14 sm:py-16 bg-white border-t border-slate-200 text-[#111318]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
          <div className="text-xs font-extrabold text-[#0996f5] tracking-wider mb-2 flex items-center justify-center gap-1.5 uppercase">
            <Mountain className="w-4 h-4" />
            <span>{t('elevationGuide.badge', 'PANDUAN LENGKAP KETINGGIAN & SPOT DESTINASI')}</span>
          </div>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#102a56] mb-3 text-balance">
            {t('elevationGuide.heading', 'Eksplorasi 8 Spot Ikonik Kaldera Bromo Tengger')}
          </h2>
          <p className="text-xs sm:text-base text-slate-600 leading-relaxed">
            {t('elevationGuide.subheading', 'Ketahui perbedaan 5 gardu pandang sunrise terbaik (2.400 – 2.770 mdpl) dan 4 keajaiban kaldera pasir vulkanik agar liburan Anda semakin berkesan.')}
          </p>
        </div>

        {/* Tab Filter — Framed Symmetrical Layout on Mobile (Zero Horizontal Scroll) */}
        <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-center gap-1.5 sm:gap-2 p-1.5 bg-slate-100/85 border border-slate-200/90 rounded-2xl max-w-2xl mx-auto mb-8">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`col-span-2 sm:col-span-1 w-full sm:w-auto px-3.5 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer min-h-[42px] flex items-center justify-center text-center ${
              activeTab === 'all'
                ? 'bg-[#0996f5] text-white shadow-sm shadow-[#0996f5]/20'
                : 'bg-white text-[#111318] border border-slate-200/70 hover:bg-slate-50'
            }`}
          >
            <span className="truncate">{t('elevationGuide.tabAll', 'Semua Spot (8)')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sunrise')}
            className={`w-full sm:w-auto px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer min-h-[42px] flex items-center justify-center text-center ${
              activeTab === 'sunrise'
                ? 'bg-[#0996f5] text-white shadow-sm shadow-[#0996f5]/20'
                : 'bg-white text-[#111318] border border-slate-200/70 hover:bg-slate-50'
            }`}
          >
            <span className="truncate">{t('elevationGuide.tabSunrise', 'Gardu Pandang Sunrise (4)')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('caldera')}
            className={`w-full sm:w-auto px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer min-h-[42px] flex items-center justify-center text-center ${
              activeTab === 'caldera'
                ? 'bg-[#0996f5] text-white shadow-sm shadow-[#0996f5]/20'
                : 'bg-white text-[#111318] border border-slate-200/70 hover:bg-slate-50'
            }`}
          >
            <span className="truncate">{t('elevationGuide.tabCaldera', 'Destinasi Kaldera & Pasir (4)')}</span>
          </button>
        </div>

        {/* 2-Column Interactive Visual Explorer */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Spots Selector List */}
          <div className="lg:col-span-5 space-y-2.5">
            {filteredSpots.map((spot) => {
              const isSelected = currentSpot.id === spot.id;
              return (
                <div
                  key={spot.id}
                  onClick={() => setSelectedSpotId(spot.id)}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer text-left ${
                    isSelected
                      ? 'bg-[#e5f4ff] border-[#0996f5] shadow-md shadow-[#0996f5]/10'
                      : 'bg-white border-slate-200 hover:border-[#0996f5]/50 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <h3 className={`text-sm font-extrabold ${isSelected ? 'text-[#0996f5]' : 'text-[#102a56]'}`}>
                      {spot.name}
                    </h3>
                    <span className="text-[11px] font-mono font-bold bg-white text-[#102a56] px-2 py-0.5 rounded-md border border-slate-200 shrink-0">
                      {spot.elevation}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#0996f5]" />
                      {spot.bestTime}
                    </span>
                    <span>·</span>
                    <span className="truncate">{spot.category === 'sunrise' ? t('elevationGuide.categorySunrise', 'Gardu Sunrise') : t('elevationGuide.categoryCaldera', 'Dasar Kaldera')}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Column: Active Spot Deep Dive Card */}
          <div className="lg:col-span-7 bg-[#0996f5] text-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-white/20 relative overflow-hidden">
            {/* Background glowing contour accent */}
            <div className="absolute top-0 right-0 w-80 h-80 bg-[#0996f5]/20 rounded-full blur-3xl pointer-events-none"></div>

            <div className="relative z-10 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/15">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black text-black bg-[#fff700] px-3 py-1 rounded-lg shadow-xs">
                    {currentSpot.elevation}
                  </span>
                  <span className="text-xs font-semibold text-white/90 bg-white/15 px-3 py-1 rounded-lg border border-white/20">
                    {t('elevationGuide.bestTimeLabel', 'Waktu Terbaik:')} {currentSpot.bestTime}
                  </span>
                </div>
                <span className="text-xs text-[#fff700] font-bold">{t('common.brandName', 'WisataBromo.co')} Official Guide</span>
              </div>

              <div>
                <h3 className="text-xl sm:text-2xl font-black text-white mb-2">
                  {currentSpot.name}
                </h3>
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-normal">
                  {currentSpot.description}
                </p>
              </div>

              {/* Highlights */}
              <div className="p-4 bg-white/10 rounded-2xl border border-white/15 space-y-2">
                <div className="text-xs font-bold text-[#fff700] uppercase tracking-wider">
                  {t('elevationGuide.highlightsLabel', 'Daya Tarik Utama:')}
                </div>
                <div className="space-y-1.5">
                  {Array.isArray(currentSpot.highlights) && currentSpot.highlights.map((h, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs text-slate-100">
                      <Check className="w-3.5 h-3.5 text-[#fff700] shrink-0 mt-0.5" />
                      <span>{h}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tips & Jeep Route */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 bg-white/5 rounded-xl border border-white/10">
                  <div className="font-bold text-[#fff700] mb-1">💡 {t('elevationGuide.tipsLabel', 'Tips Kunjungan:')}</div>
                  <div className="text-slate-300 text-[11px] leading-relaxed">{currentSpot.tips}</div>
                </div>
                <div className="p-3.5 bg-white/5 rounded-xl border border-white/10">
                  <div className="font-bold text-[#fff700] mb-1">🚙 {t('elevationGuide.jeepAccessLabel', 'Akses Jeep 4x4:')}</div>
                  <div className="text-slate-300 text-[11px] leading-relaxed">{currentSpot.jeepAccess}</div>
                </div>
              </div>

              {/* Quick Action */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('paket-wisata');
                    if (el) el.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-2 px-5 py-3 text-xs font-black text-black bg-[#fff700] hover:bg-yellow-300 rounded-xl transition-all shadow-md shadow-[#fff700]/30 cursor-pointer"
                >
                  <span>{t('elevationGuide.ctaButton', 'Pilih Paket yang Melewati Spot Ini')}</span>
                  <ArrowRight className="w-4 h-4 text-black" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
