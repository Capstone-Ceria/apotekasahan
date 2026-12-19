import React, { useState, useEffect, useMemo } from 'react';
import { api, USE_MOCK, hitungSelisihHari } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatusReturBadge, StatusRisikoBadge } from '../components/common/StatusBadge';
import { exportToExcelCsv } from '../utils/fileTools';
import { formatRupiah } from '../utils/formatters';
import { useCacheRefresh } from '../hooks/useCacheRefresh';
import { BeritaAcaraModal } from '../components/retur/BeritaAcaraModal';
import { BatchActionModal } from '../components/retur/BatchActionModal';
import {
  BellRing,
  Clock,
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Search,
  FileText,
  LayoutList,
  LayoutGrid,
  Printer,
  CheckSquare,
  Square,
  Download,
  MessageCircle,
  ChevronDown,
  RotateCcw,
  Tag,
  Trash2,
} from 'lucide-react';

function buildWhatsAppUrl(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export function PengingatReturPage({
  onNavigateToPenyesuaian,
  onDataChanged,
  initialSearch = '',
  initialTab = 'retur',
  onClearInitialSearch,
}) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [distributors, setDistributors] = useState([]);
  const [apotekProfile, setApotekProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [viewMode, setViewMode] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'table'
  );
  const [searchQuery, setSearchQuery] = useState(initialSearch || '');
  const [filterPbf, setFilterPbf] = useState('semua');
  const [sortBy, setSortBy] = useState('urgensi');
  const [selectedBatchIds, setSelectedBatchIds] = useState([]);
  const [expandedCards, setExpandedCards] = useState({});
  const [bapModalData, setBapModalData] = useState({ isOpen: false, batches: [] });
  const [actionModal, setActionModal] = useState({ isOpen: false, mode: 'retur', batch: null });
  const [feedbackMsg, setFeedbackMsg] = useState('');

  useEffect(() => {
    loadPengingat();
  }, []);

  // loadPengingat tidak menampilkan spinner bila data sudah ada
  useCacheRefresh(() => loadPengingat(), ['/pengingat', '/batches', '/distributor']);

  useEffect(() => {
    setActiveTab(initialTab);
    setSelectedBatchIds([]);
  }, [initialTab]);

  useEffect(() => {
    if (!initialSearch) return;
    setSearchQuery(initialSearch);
    if (!data?.data) return;
    const q = initialSearch.toLowerCase();
    const matchFn = (b) =>
      (b.nama_obat || '').toLowerCase().includes(q) ||
      (b.nomor_batch || '').toLowerCase().includes(q);
    if (data.data.lewatBatasRetur?.some(matchFn)) {
      setActiveTab('lewat_batas');
    } else if (data.data.bisaDiretur?.some(matchFn)) {
      setActiveTab('retur');
    } else if (data.data.mendekatiKedaluwarsa?.some(matchFn)) {
      setActiveTab('kedaluwarsa');
    } else if (data.data.stokMenipis?.some(matchFn)) {
      setActiveTab('menipis');
    }
    if (onClearInitialSearch) onClearInitialSearch();
  }, [initialSearch, data]);

  const loadPengingat = async () => {
    if (!data) setLoading(true);
    try {
      const [res, distList, prof, batchRes] = await Promise.all([
        api.getPengingat(),
        api.getDistributors(),
        api.getProfile(),
        api.getBatches().catch(() => null),
      ]);
      const prioritasIds = new Set(
        (batchRes?.data || [])
          .filter((b) => b?.prioritas_jual)
          .map((b) => String(b.id))
      );
      if (res?.data && prioritasIds.size > 0) {
        const enrichList = (arr) =>
          Array.isArray(arr)
            ? arr.map((it) =>
                prioritasIds.has(String(it.id ?? it.batch_id))
                  ? { ...it, prioritas_jual: true }
                  : it
              )
            : [];
        res.data = {
          ...res.data,
          bisaDiretur: enrichList(res.data.bisaDiretur),
          mendesakRetur: enrichList(res.data.mendesakRetur),
          lewatBatasRetur: enrichList(res.data.lewatBatasRetur),
          mendekatiKedaluwarsa: enrichList(res.data.mendekatiKedaluwarsa),
          stokMenipis: enrichList(res.data.stokMenipis),
        };
      }
      setData(res);
      setDistributors(distList || []);
      setApotekProfile(prof || null);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // Kumpulan data berdasarkan tab aktif (4 kategori baku)
  const currentList = useMemo(() => {
    if (!data?.data) return [];
    if (activeTab === 'retur') return data.data.bisaDiretur || [];
    if (activeTab === 'lewat_batas') return data.data.lewatBatasRetur || [];
    if (activeTab === 'kedaluwarsa') return data.data.mendekatiKedaluwarsa || [];
    return data.data.stokMenipis || [];
  }, [data, activeTab]);

  // Daftar unik PBF untuk filter dropdown
  const uniquePbfs = useMemo(() => {
    if (!currentList) return [];
    const set = new Set();
    currentList.forEach((item) => {
      if (item.nama_distributor) set.add(item.nama_distributor);
    });
    return Array.from(set);
  }, [currentList]);

  const filteredAndSortedList = useMemo(() => {
    let list = [...currentList];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (b) =>
          b.nama_obat.toLowerCase().includes(q) ||
          b.nomor_batch.toLowerCase().includes(q) ||
          (b.nama_distributor || '').toLowerCase().includes(q)
      );
    }

    if (filterPbf !== 'semua') {
      list = list.filter((b) => b.nama_distributor === filterPbf);
    }

    list.sort((a, b) => {
      if (sortBy === 'urgensi') {
        const daysA = a.sisa_hari_retur !== undefined ? a.sisa_hari_retur : a.sisa_hari_exp || 0;
        const daysB = b.sisa_hari_retur !== undefined ? b.sisa_hari_retur : b.sisa_hari_exp || 0;
        return daysA - daysB;
      }
      if (sortBy === 'nilai_desc') {
        return (b.nilai_total || 0) - (a.nilai_total || 0);
      }
      if (sortBy === 'nama_asc') {
        return a.nama_obat.localeCompare(b.nama_obat);
      }
      if (sortBy === 'stok_asc') {
        return (a.jumlah_saat_ini || 0) - (b.jumlah_saat_ini || 0);
      }
      return 0;
    });

    return list;
  }, [currentList, searchQuery, filterPbf, sortBy]);

  const toggleSelectAll = () => {
    if (selectedBatchIds.length === filteredAndSortedList.length) {
      setSelectedBatchIds([]);
    } else {
      setSelectedBatchIds(filteredAndSortedList.map((i) => i.id));
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedBatchIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkPrintReturn = () => {
    const selectedBatches = filteredAndSortedList.filter(
      (b) => selectedBatchIds.includes(b.id) && b.status_retur === 'bisa_diretur'
    );
    const fallbackBatches = filteredAndSortedList.filter((b) => b.status_retur === 'bisa_diretur');
    setBapModalData({
      isOpen: true,
      batches: selectedBatches.length > 0 ? selectedBatches : fallbackBatches,
    });
  };

  const handleOpenSingleBap = (item) => {
    if (item.status_retur === 'lewat_batas' || item.status_retur === 'tidak_bisa_diretur') return;
    setBapModalData({
      isOpen: true,
      batches: [item],
    });
  };

  const handleActionComplete = async (msg) => {
    setFeedbackMsg(msg);
    setSelectedBatchIds([]);
    await loadPengingat();
    if (onDataChanged) onDataChanged();
    setTimeout(() => setFeedbackMsg(''), 4500);
  };

  const handleConfirmReturFromBap = async (batchesToReturn, catatan) => {
    const itemsPayload = batchesToReturn.map((b) => ({
      batchId: b.id,
      jumlahRetur: b.jumlah_saat_ini ?? b.stok,
    }));
    const res = await api.catatReturBatch(
      itemsPayload,
      catatan,
      user?.nama || 'Petugas Apotek'
    );
    setBapModalData({ isOpen: false, batches: [] });
    await handleActionComplete(`Retur ${res.count} batch berhasil dicatat dan stok diperbarui.`);
  };

  if (loading || !data) {
    return (
      <div className="py-20 text-center text-xs text-slate-400 font-semibold animate-pulse">
        Menghitung pengingat tenggat retur dan kedaluwarsa apotek...
      </div>
    );
  }

  const {
    bisaDiretur = [],
    mendesakRetur = [],
    lewatBatasRetur = [],
    mendekatiKedaluwarsa = [],
    stokMenipis = [],
  } = data.data;

  const selectedReturnableCount = filteredAndSortedList.filter(
    (b) => selectedBatchIds.includes(b.id) && b.status_retur === 'bisa_diretur'
  ).length;

  // Total nilai batch terpilih
  const totalNilaiSelected = filteredAndSortedList
    .filter((b) => selectedBatchIds.includes(b.id))
    .reduce((acc, curr) => acc + (curr.nilai_total || 0), 0);

  return (
    <div className="space-y-3">
      {feedbackMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2 shadow-2xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-bold">{feedbackMsg}</span>
        </div>
      )}

      {/* Header Pengingat & Ekspor Excel */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <BellRing className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Pengingat Retur &amp; Kedaluwarsa
              </h2>
              {USE_MOCK && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                  Data Simulasi
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Dihitung per acuan <strong className="text-slate-700">{data.tanggal_acuan}</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              const headers = ['Nama Obat', 'Nomor Batch', 'Distributor PBF', 'Sisa Hari Retur', 'Batas Retur', 'Tanggal ED', 'Sisa Stok', 'Nilai Total (Rp)'];
              const rows = filteredAndSortedList.map((b) => [
                b.nama_obat,
                b.nomor_batch,
                b.nama_distributor || '-',
                b.sisa_hari_retur ?? b.sisa_hari_exp ?? '-',
                b.batas_retur || '-',
                b.tanggal_kedaluwarsa || '-',
                b.jumlah_saat_ini || 0,
                b.nilai_total || 0,
              ]);
              exportToExcelCsv(`pengingat_retur_${data.tanggal_acuan}.csv`, headers, rows);
            }}
            className="btn-outline h-10 sm:h-9 px-3 text-xs"
            title="Ekspor daftar ini ke format Excel CSV"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span>Ekspor Excel (.CSV)</span>
          </button>

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
            <span>{mendesakRetur.length} Mendesak</span>
          </div>
        </div>
      </div>

      {/* Kartu 4 Kategori Baku */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab('retur');
            setSelectedBatchIds([]);
          }}
          className={`p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between cursor-pointer ${
            activeTab === 'retur'
              ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
              : 'bg-white border-slate-200/80 hover:border-emerald-300 text-slate-900'
          }`}
        >
          <div className="min-w-0">
            <span className={`text-[10px] sm:text-xs font-semibold block truncate ${activeTab === 'retur' ? 'text-emerald-100' : 'text-slate-500'}`}>
              Bisa Diretur
            </span>
            <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5">
              {bisaDiretur.length} <span className="text-[11px] font-medium hidden sm:inline">Batch</span>
            </p>
          </div>
          <div className={`hidden sm:flex w-9 h-9 rounded-xl items-center justify-center shrink-0 ${activeTab === 'retur' ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-600'}`}>
            <RotateCcw className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          data-testid="tab-lewat-batas-retur"
          onClick={() => {
            setActiveTab('lewat_batas');
            setSelectedBatchIds([]);
          }}
          className={`p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between cursor-pointer ${
            activeTab === 'lewat_batas'
              ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
              : 'bg-white border-slate-200/80 hover:border-rose-300 text-slate-900'
          }`}
        >
          <div className="min-w-0">
            <span className={`text-[10px] sm:text-xs font-semibold block truncate ${activeTab === 'lewat_batas' ? 'text-rose-100' : 'text-slate-500'}`}>
              Lewat Batas Retur
            </span>
            <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5">
              {lewatBatasRetur.length} <span className="text-[11px] font-medium hidden sm:inline">Batch</span>
            </p>
          </div>
          <div className={`hidden sm:flex w-9 h-9 rounded-xl items-center justify-center shrink-0 ${activeTab === 'lewat_batas' ? 'bg-white/20 text-white' : 'bg-rose-50 text-rose-600'}`}>
            <Clock className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('kedaluwarsa');
            setSelectedBatchIds([]);
          }}
          className={`p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between cursor-pointer ${
            activeTab === 'kedaluwarsa'
              ? 'bg-amber-500 border-amber-500 text-white shadow-xs'
              : 'bg-white border-slate-200/80 hover:border-amber-300 text-slate-900'
          }`}
        >
          <div className="min-w-0">
            <span className={`text-[10px] sm:text-xs font-semibold block truncate ${activeTab === 'kedaluwarsa' ? 'text-amber-50' : 'text-slate-500'}`}>
              Dekat ED
            </span>
            <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5">
              {mendekatiKedaluwarsa.length} <span className="text-[11px] font-medium hidden sm:inline">Batch</span>
            </p>
          </div>
          <div className={`hidden sm:flex w-9 h-9 rounded-xl items-center justify-center shrink-0 ${activeTab === 'kedaluwarsa' ? 'bg-white/20 text-white' : 'bg-amber-50 text-amber-600'}`}>
            <AlertTriangle className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('menipis');
            setSelectedBatchIds([]);
          }}
          className={`p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between cursor-pointer ${
            activeTab === 'menipis'
              ? 'bg-teal-600 border-teal-600 text-white shadow-xs'
              : 'bg-white border-slate-200/80 hover:border-teal-300 text-slate-900'
          }`}
        >
          <div className="min-w-0">
            <span className={`text-[10px] sm:text-xs font-semibold block truncate ${activeTab === 'menipis' ? 'text-teal-100' : 'text-slate-500'}`}>
              Stok Tipis
            </span>
            <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5">
              {stokMenipis.length} <span className="text-[11px] font-medium hidden sm:inline">Batch</span>
            </p>
          </div>
          <div className={`hidden sm:flex w-9 h-9 rounded-xl items-center justify-center shrink-0 ${activeTab === 'menipis' ? 'bg-white/20 text-white' : 'bg-teal-50 text-teal-600'}`}>
            <Boxes className="w-4 h-4" />
          </div>
        </button>
      </div>

      {/* Filter & pengurutan */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="relative flex-1 md:max-w-md w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari obat, nomor batch, atau PBF..."
            className="w-full text-xs h-11 sm:h-9 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
          />
        </div>

        <div className="grid grid-cols-2 md:flex items-center gap-2 w-full md:w-auto">
          <select
            value={filterPbf}
            onChange={(e) => setFilterPbf(e.target.value)}
            aria-label="Filter distributor PBF"
            className="text-xs h-11 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 font-medium w-full md:w-44"
          >
            <option value="semua">Semua PBF ({uniquePbfs.length})</option>
            {uniquePbfs.map((pbf, idx) => (
              <option key={idx} value={pbf}>
                {pbf}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Urutkan daftar"
            className="text-xs h-11 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 font-medium w-full md:w-40"
          >
            <option value="urgensi">Tenggat Terdekat</option>
            <option value="nilai_desc">Nilai Terbesar (Rp)</option>
            <option value="nama_asc">Nama Obat (A-Z)</option>
            <option value="stok_asc">Stok Paling Sedikit</option>
          </select>

          <div className="hidden md:flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`w-8 h-8 flex items-center justify-center rounded-lg text-xs transition ${
                viewMode === 'table'
                  ? 'bg-white text-emerald-600 font-bold shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Tampilan Tabel Ringkas"
              aria-label="Tampilan Tabel Ringkas"
            >
              <LayoutList className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`w-8 h-8 flex items-center justify-center rounded-lg text-xs transition ${
                viewMode === 'cards'
                  ? 'bg-white text-emerald-600 font-bold shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Tampilan Kartu"
              aria-label="Tampilan Kartu"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      
      {selectedBatchIds.length > 0 && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="text-xs font-bold text-slate-800">
              <strong className="text-emerald-700">{selectedBatchIds.length} batch</strong> terpilih
            </span>
            <span className="text-xs text-slate-400">•</span>
            <span className="text-xs font-extrabold text-slate-900">
              Total Nilai: {formatRupiah(totalNilaiSelected)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {selectedReturnableCount > 0 && (
              <button
                type="button"
                onClick={handleBulkPrintReturn}
                className="btn-primary h-8 px-3 text-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak / Catat Retur ({selectedReturnableCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedBatchIds([])}
              className="btn-outline h-8 px-2.5 text-xs text-slate-500"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      
      {/* Tabel Desktop (hanya di >= md saat viewMode === 'table') */}
      {viewMode === 'table' && (
        <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11.5px] border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200/80 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pl-3 pr-1.5 w-9 text-center">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-slate-400 hover:text-emerald-600 transition"
                      title="Pilih Semua Batch"
                    >
                      {selectedBatchIds.length === filteredAndSortedList.length &&
                      filteredAndSortedList.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 px-2 font-extrabold">Obat &amp; Batch</th>
                  <th className="py-2.5 px-2 font-extrabold hidden xl:table-cell">Distributor</th>
                  <th className="py-2.5 px-2 font-extrabold">Tenggat &amp; ED</th>
                  <th className="py-2.5 px-2 font-extrabold text-right">Stok</th>
                  <th className="py-2.5 px-2 font-extrabold text-right">Nilai</th>
                  <th className="py-2.5 px-2 font-extrabold text-center">Risiko</th>
                  <th className="py-2.5 pl-1.5 pr-3 font-extrabold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAndSortedList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400 text-xs">
                      Tidak ada data batch yang sesuai dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredAndSortedList.map((item) => {
                    const isSelected = selectedBatchIds.includes(item.id);
                    const isOverdue =
                      item.status_retur === 'lewat_batas' ||
                      (item.sisa_hari_retur !== undefined && item.sisa_hari_retur !== null && item.sisa_hari_retur < 0);
                    const sisaHariExpRow = hitungSelisihHari(item.tanggal_kedaluwarsa, data.tanggal_acuan);
                    const isExpiredEd = sisaHariExpRow !== null && sisaHariExpRow <= 0;
                    const effectiveSisaHariRetur =
                      item.sisa_hari_retur ??
                      (item.batas_retur ? hitungSelisihHari(item.batas_retur, data.tanggal_acuan) : null);

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-emerald-50/40 transition-colors ${
                          isSelected ? 'bg-emerald-50/60' : ''
                        }`}
                      >
                        <td className="py-2.5 pl-3 pr-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSelectOne(item.id)}
                            className="text-slate-400 hover:text-emerald-600 transition"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        <td className="py-2.5 px-2 max-w-[175px]">
                          <p className="font-extrabold text-slate-900 leading-snug line-clamp-2 text-[11.5px]">
                            {item.nama_obat}
                          </p>
                          <div className="flex items-center gap-1 flex-wrap mt-0.5">
                            <span className="font-mono text-[10px] text-slate-600 bg-slate-100 border border-slate-200 px-1.5 rounded font-semibold shrink-0">
                              {item.nomor_batch}
                            </span>
                            {item.prioritas_jual && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                Prioritas Jual
                              </span>
                            )}
                          </div>
                          <span
                            className="xl:hidden text-[10.5px] text-slate-500 block truncate mt-0.5"
                            title={item.nama_distributor}
                          >
                            {item.nama_distributor || '-'}
                          </span>
                        </td>

                        <td className="py-2.5 px-2 text-slate-600 truncate max-w-[130px] hidden xl:table-cell" title={item.nama_distributor}>
                          <span className="font-semibold text-slate-800 block truncate text-[11px]">
                            {item.nama_distributor || '-'}
                          </span>
                        </td>

                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-0.5">
                            {item.batas_retur ? (
                              <StatusReturBadge
                                status={item.status_retur}
                                sisaHari={effectiveSisaHariRetur}
                                batasRetur={item.batas_retur}
                              />
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                <Clock className="w-3 h-3 text-amber-500" />
                                {item.sisa_hari_exp === null || item.sisa_hari_exp === undefined
                                  ? 'Tanpa ED'
                                  : item.sisa_hari_exp <= 0
                                    ? 'Sudah ED'
                                    : `${item.sisa_hari_exp} Hari Lagi`}
                              </span>
                            )}
                            <span className="text-[10.5px] text-slate-500 tabular-nums">
                              ED: {item.tanggal_kedaluwarsa || 'Tanpa ED'}
                            </span>
                          </div>
                        </td>

                        <td className="py-2.5 px-2 text-right whitespace-nowrap tabular-nums">
                          <span className="font-black text-slate-900 block text-[11.5px]">
                            {item.jumlah_saat_ini}
                          </span>
                          <span className="text-[10px] text-slate-500">unit</span>
                        </td>

                        <td className="py-2.5 px-2 text-right whitespace-nowrap tabular-nums">
                          <span
                            className={`font-black text-[11.5px] block ${
                              isOverdue ? 'text-rose-600' : 'text-slate-900'
                            }`}
                          >
                            {formatRupiah(item.nilai_total)}
                          </span>
                        </td>

                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          {item.status_retur === 'lewat_batas' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                              {isExpiredEd ? 'Perlu Dibuang' : 'Prioritas Jual'}
                            </span>
                          ) : (
                            <StatusRisikoBadge
                              status={item.status_risiko}
                              skor={item.skor_risiko}
                              keterangan={item.keterangan}
                            />
                          )}
                        </td>

                        <td className="py-2.5 pl-1.5 pr-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            {item.status_retur === 'lewat_batas' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setActionModal({
                                    isOpen: true,
                                    mode: isExpiredEd ? 'dibuang' : 'prioritas_jual',
                                    batch: item,
                                  })
                                }
                                className={`h-7 px-2 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 text-white transition cursor-pointer ${
                                  isExpiredEd
                                    ? 'bg-rose-600 hover:bg-rose-700'
                                    : 'bg-amber-600 hover:bg-amber-700'
                                }`}
                              >
                                {isExpiredEd ? (
                                  <Trash2 className="w-3 h-3" />
                                ) : (
                                  <Tag className="w-3 h-3" />
                                )}
                                <span>{isExpiredEd ? 'Catat Dibuang' : 'Prioritas Jual'}</span>
                              </button>
                            ) : (
                              <>
                                {item.status_retur === 'bisa_diretur' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActionModal({
                                          isOpen: true,
                                          mode: 'retur',
                                          batch: item,
                                        })
                                      }
                                      className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold transition cursor-pointer"
                                    >
                                      Retur
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenSingleBap(item)}
                                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 transition"
                                      title="Buat Berita Acara Retur"
                                      aria-label={`Buat Berita Acara Retur untuk ${item.nama_obat}`}
                                    >
                                      <FileText className="w-3.5 h-3.5 text-emerald-600" />
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToPenyesuaian && onNavigateToPenyesuaian(item)
                              }
                              className="btn-outline h-7 px-2 text-[10.5px] font-bold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50"
                              title="Lakukan Cek Fisik Rak & Stock Opname"
                            >
                              Cek Rak
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="p-3 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-500">
            <span>
              Menampilkan <strong>{filteredAndSortedList.length}</strong> batch obat
            </span>
            <span>SIMAAF Apotek Asahan Farma • Pengawasan Retur &amp; FEFO</span>
          </div>
        </div>
      )}

      {/* Bar Ringkas Buka/Tutup Semua Dropdown Kartu di Mobile */}
      {filteredAndSortedList.length > 0 && (
        <div
          className={`${
            viewMode === 'cards' ? 'flex' : 'flex md:hidden'
          } items-center justify-between px-1 text-[11px] text-slate-500`}
        >
          <span>
            <strong className="text-slate-800">{filteredAndSortedList.length}</strong> batch prioritas
          </span>
          <button
            type="button"
            onClick={() => {
              const allExpanded = filteredAndSortedList.every((it) => expandedCards[it.id]);
              if (allExpanded) {
                setExpandedCards({});
              } else {
                const next = {};
                filteredAndSortedList.forEach((it) => {
                  next[it.id] = true;
                });
                setExpandedCards(next);
              }
            }}
            className="font-bold text-emerald-600 hover:text-emerald-800 inline-flex items-center gap-1"
          >
            <span>
              {filteredAndSortedList.every((it) => expandedCards[it.id])
                ? 'Ringkas Semua'
                : 'Buka Semua Detail'}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                filteredAndSortedList.every((it) => expandedCards[it.id]) ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      )}

      {/* Tampilan Kartu Ringkas + Dropdown Detail: Selalu tampil di Mobile (< md), dan tampil di Desktop saat viewMode === 'cards' */}
      <div
        className={`${
          viewMode === 'cards' ? 'grid' : 'grid md:hidden'
        } grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5`}
      >
        {filteredAndSortedList.length === 0 ? (
          <div className="col-span-full bg-white rounded-2xl border border-slate-200/80 py-10 text-center text-xs text-slate-400">
            Tidak ada batch yang cocok dengan filter saat ini.
          </div>
        ) : (
          filteredAndSortedList.map((item) => {
            const pbfMeta = distributors.find(
              (d) =>
                String(d.id) === String(item.distributor_id) ||
                d.nama === item.nama_distributor
            );
            const waText = `Halo ${pbfMeta?.kontak || 'Tim Retur'} (${item.nama_distributor}), kami dari ${
              apotekProfile?.nama_apotek || 'Apotek Asahan Farma'
            } ingin mengajukan retur ${item.nama_obat} (Batch ${item.nomor_batch}, ${
              item.jumlah_saat_ini
            } unit, batas retur ${item.batas_retur || '-'}). Mohon arahan penjemputannya. Terima kasih.`;
            const waUrl =
              item.status_retur === 'bisa_diretur'
                ? buildWhatsAppUrl(pbfMeta?.telepon, waText)
                : null;
            const isExpanded = Boolean(expandedCards[item.id]);
            const sisaHariExpCard = hitungSelisihHari(item.tanggal_kedaluwarsa, data.tanggal_acuan);
            const isExpiredEd = sisaHariExpCard !== null && sisaHariExpCard <= 0;
            const effectiveSisaHariRetur =
              item.sisa_hari_retur ??
              (item.batas_retur ? hitungSelisihHari(item.batas_retur, data.tanggal_acuan) : null);

            return (
              <div
                key={item.id}
                className={`bg-white rounded-2xl border p-3 shadow-xs transition-all space-y-2 ${
                  selectedBatchIds.includes(item.id)
                    ? 'border-emerald-400 ring-2 ring-emerald-500/20 bg-emerald-50/20'
                    : 'border-slate-200/85 hover:border-slate-300'
                }`}
              >
                {/* Ringkasan utama */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleSelectOne(item.id)}
                      className="w-8 h-8 min-w-[32px] flex items-center justify-center text-slate-400 hover:text-emerald-600 transition -ml-1 -mt-0.5 shrink-0"
                      title={selectedBatchIds.includes(item.id) ? 'Batalkan pilihan' : 'Pilih batch'}
                      aria-label={`Pilih batch ${item.nomor_batch}`}
                    >
                      {selectedBatchIds.includes(item.id) ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <h4 className="text-[13px] font-bold text-slate-900 line-clamp-1">
                        {item.nama_obat}
                      </h4>
                      <p className="text-[10.5px] text-slate-500 font-medium truncate mt-0.5">
                        <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded mr-1.5">
                          {item.nomor_batch}
                        </span>
                        <span>{item.jumlah_saat_ini} unit</span>
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-black text-slate-950 block tabular-nums">
                      {formatRupiah(item.nilai_total)}
                    </span>
                    <span className="text-[10.5px] font-bold text-rose-600 tabular-nums">
                      {item.batas_retur ? `Retur ${item.batas_retur}` : `ED ${item.tanggal_kedaluwarsa || '-'}`}
                    </span>
                  </div>
                </div>

                {/* Status Penting + Tombol Cepat & Toggle Dropdown Detail */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-1 flex-wrap min-w-0">
                    <StatusReturBadge
                      status={item.status_retur}
                      sisaHari={effectiveSisaHariRetur}
                      batasRetur={item.batas_retur}
                    />
                    {item.prioritas_jual && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        Prioritas Jual
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.status_retur === 'lewat_batas' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setActionModal({
                            isOpen: true,
                            mode: isExpiredEd ? 'dibuang' : 'prioritas_jual',
                            batch: item,
                          })
                        }
                        className={`h-8 px-2.5 rounded-lg text-white text-[11px] font-bold inline-flex items-center gap-1 transition ${
                          isExpiredEd
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-amber-600 hover:bg-amber-700'
                        }`}
                      >
                        {isExpiredEd ? (
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Tag className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{isExpiredEd ? 'Catat Dibuang' : 'Prioritas Jual'}</span>
                      </button>
                    ) : (
                      item.status_retur === 'bisa_diretur' && (
                        <button
                          type="button"
                          onClick={() => handleOpenSingleBap(item)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-200 text-slate-700 hover:text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1 transition"
                          title="Berita Acara Pengembalian"
                          aria-label={`Berita Acara Retur untuk ${item.nama_obat}`}
                        >
                          <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>BAP</span>
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      data-testid={`retur-dropdown-${item.id}`}
                      onClick={() =>
                        setExpandedCards((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                      aria-expanded={isExpanded}
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 transition ${
                        isExpanded
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>{isExpanded ? 'Tutup' : 'Detail'}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Area Dropdown Detail Tambahan & Aksi Lengkap */}
                {isExpanded && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px] space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400 shrink-0">Distributor:</span>
                        <span className="font-bold text-slate-800 truncate">{item.nama_distributor}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Tgl Kedaluwarsa:</span>
                        <span className="font-semibold text-slate-700">
                          {item.tanggal_kedaluwarsa || 'Tanpa ED'}
                        </span>
                      </div>
                      {item.status_retur !== 'lewat_batas' && (
                        <div className="flex items-center justify-between pt-0.5">
                          <span className="text-slate-400">Tingkat Risiko:</span>
                          <StatusRisikoBadge status={item.status_risiko} skor={item.skor_risiko} keterangan={item.keterangan} />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {item.status_retur === 'lewat_batas' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setActionModal({
                              isOpen: true,
                              mode: isExpiredEd ? 'dibuang' : 'prioritas_jual',
                              batch: item,
                            })
                          }
                          className={`h-10 px-2.5 rounded-xl text-white text-xs font-bold flex-1 flex items-center justify-center gap-1 transition ${
                            isExpiredEd
                              ? 'bg-rose-600 hover:bg-rose-700'
                              : 'bg-amber-600 hover:bg-amber-700'
                          }`}
                        >
                          {isExpiredEd ? (
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Tag className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{isExpiredEd ? 'Catat Dibuang' : 'Prioritas Jual'}</span>
                        </button>
                      ) : (
                        item.status_retur === 'bisa_diretur' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setActionModal({
                                  isOpen: true,
                                  mode: 'retur',
                                  batch: item,
                                })
                              }
                              className="btn-primary h-10 px-2.5 text-xs font-bold flex-1 flex items-center justify-center gap-1"
                            >
                              <span>Catat Retur</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenSingleBap(item)}
                              className="btn-outline h-10 px-2.5 text-xs font-bold text-slate-700 flex items-center justify-center gap-1"
                            >
                              <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>BAP</span>
                            </button>
                          </>
                        )
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-10 w-10 shrink-0 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-700 flex items-center justify-center transition"
                          title={`Hubungi PIC PBF (${pbfMeta?.kontak || pbfMeta?.telepon})`}
                          aria-label={`Hubungi PBF ${item.nama_distributor}`}
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigateToPenyesuaian && onNavigateToPenyesuaian(item)}
                        className="btn-outline h-10 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-50 flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <span>Cek Rak</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <BeritaAcaraModal
        isOpen={bapModalData.isOpen}
        batches={bapModalData.batches}
        apotekProfile={apotekProfile}
        onClose={() => setBapModalData({ isOpen: false, batches: [] })}
        onConfirmRetur={handleConfirmReturFromBap}
      />

      <BatchActionModal
        isOpen={actionModal.isOpen}
        mode={actionModal.mode}
        batch={actionModal.batch}
        petugasNama={user?.nama || 'Petugas Apotek'}
        onClose={() => setActionModal({ isOpen: false, mode: 'retur', batch: null })}
        onSuccess={handleActionComplete}
        onOpenBap={handleOpenSingleBap}
      />
    </div>
  );
}
