# Skenario Demo SIMAAF

Untuk demo ke PIC UMKM (Bu Anni, 14–20 Desember 2026) dan video presentasi capstone.

| | |
|---|---|
| **Durasi** | 15–20 menit demo + 10 menit tanya jawab |
| **Presenter** | Charlene (alur utama), Dio (backend & logika bisnis), Fachri (AI), Kendrick/Umar (data & dashboard), Nugroho/Anjar (UI) |
| **URL** | https://demosimaaf.web.id |
| **Tanggal acuan di aplikasi** | 31 Oktober 2026 (akhir data simulasi) |

---

## 1. Checklist H-1

**Aplikasi**
- [ ] Backend di VPS merespons `GET /api/v1/health` (https://simaaf.43-173-39-25.sslip.io/api/v1/health).
- [ ] Container AI service di VPS berjalan (`sudo docker compose ps` di folder `deploy/`).
- [ ] Vercel memakai `VITE_USE_MOCK=false` dan `VITE_API_BASE_URL` mengarah ke backend VPS.
- [ ] Login admin dan karyawan berhasil (password demo dibagikan lewat DM, **bukan** ditulis di repo atau slide).
- [ ] `tanggal_acuan` di Pengaturan = `2026-10-31`.
- [ ] Menu "Dashboard Old" dan "Token AI" sudah tidak tampil.
- [ ] Tidak ada data yang terlihat seperti data asli apotek (nama pasien, nama distributor asli, nomor telepon asli).

**Keamanan**
- [ ] Secret key dan password database Supabase sudah diganti setelah dibagikan di Discord.
- [ ] Policy `dev_read_*` (akses baca `anon`) sudah dihapus.

**Data contoh** (siapkan sebelum demo, catat ID-nya di sini)
- [ ] 1 foto faktur contoh untuk ekstraksi otomatis: `__________`
- [ ] Batch A, dekat batas retur (≤ 30 hari) dari distributor yang menerima retur: `__________`
- [ ] Batch B, sudah lewat batas retur dan mendekati kedaluwarsa: `__________`
- [ ] Batch C, dari distributor tanpa retur (`aturan_retur_bulan = 0`): `__________`
- [ ] Batch D, skor risiko `tinggi`: `__________`

**Cadangan**
- [ ] Rekaman layar alur lengkap (MP4, 5–7 menit), tersimpan offline di laptop presenter.
- [ ] Screenshot tiap langkah di folder Google Drive tim.
- [ ] Hotspot HP sebagai cadangan internet.

---

## 2. Alur Demo

Ceritanya mengikuti satu hari kerja di apotek: barang datang → dicek → ada yang harus diretur → stok dihitung ulang → pemilik melihat ringkasannya.

| # | Peran | Halaman | Yang ditunjukkan | Pesan untuk Bu Anni | Menit |
|---|---|---|---|---|---|
| 0 | - | Slide | Masalah: obat kedaluwarsa tidak sempat diretur karena batas retur tiap PBF berbeda dan dicatat manual | "Ini kerugian yang Ibu ceritakan waktu wawancara." | 2 |
| 1 | Karyawan | Login | Masuk sebagai karyawan. Menu pengaturan tidak muncul | Karyawan hanya melihat yang perlu untuk kerja harian | 1 |
| 2 | Karyawan | Input Faktur | Unggah foto faktur → baris obat terisi otomatis (nama, batch, ED, jumlah, harga) → koreksi satu baris → simpan | Tidak perlu ketik ulang faktur | 3 |
| 3 | Karyawan | Stok & Batch | Batch baru muncul, lengkap dengan **batas retur** yang dihitung otomatis dan urutan FEFO | Batas retur tiap distributor dihitung sistem | 2 |
| 4 | Karyawan | Pengingat & Retur | Tab "segera retur": Batch A. Tombol WhatsApp ke PIC distributor → **catat retur** → cetak Berita Acara Pengembalian | Tidak ada lagi retur yang terlewat | 3 |
| 5 | Karyawan | Pengingat & Retur | Batch B (lewat batas retur): **tandai prioritas jual**. Batch C (distributor tanpa retur, sudah ED): **catat dibuang** | Obat yang tidak bisa diretur tetap terlacak sampai dibuang | 2 |
| 6 | Karyawan | Stok Opname | Hitung fisik satu batch, isi jumlah sebenarnya + alasan → log audit tercatat | Selisih stok tercatat siapa dan kapan | 2 |
| 7 | Karyawan | Kalender PBF | Tanggal batas retur dan ED bulan ini, ekspor `.ics` ke kalender HP | Pengingat masuk ke HP | 1 |
| 8 | Admin | Login → Dashboard | Ganti ke akun admin. Nilai stok, batch berisiko, antrean tindakan | Ibu bisa melihat kondisi apotek dalam satu layar | 2 |
| 9 | Admin | Stok & Batch / Dashboard | Batch D dengan **skor risiko tinggi** dan penjelasan singkat fitur yang dipakai model | AI memberi peringatan lebih awal, sebelum batas retur | 2 |
| 10 | Admin | Pengaturan | Ubah aturan retur satu distributor → batas retur batch ikut berubah | Kalau PBF ganti kebijakan, cukup ubah di sini | 1 |

**Penutup (1 menit):** ringkas manfaat, lalu minta Bu Anni mengisi **final survey PIC** (paling lambat 21 Desember 2026).

---

## 3. Pertanyaan yang Mungkin Muncul

| Pertanyaan | Jawaban singkat |
|---|---|
| Apakah aplikasi mencatat penjualan? | Tidak. Sesuai cakupan, aplikasi fokus pada stok, retur, dan kedaluwarsa. Data penjualan di dashboard berasal dari data simulasi untuk melatih model. |
| Kenapa tanggalnya 31 Oktober 2026? | Data simulasi berakhir di tanggal itu. Di pemakaian nyata, tanggal acuan = hari ini. |
| Dari mana skor risiko? | Model klasifikasi yang dilatih dari pola batch (sisa umur sampai ED saat barang masuk, jumlah masuk, rata-rata penjualan harian, aturan retur distributor, kategori obat). Skor 0–1: rendah < 0,4, sedang 0,4–0,7, tinggi ≥ 0,7. Diperbarui otomatis setiap malam. |
| Bagaimana kalau ekstraksi faktur salah? | Semua hasil ekstraksi tampil sebagai draf yang bisa dikoreksi sebelum disimpan. |
| Apakah data aman? | Login wajib, hak akses dibedakan admin dan karyawan, password disimpan dalam bentuk hash, database hanya bisa diakses lewat server aplikasi. |
| Berapa biaya kalau dipakai terus? | Saat ini memakai Vercel dan Supabase versi gratis, serta VPS pinjaman untuk backend dan AI service. Untuk pemakaian rutin, perkiraan biaya bulanan dibahas di dokumen penutup. |

---

## 4. Rencana Cadangan

| Masalah | Tindakan |
|---|---|
| Backend tidak merespons | Cek `/api/v1/health`. Jika gagal, minta pengelola VPS menjalankan `sudo docker compose up -d` di folder `deploy/`; sementara itu pakai rekaman video. |
| Ekstraksi faktur gagal | Tunjukkan input manual di halaman yang sama, lalu screenshot hasil ekstraksi. |
| AI service mati | Skor risiko tetap tampil dari hasil job malam terakhir (tersimpan di database). |
| Internet putus | Putar rekaman video, jawab pertanyaan secara lisan. |

---

## 5. Setelah Demo

- [ ] Catat masukan Bu Anni di `docs/catatan-uji.csv` atau Google Sheets catatan uji.
- [ ] Kirim link aplikasi + panduan pengguna (PDF) ke Bu Anni.
- [ ] Ingatkan final survey PIC (batas 21 Desember 2026).
- [ ] Final submission paling lambat **20 Desember 2026 pukul 23.59**.
