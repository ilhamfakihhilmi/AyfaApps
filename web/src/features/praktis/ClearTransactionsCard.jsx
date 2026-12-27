import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Calendar, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatRupiah, todayKey } from '../../lib/format';
import { BottomSheet } from '../../components/BottomSheet';
import { Badge, Button, Card } from '../../components/UI';
import { Input, Select } from '../../components/FormFields';

const SCOPES = [
  { id: 'date', label: 'Per Tanggal' },
  { id: 'month', label: 'Per Bulan' },
  { id: 'year', label: 'Per Tahun' },
  { id: 'all', label: 'Semua' },
];

const BOOK_LABELS = {
  all: 'Semua Buku',
  keluarga: 'Buku Keluarga',
  usaha: 'Buku Usaha',
};

function formatScopeLabel(scope, value) {
  if (scope === 'all') return 'SEMUA TRANSAKSI';
  if (scope === 'year') return `Tahun ${value}`;
  if (scope === 'month') {
    const [y, m] = (value || '').split('-');
    if (!y || !m) return value || '-';
    const d = new Date(Number(y), Number(m) - 1, 1);
    return `Bulan ${d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}`;
  }
  if (scope === 'date') {
    const d = new Date(`${value}T00:00:00`);
    if (Number.isNaN(d.getTime())) return value || '-';
    return `Tanggal ${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  return value || '-';
}

export function ClearTransactionsCard() {
  const { familyId, toast } = useApp();
  const queryClient = useQueryClient();

  const today = todayKey();
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();

  const [scope, setScope] = useState('month');
  const [dateVal, setDateVal] = useState(today);
  const [monthVal, setMonthVal] = useState(currentMonth);
  const [yearVal, setYearVal] = useState(String(currentYear));
  const [book, setBook] = useState('all');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const yearOptions = useMemo(() => {
    const out = [];
    for (let y = currentYear + 1; y >= 2020; y -= 1) {
      out.push({ value: String(y), label: String(y) });
    }
    return out;
  }, [currentYear]);

  const activeValue = scope === 'date' ? dateVal : scope === 'month' ? monthVal : scope === 'year' ? yearVal : '';
  const hasValidValue = scope === 'all' || Boolean(activeValue);

  const { data: preview, isFetching: loadingPreview, error: previewError } = useQuery({
    queryKey: ['clearTxPreview', familyId, scope, activeValue, book],
    queryFn: () =>
      api.post(`/families/${familyId}/transactions/bulk-delete`, {
        scope,
        value: activeValue,
        book,
        dryRun: true,
      }),
    enabled: Boolean(familyId && hasValidValue),
    staleTime: 60 * 1000,
    retry: false,
  });

  const matchedCount = preview?.matchedCount || 0;
  const scopeLabel = formatScopeLabel(scope, activeValue);
  const canConfirm = confirmText.trim().toUpperCase() === 'HAPUS';

  const handleConfirmDelete = async () => {
    if (!canConfirm || deleting) return;
    setDeleting(true);
    try {
      const res = await api.post(`/families/${familyId}/transactions/bulk-delete`, {
        scope,
        value: activeValue,
        book,
        dryRun: false,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transactions', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['transactionsPage', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['wallets', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['reports', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['budgets', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['trash', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['clearTxPreview', familyId] }),
      ]);
      setConfirmOpen(false);
      setConfirmText('');
      if (res?.failedCount > 0) {
        toast(`Berhasil menghapus ${res.deletedCount} transaksi (${res.failedCount} gagal).`, 'info');
      } else {
        toast(`Berhasil menghapus ${res?.deletedCount || 0} transaksi ke tab Sampah.`, 'success');
      }
    } catch (err) {
      toast(err.message || 'Gagal menghapus transaksi.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Card className="p-4 space-y-3 border-rose-200/80 dark:border-rose-900/60">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-500" /> Hapus / Bersihkan Transaksi
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Hapus massal berdasarkan tanggal, bulan, tahun, atau semua transaksi sekaligus.
            </p>
          </div>
          <Badge tone="rose">Zona Hati-hati</Badge>
        </div>

        {/* Scope Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-cream dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScope(s.id)}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-bold transition-colors ${
                scope === s.id
                  ? s.id === 'all'
                    ? 'bg-rose-600 text-white'
                    : 'bg-teal-deep text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-dark-card'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Value & Book Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {scope === 'date' && (
            <Input
              label="Pilih Tanggal"
              type="date"
              value={dateVal}
              onChange={(e) => setDateVal(e.target.value)}
            />
          )}
          {scope === 'month' && (
            <Input
              label="Pilih Bulan"
              type="month"
              value={monthVal}
              onChange={(e) => setMonthVal(e.target.value)}
            />
          )}
          {scope === 'year' && (
            <Select
              label="Pilih Tahun"
              value={yearVal}
              onChange={(e) => setYearVal(e.target.value)}
              options={yearOptions}
            />
          )}
          {scope === 'all' && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 flex items-start gap-2 text-[11px] text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Semua riwayat transaksi {book === 'all' ? 'dari seluruh buku' : `pada ${BOOK_LABELS[book]}`} akan dipindahkan ke tab <strong>Sampah</strong>.
              </span>
            </div>
          )}

          <Select
            label="Filter Buku"
            value={book}
            onChange={(e) => setBook(e.target.value)}
            options={[
              { value: 'all', label: 'Semua Buku' },
              { value: 'keluarga', label: 'Buku Keluarga' },
              { value: 'usaha', label: 'Buku Usaha' },
            ]}
          />
        </div>

        {/* Live Impact Preview */}
        <div className="rounded-xl bg-cream/80 dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-teal-deep dark:text-teal-300" />
              {scopeLabel}
            </span>
            <Badge tone={matchedCount > 0 ? 'coral' : 'slate'}>
              {loadingPreview ? 'Menghitung...' : `${matchedCount} transaksi`}
            </Badge>
          </div>

          {previewError ? (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">{previewError.message}</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-lg bg-white dark:bg-dark-card p-2 border border-slate-100 dark:border-dark-border">
                <p className="text-slate-400">Masuk</p>
                <p className="font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums truncate">
                  {formatRupiah(preview?.totalIncome || 0)}
                </p>
              </div>
              <div className="rounded-lg bg-white dark:bg-dark-card p-2 border border-slate-100 dark:border-dark-border">
                <p className="text-slate-400">Keluar</p>
                <p className="font-extrabold text-rose-600 dark:text-rose-400 tabular-nums truncate">
                  {formatRupiah(preview?.totalExpense || 0)}
                </p>
              </div>
              <div className="rounded-lg bg-white dark:bg-dark-card p-2 border border-slate-100 dark:border-dark-border">
                <p className="text-slate-400">Transfer</p>
                <p className="font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                  {preview?.transferCount || 0} item
                </p>
              </div>
            </div>
          )}

          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Saldo wallet akan dikembalikan otomatis sesuai transaksi yang dihapus. Transaksi masuk ke tab <strong>Sampah</strong> dan masih bisa dipulihkan.
          </p>
        </div>

        <Button
          variant="danger"
          disabled={loadingPreview || matchedCount === 0 || !hasValidValue}
          onClick={() => {
            setConfirmText('');
            setConfirmOpen(true);
          }}
          className="w-full min-h-[44px] text-xs"
        >
          <Trash2 className="w-4 h-4" />
          {matchedCount === 0 ? 'Tidak Ada Transaksi untuk Dihapus' : `Hapus ${matchedCount} Transaksi`}
        </Button>
      </Card>

      {/* Typed Confirmation Bottom Sheet */}
      <BottomSheet
        open={confirmOpen}
        onClose={() => {
          if (!deleting) setConfirmOpen(false);
        }}
        title="Konfirmasi Hapus Transaksi"
      >
        <div className="space-y-3.5">
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 space-y-1.5 text-xs text-rose-900 dark:text-rose-100">
            <p className="font-extrabold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Anda akan menghapus {matchedCount} transaksi
            </p>
            <p>
              Cakupan: <strong>{scopeLabel}</strong> • {BOOK_LABELS[book]}
            </p>
            <p className="tabular-nums">
              Masuk: <strong>{formatRupiah(preview?.totalIncome || 0)}</strong> • Keluar:{' '}
              <strong>{formatRupiah(preview?.totalExpense || 0)}</strong> • Transfer:{' '}
              <strong>{preview?.transferCount || 0}</strong>
            </p>
          </div>

          <Input
            label='Ketik "HAPUS" untuk mengonfirmasi'
            placeholder="HAPUS"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoComplete="off"
          />

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Semua transaksi yang dihapus akan masuk ke tab <strong>Sampah</strong> dan saldo wallet otomatis dikembalikan.
          </p>

          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="ghost"
              disabled={deleting}
              onClick={() => setConfirmOpen(false)}
              className="min-h-[44px]"
            >
              Batal
            </Button>
            <Button
              variant="danger"
              disabled={!canConfirm || deleting}
              loading={deleting}
              loadingText="Menghapus..."
              onClick={handleConfirmDelete}
              className="min-h-[44px]"
            >
              Ya, Hapus Sekarang
            </Button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
