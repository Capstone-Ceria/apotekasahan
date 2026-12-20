import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { formatRupiah } from '../utils/formatters';
import { useCacheRefresh } from '../hooks/useCacheRefresh';
import { exportToExcelCsv } from '../utils/fileTools';
import {
  exportToPdf,
  exportToExcelWorkbook,
  exportToWordDocx,
  exportToJsonFile,
  printTableDocument,
} from '../utils/exportDocuments';
import { ExportButtonsBar } from '../components/common/ExportButtonsBar';
import { TransaksiKeluarTable } from '../components/common/TransaksiKeluarTable';
import { MultiSelectDropdown } from '../components/common/MultiSelectDropdown';
import {
  FileBarChart2,
  Search,
  Clock,
  SlidersHorizontal,
  RotateCcw,
  ClipboardCheck,
  Building2,
  History,
  Loader2,
  Check,
  X,
} from 'lucide-react';

const OUTGOING_JENIS_META = {
  umum: { label: 'Penjualan Umum', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  resep: { label: 'Resep Dokter', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  retur: { label: 'Retur PBF', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  kedaluwarsa: { label: 'Kedaluwarsa', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const CATEGORY_META = {
  opname: {
    label: 'Stok Opname',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  retur: {
    label: 'Retur PBF',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  pemusnahan: {
    label: 'Pemusnahan',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  penjualan: {
    label: 'Prioritas Jual',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

function classifyStockLog(log) {
  const alasan = String(log?.alasan || '').toLowerCase();
  if (alasan.startsWith('retur pbf') || alasan.startsWith('retur batch ke')) return 'retur';
  if (alasan.startsWith('catat dibuang')) return 'pemusnahan';
  if (alasan.startsWith('prioritas jual') || alasan.startsWith('penjualan prioritas')) return 'penjualan';
  return 'opname';
}

function buildUnifiedAuditRecords(stockLogs, returnLogs, disposalLogs, batches) {
  const batchById = new Map((batches || []).map((b) => [String(b.id), b]));
  const remainingReturns = [...(returnLogs || [])];
  const remainingDisposals = [...(disposalLogs || [])];

  const takeMatchingDetail = (pool, log, qtyField) => {
    const absSelisih = Math.abs(Number(log.selisih) || 0);
    const logTime = String(log.tanggal || log.waktu || '').slice(0, 16);
    const idx = pool.findIndex(
      (entry) =>
        String(entry.batch_id) === String(log.batch_id) &&
        Number(entry[qtyField] || 0) === absSelisih &&
        (!logTime || String(entry.tanggal || '').slice(0, 16) === logTime)
    );
    if (idx === -1) return null;
    const [matched] = pool.splice(idx, 1);
    return matched;
  };

  const records = (stockLogs || []).map((log, index) => {
    const category = classifyStockLog(log);
    const batch = batchById.get(String(log.batch_id));
    let namaDistributor = batch?.nama_distributor || '-';
    let nilaiEstimasi = Math.abs(Number(log.selisih) || 0) * (batch?.harga_beli_satuan || 0);

    if (category === 'retur') {
      const detail = takeMatchingDetail(remainingReturns, log, 'jumlah_diretur');
      if (detail) {
        namaDistributor = detail.nama_distributor || namaDistributor;
        nilaiEstimasi = Number(detail.nilai_retur) || nilaiEstimasi;
      }
    } else if (category === 'pemusnahan') {
      const detail = takeMatchingDetail(remainingDisposals, log, 'jumlah_dibuang');
      if (detail) {
        nilaiEstimasi = Number(detail.nilai_dibuang) || nilaiEstimasi;
      }
    }

    const tanggalRaw = log.waktu || log.tanggal || '';
    return {
      key: `log-${log.id}-${index}`,
      category,
      nama_obat: log.nama_obat || '-',
      nomor_batch: log.nomor_batch || '-',
      nama_distributor: namaDistributor,
      jumlah_sebelum: log.jumlah_sebelum ?? '-',
      jumlah_sesudah: log.jumlah_sesudah ?? '-',
      selisih: Number(log.selisih) || 0,
      nilai_estimasi: nilaiEstimasi,
      alasan: log.alasan || '-',
      petugas: log.petugas || 'Petugas Apotek',
      tanggal: tanggalRaw || '-',
      dateOnly: tanggalRaw ? String(tanggalRaw).slice(0, 10) : '',
    };
  });

  // Sertakan retur atau pemusnahan yang belum memiliki baris di log stok
  remainingReturns.forEach((entry, idx) => {
    const tanggalRaw = entry.tanggal || '';
    records.push({
      key: `ret-extra-${entry.id}-${idx}`,
      category: 'retur',
      nama_obat: entry.nama_obat || '-',
      nomor_batch: entry.nomor_batch || '-',
      nama_distributor: entry.nama_distributor || '-',
      jumlah_sebelum: '-',
      jumlah_sesudah: '-',
      selisih: -(Number(entry.jumlah_diretur) || 0),
      nilai_estimasi: Number(entry.nilai_retur) || 0,
      alasan: entry.catatan || 'Pengembalian batch ke distributor PBF',
      petugas: entry.petugas || 'Petugas Apotek',
      tanggal: tanggalRaw || '-',
      dateOnly: tanggalRaw ? String(tanggalRaw).slice(0, 10) : '',
    });
  });

  remainingDisposals.forEach((entry, idx) => {
    const tanggalRaw = entry.tanggal || '';
    records.push({
      key: `disp-extra-${entry.id}-${idx}`,
      category: 'pemusnahan',
      nama_obat: entry.nama_obat || '-',
      nomor_batch: entry.nomor_batch || '-',
      nama_distributor: batchById.get(String(entry.batch_id))?.nama_distributor || '-',
      jumlah_sebelum: '-',
      jumlah_sesudah: '-',
      selisih: -(Number(entry.jumlah_dibuang) || 0),
      nilai_estimasi: Number(entry.nilai_dibuang) || 0,
      alasan: entry.alasan || 'Pemusnahan obat kedaluwarsa',
      petugas: entry.petugas || 'Petugas Apotek',
      tanggal: tanggalRaw || '-',
      dateOnly: tanggalRaw ? String(tanggalRaw).slice(0, 10) : '',
    });
  });

  return records.sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)));
}

export function LaporanAuditPage({
  onNavigateToOpname,
  initialOutgoingFilters,
  onInitialOutgoingFiltersApplied,
}) {
  const [batches, setBatches] = useState([]);
  const [stockLogs, setStockLogs] = useState([]);
  const [returnLogs, setReturnLogs] = useState([]);
  const [disposalLogs, setDisposalLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeCategory, setActiveCategory] = useState('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [petugasFilter, setPetugasFilter] = useState('semua');
  const [dampakFilter, setDampakFilter] = useState('semua');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // State khusus tab baca-saja "Riwayat Keluar" (transaksi_keluar, paginasi server-side 50/halaman)
  const [outgoingRows, setOutgoingRows] = useState([]);
  const [outgoingMeta, setOutgoingMeta] = useState({ total: 0, page: 1, limit: 50, total_pages: 1 });
  const [outgoingSummary, setOutgoingSummary] = useState({
    total_transaksi: 0,
    total_unit: 0,
    per_jenis: { umum: 0, resep: 0, retur: 0, kedaluwarsa: 0 },
    periode: { dari: '2025-11-01', sampai: '2026-10-31' },
    daftar_kategori: [],
  });
  const [outgoingLoading, setOutgoingLoading] = useState(false);
  const [outgoingError, setOutgoingError] = useState('');
  const [outgoingPage, setOutgoingPage] = useState(1);
  const [outgoingSearch, setOutgoingSearch] = useState('');
  const [outgoingSearchDebounced, setOutgoingSearchDebounced] = useState('');
  const [outgoingKategoriList, setOutgoingKategoriList] = useState([]);
  const [outgoingJenisList, setOutgoingJenisList] = useState([]);
  const [outgoingDateFrom, setOutgoingDateFrom] = useState('');
  const [outgoingDateTo, setOutgoingDateTo] = useState('');
  const [outgoingSortBy, setOutgoingSortBy] = useState('tanggal');
  const [outgoingSortDir, setOutgoingSortDir] = useState('desc');

  useEffect(() => {
    if (!initialOutgoingFilters) return;
    setActiveCategory('keluar');
    setOutgoingSearch('');
    setOutgoingSearchDebounced('');
    setOutgoingKategoriList(initialOutgoingFilters.kategori ? [initialOutgoingFilters.kategori] : []);
    setOutgoingJenisList([]);
    setOutgoingDateFrom(initialOutgoingFilters.dari || '');
    setOutgoingDateTo(initialOutgoingFilters.sampai || '');
    setOutgoingPage(1);
    onInitialOutgoingFiltersApplied?.();
  }, [initialOutgoingFilters]);

  const toggleOutgoingKategori = (kat) => {
    setOutgoingKategoriList((prev) =>
      prev.includes(kat) ? prev.filter((item) => item !== kat) : [...prev, kat]
    );
    setOutgoingPage(1);
  };

  const toggleOutgoingJenis = (jns) => {
    setOutgoingJenisList((prev) =>
      prev.includes(jns) ? prev.filter((item) => item !== jns) : [...prev, jns]
    );
    setOutgoingPage(1);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setOutgoingSearchDebounced(outgoingSearch.trim());
      setOutgoingPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [outgoingSearch]);

  useEffect(() => {
    if (activeCategory !== 'keluar') return undefined;
    let active = true;
    const loadOutgoing = async () => {
      setOutgoingLoading(true);
      setOutgoingError('');
      try {
        const res = await api.getTransaksiKeluar({
          search: outgoingSearchDebounced || undefined,
          kategori: outgoingKategoriList.length > 0 ? outgoingKategoriList : undefined,
          jenis: outgoingJenisList.length > 0 ? outgoingJenisList : undefined,
          dari: outgoingDateFrom || undefined,
          sampai: outgoingDateTo || undefined,
          sort_by: outgoingSortBy,
          sort_dir: outgoingSortDir,
          page: outgoingPage,
          limit: 50,
        });
        if (!active) return;
        setOutgoingRows(res.data || []);
        setOutgoingMeta(res.meta || { total: 0, page: outgoingPage, limit: 50, total_pages: 1 });
        if (res.ringkasan) setOutgoingSummary(res.ringkasan);
      } catch (e) {
        if (active) setOutgoingError(e?.message || 'Gagal memuat riwayat barang keluar.');
      } finally {
        if (active) setOutgoingLoading(false);
      }
    };
    loadOutgoing();
    return () => {
      active = false;
    };
  }, [
    activeCategory,
    outgoingSearchDebounced,
    outgoingKategoriList,
    outgoingJenisList,
    outgoingDateFrom,
    outgoingDateTo,
    outgoingSortBy,
    outgoingSortDir,
    outgoingPage,
  ]);

  // Naik setiap kali cache laporan diperbarui di latar -> muat ulang senyap
  const [reportsTick, setReportsTick] = useState(0);
  useCacheRefresh(() => setReportsTick((t) => t + 1), [
    '/batches',
    '/penyesuaian-stok',
    '/retur',
    '/pembuangan',
  ]);

  useEffect(() => {
    let active = true;
    const loadReports = async () => {
      if (reportsTick === 0) setLoading(true);
      try {
        const [batchRes, sLogs, rLogs, dLogs] = await Promise.all([
          api.getBatches(),
          api.getRiwayatPenyesuaian(),
          api.getRiwayatRetur(),
          api.getRiwayatDibuang(),
        ]);
        if (!active) return;
        setBatches(batchRes.data || []);
        setStockLogs(sLogs || []);
        setReturnLogs(rLogs || []);
        setDisposalLogs(dLogs || []);
      } catch (e) {
        console.error('Gagal memuat laporan audit:', e);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadReports();
    return () => {
      active = false;
    };
  }, [reportsTick]);

  const unifiedRecords = useMemo(
    () => buildUnifiedAuditRecords(stockLogs, returnLogs, disposalLogs, batches),
    [stockLogs, returnLogs, disposalLogs, batches]
  );

  const categoryCounts = useMemo(() => {
    const counts = { semua: unifiedRecords.length, opname: 0, retur: 0, pemusnahan: 0, penjualan: 0 };
    unifiedRecords.forEach((r) => {
      if (counts[r.category] !== undefined) counts[r.category] += 1;
    });
    return counts;
  }, [unifiedRecords]);

  const filteredRecords = useMemo(() => {
    return unifiedRecords.filter((rec) => {
      if (activeCategory !== 'semua' && rec.category !== activeCategory) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchText =
          rec.nama_obat.toLowerCase().includes(q) ||
          rec.nomor_batch.toLowerCase().includes(q) ||
          rec.nama_distributor.toLowerCase().includes(q) ||
          rec.alasan.toLowerCase().includes(q) ||
          rec.petugas.toLowerCase().includes(q);
        if (!matchText) return false;
      }

      if (petugasFilter !== 'semua') {
        const p = rec.petugas.toLowerCase().trim();
        const isOwner = p.includes('pemilik') || p.includes('admin');
        const isSystem = !p || p === '-' || p === 'petugas apotek';
        if (petugasFilter === 'pemilik' && !isOwner) return false;
        if (petugasFilter === 'karyawan' && (isOwner || isSystem)) return false;
        if (petugasFilter === 'sistem' && !isSystem) return false;
      }

      if (dampakFilter === 'berkurang' && rec.selisih >= 0) return false;
      if (dampakFilter === 'bertambah' && rec.selisih <= 0) return false;
      if (dampakFilter === 'tetap' && rec.selisih !== 0) return false;

      if (dateFrom && (!rec.dateOnly || rec.dateOnly < dateFrom)) return false;
      if (dateTo && (!rec.dateOnly || rec.dateOnly > dateTo)) return false;

      return true;
    });
  }, [unifiedRecords, activeCategory, searchQuery, petugasFilter, dampakFilter, dateFrom, dateTo]);

  const hasActiveFilter =
    activeCategory !== 'semua' ||
    searchQuery.trim() !== '' ||
    petugasFilter !== 'semua' ||
    dampakFilter !== 'semua' ||
    dateFrom !== '' ||
    dateTo !== '';

  const resetFilters = () => {
    setActiveCategory('semua');
    setSearchQuery('');
    setPetugasFilter('semua');
    setDampakFilter('semua');
    setDateFrom('');
    setDateTo('');
  };

  // Metrik ringkasan laporan
  const totalUnitSistem = batches.reduce((acc, b) => acc + (b.jumlah_saat_ini || 0), 0);
  const opnameLogs = unifiedRecords.filter((r) => r.category === 'opname');
  const opnameAbsSelisih = opnameLogs.reduce((acc, r) => acc + Math.abs(r.selisih), 0);
  const opnameNetSelisih = opnameLogs.reduce((acc, r) => acc + r.selisih, 0);
  const akurasiRakPct =
    totalUnitSistem + opnameAbsSelisih > 0
      ? ((totalUnitSistem / (totalUnitSistem + opnameAbsSelisih)) * 100).toFixed(1)
      : '100.0';

  const totalNilaiRetur = returnLogs.reduce((acc, r) => acc + (Number(r.nilai_retur) || 0), 0);
  const totalUnitRetur = returnLogs.reduce((acc, r) => acc + (Number(r.jumlah_diretur) || 0), 0);
  const totalNilaiDibuang = disposalLogs.reduce((acc, d) => acc + (Number(d.nilai_dibuang) || 0), 0);
  const totalUnitDibuang = disposalLogs.reduce((acc, d) => acc + (Number(d.jumlah_dibuang) || 0), 0);

  const pbfReportSummary = useMemo(() => {
    const map = {};
    batches.forEach((b) => {
      const name = b.nama_distributor || 'PBF Lainnya';
      if (!map[name]) {
        map[name] = { nama: name, batchCount: 0, nilaiAktif: 0, returUnit: 0, returNilai: 0 };
      }
      if ((b.jumlah_saat_ini || 0) > 0 && b.status_batch !== 'dibuang' && b.status_retur !== 'sudah_diretur') {
        map[name].batchCount += 1;
        map[name].nilaiAktif += Number(b.nilai_total) || 0;
      }
    });
    returnLogs.forEach((r) => {
      const name = r.nama_distributor || 'PBF Lainnya';
      if (!map[name]) {
        map[name] = { nama: name, batchCount: 0, nilaiAktif: 0, returUnit: 0, returNilai: 0 };
      }
      map[name].returUnit += Number(r.jumlah_diretur) || 0;
      map[name].returNilai += Number(r.nilai_retur) || 0;
    });
    return Object.values(map).sort((a, b) => b.returNilai - a.returNilai || b.nilaiAktif - a.nilaiAktif);
  }, [batches, returnLogs]);

  const isOutgoingTab = activeCategory === 'keluar';

  const outgoingKategoriOptions = useMemo(() => {
    if (Array.isArray(outgoingSummary.daftar_kategori) && outgoingSummary.daftar_kategori.length > 0) {
      return outgoingSummary.daftar_kategori;
    }
    return Array.from(new Set(batches.map((b) => b.kategori || 'Umum'))).sort((a, b) => a.localeCompare(b));
  }, [outgoingSummary.daftar_kategori, batches]);

  const hasOutgoingFilter =
    outgoingSearch.trim() !== '' ||
    outgoingKategoriList.length > 0 ||
    outgoingJenisList.length > 0 ||
    outgoingDateFrom !== '' ||
    outgoingDateTo !== '';

  const resetOutgoingFilters = () => {
    setOutgoingSearch('');
    setOutgoingSearchDebounced('');
    setOutgoingKategoriList([]);
    setOutgoingJenisList([]);
    setOutgoingDateFrom('');
    setOutgoingDateTo('');
    setOutgoingPage(1);
  };

  const buildAuditExportPayload = () => {
    if (isOutgoingTab) {
      const headers = ['Tanggal', 'Nama Obat', 'Jenis Obat', 'Jenis Keluar', 'Jumlah'];
      const rows = outgoingRows.map((r) => [
        r.tanggal || '-',
        r.nama_obat || '-',
        r.kategori || 'Umum',
        OUTGOING_JENIS_META[r.jenis]?.label || r.jenis || '-',
        `${Number(r.jumlah ?? 0)} ${r.satuan || 'unit'}`,
      ]);
      const dateStamp = new Date().toISOString().split('T')[0];
      return {
        headers,
        rows,
        baseName: `riwayat_keluar_simulasi_hal${outgoingMeta.page}_${dateStamp}`,
        title: 'Riwayat Barang Keluar - Data Simulasi (Nov 2025 – Okt 2026)',
        subtitle: `Halaman ${outgoingMeta.page} dari ${outgoingMeta.total_pages} (${outgoingRows.length} dari ${outgoingMeta.total} transaksi)`,
      };
    }

    const headers = [
      'Waktu',
      'Jenis Laporan',
      'Nama Obat',
      'Nomor Batch',
      'Distributor PBF',
      'Stok Sebelum',
      'Stok Sesudah',
      'Selisih Unit',
      'Estimasi Nilai (Rp)',
      'Keterangan',
      'Petugas',
    ];
    const rows = filteredRecords.map((r) => [
      r.tanggal,
      CATEGORY_META[r.category]?.label || r.category,
      r.nama_obat,
      r.nomor_batch,
      r.nama_distributor,
      r.jumlah_sebelum,
      r.jumlah_sesudah,
      r.selisih,
      r.nilai_estimasi,
      r.alasan,
      r.petugas,
    ]);
    const suffix = activeCategory === 'semua' ? 'lengkap' : activeCategory;
    const dateStamp = new Date().toISOString().split('T')[0];
    const baseName = `laporan_audit_${suffix}_${dateStamp}`;
    const title = `Laporan & Riwayat Audit (${CATEGORY_META[activeCategory]?.label || 'Semua Kategori'})`;
    const subtitle = `${filteredRecords.length} catatan audit`;
    return { headers, rows, baseName, title, subtitle };
  };

  const activeExportCount = isOutgoingTab ? outgoingRows.length : filteredRecords.length;

  const handleExportFilteredCsv = () => {
    if (activeExportCount === 0) return;
    const { headers, rows, baseName } = buildAuditExportPayload();
    exportToExcelCsv(`${baseName}.csv`, headers, rows);
  };

  const handleExportPdf = async () => {
    if (activeExportCount === 0) return;
    const { headers, rows, baseName, title, subtitle } = buildAuditExportPayload();
    await exportToPdf({ filename: baseName, title, subtitle, headers, rows });
  };

  const handleExportWord = async () => {
    if (activeExportCount === 0) return;
    const { headers, rows, baseName, title, subtitle } = buildAuditExportPayload();
    await exportToWordDocx({ filename: baseName, title, subtitle, headers, rows });
  };

  const handleExportExcel = async () => {
    if (activeExportCount === 0) return;
    const { headers, rows, baseName } = buildAuditExportPayload();
    await exportToExcelWorkbook({
      filename: baseName,
      sheetName: isOutgoingTab ? 'Riwayat Keluar' : 'Laporan Audit',
      headers,
      rows,
      bookType: 'xls',
    });
  };

  const handleExportXlsx = async () => {
    if (activeExportCount === 0) return;
    const { headers, rows, baseName } = buildAuditExportPayload();
    await exportToExcelWorkbook({
      filename: baseName,
      sheetName: isOutgoingTab ? 'Riwayat Keluar' : 'Laporan Audit',
      headers,
      rows,
      bookType: 'xlsx',
    });
  };

  const handleExportJson = () => {
    if (activeExportCount === 0) return;
    const { headers, rows, baseName, title, subtitle } = buildAuditExportPayload();
    exportToJsonFile({
      filename: baseName,
      title,
      subtitle,
      headers,
      rows,
      records: isOutgoingTab ? outgoingRows : filteredRecords,
    });
  };

  const handlePrintAudit = () => {
    if (activeExportCount === 0) return;
    const { headers, rows, title, subtitle } = buildAuditExportPayload();
    printTableDocument({ title, subtitle, headers, rows });
  };

  const categoryTabs = [
    { id: 'semua', label: 'Semua', count: categoryCounts.semua },
    { id: 'opname', label: 'Stok Opname', count: categoryCounts.opname },
    { id: 'retur', label: 'Retur PBF', count: categoryCounts.retur },
    { id: 'pemusnahan', label: 'Pemusnahan', count: categoryCounts.pemusnahan },
    { id: 'penjualan', label: 'Prioritas Jual', count: categoryCounts.penjualan },
    { id: 'keluar', label: 'Riwayat Keluar', count: outgoingMeta.total > 0 ? outgoingMeta.total : 'Simulasi' },
  ];

  return (
    <div className="space-y-3">
      {/* Header Laporan & Aksi Cepat */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/70 flex items-center justify-center shrink-0">
            <FileBarChart2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
              Laporan &amp; Riwayat Audit
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500">
              Catatan stok opname, retur ke distributor PBF, penjualan prioritas, dan obat dibuang.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {onNavigateToOpname && (
            <button
              type="button"
              onClick={onNavigateToOpname}
              className="btn-outline h-10 sm:h-9 px-3 text-xs font-bold"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Input Opname</span>
            </button>
          )}
        </div>
      </div>

      {/* Tombol Ekspor Dokumen */}
      <ExportButtonsBar
        title={
          isOutgoingTab
            ? `Ekspor Riwayat Keluar - Halaman ${outgoingMeta.page} (${outgoingRows.length} Baris)`
            : `Ekspor Laporan Audit (${filteredRecords.length} Catatan)`
        }
        subtitle="Pilih format dokumen (PDF, Word, Excel, XLSX, CSV, JSON, atau Cetak)."
        onExportPdf={handleExportPdf}
        onExportWord={handleExportWord}
        onExportExcel={handleExportExcel}
        onExportXlsx={handleExportXlsx}
        onExportCsv={handleExportFilteredCsv}
        onExportJson={handleExportJson}
        onPrint={handlePrintAudit}
        csvTestId="laporan-export-csv"
        disabled={activeExportCount === 0}
      />

      {/* 4 Kartu Ringkasan Laporan */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-2xl border border-slate-200/85 p-3 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 block">Total Catatan</span>
          <p className="text-base sm:text-xl font-black text-slate-950 tabular-nums mt-0.5">
            {filteredRecords.length}{' '}
            <span className="text-xs font-semibold text-slate-400">/ {unifiedRecords.length}</span>
          </p>
          <p className="text-[10.5px] text-slate-500 mt-0.5">Sesuai filter aktif</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/85 p-3 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 block">Akurasi Rak (Opname)</span>
          <p className="text-base sm:text-xl font-black text-emerald-600 tabular-nums mt-0.5">
            {akurasiRakPct}%
          </p>
          <p className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
            Selisih bersih: {opnameNetSelisih > 0 ? `+${opnameNetSelisih}` : opnameNetSelisih} unit
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/85 p-3 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 block">Retur PBF Terselamatkan</span>
          <p className="text-base sm:text-xl font-black text-sky-700 tabular-nums mt-0.5 truncate">
            {formatRupiah(totalNilaiRetur)}
          </p>
          <p className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
            {totalUnitRetur} unit • {returnLogs.length} transaksi
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/85 p-3 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 block">Pemusnahan / Dibuang</span>
          <p className="text-base sm:text-xl font-black text-rose-600 tabular-nums mt-0.5 truncate">
            {formatRupiah(totalNilaiDibuang)}
          </p>
          <p className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
            {totalUnitDibuang} unit • {disposalLogs.length} pencatatan
          </p>
        </div>
      </section>

      {/* Filter Kategori & Kontrol Filter Lengkap */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {categoryTabs.map((tab) => {
            const active = activeCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`laporan-tab-${tab.id}`}
                onClick={() => setActiveCategory(tab.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11.5px] font-bold whitespace-nowrap transition inline-flex items-center gap-1.5 border cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-white hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {isOutgoingTab ? (
          <div className="space-y-3" data-testid="laporan-keluar-filters">
            <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200/90 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="leading-snug">
                  <strong className="font-bold">Riwayat Barang Keluar (Baca-Saja)</strong> - Histori pengeluaran per batch untuk menelusuri sisa stok dan laju penjualan harian.
                </span>
              </div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10.5px] font-extrabold shrink-0">
                Data Simulasi (Nov 2025 – Okt 2026)
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2">
                <span className="text-[10px] font-bold text-slate-500 block">Total Transaksi</span>
                <strong className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {Number(outgoingSummary.total_transaksi || 0).toLocaleString('id-ID')}
                </strong>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2">
                <span className="text-[10px] font-bold text-slate-500 block">Total Unit Keluar</span>
                <strong className="text-sm sm:text-base font-black text-rose-700 tabular-nums">
                  {Number(outgoingSummary.total_unit || 0).toLocaleString('id-ID')} unit
                </strong>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2">
                <span className="text-[10px] font-bold text-slate-500 block">Penjualan (Umum + Resep)</span>
                <strong className="text-sm sm:text-base font-black text-emerald-700 tabular-nums">
                  {(
                    Number(outgoingSummary.per_jenis?.umum || 0) +
                    Number(outgoingSummary.per_jenis?.resep || 0)
                  ).toLocaleString('id-ID')}{' '}
                  unit
                </strong>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2">
                <span className="text-[10px] font-bold text-slate-500 block">Retur + Kedaluwarsa</span>
                <strong className="text-sm sm:text-base font-black text-amber-800 tabular-nums">
                  {(
                    Number(outgoingSummary.per_jenis?.retur || 0) +
                    Number(outgoingSummary.per_jenis?.kedaluwarsa || 0)
                  ).toLocaleString('id-ID')}{' '}
                  unit
                </strong>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
                <div className="relative lg:col-span-4">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    data-testid="laporan-keluar-search"
                    value={outgoingSearch}
                    onChange={(e) => setOutgoingSearch(e.target.value)}
                    placeholder="Cari nama obat..."
                    className="w-full h-10 sm:h-9 pl-9 pr-3 text-xs rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <div className="lg:col-span-4">
                  <MultiSelectDropdown
                    testId="laporan-keluar-kategori-dropdown"
                    options={outgoingKategoriOptions}
                    selected={outgoingKategoriList}
                    onToggle={toggleOutgoingKategori}
                    onClear={() => {
                      setOutgoingKategoriList([]);
                      setOutgoingPage(1);
                    }}
                    placeholder="Semua Jenis Obat"
                    searchPlaceholder="Cari jenis obat..."
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5 lg:col-span-4">
                  <label className="flex items-center gap-1 h-10 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-white focus-within:ring-2 focus-within:ring-emerald-500/20">
                    <span className="text-[10.5px] font-bold text-slate-400 shrink-0">Dari</span>
                    <input
                      type="date"
                      value={outgoingDateFrom}
                      onChange={(e) => {
                        setOutgoingDateFrom(e.target.value);
                        setOutgoingPage(1);
                      }}
                      aria-label="Dari tanggal keluar"
                      className="w-full min-w-0 bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none"
                    />
                  </label>
                  <label className="flex items-center gap-1 h-10 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-white focus-within:ring-2 focus-within:ring-emerald-500/20">
                    <span className="text-[10.5px] font-bold text-slate-400 shrink-0">S/d</span>
                    <input
                      type="date"
                      value={outgoingDateTo}
                      onChange={(e) => {
                        setOutgoingDateTo(e.target.value);
                        setOutgoingPage(1);
                      }}
                      aria-label="Sampai tanggal keluar"
                      className="w-full min-w-0 bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* Chip kategori terpilih (ringkas, bisa hapus satu-satu) */}
              {outgoingKategoriList.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10.5px] font-bold text-slate-400">Jenis Obat:</span>
                  {outgoingKategoriList.map((kat) => (
                    <span
                      key={kat}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold"
                    >
                      <span>{kat}</span>
                      <button
                        type="button"
                        onClick={() => toggleOutgoingKategori(kat)}
                        className="p-0.5 rounded-full hover:bg-emerald-200/70 text-emerald-700 transition cursor-pointer"
                        aria-label={`Hapus filter ${kat}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Multi-select Pill: Jenis Keluar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  data-testid="laporan-keluar-jenis-chips"
                  className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-50 border border-slate-200/80"
                >
                  <span className="text-[10px] font-bold text-slate-400 px-1.5">
                    Jenis Keluar
                    {outgoingJenisList.length > 0 ? ` (${outgoingJenisList.length}):` : ':'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOutgoingJenisList([]);
                      setOutgoingPage(1);
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      outgoingJenisList.length === 0
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Semua
                  </button>
                  {[
                    { id: 'umum', label: 'Penjualan Umum' },
                    { id: 'resep', label: 'Resep Dokter' },
                    { id: 'retur', label: 'Retur PBF' },
                    { id: 'kedaluwarsa', label: 'Kedaluwarsa' },
                  ].map((opt) => {
                    const selected = outgoingJenisList.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`chip-jenis-${opt.id}`}
                        onClick={() => toggleOutgoingJenis(opt.id)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                          selected
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3 shrink-0" />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {hasOutgoingFilter && (
                  <button
                    type="button"
                    data-testid="laporan-keluar-reset"
                    onClick={resetOutgoingFilters}
                    className="inline-flex items-center gap-1 text-[11px] text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Filter</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
        <>
        <div className="space-y-2">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
            <div className="relative lg:col-span-6">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-testid="laporan-filter-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari obat, batch, PBF, atau alasan..."
                className="w-full h-10 sm:h-9 pl-9 pr-3 text-xs rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5 lg:col-span-6">
              <label className="flex items-center gap-1 h-10 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-white focus-within:ring-2 focus-within:ring-emerald-500/20">
                <span className="text-[10.5px] font-bold text-slate-400 shrink-0">Dari</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  aria-label="Dari tanggal"
                  className="w-full min-w-0 bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none"
                />
              </label>
              <label className="flex items-center gap-1 h-10 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-white focus-within:ring-2 focus-within:ring-emerald-500/20">
                <span className="text-[10.5px] font-bold text-slate-400 shrink-0">S/d</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  aria-label="Sampai tanggal"
                  className="w-full min-w-0 bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div
              data-testid="laporan-filter-petugas"
              className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-50 border border-slate-200/80"
            >
              <span className="text-[10px] font-bold text-slate-400 px-1.5">Petugas:</span>
              {[
                { id: 'semua', label: 'Semua' },
                { id: 'pemilik', label: 'Pemilik' },
                { id: 'karyawan', label: 'Karyawan' },
                { id: 'sistem', label: 'Sistem' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPetugasFilter(opt.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    petugasFilter === opt.id
                      ? 'bg-white text-emerald-700 shadow-2xs border border-emerald-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div
              data-testid="laporan-filter-dampak"
              className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-50 border border-slate-200/80"
            >
              <span className="text-[10px] font-bold text-slate-400 px-1.5">Dampak:</span>
              {[
                { id: 'semua', label: 'Semua' },
                { id: 'berkurang', label: 'Berkurang (-)' },
                { id: 'bertambah', label: 'Bertambah (+)' },
                { id: 'tetap', label: 'Tetap (0)' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDampakFilter(opt.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    dampakFilter === opt.id
                      ? 'bg-white text-emerald-700 shadow-2xs border border-emerald-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              Menampilkan <strong>{filteredRecords.length}</strong> catatan audit
            </span>
          </span>

          {hasActiveFilter && (
            <button
              type="button"
              data-testid="laporan-reset-filter"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>
        </>
        )}
      </section>

      {/* Daftar Hasil Laporan */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        {isOutgoingTab ? (
          outgoingLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 font-medium">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
              <span>Memuat riwayat barang keluar...</span>
            </div>
          ) : outgoingError ? (
            <div className="py-10 px-4 text-center text-xs font-semibold text-rose-700">
              {outgoingError}
            </div>
          ) : outgoingRows.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <History className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-700">
                Tidak ada transaksi keluar yang cocok dengan filter saat ini.
              </p>
              {hasOutgoingFilter && (
                <button
                  type="button"
                  onClick={resetOutgoingFilters}
                  className="btn-outline h-9 px-3 text-xs font-bold mx-auto"
                >
                  Reset Filter Riwayat Keluar
                </button>
              )}
            </div>
          ) : (
            <TransaksiKeluarTable
              rows={outgoingRows}
              meta={outgoingMeta}
              sortBy={outgoingSortBy}
              sortDir={outgoingSortDir}
              loading={outgoingLoading}
              onSortChange={(col, dir) => {
                setOutgoingSortBy(col);
                setOutgoingSortDir(dir);
                setOutgoingPage(1);
              }}
              onPageChange={(nextPage) => setOutgoingPage(nextPage)}
            />
          )
        ) : loading ? (
          <div className="py-12 text-center text-xs text-slate-500 font-medium">
            Memuat data laporan &amp; audit...
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <FileBarChart2 className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-700">
              Tidak ada catatan laporan yang cocok dengan filter saat ini.
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="btn-outline h-9 px-3 text-xs font-bold mx-auto"
              >
                Tampilkan Semua Catatan
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Tampilan Kartu Mobile */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filteredRecords.map((rec) => {
                const meta = CATEGORY_META[rec.category] || CATEGORY_META.opname;
                return (
                  <div key={rec.key} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span
                          className={`inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border mb-1 ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <h3 className="font-extrabold text-slate-900 leading-snug">
                          {rec.nama_obat}
                        </h3>
                        <p className="text-[11px] font-mono text-slate-500">
                          {rec.nomor_batch} • {rec.jumlah_sebelum} → {rec.jumlah_sesudah}
                        </p>
                      </div>

                      <div className="text-right shrink-0 space-y-1">
                        <span
                          className={`inline-block text-[10.5px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                            rec.selisih < 0
                              ? 'bg-rose-100 text-rose-700'
                              : rec.selisih > 0
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {rec.selisih > 0 ? `+${rec.selisih}` : rec.selisih} unit
                        </span>
                        {rec.nilai_estimasi > 0 && (
                          <p className="text-[11px] font-bold text-slate-700 tabular-nums">
                            {formatRupiah(rec.nilai_estimasi)}
                          </p>
                        )}
                      </div>
                    </div>

                    {rec.nama_distributor && rec.nama_distributor !== '-' && (
                      <p className="text-[11px] text-slate-600 flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">{rec.nama_distributor}</span>
                      </p>
                    )}

                    <p className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100">
                      {rec.alasan}
                    </p>

                    <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{rec.tanggal}</span>
                      </span>
                      <span className="font-bold text-slate-700">{rec.petugas}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tampilan Tabel Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-[11.5px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[10.5px]">
                    <th className="py-2.5 pl-3 pr-1.5">Waktu</th>
                    <th className="py-2.5 px-1.5">Kategori</th>
                    <th className="py-2.5 px-1.5">Obat &amp; Batch</th>
                    <th className="py-2.5 px-1.5 hidden xl:table-cell">Distributor PBF</th>
                    <th className="py-2.5 px-1.5 text-right">Perubahan</th>
                    <th className="py-2.5 px-1.5 text-right">Nilai</th>
                    <th className="py-2.5 px-1.5">Keterangan</th>
                    <th className="py-2.5 pl-1.5 pr-3">Petugas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRecords.map((rec) => {
                    const meta = CATEGORY_META[rec.category] || CATEGORY_META.opname;
                    return (
                      <tr key={rec.key} className="hover:bg-slate-50/80 transition-colors align-top">
                        <td className="py-2.5 pl-3 pr-1.5 whitespace-nowrap text-[10.5px] text-slate-500 tabular-nums">
                          {rec.tanggal}
                        </td>
                        <td className="py-2.5 px-1.5 whitespace-nowrap">
                          <span
                            className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-1.5 min-w-[130px] max-w-[165px]">
                          <p className="font-bold text-slate-900 leading-snug">{rec.nama_obat}</p>
                          <p className="font-mono text-[10.5px] text-slate-500">
                            {rec.nomor_batch} • {rec.jumlah_sebelum} → {rec.jumlah_sesudah}
                          </p>
                          <p className="xl:hidden text-[10px] text-slate-500 truncate" title={rec.nama_distributor}>
                            {rec.nama_distributor}
                          </p>
                        </td>
                        <td className="py-2.5 px-1.5 text-slate-600 max-w-[125px] truncate hidden xl:table-cell text-[11px]" title={rec.nama_distributor}>
                          {rec.nama_distributor}
                        </td>
                        <td className="py-2.5 px-1.5 text-right whitespace-nowrap">
                          <span
                            className={`inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                              rec.selisih < 0
                                ? 'bg-rose-100 text-rose-700'
                                : rec.selisih > 0
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {rec.selisih > 0 ? `+${rec.selisih}` : rec.selisih} unit
                          </span>
                        </td>
                        <td className="py-2.5 px-1.5 text-right whitespace-nowrap font-bold text-slate-800 tabular-nums text-[11px]">
                          {rec.nilai_estimasi > 0 ? formatRupiah(rec.nilai_estimasi) : '-'}
                        </td>
                        <td className="py-2.5 px-1.5 text-slate-600 max-w-[185px] leading-snug text-[11px]">
                          {rec.alasan}
                        </td>
                        <td className="py-2.5 pl-1.5 pr-3 whitespace-nowrap font-semibold text-slate-800 text-[11px]">
                          {rec.petugas}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Ringkasan Laporan per Distributor PBF */}
      {pbfReportSummary.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                Ringkasan Stok &amp; Retur per Distributor PBF
              </h3>
              <p className="text-[11px] text-slate-500">
                Nilai stok aktif saat ini dan total retur yang tercatat per rekanan PBF.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {pbfReportSummary.map((pbf) => (
              <div
                key={pbf.nama}
                className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate" title={pbf.nama}>
                    {pbf.nama}
                  </p>
                  <p className="text-[10.5px] text-slate-500 tabular-nums">
                    {pbf.batchCount} batch aktif • Stok {formatRupiah(pbf.nilaiAktif)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] font-bold text-sky-700 block">Retur PBF</span>
                  <span className="text-[11px] font-extrabold text-slate-900 tabular-nums">
                    {formatRupiah(pbf.returNilai)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
