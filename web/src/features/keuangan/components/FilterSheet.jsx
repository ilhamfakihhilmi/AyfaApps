import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { BottomSheet } from '../../../components/BottomSheet';
import { Button } from '../../../components/UI';

const DEFAULT_FILTERS = {
  type: 'all',
  book: 'all',
  reimburse: 'all',
  category: '',
  walletId: '',
  createdBy: '',
};

function Chip({ active, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold border transition-all active:scale-[0.97] ${
        active
          ? 'bg-teal-deep text-white border-teal-deep shadow-sm'
          : 'bg-cream dark:bg-dark-bg text-slate-700 dark:text-slate-200 border-slate-200 dark:border-dark-border hover:border-teal-deep/40'
      }`}
    >
      {label}
    </button>
  );
}

export function FilterSheet({
  open,
  onClose,
  filters,
  onApply,
  categories = [],
  wallets = [],
  members = [],
}) {
  const [draft, setDraft] = useState(filters || DEFAULT_FILTERS);

  useEffect(() => {
    if (open) setDraft(filters || DEFAULT_FILTERS);
  }, [open, filters]);

  const setField = (key, val) => setDraft((prev) => ({ ...prev, [key]: val }));

  const handleReset = () => {
    setDraft(DEFAULT_FILTERS);
  };

  const handleApply = () => {
    onApply(draft);
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Filter Transaksi">
      <div className="space-y-4">
        {/* Tipe */}
        <div className="space-y-2">
          <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">Tipe Transaksi</p>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'expense', label: 'Keluar (-)' },
              { id: 'income', label: 'Masuk (+)' },
              { id: 'transfer', label: 'Transfer' },
            ].map((t) => (
              <Chip
                key={t.id}
                label={t.label}
                active={draft.type === t.id}
                onClick={() => setField('type', t.id)}
              />
            ))}
          </div>
        </div>

        {/* Buku */}
        <div className="space-y-2">
          <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">Buku Keuangan</p>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: 'Semua Buku' },
              { id: 'keluarga', label: 'Keluarga' },
              { id: 'usaha', label: 'Usaha' },
            ].map((b) => (
              <Chip
                key={b.id}
                label={b.label}
                active={draft.book === b.id}
                onClick={() => setField('book', b.id)}
              />
            ))}
          </div>
        </div>

        {/* Status Talangan / Reimburse */}
        <div className="space-y-2">
          <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">Status Talangan / Reimburse</p>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'any', label: 'Semua Talangan' },
              { id: 'pending', label: 'Harus Diganti' },
              { id: 'reimbursed', label: 'Sudah Diganti' },
              { id: 'none', label: 'Bukan Talangan' },
            ].map((r) => (
              <Chip
                key={r.id}
                label={r.label}
                active={(draft.reimburse || 'all') === r.id}
                onClick={() => setField('reimburse', r.id)}
              />
            ))}
          </div>
        </div>

        {/* Kategori */}
        {categories.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">Kategori</p>
            <div className="flex flex-wrap gap-2">
              <Chip
                label="Semua"
                active={!draft.category}
                onClick={() => setField('category', '')}
              />
              {categories.map((cat) => (
                <Chip
                  key={cat}
                  label={cat}
                  active={draft.category === cat}
                  onClick={() => setField('category', draft.category === cat ? '' : cat)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Wallet */}
        {wallets.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">Wallet / Rekening</p>
            <div className="flex flex-wrap gap-2">
              <Chip
                label="Semua"
                active={!draft.walletId}
                onClick={() => setField('walletId', '')}
              />
              {wallets.map((w) => (
                <Chip
                  key={w.id}
                  label={w.name}
                  active={draft.walletId === w.id}
                  onClick={() => setField('walletId', draft.walletId === w.id ? '' : w.id)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Pencatat */}
        {members.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">Pencatat</p>
            <div className="flex flex-wrap gap-2">
              <Chip
                label="Semua"
                active={!draft.createdBy}
                onClick={() => setField('createdBy', '')}
              />
              {members.map((m) => (
                <Chip
                  key={m.uid}
                  label={m.displayName || m.email}
                  active={draft.createdBy === m.uid}
                  onClick={() => setField('createdBy', draft.createdBy === m.uid ? '' : m.uid)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2.5 pt-2 sticky bottom-0 bg-white dark:bg-dark-card pb-1">
          <Button type="button" variant="soft" onClick={handleReset}>
            <RotateCcw className="w-4 h-4" /> Reset
          </Button>
          <Button type="button" onClick={handleApply}>
            Terapkan Filter
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
