import React, { useState, useEffect } from 'react';
import PrediksiRisiko from './components/PrediksiRisiko';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PwaProvider, usePwa } from './context/PwaContext';
import { Layout } from './components/layout/Layout';
import { PwaInstallGuideModal } from './components/common/PwaInstallGuideModal';
import { LoginPage } from './pages/LoginPage';
import { DashboardAnalitikPage } from './pages/DashboardAnalitikPage';
import { FakturInputPage } from './pages/FakturInputPage';
import { InventoriBatchPage } from './pages/InventoriBatchPage';
import { PengingatReturPage } from './pages/PengingatReturPage';
import { PenyesuaianStokPage } from './pages/PenyesuaianStokPage';
import { LaporanAuditPage } from './pages/LaporanAuditPage';
import { PengaturanPage } from './pages/PengaturanPage';
import { KalenderTenggatPage } from './pages/KalenderTenggatPage';
import { api } from './services/api';
import { useCacheRefresh } from './hooks/useCacheRefresh';

function MainApp() {
  const { user, loading, isAdmin } = useAuth();
  const [activePage, setActivePage] = useState(() => {
    const queryPage = new URLSearchParams(window.location.search).get('page');
    const savedPage = localStorage.getItem('simaaf_default_page');
    const startPage = queryPage || savedPage || 'dashboard';
    return startPage === 'analitik' || startPage === 'dashboard-old' ? 'dashboard' : startPage;
  });
  const [pageHistory, setPageHistory] = useState([]);
  const [tanggalAcuan, setTanggalAcuan] = useState('2026-10-31');
  const [urgentReturCount, setUrgentReturCount] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const [privacyEpoch, setPrivacyEpoch] = useState(0);
  const [preselectedBatch, setPreselectedBatch] = useState(null);
  const [focusedQuery, setFocusedQuery] = useState('');
  const [pengingatInitialTab, setPengingatInitialTab] = useState('retur');
  const [laporanInitialOutgoingFilters, setLaporanInitialOutgoingFilters] = useState(null);
  const [logoUrl, setLogoUrl] = useState(() => {
    const saved = localStorage.getItem('simaaf_logo_url') || '';
    return saved.startsWith('/logo-') ? '' : saved;
  });

  const handleLogoChange = (newUrl) => {
    setLogoUrl(newUrl);
    if (newUrl) {
      localStorage.setItem('simaaf_logo_url', newUrl);
    } else {
      localStorage.removeItem('simaaf_logo_url');
    }
  };

  // Muat data pengaturan & hitung badge pengingat mendesak
  const refreshBadgeAndSettings = async () => {
    try {
      const [settings, pengingat, prof] = await Promise.all([
        api.getSettings(),
        api.getPengingat(),
        api.getProfile().catch(() => null),
      ]);
      setTanggalAcuan(settings.tanggal_acuan);
      setUrgentReturCount(pengingat.ringkasan.total_mendesak_retur);
      if (prof?.logo_url && !prof.logo_url.startsWith('/logo-')) {
        setLogoUrl((curr) => {
          if (curr) return curr;
          localStorage.setItem('simaaf_logo_url', prof.logo_url);
          return prof.logo_url;
        });
      }
      setDataVersion((v) => v + 1);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    const onPrivacyChanged = () => setPrivacyEpoch((v) => v + 1);
    window.addEventListener('simaaf:privacy-changed', onPrivacyChanged);
    return () => window.removeEventListener('simaaf:privacy-changed', onPrivacyChanged);
  }, []);

  // Paksa sinkronisasi ulang dari Supabase (saat tombol hubungkan ulang ditekan)
  const handleReconnectSync = async () => {
    try {
      if (typeof api.forceRefreshAll === 'function') {
        await api.forceRefreshAll();
      }
      await refreshBadgeAndSettings();
      setRefreshEpoch((e) => e + 1);
    } catch (e) {
      console.error('Gagal menyambungkan ulang ke server:', e);
    }
  };

  useEffect(() => {
    if (!user) return undefined;
    const onBackOnline = () => {
      refreshBadgeAndSettings();
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
  }, [user]);

  // Badge pengingat & tanggal acuan ikut diperbarui saat cache-nya diperbarui di latar
  useCacheRefresh(() => {
    if (user) refreshBadgeAndSettings();
  }, ['/pengingat', '/pengaturan']);

  useEffect(() => {
    if (user) {
      refreshBadgeAndSettings();
      // Jika karyawan, arahkan default ke menu inventori atau faktur (bukan dashboard)
      if (!isAdmin && ['dashboard', 'analitik'].includes(activePage)) {
        setPageHistory((prev) => prev.filter((p) => p !== 'dashboard'));
        setActivePage('inventori');
      }
    } else {
      setPageHistory([]);
    }
  }, [user, isAdmin]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-400 font-sans">
        Memulai SIMAAF Apotek Asahan Farma...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        logoUrl={logoUrl}
        onSuccess={() => {
          setPageHistory([]);
          const savedPage = localStorage.getItem('simaaf_default_page');
          setActivePage(savedPage === 'analitik' || savedPage === 'dashboard-old' ? 'dashboard' : (savedPage || 'dashboard'));
        }}
      />
    );
  }

  const validPages = isAdmin
    ? ['dashboard', 'faktur', 'inventori', 'pengingat', 'prediksi-risiko', 'penyesuaian', 'laporan', 'kalender', 'pengaturan']
    : ['faktur', 'inventori', 'pengingat', 'prediksi-risiko', 'penyesuaian', 'laporan', 'kalender', 'pengaturan'];
  const homePage = isAdmin ? 'dashboard' : 'inventori';
  const savedPage = localStorage.getItem('simaaf_default_page');
  const savedDefault = savedPage === 'analitik' || savedPage === 'dashboard-old' ? 'dashboard' : savedPage;
  const defaultStartPage = savedDefault && validPages.includes(savedDefault) ? savedDefault : homePage;
  const currentPage = validPages.includes(activePage) ? activePage : defaultStartPage;

  // Navigasi dengan context data
  const handleSelectBatchForAdjustment = (batch) => {
    setPreselectedBatch(batch);
    setFocusedQuery('');
    if (currentPage !== 'penyesuaian') {
      setPageHistory((prev) => [...prev.slice(-19), currentPage]);
    }
    setActivePage('penyesuaian');
  };

  const handleNavigateMenu = (pageId, query = '', pengingatTab = 'retur') => {
    if (!isAdmin && pageId === 'dashboard') {
      pageId = 'inventori';
    }
    setFocusedQuery(typeof query === 'string' ? query : '');
    if (pageId === 'pengingat') setPengingatInitialTab(pengingatTab);
    if (pageId === homePage) {
      setPageHistory([]);
    } else if (pageId !== currentPage) {
      setPageHistory((prev) => [...prev.slice(-19), currentPage]);
    }
    setActivePage(pageId);
  };

  const handleNavigateToLaporan = (filters) => {
    setLaporanInitialOutgoingFilters(filters);
    handleNavigateMenu('laporan');
  };

  const handleNavigateBack = () => {
    setFocusedQuery('');
    const allowedHistory = pageHistory.filter((p) => validPages.includes(p));
    if (allowedHistory.length === 0) {
      setActivePage(homePage);
      return;
    }
    const previousPage = allowedHistory[allowedHistory.length - 1];
    setPageHistory(allowedHistory.slice(0, -1));
    setActivePage(previousPage);
  };

  const getPageTitle = () => {
    switch (currentPage) {
      case 'dashboard': return 'Dashboard';
      case 'faktur': return 'Input Faktur';
      case 'inventori': return 'Stok & Batch';
      case 'pengingat': return 'Pengingat Retur';
      case 'prediksi-risiko': return 'Cek Risiko AI';
      case 'penyesuaian': return 'Stok Opname';
      case 'laporan': return 'Laporan & Audit';
      case 'kalender': return 'Kalender PBF';
      case 'pengaturan': return 'Pengaturan';
      default: return 'SIMAAF';
    }
  };

  return (
    <Layout
      activePage={currentPage}
      setActivePage={(pageId, query) => handleNavigateMenu(pageId, query)}
      activePageTitle={getPageTitle()}
      showBackButton={currentPage !== homePage || pageHistory.some((p) => validPages.includes(p))}
      onBack={handleNavigateBack}
      tanggalAcuan={tanggalAcuan}
      urgentCount={urgentReturCount}
      dataVersion={dataVersion}
      logoUrl={logoUrl}
      onReconnectSync={handleReconnectSync}
    >
      <div key={`${currentPage}-${refreshEpoch}`} data-privacy-epoch={privacyEpoch}>
      {currentPage === 'dashboard' && isAdmin && (
        <DashboardAnalitikPage
          tanggalAcuan={tanggalAcuan}
          onNavigateToPengingat={(tab) => handleNavigateMenu('pengingat', '', tab)}
          onNavigateToLaporan={handleNavigateToLaporan}
        />
      )}

      {currentPage === 'faktur' && (
        <FakturInputPage
          onBatchSaved={() => {
            refreshBadgeAndSettings();
            handleNavigateMenu('inventori');
          }}
        />
      )}

      {currentPage === 'inventori' && (
        <InventoriBatchPage
          initialSearch={focusedQuery}
          onClearInitialSearch={() => setFocusedQuery('')}
          onSelectBatchForAdjustment={handleSelectBatchForAdjustment}
          onNavigateToFaktur={() => handleNavigateMenu('faktur')}
          onNavigateToPengingat={(q) => handleNavigateMenu('pengingat', q)}
          onDataChanged={refreshBadgeAndSettings}
        />
      )}

      {currentPage === 'pengingat' && (
        <PengingatReturPage
          initialSearch={focusedQuery}
          initialTab={pengingatInitialTab}
          onClearInitialSearch={() => setFocusedQuery('')}
          onNavigateToPenyesuaian={handleSelectBatchForAdjustment}
          onDataChanged={refreshBadgeAndSettings}
        />
      )}

      {currentPage === 'prediksi-risiko' && (
        <PrediksiRisiko />
      )}

      {currentPage === 'penyesuaian' && (
        <PenyesuaianStokPage
          preselectedBatch={preselectedBatch}
          onDataChanged={refreshBadgeAndSettings}
        />
      )}

      {currentPage === 'laporan' && (
        <LaporanAuditPage
          initialOutgoingFilters={laporanInitialOutgoingFilters}
          onInitialOutgoingFiltersApplied={() => setLaporanInitialOutgoingFilters(null)}
          onNavigateToOpname={() => handleNavigateMenu('penyesuaian')}
        />
      )}

      {currentPage === 'kalender' && (
        <KalenderTenggatPage />
      )}

      {currentPage === 'pengaturan' && (
        <PengaturanPage
          onSettingsUpdated={refreshBadgeAndSettings}
          currentLogoUrl={logoUrl}
          onLogoChange={handleLogoChange}
        />
      )}
      </div>
    </Layout>
  );
}

function PwaModalHost() {
  const { showGuideModal, closeGuideModal, platform } = usePwa();
  return <PwaInstallGuideModal isOpen={showGuideModal} onClose={closeGuideModal} platform={platform} />;
}

export default function App() {
  return (
    <PwaProvider>
      <AuthProvider>
        <MainApp />
        <PwaModalHost />
      </AuthProvider>
    </PwaProvider>
  );
}
