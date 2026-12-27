import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, Heart, Sparkles, Wallet, Wrench } from 'lucide-react';

export function Card({ children, className = '', onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={`rounded-2xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border shadow-soft ${
        onClick ? 'text-left w-full active:scale-[0.99] transition-transform' : ''
      } ${className}`}
    >
      {children}
    </Tag>
  );
}

export function SectionTitle({ title, subtitle, action }) {
  return (
    <div className="flex items-end justify-between gap-2 mb-3">
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Skeleton({ className = '' }) {
  return <div className={`ayfa-shimmer rounded-2xl ${className}`} />;
}

const SKELETON_MESSAGES = [
  'Menyiapkan data keluarga...',
  'Menyinkronkan catatan terbaru...',
  'Sebentar lagi siap...',
];

const SKELETON_TIPS = [
  'Tip: Tekan tombol + lalu "Suara AI" untuk catat transaksi, agenda, atau servis.',
  'Tip: Gunakan "Tempel Rekap WA" di Chat AI untuk banyak transaksi sekaligus.',
  'Tip: Semua perubahan otomatis tersinkron ke perangkat pasangan.',
];

const SKELETON_ICONS = [Wallet, CalendarDays, Wrench, Heart, Sparkles];

export function PageSkeleton({ variant = 'default' }) {
  const [msgIdx, setMsgIdx] = useState(0);
  const [tipIdx, setTipIdx] = useState(0);
  const [iconIdx, setIconIdx] = useState(() => {
    if (variant === 'calendar') return 1;
    if (variant === 'maintenance') return 2;
    if (variant === 'love') return 3;
    return 0;
  });

  useEffect(() => {
    const id = setInterval(() => {
      setMsgIdx((p) => (p + 1) % SKELETON_MESSAGES.length);
    }, 1500);
    return () => clearInterval(id);
  }, []);

  const ActiveIcon = SKELETON_ICONS[iconIdx % SKELETON_ICONS.length];

  return (
    <div className="space-y-4">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="rounded-2xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border shadow-soft p-5 flex flex-col items-center text-center gap-3 overflow-hidden relative"
      >
        <motion.button
          type="button"
          whileTap={{ scale: 0.88, rotate: 12 }}
          onClick={() => {
            setIconIdx((i) => (i + 1) % SKELETON_ICONS.length);
            setMsgIdx((p) => (p + 1) % SKELETON_MESSAGES.length);
          }}
          aria-label="Ikon pemuatan interaktif"
          className="relative w-14 h-14 flex items-center justify-center rounded-2xl bg-teal-soft/80 dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 cursor-pointer"
        >
          <motion.span
            animate={{ rotate: 360 }}
            transition={{ duration: 4, repeat: Infinity, ease: 'linear' }}
            className="absolute -inset-1.5 rounded-[1.15rem] border-2 border-dashed border-coral/50 pointer-events-none"
          />
          <ActiveIcon className="w-6 h-6" />
        </motion.button>

        <div className="h-5 flex items-center justify-center overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.p
              key={msgIdx}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="text-xs font-bold text-teal-deep dark:text-teal-200"
            >
              {SKELETON_MESSAGES[msgIdx]}
            </motion.p>
          </AnimatePresence>
        </div>

        <button
          type="button"
          onClick={() => setTipIdx((t) => (t + 1) % SKELETON_TIPS.length)}
          className="max-w-xs px-3 py-1.5 rounded-xl bg-cream dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:border-teal-deep/40 transition-colors"
        >
          <AnimatePresence mode="wait">
            <motion.span
              key={tipIdx}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="block"
            >
              {SKELETON_TIPS[tipIdx]}
            </motion.span>
          </AnimatePresence>
        </button>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.06 }}
        className="grid grid-cols-2 gap-3"
      >
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </motion.div>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.12 }}
      >
        <Skeleton className="h-28 w-full" />
      </motion.div>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.18 }}
      >
        <Skeleton className="h-36 w-full" />
      </motion.div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 dark:border-dark-border bg-white/60 dark:bg-dark-card/50 p-6 text-center flex flex-col items-center">
      {Icon && (
        <div className="w-12 h-12 rounded-2xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center mb-3">
          <Icon className="w-6 h-6" />
        </div>
      )}
      <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{title}</p>
      {description && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-[260px]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message = 'Terjadi kendala saat memuat data.', onRetry }) {
  return (
    <div className="rounded-2xl border border-coral/40 bg-coral-soft/60 dark:bg-coral/10 p-5 text-center">
      <p className="text-sm font-bold text-coral-dark dark:text-coral">Ups, gagal memuat data</p>
      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-3 px-4 py-2 rounded-xl bg-teal-deep text-white text-xs font-semibold touch-target"
        >
          Coba Lagi
        </button>
      )}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  className = '',
  type = 'button',
  loading = false,
  loadingText = '',
  disabled = false,
  ...props
}) {
  const styles = {
    primary: 'bg-teal-deep hover:bg-teal-mid text-white dark:bg-[#237B8E] dark:hover:bg-[#2b8fa5]',
    coral: 'bg-coral hover:bg-coral-dark text-white',
    soft: 'bg-teal-soft text-teal-deep hover:bg-teal-deep/15 dark:bg-teal-deep/40 dark:text-teal-100',
    ghost: 'bg-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-dark-border',
    danger: 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300',
  };
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none min-h-[44px] ${
        loading ? 'ayfa-btn-sheen' : ''
      } ${styles[variant] || styles.primary} ${className}`}
      {...props}
    >
      {loading ? (
        <>
          <span className="inline-flex items-center gap-1" aria-hidden="true">
            <span className="ayfa-dot-wave" />
            <span className="ayfa-dot-wave" />
            <span className="ayfa-dot-wave" />
          </span>
          <span>{loadingText || children}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

export function Badge({ children, tone = 'teal' }) {
  const tones = {
    teal: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/40 dark:text-teal-100',
    coral: 'bg-coral-soft text-coral-dark dark:bg-coral/20 dark:text-coral',
    sage: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    rose: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${tones[tone] || tones.teal}`}>
      {children}
    </span>
  );
}

export function AyFaLogo({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" fill="none" aria-label="Logo AyFa">
      <rect width="128" height="128" rx="32" fill="#0F4C5C" />
      <circle cx="88" cy="36" r="14" fill="#E07A5F" fillOpacity="0.92" />
      <path d="M30 68L64 38L98 68V94C98 98.4183 94.4183 102 90 102H38C33.5817 102 30 98.4183 30 94V68Z" fill="#FBF8F3" />
      <path d="M64 88C64 88 47 77.6 47 67.2C47 62.1 50.9 58 55.8 58C59.1 58 62.1 59.9 64 62.8C65.9 59.9 68.9 58 72.2 58C77.1 58 81 62.1 81 67.2C81 77.6 64 88 64 88Z" fill="#E07A5F" />
    </svg>
  );
}
