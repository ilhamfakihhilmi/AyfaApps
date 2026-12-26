import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Landmark, Plus, Smartphone, Trash2, TrendingUp, Wallet } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatCurrency, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../components/FormFields';

const ICON_MAP = {
  bank: Landmark,
  ewallet: Smartphone,
  investment: TrendingUp,
  credit: CreditCard,
  cash: Wallet,
};

export function WalletsTab() {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', type: 'bank', currency: 'IDR', balance: 0, rateToIdr: 1, isLiquid: true, book: 'keluarga' });

  const { data: wallets = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
    queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/wallets`, form);
      toast('Wallet baru berhasil ditambahkan!', 'success');
      invalidate();
      setForm({ name: '', type: 'bank', currency: 'IDR', balance: 0, rateToIdr: 1, isLiquid: true, book: 'keluarga' });
      setOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Wallet?',
      message: 'Wallet akan dipindahkan ke Sampah. Pastikan tidak salah pilih sebelum melanjutkan.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/wallets/${id}`);
      toast('Wallet dipindahkan ke sampah.', 'info');
      invalidate();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (isLoading) return <div className="space-y-2"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;

  const totalIdr = wallets.reduce((acc, w) => acc + (w.balanceIdr || 0), 0);

  return (
    <div className="space-y-3">
      <Card className="p-4 flex items-center justify-between gap-2 bg-teal-soft/60 dark:bg-teal-deep/30 border-teal-deep/15">
        <div>
          <p className="text-xs font-semibold text-teal-deep dark:text-teal-200">Total Semua Wallet (IDR)</p>
          <p className="text-xl font-extrabold text-teal-deep dark:text-white">{formatRupiah(totalIdr)}</p>
        </div>
        <Button onClick={() => setOpen(true)} className="px-3 py-2 text-xs">
          <Plus className="w-4 h-4" /> Tambah
        </Button>
      </Card>

      {wallets.length === 0 ? (
        <EmptyState icon={Wallet} title="Belum ada wallet" description="Tambahkan rekening bank, e-wallet, atau kas tunai." />
      ) : (
        <div className="space-y-2.5">
          {wallets.map((w) => {
            const Icon = ICON_MAP[w.type] || Wallet;
            return (
              <Card key={w.id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-2xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{w.name}</p>
                    <div className="flex items-center gap-1 mt-1 flex-wrap">
                      <Badge tone={w.book === 'usaha' ? 'amber' : 'teal'}>{w.book}</Badge>
                      <Badge tone="slate">{w.currency}</Badge>
                      {w.isLiquid && <Badge tone="sage">Likuid</Badge>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {formatCurrency(w.balance, w.currency)}
                    </p>
                    {w.currency !== 'IDR' && (
                      <p className="text-[10px] text-slate-500">≈ {formatRupiah(w.balanceIdr)}</p>
                    )}
                  </div>
                  <button
                    onClick={() => handleDelete(w.id)}
                    aria-label="Hapus wallet"
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Tambah Wallet">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input label="Nama Wallet" placeholder="Contoh: Mandiri Tabungan" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Tipe"
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              options={[
                { value: 'bank', label: 'Rekening Bank' },
                { value: 'ewallet', label: 'E-Wallet' },
                { value: 'cash', label: 'Kas Tunai' },
                { value: 'investment', label: 'Investasi' },
                { value: 'credit', label: 'Kartu Kredit' },
              ]}
            />
            <Select
              label="Buku"
              value={form.book}
              onChange={(e) => setForm({ ...form, book: e.target.value })}
              options={[
                { value: 'keluarga', label: 'Buku Keluarga' },
                { value: 'usaha', label: 'Buku Usaha' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Mata Uang"
              value={form.currency}
              onChange={(e) => {
                const cur = e.target.value;
                const defaultRate = cur === 'IDR' ? 1 : cur === 'USD' ? 16000 : cur === 'SGD' ? 12000 : 3500;
                setForm({ ...form, currency: cur, rateToIdr: defaultRate });
              }}
              options={[
                { value: 'IDR', label: 'IDR (Rupiah)' },
                { value: 'USD', label: 'USD (Dolar AS)' },
                { value: 'SGD', label: 'SGD (Dolar SG)' },
                { value: 'MYR', label: 'MYR (Ringgit)' },
              ]}
            />
            {form.currency !== 'IDR' && (
              <Input
                label="Kurs ke IDR"
                type="number"
                value={form.rateToIdr}
                onChange={(e) => setForm({ ...form, rateToIdr: parseInt(e.target.value || '1', 10) })}
              />
            )}
          </div>
          <MoneyInput
            label={form.currency === 'IDR' ? 'Saldo Awal (IDR)' : `Saldo Awal (satuan terkecil ${form.currency}, mis. 100 = 1,00)`}
            value={form.balance}
            onChange={(v) => setForm({ ...form, balance: v })}
          />
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 min-h-[44px]">
            <input
              type="checkbox"
              checked={form.isLiquid}
              onChange={(e) => setForm({ ...form, isLiquid: e.target.checked })}
              className="w-4 h-4 accent-teal-deep rounded"
            />
            Hitung sebagai saldo likuid (untuk Uang Bebas)
          </label>
          <Button type="submit" className="w-full">Simpan Wallet</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
