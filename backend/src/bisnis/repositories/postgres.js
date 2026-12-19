'use strict';

/**
 * Implementasi repository PostgreSQL (raw `pg`) untuk skema Supabase
 * project `asah-dicoding-capstone` (tabel eksisting: distributor, obat,
 * batch_stok, transaksi_keluar, retur + migrasi aditif 001..003).
 *
 * Semua kontrak method mengikuti `repositories/KONTRAK.md` agar lapisan
 * services/ dan domain/ tetap independen dari nama tabel/kolom DB.
 */

const { spesifikasiId, idBerikutnyaDariMaks } = require('../domain/id');

const PETA_KOLOM_BATCH = Object.freeze({
  jumlah_saat_ini: 'sisa_akhir',
  nilai_total: 'nilai_total',
  batas_retur: 'batas_retur',
  status_retur: 'status_retur',
  skor_risiko: 'skor_risiko',
  status_risiko: 'status_risiko',
  keterangan: 'keterangan',
  prioritas_jual: 'prioritas_jual',
  prioritas_jual_pada: 'prioritas_jual_pada',
  status_aktif: 'status_aktif',
});

const PETA_KOLOM_CATATAN = Object.freeze({
  tanggal: 'tanggal',
  teks: 'teks',
  kategori: 'kategori',
  selesai: 'selesai',
});

const TABEL_ID_SUPABASE = Object.freeze({
  batch: Object.freeze({ tabel: 'batch_stok', kolom: 'batch_id' }),
  obat: Object.freeze({ tabel: 'obat', kolom: 'kode_obat' }),
  distributor: Object.freeze({ tabel: 'distributor', kolom: 'dist_id' }),
});

const KOLOM_SELECT_BATCH_INTI = `
  b.batch_id AS id,
  b.obat_id,
  COALESCE(b.dist_id, o.dist_id) AS distributor_id,
  b.no_batch AS nomor_batch,
  b.exp AS tanggal_kedaluwarsa,
  b.tgl_masuk AS tanggal_masuk,
  b.qty_masuk AS jumlah_awal,
  b.sisa_akhir AS jumlah_saat_ini,
  b.harga AS harga_beli_satuan,
  COALESCE(b.nilai_total, b.sisa_akhir * b.harga) AS nilai_total,
  b.batas_retur,
  b.status_retur,
  b.skor_risiko,
  b.status_risiko,
  b.keterangan,
  b.prioritas_jual,
  b.prioritas_jual_pada,
  b.status_aktif,
  b.qty_keluar_total,
  COALESCE(o.kode_obat, 'OBT' || LPAD(o.obat_id::text, 3, '0')) AS kode_obat,
  o.nama_obat,
  o.kategori,
  o.satuan,
  o.stok_minimum,
  o.perlu_resep,
  o.kelas_perputaran,
  d.dist_id AS kode_distributor,
  d.nama_samaran AS nama_distributor,
  d.telepon AS telepon_distributor,
  d.aturan_retur_bulan`;

// Rata-rata penjualan harian per batch: hanya penjualan normal (umum/resep)
// SEBELUM tgl_masuk batch, dibagi rentang tanggal penjualan pertama s.d. H-1
// tgl_masuk. Batch tanpa riwayat sebelum masuk = 0.0 (obat baru).
const CTE_MASUK_OBAT = `
  WITH masuk_obat AS (
    SELECT obat_id, MIN(tgl_masuk) AS obat_masuk_pertama
      FROM batch_stok
     GROUP BY obat_id
  )`;

const SELECT_BATCH_DAFTAR = `${CTE_MASUK_OBAT}
  SELECT ${KOLOM_SELECT_BATCH_INTI},
         COALESCE(pj.rata_rata_penjualan_harian, 0) AS rata_rata_penjualan_harian,
         mo.obat_masuk_pertama
    FROM batch_stok b
    LEFT JOIN obat o ON o.obat_id = b.obat_id
    JOIN distributor d ON d.dist_id = COALESCE(b.dist_id, o.dist_id)
    LEFT JOIN LATERAL (
      SELECT ROUND(
               COALESCE(SUM(t.jumlah), 0)::numeric
               / GREATEST((b.tgl_masuk - MIN(t.tanggal))::numeric, 1),
               4
             ) AS rata_rata_penjualan_harian
        FROM transaksi_keluar t
        JOIN batch_stok b2 ON b2.batch_id = t.batch_id
       WHERE b2.obat_id = b.obat_id
         AND t.jenis IN ('umum', 'resep')
         AND t.tanggal < b.tgl_masuk
    ) pj ON TRUE
    LEFT JOIN masuk_obat mo ON mo.obat_id = b.obat_id`;

// Query ambilBatch tunggal tanpa GROUP BY pada JOIN agar aman untuk FOR UPDATE OF b
const SELECT_BATCH_TUNGGAL = `
  SELECT ${KOLOM_SELECT_BATCH_INTI},
         COALESCE((
           SELECT ROUND(
             COALESCE(SUM(t.jumlah), 0)::numeric
             / GREATEST((b.tgl_masuk - MIN(t.tanggal))::numeric, 1),
             4
           )
             FROM transaksi_keluar t
             JOIN batch_stok b2 ON b2.batch_id = t.batch_id
            WHERE b2.obat_id = b.obat_id
              AND t.jenis IN ('umum', 'resep')
              AND t.tanggal < b.tgl_masuk
         ), 0) AS rata_rata_penjualan_harian,
         (SELECT MIN(b3.tgl_masuk) FROM batch_stok b3 WHERE b3.obat_id = b.obat_id) AS obat_masuk_pertama
    FROM batch_stok b
    LEFT JOIN obat o ON o.obat_id = b.obat_id
    JOIN distributor d ON d.dist_id = COALESCE(b.dist_id, o.dist_id)`;

const p = (n) => '$' + n;

function buatRepo(exec, pool) {
  const q = async (text, params) => (await exec(text, params)).rows;

  const repo = {
    // ---- Pengguna (Auth) ----
    async ambilPenggunaByEmail(email) {
      const rows = await q('SELECT id, nama, email, password_hash, role, is_active FROM pengguna WHERE LOWER(email) = LOWER($1) LIMIT 1', [email]);
      return rows[0] || null;
    },
    async ambilPenggunaById(id) {
      const rows = await q('SELECT id, nama, email, role, is_active FROM pengguna WHERE id = $1 LIMIT 1', [id]);
      return rows[0] || null;
    },

    // ---- Pengaturan ----
    async ambilPengaturan() {
      const rows = await q('SELECT kunci, nilai FROM pengaturan');
      return Object.fromEntries(rows.map((r) => [r.kunci, r.nilai]));
    },
    async simpanPengaturan(obj) {
      for (const [k, v] of Object.entries(obj)) {
        await q(
          `INSERT INTO pengaturan (kunci, nilai) VALUES ($1, $2)
           ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai, updated_at = NOW()`,
          [k, String(v)]
        );
      }
    },

    // ---- Master Obat & Distributor ----
    async daftarObat({ search, kategori, distributor_id } = {}) {
      const where = ['o.is_active = true'];
      const params = [];
      if (search) {
        params.push(`%${search}%`);
        where.push(`(o.nama_obat ILIKE ${p(params.length)} OR COALESCE(o.kode_obat, '') ILIKE ${p(params.length)})`);
      }
      if (kategori) {
        params.push(kategori);
        where.push(`o.kategori = ${p(params.length)}`);
      }
      if (distributor_id) {
        params.push(distributor_id);
        where.push(`o.dist_id = ${p(params.length)}`);
      }
      return q(
        `SELECT o.obat_id AS id,
                COALESCE(o.kode_obat, 'OBT' || LPAD(o.obat_id::text, 3, '0')) AS kode_obat,
                o.nama_obat,
                o.kategori,
                o.satuan,
                o.harga_beli_ref,
                o.perlu_resep,
                o.kelas_perputaran,
                o.stok_minimum,
                o.dist_id AS distributor_id,
                d.nama_samaran AS nama_distributor
           FROM obat o
           LEFT JOIN distributor d ON d.dist_id = o.dist_id
          WHERE ${where.join(' AND ')}
          ORDER BY o.obat_id`,
        params
      );
    },
    async buatObat(rec) {
      await q('SELECT pg_advisory_xact_lock(hashtext($1))', ['id_seq:obat']);
      const maksRows = await q('SELECT COALESCE(MAX(obat_id), 0) AS maks FROM obat');
      const nextId = Number((maksRows[0] && maksRows[0].maks) || 0) + 1;
      const kodeObat = rec.kode_obat || `OBT${String(nextId).padStart(3, '0')}`;
      const rows = await q(
        `INSERT INTO obat (
           obat_id, kode_obat, nama_obat, kategori, satuan,
           harga_beli_ref, perlu_resep, kelas_perputaran, stok_minimum, dist_id, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true)
         RETURNING obat_id AS id,
                   kode_obat,
                   nama_obat,
                   kategori,
                   satuan,
                   harga_beli_ref,
                   perlu_resep,
                   kelas_perputaran,
                   stok_minimum,
                   dist_id AS distributor_id,
                   (SELECT d.nama_samaran FROM distributor d WHERE d.dist_id = obat.dist_id) AS nama_distributor`,
        [
          nextId,
          kodeObat,
          String(rec.nama_obat).trim(),
          rec.kategori || 'Umum',
          rec.satuan || 'strip',
          rec.harga_beli_ref !== undefined && rec.harga_beli_ref !== null ? Number(rec.harga_beli_ref) : null,
          Boolean(rec.perlu_resep),
          rec.kelas_perputaran || 'sedang',
          Number(rec.stok_minimum ?? 10),
          rec.distributor_id,
        ]
      );
      await q(`SELECT setval(pg_get_serial_sequence('public.obat', 'obat_id'), GREATEST($1::bigint, 1), true)`, [nextId]).catch(() => {});
      return rows[0];
    },
    async daftarDistributor() {
      return q(
        `SELECT dist_id AS id,
                dist_id AS kode,
                nama_samaran AS nama,
                aturan_retur_bulan,
                diskon_umum_persen,
                alamat,
                telepon,
                email,
                kontak_person,
                keterangan_retur AS keterangan,
                is_active
           FROM distributor
          WHERE is_active = true
          ORDER BY dist_id`
      );
    },
    async ambilDistributor(id) {
      const rows = await q(
        `SELECT dist_id AS id,
                dist_id AS kode,
                nama_samaran AS nama,
                aturan_retur_bulan,
                diskon_umum_persen,
                alamat,
                telepon,
                email,
                kontak_person,
                keterangan_retur AS keterangan,
                is_active
           FROM distributor
          WHERE dist_id = $1`,
        [id]
      );
      return rows[0] || null;
    },
    async buatDistributor(rec) {
      const rows = await q(
        `INSERT INTO distributor (
           dist_id, nama_samaran, aturan_retur_bulan, diskon_umum_persen,
           alamat, telepon, email, kontak_person, keterangan_retur, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
         RETURNING dist_id AS id, dist_id AS kode, nama_samaran AS nama,
                   aturan_retur_bulan, diskon_umum_persen, alamat, telepon, email,
                   kontak_person, keterangan_retur AS keterangan, is_active`,
        [
          rec.id,
          rec.nama,
          Number(rec.aturan_retur_bulan ?? 0),
          Number(rec.diskon_umum_persen ?? 0),
          rec.alamat || null,
          rec.telepon || null,
          rec.email || null,
          rec.kontak_person || null,
          rec.keterangan_retur || null,
        ]
      );
      return rows[0];
    },
    async hapusDistributor(id) {
      const rows = await q(
        `UPDATE distributor
            SET is_active = false, updated_at = NOW()
          WHERE dist_id = $1 AND is_active = true
          RETURNING dist_id AS id, nama_samaran AS nama`,
        [id]
      );
      return rows[0] || null;
    },

    // ---- Aturan Retur (disimpan langsung pada tabel distributor Supabase) ----
    async daftarAturanRetur() {
      return q(
        `SELECT d.dist_id AS distributor_id,
                d.dist_id AS kode_distributor,
                d.nama_samaran AS nama_distributor,
                d.aturan_retur_bulan AS bulan_sebelum_kedaluwarsa,
                d.keterangan_retur AS keterangan
           FROM distributor d
          WHERE d.is_active = true
          ORDER BY d.dist_id`
      );
    },
    async ambilAturanRetur(distributorId) {
      const rows = await q(
        `SELECT dist_id AS distributor_id,
                aturan_retur_bulan AS bulan_sebelum_kedaluwarsa,
                keterangan_retur AS keterangan
           FROM distributor
          WHERE dist_id = $1`,
        [distributorId]
      );
      return rows[0] || null;
    },
    async simpanAturanRetur(distributorId, { bulan_sebelum_kedaluwarsa, keterangan }) {
      const rows = await q(
        `UPDATE distributor
            SET aturan_retur_bulan = $2,
                keterangan_retur = $3,
                updated_at = NOW()
          WHERE dist_id = $1
          RETURNING dist_id AS distributor_id,
                    aturan_retur_bulan AS bulan_sebelum_kedaluwarsa,
                    keterangan_retur AS keterangan`,
        [distributorId, bulan_sebelum_kedaluwarsa, keterangan ?? null]
      );
      return rows[0];
    },

    // ---- Batch Stok ----
    async ambilBatch(id, { kunci } = {}) {
      const rows = await q(`${SELECT_BATCH_TUNGGAL} WHERE b.batch_id = $1 ${kunci ? 'FOR UPDATE OF b' : ''}`, [id]);
      return rows[0] || null;
    },
    async daftarBatch({ distributor_id, ids, hanya_aktif } = {}) {
      const where = [];
      const params = [];
      if (distributor_id !== undefined) {
        params.push(distributor_id);
        where.push(`COALESCE(b.dist_id, o.dist_id) = ${p(params.length)}`);
      }
      if (ids) {
        params.push(ids);
        where.push(`b.batch_id = ANY(${p(params.length)}::varchar[])`);
      }
      if (hanya_aktif) {
        where.push(`b.sisa_akhir > 0 AND b.status_retur NOT IN ('sudah_diretur','dibuang')`);
      }
      return q(`${SELECT_BATCH_DAFTAR} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.batch_id`, params);
    },
    async ringkasanAnalitikBulanan({ bulan }) {
      // Nilai rupiah memakai harga beli batch (sama dengan tabel inventori), fallback ke harga acuan obat.
      // Penjualan hanya transaksi jenis 'umum' & 'resep' (retur/kedaluwarsa bukan penjualan).
      // Stok kedaluwarsa = sisa batch ber-ED di bulan terpilih yang sudah tidak bisa diretur.
      const parameterBulan = [`${bulan}-01`];
      const [rows, penjualanPerKategori, penjualan12Bulan, distribusiStatusRisiko] = await Promise.all([
        q(`SELECT
           (SELECT CASE
                     WHEN BOOL_OR(COALESCE(b.harga, o.harga_beli_ref) IS NULL) FILTER (WHERE b.sisa_akhir > 0) THEN NULL
                     ELSE COALESCE(SUM(b.sisa_akhir * COALESCE(b.harga, o.harga_beli_ref)), 0)
                   END
              FROM batch_stok b
              LEFT JOIN obat o ON o.obat_id = b.obat_id
             WHERE b.status_aktif IS TRUE) AS nilai_persediaan_aktif,
           (SELECT COUNT(*)::integer
              FROM batch_stok b
             WHERE b.status_aktif IS TRUE
               AND b.sisa_akhir > 0
               AND b.exp >= $1::date
               AND b.exp < ($1::date + INTERVAL '1 month')
               AND (b.status_risiko = 'tinggi' OR b.status_retur = 'lewat_batas')) AS jumlah_batch_berisiko,
           (SELECT CASE
                     WHEN BOOL_OR(COALESCE(b.harga, o.harga_beli_ref) IS NULL) THEN NULL
                     ELSE COALESCE(SUM(b.sisa_akhir * COALESCE(b.harga, o.harga_beli_ref)), 0)
                   END
              FROM batch_stok b
              LEFT JOIN obat o ON o.obat_id = b.obat_id
             WHERE b.status_aktif IS TRUE
               AND b.sisa_akhir > 0
               AND b.exp >= $1::date
               AND b.exp < ($1::date + INTERVAL '1 month')
               AND (b.status_risiko = 'tinggi' OR b.status_retur = 'lewat_batas')) AS nilai_stok_berisiko,
           (SELECT CASE
                     WHEN BOOL_OR(COALESCE(b.harga, o.harga_beli_ref) IS NULL) THEN NULL
                     ELSE COALESCE(SUM(b.sisa_akhir * COALESCE(b.harga, o.harga_beli_ref)), 0)
                   END
              FROM batch_stok b
              LEFT JOIN obat o ON o.obat_id = b.obat_id
             WHERE b.status_aktif IS TRUE
               AND b.sisa_akhir > 0
               AND b.exp >= $1::date
               AND b.exp < ($1::date + INTERVAL '1 month')
               AND COALESCE(b.status_retur, '') NOT IN ('sudah_diretur', 'dibuang')
               AND (b.batas_retur IS NULL OR b.status_retur IN ('lewat_batas', 'tidak_bisa_diretur'))) AS nilai_stok_kedaluwarsa,
           (SELECT CASE
                     WHEN BOOL_OR(COALESCE(b.harga, o.harga_beli_ref) IS NULL) THEN NULL
                     ELSE COALESCE(SUM(t.jumlah * COALESCE(b.harga, o.harga_beli_ref)), 0)
                   END
              FROM transaksi_keluar t
              JOIN batch_stok b ON b.batch_id = t.batch_id
              LEFT JOIN obat o ON o.obat_id = b.obat_id
             WHERE t.jenis IN ('umum', 'resep')
               AND t.tanggal >= $1::date
               AND t.tanggal < ($1::date + INTERVAL '1 month')) AS omzet_penjualan`,
          parameterBulan
        ),
        q(
          `SELECT COALESCE(o.kategori, 'Tanpa Kategori') AS kategori,
                  CASE
                    WHEN BOOL_OR(COALESCE(b.harga, o.harga_beli_ref) IS NULL) THEN NULL
                    ELSE COALESCE(SUM(t.jumlah * COALESCE(b.harga, o.harga_beli_ref)), 0)
                  END AS total_penjualan
             FROM transaksi_keluar t
             JOIN batch_stok b ON b.batch_id = t.batch_id
             LEFT JOIN obat o ON o.obat_id = b.obat_id
            WHERE t.jenis IN ('umum', 'resep')
              AND t.tanggal >= $1::date
              AND t.tanggal < ($1::date + INTERVAL '1 month')
            GROUP BY COALESCE(o.kategori, 'Tanpa Kategori')
            ORDER BY total_penjualan DESC NULLS LAST, kategori ASC`,
          parameterBulan
        ),
        q(
            `WITH bulan AS (
               SELECT generate_series(
                        ($1::date - INTERVAL '11 months')::date,
                        $1::date,
                        INTERVAL '1 month'
                      )::date AS awal_bulan
             ),
             total_bulanan AS (
               SELECT date_trunc('month', t.tanggal)::date AS awal_bulan,
                      SUM(t.jumlah) AS total_penjualan
                 FROM transaksi_keluar t
                WHERE t.jenis IN ('umum', 'resep')
                  AND t.tanggal >= ($1::date - INTERVAL '11 months')
                  AND t.tanggal < ($1::date + INTERVAL '1 month')
                GROUP BY date_trunc('month', t.tanggal)::date
             )
             SELECT to_char(bulan.awal_bulan, 'YYYY-MM') AS bulan,
                    COALESCE(total_bulanan.total_penjualan, 0) AS total_penjualan
               FROM bulan
               LEFT JOIN total_bulanan USING (awal_bulan)
              ORDER BY bulan.awal_bulan`,
            parameterBulan
        ),
        q(
          `WITH hitungan AS (
                SELECT COALESCE(NULLIF(BTRIM(b.status_risiko), ''), 'belum_tersedia') AS status_risiko,
                       COUNT(*)::integer AS jumlah_batch
                  FROM batch_stok b
                 WHERE b.status_aktif IS TRUE
                   AND b.sisa_akhir > 0
                   AND COALESCE(b.status_retur, '') NOT IN ('sudah_diretur', 'dibuang')
                 GROUP BY COALESCE(NULLIF(BTRIM(b.status_risiko), ''), 'belum_tersedia')
           )
           SELECT status_risiko,
                     jumlah_batch,
                     ROUND(jumlah_batch * 100.0 / NULLIF(SUM(jumlah_batch) OVER (), 0), 2) AS persentase
                FROM hitungan
               ORDER BY jumlah_batch DESC, status_risiko ASC`
        ),
      ]);
      return {
        ...(rows[0] || {}),
        penjualan_per_kategori: penjualanPerKategori,
        penjualan_12_bulan: penjualan12Bulan,
        distribusi_status_risiko: distribusiStatusRisiko,
      };
    },
    async buatBanyakBatch(barisList, userId = null) {
      const hasil = [];
      for (const b of barisList) {
        const obatIdInt = typeof b.obat_id === 'string' && /^OBT\d+$/i.test(b.obat_id)
          ? Number(b.obat_id.slice(3))
          : Number(b.obat_id);
        const rows = await q(
          `INSERT INTO batch_stok (
             batch_id, obat_id, dist_id, tgl_masuk, no_batch, exp,
             qty_masuk, harga, qty_keluar_total, sisa_akhir, status_aktif,
             nilai_total, batas_retur, status_retur, skor_risiko, status_risiko,
             keterangan, prioritas_jual, created_by
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, 0, $9, true,
             $10, $11, $12, $13, $14,
             $15, false, $16
           ) RETURNING batch_id AS id`,
          [
            b.id,
            obatIdInt,
            b.distributor_id,
            b.tanggal_masuk,
            b.nomor_batch,
            b.tanggal_kedaluwarsa,
            b.jumlah_awal,
            b.harga_beli_satuan,
            b.jumlah_saat_ini,
            b.nilai_total,
            b.batas_retur ?? null,
            b.status_retur,
            b.skor_risiko ?? null,
            b.status_risiko ?? 'belum_tersedia',
            b.keterangan ?? null,
            userId ?? null,
          ]
        );
        hasil.push(rows[0]);
      }
      return hasil;
    },
    async perbaruiBatch(id, field) {
      const entri = Object.entries(field)
        .filter(([k]) => Object.prototype.hasOwnProperty.call(PETA_KOLOM_BATCH, k))
        .map(([k, v]) => [PETA_KOLOM_BATCH[k], v]);
      if (!entri.length) return;

      // Sinkronkan status_aktif secara otomatis bila stok atau status_retur terminal berubah
      const punyaStatusAktif = entri.some(([k]) => k === 'status_aktif');
      if (!punyaStatusAktif) {
        const terminal = field.status_retur === 'sudah_diretur' || field.status_retur === 'dibuang';
        if (terminal || (field.jumlah_saat_ini !== undefined && Number(field.jumlah_saat_ini) <= 0)) {
          entri.push(['status_aktif', false]);
        } else if (field.jumlah_saat_ini !== undefined && Number(field.jumlah_saat_ini) > 0) {
          entri.push(['status_aktif', true]);
        }
      }

      const set = entri.map(([col], i) => `${col} = ${p(i + 2)}`).join(', ');
      await q(`UPDATE batch_stok SET ${set}, updated_at = NOW() WHERE batch_id = $1`, [id, ...entri.map(([, v]) => v)]);
    },

    // ---- Penyesuaian Stok ----
    async catatPenyesuaian(log) {
      const rows = await q(
        `INSERT INTO penyesuaian_stok (batch_id, jumlah_sebelum, jumlah_sesudah, selisih, alasan, user_id, jenis)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [log.batch_id, log.jumlah_sebelum, log.jumlah_sesudah, log.selisih, log.alasan, log.user_id ?? null, log.jenis || 'opname']
      );
      return rows[0];
    },
    async daftarPenyesuaian(batchId) {
      return q(
        `SELECT pz.id, pz.batch_id, pz.created_at AS tanggal, pz.jumlah_sebelum, pz.jumlah_sesudah,
                pz.selisih, pz.alasan, pz.jenis, u.nama AS petugas
           FROM penyesuaian_stok pz
           LEFT JOIN pengguna u ON u.id = pz.user_id
          WHERE pz.batch_id = $1
          ORDER BY pz.created_at DESC, pz.id DESC`,
        [batchId]
      );
    },
    async daftarSemuaPenyesuaian({ limit = 200 } = {}) {
      return q(
        `SELECT pz.id, pz.batch_id, pz.created_at AS tanggal, pz.jumlah_sebelum, pz.jumlah_sesudah,
                pz.selisih, pz.alasan, pz.jenis,
                o.nama_obat, b.no_batch AS nomor_batch,
                COALESCE(u.nama, 'Petugas Apotek') AS petugas
           FROM penyesuaian_stok pz
           JOIN batch_stok b ON b.batch_id = pz.batch_id
           JOIN obat o ON o.obat_id = b.obat_id
           LEFT JOIN pengguna u ON u.id = pz.user_id
          ORDER BY pz.created_at DESC, pz.id DESC
          LIMIT $1`,
        [Number(limit) || 200]
      );
    },

    // ---- Retur (tabel `retur` Supabase) & Pembuangan ----
    async catatRetur(rec) {
      const rows = await q(
        `INSERT INTO retur (
           tanggal_retur, batch_id, jumlah, batas_retur_bulan,
           dist_id, nilai_retur, catatan, penyesuaian_id, user_id
         ) VALUES (
           CURRENT_DATE, $1, $2,
           COALESCE((SELECT aturan_retur_bulan FROM distributor WHERE dist_id = $3), 0),
           $3, $4, $5, $6, $7
         )
         RETURNING retur_id AS id, batch_id, dist_id AS distributor_id, jumlah AS jumlah_diretur,
                   nilai_retur, catatan, penyesuaian_id, user_id, created_at`,
        [
          rec.batch_id,
          rec.jumlah_diretur,
          rec.distributor_id,
          rec.nilai_retur,
          rec.catatan ?? null,
          rec.penyesuaian_id ?? null,
          rec.user_id ?? null,
        ]
      );
      return rows[0];
    },
    async daftarRetur() {
      return q(
        `SELECT r.retur_id AS id,
                r.batch_id,
                r.jumlah AS jumlah_diretur,
                COALESCE(r.nilai_retur, r.jumlah * b.harga) AS nilai_retur,
                COALESCE(r.catatan, 'Pengembalian batch ke distributor') AS catatan,
                COALESCE(r.created_at, r.tanggal_retur::timestamptz) AS tanggal,
                o.nama_obat,
                b.no_batch AS nomor_batch,
                d.nama_samaran AS nama_distributor,
                COALESCE(u.nama, 'Petugas Apotek') AS petugas
           FROM retur r
           JOIN batch_stok b ON b.batch_id = r.batch_id
           JOIN obat o ON o.obat_id = b.obat_id
           JOIN distributor d ON d.dist_id = COALESCE(r.dist_id, b.dist_id, o.dist_id)
           LEFT JOIN pengguna u ON u.id = r.user_id
          ORDER BY COALESCE(r.created_at, r.tanggal_retur::timestamptz) DESC, r.retur_id DESC`
      );
    },
    async catatPembuangan(rec) {
      const rows = await q(
        `INSERT INTO pembuangan_batch (batch_id, jumlah_dibuang, nilai_dibuang, alasan, penyesuaian_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [rec.batch_id, rec.jumlah_dibuang, rec.nilai_dibuang, rec.alasan, rec.penyesuaian_id ?? null, rec.user_id ?? null]
      );
      return rows[0];
    },
    async daftarPembuangan() {
      return q(
        `SELECT r.id, r.batch_id, r.jumlah_dibuang, r.nilai_dibuang, r.alasan, r.created_at AS tanggal,
                o.nama_obat, b.no_batch AS nomor_batch, COALESCE(u.nama, 'Petugas Apotek') AS petugas
           FROM pembuangan_batch r
           JOIN batch_stok b ON b.batch_id = r.batch_id
           JOIN obat o ON o.obat_id = b.obat_id
           LEFT JOIN pengguna u ON u.id = r.user_id
          ORDER BY r.created_at DESC, r.id DESC`
      );
    },

    // ---- Riwayat Inferensi ----
    async catatInferensi(rec) {
      await q(
        `INSERT INTO riwayat_inferensi (batch_id, skor_risiko, status, input_features, response_raw)
         VALUES ($1, $2, $3, $4, $5)`,
        [rec.batch_id, rec.skor_risiko, rec.status, JSON.stringify(rec.input_features ?? null), JSON.stringify(rec.response_raw ?? null)]
      );
    },

    // ---- Catatan Harian Kalender ----
    async daftarCatatanKalender({ tanggal, bulan_awal, bulan_akhir, kategori } = {}) {
      const where = [];
      const params = [];
      if (tanggal) {
        params.push(tanggal);
        where.push(`c.tanggal = ${p(params.length)}::date`);
      }
      if (bulan_awal) {
        params.push(`${bulan_awal}-01`);
        where.push(`c.tanggal >= ${p(params.length)}::date`);
      }
      if (bulan_akhir) {
        params.push(`${bulan_akhir}-01`);
        where.push(`c.tanggal < (${p(params.length)}::date + INTERVAL '1 month')`);
      }
      if (kategori) {
        params.push(kategori);
        where.push(`c.kategori = ${p(params.length)}`);
      }
      return q(
        `SELECT c.id,
                TO_CHAR(c.tanggal, 'YYYY-MM-DD') AS tanggal,
                c.teks,
                c.kategori,
                c.selesai,
                c.user_id,
                COALESCE(u.nama, 'Petugas Apotek') AS petugas,
                c.created_at,
                c.updated_at
           FROM catatan_kalender c
           LEFT JOIN pengguna u ON u.id = c.user_id
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
          ORDER BY c.tanggal ASC, c.created_at DESC, c.id DESC`,
        params
      );
    },
    async ambilCatatanKalender(id) {
      const rows = await q(
        `SELECT c.id,
                TO_CHAR(c.tanggal, 'YYYY-MM-DD') AS tanggal,
                c.teks,
                c.kategori,
                c.selesai,
                c.user_id,
                COALESCE(u.nama, 'Petugas Apotek') AS petugas,
                c.created_at,
                c.updated_at
           FROM catatan_kalender c
           LEFT JOIN pengguna u ON u.id = c.user_id
          WHERE c.id = $1`,
        [id]
      );
      return rows[0] || null;
    },
    async buatCatatanKalender(rec) {
      const rows = await q(
        `INSERT INTO catatan_kalender (tanggal, teks, kategori, selesai, user_id)
         VALUES ($1::date, $2, $3, $4, $5)
         RETURNING id,
                   TO_CHAR(tanggal, 'YYYY-MM-DD') AS tanggal,
                   teks,
                   kategori,
                   selesai,
                   user_id,
                   COALESCE((SELECT u.nama FROM pengguna u WHERE u.id = catatan_kalender.user_id), 'Petugas Apotek') AS petugas,
                   created_at,
                   updated_at`,
        [rec.tanggal, rec.teks, rec.kategori || 'merah', Boolean(rec.selesai), rec.user_id ?? null]
      );
      return rows[0];
    },
    async perbaruiCatatanKalender(id, patch) {
      const entri = Object.entries(patch)
        .filter(([k]) => Object.prototype.hasOwnProperty.call(PETA_KOLOM_CATATAN, k))
        .map(([k, v]) => [PETA_KOLOM_CATATAN[k], v]);
      if (!entri.length) return repo.ambilCatatanKalender(id);
      const set = entri
        .map(([col], i) => (col === 'tanggal' ? `${col} = ${p(i + 2)}::date` : `${col} = ${p(i + 2)}`))
        .join(', ');
      const rows = await q(
        `UPDATE catatan_kalender
            SET ${set}, updated_at = NOW()
          WHERE id = $1
          RETURNING id,
                    TO_CHAR(tanggal, 'YYYY-MM-DD') AS tanggal,
                    teks,
                    kategori,
                    selesai,
                    user_id,
                    COALESCE((SELECT u.nama FROM pengguna u WHERE u.id = catatan_kalender.user_id), 'Petugas Apotek') AS petugas,
                    created_at,
                    updated_at`,
        [id, ...entri.map(([, v]) => v)]
      );
      return rows[0] || null;
    },
    async hapusCatatanKalender(id) {
      const rows = await q(
        `DELETE FROM catatan_kalender
          WHERE id = $1
          RETURNING id, TO_CHAR(tanggal, 'YYYY-MM-DD') AS tanggal, teks, kategori, selesai`,
        [id]
      );
      return rows[0] || null;
    },

    // ---- Riwayat Transaksi Keluar (baca-saja, data historis simulasi) ----
    async daftarTransaksiKeluar({ batch_id, search, kategori, jenis, dari, sampai, sort_by = 'tanggal', sort_dir = 'desc', page = 1, limit = 50 } = {}) {
      const PETA_SORT_KELUAR = {
        transaksi_id: 't.transaksi_id',
        tanggal: 't.tanggal',
        batch_id: 't.batch_id',
        nama_obat: "COALESCE(o.nama_obat, '')",
        kategori: "COALESCE(o.kategori, 'Umum')",
        jumlah: 't.jumlah',
        jenis: 't.jenis',
      };
      const kolomSort = PETA_SORT_KELUAR[sort_by] || 't.tanggal';
      const arah = String(sort_dir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
      const orderBy = sort_by === 'transaksi_id'
        ? `t.transaksi_id ${arah}`
        : `${kolomSort} ${arah}, t.transaksi_id ${arah}`;

      const uraiMulti = (val, lower = false) => {
        if (!val) return [];
        const arr = Array.isArray(val) ? val : String(val).split(',');
        return Array.from(
          new Set(
            arr
              .map((x) => (lower ? String(x).trim().toLowerCase() : String(x).trim()))
              .filter((x) => x && x.toLowerCase() !== 'semua')
          )
        );
      };

      const kategoriList = uraiMulti(kategori, false);
      const jenisList = uraiMulti(jenis, true);

      const where = [];
      const params = [];

      if (batch_id) {
        params.push(String(batch_id));
        where.push(`t.batch_id = ${p(params.length)}`);
      }
      if (kategoriList.length > 0) {
        params.push(kategoriList);
        where.push(`COALESCE(o.kategori, 'Umum') = ANY(${p(params.length)}::text[])`);
      }
      if (jenisList.length > 0) {
        params.push(jenisList);
        where.push(`t.jenis = ANY(${p(params.length)}::text[])`);
      }
      if (dari) {
        params.push(String(dari));
        where.push(`t.tanggal >= ${p(params.length)}::date`);
      }
      if (sampai) {
        params.push(String(sampai));
        where.push(`t.tanggal <= ${p(params.length)}::date`);
      }
      if (search) {
        params.push(`%${String(search).trim()}%`);
        where.push(`(COALESCE(o.nama_obat, '') ILIKE ${p(params.length)} OR COALESCE(o.kategori, '') ILIKE ${p(params.length)} OR COALESCE(b.no_batch, '') ILIKE ${p(params.length)} OR t.batch_id ILIKE ${p(params.length)})`);
      }

      const klausaWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const fromJoin = `
        FROM transaksi_keluar t
        JOIN batch_stok b ON b.batch_id = t.batch_id
        LEFT JOIN obat o ON o.obat_id = b.obat_id
        LEFT JOIN distributor d ON d.dist_id = COALESCE(b.dist_id, o.dist_id)
      `;

      const ringkasRows = await q(
        `SELECT COUNT(*)::int AS total,
                COALESCE(SUM(t.jumlah), 0)::int AS total_unit,
                COALESCE(SUM(CASE WHEN t.jenis = 'umum' THEN t.jumlah ELSE 0 END), 0)::int AS unit_umum,
                COALESCE(SUM(CASE WHEN t.jenis = 'resep' THEN t.jumlah ELSE 0 END), 0)::int AS unit_resep,
                COALESCE(SUM(CASE WHEN t.jenis = 'retur' THEN t.jumlah ELSE 0 END), 0)::int AS unit_retur,
                COALESCE(SUM(CASE WHEN t.jenis = 'kedaluwarsa' THEN t.jumlah ELSE 0 END), 0)::int AS unit_kedaluwarsa,
                TO_CHAR(MIN(t.tanggal), 'YYYY-MM-DD') AS tgl_min,
                TO_CHAR(MAX(t.tanggal), 'YYYY-MM-DD') AS tgl_max
           ${fromJoin}
          ${klausaWhere}`,
        params
      );

      const r = ringkasRows[0] || {};
      const total = Number(r.total || 0);
      const lim = Math.min(200, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const totalPages = Math.max(1, Math.ceil(total / lim));
      const offset = (pg - 1) * lim;

      const paramsHalaman = [...params, lim, offset];
      const items = await q(
        `SELECT t.transaksi_id,
                t.transaksi_id AS id,
                TO_CHAR(t.tanggal, 'YYYY-MM-DD') AS tanggal,
                t.batch_id,
                b.no_batch AS nomor_batch,
                b.obat_id,
                COALESCE(o.nama_obat, '-') AS nama_obat,
                COALESCE(o.kategori, 'Umum') AS kategori,
                COALESCE(o.satuan, 'unit') AS satuan,
                COALESCE(b.dist_id, o.dist_id) AS distributor_id,
                COALESCE(d.nama_samaran, '-') AS nama_distributor,
                t.jumlah,
                t.jenis
           ${fromJoin}
          ${klausaWhere}
          ORDER BY ${orderBy}
          LIMIT ${p(params.length + 1)} OFFSET ${p(params.length + 2)}`,
        paramsHalaman
      );

      const katRows = await q(
        `SELECT DISTINCT COALESCE(kategori, 'Umum') AS kategori
           FROM obat
          WHERE is_active = true
          ORDER BY 1 ASC`
      );
      const daftarKategori = katRows.map((row) => row.kategori).filter(Boolean);

      return {
        items,
        total,
        page: pg,
        limit: lim,
        total_pages: totalPages,
        ringkasan: {
          total_transaksi: total,
          total_unit: Number(r.total_unit || 0),
          per_jenis: {
            umum: Number(r.unit_umum || 0),
            resep: Number(r.unit_resep || 0),
            retur: Number(r.unit_retur || 0),
            kedaluwarsa: Number(r.unit_kedaluwarsa || 0),
          },
          periode: {
            dari: r.tgl_min || null,
            sampai: r.tgl_max || null,
          },
          daftar_kategori: daftarKategori,
        },
      };
    },

    // ---- Generator ID VARCHAR Atomik ----
    async buatDaftarIdBerikutnya(entitas, jumlah = 1) {
      const spek = spesifikasiId(entitas);
      const target = TABEL_ID_SUPABASE[entitas];
      idBerikutnyaDariMaks(entitas, 0, jumlah);
      await q('SELECT pg_advisory_xact_lock(hashtext($1))', [`id_seq:${spek.tabel}`]);
      const rows = await q(
        `SELECT COALESCE(MAX(CAST(SUBSTRING(${target.kolom} FROM $1) AS INTEGER)), 0) AS maks
           FROM ${target.tabel}
          WHERE ${target.kolom} ~ $2`,
        [spek.sqlTangkap, spek.sqlCocok]
      );
      return idBerikutnyaDariMaks(entitas, Number((rows[0] && rows[0].maks) || 0), jumlah);
    },
    async buatIdBerikutnya(entitas) {
      const [id] = await repo.buatDaftarIdBerikutnya(entitas, 1);
      return id;
    },

    // ---- Transaksi ----
    async transaksi(fn) {
      if (!pool) return fn(repo);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const hasil = await fn(buatRepo((t, prm) => client.query(t, prm), null));
        await client.query('COMMIT');
        return hasil;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
  };
  return repo;
}

function buatRepoPostgres(pool) {
  return buatRepo((t, prm) => pool.query(t, prm), pool);
}

module.exports = { buatRepoPostgres };
