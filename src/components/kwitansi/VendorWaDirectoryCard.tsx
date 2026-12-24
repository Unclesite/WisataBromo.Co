import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, MessageCircle, Phone, Search, ShieldCheck } from 'lucide-react';
import { OFFICIAL_VENDORS, buildVendorQuickChatWaUrl } from '../../data/vendorDirectory';

interface VendorWaDirectoryCardProps {
  defaultOpen?: boolean;
  subtitle?: string;
}

export const VendorWaDirectoryCard: React.FC<VendorWaDirectoryCardProps> = ({
  defaultOpen = true,
  subtitle = 'Kontak WhatsApp resmi 11 mitra vendor Bromo (khusus Mode Owner — tersembunyi dari admin staf).',
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [query, setQuery] = useState('');

  const filteredVendors = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return OFFICIAL_VENDORS;
    return OFFICIAL_VENDORS.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.area.toLowerCase().includes(q) ||
        v.phoneDisplay.toLowerCase().includes(q) ||
        v.waDigits.includes(q)
    );
  }, [query]);

  return (
    <section className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full px-4 sm:px-5 py-3.5 bg-slate-50/90 hover:bg-slate-100/70 transition-colors flex items-center justify-between gap-3 text-left cursor-pointer"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#071A2B] text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
            <Phone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-slate-900">
                Direktori WA Mitra Vendor ({OFFICIAL_VENDORS.length})
              </h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                <ShieldCheck className="w-3 h-3" />
                Khusus Owner
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
          </div>
        </div>
        <span className="p-1 rounded-lg text-slate-500 shrink-0">
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {isOpen && (
        <div className="p-4 sm:p-5 border-t border-neutral-200 space-y-3.5">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari vendor, area (Malang/Tosari/Surabaya), nomor..."
              className="w-full rounded-xl border border-neutral-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0996F5] focus:outline-none"
            />
          </div>

          {filteredVendors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 py-5 text-center text-xs text-slate-500">
              Vendor tidak ditemukan.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredVendors.map((vendor) => (
                <div
                  key={vendor.id}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-neutral-200 bg-slate-50/60 hover:bg-white hover:border-sky-300 px-3 py-2.5 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {vendor.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[9.5px] font-bold shrink-0">
                        {vendor.area}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                      {vendor.phoneDisplay}
                    </div>
                  </div>
                  <a
                    href={buildVendorQuickChatWaUrl(vendor)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-bold text-white shrink-0 transition-colors"
                    title={`Chat WhatsApp ${vendor.name} (${vendor.phoneDisplay})`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WA</span>
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
