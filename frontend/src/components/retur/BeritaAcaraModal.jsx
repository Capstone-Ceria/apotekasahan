import React, { useState, useMemo } from 'react';
import { CheckCircle2, FileText, Printer, X } from 'lucide-react';
import { formatRupiah, pad2 } from '../../utils/formatters';
import { BrandLogo } from '../common/BrandLogo';

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildNomorSuratBap(formatTemplate, batchList = []) {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = pad2(now.getMonth() + 1);
  const dd = pad2(now.getDate());
  const firstId = String(batchList[0]?.id || '1').replace(/\D/g, '');
  const idxNum = firstId ? firstId.slice(-3).padStart(3, '0') : '001';
  const tpl = String(formatTemplate || 'BAP-RETUR/{YYYY}/{MM}/{INDEX}').trim();
  return tpl
    .replace(/\{YYYY\}/gi, yyyy)
    .replace(/\{MM\}/gi, mm)
    .replace(/\{DD\}/gi, dd)
    .replace(/\{INDEX\}/gi, idxNum);
}

function printBapDocument({
  apotekProfile,
  batches,
  nomorSurat,
  tanggalCetak,
  totalNilai,
  catatanRetur,
}) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const namaApotek = apotekProfile?.nama_apotek || 'APOTEK ASAHAN FARMA';
  const alamat =
    apotekProfile?.alamat || 'Jl. Imam Bonjol No.331, Kisaran Timur, Kab. Asahan, Sumatera Utara';
  const sia = apotekProfile?.sia || '503/SIA/042/DPMPTSP/2021';
  const apj = apotekProfile?.apoteker_pj || 'apt. Nurul Hasanah, S.Farm';
  const sipa = apotekProfile?.sipa || '19850412/SIPA-012/2022';
  const catatanKaki =
    apotekProfile?.catatan_kaki_surat ||
    'Obat yang diretur wajib bersegel utuh dan diverifikasi nomor batch resminya.';
  const tampilkanTtd = apotekProfile?.tanda_tangan_apj !== false;
  const logoUrl =
    apotekProfile?.logo_url && !String(apotekProfile.logo_url).startsWith('/logo-')
      ? apotekProfile.logo_url
      : '';

  const rowsHtml = (batches || [])
    .map(
      (b, idx) => `<tr>
        <td style="text-align:center">${idx + 1}</td>
        <td><strong>${escapeHtml(b.nama_obat)}</strong></td>
        <td style="font-family:monospace">${escapeHtml(b.nomor_batch || b.no_batch || '-')}</td>
        <td>${escapeHtml(b.nama_distributor || b.pbf || '-')}</td>
        <td>${escapeHtml(b.tanggal_kedaluwarsa || b.ed || '-')}</td>
        <td style="text-align:center"><strong>${escapeHtml(b.jumlah_saat_ini ?? b.stok ?? 0)}</strong></td>
        <td style="text-align:right"><strong>${escapeHtml(
          formatRupiah(b.nilai_total || b.nilai || 0, { allowMask: false })
        )}</strong></td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>BAP Retur - ${escapeHtml(nomorSurat)}</title>
<style>
  @page { size: portrait; margin: 14mm; }
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; font-size: 11.5px; line-height: 1.45; }
  .kop { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
  .kop img { width: 44px; height: 44px; object-fit: contain; margin-bottom: 4px; }
  .kop h1 { font-size: 16px; margin: 0; text-transform: uppercase; letter-spacing: 0.03em; }
  .kop p { margin: 2px 0; color: #334155; font-size: 11px; }
  .kop .izin { font-family: monospace; font-size: 10px; color: #475569; }
  .judul { margin-bottom: 12px; }
  .judul h2 { font-size: 13px; margin: 0 0 2px; text-transform: uppercase; }
  .no-surat { font-family: monospace; font-size: 11px; font-weight: 700; color: #065f46; margin-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 12px; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; text-align: left; }
  tfoot td { background: #f8fafc; font-weight: 800; }
  .catatan { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; font-size: 10.5px; color: #334155; margin-bottom: 18px; }
  .ttd { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; text-align: center; margin-top: 22px; font-size: 11px; }
  .ttd .jarak { height: 56px; }
</style>
</head>
<body>
  <div class="kop">
    ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="Logo Apotek" />` : ''}
    <h1>${escapeHtml(namaApotek)}</h1>
    <p>${escapeHtml(alamat)}</p>
    <p class="izin">SIA: ${escapeHtml(sia)} • APJ: ${escapeHtml(apj)}</p>
  </div>

  <div class="judul">
    <h2>BERITA ACARA PENGEMBALIAN BATCH OBAT (BAP)</h2>
    <div class="no-surat">Nomor: ${escapeHtml(nomorSurat)}</div>
    <p style="margin:0;color:#334155">
      Diterbitkan pada tanggal <strong>${escapeHtml(tanggalCetak)}</strong> untuk pengembalian produk obat mendekati kedaluwarsa sesuai ketentuan retur distributor PBF rekanan.
    </p>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:32px;text-align:center">No</th>
        <th>Nama Obat</th>
        <th>No. Batch</th>
        <th>Distributor</th>
        <th>ED</th>
        <th style="text-align:center">Unit</th>
        <th style="text-align:right">Nilai Estimasi</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="6" style="text-align:right">Total Nilai Pengajuan Retur:</td>
        <td style="text-align:right;color:#047857">${escapeHtml(
          formatRupiah(totalNilai, { allowMask: false })
        )}</td>
      </tr>
    </tfoot>
  </table>

  ${
    catatanRetur
      ? `<div class="catatan"><strong>Catatan Penyerahan:</strong> ${escapeHtml(catatanRetur)}</div>`
      : ''
  }
  <div class="catatan"><strong>Ketentuan:</strong> ${escapeHtml(catatanKaki)}</div>

  ${
    tampilkanTtd
      ? `<div class="ttd">
      <div>
        <div>Apoteker Penanggung Jawab,</div>
        <div class="jarak"></div>
        <div><strong><u>${escapeHtml(apj)}</u></strong></div>
        <div style="font-size:10px;color:#64748b">SIPA: ${escapeHtml(sipa)}</div>
      </div>
      <div>
        <div>Petugas Ekspedisi / PBF,</div>
        <div class="jarak"></div>
        <div><strong><u>( .................... )</u></strong></div>
        <div style="font-size:10px;color:#64748b">Nama Terang &amp; Cap Distributor</div>
      </div>
    </div>`
      : ''
  }
</body>
</html>`;

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    }
  }, 150);
}

export function BeritaAcaraModal({
  isOpen,
  batches,
  apotekProfile,
  onClose,
  onConfirmRetur,
}) {
  const [catatanRetur, setCatatanRetur] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const nomorSurat = useMemo(
    () => buildNomorSuratBap(apotekProfile?.format_no_retur, batches),
    [apotekProfile?.format_no_retur, batches]
  );

  if (!isOpen) return null;

  const actionableBatches = (batches || []).filter(
    (b) =>
      b.status_retur !== 'lewat_batas' &&
      b.status_retur !== 'tidak_bisa_diretur' &&
      b.status_retur !== 'sudah_diretur' &&
      b.status_retur !== 'dibuang' &&
      (b.jumlah_saat_ini ?? b.stok ?? 0) > 0
  );

  const totalNilai = (batches || []).reduce(
    (acc, curr) => acc + (curr.nilai_total || curr.nilai || 0),
    0
  );

  const tanggalCetak = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const catatanKaki =
    apotekProfile?.catatan_kaki_surat ||
    'Obat yang diretur wajib bersegel utuh dan diverifikasi nomor batch resminya.';
  const tampilkanTtd = apotekProfile?.tanda_tangan_apj !== false;

  const handleConfirm = async () => {
    if (!onConfirmRetur || actionableBatches.length === 0) return;
    setSubmitting(true);
    try {
      await onConfirmRetur(actionableBatches, catatanRetur);
      setCatatanRetur('');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintBap = () => {
    printBapDocument({
      apotekProfile,
      batches,
      nomorSurat,
      tanggalCetak,
      totalNilai,
      catatanRetur: catatanRetur.trim(),
    });
  };

  return (
    <div
      data-testid="bap-modal"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-2xl w-full my-auto shadow-2xl border border-slate-200 flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-600" />
              Berita Acara Pengembalian (BAP) Obat
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono">{nomorSurat}</p>
          </div>
          <button
            type="button"
            data-testid="bap-modal-close"
            onClick={onClose}
            className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-200/60 transition cursor-pointer"
            aria-label="Tutup dialog BAP"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto space-y-3 text-xs flex-1">
          <div className="text-center pb-3.5 border-b border-slate-200 space-y-1">
            {apotekProfile?.logo_url && (
              <BrandLogo logoUrl={apotekProfile.logo_url} className="w-10 h-10 mx-auto mb-1" />
            )}
            <h2 className="text-base font-black text-slate-950 tracking-tight uppercase">
              {apotekProfile?.nama_apotek || 'APOTEK ASAHAN FARMA'}
            </h2>
            <p className="text-slate-600 text-[11px] font-medium">
              {apotekProfile?.alamat ||
                'Jl. Imam Bonjol No.331, Kisaran Timur, Kab. Asahan, Sumatera Utara'}
            </p>
            <p className="text-slate-400 text-[10px] font-mono">
              SIA: {apotekProfile?.sia || '503/SIA/042/DPMPTSP/2021'} • APJ:{' '}
              {apotekProfile?.apoteker_pj || 'apt. Nurul Hasanah, S.Farm'}
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h4 className="font-bold text-slate-900 text-xs">
                BERITA ACARA PENGEMBALIAN BATCH OBAT (BAP)
              </h4>
              <span className="font-mono text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-lg">
                No: {nomorSurat}
              </span>
            </div>
            <p className="text-slate-500 text-[11px]">
              Diterbitkan pada tanggal <strong>{tanggalCetak}</strong> untuk pengembalian produk
              obat mendekati kedaluwarsa sesuai klausul retur PBF distributor rekanan.
            </p>
          </div>

          <div className="sm:hidden border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {batches.map((b, idx) => (
              <div key={b.id || idx} className="p-3 bg-white space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 leading-snug">
                      {idx + 1}. {b.nama_obat}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      <span className="font-mono">{b.nomor_batch || b.no_batch}</span> •{' '}
                      {b.nama_distributor || b.pbf}
                    </p>
                  </div>
                  <span className="font-extrabold text-slate-900 tabular-nums shrink-0">
                    {formatRupiah(b.nilai_total || b.nilai, { allowMask: false })}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1">
                  <span className="text-rose-600 font-semibold whitespace-nowrap">
                    ED: {b.tanggal_kedaluwarsa || b.ed || '-'}
                  </span>
                  <span className="font-bold text-slate-700">
                    {b.jumlah_saat_ini || b.stok} unit
                  </span>
                </div>
              </div>
            ))}
            <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between font-extrabold">
              <span className="text-slate-700">Total Pengajuan Retur</span>
              <span className="text-emerald-700 tabular-nums">
                {formatRupiah(totalNilai, { allowMask: false })}
              </span>
            </div>
          </div>

          <div className="hidden sm:block border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <tr>
                  <th className="py-2 px-3">No</th>
                  <th className="py-2 px-3">Nama Obat</th>
                  <th className="py-2 px-3">No. Batch</th>
                  <th className="py-2 px-3">Distributor</th>
                  <th className="py-2 px-3">ED</th>
                  <th className="py-2 px-3 text-center">Unit</th>
                  <th className="py-2 px-3 text-right">Nilai Estimasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.map((b, idx) => (
                  <tr key={b.id || idx}>
                    <td className="py-2 px-3 text-slate-400">{idx + 1}</td>
                    <td className="py-2 px-3 font-bold text-slate-900">{b.nama_obat}</td>
                    <td className="py-2 px-3 font-mono">{b.nomor_batch || b.no_batch}</td>
                    <td className="py-2 px-3 text-slate-600">{b.nama_distributor || b.pbf}</td>
                    <td className="py-2 px-3 text-rose-600 font-medium whitespace-nowrap">
                      {b.tanggal_kedaluwarsa || b.ed || '-'}
                    </td>
                    <td className="py-2 px-3 text-center font-bold">
                      {b.jumlah_saat_ini || b.stok}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                      {formatRupiah(b.nilai_total || b.nilai, { allowMask: false })}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200 font-extrabold">
                <tr>
                  <td colSpan={6} className="py-2 px-3 text-right">
                    Total Nilai Pengajuan Retur:
                  </td>
                  <td className="py-2 px-3 text-right text-emerald-700 whitespace-nowrap">
                    {formatRupiah(totalNilai, { allowMask: false })}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {catatanKaki && (
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600">
              <strong className="text-slate-800">Ketentuan:</strong> {catatanKaki}
            </div>
          )}

          {tampilkanTtd && (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 pt-4 text-center text-[11px] sm:text-xs">
              <div className="space-y-10 sm:space-y-12">
                <p className="text-slate-500 font-medium">Apoteker Penanggung Jawab,</p>
                <div>
                  <p className="font-bold text-slate-900 underline">
                    {apotekProfile?.apoteker_pj || 'apt. Nurul Hasanah, S.Farm'}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    SIPA: {apotekProfile?.sipa || '19850412/SIPA-012/2022'}
                  </p>
                </div>
              </div>
              <div className="space-y-10 sm:space-y-12">
                <p className="text-slate-500 font-medium">Petugas Ekspedisi / PBF,</p>
                <div>
                  <p className="font-bold text-slate-900 underline whitespace-nowrap">
                    ( .................... )
                  </p>
                  <p className="text-[10px] text-slate-400">Nama Terang &amp; Cap Distributor</p>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-100 bg-slate-50/80 space-y-2.5 shrink-0">
          {onConfirmRetur && actionableBatches.length > 0 && (
            <input
              type="text"
              value={catatanRetur}
              onChange={(e) => setCatatanRetur(e.target.value)}
              placeholder="Catatan penyerahan retur ke PBF (opsional)..."
              className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-[11px] text-slate-500 font-medium">
              Dokumen Internal Retur PBF • SIMAAF
            </span>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {onConfirmRetur && actionableBatches.length > 0 && (
                <button
                  type="button"
                  data-testid="bap-confirm-retur-btn"
                  disabled={submitting}
                  onClick={handleConfirm}
                  className="btn-primary min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Mencatat...'
                      : `Konfirmasi & Catat Retur (${actionableBatches.length})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handlePrintBap}
                className="btn-outline min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4 text-emerald-600" />
                <span>Cetak Dokumen BAP</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn-outline min-h-[44px] px-4 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
