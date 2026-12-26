import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Minus,
  Package,
  Plus,
  ShoppingCart,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { currentMonthKey, formatDate, formatRupiah, todayKey } from '../../lib/format';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../components/FormFields';

const EXP_CATEGORIES = [
  'Popok & Susu',
  'MPASI',
  'Kesehatan Anak',
  'Imunisasi',
  'Pakaian & Perlengkapan',
  'Kebutuhan Anak',
];

export function ChildNeedsSection({ child, nightMode = false }) {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const month = currentMonthKey();

  const [expOpen, setExpOpen] = useState(false);
  const [supOpen, setSupOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    walletId: '',
    category: 'Popok & Susu',
    amount: 0,
    date: todayKey(),
    note: '',
  });
  const [supForm, setSupForm] = useState({
    name: '',
    category: 'popok',
    quantity: 1,
    unit: 'pack',
    lowThreshold: 1,
    notes: '',
  });

  const { data: expenses = [], isLoading: expLoading } = useQuery({
    queryKey: ['childExpenses', familyId, child.id, month],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/expenses?month=${month}`),
    enabled: Boolean(familyId && child.id),
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  const totalMonth = expenses.reduce((a, b) => a + (b.amountIdr || b.amount || 0), 0);
  const supplies = child.supplies || [];

  const handleSaveExpense = async (e) => {
    e.preventDefault();
    const wid = expForm.walletId || wallets[0]?.id;
    if (!wid) {
      toast('Buat wallet terlebih dahulu di menu Keuangan.', 'error');
      return;
    }
    try {
      await api.post(`/families/${familyId}/children/${child.id}/expenses`, {
        ...expForm,
        walletId: wid,
      });
      toast('Pengeluaran anak dicatat & saldo wallet diperbarui!', 'success');
      queryClient.invalidateQueries({ queryKey: ['childExpenses', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      setExpForm({ walletId: wid, category: 'Popok & Susu', amount: 0, date: todayKey(), note: '' });
      setExpOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleSaveSupply = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/supplies`, {
        ...supForm,
        quantity: parseInt(supForm.quantity || '0', 10) || 0,
        lowThreshold: parseInt(supForm.lowThreshold || '0', 10) || 0,
      });
      toast('Stok perlengkapan ditambahkan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['children', familyId] });
      setSupForm({ name: '', category: 'popok', quantity: 1, unit: 'pack', lowThreshold: 1, notes: '' });
      setSupOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleAdjust = async (supId, delta) => {
    try {
      await api.put(`/families/${familyId}/children/${child.id}/supplies/${supId}`, { delta });
      queryClient.invalidateQueries({ queryKey: ['children', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleSendShopping = async (sup) => {
    try {
      await api.post(`/families/${familyId}/children/${child.id}/supplies/${sup.id}/to-shopping`, { quantity: 1 });
      toast(`"${sup.name}" ditambahkan ke Daftar Belanja!`, 'success');
      queryClient.invalidateQueries({ queryKey: ['shopping', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteSupply = async (supId) => {
    const ok = await confirm({
      title: 'Hapus Item Stok?',
      message: 'Item stok popok/susu/perlengkapan ini akan dihapus dari daftar.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/supplies/${supId}`);
      toast('Stok dihapus.', 'info');
      queryClient.invalidateQueries({ queryKey: ['children', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="space-y-4">
      {/* Stock Popok / Susu */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-extrabold">Stok Popok, Susu &amp; Perlengkapan</p>
            <p className={`text-[11px] ${dimText}`}>Terhubung ke Daftar Belanja Kalender</p>
          </div>
          <Button variant="soft" onClick={() => setSupOpen(true)} className="text-xs px-3 py-2 shrink-0">
            <Plus className="w-4 h-4" /> Stok
          </Button>
        </div>

        {supplies.length === 0 ? (
          <EmptyState
            icon={Package}
            title="Belum ada stok perlengkapan"
            description="Pantau sisa popok, susu, dan tisu basah agar bisa 1-tap masuk Daftar Belanja saat menipis."
            action={
              <Button variant="soft" onClick={() => setSupOpen(true)} className="text-xs">
                <Plus className="w-4 h-4" /> Tambah Stok Pertama
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            {supplies.map((s) => {
              const isLow = s.quantity <= s.lowThreshold;
              return (
                <Card
                  key={s.id}
                  className={`p-3.5 space-y-2.5 ${
                    isLow ? 'border-amber-300 dark:border-amber-700/80' : dimCard
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-extrabold">{s.name}</p>
                        {isLow && <Badge tone="amber">Stok Menipis</Badge>}
                      </div>
                      <p className={`text-[10px] ${dimText}`}>
                        Sisa: <strong>{s.quantity} {s.unit}</strong> • Ingatkan saat ≤ {s.lowThreshold} {s.unit}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteSupply(s.id)}
                      aria-label="Hapus stok"
                      className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAdjust(s.id, -1)}
                        className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-dark-bg flex items-center justify-center font-bold"
                        aria-label="Kurangi stok"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="min-w-[44px] text-center text-sm font-extrabold">{s.quantity}</span>
                      <button
                        type="button"
                        onClick={() => handleAdjust(s.id, 1)}
                        className="w-9 h-9 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center font-bold"
                        aria-label="Tambah stok"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSendShopping(s)}
                      className="min-h-[36px] px-3 rounded-xl bg-coral text-white text-[11px] font-bold flex items-center gap-1.5"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" /> Daftar Belanja
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Pengeluaran Anak */}
      <div className="space-y-2.5">
        <Card className={`p-4 flex items-center justify-between gap-2 ${dimCard}`}>
          <div>
            <p className={`text-[11px] font-semibold ${dimText}`}>Pengeluaran Anak Bulan Ini</p>
            <p className="text-xl font-extrabold text-teal-deep dark:text-teal-200">{formatRupiah(totalMonth)}</p>
          </div>
          <Button onClick={() => setExpOpen(true)} className="text-xs px-3 py-2 shrink-0">
            <Plus className="w-4 h-4" /> Catat
          </Button>
        </Card>

        {expLoading ? (
          <Skeleton className="h-24" />
        ) : expenses.length === 0 ? (
          <Card className={`p-4 text-center text-xs ${dimCard}`}>
            Belum ada pengeluaran anak yang tercatat bulan ini.
          </Card>
        ) : (
          <Card className={`divide-y divide-slate-100 dark:divide-dark-border overflow-hidden ${dimCard}`}>
            {expenses.map((tx) => (
              <div key={tx.id} className="p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{tx.category}</p>
                  <p className={`text-[10px] truncate ${dimText}`}>
                    {formatDate(tx.date)} • {tx.walletName || 'Wallet'} • {tx.note?.replace(/#child:\S+/g, '').trim()}
                  </p>
                </div>
                <span className="text-xs font-extrabold text-rose-600 dark:text-rose-400 shrink-0">
                  -{formatRupiah(tx.amountIdr || tx.amount)}
                </span>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* Add Child Expense Sheet */}
      <BottomSheet open={expOpen} onClose={() => setExpOpen(false)} title="Catat Pengeluaran Anak">
        <form onSubmit={handleSaveExpense} className="space-y-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-teal-deep" /> Otomatis memotong saldo Wallet &amp; masuk buku Keuangan keluarga.
          </p>
          <MoneyInput label="Nominal" value={expForm.amount} onChange={(v) => setExpForm({ ...expForm, amount: v })} />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Wallet"
              value={expForm.walletId || wallets[0]?.id || ''}
              onChange={(e) => setExpForm({ ...expForm, walletId: e.target.value })}
              options={wallets.map((w) => ({ value: w.id, label: w.name }))}
            />
            <Select
              label="Kategori"
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              options={EXP_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </div>
          <Input label="Tanggal" type="date" value={expForm.date} onChange={(e) => setExpForm({ ...expForm, date: e.target.value })} required />
          <Input label="Catatan" placeholder="Mis. Popok ukuran M 2 pack" value={expForm.note} onChange={(e) => setExpForm({ ...expForm, note: e.target.value })} />
          <Button type="submit" disabled={expForm.amount <= 0} className="w-full">Simpan Pengeluaran</Button>
        </form>
      </BottomSheet>

      {/* Add Supply Sheet */}
      <BottomSheet open={supOpen} onClose={() => setSupOpen(false)} title="Tambah Stok Perlengkapan">
        <form onSubmit={handleSaveSupply} className="space-y-3">
          <Input label="Nama Barang" placeholder="Mis. Popok Ukuran M" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Kategori"
              value={supForm.category}
              onChange={(e) => setSupForm({ ...supForm, category: e.target.value })}
              options={[
                { value: 'popok', label: 'Popok' },
                { value: 'susu', label: 'Susu Formula' },
                { value: 'perlengkapan', label: 'Perlengkapan Lain' },
              ]}
            />
            <Select
              label="Satuan"
              value={supForm.unit}
              onChange={(e) => setSupForm({ ...supForm, unit: e.target.value })}
              options={[
                { value: 'pack', label: 'pack' },
                { value: 'kaleng', label: 'kaleng' },
                { value: 'kotak', label: 'kotak' },
                { value: 'pcs', label: 'pcs' },
                { value: 'botol', label: 'botol' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Stok Saat Ini" type="number" value={supForm.quantity} onChange={(e) => setSupForm({ ...supForm, quantity: e.target.value })} />
            <Input label="Batas Stok Menipis" type="number" value={supForm.lowThreshold} onChange={(e) => setSupForm({ ...supForm, lowThreshold: e.target.value })} />
          </div>
          <Button type="submit" className="w-full">Simpan Stok</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
