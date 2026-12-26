import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GraduationCap, PiggyBank, Plus, ShieldCheck, Plane, Target, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatMonthLabel, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, PageSkeleton, SectionTitle } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../components/FormFields';

const KIND_META = {
  pendidikan: { label: 'Dana Pendidikan', icon: GraduationCap, tone: 'teal' },
  darurat: { label: 'Dana Darurat', icon: ShieldCheck, tone: 'sage' },
  liburan: { label: 'Liburan', icon: Plane, tone: 'coral' },
  tabungan: { label: 'Tabungan', icon: PiggyBank, tone: 'amber' },
};

export function GoalPage() {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [contribGoal, setContribGoal] = useState(null);
  const [contribAmount, setContribAmount] = useState(500000);
  const [contribWalletId, setContribWalletId] = useState('');
  const [form, setForm] = useState({ name: '', kind: 'tabungan', targetAmount: 0, currentAmount: 0, monthlyTarget: 0, targetDate: '' });

  const { data: goals = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['goals', familyId],
    queryFn: () => api.get(`/families/${familyId}/goals`),
    enabled: Boolean(familyId),
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['goals', familyId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
    queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/goals`, form);
      toast('Goal baru berhasil ditambahkan!', 'success');
      invalidate();
      setForm({ name: '', kind: 'tabungan', targetAmount: 0, currentAmount: 0, monthlyTarget: 0, targetDate: '' });
      setCreateOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleContribute = async (e) => {
    e.preventDefault();
    if (!contribGoal) return;
    try {
      await api.post(`/families/${familyId}/goals/${contribGoal.id}/contribute`, {
        amount: contribAmount,
        walletId: contribWalletId,
      });
      toast(`Setoran ke ${contribGoal.name} berhasil dicatat!`, 'success');
      invalidate();
      setContribGoal(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Goal?',
      message: 'Goal akan dipindahkan ke Sampah dan dapat dipulihkan jika diperlukan.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/goals/${id}`);
      toast('Goal dipindahkan ke sampah.', 'info');
      invalidate();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (isLoading) return <PageSkeleton />;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Goal Keluarga"
        subtitle="Tabungan, dana pendidikan, dan estimasi tercapai"
        action={
          <Button onClick={() => setCreateOpen(true)} className="px-3 py-2 text-xs">
            <Plus className="w-4 h-4" /> Goal Baru
          </Button>
        }
      />

      {goals.length === 0 ? (
        <EmptyState
          icon={Target}
          title="Belum ada target goal"
          description="Mulai dari Dana Darurat atau Dana Pendidikan anak untuk memantau estimasi tercapai."
          action={<Button onClick={() => setCreateOpen(true)}>Buat Goal Pertama</Button>}
        />
      ) : (
        <div className="space-y-3">
          {goals.map((g) => {
            const meta = KIND_META[g.kind] || KIND_META.tabungan;
            const Icon = meta.icon;
            const remaining = Math.max(0, g.targetAmount - g.currentAmount);
            return (
              <Card key={g.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-11 h-11 rounded-2xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{g.name}</p>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        <Badge tone="slate">{g.progressPct}%</Badge>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDelete(g.id)}
                    aria-label="Hapus goal"
                    className="touch-target flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="h-2.5 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-deep to-coral transition-all"
                    style={{ width: `${Math.min(100, g.progressPct)}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Terkumpul / Target</p>
                    <p className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatRupiah(g.currentAmount)}
                    </p>
                    <p className="text-[10px] text-slate-500">dari {formatRupiah(g.targetAmount)}</p>
                  </div>
                  <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Estimasi Tercapai</p>
                    <p className="font-bold text-teal-deep dark:text-teal-300 mt-0.5">
                      {g.estimatedMonths === 0
                        ? 'Sudah Tercapai!'
                        : g.estimatedMonths > 0
                          ? `${g.estimatedMonths} bulan lagi`
                          : 'Belum ada rutin'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {g.estimatedDoneDate && g.estimatedDoneDate !== 'Tercapai'
                        ? formatMonthLabel(g.estimatedDoneDate)
                        : remaining > 0
                          ? `Sisa ${formatRupiah(remaining)}`
                          : 'Selamat!'}
                    </p>
                  </div>
                </div>

                <Button
                  variant="soft"
                  className="w-full text-xs"
                  onClick={() => {
                    setContribGoal(g);
                    setContribAmount(g.monthlyTarget || 500000);
                    setContribWalletId(wallets[0]?.id || '');
                  }}
                >
                  <Plus className="w-4 h-4" /> Tambah Setoran
                </Button>
              </Card>
            );
          })}
        </div>
      )}

      <BottomSheet open={createOpen} onClose={() => setCreateOpen(false)} title="Buat Goal Baru">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input label="Nama Goal" placeholder="Contoh: Dana Pendidikan SMA" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Select
            label="Kategori"
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value })}
            options={[
              { value: 'tabungan', label: 'Tabungan Umum' },
              { value: 'pendidikan', label: 'Dana Pendidikan' },
              { value: 'darurat', label: 'Dana Darurat' },
              { value: 'liburan', label: 'Liburan Keluarga' },
            ]}
          />
          <MoneyInput label="Target Nominal" value={form.targetAmount} onChange={(v) => setForm({ ...form, targetAmount: v })} />
          <MoneyInput label="Saldo Awal (Opsional)" value={form.currentAmount} onChange={(v) => setForm({ ...form, currentAmount: v })} />
          <MoneyInput label="Setoran Rutin per Bulan" value={form.monthlyTarget} onChange={(v) => setForm({ ...form, monthlyTarget: v })} />
          <Input label="Target Tanggal" type="date" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} />
          <Button type="submit" className="w-full">Simpan Goal</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={Boolean(contribGoal)} onClose={() => setContribGoal(null)} title={`Setor ke ${contribGoal?.name || ''}`}>
        <form onSubmit={handleContribute} className="space-y-3">
          <MoneyInput label="Nominal Setoran" value={contribAmount} onChange={setContribAmount} />
          <Select
            label="Ambil dari Wallet (Opsional)"
            value={contribWalletId}
            onChange={(e) => setContribWalletId(e.target.value)}
            options={[
              { value: '', label: 'Catat progres saja (tanpa potong wallet)' },
              ...wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatRupiah(w.balanceIdr)})` })),
            ]}
          />
          <Button type="submit" className="w-full">Konfirmasi Setoran</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
