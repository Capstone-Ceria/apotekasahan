'use strict';

const Joi = require('joi');
const { SPEK_ID } = require('../domain/id');

const tanggal = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).messages({
  'string.pattern.base': 'Format tanggal harus YYYY-MM-DD',
});

const skemaId = (entitas) => {
  const spek = SPEK_ID[entitas];
  return Joi.string().pattern(spek.regex).messages({
    'string.base': `ID ${entitas} harus berupa string (contoh: ${spek.contoh})`,
    'string.pattern.base': `Format ID ${entitas} tidak valid (contoh: ${spek.contoh})`,
  });
};

const idBatch = skemaId('batch');
const idObat = Joi.alternatives().try(
  skemaId('obat'),
  Joi.string().pattern(/^[1-9]\d*$/),
  Joi.number().integer().min(1)
).messages({
  'alternatives.match': 'Format ID obat tidak valid (contoh: OBT001 atau ID integer >= 1)',
});
const idDistributor = skemaId('distributor');

const pesanUmum = {
  'any.required': 'Kolom ini wajib diisi',
  'number.base': 'Harus berupa angka',
  'number.integer': 'Harus bilangan bulat',
  'number.min': 'Tidak boleh kurang dari {#limit}',
  'number.max': 'Tidak boleh lebih dari {#limit}',
  'object.min': 'Minimal satu pengaturan harus diisi',
  'object.unknown': 'Kolom {#label} tidak dikenal',
};

function buatSkema(konfigurasi) {
  return {
    ubahPengaturan: Joi.object({
      tanggal_acuan: tanggal,
      stok_minimum_default: Joi.number().integer().min(0).max(100000),
      batas_kedaluwarsa_warning_hari: Joi.number().integer().min(0).max(3650),
      batas_retur_warning_hari: Joi.number().integer().min(0).max(3650),
    })
      .min(1)
      .messages(pesanUmum),

    ubahAturanRetur: Joi.object({
      bulan_sebelum_kedaluwarsa: Joi.number()
        .integer()
        .valid(...konfigurasi.retur.pilihanBulan)
        .required()
        .messages({ ...pesanUmum, 'any.only': `Pilihan yang diizinkan: ${konfigurasi.retur.pilihanBulan.join(', ')} bulan` }),
      keterangan: Joi.string().allow('', null).max(500),
    }).messages(pesanUmum),

    paramDistributor: Joi.object({ distributor_id: idDistributor.required() }),
    paramId: Joi.object({ id: idBatch.required() }),
    paramIdNumerik: Joi.object({ id: Joi.number().integer().min(1).required() }).messages(pesanUmum),

    penyesuaian: Joi.object({
      batch_id: idBatch.required(),
      // Angka negatif diloloskan ke domain supaya kode error 422 ERR_INVALID_STOCK_VALUE
      // sesuai kontrak (bukan 400 validasi).
      jumlah_sesudah: Joi.number().integer().required(),
      alasan: Joi.string().allow('', null).max(500),
    }).messages(pesanUmum),

    retur: Joi.object({
      items: Joi.array().items(Joi.object({
        batch_id: idBatch.required(),
        jumlah_retur: Joi.number().integer().allow(null),
        catatan: Joi.string().allow('', null).max(500),
      }).messages(pesanUmum)).min(1).max(200).required(),
      catatan: Joi.string().allow('', null).max(500),
    }).messages({ ...pesanUmum, 'array.min': 'Minimal satu batch harus dipilih' }),

    buang: Joi.object({
      jumlah_dibuang: Joi.number().integer().allow(null),
      alasan: Joi.string().allow('', null).max(500),
    }).messages(pesanUmum),

    prioritasJual: Joi.object({
      jumlah_terjual: Joi.number().integer().allow(null),
      catatan: Joi.string().allow('', null).max(500),
    }).messages(pesanUmum),

    penyesuaianMassal: Joi.object({
      items: Joi.array().items(Joi.object({
        batch_id: idBatch,
        nomor_batch: Joi.string().max(50),
        nama_obat: Joi.string().max(200),
        obat_id: idObat,
        distributor_id: idDistributor,
        tanggal_kedaluwarsa: tanggal,
        tanggal_masuk: tanggal,
        harga_beli_satuan: Joi.number().min(0),
        satuan: Joi.string().max(50),
        kategori: Joi.string().max(100),
        jumlah_sesudah: Joi.number().integer().required(),
        alasan: Joi.string().allow('', null).max(500),
      }).or('batch_id', 'nomor_batch', 'nama_obat').messages({ ...pesanUmum, 'object.missing': 'Isi batch_id, nomor_batch, atau nama_obat' })).min(1).max(2000).required(),
      alasan: Joi.string().allow('', null).max(500),
    }).messages(pesanUmum),

    queryPengingat: Joi.object({
      tipe: Joi.string().valid('semua', 'retur', 'lewat_batas', 'kedaluwarsa', 'stok_menipis').default('semua'),
      limit: Joi.number().integer().min(1).max(5000),
    }),

    queryBatch: Joi.object({
      page: Joi.number().integer().min(1).default(1),
      // Maks 5000 supaya frontend bisa ambil seluruh batch (±1.400) dalam satu request:
      // backend memang memuat semua batch per request, jadi memecah ke banyak halaman
      // hanya mengulang query penuh dan bisa menghasilkan halaman dari waktu berbeda.
      limit: Joi.number().integer().min(1).max(5000).default(20),
      search: Joi.string().allow('').max(100),
      distributor_id: idDistributor,
      obat_id: idObat,
      kategori: Joi.string().max(50),
      status_risiko: Joi.string().valid('rendah', 'sedang', 'tinggi', 'belum_tersedia'),
      status_retur: Joi.string().valid('bisa_diretur', 'lewat_batas', 'tidak_bisa_diretur', 'sudah_diretur', 'dibuang'),
      exp_start: tanggal,
      exp_end: tanggal,
      sort_by: Joi.string().valid('tanggal_kedaluwarsa', 'batas_retur', 'skor_risiko', 'jumlah_saat_ini', 'nilai_total', 'nomor_batch'),
      order: Joi.string().valid('asc', 'desc').default('asc'),
      hanya_aktif: Joi.boolean().default(true),
    }),

    hitungUlangSkor: Joi.object({
      batch_ids: Joi.array().items(idBatch).max(5000),
      hanya_belum_tersedia: Joi.boolean().default(true),
    }),

    aksesKaryawan: Joi.object({
      identitas: Joi.boolean(),
      legalitas: Joi.boolean(),
      dokumen: Joi.boolean(),
      operasional: Joi.boolean(),
      rekanan: Joi.boolean(),
      kategori: Joi.boolean(),
      preferensi: Joi.boolean(),
      ai: Joi.boolean(),
      cadangan: Joi.boolean(),
      bantuan: Joi.boolean(),
    })
      .min(1)
      .messages({ ...pesanUmum, 'object.min': 'Minimal satu izin akses harus diisi' }),

    simulasiRisiko: Joi.object({
      qty_masuk: Joi.number().integer().min(1).required(),
      harga: Joi.number().greater(0).required(),
      umur_exp_hari_saat_masuk: Joi.number().integer().min(1).required(),
      aturan_retur_bulan: Joi.number().integer().min(0).default(3),
      rata_rata_penjualan_harian: Joi.number().min(0).required(),
      boleh_retur: Joi.boolean().default(true),
      perlu_resep: Joi.boolean().default(false),
      kategori: Joi.string().trim().min(1).max(100).required(),
      satuan: Joi.string().trim().min(1).max(50).required(),
    }).messages(pesanUmum),

    queryCatatanKalender: Joi.object({
      tanggal,
      bulan: Joi.alternatives().try(
        Joi.string().pattern(/^\d{4}-\d{2}$/),
        Joi.number().integer().min(1).max(12)
      ),
      tahun: Joi.number().integer().min(1900).max(2200),
      kategori: Joi.string().valid('merah', 'pbf', 'opname'),
    }).messages(pesanUmum),

    buatCatatanKalender: Joi.object({
      tanggal: tanggal.required(),
      teks: Joi.string().trim().min(1).max(500).required().messages({
        ...pesanUmum,
        'string.empty': 'Teks catatan tidak boleh kosong',
      }),
      kategori: Joi.string().valid('merah', 'pbf', 'opname').default('merah'),
      selesai: Joi.boolean().default(false),
    }).messages(pesanUmum),

    ubahCatatanKalender: Joi.object({
      tanggal,
      teks: Joi.string().trim().min(1).max(500).messages({
        ...pesanUmum,
        'string.empty': 'Teks catatan tidak boleh kosong',
      }),
      kategori: Joi.string().valid('merah', 'pbf', 'opname'),
      selesai: Joi.boolean(),
    })
      .min(1)
      .messages({ ...pesanUmum, 'object.min': 'Minimal satu kolom catatan harus diisi' }),

    queryTransaksiKeluar: Joi.object({
      batch_id: idBatch,
      search: Joi.string().trim().max(100).allow(''),
      kategori: Joi.alternatives().try(
        Joi.string().trim().max(1000).allow(''),
        Joi.array().items(Joi.string().trim().max(100))
      ),
      jenis: Joi.alternatives()
        .try(
          Joi.string().trim().max(100).allow(''),
          Joi.array().items(Joi.string().trim().max(30))
        )
        .custom((val, helpers) => {
          const diizinkan = new Set(['semua', 'umum', 'resep', 'retur', 'kedaluwarsa']);
          const tokens = (Array.isArray(val) ? val : String(val || '').split(','))
            .map((x) => String(x).trim().toLowerCase())
            .filter(Boolean);
          for (const t of tokens) {
            if (!diizinkan.has(t)) return helpers.error('any.only');
          }
          return tokens.length ? tokens.join(',') : 'semua';
        })
        .default('semua'),
      dari: tanggal,
      sampai: tanggal,
      sort_by: Joi.string().valid('transaksi_id', 'tanggal', 'batch_id', 'nama_obat', 'kategori', 'jumlah', 'jenis').default('tanggal'),
      sort_dir: Joi.string().valid('asc', 'desc').default('desc'),
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(200).default(50),
    }).messages(pesanUmum),
  };
}

module.exports = { buatSkema };
