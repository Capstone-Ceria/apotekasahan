import React from 'react';
import { SlidersHorizontal, FolderPlus, X } from 'lucide-react';

export function FilterBatchModal({
  isOpen,
  onClose,
  groupModes,
  groupMode,
  onGroupModeChange,
  distributors,
  distributorFilter,
  onDistributorFilterChange,
  risikoFilter,
  onRisikoFilterChange,
  kategoriFilter,
  onKategoriFilterChange,
  returFilter,
  onReturFilterChange,
  filteredCount,
  onReset,
}) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl border border-slate-200 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
            <span>Filter &amp; Pengelompokan Lintas Folder</span>
          </h4>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Kelompokkan Folder Menurut
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {groupModes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onGroupModeChange(m.id)}
                  className={`h-10 px-3 rounded-xl text-xs font-bold border text-left transition ${
                    groupMode === m.id
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Distributor (PBF)
            </label>
            <select
              value={distributorFilter}
              onChange={(e) => onDistributorFilterChange(e.target.value)}
              className="w-full text-xs h-11 px-3 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              <option value="">Semua Distributor ({distributors.length} PBF)</option>
              {distributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nama}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Tingkat Risiko</label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
              {[
                { id: 'semua', label: 'Semua' },
                { id: 'tinggi', label: 'Tinggi' },
                { id: 'sedang', label: 'Sedang' },
                { id: 'rendah', label: 'Aman' },
                { id: 'belum_tersedia', label: 'Belum Ada' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => onRisikoFilterChange(pill.id)}
                  className={`h-10 rounded-xl text-xs font-bold transition ${
                    risikoFilter === pill.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Kategori Pantau (4 Standar)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'semua', label: 'Semua Kategori' },
                { id: 'bisa_diretur', label: 'Bisa Diretur' },
                { id: 'lewat_batas', label: 'Lewat Batas Retur' },
                { id: 'dekat_ed', label: 'Dekat ED' },
                { id: 'stok_tipis', label: 'Stok Tipis' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => onKategoriFilterChange(pill.id)}
                  className={`h-10 rounded-xl text-xs font-bold transition ${
                    kategoriFilter === pill.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Status Retur PBF</label>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'semua', label: 'Semua Status' },
                { id: 'bisa_diretur', label: 'Bisa Diretur' },
                { id: 'lewat_batas', label: 'Lewat Batas' },
                { id: 'tidak_bisa_diretur', label: 'Tanpa Retur' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => onReturFilterChange(pill.id)}
                  className={`h-10 rounded-xl text-xs font-bold transition ${
                    returFilter === pill.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onReset();
              onClose();
            }}
            className="btn-outline h-11 px-4 text-xs font-bold"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary h-11 flex-1 text-xs font-bold justify-center"
          >
            Terapkan ({filteredCount} batch)
          </button>
        </div>
      </div>
    </div>
  );
}

export function CreateFolderModal({
  isOpen,
  onClose,
  folderName,
  onFolderNameChange,
  folderTone,
  onFolderToneChange,
  onSubmit,
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-emerald-600" />
            <span>Buat Folder Rak Baru</span>
          </h4>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal folder"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Nama Folder / Lokasi Rak
            </label>
            <input
              type="text"
              required
              placeholder="Mis. Kulkas Vaksin / Etalase B"
              value={folderName}
              onChange={(e) => onFolderNameChange(e.target.value)}
              className="w-full text-xs h-11 px-3 rounded-xl border border-slate-200 font-bold"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Warna Label</label>
            <select
              value={folderTone}
              onChange={(e) => onFolderToneChange(e.target.value)}
              className="w-full text-xs h-11 px-3 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              <option value="emerald">Hijau Emerald</option>
              <option value="blue">Biru</option>
              <option value="teal">Teal / Hijau Laut</option>
              <option value="amber">Amber / Kuning</option>
              <option value="rose">Merah Muda / Prioritas</option>
              <option value="violet">Ungu</option>
            </select>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-outline h-10 px-3.5 text-xs"
            >
              Batal
            </button>
            <button type="submit" className="btn-primary h-10 px-4 text-xs font-bold">
              Buat Folder
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
