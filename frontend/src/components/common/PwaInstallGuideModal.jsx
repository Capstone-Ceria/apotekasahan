import React from 'react';
import { X, Share, PlusSquare, MoreVertical, Download, Smartphone, Monitor } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export function PwaInstallGuideModal({ isOpen, onClose, platform = 'desktop' }) {
  if (!isOpen) return null;

  const isIos = platform === 'ios';
  const isAndroid = platform === 'android';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-guide-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="w-9 h-9" />
            <div className="min-w-0">
              <h3 id="pwa-guide-title" className="text-sm font-extrabold text-slate-950 truncate">
                Pasang Aplikasi SIMAAF
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                Buka langsung dari layar utama seperti aplikasi apotek
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            aria-label="Tutup panduan instalasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs text-slate-700">
          {isIos ? (
            <ol className="space-y-2.5">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <div>
                  Buka halaman ini di browser <strong>Safari</strong>, lalu ketuk ikon{' '}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-800">
                    <Share className="w-3 h-3 text-emerald-600" /> Bagikan
                  </span>{' '}
                  di bilah bawah.
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <div>
                  Pilih{' '}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-800">
                    <PlusSquare className="w-3 h-3 text-emerald-600" /> Tambah ke Layar Utama
                  </span>
                  , lalu ketuk <strong>Tambah</strong>.
                </div>
              </li>
            </ol>
          ) : isAndroid ? (
            <ol className="space-y-2.5">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <div>
                  Ketuk menu browser{' '}
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-800">
                    <MoreVertical className="w-3 h-3" />
                  </span>{' '}
                  di pojok kanan atas Chrome/Edge.
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <div>
                  Pilih{' '}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-800">
                    <Smartphone className="w-3 h-3 text-emerald-600" /> Tambahkan ke layar utama / Pasang aplikasi
                  </span>
                  .
                </div>
              </li>
            </ol>
          ) : (
            <ol className="space-y-2.5">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <div>
                  Lihat sisi kanan bilah alamat Chrome atau Edge lalu klik ikon{' '}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-800">
                    <Download className="w-3 h-3 text-emerald-600" /> Pasang SIMAAF
                  </span>
                  .
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <div>
                  Atau buka menu browser (<strong>⋮</strong>) →{' '}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-800">
                    <Monitor className="w-3 h-3 text-emerald-600" /> Simpan dan bagikan / Aplikasi → Pasang halaman ini
                  </span>
                  .
                </div>
              </li>
            </ol>
          )}

          <div className="p-3 rounded-xl bg-emerald-50/75 border border-emerald-200/70 text-[11px] text-emerald-900 leading-relaxed">
            Setelah terpasang, SIMAAF berjalan di jendela terpisah tanpa bilah browser dan tetap bisa memuat halaman saat koneksi sedang lemah.
          </div>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
          >
            Mengerti
          </button>
        </div>
      </div>
    </div>
  );
}
