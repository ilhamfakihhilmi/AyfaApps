import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Bell,
  CalendarDays,
  ChevronDown,
  Heart,
  Home,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Wallet,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { useApp } from './AppContext';
import { api } from '../lib/api';
import { hasShownOSNotif, markShownOSNotif, showDeviceNotification, subscribeToWebPush } from '../lib/osNotify';
import { AyFaLogo } from '../components/UI';
import { QuickAddSheet } from '../components/QuickAddSheet';
import { AccountFamilySheet } from '../components/AccountFamilySheet';
import { SimpleModeConfigSheet } from '../components/SimpleModeConfigSheet';
import { TxConfirmSheet } from '../components/TxConfirmSheet';
import { AdzanFloatingBanner } from '../components/AdzanFloatingBanner';
import { attachGlobalAudioUnlockOnce, playAdzan } from '../lib/adzanAudio';
import { hasPrayerFired, markPrayerFired } from '../lib/notifications/types';
import { NotificationService } from '../lib/notifications/notificationService';
import { isRouteAllowedInSimpleMode } from '../lib/simpleModeConfig';
import { useIbadahData } from '../features/ibadah/useIbadahData';

const NAV_ITEMS = [
  { id: 'beranda', to: '/', label: 'Beranda', icon: Home, end: true },
  { id: 'keuangan', to: '/keuangan', label: 'Keuangan', icon: Wallet },
  { id: 'kalender', to: '/kalender', label: 'Kalender', icon: CalendarDays },
  { id: 'maintenance', to: '/maintenance', label: 'Maintenance', icon: Wrench },
  { id: 'berdua', to: '/berdua', label: 'Berdua', icon: Heart },
];

const NAV_GRID_CLASS = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
};

export function AppShell() {
  const {
    user,
    family,
    storage,
    vapidPublicKey,
    theme,
    toggleTheme,
    simpleMode,
    simpleModeConfig,
    simpleConfigOpen,
    setSimpleConfigOpen,
    toggleSimpleMode,
    isOnline,
    offlineCount,
    quickAddOpen,
    setQuickAddOpen,
    quickAddAutoVoice,
    setQuickAddAutoVoice,
    accountSheetOpen,
    setAccountSheetOpen,
    pendingInviteCode,
    toast,
  } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTxNotif, setActiveTxNotif] = useState(null);
  const shownTxNotifIdsRef = useRef(new Set());
  const pushUpgradedRef = useRef('');

  // Keep foreground prayer notifications & short adzan audio scheduled on any page
  useIbadahData({ syncTimers: true });

  // Keep navigation aligned with custom Simple Mode settings
  useEffect(() => {
    if (!simpleMode) return;
    if (!isRouteAllowedInSimpleMode(location.pathname, simpleModeConfig)) {
      navigate('/keuangan', { replace: true });
    }
  }, [simpleMode, simpleModeConfig, location.pathname, navigate]);

  // Handle taps on Capacitor native local notifications
  useEffect(() => {
    return NotificationService.registerActionListener((path) => {
      if (path) navigate(path);
    });
  }, [navigate]);

  // Silently prime shared adzan audio element on first interaction & listen to SW push playback messages
  useEffect(() => {
    attachGlobalAudioUnlockOnce();
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
    const onSwMessage = (event) => {
      const msg = event?.data || {};
      if (msg.type !== 'AYFA_PLAY_ADZAN') return;
      const dk = msg.dedupeKey || '';
      if (!msg.fromClick && dk && hasPrayerFired(dk)) return;
      if (dk) markPrayerFired(dk);
      playAdzan({
        isSubuh: Boolean(msg.isSubuh),
        prayerLabel: msg.prayerLabel || 'Adzan Sholat',
      });
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  // Auto-play adzan when user taps a prayer push notification (?playAdzan=1)
  useEffect(() => {
    if (searchParams.get('playAdzan') !== '1') return;
    const isSubuh = searchParams.get('subuh') === 'true';
    const prayerKey = searchParams.get('prayer') || 'sholat';
    const labelMap = {
      subuh: 'Adzan Subuh',
      dzuhur: 'Adzan Dzuhur',
      ashar: 'Adzan Ashar',
      maghrib: 'Adzan Maghrib',
      isya: 'Adzan Isya',
    };
    playAdzan({ isSubuh, prayerLabel: labelMap[prayerKey] || 'Adzan Sholat' });
    const next = new URLSearchParams(searchParams);
    next.delete('playAdzan');
    next.delete('prayer');
    next.delete('subuh');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Auto-upgrade already-granted phones to a real RFC 8291 Web Push subscription (once per user session)
  useEffect(() => {
    if (!user?.uid || !vapidPublicKey || !isOnline) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const guardKey = `${user.uid}:${vapidPublicKey.slice(0, 12)}`;
    if (pushUpgradedRef.current === guardKey) return;
    pushUpgradedRef.current = guardKey;

    let deviceId = localStorage.getItem('ayfa_device_id');
    if (!deviceId) {
      deviceId = `dev-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('ayfa_device_id', deviceId);
    }
    const platform = /iphone|ipad|ipod/i.test(navigator.userAgent)
      ? 'ios_pwa'
      : /android/i.test(navigator.userAgent)
        ? 'android_pwa'
        : 'web';

    subscribeToWebPush(vapidPublicKey)
      .then((res) => {
        if (!res.ok) return;
        return api.post('/me/devices', {
          deviceId,
          token: `webpush:${deviceId}`,
          endpoint: res.endpoint,
          p256dh: res.p256dh,
          auth: res.auth,
          platform,
          userAgent: navigator.userAgent.slice(0, 120),
        });
      })
      .then(() => queryClient.invalidateQueries({ queryKey: ['myDevices'] }))
      .catch(() => {});
  }, [user?.uid, vapidPublicKey, isOnline, queryClient]);

  const { data: notifPrefs } = useQuery({
    queryKey: ['notificationPrefs'],
    queryFn: () => api.get('/me/notification-prefs'),
    enabled: Boolean(user && family?.id),
    staleTime: 60 * 1000,
  });

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get('/notifications?limit=40'),
    enabled: Boolean(user && family?.id),
    staleTime: 60 * 1000,
    refetchInterval: storage === 'firestore' ? false : 60000,
  });
  const allNotifs = Array.isArray(notifData?.items) ? notifData.items : [];
  const unreadNotifCount = notifData?.unreadCount ?? allNotifs.filter((n) => n.status === 'unread').length;
  const pendingTxNotifs = allNotifs.filter(
    (n) => n.actionType === 'tx_confirm' && n.status === 'unread'
  );

  // Auto-open confirmation sheet when user clicks a notification (?txNotif=...)
  useEffect(() => {
    const txNotifId = searchParams.get('txNotif');
    if (!txNotifId) return;
    const found = allNotifs.find((n) => n.id === txNotifId);
    if (found) {
      setActiveTxNotif(found);
      const next = new URLSearchParams(searchParams);
      next.delete('txNotif');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, allNotifs, setSearchParams]);

  // Fire real OS/status-bar notifications for ALL newly arrived unread items (Si Kecil, reminders, partner activity, tx_confirm)
  useEffect(() => {
    if (allNotifs.length === 0) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (notifPrefs && notifPrefs.enabled === false) return;

    const useSafeText = notifPrefs?.lockScreenSafeText === true;
    for (const n of allNotifs) {
      if (n.status !== 'unread') continue;
      if (shownTxNotifIdsRef.current.has(n.id) || hasShownOSNotif(n.id)) continue;

      shownTxNotifIdsRef.current.add(n.id);
      markShownOSNotif(n.id);

      const isTx = n.actionType === 'tx_confirm';
      const isReminder = n.actionType === 'reminder_confirm';
      const isLegacyGenericSafe = n.safeLockBody === 'Ada pengingat terjadwal di ruang keluarga.';
      const useSafeForThisItem = isTx || (useSafeText && !isLegacyGenericSafe);
      const title = useSafeForThisItem
        ? n.safeLockTitle || n.title || 'AyFa • Si Kecil'
        : n.title || n.safeLockTitle || 'AyFa • Si Kecil';
      const body = useSafeForThisItem
        ? n.safeLockBody || n.body || 'Ada pengingat baru di ruang keluarga AyFa.'
        : n.body || n.safeLockBody || 'Ada pengingat baru di ruang keluarga AyFa.';
      const openPath = isTx ? `/?txNotif=${n.id}` : `/si-kecil?notifId=${n.id}`;
      const actions = isReminder
        ? [
            { action: 'done', title: 'Sudah' },
            { action: 'snooze', title: 'Tunda 15 menit' },
          ]
        : [];

      showDeviceNotification({
        id: n.id,
        title,
        body,
        tag: n.reminderId || n.id,
        openPath,
        actions,
        important: Boolean(n.important),
        category: n.category || (isTx ? 'tx_capture' : 'si_kecil'),
        data: { reminderId: n.reminderId || '' },
      });
    }
  }, [allNotifs, notifPrefs]);

  const dismissTxNotif = async (notif) => {
    try {
      await api.post(`/notifications/${notif.id}/action`, { action: 'dismiss' });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast('Transaksi diabaikan.', 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  useEffect(() => {
    if (pendingInviteCode && user && family) {
      setAccountSheetOpen(true);
    }
  }, [pendingInviteCode, user, family, setAccountSheetOpen]);

  const navItems = simpleMode
    ? NAV_ITEMS.filter((item) => Boolean(simpleModeConfig?.nav?.[item.id])).map((item) =>
        item.id === 'keuangan' ? { ...item, label: 'Transaksi' } : item
      )
    : NAV_ITEMS;
  const navGridClass = NAV_GRID_CLASS[navItems.length] || 'grid-cols-2';
  const showHeaderSearch = !simpleMode || Boolean(simpleModeConfig?.extras?.headerSearch);
  const showHeaderBell = !simpleMode || Boolean(simpleModeConfig?.extras?.headerNotifBell);

  return (
    <div className="min-h-screen bg-cream dark:bg-dark-bg flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-cream/90 dark:bg-dark-bg/90 backdrop-blur-md border-b border-slate-200/70 dark:border-dark-border">
        <div className="max-w-3xl mx-auto px-3.5 sm:px-5 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              aria-label="Ke Beranda"
              className="shrink-0 rounded-xl active:scale-95 transition-transform"
            >
              <AyFaLogo size={34} />
            </button>
            <button
              type="button"
              onClick={() => setAccountSheetOpen(true)}
              title="Akun, Ganti Akun & Undang Pasangan"
              aria-label="Kelola akun dan keluarga"
              className="min-w-0 text-left rounded-xl px-1.5 py-1 -mx-1.5 hover:bg-slate-200/50 dark:hover:bg-dark-border/60 transition-colors"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm font-extrabold tracking-tight text-teal-deep dark:text-teal-200 truncate">
                  {user?.displayName || 'AyFa'}
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral shrink-0">
                  {user?.role || 'Keluarga'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[175px] sm:max-w-[260px]">
                {family?.name || 'Ruang Keluarga'}
              </p>
            </button>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {showHeaderSearch && (
              <button
                onClick={() => navigate('/praktis?tab=cari')}
                aria-label="Cari & Alat Praktis"
                className="touch-target flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-dark-border"
              >
                <Search className="w-[18px] h-[18px]" />
              </button>
            )}
            {showHeaderBell && (
              <button
                onClick={() => navigate('/si-kecil?openNotif=1')}
                aria-label={`Notifikasi${unreadNotifCount > 0 ? ` (${unreadNotifCount} baru)` : ''}`}
                title="Pusat Notifikasi Si Kecil"
                className="relative touch-target flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-dark-border"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadNotifCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-coral text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none">
                    {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                  </span>
                )}
              </button>
            )}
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

        {simpleMode && (
          <div className="bg-coral-soft/80 dark:bg-coral/20 border-t border-coral/20">
            <div className="max-w-3xl mx-auto px-3.5 sm:px-5 py-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-coral-dark dark:text-coral truncate">
                Mode Simpel Aktif
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setSimpleConfigOpen(true)}
                  className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                >
                  <SlidersHorizontal className="w-3 h-3" /> Atur
                </button>
                <button
                  type="button"
                  onClick={toggleSimpleMode}
                  className="text-[11px] font-extrabold text-teal-deep dark:text-teal-200 underline underline-offset-2"
                >
                  Mode Lengkap
                </button>
              </div>
            </div>
          </div>
        )}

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
        {pendingTxNotifs.length > 0 && (
          <div className="mb-4 rounded-2xl border border-coral/50 bg-coral-soft/60 dark:bg-coral/15 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-coral text-white flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {pendingTxNotifs[0].title}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  Apakah ingin memasukkan transaksi ini ke rekap transaksi AyFa?
                  {pendingTxNotifs.length > 1 ? ` (+${pendingTxNotifs.length - 1} lainnya)` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => dismissTxNotif(pendingTxNotifs[0])}
                className="min-h-[36px] px-3 rounded-xl bg-white/80 dark:bg-dark-card border border-slate-200 dark:border-dark-border text-[11px] font-bold text-slate-700 dark:text-slate-200"
              >
                Tidak
              </button>
              <button
                type="button"
                onClick={() => setActiveTxNotif(pendingTxNotifs[0])}
                className="min-h-[36px] px-3 rounded-xl bg-teal-deep text-white text-[11px] font-bold"
              >
                Cek &amp; Simpan
              </button>
            </div>
          </div>
        )}
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <Outlet />
        </motion.div>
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
        <div className={`max-w-3xl mx-auto grid ${navGridClass} px-1 pt-1.5`}>
          {navItems.map(({ to, label, icon: Icon, end }) => (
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

      <QuickAddSheet
        open={quickAddOpen}
        autoVoice={quickAddAutoVoice}
        onClose={() => {
          setQuickAddAutoVoice(false);
          setQuickAddOpen(false);
        }}
      />
      <AccountFamilySheet
        open={accountSheetOpen}
        onClose={() => setAccountSheetOpen(false)}
      />
      <SimpleModeConfigSheet
        open={simpleConfigOpen}
        onClose={() => setSimpleConfigOpen(false)}
      />
      <TxConfirmSheet
        notif={activeTxNotif}
        onClose={() => setActiveTxNotif(null)}
      />
      <AdzanFloatingBanner />
    </div>
  );
}
