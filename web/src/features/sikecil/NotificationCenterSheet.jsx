import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Lock,
  Send,
  ShoppingCart,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api, getApiBase } from '../../lib/api';
import { requestPushNotificationPermission } from '../../lib/firebase';
import { getNotificationPermissionState, showDeviceNotification, subscribeToWebPush } from '../../lib/osNotify';
import { BottomSheet } from '../../components/BottomSheet';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { Input } from '../../components/FormFields';

const CATEGORY_LABELS = {
  partner_activity: 'Aktivitas Pasangan (realtime)',
  active_timer: 'Timer Menyusu / Tidur Aktif',
  breastfeed: 'Pengingat Menyusu',
  pumping: 'Pengingat Pumping',
  diaper: 'Pengingat Ganti Popok',
  medicine: 'Jadwal Obat / Vitamin',
  custom: 'Pengingat Custom',
  immunization: 'Jadwal Imunisasi (H-7, H-1, H-0)',
  checkup: 'Kontrol Kehamilan & Dokter',
  growth: 'Timbang & Ukur Bulanan',
  asip_expiry: 'ASIP Mendekati Batas Simpan',
  supply_low: 'Stok Popok / Susu Menipis',
  child_budget: 'Budget Anak Hampir Terlampaui',
  milestone: 'Milestone Si Kecil',
  monthly_age: 'Ulang Bulan Si Kecil',
  daily_summary: 'Ringkasan Harian',
};

const STATUS_BADGE = {
  unread: { label: 'Baru', tone: 'coral' },
  read: { label: 'Dibaca', tone: 'slate' },
  done: { label: 'Sudah', tone: 'sage' },
  snoozed: { label: 'Ditunda 15m', tone: 'amber' },
  cancelled: { label: 'Dibatalkan', tone: 'slate' },
};

function isIOSDevice() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalonePWA() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);
}

function getOrCreateDeviceId() {
  const key = 'ayfa_device_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = `dev-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export function NotificationCenterSheet({ open, onClose, highlightNotifId = '' }) {
  const { familyId, user, vapidPublicKey, webPushEnabled, toast } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('inbox'); // 'inbox' | 'settings'
  const [busy, setBusy] = useState(false);
  const [permState, setPermState] = useState(() => getNotificationPermissionState());

  const { data: notifData, isLoading: loadingInbox } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get('/notifications?limit=80'),
    enabled: Boolean(open),
  });
  const items = Array.isArray(notifData?.items) ? notifData.items : [];
  const unreadCount = notifData?.unreadCount || 0;

  const { data: prefs } = useQuery({
    queryKey: ['notificationPrefs'],
    queryFn: () => api.get('/me/notification-prefs'),
    enabled: Boolean(open && tab === 'settings'),
  });

  const { data: devicesData } = useQuery({
    queryKey: ['myDevices'],
    queryFn: () => api.get('/me/devices'),
    enabled: Boolean(open && tab === 'settings'),
  });
  const devices = Array.isArray(devicesData) ? devicesData : [];

  const { data: captureData } = useQuery({
    queryKey: ['captureToken'],
    queryFn: () => api.get('/me/capture-token'),
    enabled: Boolean(open && tab === 'settings'),
  });
  const cronSweepUrl =
    captureData?.token && user?.uid
      ? `${getApiBase()}/ingest/sweep?uid=${encodeURIComponent(user.uid)}&token=${encodeURIComponent(captureData.token)}`
      : '';

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['childReminders', familyId] });
    queryClient.invalidateQueries({ queryKey: ['shopping', familyId] });
  };

  const handleAction = async (notif, action) => {
    setBusy(true);
    try {
      await api.post(`/notifications/${notif.id}/action`, { action, snoozeMinutes: 15 });
      if (action === 'done') toast('Pengingat ditandai sudah!', 'success');
      else if (action === 'snooze') toast('Pengingat ditunda 15 menit.', 'info');
      else if (action === 'add_to_shopping') toast('Berhasil ditambahkan ke daftar belanja keluarga!', 'success');
      refresh();
    } catch (err) {
      toast(err.message || 'Gagal memproses aksi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.post('/notifications/read-all', {});
      refresh();
      toast('Semua notifikasi ditandai dibaca.', 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const updatePrefs = async (patch) => {
    try {
      await api.put('/me/notification-prefs', patch);
      queryClient.invalidateQueries({ queryKey: ['notificationPrefs'] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleEnableDevicePush = async () => {
    setBusy(true);
    try {
      const res = await requestPushNotificationPermission();
      setPermState(getNotificationPermissionState());
      if (!res.granted) {
        toast(res.reason, 'info');
        return;
      }
      const subRes = await subscribeToWebPush(vapidPublicKey);
      const deviceId = getOrCreateDeviceId();
      const platform = isIOSDevice() ? 'ios_pwa' : /android/i.test(navigator.userAgent) ? 'android_pwa' : 'web';
      const tokenVal = res.fcmToken || `webpush:${deviceId}`;
      await api.post('/me/devices', {
        deviceId,
        token: tokenVal,
        endpoint: subRes.ok ? subRes.endpoint : '',
        p256dh: subRes.ok ? subRes.p256dh : '',
        auth: subRes.ok ? subRes.auth : '',
        platform,
        userAgent: navigator.userAgent.slice(0, 120),
      });
      queryClient.invalidateQueries({ queryKey: ['myDevices'] });
      if (subRes.ok) {
        toast('Web Push aktif! Notifikasi bisa masuk walau aplikasi ditutup.', 'success');
      } else {
        toast(`Izin aktif, namun langganan push latar belakang gagal: ${subRes.reason}`, 'info');
      }
    } catch (err) {
      toast(err.message || 'Gagal mengaktifkan notifikasi perangkat.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTestClosedAppPush = async () => {
    setBusy(true);
    try {
      let state = getNotificationPermissionState();
      if (state === 'default') {
        await requestPushNotificationPermission();
        state = getNotificationPermissionState();
      }
      setPermState(state);
      if (state !== 'granted') {
        toast('Aktifkan izin notifikasi perangkat terlebih dahulu.', 'error');
        return;
      }
      if (!vapidPublicKey) {
        toast('Web Push server belum dikonfigurasi.', 'error');
        return;
      }
      const subRes = await subscribeToWebPush(vapidPublicKey);
      if (!subRes.ok) {
        toast(subRes.reason || 'Gagal menyiapkan langganan push.', 'error');
        return;
      }
      const deviceId = getOrCreateDeviceId();
      const platform = isIOSDevice() ? 'ios_pwa' : /android/i.test(navigator.userAgent) ? 'android_pwa' : 'web';
      await api.post('/me/devices', {
        deviceId,
        token: `webpush:${deviceId}`,
        endpoint: subRes.endpoint,
        p256dh: subRes.p256dh,
        auth: subRes.auth,
        platform,
        userAgent: navigator.userAgent.slice(0, 120),
      });
      queryClient.invalidateQueries({ queryKey: ['myDevices'] });
      toast('Tutup / minimize AyFa sekarang! Push dari server akan masuk dalam 5 detik.', 'success');
      const res = await api.post('/me/devices/test-push', { delaySeconds: 5 });
      if (res?.sent > 0) {
        toast(`Push terkirim ke ${res.sent} perangkat!`, 'success');
      } else {
        toast(res?.lastError || 'Belum ada perangkat Web Push terdaftar.', 'error');
      }
    } catch (err) {
      toast(err.message || 'Gagal mengirim tes push latar belakang.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCronUrl = async () => {
    if (!cronSweepUrl) return;
    try {
      await navigator.clipboard.writeText(cronSweepUrl);
      toast('URL Cron 1 Menit berhasil disalin!', 'success');
    } catch {
      toast('Gagal menyalin otomatis. Salin manual dari kotak.', 'info');
    }
  };

  const handleTestBarNotif = async () => {
    setBusy(true);
    try {
      let state = getNotificationPermissionState();
      if (state === 'default') {
        await requestPushNotificationPermission();
        state = getNotificationPermissionState();
      }
      setPermState(state);
      const res = await showDeviceNotification({
        id: `test-${Date.now()}`,
        title: 'AyFa • Tes Notifikasi Si Kecil',
        body: 'Berhasil! Pengingat jadwal Si Kecil akan tampil di bar HP Anda seperti ini.',
        tag: 'ayfa-test-bar',
        openPath: '/si-kecil?openNotif=1',
        actions: [
          { action: 'done', title: 'Sudah' },
          { action: 'snooze', title: 'Tunda 15 menit' },
        ],
        important: true,
        category: 'test',
      });
      if (res.ok) {
        toast('Notifikasi tes dikirim ke bar HP! Silakan tarik bar notifikasi Anda.', 'success');
      } else {
        toast(res.reason || 'Notifikasi belum bisa tampil di bar HP.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDevice = async (deviceId) => {
    try {
      await api.del(`/me/devices/${deviceId}`);
      queryClient.invalidateQueries({ queryKey: ['myDevices'] });
      toast('Perangkat dihapus.', 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const iosNotInstalled = isIOSDevice() && !isStandalonePWA();

  return (
    <BottomSheet open={open} onClose={onClose} title="Pusat Notifikasi Si Kecil">
      <div className="space-y-3.5">
        {/* Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`min-h-[38px] rounded-lg text-xs font-bold ${
              tab === 'inbox' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Kotak Masuk {unreadCount > 0 ? `(${unreadCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`min-h-[38px] rounded-lg text-xs font-bold ${
              tab === 'settings' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Pengaturan & Perangkat
          </button>
        </div>

        {tab === 'inbox' ? (
          <div className="space-y-2.5">
            {unreadCount > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-bold text-teal-deep dark:text-teal-300 flex items-center gap-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> Tandai Semua Dibaca
                </button>
              </div>
            )}

            {loadingInbox ? (
              <Skeleton className="h-28" />
            ) : items.length === 0 ? (
              <EmptyState
                icon={Bell}
                title="Belum ada notifikasi"
                description="Semua aktivitas pasangan, pengingat rutin, batas ASIP, dan stok menipis akan muncul di sini."
              />
            ) : (
              items.map((n) => {
                const st = STATUS_BADGE[n.status] || { label: n.status, tone: 'slate' };
                const isHighlighted = highlightNotifId && highlightNotifId === n.id;
                const canConfirm = n.actionType === 'reminder_confirm' && (n.status === 'unread' || n.status === 'read' || n.status === 'snoozed');
                const canShop = n.actionType === 'add_to_shopping' && n.status !== 'done';
                return (
                  <Card
                    key={n.id}
                    className={`p-3.5 space-y-2 ${
                      isHighlighted
                        ? 'border-coral bg-coral-soft/35 dark:bg-coral/15'
                        : n.status === 'unread'
                          ? 'border-teal-deep/40 bg-teal-soft/30 dark:bg-teal-deep/15'
                          : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs font-extrabold">{n.title}</p>
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {n.important && <Badge tone="coral">Penting</Badge>}
                          {n.eventCount > 1 && <Badge tone="teal">{n.eventCount} digabung</Badge>}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{n.body}</p>
                        <p className="text-[10px] text-slate-400">
                          {new Date(n.updatedAt || n.createdAt).toLocaleString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>

                    {canConfirm && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <Button disabled={busy} onClick={() => handleAction(n, 'done')} className="text-xs min-h-[38px]">
                          <Check className="w-3.5 h-3.5" /> Sudah
                        </Button>
                        <Button variant="soft" disabled={busy} onClick={() => handleAction(n, 'snooze')} className="text-xs min-h-[38px]">
                          <Clock className="w-3.5 h-3.5" /> Tunda 15 menit
                        </Button>
                      </div>
                    )}

                    {canShop && (
                      <Button variant="coral" disabled={busy} onClick={() => handleAction(n, 'add_to_shopping')} className="w-full text-xs min-h-[38px]">
                        <ShoppingCart className="w-3.5 h-3.5" /> Masukkan ke Daftar Belanja
                      </Button>
                    )}
                  </Card>
                );
              })
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Global toggle & lock-screen privacy */}
            <Card className="p-3.5 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <p className="text-xs font-extrabold">Aktifkan Notifikasi Si Kecil</p>
                  <p className="text-[10px] text-slate-500">Cadangan tetap tersedia di Kotak Masuk dalam aplikasi.</p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(prefs?.enabled ?? true)}
                  onChange={(e) => updatePrefs({ enabled: e.target.checked })}
                  className="w-5 h-5 accent-teal-deep"
                />
              </label>

              <div className="pt-2 border-t border-slate-100 dark:border-dark-border flex items-start gap-2">
                <Lock className="w-4 h-4 text-teal-deep dark:text-teal-300 shrink-0 mt-0.5" />
                <label className="flex-1 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-[11px] leading-snug">
                    <strong>Privasi Layar Kunci:</strong> sembunyikan nama anak &amp; detail obat di layar kunci.
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs?.lockScreenSafeText ?? true)}
                    onChange={(e) => updatePrefs({ lockScreenSafeText: e.target.checked })}
                    className="w-4 h-4 accent-teal-deep shrink-0"
                  />
                </label>
              </div>
            </Card>

            {/* Quiet hours */}
            <Card className="p-3.5 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <div>
                  <p className="text-xs font-extrabold">Jam Tenang</p>
                  <p className="text-[10px] text-slate-500">Pengingat bertanda Penting tetap dikirim.</p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(prefs?.quietHoursEnabled)}
                  onChange={(e) => updatePrefs({ quietHoursEnabled: e.target.checked })}
                  className="w-5 h-5 accent-teal-deep"
                />
              </label>
              {prefs?.quietHoursEnabled && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <Input
                    label="Mulai"
                    type="time"
                    value={prefs.quietStart || '22:00'}
                    onChange={(e) => updatePrefs({ quietStart: e.target.value })}
                  />
                  <Input
                    label="Selesai"
                    type="time"
                    value={prefs.quietEnd || '06:00'}
                    onChange={(e) => updatePrefs({ quietEnd: e.target.value })}
                  />
                </div>
              )}
            </Card>

            {/* Per-category toggles */}
            <Card className="p-3.5 space-y-2">
              <p className="text-xs font-extrabold">Jenis Notifikasi</p>
              <div className="divide-y divide-slate-100 dark:divide-dark-border">
                {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                  <label key={key} className="py-2 flex items-center justify-between gap-2 cursor-pointer text-[11px]">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(prefs?.categories?.[key] ?? true)}
                      onChange={(e) => updatePrefs({ categories: { [key]: e.target.checked } })}
                      className="w-4 h-4 accent-teal-deep shrink-0"
                    />
                  </label>
                ))}
              </div>
            </Card>

            {/* Device Push Registration & iOS Guidance */}
            <Card className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-teal-deep dark:text-teal-300" /> Notifikasi Perangkat (Bar HP)
                </p>
                <Badge tone={permState === 'granted' ? 'sage' : permState === 'denied' ? 'rose' : 'amber'}>
                  {permState === 'granted' ? 'Aktif' : permState === 'denied' ? 'Diblokir' : 'Belum Aktif'}
                </Badge>
              </div>
              {permState === 'denied' && (
                <p className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 rounded-xl p-2.5 border border-rose-200 dark:border-rose-800">
                  Izin notifikasi diblokir. Buka <strong>Pengaturan HP → Aplikasi → Chrome/AyFa → Notifikasi</strong> lalu pilih <strong>Izinkan</strong>.
                </p>
              )}
              {iosNotInstalled ? (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-[11px] text-amber-900 dark:text-amber-100 space-y-1">
                  <p className="font-bold">Panduan iPhone / iPad (iOS)</p>
                  <p>1. Ketuk tombol <strong>Bagikan (Share)</strong> di Safari.</p>
                  <p>2. Pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.</p>
                  <p>3. Buka AyFa dari Home Screen, lalu aktifkan notifikasi di sini.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Button onClick={handleEnableDevicePush} disabled={busy} className="w-full text-xs">
                    {permState === 'granted' ? 'Daftarkan Ulang Perangkat (Web Push)' : 'Aktifkan Notifikasi Perangkat'}
                  </Button>
                  <Button
                    variant="coral"
                    onClick={handleTestClosedAppPush}
                    disabled={busy || !webPushEnabled}
                    className="w-full text-xs"
                  >
                    <Send className="w-3.5 h-3.5" /> Tes Push App Tertutup (5 Detik)
                  </Button>
                  <Button variant="soft" onClick={handleTestBarNotif} disabled={busy} className="w-full text-xs">
                    <Bell className="w-3.5 h-3.5" /> Tes Notifikasi di Bar HP (Instan)
                  </Button>
                </div>
              )}

              {devices.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {devices.map((d) => (
                    <div key={d.deviceId} className="flex items-center justify-between gap-2 text-[11px] p-2 rounded-xl bg-cream/70 dark:bg-dark-bg">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-bold truncate">{d.platform} • {d.deviceId}</p>
                          <Badge tone={d.endpoint ? 'sage' : 'amber'}>
                            {d.endpoint ? 'Web Push Aktif' : 'Perlu Daftar Ulang'}
                          </Badge>
                        </div>
                        <p className="text-[10px] text-slate-400 truncate">
                          Diperbarui {new Date(d.updatedAt).toLocaleDateString('id-ID')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteDevice(d.deviceId)}
                        aria-label="Hapus perangkat"
                        className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Free 1-Minute Background Cron Guide */}
            <Card className="p-3.5 space-y-2">
              <p className="text-xs font-extrabold">Pengingat Otomatis Saat App Ditutup (1 Menit)</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Aktivitas pasangan &amp; notifikasi transaksi langsung masuk otomatis. Agar <strong>jadwal pengingat terjadwal</strong> (ganti popok, obat, dll.) dicek tepat tiap 1 menit saat AyFa ditutup total, pasang URL gratis berikut di <strong>cron-job.org</strong>:
              </p>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5 pl-1">
                <p>1. Daftar gratis di <strong>cron-job.org</strong> → <em>Create Cronjob</em>.</p>
                <p>2. Tempel URL di bawah &amp; pilih jadwal <strong>Every 1 minute</strong>.</p>
                <p>3. Simpan — selesai! Gratis 100% tanpa kartu kredit.</p>
              </div>
              {cronSweepUrl && (
                <div className="space-y-1.5 pt-1">
                  <div className="p-2 rounded-xl bg-cream dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-[10px] font-mono break-all text-slate-700 dark:text-slate-200">
                    {cronSweepUrl}
                  </div>
                  <Button variant="soft" onClick={handleCopyCronUrl} className="w-full text-xs">
                    <Copy className="w-3.5 h-3.5" /> Salin URL Cron 1 Menit
                  </Button>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
