import React from 'react';
import { SettingToggle } from './SettingToggle';

const ACCESS_ITEMS = [
  {
    id: 'preferensi',
    label: 'Tampilan Mobile & Privasi',
    description: 'Atur halaman awal aplikasi dan sembunyikan nominal di perangkat staf.',
    defaultRecommended: true,
  },
  {
    id: 'ai',
    label: 'AI Pembaca Faktur & Impor',
    description: 'Pasang token atau pilih model AI untuk scan faktur saat menerima barang.',
    defaultRecommended: true,
  },
  {
    id: 'bantuan',
    label: 'Panduan SOP Retur PBF',
    description: 'Lihat urutan langkah karantina dan serah terima retur (hanya baca untuk staf).',
    defaultRecommended: true,
  },
  {
    id: 'rekanan',
    label: 'Distributor PBF & Tenggat',
    description: 'Lihat, tambah, atau ubah aturan bulan pengembalian dan kontak PIC PBF.',
  },
  {
    id: 'kategori',
    label: 'Kategori Obat & Stok Aman',
    description: 'Tambah atau hapus golongan obat beserta batas stok minimum.',
  },
  {
    id: 'operasional',
    label: 'Tanggal Acuan & Peringatan',
    description: 'Ubah tanggal acuan sistem dan ambang hari peringatan retur / kedaluwarsa.',
  },
  {
    id: 'identitas',
    label: 'Profil & Logo Apotek',
    description: 'Ubah nama sarana, alamat, kontak apotek, dan unggah logo.',
  },
  {
    id: 'dokumen',
    label: 'Kop & Format Surat BAP',
    description: 'Ubah penomoran surat retur dan catatan kaki cetak Berita Acara.',
  },
  {
    id: 'legalitas',
    label: 'Identitas & Izin Apotek (SIA / SIPA)',
    description: 'Ubah nomor izin apotek (SIA) dan izin praktik apoteker (SIPA).',
  },
  {
    id: 'cadangan',
    label: 'Cadangkan, Pulihkan & Reset',
    description: 'Ekspor CSV/JSON, pulihkan cadangan, atau reset data simulasi.',
  },
];

export function KaryawanAccessPanel({ accessMap, onToggleItem }) {
  return (
    <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 px-4 bg-white">
      {ACCESS_ITEMS.map((item) => (
        <SettingToggle
          key={item.id}
          checked={Boolean(accessMap[item.id])}
          onChange={(val) => onToggleItem(item.id, val)}
          label={
            item.defaultRecommended
              ? `${item.label} (Disarankan)`
              : item.label
          }
          description={item.description}
        />
      ))}
    </div>
  );
}
