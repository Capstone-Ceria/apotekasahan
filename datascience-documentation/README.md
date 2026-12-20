````markdown
# Dokumentasi Data Science - Apotek Asahan Farma

Dokumentasi pengolahan data apotek dan handoff teknis database Supabase untuk proyek `asah-dicoding-capstone`. README ini mengadaptasi dokumen `HANDOFF_TEKNIS_FULLSTACK_SUPABASE.docx`, disertai penjelasan notebook dan dataset yang tersedia dalam folder ini.

## Isi folder

```text
datascience-documentation/
├── README.md
├── Analisis_Data_Apotek_Asahan_Farma.ipynb
├── .streamlit/
│   └── config.toml
├── streamlit_app.py
├── requirements-streamlit.txt
├── screenshots/
│   └── streamlit-dashboard.png
└── data-apotek-bersih.xlsx
```

| File | Kegunaan |
| --- | --- |
| [Notebook analisis](Analisis_Data_Apotek_Asahan_Farma.ipynb) | Eksplorasi awal, cleaning, validasi, EDA, visualisasi (pie chart status risiko hasil model, bar chart penjualan per kategori, tren penjualan 12 bulan), dan ekspor data. |
| [Dashboard Streamlit](streamlit_app.py) | Kartu KPI, pie risiko batch, tren penjualan 12 bulan, dan bar chart per kategori; menyamai menu Dashboard Analitik web. Tidak memuat analisis distribusi. |
| [Data apotek bersih](data-apotek-bersih.xlsx) | Dataset Excel yang disertakan untuk ditinjau atau dianalisis. |

Notebook analisis mempertahankan sumber awal Google Sheets dan tahapan pembersihan, lalu memuat visualisasi analitik. Bagian visualisasi memakai workbook model yang tersedia di repository serta `ai-service/model_risk.joblib`. Dokumen Word tidak disertakan karena mengandung kredensial. Seluruh nilai kredensial dalam contoh README menggunakan placeholder.

## 1. Sumber data dan data cleaning

`Analisis_Data_Apotek_Asahan_Farma.ipynb` membaca sheet dari Google Sheets sumber, meninjau struktur data, lalu mempertahankan proses cleaning:

1. Memeriksa jumlah baris, kolom, duplikat, dan nilai kosong pada sheet.
2. Membersihkan `faktur_mentah`: merapikan nama kolom, menghapus duplikat, mengisi header faktur ke bawah, menangani kolom kosong, dan menstandarkan satuan.
3. Memetakan nama produk ke master obat dengan fuzzy matching, lalu menambahkan `obat_id` dan `dist_id`.
4. Mengubah tanggal kedaluwarsa placeholder menjadi `NaT`.
5. Membersihkan `kartu_stok`, mengklasifikasikan keterangannya, dan menyelaraskan tipe data tabel obat, batch, transaksi keluar, dan retur.
6. Menjalankan validasi kualitas dan mengekspor hasil sebagai `data-apotek-bersih-cleaning.xlsx` agar tidak menimpa workbook input/model.

Workbook hasil cleaning tersebut mempertahankan skema ekspor notebook lama. Notebook juga mengekspor dataset model-ready ke `ai-service/data-apotek-bersih-notebook.xlsx`, langsung dari dataframe hasil Data Cleaning/EDA, dengan sheet `04_obat`, `05_distributor`, `06_batch`, dan `07_transaksi_keluar`. File ini menjadi input `train_model.py`; workbook sumber `data-apotek-bersih.xlsx` tidak ditimpa.

## 2. Visualisasi analitik dan model risiko

Bagian visualisasi pada `Analisis_Data_Apotek_Asahan_Farma.ipynb` memuat:

- **Pie chart:** distribusi status prediksi untuk batch aktif berstok. Status berasal dari probabilitas `model_risk.joblib`: risiko tinggi `>= 0,70`, sedang `>= 0,40`, dan rendah `< 0,40`, sesuai layanan `ai-service/main.py`. Batch tanpa ED ditampilkan sebagai “Belum Tersedia”.
- **Bar chart:** nilai transaksi umum/resep per kategori pada bulan terakhir, dihitung sebagai jumlah unit dikali harga beli batch, mengikuti sumber metrik dashboard.
- **Time chart:** jumlah unit transaksi umum/resep per bulan selama 12 bulan terakhir yang tersedia.

Pie chart menggunakan hasil inferensi model, bukan label kejadian historis. Prediksi pada data training yang sama bukan evaluasi generalisasi; validasi performa tetap diperlukan sebelum status digunakan dalam keputusan operasional.

## 3. Dataset Excel yang disertakan

Workbook yang disertakan memiliki sheet berikut. Jumlah baris di bawah dihitung dari baris tersimpan di workbook, tanpa baris pertama; sheet dokumentasi dapat memuat pemisah atau baris kosong.

| Sheet | Baris selain baris pertama | Kolom pada baris pertama |
| --- | ---: | ---: |
| `00_README` | 35 | 2 |
| `01_ringkasan` | 50 | 3 |
| `02_temuan` | 22 | 6 |
| `03_kamus_data` | 91 | 8 |
| `04_obat` | 212 | 8 |
| `05_distributor` | 14 | 4 |
| `06_batch` | 1.409 | 24 |
| `07_transaksi_keluar` | 15.458 | 5 |
| `08_retur` | 14 | 6 |
| `09_faktur` | 1.099 | 25 |
| `10_kartu_stok` | 9.247 | 19 |

Empat sheet tersebut merupakan acuan skema untuk dataset training. `train_model.py` membaca hasil ekspor notebook `ai-service/data-apotek-bersih-notebook.xlsx`; sheet lain tetap dipertahankan dalam workbook handoff.

## 4. Cara membuka dan menjalankan

Pasang dependensi notebook. Gunakan versi scikit-learn yang sesuai dengan model tersimpan:

```bash
python -m pip install pandas numpy openpyxl matplotlib joblib scikit-learn==1.9.1 jupyterlab
```

Notebook sumber dan cleaning perlu akses ke Google Sheets. Jalankan notebook analisis terlebih dahulu agar menghasilkan workbook cleaning dan workbook training; setelah itu training dapat dijalankan dari root proyek:

```bash
python -m jupyter lab .\datascience-documentation\Analisis_Data_Apotek_Asahan_Farma.ipynb
python .\ai-service\train_model.py
```

Bagian visualisasi pada notebook analisis mencari workbook model dan file `ai-service/model_risk.joblib` secara lokal. Ia tidak mengganti atau menulis ulang workbook tersebut. Jika `model_risk.joblib` belum ada, jalankan training terlebih dahulu, lalu jalankan ulang sel visualisasi. Training akan berhenti dengan pesan yang jelas jika notebook belum menghasilkan workbook model-ready.

### Dashboard analitik Streamlit

Jalankan notebook analisis terlebih dahulu sampai ekspor `ai-service/data-apotek-bersih-notebook.xlsx` selesai. Dari root repository, pasang dependency dan buka dashboard:

```powershell
cd .\datascience-documentation
python -m pip install -r requirements-streamlit.txt
python -m streamlit run streamlit_app.py
```

Dashboard memprioritaskan workbook hasil notebook; jika belum tersedia, ia memberi peringatan dan memakai workbook referensi `ai-service/data-apotek-bersih.xlsx`. Sidebar memungkinkan pemilihan bulan laporan dan tanggal acuan stok. Tampilan hanya berisi empat kartu KPI dan pie, line, serta bar chart seperti Dashboard Analitik aplikasi web, tidak menampilkan analisis distribusi, probabilitas, tabel data, atau jawaban bisnis per pertanyaan.

Nilai penjualan dan stok memakai harga beli batch, bukan harga jual. Screenshot UI disimpan sebagai PNG berukuran **1920 × 1080 piksel**:

| Tampilan | Path |
|---|---|
| Kartu KPI, pie risiko, tren penjualan, dan awal diagram batang kategori | `datascience-documentation/screenshots/streamlit-dashboard.png` |

## 5. Konfigurasi Supabase

Supabase digunakan sebagai database dan REST Data API. Ambil nilai konfigurasi dari pengelola proyek melalui kanal yang sesuai.

| Parameter | Placeholder | Penggunaan |
| --- | --- | --- |
| Project URL | `https://<PROJECT_REF>.supabase.co` | Alamat proyek Supabase. |
| Publishable key | `<SUPABASE_PUBLISHABLE_KEY>` | Request aplikasi sesuai policy akses. |
| Secret key | `<SUPABASE_SECRET_KEY>` | Kode server saja. |
| Database URL | `postgresql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DATABASE>` | Koneksi database dari server. |
| Password database | `<DATABASE_PASSWORD>` | Disimpan pada konfigurasi server. |

Secret key, password database, dan connection string yang memuat password tidak boleh dimasukkan ke kode frontend atau repository. Dokumen sumber menyatakan bahwa kredensial telah terekspos dan perlu dirotasi; README ini tidak melakukan rotasi tersebut.

## 6. REST Data API

Base URL:

```text
https://<PROJECT_REF>.supabase.co/rest/v1
```

| Tabel | Endpoint baca |
| --- | --- |
| `distributor` | `GET /distributor?select=*` |
| `obat` | `GET /obat?select=*` |
| `batch_stok` | `GET /batch_stok?select=*` |
| `transaksi_keluar` | `GET /transaksi_keluar?select=*` |
| `retur` | `GET /retur?select=*` |

Contoh di bawah menggunakan header `apikey` dengan publishable key. Jika menggunakan sesi pengguna terautentikasi, tambahkan `Authorization: Bearer <ACCESS_TOKEN_PENGGUNA>` sesuai konfigurasi aplikasi. Dokumen Word mencantumkan publishable key juga pada header Bearer; contoh README tidak mengasumsikan bahwa publishable key merupakan token sesi pengguna.

### Status pengujian dari dokumen sumber

Dokumen Word mencatat respons HTTP `200` dengan isi `[]` saat membaca tabel `obat`, sementara query SQL saat itu menunjukkan 212 baris. Dokumen mengaitkan hasil kosong dengan belum tersedianya policy `SELECT` untuk role `anon`.

Catatan tersebut merupakan riwayat handoff, bukan hasil pengujian terkini. Respons kosong saja tidak memastikan penyebabnya; periksa policy dan konfigurasi akses bila hasil serupa terjadi.

## 7. Policy baca untuk development

Berikut SQL dari handoff yang dirapikan. Policy ini membuka pembacaan seluruh baris kepada role `anon` dan `authenticated`; gunakan hanya jika akses tersebut memang sesuai kebutuhan development. Ganti dengan policy yang membatasi akses sesuai pengguna dan peran sebelum production.

```sql
create policy "dev_read_distributor"
on public.distributor for select to anon, authenticated
using (true);

create policy "dev_read_obat"
on public.obat for select to anon, authenticated
using (true);

create policy "dev_read_batch_stok"
on public.batch_stok for select to anon, authenticated
using (true);

create policy "dev_read_transaksi_keluar"
on public.transaksi_keluar for select to anon, authenticated
using (true);

create policy "dev_read_retur"
on public.retur for select to anon, authenticated
using (true);
```

SQL ini disediakan sebagai dokumentasi dan belum dieksekusi. Periksa policy yang sudah ada sebelum menjalankan karena nama policy yang sama tidak dapat dibuat ulang pada tabel yang sama. Pastikan konfigurasi RLS dan hak akses tabel sesuai kebutuhan.

## 8. Contoh uji Windows PowerShell

Isi environment variable `SUPABASE_URL` dan `SUPABASE_PUBLISHABLE_KEY` pada lingkungan lokal, lalu jalankan:

```powershell
$url = $env:SUPABASE_URL
$key = $env:SUPABASE_PUBLISHABLE_KEY

if (-not $url -or -not $key) {
    throw 'Isi SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY terlebih dahulu.'
}

$headers = @{ apikey = $key }
$uri = "$url/rest/v1/obat?select=*&limit=3"
$response = Invoke-WebRequest -Uri $uri -Headers $headers -Method Get -UseBasicParsing
Write-Host "STATUS: $($response.StatusCode)"
$response.Content
```

## 9. Contoh inisialisasi JavaScript

Dalam proyek aplikasi Node.js yang terpisah, pasang dependency berikut:

```bash
npm install @supabase/supabase-js
```

Contoh modul JavaScript untuk lingkungan Node.js dengan dukungan ES modules:

```javascript
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!url || !publishableKey) {
  throw new Error('Konfigurasi Supabase belum diisi.');
}

const supabase = createClient(url, publishableKey);
const { data, error } = await supabase.from('obat').select('*');

if (error) {
  console.error(error);
} else {
  console.log(data);
}
```

Folder dokumentasi ini tidak menyertakan proyek aplikasi JavaScript atau konfigurasi deployment.

## 10. Skema dan relasi database

| Relasi dari dokumen sumber | Keterangan |
| --- | --- |
| `distributor.dist_id → obat.dist_id` | Distributor obat. |
| `obat.obat_id → batch_stok.obat_id` | ID obat pada batch stok; ID database bertipe integer. |
| `batch_stok.batch_id → transaksi_keluar.batch_id` | Transaksi obat keluar per batch. |
| `batch_stok.batch_id → retur.batch_id` | Retur obat per batch. |

Menurut handoff, ID Excel seperti `OBT001` telah dipetakan menjadi integer pada database. Dokumen merujuk `00_obat_id_mapping.csv` untuk pencocokan ID sumber dengan ID database, tetapi file tersebut tidak termasuk dalam tiga berkas sumber yang diberikan dan tidak disertakan dalam folder ini.

## 11. Catatan handoff

- Rotasi secret key dan password database yang tercantum pada dokumen sumber.
- Simpan rahasia pada konfigurasi server; jangan commit dokumen berkredensial atau file `.env`.
- Terapkan policy akses terbatas sebelum deployment production.
- Verifikasi kembali jumlah data dan akses API di lingkungan tujuan; dokumentasi ini tidak mengubah database atau menjalankan perintah dalam dokumen sumber.

Sumber utama README adalah dokumen Word handoff serta pemeriksaan struktur notebook dan workbook yang disertakan.

## 12. Pemenuhan checklist Data Science

Bagian ini merangkum bukti di repository untuk kriteria analisis data, dashboard,
handoff data dan model. Status `Terpenuhi` berarti implementasi/dokumentasi dapat
diperiksa; `Sebagian` menunjukkan ada celah yang dijelaskan; `Belum` berarti belum
ada bukti cukup. Status ini bukan pengganti validasi pada data operasional UMKM.

### 12.1 Analisis bisnis, wrangling, dan hasil

| Kriteria | Status | Bukti |
|---|---|---|
| Merumuskan pertanyaan bisnis yang bisa dijawab data | Terpenuhi | Tujuh pertanyaan dan jawaban berada di [notebook analisis](Analisis_Data_Apotek_Asahan_Farma.ipynb). |
| Melakukan seluruh tahapan data wrangling | Terpenuhi | Notebook membaca spreadsheet, menilai kualitas, membersihkan faktur/kartu stok, memetakan ID, menangani ED placeholder, membentuk tabel batch/transaksi/retur, memvalidasi, dan mengekspor. |
| Menyajikan temuan serta rekomendasi yang relevan | Terpenuhi | Notebook menghasilkan jawaban, interpretasi, kesimpulan, dan tindak lanjut pengelolaan stok berdasarkan agregat EDA. |
| Menyediakan hasil dan petunjuk pemakaian bagi anggota tim | Terpenuhi | Workbook cleaning dan model-ready dipisahkan. Langkah ekspor, sheet wajib, perintah training, dan cara menjalankan dashboard tercantum di bagian 1, 3, 4, dan 11 README ini. |
| Memeriksa ketepatan data dan hasil analisis | Terpenuhi dengan batasan | Assertion notebook memeriksa duplikat, tanggal/nomor faktur kosong, pemetaan obat/distributor, satuan, ED placeholder, dan kecocokan obat kartu stok. Loader dan dashboard juga memvalidasi skema dan input model. Pemeriksaan struktur tidak membuktikan simulasi mewakili transaksi nyata. |

Pertanyaan bisnis yang dijawab notebook:

1. Jumlah unit dan nilai penjualan Oktober 2026. Nilai dihitung sebagai jumlah unit
   `umum`/`resep` dikali harga beli batch; bukan omzet harga jual atau margin karena
   harga jual tidak tersedia.
2. Nilai persediaan batch aktif. Ini snapshot sisa stok × harga beli pada tanggal
   acuan 1 November 2026, bukan nilai rata-rata persediaan selama Oktober.
3. Nilai write-off aktual dari transaksi bertipe `kedaluwarsa`, dibedakan dari
   estimasi nilai stok ED yang belum otomatis menjadi write-off.
4. Jumlah batch dengan prediksi risiko tinggi selama periode laporan.
5. Proporsi status risiko seluruh batch aktif. Batch tanpa ED masuk status “Belum
   Tersedia”, bukan diasumsikan aman.
6. Tren penjualan 12 bulan; notebook menyajikan unit per bulan dan dashboard juga
   menyajikan nilai berbasis harga beli.
7. Kategori dengan unit penjualan terbanyak dan tersedikit selama bulan laporan.

Tahapan cleaning lama tetap dipertahankan. EDA menggunakan dataframe hasil cleaning
(`fm`, `ks`, `obat_clean`, `dist`, `batch_clean`, `tx_clean`, `retur_clean`) dan
visualisasi menggunakan agregat EDA. Stok dihitung dari `batch_clean`; kolom
`sisa_versi_kartu` tidak dipakai karena dinyatakan tidak andal.

### 12.2 Dashboard dan sumber data

| Kriteria | Status | Bukti |
|---|---|---|
| Mengembangkan dashboard interaktif | Terpenuhi | [Dashboard Streamlit](streamlit_app.py) menampilkan KPI serta pie, line, dan bar chart. |
| Menampilkan indikator bisnis dan filter | Terpenuhi | Empat KPI: nilai stok aktif, jumlah batch berisiko, stok ED, dan penjualan bulanan; filter bulan laporan dan tanggal acuan stok. |
| Memperbarui data melalui unggahan atau koneksi | Terpenuhi | Streamlit menerima workbook `.xlsx` untuk sesi saat itu; bila tidak ada unggahan, dashboard membaca workbook notebook atau workbook referensi. File unggahan tidak disimpan permanen. |
| Mengutamakan data primer atau memberi label data pengganti | Terpenuhi melalui data pengganti | Dataset yang tersedia adalah **data sintetis**, bukan catatan operasional UMKM. Workbook menyebut data dibangkitkan tim dengan seed tetap, periode simulasi 1 Nov 2025–31 Okt 2026, dan nama distributor disamarkan. Jangan menyajikan hasil sebagai kondisi aktual. |
| Mengintegrasikan dashboard dengan aplikasi web Full-stack | Terpenuhi untuk Dashboard Analitik web | Aplikasi React mempunyai halaman `DashboardAnalitikPage` yang mengambil agregat melalui backend `GET /api/v1/dashboard/analitik`. Streamlit merupakan dashboard lokal pendamping dan tidak di-embed ke aplikasi web. |

Workbook training dihasilkan oleh notebook ke
`ai-service/data-apotek-bersih-notebook.xlsx` dengan sheet `04_obat`,
`05_distributor`, `06_batch`, dan `07_transaksi_keluar`. File tersebut dipakai oleh
[`train_model.py`](../ai-service/train_model.py). Jalankan langkah dashboard di
bagian 4 README ini; template workbook, kebutuhan dependency, dan batas unggahan
dijelaskan di bagian “Dashboard analitik Streamlit”.

Nilai penjualan/stock pada dashboard memakai harga beli karena harga jual tidak
tersedia. Istilah UI “Omzet Penjualan Bulanan” karena itu adalah nilai penjualan
berbasis biaya, bukan omzet harga jual atau laba. Pie chart menggunakan inferensi
`model_risk.joblib`, bukan label kejadian aktual.

### 12.3 Penyediaan data untuk model AI

| Kriteria | Status | Bukti |
|---|---|---|
| Menyepakati kebutuhan dan format bersama tim Gen AI | Sebagian | Format workbook dan fitur dapat ditinjau di notebook, training, dan API; catatan persetujuan eksplisit lintas tim belum tersedia di repository. |
| Melabeli, mentransformasi, dan membuat fitur sesuai kebutuhan model | Terpenuhi | Training membentuk target `is_risk`, menggabungkan master obat/distributor, dan menghitung fitur turunan. |
| Menyediakan kamus data | Terpenuhi | Workbook `data-apotek-bersih.xlsx`, sheet `03_kamus_data`, menjelaskan nama kolom, asal, tipe, kosong, unik, dan kolom yang tidak boleh menjadi fitur. Workbook cleaning menyertakan README/temuan/kamus data. |
| Membagi data training/testing dan mencegah kebocoran | Sebagian | Ada holdout 80:20 dengan stratifikasi kelas, tetapi split acak per batch dan fitur rata-rata penjualan dihitung dari seluruh periode sebelum pemisahan. Potensi kebocoran waktu/produk belum dihilangkan. |

Label `is_risk = 1` ditetapkan untuk batch yang muncul pada transaksi
`kedaluwarsa`, transaksi `retur`, atau berstatus `kedaluwarsa_tersisa`. Batch tanpa
ED dikeluarkan dari training. Fitur numerik adalah `qty_masuk`, `harga`,
`nilai_masuk`, `umur_exp_hari_saat_masuk`, `aturan_retur_bulan`,
`umur_efektif_retur_hari`, `rata_rata_penjualan_harian`, `estimasi_hari_habis`,
`rasio_habis_vs_exp`, `boleh_retur`, dan `perlu_resep`; fitur kategorikal adalah
`kategori` dan `satuan`.

Dataset yang tersedia berlabel **sintetis** pada README workbook dan notebook.
Sumber simulasi disebut `data-sintetis-apotek (2).xlsx`, dibangkitkan tim dengan
seed tetap; generator/sumber tersebut tidak disertakan di folder dokumentasi.
Simulasi berguna untuk pengembangan alur, bukan pengukuran performa nyata UMKM.

### 12.4 Model prediksi, evaluasi, dan integrasi

| Kriteria | Status | Bukti |
|---|---|---|
| Mengembangkan model yang sesuai kebutuhan fitur | Terpenuhi | Risiko batch dibuat sebagai tugas klasifikasi; regresi/forecasting tidak diperlukan untuk prediksi risiko ini. |
| Feature engineering dan evaluasi pengaruhnya | Sebagian | Fitur domain apotek dibuat dan Random Forest menghasilkan feature importance; belum ada eksperimen ablation sebelum/sesudah penambahan fitur. |
| Menguji pada data terpisah dengan metrik yang sesuai | Sebagian | [`train_model.py`](../ai-service/train_model.py) memakai holdout 20% berstratifikasi dan menghitung precision, recall, F1, ROC-AUC, confusion matrix, serta classification report. Split acak dan fitur agregat seluruh periode membatasi kesimpulan generalisasi. |
| Membandingkan model dan menjelaskan keterbatasan | Sebagian | Skrip membandingkan Logistic Regression, Random Forest, serta XGBoost (atau HistGradientBoosting jika XGBoost tidak tersedia), lalu memilih berdasarkan recall, F1, dan ROC-AUC. Tabel skor hanya dicetak saat training; skor tidak disimpan dalam artefak atau dicatat sebagai hasil tetap README. |
| Mengintegrasikan prediksi ke aplikasi web | Terpenuhi dengan asumsi input | AI service menyediakan `POST /predict-risk` dan `POST /predict-risk/batch`; backend memanggil layanan melalui adapter, dan frontend berkomunikasi lewat backend. Sebagian fitur seperti rata-rata penjualan harian/perlu resep dapat menggunakan nilai default backend. |

Fitur produk yang sama dapat muncul pada kedua bagian split; selain itu rata-rata
penjualan dibuat dari seluruh rentang transaksi. Karena itu skor random holdout
berpotensi lebih optimistis dibanding prediksi untuk periode mendatang. Label juga
berasal dari kejadian simulasi. Sebelum memakai skor untuk keputusan operasional,
evaluasi ulang dengan pemisahan waktu (latih di periode lama, uji di periode lebih
baru), pertimbangkan pemisahan berbasis produk, dan hitung fitur hanya dari
informasi yang tersedia pada tanggal prediksi.

Untuk menghasilkan tabel perbandingan, ekspor workbook dari notebook lalu jalankan
`python .\ai-service\train_model.py` dari root repository. Skrip mencetak metrik,
menyimpan model terpilih sebagai `ai-service/model_risk.joblib`, dan grafik
feature importance Random Forest sebagai `ai-service/feature_importance.png`.
Training ulang mengganti artefak yang dipakai aplikasi; lakukan hanya saat memang
ingin memperbarui model.

Alur integrasi prediksi:

```text
Frontend React → Backend Express → AI service FastAPI → model_risk.joblib
```

Frontend tidak memanggil AI service langsung. Backend menyiapkan request sesuai
kontrak fitur, AI service mengembalikan probabilitas/level risiko/rekomendasi, dan
backend meneruskan hasilnya ke fitur aplikasi. Dashboard React membaca analitik
melalui backend; Streamlit membaca workbook dan model lokal serta tidak melatih
atau mengganti model.