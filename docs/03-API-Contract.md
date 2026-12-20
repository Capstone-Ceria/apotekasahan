# Dokumentasi Kontrak API (API Contract)

## Sistem Pemantauan Stok dan Kedaluwarsa (Apotek Asahan Farma)

---

| | |
|---|---|
| **Versi Dokumen** | 1.2 |
| **Tanggal Dibuat** | 16 November 2026 |
| **Terakhir Direvisi** | 1 Desember 2026 |
| **Disusun Oleh** | Tim Pengembang A26-CS114 |
| **Basis URL Utama** | `/api/v1` |
| **Status** | Acuan Integrasi Frontend & Backend |

### Catatan Umum Integrasi

- Seluruh komunikasi ke layanan AI (OCR maupun inferensi risiko) melalui gateway backend (`/api/v1/...`). `GEMINI_API_KEY` hanya berada di server AI service dan tidak pernah dikirim ke browser atau diketik pengguna apotek.
- Format tanggal request/response standar memakai `YYYY-MM-DD`, sedangkan field log aktivitas / audit turut menyertakan informasi jam (`YYYY-MM-DD HH:mm`).
- Apabila layanan inferensi risiko belum merespons, batch tetap dapat diproses dengan `skor_risiko: null` dan `status_risiko: "belum_tersedia"`.

---

## BAB 1: KETENTUAN UMUM & STANDAR RESPONSE

### 1.1 Autentikasi & Header

Semua request (kecuali endpoint `/auth/login` dan `/health`) mewajibkan header:

```http
Authorization: Bearer <jwt_token>
Content-Type: application/json
Accept: application/json
```

Untuk upload berkas faktur:
```http
Authorization: Bearer <jwt_token>
Content-Type: multipart/form-data
```

### 1.2 Format Response Standar

#### A. Response Berhasil (2xx)
```json
{
  "sukses": true,
  "pesan": "Operasi berhasil dilakukan",
  "data": { ... }
}
```

#### B. Response Berhasil dengan Pagination (List Data)
```json
{
  "sukses": true,
  "pesan": "Data batch berhasil diambil",
  "data": [ ... ],
  "meta": {
    "halaman": 1,
    "limit": 20,
    "total_data": 1409,
    "total_halaman": 71
  }
}
```

#### C. Response Gagal / Validasi Error (4xx / 5xx)
```json
{
  "sukses": false,
  "pesan": "Validasi input gagal",
  "error_kode": "ERR_VALIDASI",
  "detail": [
    {
      "field": "tanggal_kedaluwarsa",
      "pesan": "Tanggal kedaluwarsa tidak boleh lebih lampau dari tanggal masuk"
    }
  ]
}
```

### 1.3 Kode Status HTTP yang Digunakan

| Kode | Keterangan | Penggunaan di Sistem |
|---|---|---|
| `200 OK` | Berhasil | Pengambilan data (GET), pembaruan data (PUT/PATCH) |
| `201 Created` | Data Dibuat | Input batch baru, tambah penyesuaian stok |
| `400 Bad Request` | Request Cacat | Validasi form gagal, file bukan gambar, payload kosong |
| `401 Unauthorized` | Belum Login / Token Expired | Header Authorization kosong atau token tidak valid |
| `403 Forbidden` | Dilarang Akses | Karyawan mencoba ubah pengaturan retur/tanggal acuan |
| `404 Not Found` | Data Tidak Ditemukan | Batch ID atau Obat ID tidak ada di database |
| `413 Payload Too Large` | Berkas Terlalu Besar | Foto faktur melebihi batas OCR (default 12MB) |
| `422 Unprocessable` | Logika Bisnis Gagal | Jumlah penyesuaian bernilai negatif |
| `500 Server Error` | Gangguan Backend | Database down atau crash yang tidak tertangani |
| `503 Service Unavailable`| Service AI Sibuk | Kuota Gemini habis / AI timeout (fallback manual aktif) |

---

## BAB 2: ENDPOINT AUTENTIKASI (`/api/v1/auth`)

### 2.1 Login Pengguna
* **Method & URL:** `POST /api/v1/auth/login`
* **Akses:** Publik (tanpa token)
* **Deskripsi:** Autentikasi username/email dan password. Mengembalikan token JWT dan profil singkat pengguna.

**Request Body:**
```json
{
  "email": "admin@apotek.local",
  "password": "Password123!"
}
```

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Login berhasil",
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "pengguna": {
      "id": 1,
      "nama": "Pemilik Apotek",
      "email": "admin@apotek.local",
      "role": "admin"
    }
  }
}
```

**Response 401 Unauthorized:**
```json
{
  "sukses": false,
  "pesan": "Email atau kata sandi tidak cocok",
  "error_kode": "AUTH_INVALID_CREDENTIALS"
}
```

---

### 2.2 Profil Pengguna Saat Ini
* **Method & URL:** `GET /api/v1/auth/me`
* **Akses:** Wajib Bearer Token (Admin & Karyawan)
* **Deskripsi:** Cek keabsahan sesi dan ambil data pengguna aktif saat aplikasi dibuka.

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Profil berhasil dimuat",
  "data": {
    "id": 2,
    "nama": "Karyawan Shift Pagi",
    "email": "karyawan@apotek.local",
    "role": "karyawan"
  }
}
```

---

## BAB 3: ENDPOINT EKSTRAKSI FAKTUR & BATCH INPUT (`/api/v1/faktur`)

Ini adalah modul utama penerimaan obat. Mengakomodasi alur upload foto faktur, ekstraksi AI via Gemini, review koreksi manual, hingga penyimpanan ke database.

### 3.1 Upload & Ekstraksi Foto Faktur (AI Vision)
* **Method & URL:** `POST /api/v1/faktur/ekstrak` (alias kompatibilitas kontrak lama: `POST /api/v1/faktur/ekstraksi`)
* **Akses:** Admin & Karyawan (wajib login, `Authorization: Bearer <JWT>`)
* **Content-Type:** `application/json`
* **Deskripsi:** Frontend mengirim berkas faktur sebagai base64 JSON. Backend meneruskannya ke FastAPI `POST /ocr-faktur` sebagai `multipart/form-data` field `file` dengan header `X-Internal-Secret`, lalu FastAPI memanggil Gemini memakai `GEMINI_API_KEY` server-side. Tidak ada fallback diam-diam ke data simulasi; kegagalan dikembalikan sebagai error yang jelas.

**Request Body:**
```json
{
  "filename": "faktur.png",
  "content_type": "image/png",
  "data_base64": "<base64 tanpa prefix data:;base64,>"
}
```
- `content_type` yang diterima: `image/jpeg`, `image/png`, `image/webp`, `application/pdf` (maksimal 12MB; jika kosong ditebak dari ekstensi `filename`).

**Response 200 OK (Ekstraksi Berhasil):**
```json
{
  "sukses": true,
  "pesan": "Faktur berhasil diekstrak oleh AI.",
  "data": {
    "nama_supplier": "PBF Anugrah Argon Medica",
    "no_faktur": "FAK-2026/10/089-AAM",
    "tanggal_faktur": "2026-10-18",
    "tanggal_jatuh_tempo": null,
    "total_faktur": 1260000,
    "items": [
      {
        "nama_obat": "Amoxicillin 500mg",
        "no_batch": "AMX-2610-Z1",
        "tanggal_expired": "2027-10-18",
        "qty_masuk": 30,
        "satuan": "box",
        "harga_satuan": 42000,
        "diskon_persen": 0,
        "subtotal": 1260000
      }
    ]
  },
  "meta": { "filename": "faktur.png" }
}
```

**Response Error (semua `sukses: false`):**

| HTTP | `error_kode` | Kapan terjadi |
| :--- | :--- | :--- |
| 400 | `ERR_VALIDASI` | Format bukan JPG/PNG/WEBP/PDF, base64 kosong/rusak, atau berkas kosong |
| 401 | `AUTH_REQUIRED` | Belum login / token JWT tidak valid |
| 413 | `ERR_VALIDASI` | Ukuran berkas melebihi batas |
| 429 | `AI_KUOTA` | Kuota/rate limit Gemini habis (`RESOURCE_EXHAUSTED`); pengguna diarahkan coba lagi atau isi manual |
| 502 | `AI_GAGAL` | Gemini mengembalikan kesalahan lain atau respons OCR tidak sesuai skema |
| 503 | `AI_TIDAK_AKTIF` | `GEMINI_API_KEY` belum diisi di AI service |
| 503 | `AI_AUTH` | `PREDIKSI_SECRET` backend tidak sama dengan `INTERNAL_SECRET` AI service |
| 503 | `AI_TIDAK_TERHUBUNG` | Backend tidak bisa menghubungi AI service (`AI_SERVICE_URL`/`PREDIKSI_URL` salah atau layanan mati) |
| 504 | `AI_TIMEOUT` | AI service melewati `OCR_TIMEOUT_MS` / Gemini timeout |

Contoh:
```json
{
  "sukses": false,
  "pesan": "Kuota atau batas laju Gemini API sedang habis. Coba lagi beberapa menit lagi atau isi faktur secara manual.",
  "error_kode": "AI_KUOTA"
}
```

---

### 3.2 Simpan Batch yang Telah Diperiksa (Konfirmasi User)
* **Method & URL:** `POST /api/v1/faktur/simpan-batch`
* **Akses:** Admin & Karyawan
* **Deskripsi:** Menyimpan sekumpulan batch hasil koreksi pengguna ke database. Backend otomatis menghitung `batas_retur` dan meminta `skor_risiko` ke microservice klasifikasi.

**Request Body:**
```json
{
  "distributor_id": 3,
  "tanggal_masuk": "2026-10-18",
  "catatan": "Pengiriman rutin via faktur FAK-2026/10/089",
  "items": [
    {
      "obat_id": 1,
      "nomor_batch": "BMX2610A",
      "tanggal_kedaluwarsa": "2027-10-01",
      "jumlah": 50,
      "harga_beli_satuan": 42000.00
    },
    {
      "obat_id": 14,
      "nomor_batch": "PCT2608B",
      "tanggal_kedaluwarsa": "2027-04-15",
      "jumlah": 24,
      "harga_beli_satuan": 18500.00
    }
  ]
}
```

**Response 201 Created:**
```json
{
  "sukses": true,
  "pesan": "2 batch obat berhasil disimpan ke inventori",
  "data": {
    "total_tersimpan": 2,
    "batch_tersimpan": [
      {
        "id": 1410,
        "nomor_batch": "BMX2610A",
        "obat_id": 1,
        "nama_obat": "Amoxicillin 500mg",
        "jumlah_saat_ini": 50,
        "batas_retur": "2027-04-01",
        "skor_risiko": 0.1420,
        "status_risiko": "rendah",
        "status_retur": "bisa_diretur"
      },
      {
        "id": 1411,
        "nomor_batch": "PCT2608B",
        "obat_id": 14,
        "nama_obat": "Paracetamol Sirup 60ml",
        "jumlah_saat_ini": 24,
        "batas_retur": "2026-10-15",
        "skor_risiko": 0.7850,
        "status_risiko": "tinggi",
        "status_retur": "lewat_batas"
      }
    ]
  }
}
```

---

## BAB 4: ENDPOINT MANAJEMEN BATCH & INVENTORI (`/api/v1/batches`)

### 4.1 Daftar Seluruh Batch (Tabel Agregasi)
* **Method & URL:** `GET /api/v1/batches`
* **Akses:** Admin & Karyawan
* **Query Params:**
  - `page`: integer (default: 1)
  - `limit`: integer (default: 20)
  - `search`: string (cari nomor batch atau nama obat)
  - `distributor_id`: integer (filter distributor)
  - `status_risiko`: string (`rendah` | `sedang` | `tinggi`)
  - `status_retur`: string (`bisa_diretur` | `lewat_batas` | `belum_diretur`)
  - `exp_start`: string YYYY-MM-DD
  - `exp_end`: string YYYY-MM-DD
  - `sort_by`: string (`tanggal_kedaluwarsa` | `batas_retur` | `skor_risiko` | `jumlah_saat_ini`)
  - `order`: `asc` | `desc`

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Daftar batch berhasil diambil",
  "data": [
    {
      "id": 102,
      "nomor_batch": "KLA-2511-9",
      "obat": {
        "id": 45,
        "kode_obat": "OBT-045",
        "nama_obat": "Klindamisin 300mg",
        "satuan": "kapsul",
        "stok_minimum": 15
      },
      "distributor": {
        "id": 2,
        "nama": "PBF Kimia Farma Trading Medan",
        "aturan_retur_bulan": 3
      },
      "tanggal_masuk": "2025-11-20",
      "tanggal_kedaluwarsa": "2026-12-10",
      "batas_retur": "2026-09-10",
      "jumlah_awal": 60,
      "jumlah_saat_ini": 18,
      "harga_beli_satuan": 3500.00,
      "nilai_total": 63000.00,
      "skor_risiko": 0.8210,
      "status_risiko": "tinggi",
      "status_retur": "lewat_batas"
    }
  ],
  "meta": {
    "halaman": 1,
    "limit": 20,
    "total_data": 1409,
    "total_halaman": 71
  }
}
```

---

### 4.2 Detail Batch Tertentu
* **Method & URL:** `GET /api/v1/batches/:id`
* **Akses:** Admin & Karyawan
* **Deskripsi:** Mengambil info detail batch beserta riwayat penyesuaian stoknya.

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Detail batch berhasil dimuat",
  "data": {
    "id": 102,
    "nomor_batch": "KLA-2511-9",
    "obat": {
      "id": 45,
      "nama_obat": "Klindamisin 300mg",
      "satuan": "kapsul"
    },
    "distributor": {
      "id": 2,
      "nama": "PBF Kimia Farma Trading Medan"
    },
    "tanggal_kedaluwarsa": "2026-12-10",
    "batas_retur": "2026-09-10",
    "jumlah_saat_ini": 18,
    "skor_risiko": 0.8210,
    "status_risiko": "tinggi",
    "status_retur": "lewat_batas",
    "riwayat_penyesuaian": [
      {
        "id": 12,
        "tanggal": "2026-08-30T10:15:00Z",
        "jumlah_sebelum": 30,
        "jumlah_sesudah": 18,
        "selisih": -12,
        "alasan": "Pemeriksaan fisik rak B2, 12 kapsul rusak kemasan",
        "petugas": "Karyawan"
      }
    ]
  }
}
```

---

## BAB 5: ENDPOINT PENGINGAT & ALERT (`/api/v1/pengingat`)

Endpoint ini mendukung fitur inti aplikasi: memonitor obat yang mendekati batas retur, kedaluwarsa, dan stok menipis berdasarkan `tanggal_acuan`.

### 5.1 Daftar Seluruh Pengingat Aktif
* **Method & URL:** `GET /api/v1/pengingat`
* **Akses:** Admin & Karyawan
* **Query Params:**
  - `tipe`: `semua` | `retur` | `kedaluwarsa` | `stok_menipis` (default: `semua`)
  - `limit`: integer (default: 50)

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Daftar pengingat aktif berhasil diambil",
  "data": {
    "tanggal_acuan_sistem": "2026-10-31",
    "total_pengingat": 18,
    "ringkasan": {
      "mendesak_retur": 6,
      "mendekati_kedaluwarsa": 8,
      "stok_menipis": 4
    },
    "daftar_item": [
      {
        "batch_id": 108,
        "nama_obat": "Cefixime 100mg Kapsul",
        "nomor_batch": "CFX-2601",
        "distributor": "PBF Enseval Putera Megatrading",
        "sisa_stok": 15,
        "tanggal_kedaluwarsa": "2027-01-15",
        "batas_retur": "2026-11-15",
        "hari_menuju_batas_retur": 15,
        "kategori_alert": "mendesak_retur",
        "status_retur": "bisa_diretur",
        "skor_risiko": 0.89,
        "pesan_peringatan": "Batas retur 15 hari lagi (15 Nov 2026). Segera ajukan retur ke distributor!"
      },
      {
        "batch_id": 84,
        "nama_obat": "Salep Mata Kloramfenikol",
        "nomor_batch": "KLM-2509",
        "distributor": "PBF Antar Mitra Sembada",
        "sisa_stok": 5,
        "tanggal_kedaluwarsa": "2026-11-20",
        "batas_retur": "2026-08-20",
        "hari_menuju_kedaluwarsa": 20,
        "kategori_alert": "mendekati_kedaluwarsa",
        "status_retur": "lewat_batas",
        "skor_risiko": 1.00,
        "pesan_peringatan": "Obat kedaluwarsa 20 hari lagi. Batas retur sudah terlewat (20 Agu 2026)!"
      }
    ]
  }
}
```

---

## BAB 6: ENDPOINT PENYESUAIAN STOK / STOCK OPNAME (`/api/v1/penyesuaian-stok`)

### 6.1 Simpan Penyesuaian Stok Cek Fisik
* **Method & URL:** `POST /api/v1/penyesuaian-stok`
* **Akses:** Admin & Karyawan
* **Deskripsi:** Memperbarui stok fisik suatu batch. Menyimpan log perubahan ke tabel `penyesuaian_stok`, dan menghitung ulang skor risiko batch tersebut.

**Request Body:**
```json
{
  "batch_id": 102,
  "jumlah_sesudah": 14,
  "alasan": "Hasil cek fisik rak A-1 tanggal 31 Okt 2026. 4 tablet hilang/pecah."
}
```

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Stok berhasil disesuaikan",
  "data": {
    "batch_id": 102,
    "jumlah_sebelum": 18,
    "jumlah_sesudah": 14,
    "selisih": -4,
    "skor_risiko_baru": 0.8540,
    "status_risiko": "tinggi",
    "waktu_penyesuaian": "2026-10-31T14:20:00Z"
  }
}
```

**Response 422 Unprocessable (Nilai Negatif):**
```json
{
  "sukses": false,
  "pesan": "Jumlah stok fisik sesudah penyesuaian tidak boleh kurang dari 0",
  "error_kode": "ERR_INVALID_STOCK_VALUE"
}
```

---

### 6.2 Pembacaan Foto Kartu Stok (Fitur Tambahan - Gemini Vision)
* **Method & URL:** `POST /api/v1/penyesuaian-stok/scan-kartu`
* **Akses:** Admin & Karyawan
* **Content-Type:** `multipart/form-data`
* **Deskripsi:** Mengekstrak angka sisa stok dari foto fisik kartu stok apotek untuk mempermudah input pengecekan.

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Angka kartu stok berhasil dibaca. Silakan verifikasi fisik sebelum konfirmasi.",
  "data": {
    "angka_terbaca": 14,
    "tanggal_terakhir_di_kartu": "2026-08-14",
    "keterangan": "Terbaca dari baris terakhir kartu stok"
  }
}
```

---

## BAB 7: ENDPOINT DASHBOARD & ANALISIS (`/api/v1/dashboard`)

### 7.1 Analitik Bulanan
* **Method & URL:** `GET /api/v1/dashboard/analitik?bulan=YYYY-MM`
* **Akses:** Admin
* **Deskripsi:** Mengembalikan empat KPI untuk bulan yang dipilih: nilai persediaan aktif, nilai stok batch berisiko, nilai stok kedaluwarsa yang masih tersisa, dan omzet penjualan. Juga menyertakan rincian omzet per kategori, jumlah unit terjual per bulan untuk 12 bulan hingga bulan terpilih, dan persentase batch per status risiko.
* **Perhitungan:** Semua nilai rupiah memakai harga beli batch `COALESCE(batch_stok.harga, obat.harga_beli_ref)` (sama dengan kolom nilai di tabel inventori; harga acuan obat hanya fallback). Nilai persediaan aktif menjumlahkan `sisa_akhir × harga` untuk batch aktif. Batch berisiko berarti berstatus risiko tinggi atau lewat batas retur, masih memiliki stok, dan tanggal ED berada di bulan terpilih. Stok kedaluwarsa menghitung batch aktif yang masih memiliki stok, tanggal ED di bulan terpilih, dan **sudah tidak bisa diretur** (`batas_retur` kosong atau `status_retur` = `lewat_batas`/`tidak_bisa_diretur`). Penjualan hanya transaksi `jenis IN ('umum','resep')` (retur dan kedaluwarsa tidak dihitung). Omzet = jumlah terjual × harga beli batch (data belum punya harga jual, jadi angka ini setara nilai pokok penjualan). `penjualan_per_kategori` mengelompokkan omzet berdasarkan `obat.kategori`, diurutkan dari total tertinggi ke terendah. `penjualan_12_bulan` menjumlahkan `transaksi_keluar.jumlah` (umum & resep) per bulan, termasuk bulan tanpa transaksi yang dikembalikan dengan total `0`; periodenya berurutan dari 11 bulan sebelum bulan terpilih hingga bulan terpilih. `distribusi_status_risiko` mengelompokkan seluruh batch aktif (`status_aktif = true`, `sisa_akhir > 0`, bukan `sudah_diretur`/`dibuang`) menurut `status_risiko`; nilai kosong masuk sebagai `belum_tersedia`, dan persentase dihitung dari jumlah batch aktif. Nilai uang dikembalikan `null` bila ada batch yang harga beli dan harga acuan obatnya sama-sama kosong, bukan dianggap nol.

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Analitik bulanan berhasil dimuat",
  "data": {
    "bulan": "2026-11",
    "nilai_persediaan_aktif": 185420000,
    "jumlah_batch_berisiko": 5,
    "nilai_stok_berisiko": 2850000,
    "nilai_stok_kedaluwarsa": 825000,
    "omzet_penjualan": 14250000,
    "penjualan_per_kategori": [
      { "kategori": "Antibiotik", "total_penjualan": 8000000 },
      { "kategori": "Analgesik", "total_penjualan": 6250000 }
    ],
    "penjualan_12_bulan": [
      { "bulan": "2025-12", "total_penjualan": 0 },
      { "bulan": "2026-01", "total_penjualan": 15 },
      { "bulan": "2026-02", "total_penjualan": 0 },
      { "bulan": "2026-03", "total_penjualan": 0 },
      { "bulan": "2026-04", "total_penjualan": 0 },
      { "bulan": "2026-05", "total_penjualan": 0 },
      { "bulan": "2026-06", "total_penjualan": 0 },
      { "bulan": "2026-07", "total_penjualan": 0 },
      { "bulan": "2026-08", "total_penjualan": 0 },
      { "bulan": "2026-09", "total_penjualan": 0 },
      { "bulan": "2026-10", "total_penjualan": 0 },
      { "bulan": "2026-11", "total_penjualan": 0 }
    ],
    "distribusi_status_risiko": [
      { "status_risiko": "tinggi", "jumlah_batch": 10, "persentase": 50.00 },
      { "status_risiko": "sedang", "jumlah_batch": 6, "persentase": 30.00 },
      { "status_risiko": "rendah", "jumlah_batch": 4, "persentase": 20.00 }
    ]
  }
}
```

`bulan` wajib berformat `YYYY-MM`; format bulan tidak valid menghasilkan `400 ERR_VALIDASI`.

---

## BAB 8: ENDPOINT PENGATURAN SISTEM (`/api/v1/pengaturan`)

Pengelolaan inti diatur oleh Pemilik (`admin`), sedangkan `karyawan` dapat mengakses sub-menu Pengaturan yang diizinkan melalui konfigurasi `Hak Akses Karyawan` (khusus SOP bersifat hanya baca bagi `karyawan`).

### 8.1 Daftar Pengaturan Aktif
* **Method & URL:** `GET /api/v1/pengaturan`
* **Akses:** Semua Pengguna Login (`admin | karyawan`)
* **Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Pengaturan sistem berhasil dimuat",
  "data": {
    "tanggal_acuan": "2026-10-31",
    "stok_minimum_default": 10,
    "batas_kedaluwarsa_warning_hari": 90,
    "batas_retur_warning_hari": 30
  }
}
```

---

### 8.2 Simpan Perubahan Pengaturan
* **Method & URL:** `PUT /api/v1/pengaturan`
* **Akses:** Admin atau Karyawan dengan izin `operasional: true` (dari `/pengaturan/akses-karyawan`)
* **Request Body:**
```json
{
  "tanggal_acuan": "2026-10-31",
  "stok_minimum_default": 12,
  "batas_kedaluwarsa_warning_hari": 90,
  "batas_retur_warning_hari": 30
}
```
**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Pengaturan sistem berhasil diperbarui",
  "data": { ... }
}
```

---

### 8.3 Daftar Aturan Retur Per Distributor
* **Method & URL:** `GET /api/v1/pengaturan/aturan-retur`
* **Akses:** Semua Pengguna Login (`admin | karyawan`)
* **Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Aturan retur per distributor berhasil dimuat",
  "data": [
    {
      "distributor_id": 1,
      "kode_distributor": "DST-001",
      "nama_distributor": "PBF Anugrah Argon Medica Medan",
      "bulan_sebelum_kedaluwarsa": 6,
      "keterangan": "Default pabrik 6 bulan"
    },
    {
      "distributor_id": 3,
      "kode_distributor": "DST-003",
      "nama_distributor": "PBF Bina Farma Medan",
      "bulan_sebelum_kedaluwarsa": 1,
      "keterangan": "Aturan ketat dari distributor, konfirmasi Pemilik Apotek"
    },
    {
      "distributor_id": 7,
      "kode_distributor": "DST-007",
      "nama_distributor": "PBF Sinar Harapan Farma",
      "bulan_sebelum_kedaluwarsa": 0,
      "keterangan": "Tidak menerima retur barang konsinyasi/promo"
    }
  ]
}
```

---

### 8.4 Ubah Aturan Retur Distributor
* **Method & URL:** `PUT /api/v1/pengaturan/aturan-retur/:distributor_id`
* **Akses:** Admin atau Karyawan dengan izin `rekanan: true`
* **Deskripsi:** Memperbarui aturan retur. Backend akan langsung mengkalkulasi ulang kolom `batas_retur` pada semua batch terkait di database.

**Request Body:**
```json
{
  "bulan_sebelum_kedaluwarsa": 3,
  "keterangan": "Perjanjian baru per 1 November 2026"
}
```

**Response 200 OK:**
```json
{
  "sukses": true,
  "pesan": "Aturan retur berhasil diperbarui. 48 batch terkait telah dihitung ulang batas returnya.",
  "data": {
    "distributor_id": 3,
    "bulan_sebelum_kedaluwarsa": 3,
    "total_batch_terdampak": 48
  }
}
```

---

### 8.5 Pengaturan Hak Akses Menu Karyawan
* **Method & URL:** `GET /api/v1/pengaturan/akses-karyawan` & `PUT /api/v1/pengaturan/akses-karyawan`
* **Akses:** `GET` untuk `admin | karyawan`, `PUT` khusus `admin` (Pemilik)
* **Deskripsi:** Mengambil dan menyimpan izin 10 sub-menu Pengaturan yang dapat dibuka oleh akun `karyawan`. Default: `preferensi`, `ai`, `bantuan` bernilai `true`; selainnya `false`.

**Request/Response `data`:**
```json
{
  "identitas": false,
  "legalitas": false,
  "dokumen": false,
  "operasional": false,
  "rekanan": false,
  "kategori": false,
  "preferensi": true,
  "ai": true,
  "cadangan": false,
  "bantuan": true
}
```

---

## BAB 9: KONTRAK LAYANAN MICROSERVICE AI (FASTAPI)

Bagian ini adalah acuan komunikasi internal antara **Backend Express.js** dan **FastAPI Service (Fachri)**.

### 9.1 Endpoint Prediksi Risiko Batch (Satuan & Massal)
* **Method & URL (Satuan):** `POST http://fastapi-ai-service/predict-risk`
* **Method & URL (Massal, dipakai job malam 02:00 WIB):** `POST http://fastapi-ai-service/predict-risk/batch` (menerima `{ "items": [ { "batch_id"?, ...fitur } ] }`, membalas `{ "model_used", "total", "results": [...] }`; backend otomatis jatuh kembali ke `/predict-risk` satuan bila endpoint `/batch` belum tersedia)
* **Headers:** `X-Internal-Secret: <shared_token>` (diverifikasi bila `INTERNAL_SECRET` diset pada AI service)

**Request Body (Batch Features):**
```json
{
  "batch_id": 102,
  "distributor_id": 3,
  "jumlah_awal": 50,
  "jumlah_saat_ini": 50,
  "harga_beli_satuan": 42000.0,
  "sisa_hari_ke_kedaluwarsa": 348,
  "sisa_hari_ke_batas_retur": 165,
  "aturan_retur_bulan": 3,
  "rasio_stok_tersisa": 1.0
}
```

**Response 200 OK:**
```json
{
  "sukses": true,
  "batch_id": 102,
  "skor_risiko": 0.8145,
  "kategori_risiko": "tinggi",
  "faktor_kunci": [
    "Sisa hari ke batas retur di bawah median kategori",
    "Distributor memiliki histori retur rendah"
  ]
}
```

### 9.2 Endpoint Ekstraksi Faktur (Gemini Multimodal Proxy)
* **Method & URL:** `POST http://fastapi-ai-service/extract-invoice`
* **Headers:** `Content-Type: multipart/form-data`
* **Payload:** `image`: byte stream gambar faktur

**Response 200 OK:**
Struktur JSON terstandarisasi yang berisi nomor faktur, distributor, dan array item obat (nama, batch, exp_date, qty, unit_price).

---

## BAB 10: INTEGRASI MODUL TAMBAHAN & PENYESUAIAN FRONTEND TERBARU

Bagian ini merangkum titik data tambahan yang saat ini dipakai modul frontend (`api.js`, `fileTools.js`, dan halaman operasional terkait):

### 10.1 Impor Multi-Format, Batch Kustom & Opname Massal
- `POST /api/v1/faktur/ekstrak` (alias `/faktur/ekstraksi`): foto/PDF diproses server-side melalui AI service (Gemini) dengan `x-internal-secret`; Excel/CSV/Word/TXT/JSON diparse lokal di frontend. Tidak ada token AI yang diketik dari browser.
- `POST /api/v1/obat` (`wajibLogin`): Menambahkan master obat baru (`nama_obat`, `distributor_id` opsional, `kategori`, `satuan`, `harga_beli_ref`, `perlu_resep`, `stok_minimum`).
- `POST /api/v1/batches` (`POST /api/v1/faktur/simpan-batch`): Menerima item dengan `obat_id` maupun item baru yang hanya membawa `nama_obat` (+ opsional `satuan`/`kategori`); backend mencocokkan nama obat (case-insensitive) atau otomatis membuat baris master obat baru dalam transaksi yang sama.
- `POST /api/v1/penyesuaian-stok/massal`: Menerima daftar penyesuaian stok fisik hasil impor dokumen. Endpoint ini memperbarui batch yang sudah ada berdasarkan `batch_id`/`nomor_batch`, atau otomatis membuat obat & batch awal baru jika baris membawa `nama_obat` dan `tanggal_kedaluwarsa` valid (`jumlah_diperbarui`, `jumlah_dibuat`).

### 10.2 Notifikasi Header & Kalender Operasional
- `GET /api/v1/pengingat/notifikasi` (atau derivasi dari `/pengingat`): Menyediakan daftar peringatan ringkas untuk dropdown lonceng di header (`id`, `title`, `nama_obat`, `nomor_batch`, `detail`, `tone`, `targetPage`).
- Catatan / pengingat harian pada halaman Kalender disinkronkan lintas shift melalui tabel `catatan_kalender`:
  - `GET /api/v1/kalender/catatan` (filter opsional `?tanggal=YYYY-MM-DD`, `?bulan=YYYY-MM` atau `?bulan=11&tahun=2026`, `?kategori=merah|pbf|opname`)
  - `POST /api/v1/kalender/catatan` (`{ tanggal, teks, kategori, selesai? }`, respons `201 Created`)
  - `PATCH /api/v1/kalender/catatan/:id` (`{ tanggal?, teks?, kategori?, selesai? }`)
  - `DELETE /api/v1/kalender/catatan/:id`
- Ekspor kalender `.ics` (`GET /api/v1/kalender/export.ics` / `GET /api/v1/kalender/ekspor-ics?bulan=YYYY-MM`) dan `.csv` klien.

### 10.3 Pengaturan Profil, Master Kategori, SOP, Folder Rak, Cache & Cadangan
- Profil sarana apotek (`nama_apotek`, `pimpinan`, `apoteker_pj`, `sia`, `sipa`, `alamat`, `telepon`, `whatsapp`, `email`, `jam_operasional`, `catatan_kaki_surat`, `format_no_retur`, `tanda_tangan_apj`, `logo_url`; tanpa atribut `nib`).
- Pengelolaan master distributor PBF (tambah & hapus), daftar kategori obat (`nama`, `jenis`, `stok_minimum`), folder lokasi rak & pemetaan rak per batch (`GET /api/v1/pengaturan/rak` & `PUT /api/v1/pengaturan/rak` untuk `wajibLogin`, payload `{ folders: Array, batch_map: Object }` tersimpan di kunci `pengaturan.lokasi_rak`), daftar urutan langkah panduan SOP CDOB (`[{ id, teks }]`), serta matriks izin karyawan (`akses-karyawan`).
- **Cache Penyimpanan Dua Lapis**:
  - **Backend**: Cache in-memory ber-TTL singkat (`CACHE_TTL_MS`, default 15 detik untuk data dinamis dan 60 detik untuk data master, terisolasi per `role`, ter-bypass bila header `Cache-Control: no-cache` / `X-Bypass-Cache: 1` dikirim, serta terinvalidasi sinkron pada setiap mutasi `POST`/`PUT`/`PATCH`/`DELETE` `2xx` dan pasca pembaruan risiko malam). Header diagnostik: `X-Cache: HIT | MISS | BYPASS` dan `X-Cache-Age`.
  - **Frontend**: Cache L1 memori + L2 IndexedDB (`simaaf_api_cache_v1`) dengan strategi *Stale-While-Revalidate*, deduplikasi request paralel, isolasi per akun/peran, auto-hapus saat logout/`401`, fallback **mode baca-saja (Read-Only)** saat offline, dan panel manajemen cache di tab **Pengaturan → Cadangan & Data**.
- Bundel cadangan/pemulihan JSON pada menu Pengaturan mencakup `profile`, `settings`, `distributors`, `kategori`, `sop_steps`, `karyawan_settings_access`, `batches`, `logs`, `return_logs`, dan `disposal_logs`.

### 10.4 Laporan & Audit Lintas Batch, Aksi Batch & Ekspor Dokumen
- **Audit Terpadu Lintas Batch (`GET /api/v1/penyesuaian-stok`, `GET /api/v1/retur`, `GET /api/v1/pembuangan`)**: Halaman `LaporanAuditPage.jsx` menggabungkan 3 sumber log lintas batch dari backend/mock (`stock_logs`, `return_logs`, `disposal_logs`) dengan filter klien `kategori` (`semua | opname | retur | pemusnahan | penjualan`), `q`, `petugas` (`pemilik | karyawan`), `dampak` (`berkurang | bertambah | tetap`), `dari` (`YYYY-MM-DD`), `sampai` (`YYYY-MM-DD`), serta ringkasan stok aktif dan nilai retur per distributor PBF.
- **Riwayat Barang Keluar Baca-Saja (`GET /api/v1/transaksi-keluar` & `GET /api/v1/batches/:id/transaksi-keluar`, `wajibLogin`)**: Menampilkan data historis `transaksi_keluar` (15.458 baris, Nov 2025 – Okt 2026, `sumber_data: "simulasi_historis"`) secara baca-saja dengan paginasi server-side (`page`, `limit` default 50 maks 200), filter `batch_id`, `search`, `kategori` (Jenis Obat dari `obat.kategori`, mendukung multi-nilai dipisahkan koma mis. `Antibiotik,Vitamin`), `jenis` (`semua | umum | resep | retur | kedaluwarsa`, mendukung multi-nilai dipisahkan koma mis. `umum,resep`), `dari`, `sampai`, pengurutan kolom `sort_by` (`transaksi_id | tanggal | batch_id | nama_obat | kategori | jumlah | jenis`) & `sort_dir` (`asc | desc`), serta agregat `ringkasan` (`total_transaksi`, `total_unit`, `per_jenis`, `periode`, `daftar_kategori`). Endpoint per-batch juga menyertakan blok `rekonsiliasi` (`jumlah_awal`, `total_keluar`, `jumlah_saat_ini`, `selisih_lain`, `per_jenis`). Tidak menyediakan endpoint input baru.
- **Tindakan Batch Retur, Dibuang & Prioritas Jual**:
  - `POST /api/v1/retur` & `GET /api/v1/retur`: Memproses pengembalian batch ke PBF (menurunkan stok, menandai `sudah_diretur` jika stok 0) dan mengambil riwayat retur (`nama_distributor`, `jumlah_diretur`, `nilai_retur`, `catatan`, `petugas`, `tanggal`).
  - `POST /api/v1/batches/:id/buang` & `GET /api/v1/pembuangan`: Mencatat pemusnahan batch kedaluwarsa (`jumlah_dibuang`, `nilai_dibuang`, `alasan`, `petugas`, `tanggal`) dan menandai `status_retur`/`status_batch: "dibuang"` bila stok habis.
  - `PATCH /api/v1/batches/:id/prioritas-jual`: Menandai batch lewat batas retur yang belum kedaluwarsa (`prioritas_jual: true`) beserta opsional pencatatan unit terjual ke log stok.
- **Cek Risiko AI (`PrediksiRisiko.jsx`) & Pengaturan (`liveApi.js`)**: Menu `Cek Risiko AI` kini memanggil proxy backend **`POST /api/v1/risiko/simulasi`** (`wajibLogin`) yang meneruskan ke FastAPI (`POST /predict-risk`) dengan `X-Internal-Secret` dari sisi server (atau mengembalikan simulasi stub bertanda `mode_simulasi: true` bila `PREDIKSI_MODE=stub`). Konfigurasi `akses-karyawan` kini tersimpan di tabel `pengaturan` melalui `GET /api/v1/pengaturan/akses-karyawan` (`wajibLogin`) dan `PUT /api/v1/pengaturan/akses-karyawan` (`admin` saja), serta mengendalikan RBAC dinamis untuk `PUT /pengaturan` (`operasional`), `PUT /pengaturan/aturan-retur/:id` + `POST/DELETE /distributor` (`rekanan`), `PUT /pengaturan/profil` (`identitas|legalitas|dokumen`), dan `PUT /pengaturan/kategori` (`kategori`), sedangkan `PUT /pengaturan/sop` tetap khusus `admin`.
- **Ekspor Dokumen**: Pilihan `CSV` berjalan penuh di browser (`fileTools.js`); format `PDF`, `Word`, `Excel`, `XLSX`, `JSON`, dan `Cetak` disiapkan melalui antarmuka ekspor klien/lanjutan.
