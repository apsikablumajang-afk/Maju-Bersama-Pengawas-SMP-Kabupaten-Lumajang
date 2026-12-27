import React, { useState, useRef, useEffect } from 'react';
import {
  LayoutDashboard,
  School,
  Users,
  GitBranch,
  Map as MapIcon,
  FileBarChart2,
  Megaphone,
  MessageSquarePlus,
  History,
  Settings,
  Bell,
  LogOut,
  Menu,
  X,
  CheckCheck,
  Link2,
} from 'lucide-react';
import {
  formatTimestamp,
  type NavMenuKey,
  type Notifikasi,
  type UserProfile,
} from '../types';

interface NavItem {
  key: NavMenuKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  badge?: number;
}

interface DashboardLayoutProps {
  profile: UserProfile;
  activeMenu: NavMenuKey;
  onSelectMenu: (key: NavMenuKey) => void;
  activePeriode: string;
  pendingCount: number;
  pendingRequestsCount: number;
  notifications: Notifikasi[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenAccessLink?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const MENU_TITLES: Record<NavMenuKey, string> = {
  ringkasan: 'Ringkasan',
  sekolah: 'Data Sekolah',
  pengawas: 'Data Pengawas',
  pembagian: 'Pembagian Sekolah Binaan',
  peta: 'Peta Sebaran Sekolah',
  laporan: 'Laporan & Rekapitulasi',
  pengumuman: 'Pengumuman',
  permohonan: 'Permohonan Perubahan',
  audit: 'Riwayat & Audit Aktivitas',
  profil: 'Pengaturan Profil',
};

export function DashboardLayout({
  profile,
  activeMenu,
  onSelectMenu,
  activePeriode,
  pendingCount,
  pendingRequestsCount,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onOpenAccessLink,
  onLogout,
  children,
}: DashboardLayoutProps) {
  const isAdmin = profile.role === 'super_admin';
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.statusBaca).length;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const navItems: NavItem[] = isAdmin
    ? [
        { key: 'ringkasan', label: 'Ringkasan', icon: LayoutDashboard },
        { key: 'sekolah', label: 'Data Sekolah', icon: School },
        { key: 'pengawas', label: 'Data Pengawas', icon: Users, badge: pendingCount },
        { key: 'pembagian', label: 'Pembagian Binaan', icon: GitBranch },
        { key: 'peta', label: 'Peta Sebaran', icon: MapIcon },
        { key: 'laporan', label: 'Laporan & Ekspor', icon: FileBarChart2 },
        { key: 'pengumuman', label: 'Pengumuman', icon: Megaphone },
        { key: 'permohonan', label: 'Permohonan', icon: MessageSquarePlus, badge: pendingRequestsCount },
        { key: 'audit', label: 'Audit Aktivitas', icon: History },
        { key: 'profil', label: 'Pengaturan Profil', icon: Settings },
      ]
    : [
        { key: 'ringkasan', label: 'Ringkasan', icon: LayoutDashboard },
        { key: 'sekolah', label: 'Data Sekolah', icon: School },
        { key: 'pengawas', label: 'Data Pengawas', icon: Users },
        { key: 'pembagian', label: 'Pembagian Binaan', icon: GitBranch },
        { key: 'peta', label: 'Peta Sebaran', icon: MapIcon },
        { key: 'laporan', label: 'Laporan & Ekspor', icon: FileBarChart2 },
        { key: 'pengumuman', label: 'Pengumuman', icon: Megaphone },
        { key: 'permohonan', label: 'Permohonan', icon: MessageSquarePlus },
        { key: 'profil', label: 'Pengaturan Profil', icon: Settings },
      ];

  const handleNavClick = (key: NavMenuKey) => {
    onSelectMenu(key);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-navy-900 text-slate-200 select-none">
      {/* Brand header */}
      <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-white tracking-tight leading-snug">
            RPS: RUANG PENGAWAS SEKOLAH
          </p>
          <p className="text-[11px] font-medium text-blue-200/85 tracking-wide leading-snug mt-0.5">
            SMP KABUPATEN LUMAJANG
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Tutup menu"
          className="lg:hidden text-slate-300 hover:text-white p-1"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation list */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeMenu === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-white/8 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge && item.badge > 0 ? (
                <span
                  className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-500 text-navy-950 font-semibold'
                  }`}
                >
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Bottom user summary */}
      <div className="p-3 border-t border-white/10">
        <div className="px-2 py-2 flex items-center gap-3 mb-2">
          {profile.photoUrl ? (
            <img
              src={profile.photoUrl}
              alt={profile.fullName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-navy-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {profile.fullName.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{profile.fullName}</p>
            <p className="text-[11px] text-blue-200/80 truncate">
              {isAdmin ? 'Super Admin' : 'Pengawas Sekolah'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Keluar Portal
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f4f6f9] flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] h-full z-10 shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar (clean, single-line controls) */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka navigasi"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2 text-sm">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap shrink-0">
                Portal
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <h1 className="font-semibold text-slate-900 truncate">
                {MENU_TITLES[activeMenu]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-600 bg-slate-100 rounded-md whitespace-nowrap"
              title={`Periode Tahun Pengawasan Aktif: ${activePeriode}`}
            >
              <span className="hidden xl:inline text-slate-500">Periode Aktif:</span>
              <span className="xl:hidden text-slate-500">Periode:</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">{activePeriode}</span>
            </span>

            {isAdmin && onOpenAccessLink && (
              <button
                type="button"
                onClick={onOpenAccessLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tautan Akses Pengawas</span>
              </button>
            )}

            {/* Notification Center */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifikasi"
                className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-amber-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      Notifikasi ({unreadCount} baru)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={onMarkAllRead}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Tandai semua
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Belum ada notifikasi.
                      </div>
                    ) : (
                      notifications.slice(0, 20).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => !n.statusBaca && onMarkRead(n.id)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                            n.statusBaca ? 'bg-white' : 'bg-blue-50/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className={`text-xs ${n.statusBaca ? 'font-medium text-slate-700' : 'font-semibold text-slate-900'}`}>
                              {n.judul}
                            </p>
                            {!n.statusBaca && (
                              <span className="w-2 h-2 rounded-full bg-blue-600 mt-1 shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                            {n.pesan}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-1.5">
                            {formatTimestamp(n.createdAt, true)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
