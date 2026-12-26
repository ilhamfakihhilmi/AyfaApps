import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  Heart,
  Home,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  Users,
  Wallet,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { useApp } from './AppContext';
import { AyFaLogo } from '../components/UI';
import { QuickAddSheet } from '../components/QuickAddSheet';

const NAV_ITEMS = [
  { to: '/', label: 'Beranda', icon: Home, end: true },
  { to: '/keuangan', label: 'Keuangan', icon: Wallet },
  { to: '/kalender', label: 'Kalender', icon: CalendarDays },
  { to: '/maintenance', label: 'Maintenance', icon: Wrench },
  { to: '/berdua', label: 'Berdua', icon: Heart },
];

export function AppShell() {
  const {
    user,
    family,
    mode,
    devAccounts,
    loginDev,
    theme,
    toggleTheme,
    simpleMode,
    toggleSimpleMode,
    isOnline,
    offlineCount,
    quickAddOpen,
    setQuickAddOpen,
    toast,
  } = useApp();
  const navigate = useNavigate();

  const partnerCandidates = devAccounts.filter((a) => a.familyId === family?.id && a.uid !== user?.uid);
  const nextPartner = partnerCandidates[0];

  const handleQuickSwitch = async () => {
    if (!nextPartner) return;
    await loginDev(nextPartner.uid);
    toast(`Beralih ke akun ${nextPartner.displayName} (${nextPartner.role})`, 'info');
  };

  return (
    <div className="min-h-screen bg-cream dark:bg-dark-bg flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-cream/90 dark:bg-dark-bg/90 backdrop-blur-md border-b border-slate-200/70 dark:border-dark-border">
        <div className="max-w-3xl mx-auto px-3.5 sm:px-5 h-16 flex items-center justify-between gap-2">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <AyFaLogo size={34} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-extrabold tracking-tight text-teal-deep dark:text-teal-200">AyFa</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral">
                  {user?.role || 'Keluarga'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[140px] sm:max-w-[240px]">
                {family?.name || 'Ruang Keluarga'} • {user?.displayName}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {mode === 'dev' && nextPartner && (
              <button
                onClick={handleQuickSwitch}
                title={`Ganti ke ${nextPartner.displayName}`}
                className="min-h-[38px] px-2.5 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-100 text-[11px] font-bold flex items-center gap-1 hover:opacity-90"
              >
                <Users className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">{nextPartner.displayName}</span>
              </button>
            )}
            <button
              onClick={() => navigate('/praktis?tab=cari')}
              aria-label="Cari & Alat Praktis"
              className="touch-target flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-dark-border"
            >
              <Search className="w-4.5 h-4.5 w-[18px] h-[18px]" />
            </button>
            <button
              onClick={toggleSimpleMode}
              title={simpleMode ? 'Matikan Mode Simpel' : 'Aktifkan Mode Simpel'}
              aria-label="Mode Simpel"
              className={`touch-target flex items-center justify-center rounded-xl transition-colors ${
                simpleMode
                  ? 'bg-coral text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-dark-border'
              }`}
            >
              <Sparkles className="w-[18px] h-[18px]" />
            </button>
            <button
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="touch-target flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-dark-border"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>
          </div>
        </div>

        {(!isOnline || offlineCount > 0) && (
          <div className="bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 text-[11px] font-semibold px-4 py-1.5 text-center flex items-center justify-center gap-1.5">
            <WifiOff className="w-3.5 h-3.5" />
            {!isOnline
              ? `Mode Offline • ${offlineCount} transaksi menunggu sinkronisasi`
              : `${offlineCount} transaksi offline sedang menunggu koneksi stabil`}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-3xl mx-auto px-3.5 sm:px-5 pt-4 pb-28">
        <Outlet />
      </main>

      {/* Floating Quick Add (+) */}
      <button
        onClick={() => setQuickAddOpen(true)}
        aria-label="Catat cepat"
        className="fixed right-4 bottom-24 sm:right-6 sm:bottom-24 z-40 w-14 h-14 rounded-2xl bg-coral hover:bg-coral-dark text-white shadow-lg shadow-coral/35 flex items-center justify-center active:scale-95 transition-transform"
      >
        <Plus className="w-7 h-7 stroke-[2.5]" />
      </button>

      {/* Bottom Navigation */}
      <nav
        aria-label="Navigasi utama"
        className="fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-dark-card/95 backdrop-blur-md border-t border-slate-200/80 dark:border-dark-border shadow-nav pb-safe"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-5 px-1 pt-1.5">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 min-h-[50px] rounded-xl text-[10px] font-bold transition-colors ${
                  isActive
                    ? 'text-teal-deep dark:text-teal-300'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex items-center justify-center w-9 h-7 rounded-xl transition-colors ${
                      isActive ? 'bg-teal-soft dark:bg-teal-deep/50' : ''
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate max-w-[68px]">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
    </div>
  );
}
