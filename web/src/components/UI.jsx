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
  return <div className={`animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-700/40 ${className}`} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-40 w-full" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-36 w-full" />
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

export function Button({ children, variant = 'primary', className = '', type = 'button', ...props }) {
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
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none min-h-[44px] ${styles[variant] || styles.primary} ${className}`}
      {...props}
    >
      {children}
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
