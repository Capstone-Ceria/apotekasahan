// Layer layanan API SIMAAF
// Mendukung mode mock lokal (VITE_USE_MOCK=true) dan live backend Express + Supabase (VITE_USE_MOCK=false)

import {
  DISTRIBUTORS,
  INITIAL_OBAT,
  INITIAL_BATCHES,
  INITIAL_SETTINGS,
  INITIAL_STOCK_LOGS,
  SAMPLE_FAKTUR_EXTRACTION
} from './mockData';
import { buatLiveApi } from './liveApi';

export const USE_MOCK = String(import.meta.env.VITE_USE_MOCK ?? 'false').toLowerCase() === 'true';

// Helper storage lokal agar interaksi (tambah batch, ubah stok, ubah aturan) tetap tersimpan saat refresh
const STORAGE_KEYS = {
  BATCHES: 'simaaf_batches',
  SETTINGS: 'simaaf_settings',
  DISTRIBUTORS: 'simaaf_distributors',
  LOGS: 'simaaf_stock_logs',
  RETURNS: 'simaaf_return_logs',
  DISPOSALS: 'simaaf_disposal_logs',
  PROFILE: 'simaaf_profile',
  KATEGORI: 'simaaf_kategori',
  SOP: 'simaaf_sop_steps',
  KARYAWAN_SETTINGS_ACCESS: 'simaaf_karyawan_settings_access',
  CALENDAR_NOTES: 'simaaf_calendar_notes',
};

export const DEFAULT_KARYAWAN_SETTINGS_ACCESS = {
  identitas: false,
  legalitas: false,
  dokumen: false,
  operasional: false,
  rekanan: false,
  kategori: false,
  preferensi: true,
  ai: true,
  cadangan: false,
  bantuan: true,
};

export const DEFAULT_SOP_STEPS = [
  { id: 1, teks: 'Pantau daftar batch pada menu Retur sebelum tenggat H-30.' },
  { id: 2, teks: 'Pisahkan fisik kemasan utuh dari rak penjualan ke kotak karantina retur PBF.' },
  { id: 3, teks: 'Cetak formulir Dokumen BAP yang memuat nomor batch & tanda tangan APJ.' },
  { id: 4, teks: 'Hubungi PIC PBF mitra sebelum batas pengembalian bulanannya terlewati.' },
  { id: 5, teks: 'Lakukan penyesuaian di menu Opname setelah serah terima selesai.' },
];

export const DEFAULT_PROFILE = {
  nama_apotek: 'Apotek Asahan Farma',
  pimpinan: 'Pemilik Apotek',
  apoteker_pj: 'apt. Nurul Hasanah, S.Farm',
  sipa: '19930412/SIPA_1208/2022/2041',
  sia: '503/SIA/042/DPMPTSP/2021',
  alamat: 'Jl. Imam Bonjol No. 331, Kel. Kisaran Timur, Kab. Asahan, Sumatera Utara 21214',
  telepon: '(0623) 41289',
  whatsapp: '0812-6543-9870',
  email: 'apotek.asahanfarma@gmail.com',
  jam_operasional: 'Senin - Minggu: 08.00 - 22.00 WIB',
  catatan_kaki_surat: 'Obat yang diretur wajib bersegel utuh dan diverifikasi nomor batch resminya.',
  format_no_retur: 'BAP-RETUR/{YYYY}/{MM}/{INDEX}',
  tanda_tangan_apj: true,
};

export const DEFAULT_KATEGORI = [
  { id: 1, nama: 'Antibiotik (Keras)', stok_minimum: 15, masa_pantau_hari: 30, jenis: 'Keras' },
  { id: 2, nama: 'Analgesik & Antipiretik', stok_minimum: 20, masa_pantau_hari: 30, jenis: 'Bebas' },
  { id: 3, nama: 'Antasida & Obat Lambung', stok_minimum: 15, masa_pantau_hari: 45, jenis: 'Bebas Terbatas' },
  { id: 4, nama: 'Antihipertensi & Jantung', stok_minimum: 20, masa_pantau_hari: 30, jenis: 'Keras' },
  { id: 5, nama: 'Antidiabetes Oral', stok_minimum: 30, masa_pantau_hari: 30, jenis: 'Keras' },
  { id: 6, nama: 'Sirup & Tetes Anak', stok_minimum: 15, masa_pantau_hari: 45, jenis: 'Bebas Terbatas' },
  { id: 7, nama: 'Salep & Krim Topikal', stok_minimum: 10, masa_pantau_hari: 60, jenis: 'Bebas Terbatas' },
  { id: 8, nama: 'Suplemen & Vitamin', stok_minimum: 20, masa_pantau_hari: 60, jenis: 'Bebas' },
];

function getStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function setStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error('Gagal menyimpan storage:', e);
  }
}

function sanitizeActorName(name) {
  if (typeof name !== 'string' || !name.trim()) return name;
  return /anni|komisaris/i.test(name) ? 'Pemilik Apotek' : name;
}

function sanitizeLogList(list) {
  return Array.isArray(list)
    ? list.map((item) => ({
        ...item,
        petugas: sanitizeActorName(item?.petugas),
      }))
    : [];
}

// Inisialisasi data awal hanya saat mode simulasi lokal (USE_MOCK=true)
if (USE_MOCK && !localStorage.getItem(STORAGE_KEYS.BATCHES)) {
  setStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
  setStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
  setStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
  setStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS);
}

// Helper kalkulasi batas retur berdasarkan aturan distributor
export function hitungBatasRetur(tanggalKedaluwarsa, bulanAturan) {
  if (!bulanAturan || bulanAturan <= 0) return null;
  const d = new Date(tanggalKedaluwarsa);
  d.setMonth(d.getMonth() - bulanAturan);
  return d.toISOString().split('T')[0];
}

// Helper selisih hari dari tanggal acuan
export function hitungSelisihHari(targetDateStr, refDateStr) {
  if (!targetDateStr) return null;
  const target = new Date(targetDateStr);
  const ref = new Date(refDateStr);
  const diffTime = target - ref;
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

export function isBatchActive(b) {
  if (!b) return false;
  return (
    (b.jumlah_saat_ini ?? 0) > 0 &&
    b.status_retur !== 'sudah_diretur' &&
    b.status_retur !== 'dibuang' &&
    b.status_batch !== 'dibuang'
  );
}

export function normalizeBatchForDate(batch, refDate) {
  if (!batch || !isBatchActive(batch)) return batch;

  const sisaHariRetur = batch.batas_retur ? hitungSelisihHari(batch.batas_retur, refDate) : null;
  let effectiveStatusRetur = batch.status_retur;
  if (
    batch.status_retur !== 'tidak_bisa_diretur' &&
    batch.batas_retur &&
    sisaHariRetur !== null &&
    sisaHariRetur < 0
  ) {
    effectiveStatusRetur = 'lewat_batas';
  }

  const effectiveStatusRisiko =
    effectiveStatusRetur === 'lewat_batas' && batch.status_risiko === 'tinggi'
      ? 'sedang'
      : batch.status_risiko;

  if (
    effectiveStatusRetur === batch.status_retur &&
    effectiveStatusRisiko === batch.status_risiko
  ) {
    return batch;
  }

  return {
    ...batch,
    status_retur: effectiveStatusRetur,
    status_risiko: effectiveStatusRisiko,
  };
}

const mockApi = {
  // Autentikasi
  async login(email, password) {
    await new Promise((r) => setTimeout(r, 400));
    if (email === 'admin@apotek.local' && password === 'admin123') {
      const user = { id: 1, nama: 'Pemilik Apotek', email, role: 'admin' };
      localStorage.setItem('simaaf_token', 'simulasi-token-admin');
      localStorage.setItem('simaaf_user', JSON.stringify(user));
      return { sukses: true, data: user };
    }
    if (email === 'karyawan@apotek.local' && password === 'karyawan123') {
      const user = { id: 2, nama: 'Karyawan Shift Apotek', email, role: 'karyawan' };
      localStorage.setItem('simaaf_token', 'simulasi-token-karyawan');
      localStorage.setItem('simaaf_user', JSON.stringify(user));
      return { sukses: true, data: user };
    }
    throw new Error('Email atau kata sandi tidak cocok. Gunakan admin123 atau karyawan123');
  },

  getCurrentUser() {
    try {
      const raw = localStorage.getItem('simaaf_user');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed ? { ...parsed, nama: sanitizeActorName(parsed.nama) } : null;
    } catch {
      return null;
    }
  },

  logout() {
    localStorage.removeItem('simaaf_token');
    localStorage.removeItem('simaaf_user');
  },

  // Master data obat dan distributor
  async getObatList() {
    return INITIAL_OBAT;
  },

  async createObat(newObat) {
    const created = {
      id: Date.now(),
      kode_obat: `OBT${String(INITIAL_OBAT.length + 1).padStart(3, '0')}`,
      nama_obat: newObat.nama_obat || newObat.nama,
      kategori: newObat.kategori || 'Umum',
      satuan: newObat.satuan || 'strip',
      harga_beli_ref: Number(newObat.harga_beli_ref ?? 0),
      perlu_resep: Boolean(newObat.perlu_resep),
      stok_minimum: Number(newObat.stok_minimum ?? 10),
      distributor_id: newObat.distributor_id || DISTRIBUTORS[0]?.id,
    };
    return { sukses: true, data: created };
  },

  async getDistributors() {
    return getStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
  },

  // Inventori batch obat
  async getBatches(filters = {}) {
    await new Promise((r) => setTimeout(r, 200));
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    let list = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES).map((b) =>
      normalizeBatchForDate(b, settings.tanggal_acuan)
    );

    if (filters.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (b) =>
          b.nama_obat.toLowerCase().includes(q) ||
          b.nomor_batch.toLowerCase().includes(q)
      );
    }

    if (filters.distributor_id) {
      list = list.filter((b) => b.distributor_id === Number(filters.distributor_id));
    }

    if (filters.status_risiko && filters.status_risiko !== 'semua') {
      list = list.filter((b) => {
        if (filters.status_risiko === 'tinggi' && b.status_retur === 'lewat_batas') return false;
        return b.status_risiko === filters.status_risiko;
      });
    }

    if (filters.status_retur && filters.status_retur !== 'semua') {
      list = list.filter((b) => b.status_retur === filters.status_retur);
    }

    return {
      sukses: true,
      data: list,
      tanggal_acuan: settings.tanggal_acuan
    };
  },

  // Simpan batch baru (dari input faktur atau manual)
  async simpanBatchList(newItems) {
    await new Promise((r) => setTimeout(r, 500));
    const currentBatches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const distributors = getStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);

    const createdBatches = newItems.map((item, index) => {
      const dist = distributors.find((d) => d.id === Number(item.distributor_id)) || distributors[0];
      const batasRetur = hitungBatasRetur(item.tanggal_kedaluwarsa, dist.aturan_retur_bulan);
      
      // Tentukan status retur relatif terhadap tanggal acuan
      let statusRetur = 'bisa_diretur';
      if (!batasRetur) {
        statusRetur = 'tidak_bisa_diretur';
      } else if (new Date(batasRetur) < new Date(settings.tanggal_acuan)) {
        statusRetur = 'lewat_batas';
      }

      // Simulasi model risiko (berdasarkan sisa hari ke retur; lewat_batas tidak diberi status_risiko 'tinggi')
      const selisihHariRetur = hitungSelisihHari(batasRetur, settings.tanggal_acuan);
      let skorRisiko = 0.25;
      let statusRisiko = 'rendah';

      if (statusRetur === 'lewat_batas') {
        skorRisiko = 0.72;
        statusRisiko = 'sedang';
      } else if (selisihHariRetur !== null && selisihHariRetur <= 30) {
        skorRisiko = Number((0.75 + Math.random() * 0.2).toFixed(2));
        statusRisiko = 'tinggi';
      } else if (selisihHariRetur !== null && selisihHariRetur <= 60) {
        skorRisiko = Number((0.50 + Math.random() * 0.2).toFixed(2));
        statusRisiko = 'sedang';
      }

      const jumlah = Number(item.jumlah);
      const hargaBeli = Number(item.harga_beli_satuan);

      return {
        id: Date.now() + index,
        obat_id: Number(item.obat_id),
        nama_obat: item.nama_obat,
        distributor_id: dist.id,
        nama_distributor: dist.nama,
        nomor_batch: item.nomor_batch,
        tanggal_masuk: item.tanggal_masuk || settings.tanggal_acuan,
        tanggal_kedaluwarsa: item.tanggal_kedaluwarsa,
        batas_retur: batasRetur,
        jumlah_awal: jumlah,
        jumlah_saat_ini: jumlah,
        harga_beli_satuan: hargaBeli,
        nilai_total: jumlah * hargaBeli,
        skor_risiko: skorRisiko,
        status_risiko: statusRisiko,
        status_retur: statusRetur,
        keterangan: item.keterangan || 'Input via formulir faktur'
      };
    });

    const updated = [...createdBatches, ...currentBatches];
    setStorage(STORAGE_KEYS.BATCHES, updated);
    return { sukses: true, data: createdBatches };
  },

  // Ekstraksi faktur penerimaan
  async ekstrakFakturFoto(file) {
    // Simulasi latensi pemrosesan dokumen (2.5 detik)
    await new Promise((r) => setTimeout(r, 2200));
    
    // Kembalikan data ekstraksi terstruktur
    return {
      sukses: true,
      data: SAMPLE_FAKTUR_EXTRACTION,
      pesan: 'Foto faktur berhasil dipindai dan diproses.'
    };
  },

  // Pemantauan tenggat dan peringatan (4 kategori baku: Bisa Diretur, Lewat Batas Retur, Dekat ED, Stok Tipis)
  async getPengingat() {
    await new Promise((r) => setTimeout(r, 200));
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    const refDate = settings.tanggal_acuan;

    const bisaDiretur = [];
    const mendesakRetur = [];
    const lewatBatasRetur = [];
    const mendekatiKedaluwarsa = [];
    const stokMenipis = [];

    batches.forEach((b) => {
      if (!isBatchActive(b)) return;

      const normalized = normalizeBatchForDate(b, refDate);
      const sisaHariRetur = normalized.batas_retur
        ? hitungSelisihHari(normalized.batas_retur, refDate)
        : null;
      const sisaHariExp = hitungSelisihHari(normalized.tanggal_kedaluwarsa, refDate);
      const effectiveStatusRetur = normalized.status_retur;
      const normalizedBatch = {
        ...normalized,
        sisa_hari_retur: sisaHariRetur,
        sisa_hari_exp: sisaHariExp,
        sudah_kedaluwarsa: sisaHariExp !== null && sisaHariExp <= 0,
      };

      // 1. Kategori Bisa Diretur (serta subset Mendesak Retur <= warning hari)
      if (effectiveStatusRetur === 'bisa_diretur') {
        const urgensi =
          sisaHariRetur !== null && sisaHariRetur <= 15
            ? 'kritis'
            : sisaHariRetur !== null && sisaHariRetur <= settings.batas_retur_warning_hari
            ? 'waspada'
            : 'normal';
        const returItem = { ...normalizedBatch, urgensi };
        bisaDiretur.push(returItem);

        if (sisaHariRetur !== null && sisaHariRetur >= 0 && sisaHariRetur <= settings.batas_retur_warning_hari) {
          mendesakRetur.push(returItem);
        }
      }

      // 2. Kategori Lewat Batas Retur
      if (effectiveStatusRetur === 'lewat_batas') {
        lewatBatasRetur.push({
          ...normalizedBatch,
          urgensi: normalizedBatch.sudah_kedaluwarsa ? 'kritis' : 'waspada',
        });
      }

      // 3. Kategori Dekat ED
      if (sisaHariExp !== null && sisaHariExp <= settings.batas_kedaluwarsa_warning_hari) {
        mendekatiKedaluwarsa.push({
          ...normalizedBatch,
          urgensi: sisaHariExp <= 30 ? 'kritis' : 'waspada',
        });
      }

      // 4. Kategori Stok Tipis (aktif > 0 dan <= minimum)
      if (b.jumlah_saat_ini <= settings.stok_minimum_default) {
        stokMenipis.push(normalizedBatch);
      }
    });

    bisaDiretur.sort((a, b) => (a.sisa_hari_retur ?? 9999) - (b.sisa_hari_retur ?? 9999));
    mendesakRetur.sort((a, b) => (a.sisa_hari_retur ?? 9999) - (b.sisa_hari_retur ?? 9999));
    lewatBatasRetur.sort((a, b) => (a.sisa_hari_exp ?? 9999) - (b.sisa_hari_exp ?? 9999));
    mendekatiKedaluwarsa.sort((a, b) => (a.sisa_hari_exp ?? 9999) - (b.sisa_hari_exp ?? 9999));
    stokMenipis.sort((a, b) => (a.jumlah_saat_ini ?? 0) - (b.jumlah_saat_ini ?? 0));

    return {
      sukses: true,
      tanggal_acuan: refDate,
      ringkasan: {
        total_bisa_diretur: bisaDiretur.length,
        total_mendesak_retur: mendesakRetur.length,
        total_lewat_batas: lewatBatasRetur.length,
        total_mendekati_kedaluwarsa: mendekatiKedaluwarsa.length,
        total_stok_menipis: stokMenipis.length,
      },
      data: {
        bisaDiretur,
        mendesakRetur,
        lewatBatasRetur,
        mendekatiKedaluwarsa,
        stokMenipis,
      },
    };
  },

  // Pencatatan retur batch ke PBF (mengurangi stok & menandai sudah_diretur saat habis)
  async catatReturBatch(items = [], catatan = '', petugasNama = 'Petugas Apotek') {
    await new Promise((r) => setTimeout(r, 250));
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    const logs = getStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS);
    const returnLogs = getStorage(STORAGE_KEYS.RETURNS, []);
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 16);

    const normalizedItems = Array.isArray(items) ? items : [items];
    const newStockLogs = [];
    const newReturnLogs = [];
    let processedCount = 0;

    normalizedItems.forEach((entry, idx) => {
      const targetId = Number(typeof entry === 'object' ? entry.batchId ?? entry.id : entry);
      const batchIndex = batches.findIndex((b) => b.id === targetId);
      if (batchIndex === -1) return;

      const target = { ...normalizeBatchForDate(batches[batchIndex], settings.tanggal_acuan) };
      if (!isBatchActive(target) || target.status_retur === 'lewat_batas' || target.status_retur === 'tidak_bisa_diretur') {
        return;
      }

      const sebelum = target.jumlah_saat_ini ?? 0;
      const requestedQty =
        typeof entry === 'object' && entry.jumlahRetur !== undefined
          ? Number(entry.jumlahRetur)
          : sebelum;
      const qtyRetur = Math.min(sebelum, Math.max(1, Number.isFinite(requestedQty) ? requestedQty : sebelum));
      const sesudah = Math.max(0, sebelum - qtyRetur);

      target.jumlah_saat_ini = sesudah;
      target.nilai_total = sesudah * (target.harga_beli_satuan || 0);
      target.terakhir_diretur_pada = nowStr;
      if (sesudah === 0) {
        target.status_retur = 'sudah_diretur';
        target.status_risiko = 'rendah';
        target.skor_risiko = 0;
      }
      batches[batchIndex] = target;
      processedCount++;

      const alasanText = catatan?.trim()
        ? `Retur PBF: ${catatan.trim()}`
        : `Retur batch ke ${target.nama_distributor || 'PBF'}`;

      newReturnLogs.push({
        id: Date.now() + idx,
        batch_id: target.id,
        nama_obat: target.nama_obat,
        nomor_batch: target.nomor_batch,
        nama_distributor: target.nama_distributor,
        jumlah_diretur: qtyRetur,
        nilai_retur: qtyRetur * (target.harga_beli_satuan || 0),
        catatan: catatan?.trim() || 'Pengembalian batch ke distributor PBF',
        petugas: petugasNama,
        tanggal: nowStr,
      });

      newStockLogs.push({
        id: Date.now() + 100 + idx,
        batch_id: target.id,
        nama_obat: target.nama_obat,
        nomor_batch: target.nomor_batch,
        jumlah_sebelum: sebelum,
        jumlah_sesudah: sesudah,
        selisih: -qtyRetur,
        alasan: alasanText,
        petugas: petugasNama,
        tanggal: nowStr,
      });
    });

    if (processedCount === 0) {
      throw new Error('Tidak ada batch valid yang dapat dicatat returnya.');
    }

    setStorage(STORAGE_KEYS.BATCHES, batches);
    setStorage(STORAGE_KEYS.RETURNS, [...newReturnLogs, ...returnLogs]);
    setStorage(STORAGE_KEYS.LOGS, [...newStockLogs, ...logs]);

    return { sukses: true, count: processedCount, returnLogs: newReturnLogs };
  },

  // Pencatatan pembuangan / pemusnahan batch yang sudah kedaluwarsa & lewat batas retur
  async catatDibuangBatch(batchId, jumlahDibuang, alasan = 'Obat kedaluwarsa / lewat batas retur', petugasNama = 'Petugas Apotek') {
    await new Promise((r) => setTimeout(r, 250));
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const logs = getStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS);
    const disposalLogs = getStorage(STORAGE_KEYS.DISPOSALS, []);
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 16);

    const batchIndex = batches.findIndex((b) => b.id === Number(batchId));
    if (batchIndex === -1) throw new Error('Batch tidak ditemukan');

    const target = { ...batches[batchIndex] };
    const sebelum = target.jumlah_saat_ini ?? 0;
    if (sebelum <= 0) throw new Error('Stok batch sudah kosong.');

    const hasExplicitQty = jumlahDibuang !== undefined && jumlahDibuang !== null;
    const requestedQty = hasExplicitQty ? Number(jumlahDibuang) : sebelum;
    if (hasExplicitQty && (!Number.isFinite(requestedQty) || requestedQty <= 0)) {
      throw new Error('Jumlah unit dibuang harus berupa angka lebih dari 0.');
    }
    const qty = Math.min(sebelum, Math.max(1, requestedQty));
    const sesudah = Math.max(0, sebelum - qty);

    target.jumlah_saat_ini = sesudah;
    target.nilai_total = sesudah * (target.harga_beli_satuan || 0);
    target.dibuang_pada = nowStr;
    if (sesudah === 0) {
      target.status_batch = 'dibuang';
      target.status_retur = 'dibuang';
      target.status_risiko = 'rendah';
      target.skor_risiko = 0;
    }
    batches[batchIndex] = target;

    const disposalLog = {
      id: Date.now(),
      batch_id: target.id,
      nama_obat: target.nama_obat,
      nomor_batch: target.nomor_batch,
      jumlah_dibuang: qty,
      nilai_dibuang: qty * (target.harga_beli_satuan || 0),
      alasan: alasan?.trim() || 'Pemusnahan obat kedaluwarsa',
      petugas: petugasNama,
      tanggal: nowStr,
    };

    const stockLog = {
      id: Date.now() + 1,
      batch_id: target.id,
      nama_obat: target.nama_obat,
      nomor_batch: target.nomor_batch,
      jumlah_sebelum: sebelum,
      jumlah_sesudah: sesudah,
      selisih: -qty,
      alasan: `Catat Dibuang: ${alasan?.trim() || 'Obat kedaluwarsa'}`,
      petugas: petugasNama,
      tanggal: nowStr,
    };

    setStorage(STORAGE_KEYS.BATCHES, batches);
    setStorage(STORAGE_KEYS.DISPOSALS, [disposalLog, ...disposalLogs]);
    setStorage(STORAGE_KEYS.LOGS, [stockLog, ...logs]);

    return { sukses: true, data: { batch: target, log: disposalLog } };
  },

  // Menandai batch lewat batas (belum ED) sebagai Prioritas Jual & opsional mencatat unit terjual
  async tandaiPrioritasJual(batchId, jumlahTerjual = 0, catatan = '', petugasNama = 'Petugas Apotek') {
    await new Promise((r) => setTimeout(r, 200));
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const logs = getStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS);
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 16);

    const batchIndex = batches.findIndex((b) => b.id === Number(batchId));
    if (batchIndex === -1) throw new Error('Batch tidak ditemukan');

    const target = { ...batches[batchIndex] };
    const sebelum = target.jumlah_saat_ini ?? 0;
    const qtyTerjual = Math.min(sebelum, Math.max(0, Number(jumlahTerjual) || 0));
    const sesudah = Math.max(0, sebelum - qtyTerjual);

    target.prioritas_jual = true;
    target.prioritas_jual_pada = nowStr;
    if (qtyTerjual > 0) {
      target.jumlah_saat_ini = sesudah;
      target.nilai_total = sesudah * (target.harga_beli_satuan || 0);
    }
    batches[batchIndex] = target;
    setStorage(STORAGE_KEYS.BATCHES, batches);

    if (qtyTerjual > 0) {
      const stockLog = {
        id: Date.now(),
        batch_id: target.id,
        nama_obat: target.nama_obat,
        nomor_batch: target.nomor_batch,
        jumlah_sebelum: sebelum,
        jumlah_sesudah: sesudah,
        selisih: -qtyTerjual,
        alasan: catatan?.trim()
          ? `Prioritas Jual: ${catatan.trim()}`
          : 'Penjualan prioritas FEFO (lewat batas retur)',
        petugas: petugasNama,
        tanggal: nowStr,
      };
      setStorage(STORAGE_KEYS.LOGS, [stockLog, ...logs]);
    }

    return { sukses: true, data: { batch: target } };
  },

  async getRiwayatRetur() {
    return sanitizeLogList(getStorage(STORAGE_KEYS.RETURNS, []));
  },

  async getRiwayatDibuang() {
    return sanitizeLogList(getStorage(STORAGE_KEYS.DISPOSALS, []));
  },

  // Penyesuaian stok (stock opname)
  async simpanPenyesuaianStok(batchId, jumlahSesudah, alasan, petugasNama = 'Karyawan') {
    await new Promise((r) => setTimeout(r, 300));
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const logs = getStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS);

    const batchIndex = batches.findIndex((b) => b.id === Number(batchId));
    if (batchIndex === -1) throw new Error('Batch tidak ditemukan');

    const targetBatch = batches[batchIndex];
    const jumlahSebelum = targetBatch.jumlah_saat_ini;
    const selisih = jumlahSesudah - jumlahSebelum;

    targetBatch.jumlah_saat_ini = jumlahSesudah;
    targetBatch.nilai_total = jumlahSesudah * targetBatch.harga_beli_satuan;
    batches[batchIndex] = targetBatch;
    setStorage(STORAGE_KEYS.BATCHES, batches);

    const newLog = {
      id: Date.now(),
      batch_id: targetBatch.id,
      nama_obat: targetBatch.nama_obat,
      nomor_batch: targetBatch.nomor_batch,
      jumlah_sebelum: jumlahSebelum,
      jumlah_sesudah: jumlahSesudah,
      selisih,
      alasan: alasan || 'Penyesuaian cek fisik',
      petugas: petugasNama,
      tanggal: new Date().toISOString().replace('T', ' ').substring(0, 16)
    };

    const updatedLogs = [newLog, ...logs];
    setStorage(STORAGE_KEYS.LOGS, updatedLogs);

    return { sukses: true, data: { batch: targetBatch, log: newLog } };
  },

  // Terapkan hasil impor opname / migrasi stok awal secara massal (update batch lama + tambah batch baru)
  async terapkanOpnameMassal(items = [], alasan = 'Impor opname / migrasi stok awal', petugasNama = 'Petugas Apotek') {
    await new Promise((r) => setTimeout(r, 350));
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const distributors = getStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    const logs = getStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS);
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 16);

    let updatedCount = 0;
    let createdCount = 0;
    const newLogs = [];
    const createdBatches = [];

    items.forEach((item, idx) => {
      const targetQty = Math.max(0, Number(item.jumlah) || 0);
      const batchNoLower = String(item.nomor_batch || '').trim().toLowerCase();
      const existingIndex = batches.findIndex(
        (b) =>
          (batchNoLower && String(b.nomor_batch || '').trim().toLowerCase() === batchNoLower) ||
          (Number(b.obat_id) === Number(item.obat_id) &&
            String(b.nama_obat || '').toLowerCase() === String(item.nama_obat || '').toLowerCase() &&
            String(b.tanggal_kedaluwarsa || '') === String(item.tanggal_kedaluwarsa || ''))
      );

      if (existingIndex !== -1) {
        const target = { ...batches[existingIndex] };
        const sebelum = target.jumlah_saat_ini;
        target.jumlah_saat_ini = targetQty;
        target.nilai_total = targetQty * (target.harga_beli_satuan || Number(item.harga_beli_satuan) || 25000);
        batches[existingIndex] = target;
        updatedCount++;

        newLogs.push({
          id: Date.now() + idx,
          batch_id: target.id,
          nama_obat: target.nama_obat,
          nomor_batch: target.nomor_batch,
          jumlah_sebelum: sebelum,
          jumlah_sesudah: targetQty,
          selisih: targetQty - sebelum,
          alasan,
          petugas: petugasNama,
          tanggal: nowStr,
        });
      } else {
        const dist =
          distributors.find(
            (d) =>
              String(d.id) === String(item.distributor_id) ||
              (item.nama_distributor_raw &&
                d.nama.toLowerCase().includes(item.nama_distributor_raw.toLowerCase()))
          ) || distributors[0];
        const batasRetur = hitungBatasRetur(item.tanggal_kedaluwarsa, dist.aturan_retur_bulan);
        let statusRetur = 'bisa_diretur';
        if (!batasRetur) statusRetur = 'tidak_bisa_diretur';
        else if (new Date(batasRetur) < new Date(settings.tanggal_acuan)) statusRetur = 'lewat_batas';

        const selisihHariRetur = hitungSelisihHari(batasRetur, settings.tanggal_acuan);
        let skorRisiko = 0.25;
        let statusRisiko = 'rendah';
        if (statusRetur === 'lewat_batas') {
          skorRisiko = 0.72;
          statusRisiko = 'sedang';
        } else if (selisihHariRetur !== null && selisihHariRetur <= 30) {
          skorRisiko = 0.85;
          statusRisiko = 'tinggi';
        } else if (selisihHariRetur !== null && selisihHariRetur <= 60) {
          skorRisiko = 0.55;
          statusRisiko = 'sedang';
        }

        const hargaBeli = Number(item.harga_beli_satuan) > 0 ? Number(item.harga_beli_satuan) : 25000;
        const created = {
          id: Date.now() + 1000 + idx,
          obat_id: Number(item.obat_id) || Date.now() + idx,
          nama_obat: item.nama_obat,
          distributor_id: dist.id,
          nama_distributor: dist.nama,
          nomor_batch: item.nomor_batch || `OPN-${idx + 1}`,
          tanggal_masuk: settings.tanggal_acuan,
          tanggal_kedaluwarsa: item.tanggal_kedaluwarsa || '2027-06-30',
          batas_retur: batasRetur,
          jumlah_awal: targetQty,
          jumlah_saat_ini: targetQty,
          harga_beli_satuan: hargaBeli,
          nilai_total: targetQty * hargaBeli,
          skor_risiko: skorRisiko,
          status_risiko: statusRisiko,
          status_retur: statusRetur,
          keterangan: alasan,
        };
        createdBatches.push(created);
        createdCount++;

        newLogs.push({
          id: Date.now() + 2000 + idx,
          batch_id: created.id,
          nama_obat: created.nama_obat,
          nomor_batch: created.nomor_batch,
          jumlah_sebelum: 0,
          jumlah_sesudah: targetQty,
          selisih: targetQty,
          alasan: `${alasan} (Batch Baru)`,
          petugas: petugasNama,
          tanggal: nowStr,
        });
      }
    });

    const finalBatches = [...createdBatches, ...batches];
    setStorage(STORAGE_KEYS.BATCHES, finalBatches);
    setStorage(STORAGE_KEYS.LOGS, [...newLogs, ...logs]);

    return {
      sukses: true,
      updatedCount,
      createdCount,
      total: updatedCount + createdCount,
    };
  },

  async getRiwayatPenyesuaian() {
    return sanitizeLogList(getStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS));
  },

  // Analitik bulanan dashboard
  async getDashboardAnalytics(bulan) {
    await new Promise((r) => setTimeout(r, 150));
    const [tahun, nomorBulan] = bulan.split('-').map(Number);
    const awalBulan = `${bulan}-01`;
    const akhirBulan = new Date(Date.UTC(tahun, nomorBulan, 1)).toISOString().slice(0, 10);
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const activeBatches = batches.filter(isBatchActive);
    const hargaObat = new Map(INITIAL_OBAT.map((obat) => [
      String(obat.id),
      Number(obat.harga_beli_ref ?? obat.harga_jual),
    ]));
    // Sama dengan backend: harga beli batch, fallback ke harga acuan obat
    const hargaBatch = (batch) => {
      const hargaBeli = batch.harga_beli_satuan;
      if (hargaBeli !== null && hargaBeli !== undefined && hargaBeli !== '' && Number.isFinite(Number(hargaBeli))) {
        return Number(hargaBeli);
      }
      return hargaObat.get(String(batch.obat_id));
    };
    const nilaiStok = (list) => {
      const values = list.map((batch) => {
        const jumlah = Number(batch.jumlah_saat_ini || 0);
        const harga = hargaBatch(batch);
        if (jumlah > 0 && !Number.isFinite(harga)) return null;
        return jumlah * (harga || 0);
      });
      return values.includes(null) ? null : values.reduce((total, value) => total + value, 0);
    };
    const dalamBulan = (date) => {
      const iso = String(date || '').slice(0, 10);
      return iso >= awalBulan && iso < akhirBulan;
    };
    const riskBatches = activeBatches.filter((batch) =>
      Number(batch.jumlah_saat_ini) > 0 &&
      dalamBulan(batch.tanggal_kedaluwarsa) &&
      (batch.status_risiko === 'tinggi' || batch.status_retur === 'lewat_batas')
    );
    const penjualanPerBulan = new Map();
    for (let offset = 11; offset >= 0; offset -= 1) {
      const tanggalBulan = new Date(Date.UTC(tahun, nomorBulan - 1 - offset, 1));
      const tahunBulan = tanggalBulan.getUTCFullYear();
      const angkaBulan = String(tanggalBulan.getUTCMonth() + 1).padStart(2, '0');
      penjualanPerBulan.set(`${tahunBulan}-${angkaBulan}`, 0);
    }
    const penjualan_12_bulan = [...penjualanPerBulan.entries()].map(([periode, total_penjualan]) => ({
      bulan: periode,
      total_penjualan,
    }));
    const hitunganStatusRisiko = new Map();
    for (const batch of activeBatches) {
      const status = String(batch.status_risiko || '').trim() || 'belum_tersedia';
      hitunganStatusRisiko.set(status, (hitunganStatusRisiko.get(status) || 0) + 1);
    }
    const totalBatch = activeBatches.length;
    const distribusi_status_risiko = [...hitunganStatusRisiko.entries()]
      .map(([status_risiko, jumlah_batch]) => ({
        status_risiko,
        jumlah_batch,
        persentase: totalBatch ? Number(((jumlah_batch / totalBatch) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.jumlah_batch - a.jumlah_batch || a.status_risiko.localeCompare(b.status_risiko));
    const expiredBatches = activeBatches.filter((batch) =>
      Number(batch.jumlah_saat_ini) > 0 &&
      dalamBulan(batch.tanggal_kedaluwarsa) &&
      (!batch.batas_retur || ['lewat_batas', 'tidak_bisa_diretur'].includes(batch.status_retur))
    );

    return {
      bulan,
      nilai_persediaan_aktif: nilaiStok(activeBatches),
      jumlah_batch_berisiko: riskBatches.length,
      nilai_stok_berisiko: nilaiStok(riskBatches),
      nilai_stok_kedaluwarsa: nilaiStok(expiredBatches),
      omzet_penjualan: null,
      penjualan_per_kategori: [],
      penjualan_12_bulan,
      distribusi_status_risiko,
    };
  },

  async getCalendarNotes(params = {}) {
    const saved = getStorage(STORAGE_KEYS.CALENDAR_NOTES, []);
    let list = Array.isArray(saved) ? saved : [];
    if (params.tanggal) list = list.filter((n) => n.date === params.tanggal);
    if (params.kategori) list = list.filter((n) => n.category === params.kategori);
    return list;
  },

  async createCalendarNote({ date, text, category = 'merah', done = false }) {
    const saved = getStorage(STORAGE_KEYS.CALENDAR_NOTES, []);
    const list = Array.isArray(saved) ? saved : [];
    const note = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date,
      text: String(text || '').trim(),
      category,
      done: Boolean(done),
      petugas: 'Petugas Apotek',
      userId: mockApi.getCurrentUser()?.id ?? null,
      createdAt: new Date().toISOString(),
    };
    const next = [note, ...list];
    setStorage(STORAGE_KEYS.CALENDAR_NOTES, next);
    return { sukses: true, data: note };
  },

  async updateCalendarNote(id, patch = {}) {
    const saved = getStorage(STORAGE_KEYS.CALENDAR_NOTES, []);
    const list = Array.isArray(saved) ? saved : [];
    let updated = null;
    const next = list.map((n) => {
      if (String(n.id) !== String(id)) return n;
      updated = {
        ...n,
        ...(patch.date !== undefined ? { date: patch.date } : {}),
        ...(patch.text !== undefined ? { text: patch.text } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.done !== undefined ? { done: Boolean(patch.done) } : {}),
        updatedAt: new Date().toISOString(),
      };
      return updated;
    });
    setStorage(STORAGE_KEYS.CALENDAR_NOTES, next);
    return { sukses: true, data: updated };
  },

  async deleteCalendarNote(id) {
    const saved = getStorage(STORAGE_KEYS.CALENDAR_NOTES, []);
    const list = Array.isArray(saved) ? saved : [];
    setStorage(
      STORAGE_KEYS.CALENDAR_NOTES,
      list.filter((n) => String(n.id) !== String(id))
    );
    return { sukses: true, data: { id, terhapus: true } };
  },

  // Pengaturan operasional
  async getSettings() {
    return getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
  },

  async updateSettings(newSettings) {
    setStorage(STORAGE_KEYS.SETTINGS, newSettings);
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const refDate = newSettings?.tanggal_acuan || INITIAL_SETTINGS.tanggal_acuan;

    const updatedBatches = batches.map((b) => {
      if (!isBatchActive(b)) return b;
      const next = { ...b };
      if (next.status_retur !== 'tidak_bisa_diretur' && next.batas_retur) {
        const sisaHariRetur = hitungSelisihHari(next.batas_retur, refDate);
        next.status_retur = sisaHariRetur !== null && sisaHariRetur < 0 ? 'lewat_batas' : 'bisa_diretur';
      }
      return normalizeBatchForDate(next, refDate);
    });
    setStorage(STORAGE_KEYS.BATCHES, updatedBatches);
    return { sukses: true, data: newSettings };
  },

  async updateAturanDistributor(distributorId, bulanBaru) {
    const distributors = getStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
    const dIndex = distributors.findIndex((d) => d.id === Number(distributorId));
    if (dIndex === -1) throw new Error('Distributor tidak ditemukan');

    distributors[dIndex].aturan_retur_bulan = Number(bulanBaru);
    setStorage(STORAGE_KEYS.DISTRIBUTORS, distributors);

    // Hitung ulang semua batas retur batch milik distributor ini
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);

    batches.forEach((b) => {
      if (b.distributor_id === Number(distributorId) && isBatchActive(b)) {
        b.batas_retur = hitungBatasRetur(b.tanggal_kedaluwarsa, bulanBaru);
        if (!b.batas_retur) {
          b.status_retur = 'tidak_bisa_diretur';
        } else if (new Date(b.batas_retur) < new Date(settings.tanggal_acuan)) {
          b.status_retur = 'lewat_batas';
          if (b.status_risiko === 'tinggi') b.status_risiko = 'sedang';
        } else {
          b.status_retur = 'bisa_diretur';
        }
      }
    });

    setStorage(STORAGE_KEYS.BATCHES, batches);
    return { sukses: true, data: distributors[dIndex] };
  },

  // Kelola profil sarana apotek & kategori secara persisten di browser
  async getProfile() {
    const stored = getStorage(STORAGE_KEYS.PROFILE, {});
    const { nib: _omit, ...cleaned } = stored || {};
    const merged = { ...DEFAULT_PROFILE, ...cleaned };
    return { ...merged, pimpinan: sanitizeActorName(merged.pimpinan) };
  },

  async updateProfile(nextProfile) {
    const { nib: _omit, ...cleaned } = nextProfile || {};
    const merged = { ...DEFAULT_PROFILE, ...cleaned };
    setStorage(STORAGE_KEYS.PROFILE, merged);
    return { sukses: true, data: merged };
  },

  async getKategoriList() {
    return getStorage(STORAGE_KEYS.KATEGORI, DEFAULT_KATEGORI);
  },

  async saveKategoriList(nextList) {
    setStorage(STORAGE_KEYS.KATEGORI, nextList);
    return { sukses: true, data: nextList };
  },

  async getSopSteps() {
    return getStorage(STORAGE_KEYS.SOP, DEFAULT_SOP_STEPS);
  },

  async saveSopSteps(steps) {
    setStorage(STORAGE_KEYS.SOP, steps);
    return { sukses: true, data: steps };
  },

  async getKaryawanSettingsAccess() {
    const stored = getStorage(STORAGE_KEYS.KARYAWAN_SETTINGS_ACCESS, {});
    return { ...DEFAULT_KARYAWAN_SETTINGS_ACCESS, ...(stored || {}) };
  },

  async saveKaryawanSettingsAccess(nextAccess) {
    const merged = { ...DEFAULT_KARYAWAN_SETTINGS_ACCESS, ...(nextAccess || {}) };
    setStorage(STORAGE_KEYS.KARYAWAN_SETTINGS_ACCESS, merged);
    return { sukses: true, data: merged };
  },

  async getRackConfig() {
    const folders = getStorage('simaaf_rack_folders', null);
    const batchMap = getStorage('simaaf_batch_folder_map', null);
    if (!Array.isArray(folders) && !batchMap) return null;
    return {
      folders: Array.isArray(folders) ? folders : [],
      batch_map: batchMap && typeof batchMap === 'object' ? batchMap : {},
    };
  },

  async saveRackConfig({ folders, batch_map }) {
    setStorage('simaaf_rack_folders', Array.isArray(folders) ? folders : []);
    setStorage('simaaf_batch_folder_map', batch_map && typeof batch_map === 'object' ? batch_map : {});
    return { sukses: true, data: { folders, batch_map } };
  },

  // Daftar notifikasi aktif untuk ikon lonceng pada Header
  async getHeaderNotifications() {
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    const refDate = settings.tanggal_acuan;
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES)
      .filter(isBatchActive)
      .map((b) => normalizeBatchForDate(b, refDate));
    const alerts = [];

    batches.forEach((b) => {
      if (b.status_retur === 'lewat_batas') {
        alerts.push({
          id: `exp-ret-${b.id}`,
          type: 'lewat_batas',
          tone: 'rose',
          title: 'Batas Retur Terlewat',
          nama_obat: b.nama_obat,
          nomor_batch: b.nomor_batch,
          detail: `${b.nama_distributor} • Batas ${b.batas_retur}`,
          targetPage: 'pengingat',
        });
        return;
      }
      if (b.batas_retur) {
        const sisaHari = hitungSelisihHari(b.batas_retur, refDate);
        if (sisaHari !== null && sisaHari >= 0 && sisaHari <= settings.batas_retur_warning_hari) {
          alerts.push({
            id: `warn-ret-${b.id}`,
            type: 'wajib_retur',
            tone: 'amber',
            title: sisaHari === 0 ? 'Batas Retur Hari Ini' : `Retur Sisa ${sisaHari} Hari`,
            nama_obat: b.nama_obat,
            nomor_batch: b.nomor_batch,
            detail: `${b.nama_distributor} • ${b.jumlah_saat_ini} unit`,
            targetPage: 'pengingat',
          });
          return;
        }
      }
      if (b.jumlah_saat_ini <= settings.stok_minimum_default) {
        alerts.push({
          id: `low-${b.id}`,
          type: 'stok_tipis',
          tone: 'teal',
          title: `Stok Tipis (${b.jumlah_saat_ini} unit)`,
          nama_obat: b.nama_obat,
          nomor_batch: b.nomor_batch,
          detail: `${b.nama_distributor}`,
          targetPage: 'pengingat',
        });
      }
    });

    return alerts;
  },

  async addDistributor(newPbf) {
    const distributors = getStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
    const updated = [...distributors, newPbf];
    setStorage(STORAGE_KEYS.DISTRIBUTORS, updated);
    return { sukses: true, data: updated };
  },

  async deleteDistributor(id) {
    const distributors = getStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
    const updated = distributors.filter((d) => d.id !== Number(id));
    setStorage(STORAGE_KEYS.DISTRIBUTORS, updated);
    return { sukses: true, data: updated };
  },

  // Cadangan dan pemulihan data lokal
  async exportFullBackup() {
    const storedProfile = getStorage(STORAGE_KEYS.PROFILE, {});
    const { nib: _omit, ...cleanedProfile } = storedProfile || {};
    return {
      aplikasi: 'SIMAAF Apotek Asahan Farma',
      versi_skema: 1,
      dieksport_pada: new Date().toISOString(),
      data: {
        profile: { ...DEFAULT_PROFILE, ...cleanedProfile },
        settings: getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS),
        distributors: getStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS),
        kategori: getStorage(STORAGE_KEYS.KATEGORI, DEFAULT_KATEGORI),
        sop_steps: getStorage(STORAGE_KEYS.SOP, DEFAULT_SOP_STEPS),
        karyawan_settings_access: {
          ...DEFAULT_KARYAWAN_SETTINGS_ACCESS,
          ...getStorage(STORAGE_KEYS.KARYAWAN_SETTINGS_ACCESS, {}),
        },
        batches: getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES),
        logs: getStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS),
        return_logs: getStorage(STORAGE_KEYS.RETURNS, []),
        disposal_logs: getStorage(STORAGE_KEYS.DISPOSALS, []),
        default_page: localStorage.getItem('simaaf_default_page') || 'dashboard',
        privacy_mode: localStorage.getItem('simaaf_privacy_mode') === 'true',
      },
    };
  },

  async importFullBackup(backupJson) {
    const payload = backupJson?.data || backupJson;
    if (!payload || !Array.isArray(payload.batches) || !Array.isArray(payload.distributors)) {
      throw new Error('Format berkas cadangan tidak valid atau rusak.');
    }
    setStorage(STORAGE_KEYS.BATCHES, payload.batches);
    setStorage(STORAGE_KEYS.DISTRIBUTORS, payload.distributors);
    if (payload.settings) setStorage(STORAGE_KEYS.SETTINGS, payload.settings);
    if (payload.profile) {
      const { nib: _omit, ...cleanedProfile } = payload.profile;
      setStorage(STORAGE_KEYS.PROFILE, cleanedProfile);
    }
    if (Array.isArray(payload.kategori)) setStorage(STORAGE_KEYS.KATEGORI, payload.kategori);
    if (Array.isArray(payload.sop_steps)) setStorage(STORAGE_KEYS.SOP, payload.sop_steps);
    if (payload.karyawan_settings_access && typeof payload.karyawan_settings_access === 'object') {
      setStorage(STORAGE_KEYS.KARYAWAN_SETTINGS_ACCESS, {
        ...DEFAULT_KARYAWAN_SETTINGS_ACCESS,
        ...payload.karyawan_settings_access,
      });
    }
    if (Array.isArray(payload.logs)) setStorage(STORAGE_KEYS.LOGS, payload.logs);
    if (Array.isArray(payload.return_logs)) setStorage(STORAGE_KEYS.RETURNS, payload.return_logs);
    if (Array.isArray(payload.disposal_logs)) setStorage(STORAGE_KEYS.DISPOSALS, payload.disposal_logs);
    if (payload.default_page) localStorage.setItem('simaaf_default_page', payload.default_page);
    if (typeof payload.privacy_mode === 'boolean') {
      localStorage.setItem('simaaf_privacy_mode', String(payload.privacy_mode));
    }
    return { sukses: true, jumlah_batch: payload.batches.length };
  },

  async getTransaksiKeluar({ batch_id, search, kategori = 'semua', jenis = 'semua', dari, sampai, sort_by = 'tanggal', sort_dir = 'desc', page = 1, limit = 50 } = {}) {
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const derived = [];
    batches.forEach((b, idx) => {
      const keluar = Math.max(0, Number(b.jumlah_awal || 0) - Number(b.jumlah_saat_ini || 0));
      if (keluar <= 0) return;
      const tgl = b.tanggal_masuk || '2026-10-15';
      const jenisItem = b.status_retur === 'sudah_diretur' ? 'retur' : idx % 3 === 0 ? 'resep' : 'umum';
      derived.push({
        transaksi_id: idx + 1,
        id: idx + 1,
        tanggal: String(tgl).slice(0, 10),
        batch_id: String(b.id),
        nomor_batch: b.nomor_batch || '-',
        obat_id: b.obat_id,
        nama_obat: b.nama_obat || '-',
        kategori: b.kategori || 'Umum',
        satuan: b.satuan || 'unit',
        distributor_id: b.distributor_id,
        nama_distributor: b.nama_distributor || '-',
        jumlah: keluar,
        jenis: jenisItem,
      });
    });

    const toSet = (v, lower = false) => {
      if (!v) return new Set();
      const arr = Array.isArray(v) ? v : String(v).split(',');
      return new Set(
        arr
          .map((x) => (lower ? String(x).trim().toLowerCase() : String(x).trim()))
          .filter((x) => x && x.toLowerCase() !== 'semua')
      );
    };
    const q = search ? String(search).trim().toLowerCase() : '';
    const katSet = toSet(kategori, false);
    const jenisSet = toSet(jenis, true);
    const mult = String(sort_dir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
    const filtered = derived
      .filter((r) => {
        if (batch_id && String(r.batch_id) !== String(batch_id)) return false;
        if (katSet.size > 0 && !katSet.has(r.kategori)) return false;
        if (jenisSet.size > 0 && !jenisSet.has(String(r.jenis || '').toLowerCase())) return false;
        if (dari && r.tanggal < dari) return false;
        if (sampai && r.tanggal > sampai) return false;
        if (q && !`${r.nama_obat} ${r.kategori} ${r.nomor_batch} ${r.batch_id}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sort_by === 'transaksi_id') diff = a.transaksi_id - b.transaksi_id;
        else if (sort_by === 'jumlah') diff = a.jumlah - b.jumlah;
        else if (sort_by === 'batch_id') diff = String(a.batch_id).localeCompare(String(b.batch_id));
        else if (sort_by === 'nama_obat') diff = String(a.nama_obat).localeCompare(String(b.nama_obat));
        else if (sort_by === 'kategori') diff = String(a.kategori).localeCompare(String(b.kategori));
        else if (sort_by === 'jenis') diff = String(a.jenis).localeCompare(String(b.jenis));
        else diff = String(a.tanggal).localeCompare(String(b.tanggal));
        return (diff !== 0 ? diff : a.transaksi_id - b.transaksi_id) * mult;
      });

    const perJenis = { umum: 0, resep: 0, retur: 0, kedaluwarsa: 0 };
    let totalUnit = 0;
    filtered.forEach((r) => {
      totalUnit += r.jumlah;
      if (perJenis[r.jenis] !== undefined) perJenis[r.jenis] += r.jumlah;
    });

    const daftarKategori = Array.from(new Set(batches.map((b) => b.kategori || 'Umum'))).sort((a, b) =>
      a.localeCompare(b)
    );

    const lim = Math.min(200, Math.max(1, Number(limit) || 50));
    const pg = Math.max(1, Number(page) || 1);
    const offset = (pg - 1) * lim;
    return {
      data: filtered.slice(offset, offset + lim),
      sumber_data: 'simulasi_historis',
      ringkasan: {
        total_transaksi: filtered.length,
        total_unit: totalUnit,
        per_jenis: perJenis,
        periode: { dari: '2025-11-01', sampai: '2026-10-31' },
        daftar_kategori: daftarKategori,
      },
      meta: {
        total: filtered.length,
        page: pg,
        limit: lim,
        total_pages: Math.max(1, Math.ceil(filtered.length / lim)),
      },
    };
  },

  async getBatchTransaksiKeluar(batchId, { kategori = 'semua', jenis = 'semua', sort_by = 'tanggal', sort_dir = 'desc', page = 1, limit = 25 } = {}) {
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const batch = batches.find((b) => String(b.id) === String(batchId));
    const res = await this.getTransaksiKeluar({ batch_id: batchId, kategori, jenis, sort_by, sort_dir, page, limit });
    const jumlahAwal = Number(batch?.jumlah_awal ?? 0);
    const jumlahSaatIni = Number(batch?.jumlah_saat_ini ?? 0);
    const totalKeluar = Number(res.ringkasan?.total_unit ?? 0);
    return {
      ...res,
      batch: batch
        ? { id: batch.id, nomor_batch: batch.nomor_batch, nama_obat: batch.nama_obat, satuan: batch.satuan || 'unit' }
        : null,
      rekonsiliasi: {
        jumlah_awal: jumlahAwal,
        total_keluar: totalKeluar,
        jumlah_saat_ini: jumlahSaatIni,
        selisih_lain: jumlahSaatIni - (jumlahAwal - totalKeluar),
        per_jenis: res.ringkasan.per_jenis,
      },
    };
  },

  async getCacheInfo() {
    return {
      backend: 'LocalStorage (Simulasi)',
      count: Object.keys(STORAGE_KEYS).length,
      totalBytes: 0,
      lastSyncedAt: Date.now(),
    };
  },

  async clearLocalCache() {
    return { sukses: true };
  },

  async forceRefreshAll() {
    return this.getCacheInfo();
  },

  async hitungUlangRisiko(opsi = {}) {
    await new Promise((r) => setTimeout(r, 350));
    const batches = getStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    const settings = getStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    let updated = 0;
    const next = batches.map((b) => {
      if (!isBatchActive(b)) return b;
      if (opsi?.hanya_belum_tersedia && b.status_risiko && b.status_risiko !== 'belum_tersedia') {
        return b;
      }
      updated += 1;
      return normalizeBatchForDate(b, settings.tanggal_acuan);
    });
    setStorage(STORAGE_KEYS.BATCHES, next);
    return {
      sukses: true,
      data: { total: updated, sukses: updated, fallback: 0 },
      pesan: `${updated} skor berhasil dihitung ulang.`,
    };
  },

  async resetDemoData() {
    setStorage(STORAGE_KEYS.BATCHES, INITIAL_BATCHES);
    setStorage(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    setStorage(STORAGE_KEYS.DISTRIBUTORS, DISTRIBUTORS);
    setStorage(STORAGE_KEYS.LOGS, INITIAL_STOCK_LOGS);
    setStorage(STORAGE_KEYS.RETURNS, []);
    setStorage(STORAGE_KEYS.DISPOSALS, []);
    setStorage(STORAGE_KEYS.PROFILE, DEFAULT_PROFILE);
    setStorage(STORAGE_KEYS.KATEGORI, DEFAULT_KATEGORI);
    setStorage(STORAGE_KEYS.SOP, DEFAULT_SOP_STEPS);
    setStorage(STORAGE_KEYS.KARYAWAN_SETTINGS_ACCESS, DEFAULT_KARYAWAN_SETTINGS_ACCESS);
    return { sukses: true };
  },
};

const liveApi = buatLiveApi({
  DEFAULT_PROFILE,
  DEFAULT_KATEGORI,
  DEFAULT_SOP_STEPS,
  DEFAULT_KARYAWAN_SETTINGS_ACCESS,
});

export const api = USE_MOCK ? mockApi : liveApi;
