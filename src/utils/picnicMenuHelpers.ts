import {
  PicnicPackage,
  SelectedMenuItemQuantity,
  SelectedMenuQuantities,
} from '../types/picnic';
import { PICNIC_PACKAGES } from '../data/picnicData';

export const PICNIC_BREAKFAST_TIMES = [
  '06:30',
  '07:00',
  '07:30',
  '08:00',
  '08:30',
  '09:00',
  '09:30',
  '10:00',
];

export type PicnicMenuCategoryKey = 'makanan' | 'snack' | 'dessert' | 'minuman';

export interface StructuredPicnicMenus {
  makanan?: SelectedMenuItemQuantity[];
  snack?: SelectedMenuItemQuantity[];
  dessert?: SelectedMenuItemQuantity[];
  minuman?: SelectedMenuItemQuantity[];
  [key: string]: SelectedMenuItemQuantity[] | undefined;
}

export interface BuiltPicnicMenuPayload {
  structuredSelectedMenus: StructuredPicnicMenus;
  flatSelectedMenuItems: string[];
  categorizedLines: string[];
  includedMenus: Array<{ sectionTitle: string; items: string[] }>;
  categoryTextMap: {
    makanan: string;
    snack: string;
    dessert: string;
    minuman: string;
  };
}

export function normalizePicnicCategory(rawKey: string): PicnicMenuCategoryKey | string {
  const lower = String(rawKey || '').toLowerCase().trim();
  if (lower.startsWith('snack')) return 'snack';
  if (lower.startsWith('makanan') || lower.includes('main')) return 'makanan';
  if (lower.startsWith('dessert')) return 'dessert';
  if (lower.startsWith('minuman') || lower.includes('drink')) return 'minuman';
  return lower || 'lainnya';
}

export function getPicnicCategoryLabel(catKey: string): string {
  const norm = normalizePicnicCategory(catKey);
  if (norm === 'makanan') return 'Makanan';
  if (norm === 'snack') return 'Snack';
  if (norm === 'dessert') return 'Dessert';
  if (norm === 'minuman') return 'Minuman';
  return catKey.charAt(0).toUpperCase() + catKey.slice(1);
}

/**
 * Safely merges all selectionGroups (including Paket 1's snack-1 + snack-2)
 * without ever overwriting a shared category key, and builds both structured
 * and human-readable menu payloads for Firestore, Email, PDF, and Vendor WA.
 */
export function buildPicnicMenuPayload(
  pkg: PicnicPackage,
  menuQuantities: SelectedMenuQuantities
): BuiltPicnicMenuPayload {
  const structuredSelectedMenus: StructuredPicnicMenus = {};
  const flatSelectedMenuItems: string[] = [];

  (pkg.selectionGroups || []).forEach((g) => {
    const groupId = g.id || g.category || '';
    const gQuantities = menuQuantities[groupId] || {};
    const catKey = normalizePicnicCategory(g.category || groupId);

    Object.entries(gQuantities).forEach(([rawName, rawQty]) => {
      const qtyNum = Math.round(Number(rawQty) || 0);
      const itemName = String(rawName || '').trim();
      if (qtyNum > 0 && itemName) {
        if (!structuredSelectedMenus[catKey]) {
          structuredSelectedMenus[catKey] = [];
        }
        const existing = structuredSelectedMenus[catKey]!.find(
          (it) => (it.itemName || it.name) === itemName
        );
        if (existing) {
          existing.quantity += qtyNum;
        } else {
          structuredSelectedMenus[catKey]!.push({
            itemName,
            name: itemName,
            quantity: qtyNum,
          });
        }
      }
    });
  });

  // Extract fixed included sections (BBQ, BBQ+Suki, Ngemie, Ultimate)
  const includedMenus = (pkg.includedSections || []).map((sec) => ({
    sectionTitle: sec.sectionTitle || sec.title || '',
    items: Array.isArray(sec.items) ? sec.items.filter(Boolean) : [],
  }));

  const formatList = (list?: SelectedMenuItemQuantity[]): string => {
    if (!Array.isArray(list) || list.length === 0) return '';
    return list
      .filter((it) => (Number(it.quantity) || 0) > 0)
      .map((it) => `${it.quantity}x ${it.itemName || it.name || ''}`.trim())
      .join(', ');
  };

  let makananText = formatList(structuredSelectedMenus.makanan);
  let snackText = formatList(structuredSelectedMenus.snack);
  let dessertText = formatList(structuredSelectedMenus.dessert);
  const minumanText = formatList(structuredSelectedMenus.minuman);

  // Fill fixed included sections into category texts when not selectable
  if (includedMenus.length > 0) {
    const fixedMakananParts: string[] = [];
    const fixedSnackParts: string[] = [];
    const fixedDessertParts: string[] = [];

    includedMenus.forEach((sec) => {
      const titleLower = sec.sectionTitle.toLowerCase();
      const joined = sec.items.join(', ');
      if (!joined) return;
      if (titleLower.includes('snack')) {
        fixedSnackParts.push(joined);
      } else if (titleLower.includes('dessert')) {
        fixedDessertParts.push(joined);
      } else {
        fixedMakananParts.push(joined);
      }
    });

    if (!makananText && fixedMakananParts.length > 0) {
      makananText = fixedMakananParts.join(' + ');
    }
    if (!snackText && fixedSnackParts.length > 0) {
      snackText = fixedSnackParts.join(', ');
    }
    if (!dessertText && fixedDessertParts.length > 0) {
      dessertText = fixedDessertParts.join(', ');
    }
  }

  const categorizedLines: string[] = [];
  const order: Array<{ key: PicnicMenuCategoryKey; label: string; text: string }> = [
    { key: 'makanan', label: 'Makanan', text: makananText },
    { key: 'snack', label: 'Snack', text: snackText },
    { key: 'dessert', label: 'Dessert', text: dessertText },
    { key: 'minuman', label: 'Minuman', text: minumanText },
  ];

  order.forEach(({ label, text }) => {
    if (text) {
      categorizedLines.push(`${label}: ${text}`);
      flatSelectedMenuItems.push(`${label}: ${text}`);
    }
  });

  return {
    structuredSelectedMenus,
    flatSelectedMenuItems,
    categorizedLines,
    includedMenus,
    categoryTextMap: {
      makanan: makananText,
      snack: snackText,
      dessert: dessertText,
      minuman: minumanText,
    },
  };
}

/**
 * Extracts categorized menu text from any stored booking record (handles
 * new structured `selectedMenus`, legacy `selectedMenuGroups`, `selectedMenuItems`,
 * and fixed package `includedMenus` / packageId lookup).
 */
export function extractPicnicCategoriesFromBooking(booking: {
  packageId?: string;
  packageName?: string;
  packageTitle?: string;
  paxCount?: number;
  selectedMenus?: Record<string, any>;
  selectedMenuGroups?: Record<string, string>;
  selectedMenuItems?: string[];
  includedMenus?: Array<{ sectionTitle: string; items: string[] }>;
}): {
  packageName: string;
  hasSnackInPackage: boolean;
  hasDessertInPackage: boolean;
  makanan: string;
  snack: string;
  dessert: string;
  minuman: string;
} {
  const pax = Math.max(1, Number(booking.paxCount) || 1);
  const matchedPkg = findPicnicPackageByBooking(booking);
  const packageName =
    (booking.packageName || '').trim() ||
    matchedPkg?.name ||
    (booking.packageTitle || '')
      .replace(/^bromo\s+picnic\s+experience\s*[—:-]?\s*/i, '')
      .replace(/^picnic\s+experience\s*[—:-]?\s*/i, '')
      .replace(/\s*-\s*[^-]+$/, '')
      .trim() ||
    'Paket Piknik';

  const bucket: Record<'makanan' | 'snack' | 'dessert' | 'minuman', string[]> = {
    makanan: [],
    snack: [],
    dessert: [],
    minuman: [],
  };

  // 1) Structured selectedMenus
  if (booking.selectedMenus && typeof booking.selectedMenus === 'object') {
    Object.entries(booking.selectedMenus).forEach(([rawCat, items]) => {
      const cat = normalizePicnicCategory(rawCat);
      if (cat !== 'makanan' && cat !== 'snack' && cat !== 'dessert' && cat !== 'minuman') return;
      if (Array.isArray(items)) {
        items.forEach((it: any) => {
          if (typeof it === 'string' && it.trim()) {
            bucket[cat].push(it.trim());
          } else if (it && typeof it === 'object') {
            const label = String(it.itemName || it.name || '').trim();
            const qty = Math.round(Number(it.quantity) || 0);
            if (label && qty > 0) {
              bucket[cat].push(`${qty}x ${label}`);
            } else if (label) {
              bucket[cat].push(label);
            }
          }
        });
      }
    });
  }

  // 2) Legacy selectedMenuGroups (single select per groupId)
  if (booking.selectedMenuGroups && typeof booking.selectedMenuGroups === 'object') {
    Object.entries(booking.selectedMenuGroups).forEach(([groupId, itemName]) => {
      const cleanItem = String(itemName || '').trim();
      if (!cleanItem) return;
      const cat = normalizePicnicCategory(groupId);
      if (cat === 'makanan' || cat === 'snack' || cat === 'dessert' || cat === 'minuman') {
        if (bucket[cat].length === 0) {
          bucket[cat].push(`${pax}x ${cleanItem}`);
        }
      }
    });
  }

  // 3) Fallback parse from selectedMenuItems if categories still empty
  if (
    Array.isArray(booking.selectedMenuItems) &&
    booking.selectedMenuItems.length > 0 &&
    bucket.makanan.length === 0 &&
    bucket.snack.length === 0 &&
    bucket.minuman.length === 0
  ) {
    booking.selectedMenuItems.forEach((raw) => {
      const line = String(raw || '').trim();
      if (!line) return;
      const prefixed = line.match(/^(makanan|snack|dessert|minuman)\s*:\s*(.+)$/i);
      if (prefixed) {
        const c = normalizePicnicCategory(prefixed[1]) as 'makanan' | 'snack' | 'dessert' | 'minuman';
        bucket[c].push(prefixed[2].trim());
      } else {
        bucket.makanan.push(line);
      }
    });
  }

  // 4) Fixed included sections (from booking.includedMenus or matchedPkg.includedSections)
  const fixedSections =
    Array.isArray(booking.includedMenus) && booking.includedMenus.length > 0
      ? booking.includedMenus
      : matchedPkg?.includedSections || [];

  if (fixedSections.length > 0) {
    fixedSections.forEach((sec) => {
      const titleLower = String(sec.sectionTitle || '').toLowerCase();
      const items = Array.isArray(sec.items) ? sec.items.filter(Boolean) : [];
      if (items.length === 0) return;
      const joined = items.join(', ');
      if (titleLower.includes('snack')) {
        if (bucket.snack.length === 0) bucket.snack.push(joined);
      } else if (titleLower.includes('dessert')) {
        if (bucket.dessert.length === 0) bucket.dessert.push(joined);
      } else {
        if (bucket.makanan.length === 0) bucket.makanan.push(joined);
      }
    });
  }

  const hasSnackInPackage =
    bucket.snack.length > 0 ||
    Boolean(
      matchedPkg?.selectionGroups?.some((g) => g.category === 'snack') ||
        matchedPkg?.includedSections?.some((s) => (s.sectionTitle || s.title || '').toLowerCase().includes('snack'))
    );

  const hasDessertInPackage =
    bucket.dessert.length > 0 ||
    Boolean(
      matchedPkg?.selectionGroups?.some((g) => g.category === 'dessert') ||
        matchedPkg?.includedSections?.some((s) => (s.sectionTitle || s.title || '').toLowerCase().includes('dessert'))
    );

  return {
    packageName,
    hasSnackInPackage,
    hasDessertInPackage,
    makanan: bucket.makanan.join(', '),
    snack: bucket.snack.join(', '),
    dessert: bucket.dessert.join(', '),
    minuman: bucket.minuman.join(', '),
  };
}

export function findPicnicPackageByBooking(input: {
  packageId?: string;
  packageName?: string;
  packageTitle?: string;
}): PicnicPackage | undefined {
  const pid = String(input.packageId || '').replace(/^picnic:/i, '').trim().toLowerCase();
  if (pid) {
    const exact = PICNIC_PACKAGES.find((p) => p.id.toLowerCase() === pid);
    if (exact) return exact;
  }
  const combined = `${input.packageName || ''} ${input.packageTitle || ''}`.toLowerCase();
  // Match longer/more specific names first (e.g. 'bbq + suki' before 'bbq')
  const sorted = [...PICNIC_PACKAGES].sort((a, b) => b.name.length - a.name.length);
  return sorted.find((p) => combined.includes(p.name.toLowerCase()));
}

export function normalizePicnicLocationLabel(raw?: string | null): string {
  const s = String(raw || '').trim();
  const lower = s.toLowerCase();
  if (lower.includes('widodaren')) return 'Widodaren';
  if (lower.includes('view bromo') || lower.includes('bromo')) return 'View Bromo';
  if (lower.includes('savana')) return 'Savana';
  return s || 'View Bromo';
}

export function formatPicnicBreakfastTime(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '07.00';
  const match = s.match(/(\d{1,2})[:.](\d{2})/);
  if (match) {
    const hh = match[1].padStart(2, '0');
    const mm = match[2];
    return `${hh}.${mm}`;
  }
  const hourOnly = s.match(/^(\d{1,2})$/);
  if (hourOnly) {
    return `${hourOnly[1].padStart(2, '0')}.00`;
  }
  return s;
}

export interface EncodedPicnicMetadata {
  paket?: string;
  makanan?: string;
  snack?: string;
  dessert?: string;
  minuman?: string;
  decor?: string;
  lokasi?: string;
  jam?: string;
}

/**
 * Encodes structured picnic metadata into a compact, readable string that fits safely
 * inside Firestore's 500-char `reconciliations.notes` field without violating schema rules.
 */
export function encodePicnicNotesTag(
  meta: EncodedPicnicMetadata,
  extraNote?: string
): string {
  const parts: string[] = [];
  if (meta.paket?.trim()) parts.push(`Paket: ${meta.paket.trim()}`);
  if (meta.makanan?.trim()) parts.push(`Makanan: ${meta.makanan.trim()}`);
  if (meta.snack?.trim()) parts.push(`Snack: ${meta.snack.trim()}`);
  if (meta.dessert?.trim()) parts.push(`Dessert: ${meta.dessert.trim()}`);
  if (meta.minuman?.trim()) parts.push(`Minuman: ${meta.minuman.trim()}`);
  if (meta.decor?.trim()) parts.push(`Tema Decor: ${meta.decor.trim()}`);
  if (meta.lokasi?.trim()) parts.push(`Lokasi: ${normalizePicnicLocationLabel(meta.lokasi)}`);
  if (meta.jam?.trim()) parts.push(`Jam Breakfast: ${formatPicnicBreakfastTime(meta.jam)}`);

  const tag = parts.length > 0 ? `[PIKNIK] ${parts.join(' | ')}` : '';
  const cleanExtra = (extraNote || '').replace(/\[PIKNIK\][^\n]*/g, '').trim();
  const combined = [tag, cleanExtra].filter(Boolean).join('\n');
  return combined.slice(0, 500);
}

/**
 * Parses `[PIKNIK] ...` structured metadata back out of `reconciliations.notes`.
 */
export function parsePicnicNotesTag(notes?: string | null): EncodedPicnicMetadata {
  const text = String(notes || '');
  const idx = text.indexOf('[PIKNIK]');
  if (idx < 0) return {};
  const line = text.slice(idx + '[PIKNIK]'.length).split('\n')[0] || '';
  const result: EncodedPicnicMetadata = {};
  line.split('|').forEach((segment) => {
    const colonIdx = segment.indexOf(':');
    if (colonIdx < 0) return;
    const key = segment.slice(0, colonIdx).trim().toLowerCase();
    const val = segment.slice(colonIdx + 1).trim();
    if (!val) return;
    if (key === 'paket') result.paket = val;
    else if (key === 'makanan') result.makanan = val;
    else if (key === 'snack') result.snack = val;
    else if (key === 'dessert') result.dessert = val;
    else if (key === 'minuman') result.minuman = val;
    else if (key === 'tema decor' || key === 'decor' || key === 'warna dekorasi') result.decor = val;
    else if (key === 'lokasi') result.lokasi = val;
    else if (key === 'jam breakfast' || key === 'jam') result.jam = val;
  });
  return result;
}
