import { forwardRef } from 'react';
import { formatRupiah, parseIntStrict } from '../lib/format';

export function MoneyInput({ label, value, onChange, placeholder = '0', error, helper }) {
  const numVal = Math.trunc(Number(value) || 0);
  const display = numVal > 0 ? numVal.toLocaleString('id-ID') : '';

  return (
    <div>
      {label && <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{label}</label>}
      <div className="relative">
        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-teal-deep dark:text-teal-300">
          Rp
        </span>
        <input
          type="text"
          inputMode="numeric"
          value={display}
          placeholder={placeholder}
          onChange={(e) => onChange(parseIntStrict(e.target.value))}
          className="w-full min-h-[46px] pl-11 pr-4 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
        />
      </div>
      {error ? (
        <p className="text-[11px] text-rose-600 mt-1">{error}</p>
      ) : helper ? (
        <p className="text-[11px] text-slate-500 mt-1">{helper}</p>
      ) : numVal > 0 ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{formatRupiah(numVal)} (integer)</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef(function Input({ label, error, className = '', ...props }, ref) {
  return (
    <div className={className}>
      {label && <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{label}</label>}
      <input
        ref={ref}
        className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
        {...props}
      />
      {error && <p className="text-[11px] text-rose-600 mt-1">{error}</p>}
    </div>
  );
});
Input.displayName = 'Input';

export const Select = forwardRef(function Select({ label, options = [], error, className = '', ...props }, ref) {
  return (
    <div className={className}>
      {label && <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{label}</label>}
      <select
        ref={ref}
        className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <p className="text-[11px] text-rose-600 mt-1">{error}</p>}
    </div>
  );
});
Select.displayName = 'Select';

export const Textarea = forwardRef(function Textarea({ label, error, className = '', ...props }, ref) {
  return (
    <div className={className}>
      {label && <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{label}</label>}
      <textarea
        ref={ref}
        rows={3}
        className="w-full p-3.5 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
        {...props}
      />
      {error && <p className="text-[11px] text-rose-600 mt-1">{error}</p>}
    </div>
  );
});
Textarea.displayName = 'Textarea';
