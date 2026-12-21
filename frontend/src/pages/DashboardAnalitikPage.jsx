import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Boxes, CalendarDays, Eye, EyeOff, PackageX, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { api, USE_MOCK } from '../services/api';
import { formatRupiah, isPrivacyModeEnabled } from '../utils/formatters';
import { useCacheRefresh } from '../hooks/useCacheRefresh';
import { AnimatedNumber } from '../components/common/AnimatedNumber';

function bulanLokalSekarang() {
  const sekarang = new Date();
  return `${sekarang.getFullYear()}-${String(sekarang.getMonth() + 1).padStart(2, '0')}`;
}

function isBulanValid(nilai) {
  return typeof nilai === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(nilai);
}

function bulanDariTanggalAcuan(tanggalAcuan) {
  const kandidat = typeof tanggalAcuan === 'string' ? tanggalAcuan.slice(0, 7) : '';
  return isBulanValid(kandidat) ? kandidat : bulanLokalSekarang();
}

function filterLaporanUntukBulan(bulan, kategori) {
  const [tahun, nomorBulan] = bulan.split('-').map(Number);
  const hariTerakhir = new Date(Date.UTC(tahun, nomorBulan, 0)).getUTCDate();
  const kategoriFilter = kategori === 'Tanpa Kategori' ? 'Umum' : kategori;
  return {
    dari: `${bulan}-01`,
    sampai: `${bulan}-${String(hariTerakhir).padStart(2, '0')}`,
    ...(kategoriFilter ? { kategori: kategoriFilter } : {}),
  };
}

function jalurIrisanPie(item) {
  const sudutMulai = (item.mulai / 100) * Math.PI * 2 - Math.PI / 2;
  const sudutAkhir = (item.akhir / 100) * Math.PI * 2 - Math.PI / 2;
  const titikMulai = {
    x: 50 + 50 * Math.cos(sudutMulai),
    y: 50 + 50 * Math.sin(sudutMulai),
  };
  const titikAkhir = {
    x: 50 + 50 * Math.cos(sudutAkhir),
    y: 50 + 50 * Math.sin(sudutAkhir),
  };
  const rentang = item.akhir - item.mulai;
  if (rentang >= 100) {
    return 'M 50 0 A 50 50 0 1 1 50 100 A 50 50 0 1 1 50 0 Z';
  }
  return `M 50 50 L ${titikMulai.x} ${titikMulai.y} A 50 50 0 ${rentang > 50 ? 1 : 0} 1 ${titikAkhir.x} ${titikAkhir.y} Z`;
}

export function DashboardAnalitikPage({
  tanggalAcuan,
  onNavigateToPengingat,
  onNavigateToLaporan,
}) {
  const bulanDiubahManual = useRef(false);
  const [bulan, setBulan] = useState(() => bulanDariTanggalAcuan(tanggalAcuan));
  const [data, setData] = useState(null);
  const [batchList, setBatchList] = useState([]);
  const [obatList, setObatList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [errorAnalitikKategori, setErrorAnalitikKategori] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [statusRisikoHover, setStatusRisikoHover] = useState(null);
  const [posisiTooltip, setPosisiTooltip] = useState(null);
  const [titikPenjualanHover, setTitikPenjualanHover] = useState(null);
  const [nominalTersembunyi, setNominalTersembunyi] = useState(() => isPrivacyModeEnabled());
  const [hiddenCards, setHiddenCards] = useState(() => {
    try {
      const raw = localStorage.getItem('simaaf_dashboard_hidden_cards');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    const sinkronPrivasi = () => {
      setNominalTersembunyi(isPrivacyModeEnabled());
      setHiddenCards({});
      try {
        localStorage.removeItem('simaaf_dashboard_hidden_cards');
      } catch {
        // abaikan bila storage tidak tersedia
      }
    };
    window.addEventListener('simaaf:privacy-changed', sinkronPrivasi);
    return () => window.removeEventListener('simaaf:privacy-changed', sinkronPrivasi);
  }, []);

  const isCardHidden = (label, isCurrency) => (
    hiddenCards[label] !== undefined
      ? Boolean(hiddenCards[label])
      : (isCurrency && nominalTersembunyi)
  );

  const toggleCardVisibility = (label, isCurrency) => {
    setHiddenCards((prev) => {
      const currentlyHidden = prev[label] !== undefined
        ? Boolean(prev[label])
        : (isCurrency && nominalTersembunyi);
      const next = { ...prev, [label]: !currentlyHidden };
      try {
        localStorage.setItem('simaaf_dashboard_hidden_cards', JSON.stringify(next));
      } catch {
        // abaikan bila storage tidak tersedia
      }
      return next;
    });
  };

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
    if (!senyap) {
      setError('');
      setErrorAnalitikKategori('');
    }
    try {
      const [hasilAnalitik, hasilBatch, hasilObat] = await Promise.allSettled([
        api.getDashboardAnalytics(bulan, { forceRefresh: manual }),
        api.getBatches({ forceRefresh: manual }),
        api.getObatList(),
      ]);

      if (hasilBatch.status === 'fulfilled') {
        setBatchList(Array.isArray(hasilBatch.value?.data) ? hasilBatch.value.data : []);
      }
      if (hasilObat.status === 'fulfilled') {
        setObatList(Array.isArray(hasilObat.value) ? hasilObat.value : []);
      }
      if (hasilBatch.status === 'rejected' || hasilObat.status === 'rejected') {
        const galatBatch = hasilBatch.status === 'rejected' ? hasilBatch.reason : null;
        const galatObat = hasilObat.status === 'rejected' ? hasilObat.reason : null;
        console.error('Gagal memuat batch atau obat untuk rekomendasi kategori:', galatBatch || galatObat);
        setErrorAnalitikKategori('Data batch atau obat tidak dapat dimuat. Rekomendasi kategori belum tersedia.');
      } else {
        setErrorAnalitikKategori('');
      }

      if (hasilAnalitik.status === 'rejected') throw hasilAnalitik.reason;
      setData(hasilAnalitik.value);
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

  const bulanAktif = isBulanValid(bulan) ? bulan : bulanDariTanggalAcuan(tanggalAcuan);
  const tanggalPeriode = new Date(`${bulanAktif}-01T00:00:00`);
  const periode = Number.isNaN(tanggalPeriode.getTime())
    ? bulanAktif
    : new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(tanggalPeriode);
  const rupiahAtauKosong = (nilai) => nilai === null || nilai === undefined ? '-' : formatRupiah(nilai);
  const metrics = [
    {
      label: 'Nilai Persediaan Aktif',
      description: 'Sisa stok aktif × harga beli batch',
      rawValue: data?.nilai_persediaan_aktif,
      isCurrency: true,
      formatter: (v) => formatRupiah(Math.round(v), { allowMask: false }),
      icon: Boxes,
      iconClass: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Jumlah Batch Berisiko',
      description: `ED ${periode} • risiko tinggi/retur lewat batas`,
      rawValue: Number(data?.jumlah_batch_berisiko || 0),
      isCurrency: false,
      formatter: (v) => new Intl.NumberFormat('id-ID').format(Math.round(v)),
      icon: AlertTriangle,
      iconClass: 'bg-amber-50 text-amber-700',
    },
    {
      label: 'Nilai Stok Kedaluwarsa',
      description: `Sisa stok lewat jendela retur • ED ${periode}`,
      rawValue: data?.nilai_stok_kedaluwarsa,
      isCurrency: true,
      formatter: (v) => formatRupiah(Math.round(v), { allowMask: false }),
      icon: PackageX,
      iconClass: 'bg-rose-50 text-rose-700',
    },
    {
      label: 'Omzet Penjualan Bulanan',
      description: data?.omzet_penjualan === null || data?.omzet_penjualan === undefined
        ? 'Transaksi atau harga beli belum tersedia'
        : `Penjualan umum & resep × harga beli batch • ${periode}`,
      rawValue: data?.omzet_penjualan,
      isCurrency: true,
      formatter: (v) => formatRupiah(Math.round(v), { allowMask: false }),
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
  const penjualanKategoriTerurut = [...penjualanKategori].sort(
    (a, b) => (Number(b.total_penjualan) || 0) - (Number(a.total_penjualan) || 0),
  );
  const penjualanKategoriMaks = Math.max(
    0,
    ...penjualanKategoriTerurut.map((item) => Number(item.total_penjualan) || 0),
  );
  const normalisasiKategori = (kategori) => String(kategori || 'Tanpa Kategori').trim().toLocaleLowerCase('id-ID');
  const kategoriDenganPenjualan = penjualanKategori
    .filter((item) => item.total_penjualan !== null
      && item.total_penjualan !== undefined
      && Number.isFinite(Number(item.total_penjualan)))
    .map((item) => ({
      ...item,
      kategori: item.kategori || 'Tanpa Kategori',
      nilai: Number(item.total_penjualan),
    }))
    .sort((a, b) => b.nilai - a.nilai || a.kategori.localeCompare(b.kategori));
  const obatPerId = new Map(obatList.map((obat) => [String(obat.id), obat]));
  const batchAktifDenganKategori = batchList
    .filter((batch) => Number(batch.jumlah_saat_ini) > 0
      && !['sudah_diretur', 'dibuang'].includes(batch.status_retur)
      && batch.status_batch !== 'dibuang')
    .map((batch) => {
      const obat = obatPerId.get(String(batch.obat_id ?? batch.obat?.id));
      return {
        ...batch,
        kategori: batch.kategori || batch.obat?.kategori || obat?.kategori || 'Tanpa Kategori',
        nama_obat: batch.nama_obat || batch.obat?.nama_obat || obat?.nama_obat || obat?.nama || 'Obat tanpa nama',
        satuan: batch.satuan || batch.obat?.satuan || obat?.satuan || 'unit',
      };
    });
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
    const tanggalSah = !Number.isNaN(tanggal.getTime());
    const nilai = angkaPenjualan12Bulan[index];
    return {
      bulanKey: item.bulan,
      bulan: tanggalSah ? new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(tanggal) : String(item.bulan || '-'),
      label: tanggalSah ? new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(tanggal) : String(item.bulan || '-'),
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
  const irisanRisikoAktif = irisanStatusRisiko.find(
    (item) => item.status_risiko === statusRisikoHover,
  );
  const bukaPengingatUntukRisiko = (status) => {
    const tab = status === 'tinggi'
      ? 'lewat_batas'
      : status === 'sedang'
        ? 'kedaluwarsa'
        : 'retur';
    onNavigateToPengingat?.(tab);
  };
  const rekomendasi = [];
  const jumlahBatchBerisiko = Number(data?.jumlah_batch_berisiko) || 0;
  const nilaiStokKedaluwarsa = Number(data?.nilai_stok_kedaluwarsa);
  const jumlahRisikoTinggi = distribusiStatusRisiko
    .filter((item) => item.status_risiko === 'tinggi')
    .reduce((total, item) => total + (Number(item.jumlah_batch) || 0), 0);
  const jumlahRisikoSedang = distribusiStatusRisiko
    .filter((item) => item.status_risiko === 'sedang')
    .reduce((total, item) => total + (Number(item.jumlah_batch) || 0), 0);
  const ringkasObatBerdasarkanRisiko = (kategori, statusRisiko) => {
    const obatTerkait = new Map();
    batchAktifDenganKategori
      .filter((batch) => normalisasiKategori(batch.kategori) === normalisasiKategori(kategori)
        && batch.status_risiko === statusRisiko)
      .forEach((batch) => {
        const kunciObat = String(batch.obat_id ?? batch.obat?.id ?? batch.nama_obat);
        const ringkasan = obatTerkait.get(kunciObat) || {
          nama: batch.nama_obat,
          jumlahBatch: 0,
          jumlahStok: 0,
          satuan: batch.satuan,
        };
        ringkasan.jumlahBatch += 1;
        ringkasan.jumlahStok += Number(batch.jumlah_saat_ini) || 0;
        obatTerkait.set(kunciObat, ringkasan);
      });
    return [...obatTerkait.values()];
  };
  const formatDaftarObat = (obatTerkait) => obatTerkait
    .map((obat) => `${obat.nama} (${obat.jumlahBatch} batch, stok ${new Intl.NumberFormat('id-ID').format(obat.jumlahStok)} ${obat.satuan})`)
    .join('; ');

  if (jumlahBatchBerisiko > 0) {
    rekomendasi.push({
      judul: 'Tindak lanjuti risiko pada periode terpilih',
      detail: `${new Intl.NumberFormat('id-ID').format(jumlahBatchBerisiko)} batch memenuhi kriteria risiko dengan tanggal kedaluwarsa pada ${periode}. Tinjau tindakan sesuai status batch.`,
      aksi: 'Buka pengingat',
      jalankan: () => onNavigateToPengingat?.('lewat_batas'),
      warna: 'rose',
      ikon: AlertTriangle,
    });
  }

  if (jumlahRisikoTinggi > 0 || jumlahRisikoSedang > 0) {
    rekomendasi.push({
      judul: 'Tindak lanjuti batch risiko tinggi dan sedang',
      detail: `Diagram menunjukkan ${new Intl.NumberFormat('id-ID').format(jumlahRisikoTinggi)} batch aktif berisiko tinggi dan ${new Intl.NumberFormat('id-ID').format(jumlahRisikoSedang)} berisiko sedang dari berbagai bulan ED. Prioritaskan batch risiko tinggi, lalu pantau batas retur batch risiko sedang.`,
      aksi: 'Buka pengingat prioritas',
      jalankan: () => bukaPengingatUntukRisiko(jumlahRisikoTinggi > 0 ? 'tinggi' : 'sedang'),
      warna: jumlahRisikoTinggi > 0 ? 'rose' : 'amber',
      ikon: AlertTriangle,
    });
  }

  if (!errorAnalitikKategori && kategoriDenganPenjualan.length >= 2) {
    const kategoriTertinggi = kategoriDenganPenjualan[0];
    const kategoriTerendah = kategoriDenganPenjualan[kategoriDenganPenjualan.length - 1];
    const obatRisikoRendah = ringkasObatBerdasarkanRisiko(kategoriTertinggi.kategori, 'rendah');
    const obatRisikoTinggi = ringkasObatBerdasarkanRisiko(kategoriTerendah.kategori, 'tinggi');

    rekomendasi.push({
      judul: 'Prioritaskan stok kategori penjualan tertinggi',
      detail: `Kategori dengan penjualan tertinggi tercatat adalah ${kategoriTertinggi.kategori} (${rupiahAtauKosong(kategoriTertinggi.nilai)}). Obat dengan batch risiko rendah: ${obatRisikoRendah.length > 0 ? formatDaftarObat(obatRisikoRendah) : 'belum ditemukan pada stok aktif'}. Pertimbangkan sebagai prioritas pemantauan/pengadaan setelah memeriksa kebutuhan dan stok tersedia.`,
      aksi: 'Lihat kategori',
      jalankan: () => onNavigateToLaporan?.(filterLaporanUntukBulan(bulan, kategoriTertinggi.kategori)),
      warna: 'emerald',
      ikon: Boxes,
    });

    rekomendasi.push({
      judul: 'Evaluasi pergerakan kategori penjualan terendah',
      detail: `Di antara kategori dengan transaksi tercatat, penjualan terendah adalah ${kategoriTerendah.kategori} (${rupiahAtauKosong(kategoriTerendah.nilai)}). Obat dengan batch risiko tinggi: ${obatRisikoTinggi.length > 0 ? formatDaftarObat(obatRisikoTinggi) : 'belum ditemukan pada stok aktif'}. Evaluasi pergerakan penjualan dan rencana stok untuk kategori ini.`,
      aksi: 'Lihat kategori',
      jalankan: () => onNavigateToLaporan?.(filterLaporanUntukBulan(bulan, kategoriTerendah.kategori)),
      warna: 'amber',
      ikon: TrendingDown,
    });
  }

  if (Number.isFinite(nilaiStokKedaluwarsa) && nilaiStokKedaluwarsa > 0) {
    rekomendasi.push({
      judul: 'Tindak lanjuti stok kedaluwarsa',
      detail: `Nilai stok yang melewati jendela retur pada ${periode} sebesar ${rupiahAtauKosong(nilaiStokKedaluwarsa)}. Evaluasi retur atau penanganan sesuai SOP.`,
      aksi: 'Lihat pengingat',
      jalankan: () => onNavigateToPengingat?.('kedaluwarsa'),
      warna: 'amber',
      ikon: PackageX,
    });
  }

  const indeksBulanTerpilih = titikPenjualan.findIndex((titik) => titik.bulanKey === bulan);
  const penjualanTerpilih = indeksBulanTerpilih >= 0 ? titikPenjualan[indeksBulanTerpilih] : null;
  const penjualanSebelumnya = indeksBulanTerpilih > 0 ? titikPenjualan[indeksBulanTerpilih - 1] : null;
  if (penjualanTerpilih && penjualanSebelumnya?.nilai > 0) {
    const perubahanPenjualan = (penjualanTerpilih.nilai - penjualanSebelumnya.nilai) / penjualanSebelumnya.nilai;
    if (perubahanPenjualan <= -0.2) {
      rekomendasi.push({
        judul: 'Evaluasi tren penjualan',
        detail: `Jumlah unit terjual turun ${new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 0 }).format(Math.abs(perubahanPenjualan))} dibanding bulan sebelumnya. Tinjau kebutuhan pengadaan dan stok berdasarkan pergerakan terbaru.`,
        aksi: 'Lihat laporan',
        jalankan: () => onNavigateToLaporan?.(filterLaporanUntukBulan(bulan)),
        warna: 'amber',
        ikon: TrendingDown,
      });
    } else if (perubahanPenjualan >= 0.2) {
      rekomendasi.push({
        judul: 'Sesuaikan stok dengan kenaikan penjualan',
        detail: `Jumlah unit terjual naik ${new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 0 }).format(perubahanPenjualan)} dibanding bulan sebelumnya. Pantau ketersediaan stok agar sesuai dengan tren.`,
        aksi: 'Lihat laporan',
        jalankan: () => onNavigateToLaporan?.(filterLaporanUntukBulan(bulan)),
        warna: 'sky',
        ikon: TrendingUp,
      });
    }
  }

  if (rekomendasi.length === 0 && !loading && !error) {
    rekomendasi.push({
      judul: 'Pertahankan pemantauan rutin',
      detail: data?.nilai_stok_kedaluwarsa === null || data?.nilai_stok_kedaluwarsa === undefined
        ? 'Belum ada temuan yang dapat disimpulkan dari data saat ini. Lengkapi harga acuan dan pencatatan transaksi agar analisis lebih akurat.'
        : 'Tidak ada batch berisiko atau nilai stok kedaluwarsa yang terdeteksi pada periode ini. Pantau kembali setiap pergantian periode.',
      warna: 'emerald',
      ikon: TrendingUp,
    });
  }

  return (
    <div className="space-y-2.5">
      <section className="relative overflow-hidden rounded-2xl border border-[#BEE5D2] bg-gradient-to-br from-[#F3FBF7] via-[#E5F6EE] to-[#D2EFE1] p-3 sm:p-4 shadow-[0_4px_18px_rgba(5,150,105,0.07)]">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/40 blur-2xl" />
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 shadow-2xs">
                <span className={`h-1.5 w-1.5 rounded-full ${USE_MOCK ? 'bg-amber-500' : 'bg-emerald-600'}`} />
                {USE_MOCK ? 'Mode Simulasi' : 'Data Backend'}
              </span>
              <span className="text-[11px] font-semibold text-slate-600">
                Periode: <strong className="text-slate-800">{periode}</strong>
              </span>
            </div>
            <h1 className="mt-1.5 text-base font-black tracking-tight text-slate-950 sm:text-lg">
              Analitik Persediaan & Penjualan
            </h1>
            <p className="text-[11px] font-medium leading-relaxed text-slate-600">
              Ringkasan nilai stok aktif, risiko, kedaluwarsa, dan omzet berdasarkan periode.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-xl border border-white bg-white/90 px-2.5 py-1.5 shadow-2xs">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span className="text-[11px] font-bold text-slate-600">Bulan</span>
              <input
                type="month"
                value={bulanAktif}
                onChange={(event) => {
                  const nilai = event.target.value;
                  if (isBulanValid(nilai)) {
                    bulanDiubahManual.current = true;
                    setBulan(nilai);
                  } else {
                    bulanDiubahManual.current = false;
                    setBulan(bulanDariTanggalAcuan(tanggalAcuan));
                  }
                }}
                className="min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                aria-label="Pilih bulan analitik"
              />
            </label>
            <button
              type="button"
              onClick={() => muatAnalitik(true)}
              disabled={refreshing || loading}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white bg-white/90 px-3 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-emerald-300 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
          </div>
        </div>
      </section>

      {USE_MOCK && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
          Tampilan sedang memakai data simulasi. Untuk membaca PostgreSQL, atur <code className="font-bold">VITE_USE_MOCK=false</code> dan jalankan backend dengan <code className="font-bold">DATABASE_URL</code>.
        </p>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {adaNilaiBelumTersedia && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
          Sebagian nilai belum dapat dihitung. Pastikan harga beli batch atau harga acuan obat tersedia dan data transaksi bulan terpilih sudah tercatat.
        </p>
      )}

      <section aria-label="Ringkasan analitik" className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 stagger-children">
        {loading
          ? [1, 2, 3, 4].map((item) => (
            <div key={item} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))
          : metrics.map(({ label, description, rawValue, isCurrency, formatter, icon: Icon, iconClass }) => {
            const kartuDisembunyikan = isCardHidden(label, isCurrency);
            return (
              <article key={label} className="animate-page-enter flex min-h-[96px] flex-col justify-between space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-[11px] font-bold text-slate-500">{label}</h2>
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="whitespace-nowrap text-base font-black tracking-tight text-slate-950 tabular-nums xl:text-lg">
                    {error
                      ? '-'
                      : kartuDisembunyikan
                        ? (isCurrency ? 'Rp •••••••' : '•••••')
                        : <AnimatedNumber value={rawValue} formatter={formatter} />}
                  </p>
                  <button
                    type="button"
                    onClick={() => toggleCardVisibility(label, isCurrency)}
                    aria-pressed={kartuDisembunyikan}
                    aria-label={kartuDisembunyikan ? `Tampilkan ${label}` : `Sembunyikan ${label}`}
                    title={kartuDisembunyikan ? 'Tampilkan angka' : 'Sembunyikan angka'}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  >
                    {kartuDisembunyikan ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-[10.5px] font-medium text-slate-500 truncate" title={description}>{description}</p>
              </article>
            );
          })}
      </section>

      <div className="grid grid-cols-1 items-stretch gap-2.5 lg:grid-cols-3">
      <section aria-label="Persentase status risiko batch" className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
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
          <div className="mt-3 flex flex-col items-center gap-3">
            {totalBatchStatusRisiko === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-3 text-xs font-medium text-slate-500">
                Belum ada batch dengan status risiko.
              </p>
            ) : (
              <div
                role="group"
                aria-label={`Diagram pie status risiko dari ${new Intl.NumberFormat('id-ID').format(totalBatchStatusRisiko)} batch. Arahkan kursor ke irisan untuk melihat persentase.`}
                className="relative h-32 w-32 shrink-0 rounded-full animate-pie-pop"
                style={{
                  background: `conic-gradient(${irisanStatusRisiko.map((item) => (
                    `${warnaStatusRisiko[item.status_risiko] || '#64748b'} ${item.mulai}% ${item.akhir}%`
                  )).join(', ')})`,
                }}
                onPointerMove={(event) => {
                  const batas = event.currentTarget.getBoundingClientRect();
                  const x = event.clientX - batas.left;
                  const y = event.clientY - batas.top;
                  const xTengah = x - batas.width / 2;
                  const yTengah = y - batas.height / 2;
                  const sudut = (Math.atan2(yTengah, xTengah) * 180 / Math.PI + 450) % 360;
                  const posisi = sudut / 3.6;
                  const irisan = irisanStatusRisiko.find(
                    (item) => posisi >= item.mulai && posisi < item.akhir,
                  );
                  setStatusRisikoHover(irisan?.status_risiko || null);
                  setPosisiTooltip({ x, y });
                }}
                onPointerLeave={() => {
                  setStatusRisikoHover(null);
                  setPosisiTooltip(null);
                }}
              >
                <svg
                  className="absolute inset-0 h-full w-full"
                  viewBox="0 0 100 100"
                >
                  {irisanStatusRisiko.map((item) => (
                    <path
                      key={item.status_risiko}
                      d={jalurIrisanPie(item)}
                      fill="transparent"
                      stroke="#fff"
                      strokeLinejoin="round"
                      strokeWidth={statusRisikoHover === item.status_risiko ? '2.5' : '1.25'}
                      role="button"
                      tabIndex={0}
                      aria-label={`${labelStatusRisiko(item.status_risiko)}, ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(item.persentase)} persen. Buka Retur & Kedaluwarsa.`}
                      className="cursor-pointer focus-visible:stroke-slate-900"
                      onClick={(event) => {
                        event.stopPropagation();
                        bukaPengingatUntukRisiko(item.status_risiko);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          bukaPengingatUntukRisiko(item.status_risiko);
                        }
                      }}
                    />
                  ))}
                  <circle
                    cx="50"
                    cy="50"
                    r="49.25"
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="1.5"
                    pointerEvents="none"
                  />
                </svg>
                {statusRisikoHover && posisiTooltip && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute whitespace-nowrap rounded-lg bg-slate-900/90 px-2 py-1 text-[10px] font-bold tabular-nums text-white shadow"
                    style={{ left: `${posisiTooltip.x + 10}px`, top: `${posisiTooltip.y + 10}px` }}
                  >
                    {new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(
                      irisanRisikoAktif?.persentase || 0,
                    )}%
                  </span>
                )}
              </div>
            )}
            <ul className="w-full space-y-1.5">
              {irisanStatusRisiko.map((item) => (
                <li
                  key={item.status_risiko}
                  className="flex items-center justify-between gap-3 text-xs"
                  onPointerEnter={() => {
                    setStatusRisikoHover(item.status_risiko);
                    setPosisiTooltip(null);
                  }}
                  onPointerLeave={() => setStatusRisikoHover(null)}
                >
                  <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-700">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: warnaStatusRisiko[item.status_risiko] || '#64748b' }}
                    />
                    <button
                      type="button"
                      onClick={() => bukaPengingatUntukRisiko(item.status_risiko)}
                      className={`rounded border px-1.5 py-0.5 transition-colors ${
                        statusRisikoHover === item.status_risiko
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                          : 'border-transparent'
                      }`}
                    >
                      {labelStatusRisiko(item.status_risiko)}
                      {statusRisikoHover === item.status_risiko && (
                        <span className="ml-1 tabular-nums">
                          {new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(item.persentase)}%
                        </span>
                      )}
                    </button>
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

      <section aria-label="Diagram garis penjualan 12 bulan terakhir" className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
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
          <div className="relative mt-3 w-full">
            <svg
              viewBox="0 0 520 210"
              role="img"
              aria-label={`Diagram garis jumlah unit terjual selama 12 bulan hingga ${periode}`}
              className="block h-auto w-full overflow-visible"
            >
              <defs>
                <linearGradient id="salesAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
                </linearGradient>
              </defs>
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
              <path key={`area-${bulan}`} d={areaPenjualan} fill="url(#salesAreaGrad)" className="animate-chart-area" />
              <path key={`line-${bulan}`} d={jalurPenjualan} pathLength="1" fill="none" stroke="#059669" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" className="animate-chart-line" />
              {titikPenjualanHover && (
                <line
                  x1={titikPenjualanHover.x}
                  y1="26"
                  x2={titikPenjualanHover.x}
                  y2="162"
                  stroke="#10b981"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                  opacity="0.55"
                  pointerEvents="none"
                />
              )}
              {titikPenjualan.map((titik, index) => {
                const perbaruiHoverTitik = (event) => {
                  const batas = event.currentTarget.ownerSVGElement.getBoundingClientRect();
                  setTitikPenjualanHover({
                    ...titik,
                    x: event.clientX - batas.left,
                    y: event.clientY - batas.top,
                  });
                };
                return (
                  <g key={titik.label}>
                    <circle
                      cx={titik.x}
                      cy={titik.y}
                      r="32"
                      fill="transparent"
                      role="button"
                      tabIndex={0}
                      aria-label={`Buka riwayat barang keluar bulan ${titik.label}`}
                      className="cursor-pointer focus-visible:stroke-slate-900"
                      onClick={() => onNavigateToLaporan?.(filterLaporanUntukBulan(titik.bulanKey))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onNavigateToLaporan?.(filterLaporanUntukBulan(titik.bulanKey));
                        }
                      }}
                      onPointerEnter={perbaruiHoverTitik}
                      onPointerMove={perbaruiHoverTitik}
                      onPointerLeave={() => setTitikPenjualanHover(null)}
                    />
                    {titikPenjualanHover?.label === titik.label && (
                      <circle
                        cx={titik.x}
                        cy={titik.y}
                        r="7"
                        fill="#fff"
                        stroke="#047857"
                        strokeWidth="2.5"
                        pointerEvents="none"
                      />
                    )}
                    <circle
                      key={`dot-${bulan}-${titik.label}`}
                      cx={titik.x}
                      cy={titik.y}
                      r="4"
                      fill="#fff"
                      stroke="#059669"
                      strokeWidth="2.5"
                      pointerEvents="none"
                      className="animate-chart-dot"
                      style={{ animationDelay: `${140 + index * 55}ms` }}
                    >
                      <title>{`${titik.label}: ${new Intl.NumberFormat('id-ID').format(titik.nilai)} unit`}</title>
                    </circle>
                    <text x={titik.x} y="190" textAnchor="middle" fill="#64748b" fontSize="9">
                      {titik.bulan}
                    </text>
                  </g>
                );
              })}
            </svg>
            {titikPenjualanHover && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute whitespace-nowrap rounded-lg bg-slate-900/90 px-2 py-1 text-[10px] font-bold text-white shadow"
                style={{
                  left: `${titikPenjualanHover.x + 10}px`,
                  top: `${titikPenjualanHover.y + 10}px`,
                }}
              >
                {titikPenjualanHover.label}: {new Intl.NumberFormat('id-ID').format(titikPenjualanHover.nilai)} unit
              </span>
            )}
          </div>
        )}
      </section>
      <section aria-label="Diagram batang horizontal penjualan per kategori" className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">Penjualan per Kategori</h2>
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">
              Penjualan umum & resep × harga beli batch.
            </p>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
            {periode}
          </span>
        </div>

        {loading ? (
          <div className="mt-3 h-10 animate-pulse rounded-lg bg-slate-100" />
        ) : error ? (
          <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            Matriks penjualan tidak dapat dimuat.
          </p>
        ) : penjualanKategori.length === 0 ? (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-3 text-xs font-medium text-slate-500">
            Belum ada transaksi keluar pada bulan {periode}.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5" role="list">
            {penjualanKategoriTerurut.map((item, index) => {
              const nilai = Number(item.total_penjualan) || 0;
              const lebarBatang = penjualanKategoriMaks > 0
                ? (Math.max(0, nilai) / penjualanKategoriMaks) * 100
                : 0;
              const kategori = item.kategori || 'Tanpa Kategori';
              return (
                <div key={item.kategori} role="listitem">
                  <button
                    type="button"
                    aria-label={`Buka riwayat barang keluar kategori ${kategori} bulan ${periode}`}
                    onClick={() => onNavigateToLaporan?.(filterLaporanUntukBulan(bulan, kategori))}
                    className="w-full rounded-lg p-0.5 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                  >
                    <span className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[11.5px]">
                      <span className="font-semibold text-slate-700">{kategori}</span>
                      <span className="font-bold tabular-nums text-slate-900">
                        {rupiahAtauKosong(item.total_penjualan)}
                      </span>
                    </span>
                    <span aria-hidden="true" className="block h-2.5 overflow-hidden rounded-full bg-slate-100">
                      <span
                        className="block h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-400 transition-[width] animate-bar-grow"
                        style={{ width: `${lebarBatang}%`, animationDelay: `${index * 65}ms` }}
                      />
                    </span>
                  </button>
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-2 rounded-lg border-t-2 border-emerald-100 bg-emerald-50/70 px-2.5 py-2 text-xs">
              <span className="font-extrabold text-emerald-900">Total Bulanan</span>
              <span className="font-black tabular-nums text-emerald-900">
                {nominalTersembunyi
                  ? 'Rp •••••••'
                  : <AnimatedNumber value={data?.omzet_penjualan} formatter={(v) => formatRupiah(Math.round(v))} />}
              </span>
            </div>
          </div>
        )}
      </section>
      </div>

      <section aria-label="Rekomendasi berdasarkan analitik" className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900">Rekomendasi Operasional</h2>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500">
            Saran berdasarkan KPI persediaan, distribusi risiko, dan tren penjualan {periode}.
          </p>
        </div>
        {loading ? (
          <div className="mt-4 h-16 animate-pulse rounded-xl bg-slate-100" />
        ) : error ? (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            Rekomendasi belum dapat dibuat karena data analitik gagal dimuat.
          </p>
        ) : (
          <>
            {errorAnalitikKategori && (
              <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                {errorAnalitikKategori}
              </p>
            )}
            {kategoriDenganPenjualan.length === 0 && !errorAnalitikKategori && (
              <p role="status" className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                {penjualanKategori.length === 0
                  ? `Belum ada transaksi untuk membandingkan kategori pada ${periode}.`
                  : 'Nilai penjualan kategori belum tersedia untuk menentukan kategori tertinggi dan terendah.'}
              </p>
            )}
            {kategoriDenganPenjualan.length === 1 && (
              <p role="status" className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                Perbandingan kategori tertinggi dan terendah memerlukan transaksi pada sedikitnya dua kategori.
              </p>
            )}
            <ul className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2">
              {rekomendasi.map(({ judul, detail, aksi, jalankan, warna, ikon: Icon }) => (
                <li
                  key={judul}
                  className={`rounded-xl border p-3 ${
                    warna === 'rose'
                      ? 'border-rose-200 bg-rose-50/70'
                      : warna === 'amber'
                        ? 'border-amber-200 bg-amber-50/70'
                        : warna === 'sky'
                          ? 'border-sky-200 bg-sky-50/70'
                          : 'border-emerald-200 bg-emerald-50/70'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${
                      warna === 'rose'
                        ? 'text-rose-700'
                        : warna === 'amber'
                          ? 'text-amber-700'
                          : warna === 'sky'
                            ? 'text-sky-700'
                            : 'text-emerald-700'
                    }`} />
                    <div className="min-w-0">
                      <h3 className="text-xs font-extrabold text-slate-900">{judul}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{detail}</p>
                      {aksi && (
                        <button
                          type="button"
                          onClick={jalankan}
                          className="mt-2 text-xs font-bold text-emerald-800 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-950"
                        >
                          {aksi}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

    </div>
  );
}
