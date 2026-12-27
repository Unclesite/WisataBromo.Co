import React from 'react';
import { Mail, Phone, MapPin, ShieldCheck, ExternalLink, Instagram } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import footerLogoImg from '../assets/images/wisatabromo-footer-logo.png';
import { useLanguage } from '../i18n/LanguageContext';
import { SmartImage } from './SmartImage';

export const Footer: React.FC = () => {
  const { language, t } = useLanguage();

  return (
    <footer className="bg-[#071A2B] text-white border-t border-[#0d2a45] text-xs">
      <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 py-10 sm:py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-7 sm:gap-8 lg:gap-10">
          
          {/* Brand Info */}
          <div className="space-y-3.5 text-center md:text-left flex flex-col items-center md:items-start">
            <a href="/" className="inline-block group" aria-label="WisataBromo.co - Beranda">
              <SmartImage
                src={footerLogoImg || "/wisatabromo-footer-logo.png"}
                alt="WisataBromo.co"
                className="h-11 sm:h-13 w-auto max-h-14 object-contain drop-shadow-sm transition-transform group-hover:scale-105"
              />
            </a>
            <p className="text-[#B8C6D4] leading-relaxed text-xs max-w-sm md:max-w-none">
              {t('footer.aboutText', 'Portal resmi penyedia paket tour Gunung Bromo, Open Trip & Private Trip terpercaya dengan armada Jeep 4x4 berizin resmi Taman Nasional Bromo Tengger Semeru. Dikelola oleh PT Global Travel Healing.')}
            </p>
            <div className="inline-flex items-center gap-1.5 text-white font-semibold pt-0.5 text-[11.5px]">
              <ShieldCheck className="w-4 h-4 text-[#FFF700] shrink-0" />
              <span>{t('footer.legalBadge', 'Legalitas PT Global Travel Healing · TNBTS')}</span>
            </div>
            <div className="pt-1.5 w-full flex justify-center md:justify-start">
              <PWAInstallButton variant="footer" />
            </div>
          </div>

          {/* Paket Populer */}
          <div className="space-y-3 border-t border-white/10 pt-6 md:border-t-0 md:pt-0">
            <div className="text-white font-bold text-xs tracking-wider uppercase mb-2.5 text-center md:text-left">
              {t('footer.popularPackages', 'Paket Wisata Populer')}
            </div>
            <ul className="grid grid-cols-2 md:grid-cols-1 gap-x-4 gap-y-2 text-[#B8C6D4]">
              <li>
                <a href="/paket/open-trip-malang" className="text-white/95 hover:text-[#0996F5] transition-colors block py-1 leading-snug">
                  {t('footer.openTripMalang', 'Open Trip Start Malang')}
                </a>
              </li>
              <li>
                <a href="/paket/open-trip-surabaya" className="text-white/95 hover:text-[#0996F5] transition-colors block py-1 leading-snug">
                  {t('footer.openTripSurabaya', 'Open Trip Start Surabaya')}
                </a>
              </li>
              <li>
                <a href="/paket/private-jeep-malang" className="text-white/95 hover:text-[#0996F5] transition-colors block py-1 leading-snug">
                  {t('footer.privateTripMalang', 'Private Trip Malang & Batu')}
                </a>
              </li>
              <li>
                <a href="/paket/private-jeep-surabaya" className="text-white/95 hover:text-[#0996F5] transition-colors block py-1 leading-snug">
                  {t('footer.privateTripSurabaya', 'Private Trip Surabaya (Airport)')}
                </a>
              </li>
              <li>
                <a 
                  href="/picnic" 
                  onClick={(e) => {
                    e.preventDefault();
                    if (window.location.pathname !== '/picnic') {
                      window.history.pushState({}, '', '/picnic');
                    }
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }}
                  className="text-white/95 hover:text-[#0996F5] transition-colors block py-1 leading-snug"
                >
                  {t('footer.picnicExperience', 'Bromo Picnic Experience')}
                </a>
              </li>
              <li>
                <a href="/paket/sewa-trail-sukapura" className="text-white/95 hover:text-[#0996F5] transition-colors block py-1 leading-snug">
                  {t('footer.trailRental', 'Trail Bike Rental Sukapura')}
                </a>
              </li>
              <li className="col-span-2 md:col-span-1 pt-2.5 mt-1 border-t border-white/10 flex flex-wrap md:flex-col items-center md:items-start justify-center gap-x-5 gap-y-2">
                <a href="/tentang-kami" className="text-white hover:text-[#FFF700] transition-colors py-0.5 font-semibold whitespace-nowrap">
                  {t('navbar.aboutUs', 'Tentang Kami & Legalitas')}
                </a>
                <a href="/artikel" className="text-[#FFF700] font-bold hover:underline transition-colors py-0.5 whitespace-nowrap">
                  {t('navbar.articles', 'Artikel & Budaya')}
                </a>
              </li>
            </ul>
          </div>

          {/* Rute & Jalur Masuk */}
          <div className="space-y-3 border-t border-white/10 pt-6 md:border-t-0 md:pt-0">
            <div className="text-white font-bold text-xs tracking-wider uppercase mb-2.5 text-center md:text-left">
              {t('footer.gatesTitle', 'Pintu Gerbang TNBTS')}
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-2.5 text-[#B8C6D4]">
              <li className="rounded-xl bg-white/[0.04] md:bg-transparent p-3 md:p-0 border border-white/[0.06] md:border-0">
                <div className="text-white font-semibold">Sukapura (Probolinggo)</div>
                <div className="text-[#B8C6D4] mt-0.5 leading-snug">{t('footer.sukapuraDesc', 'Pintu utama hotel & Cemorolawang')}</div>
              </li>
              <li className="rounded-xl bg-white/[0.04] md:bg-transparent p-3 md:p-0 border border-white/[0.06] md:border-0">
                <div className="text-white font-semibold">Tosari (Pasuruan)</div>
                <div className="text-[#B8C6D4] mt-0.5 leading-snug">{t('footer.tosariDesc', 'Akses tercepat ke Penanjakan 1')}</div>
              </li>
              <li className="rounded-xl bg-white/[0.04] md:bg-transparent p-3 md:p-0 border border-white/[0.06] md:border-0">
                <div className="text-white font-semibold">Gubugklakah (Malang)</div>
                <div className="text-[#B8C6D4] mt-0.5 leading-snug">{t('footer.gubugklakahDesc', 'Rute Jemplang & Savana apel')}</div>
              </li>
              <li className="rounded-xl bg-white/[0.04] md:bg-transparent p-3 md:p-0 border border-white/[0.06] md:border-0">
                <div className="text-white font-semibold">{t('footer.batuLabel', 'Kota Batu')}</div>
                <div className="text-[#B8C6D4] mt-0.5 leading-snug">{t('footer.batuDesc', 'Penjemputan villa & resort keluarga')}</div>
              </li>
            </ul>
          </div>

          {/* Kontak & Alamat Resmi with Google Maps Link */}
          <div className="space-y-3.5 border-t border-white/10 pt-6 md:border-t-0 md:pt-0">
            <div className="text-white font-bold text-xs tracking-wider uppercase mb-2.5 text-center md:text-left">
              {t('footer.contactOfficial', 'Customer Support & Basecamp')}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-3">
              <a
                href="mailto:cs@wisatabromo.co"
                className="flex items-start gap-2.5 p-2.5 md:p-0 rounded-xl bg-white/[0.04] md:bg-transparent border border-white/[0.06] md:border-0 hover:bg-white/[0.08] md:hover:bg-transparent transition-colors group"
              >
                <Mail className="w-4 h-4 text-[#FFF700] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-white font-mono font-semibold group-hover:underline truncate">
                    cs@wisatabromo.co
                  </div>
                  <div className="text-[11px] text-white/70">{t('footer.emailSub', 'Layanan email resmi 24/7')}</div>
                </div>
              </a>

              <a
                href="https://wa.me/6281222290318"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2.5 p-2.5 md:p-0 rounded-xl bg-white/[0.04] md:bg-transparent border border-white/[0.06] md:border-0 hover:bg-white/[0.08] md:hover:bg-transparent transition-colors group"
              >
                <Phone className="w-4 h-4 text-[#FFF700] shrink-0 mt-0.5" />
                <div>
                  <div className="text-white font-mono font-semibold group-hover:underline">
                    +62 812 2229 0318
                  </div>
                  <div className="text-[11px] text-white/70">{t('footer.phoneSub', 'Hotline WhatsApp Reservasi')}</div>
                </div>
              </a>

              <a
                href="https://www.instagram.com/wisatabromo.co"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2.5 p-2.5 md:p-0 rounded-xl bg-white/[0.04] md:bg-transparent border border-white/[0.06] md:border-0 hover:bg-white/[0.08] md:hover:bg-transparent transition-colors group sm:col-span-2 md:col-span-1"
              >
                <Instagram className="w-4 h-4 text-[#FFF700] shrink-0 mt-0.5" />
                <div>
                  <div className="text-white font-semibold group-hover:underline">
                    @wisatabromo.co
                  </div>
                  <div className="text-[11px] text-white/70">{t('footer.instagramSub', 'Update visual & promo terbaru')}</div>
                </div>
              </a>
            </div>

            <div className="flex items-start gap-2.5 pt-1 text-[11px] text-white/85 leading-relaxed">
              <MapPin className="w-4 h-4 text-[#FFF700] shrink-0 mt-0.5" />
              <div className="space-y-1.5 w-full">
                <div>
                  <strong className="text-white">{t('footer.basecampMalang', 'Basecamp Malang:')}</strong>{' '}
                  {t('footer.malangAddr', 'Jalan Raya Gubugklakah no 147, Malang')}
                </div>
                <div>
                  <strong className="text-white">{t('footer.basecampProbolinggo', 'Basecamp Probolinggo:')}</strong>{' '}
                  {t('footer.probolinggoAddr', 'Jalan Pasar Sayur no 43, Sukapura')}
                </div>
                <div className="pt-2">
                  <a
                    href="https://maps.app.goo.gl/s2RnoqJqDLtZSEvP7"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white hover:bg-[#EAF6FF] text-[#071A2B] rounded-xl font-bold text-[11.5px] transition-colors shadow-xs min-h-[40px]"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#0996F5]" />
                    <span>{t('footer.gmapsButton', 'Google Maps Basecamp')}</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bar — Zero Overflow & Clean Wrapping on Mobile */}
        <div className="mt-8 sm:mt-12 pt-5 border-t border-white/10 flex flex-col-reverse sm:flex-row items-center justify-between gap-4 text-[#B8C6D4] text-[11px] text-center sm:text-left">
          <div className="leading-relaxed">
            © 2019 - 2026 <span className="text-white font-semibold">wisatabromo.co</span>. {t('footer.copyright', 'Seluruh Hak Cipta Dilindungi Undang-Undang.')}
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-3 gap-y-2 text-[#B8C6D4]">
            <a href="#tips-dan-panduan" className="hover:text-white hover:underline whitespace-nowrap">{t('footer.termsOfService', 'Ketentuan Layanan')}</a>
            <span aria-hidden="true" className="text-white/25">·</span>
            <a href="#budaya-tengger" className="hover:text-white hover:underline whitespace-nowrap">{t('footer.tenggerGuide', 'Panduan Suku Tengger')}</a>
            <span aria-hidden="true" className="text-white/25">·</span>
            <a href="https://maps.app.goo.gl/s2RnoqJqDLtZSEvP7" target="_blank" rel="noopener noreferrer" className="hover:text-white inline-flex items-center gap-1 whitespace-nowrap">
              <span>Google Maps</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
            <span aria-hidden="true" className="text-white/25">·</span>
            <a
              href="/kwitansi"
              onClick={(e) => {
                e.preventDefault();
                if (window.location.pathname !== '/kwitansi') {
                  window.history.pushState({}, '', '/kwitansi');
                }
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className="hover:text-[#FFF700] text-white/90 font-semibold whitespace-nowrap"
            >
              <span>Kwitansi</span>
            </a>
            <span aria-hidden="true" className="text-white/25">·</span>
            <a href="#admin" className="hover:text-[#FFF700] text-white/90 font-semibold whitespace-nowrap">
              <span>{t('footer.adminPortal', 'Admin Portal')}</span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};
