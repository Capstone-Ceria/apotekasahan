import React, { useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { BottomNav } from './BottomNav';
import { usePwa } from '../../context/PwaContext';

export function Layout({
  children,
  activePage,
  setActivePage,
  activePageTitle,
  showBackButton = false,
  onBack,
  tanggalAcuan,
  urgentCount,
  dataVersion = 0,
  logoUrl,
  onReconnectSync,
}) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [syncingReconnect, setSyncingReconnect] = useState(false);
  const {
    isOnline,
    usingOfflineCache,
    lastCacheSyncAt,
    shouldShowTopNotice,
    needRefresh,
    triggerInstall,
    dismissPrompt,
    applyUpdate,
    dismissUpdate,
  } = usePwa();

  const formattedSyncTime = lastCacheSyncAt
    ? new Date(lastCacheSyncAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const handleReconnectClick = async () => {
    if (!onReconnectSync || syncingReconnect) return;
    setSyncingReconnect(true);
    try {
      await onReconnectSync();
    } finally {
      setSyncingReconnect(false);
    }
  };

  return (
    <div className="flex h-[100dvh] w-full max-w-full bg-[#eef5f1] overflow-hidden font-sans relative">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_at_top_right,rgba(167,243,208,0.42),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(153,246,228,0.32),transparent_55%)]"
      />
      <Sidebar
        activePage={activePage}
        setActivePage={setActivePage}
        isCollapsed={isCollapsed}
        urgentCount={urgentCount}
        logoUrl={logoUrl}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative z-10 w-full max-w-full">
        <Header
          onToggleSidebar={() => setIsCollapsed(!isCollapsed)}
          onSelectPage={setActivePage}
          activePageTitle={activePageTitle}
          showBackButton={showBackButton}
          onBack={onBack}
          tanggalAcuan={tanggalAcuan}
          urgentCount={urgentCount}
          dataVersion={dataVersion}
          logoUrl={logoUrl}
        />

        <main className="flex-1 overflow-y-auto overflow-x-hidden w-full max-w-full bg-[#edf5f0] shadow-[inset_3px_3px_12px_rgba(6,78,59,0.04)] px-3 sm:px-4 lg:px-5 pt-3 pb-20 md:pb-5">
          <div className="w-full max-w-[1600px] mx-auto space-y-3">
            {needRefresh && (
              <div
                data-testid="pwa-update-bar"
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs shadow-2xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <RefreshCw className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold truncate">Pembaruan aplikasi SIMAAF tersedia.</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={applyUpdate}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition cursor-pointer"
                  >
                    Muat Ulang
                  </button>
                  <button
                    type="button"
                    onClick={dismissUpdate}
                    className="p-1 rounded-lg text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
                    aria-label="Tutup pemberitahuan pembaruan"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {shouldShowTopNotice && (
              <div
                data-testid="pwa-install-notice"
                className="flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl bg-white/95 border border-emerald-200/80 text-slate-800 text-xs shadow-2xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Download className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-medium truncate">
                    Pasang <strong className="font-bold text-slate-950">SIMAAF</strong> ke layar utama perangkat untuk akses lebih cepat.
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={triggerInstall}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition cursor-pointer"
                  >
                    Pasang
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissPrompt(true)}
                    className="px-2 py-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 font-semibold transition cursor-pointer"
                  >
                    Nanti
                  </button>
                </div>
              </div>
            )}

            {(!isOnline || usingOfflineCache) && (
              <div
                data-testid="offline-cache-banner"
                className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200/90 text-amber-950 text-xs shadow-2xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="font-medium leading-snug">
                    <strong className="font-bold">Mode Baca-Saja (Offline)</strong> - Menampilkan data cache terakhir
                    {formattedSyncTime ? ` (sinkron ${formattedSyncTime})` : ''}. Simpan, retur, &amp; opname memerlukan koneksi online.
                  </span>
                </div>
                {onReconnectSync && (
                  <button
                    type="button"
                    disabled={syncingReconnect}
                    onClick={handleReconnectClick}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 disabled:opacity-60 text-white font-bold transition cursor-pointer shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingReconnect ? 'animate-spin' : ''}`} />
                    <span>{syncingReconnect ? 'Menyambungkan...' : 'Coba Hubungkan Ulang'}</span>
                  </button>
                )}
              </div>
            )}

            {children}
          </div>
        </main>

        <BottomNav
          activePage={activePage}
          setActivePage={setActivePage}
          urgentCount={urgentCount}
        />
      </div>
    </div>
  );
}
