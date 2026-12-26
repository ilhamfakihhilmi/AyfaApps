import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gem, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { currentMonthKey, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../components/FormFields';

export function AssetsTab() {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const month = currentMonthKey();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', kind: 'emas', valueAmount: 0, costBasis: 0, isLiquid: true, note: '' });

  const { data: assets = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['assets', familyId],
    queryFn: () => api.get(`/families/${familyId}/assets`),
    enabled: Boolean(familyId),
  });

  const { data: report } = useQuery({
    queryKey: ['reports', familyId, month],
    queryFn: () => api.get(`/families/${familyId}/reports?month=${month}`),
    enabled: Boolean(familyId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['assets', familyId] });
    queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/assets`, form);
      toast('Aset/investasi ditambahkan!', 'success');
      invalidate();
      setForm({ name: '', kind: 'emas', valueAmount: 0, costBasis: 0, isLiquid: true, note: '' });
      setOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Aset / Investasi?',
      message: 'Data aset ini akan dipindahkan ke Sampah.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/assets/${id}`);
      toast('Aset dipindahkan ke sampah.', 'info');
      invalidate();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (isLoading) return <div className="space-y-2"><Skeleton className="h-32" /><Skeleton className="h-20" /></div>;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;

  const nw = report?.netWorth;

  return (
    <div className="space-y-3">
      {nw && (
        <div className="rounded-3xl bg-gradient-to-br from-teal-deep to-[#0b3945] text-white p-5 space-y-3">
          <p className="text-xs font-semibold text-teal-100">Neraca Kekayaan Bersih</p>
          <p className="text-2xl font-extrabold">{formatRupiah(nw.netWorth)}</p>
          <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-white/15">
            <div>
              <p className="text-teal-200">Saldo Wallet</p>
              <p className="font-bold">{formatRupiah(nw.totalWalletBalance)}</p>
            </div>
            <div>
              <p className="text-teal-200">Aset & Investasi</p>
              <p className="font-bold">{formatRupiah(nw.totalAssets)}</p>
            </div>
            <div>
              <p className="text-teal-200">Piutang</p>
              <p className="font-bold text-emerald-200">+ {formatRupiah(nw.totalReceivables)}</p>
            </div>
            <div>
              <p className="text-teal-200">Utang & KPR</p>
              <p className="font-bold text-rose-200">- {formatRupiah(nw.totalOwedDebts)}</p>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Daftar Aset & Investasi</h3>
        <Button onClick={() => setOpen(true)} className="px-3 py-1.5 text-xs">
          <Plus className="w-4 h-4" /> Tambah
        </Button>
      </div>

      {assets.length === 0 ? (
        <EmptyState icon={Gem} title="Belum ada aset" description="Tambahkan emas, reksadana, saham, deposito, atau properti." />
      ) : (
        <div className="space-y-2.5">
          {assets.map((a) => {
            const gain = a.costBasis > 0 ? a.valueAmount - a.costBasis : null;
            return (
              <Card key={a.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{a.name}</p>
                    <Badge tone="teal">{a.kind}</Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{a.note || (a.isLiquid ? 'Aset likuid' : 'Aset tetap')}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">{formatRupiah(a.valueAmount)}</p>
                    {gain !== null && (
                      <p className={`text-[10px] font-bold ${gain >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                        {gain >= 0 ? '+' : ''}{formatRupiah(gain)}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => handleDelete(a.id)}
                    aria-label="Hapus aset"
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

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Tambah Aset / Investasi">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input label="Nama Aset" placeholder="Contoh: Emas Antam 10g" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Select
            label="Jenis"
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value })}
            options={[
              { value: 'emas', label: 'Emas' },
              { value: 'reksadana', label: 'Reksadana' },
              { value: 'saham', label: 'Saham' },
              { value: 'deposito', label: 'Deposito' },
              { value: 'properti', label: 'Properti' },
              { value: 'kendaraan', label: 'Kendaraan' },
              { value: 'lainnya', label: 'Lainnya' },
            ]}
          />
          <MoneyInput label="Nilai Saat Ini" value={form.valueAmount} onChange={(v) => setForm({ ...form, valueAmount: v })} />
          <MoneyInput label="Modal / Harga Beli" value={form.costBasis} onChange={(v) => setForm({ ...form, costBasis: v })} />
          <Input label="Catatan" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <Button type="submit" className="w-full">Simpan Aset</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
