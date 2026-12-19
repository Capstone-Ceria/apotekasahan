import { useEffect, useRef } from 'react';

// Muat ulang data layar secara senyap ketika cache API diperbarui di latar belakang
// (stale-while-revalidate di httpClient) atau saat tab kembali aktif.
// Tanpa ini, layar tetap menampilkan data lama walaupun cache sudah berisi data baru
// hasil perubahan shift lain.
//
// - onRefresh: fungsi pemuat data halaman; dipanggil tanpa menampilkan spinner.
// - prefixes: daftar prefix path API yang relevan (mis. ['/batches', '/obat']).
//   Kosong/undefined = bereaksi pada semua pembaruan cache.
const DEBOUNCE_MS = 400;

function cocokPrefix(path, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  if (!path) return false;
  return prefixes.some((p) => path === p || path.startsWith(`${p}/`));
}

export function useCacheRefresh(onRefresh, prefixes) {
  const callbackRef = useRef(onRefresh);
  callbackRef.current = onRefresh;

  const prefixesKey = (prefixes || []).join('|');

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const daftarPrefix = prefixesKey ? prefixesKey.split('|') : [];
    let timer = null;

    const jadwalkan = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        try {
          const hasil = callbackRef.current?.();
          if (hasil && typeof hasil.catch === 'function') hasil.catch(() => {});
        } catch {
          // kegagalan muat ulang senyap tidak boleh mengganggu layar
        }
      }, DEBOUNCE_MS);
    };

    const onCacheUpdated = (event) => {
      if (cocokPrefix(event?.detail?.path, daftarPrefix)) jadwalkan();
    };

    // Saat tab kembali aktif, muat ulang: entri cache yang sudah basi akan
    // direvalidasi, dan bila berubah memicu simaaf:cache-updated.
    const onVisible = () => {
      if (document.visibilityState === 'visible') jadwalkan();
    };

    window.addEventListener('simaaf:cache-updated', onCacheUpdated);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('simaaf:cache-updated', onCacheUpdated);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [prefixesKey]);
}
