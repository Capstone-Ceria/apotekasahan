import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { registerSW } from 'virtual:pwa-register';

const DISMISS_STORAGE_KEY = 'simaaf_pwa_prompt_dismissed';
const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 hari jika ditunda

const PwaContext = createContext(null);

function detectPlatform() {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIos) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

function checkIsStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function readDismissedState() {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    if (raw === 'permanent') return true;
    const timestamp = Number(raw);
    if (!Number.isFinite(timestamp)) return false;
    return Date.now() - timestamp < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function PwaProvider({ children }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isInstalled, setIsInstalled] = useState(checkIsStandalone);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isDismissed, setIsDismissed] = useState(readDismissedState);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [lastCacheSyncAt, setLastCacheSyncAt] = useState(null);
  const [updateHandler, setUpdateHandler] = useState(null);
  const [showGuideModal, setShowGuideModal] = useState(false);

  const platform = detectPlatform();

  useEffect(() => {
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
      setShowGuideModal(false);
    };

    const handleOnline = () => {
      setIsOnline(true);
      setUsingOfflineCache(false);
    };
    const handleOffline = () => setIsOnline(false);

    const handleCacheFallback = (event) => {
      setUsingOfflineCache(true);
      if (event?.detail?.lastSyncedAt) {
        setLastCacheSyncAt(event.detail.lastSyncedAt);
      }
    };
    const handleCacheOnline = (event) => {
      setUsingOfflineCache(false);
      if (event?.detail?.lastSyncedAt) {
        setLastCacheSyncAt(event.detail.lastSyncedAt);
      }
    };
    const handleCacheUpdated = (event) => {
      if (event?.detail?.savedAt) {
        setLastCacheSyncAt(event.detail.savedAt);
      }
    };

    const displayQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = (event) => {
      if (event.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('simaaf:cache-fallback', handleCacheFallback);
    window.addEventListener('simaaf:cache-online', handleCacheOnline);
    window.addEventListener('simaaf:cache-updated', handleCacheUpdated);
    displayQuery.addEventListener?.('change', handleDisplayChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('simaaf:cache-fallback', handleCacheFallback);
      window.removeEventListener('simaaf:cache-online', handleCacheOnline);
      window.removeEventListener('simaaf:cache-updated', handleCacheUpdated);
      displayQuery.removeEventListener?.('change', handleDisplayChange);
    };
  }, []);

  useEffect(() => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onOfflineReady() {
        setOfflineReady(true);
      },
    });
    setUpdateHandler(() => updateSW);
  }, []);

  const dismissPrompt = useCallback((permanent = true) => {
    setIsDismissed(true);
    try {
      localStorage.setItem(
        DISMISS_STORAGE_KEY,
        permanent ? 'permanent' : String(Date.now())
      );
    } catch {
      // Abaikan jika penyimpanan dibatasi browser
    }
  }, []);

  const triggerInstall = useCallback(async () => {
    if (isInstalled) return { outcome: 'already-installed' };

    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice?.outcome === 'accepted') {
        setIsInstalled(true);
      } else {
        dismissPrompt(false);
      }
      return choice;
    }

    setShowGuideModal(true);
    return { outcome: 'guide' };
  }, [deferredPrompt, isInstalled, dismissPrompt]);

  const applyUpdate = useCallback(() => {
    if (updateHandler) {
      updateHandler(true);
    } else {
      window.location.reload();
    }
  }, [updateHandler]);

  const canNativeInstall = Boolean(deferredPrompt) && !isInstalled;
  const shouldShowTopNotice =
    !isInstalled && !isDismissed && (canNativeInstall || platform === 'ios');

  return (
    <PwaContext.Provider
      value={{
        platform,
        isInstalled,
        isOnline,
        usingOfflineCache,
        lastCacheSyncAt,
        canNativeInstall,
        shouldShowTopNotice,
        needRefresh,
        offlineReady,
        showGuideModal,
        openGuideModal: () => setShowGuideModal(true),
        closeGuideModal: () => setShowGuideModal(false),
        triggerInstall,
        dismissPrompt,
        applyUpdate,
        dismissUpdate: () => setNeedRefresh(false),
      }}
    >
      {children}
    </PwaContext.Provider>
  );
}

export function usePwa() {
  const ctx = useContext(PwaContext);
  if (!ctx) throw new Error('usePwa must be used within PwaProvider');
  return ctx;
}
