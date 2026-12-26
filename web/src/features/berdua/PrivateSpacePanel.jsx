import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, Shield, Trash2, Unlock } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select, Textarea } from '../../components/FormFields';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'];

export function PrivateSpacePanel() {
  const { user, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [sessionToken, setSessionToken] = useState(() => sessionStorage.getItem('ayfa_private_session') || '');
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [itemForm, setItemForm] = useState({ kind: 'note', title: '', content: '', amount: 0 });

  const { data: status, isLoading: stLoading, refetch: refetchStatus } = useQuery({
    queryKey: ['privateStatus', user?.uid],
    queryFn: () => api.get('/private/status'),
    enabled: Boolean(user?.uid),
  });

  const unlocked = Boolean(sessionToken);

  const { data: items = [], isLoading: itemsLoading, refetch: refetchItems } = useQuery({
    queryKey: ['privateItems', user?.uid, sessionToken],
    queryFn: () => api.get('/private/items'),
    enabled: unlocked,
    retry: false,
  });

  const pressDigit = (d) => {
    if (d === 'C') setPinInput('');
    else if (d === '⌫') setPinInput((p) => p.slice(0, -1));
    else if (pinInput.length < 6) setPinInput((p) => p + d);
  };

  const handlePinSubmit = async (e) => {
    e?.preventDefault();
    if (pinInput.length !== 6) {
      toast('Masukkan 6 angka PIN.', 'error');
      return;
    }
    setBusy(true);
    try {
      const endpoint = status?.hasPin ? '/private/pin/verify' : '/private/pin/setup';
      const res = await api.post(endpoint, { pin: pinInput });
      sessionStorage.setItem('ayfa_private_session', res.sessionToken);
      setSessionToken(res.sessionToken);
      setPinInput('');
      toast(status?.hasPin ? 'Ruang pribadi terbuka!' : 'PIN pribadi berhasil dibuat!', 'success');
      refetchStatus();
      queryClient.invalidateQueries({ queryKey: ['privateItems'] });
    } catch (err) {
      toast(err.message, 'error');
      setPinInput('');
      refetchStatus();
    } finally {
      setBusy(false);
    }
  };

  const lockNow = () => {
    sessionStorage.removeItem('ayfa_private_session');
    setSessionToken('');
    toast('Ruang pribadi dikunci.', 'info');
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post('/private/items', itemForm);
      toast('Catatan pribadi terenkripsi AES-256 tersimpan!', 'success');
      setItemForm({ kind: 'note', title: '', content: '', amount: 0 });
      setCreateOpen(false);
      refetchItems();
    } catch (err) {
      if (err.status === 403) lockNow();
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Catatan Pribadi?',
      message: 'Catatan pribadi yang dihapus bersifat permanen dan tidak bisa dipulihkan.',
    });
    if (!ok) return;
    await api.del(`/private/items/${id}`);
    toast('Catatan pribadi dihapus.', 'info');
    refetchItems();
  };

  if (stLoading) return <Skeleton className="h-64" />;

  if (!unlocked) {
    return (
      <Card className="p-5 space-y-4 text-center">
        <div className="w-12 h-12 rounded-2xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {status?.hasPin ? `Buka Ruang Pribadi ${user?.displayName}` : 'Buat PIN Ruang Pribadi (6 Angka)'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto">
            Terenkripsi AES-256. Pasangan tidak dapat membaca data di ruang ini maupun lewat Pencarian Global.
          </p>
        </div>

        {status?.isLocked && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
            Terkunci sementara karena terlalu banyak percobaan salah (maks. 5 kali).
          </div>
        )}

        {/* 6 PIN dots */}
        <div className="flex justify-center gap-3 py-1">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className={`w-3.5 h-3.5 rounded-full border-2 transition-all ${
                pinInput.length > idx
                  ? 'bg-teal-deep border-teal-deep dark:bg-teal-300 dark:border-teal-300 scale-110'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
            />
          ))}
        </div>

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
          {DIGITS.map((d) => (
            <button
              key={d}
              type="button"
              disabled={busy || status?.isLocked}
              onClick={() => pressDigit(d)}
              className="min-h-[48px] rounded-2xl bg-cream dark:bg-dark-bg border border-slate-200/80 dark:border-dark-border text-base font-bold text-slate-800 dark:text-slate-100 active:scale-95 transition-transform disabled:opacity-40"
            >
              {d}
            </button>
          ))}
        </div>

        <Button
          onClick={handlePinSubmit}
          disabled={busy || status?.isLocked || pinInput.length !== 6}
          className="w-full max-w-[260px] mx-auto"
        >
          <Unlock className="w-4 h-4" />
          {status?.hasPin ? 'Buka Kunci' : 'Simpan PIN & Buka'}
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <Card className="p-3.5 bg-teal-soft/70 dark:bg-teal-deep/30 border-teal-deep/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Shield className="w-4 h-4 text-teal-deep dark:text-teal-200 shrink-0" />
          <p className="text-[11px] font-bold text-teal-deep dark:text-teal-100 truncate">
            Hanya terlihat oleh {user?.displayName} • AES-256
          </p>
        </div>
        <button onClick={lockNow} className="text-[11px] font-bold text-coral-dark dark:text-coral min-h-[34px] px-2">
          Kunci
        </button>
      </Card>

      <Button onClick={() => setCreateOpen(true)} className="w-full text-xs">
        <Plus className="w-4 h-4" /> Tambah Catatan / Transaksi Pribadi
      </Button>

      {itemsLoading ? (
        <Skeleton className="h-28" />
      ) : items.length === 0 ? (
        <EmptyState icon={Lock} title="Ruang pribadi masih kosong" description="Simpan rencana hadiah, catatan personal, atau kas pribadi Anda di sini." />
      ) : (
        <div className="space-y-2.5">
          {items.map((it) => (
            <Card key={it.id} className="p-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{it.title}</p>
                  <Badge tone="teal">{it.kind}</Badge>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-wrap">{it.content}</p>
                {it.amount > 0 && <p className="text-xs font-extrabold text-teal-deep dark:text-teal-300 mt-1">{formatRupiah(it.amount)}</p>}
              </div>
              <button onClick={() => handleDelete(it.id)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </Card>
          ))}
        </div>
      )}

      <BottomSheet open={createOpen} onClose={() => setCreateOpen(false)} title="Tambah Data Pribadi (AES-256)">
        <form onSubmit={handleCreate} className="space-y-3">
          <Select label="Jenis" value={itemForm.kind} onChange={(e) => setItemForm({ ...itemForm, kind: e.target.value })} options={[{ value: 'note', label: 'Catatan Pribadi' }, { value: 'transaction', label: 'Transaksi Pribadi' }, { value: 'wallet', label: 'Info Rekening Pribadi' }]} />
          <Input label="Judul" value={itemForm.title} onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })} required />
          <Textarea label="Isi (dienkripsi AES-256 di server)" value={itemForm.content} onChange={(e) => setItemForm({ ...itemForm, content: e.target.value })} required />
          <MoneyInput label="Nominal (Opsional)" value={itemForm.amount} onChange={(v) => setItemForm({ ...itemForm, amount: v })} />
          <Button type="submit" className="w-full">Simpan Terenkripsi</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
