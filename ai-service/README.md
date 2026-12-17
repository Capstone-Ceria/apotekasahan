# AI Service — Apotek Asahan

Layanan kecerdasan buatan (*microservice*) berbasis **FastAPI** untuk mendukung manajemen inventori Apotek Asahan melalui dua fitur utama:
1. **Prediksi Risiko Kedaluwarsa Batch (Machine Learning):** Memprediksi probabilitas risiko suatu batch obat tidak habis terjual sebelum batas waktu retur/kedaluwarsa agar apotek dapat mengambil tindakan lebih awal (prioritas penjualan atau retur distributor).
2. **Ekstraksi Faktur Pembelian / OCR (Generative AI Pendukung):** Mengekstrak informasi terstruktur (nama obat, kuantitas, nomor batch, tanggal kedaluwarsa, harga, dan distributor) dari foto/PDF faktur pembelian secara otomatis menggunakan Gemini API.

---

## 1. Sumber Data & Metodologi AI/ML

- **Sumber Data:** Dataset sintetis bersih `data-apotek-bersih.xlsx` yang disusun dari agregat data transaksi apotek (1.365 batch valid dengan tanggal kedaluwarsa valid).
- **Pendekatan Model Utama:** Klasifikasi biner *supervised machine learning* yang dilatih mandiri menggunakan `scikit-learn` (tanpa AutoML maupun model *pre-trained*).
- **Peran AI Generatif:** Google Gemini API (`gemini-2.5-flash`) digunakan khusus sebagai alat bantu ekstraksi dokumen (OCR faktur), bukan sebagai pengganti model prediksi risiko utama.
- **Target Label (`berisiko`):** Batch diberi label `1` (berisiko) jika masih memiliki sisa stok saat memasuki tanggal batas retur (atau tanggal kedaluwarsa untuk distributor non-retur) maupun tercatat pernah diretur.
- **Fitur Input (9 Fitur, Bebas *Data Leakage*):**
  - Numerik: `qty_masuk`, `harga`, `umur_exp_hari_saat_masuk`, `rata_rata_penjualan_harian`, `aturan_retur_bulan`
  - Boolean: `boleh_retur`, `perlu_resep`
  - Kategorikal: `kategori`, `satuan`
  *(Kolom hasil akhir seperti `qty_keluar_total`, `sisa_akhir`, dan `status_akhir` tidak digunakan sebagai fitur latih.)*
- **Pembagian Data Berbasis Waktu (*Time-Based Split*):**
  - **Data Latih (s.d. Juli 2026):** 177 batch (104 berisiko)
  - **Data Uji (Agustus–Oktober 2026):** 56 batch (17 berisiko)

---

## 2. Evaluasi & Perbandingan Model

Evaluasi dilakukan pada data uji terpisah periode **Agustus–Oktober 2026** menggunakan skrip [`evaluasi_model.py`](./evaluasi_model.py) (laporan lengkap tersedia di [`EVALUASI_MODEL.md`](./EVALUASI_MODEL.md)):

| Model | F1-Score | Precision | Recall | Accuracy | ROC-AUC | Confusion Matrix (TN / FP / FN / TP) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Aturan Sederhana (Baseline) | 0.8000 | 0.9231 | 0.7059 | 0.8929 | - | TN=38, FP=1, FN=5, TP=12 |
| Logistic Regression | 0.5517 | 0.6667 | 0.4706 | 0.7679 | 0.7783 | TN=35, FP=4, FN=9, TP=8 |
| **Random Forest (Dipilih)** | **0.6286** | **0.6111** | **0.6471** | **0.7679** | **0.8673** | **TN=32, FP=7, FN=6, TP=11** |
| XGBoost | 0.6667 | 0.6316 | 0.7059 | 0.7857 | 0.8537 | TN=32, FP=7, FN=5, TP=12 |

### Alasan Pemilihan Model
- **Random Forest (`model_risk.joblib`)** dipilih untuk produksi karena meraih **ROC-AUC tertinggi (0,8673)** di antara seluruh model ML—menunjukkan kualitas pemeringkatan skor probabilitas risiko yang paling akurat (selisih F1 terhadap XGBoost hanya 1 sampel pada data uji). Selain itu, Random Forest hanya bergantung pada `scikit-learn` sehingga ukuran container lebih ringan untuk di-deploy.
- Meskipun **Aturan Sederhana (Baseline)** mencatat F1-Score tinggi pada data uji sintetis berskala kecil, aturan statis hanya menghasilkan label biner kaku (`0`/`1`), tidak menyediakan skor probabilitas untuk prioritas tindakan, dan kurang fleksibel untuk obat baru tanpa riwayat penjualan.

---

## 3. Tech Stack & Library Utama

- **Framework API:** FastAPI, Uvicorn, Pydantic
- **Machine Learning & Data:** `scikit-learn`, `pandas`, `numpy`, `joblib`
- **OCR / Generative AI:** `google-genai` (`gemini-2.5-flash`)
- **Containerization:** Docker

---

## 4. Daftar Endpoint & Dokumentasi Swagger UI

- **Live Base URL:** `https://<isi-url-railway-setelah-deploy>`
- **Swagger UI:** `https://<isi-url-railway-setelah-deploy>/docs` *(lokal: `http://localhost:8002/docs`)*

| Method | Endpoint | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/` | Mengecek status kesehatan layanan API |
| `POST` | `/predict-risk` | Memprediksi tingkat & probabilitas risiko kedaluwarsa batch obat |
| `POST` | `/ocr-faktur` | Mengekstrak data faktur pembelian dari file gambar (`JPG/PNG/WEBP`) atau `PDF` |
| `POST` | `/predict-risk/batch` | Memprediksi risiko kedaluwarsa untuk banyak batch obat sekaligus |

---

## 5. Cara Menjalankan Secara Lokal

### Opsi A: Menggunakan Python Virtual Environment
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
   ```
3. Buat file `.env` di dalam folder `ai-service/` dan isi variabel berikut:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   PORT=8002
   ```
4. Jalankan server FastAPI:
   ```bash
   uvicorn main:app --reload --port 8002
   ```
5. Buka dokumentasi interaktif Swagger UI di **`http://localhost:8002/docs`**.

### Opsi B: Menggunakan Docker
```bash
docker build -t apotek-ai .
docker run -p 8002:8002 --env-file .env apotek-ai
```

---

## 6. Struktur Folder `ai-service/`

```text
ai-service/
├── main.py              # Entry point FastAPI & definisi endpoint API
├── ocr_service.py       # Integrasi Gemini API untuk ekstraksi faktur
├── model_risk.joblib    # Model Random Forest terlatih
├── evaluasi_model.py    # Skrip preprocessing, training pembanding, dan evaluasi
├── EVALUASI_MODEL.md    # Laporan detail metrik evaluasi & keterbatasan model
├── requirements.txt     # Daftar dependensi Python
├── Dockerfile           # Konfigurasi container untuk deployment
└── README.md            # Dokumentasi layanan AI
```