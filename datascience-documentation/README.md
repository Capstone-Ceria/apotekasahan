````markdown
# Dokumentasi Data Science — Apotek Asahan Farma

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

Untuk membuka notebook dari folder ini:

```bash
python -m jupyter lab Analisis_Data_Apotek_Asahan_Farma.ipynb
```

Periksa sel sebelum menjalankannya:

- Notebook memiliki perintah `!rm -rf apotekasahan`, yang menghapus folder bernama `apotekasahan` pada direktori kerja, lalu melakukan clone branch `cleaning-data`. Lewati sel ini jika tidak diperlukan; `rm -rf` juga bukan perintah standar Windows Command Prompt.
- Data input notebook berasal dari URL ekspor Google Sheets yang tertulis di dalam notebook, sehingga eksekusi lengkap membutuhkan internet dan akses ke sumber tersebut.
- Excel bersih yang disertakan bukan pengganti langsung input mentah notebook: nama sheet dan struktur yang diharapkan berbeda.
- Sel ekspor menulis `data-apotek-bersih.xlsx`. Ubah `OUTPUT_FILE`, misalnya menjadi `data-apotek-bersih-hasil-run.xlsx`, agar workbook yang disertakan tetap tersedia.

Notebook belum dijalankan ulang dalam penyusunan dokumentasi ini. Assertion di notebook memeriksa duplikat faktur, kelengkapan tanggal masuk/nomor faktur, pemetaan ID, keseragaman satuan, dan penghapusan tahun kedaluwarsa placeholder.

## 4. Konfigurasi Supabase

Supabase digunakan sebagai database dan REST Data API. Ambil nilai konfigurasi dari pengelola proyek melalui kanal yang sesuai.

| Parameter | Placeholder | Penggunaan |
| --- | --- | --- |
| Project URL | `https://<PROJECT_REF>.supabase.co` | Alamat proyek Supabase. |
| Publishable key | `<SUPABASE_PUBLISHABLE_KEY>` | Request aplikasi sesuai policy akses. |
| Secret key | `<SUPABASE_SECRET_KEY>` | Kode server saja. |
| Database URL | `postgresql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DATABASE>` | Koneksi database dari server. |
| Password database | `<DATABASE_PASSWORD>` | Disimpan pada konfigurasi server. |

Secret key, password database, dan connection string yang memuat password tidak boleh dimasukkan ke kode frontend atau repository. Dokumen sumber menyatakan bahwa kredensial telah terekspos dan perlu dirotasi; README ini tidak melakukan rotasi tersebut.

## 5. REST Data API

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

## 6. Policy baca untuk development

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

## 7. Contoh uji Windows PowerShell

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

## 8. Contoh inisialisasi JavaScript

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

## 9. Skema dan relasi database

| Relasi dari dokumen sumber | Keterangan |
| --- | --- |
| `distributor.dist_id → obat.dist_id` | Distributor obat. |
| `obat.obat_id → batch_stok.obat_id` | ID obat pada batch stok; ID database bertipe integer. |
| `batch_stok.batch_id → transaksi_keluar.batch_id` | Transaksi obat keluar per batch. |
| `batch_stok.batch_id → retur.batch_id` | Retur obat per batch. |

Menurut handoff, ID Excel seperti `OBT001` telah dipetakan menjadi integer pada database. Dokumen merujuk `00_obat_id_mapping.csv` untuk pencocokan ID sumber dengan ID database, tetapi file tersebut tidak termasuk dalam tiga berkas sumber yang diberikan dan tidak disertakan dalam folder ini.

## 10. Catatan handoff

- Rotasi secret key dan password database yang tercantum pada dokumen sumber.
- Simpan rahasia pada konfigurasi server; jangan commit dokumen berkredensial atau file `.env`.
- Terapkan policy akses terbatas sebelum deployment production.
- Verifikasi kembali jumlah data dan akses API di lingkungan tujuan; dokumentasi ini tidak mengubah database atau menjalankan perintah dalam dokumen sumber.

Sumber utama README adalah dokumen Word handoff serta pemeriksaan struktur notebook dan workbook yang disertakan.
