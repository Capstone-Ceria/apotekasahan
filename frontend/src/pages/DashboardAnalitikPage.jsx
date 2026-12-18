import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Boxes, CalendarDays, PackageX, RefreshCw, TrendingUp } from 'lucide-react';
import { api, USE_MOCK } from '../services/api';
import { formatRupiah } from '../utils/formatters';
import { useCacheRefresh } from '../hooks/useCacheRefresh';

function bulanLokalSekarang() {
  const sekarang = new Date();
  return `${sekarang.getFullYear()}-${String(sekarang.getMonth() + 1).padStart(2, '0')}`;
}

function bulanDariTanggalAcuan(tanggalAcuan) {
  const kandidat = typeof tanggalAcuan === 'string' ? tanggalAcuan.slice(0, 7) : '';
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(kandidat) ? kandidat : bulanLokalSekarang();
}

export function DashboardAnalitikPage({ tanggalAcuan }) {
  const bulanDiubahManual = useRef(false);
  const [bulan, setBulan] = useState(() => bulanDariTanggalAcuan(tanggalAcuan));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (bulanDiubahManual.current) return;
    const bulanAcuan = bulanDariTanggalAcuan(tanggalAcuan);
    setBulan((saatIni) => (saatIni === bulanAcuan ? saatIni : bulanAcuan));
  }, [tanggalAcuan]);

  // mode: 'awal' (spinner penuh), 'manual' (tombol refresh), 'senyap' (pembaruan cache latar)
  const muatAnalitik = async (mode = 'awal') => {
    const manual = mode === true || mode === 'manual';
    const senyap = mode === 'senyap';
    if (manual) setRefreshing(true);
    else if (!senyap) setLoading(true);
    if (!senyap) setError('');
    try {
      setData(await api.getDashboardAnalytics(bulan, { forceRefresh: manual }));
    } catch (e) {
      console.error('Gagal memuat analitik dashboard:', e);
      setError(e.message || 'Gagal memuat data analitik.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    muatAnalitik();
  }, [bulan]);

  useCacheRefresh(() => muatAnalitik('senyap'), ['/dashboard/analitik']);

  const periode = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' })
    .format(new Date(`${bulan}-01T00:00:00`));
  const rupiahAtauKosong = (nilai) => nilai === null || nilai === undefined ? '—' : formatRupiah(nilai);
  const metrics = [
    {
      label: 'Nilai Persediaan Aktif',
      description: 'Sisa stok aktif × harga beli batch',
      value: rupiahAtauKosong(data?.nilai_persediaan_aktif),
      icon: Boxes,
      iconClass: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Jumlah Batch Berisiko',
      description: `Pada periode ${periode}`,
      value: Number(data?.jumlah_batch_berisiko || 0),
      icon: AlertTriangle,
      iconClass: 'bg-amber-50 text-amber-700',
    },
    {
      label: 'Nilai Stok Kedaluwarsa',
      description: `Sisa stok lewat jendela retur • ED ${periode}`,
      value: rupiahAtauKosong(data?.nilai_stok_kedaluwarsa),
      icon: PackageX,
      iconClass: 'bg-rose-50 text-rose-700',
    },
    {
      label: 'Omzet Penjualan Bulanan',
      description: data?.omzet_penjualan === null || data?.omzet_penjualan === undefined
        ? 'Transaksi atau harga beli belum tersedia'
        : `Penjualan umum & resep × harga beli batch • ${periode}`,
      value: rupiahAtauKosong(data?.omzet_penjualan),
      icon: TrendingUp,
      iconClass: 'bg-sky-50 text-sky-700',
    },
  ];
  const adaNilaiBelumTersedia = data && !USE_MOCK && [
    data.nilai_persediaan_aktif,
    data.nilai_stok_berisiko,
    data.nilai_stok_kedaluwarsa,
    data.omzet_penjualan,
  ].some((nilai) => nilai === null || nilai === undefined);
  const penjualanKategori = Array.isArray(data?.penjualan_per_kategori)
    ? data.penjualan_per_kategori
    : [];
  const penjualan12Bulan = Array.isArray(data?.penjualan_12_bulan)
    ? data.penjualan_12_bulan
    : [];
  const angkaPenjualan12Bulan = penjualan12Bulan.map((item) => Number(item.total_penjualan) || 0);
  const penjualanMaks = Math.max(0, ...angkaPenjualan12Bulan);
  const tickMentah = penjualanMaks / 4;
  const besaranTick = 10 ** Math.floor(Math.log10(Math.max(tickMentah, 1)));
  const rasioTick = tickMentah / besaranTick;
  const langkahTick = Math.max(
    1,
    (rasioTick <= 1 ? 1 : rasioTick <= 2 ? 2 : rasioTick <= 5 ? 5 : 10) * besaranTick,
  );
  const skalaMaksPenjualan = langkahTick * 4;
  const titikPenjualan = penjualan12Bulan.map((item, index) => {
    const tanggal = new Date(`${item.bulan}-01T00:00:00`);
    const nilai = angkaPenjualan12Bulan[index];
    return {
      bulan: new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(tanggal),
      label: new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(tanggal),
      nilai,
      x: 48 + (index * (460 / Math.max(penjualan12Bulan.length - 1, 1))),
      y: 162 - ((nilai / skalaMaksPenjualan) * 136),
    };
  });
  const jalurPenjualan = titikPenjualan
    .map((titik, index) => `${index === 0 ? 'M' : 'L'} ${titik.x} ${titik.y}`)
    .join(' ');
  const areaPenjualan = titikPenjualan.length > 0
    ? `M ${titikPenjualan[0].x} 162 ${titikPenjualan.map((titik) => `L ${titik.x} ${titik.y}`).join(' ')} L ${titikPenjualan[titikPenjualan.length - 1].x} 162 Z`
    : '';
  const distribusiStatusRisiko = Array.isArray(data?.distribusi_status_risiko)
    ? data.distribusi_status_risiko
    : [];
  const labelStatusRisiko = (status) => ({
    tinggi: 'Risiko Tinggi',
    sedang: 'Risiko Sedang',
    rendah: 'Risiko Rendah',
    belum_tersedia: 'Belum Tersedia',
  }[status] || status.replace(/_/g, ' '));
  const warnaStatusRisiko = {
    tinggi: '#f43f5e',
    sedang: '#f59e0b',
    rendah: '#10b981',
    belum_tersedia: '#94a3b8',
  };
  const totalBatchStatusRisiko = distribusiStatusRisiko.reduce(
    (total, item) => total + Math.max(0, Number(item.jumlah_batch) || 0),
    0,
  );
  let batasPieSebelumnya = 0;
  const irisanStatusRisiko = distribusiStatusRisiko
    .map((item) => {
      const jumlah = Math.max(0, Number(item.jumlah_batch) || 0);
      const persentase = totalBatchStatusRisiko > 0 ? (jumlah / totalBatchStatusRisiko) * 100 : 0;
      const irisan = {
        ...item,
        jumlah,
        persentase,
        mulai: batasPieSebelumnya,
        akhir: batasPieSebelumnya + persentase,
      };
      batasPieSebelumnya = irisan.akhir;
      return irisan;
    })
    .filter((item) => item.jumlah > 0);

  return (
    <div className="space-y-3">
      <section className="relative overflow-hidden rounded-2xl border border-[#BEE5D2] bg-gradient-to-br from-[#F3FBF7] via-[#E5F6EE] to-[#D2EFE1] p-4 sm:p-5 shadow-[0_4px_18px_rgba(5,150,105,0.07)]">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/40 blur-2xl" />
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 shadow-2xs">
              <span className={`h-1.5 w-1.5 rounded-full ${USE_MOCK ? 'bg-amber-500' : 'bg-emerald-600'}`} />
              {USE_MOCK ? 'Mode Simulasi' : 'Data Backend'}
            </span>
            <h1 className="mt-2 text-lg font-black tracking-tight text-slate-950 sm:text-xl">
              Analitik Persediaan & Penjualan
            </h1>
            <p className="mt-0.5 text-xs font-medium leading-relaxed text-slate-600">
              Ringkasan nilai stok aktif, risiko, kedaluwarsa, dan omzet berdasarkan periode.
            </p>
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-white bg-white/90 px-3 py-2 shadow-2xs">
            <CalendarDays className="h-4 w-4 shrink-0 text-emerald-700" />
            <span className="text-xs font-bold text-slate-600">Bulan</span>
            <input
              type="month"
              value={bulan}
              onChange={(event) => {
                bulanDiubahManual.current = true;
                setBulan(event.target.value);
              }}
              className="min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              aria-label="Pilih bulan analitik"
            />
          </label>
        </div>
      </section>

      {USE_MOCK && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          Tampilan sedang memakai data simulasi. Untuk membaca PostgreSQL, atur <code className="font-bold">VITE_USE_MOCK=false</code> dan jalankan backend dengan <code className="font-bold">DATABASE_URL</code>.
        </p>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {adaNilaiBelumTersedia && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          Sebagian nilai belum dapat dihitung. Pastikan harga beli batch atau harga acuan obat tersedia dan data transaksi bulan terpilih sudah tercatat.
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-500">Periode laporan: <span className="font-extrabold text-slate-700">{periode}</span></p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => muatAnalitik(true)}
            disabled={refreshing || loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-emerald-300 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>
      </div>

      <section aria-label="Ringkasan analitik" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {loading
          ? [1, 2, 3, 4].map((item) => (
            <div key={item} className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))
          : metrics.map(({ label, description, value, icon: Icon, iconClass }) => (
            <article key={label} className="flex min-h-32 flex-col justify-between space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 hover:border-emerald-200 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xs font-bold text-slate-500">{label}</h2>
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="whitespace-nowrap text-sm font-black tracking-tight text-slate-950 tabular-nums xl:text-lg">
                {error ? '—' : value}
              </p>
              <p className="text-[11px] font-medium text-slate-500">{description}</p>
            </article>
          ))}
      </section>

      <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-2">
      <section aria-label="Persentase status risiko batch" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">Persentase Status Risiko Batch</h2>
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">
              Distribusi status risiko seluruh batch aktif pada data saat ini.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="mt-4 h-10 animate-pulse rounded-lg bg-slate-100" />
        ) : error ? (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            Distribusi status risiko tidak dapat dimuat.
          </p>
        ) : distribusiStatusRisiko.length === 0 ? (
          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-3 text-xs font-medium text-slate-500">
            Belum ada data batch.
          </p>
        ) : (
          <div className="mt-4 flex flex-col items-center gap-4">
            {totalBatchStatusRisiko === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-3 text-xs font-medium text-slate-500">
                Belum ada batch dengan status risiko.
              </p>
            ) : (
              <div
                role="img"
                aria-label={`Diagram pie status risiko dari ${new Intl.NumberFormat('id-ID').format(totalBatchStatusRisiko)} batch`}
                className="relative h-40 w-40 shrink-0 rounded-full"
                style={{
                  background: `conic-gradient(${irisanStatusRisiko.map((item) => (
                    `${warnaStatusRisiko[item.status_risiko] || '#64748b'} ${item.mulai}% ${item.akhir}%`
                  )).join(', ')})`,
                }}
              >
                {irisanStatusRisiko.map((item) => {
                  const sudutTengah = ((item.mulai + item.akhir) / 2) * 3.6 - 90;
                  const posisiLabel = (50 + 31 * Math.cos((sudutTengah * Math.PI) / 180));
                  const posisiAtas = (50 + 31 * Math.sin((sudutTengah * Math.PI) / 180));
                  return (
                    <span
                      key={item.status_risiko}
                      aria-hidden="true"
                      className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-[9px] font-black tabular-nums text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                      style={{ left: `${posisiLabel}%`, top: `${posisiAtas}%` }}
                    >
                      {new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(item.persentase)}%
                    </span>
                  );
                })}
              </div>
            )}
            <ul className="w-full max-w-sm space-y-3">
              {irisanStatusRisiko.map((item) => (
                <li key={item.status_risiko} className="flex items-center justify-between gap-3 text-xs">
                  <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-700">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: warnaStatusRisiko[item.status_risiko] || '#64748b' }}
                    />
                    <span>{labelStatusRisiko(item.status_risiko)}</span>
                  </span>
                  <span className="shrink-0 text-right font-bold tabular-nums text-slate-900">
                    {new Intl.NumberFormat('id-ID').format(item.jumlah)} batch
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section aria-label="Diagram garis penjualan 12 bulan terakhir" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">Penjualan 12 Bulan Terakhir</h2>
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">
              Jumlah unit terjual per bulan, hingga {periode}.
            </p>
          </div>
          <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700">
            12 bulan
          </span>
        </div>

        {loading ? (
          <div className="mt-4 h-56 animate-pulse rounded-lg bg-slate-100" />
        ) : error ? (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            Riwayat penjualan tidak dapat dimuat.
          </p>
        ) : titikPenjualan.length === 0 ? (
          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-3 text-xs font-medium text-slate-500">
            Belum ada histori penjualan.
          </p>
        ) : (
          <div className="mt-3 w-full">
            <svg
              viewBox="0 0 520 210"
              role="img"
              aria-label={`Diagram garis jumlah unit terjual selama 12 bulan hingga ${periode}`}
              className="h-auto w-full overflow-visible"
            >
              {[0, 1, 2, 3, 4].map((tick) => {
                const y = 26 + (tick * 34);
                const nilai = langkahTick * (4 - tick);
                return (
                  <g key={tick}>
                    <line x1="42" y1={y} x2="510" y2={y} stroke="#e2e8f0" strokeDasharray="3 4" />
                    <text x="36" y={y + 3} textAnchor="end" fill="#64748b" fontSize="9">
                      {new Intl.NumberFormat('id-ID').format(nilai)}
                    </text>
                  </g>
                );
              })}
              <path d={areaPenjualan} fill="#10b981" fillOpacity="0.1" />
              <path d={jalurPenjualan} fill="none" stroke="#059669" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
              {titikPenjualan.map((titik) => (
                <g key={titik.label}>
                  <circle cx={titik.x} cy={titik.y} r="4" fill="#fff" stroke="#059669" strokeWidth="2.5">
                    <title>{`${titik.label}: ${new Intl.NumberFormat('id-ID').format(titik.nilai)} unit`}</title>
                  </circle>
                  <text x={titik.x} y="190" textAnchor="middle" fill="#64748b" fontSize="9">
                    {titik.bulan}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        )}
      </section>
      </div>

      <section aria-label="Matriks penjualan per kategori" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">Penjualan per Kategori</h2>
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">
              Penjualan umum & resep × harga beli batch, dikelompokkan menurut kategori.
            </p>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
            {periode}
          </span>
        </div>

        {loading ? (
          <div className="mt-4 h-10 animate-pulse rounded-lg bg-slate-100" />
        ) : error ? (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            Matriks penjualan tidak dapat dimuat.
          </p>
        ) : penjualanKategori.length === 0 ? (
          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-3 text-xs font-medium text-slate-500">
            Belum ada transaksi keluar pada bulan {periode}.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th scope="col" className="px-3 py-2 font-bold">Kategori</th>
                  <th scope="col" className="px-3 py-2 text-right font-bold">Total Penjualan</th>
                </tr>
              </thead>
              <tbody>
                {penjualanKategori.map((item) => (
                  <tr key={item.kategori} className="border-b border-slate-100 last:border-0">
                    <th scope="row" className="px-3 py-2.5 text-left font-semibold text-slate-700">
                      {item.kategori || 'Tanpa Kategori'}
                    </th>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">
                      {rupiahAtauKosong(item.total_penjualan)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-emerald-100 bg-emerald-50/70">
                  <th scope="row" className="px-3 py-2.5 text-left font-extrabold text-emerald-900">
                    Total Penjualan Bulanan
                  </th>
                  <td className="px-3 py-2.5 text-right font-black tabular-nums text-emerald-900">
                    {rupiahAtauKosong(data?.omzet_penjualan)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

    </div>
  );
}
