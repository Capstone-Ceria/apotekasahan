// Implementasi layanan API live (Frontend React -> Backend Express -> Supabase PostgreSQL)

import {
  apiRequest,
  setAuthSession,
  clearAuthSession,
  getStoredUser,
  getAuthToken,
  isStoredTokenTimeValid,
  getLocalCacheStats,
  clearLocalApiCache,
} from './httpClient';
import { SAMPLE_FAKTUR_EXTRACTION, INITIAL_SETTINGS } from './mockData';

// Harus <= batas `limit` queryBatch di backend (bisnis/http/skema.js)
const BATCH_FETCH_LIMIT = 5000;

function formatTanggalLog(val) {
  if (!val) return '-';
  const s = String(val);
  if (s.includes('T')) return s.replace('T', ' ').slice(0, 16);
  return s.slice(0, 16);
}

function sanitizeActorName(name) {
  if (typeof name !== 'string' || !name.trim()) return name;
  return /anni|komisaris/i.test(name) ? 'Pemilik Apotek' : name;
}

function sanitizeUser(user) {
  if (!user || typeof user !== 'object') return user;
  return {
    ...user,
    nama: sanitizeActorName(user.nama),
  };
}

function mapCalendarNoteFromApi(c) {
  if (!c) return null;
  return {
    id: c.id,
    date: String(c.tanggal || c.date || '').slice(0, 10),
    text: c.teks ?? c.text ?? '',
    category: c.kategori || c.category || 'merah',
    done: Boolean(c.selesai ?? c.done),
    petugas: c.petugas || 'Petugas Apotek',
    userId: c.user_id ?? null,
    createdAt: c.created_at || c.createdAt || new Date().toISOString(),
    updatedAt: c.updated_at || c.updatedAt || null,
  };
}

function mapBatchFromApi(b) {
  if (!b) return null;
  const qty = Number(b.jumlah_saat_ini ?? 0);
  const harga = Number(b.harga_beli_satuan ?? 0);
  const nilai = b.nilai_total !== undefined && b.nilai_total !== null ? Number(b.nilai_total) : qty * harga;
  return {
    id: b.id,
    obat_id: b.obat?.id ?? b.obat_id,
    kode_obat: b.obat?.kode_obat ?? b.kode_obat ?? null,
    nama_obat: b.obat?.nama_obat ?? b.nama_obat ?? '-',
    kategori: b.obat?.kategori ?? b.kategori ?? null,
    satuan: b.obat?.satuan ?? b.satuan ?? 'unit',
    stok_minimum: Number(b.obat?.stok_minimum ?? b.stok_minimum ?? 10),
    distributor_id: b.distributor?.id ?? b.distributor_id,
    nama_distributor: b.distributor?.nama ?? b.nama_distributor ?? '-',
    telepon_distributor: b.distributor?.telepon ?? null,
    aturan_retur_bulan: b.distributor?.aturan_retur_bulan ?? null,
    nomor_batch: b.nomor_batch ?? '',
    tanggal_masuk: b.tanggal_masuk || null,
    tanggal_kedaluwarsa: b.tanggal_kedaluwarsa || null,
    batas_retur: b.batas_retur || null,
    jumlah_awal: Number(b.jumlah_awal ?? 0),
    jumlah_saat_ini: qty,
    harga_beli_satuan: harga,
    nilai_total: nilai,
    skor_risiko: b.skor_risiko === null || b.skor_risiko === undefined ? null : Number(b.skor_risiko),
    status_risiko: b.status_risiko_tampil || b.status_risiko || 'belum_tersedia',
    status_risiko_asli: b.status_risiko || 'belum_tersedia',
    status_retur: b.status_retur,
    sisa_hari_retur: b.sisa_hari_retur ?? null,
    sisa_hari_exp: b.sisa_hari_exp ?? null,
    sudah_kedaluwarsa: Boolean(b.sudah_kedaluwarsa),
    prioritas_jual: Boolean(b.prioritas_jual),
    keterangan: b.keterangan ?? '',
  };
}

function mapPengingatItem(i) {
  const qty = Number(i.sisa_stok ?? 0);
  const nilai = Number(i.nilai_stok ?? 0);
  return {
    id: i.batch_id,
    batch_id: i.batch_id,
    obat_id: i.obat_id,
    nama_obat: i.nama_obat || '-',
    nomor_batch: i.nomor_batch ?? '',
    distributor_id: i.distributor_id,
    nama_distributor: i.distributor || '-',
    telepon_distributor: i.telepon_distributor || null,
    jumlah_saat_ini: qty,
    satuan: i.satuan || 'unit',
    stok_minimum: Number(i.stok_minimum ?? 10),
    harga_beli_satuan: qty > 0 ? Math.round(nilai / qty) : 0,
    nilai_total: nilai,
    tanggal_kedaluwarsa: i.tanggal_kedaluwarsa || null,
    batas_retur: i.batas_retur || null,
    sisa_hari_retur: i.sisa_hari_retur ?? null,
    sisa_hari_exp: i.sisa_hari_exp ?? null,
    sudah_kedaluwarsa: Boolean(i.sudah_kedaluwarsa),
    status_retur: i.status_retur,
    skor_risiko: i.skor_risiko === null || i.skor_risiko === undefined ? null : Number(i.skor_risiko),
    status_risiko: i.status_risiko_tampil || i.status_risiko || 'belum_tersedia',
    urgensi: i.urgensi || 'normal',
    prioritas_jual: Boolean(i.prioritas_jual),
    aksi_disarankan: i.aksi_disarankan || null,
    pesan_peringatan: i.pesan_peringatan || null,
  };
}

function mapOcrFakturKeForm(data) {
  const d = data || {};
  const items = (Array.isArray(d.items) ? d.items : []).map((it, idx) => ({
    nama_obat: String(it.nama_obat || '').trim() || `Obat ${idx + 1}`,
    nomor_batch: String(it.no_batch || '').trim(),
    tanggal_kedaluwarsa: it.tanggal_expired || '',
    jumlah: Number(it.qty_masuk) > 0 ? Number(it.qty_masuk) : 0,
    harga_beli_satuan: Number(it.harga_satuan) > 0 ? Number(it.harga_satuan) : 0,
    satuan: String(it.satuan || '').trim() || 'box',
  }));
  return {
    nomor_faktur: d.no_faktur || null,
    nama_distributor: d.nama_supplier || '',
    tanggal_faktur: d.tanggal_faktur || null,
    total_faktur: d.total_faktur ?? null,
    items,
  };
}

function fileKeBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const hasil = String(reader.result || '');
      resolve(hasil.includes(',') ? hasil.slice(hasil.indexOf(',') + 1) : hasil);
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });
}

export function buatLiveApi({
  DEFAULT_PROFILE,
  DEFAULT_KATEGORI,
  DEFAULT_SOP_STEPS,
  DEFAULT_KARYAWAN_SETTINGS_ACCESS = {},
}) {
  return {
    // ---- Autentikasi ----
    async login(email, password) {
      const res = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email, password },
        skipAuth: true,
      });
      const { token, user } = res.data;
      const cleanUser = sanitizeUser(user);
      await clearLocalApiCache();
      setAuthSession(token, cleanUser);
      return { sukses: true, data: cleanUser };
    },

    getCurrentUser() {
      if (!getAuthToken()) return null;
      return sanitizeUser(getStoredUser());
    },

    async verifySession() {
      if (!getAuthToken()) return null;
      try {
        const res = await apiRequest('/auth/me', { cache: false });
        if (res?.data) {
          const cleanUser = sanitizeUser(res.data);
          setAuthSession(getAuthToken(), cleanUser);
          return cleanUser;
        }
        return null;
      } catch (err) {
        // Saat offline / backend tak terjangkau, pertahankan sesi lokal (mode baca-saja)
        // selama token JWT tersimpan belum kedaluwarsa.
        if (err?.isNetworkError && isStoredTokenTimeValid()) {
          const stored = sanitizeUser(getStoredUser());
          if (stored) {
            const stats = await getLocalCacheStats().catch(() => null);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('simaaf:cache-fallback', {
                  detail: { path: '/auth/me', lastSyncedAt: stats?.lastSyncedAt || null, offline: true },
                })
              );
            }
            return stored;
          }
        }
        clearAuthSession();
        return null;
      }
    },

    logout() {
      clearAuthSession();
    },

    // ---- Manajemen Cache Penyimpanan Lokal (L1 Memori + L2 IndexedDB) ----
    async getCacheInfo() {
      return getLocalCacheStats();
    },

    async clearLocalCache() {
      await clearLocalApiCache();
      return { sukses: true };
    },

    async forceRefreshAll() {
      await clearLocalApiCache();
      await Promise.all([
        apiRequest('/pengaturan', { forceRefresh: true }),
        apiRequest('/pengingat', { query: { tipe: 'semua' }, forceRefresh: true }),
        this.getBatches({ forceRefresh: true }),
        apiRequest('/distributor', { forceRefresh: true }),
        apiRequest('/obat', { forceRefresh: true }),
      ]);
      return getLocalCacheStats();
    },

    // ---- Master data obat & distributor ----
    async getObatList() {
      const res = await apiRequest('/obat');
      return (res.data || []).map((o) => ({
        id: o.id,
        kode: o.kode_obat,
        kode_obat: o.kode_obat,
        nama: o.nama_obat,
        nama_obat: o.nama_obat,
        kategori: o.kategori,
        satuan: o.satuan,
        harga_beli_ref: Number(o.harga_beli_ref ?? 0),
        perlu_resep: Boolean(o.perlu_resep),
        stok_minimum: Number(o.stok_minimum ?? 10),
        distributor_id: o.distributor_id,
        nama_distributor: o.nama_distributor,
      }));
    },

    async createObat(newObat) {
      const res = await apiRequest('/obat', {
        method: 'POST',
        body: {
          nama_obat: newObat.nama_obat || newObat.nama,
          ...(newObat.distributor_id ? { distributor_id: String(newObat.distributor_id) } : {}),
          ...(newObat.kategori ? { kategori: newObat.kategori } : {}),
          ...(newObat.satuan ? { satuan: newObat.satuan } : {}),
          ...(newObat.harga_beli_ref !== undefined ? { harga_beli_ref: Number(newObat.harga_beli_ref) } : {}),
          ...(newObat.perlu_resep !== undefined ? { perlu_resep: Boolean(newObat.perlu_resep) } : {}),
          ...(newObat.stok_minimum !== undefined ? { stok_minimum: Number(newObat.stok_minimum) } : {}),
        },
      });
      return { sukses: true, data: res.data };
    },

    async getDistributors(opts = {}) {
      const res = await apiRequest('/distributor', {
        forceRefresh: Boolean(opts?.forceRefresh),
      });
      return (res.data || []).map((d) => ({
        id: d.id,
        kode: d.kode || d.id,
        nama: d.nama,
        aturan_retur_bulan: Number(d.aturan_retur_bulan ?? 0),
        diskon_umum_persen: Number(d.diskon_umum_persen ?? 0),
        alamat: d.alamat || '',
        telepon: d.telepon || '',
        email: d.email || '',
        kontak: d.kontak_person || 'Tim Retur PBF',
        keterangan: d.keterangan || '',
      }));
    },

    async addDistributor(newPbf) {
      await apiRequest('/distributor', {
        method: 'POST',
        body: {
          nama: newPbf.nama,
          aturan_retur_bulan: Number(newPbf.aturan_retur_bulan ?? 0),
          diskon_umum_persen: Number(newPbf.diskon_umum_persen ?? 0),
          alamat: newPbf.alamat || '',
          telepon: newPbf.telepon || '',
          email: newPbf.email || '',
          kontak_person: newPbf.kontak || newPbf.kontak_person || '',
          keterangan_retur: newPbf.keterangan || '',
        },
      });
      const updated = await this.getDistributors({ forceRefresh: true });
      return { sukses: true, data: updated };
    },

    async deleteDistributor(id) {
      await apiRequest(`/distributor/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const updated = await this.getDistributors({ forceRefresh: true });
      return { sukses: true, data: updated };
    },

    // ---- Inventori batch ----
    async getBatches(filters = {}) {
      // Satu request untuk semua batch. Dulu diambil per 500 dan tiap halaman di-cache
      // terpisah, sehingga halaman bisa berasal dari waktu berbeda (batch dobel/hilang)
      // dan tiap halaman membuat backend membaca seluruh tabel batch.
      const baseQuery = {
        limit: BATCH_FETCH_LIMIT,
        hanya_aktif: filters.hanya_aktif === false ? 'false' : 'true',
      };
      if (filters.search) baseQuery.search = filters.search;
      if (filters.distributor_id) baseQuery.distributor_id = filters.distributor_id;
      if (filters.status_risiko && filters.status_risiko !== 'semua') baseQuery.status_risiko = filters.status_risiko;
      if (filters.status_retur && filters.status_retur !== 'semua') baseQuery.status_retur = filters.status_retur;

      const forceRefresh = Boolean(filters.forceRefresh);
      const res = await apiRequest('/batches', {
        query: { ...baseQuery, page: 1 },
        forceRefresh,
      });

      let allRows = Array.isArray(res.data) ? [...res.data] : [];
      const totalHalaman = Number(res.meta?.total_halaman || 1);
      if (totalHalaman > 1) {
        // Jaga-jaga bila batch > BATCH_FETCH_LIMIT: ambil halaman berikutnya tanpa cache
        // lokal agar tidak tercampur halaman lama, lalu buang id ganda.
        const extraReqs = [];
        for (let p = 2; p <= totalHalaman; p += 1) {
          extraReqs.push(
            apiRequest('/batches', {
              query: { ...baseQuery, page: p },
              cache: false,
            })
          );
        }
        const extraResponses = await Promise.all(extraReqs);
        const seen = new Set(allRows.map((row) => String(row.id)));
        for (const extra of extraResponses) {
          if (!Array.isArray(extra?.data)) continue;
          for (const row of extra.data) {
            const key = String(row.id);
            if (seen.has(key)) continue;
            seen.add(key);
            allRows.push(row);
          }
        }
      }

      return {
        sukses: true,
        data: allRows.map(mapBatchFromApi),
        tanggal_acuan: res.meta?.tanggal_acuan || INITIAL_SETTINGS.tanggal_acuan,
        meta: res.meta,
      };
    },

    async simpanBatchList(newItems) {
      const payload = {
        items: (newItems || []).map((item) => ({
          ...(item.obat_id !== undefined && item.obat_id !== null && String(item.obat_id).trim() !== ''
            ? { obat_id: item.obat_id }
            : {}),
          ...(item.nama_obat ? { nama_obat: item.nama_obat } : {}),
          ...(item.satuan ? { satuan: item.satuan } : {}),
          ...(item.kategori ? { kategori: item.kategori } : {}),
          ...(item.perlu_resep !== undefined ? { perlu_resep: Boolean(item.perlu_resep) } : {}),
          distributor_id: item.distributor_id,
          nomor_batch: item.nomor_batch,
          tanggal_masuk: item.tanggal_masuk,
          tanggal_kedaluwarsa: item.tanggal_kedaluwarsa,
          jumlah: Number(item.jumlah),
          // Harga kosong dikirim null supaya ditolak backend, bukan diam-diam jadi Rp0
          harga_beli_satuan:
            item.harga_beli_satuan === null || item.harga_beli_satuan === undefined || String(item.harga_beli_satuan).trim() === ''
              ? null
              : Number(item.harga_beli_satuan),
          keterangan: item.keterangan || 'Input via formulir faktur',
        })),
      };
      const res = await apiRequest('/batches', { method: 'POST', body: payload });
      return {
        sukses: true,
        data: (res.data || []).map(mapBatchFromApi),
        pesan: res.pesan,
        meta: res.meta,
      };
    },

    // Ekstraksi faktur: foto/PDF dikirim ke backend -> FastAPI /ocr-faktur (Gemini server-side).
    // `file == null` hanya untuk tombol Contoh (demo eksplisit) tanpa memanggil AI.
    // opsi.mode: 'faktur' (default) atau 'kartu_stok' (Stok Opname: jumlah = sisa akhir).
    async ekstrakFakturFoto(file, { mode = 'faktur' } = {}) {
      if (!file) {
        const [distList, obatList] = await Promise.all([
          this.getDistributors().catch(() => []),
          this.getObatList().catch(() => []),
        ]);
        await new Promise((r) => setTimeout(r, 300));
        const dist = distList[0] || null;
        const sampleItems = SAMPLE_FAKTUR_EXTRACTION.items.map((it, idx) => {
          const refObat = obatList[idx] || null;
          if (!refObat) return { ...it, obat_id: '' };
          return {
            ...it,
            obat_id: refObat.id,
            nama_obat: refObat.nama_obat,
            satuan: refObat.satuan || it.satuan,
            harga_beli_satuan:
              refObat.harga_beli_ref > 0 ? refObat.harga_beli_ref : it.harga_beli_satuan,
          };
        });
        return {
          sukses: true,
          metode: 'Contoh (Demo)',
          data: {
            ...SAMPLE_FAKTUR_EXTRACTION,
            distributor_id: dist ? dist.id : 'D01',
            nama_distributor: dist ? dist.nama : SAMPLE_FAKTUR_EXTRACTION.nama_distributor,
            items: sampleItems,
          },
          pesan: 'Data contoh dimuat tanpa memanggil layanan OCR.',
        };
      }
      const base64 = await fileKeBase64(file);
      const res = await apiRequest('/faktur/ekstrak', {
        method: 'POST',
        cache: false,
        // Di atas batas backend (60 dtk) agar pesan error backend yang tampil lebih dulu
        timeoutMs: 75000,
        body: {
          filename: file.name || 'faktur',
          content_type: file.type || '',
          data_base64: base64,
          mode,
        },
      });
      const data = mapOcrFakturKeForm(res.data);
      return {
        sukses: true,
        metode: 'Gemini OCR (server)',
        data,
        pesan: res.pesan || 'Foto faktur berhasil dipindai oleh layanan OCR.',
        mentah: res.data,
      };
    },

    // ---- Pengingat & notifikasi ----
    async getPengingat() {
      const res = await apiRequest('/pengingat', { query: { tipe: 'semua' } });
      const d = res.data || {};
      const daftar = d.daftar || {};
      const r = d.ringkasan || {};
      return {
        sukses: true,
        tanggal_acuan: d.tanggal_acuan_sistem || INITIAL_SETTINGS.tanggal_acuan,
        ringkasan: {
          total_bisa_diretur: Number(r.bisa_diretur ?? 0),
          total_mendesak_retur: Number(r.mendesak_retur ?? 0),
          total_lewat_batas: Number(r.lewat_batas_retur ?? 0),
          total_mendekati_kedaluwarsa: Number(r.mendekati_kedaluwarsa ?? 0),
          total_stok_menipis: Number(r.stok_menipis ?? 0),
        },
        data: {
          bisaDiretur: (daftar.bisa_diretur || []).map(mapPengingatItem),
          mendesakRetur: (daftar.mendesak_retur || []).map(mapPengingatItem),
          lewatBatasRetur: (daftar.lewat_batas_retur || []).map(mapPengingatItem),
          mendekatiKedaluwarsa: (daftar.mendekati_kedaluwarsa || []).map(mapPengingatItem),
          stokMenipis: (daftar.stok_menipis || []).map(mapPengingatItem),
        },
      };
    },

    async getHeaderNotifications() {
      const res = await apiRequest('/pengingat/notifikasi');
      return res.data || [];
    },

    // ---- Tindakan stok: retur, buang, prioritas jual ----
    async catatReturBatch(items = [], catatan = '') {
      const list = Array.isArray(items) ? items : [items];
      const payload = {
        items: list.map((entry) => {
          if (typeof entry === 'object' && entry !== null) {
            return {
              batch_id: String(entry.batchId ?? entry.batch_id ?? entry.id),
              ...(entry.jumlahRetur !== undefined ? { jumlah_retur: Number(entry.jumlahRetur) } : {}),
              ...(entry.catatan ? { catatan: entry.catatan } : {}),
            };
          }
          return { batch_id: String(entry) };
        }),
        catatan: catatan || '',
      };
      const res = await apiRequest('/retur', { method: 'POST', body: payload });
      return {
        sukses: true,
        count: res.data?.jumlah_diproses ?? 0,
        returnLogs: res.data?.retur || [],
      };
    },

    async catatDibuangBatch(batchId, jumlahDibuang, alasan = 'Obat kedaluwarsa / lewat batas retur') {
      const body = { alasan };
      if (jumlahDibuang !== undefined && jumlahDibuang !== null && jumlahDibuang !== '') {
        body.jumlah_dibuang = Number(jumlahDibuang);
      }
      const res = await apiRequest(`/batches/${encodeURIComponent(batchId)}/buang`, {
        method: 'POST',
        body,
      });
      return { sukses: true, data: res.data };
    },

    async tandaiPrioritasJual(batchId, jumlahTerjual = 0, catatan = '') {
      const body = {
        jumlah_terjual: Number(jumlahTerjual) || 0,
        catatan: catatan || '',
      };
      const res = await apiRequest(`/batches/${encodeURIComponent(batchId)}/prioritas-jual`, {
        method: 'PATCH',
        body,
      });
      return { sukses: true, data: res.data };
    },

    async getRiwayatRetur() {
      const res = await apiRequest('/retur');
      return (res.data || []).map((r) => ({
        ...r,
        petugas: sanitizeActorName(r.petugas),
        nilai_retur: Number(r.nilai_retur ?? 0),
        jumlah_diretur: Number(r.jumlah_diretur ?? 0),
        tanggal: formatTanggalLog(r.tanggal),
      }));
    },

    async getRiwayatDibuang() {
      const res = await apiRequest('/pembuangan');
      return (res.data || []).map((r) => ({
        ...r,
        petugas: sanitizeActorName(r.petugas),
        nilai_dibuang: Number(r.nilai_dibuang ?? 0),
        jumlah_dibuang: Number(r.jumlah_dibuang ?? 0),
        tanggal: formatTanggalLog(r.tanggal),
      }));
    },

    // ---- Penyesuaian stok (opname) ----
    async simpanPenyesuaianStok(batchId, jumlahSesudah, alasan) {
      const res = await apiRequest('/penyesuaian-stok', {
        method: 'POST',
        body: {
          batch_id: String(batchId),
          jumlah_sesudah: Number(jumlahSesudah),
          alasan: alasan || 'Penyesuaian cek fisik',
        },
      });
      return { sukses: true, data: res.data };
    },

    async terapkanOpnameMassal(items = [], alasan = 'Impor opname / migrasi stok awal') {
      const payload = {
        items: (items || []).map((it) => ({
          ...(it.batch_id ? { batch_id: String(it.batch_id) } : {}),
          ...(it.nomor_batch ? { nomor_batch: String(it.nomor_batch) } : {}),
          ...(it.nama_obat ? { nama_obat: String(it.nama_obat) } : {}),
          ...(it.obat_id !== undefined && it.obat_id !== null && String(it.obat_id).trim() !== ''
            ? { obat_id: it.obat_id }
            : {}),
          ...(it.distributor_id && /^D\d{2,}$/.test(String(it.distributor_id))
            ? { distributor_id: String(it.distributor_id) }
            : {}),
          ...(it.tanggal_kedaluwarsa ? { tanggal_kedaluwarsa: String(it.tanggal_kedaluwarsa).slice(0, 10) } : {}),
          ...(it.tanggal_masuk ? { tanggal_masuk: String(it.tanggal_masuk).slice(0, 10) } : {}),
          ...(it.harga_beli_satuan !== undefined && Number.isFinite(Number(it.harga_beli_satuan))
            ? { harga_beli_satuan: Number(it.harga_beli_satuan) }
            : {}),
          ...(it.satuan ? { satuan: String(it.satuan) } : {}),
          ...(it.kategori ? { kategori: String(it.kategori) } : {}),
          jumlah_sesudah: Math.max(0, Number(it.jumlah ?? it.jumlah_sesudah ?? 0)),
          ...(it.alasan ? { alasan: it.alasan } : {}),
        })),
        alasan,
      };
      const res = await apiRequest('/penyesuaian-stok/massal', { method: 'POST', body: payload });
      return {
        sukses: true,
        updatedCount: res.data?.jumlah_diperbarui ?? res.data?.jumlah_berhasil ?? 0,
        createdCount: res.data?.jumlah_dibuat ?? 0,
        failedCount: res.data?.jumlah_gagal ?? 0,
        total: res.data?.total_baris ?? items.length,
        detail: res.data,
      };
    },

    // ---- Riwayat barang keluar (transaksi_keluar, baca-saja, data simulasi historis) ----
    async getTransaksiKeluar({ batch_id, search, kategori, jenis, dari, sampai, sort_by = 'tanggal', sort_dir = 'desc', page = 1, limit = 50 } = {}) {
      const serializeMulti = (v) => {
        if (Array.isArray(v)) {
          const clean = v.map((x) => String(x || '').trim()).filter((x) => x && x !== 'semua');
          return clean.length > 0 ? clean.join(',') : undefined;
        }
        return v && v !== 'semua' ? String(v) : undefined;
      };
      const res = await apiRequest('/transaksi-keluar', {
        query: {
          batch_id: batch_id || undefined,
          search: search || undefined,
          kategori: serializeMulti(kategori),
          jenis: serializeMulti(jenis),
          dari: dari || undefined,
          sampai: sampai || undefined,
          sort_by: sort_by || undefined,
          sort_dir: sort_dir || undefined,
          page,
          limit,
        },
      });
      return {
        data: res.data || [],
        sumber_data: res.sumber_data || 'simulasi_historis',
        ringkasan: res.ringkasan || {
          total_transaksi: 0,
          total_unit: 0,
          per_jenis: { umum: 0, resep: 0, retur: 0, kedaluwarsa: 0 },
          periode: { dari: null, sampai: null },
          daftar_kategori: [],
        },
        meta: res.meta || { total: 0, page: 1, limit, total_pages: 1 },
      };
    },

    async getBatchTransaksiKeluar(batchId, { kategori, jenis, sort_by = 'tanggal', sort_dir = 'desc', page = 1, limit = 25 } = {}) {
      const serializeMulti = (v) => {
        if (Array.isArray(v)) {
          const clean = v.map((x) => String(x || '').trim()).filter((x) => x && x !== 'semua');
          return clean.length > 0 ? clean.join(',') : undefined;
        }
        return v && v !== 'semua' ? String(v) : undefined;
      };
      const res = await apiRequest(`/batches/${encodeURIComponent(String(batchId))}/transaksi-keluar`, {
        query: {
          kategori: serializeMulti(kategori),
          jenis: serializeMulti(jenis),
          sort_by: sort_by || undefined,
          sort_dir: sort_dir || undefined,
          page,
          limit,
        },
      });
      return {
        data: res.data || [],
        sumber_data: res.sumber_data || 'simulasi_historis',
        batch: res.batch || null,
        rekonsiliasi: res.rekonsiliasi || null,
        ringkasan: res.ringkasan || {
          total_transaksi: 0,
          total_unit: 0,
          per_jenis: { umum: 0, resep: 0, retur: 0, kedaluwarsa: 0 },
          periode: { dari: null, sampai: null },
        },
        meta: res.meta || { total: 0, page: 1, limit, total_pages: 1 },
      };
    },

    async getRiwayatPenyesuaian() {
      const res = await apiRequest('/penyesuaian-stok', { query: { limit: 200 } });
      return (res.data || []).map((log) => ({
        ...log,
        petugas: sanitizeActorName(log.petugas),
        nomor_batch: log.nomor_batch ?? '',
        tanggal: formatTanggalLog(log.tanggal),
      }));
    },

    // ---- Dashboard analitik bulanan ----
    async getDashboardAnalytics(bulan, opts = {}) {
      const res = await apiRequest('/dashboard/analitik', {
        query: { bulan },
        forceRefresh: Boolean(opts?.forceRefresh),
      });
      return res.data;
    },

    // ---- Catatan harian kalender ----
    async getCalendarNotes(params = {}) {
      const res = await apiRequest('/kalender/catatan', { query: params });
      return (res.data || []).map(mapCalendarNoteFromApi);
    },

    async createCalendarNote({ date, text, category = 'merah', done = false }) {
      const res = await apiRequest('/kalender/catatan', {
        method: 'POST',
        body: {
          tanggal: date,
          teks: text,
          kategori: category,
          selesai: Boolean(done),
        },
      });
      return { sukses: true, data: mapCalendarNoteFromApi(res.data) };
    },

    async updateCalendarNote(id, patch = {}) {
      const body = {};
      if (patch.date !== undefined) body.tanggal = patch.date;
      if (patch.text !== undefined) body.teks = patch.text;
      if (patch.category !== undefined) body.kategori = patch.category;
      if (patch.done !== undefined) body.selesai = Boolean(patch.done);
      const res = await apiRequest(`/kalender/catatan/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body,
      });
      return { sukses: true, data: mapCalendarNoteFromApi(res.data) };
    },

    async deleteCalendarNote(id) {
      const res = await apiRequest(`/kalender/catatan/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      return { sukses: true, data: res.data };
    },

    // ---- Pengaturan operasional & profil/kategori/SOP ----
    async getSettings() {
      const res = await apiRequest('/pengaturan');
      return { ...INITIAL_SETTINGS, ...(res.data || {}) };
    },

    async updateSettings(newSettings) {
      const payload = {};
      if (newSettings.tanggal_acuan !== undefined) payload.tanggal_acuan = newSettings.tanggal_acuan;
      if (newSettings.stok_minimum_default !== undefined) payload.stok_minimum_default = Number(newSettings.stok_minimum_default);
      if (newSettings.batas_kedaluwarsa_warning_hari !== undefined) payload.batas_kedaluwarsa_warning_hari = Number(newSettings.batas_kedaluwarsa_warning_hari);
      if (newSettings.batas_retur_warning_hari !== undefined) payload.batas_retur_warning_hari = Number(newSettings.batas_retur_warning_hari);
      const res = await apiRequest('/pengaturan', { method: 'PUT', body: payload });
      return { sukses: true, data: res.data, meta: res.meta };
    },

    async updateAturanDistributor(distributorId, bulanBaru, keterangan = null) {
      const res = await apiRequest(`/pengaturan/aturan-retur/${encodeURIComponent(distributorId)}`, {
        method: 'PUT',
        body: {
          bulan_sebelum_kedaluwarsa: Number(bulanBaru),
          ...(keterangan !== null ? { keterangan } : {}),
        },
      });
      await this.getDistributors({ forceRefresh: true }).catch(() => null);
      return { sukses: true, data: res.data, pesan: res.pesan };
    },

    async getProfile() {
      const res = await apiRequest('/pengaturan/profil');
      const data = res.data || {};
      return {
        ...DEFAULT_PROFILE,
        ...data,
        pimpinan: sanitizeActorName(data.pimpinan || DEFAULT_PROFILE.pimpinan),
      };
    },

    async updateProfile(nextProfile) {
      const { nib: _omit, ...cleaned } = nextProfile || {};
      const merged = {
        ...DEFAULT_PROFILE,
        ...cleaned,
        pimpinan: sanitizeActorName(cleaned.pimpinan || DEFAULT_PROFILE.pimpinan),
      };
      const res = await apiRequest('/pengaturan/profil', { method: 'PUT', body: merged });
      const data = res.data || {};
      return {
        sukses: true,
        data: {
          ...DEFAULT_PROFILE,
          ...data,
          pimpinan: sanitizeActorName(data.pimpinan || DEFAULT_PROFILE.pimpinan),
        },
      };
    },

    async getKategoriList() {
      const res = await apiRequest('/pengaturan/kategori');
      return Array.isArray(res.data) && res.data.length > 0 ? res.data : DEFAULT_KATEGORI;
    },

    async saveKategoriList(nextList) {
      const res = await apiRequest('/pengaturan/kategori', { method: 'PUT', body: nextList });
      return { sukses: true, data: res.data };
    },

    async getSopSteps() {
      const res = await apiRequest('/pengaturan/sop');
      return Array.isArray(res.data) && res.data.length > 0 ? res.data : DEFAULT_SOP_STEPS;
    },

    async saveSopSteps(steps) {
      const res = await apiRequest('/pengaturan/sop', { method: 'PUT', body: steps });
      return { sukses: true, data: res.data };
    },

    async getRackConfig() {
      const res = await apiRequest('/pengaturan/rak');
      return res.data || null;
    },

    async saveRackConfig({ folders, batch_map }) {
      const res = await apiRequest('/pengaturan/rak', {
        method: 'PUT',
        body: {
          folders: Array.isArray(folders) ? folders : [],
          batch_map: batch_map && typeof batch_map === 'object' ? batch_map : {},
        },
      });
      return { sukses: true, data: res.data };
    },

    async getKaryawanSettingsAccess() {
      try {
        const res = await apiRequest('/pengaturan/akses-karyawan');
        return { ...DEFAULT_KARYAWAN_SETTINGS_ACCESS, ...(res.data || {}) };
      } catch {
        return { ...DEFAULT_KARYAWAN_SETTINGS_ACCESS };
      }
    },

    async saveKaryawanSettingsAccess(nextAccess) {
      const merged = { ...DEFAULT_KARYAWAN_SETTINGS_ACCESS, ...(nextAccess || {}) };
      const res = await apiRequest('/pengaturan/akses-karyawan', {
        method: 'PUT',
        body: merged,
      });
      return {
        sukses: true,
        data: { ...DEFAULT_KARYAWAN_SETTINGS_ACCESS, ...(res.data || merged) },
      };
    },

    // ---- Hitung ulang skor risiko AI ----
    async hitungUlangRisiko(opsi = {}) {
      const res = await apiRequest('/risiko/hitung-ulang', { method: 'POST', body: opsi });
      return { sukses: true, data: res.data, pesan: res.pesan };
    },

    // ---- Cadangan data (ekspor snapshot live) ----
    async exportFullBackup() {
      const [
        profile,
        settings,
        distributors,
        kategori,
        sop_steps,
        karyawan_settings_access,
        batchesRes,
        logs,
        return_logs,
        disposal_logs,
      ] = await Promise.all([
        this.getProfile(),
        this.getSettings(),
        this.getDistributors(),
        this.getKategoriList(),
        this.getSopSteps(),
        this.getKaryawanSettingsAccess(),
        this.getBatches({ hanya_aktif: false }),
        this.getRiwayatPenyesuaian(),
        this.getRiwayatRetur(),
        this.getRiwayatDibuang(),
      ]);
      return {
        aplikasi: 'SIMAAF Apotek Asahan Farma (Supabase Live)',
        versi_skema: 2,
        dieksport_pada: new Date().toISOString(),
        data: {
          profile,
          settings,
          distributors,
          kategori,
          sop_steps,
          karyawan_settings_access,
          batches: batchesRes.data || [],
          logs,
          return_logs,
          disposal_logs,
        },
      };
    },

    async importFullBackup() {
      throw new Error('Impor cadangan penuh dinonaktifkan pada mode live Supabase demi keamanan data produksi.');
    },

    async resetDemoData() {
      throw new Error('Reset data demo hanya tersedia pada mode simulasi lokal (VITE_USE_MOCK=true).');
    },
  };
}
