import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus, ReceiptText, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { currentMonthKey, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../components/FormFields';

export function BillsTab() {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const month = currentMonthKey();
  const [createOpen, setCreateOpen] = useState(false);
  const [paying, setPaying] = useState(null);
  const [walletId, setWalletId] = useState('');
  const [form, setForm] = useState({ name: '', category: 'Utilitas', amount: 0, dueDay: 20, recurrence: 'monthly', walletId: '' });

  const { data: bills = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['bills', familyId],
    queryFn: () => api.get(`/families/${familyId}/bills`),
    enabled: Boolean(familyId),
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['bills', familyId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
    queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/bills`, form);
      toast('Tagihan rutin ditambahkan!', 'success');
      invalidate();
      setForm({ name: '', category: 'Utilitas', amount: 0, dueDay: 20, recurrence: 'monthly', walletId: '' });
      setCreateOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handlePay = async () => {
    if (!paying) return;
    try {
      await api.post(`/families/${familyId}/bills/${paying.id}/pay`, { walletId: walletId || wallets[0]?.id });
      toast(`Tagihan ${paying.name} lunas!`, 'success');
      invalidate();
      setPaying(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Tagihan Rutin?',
      message: 'Tagihan ini akan dipindahkan ke Sampah dan dapat dipulihkan jika diperlukan.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/bills/${id}`);
      toast('Tagihan dipindahkan ke sampah.', 'info');
      invalidate();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (isLoading) return <div className="space-y-2"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Daftar tagihan rutin bulanan/tahunan</p>
        <Button onClick={() => setCreateOpen(true)} className="px-3 py-1.5 text-xs">
          <Plus className="w-4 h-4" /> Tambah
        </Button>
      </div>

      {bills.length === 0 ? (
        <EmptyState icon={ReceiptText} title="Belum ada tagihan rutin" description="Catat listrik, internet, BPJS, atau iuran rumah." />
      ) : (
        <div className="space-y-2.5">
          {bills.map((b) => {
            const paid = b.isPaid && b.paidMonth === month;
            return (
              <Card key={b.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{b.name}</p>
                    <Badge tone={paid ? 'sage' : 'coral'}>{paid ? 'Lunas' : `Tgl ${b.dueDay}`}</Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {b.category} • <span className="font-bold text-slate-800 dark:text-slate-100">{formatRupiah(b.amount)}</span>
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {paid ? (
                    <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                  ) : (
                    <Button
                      variant="soft"
                      className="px-3 py-1.5 text-xs"
                      onClick={() => {
                        setPaying(b);
                        setWalletId(b.walletId || wallets[0]?.id || '');
                      }}
                    >
                      Bayar
                    </Button>
                  )}
                  <button
                    onClick={() => handleDelete(b.id)}
                    aria-label="Hapus tagihan"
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

      <BottomSheet open={createOpen} onClose={() => setCreateOpen(false)} title="Tambah Tagihan Rutin">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input label="Nama Tagihan" placeholder="Contoh: Listrik PLN" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Kategori" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            <Input label="Jatuh Tempo (Tgl)" type="number" min={1} max={31} value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: parseInt(e.target.value || '20', 10) })} />
          </div>
          <MoneyInput label="Nominal" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} />
          <Select
            label="Wallet Utama"
            value={form.walletId}
            onChange={(e) => setForm({ ...form, walletId: e.target.value })}
            options={[{ value: '', label: 'Pilih nanti' }, ...wallets.map((w) => ({ value: w.id, label: w.name }))]}
          />
          <Button type="submit" className="w-full">Simpan Tagihan</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={Boolean(paying)} onClose={() => setPaying(null)} title={`Bayar ${paying?.name || ''}`}>
        <div className="space-y-4">
          <p className="text-xl font-extrabold text-teal-deep dark:text-teal-200">{formatRupiah(paying?.amount)}</p>
          <Select
            label="Pilih Wallet"
            value={walletId}
            onChange={(e) => setWalletId(e.target.value)}
            options={wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatRupiah(w.balanceIdr)})` }))}
          />
          <Button onClick={handlePay} className="w-full">Konfirmasi & Catat Pengeluaran</Button>
        </div>
      </BottomSheet>
    </div>
  );
}
