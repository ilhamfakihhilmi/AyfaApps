import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Baby,
  Droplets,
  Milk,
  Moon,
  Pill,
  Play,
  Plus,
  Square,
  Thermometer,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import {
  enqueueChildActivity,
  generateClientEventId,
  getChildOfflineQueue,
} from '../../lib/childOfflineQueue';
import { formatDate, todayKey } from '../../lib/format';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select, Textarea } from '../../components/FormFields';

const STORAGE_LABELS = {
  suhu_ruang: 'Suhu Ruang',
  cooler_bag: 'Cooler Bag + Ice Pack',
  chiller: 'Chiller / Kulkas',
  freezer_pintu: 'Freezer 1 Pintu',
  freezer_dalam: 'Freezer 2 Pintu / Deep',
};

const ACTIVITY_META = {
  breastfeed: { label: 'Menyusu', icon: Baby, tone: 'coral' },
  pumping: { label: 'Pumping', icon: Droplets, tone: 'teal' },
  asip: { label: 'ASI Perah (ASIP)', icon: Droplets, tone: 'teal' },
  formula: { label: 'Sufor', icon: Milk, tone: 'amber' },
  sleep: { label: 'Tidur', icon: Moon, tone: 'slate' },
  diaper: { label: 'Popok', icon: Droplets, tone: 'sage' },
  temperature: { label: 'Suhu', icon: Thermometer, tone: 'rose' },
  medicine: { label: 'Obat / Vitamin', icon: Pill, tone: 'teal' },
};

function formatRelative(iso, nowMs) {
  if (!iso) return 'Belum tercatat';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '-';
  const diffMin = Math.max(0, Math.floor((nowMs - t) / 60000));
  if (diffMin < 1) return 'Baru saja';
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h < 24) return m > 0 ? `${h}j ${m}m lalu` : `${h} jam lalu`;
  const d = Math.floor(h / 24);
  return `${d} hari lalu`;
}

function getBatchExpiryInfo(batch, locations, nowMs) {
  const loc = (locations || []).find((l) => l.code === batch.storage);
  if (!loc || !batch.pumpedAt) return null;
  const pumped = new Date(batch.pumpedAt).getTime();
  if (Number.isNaN(pumped)) return null;
  const remHours = (pumped + loc.maxHours * 3600000 - nowMs) / 3600000;
  if (remHours <= 0) return { label: 'Lewat batas simpan', tone: 'rose' };
  if (remHours <= loc.warnBeforeHours) {
    const label = remHours < 24 ? `Sisa ±${Math.ceil(remHours)} jam` : `Sisa ±${Math.ceil(remHours / 24)} hari`;
    return { label, tone: 'amber' };
  }
  return {
    label: remHours < 48 ? `Aman (±${Math.floor(remHours)} jam)` : `Aman (±${Math.floor(remHours / 24)} hari)`,
    tone: 'sage',
  };
}

const VOLUME_PRESETS = [60, 90, 120, 150];

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}j ${String(m).padStart(2, '0')}m`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatTimeShort(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16) || '-';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function readTimer(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function BabyDailySection({ child, nightMode = false, activeSection }) {
  const { familyId, user, isOnline, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const today = todayKey();
  const [internalTab, setInternalTab] = useState('harian'); // 'harian' | 'asip'
  const subTab = activeSection || internalTab;
  const [quickPanel, setQuickPanel] = useState(''); // '' | 'diaper' | 'pumping' | 'asip' | 'formula' | 'temperature' | 'medicine'
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [offlineTick, setOfflineTick] = useState(0);
  const [addPumpedToStock, setAddPumpedToStock] = useState(true);
  const [pumpStorage, setPumpStorage] = useState('chiller');
  const [guideOpen, setGuideOpen] = useState(false);

  // Persistent timers per child
  const feedTimerKey = `ayfa_feed_timer_${child.id}`;
  const sleepTimerKey = `ayfa_sleep_timer_${child.id}`;
  const [feedTimer, setFeedTimer] = useState(() => readTimer(feedTimerKey));
  const [sleepTimer, setSleepTimer] = useState(() => readTimer(sleepTimerKey));

  useEffect(() => {
    setFeedTimer(readTimer(feedTimerKey));
    setSleepTimer(readTimer(sleepTimerKey));
  }, [feedTimerKey, sleepTimerKey]);

  useEffect(() => {
    if (!feedTimer && !sleepTimer) return undefined;
    const id = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [feedTimer, sleepTimer]);

  // Quick input states
  const [mlVal, setMlVal] = useState(90);
  const [deductFIFO, setDeductFIFO] = useState(true);
  const [tempVal, setTempVal] = useState('36.6');
  const [medName, setMedName] = useState('');
  const [quickNote, setQuickNote] = useState('');
  const [busy, setBusy] = useState(false);

  // ASIP Stock sheets
  const [addStockOpen, setAddStockOpen] = useState(false);
  const [consumeOpen, setConsumeOpen] = useState(false);
  const [stockForm, setStockForm] = useState({
    pumpedAt: `${today}T${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`,
    volumeMl: 100,
    storage: 'chiller',
    label: '',
    notes: '',
  });
  const [consumeMl, setConsumeMl] = useState(90);
  const [consumeNotes, setConsumeNotes] = useState('');

  const { data: summary } = useQuery({
    queryKey: ['childSummary', familyId, child.id, today],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/daily-summary?date=${today}`),
    enabled: Boolean(familyId && child.id),
  });

  const { data: activities = [], isLoading: actLoad } = useQuery({
    queryKey: ['childActivities', familyId, child.id, today],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/activities?date=${today}`),
    enabled: Boolean(familyId && child.id),
  });

  const { data: milkStock = [], isLoading: milkLoad } = useQuery({
    queryKey: ['milkStock', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/milk-stock`),
    enabled: Boolean(familyId && child.id),
  });

  const { data: refData } = useQuery({
    queryKey: ['siKecilReference'],
    queryFn: () => api.get('/reference/si-kecil'),
    staleTime: 1000 * 60 * 60,
  });
  const asipRef = refData?.asipStorage || null;
  const partnerActiveTimers = (Array.isArray(child.activeTimers) ? child.activeTimers : []).filter(
    (t) => t.startedBy && t.startedBy !== user?.uid
  );

  const offlineItems = getChildOfflineQueue(child.id);
  void offlineTick;

  const invalidateChildData = () => {
    queryClient.invalidateQueries({ queryKey: ['childActivities', familyId] });
    queryClient.invalidateQueries({ queryKey: ['childSummary', familyId] });
    queryClient.invalidateQueries({ queryKey: ['milkStock', familyId] });
  };

  const logActivity = async (payload, successMsg = 'Aktivitas tercatat!') => {
    const entry = {
      ...payload,
      startedAt: payload.startedAt || new Date().toISOString(),
      clientEventId: generateClientEventId(),
    };
    if (!isOnline) {
      enqueueChildActivity(familyId, child.id, entry);
      setOfflineTick((n) => n + 1);
      toast('Sedang offline — catatan tersimpan di antrean & sinkron otomatis.', 'info');
      setQuickPanel('');
      setQuickNote('');
      setMedName('');
      return true;
    }
    setBusy(true);
    try {
      await api.post(`/families/${familyId}/children/${child.id}/activities`, entry);
      toast(successMsg, 'success');
      invalidateChildData();
      setQuickPanel('');
      setQuickNote('');
      setMedName('');
      return true;
    } catch (err) {
      if (!navigator.onLine) {
        enqueueChildActivity(familyId, child.id, entry);
        setOfflineTick((n) => n + 1);
        toast('Koneksi terputus — catatan masuk antrean offline.', 'info');
        setQuickPanel('');
        return true;
      }
      toast(err.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  // --- Persistent Timers ---
  const startFeedTimer = (side) => {
    const startedAtMs = Date.now();
    const next = { side, startedAtMs };
    localStorage.setItem(feedTimerKey, JSON.stringify(next));
    setFeedTimer(next);
    setNowTs(startedAtMs);
    if (isOnline) {
      api.post(`/families/${familyId}/children/${child.id}/timers/start`, {
        kind: 'breastfeed',
        side,
        startedAt: new Date(startedAtMs).toISOString(),
      }).then(() => queryClient.invalidateQueries({ queryKey: ['children', familyId] })).catch(() => {});
    }
  };

  const switchFeedSide = () => {
    if (!feedTimer) return;
    const next = { ...feedTimer, side: feedTimer.side === 'left' ? 'right' : 'left' };
    localStorage.setItem(feedTimerKey, JSON.stringify(next));
    setFeedTimer(next);
  };

  const stopAndSaveFeed = async () => {
    if (!feedTimer) return;
    const durationSec = Math.max(1, Math.round((Date.now() - feedTimer.startedAtMs) / 1000));
    const ok = await logActivity(
      {
        kind: 'breastfeed',
        side: feedTimer.side,
        durationSec,
        startedAt: new Date(feedTimer.startedAtMs).toISOString(),
        endedAt: new Date().toISOString(),
      },
      `Menyusu ${feedTimer.side === 'left' ? 'kiri' : 'kanan'} (${formatDuration(durationSec)}) tersimpan!`
    );
    if (ok) {
      localStorage.removeItem(feedTimerKey);
      setFeedTimer(null);
      if (isOnline) {
        api.post(`/families/${familyId}/children/${child.id}/timers/stop`, { kind: 'breastfeed' })
          .then(() => queryClient.invalidateQueries({ queryKey: ['children', familyId] }))
          .catch(() => {});
      }
    }
  };

  const startSleepTimer = () => {
    const startedAtMs = Date.now();
    const next = { startedAtMs };
    localStorage.setItem(sleepTimerKey, JSON.stringify(next));
    setSleepTimer(next);
    setNowTs(startedAtMs);
    if (isOnline) {
      api.post(`/families/${familyId}/children/${child.id}/timers/start`, {
        kind: 'sleep',
        startedAt: new Date(startedAtMs).toISOString(),
      }).then(() => queryClient.invalidateQueries({ queryKey: ['children', familyId] })).catch(() => {});
    }
  };

  const stopAndSaveSleep = async () => {
    if (!sleepTimer) return;
    const durationSec = Math.max(1, Math.round((Date.now() - sleepTimer.startedAtMs) / 1000));
    const ok = await logActivity(
      {
        kind: 'sleep',
        durationSec,
        startedAt: new Date(sleepTimer.startedAtMs).toISOString(),
        endedAt: new Date().toISOString(),
      },
      `Tidur (${formatDuration(durationSec)}) tersimpan!`
    );
    if (ok) {
      localStorage.removeItem(sleepTimerKey);
      setSleepTimer(null);
      if (isOnline) {
        api.post(`/families/${familyId}/children/${child.id}/timers/stop`, { kind: 'sleep' })
          .then(() => queryClient.invalidateQueries({ queryKey: ['children', familyId] }))
          .catch(() => {});
      }
    }
  };

  // --- ASIP Stock ---
  const handleAddStock = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/milk-stock`, {
        ...stockForm,
        volumeMl: parseInt(stockForm.volumeMl || '0', 10),
      });
      toast('Stok ASIP ditambahkan!', 'success');
      invalidateChildData();
      setAddStockOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleConsumeFIFO = async (amountMl, notes, recordActivity = true) => {
    setBusy(true);
    try {
      await api.post(`/families/${familyId}/children/${child.id}/milk-stock/consume`, {
        amountMl: parseInt(amountMl || '0', 10),
        recordActivity,
        notes,
      });
      toast(`Berhasil memakai ${amountMl} ml ASIP dari stok terlama (FIFO)!`, 'success');
      invalidateChildData();
      setConsumeOpen(false);
      setQuickPanel('');
      setQuickNote('');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteActivity = async (id) => {
    const ok = await confirm({
      title: 'Hapus Riwayat Aktivitas?',
      message: 'Catatan aktivitas harian Si Kecil ini akan dihapus.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/children/${child.id}/activities/${id}`);
    toast('Aktivitas dihapus.', 'info');
    invalidateChildData();
  };

  const handleDeleteBatch = async (id) => {
    const ok = await confirm({
      title: 'Hapus Stok ASIP?',
      message: 'Kantong stok ASIP yang dipilih akan dihapus dari daftar.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/children/${child.id}/milk-stock/${id}`);
    toast('Kantong ASIP dihapus.', 'info');
    invalidateChildData();
  };

  const availableBatches = milkStock.filter((b) => b.status === 'available' && b.remainingMl > 0);
  const totalAvailableMl = availableBatches.reduce((a, b) => a + b.remainingMl, 0);
  const oldestBatchId = availableBatches[0]?.id || '';

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  const feedElapsedSec = feedTimer ? Math.max(0, Math.floor((nowTs - feedTimer.startedAtMs) / 1000)) : 0;
  const sleepElapsedSec = sleepTimer ? Math.max(0, Math.floor((nowTs - sleepTimer.startedAtMs) / 1000)) : 0;

  return (
    <div className="space-y-3.5">
      {/* Sub-tabs */}
      {!activeSection && (
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
          <button
            onClick={() => setInternalTab('harian')}
            className={`min-h-[40px] rounded-lg text-xs font-bold ${
              subTab === 'harian' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Catat Harian
          </button>
          <button
            onClick={() => setInternalTab('asip')}
            className={`min-h-[40px] rounded-lg text-xs font-bold ${
              subTab === 'asip' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Stok ASIP ({totalAvailableMl} ml)
          </button>
        </div>
      )}

      {subTab === 'harian' ? (
        <>
          {/* Live Partner Timer Banner */}
          {partnerActiveTimers.length > 0 && (
            <Card className="p-3 border-coral/50 bg-coral-soft/45 dark:bg-coral/15 space-y-1">
              {partnerActiveTimers.map((t) => (
                <p key={`${t.kind}-${t.startedBy}`} className="text-xs font-bold text-coral-dark dark:text-coral flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-coral animate-ping inline-block" />
                  <span>
                    {t.startedByName} sedang menjalankan timer{' '}
                    {t.kind === 'breastfeed' ? `menyusu (${t.side === 'right' ? 'Kanan' : 'Kiri'})` : 'tidur'} sejak{' '}
                    {formatTimeShort(t.startedAt)}
                  </span>
                </p>
              ))}
            </Card>
          )}

          {/* Terakhir Menyusu / Ganti Popok / Tidur Bar */}
          <div className="grid grid-cols-3 gap-2">
            <Card className={`p-2.5 text-center ${dimCard}`}>
              <p className={`text-[10px] font-semibold ${dimText}`}>Terakhir Menyusu</p>
              <p className="text-[11px] font-extrabold truncate">{formatRelative(summary?.lastBreastfeedAt, nowTs)}</p>
              <p className={`text-[9px] truncate ${dimText}`}>
                {summary?.lastBreastfeedAt ? `${formatTimeShort(summary.lastBreastfeedAt)} • ${summary.lastBreastfeedBy || ''}` : '-'}
              </p>
            </Card>
            <Card className={`p-2.5 text-center ${dimCard}`}>
              <p className={`text-[10px] font-semibold ${dimText}`}>Ganti Popok</p>
              <p className="text-[11px] font-extrabold truncate">{formatRelative(summary?.lastDiaperAt, nowTs)}</p>
              <p className={`text-[9px] truncate ${dimText}`}>
                {summary?.lastDiaperAt ? `${formatTimeShort(summary.lastDiaperAt)} • ${summary.lastDiaperBy || ''}` : '-'}
              </p>
            </Card>
            <Card className={`p-2.5 text-center ${dimCard}`}>
              <p className={`text-[10px] font-semibold ${dimText}`}>Terakhir Tidur</p>
              <p className="text-[11px] font-extrabold truncate">{formatRelative(summary?.lastSleepAt, nowTs)}</p>
              <p className={`text-[9px] truncate ${dimText}`}>
                {summary?.lastSleepAt ? `${formatTimeShort(summary.lastSleepAt)} • ${summary.lastSleepBy || ''}` : '-'}
              </p>
            </Card>
          </div>

          {/* Ringkasan Harian */}
          <Card className={`p-3.5 space-y-2.5 ${dimCard}`}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold">Ringkasan Hari Ini</p>
              <span className={`text-[10px] font-semibold ${dimText}`}>{formatDate(today)}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2">
                <p className={`text-[10px] ${dimText}`}>Menyusu</p>
                <p className="text-xs font-extrabold">{summary?.breastfeedCount || 0}x</p>
                <p className={`text-[10px] truncate ${dimText}`}>
                  {summary?.lastBreastfeedSide
                    ? `Akhir: ${summary.lastBreastfeedSide === 'left' ? 'Kiri' : 'Kanan'}`
                    : `${Math.round((summary?.breastfeedSec || 0) / 60)} mnt`}
                </p>
              </div>
              <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2">
                <p className={`text-[10px] ${dimText}`}>ASIP / Sufor</p>
                <p className="text-xs font-extrabold">{(summary?.asipMl || 0) + (summary?.formulaMl || 0)} ml</p>
                <p className={`text-[10px] truncate ${dimText}`}>
                  {summary?.asipMl || 0} / {summary?.formulaMl || 0}
                </p>
              </div>
              <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2">
                <p className={`text-[10px] ${dimText}`}>Tidur</p>
                <p className="text-xs font-extrabold">{formatDuration(summary?.sleepSec || 0)}</p>
                <p className={`text-[10px] ${dimText}`}>{summary?.sleepCount || 0} sesi</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 justify-center">
              <Badge tone="sage">Pipis: {summary?.diaperWet || 0}</Badge>
              <Badge tone="amber">BAB: {summary?.diaperDirty || 0}</Badge>
              {summary?.latestTempC > 0 && <Badge tone="rose">Suhu: {summary.latestTempC}°C</Badge>}
              {summary?.medicineCount > 0 && <Badge tone="teal">Obat: {summary.medicineCount}x</Badge>}
            </div>
          </Card>

          {/* Live Timers */}
          <div className="grid grid-cols-1 gap-2.5">
            {feedTimer ? (
              <Card className="p-3.5 border-coral/50 bg-coral-soft/50 dark:bg-coral/15 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-extrabold text-coral-dark dark:text-coral flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-coral animate-ping inline-block" />
                    Menyusu ({feedTimer.side === 'left' ? 'KIRI' : 'KANAN'})
                  </p>
                  <span className="text-lg font-extrabold font-mono text-slate-900 dark:text-white">
                    {formatDuration(feedElapsedSec)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="soft" onClick={switchFeedSide} className="text-xs min-h-[46px]">
                    Ganti ke {feedTimer.side === 'left' ? 'Kanan' : 'Kiri'}
                  </Button>
                  <Button variant="coral" disabled={busy} onClick={stopAndSaveFeed} className="text-xs min-h-[46px]">
                    <Square className="w-3.5 h-3.5" /> Selesai & Simpan
                  </Button>
                </div>
              </Card>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => startFeedTimer('left')}
                  className="min-h-[54px] rounded-2xl bg-coral text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-transform"
                >
                  <Play className="w-4 h-4" /> Menyusu Kiri
                </button>
                <button
                  type="button"
                  onClick={() => startFeedTimer('right')}
                  className="min-h-[54px] rounded-2xl bg-coral-dark text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-transform"
                >
                  <Play className="w-4 h-4" /> Menyusu Kanan
                </button>
              </div>
            )}

            {sleepTimer ? (
              <Card className="p-3.5 border-teal-deep/40 bg-teal-soft/60 dark:bg-teal-deep/30 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-teal-deep dark:text-teal-200 flex items-center gap-1.5">
                    <Moon className="w-4 h-4" /> Sedang Tidur
                  </p>
                  <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-white">
                    {formatDuration(sleepElapsedSec)}
                  </p>
                </div>
                <Button disabled={busy} onClick={stopAndSaveSleep} className="text-xs min-h-[46px] px-4">
                  Bangun & Simpan
                </Button>
              </Card>
            ) : null}
          </div>

          {/* 2-Tap Quick Log Grid */}
          <div className="grid grid-cols-4 gap-2">
            {[
              { id: 'diaper', label: 'Popok', icon: Droplets, tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
              { id: 'pumping', label: 'Pumping', icon: Droplets, tone: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300' },
              { id: 'asip', label: 'ASIP', icon: Droplets, tone: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/40 dark:text-teal-200' },
              { id: 'formula', label: 'Sufor', icon: Milk, tone: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' },
              { id: 'sleep', label: sleepTimer ? 'Tidur...' : 'Tidur', icon: Moon, tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
              { id: 'temperature', label: 'Suhu', icon: Thermometer, tone: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' },
              { id: 'medicine', label: 'Obat', icon: Pill, tone: 'bg-coral-soft text-coral-dark dark:bg-coral/20 dark:text-coral' },
            ].map(({ id, label, icon: Icon, tone }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'sleep') {
                    if (!sleepTimer) startSleepTimer();
                  } else {
                    setQuickPanel((p) => (p === id ? '' : id));
                  }
                }}
                className={`min-h-[60px] rounded-2xl border flex flex-col items-center justify-center gap-1 p-2 active:scale-95 transition-transform ${
                  quickPanel === id
                    ? 'border-teal-deep bg-teal-soft/50 dark:bg-teal-deep/30'
                    : nightMode
                      ? 'bg-[#121619] border-amber-900/30'
                      : 'bg-white dark:bg-dark-card border-slate-200/70 dark:border-dark-border shadow-soft'
                }`}
              >
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${tone}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold">{label}</span>
              </button>
            ))}
          </div>

          {/* Inline 2nd-Tap Quick Panels */}
          {quickPanel === 'diaper' && (
            <Card className={`p-3.5 space-y-2 ${dimCard}`}>
              <p className="text-xs font-bold">Pilih kondisi popok (1 tap langsung simpan):</p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'wet', label: 'Pipis' },
                  { id: 'dirty', label: 'BAB' },
                  { id: 'both', label: 'Keduanya' },
                ].map((opt) => (
                  <Button
                    key={opt.id}
                    variant="soft"
                    disabled={busy}
                    onClick={() => logActivity({ kind: 'diaper', diaperType: opt.id }, `Popok (${opt.label}) tercatat!`)}
                    className="min-h-[50px] text-xs font-extrabold"
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </Card>
          )}

          {quickPanel === 'pumping' && (
            <Card className={`p-3.5 space-y-3 ${dimCard}`}>
              <p className="text-xs font-bold">Catat Pumping (ASI Perah)</p>
              <div className="grid grid-cols-4 gap-1.5">
                {VOLUME_PRESETS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setMlVal(v)}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border ${
                      mlVal === v ? 'bg-teal-deep text-white border-teal-deep' : 'bg-white dark:bg-dark-bg border-slate-200 dark:border-dark-border'
                    }`}
                  >
                    {v} ml
                  </button>
                ))}
              </div>
              <Input label="Volume Hasil Perah (ml)" type="number" value={mlVal} onChange={(e) => setMlVal(parseInt(e.target.value || '0', 10))} />
              {isOnline && (
                <>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addPumpedToStock}
                      onChange={(e) => setAddPumpedToStock(e.target.checked)}
                      className="w-4 h-4 accent-teal-deep rounded"
                    />
                    <span>Sekalian simpan ke Stok ASIP (FIFO)</span>
                  </label>
                  {addPumpedToStock && (
                    <Select
                      label="Lokasi Simpan"
                      value={pumpStorage}
                      onChange={(e) => setPumpStorage(e.target.value)}
                      options={Object.entries(STORAGE_LABELS).map(([v, l]) => ({ value: v, label: l }))}
                    />
                  )}
                </>
              )}
              <Button
                disabled={busy || mlVal <= 0}
                onClick={async () => {
                  const ok = await logActivity({ kind: 'pumping', amountMl: mlVal, notes: quickNote }, `Pumping ${mlVal} ml tercatat!`);
                  if (ok && isOnline && addPumpedToStock) {
                    await api.post(`/families/${familyId}/children/${child.id}/milk-stock`, {
                      pumpedAt: new Date().toISOString(),
                      volumeMl: mlVal,
                      storage: pumpStorage,
                      notes: quickNote,
                    }).catch(() => {});
                    invalidateChildData();
                  }
                }}
                className="w-full"
              >
                Simpan Pumping {mlVal} ml
              </Button>
            </Card>
          )}

          {(quickPanel === 'asip' || quickPanel === 'formula') && (
            <Card className={`p-3.5 space-y-3 ${dimCard}`}>
              <p className="text-xs font-bold">
                {quickPanel === 'asip' ? 'Catat Minum ASIP' : 'Catat Minum Susu Formula'}
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {VOLUME_PRESETS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setMlVal(v)}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border ${
                      mlVal === v
                        ? 'bg-teal-deep text-white border-teal-deep'
                        : 'bg-white dark:bg-dark-bg border-slate-200 dark:border-dark-border'
                    }`}
                  >
                    {v} ml
                  </button>
                ))}
              </div>
              <Input
                label="Volume (ml)"
                type="number"
                value={mlVal}
                onChange={(e) => setMlVal(parseInt(e.target.value || '0', 10))}
              />
              {quickPanel === 'asip' && isOnline && totalAvailableMl > 0 && (
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deductFIFO}
                    onChange={(e) => setDeductFIFO(e.target.checked)}
                    className="w-4 h-4 accent-teal-deep rounded"
                  />
                  <span>Potong otomatis dari stok ASIP terlama (FIFO • tersedia {totalAvailableMl} ml)</span>
                </label>
              )}
              <Button
                disabled={busy || mlVal <= 0}
                onClick={() => {
                  if (quickPanel === 'asip' && deductFIFO && isOnline && totalAvailableMl >= mlVal) {
                    handleConsumeFIFO(mlVal, quickNote, true);
                  } else {
                    logActivity({ kind: quickPanel, amountMl: mlVal, notes: quickNote }, `${quickPanel === 'asip' ? 'ASIP' : 'Sufor'} ${mlVal} ml tercatat!`);
                  }
                }}
                className="w-full"
              >
                Simpan {mlVal} ml
              </Button>
            </Card>
          )}

          {quickPanel === 'temperature' && (
            <Card className={`p-3.5 space-y-3 ${dimCard}`}>
              <p className="text-xs font-bold">Catat Suhu Tubuh</p>
              <Input label="Suhu (°C)" type="number" step="0.1" value={tempVal} onChange={(e) => setTempVal(e.target.value)} />
              <Input label="Catatan (opsional)" value={quickNote} onChange={(e) => setQuickNote(e.target.value)} />
              <p className="text-[10px] text-slate-400">AyFa hanya mencatat suhu dan tidak mendiagnosis. Hubungi dokter bila khawatir.</p>
              <Button
                disabled={busy}
                onClick={() => logActivity({ kind: 'temperature', tempC: parseFloat(tempVal || '0'), notes: quickNote }, `Suhu ${tempVal}°C tercatat!`)}
                className="w-full"
              >
                Simpan Suhu
              </Button>
            </Card>
          )}

          {quickPanel === 'medicine' && (
            <Card className={`p-3.5 space-y-3 ${dimCard}`}>
              <p className="text-xs font-bold">Catat Obat / Vitamin</p>
              <Input label="Nama Obat / Vitamin" placeholder="Mis. Vitamin D3" value={medName} onChange={(e) => setMedName(e.target.value)} />
              <Input label="Catatan (opsional)" value={quickNote} onChange={(e) => setQuickNote(e.target.value)} />
              <p className="text-[10px] text-amber-600 dark:text-amber-300">
                Catatan: AyFa hanya mencatat waktu pemberian dan tidak menyarankan dosis obat. Selalu ikuti anjuran dokter/apoteker.
              </p>
              <Button
                disabled={busy || !medName.trim()}
                onClick={() => logActivity({ kind: 'medicine', medicineName: medName, notes: quickNote }, `${medName} tercatat!`)}
                className="w-full"
              >
                Simpan Catatan Obat
              </Button>
            </Card>
          )}

          {/* Offline Queue Banner */}
          {offlineItems.length > 0 && (
            <Card className="p-3 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>{offlineItems.length} catatan offline menunggu koneksi untuk sinkronisasi otomatis.</span>
            </Card>
          )}

          {/* Today's Timeline */}
          <div className="space-y-2">
            <p className="text-xs font-bold px-0.5">Aktivitas Hari Ini</p>
            {actLoad ? (
              <Skeleton className="h-24" />
            ) : activities.length === 0 ? (
              <EmptyState icon={Baby} title="Belum ada aktivitas hari ini" description="Gunakan tombol di atas untuk mencatat dalam 1–2 tap." />
            ) : (
              <Card className={`divide-y divide-slate-100 dark:divide-dark-border overflow-hidden ${dimCard}`}>
                {activities.map((a) => {
                  const meta = ACTIVITY_META[a.kind] || { label: a.kind, icon: Baby, tone: 'slate' };
                  const Icon = meta.icon;
                  let detail = '';
                  if (a.kind === 'breastfeed') detail = `${a.side === 'left' ? 'Kiri' : 'Kanan'} • ${formatDuration(a.durationSec)}`;
                  else if (a.kind === 'pumping' || a.kind === 'asip' || a.kind === 'formula') detail = `${a.amountMl} ml`;
                  else if (a.kind === 'sleep') detail = formatDuration(a.durationSec);
                  else if (a.kind === 'diaper') detail = a.diaperType === 'both' ? 'Pipis & BAB' : a.diaperType === 'dirty' ? 'BAB' : 'Pipis';
                  else if (a.kind === 'temperature') detail = `${a.tempC}°C`;
                  else if (a.kind === 'medicine') detail = a.medicineName;
                  return (
                    <div key={a.id} className="p-3 flex items-center gap-3">
                      <span className="w-9 h-9 rounded-xl bg-teal-soft/70 dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs font-bold">{meta.label}</p>
                          <Badge tone={meta.tone}>{detail}</Badge>
                        </div>
                        <p className={`text-[10px] truncate mt-0.5 ${dimText}`}>
                          {formatTimeShort(a.startedAt)} • {a.createdByName} {a.notes ? `• ${a.notes}` : ''}
                        </p>
                      </div>
                      <button
                        onClick={() => handleDeleteActivity(a.id)}
                        aria-label="Hapus aktivitas"
                        className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </Card>
            )}
          </div>
        </>
      ) : (
        /* --- Stok ASIP (FIFO) --- */
        <div className="space-y-3">
          <Card className={`p-4 space-y-3 ${dimCard}`}>
            <div className="flex items-center justify-between">
              <div>
                <p className={`text-[11px] font-semibold ${dimText}`}>Total Stok ASIP Tersedia</p>
                <p className="text-2xl font-extrabold text-teal-deep dark:text-teal-200">{totalAvailableMl} ml</p>
              </div>
              <Badge tone="teal">{availableBatches.length} kantong</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={() => setAddStockOpen(true)} className="text-xs">
                <Plus className="w-4 h-4" /> Tambah Stok
              </Button>
              <Button
                variant="coral"
                disabled={availableBatches.length === 0}
                onClick={() => setConsumeOpen(true)}
                className="text-xs"
              >
                Pakai ASIP (FIFO)
              </Button>
            </div>
          </Card>

          {milkLoad ? (
            <Skeleton className="h-28" />
          ) : milkStock.length === 0 ? (
            <EmptyState icon={Droplets} title="Stok ASIP masih kosong" description="Catat tanggal perah & volume — sistem otomatis mengurutkan dari yang paling lama (FIFO)." />
          ) : (
            milkStock.map((b) => {
              const isOldest = b.id === oldestBatchId;
              const isUsed = b.status !== 'available' || b.remainingMl <= 0;
              const expiry = !isUsed ? getBatchExpiryInfo(b, asipRef?.locations, nowTs) : null;
              return (
                <Card
                  key={b.id}
                  className={`p-3.5 flex items-center justify-between gap-3 ${
                    isOldest ? 'border-coral/60 bg-coral-soft/30 dark:bg-coral/10' : isUsed ? 'opacity-60' : dimCard
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-extrabold">
                        {b.remainingMl} / {b.volumeMl} ml
                      </p>
                      {isOldest && <Badge tone="coral">Pakai Dulu (FIFO)</Badge>}
                      {expiry && <Badge tone={expiry.tone}>{expiry.label}</Badge>}
                      {isUsed && <Badge tone="slate">Habis</Badge>}
                    </div>
                    <p className={`text-[11px] truncate ${dimText}`}>
                      Perah: {formatDate(b.pumpedAt.slice(0, 10))} {b.pumpedAt.slice(11, 16)} • {STORAGE_LABELS[b.storage] || b.storage}
                    </p>
                    {(b.label || b.notes) && (
                      <p className={`text-[10px] truncate ${dimText}`}>{[b.label, b.notes].filter(Boolean).join(' • ')}</p>
                    )}
                  </div>
                  <button onClick={() => handleDeleteBatch(b.id)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </Card>
              );
            })
          )}

          <Card className={`p-3.5 text-[11px] space-y-2 ${dimCard}`}>
            <button
              type="button"
              onClick={() => setGuideOpen((v) => !v)}
              className="w-full flex items-center justify-between font-bold text-left"
            >
              <span>Panduan Resmi Batas Simpan ASIP (CDC & IDAI)</span>
              <Badge tone="sage">{guideOpen ? 'Tutup' : 'Lihat'}</Badge>
            </button>
            {asipRef ? (
              <>
                <div className="space-y-1">
                  {(asipRef.locations || []).map((loc) => (
                    <p key={loc.code} className={dimText}>
                      • <strong>{loc.label}</strong> ({loc.temperature}): {loc.idealLabel}
                    </p>
                  ))}
                </div>
                {guideOpen && (
                  <div className="pt-2 border-t border-slate-200/60 dark:border-dark-border space-y-1">
                    {(asipRef.handlingTips || []).map((tip, idx) => (
                      <p key={idx} className={dimText}>- {tip}</p>
                    ))}
                  </div>
                )}
                <p className="text-[10px] text-slate-400 pt-1">
                  Sumber: {asipRef.source} ({asipRef.version}, diverifikasi {asipRef.verifiedDate}). {asipRef.disclaimer}
                </p>
              </>
            ) : (
              <p className={dimText}>Memuat panduan penyimpanan ASIP resmi...</p>
            )}
          </Card>
        </div>
      )}

      {/* Add ASIP Stock Sheet */}
      <BottomSheet open={addStockOpen} onClose={() => setAddStockOpen(false)} title="Tambah Stok ASIP">
        <form onSubmit={handleAddStock} className="space-y-3">
          <Input label="Tanggal & Jam Perah" type="datetime-local" value={stockForm.pumpedAt} onChange={(e) => setStockForm({ ...stockForm, pumpedAt: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Volume (ml)" type="number" value={stockForm.volumeMl} onChange={(e) => setStockForm({ ...stockForm, volumeMl: e.target.value })} required />
            <Select
              label="Lokasi Simpan"
              value={stockForm.storage}
              onChange={(e) => setStockForm({ ...stockForm, storage: e.target.value })}
              options={Object.entries(STORAGE_LABELS).map(([v, l]) => ({ value: v, label: l }))}
            />
          </div>
          <Input label="Label / Kantong (opsional)" placeholder="Mis. K01 Pagi" value={stockForm.label} onChange={(e) => setStockForm({ ...stockForm, label: e.target.value })} />
          <Textarea label="Catatan (opsional)" value={stockForm.notes} onChange={(e) => setStockForm({ ...stockForm, notes: e.target.value })} />
          <Button type="submit" className="w-full">Simpan Stok ASIP</Button>
        </form>
      </BottomSheet>

      {/* Consume ASIP FIFO Sheet */}
      <BottomSheet open={consumeOpen} onClose={() => setConsumeOpen(false)} title="Pakai ASIP (Otomatis Paling Lama Dulu)">
        <div className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sistem otomatis memotong dari kantong tertua ({availableBatches[0] ? formatDate(availableBatches[0].pumpedAt.slice(0, 10)) : '-'}) dan mencatat aktivitas minum ASIP hari ini.
          </p>
          <div className="grid grid-cols-4 gap-1.5">
            {VOLUME_PRESETS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setConsumeMl(v)}
                className={`min-h-[42px] rounded-xl text-xs font-bold border ${
                  consumeMl === v ? 'bg-teal-deep text-white border-teal-deep' : 'bg-white dark:bg-dark-bg border-slate-200 dark:border-dark-border'
                }`}
              >
                {v} ml
              </button>
            ))}
          </div>
          <Input label="Jumlah Dipakai (ml)" type="number" value={consumeMl} onChange={(e) => setConsumeMl(parseInt(e.target.value || '0', 10))} />
          <Input label="Catatan (opsional)" value={consumeNotes} onChange={(e) => setConsumeNotes(e.target.value)} />
          <Button disabled={busy || consumeMl <= 0} onClick={() => handleConsumeFIFO(consumeMl, consumeNotes, true)} className="w-full">
            Pakai {consumeMl} ml Sekarang
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
