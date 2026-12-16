import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  Boxes,
  BellRing,
  ClipboardCheck,
  CalendarDays,
  FileBarChart2,
  Settings,
  ShieldAlert,
  LayoutGrid,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function BottomNav({ activePage, setActivePage, urgentCount = 0 }) {
  const { isAdmin } = useAuth();
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  useEffect(() => {
    setShowMoreMenu(false);
  }, [activePage, isAdmin]);

  const navItems = isAdmin
    ? [
        { id: 'dashboard', label: 'Beranda', icon: LayoutDashboard },
        { id: 'faktur', label: 'Faktur', icon: FileSpreadsheet },
        { id: 'inventori', label: 'Stok', icon: Boxes },
        { id: 'pengingat', label: 'Retur', icon: BellRing, badge: urgentCount },
        { id: 'lainnya', label: 'Lainnya', icon: LayoutGrid, isMore: true },
      ]
    : [
        { id: 'faktur', label: 'Faktur', icon: FileSpreadsheet },
        { id: 'inventori', label: 'Stok', icon: Boxes },
        { id: 'pengingat', label: 'Retur', icon: BellRing, badge: urgentCount },
        { id: 'penyesuaian', label: 'Opname', icon: ClipboardCheck },
        { id: 'lainnya', label: 'Lainnya', icon: LayoutGrid, isMore: true },
      ];

  const moreItems = [
    ...(isAdmin
      ? [
          {
            id: 'penyesuaian',
            label: 'Stok Opname',
            desc: 'Cek fisik rak & migrasi stok',
            icon: ClipboardCheck,
          },
        ]
      : []),
    {
      id: 'prediksi-risiko',
      label: 'Cek Risiko AI',
      desc: 'Simulasi prediksi risiko kedaluwarsa',
      icon: ShieldAlert,
    },
    {
      id: 'laporan',
      label: 'Laporan & Audit',
      desc: 'Riwayat opname, retur & pemusnahan',
      icon: FileBarChart2,
    },
    {
      id: 'kalender',
      label: 'Kalender PBF',
      desc: 'Jadwal batas retur & hari libur',
      icon: CalendarDays,
    },
    {
      id: 'pengaturan',
      label: 'Pengaturan',
      desc: 'Preferensi, AI & panduan SOP',
      icon: Settings,
    },
  ];

  const isMoreActive = moreItems.some((item) => item.id === activePage);

  return (
    <>
      {showMoreMenu && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[1px] md:hidden"
          onClick={() => setShowMoreMenu(false)}
        >
          <div
            data-testid="mobile-more-menu"
            className="absolute bottom-20 right-3 left-3 max-w-sm ml-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-2 space-y-1"
            onClick={(e) => e.stopPropagation()}
          >
            {moreItems.map((sub) => {
              const SubIcon = sub.icon;
              const active = activePage === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  data-testid={`more-nav-${sub.id}`}
                  onClick={() => {
                    setShowMoreMenu(false);
                    setActivePage(sub.id);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition cursor-pointer min-h-[48px] ${
                    active
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80'
                      : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <SubIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold truncate">{sub.label}</p>
                      <p className="text-[10.5px] text-slate-500 truncate">{sub.desc}</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <nav
        data-testid="mobile-bottom-nav"
        aria-label="Navigasi Bawah"
        className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.05)] z-30 md:hidden"
      >
        <div className="flex items-center justify-around h-16 max-w-lg mx-auto px-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.isMore ? isMoreActive || showMoreMenu : activePage === item.id;

            return (
              <button
                key={item.id}
                type="button"
                data-testid={`bottom-nav-${item.id}`}
                onClick={() => {
                  if (item.isMore) {
                    setShowMoreMenu((prev) => !prev);
                  } else {
                    setShowMoreMenu(false);
                    setActivePage(item.id);
                  }
                }}
                className={`relative flex flex-col items-center justify-center flex-1 h-full gap-1 transition-colors ${
                  isActive ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-800'
                }`}
                aria-label={item.label}
                aria-current={isActive && !item.isMore ? 'page' : undefined}
                aria-expanded={item.isMore ? showMoreMenu : undefined}
              >
                <div
                  className={`relative flex items-center justify-center px-3.5 py-1 rounded-full transition-colors ${
                    isActive ? 'bg-emerald-600 text-white shadow-xs shadow-emerald-600/25' : ''
                  }`}
                >
                  <Icon size={18} strokeWidth={isActive ? 2.4 : 2} />
                  {item.badge > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white font-bold text-[9px] flex items-center justify-center border-2 border-white tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] tracking-tight leading-none ${
                    isActive ? 'font-bold text-emerald-700' : 'font-semibold text-slate-500'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
