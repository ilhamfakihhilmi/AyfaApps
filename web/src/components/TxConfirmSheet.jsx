import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, X } from 'lucide-react';
import { useApp } from '../app/AppContext';
import { api } from '../lib/api';
import { todayKey } from '../lib/format';
import { BottomSheet } from './BottomSheet';
import { Badge, Button, Card } from './UI';
import { Input, MoneyInput, Select } from './FormFields';

export function TxConfirmSheet({ notif, onClose }) {
  const { familyId, toast } = useApp();
  const queryClient = useQueryClient();

  const { data: walletsData } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(notif && familyId),
  });
  const wallets = Array.isArray(walletsData) ? walletsData : [];

  const payload = notif?.actionPayload || {};
  const [form, setForm] = useState({
    type: 'expense',
    amount: 0,
    category: 'Belanja Bulanan',
    originalCategory: 'Belanja Bulanan',
    walletId: '',
    toWalletId: '',
    date: todayKey(),
    note: '',
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!notif) return;
    const p = notif.actionPayload || {};
    const defaultWallet = p.walletId || wallets[0]?.id || '';
    const otherWallet = wallets.find((w) => w.id !== defaultWallet)?.id || '';
    setForm({
      type: p.txType || 'expense',
      amount: parseInt(p.amount || '0', 10) || 0,
      category: p.category || 'Belanja Bulanan',
      originalCategory: p.originalCategory || p.category || 'Belanja Bulanan',
      walletId: defaultWallet,
      toWalletId: otherWallet,
      date: p.date || todayKey(),
      note: p.note || p.description || '',
    });
  }, [notif, wallets]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
    queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
    queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
    queryClient.invalidateQueries({ queryKey: ['categoryRules', familyId] });
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!notif) return;
    const amt = Math.trunc(Number(form.amount) || 0);
    if (amt <= 0) {
      toast('Nominal transaksi harus lebih dari 0.', 'error');
      return;
    }
    if (form.type === 'transfer' && (!form.toWalletId || form.toWalletId === form.walletId)) {
      toast('Pilih wallet tujuan transfer yang berbeda.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api.post(`/notifications/${notif.id}/confirm-tx`, {
        type: form.type,
        amount: amt,
        category: form.category.trim(),
        originalCategory: form.originalCategory,
        walletId: form.walletId,
        toWalletId: form.type === 'transfer' ? form.toWalletId : '',
        date: form.date || todayKey(),
        note: form.note.trim(),
      });
      toast(
        res?.learnedRule
          ? `Transaksi disimpan! Kategori "${res.learnedRule}" → ${form.category} diingat.`
          : 'Transaksi berhasil dimasukkan ke rekap AyFa!',
        'success'
      );
      invalidateAll();
      onClose?.();
    } catch (err) {
      toast(err.message || 'Gagal menyimpan transaksi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = async () => {
    if (!notif) return;
    setBusy(true);
    try {
      await api.post(`/notifications/${notif.id}/action`, { action: 'dismiss' });
      toast('Transaksi diabaikan — tidak dimasukkan ke rekap.', 'info');
      invalidateAll();
      onClose?.();
    } catch (err) {
      toast(err.message || 'Gagal mengabaikan notifikasi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={Boolean(notif)}
      onClose={onClose}
      title="Masukkan ke Rekap Transaksi AyFa?"
    >
      {notif && (
        <form onSubmit={handleConfirm} className="space-y-3.5">
          <Card className="p-3 bg-teal-soft/50 dark:bg-teal-deep/25 border-teal-deep/20 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-teal-deep dark:text-teal-200 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" /> Notifikasi Terdeteksi
              </span>
              <Badge tone="coral">{payload.sourceApp || 'Transaksi'}</Badge>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {payload.rawText || notif.body}
            </p>
          </Card>

          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
            {[
              { id: 'expense', label: 'Keluar' },
              { id: 'income', label: 'Masuk' },
              { id: 'transfer', label: 'Transfer' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setForm((f) => ({ ...f, type: t.id }))}
                className={`min-h-[38px] rounded-lg text-xs font-bold ${
                  form.type === t.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <MoneyInput
            label="Nominal"
            value={form.amount}
            onChange={(v) => setForm((f) => ({ ...f, amount: v }))}
          />

          <div className="grid grid-cols-2 gap-2.5">
            <Input
              label="Kategori"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              required
            />
            <Input
              label="Tanggal"
              type="date"
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              required
            />
          </div>

          <div className={form.type === 'transfer' ? 'grid grid-cols-2 gap-2.5' : ''}>
            <Select
              label={form.type === 'transfer' ? 'Dari Wallet' : 'Wallet'}
              value={form.walletId}
              onChange={(e) => setForm((f) => ({ ...f, walletId: e.target.value }))}
              options={wallets.map((w) => ({ value: w.id, label: w.name }))}
            />
            {form.type === 'transfer' && (
              <Select
                label="Ke Wallet"
                value={form.toWalletId}
                onChange={(e) => setForm((f) => ({ ...f, toWalletId: e.target.value }))}
                options={wallets.map((w) => ({ value: w.id, label: w.name }))}
              />
            )}
          </div>

          <Input
            label="Catatan / Merchant"
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
          />

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Button
              type="button"
              variant="soft"
              disabled={busy}
              onClick={handleDismiss}
              className="min-h-[44px] text-xs"
            >
              <X className="w-4 h-4" /> Tidak, Abaikan
            </Button>
            <Button type="submit" disabled={busy} className="min-h-[44px] text-xs">
              <Check className="w-4 h-4" /> {busy ? 'Menyimpan...' : 'Ya, Masukkan ke Rekap'}
            </Button>
          </div>
        </form>
      )}
    </BottomSheet>
  );
}
