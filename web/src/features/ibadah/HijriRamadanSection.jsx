import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  MoonStar,
  Sparkles,
} from 'lucide-react';
import {
  WEEKDAY_SHORT_ID,
  buildHijriMonthGrid,
  getIslamicDayMarkers,
  getUpcomingSunnahFasts,
} from '../../lib/hijriCalendar';
import { getTimezoneAbbr } from '../../lib/ibadahSchedule';
import { Badge, Button, Card } from '../../components/UI';

export function HijriRamadanSection({
  timezone = 'Asia/Jakarta',
  todaySchedule,
  ramadanStatus,
  ramadanMode = 'auto',
  onChangeRamadanMode,
  onJumpToChecklistDate,
}) {
  const todayYMD = ramadanStatus?.todayYMD || new Date().toISOString().slice(0, 10);
  const initY = parseInt(todayYMD.slice(0, 4), 10) || 2026;
  const initM = parseInt(todayYMD.slice(5, 7), 10) || 1;

  const [viewYear, setViewYear] = useState(initY);
  const [viewMonth, setViewMonth] = useState(initM);
  const [selectedYMD, setSelectedYMD] = useState(todayYMD);

  const grid = useMemo(
    () => buildHijriMonthGrid(viewYear, viewMonth, timezone),
    [viewYear, viewMonth, timezone]
  );

  const selectedMarkers = useMemo(
    () => getIslamicDayMarkers(selectedYMD, timezone),
    [selectedYMD, timezone]
  );

  const upcomingFasts = useMemo(
    () => getUpcomingSunnahFasts(todayYMD, 30, timezone),
    [todayYMD, timezone]
  );

  const tzAbbr = getTimezoneAbbr(timezone);

  const shiftMonth = (delta) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  };

  return (
    <div className="space-y-3">
      {/* Today Hijri Hero + Mode Ramadan Selector */}
      <Card className="p-4 bg-gradient-to-br from-teal-deep via-[#145d6f] to-[#0b3945] text-white border-0 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold text-white/75 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Hari Ini (Hijriah • {tzAbbr})
            </p>
            <h2 className="text-lg font-extrabold tracking-tight mt-0.5">
              {ramadanStatus?.hijri?.formatted || '-'}
            </h2>
          </div>
          {ramadanStatus?.active && (
            <Badge tone="coral">
              <Sparkles className="w-3 h-3" /> Ramadan
            </Badge>
          )}
        </div>

        <div className="space-y-1.5">
          <p className="text-[10px] text-white/75">Mode Ramadan</p>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/20 border border-white/15">
            {[
              { id: 'auto', label: 'Otomatis' },
              { id: 'on', label: 'Aktif' },
              { id: 'off', label: 'Mati' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeRamadanMode(m.id)}
                className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors ${
                  ramadanMode === m.id ? 'bg-coral text-white' : 'text-white/80 hover:bg-white/10'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Active Ramadan Countdown Card */}
      {ramadanStatus?.active && (
        <Card className="p-4 border-coral/40 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-teal-deep/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-coral flex items-center gap-1">
                <MoonStar className="w-3.5 h-3.5" />
                {ramadanStatus.phase === 'berpuasa'
                  ? 'Sedang Berpuasa'
                  : ramadanStatus.phase === 'sahur'
                    ? 'Waktu Sahur'
                    : 'Malam Ramadan'}
              </p>
              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
                Menuju {ramadanStatus.targetLabel}: {ramadanStatus.targetTime} {tzAbbr}
              </p>
            </div>
            <span className="text-lg font-extrabold font-mono text-teal-deep dark:text-teal-200 tabular-nums">
              {ramadanStatus.hhmmss}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
            {[
              { label: 'Imsak', value: todaySchedule?.imsak },
              { label: 'Subuh', value: todaySchedule?.subuh },
              { label: 'Maghrib', value: todaySchedule?.maghrib },
              { label: 'Isya', value: todaySchedule?.isya },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-xl bg-white/85 dark:bg-dark-card border border-amber-200/70 dark:border-dark-border py-1.5 px-1"
              >
                <p className="text-slate-500 dark:text-slate-400">{s.label}</p>
                <p className="font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {s.value || '--:--'}
                </p>
              </div>
            ))}
          </div>
          {!ramadanStatus.isActualRamadan && (
            <p className="text-[10px] text-amber-800 dark:text-amber-300">
              Mode Ramadan sedang diaktifkan manual (pratinjau). Pilih &quot;Otomatis&quot; agar aktif sesuai bulan Ramadan Hijriah.
            </p>
          )}
        </Card>
      )}

      {/* Interactive Hijri & Gregorian Month Grid */}
      <Card className="p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="min-w-[36px] min-h-[36px] rounded-xl bg-cream dark:bg-dark-bg flex items-center justify-center"
            aria-label="Bulan sebelumnya"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="text-center min-w-0">
            <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">{grid.gregorianLabel}</p>
            <p className="text-[10px] text-teal-deep dark:text-teal-300 truncate">{grid.hijriSpanLabel}</p>
          </div>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="min-w-[36px] min-h-[36px] rounded-xl bg-cream dark:bg-dark-bg flex items-center justify-center"
            aria-label="Bulan berikutnya"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAY_SHORT_ID.map((w) => (
            <span key={w} className="text-[10px] font-bold text-slate-400 py-1">
              {w}
            </span>
          ))}
          {Array.from({ length: grid.leadingBlanks }).map((_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {grid.days.map((d) => {
            const isToday = d.ymd === todayYMD;
            const isSelected = d.ymd === selectedYMD;
            const hasSunnah = d.sunnahFasts.length > 0;
            const hasHoliday = d.holidays.length > 0;
            return (
              <button
                key={d.ymd}
                type="button"
                onClick={() => setSelectedYMD(d.ymd)}
                className={`min-h-[46px] rounded-xl border p-0.5 flex flex-col items-center justify-center gap-0.5 transition-all ${
                  isSelected
                    ? 'bg-teal-deep text-white border-teal-deep'
                    : isToday
                      ? 'bg-teal-soft/80 dark:bg-teal-deep/40 border-teal-deep/50 text-teal-deep dark:text-teal-100'
                      : d.isRamadan
                        ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/60'
                        : 'bg-cream/50 dark:bg-dark-bg/60 border-transparent'
                }`}
              >
                <span className="text-xs font-extrabold leading-none tabular-nums">{d.gDay}</span>
                <span className={`text-[8px] leading-none tabular-nums ${isSelected ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'}`}>
                  {d.hijri.day}
                </span>
                <div className="flex items-center gap-0.5 h-1.5">
                  {hasSunnah && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-emerald-300' : 'bg-emerald-500'}`} />
                  )}
                  {hasHoliday && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-coral-soft' : 'bg-coral'}`} />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-center gap-4 text-[10px] text-slate-500 dark:text-slate-400 pt-1">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Puasa Sunnah
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-coral" /> Hari Besar Islam
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded bg-amber-100 border border-amber-300" /> Ramadan
          </span>
        </div>
      </Card>

      {/* Selected Day Detail */}
      <Card className="p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">{selectedYMD}</p>
            <p className="text-[11px] text-teal-deep dark:text-teal-300 font-semibold">
              {selectedMarkers.hijri.formatted}
            </p>
          </div>
          <Button
            variant="soft"
            onClick={() => onJumpToChecklistDate(selectedYMD)}
            className="text-[11px] min-h-[36px] px-3 shrink-0"
          >
            <CheckSquare className="w-3.5 h-3.5" /> Checklist
          </Button>
        </div>

        {selectedMarkers.holidays.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selectedMarkers.holidays.map((h) => (
              <Badge key={h} tone="coral">{h}</Badge>
            ))}
          </div>
        )}
        {selectedMarkers.sunnahFasts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selectedMarkers.sunnahFasts.map((f, idx) => (
              <Badge key={`${f.code}-${idx}`} tone="sage">{f.label}</Badge>
            ))}
          </div>
        )}
        {selectedMarkers.isRamadan && (
          <p className="text-[11px] text-amber-800 dark:text-amber-300">
            Termasuk bulan suci <strong>Ramadan</strong> (puasa wajib bagi yang mampu).
          </p>
        )}
        {selectedMarkers.holidays.length === 0 && selectedMarkers.sunnahFasts.length === 0 && !selectedMarkers.isRamadan && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Tidak ada hari besar atau jadwal puasa sunnah khusus pada tanggal ini.
          </p>
        )}
      </Card>

      {/* Upcoming Sunnah Fasts (30 days) */}
      <Card className="p-3.5 space-y-2.5">
        <div>
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
            Jadwal Puasa Sunnah (30 Hari ke Depan)
          </h3>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            Berdasarkan kalender Hijriah Umm al-Qura ({tzAbbr}) — hari raya &amp; tasyrik otomatis dikecualikan.
          </p>
        </div>
        <div className="max-h-[240px] overflow-y-auto divide-y divide-slate-100 dark:divide-dark-border">
          {upcomingFasts.map((m) => (
            <button
              key={m.ymd}
              type="button"
              onClick={() => onJumpToChecklistDate(m.ymd)}
              className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-cream/50 dark:hover:bg-dark-bg/50 rounded-lg px-1"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                  {m.ymd === todayYMD ? 'Hari Ini • ' : ''}{m.ymd}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">{m.hijri.formatted}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-1 max-w-[55%]">
                {m.sunnahFasts.map((f, i) => (
                  <Badge key={`${m.ymd}-${f.code}-${i}`} tone="sage">{f.label}</Badge>
                ))}
              </div>
            </button>
          ))}
        </div>
      </Card>

      <p className="text-[10px] text-slate-400 px-1 leading-relaxed">
        Catatan: Tanggal Hijriah dihitung otomatis (Umm al-Qura) sebagai acuan. Untuk kepastian 1 Ramadan, 1 Syawal, dan 1 Dzulhijjah di Indonesia, ikuti sidang isbat resmi Kementerian Agama RI.
      </p>
    </div>
  );
}
