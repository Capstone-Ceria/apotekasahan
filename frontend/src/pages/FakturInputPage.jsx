import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import {
  getAiConfig,
  saveAiConfig,
  parseUploadedDocument,
  downloadTemplateFakturCsv,
  exportToExcelCsv,
} from '../utils/fileTools';
import { AiTokenModal } from '../components/faktur/AiTokenModal';
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Save,
  Image as ImageIcon,
  Camera,
  KeyRound,
  Download,
  FileSpreadsheet,
  Sparkles,
} from 'lucide-react';

// Batas ukuran unggahan faktur (foto/berkas): 5 MB.
const BATAS_UKURAN_BERKAS = 5 * 1024 * 1024;

export function FakturInputPage({ onBatchSaved }) {
  const [distributors, setDistributors] = useState([]);
  const [obatList, setObatList] = useState([]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [extractionInfo, setExtractionInfo] = useState(null);
  const [selectedDistributorId, setSelectedDistributorId] = useState('');
  const [items, setItems] = useState([]);
  const [tanggalMasuk, setTanggalMasuk] = useState('2026-10-31');
  const [catatan, setCatatan] = useState('');
  // true selama tabel berisi data dari tombol "Contoh": data ini bukan faktur asli dan tidak boleh disimpan
  const [isDataContoh, setIsDataContoh] = useState(false);

  const [aiConfig, setAiConfig] = useState(() => getAiConfig());
  const [showAiModal, setShowAiModal] = useState(false);

  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    loadMasters();
  }, []);

  const loadMasters = async () => {
    try {
      const [dList, oList, settings] = await Promise.all([
        api.getDistributors(),
        api.getObatList(),
        api.getSettings().catch(() => null),
      ]);
      setDistributors(dList);
      setObatList(oList);
      // Distributor tidak dipilih otomatis: aturan retur tiap PBF berbeda, jadi user wajib memilih sendiri
      if (settings?.tanggal_acuan) setTanggalMasuk(settings.tanggal_acuan);
    } catch (e) {
      console.error('Gagal memuat master data:', e);
    }
  };

  const handleFileUpload = async (file) => {
    if (!file) return;
    setErrorMsg('');
    setSuccessMsg('');
    if (file.size > BATAS_UKURAN_BERKAS) {
      setErrorMsg('Ukuran berkas melebihi batas maksimal 5MB. Silakan kompres atau pilih foto lain.');
      return;
    }
    setIsProcessing(true);

    try {
      const res = await parseUploadedDocument(file, obatList, distributors);
      setExtractionInfo({
        fileName: file.name,
        metode: res.metode,
        pesan: res.pesan,
      });
      // Hanya ganti pilihan PBF bila berkas menyebut distributor yang dikenali; selain itu biarkan user memilih
      if (distributors.some((d) => String(d.id) === String(res.data?.distributor_id))) {
        setSelectedDistributorId(res.data.distributor_id);
      }
      setItems(Array.isArray(res.data?.items) ? res.data.items : []);
      setIsDataContoh(false);
      setCatatan(res.data?.nomor_faktur ? `Faktur No: ${res.data.nomor_faktur}` : '');
    } catch (e) {
      setErrorMsg(
        e.message || 'Gagal membaca berkas. Silakan gunakan templat CSV atau tambah baris manual.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMuatContohFaktur = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsProcessing(true);
    try {
      const res = await api.ekstrakFakturFoto(null);
      setExtractionInfo({
        fileName: 'Contoh_Faktur_PBF.jpg',
        metode: 'Data Contoh',
        pesan: 'Data contoh untuk demo, tidak bisa disimpan ke inventori.',
      });
      const validDist = distributors.some((d) => String(d.id) === String(res.data.distributor_id));
      setSelectedDistributorId(validDist ? res.data.distributor_id : (distributors[0]?.id || ''));
      setItems(res.data.items);
      setIsDataContoh(true);
      setCatatan(`Faktur: ${res.data.nomor_faktur}`);
    } catch {
      setErrorMsg('Terjadi kendala saat memuat contoh faktur.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveAiToken = (e) => {
    e.preventDefault();
    const saved = saveAiConfig(aiConfig);
    setAiConfig(saved);
    setShowAiModal(false);
    setSuccessMsg(
      saved.apiKey
        ? `Token ${saved.provider.toUpperCase()} (${saved.model}) aktif untuk ekstraksi dokumen & foto.`
        : 'Token AI dikosongkan. Foto faktur tidak bisa dibaca; Excel/CSV tetap memakai parser lokal.'
    );
    setTimeout(() => setSuccessMsg(''), 3500);
  };

  const isObatBaru = (item) =>
    item.obat_id === '' ||
    item.obat_id === null ||
    item.obat_id === undefined ||
    !obatList.some((o) => String(o.id) === String(item.obat_id));

  const updateItem = (index, field, value) => {
    const updated = [...items];
    if (field === 'obat_id') {
      if (value === '__baru__') {
        updated[index] = {
          ...updated[index],
          obat_id: '',
          nama_obat: '',
        };
      } else {
        const selected = obatList.find((o) => String(o.id) === String(value));
        updated[index] = {
          ...updated[index],
          obat_id: value,
          ...(selected
            ? {
                nama_obat: selected.nama_obat || selected.nama || '',
                satuan: selected.satuan || updated[index].satuan,
                ...(selected.harga_beli_ref > 0
                  ? { harga_beli_satuan: selected.harga_beli_ref }
                  : {}),
              }
            : {}),
        };
      }
      setItems(updated);
      return;
    }

    updated[index] = { ...updated[index], [field]: value };
    setItems(updated);
  };

  // Baris manual dimulai kosong (tanpa nomor batch acak / ED / harga karangan) supaya semua diisi dari faktur asli
  const handleAddRow = () => {
    setItems([
      ...items,
      {
        obat_id: '',
        nama_obat: '',
        nomor_batch: '',
        tanggal_kedaluwarsa: '',
        jumlah: '',
        harga_beli_satuan: '',
        satuan: 'box',
      },
    ]);
  };

  const handleRemoveRow = (index) => {
    const sisa = items.filter((_, i) => i !== index);
    setItems(sisa);
    if (sisa.length === 0) {
      setIsDataContoh(false);
      setExtractionInfo(null);
    }
  };

  const handleKosongkanTabel = () => {
    setItems([]);
    // Distributor dari data contoh ikut dilepas supaya tidak terbawa ke faktur asli
    if (isDataContoh) setSelectedDistributorId('');
    setIsDataContoh(false);
    setExtractionInfo(null);
    setCatatan('');
    setErrorMsg('');
  };

  const handleExportDraftCsv = () => {
    if (items.length === 0) return;
    const headers = [
      'Nama Obat',
      'Nomor Batch',
      'Tanggal Kedaluwarsa',
      'Jumlah',
      'Harga Beli Satuan',
      'Satuan',
    ];
    const rows = items.map((it) => [
      it.nama_obat,
      it.nomor_batch,
      it.tanggal_kedaluwarsa,
      it.jumlah,
      it.harga_beli_satuan,
      it.satuan || 'box',
    ]);
    exportToExcelCsv(`draft_faktur_${tanggalMasuk}.csv`, headers, rows);
  };

  const handleSaveBatches = async () => {
    if (isDataContoh) {
      setErrorMsg('Data contoh tidak bisa disimpan. Kosongkan tabel lalu unggah faktur asli atau isi manual.');
      return;
    }
    if (items.length === 0) {
      setErrorMsg('Tabel item obat masih kosong. Tambahkan minimal 1 obat.');
      return;
    }
    if (!selectedDistributorId) {
      setErrorMsg('Pilih distributor (PBF) dulu. Batas retur dihitung dari aturan PBF yang dipilih.');
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.obat_id && !String(it.nama_obat || '').trim()) {
        setErrorMsg(`Baris ke-${i + 1}: Nama obat baru wajib diisi.`);
        return;
      }
      if (!it.nomor_batch || !it.tanggal_kedaluwarsa || !it.jumlah || it.jumlah <= 0) {
        setErrorMsg(
          `Baris ke-${i + 1}: Nomor batch, tanggal kedaluwarsa, dan jumlah (>0) wajib diisi.`
        );
        return;
      }
      const hargaTeks = String(it.harga_beli_satuan ?? '').trim();
      if (hargaTeks === '' || !Number.isFinite(Number(hargaTeks)) || Number(hargaTeks) < 0) {
        setErrorMsg(`Baris ke-${i + 1}: Harga beli satuan wajib diisi dengan angka (boleh 0 untuk barang bonus).`);
        return;
      }
    }

    setIsProcessing(true);
    setErrorMsg('');
    try {
      const payload = items.map((it) => ({
        ...it,
        distributor_id: selectedDistributorId,
        tanggal_masuk: tanggalMasuk,
        keterangan: catatan,
      }));

      await api.simpanBatchList(payload);
      await loadMasters();
      setSuccessMsg(`Berhasil mendaftarkan ${items.length} batch obat ke inventori!`);
      setItems([]);
      setExtractionInfo(null);
      if (onBatchSaved) onBatchSaved();
    } catch (e) {
      setErrorMsg(e.message || 'Gagal menyimpan batch.');
    } finally {
      setIsProcessing(false);
    }
  };

  const hasAiToken = Boolean(aiConfig.apiKey);
  const totalUnitFaktur = items.reduce((sum, it) => sum + (Number(it.jumlah) || 0), 0);
  const totalNilaiFaktur = items.reduce(
    (sum, it) => sum + (Number(it.jumlah) || 0) * (Number(it.harga_beli_satuan) || 0),
    0
  );

  return (
    <div className="space-y-3">
      {/* Bilah Alat Ringkas & Tombol 3 Kolom Seimbang */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Penerimaan &amp; Impor Faktur
              </h2>
              {hasAiToken && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                  <Sparkles className="w-3 h-3" />
                  {`AI ${aiConfig.provider.toUpperCase()}`}
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 truncate">
              Foto faktur, Excel (.csv/.xlsx), Word, atau input manual.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 md:flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setShowAiModal(true)}
            className="inline-flex items-center justify-center gap-1 px-2 sm:px-3 min-h-[42px] sm:min-h-0 h-10 sm:h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] sm:text-xs font-bold transition"
          >
            <KeyRound className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">Token AI</span>
          </button>

          <button
            type="button"
            onClick={downloadTemplateFakturCsv}
            className="inline-flex items-center justify-center gap-1 px-2 sm:px-3 min-h-[42px] sm:min-h-0 h-10 sm:h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] sm:text-xs font-semibold transition"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">Template</span>
          </button>

          <button
            type="button"
            onClick={handleMuatContohFaktur}
            disabled={isProcessing}
            className="inline-flex items-center justify-center gap-1 px-2 sm:px-3 min-h-[42px] sm:min-h-0 h-10 sm:h-9 rounded-xl border border-emerald-200 bg-emerald-50/80 hover:bg-emerald-100 text-emerald-700 text-[11px] sm:text-xs font-bold transition disabled:opacity-60"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Contoh</span>
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-semibold">{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span className="font-semibold">{errorMsg}</span>
        </div>
      )}

      {/* Area Unggah Cepat + Input Manual Langsung Terjangkau */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900">
            Scan Faktur / Unggah Berkas
          </h3>
          <span className="text-[10px] sm:text-[11px] text-slate-400">
            JPG, PNG, CSV, XLSX, DOCX
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-stretch">
          <div className="md:col-span-2 border-2 border-dashed border-slate-200 hover:border-emerald-500 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-center bg-slate-50/60 hover:bg-emerald-50/30 transition space-y-3">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <label className="btn-primary h-11 min-h-[44px] px-3.5 rounded-xl cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold text-white">
                <Camera className="w-4 h-4 shrink-0" />
                <span>Kamera Faktur</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </label>

              <label className="btn-outline h-11 min-h-[44px] px-3.5 rounded-xl cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 bg-white">
                <UploadCloud className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Pilih File</span>
                <input
                  type="file"
                  accept="image/*,.csv,.tsv,.xlsx,.xls,.docx,.doc,.txt,.json"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </label>

              <button
                type="button"
                onClick={handleAddRow}
                className="col-span-2 sm:col-span-1 h-11 min-h-[44px] px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Tambah Obat Manual</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 text-center sm:text-left">
              Baca foto faktur (butuh Token AI), tabel Excel/CSV, Word (.docx), atau isi manual langsung di bawah.
            </p>
          </div>

          <div
            className={`${
              isProcessing || extractionInfo ? 'flex' : 'hidden md:flex'
            } min-h-[110px] rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 flex-col items-center justify-center text-center`}
          >
            {isProcessing ? (
              <div className="space-y-2">
                <div className="w-7 h-7 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs font-bold text-slate-800">Memproses berkas...</p>
                <p className="text-[11px] text-slate-500">
                  Mengekstrak item obat, batch, &amp; ED
                </p>
              </div>
            ) : extractionInfo ? (
              <div className="space-y-1.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <p className="text-xs font-bold text-slate-900 truncate max-w-[200px]">
                  {extractionInfo.fileName}
                </p>
                <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                  {extractionInfo.metode}
                </span>
                <p className="text-[11px] text-slate-500 leading-snug">
                  {extractionInfo.pesan}
                </p>
              </div>
            ) : (
              <div className="text-slate-400 space-y-1">
                <ImageIcon className="w-6 h-6 mx-auto opacity-60" />
                <p className="text-xs font-medium text-slate-500">Siap menerima faktur</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Identitas Distributor & Tanggal Penerimaan */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Informasi Distributor & Tanggal Masuk
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Distributor (PBF)
            </label>
            <select
              value={selectedDistributorId}
              onChange={(e) => setSelectedDistributorId(e.target.value)}
              className="w-full text-xs h-11 sm:h-10 px-3 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 font-semibold"
            >
              <option value="" disabled>
                Pilih distributor...
              </option>
              {distributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nama} ({d.aturan_retur_bulan ? `Retur H-${d.aturan_retur_bulan} bln` : 'Tanpa retur'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tanggal Penerimaan
            </label>
            <input
              type="date"
              value={tanggalMasuk}
              onChange={(e) => setTanggalMasuk(e.target.value)}
              className="w-full text-xs h-11 sm:h-10 px-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nomor Faktur / Catatan
            </label>
            <input
              type="text"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Contoh: FAK-2026/10/089"
              className="w-full text-xs h-11 sm:h-10 px-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 font-medium"
            />
          </div>
        </div>
      </div>

      {isDataContoh && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-start gap-2.5 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>Ini data contoh, bukan dari faktur asli.</strong> Data ini hanya untuk demo dan tidak bisa
              disimpan ke inventori.
            </span>
          </div>
          <button
            type="button"
            onClick={handleKosongkanTabel}
            className="shrink-0 px-3 min-h-[40px] rounded-xl border border-amber-300 bg-white hover:bg-amber-100 text-amber-800 font-bold transition"
          >
            Kosongkan Tabel
          </button>
        </div>
      )}

      {/* Tabel Koreksi Rincian Batch Obat */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Daftar Batch Obat ({items.length} Item)
            </h3>
            <p className="text-[11px] text-slate-500">
              Periksa kembali nomor batch, tanggal kedaluwarsa, dan jumlah sebelum disimpan.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={handleExportDraftCsv}
                className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 h-11 sm:h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" />
                <span>Ekspor Draft CSV</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-0 h-11 sm:h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Baris</span>
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            Belum ada item obat. Unggah berkas atau klik <strong>Tambah Baris</strong>.
          </div>
        ) : (
          <>
            {/* Tampilan Kartu Mobile */}
            <div className="block md:hidden divide-y divide-slate-100">
              {items.map((item, idx) => (
                <div key={idx} className="p-4 space-y-3 bg-white">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                      Item #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(idx)}
                      className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-rose-500 hover:bg-rose-50 rounded-xl transition"
                      aria-label={`Hapus item ${idx + 1}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Nama Obat
                    </label>
                    <select
                      value={isObatBaru(item) ? '__baru__' : item.obat_id}
                      onChange={(e) => updateItem(idx, 'obat_id', e.target.value)}
                      className="w-full text-xs h-11 px-3 rounded-xl border border-slate-200 font-bold bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {obatList.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.nama_obat || o.nama} ({o.satuan})
                        </option>
                      ))}
                      <option value="__baru__">+ Ketik obat baru...</option>
                    </select>
                    {isObatBaru(item) && (
                      <input
                        type="text"
                        value={item.nama_obat || ''}
                        onChange={(e) => updateItem(idx, 'nama_obat', e.target.value)}
                        placeholder="Ketik nama obat baru..."
                        className="mt-1.5 w-full text-xs h-10 px-3 rounded-xl border border-emerald-300 bg-emerald-50/40 font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Nomor Batch
                      </label>
                      <input
                        type="text"
                        value={item.nomor_batch}
                        onChange={(e) => updateItem(idx, 'nomor_batch', e.target.value)}
                        className="w-full text-xs h-11 px-3 rounded-xl border border-slate-200 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Tanggal ED
                      </label>
                      <input
                        type="date"
                        value={item.tanggal_kedaluwarsa}
                        onChange={(e) => updateItem(idx, 'tanggal_kedaluwarsa', e.target.value)}
                        className="w-full text-xs h-11 px-2.5 rounded-xl border border-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Jumlah
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={item.jumlah}
                        onChange={(e) => updateItem(idx, 'jumlah', e.target.value)}
                        className="w-full text-xs h-11 px-3 rounded-xl border border-slate-200 text-center font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Harga Beli (Rp)
                      </label>
                      <input
                        type="number"
                        step="500"
                        value={item.harga_beli_satuan}
                        onChange={(e) => updateItem(idx, 'harga_beli_satuan', e.target.value)}
                        className="w-full text-xs h-11 px-3 rounded-xl border border-slate-200 text-right font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Tampilan Tabel Desktop */}
            <div className="overflow-x-auto hidden md:block">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-100 text-slate-600 font-bold text-[11px]">
                    <th className="py-2.5 pl-3 pr-2">Nama Obat</th>
                    <th className="py-2.5 px-2">Nomor Batch</th>
                    <th className="py-2.5 px-2">Tgl Kedaluwarsa</th>
                    <th className="py-2.5 px-2">Jumlah</th>
                    <th className="py-2.5 px-2">Harga Beli (Rp)</th>
                    <th className="py-2.5 pl-2 pr-3 text-center">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70 transition">
                      <td className="py-2.5 pl-3 pr-2">
                        <select
                          value={isObatBaru(item) ? '__baru__' : item.obat_id}
                          onChange={(e) => updateItem(idx, 'obat_id', e.target.value)}
                          className="w-full text-xs h-9 px-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500 font-semibold"
                        >
                          {obatList.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.nama_obat || o.nama} ({o.satuan})
                            </option>
                          ))}
                          <option value="__baru__">+ Ketik obat baru...</option>
                        </select>
                        {isObatBaru(item) && (
                          <input
                            type="text"
                            value={item.nama_obat || ''}
                            onChange={(e) => updateItem(idx, 'nama_obat', e.target.value)}
                            placeholder="Ketik nama obat baru..."
                            className="mt-1.5 w-full text-xs h-9 px-2.5 rounded-xl border border-emerald-300 bg-emerald-50/40 font-semibold focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-2">
                        <input
                          type="text"
                          value={item.nomor_batch}
                          onChange={(e) => updateItem(idx, 'nomor_batch', e.target.value)}
                          className="w-full text-xs h-9 px-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </td>
                      <td className="py-2.5 px-2">
                        <input
                          type="date"
                          value={item.tanggal_kedaluwarsa}
                          onChange={(e) => updateItem(idx, 'tanggal_kedaluwarsa', e.target.value)}
                          className="w-full text-xs h-9 px-2 rounded-xl border border-slate-200 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </td>
                      <td className="py-2.5 px-2 w-24">
                        <input
                          type="number"
                          min="1"
                          value={item.jumlah}
                          onChange={(e) => updateItem(idx, 'jumlah', e.target.value)}
                          className="w-full text-xs h-9 px-2 rounded-xl border border-slate-200 text-center font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </td>
                      <td className="py-2.5 px-2 w-32">
                        <input
                          type="number"
                          step="500"
                          value={item.harga_beli_satuan}
                          onChange={(e) => updateItem(idx, 'harga_beli_satuan', e.target.value)}
                          className="w-full text-xs h-9 px-2 rounded-xl border border-slate-200 text-right font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </td>
                      <td className="py-2.5 pl-2 pr-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          title="Hapus baris"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {items.length > 0 && (
          <div className="p-4 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-slate-600 block">
                {items.length} batch • <strong className="text-slate-900">{totalUnitFaktur} unit</strong>
              </span>
              <span className="text-sm font-black text-emerald-700 tabular-nums">
                Total Faktur:{' '}
                {new Intl.NumberFormat('id-ID', {
                  style: 'currency',
                  currency: 'IDR',
                  maximumFractionDigits: 0,
                }).format(totalNilaiFaktur)}
              </span>
            </div>
            <button
              type="button"
              onClick={handleSaveBatches}
              disabled={isProcessing || isDataContoh}
              title={isDataContoh ? 'Data contoh tidak bisa disimpan' : undefined}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm shadow-emerald-600/20 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed w-full sm:w-auto"
            >
              <Save className="w-4 h-4" />
              <span>
                {isProcessing ? 'Menyimpan...' : isDataContoh ? 'Data Contoh (Tidak Bisa Disimpan)' : 'Simpan ke Inventori'}
              </span>
            </button>
          </div>
        )}
      </div>

      <AiTokenModal
        isOpen={showAiModal}
        onClose={() => setShowAiModal(false)}
        aiConfig={aiConfig}
        onChangeConfig={setAiConfig}
        onSubmit={handleSaveAiToken}
      />
    </div>
  );
}
