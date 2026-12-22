# AI Service - Apotek Asahan Farma

Layanan kecerdasan buatan (*microservice*) berbasis **FastAPI** untuk mendukung manajemen inventori Apotek Asahan Farma melalui dua fitur utama:

1. **Prediksi Risiko Kedaluwarsa Batch (Machine Learning):** Memprediksi probabilitas risiko suatu batch obat tidak habis terjual sebelum batas waktu retur/kedaluwarsa agar apotek dapat mengambil tindakan lebih awal (prioritas penjualan atau retur distributor).
2. **Ekstraksi Faktur Pembelian / OCR (Generative AI Pendukung):** Mengekstrak informasi terstruktur (nama obat, kuantitas, nomor batch, tanggal kedaluwarsa, harga, dan distributor) dari foto/PDF faktur pembelian secara otomatis menggunakan Gemini API.

> **Arsitektur OCR produksi:** Browser → Backend Express (`POST /api/v1/faktur/ekstrak`) → FastAPI `POST /ocr-faktur` (header `X-Internal-Secret`) → Gemini memakai `GEMINI_API_KEY` server-side. Browser tidak pernah memegang atau meminta token AI dari pengguna apotek.

---

## 1. Sumber Data, Metodologi & Anti-Leakage

- **Sumber Data:** Dataset sintetis bersih `data-apotek-bersih.xlsx` milik tim Data Science (sheet `04_obat`, `05_distributor`, `06_batch`, `07_transaksi_keluar`, `08_retur`), periode simulasi sampai **2026-10-31**.
- **Pendekatan Model Utama:** Klasifikasi biner *supervised machine learning* yang dilatih mandiri menggunakan `scikit-learn` (tanpa AutoML maupun model *pre-trained*).
- **Peran AI Generatif:** Google Gemini API (`GEMINI_MODEL`, default `gemini-3.5-flash`) digunakan khusus sebagai alat bantu ekstraksi dokumen (OCR faktur), bukan pengganti model prediksi risiko.
- **Target Label (`is_risk`):** Batch diberi label `1` bila pada `cutoff_date` masih ada sisa stok (`sisa_saat_cutoff > 0`) atau tercatat pernah diretur di sheet `08_retur`. `cutoff_date` = `batas_retur` untuk batch yang boleh diretur, selain itu tanggal kedaluwarsa (`exp`). Hanya batch dengan `cutoff_date <= 2026-10-31` yang dievaluasi (menghindari bias *right-censoring*).
- **Perbaikan Data Leakage:**
  - `rata_rata_penjualan_harian` dihitung **per batch** hanya dari transaksi penjualan normal (`jenis` in `umum`, `resep`) dengan `tanggal < tgl_masuk` batch tersebut. Jendela observasi = tanggal penjualan normal pertama obat sampai H-1 tanggal masuk; batch tanpa riwayat sebelum masuk mendapat `0.0` (obat baru). Penjualan setelah batch masuk tidak ikut dihitung.
  - Transaksi `retur` dan `kedaluwarsa` dikeluarkan dari perhitungan penjualan harian maupun `keluar_sebelum_cutoff`.
  - Split acak diganti *time-based split*: **Latih `cutoff_date <= 2026-07-31`**, **Uji `2026-08-01 s.d. 2026-10-31`**.
  - `features.py`, `train_model.py`, dan `evaluasi_model.py` memakai satu pipeline yang sama; 13 fitur produksi identik dengan `main.py::_bangun_baris`.
- **Fitur Input (13 Fitur, sinkron dengan FastAPI):**
  - Numerik (11): `qty_masuk`, `harga`, `nilai_masuk`, `umur_exp_hari_saat_masuk`, `aturan_retur_bulan`, `umur_efektif_retur_hari`, `rata_rata_penjualan_harian`, `estimasi_hari_habis`, `rasio_habis_vs_exp`, `boleh_retur`, `perlu_resep`
  - Kategorikal (2): `kategori`, `satuan`
  *(Kolom hasil akhir seperti `qty_keluar_total`, `sisa_akhir`, `status_akhir`, dan `kelas_perputaran` tidak pernah dipakai sebagai fitur.)*
- **Class imbalance:** Logistic Regression dan Random Forest memakai `class_weight="balanced"`; XGBoost memakai `scale_pos_weight`; HistGradientBoosting memakai `class_weight="balanced"`.
- **Pembagian Data Berbasis Waktu:**
  - **Data Latih (cutoff s.d. 2026-07-31):** 177 batch (104 berisiko)
  - **Data Uji (cutoff Agustus–Oktober 2026):** 56 batch (17 berisiko)
  - **Total batch cutoff <= 2026-10-31:** 233 batch (121 berisiko)

---

## 2. Evaluasi & Perbandingan Model

Metrik terbaru dihasilkan oleh `python evaluasi_model.py` (laporan lengkap: [`EVALUASI_MODEL.md`](./EVALUASI_MODEL.md)). Semua model dilatih pada split waktu yang sama; preprocessing, fitur, dan label berasal dari `features.py`.

| Model | F1-Score | Precision | Recall | Accuracy | ROC-AUC | Confusion Matrix (TN / FP / FN / TP) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Aturan Sederhana (Baseline) | 0.4375 | 0.2979 | 0.8235 | 0.3571 | - | TN=6, FP=33, FN=3, TP=14 |
| **Random Forest (Dipilih)** | **0.5714** | **0.5556** | **0.5882** | **0.7321** | **0.8205** | **TN=31, FP=8, FN=7, TP=10** |
| Logistic Regression | 0.5517 | 0.6667 | 0.4706 | 0.7679 | 0.7496 | TN=35, FP=4, FN=9, TP=8 |
| XGBoost (opsional, jika terpasang) | 0.5789 | 0.5238 | 0.6471 | 0.7143 | 0.7315 | TN=29, FP=10, FN=6, TP=11 |
| HistGradientBoosting (scikit-learn) | 0.5143 | 0.5000 | 0.5294 | 0.6964 | 0.7255 | TN=30, FP=9, FN=8, TP=9 |

### Alasan Pemilihan Model
- **Random Forest (`model_risk.joblib`)** dipilih karena **ROC-AUC tertinggi (0,8205)** di antara semua model ML pada data uji, dengan F1 0,5714 dan recall 0,5882. Pemilihan memprioritaskan ROC-AUC, lalu F1, lalu recall. Random Forest juga hanya membutuhkan `scikit-learn` + `joblib`, ringan di VPS.
- **Aturan Sederhana (Baseline)** hanya menghasilkan label biner kaku tanpa skor probabilitas dan sangat sensitif ketika `rata_rata_penjualan_harian = 0`, sehingga bukan pengganti model probabilistik.
- **Catatan perubahan metrik:** angka lama (F1 0,6286 / ROC-AUC 0,8673) dihasilkan dari `rata_rata_penjualan_harian` yang bocor dari seluruh periode transaksi. Setelah leakage diperbaiki, baseline turun drastis (F1 0,4375) dan Random Forest tetap paling stabil secara ranking (ROC-AUC 0,8205).
- Jika `xgboost` tidak terpasang (mis. container hanya `requirements.txt`), perbandingan tetap berjalan dengan `HistGradientBoostingClassifier` scikit-learn.

---

## 3. Tech Stack & Library Utama

- **Framework API:** FastAPI, Uvicorn, Pydantic
- **Machine Learning & Data:** `scikit-learn`, `pandas`, `numpy`, `joblib`, `openpyxl`, `matplotlib` (untuk grafik feature importance)
- **OCR / Generative AI:** `google-genai` (Gemini, model dari env `GEMINI_MODEL`)
- **Containerization:** Docker

---

## 4. Environment Variable

| Variabel | Wajib | Keterangan |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | Ya (untuk OCR) | Kunci Gemini server-side. Jangan pernah di-commit atau dikirim ke browser. |
| `GEMINI_MODEL` | Tidak | Satu model atau daftar dipisah koma; model berikutnya dipakai bila yang depan sibuk (503), kuota habis (429), atau tidak tersedia (404). Default `gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite`. |
| `GEMINI_THINKING_LEVEL` | Tidak | Default `LOW` agar OCR cepat. Isi `DEFAULT` untuk memakai bawaan model. |
| `GEMINI_TOTAL_TIMEOUT_MS` | Tidak | Batas total semua percobaan model (default `50000`), harus di bawah `OCR_TIMEOUT_MS` backend. |
| `GEMINI_TIMEOUT_MS` | Tidak | Timeout per model Gemini dalam milidetik (default `22000`); bila habis, model berikutnya dicoba. |
| `INTERNAL_SECRET` | Opsional | Bila diisi, semua endpoint wajib header `X-Internal-Secret` yang sama dengan `PREDIKSI_SECRET` backend. |
| `CORS_ORIGINS` | Tidak | Daftar origin dipisah koma (default `*`). Backend memanggil server-ke-server sehingga CORS tidak dipakai browser. |
| `MAX_OCR_BYTES` | Tidak | Ukuran maksimal berkas OCR (default 12MB). |
| `PORT` | Tidak | Port Uvicorn di container (default Docker: `${PORT:-7860}`). |

---

## 5. Daftar Endpoint & Error Code

- **Live Base URL:** `https://<isi-url-vps-atau-render>`
- **Swagger UI:** `https://<isi-url-vps-atau-render>/docs` *(lokal: `http://localhost:8002/docs`)*

| Method | Endpoint | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/` | Health check; menyertakan `ocr_configured` (apakah `GEMINI_API_KEY` terdeteksi) |
| `POST` | `/predict-risk` | Prediksi risiko 1 batch |
| `POST` | `/predict-risk/batch` | Prediksi risiko massal (maks. 2000 item) |
| `POST` | `/ocr-faktur` | OCR faktur dari `multipart/form-data` field `file` (JPG/PNG/WEBP/PDF) |

**Error `/ocr-faktur`:**

| HTTP | Kapan |
| :--- | :--- |
| 400 | Format berkas tidak didukung / berkas kosong |
| 401 | `X-Internal-Secret` tidak valid |
| 413 | Ukuran berkas melebihi `MAX_OCR_BYTES` |
| 429 | Kuota/rate limit Gemini habis |
| 502 | Gemini mengembalikan kesalahan lain / respons tidak sesuai skema |
| 503 | `GEMINI_API_KEY` belum diatur di server |
| 504 | Gemini timeout |

---

## 6. Cara Menjalankan Secara Lokal

### Opsi A: Python Virtual Environment
1. Masuk ke folder `ai-service`:
   ```bash
   cd ai-service
   ```
2. Buat dan aktifkan virtual environment, lalu install dependensi:
   ```bash
   python -m venv .venv
   # Windows:
   .venv\Scripts\activate
   # Linux/macOS:
   source .venv/bin/activate

   pip install -r requirements.txt
   # Untuk melatih ulang / evaluasi model (openpyxl, matplotlib):
   pip install -r requirements-dev.txt
   ```
3. Buat file `.env` di `ai-service/` (jangan di-commit):
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3.5-flash
   INTERNAL_SECRET=sama-dengan-PREDIKSI_SECRET-backend
   PORT=8002
   ```
4. Latih ulang model & tulis laporan evaluasi (opsional bila `model_risk.joblib` sudah ada):
   ```bash
   python train_model.py
   python evaluasi_model.py
   ```
5. Jalankan server:
   ```bash
   uvicorn main:app --reload --port 8002
   ```
6. Buka Swagger UI di **`http://localhost:8002/docs`**.
7. Set di `backend/.env`: `AI_SERVICE_URL=http://127.0.0.1:8002` (atau `PREDIKSI_URL`), `PREDIKSI_SECRET` sama dengan `INTERNAL_SECRET`, dan `PREDIKSI_MODE=http`.

### Opsi B: Docker
```bash
docker build -t apotek-ai .
docker run -p 8002:8002 --env-file .env apotek-ai
```

### Pengujian Otomatis
```bash
# 21 tes unit & endpoint OCR (mock Gemini, tanpa kuota)
python -m unittest discover -s tests -v

# Smoke test manual memakai foto faktur dummy (memanggil Gemini sungguhan)
curl.exe -X POST http://127.0.0.1:8002/ocr-faktur -F "file=@test_faktur.png;type=image/png"

# Evaluasi akurasi terhadap ground truth (memanggil Gemini, simpan prediksi)
python evaluasi_ocr.py --dir ocr_eval --simpan-prediksi --output OCR_EVALUASI.md

# Nilai ulang tanpa kuota memakai prediksi tersimpan
python evaluasi_ocr.py --dir ocr_eval --offline
```
Tes memakai `tests/test_ocr.py` dan `tests/test_evaluasi_ocr.py` (total 21 tes): memvalidasi parsing skema, pemetaan error Gemini (kuota/API key/timeout/skema), validasi MIME, pemilihan prompt per `mode` (`faktur` / `kartu_stok`), fallback ekstensi, batas ukuran, `X-Internal-Secret`, kode HTTP `400/413/429/502/503/504`, serta logika pencocokan field/ground truth. `ocr_eval/ground_truth.json` dapat ditambah foto faktur lain beserta label manualnya untuk mengukur akurasi field dan item recall/precision/F1 (hasil terbaru 1 gambar: header 4/4, item P/R/F1 = 1,0).

Deploy: berjalan sebagai container di VPS bersama backend lewat `deploy/docker-compose.yml`. Container ini tidak dibuka ke internet; backend memanggilnya di `http://ai:8000` dengan header `X-Internal-Secret` (env `PREDIKSI_SECRET`).

---

## 7. Dashboard Analitik Streamlit (Data Science)

Dashboard analitik Streamlit berada di `datascience-documentation/streamlit_app.py`. Lihat [petunjuk dashboard dan metrik](../datascience-documentation/README.md) untuk menyiapkan workbook hasil notebook dan menjalankan UI. Dashboard hanya menyajikan kartu KPI serta pie, line, dan bar chart; tidak menampilkan analisis distribusi/probabilitas.

---

## 8. Struktur Folder `ai-service/`

```text
ai-service/
├── main.py              # Entry point FastAPI & definisi endpoint API
├── ocr_service.py       # Integrasi Gemini API untuk ekstraksi faktur + error ramah pengguna
├── features.py          # Satu sumber pipeline: 13 fitur, fitur turunan, label, time-based split
├── train_model.py       # Latih & bandingkan model, simpan model_risk.joblib + feature_importance.png
├── evaluasi_model.py    # Tulis laporan EVALUASI_MODEL.md dari pipeline yang sama
├── evaluasi_ocr.py      # Ukur akurasi OCR terhadap ground_truth.json (field & item)
├── tests/test_ocr.py    # 12 tes unit/endpoint OCR (mock Gemini)
├── tests/test_evaluasi_ocr.py # 6 tes logika evaluasi OCR
├── ocr_eval/ground_truth.json # Label manual gambar uji OCR
├── OCR_EVALUASI.md      # Laporan akurasi OCR terbaru
├── model_risk.joblib    # Model terlatih (Random Forest) + metadata
├── EVALUASI_MODEL.md    # Laporan detail metrik evaluasi & keterbatasan model
├── requirements.txt     # Daftar dependensi Python
├── Dockerfile           # Konfigurasi container untuk deployment
└── README.md            # Dokumentasi layanan AI
```
