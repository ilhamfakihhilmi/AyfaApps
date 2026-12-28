import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react';
import { addDaysToYMD, getHijriDateParts } from '../../lib/hijriCalendar';
import { Badge, Button, Card } from '../../components/UI';
import { Select } from '../../components/FormFields';

const WAJIB_ITEMS = [
  { key: 'subuh', label: 'Sholat Subuh' },
  { key: 'dzuhur', label: 'Sholat Dzuhur' },
  { key: 'ashar', label: 'Sholat Ashar' },
  { key: 'maghrib', label: 'Sholat Maghrib' },
  { key: 'isya', label: 'Sholat Isya' },
];

const SUNNAH_ITEMS = [
  { key: 'dhuha', label: 'Sholat Dhuha' },
  { key: 'tahajud', label: 'Tahajud / Qiyamul Lail' },
  { key: 'rawatib', label: 'Sholat Rawatib' },
  { key: 'dzikir_pagi', label: 'Dzikir Pagi' },
  { key: 'dzikir_petang', label: 'Dzikir Petang' },
  { key: 'tilawah', label: "Tilawah Al-Qur'an" },
  { key: 'sedekah', label: 'Sedekah / Kebaikan' },
];

const RAMADAN_ITEMS = [
  { key: 'sahur', label: 'Sahur' },
  { key: 'puasa_ramadan', label: 'Puasa Ramadan' },
  { key: 'tarawih', label: 'Sholat Tarawih' },
  { key: 'tadarus', label: 'Tadarus Ramadan' },
];

const FASTING_OPTIONS = [
  { value: '', label: 'Tidak berpuasa' },
  { value: 'wajib_ramadan', label: 'Puasa Ramadan' },
  { value: 'senin_kamis', label: 'Puasa Senin / Kamis' },
  { value: 'ayyamul_bidh', label: 'Puasa Ayyamul Bidh' },
  { value: 'syawal', label: 'Puasa Syawal' },
  { value: 'arafah', label: 'Puasa Arafah' },
  { value: 'asyura', label: "Puasa Tasu'a / Asyura" },
  { value: 'qadha', label: 'Puasa Qadha' },
  { value: 'lainnya', label: 'Puasa Lainnya' },
];

function customKey(label) {
  return `custom:${label}`;
}

export function ChecklistSection({
  timezone = 'Asia/Jakarta',
  todayYMD,
  selectedDate,
  onChangeDate,
  ramadanActive = false,
  tracker,
  onUpdateSettings,
  onSaveDaily,
  toast,
}) {
  const [newItemLabel, setNewItemLabel] = useState('');
  const activeDate = selectedDate || todayYMD;
  const hijri = useMemo(() => getHijriDateParts(activeDate, timezone), [activeDate, timezone]);

  const entry = tracker?.dailyLogs?.[activeDate] || { items: {}, fastingType: '', notes: '' };
  const [notesDraft, setNotesDraft] = useState(entry.notes || '');
  useEffect(() => {
    setNotesDraft(entry.notes || '');
  }, [activeDate, entry.notes]);
  const itemsMap = entry.items || {};
  const customItems = Array.isArray(tracker?.customChecklistItems) ? tracker.customChecklistItems : [];

  const allTrackedKeys = useMemo(() => {
    const keys = [...WAJIB_ITEMS, ...SUNNAH_ITEMS].map((i) => i.key);
    if (ramadanActive) {
      keys.push(...RAMADAN_ITEMS.map((i) => i.key));
    }
    for (const c of customItems) keys.push(customKey(c));
    return keys;
  }, [customItems, ramadanActive]);

  const doneCount = allTrackedKeys.filter((k) => Boolean(itemsMap[k])).length;
  const pct = allTrackedKeys.length > 0 ? Math.round((doneCount / allTrackedKeys.length) * 100) : 0;

  const toggleItem = async (key) => {
    const nextItems = { ...itemsMap, [key]: !itemsMap[key] };
    if (!nextItems[key]) delete nextItems[key];
    await onSaveDaily(activeDate, {
      items: nextItems,
      fastingType: entry.fastingType || '',
      notes: entry.notes || '',
    });
  };

  const changeFasting = async (ft) => {
    await onSaveDaily(activeDate, {
      items: itemsMap,
      fastingType: ft,
      notes: entry.notes || '',
    });
  };

  const handleSaveNotes = async () => {
    if ((notesDraft || '') === (entry.notes || '')) return;
    await onSaveDaily(activeDate, {
      items: itemsMap,
      fastingType: entry.fastingType || '',
      notes: notesDraft,
    });
    toast('Catatan pribadi disimpan.', 'success');
  };

  const handleAddCustom = async (e) => {
    e.preventDefault();
    const label = newItemLabel.trim();
    if (!label) return;
    if (customItems.length >= 10) {
      toast('Maksimal 10 amalan tambahan pribadi.', 'info');
      return;
    }
    if (customItems.some((c) => c.toLowerCase() === label.toLowerCase())) {
      toast('Amalan tersebut sudah ada.', 'info');
      return;
    }
    await onUpdateSettings({ customChecklistItems: [...customItems, label] });
    setNewItemLabel('');
    toast('Amalan pribadi ditambahkan.', 'success');
  };

  const handleRemoveCustom = async (label) => {
    const next = customItems.filter((c) => c !== label);
    await onUpdateSettings({ customChecklistItems: next });
    toast('Amalan pribadi dihapus.', 'info');
  };

  const last7Days = useMemo(() => {
    const out = [];
    for (let i = -6; i <= 0; i += 1) {
      const ymd = addDaysToYMD(todayYMD, i);
      const log = tracker?.dailyLogs?.[ymd];
      const count = log?.items ? Object.values(log.items).filter(Boolean).length : 0;
      out.push({ ymd, dayLabel: ymd.slice(8), count });
    }
    return out;
  }, [todayYMD, tracker?.dailyLogs]);

  const renderGroup = (title, list, accent = 'teal') => (
    <Card className="p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">{title}</h3>
        <Badge tone={accent === 'coral' ? 'coral' : 'teal'}>
          {list.filter((i) => Boolean(itemsMap[i.key])).length}/{list.length}
        </Badge>
      </div>
      <div className="grid grid-cols-1 gap-1.5">
        {list.map((item) => {
          const checked = Boolean(itemsMap[item.key]);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleItem(item.key)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center justify-between gap-3 text-left transition-all ${
                checked
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100'
                  : 'bg-cream/55 dark:bg-dark-bg/70 border-slate-200/80 dark:border-dark-border text-slate-700 dark:text-slate-200'
              }`}
            >
              <span className={`text-xs font-bold ${checked ? 'line-through opacity-80' : ''}`}>
                {item.label}
              </span>
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border ${
                  checked
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white dark:bg-dark-card border-slate-300 dark:border-slate-600'
                }`}
              >
                {checked && <Check className="w-3.5 h-3.5" />}
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );

  return (
    <div className="space-y-3">
      {/* Privacy Banner */}
      <Card className="p-3 bg-teal-soft/55 dark:bg-teal-deep/30 border-teal-deep/25 flex items-center gap-2.5">
        <Lock className="w-4 h-4 text-teal-deep dark:text-teal-200 shrink-0" />
        <p className="text-[11px] text-slate-800 dark:text-slate-100 leading-snug">
          <strong>Checklist Privat (Default):</strong> Catatan ibadah ini hanya tersimpan di akun pribadimu dan <strong>tidak terlihat</strong> oleh pasangan.
        </p>
      </Card>

      {/* Date Navigator & Progress */}
      <Card className="p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onChangeDate(addDaysToYMD(activeDate, -1))}
            className="min-w-[38px] min-h-[38px] rounded-xl bg-cream dark:bg-dark-bg flex items-center justify-center"
            aria-label="Hari sebelumnya"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="text-center min-w-0">
            <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
              {activeDate === todayYMD ? `Hari Ini (${activeDate})` : activeDate}
            </p>
            <p className="text-[10px] text-teal-deep dark:text-teal-300 font-semibold">{hijri.formatted}</p>
          </div>
          <button
            type="button"
            onClick={() => onChangeDate(addDaysToYMD(activeDate, 1))}
            className="min-w-[38px] min-h-[38px] rounded-xl bg-cream dark:bg-dark-bg flex items-center justify-center"
            aria-label="Hari berikutnya"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {activeDate !== todayYMD && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => onChangeDate(todayYMD)}
              className="text-[10px] font-bold text-coral underline"
            >
              Kembali ke Hari Ini
            </button>
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className="text-slate-600 dark:text-slate-300">Progres Hari Ini</span>
            <span className="text-teal-deep dark:text-teal-300 tabular-nums">
              {doneCount}/{allTrackedKeys.length} ({pct}%)
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-cream dark:bg-dark-bg overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </Card>

      {renderGroup('Sholat Wajib', WAJIB_ITEMS)}
      {ramadanActive && renderGroup('Amalan Khusus Mode Ramadan', RAMADAN_ITEMS, 'coral')}
      {renderGroup('Sunnah & Amalan Harian', SUNNAH_ITEMS)}

      {/* Fasting & Personal Note */}
      <Card className="p-3.5 space-y-2.5">
        <Select
          label="Catatan Puasa Hari Ini"
          value={entry.fastingType || ''}
          onChange={(e) => changeFasting(e.target.value)}
          options={FASTING_OPTIONS}
        />
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Catatan Pribadi (opsional)
          </label>
          <textarea
            rows={2}
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={handleSaveNotes}
            placeholder="Refleksi atau doa khusus hari ini..."
            className="w-full rounded-xl bg-cream/60 dark:bg-dark-bg border border-slate-200 dark:border-dark-border p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
          />
          {notesDraft !== (entry.notes || '') && (
            <Button variant="soft" onClick={handleSaveNotes} className="min-h-[34px] px-3 text-[11px]">
              Simpan Catatan
            </Button>
          )}
        </div>
      </Card>

      {/* Custom Personal Items */}
      <Card className="p-3.5 space-y-2.5">
        <h3 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
          Amalan Tambahan Pribadi ({customItems.length}/10)
        </h3>
        {customItems.length > 0 && (
          <div className="space-y-1.5">
            {customItems.map((label) => {
              const key = customKey(label);
              const checked = Boolean(itemsMap[key]);
              return (
                <div key={label} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleItem(key)}
                    className={`flex-1 min-h-[42px] px-3 rounded-xl border flex items-center justify-between gap-2 text-left ${
                      checked
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700'
                        : 'bg-cream/55 dark:bg-dark-bg/70 border-slate-200 dark:border-dark-border'
                    }`}
                  >
                    <span className={`text-xs font-bold truncate ${checked ? 'line-through opacity-80' : ''}`}>
                      {label}
                    </span>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                        checked ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCustom(label)}
                    className="min-w-[38px] min-h-[42px] rounded-xl text-slate-400 hover:text-rose-500 flex items-center justify-center"
                    aria-label={`Hapus ${label}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <form onSubmit={handleAddCustom} className="flex items-center gap-2">
          <input
            type="text"
            value={newItemLabel}
            onChange={(e) => setNewItemLabel(e.target.value)}
            maxLength={60}
            placeholder="mis. Sholawat 100x, Hafalan Juz 30..."
            className="flex-1 min-h-[40px] px-3 rounded-xl bg-cream/60 dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
          />
          <Button type="submit" variant="soft" className="min-h-[40px] px-3 text-xs shrink-0">
            <Plus className="w-4 h-4" /> Tambah
          </Button>
        </form>
      </Card>

      {/* 7-Day Mini Summary */}
      <Card className="p-3.5 space-y-2">
        <p className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100">Ringkasan 7 Hari Terakhir</p>
        <div className="grid grid-cols-7 gap-1.5 text-center">
          {last7Days.map((d) => {
            const active = d.ymd === activeDate;
            const intensity =
              d.count >= 8
                ? 'bg-emerald-600 text-white'
                : d.count >= 4
                  ? 'bg-emerald-200 dark:bg-emerald-800 text-emerald-950 dark:text-emerald-100'
                  : d.count > 0
                    ? 'bg-teal-soft dark:bg-teal-deep/50 text-teal-deep dark:text-teal-200'
                    : 'bg-cream dark:bg-dark-bg text-slate-400';
            return (
              <button
                key={d.ymd}
                type="button"
                onClick={() => onChangeDate(d.ymd)}
                className={`rounded-xl py-2 flex flex-col items-center gap-0.5 border ${
                  active ? 'border-teal-deep ring-1 ring-teal-deep/40' : 'border-transparent'
                } ${intensity}`}
              >
                <span className="text-[10px] font-bold tabular-nums">{d.dayLabel}</span>
                <span className="text-[9px] tabular-nums">{d.count}</span>
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
