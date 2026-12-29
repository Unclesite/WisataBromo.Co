import React, { useState, useMemo, useEffect } from 'react';
import { 
  X, ArrowLeft, ArrowRight, Calendar, Sparkles, CheckCircle2, 
  RefreshCw, MessageCircle, AlertCircle, Copy, Check, Clock
} from 'lucide-react';
import { 
  PicnicPackage, PicnicLocation, PicnicAddon, BirthdayDetails, SelectedMenuQuantities
} from '../../types/picnic';
import { PICNIC_LOCATIONS, PICNIC_ADDONS } from '../../data/picnicData';
import { calculatePicnicPricing, formatRupiah } from '../../utils/picnicPricingEngine';
import { buildPicnicMenuPayload, PICNIC_BREAKFAST_TIMES } from '../../utils/picnicMenuHelpers';
import { QuantityMenuSelector } from './QuantityMenuSelector';
import { FixedPackageContents } from './FixedPackageContents';
import { LocationSelector } from './LocationSelector';
import { DecorationColorSelector } from './DecorationColorSelector';
import { PaxSelector } from './PaxSelector';
import { AddonSelector } from './AddonSelector';
import { PicnicPricingSummary } from './PicnicPricingSummary';
import { saveBookingToFirestore } from '../../services/firestoreBookingService';
import { triggerBookingEmailNotification } from '../../services/emailNotificationService';
import { VoucherInputSection, AppliedVoucherState } from '../VoucherInputSection';

interface PicnicBookingModalProps {
  packageItem: PicnicPackage | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenJeepBooking?: () => void;
}

export const PicnicBookingModal: React.FC<PicnicBookingModalProps> = ({
  packageItem,
  isOpen,
  onClose,
  onOpenJeepBooking
}) => {
  // Step state: 1 = Pax & Menu Quantities, 2 = Date, Breakfast Time, Decor, Location & Addons, 3 = Customer Info, 4 = Success
  const [currentStep, setCurrentStep] = useState<number>(1);

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const defaultDateStr = tomorrow.toISOString().split('T')[0];

  const [tripDate, setTripDate] = useState<string>(defaultDateStr);
  const [breakfastTime, setBreakfastTime] = useState<string>('07:00');
  const [paxCount, setPaxCount] = useState<number>(packageItem?.minPax || 4);
  const [selectedLocation, setSelectedLocation] = useState<PicnicLocation>(
    PICNIC_LOCATIONS.find((l) => l.active) || PICNIC_LOCATIONS[0]
  );
  const [selectedDecorationColor, setSelectedDecorationColor] = useState<string>('Coklat Putih');
  // Quantities: groupId -> { itemName: qty }
  const [menuQuantities, setMenuQuantities] = useState<SelectedMenuQuantities>({});
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [birthdayDetails, setBirthdayDetails] = useState<BirthdayDetails>({});

  // Customer Contact State
  const [fullName, setFullName] = useState<string>('');
  const [whatsappNumber, setWhatsappNumber] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('bca');
  const [specialNotes, setSpecialNotes] = useState<string>('');

  // Status
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmedBookingCode, setConfirmedBookingCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [waVerifiedClicked, setWaVerifiedClicked] = useState<boolean>(false);
  const [showWaWarning, setShowWaWarning] = useState<boolean>(false);
  const [appliedVoucher, setAppliedVoucher] = useState<AppliedVoucherState | null>(null);

  // Reset selections cleanly whenever packageItem changes
  useEffect(() => {
    if (packageItem) {
      setCurrentStep(1);
      setPaxCount(packageItem.minPax || 4);
      setMenuQuantities({});
      setErrorMessage(null);
      setConfirmedBookingCode(null);
      setWaVerifiedClicked(false);
      setShowWaWarning(false);
    }
  }, [packageItem?.id]);

  // Selected addons objects
  const selectedAddons = useMemo(() => {
    return PICNIC_ADDONS.filter((a) => selectedAddonIds.includes(a.id));
  }, [selectedAddonIds]);

  // Centralized merged menu payload (handles snack-1 + snack-2 and fixed package sections)
  const builtMenuPayload = useMemo(() => {
    if (!packageItem) {
      return {
        structuredSelectedMenus: {},
        flatSelectedMenuItems: [] as string[],
        categorizedLines: [] as string[],
        includedMenus: [] as Array<{ sectionTitle: string; items: string[] }>,
        categoryTextMap: { makanan: '', snack: '', dessert: '', minuman: '' },
      };
    }
    return buildPicnicMenuPayload(packageItem, menuQuantities);
  }, [packageItem, menuQuantities]);

  // Pricing calculation
  const pricing = useMemo(() => {
    if (!packageItem) {
      return {
        packagePrice: 0,
        paxCount: 4,
        packageSubtotal: 0,
        surcharge: 0,
        locationFee: 0,
        addonsSubtotal: 0,
        discount: 0,
        grandTotal: 0,
        downPayment: 0,
      };
    }
    const raw = calculatePicnicPricing({
      packageItem,
      paxCount,
      location: selectedLocation,
      selectedAddons
    });
    const discount = appliedVoucher ? Math.min(appliedVoucher.discountAmount, raw.grandTotal) : 0;
    const grandTotal = Math.max(0, raw.grandTotal - discount);
    const downPayment = Math.round(grandTotal * 0.3);
    return {
      ...raw,
      discount,
      grandTotal,
      downPayment
    };
  }, [packageItem, paxCount, selectedLocation, selectedAddons, appliedVoucher]);

  // Validate ALL selectionGroups (including minuman on fixed packages like BBQ, BBQ+Suki, Ngemie, Ultimate!)
  const menuValidation = useMemo(() => {
    const groups = packageItem?.selectionGroups || [];
    const errors: string[] = [];

    groups.forEach((g) => {
      const gQuantities = menuQuantities[g.id || ''] || {};
      const totalInGroup = Object.values(gQuantities).reduce(
        (sum: number, q: number) => sum + (Number(q) || 0),
        0
      );
      if (totalInGroup < paxCount) {
        errors.push(`Pilihan "${g.title}" kurang ${paxCount - totalInGroup} porsi (${totalInGroup}/${paxCount})`);
      } else if (totalInGroup > paxCount) {
        errors.push(`Pilihan "${g.title}" kelebihan ${totalInGroup - paxCount} porsi (${totalInGroup}/${paxCount})`);
      }
    });

    return {
      isValid: errors.length === 0,
      errors,
    };
  }, [packageItem, menuQuantities, paxCount]);

  if (!isOpen || !packageItem) return null;

  // Handlers
  const handleMenuQuantityChange = (groupId: string, itemName: string, newQty: number) => {
    setMenuQuantities((prev: SelectedMenuQuantities) => {
      const groupPrev = prev[groupId] || {};
      const updatedGroup = { ...groupPrev, [itemName]: newQty };
      if (newQty <= 0) {
        delete updatedGroup[itemName];
      }
      return { ...prev, [groupId]: updatedGroup };
    });
  };

  const handlePaxChange = (newPax: number) => {
    const safePax = Math.max(2, Math.min(50, Math.round(newPax) || 2));
    setPaxCount(safePax);
  };

  const handleToggleAddon = (addon: PicnicAddon) => {
    setSelectedAddonIds((prev) => {
      const exists = prev.includes(addon.id);
      if (exists) {
        return prev.filter((id) => id !== addon.id);
      } else {
        if (addon.category === 'birthday') {
          const nonBirthdayIds = prev.filter(id => {
            const item = PICNIC_ADDONS.find(a => a.id === id);
            return item && item.category !== 'birthday';
          });
          return [...nonBirthdayIds, addon.id];
        }
        return [...prev, addon.id];
      }
    });
  };

  const handleUpdateBirthdayDetails = (details: Partial<BirthdayDetails>) => {
    setBirthdayDetails((prev) => ({
      ...prev,
      ...details
    }));
  };

  const generateBookingCode = () => {
    const d = new Date();
    const yy = String(d.getFullYear()).slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const random = Math.floor(1000 + Math.random() * 9000);
    return `WB-PICNIC-${yy}${mm}${dd}-${random}`;
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!menuValidation.isValid) {
      setErrorMessage(menuValidation.errors[0] || 'Mohon lengkapi jumlah porsi menu makanan & minuman.');
      return;
    }
    if (!fullName.trim()) {
      setErrorMessage('Nama lengkap wajib diisi');
      return;
    }
    if (!whatsappNumber.trim()) {
      setErrorMessage('Nomor WhatsApp aktif wajib diisi');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setErrorMessage('Alamat email valid wajib diisi untuk penerimaan invoice');
      return;
    }
    if (!selectedLocation || !selectedLocation.active) {
      setErrorMessage('Silakan pilih lokasi piknik yang aktif');
      return;
    }

    setIsSubmitting(true);

    const bookingCode = generateBookingCode();
    const {
      structuredSelectedMenus,
      flatSelectedMenuItems,
      includedMenus,
    } = builtMenuPayload;

    const addonsPayload = selectedAddons.map((a) => {
      const item: Record<string, any> = {
        id: a.id,
        name: a.name,
        price: a.price
      };
      if (a.category === 'birthday') {
        const cleanBday: Record<string, string> = {};
        if (birthdayDetails.balloonColor) cleanBday.balloonColor = birthdayDetails.balloonColor;
        if (birthdayDetails.letterText) cleanBday.letterText = birthdayDetails.letterText;
        if (birthdayDetails.cakeText) cleanBday.cakeText = birthdayDetails.cakeText;
        item.details = cleanBday;
      }
      return item;
    });

    const isBirthdaySelected = selectedAddons.some((a) => a.category === 'birthday');
    const cleanBirthdayDetails: Record<string, string> = {};
    if (isBirthdaySelected) {
      if (birthdayDetails.balloonColor) cleanBirthdayDetails.balloonColor = birthdayDetails.balloonColor;
      if (birthdayDetails.letterText) cleanBirthdayDetails.letterText = birthdayDetails.letterText;
      if (birthdayDetails.cakeText) cleanBirthdayDetails.cakeText = birthdayDetails.cakeText;
    }

    const bookingPayloadData: Record<string, any> = {
      bookingCode,
      bookingType: 'PICNIC',
      tripDate,
      breakfastTime,
      pickupTime: breakfastTime,
      fullName: fullName.trim(),
      whatsappNumber: whatsappNumber.trim(),
      email: email.trim(),
      packageTitle: `Picnic Experience: ${packageItem.name}`,
      packageId: packageItem.id,
      packageName: packageItem.name,
      packagePrice: packageItem.pricePerPax,
      paxCount,
      wnaCount: 0,
      pickupAddress: `Lokasi Piknik: ${selectedLocation.name} (TNBTS)`,
      locationId: selectedLocation.id,
      locationName: selectedLocation.name,
      decorationColor: selectedDecorationColor,
      selectedMenus: structuredSelectedMenus,
      selectedMenuItems: flatSelectedMenuItems,
      includedMenus,
      addons: addonsPayload,
      packageSubtotal: pricing.packageSubtotal,
      surcharge: pricing.surcharge,
      locationTransportFee: pricing.locationFee,
      addonsSubtotal: pricing.addonsSubtotal,
      grandTotal: pricing.grandTotal,
      downPayment: pricing.downPayment,
      paymentMethod,
      paymentProofName: '',
      status: 'WAITING_DP',
      createdAt: new Date().toISOString()
    };

    if (isBirthdaySelected && Object.keys(cleanBirthdayDetails).length > 0) {
      bookingPayloadData.birthdayDetails = cleanBirthdayDetails;
    }
    if (specialNotes.trim()) {
      bookingPayloadData.specialNotes = specialNotes.trim();
    }
    if (appliedVoucher && pricing.discount > 0) {
      bookingPayloadData.voucherCode = appliedVoucher.code;
      bookingPayloadData.voucherDiscount = pricing.discount;
    }

    try {
      const [result] = await Promise.all([
        saveBookingToFirestore(bookingPayloadData as any, { skipEmail: true }),
        triggerBookingEmailNotification(bookingPayloadData as any)
      ]);

      if (result.success) {
        setConfirmedBookingCode(bookingCode);
        setCurrentStep(4);
      } else {
        setErrorMessage(result.error || 'Gagal menyimpan pesanan. Silakan coba lagi.');
      }
    } catch (err: any) {
      console.error('Submit picnic booking error:', err);
      setErrorMessage(err.message || 'Terjadi kendala koneksi');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyCode = () => {
    if (confirmedBookingCode) {
      navigator.clipboard.writeText(confirmedBookingCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  const constructWhatsAppMessage = () => {
    const menuBlock = builtMenuPayload.categorizedLines.length > 0
      ? `\nPilihan Menu:\n${builtMenuPayload.categorizedLines.map((l) => `• ${l}`).join('\n')}`
      : '';
    const text = `Halo Admin WisataBromo.co, saya ingin verifikasi ganda pesanan Picnic Experience:
Kode Booking: ${confirmedBookingCode}
No. Kwitansi DP: KWT-${confirmedBookingCode}
Paket: ${packageItem.name}
Tanggal: ${tripDate}
Jam Breakfast: ${breakfastTime.replace(':', '.')} WIB
Jumlah: ${paxCount} pax
Lokasi: ${selectedLocation.name}
Warna Dekorasi: ${selectedDecorationColor}${menuBlock}
${appliedVoucher && pricing.discount > 0 ? `Voucher Diskon (${appliedVoucher.code}): -${formatRupiah(pricing.discount)}\n` : ''}Total: ${formatRupiah(pricing.grandTotal)}
DP 30%: ${formatRupiah(pricing.downPayment)}
Atas Nama: ${fullName} (${whatsappNumber})
Mohon petunjuk transfer DP dan koordinasi persiapan acara. Terima kasih!`;
    return encodeURIComponent(text);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-fadeIn">
      <div className="relative bg-white border border-[#DCEAF5] rounded-3xl w-full max-w-4xl overflow-hidden shadow-2xl my-4 sm:my-6 flex flex-col max-h-[90vh]">
        
        {/* Modal Top Bar */}
        <div className="p-4 sm:p-5 bg-[#071A2B] text-white border-b border-[#0d2a45] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            {currentStep > 1 && currentStep < 4 && (
              <button
                type="button"
                onClick={() => setCurrentStep((prev) => prev - 1)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                aria-label="Kembali ke langkah sebelumnya"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#FFF700] bg-white/10 px-2 py-0.5 rounded-md">
                  PICNIC EXPERIENCE
                </span>
                <span className="text-xs text-slate-300">
                  Langkah {Math.min(currentStep, 3)} dari 3
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">
                {packageItem.name} · {formatRupiah(packageItem.pricePerPax)} / pax
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
            aria-label="Tutup popup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-6">
          
          {/* STEP 1: PAX & MENU CONFIGURATION (WITH EXACT PORTION QUANTITIES) */}
          {currentStep === 1 && (
            <div className="space-y-5 animate-fadeIn">
              <div className="bg-[#EAF6FF]/70 p-4 rounded-2xl border border-[#DCEAF5]">
                <h4 className="text-sm font-black text-[#0B1220] mb-1">
                  1. Jumlah Peserta &amp; Pilihan Menu Hidangan
                </h4>
                <p className="text-xs text-[#526273] leading-relaxed">
                  Tentukan jumlah peserta terlebih dahulu, lalu atur porsi makanan &amp; minuman menggunakan tombol [-] [Qty] [+] hingga total porsi tiap kategori tepat sejumlah pax.
                </p>
              </div>

              {/* Pax Selector placed first so quantities always match paxCount */}
              <PaxSelector
                paxCount={paxCount}
                minPax={packageItem.minPax || 4}
                onChangePax={handlePaxChange}
              />

              {/* Fixed Included Menu Items (for BBQ, BBQ+Suki, Ngemie, Ultimate) */}
              {Array.isArray(packageItem.includedSections) && packageItem.includedSections.length > 0 && (
                <FixedPackageContents
                  includedSections={packageItem.includedSections}
                  freeItems={packageItem.freeItems}
                  packageName={packageItem.name}
                />
              )}

              {/* Quantity Menu Selectors (for ALL packages that have selectionGroups, including minuman on fixed packages!) */}
              {Array.isArray(packageItem.selectionGroups) && packageItem.selectionGroups.length > 0 && (
                <div className="space-y-4">
                  {packageItem.selectionGroups.map((group) => (
                    <QuantityMenuSelector
                      key={group.id}
                      group={group}
                      paxCount={paxCount}
                      currentQuantities={menuQuantities[group.id || ''] || {}}
                      onChangeQuantity={(itemName, newQty) =>
                        handleMenuQuantityChange(group.id || '', itemName, newQty)
                      }
                    />
                  ))}
                </div>
              )}

              {!menuValidation.isValid && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{menuValidation.errors[0]}</span>
                </div>
              )}

              {/* Complimentary Banner */}
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-900">
                <span className="font-semibold">
                  ☕ Seluruh paket sudah termasuk Gratis Teh Hangat &amp; Air Mineral untuk semua peserta.
                </span>
                <span className="font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full text-[10px]">
                  FREE
                </span>
              </div>
            </div>
          )}

          {/* STEP 2: DATE, BREAKFAST TIME, DECOR, LOCATION & ADD-ONS */}
          {currentStep === 2 && (
            <div className="space-y-6 animate-fadeIn">
              {/* Date & Jam Breakfast Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 bg-white rounded-2xl border border-[#DCEAF5] space-y-2">
                  <label className="text-sm font-black text-[#0B1220] flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-[#0996F5]" />
                    <span>Pilih Tanggal Acara Piknik</span>
                  </label>
                  <input
                    type="date"
                    value={tripDate}
                    min={defaultDateStr}
                    onChange={(e) => setTripDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:border-[#0996F5] text-xs sm:text-sm font-bold text-[#0B1220] bg-white cursor-pointer"
                    required
                  />
                </div>

                <div className="p-4 bg-white rounded-2xl border border-[#DCEAF5] space-y-2">
                  <label className="text-sm font-black text-[#0B1220] flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#0996F5]" />
                    <span>Jam Breakfast / Penyajian</span>
                  </label>
                  <select
                    value={breakfastTime}
                    onChange={(e) => setBreakfastTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:border-[#0996F5] text-xs sm:text-sm font-bold text-[#0B1220] bg-white cursor-pointer"
                  >
                    {PICNIC_BREAKFAST_TIMES.map((timeOpt) => (
                      <option key={timeOpt} value={timeOpt}>
                        Jam {timeOpt.replace(':', '.')} WIB {timeOpt === '07:00' ? '(Rekomendasi)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Pilihan Warna Dekorasi */}
              <div className="p-4 bg-white rounded-2xl border border-[#DCEAF5] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-black text-[#0B1220]">
                      Pilihan Warna Dekorasi
                    </h4>
                    <p className="text-xs text-[#526273]">
                      Pilih 1 tema warna karpet &amp; properti piknik favorit Anda.
                    </p>
                  </div>
                  <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded">
                    Termasuk
                  </span>
                </div>
                <DecorationColorSelector
                  selectedColor={selectedDecorationColor}
                  onSelectColor={setSelectedDecorationColor}
                />
              </div>

              {/* Location Selector (View Bromo, Widodaren, Savana [disabled]) */}
              <LocationSelector
                locations={PICNIC_LOCATIONS}
                selectedLocationId={selectedLocation?.id}
                onSelectLocation={setSelectedLocation}
              />

              {/* Optional Add-ons (Tent & Birthday Decor) */}
              <AddonSelector
                addons={PICNIC_ADDONS}
                selectedAddonIds={selectedAddonIds}
                birthdayDetails={birthdayDetails}
                onToggleAddon={handleToggleAddon}
                onChangeBirthdayDetails={handleUpdateBirthdayDetails}
              />

              {/* Real-time Order Summary */}
              <PicnicPricingSummary
                packageItem={packageItem}
                paxCount={paxCount}
                tripDate={tripDate}
                breakfastTime={breakfastTime}
                location={selectedLocation}
                decorationColor={selectedDecorationColor}
                selectedMenuLines={builtMenuPayload.categorizedLines}
                selectedAddons={selectedAddons}
                birthdayDetails={birthdayDetails}
                pricing={pricing}
                onAddJeepClick={onOpenJeepBooking}
              />
            </div>
          )}

          {/* STEP 3: CUSTOMER INFORMATION & CONFIRMATION */}
          {currentStep === 3 && (
            <form onSubmit={handleSubmitBooking} className="space-y-5 animate-fadeIn">
              <div className="p-4 bg-[#EAF6FF]/70 rounded-2xl border border-[#DCEAF5]">
                <h4 className="text-sm font-black text-[#0B1220] mb-1">
                  3. Informasi Tamu Pemesan &amp; Pembayaran DP
                </h4>
                <p className="text-xs text-[#526273]">
                  Invoice resmi beserta rincian lengkap pilihan makanan, minuman &amp; koordinasi piknik akan otomatis dikirimkan ke email &amp; WhatsApp Anda.
                </p>
              </div>

              {errorMessage && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#0B1220] mb-1">
                    Nama Lengkap Pemesan *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Sarah Wijaya"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-[#0996F5] bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B1220] mb-1">
                    Nomor WhatsApp Aktif *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="Contoh: 081222290318"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-[#0996F5] bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B1220] mb-1">
                    Alamat Email (Untuk E-Invoice) *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="Contoh: sarah@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-[#0996F5] bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B1220] mb-1">
                    Metode Pembayaran DP *
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-[#0996F5] bg-white cursor-pointer font-bold"
                  >
                    <option value="bca">Transfer Bank BCA (PT Global Travel Healing)</option>
                    <option value="mandiri">Transfer Bank Mandiri</option>
                    <option value="dana">E-Wallet DANA</option>
                    <option value="ovo">E-Wallet OVO</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#0B1220] mb-1">
                    Catatan Khusus / Permintaan Khusus (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Contoh: Alergi makanan laut, request sambal dipisah..."
                    value={specialNotes}
                    onChange={(e) => setSpecialNotes(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-[#0996F5] bg-white resize-none"
                  ></textarea>
                </div>
              </div>

              <VoucherInputSection
                appliedVoucher={appliedVoucher}
                effectiveDiscount={pricing.discount}
                onApplyVoucher={setAppliedVoucher}
                onRemoveVoucher={() => setAppliedVoucher(null)}
              />

              {/* Order Recap */}
              <PicnicPricingSummary
                packageItem={packageItem}
                paxCount={paxCount}
                tripDate={tripDate}
                breakfastTime={breakfastTime}
                location={selectedLocation}
                decorationColor={selectedDecorationColor}
                selectedMenuLines={builtMenuPayload.categorizedLines}
                selectedAddons={selectedAddons}
                birthdayDetails={birthdayDetails}
                pricing={pricing}
                voucherCode={appliedVoucher?.code}
                voucherDiscount={pricing.discount}
                onAddJeepClick={onOpenJeepBooking}
              />
            </form>
          )}

          {/* STEP 4: SUCCESS CONFIRMATION SCREEN */}
          {currentStep === 4 && (
            <div className="py-6 sm:py-8 text-center space-y-5 animate-fadeIn max-w-xl mx-auto">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-md">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  RESERVASI BERHASIL DISIMPAN
                </span>
                <h3 className="text-xl sm:text-2xl font-black text-[#0B1220] mt-2">
                  Terima Kasih, {fullName}!
                </h3>
                <p className="text-xs text-[#526273] mt-1 leading-relaxed">
                  Pemesanan <strong>Picnic Experience ({packageItem.name})</strong> Anda telah berhasil terdaftar di database resmi WisataBromo.co dan notifikasi telah dikirimkan ke email <strong>{email}</strong>.
                </p>
              </div>

              {/* Booking Code Card */}
              <div className="p-4 bg-[#F4FAFF] rounded-2xl border border-[#DCEAF5] text-left space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div>
                    <span className="text-[11px] text-[#526273] block">No. Kwitansi DP / Kode Booking:</span>
                    <span className="font-mono font-black text-sm text-[#0996F5]">
                      KWT-{confirmedBookingCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="p-1.5 hover:bg-white rounded text-slate-500 hover:text-[#0996F5] transition-colors cursor-pointer"
                    title="Salin kode booking"
                  >
                    {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500">Tanggal Trip:</span>
                    <div className="font-bold text-[#0B1220]">{tripDate} ({breakfastTime.replace(':', '.')} WIB)</div>
                  </div>
                  <div>
                    <span className="text-slate-500">Jumlah Peserta:</span>
                    <div className="font-bold text-[#0B1220]">{paxCount} pax</div>
                  </div>
                  <div>
                    <span className="text-slate-500">Lokasi Piknik:</span>
                    <div className="font-bold text-[#0B1220]">{selectedLocation.name}</div>
                  </div>
                  <div>
                    <span className="text-slate-500">Warna Dekorasi:</span>
                    <div className="font-bold text-[#0996F5]">{selectedDecorationColor}</div>
                  </div>
                  {builtMenuPayload.categorizedLines.length > 0 && (
                    <div className="col-span-2 pt-1 border-t border-slate-200">
                      <span className="text-slate-500">Pilihan Menu:</span>
                      <div className="mt-0.5 space-y-0.5 text-[11px] font-semibold text-[#0B1220]">
                        {builtMenuPayload.categorizedLines.map((line, i) => (
                          <div key={i}>• {line}</div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="col-span-2 pt-1 border-t border-slate-200">
                    <span className="text-slate-500">Nominal DP (30%):</span>
                    <div className="font-bold text-[#0996F5] font-mono">{formatRupiah(pricing.downPayment)}</div>
                  </div>
                </div>
              </div>

              {!waVerifiedClicked && (
                <div
                  className={`p-3 rounded-xl border text-left text-xs ${
                    showWaWarning
                      ? 'bg-red-50 border-red-300 text-red-900'
                      : 'bg-amber-50 border-amber-300 text-amber-900'
                  }`}
                >
                  <strong>{showWaWarning ? 'Wajib kirim ke WA dulu!' : 'Verifikasi Ganda Wajib:'}</strong>{' '}
                  Selain email, klik tombol WA di bawah agar pesanan &amp; kwitansi{' '}
                  <span className="font-mono font-bold">KWT-{confirmedBookingCode}</span> dikonfirmasi admin WisataBromo.co.
                </div>
              )}

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-2">
                <a
                  href={`https://wa.me/6281222290318?text=${constructWhatsAppMessage()}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    setWaVerifiedClicked(true);
                    setShowWaWarning(false);
                  }}
                  className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
                >
                  <MessageCircle className="w-4 h-4 fill-white" />
                  <span>
                    {waVerifiedClicked
                      ? 'Kirim Ulang ke WA WisataBromo.co'
                      : 'Kirim Kwitansi ke WA WisataBromo.co (Wajib)'}
                  </span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    if (!waVerifiedClicked) {
                      setShowWaWarning(true);
                      return;
                    }
                    onClose();
                  }}
                  className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    waVerifiedClicked
                      ? 'bg-slate-100 hover:bg-slate-200 text-[#0B1220]'
                      : 'bg-slate-50 text-slate-400 border border-slate-200'
                  }`}
                >
                  {waVerifiedClicked
                    ? 'Tutup & Kembali ke Halaman Utama'
                    : 'Selesai (Kirim WA Dulu)'}
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Modal Bottom Action Controls (for Steps 1 to 3) */}
        {currentStep < 4 && (
          <div className="p-4 sm:p-5 bg-[#F4FAFF] border-t border-[#DCEAF5] flex items-center justify-between gap-3 shrink-0">
            <div>
              <div className="text-[10px] text-[#526273] uppercase font-bold">
                Estimasi Total
              </div>
              <div className="text-lg font-black text-[#0996F5] font-mono tabular-nums leading-none">
                {formatRupiah(pricing.grandTotal)}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {currentStep === 1 && (
                <button
                  type="button"
                  disabled={!menuValidation.isValid}
                  onClick={() => setCurrentStep(2)}
                  className="py-2.5 px-5 text-xs font-black text-white bg-[#0996F5] hover:bg-[#071A2B] disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-all shadow-md shadow-[#0996F5]/20 flex items-center gap-2 cursor-pointer min-h-[42px]"
                >
                  <span>Lanjutkan ke Tanggal &amp; Lokasi</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {currentStep === 2 && (
                <button
                  type="button"
                  onClick={() => setCurrentStep(3)}
                  className="py-2.5 px-5 text-xs font-black text-white bg-[#0996F5] hover:bg-[#071A2B] rounded-xl transition-all shadow-md shadow-[#0996F5]/20 flex items-center gap-2 cursor-pointer min-h-[42px]"
                >
                  <span>Lanjut ke Data Diri Pemesan</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {currentStep === 3 && (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleSubmitBooking}
                  className="py-3 px-6 text-xs sm:text-sm font-black text-white bg-[#0996F5] hover:bg-[#071A2B] disabled:opacity-75 rounded-xl transition-all shadow-lg shadow-[#0996F5]/25 flex items-center gap-2 cursor-pointer active:scale-95 min-h-[44px]"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Menyimpan Reservasi...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-[#FFF700]" />
                      <span>Konfirmasi &amp; Booking Sekarang</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
