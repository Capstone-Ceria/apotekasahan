# Dokumentasi Data Science — Apotek Asahan Farma

Dokumentasi pengolahan data apotek dan handoff teknis database Supabase untuk proyek `asah-dicoding-capstone`. README ini mengadaptasi dokumen `HANDOFF_TEKNIS_FULLSTACK_SUPABASE.docx`, disertai penjelasan notebook dan dataset yang tersedia dalam folder ini.

## Isi folder

```text
datascience-documentation/
├── README.md
├── Analisis_Data_Apotek_Asahan_Farma.ipynb
└── data-apotek-bersih.xlsx
```

| File | Kegunaan |
| --- | --- |
| [Notebook analisis](Analisis_Data_Apotek_Asahan_Farma.ipynb) | Eksplorasi awal, cleaning, validasi, dan ekspor data. |
| [Data apotek bersih](data-apotek-bersih.xlsx) | Dataset Excel yang disertakan untuk ditinjau atau dianalisis. |

Notebook dan Excel disalin dari berkas sumber tanpa perubahan. Dokumen Word tidak disertakan karena mengandung kredensial. Seluruh nilai kredensial dalam contoh README menggunakan placeholder.

## 1. Alur pengolahan data

Notebook memuat data sumber dari Google Sheets, kemudian menjalankan tahapan berikut:

1. Memeriksa jumlah baris, kolom, duplikat, dan sel kosong tiap tabel.
2. Membersihkan faktur: merapikan nama kolom, menghapus duplikat, mengisi header faktur ke bawah, menghapus kolom yang seluruhnya kosong, dan mengisi diskon kosong dengan nol.
3. Menyeragamkan satuan, memperbaiki nama produk dengan fuzzy matching (`difflib`, cutoff `0.6`), serta memetakan ID obat dan distributor.
4. Mengubah tanggal kedaluwarsa placeholder tahun 1930, 1931, dan 9999 menjadi nilai kosong (`NaT`).
5. Membersihkan kartu stok, mengisi jumlah masuk/keluar kosong dengan nol, dan mengklasifikasikan jenis transaksi.
6. Menyelaraskan tipe data tabel pendukung, menjalankan assertion kualitas data, lalu mengekspor Excel.

`total_faktur` tidak diisi ke bawah agar nilainya tidak dihitung berulang. Hasil fuzzy matching perlu ditinjau jika data sumber berubah.

### Asumsi dalam notebook

- `obat_id` unik; nama obat yang semula sama diasumsikan memiliki seri yang sama.
- `kategori` dan `kelas_perputaran` merupakan kandidat kategori/enum; `perlu_resep` berupa boolean dan `catatan` opsional.
- Nama obat pada kartu stok harus terpetakan ke master obat.
- Satu catatan stok diasumsikan hanya memiliki salah satu nilai masuk atau keluar, dan saldo `sisa` harus konsisten.
- `aturan_retur_bulan` menentukan batas retur sebelum kedaluwarsa; nilai nol berarti tidak boleh retur.
- `diskon_umum_persen` menyimpan persentase diskon distributor.

Tidak semua asumsi tersebut diperiksa oleh assertion yang tersedia. Bagian pertanyaan bisnis belum terisi dan bagian one-hot encoding baru berupa judul.

## 2. Dataset Excel yang disertakan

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

**Perbedaan versi:** kode ekspor notebook menulis tujuh sheet tanpa prefiks angka, sedangkan workbook yang disertakan memiliki sebelas sheet seperti tabel di atas. Karena itu, workbook ini tidak dapat dianggap sebagai hasil ekspor persis dari notebook yang disertakan.

## 3. Cara membuka dan menjalankan

Untuk membaca dataset yang tersedia, buka Excel langsung atau gunakan Python:

```bash
python -m pip install pandas numpy openpyxl jupyterlab
```

```python
import pandas as pd

data = pd.read_excel("data-apotek-bersih.xlsx", sheet_name=None)
print(list(data))
obat = data["04_obat"]
print(obat.head())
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
