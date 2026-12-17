import React from 'react';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Clock,
} from 'lucide-react';

export const JENIS_KELUAR_META = {
  umum: {
    label: 'Penjualan Umum',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  resep: {
    label: 'Resep Dokter',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  retur: {
    label: 'Retur PBF',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  kedaluwarsa: {
    label: 'Kedaluwarsa',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

const COLUMNS = [
  { key: 'tanggal', label: 'Tanggal', align: 'left' },
  { key: 'nama_obat', label: 'Nama Obat', align: 'left' },
  { key: 'kategori', label: 'Jenis Obat', align: 'left' },
  { key: 'jenis', label: 'Jenis Keluar', align: 'left' },
  { key: 'jumlah', label: 'Jumlah', align: 'right' },
];

export function TransaksiKeluarTable({
  rows = [],
  meta = { total: 0, page: 1, limit: 50, total_pages: 1 },
  sortBy = 'tanggal',
  sortDir = 'desc',
  onSortChange,
  onPageChange,
  loading = false,
  compact = false,
}) {
  const total = Number(meta?.total || 0);
  const page = Number(meta?.page || 1);
  const limit = Number(meta?.limit || 50);
  const totalPages = Math.max(1, Number(meta?.total_pages || 1));
  const startRow = total === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = Math.min(total, (page - 1) * limit + rows.length);

  const handleSortClick = (colKey) => {
    if (!onSortChange) return;
    if (sortBy === colKey) {
      onSortChange(colKey, sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      onSortChange(
        colKey,
        colKey === 'nama_obat' || colKey === 'kategori' || colKey === 'jenis' ? 'asc' : 'desc'
      );
    }
  };

  const cellPad = compact ? 'py-2 px-2.5 text-[11.5px]' : 'py-2.5 px-3 text-xs';
  const headPad = compact ? 'py-2 px-2.5 text-[10px]' : 'py-2.5 px-3 text-[10.5px]';

  return (
    <div
      data-testid="transaksi-keluar-table"
      className={compact ? 'rounded-xl border border-slate-200/80 bg-white overflow-hidden' : ''}
    >
      {/* Tampilan Kartu Mobile (mengikuti gaya LaporanAuditPage) */}
      <div className="divide-y divide-slate-100 md:hidden">
        {rows.map((item, idx) => {
          const jenisMeta = JENIS_KELUAR_META[item.jenis] || {
            label: item.jenis || '-',
            badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
          };
          const satuan = item.satuan || 'unit';
          const kategori = item.kategori || 'Umum';
          return (
            <div key={item.transaksi_id ?? item.id ?? idx} className="p-3.5 space-y-1.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1 mb-1">
                    <span
                      className={`inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${jenisMeta.badgeClass}`}
                    >
                      {jenisMeta.label}
                    </span>
                    <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80">
                      {kategori}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-slate-900 leading-snug">
                    {item.nama_obat || '-'}
                  </h3>
                </div>
                <span className="inline-block text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 tabular-nums shrink-0">
                  {Number(item.jumlah ?? 0).toLocaleString('id-ID')} {satuan}
                </span>
              </div>
              <div className="flex items-center text-[10.5px] text-slate-500">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3 text-slate-400" />
                  <span>{item.tanggal || '-'}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tampilan Tabel Desktop (selaras gaya website SIMAAF) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/90 border-b border-slate-200/80 uppercase tracking-wide text-slate-500 font-bold">
              {COLUMNS.map((col) => {
                const isActive = sortBy === col.key;
                const Icon = !isActive ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`${headPad} whitespace-nowrap select-none ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`sort-col-${col.key}`}
                      onClick={() => handleSortClick(col.key)}
                      className={`inline-flex items-center gap-1 hover:text-emerald-700 transition cursor-pointer uppercase tracking-wide ${
                        col.align === 'right' ? 'flex-row-reverse' : ''
                      } ${isActive ? 'text-emerald-700' : 'text-slate-500'}`}
                      title={`Urutkan berdasarkan ${col.label}`}
                    >
                      <span>{col.label}</span>
                      <Icon
                        className={`w-3 h-3 shrink-0 ${
                          isActive ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {rows.map((item, idx) => {
              const jenisMeta = JENIS_KELUAR_META[item.jenis] || {
                label: item.jenis || '-',
                badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
              };
              const satuan = item.satuan || 'unit';
              const kategori = item.kategori || 'Umum';
              return (
                <tr
                  key={item.transaksi_id ?? item.id ?? idx}
                  className="hover:bg-slate-50/80 transition"
                >
                  <td className={`${cellPad} text-slate-600 whitespace-nowrap tabular-nums font-medium`}>
                    {item.tanggal || '-'}
                  </td>
                  <td
                    className={`${cellPad} font-bold text-slate-900 max-w-[320px] truncate`}
                    title={item.nama_obat || '-'}
                  >
                    {item.nama_obat || '-'}
                  </td>
                  <td className={`${cellPad} whitespace-nowrap`}>
                    <span className="inline-block text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100/90 text-slate-700 border border-slate-200/80">
                      {kategori}
                    </span>
                  </td>
                  <td className={`${cellPad} whitespace-nowrap`}>
                    <span
                      className={`inline-block text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${jenisMeta.badgeClass}`}
                    >
                      {jenisMeta.label}
                    </span>
                  </td>
                  <td className={`${cellPad} text-right whitespace-nowrap`}>
                    <span className="inline-block text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 tabular-nums">
                      {Number(item.jumlah ?? 0).toLocaleString('id-ID')} {satuan}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer Paginasi Bergaya SIMAAF */}
      {(totalPages > 1 || !compact) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50/80 border-t border-slate-200/80 text-xs text-slate-600">
          <span className="tabular-nums font-medium text-[11.5px]">
            Menampilkan <strong>{startRow.toLocaleString('id-ID')}</strong>–
            <strong>{endRow.toLocaleString('id-ID')}</strong> dari{' '}
            <strong>{total.toLocaleString('id-ID')}</strong> transaksi
          </span>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <span className="tabular-nums text-[11px] text-slate-500 mr-1">
                Hal. <strong>{page}</strong> / {totalPages}
              </span>
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => onPageChange && onPageChange(Math.max(1, page - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 font-bold text-slate-700 text-[11.5px] transition cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className={compact ? 'sr-only' : ''}>Sebelumnya</span>
              </button>
              <button
                type="button"
                disabled={loading || page >= totalPages}
                onClick={() => onPageChange && onPageChange(Math.min(totalPages, page + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 font-bold text-slate-700 text-[11.5px] transition cursor-pointer"
              >
                <span className={compact ? 'sr-only' : ''}>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
