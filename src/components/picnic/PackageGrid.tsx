import React, { useState } from 'react';
import { PicnicPackage } from '../../types/picnic';
import { PackageCard } from './PackageCard';

interface PackageGridProps {
  packages: PicnicPackage[];
  onSelectPackage: (pkg: PicnicPackage) => void;
}

export const PackageGrid: React.FC<PackageGridProps> = ({ packages, onSelectPackage }) => {
  const [filterType, setFilterType] = useState<'all' | 'selectable' | 'fixed'>('all');

  const safePackages = Array.isArray(packages) ? packages : [];
  const filteredPackages = safePackages.filter((pkg) => {
    if (!pkg?.active) return false;
    if (filterType === 'all') return true;
    return pkg.type === filterType;
  });

  return (
    <div className="space-y-8">
      {/* Tab Filter — Framed Symmetrical Layout on Mobile (Zero Horizontal Scroll) */}
      <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-center gap-1.5 sm:gap-2 p-1.5 bg-[#EAF6FF]/85 border border-[#DCEAF5] rounded-2xl max-w-2xl mx-auto">
        <button
          type="button"
          onClick={() => setFilterType('all')}
          className={`col-span-2 sm:col-span-1 w-full sm:w-auto px-3.5 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer min-h-[40px] flex items-center justify-center text-center ${
            filterType === 'all'
              ? 'bg-[#0996F5] text-white shadow-sm shadow-[#0996F5]/20'
              : 'bg-white text-[#0B1220] hover:bg-white/90 border border-[#DCEAF5]'
          }`}
        >
          <span className="truncate">Semua Paket Piknik ({safePackages.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setFilterType('selectable')}
          className={`w-full sm:w-auto px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer min-h-[40px] flex items-center justify-center text-center ${
            filterType === 'selectable'
              ? 'bg-[#0996F5] text-white shadow-sm shadow-[#0996F5]/20'
              : 'bg-white text-[#0B1220] hover:bg-white/90 border border-[#DCEAF5]'
          }`}
        >
          <span className="truncate">Menu Custom (Paket 1–4)</span>
        </button>
        <button
          type="button"
          onClick={() => setFilterType('fixed')}
          className={`w-full sm:w-auto px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer min-h-[40px] flex items-center justify-center text-center ${
            filterType === 'fixed'
              ? 'bg-[#0996F5] text-white shadow-sm shadow-[#0996F5]/20'
              : 'bg-white text-[#0B1220] hover:bg-white/90 border border-[#DCEAF5]'
          }`}
        >
          <span className="truncate">BBQ &amp; Steamboat (4 Paket)</span>
        </button>
      </div>

      {/* Grid: 1 col on mobile, 2 cols on tablet, 3-4 cols on desktop */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 items-stretch">
        {filteredPackages.map((pkg) => (
          <PackageCard
            key={pkg.id}
            packageItem={pkg}
            onSelect={onSelectPackage}
          />
        ))}
      </div>
    </div>
  );
};
