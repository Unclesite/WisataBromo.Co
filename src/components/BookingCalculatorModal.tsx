import React, { useState, useEffect, useRef } from 'react';
import { TourPackage, BookingFormState } from '../types';
import { 
  X, Calendar, Users, Copy, Check, Calculator, ShieldCheck, MapPin, 
  Send, Camera, Plus, Minus, AlertCircle, Mail, Upload, FileText, 
  Download, CreditCard, Wallet, Smartphone, CheckCircle2, RefreshCw,
  Sparkles, Clock, Flame, Info, Video, CheckCheck, ArrowRight, ArrowLeft, Sun, Mountain
} from 'lucide-react';
import { generateBookingInvoicePDF } from '../utils/pdfInvoiceGenerator';
import { TOUR_PACKAGES } from '../data/packagesData';
import { 
  checkIsHighSeason, 
  calculateBromoTripSchedule, 
  HIGH_SEASON_PERIODS, 
  HIGH_SEASON_SCHOOL_HOLIDAY_NOTE,
  getOpenTripSurabayaSchedule 
} from '../utils/highSeasonCalendar';
import { 
  saveBookingToFirestore,
  BookingPayload
} from '../services/firestoreBookingService';
import { triggerBookingEmailNotification } from '../services/emailNotificationService';
import { useLanguage } from '../i18n/LanguageContext';
import { getLocalizedPackage, formatCurrencyByLang } from '../i18n/packageTranslations';
import { BOOKING_MODAL_TRANSLATIONS } from '../i18n/bookingTranslations';
import { VoucherInputSection, AppliedVoucherState } from './VoucherInputSection';

interface BookingCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  packages: TourPackage[];
  initialPackageId?: string;
}

export const BookingCalculatorModal: React.FC<BookingCalculatorModalProps> = ({
  isOpen,
  onClose,
  packages,
  initialPackageId,
}) => {
  const { language, t } = useLanguage();
  const bLabels = BOOKING_MODAL_TRANSLATIONS[language] || BOOKING_MODAL_TRANSLATIONS.id;
  const safePackages = (Array.isArray(packages) && packages.length > 0) ? packages : TOUR_PACKAGES;
  const [selectedPkgId, setSelectedPkgId] = useState<string>(
    initialPackageId || safePackages[0]?.id || 'open-trip-malang'
  );

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const defaultDateStr = tomorrow.toISOString().split('T')[0];
  const initialHighSeason = checkIsHighSeason(defaultDateStr);
  const initialDayOfWeek = tomorrow.getDay();
  const initialDayType: 'weekday' | 'weekend' | 'highseason' = initialHighSeason.isHighSeason
    ? 'highseason'
    : initialDayOfWeek === 0 || initialDayOfWeek === 6
    ? 'weekend'
    : 'weekday';

  const initialSbySchedule = getOpenTripSurabayaSchedule(defaultDateStr, initialHighSeason.isHighSeason);
  const isInitialSbyPkg = (initialPackageId || safePackages[0]?.id) === 'open-trip-surabaya';
  const initialPaxCount = isInitialSbyPkg && !initialSbySchedule.isSaturday ? 2 : 0;

  const initialSelectedPkg = safePackages.find((p) => p.id === (initialPackageId || selectedPkgId)) || safePackages[0];

  const [form, setForm] = useState<BookingFormState>({
    packageId: initialSelectedPkg?.id || 'open-trip-malang',
    startCity: initialSelectedPkg?.startCity || 'malang',
    travelDate: defaultDateStr,
    tripTimeMode: 'sunrise',
    paxCount: initialPaxCount,
    fullName: '',
    whatsappNumber: '',
    email: '',
    pickupAddress: '',
    specialNotes: '',
    includeDocumentation: true,
    photographerCount: 0,
    includeDrone: false,
    droneCount: 0,
    isHighSeason: initialHighSeason.isHighSeason,
    wnaCount: 0,
    dayType: initialDayType,
    pickupAreaExtra: 'none',
    openTripSurabayaRoute: initialSbySchedule.route,
    paymentMethod: 'bca',
    paymentProofName: '',
    paymentProofPreview: '',
  });

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedBca, setCopiedBca] = useState(false);
  const [copiedEwallet, setCopiedEwallet] = useState(false);
  const [bookingCode, setBookingCode] = useState('');
  const [bookingStep, setBookingStep] = useState<'form' | 'payment'>('form');
  const [proofUploadSuccess, setProofUploadSuccess] = useState(false);
  const [waVerifiedClicked, setWaVerifiedClicked] = useState(false);
  const [showWaRequiredWarning, setShowWaRequiredWarning] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [showHighSeasonCalendar, setShowHighSeasonCalendar] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [appliedVoucher, setAppliedVoucher] = useState<AppliedVoucherState | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modalContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen && initialPackageId) {
      const isOpenTripBatu = initialPackageId === 'open-trip-batu';
      const resolvedPkgId = isOpenTripBatu ? 'open-trip-malang' : initialPackageId;
      setSelectedPkgId(resolvedPkgId);
      const chosen = safePackages.find((p) => p.id === resolvedPkgId);
      const isSby = resolvedPkgId === 'open-trip-surabaya';
      const sbySchedule = getOpenTripSurabayaSchedule(form.travelDate, form.isHighSeason);
      const isPrivate = chosen?.category === 'private_trip' || chosen?.category === 'long_jeep';
      const isPrivateSby = resolvedPkgId === 'private-jeep-surabaya' || resolvedPkgId === 'private-surabaya';
      setForm((prev) => ({
        ...prev,
        packageId: resolvedPkgId,
        startCity: isOpenTripBatu ? 'batu' : chosen ? chosen.startCity : prev.startCity,
        openTripSurabayaRoute: sbySchedule.route,
        paxCount: isSby && !sbySchedule.isSaturday ? Math.max(2, prev.paxCount) : prev.paxCount,
        includeDrone: isPrivate ? (prev.droneCount ?? 0) > 0 : false,
        photographerCount: isPrivate && !isPrivateSby ? (prev.photographerCount ?? 0) : 0,
        droneCount: isPrivate ? (prev.droneCount ?? 0) : 0,
        tripTimeMode: isPrivate ? prev.tripTimeMode : 'sunrise',
      }));
    }
  }, [isOpen, initialPackageId]);

  useEffect(() => {
    if (!bookingCode) {
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      setBookingCode(`WB-2026-${randomSuffix}`);
    }
  }, [bookingCode]);

  useEffect(() => {
    if (isOpen && proofUploadSuccess) {
      setProofUploadSuccess(false);
      setBookingStep('form');
      setAppliedVoucher(null);
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      setBookingCode(`WB-2026-${randomSuffix}`);
    }
  }, [isOpen, proofUploadSuccess]);

  // Real-time error clearance when user edits form
  const clearFieldError = (field: string) => {
    if (formErrors[field]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleTravelDateChange = (dateVal: string) => {
    const hs = checkIsHighSeason(dateVal);
    let dayType: 'weekday' | 'weekend' | 'highseason' = 'weekday';

    if (dateVal) {
      const parts = dateVal.split('-');
      const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      const dayOfWeek = d.getDay();
      dayType = hs.isHighSeason ? 'highseason' : dayOfWeek === 0 || dayOfWeek === 6 ? 'weekend' : 'weekday';
    }

    const sbySchedule = getOpenTripSurabayaSchedule(dateVal, hs.isHighSeason);

    setForm((prev) => {
      const isSbyPkg = selectedPkgId === 'open-trip-surabaya';
      let newPax = prev.paxCount;
      if (isSbyPkg) {
        if (!sbySchedule.isSaturday) {
          newPax = Math.max(2, newPax);
        } else {
          if (newPax < 1) newPax = 1;
        }
      }

      return {
        ...prev,
        travelDate: dateVal,
        isHighSeason: hs.isHighSeason,
        dayType,
        openTripSurabayaRoute: sbySchedule.route,
        paxCount: newPax,
      };
    });
    clearFieldError('travelDate');
    clearFieldError('paxCount');
  };

  const currentPkg = safePackages.find((p) => p.id === selectedPkgId) || safePackages[0] || TOUR_PACKAGES[0];

  const isSukapura =
    form.startCity === 'sukapura' ||
    currentPkg.startCity === 'sukapura' ||
    currentPkg.id.includes('sukapura') ||
    (form.pickupAddress && form.pickupAddress.toLowerCase().includes('sukapura'));

  const isTosari =
    !isSukapura && (
      form.startCity === 'tosari' ||
      currentPkg.startCity === 'tosari' ||
      currentPkg.id.includes('tosari') ||
      (form.pickupAddress && form.pickupAddress.toLowerCase().includes('tosari'))
    );

  const isGubugklakah =
    !isSukapura && !isTosari && (
      form.startCity === 'gubugklakah' ||
      currentPkg.startCity === 'gubugklakah' ||
      currentPkg.id.includes('gubugklakah') ||
      (currentPkg.id === 'long-jeep' && form.pickupAreaExtra === 'none') ||
      (form.pickupAddress && form.pickupAddress.toLowerCase().includes('gubugklakah'))
    );

  const resolvedStartCity = isSukapura
    ? 'sukapura'
    : isTosari
    ? 'tosari'
    : isGubugklakah
    ? 'gubugklakah'
    : currentPkg.id === 'open-trip-malang'
    ? (form.startCity === 'batu' ? 'batu' : 'malang')
    : (currentPkg.startCity || form.startCity || 'malang');

  const supportsSunrisePanorama = currentPkg.category === 'private_trip' || currentPkg.category === 'long_jeep';
  const activeTripTimeMode: 'sunrise' | 'panorama' = supportsSunrisePanorama && form.tripTimeMode === 'panorama' ? 'panorama' : 'sunrise';

  const tripSchedule = calculateBromoTripSchedule(form.travelDate, {
    startCity: resolvedStartCity,
    packageId: currentPkg.id,
    pickupAddress: form.pickupAddress,
    pickupAreaExtra: form.pickupAreaExtra as 'batu' | 'malang' | 'none' | undefined,
    tripTimeMode: activeTripTimeMode,
  }, language);
  const highSeasonCheck = checkIsHighSeason(form.travelDate);
  const openTripSbyInfo = getOpenTripSurabayaSchedule(form.travelDate, form.isHighSeason);

  const getHighSeasonBaseRate = (pkgId: string, isSaturday = true): number => {
    if (pkgId === 'open-trip-malang') return 325000;
    if (pkgId === 'open-trip-surabaya') return isSaturday ? 450000 : 800000;
    if (pkgId === 'private-jeep-wonokitri' || pkgId === 'private-tosari' || pkgId.includes('wonokitri') || pkgId.includes('tosari')) return 1250000;
    if (pkgId === 'private-jeep-sukapura' || pkgId === 'private-sukapura' || pkgId.includes('sukapura')) return 1300000;
    if (pkgId === 'private-jeep-tumpang' || pkgId === 'private-tumpang' || pkgId.includes('tumpang') || pkgId.includes('gubugklakah')) return 1700000;
    if (pkgId === 'private-jeep-malang' || pkgId === 'private-malang') return 2000000;
    if (pkgId === 'private-jeep-batu' || pkgId === 'private-batu') return 2100000;
    if (pkgId === 'private-jeep-surabaya' || pkgId === 'private-surabaya') return Math.round(3100000 * 1.2);
    if (pkgId === 'long-jeep-bromo' || pkgId === 'long-jeep') return 2650000;
    if (pkgId === 'sewa-trail-sukapura') return 350000;
    if (pkgId === 'picnic-savana-bromo') return 375000;
    return 0;
  };

  // Form Validation Step 1
  const validateStep1 = (): boolean => {
    const errs: Record<string, string> = {};
    const isSbyMalang = currentPkg.id === 'open-trip-surabaya' && !openTripSbyInfo.isSaturday;

    if (isSbyMalang && form.paxCount < 2) {
      errs.paxCount = bLabels.errPaxMinSby;
    } else if (form.paxCount <= 0) {
      errs.paxCount = bLabels.errPaxRequired;
    }

    if (!form.travelDate) {
      errs.travelDate = bLabels.errTravelDateRequired;
    }

    if (!form.fullName || form.fullName.trim().length < 2) {
      errs.fullName = bLabels.errFullNameRequired;
    }

    if (!form.whatsappNumber || form.whatsappNumber.trim().length < 8) {
      errs.whatsappNumber = bLabels.errWhatsappRequired;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!form.email || !emailRegex.test(form.email.trim())) {
      errs.email = bLabels.errEmailRequired;
    }

    if (!form.pickupAddress || form.pickupAddress.trim().length < 3) {
      errs.pickupAddress = bLabels.errPickupAddressRequired;
    }

    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // Pricing Calculation
  let basePrice = 0;
  if (form.paxCount > 0) {
    if (currentPkg.id === 'open-trip-malang') {
      const isBatu = form.startCity === 'batu';
      if (form.isHighSeason) {
        basePrice = isBatu
          ? form.includeDocumentation ? 425000 : 375000
          : form.includeDocumentation ? 375000 : 325000;
      } else {
        basePrice = isBatu
          ? form.includeDocumentation ? 375000 : 325000
          : form.includeDocumentation ? 325000 : 275000;
      }
      basePrice *= form.paxCount;
    } else if (currentPkg.id === 'open-trip-surabaya') {
      const isSaturday = openTripSbyInfo.isSaturday;
      if (isSaturday) {
        // Weekend via Tosari (Sabtu Malam): Rp 400.000 / org (High Season: Rp 450.000 / org) - Include Doc
        basePrice = form.isHighSeason ? 450000 : 400000;
      } else {
        // Harian via Malang: Rp 750.000 / org (High Season: Rp 800.000 / org) - Include Doc & Door to Door
        basePrice = form.isHighSeason ? 800000 : 750000;
      }
      basePrice *= form.paxCount;
    } else if (
      currentPkg.id === 'private-jeep-wonokitri' ||
      currentPkg.id === 'private-tosari' ||
      currentPkg.id.includes('wonokitri') ||
      currentPkg.id.includes('tosari')
    ) {
      // Basecamp Tosari Pasuruan: Maks 6 pax per Jeep (Fotografer dihitung sebagai add-on terpisah)
      const jeepCount = Math.ceil(form.paxCount / 6) || 1;
      const singleJeepPrice = form.isHighSeason ? 1250000 : 950000;
      basePrice = singleJeepPrice * jeepCount;
    } else if (
      currentPkg.id === 'private-jeep-sukapura' ||
      currentPkg.id === 'private-sukapura' ||
      currentPkg.id.includes('sukapura')
    ) {
      // Basecamp Sukapura Probolinggo: Maks 6 pax per Jeep (Fotografer dihitung sebagai add-on terpisah)
      const jeepCount = Math.ceil(form.paxCount / 6) || 1;
      const singleJeepPrice = form.isHighSeason ? 1300000 : 1000000;
      basePrice = singleJeepPrice * jeepCount;
    } else if (
      currentPkg.id === 'private-jeep-tumpang' ||
      currentPkg.id === 'private-tumpang' ||
      currentPkg.id.includes('tumpang') ||
      currentPkg.id.includes('gubugklakah')
    ) {
      // Basecamp Gubugklakah Malang: Maks 6 pax per Jeep (Fotografer dihitung sebagai add-on terpisah)
      const jeepCount = Math.ceil(form.paxCount / 6) || 1;
      const singleJeepPrice = form.isHighSeason ? 1700000 : 1400000;
      basePrice = singleJeepPrice * jeepCount;
    } else if (
      currentPkg.id === 'private-jeep-malang' ||
      currentPkg.id === 'private-malang' ||
      (currentPkg.category === 'private_trip' && currentPkg.startCity === 'malang')
    ) {
      // Door to Door Kota Malang: Shuttle + Jeep (Fotografer dihitung sebagai add-on terpisah)
      const jeepCount = Math.ceil(form.paxCount / 6) || 1;
      const singleJeepPrice = form.isHighSeason ? 2000000 : 1700000;
      basePrice = singleJeepPrice * jeepCount;
    } else if (
      currentPkg.id === 'private-jeep-batu' ||
      currentPkg.id === 'private-batu' ||
      (currentPkg.category === 'private_trip' && currentPkg.startCity === 'batu')
    ) {
      // Door to Door Kota Wisata Batu: Shuttle + Jeep (Fotografer dihitung sebagai add-on terpisah)
      const jeepCount = Math.ceil(form.paxCount / 6) || 1;
      const singleJeepPrice = form.isHighSeason ? 2100000 : 1800000;
      basePrice = singleJeepPrice * jeepCount;
    } else if (
      currentPkg.id === 'private-jeep-surabaya' ||
      currentPkg.id === 'private-surabaya' ||
      (currentPkg.category === 'private_trip' && currentPkg.startCity === 'surabaya')
    ) {
      // VIP Surabaya: Tiered per-pax pricing (Dokumentasi Foto & Video SUDAH INCLUDE)
      let perPax = 570000;
      const isHigh = form.isHighSeason || form.dayType === 'highseason';
      if (form.paxCount <= 2) perPax = 1550000;
      else if (form.paxCount === 3) perPax = 1100000;
      else if (form.paxCount === 4) perPax = 800000;
      else if (form.paxCount === 5) perPax = 680000;
      else if (form.paxCount === 6) perPax = 570000;
      else if (form.paxCount === 7) perPax = 700000;
      else if (form.paxCount === 8) perPax = 650000;
      else if (form.paxCount <= 10) perPax = 600000;
      else if (form.paxCount <= 12) perPax = 470000;
      else if (form.paxCount <= 14) perPax = 480000;
      else if (form.paxCount <= 16) perPax = 450000;
      else if (form.paxCount <= 18) perPax = 400000;
      else perPax = 370000;

      if (isHigh) {
        perPax = Math.round(perPax * 1.2);
      }
      basePrice = perPax * form.paxCount;
    } else if (currentPkg.id === 'long-jeep') {
      const isHigh = form.isHighSeason || form.dayType === 'highseason';
      const unitCount = Math.ceil(form.paxCount / 9) || 1;
      let singleUnitPrice = 1900000;
      if (isHigh) {
        singleUnitPrice = 2650000;
      } else if (form.dayType === 'weekend') {
        singleUnitPrice = 2150000;
      } else {
        singleUnitPrice = 1900000;
      }

      let pickupFee = 0;
      const shuttleCarsCount = Math.ceil(form.paxCount / 6) || 1;
      if (form.pickupAreaExtra === 'malang') {
        pickupFee = (isHigh ? 400000 : 300000) * shuttleCarsCount;
      } else if (form.pickupAreaExtra === 'batu') {
        pickupFee = (isHigh ? 500000 : 400000) * shuttleCarsCount;
      }
      basePrice = (singleUnitPrice * unitCount) + pickupFee;
    } else if (currentPkg.category === 'picnic' || currentPkg.category === 'trail') {
      basePrice = currentPkg.price * form.paxCount;
    } else {
      const jeepCount = Math.ceil(form.paxCount / 6) || 1;
      basePrice = currentPkg.price * jeepCount;
    }
  }

  // WNA foreign surcharge
  const wnaSurcharge = (form.wnaCount || 0) * (currentPkg.wnaChargePerPax || 255000);

  // Add-on Dokumentasi Fotografer & Drone untuk Private Trip (bebas tambah jumlah, tidak terikat jumlah Jeep)
  const isPrivateTrip = currentPkg.category === 'private_trip' || currentPkg.category === 'long_jeep';
  const isSurabayaVip = currentPkg.id === 'private-jeep-surabaya' || currentPkg.id === 'private-surabaya';
  const privateJeepCount =
    currentPkg.id === 'long-jeep'
      ? (Math.ceil(Math.max(1, form.paxCount) / 9) || 1)
      : (Math.ceil(Math.max(1, form.paxCount) / 6) || 1);
  const photographerUnitPrice = !isPrivateTrip || isSurabayaVip
    ? 0
    : currentPkg.id === 'long-jeep'
    ? (form.isHighSeason || form.dayType === 'highseason' ? 350000 : form.dayType === 'weekend' ? 350000 : 200000)
    : (form.isHighSeason ? 600000 : 500000);
  const activePhotographerCount = isPrivateTrip && !isSurabayaVip ? Math.max(0, form.photographerCount || 0) : 0;
  const photographerAddonPrice = activePhotographerCount * photographerUnitPrice;

  const droneUnitPrice = 1500000;
  const activeDroneCount = isPrivateTrip ? Math.max(0, form.droneCount ?? (form.includeDrone ? 1 : 0)) : 0;
  const dronePrice = activeDroneCount * droneUnitPrice;

  const subtotalBeforeVoucher = basePrice + wnaSurcharge + photographerAddonPrice + dronePrice;
  const appliedVoucherDiscount = appliedVoucher ? Math.min(appliedVoucher.discountAmount, subtotalBeforeVoucher) : 0;
  const grandTotal = Math.max(0, subtotalBeforeVoucher - appliedVoucherDiscount);
  const downPaymentEstimated = Math.round(grandTotal * 0.3);

  const formatRupiah = (val: number) => {
    return formatCurrencyByLang(val, language);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(bookingCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const handleCopyBca = () => {
    navigator.clipboard.writeText('5200888415');
    setCopiedBca(true);
    setTimeout(() => setCopiedBca(false), 2500);
  };

  const handleCopyEwallet = () => {
    navigator.clipboard.writeText('08113212318');
    setCopiedEwallet(true);
    setTimeout(() => setCopiedEwallet(false), 2500);
  };

  // Helper functions for Increment and Decrement with 0 minimum (or 2 for SBY via Malang)
  const updatePax = (delta: number) => {
    setForm((prev) => {
      const isSbyMalang = currentPkg.id === 'open-trip-surabaya' && !openTripSbyInfo.isSaturday;
      const minAllowed = isSbyMalang ? 2 : 0;
      const nextVal = Math.max(minAllowed, Math.min(50, prev.paxCount + delta));
      if (nextVal >= (isSbyMalang ? 2 : 1)) clearFieldError('paxCount');
      const adjustedWna = Math.min(prev.wnaCount || 0, nextVal);
      return { ...prev, paxCount: nextVal, wnaCount: adjustedWna };
    });
  };

  const updateWna = (delta: number) => {
    setForm((prev) => {
      const maxAllowed = prev.paxCount > 0 ? prev.paxCount : 50;
      const nextVal = Math.max(0, Math.min(maxAllowed, (prev.wnaCount || 0) + delta));
      return { ...prev, wnaCount: nextVal };
    });
  };

  // Handle File Upload for Bukti Transfer
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        alert('Ukuran file maksimal 5MB');
        return;
      }
      const reader = new FileReader();
      reader.onload = (uploadEvent) => {
        const dataUrl = uploadEvent.target?.result as string;
        setForm((prev) => ({
          ...prev,
          paymentProofName: file.name,
          paymentProofPreview: dataUrl,
        }));
        clearFieldError('paymentProof');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemovePaymentProof = () => {
    setForm((prev) => ({
      ...prev,
      paymentProofName: '',
      paymentProofPreview: '',
    }));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDownloadInvoice = () => {
    generateBookingInvoicePDF(
      currentPkg,
      {
        ...form,
        includeDocumentation: isPrivateTrip ? (activePhotographerCount > 0 || isSurabayaVip) : form.includeDocumentation,
        photographerCount: isPrivateTrip ? activePhotographerCount : undefined,
        documentationPrice: isPrivateTrip ? photographerAddonPrice : undefined,
        includeDrone: isPrivateTrip ? activeDroneCount > 0 : false,
        droneCount: isPrivateTrip ? activeDroneCount : undefined,
        dronePrice: isPrivateTrip ? dronePrice : undefined,
        tripTimeMode: supportsSunrisePanorama ? activeTripTimeMode : undefined,
        voucherCode: appliedVoucher?.code,
        voucherDiscount: appliedVoucherDiscount > 0 ? appliedVoucherDiscount : undefined,
      },
      bookingCode,
      grandTotal,
      downPaymentEstimated
    );
  };

  const constructWhatsAppMessage = () => {
    const isPanoramaSelected = supportsSunrisePanorama && activeTripTimeMode === 'panorama';
    const lines = [
      `*FORM RESERVASI & KWITANSI DP - WISATABROMO.CO*`,
      `Kode Booking: ${bookingCode}`,
      `No. Kwitansi DP: KWT-${bookingCode}`,
      `---------------------------------------`,
      `*Paket:* ${currentPkg.title}`,
      supportsSunrisePanorama ? `*Pilihan Trip:* ${isPanoramaSelected ? 'Panorama Bromo (Siang)' : 'Sunrise Bromo'}` : null,
      `*Titik Start:* ${form.startCity === 'batu' ? 'Kota Batu' : currentPkg.startLocationName}`,
      currentPkg.id === 'open-trip-surabaya' && !isPanoramaSelected ? `*Rute:* ${form.openTripSurabayaRoute === 'malang' ? 'Via Malang' : 'Via Tosari'}` : null,
      isPanoramaSelected
        ? `*Tanggal & Berangkat (Panorama):* ${tripSchedule.pickupScheduleFull || form.travelDate}`
        : `*Tanggal Perjalanan (Sunrise):* ${tripSchedule.sunriseDateFormatted || form.travelDate} (Pagi Hari)`,
      !isPanoramaSelected ? `*Jadwal Penjemputan (Pickup):* ${tripSchedule.pickupScheduleFull}` : null,
      `*Jumlah Peserta:* ${form.paxCount} ${currentPkg.category === 'trail' ? 'Unit Motor' : 'Orang'}`,
      currentPkg.category === 'open_trip' && currentPkg.id !== 'open-trip-surabaya'
        ? `*Paket Dokumentasi:* ${form.includeDocumentation ? 'Plus Foto & Video DSLR/Mirrorless' : 'Tanpa Dokumentasi'}`
        : null,
      isPrivateTrip
        ? isSurabayaVip
          ? `*Dokumentasi Foto & Video:* Sudah Include`
          : activePhotographerCount > 0
          ? `*Add-on Fotografer (Foto & Video):* ${activePhotographerCount} Fotografer (+${formatRupiah(photographerAddonPrice)})`
          : `*Add-on Fotografer (Foto & Video):* Tanpa Add-on`
        : null,
      isPrivateTrip && activeDroneCount > 0
        ? `*Add-on Drone Video Udara 4K:* ${activeDroneCount} Unit Drone (+${formatRupiah(dronePrice)})`
        : null,
      form.isHighSeason ? `*Status Musim:* High / Peak Season (${highSeasonCheck.seasonName || 'Tarif Khusus High Season'})` : null,
      (form.wnaCount || 0) > 0 ? `*Peserta Asing (WNA):* ${form.wnaCount} Orang (+Rp 255.000/org)` : null,
      currentPkg.id === 'long-jeep' ? `*Tipe Hari:* ${form.dayType} | *Opsi Jemput:* ${form.pickupAreaExtra}` : null,
      `*Nama Pemesan:* ${form.fullName}`,
      `*Email (Untuk E-Tiket & Invoice):* ${form.email}`,
      `*No WhatsApp:* ${form.whatsappNumber}`,
      `*Lokasi Penjemputan:* ${form.pickupAddress}`,
      `*Metode Pembayaran DP:* ${
        form.paymentMethod === 'bca' 
          ? 'BCA (5200888415 a/n PT Global Travel Healing)' 
          : form.paymentMethod === 'dana' 
          ? 'DANA (08113212318 a/n Achmad J)' 
          : 'OVO (08113212318 a/n Achmad J)'
      }`,
      form.paymentProofName
        ? `*Status Verifikasi:* Bukti Transfer DP Terlampir (${form.paymentProofName}) — Mohon Verifikasi Ganda`
        : null,
      form.specialNotes ? `*Catatan Tambahan:* ${form.specialNotes}` : null,
      `---------------------------------------`,
      appliedVoucher && appliedVoucherDiscount > 0 ? `*Subtotal Awal:* ${formatRupiah(subtotalBeforeVoucher)}` : null,
      appliedVoucher && appliedVoucherDiscount > 0 ? `*Voucher Diskon (${appliedVoucher.code}):* -${formatRupiah(appliedVoucherDiscount)}` : null,
      `*Total Estimasi Biaya:* ${formatRupiah(grandTotal)}`,
      `*Estimasi DP Booking (30%):* ${formatRupiah(downPaymentEstimated)}`,
      `---------------------------------------`,
      `Halo Admin WisataBromo.co, saya sudah melengkapi formulir pemesanan trip Bromo.`
    ].filter(Boolean);

    return encodeURIComponent(lines.join('\n'));
  };

  // STEP 1: Proceed to Payment Screen
  const handleProceedToPaymentStep = async (e: React.FormEvent) => {
    e.preventDefault();
    const isValid = validateStep1();
    if (!isValid) {
      modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setIsSubmitting(true);

    const generatedCode = bookingCode || `WB-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    if (!bookingCode) {
      setBookingCode(generatedCode);
    }

    const bookingPayload: BookingPayload = {
      bookingCode: generatedCode,
      tripDate: form.travelDate,
      ...(supportsSunrisePanorama ? { tripTimeMode: activeTripTimeMode } : {}),
      pickupDate: tripSchedule.pickupDateStr,
      pickupTime: tripSchedule.pickupTime,
      sunriseDate: tripSchedule.sunriseDateStr,
      sunriseTime: tripSchedule.sunriseTime,
      pickupScheduleFull: tripSchedule.pickupScheduleFull,
      sunriseScheduleFull: tripSchedule.sunriseScheduleFull,
      startCity: resolvedStartCity,
      fullName: form.fullName.trim(),
      whatsappNumber: form.whatsappNumber.trim(),
      email: form.email.trim(),
      packageTitle: currentPkg ? currentPkg.title : 'Paket Wisata Bromo',
      packageId: currentPkg?.id,
      paxCount: form.paxCount,
      wnaCount: form.wnaCount || 0,
      pickupAddress: form.pickupAddress.trim(),
      paymentMethod: form.paymentMethod || 'bca',
      paymentProofName: '',
      grandTotal,
      downPayment: downPaymentEstimated,
      specialNotes: form.specialNotes?.trim() || '',
      includeDocumentation: isPrivateTrip ? (activePhotographerCount > 0 || isSurabayaVip) : form.includeDocumentation,
      ...(isPrivateTrip ? { photographerCount: activePhotographerCount, documentationPrice: photographerAddonPrice } : {}),
      includeDrone: isPrivateTrip ? activeDroneCount > 0 : false,
      ...(isPrivateTrip ? { droneCount: activeDroneCount, dronePrice } : {}),
      ...(appliedVoucher && appliedVoucherDiscount > 0
        ? { voucherCode: appliedVoucher.code, voucherDiscount: appliedVoucherDiscount }
        : {}),
    };

    const bookingRecord = {
      ...bookingPayload,
      createdAt: new Date().toISOString(),
      status: 'WAITING_DP' as const
    };

    try {
      await Promise.allSettled([
        saveBookingToFirestore(bookingRecord),
        triggerBookingEmailNotification(bookingRecord)
      ]);
      setBookingStep('payment');
      modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      console.warn('Booking save notice:', err);
      setBookingStep('payment');
      modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // STEP 2: Upload Payment Proof & Finalize
  const handleUploadProofAndFinalize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.paymentProofName || !form.paymentProofPreview) {
      setFormErrors({ paymentProof: bLabels.errPaymentProofRequired });
      return;
    }

    setIsUploadingProof(true);

    const bookingPayload: BookingPayload = {
      bookingCode,
      tripDate: form.travelDate,
      ...(supportsSunrisePanorama ? { tripTimeMode: activeTripTimeMode } : {}),
      pickupDate: tripSchedule.pickupDateStr,
      pickupTime: tripSchedule.pickupTime,
      sunriseDate: tripSchedule.sunriseDateStr,
      sunriseTime: tripSchedule.sunriseTime,
      pickupScheduleFull: tripSchedule.pickupScheduleFull,
      sunriseScheduleFull: tripSchedule.sunriseScheduleFull,
      startCity: resolvedStartCity,
      fullName: form.fullName.trim(),
      whatsappNumber: form.whatsappNumber.trim(),
      email: form.email.trim(),
      packageTitle: currentPkg ? currentPkg.title : 'Paket Wisata Bromo',
      packageId: currentPkg?.id,
      paxCount: form.paxCount,
      wnaCount: form.wnaCount || 0,
      pickupAddress: form.pickupAddress.trim(),
      paymentMethod: form.paymentMethod || 'bca',
      paymentProofName: form.paymentProofName,
      paymentProofDataUrl: form.paymentProofPreview,
      grandTotal,
      downPayment: downPaymentEstimated,
      specialNotes: form.specialNotes?.trim() || '',
      includeDocumentation: isPrivateTrip ? (activePhotographerCount > 0 || isSurabayaVip) : form.includeDocumentation,
      ...(isPrivateTrip ? { photographerCount: activePhotographerCount, documentationPrice: photographerAddonPrice } : {}),
      includeDrone: isPrivateTrip ? activeDroneCount > 0 : false,
      ...(isPrivateTrip ? { droneCount: activeDroneCount, dronePrice } : {}),
      ...(appliedVoucher && appliedVoucherDiscount > 0
        ? { voucherCode: appliedVoucher.code, voucherDiscount: appliedVoucherDiscount }
        : {}),
    };

    const bookingRecord = {
      ...bookingPayload,
      createdAt: new Date().toISOString(),
      status: 'DP_SUBMITTED' as const
    };

    try {
      await Promise.allSettled([
        saveBookingToFirestore(bookingRecord),
        triggerBookingEmailNotification(bookingRecord)
      ]);
      setWaVerifiedClicked(false);
      setShowWaRequiredWarning(false);
      setProofUploadSuccess(true);
      modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      console.error('Proof submission notice:', err);
      setWaVerifiedClicked(false);
      setShowWaRequiredWarning(false);
      setProofUploadSuccess(true);
      modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsUploadingProof(false);
    }
  };

  const handleRequestClose = () => {
    if (proofUploadSuccess && !waVerifiedClicked) {
      setShowWaRequiredWarning(true);
      modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-fadeIn">
      <div 
        ref={modalContainerRef}
        className="relative bg-white border border-slate-200 rounded-3xl w-full max-w-4xl max-h-[90vh] overflow-y-auto shadow-2xl my-4 sm:my-6"
      >
        {/* Modal Top Bar */}
        <div className="sticky top-0 z-30 p-4 sm:p-5 bg-[#e5f4ff] border-b border-slate-200 flex items-center justify-between backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0996f5] text-white flex items-center justify-center shadow-xs">
              <Calculator className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-[#111318]">
                {bLabels.modalTitle}
              </h3>
              <p className="text-xs text-slate-600 font-medium">
                {bLabels.modalSub}
              </p>
            </div>
          </div>
          <button
            onClick={handleRequestClose}
            className="p-2 text-slate-500 hover:text-[#111318] hover:bg-white rounded-xl transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Step Progress Header */}
        {!proofUploadSuccess && (
          <div className="px-4 sm:px-6 pt-4 pb-2 border-b border-slate-100 bg-slate-50/70">
            <div className="flex items-center justify-between max-w-xl mx-auto">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition-colors ${
                  bookingStep === 'form'
                    ? 'bg-[#0996f5] text-white shadow-xs'
                    : 'bg-emerald-600 text-white'
                }`}>
                  {bookingStep === 'payment' ? <Check className="w-4 h-4" /> : '1'}
                </div>
                <div className="text-left">
                  <div className={`text-xs font-bold ${bookingStep === 'form' ? 'text-[#102a56]' : 'text-slate-600'}`}>
                    {bLabels.step1Title}
                  </div>
                  <div className="text-[10px] text-slate-400">{bLabels.step1Sub}</div>
                </div>
              </div>

              <div className="flex-1 mx-4 h-0.5 bg-slate-200 relative">
                <div 
                  className="absolute left-0 top-0 h-full bg-[#0996f5] transition-all duration-300"
                  style={{ width: bookingStep === 'payment' ? '100%' : '0%' }}
                />
              </div>

              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition-colors ${
                  bookingStep === 'payment'
                    ? 'bg-[#0996f5] text-white shadow-xs'
                    : 'bg-slate-200 text-slate-600'
                }`}>
                  2
                </div>
                <div className="text-left">
                  <div className={`text-xs font-bold ${bookingStep === 'payment' ? 'text-[#102a56]' : 'text-slate-500'}`}>
                    {bLabels.step2Title}
                  </div>
                  <div className="text-[10px] text-slate-400">{bLabels.step2Sub}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 1: SUCCESS SCREEN — Instant DP Receipt + Mandatory WA Double Verification */}
        {proofUploadSuccess ? (
          <div className="p-6 sm:p-8 text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
              <Check className="w-8 h-8" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e5f4ff] border border-[#0996f5]/30 text-[11px] font-black text-[#0996f5] uppercase tracking-wide mb-2">
                <FileText className="w-3.5 h-3.5" />
                <span>Kwitansi DP Resmi: KWT-{bookingCode}</span>
              </div>
              <h4 className="text-xl font-extrabold text-[#102a56] mb-1">
                {bLabels.successTitle}
              </h4>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                {language === 'en' ? (
                  <>Your deposit proof and official receipt <strong className="text-[#0996f5] font-mono">KWT-{bookingCode}</strong> have been issued and emailed to <strong className="text-[#102a56]">{form.email}</strong>. Please send your confirmation to WhatsApp WisataBromo.co below for double verification.</>
                ) : language === 'zh' ? (
                  <>您的定金凭证与正式收据 <strong className="text-[#0996f5] font-mono">KWT-{bookingCode}</strong> 已生成并发送至 <strong className="text-[#102a56]">{form.email}</strong>。请点击下方按钮发送至 WisataBromo.co WhatsApp 完成双重核验。</>
                ) : (
                  <>Bukti transfer diterima &amp; <strong>Kwitansi DP Resmi</strong> <strong className="text-[#0996f5] font-mono">KWT-{bookingCode}</strong> langsung terbit serta terkirim ke email <strong className="text-[#102a56]">{form.email}</strong> dan email admin.</>
                )}
              </p>
            </div>

            {/* Mandatory WA Double-Verification Callout */}
            <div
              className={`max-w-md mx-auto rounded-2xl border-2 p-4 text-left space-y-2 transition-colors ${
                waVerifiedClicked
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-950'
                  : showWaRequiredWarning
                  ? 'border-red-400 bg-red-50 text-red-950'
                  : 'border-amber-400 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {waVerifiedClicked ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      showWaRequiredWarning ? 'text-red-600' : 'text-amber-600'
                    }`}
                  />
                )}
                <div className="text-xs leading-relaxed">
                  {waVerifiedClicked ? (
                    <>
                      <strong className="block font-extrabold">
                        Verifikasi Ganda WhatsApp Terkirim ✓
                      </strong>
                      <span>
                        Terima kasih! Notifikasi email &amp; WhatsApp sudah aktif. Kwitansi{' '}
                        <strong className="font-mono">KWT-{bookingCode}</strong> segera
                        terverifikasi otomatis ke dashboard, Google Calendar &amp; Sheets admin.
                      </span>
                    </>
                  ) : (
                    <>
                      <strong className="block font-extrabold">
                        {showWaRequiredWarning
                          ? 'Wajib Kirim ke WA WisataBromo.co Sebelum Menutup!'
                          : 'Langkah Wajib: Verifikasi Ganda via WhatsApp'}
                      </strong>
                      <span>
                        Selain notifikasi email, Anda <strong>wajib klik tombol Kirim ke WA WisataBromo.co</strong> di bawah ini agar bukti transfer &amp; kwitansi{' '}
                        <strong className="font-mono">KWT-{bookingCode}</strong> segera dikonfirmasi ganda oleh admin.
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="p-4 sm:p-5 bg-[#e5f4ff] border border-[#0996f5]/25 rounded-2xl max-w-md mx-auto space-y-3 text-left">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-500 font-semibold">{language === 'en' ? 'Official Receipt / Booking Code:' : language === 'zh' ? '官方收据 / 预约码：' : 'No. Kwitansi & Kode Reservasi:'}</div>
                  <div className="text-lg font-mono font-black text-[#102a56] tracking-wider">
                    KWT-{bookingCode}
                  </div>
                  <div className="text-[10.5px] font-mono text-slate-500">
                    Booking: {bookingCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="p-2 text-[#0996f5] hover:bg-white rounded-lg border border-[#0996f5]/20 transition-colors cursor-pointer text-xs font-bold flex items-center gap-1"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{bLabels.copyCode}</span>
                </button>
              </div>

              <div className="pt-2 border-t border-[#0996f5]/15 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">{bLabels.pkgLabel}</span>
                  <span className="font-bold text-[#102a56] text-right truncate max-w-[200px]">{currentPkg.title}</span>
                </div>
                {supportsSunrisePanorama && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">{bLabels.tripTimeSummaryLabel}</span>
                    <span className="font-bold text-[#102a56]">
                      {activeTripTimeMode === 'panorama' ? bLabels.panoramaOptionTitle : bLabels.sunriseOptionTitle}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">{language === 'en' ? 'Trip Date:' : language === 'zh' ? '出行日期：' : 'Tanggal Trip:'}</span>
                  <span className="font-bold text-[#102a56]">
                    {activeTripTimeMode === 'panorama'
                      ? (tripSchedule.pickupScheduleFull || form.travelDate)
                      : (tripSchedule.sunriseDateFormatted || form.travelDate)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">{language === 'en' ? 'Guests:' : language === 'zh' ? '人数：' : 'Peserta:'}</span>
                  <span className="font-bold text-[#102a56]">{form.paxCount} {currentPkg.category === 'trail' ? bLabels.unitMotor : bLabels.unitPax}</span>
                </div>
                {appliedVoucher && appliedVoucherDiscount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>{bLabels.voucherSummaryRow} ({appliedVoucher.code}):</span>
                    <span className="font-mono">-{formatRupiah(appliedVoucherDiscount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 border-t border-[#0996f5]/10">
                  <span className="text-slate-600">{language === 'en' ? 'Total Cost:' : language === 'zh' ? '总费用：' : 'Total Biaya:'}</span>
                  <span className="font-mono font-bold text-[#102a56]">{formatRupiah(grandTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-emerald-700 font-bold">{language === 'en' ? 'Paid Deposit (30%):' : language === 'zh' ? '已付定金 (30%)：' : 'DP Terbayar (30%):'}</span>
                  <span className="font-mono font-black text-emerald-700">{formatRupiah(downPaymentEstimated)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-700 font-semibold">{language === 'en' ? 'Remaining Balance:' : language === 'zh' ? '待付尾款：' : 'Sisa Tagihan:'}</span>
                  <span className="font-mono font-bold text-amber-700">{formatRupiah(Math.max(0, grandTotal - downPaymentEstimated))}</span>
                </div>
              </div>
            </div>

            {/* Action Buttons: Mandatory WhatsApp Double-Verification & Download Receipt PDF */}
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3 pt-2 max-w-xl mx-auto">
              <a
                href={`https://wa.me/6281222290318?text=${constructWhatsAppMessage()}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setWaVerifiedClicked(true);
                  setShowWaRequiredWarning(false);
                }}
                className="px-5 py-3.5 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-all shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 cursor-pointer ring-2 ring-emerald-300"
              >
                <Send className="w-4 h-4 text-white shrink-0" />
                <span>
                  {waVerifiedClicked
                    ? 'Kirim Ulang ke WA WisataBromo.co'
                    : 'Kirim Kwitansi & Bukti ke WA WisataBromo.co (Wajib)'}
                </span>
              </a>

              <button
                type="button"
                onClick={() => {
                  if (!waVerifiedClicked) {
                    setShowWaRequiredWarning(true);
                    modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                    return;
                  }
                  handleDownloadInvoice();
                }}
                className={`px-5 py-3 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer border ${
                  waVerifiedClicked
                    ? 'text-white bg-[#102a56] hover:bg-[#1b3a6b] border-[#102a56] shadow-md shadow-[#102a56]/20'
                    : 'text-slate-500 bg-slate-100 hover:bg-slate-200 border-slate-300'
                }`}
              >
                <Download
                  className={`w-4 h-4 ${waVerifiedClicked ? 'text-[#fff700]' : 'text-slate-400'}`}
                />
                <span>
                  {waVerifiedClicked
                    ? 'Unduh Kwitansi DP (PDF)'
                    : 'Unduh Kwitansi DP (Kirim WA Dulu)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!waVerifiedClicked) {
                    setShowWaRequiredWarning(true);
                    return;
                  }
                  setProofUploadSuccess(false);
                  setWaVerifiedClicked(false);
                  setShowWaRequiredWarning(false);
                  setBookingStep('form');
                  setAppliedVoucher(null);
                  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
                  setBookingCode(`WB-2026-${randomSuffix}`);
                }}
                className="px-5 py-3 text-xs font-bold text-[#0996f5] hover:bg-[#e5f4ff] bg-white border border-[#0996f5]/30 rounded-xl cursor-pointer flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{bLabels.newBooking}</span>
              </button>

              <button
                type="button"
                onClick={handleRequestClose}
                className={`px-5 py-3 text-xs font-bold rounded-xl border cursor-pointer transition-colors ${
                  waVerifiedClicked
                    ? 'text-[#102a56] hover:bg-slate-100 bg-white border-slate-300'
                    : 'text-slate-400 bg-slate-50 border-slate-200'
                }`}
              >
                {waVerifiedClicked ? bLabels.finishClose : 'Selesai (Kirim WA Dulu)'}
              </button>
            </div>
          </div>
        ) : bookingStep === 'payment' ? (
          /* VIEW 2: STEP 2 - PAYMENT ACCOUNT & PROOF UPLOAD SCREEN */
          <div className="p-4 sm:p-6 space-y-6">
            {/* Header Title */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h4 className="text-base sm:text-lg font-black text-[#102a56]">
                  {bLabels.paymentScreenTitle}
                </h4>
                <p className="text-xs text-slate-600">
                  {bLabels.paymentScreenSub}
                </p>
              </div>
              <div className="flex items-center gap-2 bg-[#e5f4ff] border border-[#0996f5]/30 px-3 py-1.5 rounded-xl self-start">
                <span className="text-[10px] text-slate-500 font-bold uppercase">{language === 'en' ? 'Booking Code:' : language === 'zh' ? '预订码：' : 'Kode Booking:'}</span>
                <span className="font-mono font-black text-xs text-[#0996f5]">{bookingCode}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left 6 Cols: Official Bank Accounts & Transfer Amount */}
              <div className="lg:col-span-6 space-y-4">
                {/* DP Amount Card */}
                <div className="p-4 bg-gradient-to-br from-emerald-50 via-teal-50/40 to-blue-50/30 border-2 border-emerald-300 rounded-2xl space-y-2 shadow-xs">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">{bLabels.dpNominalLabel}</span>
                    <span className="text-[10px] bg-emerald-600 text-white font-black px-2 py-0.5 rounded-md">{bLabels.requiredDpBadge}</span>
                  </div>
                  <div className="text-2xl font-black font-mono text-emerald-700 tabular-nums">
                    {formatRupiah(downPaymentEstimated)}
                  </div>
                  {appliedVoucher && appliedVoucherDiscount > 0 && (
                    <div className="text-[11px] text-emerald-700 font-bold flex justify-between pt-1 border-t border-emerald-200/80">
                      <span>{bLabels.voucherSummaryRow} ({appliedVoucher.code}):</span>
                      <span className="font-mono">-{formatRupiah(appliedVoucherDiscount)}</span>
                    </div>
                  )}
                  <div className="text-[11px] text-slate-600 flex justify-between pt-1 border-t border-emerald-200/80">
                    <span>{bLabels.totalEstimated}</span>
                    <span className="font-mono font-bold text-[#102a56]">{formatRupiah(grandTotal)}</span>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    {bLabels.dpNote}
                  </p>
                </div>

                {/* Official Bank Account & E-Wallet Box */}
                <div className="p-4 bg-yellow-50/70 border border-[#fff700] rounded-2xl space-y-3">
                  <div className="flex items-center justify-between text-xs font-bold text-yellow-950 uppercase">
                    <span className="flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-yellow-700" />
                      <span>{bLabels.officialAccountsTitle}</span>
                    </span>
                    <span className="text-[10px] text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded">PT Legal</span>
                  </div>

                  {/* Bank BCA Card */}
                  <div className="p-3 bg-white rounded-xl border border-[#fff700]/40 flex items-center justify-between gap-2 shadow-2xs">
                    <div>
                      <div className="text-xs font-extrabold text-[#102a56]">BANK BCA</div>
                      <div className="font-mono font-black text-sm sm:text-base text-[#0996f5]">5200888415</div>
                      <div className="text-[10px] text-slate-500">a/n PT Global Travel Healing</div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyBca}
                      className="px-3 py-2 bg-[#e5f4ff] hover:bg-[#0996f5] text-[#0996f5] hover:text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
                    >
                      {copiedBca ? (language === 'zh' ? '已复制 ✓' : language === 'en' ? 'Copied ✓' : 'Tersalin ✓') : (language === 'zh' ? '复制BCA' : language === 'en' ? 'Copy BCA' : 'Salin BCA')}
                    </button>
                  </div>

                  {/* E-Wallet DANA & OVO */}
                  <div className="p-3 bg-white rounded-xl border border-[#fff700] flex items-center justify-between gap-2 shadow-2xs">
                    <div>
                      <div className="text-xs font-extrabold text-[#102a56]">DANA &amp; OVO</div>
                      <div className="font-mono font-black text-sm sm:text-base text-emerald-700">08113212318</div>
                      <div className="text-[10px] text-slate-500">a/n Achmad J</div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyEwallet}
                      className="px-3 py-2 bg-[#e5f4ff] hover:bg-[#0996f5] text-[#0996f5] hover:text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
                    >
                      {copiedEwallet ? (language === 'zh' ? '已复制 ✓' : language === 'en' ? 'Copied ✓' : 'Tersalin ✓') : (language === 'zh' ? '复制号码' : language === 'en' ? 'Copy No' : 'Salin No')}
                    </button>
                  </div>
                </div>

                {/* Booking Summary Mini Card */}
                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1.5 text-slate-700">
                  <div className="font-bold text-[#102a56] pb-1 border-b border-slate-200 flex items-center justify-between">
                    <span>{bLabels.guestSummaryTitle}</span>
                    <button
                      type="button"
                      onClick={() => setBookingStep('form')}
                      className="text-[11px] text-[#0996f5] hover:underline font-bold cursor-pointer"
                    >
                      {bLabels.editData}
                    </button>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{language === 'zh' ? '姓名：' : language === 'en' ? 'Name:' : 'Nama:'}</span>
                    <span className="font-bold text-[#102a56]">{form.fullName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">WhatsApp:</span>
                    <span className="font-bold text-[#102a56]">{form.whatsappNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Email:</span>
                    <span className="font-bold text-[#102a56] truncate max-w-[200px]">{form.email}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{language === 'zh' ? '接送地址：' : language === 'en' ? 'Pickup Location:' : 'Lokasi Jemput:'}</span>
                    <span className="font-bold text-[#102a56] truncate max-w-[200px]">{form.pickupAddress}</span>
                  </div>
                </div>
              </div>

              {/* Right 6 Cols: Upload Bukti Transfer & Submission Form */}
              <div className="lg:col-span-6 space-y-4">
                <form onSubmit={handleUploadProofAndFinalize} className="space-y-4">
                  {/* Upload Bukti Transfer DP (WAJIB / REQUIRED) */}
                  <div className={`p-4 sm:p-5 rounded-2xl border-2 transition-all space-y-3 ${
                    formErrors.paymentProof 
                      ? 'bg-rose-50/80 border-rose-400' 
                      : form.paymentProofName 
                      ? 'bg-emerald-50/80 border-emerald-400' 
                      : 'bg-[#f8fafc] border-slate-300'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-[#102a56] flex items-center gap-1.5">
                        <Upload className="w-4 h-4 text-[#0996f5]" />
                        <span>{bLabels.proofTitle}</span>
                        <span className="text-[#ea0610] font-black">*</span>
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        form.paymentProofName ? 'bg-emerald-200 text-emerald-800' : 'bg-rose-100 text-rose-800'
                      }`}>
                        {form.paymentProofName ? bLabels.proofAttached : bLabels.proofRequired}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {bLabels.uploadInstructions}
                    </p>

                    {/* Upload Action Box */}
                    <div 
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all group ${
                        formErrors.paymentProof
                          ? 'border-rose-400 bg-white hover:bg-rose-50/40'
                          : form.paymentProofName
                          ? 'border-emerald-400 bg-white'
                          : 'border-slate-300 hover:border-[#0996f5] bg-white'
                      }`}
                    >
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={handleFileUpload} 
                        accept="image/*,.pdf" 
                        className="hidden" 
                      />

                      {form.paymentProofName ? (
                        <div className="space-y-2">
                          {form.paymentProofPreview && (
                            <div className="flex justify-center">
                              <img 
                                src={form.paymentProofPreview} 
                                alt="Bukti Transfer DP" 
                                className="max-h-36 rounded-lg object-contain border border-emerald-300 shadow-xs" 
                              />
                            </div>
                          )}
                          <div className="flex items-center justify-center gap-2 text-xs text-emerald-800 font-bold">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="truncate max-w-[220px]">{form.paymentProofName}</span>
                          </div>
                          <div className="flex items-center justify-center gap-3 pt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                fileInputRef.current?.click();
                              }}
                              className="text-[11px] font-bold text-[#0996f5] hover:underline cursor-pointer"
                            >
                              {bLabels.changeFile}
                            </button>
                            <span className="text-slate-300">|</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemovePaymentProof();
                              }}
                              className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              {bLabels.removeFile}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-2 py-4">
                          <div className="w-12 h-12 rounded-full bg-[#e5f4ff] text-[#0996f5] flex items-center justify-center group-hover:scale-110 transition-transform">
                            <Upload className="w-6 h-6" />
                          </div>
                          <div className="text-xs font-black text-[#102a56]">
                            {bLabels.uploadBoxPrompt}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {bLabels.uploadBoxFormats}
                          </div>
                        </div>
                      )}
                    </div>

                    {formErrors.paymentProof && (
                      <div className="text-[11px] text-rose-600 font-bold flex items-center gap-1 mt-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{formErrors.paymentProof}</span>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={isUploadingProof}
                      className="w-full py-4 px-4 text-xs sm:text-sm font-black text-white bg-gradient-to-r from-[#102a56] via-[#0996f5] to-emerald-600 hover:opacity-95 rounded-2xl transition-all shadow-lg shadow-[#0996f5]/25 flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                    >
                      {isUploadingProof ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin text-white" />
                          <span>{bLabels.submittingProof}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4 text-[#fff700]" />
                          <span>{bLabels.submitProof}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadInvoice}
                      className="w-full py-3 px-4 text-xs font-bold text-[#102a56] hover:bg-[#e5f4ff] bg-white border border-slate-300 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#0996f5]" />
                      <span>{bLabels.downloadPdf}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setBookingStep('form')}
                      className="w-full py-2.5 px-4 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>{bLabels.backToGuestForm}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        ) : (
          /* VIEW 3: STEP 1 - BOOKING FORM & PRICING WITH CONTINUE BUTTON AT THE VERY BOTTOM */
          <form onSubmit={handleProceedToPaymentStep} className="p-4 sm:p-6 space-y-6">
            <div className="space-y-5">
              {/* 1. Pilih Paket */}
              <div>
                <label className="block text-xs font-bold text-[#102a56] mb-1.5">
                  {bLabels.selectPkg}
                </label>
                <select
                  value={selectedPkgId}
                  onChange={(e) => {
                    const newId = e.target.value;
                    setSelectedPkgId(newId);
                    const chosen = safePackages.find((p) => p.id === newId);
                    if (chosen) {
                      const isSby = newId === 'open-trip-surabaya';
                      const sbySchedule = getOpenTripSurabayaSchedule(form.travelDate, form.isHighSeason);
                      const isPrivate = chosen.category === 'private_trip' || chosen.category === 'long_jeep';
                      const isPrivateSby = chosen.id === 'private-jeep-surabaya' || chosen.id === 'private-surabaya';
                      setForm((prev) => ({
                        ...prev,
                        packageId: chosen.id,
                        startCity: chosen.startCity,
                        openTripSurabayaRoute: sbySchedule.route,
                        paxCount: isSby && !sbySchedule.isSaturday ? Math.max(2, prev.paxCount) : prev.paxCount,
                        includeDrone: isPrivate ? (prev.droneCount ?? 0) > 0 : false,
                        photographerCount: isPrivate && !isPrivateSby ? (prev.photographerCount ?? 0) : 0,
                        droneCount: isPrivate ? (prev.droneCount ?? 0) : 0,
                        tripTimeMode: isPrivate ? prev.tripTimeMode : 'sunrise',
                      }));
                    }
                  }}
                  className="w-full bg-[#f8fafc] border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#111318] focus:outline-none focus:border-[#0996f5] focus:bg-white font-medium"
                >
                  {safePackages.map((pkg) => {
                    const localOptionPkg = getLocalizedPackage(pkg, language);
                    const hsPrice = getHighSeasonBaseRate(pkg.id, openTripSbyInfo.isSaturday);
                    const displayPrice = form.isHighSeason && hsPrice > 0 ? hsPrice : pkg.price;
                    return (
                      <option key={pkg.id} value={pkg.id}>
                        {localOptionPkg.title} ({formatCurrencyByLang(displayPrice, language)} {localOptionPkg.priceUnit}{form.isHighSeason && hsPrice > 0 ? (language === 'zh' ? ' - 旺季价格' : ' - High Season') : ''})
                      </option>
                    );
                  })}
                </select>

                {/* Card Info Tarif Aktif (Otomatis Menyesuaikan Peak Season 18 Des 2026 - 5 Jan 2027) */}
                <div className={`mt-2.5 p-3 rounded-2xl border transition-all ${
                  form.isHighSeason 
                    ? 'bg-gradient-to-r from-red-50/90 via-amber-50/80 to-red-50/60 border-red-300 text-red-950 shadow-xs' 
                    : 'bg-[#f0f7ff] border-[#0996f5]/20 text-[#102a56]'
                }`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                        form.isHighSeason ? 'bg-red-600 text-white shadow-xs' : 'bg-[#0996f5] text-white'
                      }`}>
                        {form.isHighSeason ? bLabels.peakRate : bLabels.regRate}
                      </span>
                      <span className="text-xs font-bold text-[#102a56] truncate">
                        {getLocalizedPackage(currentPkg, language).title}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1 text-right">
                      <span className="text-[10px] text-slate-500 font-medium">{bLabels.baseRateLabel}:</span>
                      <span className="font-mono font-black text-sm text-[#0996f5]">
                        {formatCurrencyByLang(
                          currentPkg.id === 'open-trip-malang' && form.startCity === 'batu'
                            ? (form.isHighSeason ? 375000 : 325000)
                            : currentPkg.id === 'open-trip-surabaya'
                            ? (openTripSbyInfo.isSaturday
                                ? (form.isHighSeason ? 450000 : 400000)
                                : (form.isHighSeason ? 800000 : 750000))
                            : form.isHighSeason && getHighSeasonBaseRate(currentPkg.id, openTripSbyInfo.isSaturday) > 0
                            ? getHighSeasonBaseRate(currentPkg.id, openTripSbyInfo.isSaturday)
                            : currentPkg.price,
                          language
                        )}
                      </span>
                      <span className="text-[11px] text-slate-600 font-medium">{getLocalizedPackage(currentPkg, language).priceUnit}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Start Location Specifics for Open Trip Malang/Batu */}
              {currentPkg.id === 'open-trip-malang' && (
                <div className="p-3.5 bg-[#e5f4ff]/60 border border-[#0996f5]/20 rounded-2xl space-y-2">
                  <label className="block text-xs font-bold text-[#102a56]">
                    {bLabels.selectCity}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, startCity: 'malang' }))}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-center cursor-pointer transition-all ${
                        form.startCity === 'malang'
                          ? 'bg-[#0996f5] text-white border-[#0996f5] shadow-xs'
                          : 'bg-white text-[#102a56] border-slate-200 hover:border-[#0996f5]'
                      }`}
                    >
                      <div>{bLabels.startMalang}</div>
                      <div className="text-[10px] opacity-80 font-normal">
                        {form.isHighSeason ? 'Rp 325rb / Rp 375rb (+Doc)' : 'Rp 275rb / Rp 325rb (+Doc)'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, startCity: 'batu' }))}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-center cursor-pointer transition-all ${
                        form.startCity === 'batu'
                          ? 'bg-[#0996f5] text-white border-[#0996f5] shadow-xs'
                          : 'bg-white text-[#102a56] border-slate-200 hover:border-[#0996f5]'
                      }`}
                    >
                      <div>{bLabels.startBatu}</div>
                      <div className="text-[10px] opacity-80 font-normal">
                        {form.isHighSeason ? 'Rp 375rb / Rp 425rb (+Doc)' : 'Rp 325rb / Rp 375rb (+Doc)'}
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* Start Route Connected to Calendar for Open Trip Surabaya (Sunrise mode) */}
              {currentPkg.id === 'open-trip-surabaya' && activeTripTimeMode !== 'panorama' && (
                <div className="p-3.5 bg-gradient-to-br from-blue-50/80 via-indigo-50/50 to-white border border-[#0996f5]/30 rounded-2xl space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-[#102a56] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#0996f5]" />
                      <span>{bLabels.openTripRouteTitle}</span>
                    </span>
                    <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full shadow-2xs ${
                      openTripSbyInfo.isSaturday 
                        ? 'bg-[#fff700] text-black border border-[#fff700]' 
                        : 'bg-blue-100 text-blue-950 border border-blue-300'
                    }`}>
                      {openTripSbyInfo.isSaturday ? bLabels.saturdayScheduleBadge : bLabels.weekdayScheduleBadge}
                    </span>
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-xs text-[#102a56]">
                          {openTripSbyInfo.isSaturday ? bLabels.openTripSbyTosariTitle : bLabels.openTripSbyMalangTitle}
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                          openTripSbyInfo.isSaturday ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'
                        }`}>
                          {openTripSbyInfo.isSaturday ? bLabels.singlePaxBadge : bLabels.min2PaxBadge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {openTripSbyInfo.isSaturday
                          ? bLabels.openTripSbySatDesc
                          : `${bLabels.openTripSbyWeekdayPrefix}${openTripSbyInfo.dayName}${bLabels.openTripSbyWeekdaySuffix}`}
                      </p>
                    </div>

                    <div className="text-right shrink-0 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold uppercase">{bLabels.ratePerPaxLabel}</div>
                      <div className="font-mono font-black text-sm text-[#0996f5]">
                        {form.isHighSeason
                          ? (openTripSbyInfo.isSaturday ? 'Rp 450.000' : 'Rp 800.000')
                          : (openTripSbyInfo.isSaturday ? 'Rp 400.000' : 'Rp 750.000')}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Documentation Toggle for Open Trip Malang/Batu (Unchanged) */}
              {currentPkg.category === 'open_trip' && currentPkg.id !== 'open-trip-surabaya' && (
                <div className="p-3.5 bg-[#e5f4ff]/60 border border-[#0996f5]/20 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#102a56] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-[#0996f5]" />
                      <span>{bLabels.docChoice}</span>
                    </span>
                    <span className="text-[11px] font-bold text-[#0996f5]">
                      {language === 'zh' ? '+5万印尼盾 / 人' : (language === 'en' ? '+IDR 50,000 / pax' : '+Rp 50.000 / org')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, includeDocumentation: false }))}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-center cursor-pointer transition-all ${
                        !form.includeDocumentation
                          ? 'bg-[#102a56] text-white border-[#102a56]'
                          : 'bg-white text-[#102a56] border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {bLabels.noDoc}
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, includeDocumentation: true }))}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-center cursor-pointer transition-all ${
                        form.includeDocumentation
                          ? 'bg-[#0996f5] text-white border-[#0996f5] shadow-xs'
                          : 'bg-white text-[#102a56] border-slate-200 hover:border-[#0996f5]'
                      }`}
                    >
                      {bLabels.plusDoc}
                    </button>
                  </div>
                </div>
              )}

              {/* Private Trip Add-ons: Fotografer (Foto & Video) + Drone 4K (Khusus Surabaya: Foto & Video sudah include, add-on hanya Drone) */}
              {isPrivateTrip && (
                <div className="p-3.5 bg-[#e5f4ff]/50 border border-[#0996f5]/25 rounded-2xl space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#102a56] flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-[#0996f5]" />
                        <span>{isSurabayaVip ? bLabels.surabayaDroneAddonTitle : bLabels.privateAddonsTitle}</span>
                      </span>
                      {form.paxCount > 0 && !isSurabayaVip && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white text-[#102a56] border border-slate-200">
                          {privateJeepCount} {currentPkg.id === 'long-jeep' ? 'Long Jeep' : 'Jeep'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {isSurabayaVip ? bLabels.surabayaDroneAddonSub : bLabels.privateAddonsSub}
                    </p>
                  </div>

                  {/* Khusus Private Trip Start Surabaya: Dokumentasi Foto & Video sudah include (bukan add-on) */}
                  {isSurabayaVip ? (
                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/70 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="text-xs font-bold text-emerald-900">
                          {bLabels.photographerSurabayaIncludedNote}
                        </span>
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-600 text-white shrink-0">
                        INCLUDE
                      </span>
                    </div>
                  ) : (
                    /* Add-on 1: Fotografer (Foto & Video) untuk Private Trip non-Surabaya */
                    <div className={`p-3 rounded-xl border transition-all space-y-2 ${
                      activePhotographerCount > 0
                        ? 'bg-white border-[#0996f5] shadow-2xs'
                        : 'bg-white/90 border-slate-200'
                    }`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#102a56] flex items-center gap-1.5">
                            <Camera className="w-3.5 h-3.5 text-[#0996f5] shrink-0" />
                            <span>{bLabels.photographerAddonTitle}</span>
                          </div>
                          <div className="text-[11px] font-semibold text-[#0996f5] mt-0.5">
                            +{formatRupiah(photographerUnitPrice)} {bLabels.photographerAddonUnit}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                photographerCount: Math.max(0, (prev.photographerCount || 0) - 1),
                              }))
                            }
                            disabled={activePhotographerCount <= 0}
                            className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-[#102a56] cursor-pointer disabled:opacity-40"
                            aria-label="Kurangi jumlah fotografer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <div className="min-w-[68px] text-center">
                            <div className="text-xs font-black text-[#102a56]">{activePhotographerCount}</div>
                            <div className="text-[10px] text-slate-500 leading-none">{bLabels.unitPhotographer}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                photographerCount: Math.min(10, (prev.photographerCount || 0) + 1),
                              }))
                            }
                            className="w-7 h-7 rounded-lg bg-[#0996f5] hover:bg-[#0880d4] text-white flex items-center justify-center cursor-pointer shadow-2xs"
                            aria-label="Tambah jumlah fotografer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px]">
                        <span className="text-slate-500">
                          {activePhotographerCount > 0
                            ? `${activePhotographerCount} ${bLabels.unitPhotographer} × ${formatRupiah(photographerUnitPrice)}`
                            : bLabels.withoutAddonBadge}
                        </span>
                        <span className={`font-mono font-bold ${activePhotographerCount > 0 ? 'text-[#0996f5]' : 'text-slate-400'}`}>
                          {activePhotographerCount > 0 ? `+${formatRupiah(photographerAddonPrice)}` : 'Rp 0'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Add-on 2: Drone Video Udara 4K */}
                  <div className={`p-3 rounded-xl border transition-all space-y-2 ${
                    activeDroneCount > 0
                      ? 'bg-gradient-to-br from-indigo-50/70 via-white to-blue-50/50 border-[#0996f5] shadow-2xs'
                      : 'bg-white/90 border-slate-200'
                  }`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#102a56] flex items-center gap-1.5">
                          <Video className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span>{bLabels.droneLabel.replace(':', '')}</span>
                        </div>
                        <div className="text-[11px] font-semibold text-indigo-600 mt-0.5">
                          +{formatRupiah(droneUnitPrice)} {bLabels.droneAddonUnit}
                        </div>
                        <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                          {bLabels.droneDesc}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => {
                              const nextDrone = Math.max(0, (prev.droneCount ?? (prev.includeDrone ? 1 : 0)) - 1);
                              return { ...prev, droneCount: nextDrone, includeDrone: nextDrone > 0 };
                            })
                          }
                          disabled={activeDroneCount <= 0}
                          className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-[#102a56] cursor-pointer disabled:opacity-40"
                          aria-label="Kurangi jumlah drone"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <div className="min-w-[68px] text-center">
                          <div className="text-xs font-black text-[#102a56]">{activeDroneCount}</div>
                          <div className="text-[10px] text-slate-500 leading-none">{bLabels.unitDrone}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => {
                              const nextDrone = Math.min(5, (prev.droneCount ?? (prev.includeDrone ? 1 : 0)) + 1);
                              return { ...prev, droneCount: nextDrone, includeDrone: nextDrone > 0 };
                            })
                          }
                          className="w-7 h-7 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center cursor-pointer shadow-2xs"
                          aria-label="Tambah jumlah drone"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px]">
                      <span className="text-slate-500">
                        {activeDroneCount > 0
                          ? `${activeDroneCount} ${bLabels.unitDrone} × ${formatRupiah(droneUnitPrice)}`
                          : bLabels.withoutAddonBadge}
                      </span>
                      <span className={`font-mono font-bold ${activeDroneCount > 0 ? 'text-indigo-600' : 'text-slate-400'}`}>
                        {activeDroneCount > 0 ? `+${formatRupiah(dronePrice)}` : 'Rp 0'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Long Jeep Options (Weekday / Weekend / High Season & Pickup Addon) */}
              {currentPkg.id === 'long-jeep' && (
                <div className="p-3.5 bg-[#e5f4ff]/60 border border-[#0996f5]/20 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-[#102a56]">{bLabels.longJeepRateCategory}</span>
                      <div className="text-[10px] text-slate-500">{bLabels.longJeepAutoDetermine}</div>
                    </div>
                    <span className={`text-[11px] font-black px-3 py-1 rounded-full shadow-xs ${
                      form.dayType === 'highseason' || form.isHighSeason
                        ? 'bg-[#ea0610] text-white'
                        : form.dayType === 'weekend'
                        ? 'bg-[#0996f5] text-white'
                        : 'bg-emerald-600 text-white'
                    }`}>
                      {form.dayType === 'highseason' || form.isHighSeason 
                        ? '🔥 Peak Season' 
                        : form.dayType === 'weekend' 
                        ? '🏖️ Weekend' 
                        : '💼 Weekday'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#102a56] mb-1.5">
                      {bLabels.extraPickupOptionLabel}
                    </label>
                    <select
                      value={form.pickupAreaExtra || 'none'}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          pickupAreaExtra: e.target.value as 'none' | 'malang' | 'batu',
                        }))
                      }
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-[#111318]"
                    >
                      <option value="none">{bLabels.longJeepBasecampOption}</option>
                      <option value="malang">{form.isHighSeason ? bLabels.longJeepMalangHigh : bLabels.longJeepMalangReg}</option>
                      <option value="batu">{form.isHighSeason ? bLabels.longJeepBatuHigh : bLabels.longJeepBatuReg}</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Pilihan Waktu Perjalanan: Sunrise vs Panorama */}
              {supportsSunrisePanorama && (() => {
                const sunriseTimeText =
                  isSurabayaVip
                    ? (language === 'en' ? 'Start Surabaya: 11:00 PM WIB (Night before)' : language === 'zh' ? '泗水 前一晚 23:00 出发' : 'Start Surabaya: Jam 23.00 WIB')
                    : isSukapura || isTosari
                    ? (language === 'en' ? 'Start Tosari/Sukapura: 03:00 AM WIB' : language === 'zh' ? 'Tosari/Sukapura 凌晨 03:00 出发' : 'Start Tosari / Sukapura: Pukul 03.00 pagi')
                    : isGubugklakah
                    ? (language === 'en' ? 'Start Gubugklakah: 02:00 AM WIB' : language === 'zh' ? 'Gubugklakah 凌晨 02:00 出发' : 'Start Gubugklakah: Pukul 02.00 pagi')
                    : (language === 'en' ? 'Start Malang / Batu: 11:00 PM WIB (Night before)' : language === 'zh' ? '玛琅/巴图 前一晚 23:00 出发' : 'Start Malang / Batu: Jam 23.00 WIB');

                const panoramaTimeText = isSurabayaVip
                  ? (language === 'en' ? 'Start Surabaya: Depart 09:00 AM WIB' : language === 'zh' ? '泗水出发：上午 09:00' : 'Start Surabaya: Berangkat jam 09.00 pagi')
                  : isTosari
                  ? (language === 'en' ? 'Start Tosari: Depart 12:00 PM WIB' : language === 'zh' ? 'Tosari 出发：中午 12:00' : 'Start Tosari: Berangkat jam 12.00 siang')
                  : isSukapura
                  ? (language === 'en' ? 'Start Sukapura: Depart 12:00 PM WIB' : language === 'zh' ? 'Sukapura 出发：中午 12:00' : 'Start Sukapura: Berangkat jam 12.00 siang')
                  : isGubugklakah
                  ? (language === 'en' ? 'Start Gubugklakah: Depart 11:00 AM WIB' : language === 'zh' ? 'Gubugklakah 出发：上午 11:00' : 'Start Gubugklakah: Berangkat jam 11.00 siang')
                  : (language === 'en' ? 'Start Malang / Batu: Depart 10:00 – 11:00 AM WIB' : language === 'zh' ? '玛琅/巴图出发：10:00 – 11:00' : 'Start Malang / Batu: Berangkat jam 10.00 – 11.00 siang');

                const panoramaBadgeText = isSurabayaVip
                  ? (language === 'en' ? 'Morning – Afternoon' : language === 'zh' ? '上午至傍晚' : 'Pagi – Sore')
                  : bLabels.panoramaSimpleBadge;

                return (
                  <div className="p-3.5 bg-[#e5f4ff]/60 border border-[#0996f5]/20 rounded-2xl space-y-2.5">
                    <label className="block text-xs font-bold text-[#102a56] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#0996f5]" />
                      <span>{bLabels.tripTimeChoiceLabel}</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, tripTimeMode: 'sunrise' }))}
                        aria-pressed={activeTripTimeMode === 'sunrise'}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all flex items-start gap-2.5 ${
                          activeTripTimeMode === 'sunrise'
                            ? 'bg-[#0996f5] text-white border-[#0996f5] shadow-xs'
                            : 'bg-white text-[#102a56] border-slate-200 hover:border-[#0996f5]'
                        }`}
                      >
                        <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 mt-0.5 ${
                          activeTripTimeMode === 'sunrise'
                            ? 'bg-white border-white text-[#0996f5]'
                            : 'bg-white border-slate-300 text-transparent'
                        }`}>
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-extrabold flex items-center gap-1">
                              <Sun className={`w-3.5 h-3.5 shrink-0 ${activeTripTimeMode === 'sunrise' ? 'text-[#fff700]' : 'text-amber-500'}`} />
                              <span>{bLabels.sunriseOptionTitle}</span>
                            </span>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              activeTripTimeMode === 'sunrise' ? 'bg-white/20 text-white' : 'bg-amber-50 text-amber-800'
                            }`}>
                              {bLabels.sunriseSimpleBadge}
                            </span>
                          </div>
                          <div className={`text-[11px] mt-1 font-medium ${activeTripTimeMode === 'sunrise' ? 'text-blue-50' : 'text-slate-600'}`}>
                            {sunriseTimeText}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, tripTimeMode: 'panorama' }))}
                        aria-pressed={activeTripTimeMode === 'panorama'}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all flex items-start gap-2.5 ${
                          activeTripTimeMode === 'panorama'
                            ? 'bg-[#102a56] text-white border-[#102a56] shadow-xs'
                            : 'bg-white text-[#102a56] border-slate-200 hover:border-[#0996f5]'
                        }`}
                      >
                        <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 mt-0.5 ${
                          activeTripTimeMode === 'panorama'
                            ? 'bg-white border-white text-[#102a56]'
                            : 'bg-white border-slate-300 text-transparent'
                        }`}>
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-extrabold flex items-center gap-1">
                              <Mountain className={`w-3.5 h-3.5 shrink-0 ${activeTripTimeMode === 'panorama' ? 'text-sky-300' : 'text-[#0996f5]'}`} />
                              <span>{bLabels.panoramaOptionTitle}</span>
                            </span>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              activeTripTimeMode === 'panorama' ? 'bg-white/20 text-white' : 'bg-sky-50 text-sky-800'
                            }`}>
                              {panoramaBadgeText}
                            </span>
                          </div>
                          <div className={`text-[11px] mt-1 font-medium ${activeTripTimeMode === 'panorama' ? 'text-slate-200' : 'text-slate-600'}`}>
                            {panoramaTimeText}
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Date & Interactive Pax Count */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-[#102a56] flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#0996f5]" />
                      <span>{activeTripTimeMode === 'panorama' ? bLabels.selectDatePanorama : bLabels.selectDate}</span>
                      <span className="text-[#ea0610] font-black">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowHighSeasonCalendar(true)}
                      className="text-[10px] text-[#0996f5] hover:underline font-bold flex items-center gap-0.5 cursor-pointer"
                    >
                      <Flame className="w-3 h-3 text-red-500" />
                      <span>{bLabels.calSeason}</span>
                    </button>
                  </div>
                  <input
                    type="date"
                    required
                    value={form.travelDate}
                    onChange={(e) => handleTravelDateChange(e.target.value)}
                    className={`w-full bg-[#f8fafc] border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#111318] focus:outline-none font-medium transition-colors ${
                      formErrors.travelDate ? 'border-rose-500 bg-rose-50/20' : 'border-slate-300 focus:border-[#0996f5] focus:bg-white'
                    }`}
                  />
                  {formErrors.travelDate && (
                    <div className="text-[11px] text-rose-600 font-bold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{formErrors.travelDate}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#102a56] mb-1.5 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#0996f5]" />
                    <span>{currentPkg.category === 'trail' ? bLabels.selectMotor : bLabels.selectPax}</span>
                    <span className="text-[#ea0610] font-black">*</span>
                  </label>

                  {/* Stepper */}
                  <div className="flex items-center gap-2">
                    <div className={`flex items-center justify-between rounded-xl p-1 w-full border transition-colors ${
                      formErrors.paxCount ? 'border-rose-500 bg-rose-50/30' : 'bg-[#f8fafc] border-slate-300'
                    }`}>
                      <button
                        type="button"
                        onClick={() => updatePax(-1)}
                        disabled={
                          form.paxCount <= (currentPkg.id === 'open-trip-surabaya' && !openTripSbyInfo.isSaturday ? 2 : 0)
                        }
                        className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold transition-all cursor-pointer ${
                          form.paxCount <= (currentPkg.id === 'open-trip-surabaya' && !openTripSbyInfo.isSaturday ? 2 : 0)
                            ? 'opacity-30 text-slate-400 cursor-not-allowed bg-slate-200'
                            : 'bg-white hover:bg-[#e5f4ff] text-[#102a56] hover:text-[#0996f5] shadow-xs active:scale-95'
                        }`}
                        aria-label="Kurangi peserta"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <div className="flex flex-col items-center justify-center px-3">
                        <span className={`font-mono text-base font-black tabular-nums ${form.paxCount === 0 ? 'text-rose-600' : 'text-[#102a56]'}`}>
                          {form.paxCount}
                        </span>
                        <span className="text-[10px] text-slate-500 font-medium">
                          {currentPkg.category === 'trail' ? bLabels.unitMotor : bLabels.unitPax}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => updatePax(1)}
                        className="w-9 h-9 rounded-lg bg-[#0996f5] hover:bg-[#0782d6] text-white flex items-center justify-center font-bold shadow-xs transition-all cursor-pointer active:scale-95"
                        aria-label="Tambah peserta"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {formErrors.paxCount && (
                    <div className="text-[11px] text-rose-600 font-bold mt-1.5 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{formErrors.paxCount}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Dynamic Trip & Sunrise Schedule Alert Card (only for Sunrise; omitted for Panorama as requested) */}
              {activeTripTimeMode !== 'panorama' && tripSchedule.sunriseDateFormatted && (
                <div className="p-3.5 bg-gradient-to-br from-yellow-50/70 via-blue-50/30 to-white border border-[#fff700]/70 rounded-2xl text-xs space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-[#102a56] flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-yellow-600" />
                      <span>{bLabels.pickupScheduleHeader}</span>
                    </span>
                    <span className="text-[10px] bg-[#fff700] text-black font-black px-2 py-0.5 rounded-full shadow-2xs border border-[#fff700]">
                      {bLabels.routeLabel} {tripSchedule.locationLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="bg-white/95 p-2.5 rounded-xl border border-blue-200/70 shadow-xs">
                      <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">{bLabels.pickupStepLabel}</div>
                      <div className="font-extrabold text-[#102a56] text-xs mt-0.5">{tripSchedule.pickupDateFormatted}</div>
                      <div className="text-[11px] text-blue-700 font-black mt-0.5">
                        {bLabels.atPrefix}{tripSchedule.pickupTime} {tripSchedule.pattern === 'malang_batu_surabaya' ? bLabels.previousNightBadge : bLabels.earlyMorningBadge}
                      </div>
                    </div>

                    <div className="bg-white/95 p-2.5 rounded-xl border border-[#fff700]/50 shadow-xs">
                      <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">{bLabels.sunriseStepLabel}</div>
                      <div className="font-extrabold text-[#102a56] text-xs mt-0.5">{tripSchedule.sunriseDateFormatted}</div>
                      <div className="text-[11px] text-yellow-800 font-black mt-0.5">{bLabels.atPrefix}{tripSchedule.sunriseTime} {bLabels.morningBadge}</div>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-700 bg-white/95 p-3 rounded-xl border border-[#fff700]/40 flex items-start gap-2 leading-relaxed">
                    <Info className="w-4 h-4 text-[#0996f5] shrink-0 mt-0.5" />
                    <span>{tripSchedule.explanation}</span>
                  </div>
                </div>
              )}

              {/* Automatic Season Status & WNA Stepper */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className={`p-3 rounded-xl border flex items-center gap-2.5 transition-colors ${
                  form.isHighSeason 
                    ? 'bg-red-50/80 border-red-200 text-red-900' 
                    : 'bg-emerald-50/60 border-emerald-200/80 text-emerald-950'
                }`}>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    form.isHighSeason ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-700'
                  }`}>
                    {form.isHighSeason ? <Flame className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                  </div>
                  <div className="text-xs min-w-0">
                    <div className="font-bold flex items-center gap-1.5">
                      <span>{bLabels.seasonStatusLabel}</span>
                      <span className={`text-[10px] font-black px-1.5 py-0.2 rounded-md ${
                        form.isHighSeason ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
                      }`}>
                        {form.isHighSeason ? bLabels.peakSeasonBadge : bLabels.regularSeasonBadge}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-600 truncate mt-0.5">
                      {form.isHighSeason 
                        ? (highSeasonCheck.seasonName || bLabels.peakSeasonActiveNote) 
                        : bLabels.regularSeasonActiveNote}
                    </div>
                  </div>
                </div>

                {/* Foreigner / WNA Count */}
                <div className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                  <div className="text-xs">
                    <div className="font-bold text-[#102a56]">{bLabels.foreignLabel}</div>
                    <div className="text-[10px] text-slate-500">{bLabels.foreignCharge}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateWna(-1)}
                      disabled={(form.wnaCount || 0) <= 0}
                      className={`w-7 h-7 rounded-md flex items-center justify-center text-xs font-bold transition-all cursor-pointer ${
                        (form.wnaCount || 0) <= 0
                          ? 'opacity-30 text-slate-400 bg-slate-100 cursor-not-allowed'
                          : 'bg-[#e5f4ff] text-[#102a56] hover:bg-[#0996f5] hover:text-white'
                      }`}
                      aria-label="Kurangi WNA"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center font-mono font-bold text-xs text-[#102a56]">
                      {form.wnaCount || 0}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateWna(1)}
                      className="w-7 h-7 rounded-md bg-[#0996f5] text-white flex items-center justify-center text-xs font-bold hover:bg-[#0782d6] transition-all cursor-pointer"
                      aria-label="Tambah WNA"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Customer Contact Details */}
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#102a56] mb-1.5">
                      {bLabels.nameLabel} <span className="text-[#ea0610] font-black">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={bLabels.namePlaceholder}
                      value={form.fullName}
                      onChange={(e) => {
                        setForm({ ...form, fullName: e.target.value });
                        clearFieldError('fullName');
                      }}
                      className={`w-full bg-[#f8fafc] border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#111318] focus:outline-none transition-colors ${
                        formErrors.fullName ? 'border-rose-500 bg-rose-50/20' : 'border-slate-300 focus:border-[#0996f5] focus:bg-white'
                      }`}
                    />
                    {formErrors.fullName && (
                      <div className="text-[11px] text-rose-600 font-bold mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{formErrors.fullName}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#102a56] mb-1.5">
                      {bLabels.waLabel} <span className="text-[#ea0610] font-black">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="0812xxxxxxx"
                      value={form.whatsappNumber}
                      onChange={(e) => {
                        setForm({ ...form, whatsappNumber: e.target.value });
                        clearFieldError('whatsappNumber');
                      }}
                      className={`w-full bg-[#f8fafc] border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#111318] focus:outline-none transition-colors ${
                        formErrors.whatsappNumber ? 'border-rose-500 bg-rose-50/20' : 'border-slate-300 focus:border-[#0996f5] focus:bg-white'
                      }`}
                    />
                    {formErrors.whatsappNumber && (
                      <div className="text-[11px] text-rose-600 font-bold mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{formErrors.whatsappNumber}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Email Address (MANDATORY) */}
                <div>
                  <label className="block text-xs font-bold text-[#102a56] mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-[#0996f5]" />
                      <span>{bLabels.emailLabel}</span>
                      <span className="text-[#ea0610] font-black">*</span>
                    </span>
                    <span className="text-[10px] text-slate-500 font-normal">{bLabels.emailSub}</span>
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="nama.anda@gmail.com"
                    value={form.email}
                    onChange={(e) => {
                      setForm({ ...form, email: e.target.value });
                      clearFieldError('email');
                    }}
                    className={`w-full bg-[#f8fafc] border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#111318] focus:outline-none font-medium transition-colors ${
                      formErrors.email ? 'border-rose-500 bg-rose-50/20' : 'border-slate-300 focus:border-[#0996f5] focus:bg-white'
                    }`}
                  />
                  {formErrors.email && (
                    <div className="text-[11px] text-rose-600 font-bold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{formErrors.email}</span>
                    </div>
                  )}
                </div>

                {/* Pickup Address */}
                <div>
                  <label className="block text-xs font-bold text-[#102a56] mb-1.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#0996f5]" />
                    <span>{bLabels.pickupLabel}</span>
                    <span className="text-[#ea0610] font-black">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={bLabels.pickupPlaceholder}
                    value={form.pickupAddress}
                    onChange={(e) => {
                      setForm({ ...form, pickupAddress: e.target.value });
                      clearFieldError('pickupAddress');
                    }}
                    className={`w-full bg-[#f8fafc] border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#111318] focus:outline-none transition-colors ${
                      formErrors.pickupAddress ? 'border-rose-500 bg-rose-50/20' : 'border-slate-300 focus:border-[#0996f5] focus:bg-white'
                    }`}
                  />
                  {formErrors.pickupAddress && (
                    <div className="text-[11px] text-rose-600 font-bold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{formErrors.pickupAddress}</span>
                    </div>
                  )}
                </div>

                {/* Catatan Khusus Opsional */}
                <div>
                  <label className="block text-xs font-bold text-[#102a56] mb-1.5">
                    {bLabels.notesLabel}
                  </label>
                  <input
                    type="text"
                    placeholder={bLabels.notesPlaceholder}
                    value={form.specialNotes || ''}
                    onChange={(e) => setForm({ ...form, specialNotes: e.target.value })}
                    className="w-full bg-[#f8fafc] border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-[#111318] focus:outline-none focus:border-[#0996f5] focus:bg-white"
                  />
                </div>

                {/* Kolom Kode Voucher */}
                <VoucherInputSection
                  appliedVoucher={appliedVoucher}
                  effectiveDiscount={appliedVoucherDiscount}
                  onApplyVoucher={setAppliedVoucher}
                  onRemoveVoucher={() => setAppliedVoucher(null)}
                />
              </div>

              {/* REALTIME CALCULATION SUMMARY & TOTAL HARGA */}
              <div className="bg-[#e5f4ff] border border-[#0996f5]/25 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
                <div className="text-xs font-bold text-[#102a56] uppercase tracking-wider pb-2 border-b border-[#0996f5]/20 flex items-center justify-between">
                  <span>{bLabels.invoiceSummary}</span>
                  <span className="text-[11px] text-[#0996f5] font-mono font-extrabold">{bookingCode}</span>
                </div>

                <div className="space-y-2 text-xs text-[#111318]/90">
                  <div className="flex justify-between">
                    <span className="text-slate-600">{bLabels.pkgLabel}</span>
                    <span className="font-bold text-[#102a56] text-right max-w-[240px] truncate">
                      {currentPkg.title}
                    </span>
                  </div>

                  {supportsSunrisePanorama && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">{bLabels.tripTimeSummaryLabel}</span>
                      <span className="font-bold text-[#102a56]">
                        {activeTripTimeMode === 'panorama'
                          ? `${bLabels.panoramaOptionTitle} (${tripSchedule.pickupTime})`
                          : `${bLabels.sunriseOptionTitle} (${tripSchedule.pickupTime})`}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between">
                    <span className="text-slate-600">{bLabels.pickupPointLabel}</span>
                    <span className="font-bold text-[#102a56]">
                      {form.startCity === 'batu' ? (language === 'zh' ? '巴图市区' : language === 'en' ? 'Batu City' : 'Kota Batu') : currentPkg.startLocationName}
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-600">{bLabels.baseRateLabel} ({form.paxCount} {currentPkg.category === 'trail' ? bLabels.unitMotor : bLabels.unitPax}):</span>
                    <span className="font-mono tabular-nums font-bold text-[#102a56]">
                      {form.paxCount === 0 ? 'Rp 0' : formatRupiah(basePrice)}
                    </span>
                  </div>

                  {currentPkg.category === 'open_trip' && currentPkg.id !== 'open-trip-surabaya' && (
                    <div className="flex justify-between text-slate-600">
                      <span>{bLabels.docChoice.replace(':', '')}:</span>
                      <span className="font-bold text-[#0996f5]">
                        {form.includeDocumentation ? bLabels.plusDoc : bLabels.noDoc}
                      </span>
                    </div>
                  )}

                  {isPrivateTrip && isSurabayaVip && (
                    <div className="flex justify-between text-slate-600">
                      <span>Dokumentasi Foto &amp; Video:</span>
                      <span className="font-bold text-emerald-700">Sudah Include</span>
                    </div>
                  )}

                  {isPrivateTrip && !isSurabayaVip && activePhotographerCount > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Add-on Fotografer Foto &amp; Video ({activePhotographerCount}x):</span>
                      <span className="font-mono tabular-nums text-[#0996f5] font-bold">+{formatRupiah(photographerAddonPrice)}</span>
                    </div>
                  )}

                  {isPrivateTrip && !isSurabayaVip && activePhotographerCount === 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Add-on Fotografer Foto &amp; Video:</span>
                      <span className="font-semibold text-slate-500">
                        {bLabels.withoutAddonBadge}
                      </span>
                    </div>
                  )}

                  {wnaSurcharge > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>{language === 'en' ? 'Foreigner Surcharge' : language === 'zh' ? '外籍游客附加门票' : 'Charge WNA'} ({form.wnaCount}x):</span>
                      <span className="font-mono tabular-nums text-[#0996f5] font-bold">+{formatRupiah(wnaSurcharge)}</span>
                    </div>
                  )}

                  {dronePrice > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Add-on Drone Udara 4K ({activeDroneCount}x):</span>
                      <span className="font-mono tabular-nums text-[#0996f5] font-bold">+{formatRupiah(dronePrice)}</span>
                    </div>
                  )}
                  {appliedVoucher && appliedVoucherDiscount > 0 && (
                    <>
                      <div className="flex justify-between text-slate-600 pt-1 border-t border-[#0996f5]/15">
                        <span>{bLabels.subtotalBeforeDiscountLabel}</span>
                        <span className="font-mono tabular-nums font-bold text-slate-700">{formatRupiah(subtotalBeforeVoucher)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-bold">
                        <span>{bLabels.voucherSummaryRow} ({appliedVoucher.code}):</span>
                        <span className="font-mono tabular-nums">-{formatRupiah(appliedVoucherDiscount)}</span>
                      </div>
                    </>
                  )}
                </div>

                {/* Total Grand Price */}
                <div className="pt-3 border-t border-[#0996f5]/20">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs sm:text-sm font-bold text-[#102a56]">{bLabels.totalEstimated}</span>
                    <span className="text-xl sm:text-2xl font-black text-[#102a56] font-mono tabular-nums">
                      {formatRupiah(grandTotal)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-xs text-slate-600 mt-1">
                    <span>{bLabels.dpEstimated}</span>
                    <span className="font-mono text-emerald-700 font-black text-sm sm:text-base">{formatRupiah(downPaymentEstimated)}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1.5">
                    {bLabels.dpNote}
                  </p>
                </div>
              </div>

              {/* TOMBOL LANJUTKAN RESERVASI (DI PALING BAWAH SETELAH TOTAL HARGA) */}
              <div className="pt-2 space-y-3">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-4 px-6 text-xs sm:text-sm font-black text-white bg-gradient-to-r from-[#102a56] via-[#0996f5] to-emerald-600 hover:opacity-95 rounded-2xl transition-all shadow-xl shadow-[#0996f5]/25 flex items-center justify-center gap-2.5 cursor-pointer active:scale-98"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-white" />
                      <span>{bLabels.submittingBtn}</span>
                    </>
                  ) : (
                    <>
                      <span>{bLabels.proceedBtn}</span>
                      <ArrowRight className="w-4 h-4 text-[#fff700]" />
                    </>
                  )}
                </button>

                <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-500 text-center">
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{bLabels.guaranteed}</span>
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>{bLabels.autoInvoice}</span>
                  <span className="text-slate-300">•</span>
                  <span>{bLabels.legalAccount}</span>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Modal Kalender Resmi High Season TNBTS */}
      {showHighSeasonCalendar && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4 animate-fadeIn">
          <div className="w-full max-w-lg bg-white rounded-3xl p-5 sm:p-6 shadow-2xl relative border border-slate-200 text-[#111318] max-h-[85vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setShowHighSeasonCalendar(false)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Tutup"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-red-600 to-orange-500 flex items-center justify-center text-white shadow-md">
                <Flame className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#102a56]">{bLabels.hsCalTitle}</h3>
                <p className="text-xs text-slate-500">{bLabels.hsCalSub}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 mb-3 leading-relaxed">
              {bLabels.hsCalDesc}
            </p>

            <div className="space-y-2.5 max-h-[50vh] overflow-y-auto pr-1">
              {HIGH_SEASON_PERIODS.map((period, idx) => (
                <div key={idx} className="p-3 bg-slate-50 hover:bg-red-50/50 rounded-2xl border border-slate-200 transition-colors">
                  <div className="flex items-center justify-between text-xs font-bold text-[#102a56]">
                    <span>{period.name}</span>
                    <span className="text-[10px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-black">Peak Season</span>
                  </div>
                  <div className="text-xs font-mono font-bold text-red-600 mt-1">
                    📅 {period.startDate} s/d {period.endDate}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {period.description}
                  </div>
                </div>
              ))}
              <div className="p-3 bg-amber-50/80 rounded-2xl border border-amber-200 text-[11px] text-amber-950 leading-relaxed flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">
                    {language === 'zh' ? '6月 – 7月说明：' : language === 'en' ? 'June – July Note: ' : 'Catatan Juni – Juli: '}
                  </span>
                  {HIGH_SEASON_SCHOOL_HOLIDAY_NOTE[language] || HIGH_SEASON_SCHOOL_HOLIDAY_NOTE.id}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowHighSeasonCalendar(false)}
              className="mt-5 w-full py-2.5 bg-[#0996f5] hover:bg-[#0782d6] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-md"
            >
              {bLabels.hsCalClose}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
