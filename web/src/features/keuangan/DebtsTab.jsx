import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../components/FormFields';

const KIND_LABELS = {
  utang: 'Utang',
  piutang: 'Piutang',
  cicilan: 'Cicilan',
  kpr: 'KPR',
  kartu_kredit: 'Kartu Kredit',
  paylater: 'PayLater',
};

export function DebtsTab() {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [paying, setPaying] = useState(null);
  const [payAmount, setPayAmount] = useState(0);
  const [walletId, setWalletId] = useState('');
  const [form, setForm] = useState({ name: '', kind: 'cicilan', direction: 'owe', counterparty: '', totalAmount: 0, remainingAmount: 0, monthlyInstallment: 0, dueDay: 25 });

  const { data: debts = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['debts', familyId],
    queryFn: () => api.get(`/families/${familyId}/debts`),
    enabled: Boolean(familyId),
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['debts', familyId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
    queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
    queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/debts`, {
        ...form,
        remainingAmount: form.remainingAmount || form.totalAmount,
      });
      toast('Catatan utang/cicilan tersimpan!', 'success');
      invalidate();
      setForm({ name: '', kind: 'cicilan', direction: 'owe', counterparty: '', totalAmount: 0, remainingAmount: 0, monthlyInstallment: 0, dueDay: 25 });
      setCreateOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handlePay = async () => {
    if (!paying) return;
    try {
      await api.post(`/families/${familyId}/debts/${paying.id}/pay`, {
        walletId: walletId || wallets[0]?.id,
        amount: payAmount,
      });
      toast('Pembayaran berhasil dicatat!', 'success');
      invalidate();
      setPaying(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Catatan Utang/Cicilan?',
      message: 'Catatan utang/cicilan akan dipindahkan ke Sampah.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/debts/${id}`);
      toast('Catatan dipindahkan ke sampah.', 'info');
      invalidate();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (isLoading) return <div className="space-y-2"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Utang, piutang, cicilan, KPR, Kartu Kredit & PayLater</p>
        <Button onClick={() => setCreateOpen(true)} className="px-3 py-1.5 text-xs">
          <Plus className="w-4 h-4" /> Tambah
        </Button>
      </div>

      {debts.length === 0 ? (
        <EmptyState icon={CreditCard} title="Bebas utang & cicilan!" description="Belum ada catatan utang, piutang, atau cicilan." />
      ) : (
        <div className="space-y-2.5">
          {debts.map((d) => {
            const paidPct = d.totalAmount > 0 ? Math.min(100, Math.round(((d.totalAmount - d.remainingAmount) / d.totalAmount) * 100)) : 0;
            const isOwed = d.direction === 'owed';
            return (
              <Card key={d.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{d.name}</p>
                      <Badge tone={isOwed ? 'sage' : 'coral'}>{KIND_LABELS[d.kind] || d.kind}</Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {d.counterparty || 'Pihak lain'} • Jatuh tempo tgl {d.dueDay}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDelete(d.id)}
                    aria-label="Hapus catatan"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="h-2 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
                  <div className={`h-full rounded-full ${isOwed ? 'bg-emerald-500' : 'bg-coral'}`} style={{ width: `${paidPct}%` }} />
                </div>

                <div className="flex items-center justify-between text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Sisa: </span>
                    <span className="font-extrabold text-slate-900 dark:text-slate-100">{formatRupiah(d.remainingAmount)}</span>
                  </div>
                  {d.monthlyInstallment > 0 && (
                    <span className="text-[11px] text-slate-500">Cicilan {formatRupiah(d.monthlyInstallment)}/bln</span>
                  )}
                </div>

                {d.remainingAmount > 0 && (
                  <Button
                    variant="soft"
                    className="w-full text-xs"
                    onClick={() => {
                      setPaying(d);
                      setPayAmount(d.monthlyInstallment || d.remainingAmount);
                      setWalletId(wallets[0]?.id || '');
                    }}
                  >
                    {isOwed ? 'Catat Pelunasan Masuk' : 'Bayar Cicilan'}
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <BottomSheet open={createOpen} onClose={() => setCreateOpen(false)} title="Tambah Utang / Cicilan / Piutang">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input label="Nama" placeholder="Contoh: KPR Rumah / PayLater" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Jenis"
              value={form.kind}
              onChange={(e) => {
                const k = e.target.value;
                setForm({ ...form, kind: k, direction: k === 'piutang' ? 'owed' : 'owe' });
              }}
              options={Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))}
            />
            <Input label="Lembaga / Orang" value={form.counterparty} onChange={(e) => setForm({ ...form, counterparty: e.target.value })} />
          </div>
          <MoneyInput label="Total Awal" value={form.totalAmount} onChange={(v) => setForm({ ...form, totalAmount: v })} />
          <MoneyInput label="Sisa Saat Ini" value={form.remainingAmount} onChange={(v) => setForm({ ...form, remainingAmount: v })} helper="Kosongkan jika sama dengan Total Awal" />
          <div className="grid grid-cols-2 gap-3">
            <MoneyInput label="Cicilan / Bulan" value={form.monthlyInstallment} onChange={(v) => setForm({ ...form, monthlyInstallment: v })} />
            <Input label="Jatuh Tempo (Tgl)" type="number" min={1} max={31} value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: parseInt(e.target.value || '25', 10) })} />
          </div>
          <Button type="submit" className="w-full">Simpan</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={Boolean(paying)} onClose={() => setPaying(null)} title={`Bayar ${paying?.name || ''}`}>
        <div className="space-y-3">
          <MoneyInput label="Nominal Pembayaran" value={payAmount} onChange={setPayAmount} />
          <Select
            label="Pilih Wallet"
            value={walletId}
            onChange={(e) => setWalletId(e.target.value)}
            options={wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatRupiah(w.balanceIdr)})` }))}
          />
          <Button onClick={handlePay} className="w-full">Konfirmasi</Button>
        </div>
      </BottomSheet>
    </div>
  );
}
