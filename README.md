# SIMAAF — Sistem Pemantauan Stok dan Kedaluwarsa Apotek

Capstone Project Asah 2026 (Dicoding x GoTo) · Tim **A26-CS114** · Mitra UMKM: **Apotek Asahan Farma**, Kisaran Timur, Sumatera Utara.

SIMAAF membantu apotek kecil mencegah kerugian dari obat kedaluwarsa. Aplikasi ini mencatat stok **per batch**, menghitung **batas retur** ke tiap distributor (PBF), mengingatkan batch yang harus segera diretur atau diprioritaskan jual, dan memakai model AI untuk memperkirakan **risiko batch kedaluwarsa sebelum habis terjual**.

| | |
|---|---|
| Aplikasi (frontend) | https://demosimaaf.web.id (cadangan: https://simaaf-demo.vercel.app) |
| Backend API | https://simaaf.43-173-39-25.sslip.io/api/v1 (cek: `/api/v1/health`) |
| Model AI (`model_risk.joblib`) | `<link Google Drive, akses untuk capstone@student.devacademy.id>` |
| Dokumentasi lengkap | [`docs/`](docs/README.md) |

---

## Fitur Utama

| Fitur | Keterangan |
|---|---|
| **Input faktur** | Barang masuk dicatat per batch (nomor batch, tanggal kedaluwarsa, jumlah, harga). Faktur bisa diisi manual, diimpor dari Excel/CSV, atau diekstrak dari foto faktur dengan Token AI (Gemini/OpenAI). Hasil ekstraksi selalu ditinjau di tabel koreksi sebelum disimpan. |
| **Batas retur otomatis** | `batas_retur = tanggal kedaluwarsa − aturan retur distributor (bulan)`. Distributor tanpa retur ditandai `tidak_bisa_diretur`. |
| **Pengingat & retur** | Daftar batch yang mendekati batas retur, mendekati kedaluwarsa, atau stoknya menipis. Batch bisa dicatat diretur, dibuang, atau diprioritaskan jual. |
| **Prediksi risiko (AI)** | Skor 0–1 per batch dari model klasifikasi (FastAPI + scikit-learn), diperbarui otomatis setiap malam. |
| **Stok opname** | Penyesuaian jumlah fisik per batch atau massal, lengkap dengan log audit. |
| **Kalender PBF** | Batas retur dan tanggal kedaluwarsa dalam tampilan kalender, bisa diekspor ke `.ics`. |
| **Dashboard** | Ringkasan nilai stok, batch berisiko, dan antrean tindakan. |
| **Dua peran** | `admin` (pemilik) dan `karyawan`. Pengaturan dan data master khusus admin. |

## Arsitektur

```
Browser (laptop / HP)
   │
   ▼
Frontend  React 18 + Vite + Tailwind CSS ............ Vercel
   │  REST /api/v1  (JWT Bearer)
   ▼
Backend   Node.js 22 + Express + Joi ......... VPS (Docker + Caddy HTTPS)
   │                         │
   │ HTTP internal Docker    │ SQL (pg, connection pool)
   ▼                         ▼
AI Service FastAPI ... VPS   Database PostgreSQL ......... Supabase
 └─ /predict-risk (scikit-learn)

Penjadwal di backend ── setiap 02:00 WIB ──► hitung ulang skor risiko semua batch aktif
```

Frontend **tidak** memanggil AI service atau database secara langsung; data selalu lewat backend Express. AI service tidak dibuka ke internet, hanya bisa diakses backend lewat jaringan internal Docker. Pengecualian sementara: ekstraksi foto faktur dipanggil dari browser memakai Token AI milik pengguna.

## Struktur Repositori

```
apotekasahan/
├── frontend/          React + Vite (halaman, komponen, services/api.js)
├── backend/
│   ├── src/app.js, server.js   server Express, CORS, /api/v1
│   ├── src/auth.js, routes/    login JWT, middleware peran, data master
│   ├── src/bisnis/             logika bisnis (domain, services, repositories)
│   ├── src/jobs/               job pembaruan risiko malam
│   ├── db/migrations-supabase/ migrasi yang DIPAKAI (Supabase)
│   └── test/                   tes node:test
├── ai-service/        FastAPI + model risiko + skrip pelatihan
├── docs/              SRS, desain database, kontrak API, UI, uji, panduan
├── deploy/            docker-compose + Caddyfile untuk VPS
└── .github/workflows/ tes otomatis, deploy Vercel, pemicu manual risiko malam
```

## Menjalankan di Lokal

Prasyarat: **Node.js ≥ 22**, **Python 3.11+**, dan akses ke database PostgreSQL (Supabase).

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env        # isi DATABASE_URL, JWT_SECRET, CORS_ORIGIN
npm run db:migrate:supabase # sekali saja: tabel pendukung + akun awal
npm run dev                 # http://localhost:5000/api/v1/health
npm test                    # menjalankan seluruh tes
```

### 2. AI Service

```bash
cd ai-service
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --port 8002
```

Lalu set `PREDIKSI_MODE=http` dan `PREDIKSI_URL=http://127.0.0.1:8002` di `backend/.env`.

#### Dashboard analitik Streamlit

Dashboard lokal di folder dokumentasi menampilkan kartu KPI, pie chart status risiko batch, tren penjualan 12 bulan, dan bar chart nilai penjualan per kategori seperti menu Dashboard Analitik web. Dashboard tidak menampilkan EDA distribusi/probabilitas, membaca `model_risk.joblib` dan workbook analisis, serta tidak melatih atau menimpa model.

1. Jalankan notebook `datascience-documentation/Analisis_Data_Apotek_Asahan_Farma.ipynb` sampai cell ekspor dataset training selesai. Outputnya adalah `ai-service/data-apotek-bersih-notebook.xlsx`.
2. Dari root repository, pasang dependency dan jalankan aplikasi:

```bash
cd .\datascience-documentation
python -m pip install -r requirements-streamlit.txt
python -m streamlit run streamlit_app.py
```

Jika workbook hasil notebook belum ada, aplikasi memberi peringatan dan memakai workbook referensi `ai-service/data-apotek-bersih.xlsx`. Workbook lain dapat diunggah lewat sidebar. Untuk melatih ulang model, setelah ekspor notebook selesai jalankan `python .\ai-service\train_model.py`.

Screenshot dashboard disimpan di `datascience-documentation/screenshots/streamlit-dashboard.png` dengan resolusi **1920 × 1080 piksel**.

### 3. Frontend

```bash
cd frontend
npm install
cp .env.example .env         # VITE_USE_MOCK=false agar memakai backend sungguhan
npm run dev                  # http://localhost:5173
```

## Environment Variable

Nilai rahasia **hanya** diisi di `.env` lokal, `deploy/.env` di VPS, dashboard Vercel, atau GitHub Secrets. Jangan pernah di-commit atau dibagikan di channel grup.

| Variabel | Lokasi | Keterangan |
|---|---|---|
| `DATABASE_URL` | backend | Connection string Supabase (Session Pooler, port 5432) |
| `DATABASE_SSL` | backend | `true` untuk Supabase |
| `JWT_SECRET` | backend | String acak minimal 32 karakter. Wajib bila `DATABASE_URL` terisi atau `NODE_ENV=production` (server menolak start kalau kosong) |
| `JWT_EXPIRES_IN` | backend | Default `12h` |
| `CORS_ORIGIN` | backend | Daftar origin dipisah koma, misal `https://demosimaaf.web.id`. Varian `www.` otomatis ikut diizinkan. Kosong = semua request browser ditolak |
| `PREDIKSI_MODE` | backend | `http`, `stub`, atau `mati` |
| `PREDIKSI_URL` / `PREDIKSI_SECRET` | backend | Alamat dan kunci AI service |
| `CRON_SECRET` | backend + GitHub Secrets | Pengaman endpoint job risiko malam |
| `SEED_ADMIN_PASSWORD` / `SEED_KARYAWAN_PASSWORD` | backend | Password akun awal saat migrasi. Wajib, minimal 8 karakter, bukan password demo. Akun lama bisa diganti lewat `PASSWORD_BARU=... npm run db:ganti-password -- <email>` |
| `IZINKAN_HEADER_PERAN` | backend | Hanya untuk uji lokal. Server menolak start bila `true` saat `DATABASE_URL` terisi |
| `VITE_API_BASE_URL` | frontend | URL backend + `/api/v1` |
| `VITE_USE_MOCK` | frontend | `false` untuk produksi |
| `JADWAL_RISIKO_AKTIF` / `JADWAL_RISIKO_JAM` | backend | Penjadwal pembaruan risiko di backend. Di VPS: `true` dan `02:00` (WIB) |
| `BACKEND_API_URL` | GitHub Secrets (opsional) | Dipakai workflow `risiko-malam.yml` bila dipicu manual dari tab Actions |
| `AI_SERVICE_URL` | GitHub Secrets (opsional) | Warm-up AI service pada workflow `risiko-malam.yml` (tidak dipakai di VPS) |
| `INTERNAL_SECRET` | ai-service (opsional) | Jika diisi, harus sama dengan `PREDIKSI_SECRET` backend pada header `X-Internal-Secret` |

## Deploy

| Komponen | Platform | Catatan |
|---|---|---|
| Frontend | Vercel | Root build diatur di `vercel.json`. Set `VITE_API_BASE_URL` dan `VITE_USE_MOCK=false`. Deploy otomatis setiap push ke `main`. |
| Backend + AI Service | VPS (Docker Compose) | Salin `deploy/.env.example` jadi `deploy/.env` lalu isi. Dari folder `deploy/`: `sudo docker compose up -d --build`. HTTPS lewat Caddy di host (blok `deploy/Caddyfile`). Setelah `git pull`, jalankan perintah yang sama untuk memperbarui. |
| Database | Supabase | Migrasi lewat `npm run db:migrate:supabase`. RLS aktif tanpa policy publik. |

Setiap push ke `main` juga menjalankan tes backend dan build frontend lewat workflow `tes.yml` di GitHub Actions.

## Data

Data yang dipakai adalah **data simulasi** yang disusun dari pola operasional apotek mitra (nama distributor disamarkan). Rentang transaksi sampai **31 Oktober 2026**, sehingga `tanggal_acuan` di pengaturan diset ke tanggal itu. Proses pembersihan ada di `ai-service/data-apotek-bersih.xlsx` (sheet `00_README` s.d. `03_kamus_data`).

Lihat [README Data Science — pemenuhan checklist](datascience-documentation/README.md#12-pemenuhan-checklist-data-science) untuk pertanyaan bisnis, proses wrangling, cara menggunakan dataset, alur integrasi, evaluasi model, dan keterbatasan yang masih perlu ditindaklanjuti.

## Tim

| Nama | Peran | Bagian |
|---|---|---|
| Charlene Silver | AI Full-Stack Developer | Kerangka backend, autentikasi, desain database, dokumentasi |
| Dio Stania Adinata | AI Full-Stack Developer | Logika bisnis, integrasi Supabase dan model risiko, pengujian |
| Nugroho Anjar Abidin | AI Full-Stack Developer | Frontend, deploy Vercel |
| Kendrick Raphael Ticoalu | Data Science | Dataset, dashboard analitik |
| Umar Faruq Manek | Data Science | Data wrangling, analisis retur dan kedaluwarsa, setup Supabase |
| Fachri Abdullah Shiddiq | AI Engineer | Model risiko, ekstraksi faktur Gemini, FastAPI |
