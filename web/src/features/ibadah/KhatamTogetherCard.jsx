import { useMemo, useState } from 'react';
import { BookOpen, Check, Edit3, RotateCcw, Users } from 'lucide-react';
import {
  QURAN_JUZ_LIST,
  computeKhatamStats,
  getTodayYMD,
} from '../../lib/quranJuzData';
import { Badge, Button, Card } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input } from '../../components/FormFields';

function addDaysYMD(ymd, days) {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return ymd;
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

export function KhatamTogetherCard({
  khatam,
  loading,
  familyId,
  saveKhatam,
  toggleKhatamJuz,
  onOpenJuz,
  toast,
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useState('toggle'); // 'toggle' | 'read'
  const [saving, setSaving] = useState(false);
  const [busyJuz, setBusyJuz] = useState(null);

  const today = useMemo(() => getTodayYMD(), []);
  const [title, setTitle] = useState(khatam?.title || 'Khatam Bersama');
  const [startDate, setStartDate] = useState(khatam?.startDate || today);
  const [targetDate, setTargetDate] = useState(khatam?.targetDate || addDaysYMD(today, 29));
  const [notes, setNotes] = useState(khatam?.notes || '');
  const [resetProgress, setResetProgress] = useState(false);

  const stats = useMemo(() => computeKhatamStats(khatam, today), [khatam, today]);

  const openEditor = () => {
    setTitle(khatam?.title || 'Khatam Bersama');
    setStartDate(khatam?.startDate || today);
    setTargetDate(khatam?.targetDate || addDaysYMD(today, 29));
    setNotes(khatam?.notes || '');
    setResetProgress(false);
    setSheetOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveKhatam({ active: true, title, startDate, targetDate, notes, resetProgress });
      setSheetOpen(false);
    } catch (err) {
      toast(err.message || 'Gagal menyimpan target khatam.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCellClick = async (juzNum) => {
    if (mode === 'read') {
      onOpenJuz(juzNum);
      return;
    }
    const existing = khatam?.completedJuz?.[String(juzNum)];
    const nextCompleted = !(existing && existing.completed);
    setBusyJuz(juzNum);
    try {
      await toggleKhatamJuz(juzNum, nextCompleted);
      toast(
        nextCompleted ? `Juz ${juzNum} ditandai selesai!` : `Status Juz ${juzNum} dibatalkan.`,
        nextCompleted ? 'success' : 'info'
      );
    } catch (err) {
      toast(err.message || 'Gagal memperbarui status juz.', 'error');
    } finally {
      setBusyJuz(null);
    }
  };

  if (!familyId) {
    return (
      <Card className="p-5 text-center space-y-2">
        <Users className="w-6 h-6 text-teal-deep dark:text-teal-300 mx-auto" />
        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
          Target Khatam Bersama Keluarga
        </p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Masuk ke ruang keluarga untuk membuat target khatam dan berbagi progres juz bersama pasangan.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {/* Summary Progress Card */}
      <Card className="p-4 space-y-3 bg-gradient-to-br from-teal-deep to-[#145d6f] text-white border-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold text-white/75 flex items-center gap-1">
              <Users className="w-3 h-3" /> Target Khatam Bersama
            </p>
            <h3 className="text-base font-extrabold truncate">{khatam?.title || 'Khatam Bersama'}</h3>
          </div>
          <button
            type="button"
            onClick={openEditor}
            className="min-h-[34px] px-2.5 rounded-xl bg-white/15 border border-white/25 text-[11px] font-bold flex items-center gap-1 shrink-0"
          >
            <Edit3 className="w-3 h-3" /> Atur
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-extrabold tabular-nums">
              {stats.completedCount} / 30 Juz ({stats.percent}%)
            </span>
            {khatam?.active && khatam?.targetDate ? (
              <span className="text-[10px] text-white/80">
                {stats.remainingJuz === 0
                  ? 'MasyaAllah, Khatam!'
                  : stats.isOverdue
                    ? 'Lewat tanggal target'
                    : `${stats.daysLeft} hari tersisa`}
              </span>
            ) : (
              <span className="text-[10px] text-white/75">Belum atur jadwal</span>
            )}
          </div>
          <div className="h-2.5 rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full rounded-full bg-coral transition-all duration-300"
              style={{ width: `${Math.min(100, stats.percent)}%` }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px] text-white/85 flex-wrap">
          {khatam?.active && stats.remainingJuz > 0 && (
            <span>Target harian: <strong>{stats.dailyTargetJuz} juz/hari</strong></span>
          )}
          <div className="flex items-center gap-1.5 flex-wrap">
            {Object.entries(stats.memberCounts).map(([name, count]) => (
              <span key={name} className="px-2 py-0.5 rounded-full bg-white/15 font-bold">
                {name}: {count} juz
              </span>
            ))}
          </div>
        </div>
      </Card>

      {/* Mode toggle */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-slate-600 dark:text-slate-300">
          {mode === 'toggle' ? 'Ketuk juz untuk tandai selesai / batal:' : 'Ketuk juz untuk langsung membaca:'}
        </p>
        <div className="flex gap-1 p-0.5 rounded-lg bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border shrink-0">
          <button
            type="button"
            onClick={() => setMode('toggle')}
            className={`px-2.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 ${
              mode === 'toggle' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Check className="w-3 h-3" /> Tandai
          </button>
          <button
            type="button"
            onClick={() => setMode('read')}
            className={`px-2.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 ${
              mode === 'read' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BookOpen className="w-3 h-3" /> Baca
          </button>
        </div>
      </div>

      {/* 30 Juz Grid */}
      <Card className="p-3">
        {loading && !khatam ? (
          <p className="text-xs text-slate-500 text-center py-4">Memuat progres khatam...</p>
        ) : (
          <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
            {QURAN_JUZ_LIST.map((j) => {
              const entry = khatam?.completedJuz?.[String(j.juz)];
              const done = Boolean(entry && entry.completed);
              const busy = busyJuz === j.juz;
              return (
                <button
                  key={j.juz}
                  type="button"
                  disabled={busy}
                  onClick={() => handleCellClick(j.juz)}
                  className={`min-h-[54px] rounded-xl border p-1.5 flex flex-col items-center justify-center gap-0.5 transition-all ${
                    done
                      ? 'bg-emerald-50 dark:bg-emerald-950/45 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                      : 'bg-cream/60 dark:bg-dark-bg border-slate-200/80 dark:border-dark-border text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-0.5">
                    {done && <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />}
                    <span className="text-xs font-extrabold tabular-nums">{j.juz}</span>
                  </div>
                  <span className="text-[9px] truncate max-w-full opacity-80">
                    {done ? (entry.completedByName || 'Selesai').split(' ')[0] : mode === 'read' ? 'Baca' : 'Juz'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {khatam?.notes && (
        <Card className="p-3 text-[11px] text-slate-600 dark:text-slate-300">
          <strong>Catatan:</strong> {khatam.notes}
        </Card>
      )}

      {/* Editor BottomSheet */}
      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Atur Target Khatam Bersama">
        <form onSubmit={handleSave} className="space-y-3">
          <Input
            label="Nama Target"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="mis. Khatam Ramadan Berdua"
            required
          />
          <div className="grid grid-cols-2 gap-2.5">
            <Input
              label="Tanggal Mulai"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
            <Input
              label="Tanggal Target"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              required
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] text-slate-500">Preset cepat:</span>
            {[30, 60, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setTargetDate(addDaysYMD(startDate || today, d - 1))}
                className="px-2.5 py-1 rounded-full bg-teal-soft/70 dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 text-[10px] font-bold"
              >
                {d} hari
              </button>
            ))}
          </div>
          <Input
            label="Catatan (opsional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="mis. Bagi 1 juz/hari setelah Subuh & Maghrib"
          />
          <label className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
            <input
              type="checkbox"
              checked={resetProgress}
              onChange={(e) => setResetProgress(e.target.checked)}
              className="w-4 h-4 accent-coral"
            />
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Reset seluruh centang 30 juz (mulai khatam baru)</span>
          </label>
          <Button type="submit" disabled={saving} className="w-full min-h-[44px] text-xs">
            {saving ? 'Menyimpan...' : 'Simpan Target Khatam'}
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
