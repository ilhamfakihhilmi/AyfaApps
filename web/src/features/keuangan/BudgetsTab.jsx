import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PieChart, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { currentMonthKey, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../components/FormFields';

export function BudgetsTab() {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const month = currentMonthKey();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ category: '', allocationGroup: 'needs', limitAmount: 0, month });

  const { data: report, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['reports', familyId, month],
    queryFn: () => api.get(`/families/${familyId}/reports?month=${month}`),
    enabled: Boolean(familyId),
  });

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/budgets`, form);
      toast('Anggaran baru berhasil disimpan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
      queryClient.invalidateQueries({ queryKey: ['budgets', familyId] });
      setForm({ category: '', allocationGroup: 'needs', limitAmount: 0, month });
      setOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Anggaran?',
      message: 'Batas anggaran untuk kategori ini akan dihapus.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/budgets/${id}`);
      toast('Anggaran dihapus.', 'info');
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (isLoading) return <Skeleton className="h-60" />;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;
  if (!report) return null;

  const alloc = report.allocation;
  const chartData = [
    { name: `Kebutuhan (${alloc.needsPct}%)`, Target: alloc.needsTarget, Aktual: alloc.needsActual },
    { name: `Keinginan (${alloc.wantsPct}%)`, Target: alloc.wantsTarget, Aktual: alloc.wantsActual },
    { name: `Tabungan (${alloc.savingsPct}%)`, Target: alloc.savingsTarget, Aktual: alloc.savingsActual },
  ];

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Alokasi {alloc.needsPct}/{alloc.wantsPct}/{alloc.savingsPct}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Dihitung integer tanpa selisih pembulatan dari pemasukan bulan ini ({formatRupiah(report.monthlySummary.totalIncome)})
          </p>
        </div>

        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `${Math.round(v / 1000000)}jt`} />
              <Tooltip formatter={(val) => formatRupiah(val)} />
              <Bar dataKey="Target" fill="#0F4C5C" radius={[6, 6, 0, 0]} />
              <Bar dataKey="Aktual" fill="#E07A5F" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Anggaran per Kategori</h3>
        <Button onClick={() => setOpen(true)} className="px-3 py-1.5 text-xs">
          <Plus className="w-4 h-4" /> Tambah
        </Button>
      </div>

      {report.budgetStatuses?.length ? (
        <div className="space-y-2.5">
          {report.budgetStatuses.map(({ budget, spent }) => {
            const pct = budget.limitAmount > 0 ? Math.min(100, Math.round((spent / budget.limitAmount) * 100)) : 0;
            const over = spent > budget.limitAmount;
            return (
              <Card key={budget.id} className="p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{budget.category}</p>
                    <Badge tone={over ? 'rose' : 'teal'}>{pct}%</Badge>
                  </div>
                  <button
                    onClick={() => handleDelete(budget.id)}
                    aria-label="Hapus anggaran"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
                  <div
                    className={`h-full rounded-full ${over ? 'bg-rose-500' : 'bg-teal-deep dark:bg-teal-400'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Terpakai: {formatRupiah(spent)}</span>
                  <span>Batas: {formatRupiah(budget.limitAmount)}</span>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={PieChart} title="Belum ada anggaran" description="Tetapkan batas belanja per kategori agar arus kas tetap tenang." />
      )}

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Tambah Anggaran">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input label="Kategori" placeholder="Contoh: Belanja Bulanan" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required />
          <Select
            label="Kelompok Alokasi"
            value={form.allocationGroup}
            onChange={(e) => setForm({ ...form, allocationGroup: e.target.value })}
            options={[
              { value: 'needs', label: 'Kebutuhan' },
              { value: 'wants', label: 'Keinginan' },
              { value: 'savings', label: 'Tabungan' },
            ]}
          />
          <MoneyInput label="Batas Anggaran Bulanan" value={form.limitAmount} onChange={(v) => setForm({ ...form, limitAmount: v })} />
          <Button type="submit" className="w-full">Simpan Anggaran</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
