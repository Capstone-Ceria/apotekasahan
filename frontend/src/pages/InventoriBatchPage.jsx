import React, { useState, useEffect, useRef, useMemo } from 'react';
import { api, USE_MOCK, hitungSelisihHari, isBatchActive } from '../services/api';
import { useCacheRefresh } from '../hooks/useCacheRefresh';
import { useAuth } from '../context/AuthContext';
import { StatusReturBadge, StatusRisikoBadge } from '../components/common/StatusBadge';
import { BatchActionModal } from '../components/retur/BatchActionModal';
import { BeritaAcaraModal } from '../components/retur/BeritaAcaraModal';
import { FilterBatchModal, CreateFolderModal } from '../components/inventori/InventoriModals';
import { ProductBatchDetail } from '../components/inventori/ProductBatchDetail';
import { exportToExcelCsv, parseUploadedDocument, matchDistributorId } from '../utils/fileTools';
import { formatRupiah } from '../utils/formatters';
import {
  DEFAULT_RACK_FOLDERS,
  FOLDER_TONE_STYLES,
  resolveBatchFolder,
  groupBatchesIntoProducts,
} from '../utils/inventoryGrouping';
import {
  Boxes,
  Search,
  Download,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
  Folder,
  FolderOpen,
  FolderPlus,
  ArrowLeft,
  ChevronRight,
  Plus,
  X,
} from 'lucide-react';

export function InventoriBatchPage({
  onSelectBatchForAdjustment,
  onNavigateToFaktur,
  onDataChanged,
  initialSearch = '',
  onClearInitialSearch,
}) {
  const { user, isAdmin } = useAuth();
  const [allBatches, setAllBatches] = useState([]);
  const [distributors, setDistributors] = useState([]);
  const [obatList, setObatList] = useState([]);
  const [kategoriConfig, setKategoriConfig] = useState([]);
  const [tanggalAcuan, setTanggalAcuan] = useState('2026-10-31');
  const [settings, setSettings] = useState({
    stok_minimum_default: 10,
    batas_kedaluwarsa_warning_hari: 90,
    batas_retur_warning_hari: 30,
  });
  const [apotekProfile, setApotekProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState(null);
  const [actionModal, setActionModal] = useState({ isOpen: false, mode: 'retur', batch: null });
  const [bapModalData, setBapModalData] = useState({ isOpen: false, batches: [] });
  const fileImportRef = useRef(null);

  // State pencarian, filter modal, & navigasi 3 tingkat (Folder -> Obat -> Detail Batch)
  const [search, setSearch] = useState(initialSearch || '');
  const [distributorFilter, setDistributorFilter] = useState('');
  const [risikoFilter, setRisikoFilter] = useState('semua');
  const [returFilter, setReturFilter] = useState('semua');
  const [kategoriFilter, setKategoriFilter] = useState('semua');
  const [showFilterModal, setShowFilterModal] = useState(false);

  const [groupMode, setGroupMode] = useState(
    () => localStorage.getItem('simaaf_stok_groupby') || 'kategori'
  );
  const [activeFolderId, setActiveFolderId] = useState(null);
  const [selectedProductKey, setSelectedProductKey] = useState(null);
  const [searchResultLayout, setSearchResultLayout] = useState('flat');

  const [rackFolders, setRackFolders] = useState(DEFAULT_RACK_FOLDERS);
  const [batchFolderMap, setBatchFolderMap] = useState({});
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderTone, setNewFolderTone] = useState('emerald');

  const loadData = async ({ senyap = false } = {}) => {
    if (!senyap) setLoading(true);
    try {
      const [batchRes, distRes, oList, sData, prof, rackCfg, katList] = await Promise.all([
        api.getBatches(),
        api.getDistributors(),
        api.getObatList(),
        api.getSettings(),
        api.getProfile(),
        api.getRackConfig().catch(() => null),
        api.getKategoriList().catch(() => []),
      ]);
      setAllBatches(batchRes.data || []);
      if (batchRes.tanggal_acuan || sData?.tanggal_acuan) {
        setTanggalAcuan(sData?.tanggal_acuan || batchRes.tanggal_acuan);
      }
      if (sData) setSettings(sData);
      setApotekProfile(prof || null);
      setDistributors(distRes || []);
      setObatList(oList || []);
      setKategoriConfig(Array.isArray(katList) ? katList : []);
      if (rackCfg) {
        if (Array.isArray(rackCfg.folders) && rackCfg.folders.length > 0) {
          setRackFolders(rackCfg.folders);
        }
        if (rackCfg.batch_map && typeof rackCfg.batch_map === 'object') {
          setBatchFolderMap(rackCfg.batch_map);
        }
      }
    } catch (err) {
      console.error('Gagal mengambil data inventori:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleActionSuccess = async (msg) => {
    setImportNotice({ type: 'success', text: msg });
    await loadData();
    if (onDataChanged) onDataChanged();
  };

  const handleConfirmReturFromBap = async (batchesToReturn, catatan) => {
    const payload = batchesToReturn.map((b) => ({
      batchId: b.id,
      jumlahRetur: b.jumlah_saat_ini ?? b.stok,
    }));
    const res = await api.catatReturBatch(payload, catatan, user?.nama || 'Petugas Apotek');
    setBapModalData({ isOpen: false, batches: [] });
    await handleActionSuccess(`Retur ${res.count} batch berhasil dicatat dan stok diperbarui.`);
  };

  useEffect(() => {
    loadData();
  }, []);

  useCacheRefresh(() => loadData({ senyap: true }), [
    '/batches',
    '/obat',
    '/distributor',
    '/pengaturan',
  ]);

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
      setActiveFolderId(null);
      setSelectedProductKey(null);
    }
  }, [initialSearch]);

  const handleGroupModeChange = (mode) => {
    setGroupMode(mode);
    setActiveFolderId(null);
    setSelectedProductKey(null);
    try {
      localStorage.setItem('simaaf_stok_groupby', mode);
    } catch {
      // abaikan
    }
  };

  const handleResetFilter = () => {
    setSearch('');
    setDistributorFilter('');
    setRisikoFilter('semua');
    setReturFilter('semua');
    setKategoriFilter('semua');
    if (onClearInitialSearch) onClearInitialSearch();
  };

  const activeFilterCount =
    (distributorFilter ? 1 : 0) +
    (risikoFilter !== 'semua' ? 1 : 0) +
    (returFilter !== 'semua' ? 1 : 0) +
    (kategoriFilter !== 'semua' ? 1 : 0);

  const isDeepFiltering = search.trim() !== '' || activeFilterCount > 0;

  const obatMap = useMemo(() => {
    const map = new Map();
    obatList.forEach((o) => map.set(String(o.id), o));
    return map;
  }, [obatList]);

  const kategoriMinMap = useMemo(() => {
    const map = new Map();
    kategoriConfig.forEach((k) => {
      if (k?.nama && Number(k.stok_minimum) > 0) {
        map.set(String(k.nama).toLowerCase(), Number(k.stok_minimum));
      }
    });
    return map;
  }, [kategoriConfig]);

  const activeStokPerObat = useMemo(() => {
    const map = new Map();
    allBatches.forEach((b) => {
      if (!isBatchActive(b)) return;
      const key = b.obat_id ? `id:${b.obat_id}` : `nama:${(b.nama_obat || '').toLowerCase()}`;
      map.set(key, (map.get(key) || 0) + (Number(b.jumlah_saat_ini) || 0));
    });
    return map;
  }, [allBatches]);

  // Menyaring seluruh batch di semua folder secara instan
  const filteredBatches = useMemo(() => {
    let list = allBatches;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (b) =>
          (b.nama_obat || '').toLowerCase().includes(q) ||
          (b.nomor_batch || '').toLowerCase().includes(q) ||
          (b.nama_distributor || '').toLowerCase().includes(q)
      );
    }
    if (distributorFilter) {
      list = list.filter((b) => String(b.distributor_id) === String(distributorFilter));
    }
    if (risikoFilter !== 'semua') {
      list = list.filter((b) => {
        if (risikoFilter === 'tinggi' && b.status_retur === 'lewat_batas') return false;
        return b.status_risiko === risikoFilter;
      });
    }
    if (returFilter !== 'semua') {
      list = list.filter((b) => b.status_retur === returFilter);
    }
    if (kategoriFilter !== 'semua') {
      list = list.filter((b) => {
        if (!isBatchActive(b)) return false;
        if (kategoriFilter === 'bisa_diretur') return b.status_retur === 'bisa_diretur';
        if (kategoriFilter === 'lewat_batas') return b.status_retur === 'lewat_batas';
        if (kategoriFilter === 'dekat_ed') {
          const days = hitungSelisihHari(b.tanggal_kedaluwarsa, tanggalAcuan);
          return days !== null && days <= (settings?.batas_kedaluwarsa_warning_hari || 90);
        }
        if (kategoriFilter === 'stok_tipis') {
          const key = b.obat_id ? `id:${b.obat_id}` : `nama:${(b.nama_obat || '').toLowerCase()}`;
          const totalObatStok = activeStokPerObat.get(key) ?? (b.jumlah_saat_ini ?? 0);
          const katName = String(b.kategori || obatMap.get(String(b.obat_id))?.kategori || '').toLowerCase();
          const minFromKat = katName ? kategoriMinMap.get(katName) : null;
          const minStok =
            Number(b.stok_minimum) > 0
              ? Number(b.stok_minimum)
              : minFromKat || settings?.stok_minimum_default || 10;
          return totalObatStok <= minStok;
        }
        return true;
      });
    }
    return list;
  }, [
    allBatches,
    search,
    distributorFilter,
    risikoFilter,
    returFilter,
    kategoriFilter,
    tanggalAcuan,
    settings,
    activeStokPerObat,
    obatMap,
    kategoriMinMap,
  ]);

  const batchesWithFolderMeta = useMemo(
    () =>
      filteredBatches.map((b) => {
        const meta = resolveBatchFolder(b, groupMode, obatMap, rackFolders, batchFolderMap);
        return { ...b, _folderId: meta.id, _folderName: meta.name };
      }),
    [filteredBatches, groupMode, obatMap, rackFolders, batchFolderMap]
  );

  // Membentuk folder ringkas dengan hitungan produk unik + total batch
  const folderSummaries = useMemo(() => {
    const folderMap = new Map();

    if (groupMode === 'rak' && !isDeepFiltering) {
      rackFolders.forEach((rf) => {
        folderMap.set(rf.id, {
          id: rf.id,
          name: rf.name,
          tone: rf.tone || 'blue',
          items: [],
          productKeys: new Set(),
          totalNilai: 0,
          totalUnit: 0,
          highRiskCount: 0,
          expiredReturCount: 0,
        });
      });
    }

    batchesWithFolderMeta.forEach((b) => {
      const fid = b._folderId;
      const meta = resolveBatchFolder(b, groupMode, obatMap, rackFolders, batchFolderMap);
      if (!folderMap.has(fid)) {
        folderMap.set(fid, {
          id: fid,
          name: meta.name,
          tone: meta.tone || 'blue',
          items: [],
          productKeys: new Set(),
          totalNilai: 0,
          totalUnit: 0,
          highRiskCount: 0,
          expiredReturCount: 0,
        });
      }
      const entry = folderMap.get(fid);
      entry.items.push(b);
      entry.productKeys.add(b.obat_id ? `obat:${b.obat_id}` : `nama:${(b.nama_obat || '').toLowerCase()}`);
      entry.totalNilai += b.nilai_total || 0;
      entry.totalUnit += b.jumlah_saat_ini || 0;
      if (b.status_risiko === 'tinggi' && b.status_retur !== 'lewat_batas') entry.highRiskCount += 1;
      if (b.status_retur === 'lewat_batas') entry.expiredReturCount += 1;
    });

    return Array.from(folderMap.values())
      .map((f) => ({ ...f, productCount: f.productKeys.size }))
      .sort((a, b) => {
        if (b.expiredReturCount !== a.expiredReturCount) return b.expiredReturCount - a.expiredReturCount;
        if (b.highRiskCount !== a.highRiskCount) return b.highRiskCount - a.highRiskCount;
        return b.items.length - a.items.length;
      });
  }, [batchesWithFolderMeta, groupMode, obatMap, rackFolders, batchFolderMap, isDeepFiltering]);

  const activeFolder = useMemo(
    () => folderSummaries.find((f) => f.id === activeFolderId) || null,
    [folderSummaries, activeFolderId]
  );

  // Semua produk dari seluruh batch atau folder aktif (untuk drill-down Level 2 & 3)
  const allProducts = useMemo(
    () => groupBatchesIntoProducts(batchesWithFolderMeta),
    [batchesWithFolderMeta]
  );

  const folderProducts = useMemo(
    () => (activeFolder ? groupBatchesIntoProducts(activeFolder.items) : []),
    [activeFolder]
  );

  const selectedProduct = useMemo(() => {
    if (!selectedProductKey) return null;
    const pool = activeFolder && !isDeepFiltering ? folderProducts : allProducts;
    return pool.find((p) => p.key === selectedProductKey) || null;
  }, [selectedProductKey, activeFolder, isDeepFiltering, folderProducts, allProducts]);

  // Dipisah agar angka "aktif" sama dengan kartu Nilai Persediaan Aktif di Dashboard,
  // sementara stok yang sudah lewat ED tetap terlihat terpisah.
  const { nilaiAktif, nilaiSudahEd } = useMemo(
    () =>
      allBatches.reduce(
        (acc, b) => {
          const nilai = b.nilai_total || 0;
          if (b.sudah_kedaluwarsa) acc.nilaiSudahEd += nilai;
          else acc.nilaiAktif += nilai;
          return acc;
        },
        { nilaiAktif: 0, nilaiSudahEd: 0 }
      ),
    [allBatches]
  );

  const handleMoveBatchToRack = async (batchId, folderId) => {
    const prev = batchFolderMap;
    const next = { ...batchFolderMap, [String(batchId)]: folderId };
    setBatchFolderMap(next);
    try {
      await api.saveRackConfig({ folders: rackFolders, batch_map: next });
    } catch (err) {
      setBatchFolderMap(prev);
      setImportNotice({
        type: 'error',
        text: err?.message || 'Gagal menyimpan pemetaan rak ke server.',
      });
    }
  };

  const handleCreateCustomFolder = async (e) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const item = {
      id: `rak-${Date.now()}`,
      name: newFolderName.trim(),
      tone: newFolderTone,
    };
    const prev = rackFolders;
    const next = [...rackFolders, item];
    setRackFolders(next);
    setGroupMode('rak');
    setActiveFolderId(null);
    setSelectedProductKey(null);
    setNewFolderName('');
    setShowCreateFolderModal(false);
    try {
      await api.saveRackConfig({ folders: next, batch_map: batchFolderMap });
      setImportNotice({ type: 'success', text: `Folder rak "${item.name}" berhasil dibuat.` });
    } catch (err) {
      setRackFolders(prev);
      setImportNotice({
        type: 'error',
        text: err?.message || 'Gagal menyimpan folder rak ke server.',
      });
    }
  };

  const handleExportExcel = () => {
    const source = activeFolder && !isDeepFiltering ? activeFolder.items : filteredBatches;
    if (source.length === 0) return;
    const headers = [
      'Folder',
      'Nama Obat',
      'Nomor Batch',
      'Distributor PBF',
      'Tgl Kedaluwarsa',
      'Batas Retur',
      'Stok Saat Ini',
      'Nilai Total (Rp)',
      'Status Retur',
    ];
    const rows = source.map((b) => [
      b._folderName || resolveBatchFolder(b, groupMode, obatMap, rackFolders, batchFolderMap).name,
      b.nama_obat,
      b.nomor_batch,
      b.nama_distributor || '-',
      b.tanggal_kedaluwarsa || '-',
      b.batas_retur || '-',
      b.jumlah_saat_ini ?? 0,
      b.nilai_total ?? 0,
      b.status_retur || '-',
    ]);
    exportToExcelCsv(
      `persediaan_batch_simaaf_${new Date().toISOString().split('T')[0]}.csv`,
      headers,
      rows
    );
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportNotice(null);
    try {
      const parsed = await parseUploadedDocument(file, obatList, distributors);
      const parsedItems = parsed.data?.items || [];
      if (parsedItems.length === 0) {
        setImportNotice({ type: 'error', text: 'Tidak ada baris batch yang dibaca.' });
        return;
      }
      // Impor di sini langsung tersimpan tanpa tabel koreksi, jadi tolak bila ada kolom yang tidak terbaca
      const barisKurang = parsedItems.findIndex((it) => {
        const harga = String(it.harga_beli_satuan ?? '').trim();
        return (
          (!it.obat_id && !String(it.nama_obat || '').trim()) ||
          !String(it.nomor_batch || '').trim() ||
          !it.tanggal_kedaluwarsa ||
          !(Number(it.jumlah) > 0) ||
          harga === '' ||
          !(Number(harga) >= 0)
        );
      });
      if (barisKurang !== -1) {
        setImportNotice({
          type: 'error',
          text: `Baris ke-${barisKurang + 1} belum lengkap (nama obat, nomor batch, tanggal kedaluwarsa, jumlah, atau harga). Tidak ada yang disimpan; perbaiki berkas atau impor lewat halaman Input Faktur.`,
        });
        return;
      }
      // PBF per baris (kolom "Distributor (PBF)"), lalu PBF tingkat berkas. Tidak ditebak ke PBF pertama.
      const distBerkas = distributors.some((d) => String(d.id) === String(parsed.data?.distributor_id))
        ? parsed.data.distributor_id
        : '';
      const distPerBaris = parsedItems.map(
        (it) => matchDistributorId(it.nama_distributor_raw, distributors) || distBerkas
      );
      const tanpaPbf = distPerBaris.findIndex((id) => !id);
      if (tanpaPbf !== -1) {
        setImportNotice({
          type: 'error',
          text: `Baris ke-${tanpaPbf + 1}: Distributor (PBF) tidak dikenali. Isi kolom "Distributor (PBF)" di berkas (lihat Template), atau impor lewat halaman Input Faktur. Tidak ada yang disimpan.`,
        });
        return;
      }
      const payload = parsedItems.map((it, idx) => ({
        ...it,
        distributor_id: distPerBaris[idx],
        tanggal_masuk: tanggalAcuan || new Date().toISOString().split('T')[0],
        keterangan: `Impor massal (${file.name})`,
      }));
      await api.simpanBatchList(payload);
      setImportNotice({
        type: 'success',
        text: `Berhasil mengimpor ${payload.length} batch dari "${file.name}".`,
      });
      await loadData();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setImportNotice({ type: 'error', text: err.message || 'Gagal mengimpor data berkas.' });
    } finally {
      setImporting(false);
      if (fileImportRef.current) fileImportRef.current.value = '';
    }
  };

  const groupModes = [
    { id: 'kategori', label: 'Kategori Obat' },
    { id: 'pbf', label: 'Distributor PBF' },
    { id: 'status', label: 'Kondisi Retur' },
    { id: 'abjad', label: 'Abjad A–Z' },
    { id: 'rak', label: 'Folder Rak' },
    { id: 'flat', label: 'Semua Produk' },
  ];

  // Merender daftar produk ringkas (Level 2 atau hasil filter lintas folder)
  const renderProductCollection = (products, { showFolderBadge = false } = {}) => {
    if (products.length === 0) {
      return (
        <div className="py-12 text-center text-xs text-slate-400">
          Tidak ada obat yang cocok dengan kriteria saat ini.
        </div>
      );
    }

    return (
      <>
        <div className="block md:hidden divide-y divide-slate-100">
          {products.map((prod) => {
            const leadBatch = prod.batches[0];
            return (
              <button
                key={prod.key}
                type="button"
                data-testid={`product-row-${prod.key}`}
                onClick={() => setSelectedProductKey(prod.key)}
                className="w-full p-3.5 text-left hover:bg-slate-50 active:bg-slate-100/60 transition space-y-2 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {showFolderBadge && prod.folderName && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold mb-1">
                        <Folder className="w-2.5 h-2.5 text-emerald-600" />
                        <span className="truncate max-w-[180px]">{prod.folderName}</span>
                      </span>
                    )}
                    <h3 className="text-sm font-extrabold text-slate-900 leading-snug truncate">
                      {prod.nama_obat}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      <span className="font-semibold text-emerald-700">
                        {prod.batches.length} batch
                      </span>{' '}
                      • ED terdekat {prod.earliestEd}
                    </p>
                  </div>

                  <div className="text-right shrink-0 flex items-center gap-2">
                    <div>
                      <span className="text-xs font-extrabold text-slate-950 tabular-nums block">
                        {formatRupiah(prod.totalNilai)}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                        {prod.totalStok} unit
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </div>
                </div>

                {leadBatch && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <StatusReturBadge
                      status={leadBatch.status_retur}
                      sisaHari={hitungSelisihHari(leadBatch.batas_retur, tanggalAcuan)}
                      batasRetur={leadBatch.batas_retur}
                    />
                    {leadBatch.status_retur !== 'lewat_batas' && (
                      <StatusRisikoBadge status={leadBatch.status_risiko} skor={leadBatch.skor_risiko} keterangan={leadBatch.keterangan} />
                    )}
                    {leadBatch.prioritas_jual && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        Prioritas Jual
                      </span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto hidden md:block">
          <table className="w-full text-left text-[11.5px] border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[10.5px]">
                <th className="py-2.5 pl-3 pr-2">Nama Obat</th>
                <th className="py-2.5 px-2 hidden xl:table-cell">Distributor / Batch FEFO</th>
                <th className="py-2.5 px-2">Tenggat Terdekat</th>
                <th className="py-2.5 px-2 text-right">Stok &amp; Nilai</th>
                <th className="py-2.5 px-2">Status</th>
                <th className="py-2.5 pl-2 pr-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((prod) => {
                const leadBatch = prod.batches[0];
                return (
                  <tr
                    key={prod.key}
                    onClick={() => setSelectedProductKey(prod.key)}
                    className="hover:bg-emerald-50/35 transition cursor-pointer"
                  >
                    <td className="py-2.5 pl-3 pr-2 min-w-[140px] max-w-[185px]">
                      <p className="font-extrabold text-slate-900 leading-tight">{prod.nama_obat}</p>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span className="text-[10.5px] font-bold text-emerald-700">
                          {prod.batches.length} batch terdaftar
                        </span>
                        {showFolderBadge && prod.folderName && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                            <Folder className="w-2.5 h-2.5 text-emerald-600" />
                            {prod.folderName}
                          </span>
                        )}
                      </div>
                      {leadBatch && (
                        <p className="xl:hidden text-[10px] text-slate-500 truncate mt-0.5" title={leadBatch.nama_distributor}>
                          {leadBatch.nama_distributor} • {leadBatch.nomor_batch}
                        </p>
                      )}
                    </td>

                    <td className="py-2.5 px-2 max-w-[155px] hidden xl:table-cell">
                      {leadBatch && (
                        <>
                          <p className="text-slate-700 font-medium truncate text-[11px]" title={leadBatch.nama_distributor}>
                            {leadBatch.nama_distributor}
                          </p>
                          <span className="font-mono text-[10.5px] text-slate-500">
                            FEFO: {leadBatch.nomor_batch}
                          </span>
                        </>
                      )}
                    </td>

                    <td className="py-2.5 px-2 whitespace-nowrap tabular-nums">
                      <span className="font-semibold text-slate-800 block text-[10.5px]">
                        {leadBatch?.batas_retur ? `Retur: ${leadBatch.batas_retur}` : 'Tanpa Retur'}
                      </span>
                      <span className="text-[10.5px] text-slate-500">ED: {prod.earliestEd}</span>
                    </td>

                    <td className="py-2.5 px-2 text-right whitespace-nowrap tabular-nums">
                      <span className="font-extrabold text-slate-950 block text-[11.5px]">
                        {formatRupiah(prod.totalNilai)}
                      </span>
                      <span className="text-[10.5px] font-semibold text-emerald-700">
                        {prod.totalStok} unit
                      </span>
                    </td>

                    <td className="py-2.5 px-2 whitespace-nowrap">
                      {leadBatch && (
                        <div className="flex items-center gap-1 flex-wrap">
                          <StatusReturBadge
                            status={leadBatch.status_retur}
                            sisaHari={hitungSelisihHari(leadBatch.batas_retur, tanggalAcuan)}
                            batasRetur={leadBatch.batas_retur}
                          />
                          {leadBatch.status_retur !== 'lewat_batas' && (
                            <StatusRisikoBadge
                              status={leadBatch.status_risiko}
                              skor={leadBatch.skor_risiko}
                              keterangan={leadBatch.keterangan}
                            />
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-600 hover:text-white text-slate-700 text-[10.5px] font-bold transition">
                        <span>Buka Batch</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>
    );
  };

  return (
    <>
      {selectedProduct ? (
        <ProductBatchDetail
          selectedProduct={selectedProduct}
          onBack={() => setSelectedProductKey(null)}
          onNavigateToFaktur={onNavigateToFaktur}
          importNotice={importNotice}
          tanggalAcuan={tanggalAcuan}
          groupMode={groupMode}
          rackFolders={rackFolders}
          batchFolderMap={batchFolderMap}
          onMoveBatchToRack={handleMoveBatchToRack}
          onSelectBatchForAdjustment={onSelectBatchForAdjustment}
          onOpenActionModal={(mode, batch) => setActionModal({ isOpen: true, mode, batch })}
        />
      ) : (
        <div className="space-y-3">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Boxes className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                  Stok &amp; Folder Obat
                </h2>
                {USE_MOCK && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold shrink-0">
                    Data Simulasi
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 font-medium truncate tabular-nums">
                {allProducts.length} produk • {allBatches.length} batch • {formatRupiah(nilaiAktif)} aktif
                {nilaiSudahEd > 0 && <> · {formatRupiah(nilaiSudahEd)} sudah ED</>}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileImportRef}
              type="file"
              accept=".csv,.tsv,.xlsx,.xls,.docx,.doc,.txt,.json"
              onChange={handleImportFile}
              className="hidden"
            />
            {isAdmin && (
            <button
              type="button"
              onClick={() => setShowCreateFolderModal(true)}
              className="h-9 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 text-emerald-700 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 transition"
              title="Buat Folder Rak Kustom"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Folder</span>
            </button>
            )}
            <button
              type="button"
              onClick={() => fileImportRef.current?.click()}
              disabled={importing}
              className="h-9 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 transition disabled:opacity-60"
              title="Impor Excel atau CSV"
            >
              <UploadCloud className="w-3.5 h-3.5 text-emerald-600" />
              <span className="hidden sm:inline">{importing ? 'Impor...' : 'Impor'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredBatches.length === 0}
              className="h-9 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 transition disabled:opacity-50"
              title="Ekspor ke Excel CSV"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span className="hidden sm:inline">CSV</span>
            </button>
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

        <div className="flex items-center gap-1.5 sm:gap-2 pt-0.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari obat / batch di semua folder..."
              className="w-full text-xs h-10 sm:h-9 pl-9 pr-8 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="w-6 h-6 rounded-full text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center"
                aria-label="Hapus pencarian"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={groupMode}
            onChange={(e) => handleGroupModeChange(e.target.value)}
            aria-label="Kelompokkan folder berdasarkan"
            className="h-10 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-white text-[11px] sm:text-xs font-bold text-slate-700 shrink-0 max-w-[125px] sm:max-w-none"
          >
            {groupModes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="stok-filter-btn"
            onClick={() => setShowFilterModal(true)}
            className={`h-10 sm:h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0 ${
              activeFilterCount > 0
                ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs'
                : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
            }`}
            aria-label="Buka filter lanjutan"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Filter</span>
            {activeFilterCount > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-white text-emerald-700 text-[10px] font-black flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Strip Chip Aktif Mini (Hanya muncul bila ada filter aktif) */}
        {activeFilterCount > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            {distributorFilter && (
              <button
                type="button"
                onClick={() => setDistributorFilter('')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold"
              >
                <span>
                  PBF:{' '}
                  {distributors.find((d) => String(d.id) === String(distributorFilter))?.kode ||
                    'Dipilih'}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
            {risikoFilter !== 'semua' && (
              <button
                type="button"
                onClick={() => setRisikoFilter('semua')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold"
              >
                <span>Risiko: {risikoFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {returFilter !== 'semua' && (
              <button
                type="button"
                onClick={() => setReturFilter('semua')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold"
              >
                <span>Retur: {returFilter.replace('_', ' ')}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {kategoriFilter !== 'semua' && (
              <button
                type="button"
                onClick={() => setKategoriFilter('semua')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-bold"
              >
                <span>
                  Kategori:{' '}
                  {kategoriFilter === 'bisa_diretur'
                    ? 'Bisa Diretur'
                    : kategoriFilter === 'lewat_batas'
                    ? 'Lewat Batas Retur'
                    : kategoriFilter === 'dekat_ed'
                    ? 'Dekat ED'
                    : 'Stok Tipis'}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={handleResetFilter}
              className="text-[11px] font-bold text-slate-500 hover:text-slate-900 px-1.5 py-1"
            >
              Reset semua
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 py-12 text-center text-xs text-slate-400">
          Memuat folder &amp; persediaan obat...
        </div>
      ) : groupMode === 'flat' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          {renderProductCollection(allProducts, { showFolderBadge: false })}
        </div>
      ) : isDeepFiltering ? (
        <div className="space-y-3">
          <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-50/90 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-950 font-semibold">
              <Search className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                Menembus <strong>{folderSummaries.length} folder</strong> - ditemukan{' '}
                <strong>{allProducts.length} produk</strong> ({filteredBatches.length} batch)
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSearchResultLayout('flat')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  searchResultLayout === 'flat'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-600 border border-emerald-200'
                }`}
              >
                Daftar Langsung
              </button>
              <button
                type="button"
                onClick={() => setSearchResultLayout('grouped')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  searchResultLayout === 'grouped'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-600 border border-emerald-200'
                }`}
              >
                Per Folder
              </button>
            </div>
          </div>

          {allProducts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 py-12 text-center text-xs text-slate-400">
              Tidak ada obat yang cocok di seluruh folder.
            </div>
          ) : searchResultLayout === 'grouped' ? (
            <div className="space-y-3">
              {folderSummaries.map((folder) => {
                const iconStyle = FOLDER_TONE_STYLES[folder.tone] || FOLDER_TONE_STYLES.blue;
                const prods = groupBatchesIntoProducts(folder.items);
                return (
                  <section
                    key={folder.id}
                    className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden"
                  >
                    <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${iconStyle}`}
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-xs font-extrabold text-slate-900 truncate">
                          {folder.name} ({prods.length} produk)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          handleResetFilter();
                          setActiveFolderId(folder.id);
                        }}
                        className="text-[11px] font-bold text-emerald-700 hover:underline shrink-0"
                      >
                        Buka Folder →
                      </button>
                    </div>
                    {renderProductCollection(prods, { showFolderBadge: false })}
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              {renderProductCollection(allProducts, { showFolderBadge: true })}
            </div>
          )}
        </div>
      ) : activeFolder ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-testid="folder-back-btn"
                onClick={() => setActiveFolderId(null)}
                className="h-9 px-3 rounded-xl bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs active:scale-95 transition shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Folder</span>
              </button>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-950 truncate flex items-center gap-1.5">
                  <FolderOpen className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">{activeFolder.name}</span>
                </h3>
                <p className="text-[11px] text-slate-500 truncate">
                  {folderProducts.length} produk • {activeFolder.items.length} batch •{' '}
                  <strong className="text-slate-800">{formatRupiah(activeFolder.totalNilai)}</strong>
                </p>
              </div>
            </div>
          </div>

          {renderProductCollection(folderProducts, { showFolderBadge: false })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
          {folderSummaries.map((folder) => {
            const iconStyle = FOLDER_TONE_STYLES[folder.tone] || FOLDER_TONE_STYLES.blue;
            return (
              <button
                key={folder.id}
                type="button"
                data-testid={`stok-folder-${folder.id}`}
                onClick={() => setActiveFolderId(folder.id)}
                className="bg-white rounded-2xl border border-slate-200/90 hover:border-emerald-300 p-3.5 sm:p-4 shadow-2xs hover:shadow-sm transition-all text-left flex flex-col justify-between gap-2.5 active:scale-[0.99] cursor-pointer group"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${iconStyle}`}
                    >
                      <Folder className="w-5 h-5" strokeWidth={2.2} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug line-clamp-1">
                        {folder.name}
                      </h3>
                      <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                        {folder.productCount} produk • {folder.items.length} batch • {folder.totalUnit} unit
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 shrink-0 mt-1" />
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 flex-wrap">
                    {folder.expiredReturCount > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                        {folder.expiredReturCount} lewat batas
                      </span>
                    )}
                    {folder.highRiskCount > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        {folder.highRiskCount} risiko
                      </span>
                    )}
                    {folder.expiredReturCount === 0 && folder.highRiskCount === 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                        {folder.items.length === 0 ? 'Rak kosong' : 'Aman'}
                      </span>
                    )}
                  </div>

                  <span className="text-xs font-extrabold text-slate-950 tabular-nums shrink-0">
                    {formatRupiah(folder.totalNilai)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
        </div>
      )}

      <FilterBatchModal
        isOpen={showFilterModal}
        onClose={() => setShowFilterModal(false)}
        groupModes={groupModes}
        groupMode={groupMode}
        onGroupModeChange={handleGroupModeChange}
        distributors={distributors}
        distributorFilter={distributorFilter}
        onDistributorFilterChange={setDistributorFilter}
        risikoFilter={risikoFilter}
        onRisikoFilterChange={setRisikoFilter}
        kategoriFilter={kategoriFilter}
        onKategoriFilterChange={setKategoriFilter}
        returFilter={returFilter}
        onReturFilterChange={setReturFilter}
        filteredCount={filteredBatches.length}
        onReset={handleResetFilter}
      />

      <CreateFolderModal
        isOpen={showCreateFolderModal}
        onClose={() => setShowCreateFolderModal(false)}
        folderName={newFolderName}
        onFolderNameChange={setNewFolderName}
        folderTone={newFolderTone}
        onFolderToneChange={setNewFolderTone}
        onSubmit={handleCreateCustomFolder}
      />

      <BatchActionModal
        isOpen={actionModal.isOpen}
        mode={actionModal.mode}
        batch={actionModal.batch}
        petugasNama={user?.nama || 'Petugas Apotek'}
        onClose={() => setActionModal({ isOpen: false, mode: 'retur', batch: null })}
        onSuccess={handleActionSuccess}
        onOpenBap={(batchObj) => setBapModalData({ isOpen: true, batches: [batchObj] })}
      />

      <BeritaAcaraModal
        isOpen={bapModalData.isOpen}
        batches={bapModalData.batches}
        apotekProfile={apotekProfile}
        onClose={() => setBapModalData({ isOpen: false, batches: [] })}
        onConfirmRetur={handleConfirmReturFromBap}
      />
    </>
  );
}
