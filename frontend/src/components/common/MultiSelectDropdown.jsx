import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export function MultiSelectDropdown({
  options = [],
  selected = [],
  onToggle,
  onClear,
  placeholder = 'Semua Jenis Obat',
  searchPlaceholder = 'Cari kategori obat...',
  testId = 'multi-select-dropdown',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => String(opt).toLowerCase().includes(q));
  }, [options, query]);

  const triggerLabel = useMemo(() => {
    if (selected.length === 0) {
      return `${placeholder}${options.length > 0 ? ` (${options.length})` : ''}`;
    }
    if (selected.length <= 2) {
      return selected.join(', ');
    }
    return `${selected.length} jenis obat dipilih`;
  }, [selected, placeholder, options.length]);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full h-10 sm:h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${
          open || selected.length > 0
            ? 'bg-white border-emerald-300 text-slate-900 ring-2 ring-emerald-500/15'
            : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'
        }`}
      >
        <span className="truncate text-left">{triggerLabel}</span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {selected.length > 0 && (
            <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold tabular-nums">
              {selected.length}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180 text-emerald-600' : ''}`}
          />
        </span>
      </button>

      {open && (
        <div
          data-testid={`${testId}-popover`}
          className="absolute left-0 right-0 mt-1.5 z-30 rounded-2xl border border-slate-200 bg-white shadow-lg overflow-hidden"
        >
          <div className="p-2 border-b border-slate-100 space-y-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                autoFocus
                className="w-full h-8 pl-8 pr-7 text-xs rounded-lg border border-slate-200 bg-slate-50/80 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Hapus pencarian kategori"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between px-1 text-[10.5px]">
              <span className="text-slate-500 font-medium">
                {selected.length > 0
                  ? `${selected.length} kategori dipilih`
                  : 'Centang satu atau lebih kategori'}
              </span>
              {selected.length > 0 && onClear && (
                <button
                  type="button"
                  onClick={() => onClear()}
                  className="font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer"
                >
                  Hapus Pilihan
                </button>
              )}
            </div>
          </div>

          <div role="listbox" aria-multiselectable="true" className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
            {filteredOptions.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-slate-400">
                Kategori tidak ditemukan.
              </p>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = selected.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-testid={`dropdown-opt-${opt}`}
                    onClick={() => onToggle && onToggle(opt)}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold flex items-center gap-2 transition cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/90 text-emerald-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                        isSelected
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" />}
                    </span>
                    <span className="truncate">{opt}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
