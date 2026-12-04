/**
 * Kalender Resmi Pemetaan Periode High Season & Peak Season Wisata Bromo TNBTS
 * Meliputi: Idul Fitri, Nataru, Idul Adha, Libur Sekolah Pertengahan Tahun, & Libur Nasional
 */

export interface HighSeasonPeriod {
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  description: string;
}

export const HIGH_SEASON_PERIODS: HighSeasonPeriod[] = [
  {
    name: 'Libur Natal & Tahun Baru 2026/2027',
    startDate: '2026-12-18',
    endDate: '2027-01-05',
    description: '18 Desember 2026 sampai 5 Januari 2027 — Puncak musim liburan Natal & Tahun Baru (Nataru)',
  },
  {
    name: 'Libur Hari Raya Idul Fitri 2027',
    startDate: '2027-03-06',
    endDate: '2027-03-15',
    description: '6 – 15 Maret 2027 — Periode mudik dan liburan lebaran Idul Fitri 2027',
  },
  {
    name: 'Libur Hari Raya Idul Adha 2027',
    startDate: '2027-05-15',
    endDate: '2027-05-23',
    description: '15 – 23 Mei 2027 — Periode libur Idul Adha & long weekend Mei 2027',
  },
  {
    name: 'Libur Kemerdekaan RI 2027',
    startDate: '2027-08-14',
    endDate: '2027-08-17',
    description: '14 – 17 Agustus 2027 — Long weekend peringatan Hari Kemerdekaan RI',
  },
];

export const HIGH_SEASON_SCHOOL_HOLIDAY_NOTE = {
  id: 'Untuk peak/high season bulan Juni & Juli tergantung jadwal hari libur panjang sekolah.',
  en: 'Peak/high season dates in June & July depend on the official long school holiday schedule.',
  zh: '6月及7月的旺季日期视学校长假安排而定。',
};

/**
 * Cek apakah sebuah tanggal (YYYY-MM-DD) masuk dalam kalender High Season Bromo
 */
export function checkIsHighSeason(dateString: string): {
  isHighSeason: boolean;
  seasonName?: string;
  seasonDescription?: string;
} {
  if (!dateString) {
    return { isHighSeason: false };
  }

  const match = HIGH_SEASON_PERIODS.find(
    (period) => dateString >= period.startDate && dateString <= period.endDate
  );

  if (match) {
    return {
      isHighSeason: true,
      seasonName: match.name,
      seasonDescription: match.description,
    };
  }

  return { isHighSeason: false };
}

import {
  calculateBromoSchedule,
  type BromoScheduleOptions,
  type BromoScheduleResult,
  type BromoPickupPattern,
} from './scheduleHelper';

export {
  calculateBromoSchedule,
  type BromoScheduleOptions,
  type BromoScheduleResult,
  type BromoPickupPattern,
};

/**
 * Logika Penjadwalan Keberangkatan / Pickup & Sunrise Bromo Terpusat.
 * Mendukung opsi paket dan titik start (Malang, Batu, Surabaya, Sukapura, Tosari, Gubugklakah).
 */
export function calculateBromoTripSchedule(
  dateString: string,
  optionsOrCity?: string | BromoScheduleOptions,
  lang: 'id' | 'en' | 'zh' = 'id'
): BromoScheduleResult {
  return calculateBromoSchedule(dateString, optionsOrCity, lang);
}

export interface OpenTripSurabayaSchedule {
  route: 'tosari' | 'malang';
  isSaturday: boolean;
  dayName: string;
  minPax: number;
  departureTime: string;
  pricePerPax: number;
  highSeasonPricePerPax: number;
  titleBadge: string;
  explanation: string;
}

/**
 * Logika Khusus Open Trip Start Surabaya:
 * - Hari Sabtu: via Tosari pukul 22.00 WIB (sunrise Minggu pagi), Rp 400.000 / High season Rp 450.000 (1 orang bisa gabung)
 * - Hari Minggu s/d Jumat: via Malang pukul 23.00 WIB, Rp 750.000 / High season Rp 800.000 (minimal 2 orang)
 */
export function getOpenTripSurabayaSchedule(dateString: string, isHighSeason = false): OpenTripSurabayaSchedule {
  if (!dateString) {
    return {
      route: 'tosari',
      isSaturday: true,
      dayName: 'Sabtu',
      minPax: 1,
      departureTime: '22.00 WIB (Sabtu Malam)',
      pricePerPax: isHighSeason ? 450000 : 400000,
      highSeasonPricePerPax: 450000,
      titleBadge: 'Via Tosari (Khusus Sabtu 22.00 WIB)',
      explanation: 'Keberangkatan khusus hari Sabtu pukul 22.00 WIB via Tosari (Sunrise Minggu pagi). 1 orang tetap bisa gabung!',
    };
  }

  const parts = dateString.split('-');
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  const day = d.getDay();
  const isSaturday = day === 6;

  const daysIndo = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const dayName = daysIndo[day];

  if (isSaturday) {
    return {
      route: 'tosari',
      isSaturday: true,
      dayName,
      minPax: 1,
      departureTime: '22.00 WIB (Sabtu Malam)',
      pricePerPax: isHighSeason ? 450000 : 400000,
      highSeasonPricePerPax: 450000,
      titleBadge: 'Via Tosari (Khusus Sabtu)',
      explanation: 'Khusus keberangkatan hari Sabtu pukul 22.00 WIB via Tosari (Sunrise Minggu pagi). 1 orang tetap bisa gabung!',
    };
  } else {
    return {
      route: 'malang',
      isSaturday: false,
      dayName,
      minPax: 2,
      departureTime: '23.00 WIB (Malam)',
      pricePerPax: isHighSeason ? 800000 : 750000,
      highSeasonPricePerPax: 800000,
      titleBadge: `Via Malang (Jadwal ${dayName})`,
      explanation: `Keberangkatan hari ${dayName} via Malang (Jadwal Minggu s/d Jumat). Minimal pemesanan 2 orang.`,
    };
  }
}
