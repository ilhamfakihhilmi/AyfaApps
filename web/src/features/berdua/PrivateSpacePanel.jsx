import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Lock, Pencil, Plus, Shield, Trash2, Unlock } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api, setPrivateSessionGetter } from '../../lib/api';
import { formatRupiah } from '../../lib/format';
import { privateSessionStorageKey } from '../../lib/berduaUtils';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select, Textarea } from '../../components/FormFields';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'];
const ITEM_FILTERS = [
  { id: 'all', label: 'Semua' },
  { id: 'note', label: 'Catatan' },
  { id: 'transaction', label: 'Transaksi' },
  { id: 'wallet', label: 'Rekening' },
];
const KIND_LABELS = {
  note: 'Catatan',
  transaction: 'Transaksi',
  wallet: 'Rekening',
};

function emptyItemForm() {
  return { kind: 'note', title: '', content: '', amount: 0 };
}

export function PrivateSpacePanel() {
  const { user, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const storageKey = privateSessionStorageKey(user?.uid);

  const [sessionToken, setSessionToken] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [pinInput, setPinInput] = useState('');
  const [setupStep, setSetupStep] = useState('create'); // create | confirm
  const [firstPin, setFirstPin] = useState('');
  const [busy, setBusy] = useState(false);

  const [kindFilter, setKindFilter] = useState('all');
  const [itemSheetOpen, setItemSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [itemForm, setItemForm] = useState(emptyItemForm);

  const [pinSheetOpen, setPinSheetOpen] = useState(false);
  const [pinChangeForm, setPinChangeForm] = useState({ currentPin: '', newPin: '', confirmPin: '' });
  const [pinChangeBusy, setPinChangeBusy] = useState(false);

  // Sync per-user private session key & register getter for api.js
  useEffect(() => {
    const key = privateSessionStorageKey(user?.uid);
    try {
      setSessionToken(sessionStorage.getItem(key) || '');
    } catch {
      setSessionToken('');
    }
    setPinInput('');
    setSetupStep('create');
    setFirstPin('');
    setPrivateSessionGetter(() => {
      try {
        return sessionStorage.getItem(key) || '';
      } catch {
        return '';
      }
    });
    return () => {
      setPrivateSessionGetter(() => {
        try {
          return sessionStorage.getItem(key) || '';
        } catch {
          return '';
        }
      });
    };
  }, [user?.uid]);

  const { data: status, isLoading: stLoading, refetch: refetchStatus } = useQuery({
    queryKey: ['privateStatus', user?.uid],
    queryFn: () => api.get('/private/status'),
    enabled: Boolean(user?.uid),
  });

  const unlocked = Boolean(sessionToken);

  const lockNow = useCallback(
    (msg = 'Ruang pribadi dikunci.') => {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      setSessionToken('');
      setPinInput('');
      setSetupStep('create');
      setFirstPin('');
      if (msg) toast(msg, 'info');
    },
    [storageKey, toast]
  );

  const {
    data: items = [],
    isLoading: itemsLoading,
    error: itemsError,
    refetch: refetchItems,
  } = useQuery({
    queryKey: ['privateItems', user?.uid, sessionToken],
    queryFn: () => api.get('/private/items'),
    enabled: unlocked,
    retry: false,
  });

  // Auto-lock immediately if server reports expired/invalid private session (403)
  useEffect(() => {
    if (unlocked && itemsError?.status === 403) {
      lockNow('Sesi ruang pribadi berakhir. Masukkan PIN kembali.');
    }
  }, [unlocked, itemsError, lockNow]);

  const pressDigit = useCallback(
    (d) => {
      if (d === 'C') setPinInput('');
      else if (d === '⌫') setPinInput((p) => p.slice(0, -1));
      else setPinInput((p) => (p.length < 6 ? p + d : p));
    },
    []
  );

  const handlePinSubmit = useCallback(
    async (e) => {
      e?.preventDefault();
      if (pinInput.length !== 6) {
        toast('Masukkan 6 angka PIN.', 'error');
        return;
      }

      // 2-step confirmation when creating a brand-new PIN
      if (!status?.hasPin) {
        if (setupStep === 'create') {
          setFirstPin(pinInput);
          setPinInput('');
          setSetupStep('confirm');
          return;
        }
        if (pinInput !== firstPin) {
          toast('Konfirmasi PIN tidak cocok. Silakan ulangi pembuatan PIN.', 'error');
          setPinInput('');
          setFirstPin('');
          setSetupStep('create');
          return;
        }
      }

      setBusy(true);
      try {
        const endpoint = status?.hasPin ? '/private/pin/verify' : '/private/pin/setup';
        const res = await api.post(endpoint, { pin: pinInput });
        try {
          sessionStorage.setItem(storageKey, res.sessionToken);
        } catch {
          // ignore
        }
        setSessionToken(res.sessionToken);
        setPinInput('');
        setFirstPin('');
        setSetupStep('create');
        toast(status?.hasPin ? 'Ruang pribadi terbuka!' : 'PIN pribadi berhasil dibuat!', 'success');
        refetchStatus();
        queryClient.invalidateQueries({ queryKey: ['privateItems', user?.uid] });
      } catch (err) {
        toast(err.message, 'error');
        setPinInput('');
        setFirstPin('');
        setSetupStep('create');
        refetchStatus();
      } finally {
        setBusy(false);
      }
    },
    [firstPin, pinInput, queryClient, refetchStatus, setupStep, status?.hasPin, storageKey, toast, user?.uid]
  );

  // Physical keyboard support while locked
  useEffect(() => {
    if (unlocked || status?.isLocked || busy) return undefined;
    const onKeyDown = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pressDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        pressDigit('⌫');
      } else if (e.key === 'Escape') {
        setPinInput('');
      } else if (e.key === 'Enter' && pinInput.length === 6) {
        e.preventDefault();
        handlePinSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [unlocked, status?.isLocked, busy, pinInput.length, pressDigit, handlePinSubmit]);

  const openCreateItem = () => {
    setEditingId('');
    setItemForm(emptyItemForm());
    setItemSheetOpen(true);
  };

  const openEditItem = (it) => {
    setEditingId(it.id);
    setItemForm({
      kind: it.kind || 'note',
      title: it.title || '',
      content: it.content || '',
      amount: Math.trunc(Number(it.amount) || 0),
    });
    setItemSheetOpen(true);
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await api.put(`/private/items/${editingId}`, itemForm);
        toast('Catatan pribadi diperbarui.', 'success');
      } else {
        await api.post('/private/items', itemForm);
        toast('Catatan pribadi terenkripsi AES-256 tersimpan!', 'success');
      }
      setItemForm(emptyItemForm());
      setEditingId('');
      setItemSheetOpen(false);
      refetchItems();
    } catch (err) {
      if (err.status === 403) lockNow('Sesi berakhir, masukkan PIN kembali.');
      else toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Catatan Pribadi?',
      message: 'Catatan pribadi yang dihapus bersifat permanen dan tidak bisa dipulihkan.',
    });
    if (!ok) return;
    try {
      await api.del(`/private/items/${id}`);
      toast('Catatan pribadi dihapus.', 'info');
      refetchItems();
    } catch (err) {
      if (err.status === 403) lockNow('Sesi berakhir, masukkan PIN kembali.');
      else toast(err.message, 'error');
    }
  };

  const handleChangePIN = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(pinChangeForm.currentPin)) {
      toast('PIN saat ini harus 6 angka.', 'error');
      return;
    }
    if (!/^\d{6}$/.test(pinChangeForm.newPin)) {
      toast('PIN baru harus 6 angka.', 'error');
      return;
    }
    if (pinChangeForm.newPin !== pinChangeForm.confirmPin) {
      toast('Konfirmasi PIN baru tidak cocok.', 'error');
      return;
    }
    setPinChangeBusy(true);
    try {
      const res = await api.post('/private/pin/change', {
        currentPin: pinChangeForm.currentPin,
        newPin: pinChangeForm.newPin,
      });
      try {
        sessionStorage.setItem(storageKey, res.sessionToken);
      } catch {
        // ignore
      }
      setSessionToken(res.sessionToken);
      setPinChangeForm({ currentPin: '', newPin: '', confirmPin: '' });
      setPinSheetOpen(false);
      toast('PIN ruang pribadi berhasil diubah!', 'success');
      refetchStatus();
    } catch (err) {
      toast(err.message, 'error');
      refetchStatus();
    } finally {
      setPinChangeBusy(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (kindFilter === 'all') return items;
    return items.filter((it) => it.kind === kindFilter);
  }, [items, kindFilter]);

  const totalNominal = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.amount) > 0 ? Number(it.amount) : 0), 0),
    [items]
  );

  if (stLoading) return <Skeleton className="h-64" />;

  if (!unlocked) {
    const isSetupConfirm = !status?.hasPin && setupStep === 'confirm';
    return (
      <Card className="p-5 space-y-4 text-center">
        <div className="w-12 h-12 rounded-2xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {status?.hasPin
              ? `Buka Ruang Pribadi ${user?.displayName || ''}`
              : isSetupConfirm
                ? 'Konfirmasi Ulang PIN (6 Angka)'
                : 'Buat PIN Ruang Pribadi (6 Angka)'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto">
            {isSetupConfirm
              ? 'Masukkan ulang 6 angka yang sama untuk memastikan tidak salah ketik.'
              : 'Terenkripsi AES-256. Pasangan tidak dapat membaca data di ruang ini maupun lewat Pencarian Global.'}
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

        <div className="space-y-2 max-w-[260px] mx-auto">
          <Button
            onClick={handlePinSubmit}
            disabled={busy || status?.isLocked || pinInput.length !== 6}
            className="w-full"
          >
            <Unlock className="w-4 h-4" />
            {status?.hasPin ? 'Buka Kunci' : isSetupConfirm ? 'Simpan PIN & Buka' : 'Lanjut Konfirmasi PIN'}
          </Button>
          {isSetupConfirm && (
            <Button
              type="button"
              variant="soft"
              onClick={() => {
                setSetupStep('create');
                setFirstPin('');
                setPinInput('');
              }}
              className="w-full text-xs"
            >
              Ulangi Buat PIN
            </Button>
          )}
        </div>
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
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setPinSheetOpen(true)}
            className="text-[11px] font-bold text-teal-deep dark:text-teal-200 min-h-[34px] px-2 flex items-center gap-1 rounded-lg hover:bg-white/50 dark:hover:bg-black/15"
          >
            <KeyRound className="w-3.5 h-3.5" /> PIN
          </button>
          <button
            type="button"
            onClick={() => lockNow('Ruang pribadi dikunci.')}
            className="text-[11px] font-bold text-coral-dark dark:text-coral min-h-[34px] px-2 rounded-lg hover:bg-white/50 dark:hover:bg-black/15"
          >
            Kunci
          </button>
        </div>
      </Card>

      {totalNominal > 0 && (
        <Card className="px-4 py-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Total Nominal Tercatat ({items.length} item)
          </span>
          <span className="text-sm font-extrabold text-teal-deep dark:text-teal-200 tabular-nums">
            {formatRupiah(totalNominal)}
          </span>
        </Card>
      )}

      <Button onClick={openCreateItem} className="w-full text-xs">
        <Plus className="w-4 h-4" /> Tambah Catatan / Transaksi Pribadi
      </Button>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {ITEM_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setKindFilter(f.id)}
            className={`whitespace-nowrap shrink-0 min-h-[34px] px-3 rounded-full text-[11px] font-bold ${
              kindFilter === f.id
                ? 'bg-teal-deep text-white'
                : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {itemsLoading ? (
        <Skeleton className="h-28" />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={Lock}
          title={items.length === 0 ? 'Ruang pribadi masih kosong' : 'Tidak ada item di kategori ini'}
          description="Simpan rencana hadiah, catatan personal, atau kas pribadi Anda di sini."
        />
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((it) => (
            <Card key={it.id} className="p-4 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{it.title}</p>
                  <Badge tone="teal">{KIND_LABELS[it.kind] || it.kind}</Badge>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-wrap">{it.content}</p>
                {it.amount > 0 && (
                  <p className="text-xs font-extrabold text-teal-deep dark:text-teal-300 mt-1 tabular-nums">
                    {formatRupiah(it.amount)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditItem(it)}
                  aria-label="Edit catatan pribadi"
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-teal-deep hover:bg-teal-soft/50"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(it.id)}
                  aria-label="Hapus catatan pribadi"
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <BottomSheet
        open={itemSheetOpen}
        onClose={() => {
          setItemSheetOpen(false);
          setEditingId('');
        }}
        title={editingId ? 'Edit Data Pribadi (AES-256)' : 'Tambah Data Pribadi (AES-256)'}
      >
        <form onSubmit={handleSaveItem} className="space-y-3">
          <Select
            label="Jenis"
            value={itemForm.kind}
            onChange={(e) => setItemForm({ ...itemForm, kind: e.target.value })}
            options={[
              { value: 'note', label: 'Catatan Pribadi' },
              { value: 'transaction', label: 'Transaksi Pribadi' },
              { value: 'wallet', label: 'Info Rekening Pribadi' },
            ]}
          />
          <Input
            label="Judul"
            value={itemForm.title}
            onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })}
            required
          />
          <Textarea
            label="Isi (dienkripsi AES-256 di server)"
            value={itemForm.content}
            onChange={(e) => setItemForm({ ...itemForm, content: e.target.value })}
            required
          />
          <MoneyInput
            label="Nominal (Opsional)"
            value={itemForm.amount}
            onChange={(v) => setItemForm({ ...itemForm, amount: v })}
          />
          <Button type="submit" className="w-full">
            {editingId ? 'Simpan Perubahan' : 'Simpan Terenkripsi'}
          </Button>
        </form>
      </BottomSheet>

      <BottomSheet open={pinSheetOpen} onClose={() => setPinSheetOpen(false)} title="Ganti PIN Ruang Pribadi">
        <form onSubmit={handleChangePIN} className="space-y-3">
          <Input
            label="PIN Saat Ini (6 Angka)"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinChangeForm.currentPin}
            onChange={(e) =>
              setPinChangeForm({ ...pinChangeForm, currentPin: e.target.value.replace(/\D/g, '').slice(0, 6) })
            }
            required
          />
          <Input
            label="PIN Baru (6 Angka)"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinChangeForm.newPin}
            onChange={(e) =>
              setPinChangeForm({ ...pinChangeForm, newPin: e.target.value.replace(/\D/g, '').slice(0, 6) })
            }
            required
          />
          <Input
            label="Konfirmasi PIN Baru"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinChangeForm.confirmPin}
            onChange={(e) =>
              setPinChangeForm({ ...pinChangeForm, confirmPin: e.target.value.replace(/\D/g, '').slice(0, 6) })
            }
            required
          />
          <Button type="submit" disabled={pinChangeBusy} className="w-full">
            <KeyRound className="w-4 h-4" />
            {pinChangeBusy ? 'Menyimpan...' : 'Perbarui PIN'}
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
