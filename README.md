# SIMAAF - Sistem Pemantauan Stok dan Kedaluwarsa Apotek

Capstone Project Asah 2026 (Dicoding x GoTo) · Tim **A26-CS114** · Mitra UMKM: **Apotek Asahan Farma**, Kisaran Timur, Sumatera Utara.

SIMAAF membantu apotek kecil mencegah kerugian dari obat kedaluwarsa. Aplikasi ini mencatat stok **per batch**, menghitung **batas retur** ke tiap distributor (PBF), mengingatkan batch yang harus segera diretur atau diprioritaskan jual, dan memakai model AI untuk memperkirakan **risiko batch kedaluwarsa sebelum habis terjual**.

| | |
|---|---|
| Aplikasi (frontend) | https://demosimaaf.web.id (cadangan: https://simaaf-demo.vercel.app) |
| Backend API | https://simaaf.43-173-39-25.sslip.io/api/v1 (cek: `/api/v1/health`) |
| Model AI (`model_risk.joblib`) | https://drive.google.com/file/d/1ogDw6GHHelZwqr1UyyDR0UBdh4e0w440/view?usp=sharing (salinan juga ada di [`ai-service/model_risk.joblib`](ai-service/model_risk.joblib)) |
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
 ├─ /predict-risk (scikit-learn)
 ├─ /predict-risk/batch (scikit-learn)
 └─ /ocr-faktur (Gemini, GEMINI_API_KEY server-side)

Penjadwal di backend ── setiap 02:00 WIB ──► hitung ulang skor risiko semua batch aktif
```

Frontend **tidak** memanggil AI service atau database secara langsung. Semua akses lewat backend Express - termasuk unggah foto faktur dan foto kartu stok (`POST /api/v1/faktur/ekstrak`, `mode` = `faktur` atau `kartu_stok`) yang diteruskan backend ke FastAPI `/ocr-faktur` dengan `X-Internal-Secret`. AI service tidak dibuka ke internet, hanya bisa diakses backend lewat jaringan internal Docker. Tidak ada token AI yang diketik pengguna di browser.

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
cp .env.example .env         # isi GEMINI_API_KEY untuk OCR faktur (opsional untuk prediksi risiko)
python train_model.py        # latih ulang & tulis model_risk.joblib + feature_importance.png
python evaluasi_model.py     # tulis ulang EVALUASI_MODEL.md dari pipeline yang sama
uvicorn main:app --port 8002
```

Isi `GEMINI_API_KEY` dan (opsional) `INTERNAL_SECRET` di `ai-service/.env`. Lalu set di `backend/.env`: `PREDIKSI_MODE=http`, `AI_SERVICE_URL=http://127.0.0.1:8002` (fallback `PREDIKSI_URL`), dan `PREDIKSI_SECRET` sama dengan `INTERNAL_SECRET`.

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
| `PREDIKSI_URL` / `PREDIKSI_SECRET` | backend | Alamat dan kunci AI service untuk prediksi risiko |
| `AI_SERVICE_URL` | backend (dan GitHub Secrets) | Alamat AI service untuk OCR faktur + warm-up workflow risiko malam (fallback ke `PREDIKSI_URL`) |
| `OCR_TIMEOUT_MS` | backend | Timeout panggilan OCR dari backend ke AI service (default `60000`) |
| `GEMINI_API_KEY` | ai-service | Kunci Gemini **server-side** untuk OCR faktur; jangan pernah dikirim ke browser |
| `GEMINI_MODEL` | ai-service | Satu model atau daftar dipisah koma, dicoba berurutan bila model depan sibuk/kuota habis/timeout. Default `gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite`; opsional `GEMINI_THINKING_LEVEL` (default `LOW`), `GEMINI_TIMEOUT_MS` per model (default `22000`), `GEMINI_TOTAL_TIMEOUT_MS` (default `50000`) |
| `CORS_ORIGINS` / `MAX_OCR_BYTES` | ai-service | Opsional: origin CORS dipisah koma (default `*`) dan batas ukuran berkas OCR (default 12MB) |
| `CRON_SECRET` | backend + GitHub Secrets | Pengaman endpoint job risiko malam |
| `SEED_ADMIN_PASSWORD` / `SEED_KARYAWAN_PASSWORD` | backend | Password akun awal saat migrasi. Wajib, minimal 8 karakter, bukan password demo. Akun lama bisa diganti lewat `PASSWORD_BARU=... npm run db:ganti-password -- <email>` |
| `IZINKAN_HEADER_PERAN` | backend | Hanya untuk uji lokal. Server menolak start bila `true` saat `DATABASE_URL` terisi |
| `VITE_API_BASE_URL` | frontend | URL backend + `/api/v1` |
| `VITE_USE_MOCK` | frontend | `false` untuk produksi (label `Data Simulasi` dan mode mock ikut nonaktif) |
| `JADWAL_RISIKO_AKTIF` / `JADWAL_RISIKO_JAM` | backend | Penjadwal pembaruan risiko di backend. Di VPS: `true` dan `02:00` (WIB) |
| `BACKEND_API_URL` | GitHub Secrets (opsional) | Dipakai workflow `risiko-malam.yml` bila dipicu manual dari tab Actions |
| `AI_SERVICE_URL` | GitHub Secrets (opsional) | Warm-up AI service pada workflow `risiko-malam.yml` (tidak dipakai di VPS) |
| `GEMINI_API_KEY` | ai-service (`deploy/.env`) | Kunci Gemini untuk OCR faktur & kartu stok. Hanya di server, tidak pernah di frontend |
| `INTERNAL_SECRET` | ai-service (opsional) | Jika diisi, harus sama dengan `PREDIKSI_SECRET` backend pada header `X-Internal-Secret` |

## Deploy

| Komponen | Platform | Catatan |
|---|---|---|
| Frontend | Vercel | Root build diatur di `vercel.json`. Set `VITE_API_BASE_URL` dan `VITE_USE_MOCK=false`. Deploy otomatis setiap push ke `main`. |
| Backend + AI Service | VPS (Docker Compose) | Salin `deploy/.env.example` jadi `deploy/.env` lalu isi. Dari folder `deploy/`: `sudo docker compose up -d --build`. HTTPS lewat Caddy di host (blok `deploy/Caddyfile`). Setelah `git pull`, jalankan perintah yang sama untuk memperbarui. |
| Database | Supabase | Migrasi lewat `npm run db:migrate:supabase`. RLS aktif tanpa policy publik. |

Setiap push ke `main` juga menjalankan tes backend dan build frontend lewat workflow `tes.yml` di GitHub Actions.

## Model AI & Metrik Evaluasi

Model risiko (`ai-service/model_risk.joblib`) adalah **Random Forest** dengan 13 fitur yang sama persis dengan kontrak `ai-service/main.py::_bangun_baris`. Evaluasi memakai *time-based split* (latih cutoff ≤ 2026-07-31, uji 2026-08-01 s.d. 2026-10-31) setelah perbaikan *temporal leakage* pada `rata_rata_penjualan_harian` (hanya penjualan normal sebelum `tgl_masuk`).

| Model (data uji 56 batch) | F1-Score | Precision | Recall | Accuracy | ROC-AUC |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Aturan Sederhana (Baseline) | 0.4375 | 0.2979 | 0.8235 | 0.3571 | - |
| **Random Forest (dipilih)** | **0.5714** | **0.5556** | **0.5882** | **0.7321** | **0.8205** |
| Logistic Regression | 0.5517 | 0.6667 | 0.4706 | 0.7679 | 0.7496 |
| XGBoost (opsional, jika terpasang) | 0.5789 | 0.5238 | 0.6471 | 0.7143 | 0.7315 |
| HistGradientBoosting (scikit-learn) | 0.5143 | 0.5000 | 0.5294 | 0.6964 | 0.7255 |

**Alasan pemilihan Random Forest:** ROC-AUC tertinggi di antara semua model ML (0,8205), F1 stabil (0,5714), hanya membutuhkan `scikit-learn` + `joblib` sehingga ringan di VPS, dan tetap memberi skor probabilitas 0–1 untuk prioritas tindakan (berbeda dari baseline aturan yang hanya biner). Metrik lengkap, alasan, dan keterbatasan ada di [`ai-service/EVALUASI_MODEL.md`](ai-service/EVALUASI_MODEL.md). Angka pada README lama (F1 0,63 / ROC-AUC 0,87) berasal dari perhitungan yang masih mengandung *data leakage* dan sudah diganti.

**Keseimbangan kelas (class imbalance):** pada data cutoff ≤ 2026-10-31 terdapat 233 batch, 121 berisiko (51,9%); data latih 177 batch (104 berisiko, 58,8%) dan data uji 56 batch (17 berisiko, 30,4%). Ketidakseimbangan pada data latih ditangani dengan `class_weight="balanced"` pada Logistic Regression, Random Forest, dan HistGradientBoosting, serta `scale_pos_weight` pada XGBoost (di `ai-service/train_model.py`). Evaluasi tetap memakai F1, precision, recall, dan ROC-AUC agar kelas minoritas tidak tenggelam oleh accuracy.

### Pengujian OCR Faktur

Foto/PDF faktur diproses server-side: `Browser → Backend POST /api/v1/faktur/ekstrak → FastAPI POST /ocr-faktur (X-Internal-Secret) → Gemini`. Pengujian yang dapat dijalankan ulang:

```bash
# 21 tes AI service (OCR + evaluasi OCR) tanpa kuota Gemini (mock)
cd ai-service && python -m unittest discover -s tests -v

# 9 tes proxy OCR backend (node:test)
cd backend && node --test test/ocr.test.js
```

Hasil verifikasi lokal: `test_faktur.png` (PNG maupun PDF) terbaca lengkap - supplier `PT KIMIA FARMA TRADING (PBF)`, no faktur `INV-2026-00981`, total `310000`, 2 item (Paracetamol 500mg & Amoxicillin 500mg) dengan batch, ED, qty, dan harga; uji E2E backend → FastAPI → Gemini mengembalikan HTTP 200 `sukses: true`.

## Sumber Data, Library & API

Semua sumber yang dipakai proyek dan tautannya:

| Kategori | Sumber | Penggunaan |
| :--- | :--- | :--- |
| Dataset | `ai-service/data-apotek-bersih.xlsx` - dataset sintetis buatan tim Data Science (lihat sheet `00_README` s.d. `03_kamus_data`), periode Nov 2025–Okt 2026 | Melatih model risiko, mengisi database, analitik dashboard |
| Machine Learning | [scikit-learn](https://scikit-learn.org/stable/), [pandas](https://pandas.pydata.org/), [NumPy](https://numpy.org/), [joblib](https://joblib.readthedocs.io/), [matplotlib](https://matplotlib.org/), [openpyxl](https://openpyxl.readthedocs.io/) | Preprocessing, training/evaluasi model, grafik feature importance |
| REST API | [FastAPI](https://fastapi.tiangolo.com/), [Uvicorn](https://www.uvicorn.org/), [Pydantic](https://docs.pydantic.dev/) | Serving model risiko & OCR (`/docs` Swagger) |
| Generative AI | [Google Gen AI SDK (`google-genai`)](https://google.github.io/python-genai/) dan [Gemini API](https://ai.google.dev/gemini-api/docs) | Ekstraksi terstruktur foto/PDF faktur di `/ocr-faktur` |
| Backend | [Node.js 22](https://nodejs.org/), [Express](https://expressjs.com/), [Joi](https://joi.dev/), [PostgreSQL](https://www.postgresql.org/) via [Supabase](https://supabase.com/docs) | API gateway, autentikasi JWT, database |
| Frontend | [React 18](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [lucide-react](https://lucide.dev/) | Antarmuka web SIMAAF |

Semua library di atas berlisensi open source (MIT/BSD/Apache 2.0); dataset sintetis milik tim A26-CS114.

## Data

Data yang dipakai adalah **data simulasi** yang disusun dari pola operasional apotek mitra (nama distributor disamarkan). Rentang transaksi sampai **31 Oktober 2026**, sehingga `tanggal_acuan` di pengaturan diset ke tanggal itu. Proses pembersihan ada di `ai-service/data-apotek-bersih.xlsx` (sheet `00_README` s.d. `03_kamus_data`).

Lihat [README Data Science - pemenuhan checklist](datascience-documentation/README.md#12-pemenuhan-checklist-data-science) untuk pertanyaan bisnis, proses wrangling, cara menggunakan dataset, alur integrasi, evaluasi model, dan keterbatasan yang masih perlu ditindaklanjuti.

## Tim

| Nama | Peran | Bagian |
|---|---|---|
| Charlene Silver | AI Full-Stack Developer | Kerangka backend, autentikasi, desain database, dokumentasi |
| Dio Stania Adinata | AI Full-Stack Developer | Logika bisnis, integrasi Supabase dan model risiko, pengujian |
| Nugroho Anjar Abidin | AI Full-Stack Developer | Frontend, deploy Vercel |
| Kendrick Raphael Ticoalu | Data Science | Dataset, dashboard analitik |
| Umar Faruq Manek | Data Science | Data wrangling, analisis retur dan kedaluwarsa, setup Supabase |
| Fachri Abdullah Shiddiq | AI Engineer | Model risiko, ekstraksi faktur Gemini, FastAPI |
