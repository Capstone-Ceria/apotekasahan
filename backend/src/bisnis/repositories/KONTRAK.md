# Kontrak Repository (akses data)

Semua service di `services/` hanya bicara ke objek `repo` dengan method di bawah.
Tidak ada SQL atau ORM di luar folder `repositories/`. Kalau Charlene memutuskan
skema/ORM lain (Prisma, Knex, Sequelize, raw `pg`), cukup buat implementasi baru
dengan method yang sama; logika bisnis dan tes tidak perlu diubah.

Implementasi yang ada:
- `inMemory.js`: untuk tes dan mock lokal (dipakai `test/`).
- `postgres.js`: raw SQL `pg` sesuai `docs/02-Desain-Database.md` v1.0. **Belum diuji ke DB sungguhan.**

| Method | Masukan | Keluaran |
| --- | --- | --- |
| `ambilPengaturan()` | - | objek `{ kunci: nilai }` (nilai string, seperti tabel `pengaturan`) |
| `simpanPengaturan(obj)` | `{ kunci: nilai }` | - (upsert per kunci) |
| `ambilDistributor(id)` | id | `{ id, kode, nama, ... }` atau `null` |
| `buatObat(rec)` | `{ nama_obat, distributor_id, kategori?, satuan?, harga_beli_ref?, perlu_resep?, stok_minimum? }` | baris master obat baru beserta `id` & `kode_obat` |
| `daftarAturanRetur()` | - | `[{ distributor_id, kode_distributor, nama_distributor, bulan_sebelum_kedaluwarsa (null bila belum diatur), keterangan }]` |
| `ambilAturanRetur(distributorId)` | id | `{ distributor_id, bulan_sebelum_kedaluwarsa, keterangan }` atau `null` |
| `simpanAturanRetur(distributorId, { bulan_sebelum_kedaluwarsa, keterangan })` | | baris tersimpan |
| `ambilBatch(id, { kunci })` | `kunci: true` = `SELECT ... FOR UPDATE` | baris batch gabungan (lihat di bawah) atau `null` |
| `daftarBatch({ distributor_id?, ids?, hanya_aktif? })` | | array baris batch gabungan |
| `perbaruiBatch(id, field)` | field kolom tabel `batch` | - |
| `catatPenyesuaian(log)` | baris `penyesuaian_stok` | baris + `id`, `created_at` |
| `daftarPenyesuaian(batchId)` | | `[{ id, tanggal, jumlah_sebelum, jumlah_sesudah, selisih, alasan, petugas }]` |
| `catatInferensi(rec)` | baris `riwayat_inferensi` | - |
| `daftarCatatanKalender({ tanggal?, bulan_awal?, bulan_akhir?, kategori? })` | filter opsional | daftar catatan kalender terurut `tanggal ASC, created_at DESC` beserta `petugas` |
| `ambilCatatanKalender(id)` | integer `id` | baris catatan kalender atau `null` |
| `buatCatatanKalender(rec)` | `{ tanggal, teks, kategori, selesai, user_id }` | baris catatan baru beserta `id`, `petugas`, `created_at` |
| `perbaruiCatatanKalender(id, patch)` | `id`, `{ tanggal?, teks?, kategori?, selesai? }` | baris catatan terbarui atau `null` |
| `hapusCatatanKalender(id)` | integer `id` | ringkasan baris terhapus atau `null` |
| `daftarTransaksiKeluar({ batch_id?, search?, jenis?, dari?, sampai?, page?, limit? })` | filter & paginasi opsional | `{ items, total, page, limit, total_pages, ringkasan: { total_transaksi, total_unit, per_jenis, periode } }` (baca-saja) |
| `buatIdBerikutnya(entitas)` | `'batch' \| 'obat' \| 'distributor'` | 1 string ID VARCHAR berikutnya (`B00001`, `OBT001`, `D01`) berdasarkan ID terakhir di DB |
| `buatDaftarIdBerikutnya(entitas, jumlah)` | entitas, `jumlah` (`1..10000`) | array `string[]` berisi `jumlah` ID berurutan berikutnya. **Wajib dipanggil di dalam `transaksi(fn)` bersama `INSERT`** agar `pg_advisory_xact_lock` bertahan hingga `COMMIT`. |
| `transaksi(fn)` | `fn(repoTx)` async | hasil `fn`; rollback kalau `fn` melempar |

**Format Primary Key VARCHAR**: `batch` (`B00001`, `^B\d{5,}$`), `obat` (`OBT001`, `^OBT\d{3,}$`), `distributor` (`D01`, `^D\d{2,}$`). Tabel log/pengaturan tetap memakai `SERIAL`.

**Baris batch gabungan** = kolom tabel `batch` + `kode_obat, nama_obat, kategori, satuan, stok_minimum`
(dari `obat`) + `kode_distributor, nama_distributor, telepon_distributor` (dari `distributor`)
+ `aturan_retur_bulan` (dari `aturan_retur`, `null` kalau belum diatur).
