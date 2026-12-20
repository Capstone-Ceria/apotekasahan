# Asumsi & Pertanyaan Terbuka: Logika Bisnis Backend (Dio)

Disusun 27 November 2026. Kode logika bisnis sudah dibuat di `backend/src/bisnis/` **tanpa menunggu** kesepakatan final, dengan acuan `docs/02-Desain-Database.md` v1.0, `docs/03-API-Contract.md` v1.1, `docs/05-Rencana-Pengujian.md`, dan `docs/TRIAGE_12_KOMENTAR.md`.

Semua angka yang masih asumsi ada di **satu file**: `backend/src/bisnis/config/default.js` (kode `[A-xx]` di bawah sama dengan komentar di file itu). Kalau jawaban berbeda dari asumsi, biasanya cukup ubah satu nilai di sana; tes otomatis (`npm test`, 52 tes) langsung menunjukkan apa yang terdampak.

Status: ⏳ = menunggu jawaban, ✅ = sudah jelas dari dokumen tim (tinggal dikonfirmasi).

---

## A. Untuk Charlene (fondasi backend)

| Kode | Asumsi yang dipakai sekarang | Kalau ternyata beda, yang diubah |
| --- | --- | --- |
| A-20 ⏳ | **Klien HTTP ke FastAPI** sudah saya tulis (`adapters/prediksi/index.js`: timeout 5 dtk, header `X-Internal-Secret`, catat ke `riwayat_inferensi`, fallback "Skor belum tersedia"). Usul: Charlene cukup memakai ini, atau menggantinya dengan klien sendiri yang punya method `prediksi(fitur)`. | Hanya adapter. Service tidak berubah. |
| A-21 ⏳ | **Titik sambung simpan batch**: endpoint `POST /faktur/simpan-batch` milik Charlene memanggil `bisnis.batchMasuk.siapkan(...)` sebelum INSERT (validasi + hitung `nilai_total`, `batas_retur`, `status_retur`), lalu `bisnis.batchMasuk.setelahTersimpan(ids)` setelah COMMIT (hitung skor). | Cara panggil saja. |
| A-24 ⏳ | **Middleware auth**: router saya menerima `auth: { wajibLogin, wajibAdmin }` dari Charlene. Default-nya hanya mengecek `req.user.role` (diasumsikan diisi middleware JWT). | Satu baris saat mount router. |
| ⏳ | **Struktur folder**: semua kode saya ada di `backend/src/bisnis/` (domain, services, repositories, adapters, http, config). Kerangka `backend/` lain (app.js, auth, db, migration) belum ada dan tetap bagian Charlene. `backend/package.json` saya buat minimal; silakan digabung/ditimpa. | Pindah folder saja; import antarfile di dalam `bisnis/` relatif. |
| ⏳ | **Akses DB**: semua SQL ada di `repositories/postgres.js` (raw `pg`, sesuai DDL v1.0, **belum diuji ke Neon**). Kalau Charlene pakai ORM lain, buat implementasi baru dengan method di `repositories/KONTRAK.md`. | Hanya folder `repositories/`. |
| ✅ | **Format respons** mengikuti kontrak API §1.2: `{ sukses, pesan, data, meta }` dan error `{ sukses:false, pesan, error_kode, detail }`. | Tidak ada |
| A-15 ⏳ | **Nilai `status_retur`**: saya pakai `bisa_diretur`, `lewat_batas`, `tidak_bisa_diretur` (aturan 0), `sudah_diretur`, `dibuang` (sesuai frontend & triage). Dokumen DB menyebut `belum_diretur` dan tidak punya `tidak_bisa_diretur`/`dibuang`. Kolomnya VARCHAR tanpa CHECK, jadi tetap jalan. Mohon dikunci di migration. | Konstanta `STATUS_RETUR` di `domain/retur.js`. |
| ⏳ | **`status_risiko` saat skor belum ada** saya isi `'belum_tersedia'` (kontrak API), bukan NULL (dokumen DB). `keterangan` = "Skor belum tersedia". | `domain/risiko.js`. |
| ⏳ | **`status_retur` disimpan di DB sebagai cache**, tapi semua menu menghitung ulang dari `batas_retur` + tanggal acuan saat dibaca. Saat tanggal acuan / aturan retur berubah, kolom di DB ikut disegarkan. | Tidak ada |
| ⏳ | **Endpoint yang saya isi**: `GET/PUT /pengaturan`, `GET /pengaturan/aturan-retur`, `PUT /pengaturan/aturan-retur/:id`, `GET /pengingat`, `GET /pengingat/notifikasi`, `POST /penyesuaian-stok`, `GET /batches/:id/penyesuaian`, `GET /batches`, `GET /batches/:id`, `GET /dashboard/analitik`, plus usulan `POST /risiko/hitung-ulang`. `GET /batches` bisa bentrok dengan modul batch Charlene; mohon diputuskan siapa yang memegang. | Hapus route yang tidak dipakai di `http/router.js`. |
| ⏳ | **Belum dibuat (butuh perubahan skema dulu)**: catat retur (`POST /retur`), catat dibuang, prioritas jual (triage #7–#9), opname massal (`/penyesuaian-stok/massal`). Perlu tabel log retur/pembuangan dan kolom `prioritas_jual`. Sesuai plan, perubahan skema diumumkan dulu. | Tidak ada |
| ⏳ | **Env baru** (untuk `.env.example`, tanpa nilai rahasia): `PREDIKSI_MODE` (`http`/`stub`/`mati`), `PREDIKSI_URL`, `PREDIKSI_SECRET`, `PREDIKSI_TIMEOUT_MS`. | Tidak ada |
| A-25 ⏳ | **Fungsi daftar tenggat per tanggal (`domain/tenggat.js` & `bisnis.laporan.daftarTenggat`)**: sudah dibuat untuk rentang bulan `YYYY-MM` inklusif (`{ bulan_awal, bulan_akhir }` atau shorthand `{ bulan }`), memakai ulang `domain/retur.js` (`hitungKolomRetur` & `batchAktif`) tanpa duplikasi rumus, dan **belum dipasang di `http/router.js`** serta tidak menambah tabel baru. | Pasang endpoint di router bila kontrak API kalender sudah disepakati. |

## B. Untuk PIC / Bu Anni (lewat penghubung UMKM)

| Kode | Asumsi | Sumber |
| --- | --- | --- |
| A-02 ✅ | Batas retur = **tanggal kedaluwarsa dikurangi N bulan** (bukan N bulan sejak diterima). | docs/02 §3.3 |
| A-03 ⏳ | Distributor yang belum punya aturan dianggap **6 bulan**. | docs/02 §3.3 ("default 6 bulan") |
| A-04 ⏳ | Pilihan aturan hanya **0, 1, 3, 6 bulan** (0 = tidak terima retur). Kalau ada distributor 2/12 bulan, tinggal ditambah. | docs/02 §3.3 |
| A-05 ⏳ | Pada **hari H** batas retur obat **masih bisa** diretur; mulai H+1 "Lewat Batas Retur". Kalau tanggal hasil pengurangan tidak ada (31 Mar − 1 bln) dipakai tanggal terakhir bulan itu (28/29 Feb). | Asumsi tim |
| A-11 ⏳ | **Stok menipis dihitung per batch** (`0 < stok ≤ stok_minimum obat`), mengikuti frontend & triage #11. Dokumen DB menulis per obat (total semua batch). Mode `per_obat` juga sudah tersedia, tinggal ganti satu nilai. | Konflik docs/02 §3.4 vs triage #11 |
| A-19 ⏳ | Obat yang **ED-nya hari ini** dianggap sudah kedaluwarsa. | Asumsi tim |
| A-01 ✅ | Tanggal acuan default **31 Okt 2026**, bisa diubah admin, dipakai seragam di pengingat, tabel, dashboard. | Project plan |

## C. Untuk Fachri & Umar (model risiko & angka dashboard)

| Kode | Asumsi | Yang perlu dikonfirmasi |
| --- | --- | --- |
| A-16 ⏳ | **Diperbarui 6 Des:** adapter memetakan ke format `ai-service/main.py`: `qty_masuk, harga, umur_exp_hari_saat_masuk, aturan_retur_bulan, rata_rata_penjualan_harian, boleh_retur, perlu_resep, kategori, satuan`; respons `risk_probability` + `risk_level` (KRITIS/WASPADA/AMAN = tinggi/sedang/rendah). Format lama masih ada lewat `prediksi.format='kontrak'`. | Fachri: cukup begini? |
| A-17 ⏳ | **Diperbarui 6 Des:** aturan 0 dikirim sebagai `aturan_retur_bulan=0` dan `boleh_retur=false`. | Sesuai cara model dilatih? |
| A-26 ✅ | **Selesai:** `rata_rata_penjualan_harian` ditarik langsung dari `transaksi_keluar` (`WHERE jenis IN ('umum', 'resep')`, total unit terjual per `obat_id` dibagi rentang hari transaksi `(MAX(tanggal) - MIN(tanggal)) + 1`, dibulatkan 4 desimal) pada `postgres.js` & `inMemory.js`, dan `perlu_resep` diambil dari kolom `obat.perlu_resep`. Nilai bawaan `0`/`false` hanya dipakai sebagai fallback untuk obat baru yang belum punya histori transaksi. | Terverifikasi pada Supabase (1.395/1.409 batch bernilai > 0) & diteruskan ke FastAPI. |
| A-09 ⏳ | **Diperbarui 6 Des:** fitur model Fachri bersifat statis saat batch masuk (qty, harga, umur ED, aturan retur), jadi skor **tidak** dihitung ulang saat tanggal acuan berubah (`hitungUlangSaatTanggalAcuanBerubah=false`). Hitung ulang saat aturan retur berubah tetap jalan. | Benar statis? Ada endpoint batch (banyak sekaligus) supaya 1.400 batch tidak dipanggil satu-satu? |
| A-06 ⏳ | Label risiko: **tinggi ≥ 0,70, sedang ≥ 0,40, rendah < 0,40** (disamakan dengan KRITIS/WASPADA/AMAN di FastAPI, 6 Des). | Ambang hasil kalibrasi model? |
| A-07 ⏳ | Kalau FastAPI mengembalikan `kategori_risiko`, label itu yang dipakai; kalau tidak ada, pakai ambang A-06. | Mana yang jadi sumber kebenaran? |
| A-10 ⏳ | URL `POST {PREDIKSI_URL}/predict-risk`, header `X-Internal-Secret`, timeout 5 detik, satu batch per request. | Timeout wajar di Render free tier (cold start bisa > 30 dtk)? |
| A-08 ⏳ | Kalau prediksi gagal setelah stok berubah, skor lama **dikosongkan** jadi "belum tersedia" (bukan dipertahankan). | Tidak ada |
| A-23 ⏳ | Batch yang stoknya jadi 0 tidak dikirim ke model. | Tidak ada |
| A-13 ⏳ | **Batch berisiko** di dashboard = `status_risiko = tinggi` **atau** sudah lewat batas retur. Nilai berisiko = Σ(jumlah_saat_ini × harga_beli_satuan) batch tersebut. | Umar: apakah sama dengan definisi di analisis? |
| ✅ | **Nilai persediaan** = jumlah_saat_ini × harga_beli_satuan, dihitung dalam satuan sen supaya tabel & dashboard sama persis (TC-DSH-001). | Umar: cocokkan dengan hitungan manual. |

## D. Untuk Nugroho (bentuk respons)

- A-18: Sesuai triage #12, batch "lewat batas" tidak pernah tampil "Risiko Tinggi". Saya **tidak mengubah** nilai dari model; respons membawa dua field: `status_risiko` (asli) dan `status_risiko_tampil` (untuk badge). Filter `status_risiko` di `GET /batches` memakai label tampil.
- `GET /pengingat` mengembalikan `daftar_item` (datar, urut tenggat, sesuai kontrak §5.1) **dan** `daftar.{bisa_diretur, mendesak_retur, lewat_batas_retur, mendekati_kedaluwarsa, stok_menipis}` (snake_case, mengganti `bisaDiretur`, dst. di mock frontend). Item lewat batas membawa `aksi_disarankan`: `prioritas_jual` / `catat_dibuang`.
- `GET /dashboard/analitik?bulan=YYYY-MM` menggantikan endpoint dashboard lama dan menyajikan KPI bulanan, omzet per kategori, tren penjualan 12 bulan, serta distribusi status risiko batch.
- `GET /pengingat/notifikasi` meniru `getHeaderNotifications()` (id, type, tone, title, detail, targetPage).
- A-12: urgensi `kritis` bila sisa ≤ 15 hari (retur) / ≤ 30 hari (ED), sama dengan frontend.
- A-22: validasi "tanggal kedaluwarsa tidak boleh lampau" (TC-INP-007) memakai **tanggal acuan** sebagai "hari ini", supaya konsisten dengan data simulasi.
- A-14: batch yang sudah diretur/dibuang ditolak saat penyesuaian stok (422 `ERR_BATCH_TIDAK_AKTIF`).
- `POST /penyesuaian-stok` membalas **200** (sesuai contoh §6.1), walau tabel kode status §1.3 menyebut 201.
- A-25: `bisnis.laporan.daftarTenggat({ bulan_awal, bulan_akhir, bulan, jenis, hanya_aktif })` (dan fungsi murni `domain/tenggat.daftarTenggatPerTanggal`) mengembalikan `{ tanggal_acuan, rentang, ringkasan, per_tanggal }`. Array `per_tanggal` bersifat *sparse* (hanya tanggal yang punya minimal 1 tenggat, terurut menaik `YYYY-MM-DD`), memisahkan `batas_retur` dan `kedaluwarsa` sekaligus menyediakan gabungan `item` (batas retur lebih dulu). Default hanya memuat batch aktif (`hanya_aktif: true`); `sudah_lewat` mengikuti `[A-05]` untuk batas retur (`sisa_hari < 0`) dan `[A-19]` untuk kedaluwarsa (`sisa_hari <= 0`); distributor aturan 0 bulan tidak menghasilkan tenggat retur. Belum di-mount ke router utama.

## E. Kalender (7 Des)

| Kode | Asumsi | Yang perlu dikonfirmasi |
| --- | --- | --- |
| A-27 ⏳ | `GET /kalender/milestones?bulan=11&tahun=2026` mengikuti skema `MilestonesResponse` di openapi (`type` retur/exp, `color`). Warna: retur `rose` (dari contoh openapi), ED `amber` (**tebakan**). Jalur ekspor: `/kalender/export.ics` (openapi) dan `/kalender/ekspor-ics` (docs/03 §10.2) keduanya dilayani; bulan boleh `11`+`tahun` atau `2026-11`. | Nugroho: warna ED dan jalur mana yang dipakai frontend. |
| A-28 ⏳ | **Hari libur nasional 2026 diketik dari ingatan**, belum dicocokkan dengan SKB 3 Menteri. Tahun lain kosong (`meta.data_tersedia=false`). `GET /kalender/hari-libur?tahun=`. | Cek ulang daftar sebelum demo; siapa yang memegang data libur tahun depan. |
| ⏳ | Tenggat kalender memakai `domain/tenggat.js` (milik tim, A-25 di sana): batch non-aktif tidak ditampilkan, tanggal acuan dipakai seragam. | Tidak ada |
| ✅ | Catatan harian kalender (`merah`/`pbf`/`opname`) kini memakai tabel `catatan_kalender` (`backend/db/migrations-supabase/004_catatan_kalender.sql`) dan endpoint `GET/POST/PATCH/DELETE /api/v1/kalender/catatan` (seluruh pengguna login untuk kolaborasi lintas shift). | Sudah disinkronkan di backend & frontend. |


## F. Retur, dibuang, prioritas jual, opname massal (7 Des)

Endpoint: `POST /retur` (201) + `GET /retur`, `POST /batches/:id/buang` (201, alias `/batch/:id/buang`) + `GET /pembuangan`, `PATCH /batches/:id/prioritas-jual` (alias `/batch/:id/prioritas-jual`), `POST /penyesuaian-stok/massal`. Perlu migration draft 010-011 (`backend/db/migrations-draft/`) sebelum jalan di Postgres; repo memori sudah mendukung.

| Kode | Asumsi | Yang perlu dikonfirmasi |
| --- | --- | --- |
| A-29 ⏳ | **Retur**: boleh sebagian; hanya batch aktif dan berstatus `bisa_diretur` menurut **tanggal acuan** (bukan kolom tersimpan). Baris tidak valid dilaporkan di `gagal[]`, baris valid tetap diproses; kalau semuanya gagal => 422 `ERR_TIDAK_ADA_BATCH_VALID`. Jumlah melebihi stok ditolak (frontend memotong diam-diam). **Dibuang**: hanya batch yang sudah ED (ED hari ini dianggap ED, A-19). **Prioritas jual**: hanya batch lewat batas atau tidak bisa diretur yang belum ED; boleh sekaligus mencatat unit terjual. Stok habis lewat retur/dibuang => status `sudah_diretur`/`dibuang`, risiko `rendah`, skor 0 (seperti frontend). Retur/buang/jual tidak memicu hitung ulang skor. | Nugroho: frontend membaca `gagal[]`? PIC: boleh membuang obat yang belum ED? (sekarang ditolak) |
| A-30 ✅ | **Opname massal**: baris dicocokkan lewat `batch_id`, atau `nomor_batch` (+ `nama_obat` bila perlu; abaikan huruf besar/kecil dan spasi ganda). Bila tidak cocok batch eksisting **dan** baris membawa `nama_obat` + `tanggal_kedaluwarsa` valid, backend otomatis membuat obat (bila belum ada) dan batch awal baru beserta log `0 -> jumlah_sesudah` (`jumlah_dibuat`). Bila tidak membawa `nama_obat` / `tanggal_kedaluwarsa` valid, tetap dilaporkan `ERR_BATCH_TIDAK_DITEMUKAN`. | Sudah diselaraskan dengan `PenyesuaianStokPage.jsx` (`updatedCount` & `createdCount`). |

Semua mutasi stok kini menulis ke `penyesuaian_stok` dengan kolom `jenis` (`opname`, `retur`, `dibuang`, `prioritas_jual`), jadi riwayat per batch tetap satu daftar.

---

## Cara mencoba

```bash
cd backend
npm install
npm test               # 52 tes, tanpa database
npm run dev:bisnis     # server coba di http://localhost:3001/api/v1, data memori + prediksi stub
# Header pengganti login sementara:  X-Peran: admin   atau   X-Peran: karyawan
```
