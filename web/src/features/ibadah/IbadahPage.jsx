import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  Calendar,
  ChevronDown,
  ChevronUp,
  LocateFixed,
  MapPin,
  MoonStar,
  Play,
  RefreshCw,
  Search,
  Square,
  Sunrise,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import {
  PRAYER_KEYS,
  PRAYER_LABELS,
  PRAYER_MODE_LABELS,
  getTimezoneAbbr,
  inferTimezoneFromLon,
} from '../../lib/ibadahSchedule';
import {
  playAdzan,
  stopAdzan,
  subscribeAdzanAudio,
  unlockAdzanAudio,
} from '../../lib/adzanAudio';
import { NotificationService } from '../../lib/notifications/notificationService';
import { getRamadanStatus } from '../../lib/hijriCalendar';
import { useIbadahData } from './useIbadahData';
import { useIbadahTracker } from './useIbadahTracker';
import { QuranSection } from './QuranSection';
import { QiblaSection } from './QiblaSection';
import { DoaSection } from './DoaSection';
import { HijriRamadanSection } from './HijriRamadanSection';
import { ChecklistSection } from './ChecklistSection';
import { Badge, Button, Card, PageSkeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select } from '../../components/FormFields';

const DISPLAY_SLOTS = [
  { key: 'imsak', label: 'Imsak', obligatory: false },
  { key: 'subuh', label: 'Subuh', obligatory: true },
  { key: 'terbit', label: 'Terbit', obligatory: false },
  { key: 'dhuha', label: 'Dhuha', obligatory: false },
  { key: 'dzuhur', label: 'Dzuhur', obligatory: true },
  { key: 'ashar', label: 'Ashar', obligatory: true },
  { key: 'maghrib', label: 'Maghrib', obligatory: true },
  { key: 'isya', label: 'Isya', obligatory: true },
];

const BEFORE_OPTIONS = [
  { value: '0', label: 'Tepat waktu saja' },
  { value: '5', label: '5 menit sebelumnya' },
  { value: '10', label: '10 menit sebelumnya' },
  { value: '15', label: '15 menit sebelumnya' },
  { value: '30', label: '30 menit sebelumnya' },
];

export function IbadahPage() {
  const { toast, isOnline } = useApp();
  const {
    prefs,
    schedule,
    days,
    timezone,
    todaySchedule,
    nextPrayer,
    isTomorrow,
    loading,
    syncMeta,
    savePrefs,
    refetchSchedule,
  } = useIbadahData({ syncTimers: false });

  const {
    doas,
    doaSource,
    doaOfflineFallback,
    loadingDoas,
    tracker,
    updateTrackerSettings,
    toggleFavoriteDoa,
    saveDailyChecklist,
  } = useIbadahTracker();

  const [tab, setTab] = useState('jadwal'); // 'jadwal' | 'quran' | 'kiblat' | 'doa' | 'kalender' | 'checklist' | 'adzan'
  const [readingQuran, setReadingQuran] = useState(false);
  const [checklistDate, setChecklistDate] = useState('');
  const [show30Days, setShow30Days] = useState(false);
  const [locSheetOpen, setLocSheetOpen] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [audioState, setAudioState] = useState({ unlocked: false, playing: false, blocked: false, label: '', blockedReason: '' });
  const [permState, setPermState] = useState(() => NotificationService.getPermissionState());

  useEffect(() => subscribeAdzanAudio(setAudioState), []);

  const { data: citiesData = [], isFetching: loadingCities } = useQuery({
    queryKey: ['ibadahCities', cityQuery],
    queryFn: () => api.get(`/ibadah/cities?q=${encodeURIComponent(cityQuery)}`),
    enabled: locSheetOpen,
    staleTime: 1000 * 60 * 60,
  });
  const cities = Array.isArray(citiesData) ? citiesData : [];

  const handleUnlockAudio = async () => {
    const res = await unlockAdzanAudio();
    if (res.ok) toast('Suara adzan diaktifkan untuk sesi aplikasi terbuka!', 'success');
    else toast('Browser menahan audio otomatis — coba tekan Tes Adzan.', 'info');
  };

  const handleEnableNotif = async () => {
    const res = await NotificationService.requestPermission();
    setPermState(NotificationService.getPermissionState());
    toast(res.reason, res.granted ? 'success' : 'info');
  };

  const handleUpdatePrayer = async (key, patch) => {
    setSaving(true);
    try {
      const current = prefs.prayers?.[key] || { mode: 'adzan', beforeMins: 5 };
      await savePrefs({
        prayers: {
          [key]: { ...current, ...patch },
        },
      });
      toast(`Pengaturan ${PRAYER_LABELS[key]} disimpan.`, 'success');
    } catch (err) {
      toast(err.message || 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePush = async (checked) => {
    setSaving(true);
    try {
      await savePrefs({ pushEnabled: checked });
      toast(checked ? 'Push waktu sholat diaktifkan.' : 'Push waktu sholat dimatikan.', 'info');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectCity = async (city) => {
    setSaving(true);
    try {
      await savePrefs({
        locationMode: 'city',
        cityId: city.id,
        cityName: city.name,
        latitude: city.latitude || 0,
        longitude: city.longitude || 0,
        timezone: city.timezone || 'Asia/Jakarta',
      });
      setLocSheetOpen(false);
      toast(`Lokasi diatur ke ${city.name}.`, 'success');
    } catch (err) {
      toast(err.message || 'Gagal mengganti kota.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUseGPS = () => {
    if (!navigator.geolocation) {
      toast('Peramban tidak mendukung GPS.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        const tz = inferTimezoneFromLon(lon);
        setSaving(true);
        try {
          await savePrefs({
            locationMode: 'gps',
            cityId: '',
            cityName: `GPS (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
            latitude: lat,
            longitude: lon,
            timezone: tz,
          });
          setLocSheetOpen(false);
          toast('Lokasi GPS aktif! Jadwal sholat Kemenag diperbarui.', 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          setSaving(false);
        }
      },
      () => toast('Izin GPS ditolak. Silakan pilih kota manual.', 'info'),
      { timeout: 10000 }
    );
  };

  const tzAbbr = getTimezoneAbbr(timezone);
  const platform = NotificationService.getPlatform();
  const ramadanStatus = useMemo(
    () => getRamadanStatus(todaySchedule, timezone, Date.now(), tracker.ramadanMode || 'auto'),
    [todaySchedule, timezone, tracker.ramadanMode, nextPrayer?.hhmmss]
  );
  const showHero = tab === 'jadwal' || tab === 'adzan';
  const showTabs = !(tab === 'quran' && readingQuran);

  if (loading && !todaySchedule) return <PageSkeleton />;

  const handleChangeRamadanMode = async (mode) => {
    await updateTrackerSettings({ ramadanMode: mode });
    toast(
      mode === 'on'
        ? 'Mode Ramadan diaktifkan.'
        : mode === 'off'
          ? 'Mode Ramadan dimatikan.'
          : 'Mode Ramadan diatur otomatis mengikuti kalender Hijriah.',
      'info'
    );
  };

  const handleJumpToChecklistDate = (ymd) => {
    setChecklistDate(ymd);
    setTab('checklist');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <MoonStar className="w-5 h-5 text-teal-deep dark:text-teal-300" /> Ibadah
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Jadwal sholat Kemenag RI &amp; pengingat adzan</p>
        </div>
        <button
          type="button"
          onClick={() => setLocSheetOpen(true)}
          className="min-h-[38px] max-w-[175px] px-3 rounded-xl bg-white dark:bg-dark-card border border-slate-200/80 dark:border-dark-border text-[11px] font-bold text-teal-deep dark:text-teal-200 flex items-center gap-1.5 shadow-soft"
        >
          <MapPin className="w-3.5 h-3.5 text-coral shrink-0" />
          <span className="truncate">{prefs.cityName || 'Jakarta'}</span>
        </button>
      </div>

      {/* Hero Countdown Card (focused on Jadwal & Adzan tabs) */}
      {showHero && (
      <div className="rounded-3xl bg-gradient-to-br from-teal-deep via-[#145d6f] to-[#0b3945] text-white p-5 shadow-soft relative overflow-hidden space-y-3">
        <div className="absolute -right-8 -top-8 w-36 h-36 rounded-full bg-coral/25 blur-2xl pointer-events-none" />
        <div className="relative flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold text-white/80">
              {isTomorrow ? 'Sholat Berikutnya (Besok)' : 'Sholat Berikutnya'}
            </p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <h2 className="text-2xl font-extrabold tracking-tight">{nextPrayer?.label || '-'}</h2>
              <span className="text-lg font-bold text-coral-soft tabular-nums">
                {nextPrayer?.time || '--:--'} {tzAbbr}
              </span>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-white/15 border border-white/20">
            {tzAbbr}
          </span>
        </div>

        <div className="relative rounded-2xl bg-black/20 backdrop-blur-md border border-white/15 px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] text-white/75">Hitung Mundur</p>
            <p className="text-2xl font-extrabold font-mono tracking-wider tabular-nums">
              {nextPrayer?.hhmmss || '--:--:--'}
            </p>
          </div>
          <div className="text-right min-w-0">
            <p className="text-[11px] font-bold text-emerald-200">{nextPrayer?.human || '-'}</p>
            {todaySchedule?.hijriDate && (
              <p className="text-[10px] text-white/75 truncate">{todaySchedule.hijriDate}</p>
            )}
          </div>
        </div>

        <div className="relative flex items-center justify-between gap-2 text-[10px] text-white/80 flex-wrap">
          <span className="flex items-center gap-1">
            {!isOnline || schedule?.offlineFallback ? (
              <><WifiOff className="w-3 h-3 text-amber-300" /> Mode offline (cache)</>
            ) : (
              <><Calendar className="w-3 h-3" /> Cache {schedule?.cacheDays || days.length} hari offline</>
            )}
          </span>
          <span className="truncate">{schedule?.source || 'Kemenag RI'}</span>
        </div>
      </div>
      )}

      {/* Audio Unlock / Blocked / Playing Banner */}
      {!audioState.unlocked && !audioState.playing && !audioState.blocked && (
        <Card className="p-3.5 border-teal-deep/30 bg-teal-soft/55 dark:bg-teal-deep/25 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Volume2 className="w-5 h-5 text-teal-deep dark:text-teal-200 shrink-0" />
            <p className="text-xs text-slate-800 dark:text-slate-100 leading-snug">
              Aktifkan audio agar adzan singkat dapat berbunyi saat aplikasi terbuka.
            </p>
          </div>
          <Button onClick={handleUnlockAudio} className="text-[11px] min-h-[38px] px-3 shrink-0">
            Aktifkan suara adzan
          </Button>
        </Card>
      )}

      {audioState.blocked && (
        <Card className="p-3.5 border-amber-300 bg-amber-50 dark:bg-amber-950/50 dark:border-amber-700 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <VolumeX className="w-5 h-5 text-amber-700 dark:text-amber-300 shrink-0" />
            <p className="text-xs text-amber-950 dark:text-amber-100 leading-snug">
              {audioState.blockedReason || 'Browser memblokir pemutaran adzan otomatis. Ketuk Putar untuk mengizinkan.'}
            </p>
          </div>
          <Button
            variant="coral"
            onClick={() => playAdzan({ isSubuh: audioState.isSubuh, prayerLabel: audioState.label || 'Adzan' })}
            className="text-[11px] min-h-[38px] px-3 shrink-0"
          >
            <Play className="w-3.5 h-3.5" /> Putar
          </Button>
        </Card>
      )}

      {audioState.playing && (
        <div className="rounded-2xl p-3.5 bg-teal-deep text-white shadow-soft flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Volume2 className="w-5 h-5 text-coral animate-pulse shrink-0" />
            <p className="text-xs font-bold truncate">Sedang memutar {audioState.label}...</p>
          </div>
          <Button variant="coral" onClick={stopAdzan} className="text-[11px] min-h-[36px] px-3 shrink-0">
            <Square className="w-3.5 h-3.5" /> Stop
          </Button>
        </div>
      )}

      {/* Tabs */}
      {showTabs && (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
          {[
            { id: 'jadwal', label: 'Jadwal' },
            { id: 'quran', label: "Al-Qur'an" },
            { id: 'kiblat', label: 'Kiblat' },
            { id: 'doa', label: 'Doa' },
            { id: 'kalender', label: 'Hijriah' },
            { id: 'checklist', label: 'Checklist' },
            { id: 'adzan', label: 'Adzan' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[38px] px-3 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* Tab 2: Al-Qur'an */}
      {tab === 'quran' && <QuranSection onReaderChange={setReadingQuran} />}

      {/* Tab 3: Arah Kiblat */}
      {tab === 'kiblat' && (
        <QiblaSection prefs={prefs} onOpenLocationSheet={() => setLocSheetOpen(true)} />
      )}

      {/* Tab 4: Doa Harian */}
      {tab === 'doa' && (
        <DoaSection
          doas={doas}
          doaSource={doaSource}
          doaOfflineFallback={doaOfflineFallback}
          loadingDoas={loadingDoas}
          favoriteDoaIds={tracker.favoriteDoaIds}
          onToggleFavorite={toggleFavoriteDoa}
          toast={toast}
        />
      )}

      {/* Tab 5: Kalender Hijriah, Puasa Sunnah & Mode Ramadan */}
      {tab === 'kalender' && (
        <HijriRamadanSection
          timezone={timezone}
          todaySchedule={todaySchedule}
          ramadanStatus={ramadanStatus}
          ramadanMode={tracker.ramadanMode || 'auto'}
          onChangeRamadanMode={handleChangeRamadanMode}
          onJumpToChecklistDate={handleJumpToChecklistDate}
        />
      )}

      {/* Tab 6: Checklist Ibadah (Privat Default) */}
      {tab === 'checklist' && (
        <ChecklistSection
          timezone={timezone}
          todayYMD={ramadanStatus.todayYMD}
          selectedDate={checklistDate || ramadanStatus.todayYMD}
          onChangeDate={setChecklistDate}
          ramadanActive={ramadanStatus.active}
          tracker={tracker}
          onUpdateSettings={updateTrackerSettings}
          onSaveDaily={saveDailyChecklist}
          toast={toast}
        />
      )}

      {/* Tab 1: Jadwal Sholat */}
      {tab === 'jadwal' && (
        <div className="space-y-3">
          {ramadanStatus.active && (
            <Card className="p-3.5 border-coral/40 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-teal-deep/30 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-coral">
                  Mode Ramadan • {ramadanStatus.hijri.formatted}
                </p>
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  Menuju {ramadanStatus.targetLabel}: {ramadanStatus.targetTime} {tzAbbr}
                </p>
              </div>
              <span className="text-sm font-extrabold font-mono text-teal-deep dark:text-teal-200 tabular-nums shrink-0">
                {ramadanStatus.hhmmss}
              </span>
            </Card>
          )}
          <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
            {DISPLAY_SLOTS.map((slot) => {
              const timeVal = todaySchedule?.[slot.key] || '--:--';
              const isNext = !isTomorrow && nextPrayer?.key === slot.key;
              const pCfg = slot.obligatory ? prefs.prayers?.[slot.key] || { mode: 'adzan', beforeMins: 5 } : null;
              return (
                <div
                  key={slot.key}
                  className={`px-4 py-3 flex items-center justify-between gap-3 ${
                    isNext ? 'bg-teal-soft/75 dark:bg-teal-deep/35' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isNext
                          ? 'bg-teal-deep text-white'
                          : slot.obligatory
                            ? 'bg-cream dark:bg-dark-bg text-teal-deep dark:text-teal-200'
                            : 'bg-slate-100 dark:bg-dark-bg text-slate-400'
                      }`}
                    >
                      {slot.key === 'terbit' || slot.key === 'dhuha' ? (
                        <Sunrise className="w-4 h-4" />
                      ) : (
                        <MoonStar className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className={`text-sm font-extrabold ${isNext ? 'text-teal-deep dark:text-teal-200' : 'text-slate-900 dark:text-slate-100'}`}>
                          {slot.label}
                        </p>
                        {isNext && <Badge tone="coral">Berikutnya</Badge>}
                      </div>
                      {slot.obligatory && pCfg && (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {PRAYER_MODE_LABELS[pCfg.mode] || pCfg.mode}
                          {pCfg.mode !== 'off' && pCfg.beforeMins > 0 ? ` • Pengingat -${pCfg.beforeMins} mnt` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                      {timeVal}
                    </span>
                    {slot.obligatory && pCfg && (
                      pCfg.mode === 'off' ? (
                        <BellOff className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                      ) : pCfg.mode === 'adzan' ? (
                        <Volume2 className="w-4 h-4 text-teal-deep dark:text-teal-300" />
                      ) : (
                        <Bell className="w-4 h-4 text-coral" />
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </Card>

          {/* 30-Day Offline Schedule Expander */}
          <Card className="overflow-hidden">
            <button
              type="button"
              onClick={() => setShow30Days((v) => !v)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left"
            >
              <div>
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  Jadwal 30 Hari Offline ({days.length} hari tersimpan)
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Otomatis tersedia tanpa koneksi internet
                </p>
              </div>
              {show30Days ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
            </button>

            {show30Days && (
              <div className="px-3 pb-3 overflow-x-auto">
                <table className="w-full text-[10px] tabular-nums">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-100 dark:border-dark-border">
                      <th className="py-1.5 text-left font-bold">Tgl</th>
                      <th className="py-1.5 text-center font-bold">Sbh</th>
                      <th className="py-1.5 text-center font-bold">Dzh</th>
                      <th className="py-1.5 text-center font-bold">Ash</th>
                      <th className="py-1.5 text-center font-bold">Mgh</th>
                      <th className="py-1.5 text-center font-bold">Isy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-dark-border">
                    {days.map((d) => {
                      const isToday = d.date === todaySchedule?.date;
                      return (
                        <tr key={d.date} className={isToday ? 'bg-teal-soft/50 dark:bg-teal-deep/25 font-bold' : ''}>
                          <td className="py-1.5 pr-2 whitespace-nowrap">{d.date.slice(5)}</td>
                          <td className="py-1.5 text-center">{d.subuh}</td>
                          <td className="py-1.5 text-center">{d.dzuhur}</td>
                          <td className="py-1.5 text-center">{d.ashar}</td>
                          <td className="py-1.5 text-center">{d.maghrib}</td>
                          <td className="py-1.5 text-center">{d.isya}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Sumber: {schedule?.source || 'Bimas Islam Kemenag RI'}
            </p>
            <button
              type="button"
              onClick={() => refetchSchedule()}
              className="text-[10px] font-bold text-teal-deep dark:text-teal-300 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Segarkan
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: Adzan & Notifikasi */}
      {tab === 'adzan' && (
        <div className="space-y-3">
          {/* Audio Test Card */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">Audio Adzan Singkat</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Suara muadzin asli • Bagian Takbir pembuka saja (&lt; 30 detik)
                </p>
              </div>
              <Badge tone="sage">CC0 1.0</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="soft"
                onClick={() => playAdzan({ isSubuh: false, prayerLabel: 'Tes Adzan Biasa (11 dtk)' })}
                className="text-xs min-h-[42px]"
              >
                <Play className="w-3.5 h-3.5" /> Tes Adzan (11d)
              </Button>
              <Button
                variant="soft"
                onClick={() => playAdzan({ isSubuh: true, prayerLabel: 'Tes Adzan Subuh (16 dtk)' })}
                className="text-xs min-h-[42px]"
              >
                <Play className="w-3.5 h-3.5" /> Tes Subuh (16d)
              </Button>
            </div>
            <Button variant="danger" onClick={stopAdzan} disabled={!audioState.playing && !audioState.blocked} className="w-full text-xs min-h-[40px]">
              <Square className="w-3.5 h-3.5" /> Stop Audio
            </Button>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              Sumber &amp; Lisensi: <strong>CC0 1.0 Universal (Public Domain)</strong> via Wikimedia Commons — Takbir pembuka <code>adzan-short.wav</code> (10,7s, Aaqib Azeez) &amp; <code>adzan-subuh.wav</code> (16,2s, Adam-synagda). Saat PWA tertutup, push dikirim via FCM/Web Push dengan suara bawaan perangkat.
            </p>
          </Card>

          {/* Push & Platform Status */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">Push &amp; Sinkronisasi Notifikasi</p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Platform: <strong>{platform === 'capacitor' ? 'Capacitor Native' : 'PWA Web'}</strong>
                  {syncMeta?.scheduled > 0 ? ` • ${syncMeta.scheduled} pengingat terjadwal` : ''}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Native Capacitor memakai 3 channel Android (termasuk Subuh terpisah) &amp; kuota 50/64 notifikasi iOS (14 slot disisakan untuk pengingat lain). Anti-dobel otomatis dengan push FCM.
                </p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(prefs.pushEnabled)}
                onChange={(e) => handleTogglePush(e.target.checked)}
                disabled={saving}
                className="w-5 h-5 accent-teal-deep"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-dark-border">
              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                Izin notifikasi perangkat:{' '}
                <strong className={permState === 'granted' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-300'}>
                  {permState === 'granted' ? 'Aktif' : permState === 'denied' ? 'Diblokir' : 'Belum Aktif'}
                </strong>
              </span>
              {permState !== 'granted' && (
                <Button variant="soft" onClick={handleEnableNotif} className="text-[11px] min-h-[34px] px-3">
                  Izinkan
                </Button>
              )}
            </div>
          </Card>

          {/* Per-Prayer Mode & Reminder Settings */}
          <div className="space-y-2.5">
            {PRAYER_KEYS.map((key) => {
              const cfg = prefs.prayers?.[key] || { mode: 'adzan', beforeMins: 5 };
              return (
                <Card key={key} className="p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        {PRAYER_LABELS[key]}
                      </span>
                      <Badge tone="teal">{todaySchedule?.[key] || '--:--'}</Badge>
                    </div>
                    {key === 'subuh' && <Badge tone="coral">Suara Subuh</Badge>}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-cream dark:bg-dark-bg">
                    {[
                      { id: 'adzan', label: 'Adzan' },
                      { id: 'notify', label: 'Notif Biasa' },
                      { id: 'off', label: 'Mati' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        disabled={saving}
                        onClick={() => handleUpdatePrayer(key, { mode: m.id })}
                        className={`min-h-[38px] rounded-lg text-[11px] font-bold transition-colors ${
                          cfg.mode === m.id
                            ? m.id === 'off'
                              ? 'bg-slate-600 text-white'
                              : 'bg-teal-deep text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {cfg.mode !== 'off' && (
                    <Select
                      label="Pengingat Sebelum Waktu Sholat"
                      value={String(cfg.beforeMins || 0)}
                      onChange={(e) => handleUpdatePrayer(key, { beforeMins: parseInt(e.target.value, 10) || 0 })}
                      options={BEFORE_OPTIONS}
                    />
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Roadmap Info Footer */}
      {showTabs && (
        <Card className="p-3.5 bg-cream/80 dark:bg-dark-card/60 border-dashed text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
          <p className="font-extrabold text-teal-deep dark:text-teal-200">Tahap Modul Ibadah</p>
          <p>• <strong>Tahap 1 (Aktif):</strong> Jadwal sholat Kemenag 30 hari offline, countdown, &amp; notifikasi adzan PWA.</p>
          <p>• <strong>Tahap 2 (Aktif):</strong> Al-Qur&apos;an (114 surah, 30 juz, Arab/latin/terjemahan resmi, audio per ayat, bookmark, offline, target khatam bersama).</p>
          <p>• <strong>Tahap 3 (Aktif):</strong> Arah kiblat, doa harian resmi, kalender Hijriah, puasa sunnah, mode Ramadan &amp; checklist ibadah privat.</p>
          <p>• <strong>Tahap 4 (Aktif):</strong> Bungkus Capacitor (Android/iOS), 3 channel suara kustom (terpisah Subuh), batas 50/64 slot iOS &amp; anti-dobel push/lokal.</p>
        </Card>
      )}

      {/* Location Picker Sheet */}
      <BottomSheet open={locSheetOpen} onClose={() => setLocSheetOpen(false)} title="Pilih Lokasi Jadwal Sholat">
        <div className="space-y-3">
          <Button variant="coral" onClick={handleUseGPS} disabled={saving} className="w-full text-xs min-h-[44px]">
            <LocateFixed className="w-4 h-4" /> Gunakan Lokasi GPS (Otomatis)
          </Button>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="Cari kota / kabupaten (mis. Bandung, Karawang, Makassar)..."
              className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-cream dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
            />
          </div>

          <div className="max-h-[320px] overflow-y-auto divide-y divide-slate-100 dark:divide-dark-border rounded-xl border border-slate-200/70 dark:border-dark-border">
            {loadingCities ? (
              <p className="p-4 text-xs text-slate-500 text-center">Mencari kota Kemenag...</p>
            ) : cities.length === 0 ? (
              <p className="p-4 text-xs text-slate-500 text-center">Kota tidak ditemukan.</p>
            ) : (
              cities.map((c) => {
                const selected = prefs.locationMode === 'city' && prefs.cityId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={saving}
                    onClick={() => handleSelectCity(c)}
                    className={`w-full px-3.5 py-3 text-left flex items-center justify-between gap-2 transition-colors ${
                      selected
                        ? 'bg-teal-soft/70 dark:bg-teal-deep/35'
                        : 'hover:bg-cream dark:hover:bg-dark-bg'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{c.name}</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        {c.province ? `${c.province} • ` : ''}{getTimezoneAbbr(c.timezone)} ({c.timezone})
                      </p>
                    </div>
                    {selected && <Badge tone="teal">Aktif</Badge>}
                  </button>
                );
              })
            )}
          </div>
          <p className="text-[10px] text-slate-400">
            Zona waktu otomatis menyesuaikan lokasi (WIB / WITA / WIT).
          </p>
        </div>
      </BottomSheet>
    </div>
  );
}
