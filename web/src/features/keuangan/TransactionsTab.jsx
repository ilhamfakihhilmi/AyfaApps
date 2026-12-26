import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Mic, Plus, Search, Trash2, WifiOff } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, formatRupiah } from '../../lib/format';
import { getOfflineQueue } from '../../lib/offlineQueue';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';

export function TransactionsTab() {
  const { familyId, toast, confirm, offlineCount, openQuickAdd } = useApp();
  const queryClient = useQueryClient();
  const [book, setBook] = useState('all');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');

  const { data: txs = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['transactions', familyId, book, type, q],
    queryFn: () =>
      api.get(`/families/${familyId}/transactions?book=${book}&type=${type}&q=${encodeURIComponent(q)}`),
    enabled: Boolean(familyId),
  });

  const offlineQueue = offlineCount > 0 ? getOfflineQueue() : [];

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Transaksi?',
      message: 'Transaksi akan dipindahkan ke Sampah dan saldo wallet akan disesuaikan kembali.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/transactions/${id}`);
      toast('Transaksi dipindahkan ke sampah & saldo dikembalikan.', 'info');
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-3">
      {/* Quick Add Actions */}
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => openQuickAdd({ voice: false })} className="text-xs">
          <Plus className="w-4 h-4" /> Catat Cepat
        </Button>
        <Button variant="soft" onClick={() => openQuickAdd({ voice: true })} className="text-xs">
          <Mic className="w-4 h-4" /> Catat Suara
        </Button>
      </div>

      {/* Book Switcher */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
        {[
          { id: 'all', label: 'Semua Buku' },
          { id: 'keluarga', label: 'Keluarga' },
          { id: 'usaha', label: 'Usaha' },
        ].map((b) => (
          <button
            key={b.id}
            onClick={() => setBook(b.id)}
            className={`min-h-[38px] rounded-lg text-xs font-bold ${
              book === b.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {b.label}
          </button>
        ))}
      </div>

      {/* Filter & Search */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari kategori, catatan..."
            className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
          />
        </div>
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="min-h-[44px] px-3 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-xs font-semibold"
        >
          <option value="all">Semua Tipe</option>
          <option value="income">Masuk</option>
          <option value="expense">Keluar</option>
          <option value="transfer">Transfer</option>
        </select>
      </div>

      {offlineQueue.length > 0 && (
        <Card className="p-3 bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 space-y-1.5">
          <p className="text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
            <WifiOff className="w-4 h-4" /> Antrean Offline ({offlineQueue.length})
          </p>
          {offlineQueue.map((item) => (
            <div key={item.clientTxId} className="text-[11px] flex justify-between text-amber-900 dark:text-amber-100">
              <span>{item.category} • {item.note || 'Tanpa catatan'}</span>
              <span className="font-bold">{formatRupiah(item.amount)}</span>
            </div>
          ))}
        </Card>
      )}

      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : isError ? (
        <ErrorState message={error?.message} onRetry={refetch} />
      ) : txs.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="Belum ada transaksi"
          description="Catat pemasukan, pengeluaran, atau transfer antar-wallet."
          action={<Button onClick={() => openQuickAdd({ voice: false })}>Catat Sekarang</Button>}
        />
      ) : (
        <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
          {txs.map((tx) => {
            const isInc = tx.type === 'income';
            const isTrf = tx.type === 'transfer';
            return (
              <div key={tx.id} className="p-3.5 flex items-center gap-3">
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isInc
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : isTrf
                        ? 'bg-teal-soft text-teal-deep dark:bg-teal-deep/40 dark:text-teal-200'
                        : 'bg-coral-soft text-coral-dark dark:bg-coral/20 dark:text-coral'
                  }`}
                >
                  {isInc ? <ArrowDownLeft className="w-4 h-4" /> : isTrf ? <ArrowLeftRight className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{tx.category}</p>
                    <Badge tone={tx.book === 'usaha' ? 'amber' : 'slate'}>{tx.book}</Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {formatDate(tx.date)} • {isTrf ? `${tx.walletName} → ${tx.toWalletName}` : tx.walletName} • {tx.createdByName}
                  </p>
                  {tx.note && <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{tx.note}</p>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`text-xs font-extrabold whitespace-nowrap ${
                      isInc ? 'text-emerald-700 dark:text-emerald-300' : isTrf ? 'text-teal-deep dark:text-teal-300' : 'text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {isInc ? '+' : isTrf ? '' : '-'}
                    {formatRupiah(tx.amountIdr)}
                  </span>
                  <button
                    onClick={() => handleDelete(tx.id)}
                    aria-label="Hapus transaksi"
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
