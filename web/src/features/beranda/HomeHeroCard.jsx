import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Info,
  LocateFixed,
  MapPin,
  MoonStar,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatMonthLabel, formatRupiah } from '../../lib/format';
import {
  DEFAULT_HOME_WIDGETS,
  HOME_WIDGET_CATALOG,
  INDONESIA_CITIES,
  compressImageToDataUrl,
  fetchTodayWeather,
  getIndonesianGreeting,
  loadCachedWeather,
} from '../../lib/homeCard';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select } from '../../components/FormFields';
import { Button } from '../../components/UI';
import { PRAYER_KEYS, PRAYER_LABELS, getTimezoneAbbr } from '../../lib/ibadahSchedule';
import { useIbadahData } from '../ibadah/useIbadahData';

const COMPACT_WIDGET_IDS = new Set(['netCashflow', 'monthlyIncome', 'monthlyExpense', 'unpaidBills']);

function WeatherIcon({ condition, className = 'w-5 h-5' }) {
  if (condition === 'clear') return <Sun className={className} />;
  if (condition === 'cloudy') return <Cloud className={className} />;
  if (condition === 'rain') return <CloudRain className={className} />;
  if (condition === 'storm') return <CloudLightning className={className} />;
  return <CloudSun className={className} />;
}

export function HomeHeroCard({ dash }) {
  const { family, familyId, refreshMe, toast } = useApp();
  const quickPhotoInputRef = useRef(null);
  const sheetPhotoInputRef = useRef(null);

  const [showFormula, setShowFormula] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const ibadah = useIbadahData({ syncTimers: false });
  const savedCard = family?.homeCard || {};
  const coverImage = savedCard.coverImage || '';
  const hasIbadahCoords =
    Number.isFinite(Number(ibadah.prefs?.latitude)) &&
    Number(ibadah.prefs?.latitude) !== 0 &&
    Number.isFinite(Number(ibadah.prefs?.longitude)) &&
    Number(ibadah.prefs?.longitude) !== 0;
  const city = savedCard.city || (hasIbadahCoords ? ibadah.prefs.cityName : '') || 'Jakarta';
  const lat =
    typeof savedCard.lat === 'number' && savedCard.lat !== 0
      ? savedCard.lat
      : hasIbadahCoords
        ? Number(ibadah.prefs.latitude)
        : -6.2088;
  const lon =
    typeof savedCard.lon === 'number' && savedCard.lon !== 0
      ? savedCard.lon
      : hasIbadahCoords
        ? Number(ibadah.prefs.longitude)
        : 106.8456;
  const activeWidgets = Array.isArray(savedCard.widgets) ? savedCard.widgets : DEFAULT_HOME_WIDGETS;
  const greetingText = savedCard.greeting || `${getIndonesianGreeting()}, ${family?.name || 'Keluarga'}`;

  // Draft state inside customization sheet
  const [draft, setDraft] = useState({
    coverImage: '',
    greeting: '',
    city: 'Jakarta',
    lat: -6.2088,
    lon: 106.8456,
    widgets: DEFAULT_HOME_WIDGETS,
  });

  const needsWeather = activeWidgets.includes('weather');
  const needsPrayer = activeWidgets.includes('prayerTimes');
  const { data: weatherSlots } = useQuery({
    queryKey: ['weather', lat.toFixed(2), lon.toFixed(2)],
    queryFn: () => fetchTodayWeather(lat, lon),
    initialData: () => loadCachedWeather(lat, lon) || undefined,
    enabled: needsWeather,
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  const openConfigSheet = () => {
    setDraft({
      coverImage,
      greeting: savedCard.greeting || '',
      city,
      lat,
      lon,
      widgets: [...activeWidgets],
    });
    setConfigOpen(true);
  };

  const persistHomeCard = async (nextCard, successMsg) => {
    setSaving(true);
    try {
      await api.put(`/families/${familyId}/settings`, { homeCard: nextCard });
      await refreshMe();
      toast(successMsg, 'success');
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPhotoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      await persistHomeCard(
        {
          coverImage: dataUrl,
          greeting: savedCard.greeting || '',
          city,
          lat,
          lon,
          widgets: activeWidgets,
        },
        'Foto sampul beranda berhasil diperbarui!'
      );
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSheetPhotoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setDraft((d) => ({ ...d, coverImage: dataUrl }));
      toast('Foto siap disimpan. Tekan Simpan Tampilan.', 'info');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleUseGPS = () => {
    if (!navigator.geolocation) {
      toast('Peramban tidak mendukung GPS.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDraft((d) => ({
          ...d,
          city: 'Lokasi Saya',
          lat: Number(pos.coords.latitude.toFixed(4)),
          lon: Number(pos.coords.longitude.toFixed(4)),
        }));
        toast('Lokasi GPS berhasil diambil!', 'success');
      },
      () => toast('Izin lokasi ditolak. Pilih kota dari daftar.', 'info'),
      { timeout: 8000 }
    );
  };

  const toggleWidget = (id) => {
    setDraft((d) => {
      const exists = d.widgets.includes(id);
      return {
        ...d,
        widgets: exists ? d.widgets.filter((x) => x !== id) : [...d.widgets, id],
      };
    });
  };

  const moveWidget = (id, dir) => {
    setDraft((d) => {
      const idx = d.widgets.indexOf(id);
      if (idx < 0) return d;
      const target = idx + dir;
      if (target < 0 || target >= d.widgets.length) return d;
      const next = [...d.widgets];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...d, widgets: next };
    });
  };

  const handleSaveSheet = async () => {
    const ok = await persistHomeCard(draft, 'Tampilan card beranda tersimpan!');
    if (ok) setConfigOpen(false);
  };

  // Group consecutive compact metric widgets into 2-column grids
  const renderBlocks = [];
  for (let i = 0; i < activeWidgets.length; i++) {
    const id = activeWidgets[i];
    if (COMPACT_WIDGET_IDS.has(id)) {
      const group = [id];
      while (i + 1 < activeWidgets.length && COMPACT_WIDGET_IDS.has(activeWidgets[i + 1])) {
        group.push(activeWidgets[i + 1]);
        i++;
      }
      renderBlocks.push({ kind: 'grid', ids: group });
    } else {
      renderBlocks.push({ kind: 'single', id });
    }
  }

  const renderCompactMetric = (id) => {
    let label = '';
    let value = 0;
    let colorClass = 'text-white';
    let prefix = '';
    if (id === 'netCashflow') {
      label = 'Sisa Saldo Bulan Ini';
      value = dash.monthlySummary.netCashflow;
      prefix = value > 0 ? '+' : '';
      colorClass = value >= 0 ? 'text-emerald-200' : 'text-amber-300';
    } else if (id === 'monthlyIncome') {
      label = 'Saldo Masuk';
      value = dash.monthlySummary.totalIncome;
      colorClass = 'text-emerald-200';
    } else if (id === 'monthlyExpense') {
      label = 'Saldo Keluar';
      value = dash.monthlySummary.totalExpense;
      colorClass = 'text-rose-200';
    } else if (id === 'unpaidBills') {
      label = 'Tagihan Belum Dibayar';
      value = dash.unpaidBills;
      colorClass = value > 0 ? 'text-amber-200' : 'text-emerald-200';
    }
    return (
      <div
        key={id}
        className="rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 px-3 py-2.5 min-w-0"
      >
        <p className="text-[10px] font-semibold text-white/85 truncate">{label}</p>
        <p className={`text-sm font-extrabold mt-0.5 truncate ${colorClass}`}>
          {prefix}
          {formatRupiah(value)}
        </p>
      </div>
    );
  };

  const freeCashNegative = dash.freeCash < 0;

  return (
    <>
      <div
        className={`rounded-3xl text-white shadow-soft relative overflow-hidden ${
          coverImage ? 'bg-slate-900' : 'bg-gradient-to-br from-teal-deep via-[#145d6f] to-[#0b3945]'
        }`}
      >
        {coverImage ? (
          <>
            <img
              src={coverImage}
              alt="Foto sampul keluarga"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-950/35 to-slate-950/75 pointer-events-none" />
          </>
        ) : (
          <div className="absolute -right-10 -top-10 w-36 h-36 rounded-full bg-coral/25 blur-2xl pointer-events-none" />
        )}

        <div className="relative p-5 space-y-3.5 min-h-[190px] flex flex-col justify-between">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-extrabold tracking-tight drop-shadow-sm truncate">
                {greetingText}
              </p>
              <p className="text-[11px] font-medium text-white/80 drop-shadow-sm">
                {family?.name || 'Ruang Keluarga'}
              </p>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-black/25 backdrop-blur-md border border-white/15 shrink-0">
              {formatMonthLabel(dash.month)}
            </span>
          </div>

          {/* Customizable Widgets */}
          {renderBlocks.length > 0 && (
            <div className="space-y-2.5">
              {renderBlocks.map((block, bIdx) => {
                if (block.kind === 'grid') {
                  return (
                    <div
                      key={`grid-${bIdx}`}
                      className={`grid gap-2 ${block.ids.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}
                    >
                      {block.ids.map(renderCompactMetric)}
                    </div>
                  );
                }

                const id = block.id;
                if (id === 'weather') {
                  const slots = weatherSlots || [
                    { label: 'Pagi', temp: null, condition: 'partly' },
                    { label: 'Siang', temp: null, condition: 'clear' },
                    { label: 'Sore', temp: null, condition: 'cloudy' },
                    { label: 'Malam', temp: null, condition: 'partly' },
                  ];
                  return (
                    <div
                      key="weather"
                      className="rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 px-3 py-2.5"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] font-bold text-white/90 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {city}
                        </span>
                        <span className="text-[10px] text-white/70">Hari ini</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 text-center">
                        {slots.map((s) => (
                          <div key={s.label} className="flex flex-col items-center gap-1">
                            <span className="text-[10px] font-medium text-white/85">{s.label}</span>
                            <WeatherIcon condition={s.condition} className="w-5 h-5 text-white drop-shadow-sm" />
                            <span className="text-xs font-extrabold">{s.temp !== null ? `${s.temp}°` : '--°'}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }

                if (id === 'prayerTimes' && needsPrayer) {
                  const tzAbbr = getTimezoneAbbr(ibadah.timezone);
                  return (
                    <Link
                      key="prayerTimes"
                      to="/ibadah"
                      className="block rounded-2xl bg-white/15 hover:bg-white/20 backdrop-blur-md border border-white/25 px-3 py-2.5 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-[10px] font-bold text-white/95 flex items-center gap-1 truncate">
                          <MoonStar className="w-3 h-3 text-coral-soft shrink-0" />
                          {ibadah.nextPrayer
                            ? `Berikutnya: ${ibadah.nextPrayer.label} ${ibadah.nextPrayer.time} ${tzAbbr}`
                            : 'Jadwal Sholat'}
                        </span>
                        <span className="text-[10px] font-extrabold font-mono text-emerald-200 shrink-0 tabular-nums">
                          {ibadah.nextPrayer?.hhmmss || '--:--:--'}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1 text-center">
                        {PRAYER_KEYS.map((k) => {
                          const isNext = !ibadah.isTomorrow && ibadah.nextPrayer?.key === k;
                          return (
                            <div
                              key={k}
                              className={`rounded-xl py-1 px-0.5 ${
                                isNext ? 'bg-coral/85 text-white shadow-sm' : 'bg-black/10 text-white/90'
                              }`}
                            >
                              <p className="text-[9px] font-semibold opacity-90 truncate">{PRAYER_LABELS[k]}</p>
                              <p className="text-[11px] font-extrabold tabular-nums mt-0.5">
                                {ibadah.todaySchedule?.[k] || '--:--'}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </Link>
                  );
                }

                if (id === 'totalBalance') {
                  return (
                    <div
                      key="totalBalance"
                      className="rounded-2xl bg-black/20 backdrop-blur-md border border-white/15 px-3.5 py-2.5"
                    >
                      <p className="text-[11px] font-medium text-white/85">Total Saldo Semua Wallet</p>
                      <p className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-0.5 drop-shadow-sm">
                        {formatRupiah(dash.totalBalance)}
                      </p>
                    </div>
                  );
                }

                if (id === 'freeCash') {
                  return (
                    <div
                      key="freeCash"
                      className="rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-semibold text-white/90 flex items-center gap-1">
                            Uang Bebas Bulan Ini
                            <Info className="w-3.5 h-3.5 opacity-80" />
                          </p>
                          <p className={`text-xl font-extrabold mt-0.5 ${freeCashNegative ? 'text-amber-300' : 'text-emerald-200'}`}>
                            {formatRupiah(dash.freeCash)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowFormula((v) => !v)}
                          className="min-h-[36px] px-2.5 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold flex items-center gap-1"
                        >
                          Rincian {showFormula ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {showFormula && (
                        <div className="mt-2.5 pt-2.5 border-t border-white/20 space-y-1.5 text-xs">
                          <div className="flex justify-between text-white/85">
                            <span>Saldo Likuid</span>
                            <span className="font-semibold text-white">{formatRupiah(dash.liquidBalance)}</span>
                          </div>
                          <div className="flex justify-between text-white/85">
                            <span>Tagihan Belum Dibayar</span>
                            <span className="font-semibold text-rose-200">- {formatRupiah(dash.unpaidBills)}</span>
                          </div>
                          <div className="flex justify-between text-white/85">
                            <span>Cicilan Bulan Ini</span>
                            <span className="font-semibold text-rose-200">- {formatRupiah(dash.unpaidInstallments)}</span>
                          </div>
                          <div className="flex justify-between text-white/85">
                            <span>Sisa Alokasi Tabungan</span>
                            <span className="font-semibold text-rose-200">- {formatRupiah(dash.remainingSavingsAllocation)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }

                return null;
              })}
            </div>
          )}

          {/* Action Pills */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={openConfigSheet}
              className="min-h-[34px] px-3 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md border border-white/25 text-white text-[11px] font-bold flex items-center gap-1.5 active:scale-95 transition-transform"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Atur card
            </button>
            <button
              type="button"
              disabled={photoBusy || saving}
              onClick={() => quickPhotoInputRef.current?.click()}
              className="min-h-[34px] px-3.5 rounded-full bg-white/95 hover:bg-white text-slate-900 shadow-sm text-[11px] font-bold flex items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5" /> {photoBusy ? 'Memproses...' : 'Ganti foto'}
            </button>
            <input
              ref={quickPhotoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleQuickPhotoChange}
            />
          </div>
        </div>
      </div>

      {/* Customization Bottom Sheet */}
      <BottomSheet open={configOpen} onClose={() => setConfigOpen(false)} title="Atur Tampilan Card Beranda">
        <div className="space-y-4">
          {/* Photo Picker */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Foto Latar Card</p>
            <div className="flex items-center gap-3">
              <div className="w-24 h-16 rounded-2xl overflow-hidden border border-slate-200 dark:border-dark-border bg-gradient-to-br from-teal-deep to-[#0b3945] shrink-0">
                {draft.coverImage && (
                  <img src={draft.coverImage} alt="Pratinjau foto" className="w-full h-full object-cover" />
                )}
              </div>
              <div className="flex-1 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="soft"
                  disabled={photoBusy}
                  onClick={() => sheetPhotoInputRef.current?.click()}
                  className="text-xs px-3 py-2"
                >
                  <Camera className="w-4 h-4" /> {draft.coverImage ? 'Ganti Foto' : 'Pilih Foto'}
                </Button>
                {draft.coverImage && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setDraft((d) => ({ ...d, coverImage: '' }))}
                    className="text-xs px-3 py-2 text-rose-600 dark:text-rose-400"
                  >
                    <Trash2 className="w-4 h-4" /> Hapus Foto
                  </Button>
                )}
                <input
                  ref={sheetPhotoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleSheetPhotoChange}
                />
              </div>
            </div>
          </div>

          {/* Greeting */}
          <Input
            label="Sapaan di Card (Opsional)"
            placeholder={`${getIndonesianGreeting()}, ${family?.name || 'Keluarga'}`}
            value={draft.greeting}
            onChange={(e) => setDraft((d) => ({ ...d, greeting: e.target.value }))}
          />

          {/* Weather City */}
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <Select
                label="Kota Cuaca"
                className="flex-1"
                value={INDONESIA_CITIES.some((c) => c.name === draft.city) ? draft.city : '__custom__'}
                onChange={(e) => {
                  const found = INDONESIA_CITIES.find((c) => c.name === e.target.value);
                  if (found) setDraft((d) => ({ ...d, city: found.name, lat: found.lat, lon: found.lon }));
                }}
                options={[
                  ...INDONESIA_CITIES.map((c) => ({ value: c.name, label: c.name })),
                  ...(!INDONESIA_CITIES.some((c) => c.name === draft.city)
                    ? [{ value: '__custom__', label: draft.city || 'Lokasi Saya' }]
                    : []),
                ]}
              />
              <Button
                type="button"
                variant="soft"
                onClick={handleUseGPS}
                className="text-xs px-3 min-h-[44px] shrink-0"
              >
                <LocateFixed className="w-4 h-4" /> GPS
              </Button>
            </div>
            {hasIbadahCoords && (
              <button
                type="button"
                onClick={() => {
                  setDraft((d) => ({
                    ...d,
                    city: ibadah.prefs.cityName || 'Lokasi Ibadah',
                    lat: Number(ibadah.prefs.latitude),
                    lon: Number(ibadah.prefs.longitude),
                  }));
                  toast(`Kota cuaca disamakan dengan lokasi Ibadah (${ibadah.prefs.cityName}).`, 'info');
                }}
                className="text-[11px] font-bold text-teal-deep dark:text-teal-300 flex items-center gap-1"
              >
                <MoonStar className="w-3.5 h-3.5" /> Ikuti lokasi Ibadah ({ibadah.prefs.cityName})
              </button>
            )}
          </div>

          {/* Widget Selection & Ordering */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Widget yang Ditampilkan ({draft.widgets.length}/{HOME_WIDGET_CATALOG.length})
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Centang info yang ingin muncul di dalam card. Gunakan panah untuk mengatur urutannya.
            </p>
            <div className="space-y-2">
              {/* Show active widgets first in user order, then inactive widgets */}
              {[
                ...draft.widgets.map((id) => HOME_WIDGET_CATALOG.find((w) => w.id === id)).filter(Boolean),
                ...HOME_WIDGET_CATALOG.filter((w) => !draft.widgets.includes(w.id)),
              ].map((w) => {
                const idx = draft.widgets.indexOf(w.id);
                const enabled = idx >= 0;
                return (
                  <div
                    key={w.id}
                    className={`rounded-2xl border p-3 flex items-center justify-between gap-2 transition-colors ${
                      enabled
                        ? 'bg-teal-soft/50 dark:bg-teal-deep/25 border-teal-deep/30'
                        : 'bg-white dark:bg-dark-bg border-slate-200/70 dark:border-dark-border'
                    }`}
                  >
                    <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => toggleWidget(w.id)}
                        className="w-4 h-4 accent-teal-deep rounded shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{w.label}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{w.desc}</p>
                      </div>
                    </label>
                    {enabled && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveWidget(w.id, -1)}
                          aria-label="Naikkan"
                          className="w-8 h-8 rounded-lg bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draft.widgets.length - 1}
                          onClick={() => moveWidget(w.id, 1)}
                          aria-label="Turunkan"
                          className="w-8 h-8 rounded-lg bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <Button onClick={handleSaveSheet} disabled={saving || photoBusy} className="w-full">
            {saving ? 'Menyimpan...' : 'Simpan Tampilan'}
          </Button>
        </div>
      </BottomSheet>
    </>
  );
}
