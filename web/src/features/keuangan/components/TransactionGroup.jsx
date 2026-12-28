import { formatRupiah } from '../../../lib/format';
import { formatGroupDateHeader } from '../../../lib/txCategories';
import { TransactionItem } from './TransactionItem';

export function TransactionGroup({
  date,
  items = [],
  dailyTotal,
  timezone = 'Asia/Jakarta',
  showBookBadge = false,
  stickyTopClass = 'top-[116px]',
  onSelect,
  onDelete,
  onCycleReimburse,
}) {
  const income = dailyTotal?.income || 0;
  const expense = dailyTotal?.expense || 0;
  const net = dailyTotal?.net ?? income - expense;
  const count = dailyTotal?.count || items.length;

  return (
    <section className="space-y-1.5" aria-label={`Transaksi tanggal ${date}`}>
      {/* Sticky Date Header with Server-Computed Full-Day Total */}
      <div
        className={`sticky ${stickyTopClass} z-10 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-cream/95 dark:bg-dark-bg/95 backdrop-blur-md border border-slate-200/60 dark:border-dark-border/70`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <h3 className="text-xs font-extrabold text-teal-deep dark:text-teal-200 truncate">
            {formatGroupDateHeader(date, timezone)}
          </h3>
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
            {count}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[11px] font-extrabold tabular-nums">
          {income > 0 && expense > 0 && (
            <span className="hidden sm:inline text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              +{formatRupiah(income)} / -{formatRupiah(expense)}
            </span>
          )}
          {net !== 0 ? (
            <span
              className={
                net > 0
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-700 dark:text-slate-200'
              }
            >
              {net > 0 ? '+' : '-'}
              {formatRupiah(Math.abs(net))}
            </span>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">Netral</span>
          )}
        </div>
      </div>

      {/* Items Card */}
      <div className="rounded-2xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border shadow-soft divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
        {items.map((tx) => (
          <TransactionItem
            key={tx.id || tx.clientTxId}
            tx={tx}
            showBookBadge={showBookBadge}
            onSelect={onSelect}
            onDelete={onDelete}
            onCycleReimburse={onCycleReimburse}
          />
        ))}
      </div>
    </section>
  );
}
