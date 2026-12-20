# Desain Database

## Sistem Pemantauan Stok dan Kedaluwarsa - Apotek Asahan Farma

---

| | |
|---|---|
| **Versi Dokumen** | 2.0 |
| **Tanggal Dibuat** | 15 November 2026 |
| **Terakhir Direvisi** | 13 Desember 2026 |
| **Disusun Oleh** | Charlene Silver, Kendrick Raphael T. |
| **DBMS** | PostgreSQL (Supabase) |
| **Status** | Final, sesuai skema yang berjalan |

### Catatan Revisi

| Versi | Tanggal | Perubahan | Oleh |
|-------|---------|-----------|------|
| 0.1 | 20 Oktober 2026 | Skema awal 5 tabel (users, obat, batch, distributor, penyesuaian) | Charlene |
| 0.2 | 8 November 2026 | Tambah tabel aturan_retur dan riwayat_inferensi | Charlene, Fachri |
| 0.3 | 14 November 2026 | Penyesuaian setelah review use case: hapus tabel penjualan (di luar cakupan) | Tim |
| 1.0 | 18 November 2026 | Finalisasi skema, tambah indeks, seed data | Charlene, Kendrick |
| **2.0** | **13 Desember 2026** | **Disesuaikan dengan database Supabase yang dipakai aplikasi.** Database pindah dari Neon ke Supabase. Lima tabel data utama mengikuti dataset tim Data Science (`distributor`, `obat`, `batch_stok`, `transaksi_keluar`, `retur`). Tabel `aturan_retur` dilebur ke `distributor`. Tambah tabel `pembuangan_batch`. `penyesuaian_stok` punya kolom `jenis`. | Charlene |

> **Kenapa berubah dari v1.0?** Tim Data Science menyiapkan data simulasi langsung di Supabase dengan struktur yang mengikuti hasil pembersihan data (ID teks seperti `D01`, `B00001`). Supaya data tidak perlu dikonversi ulang, backend menyesuaikan diri ke struktur itu dan menambah tabel pendukung lewat migrasi aditif. Migrasi versi 1.0 (`backend/db/migrations/`) **tidak dipakai lagi**.

---

## BAB 1: PENDAHULUAN

### 1.1 Tujuan

Dokumen ini mendefinisikan struktur database aplikasi SIMAAF. Skema ini menjadi acuan bagi backend (repository `backend/src/bisnis/repositories/postgres.js`), bagi tim data science saat mengisi data, dan bagi frontend untuk memahami data yang dikembalikan API.

### 1.2 DBMS dan Koneksi

Database memakai **PostgreSQL di Supabase**. Backend terhubung lewat **Session Pooler** (port 5432) dengan library `pg` dan connection pool. Connection string disimpan di environment variable `DATABASE_URL` (`deploy/.env` di VPS dan `.env` lokal), tidak pernah di-commit ke repository atau dibagikan di grup.

**Keamanan akses:** semua tabel mengaktifkan **Row Level Security (RLS) tanpa policy publik**, sehingga role `anon` Supabase tidak bisa membaca atau menulis apa pun. Satu-satunya jalur akses data adalah backend Express, yang memeriksa JWT dan peran pengguna.

### 1.3 Konvensi Penamaan

- Nama tabel dan kolom: `snake_case`, bahasa Indonesia, bentuk tunggal.
- **Tabel data utama** (dari dataset DS) memakai primary key teks bermakna: `dist_id` (`D01`), `batch_id` (`B00001`). `obat` memakai `obat_id` integer dengan kode tampilan `kode_obat` (`OBT001`).
- **Tabel pendukung** (dibuat backend) memakai `id SERIAL`.
- ID baru untuk batch, obat, dan distributor dibuat backend secara atomik (advisory lock + nilai maksimum yang ada), melanjutkan pola yang sama.
- Boolean memakai prefix `is_` atau nama status (`status_aktif`, `perlu_resep`, `prioritas_jual`).

### 1.4 Catatan Umum

- **Tidak ada hapus permanen untuk data master.** Distributor dan obat dinonaktifkan dengan `is_active = false`. Batch yang habis, diretur, atau dibuang tetap tersimpan (`status_aktif = false`) supaya riwayat audit utuh.
- Timestamp disimpan sebagai `TIMESTAMPTZ` (UTC) dan ditampilkan dalam WIB di frontend. Tanggal bisnis (kedaluwarsa, masuk, transaksi) memakai `DATE`.
- Nilai uang memakai `DECIMAL(15,2)`.
- **Tanggal acuan.** Data simulasi berakhir 31 Oktober 2026, jadi perhitungan pengingat dan status retur memakai `pengaturan.tanggal_acuan`, bukan tanggal hari ini.

---

## BAB 2: ENTITY RELATIONSHIP DIAGRAM

```mermaid
erDiagram
    distributor ||--o{ obat : "pemasok utama"
    distributor ||--o{ batch_stok : "memasok"
    obat ||--o{ batch_stok : "punya batch"
    batch_stok ||--o{ transaksi_keluar : "terjual/keluar"
    batch_stok ||--o{ retur : "diretur"
    batch_stok ||--o{ penyesuaian_stok : "disesuaikan"
    batch_stok ||--o{ pembuangan_batch : "dibuang"
    batch_stok ||--o{ riwayat_inferensi : "diprediksi"
    pengguna ||--o{ penyesuaian_stok : "mencatat"
    pengguna ||--o{ pembuangan_batch : "mencatat"
    pengguna ||--o{ retur : "mencatat"
    pengguna ||--o{ batch_stok : "membuat"
    penyesuaian_stok ||--o| retur : "log stok"
    penyesuaian_stok ||--o| pembuangan_batch : "log stok"

    distributor {
        varchar dist_id PK
        varchar nama_samaran
        int aturan_retur_bulan
        numeric diskon_umum_persen
        text alamat
        varchar telepon
        varchar email
        varchar kontak_person
        text keterangan_retur
        boolean is_active
        timestamptz updated_at
    }
    obat {
        int obat_id PK
        varchar kode_obat
        varchar nama_obat
        varchar kategori
        varchar satuan
        numeric harga_beli_ref
        boolean perlu_resep
        varchar kelas_perputaran
        varchar dist_id FK
        int stok_minimum
        boolean is_active
        timestamptz updated_at
    }
    batch_stok {
        varchar batch_id PK
        int obat_id FK
        varchar dist_id FK
        date tgl_masuk
        varchar no_batch
        date exp
        int qty_masuk
        numeric harga
        int qty_keluar_total
        int sisa_akhir
        boolean status_aktif
        numeric nilai_total
        date batas_retur
        varchar status_retur
        numeric skor_risiko
        varchar status_risiko
        text keterangan
        boolean prioritas_jual
        timestamptz prioritas_jual_pada
        int created_by FK
        timestamptz updated_at
    }
    transaksi_keluar {
        date tanggal
        varchar batch_id FK
        int obat_id
        int jumlah
        varchar jenis
    }
    retur {
        int retur_id PK
        date tanggal_retur
        varchar batch_id FK
        int jumlah
        int batas_retur_bulan
        varchar dist_id FK
        numeric nilai_retur
        text catatan
        int penyesuaian_id FK
        int user_id FK
        timestamptz created_at
    }
    pengguna {
        int id PK
        varchar nama
        varchar email UK
        varchar password_hash
        varchar role
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    penyesuaian_stok {
        int id PK
        varchar batch_id FK
        int jumlah_sebelum
        int jumlah_sesudah
        int selisih
        text alasan
        int user_id FK
        varchar jenis
        timestamptz created_at
    }
    pembuangan_batch {
        int id PK
        varchar batch_id FK
        int jumlah_dibuang
        numeric nilai_dibuang
        text alasan
        int penyesuaian_id FK
        int user_id FK
        timestamptz created_at
    }
    riwayat_inferensi {
        int id PK
        varchar batch_id FK
        numeric skor_risiko
        varchar status
        jsonb input_features
        jsonb response_raw
        timestamptz created_at
    }
    pengaturan {
        int id PK
        varchar kunci UK
        text nilai
        text keterangan
        timestamptz updated_at
    }
```

**Pengelompokan tabel:**

| Kelompok | Tabel | Asal |
|---|---|---|
| Data utama | `distributor`, `obat`, `batch_stok`, `transaksi_keluar`, `retur` | Dibuat tim Data Science di Supabase dari `data-apotek-bersih.xlsx`, lalu diperluas oleh migrasi `002` |
| Pendukung aplikasi | `pengguna`, `pengaturan`, `penyesuaian_stok`, `pembuangan_batch`, `riwayat_inferensi` | Migrasi `001` |
| Teknis | `_migrasi_supabase` | Pencatat migrasi yang sudah dijalankan |

---

## BAB 3: KAMUS DATA (Data Dictionary)

Kolom bertanda **(+)** ditambahkan oleh migrasi backend `002_ekstensi_tabel_eksisting.sql`. Kolom lainnya pada tabel data utama berasal dari dataset.

> Tipe kolom bawaan dataset ditulis sesuai cara kolom itu dipakai di kode dan di dataset. Bila ada perbedaan kecil (misalnya panjang `VARCHAR`), acuan akhirnya adalah Table Editor Supabase.

### 3.1 Tabel `distributor`

Pemasok obat (PBF). Nama asli disamarkan menjadi `nama_samaran`. **Aturan retur disimpan langsung di tabel ini** (menggantikan tabel `aturan_retur` di v1.0), karena satu distributor hanya punya satu aturan.

| Kolom | Tipe | Nullable | Default | Keterangan |
|---|---|---|---|---|
| dist_id | VARCHAR(20) | Tidak | - | PK, contoh `D01` |
| nama_samaran | VARCHAR | Tidak | - | Nama tampilan distributor |
| aturan_retur_bulan | INTEGER | Tidak | - | Retur paling lambat X bulan sebelum kedaluwarsa. `0` = distributor tidak menerima retur |
| diskon_umum_persen | NUMERIC | Ya | 0 | Diskon umum faktur |
| alamat (+) | TEXT | Ya | - | |
| telepon (+) | VARCHAR(30) | Ya | - | Dipakai tombol WhatsApp PIC di halaman pengingat |
| email (+) | VARCHAR(150) | Ya | - | |
| kontak_person (+) | VARCHAR(100) | Ya | - | |
| keterangan_retur (+) | TEXT | Ya | - | Catatan syarat retur |
| is_active (+) | BOOLEAN | Tidak | true | Nonaktif = dihapus dari daftar |
| updated_at (+) | TIMESTAMPTZ | Tidak | NOW() | |

### 3.2 Tabel `obat`

Data master obat (212 obat pada data simulasi).

| Kolom | Tipe | Nullable | Default | Keterangan |
|---|---|---|---|---|
| obat_id | INTEGER | Tidak | - | PK |
| kode_obat (+) | VARCHAR(30) | Ya | - | Kode tampilan, diisi `OBT` + 3 digit `obat_id` bila kosong |
| nama_obat | VARCHAR | Tidak | - | |
| kategori | VARCHAR | Ya | - | Contoh: Analgesik, Antibiotik |
| satuan | VARCHAR | Ya | - | box, botol, strip, ... |
| harga_beli_ref | NUMERIC | Ya | - | Harga beli acuan. **Nilai stok memakai `batch_stok.harga`, bukan kolom ini** |
| perlu_resep | BOOLEAN | Ya | false | Obat keras |
| kelas_perputaran | VARCHAR | Ya | - | `cepat`, `sedang`, `lambat` (fitur model risiko) |
| dist_id | VARCHAR(20) | Ya | - | FK → `distributor`. Pemasok utama |
| stok_minimum (+) | INTEGER | Tidak | 10 | Ambang stok menipis |
| is_active (+) | BOOLEAN | Tidak | true | |
| updated_at (+) | TIMESTAMPTZ | Tidak | NOW() | |

### 3.3 Tabel `batch_stok`

Inti aplikasi: satu baris = satu batch obat yang masuk dari satu faktur.

| Kolom | Tipe | Nullable | Default | Keterangan |
|---|---|---|---|---|
| batch_id | VARCHAR(20) | Tidak | - | PK, contoh `B00001` |
| obat_id | INTEGER | Tidak | - | FK → `obat` |
| dist_id (+) | VARCHAR(20) | Ya | - | FK → `distributor`. Diisi dari `obat.dist_id` bila kosong |
| tgl_masuk | DATE | Tidak | - | Tanggal barang diterima |
| no_batch | VARCHAR | Ya | - | Nomor batch dari pabrik |
| exp | DATE | Ya | - | Tanggal kedaluwarsa |
| qty_masuk | INTEGER | Tidak | - | Jumlah awal |
| harga | NUMERIC | Tidak | - | **Harga beli per satuan batch ini** (dasar semua nilai stok) |
| qty_keluar_total | INTEGER | Tidak | 0 | Akumulasi barang keluar |
| sisa_akhir | INTEGER | Tidak | - | Stok saat ini |
| status_aktif | BOOLEAN | Tidak | true | `false` bila stok 0, diretur, atau dibuang |
| nilai_total (+) | DECIMAL(15,2) | Ya | - | `sisa_akhir × harga` |
| batas_retur (+) | DATE | Ya | - | `exp − aturan_retur_bulan`. `NULL` bila distributor tidak menerima retur |
| status_retur (+) | VARCHAR(30) | Tidak | `bisa_diretur` | `bisa_diretur`, `lewat_batas`, `tidak_bisa_diretur`, `sudah_diretur`, `dibuang` |
| skor_risiko (+) | DECIMAL(5,4) | Ya | - | Probabilitas 0–1 dari model AI |
| status_risiko (+) | VARCHAR(20) | Ya | - | `rendah` (< 0,4), `sedang` (0,4–0,7), `tinggi` (≥ 0,7), `belum_tersedia` |
| keterangan (+) | TEXT | Ya | - | |
| prioritas_jual (+) | BOOLEAN | Tidak | false | Ditandai untuk dijual lebih dulu |
| prioritas_jual_pada (+) | TIMESTAMPTZ | Ya | - | |
| created_by (+) | INTEGER | Ya | - | FK → `pengguna` |
| updated_at (+) | TIMESTAMPTZ | Tidak | NOW() | |

**Aturan status retur** (dihitung terhadap `tanggal_acuan`): pada hari H batas retur masih `bisa_diretur`, mulai H+1 menjadi `lewat_batas`. `sudah_diretur` dan `dibuang` adalah status akhir dan tidak berubah lagi.

### 3.4 Tabel `transaksi_keluar`

Riwayat barang keluar per batch dari data simulasi (15.458 baris, 1 November 2025 sampai 31 Oktober 2026). Dipakai untuk menghitung **rata-rata penjualan harian** per obat, salah satu fitur model risiko.

| Kolom | Tipe | Keterangan |
|---|---|---|
| transaksi_id | INTEGER | PK |
| tanggal | DATE | |
| batch_id | VARCHAR(20) | FK → `batch_stok` (join `batch_stok.obat_id` untuk informasi obat) |
| jumlah | INTEGER | |
| jenis | VARCHAR | `umum`, `resep`, `retur`, `kedaluwarsa`. **Penjualan hanya `umum` dan `resep`** |

> Aplikasi tidak mencatat penjualan harian (di luar cakupan project plan). Tabel ini berisi data historis untuk analisis dan model.

### 3.5 Tabel `retur`

Pengembalian batch ke distributor. Data historis dari dataset, ditambah catatan retur baru dari aplikasi.

| Kolom | Tipe | Nullable | Default | Keterangan |
|---|---|---|---|---|
| retur_id | INTEGER | Tidak | auto | PK |
| tanggal_retur | DATE | Tidak | CURRENT_DATE | |
| batch_id | VARCHAR(20) | Tidak | - | FK → `batch_stok` |
| jumlah | INTEGER | Tidak | - | |
| batas_retur_bulan | INTEGER | Ya | - | Salinan aturan distributor saat retur dicatat |
| dist_id (+) | VARCHAR(20) | Ya | - | FK → `distributor` |
| nilai_retur (+) | DECIMAL(15,2) | Ya | - | `jumlah × batch_stok.harga` |
| catatan (+) | TEXT | Ya | - | |
| penyesuaian_id (+) | INTEGER | Ya | - | FK → `penyesuaian_stok` (log perubahan stok) |
| user_id (+) | INTEGER | Ya | - | FK → `pengguna` |
| created_at (+) | TIMESTAMPTZ | Tidak | NOW() | |

### 3.6 Tabel `pengguna`

| Kolom | Tipe | Nullable | Default | Keterangan |
|---|---|---|---|---|
| id | SERIAL | Tidak | auto | PK |
| nama | VARCHAR(100) | Tidak | - | |
| email | VARCHAR(150) | Tidak | - | UNIQUE, untuk login |
| password_hash | VARCHAR(255) | Tidak | - | Hash password (tidak pernah disimpan polos) |
| role | VARCHAR(20) | Tidak | `karyawan` | CHECK `admin` / `karyawan` |
| is_active | BOOLEAN | Tidak | true | |
| created_at, updated_at | TIMESTAMPTZ | Tidak | NOW() | |

Peran sengaja hanya dua. Dari diskusi dengan Bu Anni, apotek hanya punya sekitar 4 orang: admin = pemilik/komisaris, karyawan = sisanya.

### 3.7 Tabel `penyesuaian_stok`

Log audit **setiap** perubahan jumlah stok di luar barang masuk.

| Kolom | Tipe | Nullable | Default | Keterangan |
|---|---|---|---|---|
| id | SERIAL | Tidak | auto | PK |
| batch_id | VARCHAR(20) | Tidak | - | FK → `batch_stok` (CASCADE) |
| jumlah_sebelum | INTEGER | Tidak | - | |
| jumlah_sesudah | INTEGER | Tidak | - | CHECK ≥ 0 |
| selisih | INTEGER | Tidak | - | `jumlah_sesudah − jumlah_sebelum` |
| alasan | TEXT | Ya | - | |
| user_id | INTEGER | Ya | - | FK → `pengguna` |
| jenis | VARCHAR(20) | Tidak | `opname` | CHECK `opname`, `retur`, `dibuang`, `prioritas_jual` |
| created_at | TIMESTAMPTZ | Tidak | NOW() | |

### 3.8 Tabel `pembuangan_batch`

Pencatatan obat yang dimusnahkan (kedaluwarsa dan tidak bisa diretur). Penting untuk menghitung kerugian.

| Kolom | Tipe | Nullable | Default | Keterangan |
|---|---|---|---|---|
| id | SERIAL | Tidak | auto | PK |
| batch_id | VARCHAR(20) | Tidak | - | FK → `batch_stok` (RESTRICT) |
| jumlah_dibuang | INTEGER | Tidak | - | CHECK > 0 |
| nilai_dibuang | DECIMAL(15,2) | Tidak | - | CHECK ≥ 0, `jumlah × harga` |
| alasan | TEXT | Tidak | - | |
| penyesuaian_id | INTEGER | Ya | - | FK → `penyesuaian_stok` |
| user_id | INTEGER | Ya | - | FK → `pengguna` |
| created_at | TIMESTAMPTZ | Tidak | NOW() | |

### 3.9 Tabel `riwayat_inferensi`

Jejak setiap panggilan ke model risiko, termasuk yang gagal, untuk audit dan evaluasi model.

| Kolom | Tipe | Nullable | Keterangan |
|---|---|---|---|
| id | SERIAL | Tidak | PK |
| batch_id | VARCHAR(20) | Tidak | FK → `batch_stok` (CASCADE) |
| skor_risiko | DECIMAL(5,4) | Ya | Kosong bila gagal |
| status | VARCHAR(20) | Tidak | CHECK `sukses`, `timeout`, `gagal` |
| input_features | JSONB | Ya | Fitur yang dikirim ke model |
| response_raw | JSONB | Ya | Respons mentah AI service |
| created_at | TIMESTAMPTZ | Tidak | |

### 3.10 Tabel `pengaturan`

Penyimpanan key-value untuk parameter yang bisa diubah admin.

| Kunci | Nilai awal | Keterangan |
|---|---|---|
| `tanggal_acuan` | `2026-10-31` | Tanggal "hari ini" untuk perhitungan pengingat (akhir data simulasi) |
| `stok_minimum_default` | `10` | Ambang stok menipis untuk obat baru |
| `batas_kedaluwarsa_warning_hari` | `90` | Mulai muncul di pengingat kedaluwarsa |
| `batas_retur_warning_hari` | `30` | Mulai muncul di pengingat retur |
| `profil_apotek` | JSON | Nama, alamat, logo apotek (diisi dari halaman Pengaturan) |
| `kategori_list` | JSON | Daftar kategori obat |
| `sop_steps` | JSON | Langkah SOP yang bisa disunting |

---

## BAB 4: CATATAN TEKNIS

### 4.1 Strategi Indexing

| Index | Kolom | Kegunaan |
|---|---|---|
| `idx_batch_stok_exp` | `batch_stok(exp)` | Pengingat kedaluwarsa, urutan FEFO |
| `idx_batch_stok_batas_retur` | `batch_stok(batas_retur)` | Pengingat retur, kalender |
| `idx_batch_stok_aktif` | `batch_stok(status_aktif, sisa_akhir)` | Filter batch yang masih ada stok |
| `idx_batch_stok_obat`, `idx_batch_stok_dist` | FK | JOIN |
| `idx_transaksi_keluar_batch_tgl` | `transaksi_keluar(batch_id, tanggal)` | Rata-rata penjualan harian |
| `idx_retur_batch_id` | `retur(batch_id)` | Riwayat retur |
| `idx_penyesuaian_batch`, `idx_penyesuaian_tanggal`, `idx_penyesuaian_jenis` | | Log audit |
| `idx_pembuangan_batch`, `idx_pembuangan_tanggal` | | Riwayat pembuangan |
| `idx_inferensi_batch`, `idx_inferensi_tanggal` | | Riwayat prediksi |
| `idx_pengguna_email` | | Login |

### 4.2 Kolom Turunan

Disimpan (bukan dihitung tiap query) karena sering dipakai untuk urutan, filter, dan dashboard:

1. `nilai_total = sisa_akhir × harga`, diperbarui saat batch dibuat atau stok berubah.
2. `batas_retur = exp − aturan_retur_bulan` bulan, dihitung saat batch dibuat dan diperbarui bila admin mengubah aturan retur distributor.
3. `status_retur`, diperbarui saat stok berubah, saat retur/pembuangan dicatat, dan oleh job harian.
4. `skor_risiko`, `status_risiko`, diperbarui job risiko setiap malam (GitHub Actions → `POST /api/v1/risiko/hitung-ulang-malam`) atau manual oleh admin.

**Konsistensi nilai uang:** semua nilai stok, retur, dan pembuangan memakai **`batch_stok.harga`** (harga beli batch). `obat.harga_beli_ref` hanya acuan saat input faktur.

### 4.3 Data Awal

| Data | Jumlah | Sumber |
|---|---|---|
| Distributor | 14 | Dataset DS (`05_distributor`) |
| Obat | 212 | Dataset DS (`04_obat`) |
| Batch | 1.409 | Dataset DS (`06_batch`) |
| Transaksi keluar | 15.458 | Dataset DS (`07_transaksi_keluar`) |
| Retur historis | 14 | Dataset DS (`08_retur`) |
| Pengguna | 2 (admin, karyawan) | `migrateSupabase.js`, password dari env `SEED_ADMIN_PASSWORD` / `SEED_KARYAWAN_PASSWORD` |
| Pengaturan | 4 kunci | Migrasi `003` |

### 4.4 Migrasi

Migrasi yang dipakai ada di **`backend/db/migrations-supabase/`** dan dijalankan dengan:

```bash
cd backend
npm run db:migrate:supabase
```

| File | Isi |
|---|---|
| `001_tabel_pendukung.sql` | Membuat `pengguna`, `pengaturan`, `penyesuaian_stok`, `pembuangan_batch`, `riwayat_inferensi` + RLS |
| `002_ekstensi_tabel_eksisting.sql` | Menambah kolom (+) dan index ke tabel data utama |
| `003_seed_dan_backfill.sql` | Mengisi pengaturan awal dan mengisi kolom turunan untuk data yang sudah ada |
| `004_catatan_kalender.sql` | Membuat tabel `catatan_kalender` untuk catatan harian kalender lintas shift + RLS |

Semua migrasi **aditif dan idempoten** (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`), tidak menghapus atau mengubah data dataset. File yang sudah dijalankan dicatat di tabel `_migrasi_supabase`, dan setiap file berjalan dalam satu transaksi. Perubahan skema berikutnya dibuat sebagai file baru (`004_...`), bukan mengedit file lama.

> Folder `backend/db/migrations/` (skema v1.0 untuk Neon) dan `backend/db/migrations-draft/` disimpan sebagai arsip dan **tidak dijalankan** di lingkungan mana pun.

### 4.5 Backup dan Recovery

- Dataset bersih (`ai-service/data-apotek-bersih.xlsx`) tersimpan di repository dan bisa diimpor ulang ke Supabase.
- Migrasi aplikasi bisa dijalankan ulang dari awal di project Supabase baru.
- Sebelum demo, ekspor cadangan data lewat Supabase (Database → Backups, atau `pg_dump` memakai `DATABASE_URL`).

Cukup untuk konteks prototipe, belum standar produksi.

---

## LAMPIRAN: DDL

DDL lengkap tabel pendukung dan perluasan kolom ada di file migrasi:

- [`backend/db/migrations-supabase/001_tabel_pendukung.sql`](../backend/db/migrations-supabase/001_tabel_pendukung.sql)
- [`backend/db/migrations-supabase/002_ekstensi_tabel_eksisting.sql`](../backend/db/migrations-supabase/002_ekstensi_tabel_eksisting.sql)
- [`backend/db/migrations-supabase/003_seed_dan_backfill.sql`](../backend/db/migrations-supabase/003_seed_dan_backfill.sql)
- [`backend/db/migrations-supabase/004_catatan_kalender.sql`](../backend/db/migrations-supabase/004_catatan_kalender.sql)
