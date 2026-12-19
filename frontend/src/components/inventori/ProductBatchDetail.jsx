import React, { useState } from 'react';
import { api, hitungSelisihHari, isBatchActive } from '../../services/api';
import { StatusReturBadge, StatusRisikoBadge } from '../common/StatusBadge';
import { TransaksiKeluarTable } from '../common/TransaksiKeluarTable';
import { formatRupiah } from '../../utils/formatters';
import {
  Folder,
  ArrowLeft,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Edit3,
  Trash2,
  Tag,
  BellRing,
  History,
  ChevronDown,
  Loader2,
} from 'lucide-react';

function BatchOutgoingPanel({ batch }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState('tanggal');
  const [sortDir, setSortDir] = useState('desc');
  const [payload, setPayload] = useState(null);

  const fetchPage = async (targetPage = 1, targetSortBy = sortBy, targetSortDir = sortDir) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getBatchTransaksiKeluar(batch.id, {
        page: targetPage,
        limit: 25,
        sort_by: targetSortBy,
        sort_dir: targetSortDir,
      });
      setPayload(res);
      setPage(targetPage);
      setSortBy(targetSortBy);
      setSortDir(targetSortDir);
    } catch (err) {
      setError(err?.message || 'Gagal memuat riwayat keluar batch.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !payload && !loading) {
      fetchPage(1, sortBy, sortDir);
    }
  };

  const rekon = payload?.rekonsiliasi;
  const rows = payload?.data || [];
  const meta = payload?.meta || { total: 0, page: 1, limit: 25, total_pages: 1 };

  return (
    <div className="border-t border-slate-100 pt-2">
      <button
        type="button"
        data-testid={`toggle-riwayat-keluar-${batch.id}`}
        onClick={handleToggle}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100/90 border border-slate-200/70 text-xs font-bold text-slate-700 transition cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <History className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span className="truncate">Riwayat Keluar Batch</span>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[9.5px] font-bold shrink-0">
            Data Simulasi
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          data-testid={`panel-riwayat-keluar-${batch.id}`}
          className="mt-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[11px] font-bold text-slate-700">
              Riwayat Barang Keluar (Baca-Saja)
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
              Data Simulasi (Nov 2025 – Okt 2026)
            </span>
          </div>

          {loading && !payload ? (
            <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
              <span>Memuat riwayat keluar batch...</span>
            </div>
          ) : error ? (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
              {error}
            </div>
          ) : (
            <>
              {rekon && (
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg bg-white border border-slate-200/80 px-2.5 py-1.5">
                    <span className="text-[10px] text-slate-500 block">Stok Awal</span>
                    <strong className="text-slate-900 tabular-nums">{rekon.jumlah_awal}</strong>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200/80 px-2.5 py-1.5">
                    <span className="text-[10px] text-slate-500 block">Total Keluar</span>
                    <strong className="text-rose-700 tabular-nums">-{rekon.total_keluar}</strong>
                    <span className="text-[9.5px] text-slate-400 block tabular-nums truncate">
                      U:{rekon.per_jenis?.umum || 0} • R:{rekon.per_jenis?.resep || 0} • Ret:{rekon.per_jenis?.retur || 0} • ED:{rekon.per_jenis?.kedaluwarsa || 0}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200/80 px-2.5 py-1.5">
                    <span className="text-[10px] text-slate-500 block">Sisa Saat Ini</span>
                    <strong className="text-emerald-700 tabular-nums">{rekon.jumlah_saat_ini}</strong>
                    {rekon.selisih_lain !== 0 && (
                      <span className="text-[9.5px] text-slate-400 block tabular-nums">
                        Penyesuaian lain: {rekon.selisih_lain > 0 ? `+${rekon.selisih_lain}` : rekon.selisih_lain}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {rows.length === 0 ? (
                <p className="text-[11px] text-slate-500 py-2 text-center">
                  Belum ada catatan transaksi keluar pada data simulasi Nov 2025 – Okt 2026 untuk batch ini.
                </p>
              ) : (
                <TransaksiKeluarTable
                  rows={rows}
                  meta={meta}
                  sortBy={sortBy}
                  sortDir={sortDir}
                  loading={loading}
                  compact
                  onSortChange={(col, dir) => fetchPage(1, col, dir)}
                  onPageChange={(nextPage) => fetchPage(nextPage, sortBy, sortDir)}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ProductBatchDetail({
  selectedProduct,
  onBack,
  onNavigateToFaktur,
  importNotice,
  tanggalAcuan,
  groupMode,
  rackFolders,
  batchFolderMap,
  onMoveBatchToRack,
  onSelectBatchForAdjustment,
  onOpenActionModal,
}) {
  return (
    <div className="space-y-3">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="h-10 sm:h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali</span>
          </button>

          {onNavigateToFaktur && (
            <button
              type="button"
              onClick={onNavigateToFaktur}
              className="btn-primary h-10 sm:h-9 px-3.5 text-xs font-bold gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Batch</span>
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                <Folder className="w-3 h-3" />
                {selectedProduct.folderName}
              </span>
              <span className="text-[11px] font-bold text-slate-500">
                Urutan Prioritas FEFO (ED Terdekat Paling Atas)
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-black text-slate-950 mt-1">
              {selectedProduct.nama_obat}
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-center">
              <span className="text-[10px] font-semibold text-slate-500 block">Total Stok</span>
              <span className="text-sm font-black text-emerald-700 tabular-nums">
                {selectedProduct.totalStok} unit
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-center">
              <span className="text-[10px] font-semibold text-slate-500 block">Total Nilai</span>
              <span className="text-sm font-black text-slate-950 tabular-nums">
                {formatRupiah(selectedProduct.totalNilai)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {importNotice && (
        <div
          className={`p-2.5 rounded-xl text-xs flex items-center gap-2 border ${
            importNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {importNotice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span className="font-semibold">{importNotice.text}</span>
        </div>
      )}

      <div className="space-y-2.5">
        {selectedProduct.batches.map((b, idx) => {
          const batchSisaHariRetur = hitungSelisihHari(b.batas_retur, tanggalAcuan);
          const batchSisaHariExp = hitungSelisihHari(b.tanggal_kedaluwarsa, tanggalAcuan);
          const isExpiredEd = batchSisaHariExp !== null && batchSisaHariExp <= 0;
          const active = isBatchActive(b);

          return (
            <div
              key={b.id}
              className="bg-white rounded-2xl border border-slate-200/85 p-4 shadow-2xs space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                        idx === 0
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {idx === 0 ? '#1 Keluar Dulu (FEFO)' : `Batch #${idx + 1}`}
                    </span>
                    <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                      {b.nomor_batch}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-600 mt-1.5">
                    {b.nama_distributor}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-sm font-black text-slate-950 tabular-nums">
                    {formatRupiah(b.nilai_total)}
                  </p>
                  <p className="text-xs font-bold text-emerald-700 tabular-nums">
                    Stok: {b.jumlah_saat_ini} (awal {b.jumlah_awal})
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <StatusReturBadge
                  status={b.status_retur}
                  sisaHari={batchSisaHariRetur}
                  batasRetur={b.batas_retur}
                />
                {b.status_retur !== 'lewat_batas' && (
                  <StatusRisikoBadge status={b.status_risiko} skor={b.skor_risiko} keterangan={b.keterangan} />
                )}
                {b.prioritas_jual && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    Prioritas Jual
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-400 block">Tgl Masuk</span>
                  <strong className="text-slate-700 tabular-nums">{b.tanggal_masuk || '-'}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Tgl Kedaluwarsa</span>
                  <strong className="text-slate-900 tabular-nums">
                    {b.tanggal_kedaluwarsa || 'Tanpa ED'}
                  </strong>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-slate-400 block">Batas Retur PBF</span>
                  <strong className="text-rose-700 tabular-nums">
                    {b.batas_retur || 'Tanpa Retur'}
                  </strong>
                </div>
              </div>

              {groupMode === 'rak' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Lokasi Folder Rak Apotek
                  </label>
                  <select
                    value={batchFolderMap[String(b.id)] || b._folderId}
                    onChange={(e) => onMoveBatchToRack(b.id, e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                  >
                    {rackFolders.map((rf) => (
                      <option key={rf.id} value={rf.id}>
                        Rak: {rf.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onSelectBatchForAdjustment && onSelectBatchForAdjustment(b)}
                  className="btn-primary h-11 min-h-[44px] flex-1 text-xs font-bold gap-1.5"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Cek Fisik &amp; Opname</span>
                </button>
                {active && b.status_retur === 'lewat_batas' && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenActionModal(isExpiredEd ? 'dibuang' : 'prioritas_jual', b)
                    }
                    className={`h-11 min-h-[44px] px-3.5 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                      isExpiredEd
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-amber-600 hover:bg-amber-700'
                    }`}
                  >
                    {isExpiredEd ? (
                      <Trash2 className="w-4 h-4" />
                    ) : (
                      <Tag className="w-4 h-4" />
                    )}
                    <span>{isExpiredEd ? 'Catat Dibuang' : 'Prioritas Jual'}</span>
                  </button>
                )}
                {active && b.status_retur === 'bisa_diretur' && (
                  <button
                    type="button"
                    onClick={() => onOpenActionModal('retur', b)}
                    className="btn-outline h-11 min-h-[44px] px-3.5 text-xs font-bold gap-1.5"
                  >
                    <BellRing className="w-4 h-4 text-emerald-600" />
                    <span>Retur</span>
                  </button>
                )}
              </div>

              <BatchOutgoingPanel batch={b} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
