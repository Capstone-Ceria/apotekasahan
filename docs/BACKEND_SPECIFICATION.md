# Spesifikasi Integrasi Frontend - Backend SIMAAF

Dokumen ini merangkum seluruh titik integrasi data pada aplikasi frontend SIMAAF (Apotek Asahan Farma) yang perlu disambungkan dengan layanan backend. Penjelasan difokuskan pada struktur data yang saat ini dikonsumsi antarmuka beserta status fallback lokal di sisi klien.

Basis kode referensi: `frontend/src/services/api.js`, `frontend/src/utils/fileTools.js`, dan modul halaman terkait.

---

## 1. Konvensi Umum Antarmuka

- Basis URL REST API mengacu pada variabel lingkungan `VITE_API_BASE_URL` (misalnya `/api/v1`).
- Pertukaran data menggunakan JSON berformat atribut `snake_case`, dengan tanggal `YYYY-MM-DD` kecuali field log/riwayat yang juga menampilkan jam (`HH:mm`).
- Sesi pengguna memakai header `Authorization: Bearer <token>` dengan peran `admin` dan `karyawan`.

---

## 2. Daftar Kebutuhan Integrasi per Modul

### 2.1 Autentikasi & Sesi
Frontend mengonsumsi objek pengguna `{ id, nama, email, role }` dengan dua peran: `Pemilik` (`role: "admin"`, nama default `Pemilik Apotek`) dan `Karyawan` (`role: "karyawan"`). Antarmuka menyediakan pengalihan akun cepat pada tahap simulasi, sedangkan untuk lingkungan produksi sesi diharapkan berasal dari token login aktif (`/auth/login`, `/auth/me`).

### 2.2 Dashboard & Notifikasi Header
Selain analitik persediaan & penjualan bulanan (`/dashboard/analitik?bulan=YYYY-MM`), header aplikasi memuat daftar notifikasi aktif pada ikon lonceng (`getHeaderNotifications`) yang menggabungkan:
- Batch lewat batas retur (`lewat_batas`)
- Batch mendekati batas retur sesuai `batas_retur_warning_hari`
- Batch mendekati kedaluwarsa sesuai `batas_kedaluwarsa_warning_hari`
- Batch dengan `jumlah_saat_ini <= stok_minimum`

Tiap item notifikasi membutuhkan penanda sumber (`id`, `nomor_batch`, `nama_obat`, `title`, `detail`, `tone`, `targetPage`) agar pengguna dapat diarahkan langsung ke halaman Retur atau Opname.

### 2.3 Penerimaan Faktur & Impor Multi-Format
Pada halaman Input Faktur (`POST /faktur/ekstraksi` dan `POST /faktur/simpan-batch`):
- Frontend mendukung pembacaan dokumen CSV, Excel (`.xlsx/.xls`), Word (`.docx`), PDF, TXT, JSON, serta gambar faktur.
- Apabila petugas mengisi konfigurasi token AI secara lokal pada browser, frontend meneruskan informasi provider/model untuk ekstraksi dokumen; bila tidak, proses dapat memakai konfigurasi AI di server.
- Saat menyimpan baris faktur atau hasil migrasi, item tidak selalu berpasangan dengan `obat_id` dari master awal. Input manual maupun dokumen lama dapat mengirim nama obat dan satuan baru (`nama_obat`, `satuan`) agar otomatis tercatat sebagai produk/batch aktif tanpa tertolak validasi ID master.

### 2.4 Stok, Kategori & Pengelompokan Folder Rak
Halaman Stok & Batch mendukung filter lintas folder (`search`, `distributor_id`, `status_risiko`, `status_retur`) serta pengelompokan batch menjadi level Produk (urut FEFO) berdasarkan kategori, PBF, status, abjad, maupun folder lokasi rak.

Data master kategori obat (`{ id, nama, jenis, stok_minimum }`), daftar folder rak kustom (`simaaf_rack_folders`), serta pemetaan batch ke folder rak (`simaaf_batch_folder_map`) saat ini masih tersimpan di penyimpanan lokal browser dan dapat digabungkan ke entitas inventori bila ingin disinkronkan antar-perangkat.

### 2.5 Pengingat Retur, Pemusnahan, Prioritas Jual & Dokumen BAP
Halaman Pengingat & Retur mengonsumsi pengelompokan batch aktif (`bisaDiretur`, `mendesakRetur`, `lewatBatasRetur`, `mendekatiKedaluwarsa`, `stokMenipis`) beserta kontak PIC distributor (`telepon` / WhatsApp) dan profil sarana apotek untuk cetak Berita Acara Pengembalian (BAP).

Selain pengingat, tindakan batch berikut sudah terhubung dengan endpoint backend:
- **Proses Retur (`catatReturBatch` / `POST /retur` & `GET /retur`)**: Mengurangi stok batch, mengubah status ke `sudah_diretur` jika stok menjadi `0`, lalu menyimpan log ke `return_logs` (`nama_distributor`, `jumlah_diretur`, `nilai_retur`, `catatan`, `petugas`, `tanggal`) serta log perubahan stok.
- **Catat Dibuang / Pemusnahan (`catatDibuangBatch` / `POST /batches/:id/buang` & `GET /pembuangan`)**: Mencatat pemusnahan batch kedaluwarsa yang lewat batas retur ke `disposal_logs` (`jumlah_dibuang`, `nilai_dibuang`, `alasan`, `petugas`, `tanggal`) dan log stok.
- **Prioritas Jual (`tandaiPrioritasJual` / `PATCH /batches/:id/prioritas-jual`)**: Menandai `prioritas_jual = true` pada batch lewat batas retur yang belum kedaluwarsa, serta mengurangi stok dan mencatat log jika ada unit terjual.

### 2.6 Stok Opname (Satuan & Impor Massal)
Halaman Stok Opname kini berfokus murni pada input pemeriksaan fisik rak satuan (`/penyesuaian-stok`) dan mode **Impor Dokumen / Migrasi** (`terapkanOpnameMassal`):
- Menerima array item hasil unggah berkas dengan kecocokan ke `batch_id` atau pencarian berdasarkan `nomor_batch` / `nama_obat`.
- Untuk baris yang cocok dengan batch aktif, jumlah stok diperbarui dan tercatat ke riwayat audit; untuk obat/batch baru yang belum tercatat, sistem membuat batch awal baru sekaligus mencatat log awal.
- Riwayat audit tidak lagi digabung di halaman Opname, melainkan dipindahkan ke menu terpisah **Laporan & Audit**.

### 2.7 Kalender Operasional & Catatan Harian
Halaman Kalender menampilkan hari libur nasional Indonesia, hari Minggu, `batas_retur`, dan `tanggal_kedaluwarsa` terhadap `tanggal_acuan`, disertai ekspor `.ics` dan `.csv`.

Fitur pengingat harian per tanggal (`{ id, date, text, category, done, createdAt }`, dengan kategori `merah`, `pbf`, `opname`) saat ini disimpan lokal di `simaaf_calendar_notes`. Jika dibutuhkan sinkronisasi lintas Shift/Admin, data ini perlu dipetakan ke endpoint catatan kalender.

### 2.8 Pengaturan Sistem, Hak Akses Karyawan, Profil, SOP & Cadangan Data
Selain parameter operasional (`tanggal_acuan`, `stok_minimum_default`, `batas_kedaluwarsa_warning_hari`, `batas_retur_warning_hari`) dan perubahan aturan retur per distributor (yang memperbarui ulang `batas_retur` batch terkait), frontend juga mengelola:
- **Hak Akses Pengaturan Karyawan (`akses_karyawan`)**: Pemilik (`admin`) dapat mengaktifkan/menonaktifkan 10 menu pengaturan untuk Karyawan dengan kunci `{ identitas, legalitas, dokumen, operasional, rekanan, kategori, preferensi, ai, cadangan, bantuan }`. Default aktif untuk Karyawan adalah `preferensi`, `ai`, dan `bantuan` (panduan SOP ditampilkan dalam mode *hanya baca* bagi Karyawan). Backend perlu menyediakan penyimpanan kebijakan ini dan menyesuaikan pengecekan otorisasi role `karyawan` untuk menu yang diizinkan Pemilik.
- **Profil & Logo Sarana**: `{ nama_apotek, pimpinan, apoteker_pj, sia, sipa, alamat, telepon, whatsapp, email, jam_operasional, catatan_kaki_surat, format_no_retur, tanda_tangan_apj, logo_url }` (atribut `nib` sudah dihapus dari frontend).
- **Master Distributor PBF**: Tambah dan hapus data PBF (`nama`, `kode`, `aturan_retur_bulan`, `kontak`, `telepon`)
- **Master Kategori Obat**: Tambah dan hapus golongan/kategori beserta stok minimum bawaan
- **Panduan SOP CDOB**: Daftar urutan langkah SOP yang dapat ditambah, diubah, digeser, maupun dihapus (`[{ id, teks }]`)
- **Ekspor / Impor Cadangan JSON**: Bundel struktur data inti apotek (`profile`, `settings`, `distributors`, `kategori`, `sop_steps`, `karyawan_settings_access`, `batches`, `logs`, `return_logs`, `disposal_logs`, `default_page`, `privacy_mode`) untuk pemulihan

### 2.9 Laporan & Audit Terpadu, Cek Risiko AI & Ekspor Dokumen
Menu **Laporan & Audit** (`LaporanAuditPage.jsx`) menggabungkan 3 catatan riwayat lintas seluruh batch (`GET /penyesuaian-stok`, `GET /retur`, `GET /pembuangan`) serta ringkasan stok & retur per distributor PBF:
- Mendukung filter kategori (`semua`, `opname`, `retur`, `pemusnahan`, `penjualan`), pencarian teks (`obat`, `batch`, `PBF`, `alasan`, `petugas`), filter petugas (`pemilik` / `karyawan`), dampak stok (`berkurang`, `bertambah`, `tetap`), dan rentang tanggal (`YYYY-MM-DD`).
- Menu **Cek Risiko AI** (`PrediksiRisiko.jsx`) memanggil `predictBatchRisk` untuk simulasi skor kedaluwarsa batch melalui layanan AI (`/predict`), melengkapi tombol hitung ulang risiko (`/risiko/hitung-ulang`).
- Komponen ekspor dokumen (`ExportButtonsBar`, dipakai di dialog `Ekspor` Beranda dan `Laporan & Audit`) menyediakan pilihan `PDF`, `Word (.docx)`, `Excel (.xls)`, `XLSX`, `CSV`, `JSON`, dan `Cetak`. Format `CSV` sudah berjalan penuh di klien, sedangkan format lainnya disiapkan untuk integrasi generator dokumen di backend (bila diproses server).

---

## 3. Ringkasan State yang Masih Bersifat Lokal (Fallback Klien)

Selama endpoint terkait belum disambungkan ke backend (termasuk saat memakai mode `VITE_USE_MOCK=false` lewat `liveApi.js`), frontend mempertahankan persistensi pada `localStorage` dengan daftar kunci berikut:

| Kunci `localStorage` | Cakupan Data | Status Sinkronisasi Backend |
|---|---|---|
| `simaaf_karyawan_settings_access` | Matriks 10 izin sub-menu Pengaturan untuk Karyawan | Masih lokal di browser (`liveApi.js` & mock); belum ada endpoint khusus `/pengaturan/akses-karyawan` |
| `simaaf_profile`, `simaaf_kategori`, `simaaf_sop_steps` | Profil sarana apotek, kategori obat, & panduan SOP CDOB | Sudah tersambung di backend (`/pengaturan/profil`, `/pengaturan/kategori`, `/pengaturan/sop`) |
| `simaaf_logo_url` | Gambar logo kustom apotek (data URI/URL) | Disimpan lokal di browser |
| `simaaf_rack_folders` & `simaaf_batch_folder_map` | Daftar folder lokasi rak & relasi ID batch | Disimpan lokal di browser |
| `simaaf_calendar_notes` | Pengingat & penanda merah harian pada kalender | Disimpan lokal di browser |
| `simaaf_default_page`, `simaaf_privacy_mode`, `simaaf_mobile_queue_first`, `simaaf_stok_groupby`, `simaaf_ai_config` | Preferensi antarmuka pengguna & token AI opsional | Preferensi per-perangkat (lokal browser) |
