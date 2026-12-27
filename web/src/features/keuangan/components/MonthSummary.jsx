import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Scale } from 'lucide-react';
import { formatRupiah } from '../../../lib/format';
import { currentMonthInTz, formatMonthLabel, shiftMonth } from '../../../lib/txCategories';
import { Skeleton } from '../../../components/UI';

export function MonthSummary({
  month,
  timezone = 'Asia/Jakarta',
  summary,
  isLoading = false,
  onChangeMonth,
}) {
  const thisMonth = currentMonthInTz(timezone);
  const isCurrent = month === thisMonth;
  const income = summary?.totalIncome || 0;
  const expense = summary?.totalExpense || 0;
  const net = summary?.netCashflow ?? income - expense;
  const transferCount = summary?.transferCount || 0;

  return (
    <section
      aria-label="Ringkasan bulanan"
      className="rounded-2xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border shadow-soft p-3.5 space-y-3"
    >
      {/* Month Selector */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChangeMonth(shiftMonth(month, -1))}
          aria-label="Bulan sebelumnya"
          className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center bg-cream dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border text-slate-700 dark:text-slate-200 hover:bg-teal-soft/60 dark:hover:bg-teal-deep/40 active:scale-95 transition-all"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center min-w-0">
          <span className="text-sm font-extrabold text-teal-deep dark:text-teal-200 truncate">
            {formatMonthLabel(month)}
          </span>
          {!isCurrent ? (
            <button
              type="button"
              onClick={() => onChangeMonth(thisMonth)}
              className="text-[11px] font-bold text-coral hover:underline min-h-[24px] px-2"
            >
              Kembali ke bulan ini
            </button>
          ) : (
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Bulan ini • {timezone.replace('Asia/', '')}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onChangeMonth(shiftMonth(month, 1))}
          aria-label="Bulan berikutnya"
          className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center bg-cream dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border text-slate-700 dark:text-slate-200 hover:bg-teal-soft/60 dark:hover:bg-teal-deep/40 active:scale-95 transition-all"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* 3-Column Summary (Masuk, Keluar, Selisih) */}
      {isLoading ? (
        <div className="grid grid-cols-3 gap-2">
          <Skeleton className="h-[68px]" />
          <Skeleton className="h-[68px]" />
          <Skeleton className="h-[68px]" />
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {/* Masuk */}
          <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200/60 dark:border-emerald-800/60 p-2.5 min-w-0">
            <p className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
              <ArrowDownLeft className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Masuk</span>
            </p>
            <p className="text-xs sm:text-[13px] font-extrabold text-emerald-800 dark:text-emerald-200 tabular-nums mt-1 truncate">
              +{formatRupiah(income)}
            </p>
          </div>

          {/* Keluar */}
          <div className="rounded-xl bg-coral-soft/65 dark:bg-coral/15 border border-coral/25 dark:border-coral/35 p-2.5 min-w-0">
            <p className="text-[10px] font-bold text-coral-dark dark:text-coral flex items-center gap-1">
              <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Keluar</span>
            </p>
            <p className="text-xs sm:text-[13px] font-extrabold text-slate-900 dark:text-slate-100 tabular-nums mt-1 truncate">
              -{formatRupiah(expense)}
            </p>
          </div>

          {/* Selisih */}
          <div
            className={`rounded-xl p-2.5 min-w-0 border ${
              net >= 0
                ? 'bg-teal-soft/75 dark:bg-teal-deep/35 border-teal-deep/20 dark:border-teal-400/30'
                : 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/60'
            }`}
          >
            <p
              className={`text-[10px] font-bold flex items-center gap-1 ${
                net >= 0
                  ? 'text-teal-deep dark:text-teal-200'
                  : 'text-rose-700 dark:text-rose-300'
              }`}
            >
              <Scale className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Selisih</span>
            </p>
            <p
              className={`text-xs sm:text-[13px] font-extrabold tabular-nums mt-1 truncate ${
                net >= 0
                  ? 'text-teal-deep dark:text-teal-100'
                  : 'text-rose-700 dark:text-rose-200'
              }`}
            >
              {net >= 0 ? '+' : '-'}
              {formatRupiah(Math.abs(net))}
            </p>
          </div>
        </div>
      )}

      {transferCount > 0 && (
        <p className="text-[10px] text-slate-500 dark:text-slate-400 text-center">
          {transferCount} transfer internal ({formatRupiah(summary?.transferTotal || 0)}) tidak dihitung ke Masuk/Keluar/Selisih.
        </p>
      )}
    </section>
  );
}
