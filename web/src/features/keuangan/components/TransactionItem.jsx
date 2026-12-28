import { useRef } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { ArrowLeftRight, Trash2, WifiOff } from 'lucide-react';
import { formatRupiah, formatTxTime } from '../../../lib/format';
import { getCategoryVisual } from '../../../lib/txCategories';

export function TransactionItem({
  tx,
  showBookBadge = false,
  onSelect,
  onDelete,
}) {
  const isIncome = tx.type === 'income';
  const isTransfer = tx.type === 'transfer';
  const isOffline = Boolean(tx._offline);

  const visual = getCategoryVisual(tx.category, tx.type);
  const Icon = visual.icon;

  const x = useMotionValue(0);
  const deleteBgOpacity = useTransform(x, [-88, -18, 0], [1, 0.55, 0]);
  const draggedRef = useRef(false);

  const title = (tx.note || '').trim() || tx.category || 'Transaksi';
  const walletLabel = isTransfer
    ? `${tx.walletName || 'Wallet'} → ${tx.toWalletName || 'Tujuan'}`
    : tx.walletName || 'Wallet';
  const subtitleParts = [tx.category, walletLabel, tx.createdByName].filter(Boolean);

  const amountVal = tx.amountIdr || tx.amount || 0;
  const amountPrefix = isIncome ? '+' : isTransfer ? '' : '-';
  const typeAriaLabel = isIncome ? 'Pemasukan' : isTransfer ? 'Transfer' : 'Pengeluaran';
  const txTime = formatTxTime(tx);

  return (
    <div className="relative overflow-hidden bg-white dark:bg-dark-card">
      {/* Swipe-left Delete Backdrop */}
      {!isOffline && (
        <motion.div
          style={{ opacity: deleteBgOpacity }}
          aria-hidden="true"
          className="absolute inset-0 bg-rose-600 dark:bg-rose-700 flex items-center justify-end pr-5 gap-1.5 text-white text-xs font-bold pointer-events-none"
        >
          <Trash2 className="w-4 h-4" />
          <span>Hapus</span>
        </motion.div>
      )}

      {/* Draggable Foreground Row */}
      <motion.div
        style={isOffline ? undefined : { x }}
        drag={isOffline ? false : 'x'}
        dragDirectionLock
        dragConstraints={{ left: -96, right: 0 }}
        dragElastic={{ left: 0.18, right: 0 }}
        onDragStart={() => {
          draggedRef.current = true;
        }}
        onDragEnd={(_, info) => {
          animate(x, 0, { type: 'spring', stiffness: 420, damping: 32 });
          if (!isOffline && (info.offset.x < -64 || info.velocity.x < -420)) {
            onDelete?.(tx);
          }
          setTimeout(() => {
            draggedRef.current = false;
          }, 80);
        }}
        onClick={() => {
          if (draggedRef.current) return;
          onSelect?.(tx);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect?.(tx);
          }
        }}
        aria-label={`${typeAriaLabel} ${title} ${amountPrefix}${formatRupiah(amountVal)}`}
        className="relative w-full min-h-[64px] px-3.5 py-3 bg-white dark:bg-dark-card flex items-center gap-3 active:bg-cream/70 dark:active:bg-dark-bg/50 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-deep"
      >
        {/* Category Icon */}
        <span
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${visual.bg} ${visual.text}`}
          aria-hidden="true"
        >
          <Icon className="w-5 h-5" />
        </span>

        {/* Text Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-[13px] font-bold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </p>
            {isOffline && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[10px] font-bold shrink-0">
                <WifiOff className="w-2.5 h-2.5" aria-hidden="true" /> Offline
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {subtitleParts.join(' • ')}
          </p>
          {showBookBadge && !isOffline && (
            <span
              className={`mt-1 inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                tx.book === 'usaha'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {tx.book === 'usaha' ? 'Buku Usaha' : 'Buku Keluarga'}
            </span>
          )}
        </div>

        {/* Right-aligned Tabular Amount */}
        <div className="flex flex-col items-end shrink-0 pl-1">
          <span
            className={`text-[13px] font-extrabold tabular-nums whitespace-nowrap flex items-center gap-0.5 ${
              isIncome
                ? 'text-emerald-700 dark:text-emerald-300'
                : isTransfer
                  ? 'text-slate-600 dark:text-slate-300'
                  : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {isTransfer && <ArrowLeftRight className="w-3 h-3 shrink-0 text-teal-deep dark:text-teal-300" aria-hidden="true" />}
            {amountPrefix}
            {formatRupiah(amountVal)}
          </span>
          <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums whitespace-nowrap">
            {txTime ? `${txTime} • ${typeAriaLabel}` : typeAriaLabel}
          </span>
        </div>
      </motion.div>
    </div>
  );
}
