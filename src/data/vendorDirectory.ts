export interface OfficialVendorContact {
  id: string;
  name: string;
  area: 'Malang' | 'Tosari' | 'Sukapura' | 'Surabaya' | 'Piknik';
  phoneDisplay: string;
  waDigits: string;
  aliases?: string[];
}

export const OFFICIAL_VENDORS: OfficialVendorContact[] = [
  {
    id: 'bagus-malang',
    name: 'Bagus Malang',
    area: 'Malang',
    phoneDisplay: '0812-3030-9032',
    waDigits: '6281230309032',
    aliases: ['bagus'],
  },
  {
    id: 'eka-tosari',
    name: 'Eka Tosari',
    area: 'Tosari',
    phoneDisplay: '0813-8176-4900',
    waDigits: '6281381764900',
    aliases: ['eka'],
  },
  {
    id: 'mentari-piknik',
    name: 'Mentari Piknik',
    area: 'Piknik',
    phoneDisplay: '0822-2972-3037',
    waDigits: '6282229723037',
    aliases: ['mentari'],
  },
  {
    id: 'agung-sukapura',
    name: 'Agung Sukapura',
    area: 'Sukapura',
    phoneDisplay: '0823-3898-0496',
    waDigits: '6282338980496',
    aliases: ['agung'],
  },
  {
    id: 'hore-sukapura',
    name: 'Hore Sukapura',
    area: 'Sukapura',
    phoneDisplay: '0888-8527-757',
    waDigits: '628888527757',
    aliases: ['hore'],
  },
  {
    id: 'digi-malang',
    name: 'Digi Malang',
    area: 'Malang',
    phoneDisplay: '0823-0133-0613',
    waDigits: '6282301330613',
    aliases: ['digi'],
  },
  {
    id: 'cipeng-tosari',
    name: 'Cipeng Tosari',
    area: 'Tosari',
    phoneDisplay: '0812-3487-0587',
    waDigits: '6281234870587',
    aliases: ['cipeng'],
  },
  {
    id: 'bromo-track-tosari',
    name: 'Bromo track Tosari',
    area: 'Tosari',
    phoneDisplay: '0823-3070-1741',
    waDigits: '6282330701741',
    aliases: ['bromo track', 'bromotrack'],
  },
  {
    id: 'ardjo-surabaya',
    name: 'Ardjo Surabaya',
    area: 'Surabaya',
    phoneDisplay: '0878-5143-7595',
    waDigits: '6287851437595',
    aliases: ['ardjo'],
  },
  {
    id: 'sumo-willy-surabaya',
    name: 'Sumo Willy Surabaya',
    area: 'Surabaya',
    phoneDisplay: '0851-5690-2913',
    waDigits: '6285156902913',
    aliases: ['sumo willy', 'sumo', 'willy'],
  },
  {
    id: 'setyo-wahyu-surabaya',
    name: 'Setyo Wahyu Surabaya',
    area: 'Surabaya',
    phoneDisplay: '0821-3570-5550',
    waDigits: '6282135705550',
    aliases: ['setyo wahyu', 'setyo', 'wahyu'],
  },
];

function normalizeVendorKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function findVendorContact(vendorName?: string | null): OfficialVendorContact | null {
  const clean = normalizeVendorKey(vendorName || '');
  if (!clean) return null;

  // 1. Exact full-name match
  for (const v of OFFICIAL_VENDORS) {
    if (normalizeVendorKey(v.name) === clean) return v;
  }

  // 2. Partial match where full vendor name is contained in input or vice-versa
  for (const v of OFFICIAL_VENDORS) {
    const vNorm = normalizeVendorKey(v.name);
    if (clean.includes(vNorm) || vNorm.includes(clean)) return v;
  }

  // 3. Alias match
  for (const v of OFFICIAL_VENDORS) {
    if (!v.aliases) continue;
    for (const alias of v.aliases) {
      const aNorm = normalizeVendorKey(alias);
      if (clean === aNorm || clean.includes(aNorm)) return v;
    }
  }

  return null;
}

export function buildVendorDirectWaUrl(vendorName: string | undefined | null, message: string): string {
  const contact = findVendorContact(vendorName);
  const encodedText = encodeURIComponent(message);
  if (contact?.waDigits) {
    return `https://wa.me/${contact.waDigits}?text=${encodedText}`;
  }
  return `https://wa.me/?text=${encodedText}`;
}

export function buildVendorQuickChatWaUrl(vendor: OfficialVendorContact): string {
  const lines = [
    `Halo Kak *${vendor.name}* 👋`,
    '',
    `Koordinasi operasional trip *WisataBromo.co*. Mohon info kesiapan armada & jadwal terbaru. Terima kasih! 🙏`,
  ];
  return `https://wa.me/${vendor.waDigits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildVendorSettlementWaUrl(params: {
  vendorLabel: string;
  tripCount: number;
  unsettledCount: number;
  unsettledSisaBayarLabel: string;
  isNegativeCommission: boolean;
  tripLines: string[];
}): string {
  const lines: string[] = [
    `Halo Kak *${params.vendorLabel}* 👋`,
    '',
    `Berikut rekap setoran trip *WisataBromo.co*:`,
    `• Total Trip: ${params.tripCount} trip (${params.unsettledCount} belum diselesaikan)`,
    `• ${
      params.isNegativeCommission
        ? `Total Komisi Kembali ke WisataBromo.co: *${params.unsettledSisaBayarLabel}*`
        : `Total Sisa Transfer ke Vendor: *${params.unsettledSisaBayarLabel}*`
    }`,
  ];

  if (params.tripLines.length > 0) {
    lines.push('');
    lines.push('*Rincian Trip Belum Selesai:*');
    for (const row of params.tripLines.slice(0, 12)) {
      lines.push(row);
    }
  }

  lines.push('');
  lines.push(`Mohon dicek kesesuaian datanya ya Kak. Terima kasih! 🙏`);
  lines.push(`*WisataBromo.co*`);

  return buildVendorDirectWaUrl(params.vendorLabel, lines.join('\n'));
}
