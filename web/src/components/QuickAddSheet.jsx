import { useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Camera, Sparkles, WifiOff } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { Input, MoneyInput, Select } from './FormFields';
import { Button } from './UI';
import { api } from '../lib/api';
import { enqueueOfflineTx, generateClientTxId } from '../lib/offlineQueue';
import { todayKey } from '../lib/format';
import { useApp } from '../app/AppContext';

const schema = z
  .object({
    type: z.enum(['expense', 'income', 'transfer']),
    book: z.enum(['keluarga', 'usaha']),
    walletId: z.string().min(1, 'Pilih wallet sumber'),
    toWalletId: z.string().optional(),
    category: z.string().min(1, 'Kategori wajib diisi'),
    allocationGroup: z.enum(['needs', 'wants', 'savings']),
    amount: z.number().int().positive('Nominal harus lebih dari 0'),
    note: z.string().optional(),
    date: z.string().min(1, 'Tanggal wajib diisi'),
  })
  .superRefine((vals, ctx) => {
    if (vals.type === 'transfer') {
      if (!vals.toWalletId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['toWalletId'],
          message: 'Pilih wallet tujuan',
        });
      } else if (vals.toWalletId === vals.walletId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['toWalletId'],
          message: 'Wallet tujuan harus berbeda dari wallet sumber',
        });
      }
    }
  });

const PRESET_CATS = {
  expense: ['Belanja Bulanan', 'Makan & Kopi', 'Transportasi', 'Tagihan Utilitas', 'Kesehatan', 'Anak & Sekolah', 'Bahan Baku', 'Hiburan Keluarga'],
  income: ['Gaji', 'Bonus', 'Penjualan', 'Hasil Investasi', 'Pemasukan Lainnya'],
  transfer: ['Transfer'],
};

export function QuickAddSheet({ open, onClose }) {
  const { familyId, toast, isOnline, refreshOfflineCount } = useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId) && open,
  });

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      type: 'expense',
      book: 'keluarga',
      walletId: '',
      toWalletId: '',
      category: 'Belanja Bulanan',
      allocationGroup: 'needs',
      amount: 0,
      note: '',
      date: todayKey(),
    },
  });

  const txType = watch('type');
  const currentWalletId = watch('walletId');
  const currentToWalletId = watch('toWalletId');
  const currentCategory = watch('category');

  useEffect(() => {
    if (!open || wallets.length === 0) return;
    const validWalletId = wallets.some((w) => w.id === currentWalletId) ? currentWalletId : wallets[0].id;
    if (currentWalletId !== validWalletId) {
      setValue('walletId', validWalletId, { shouldValidate: true });
    }
    if (wallets.length > 1) {
      const toValid =
        currentToWalletId &&
        currentToWalletId !== validWalletId &&
        wallets.some((w) => w.id === currentToWalletId);
      if (!toValid) {
        const alt = wallets.find((w) => w.id !== validWalletId);
        if (alt) setValue('toWalletId', alt.id, { shouldValidate: true });
      }
    } else if (currentToWalletId) {
      setValue('toWalletId', '', { shouldValidate: false });
    }
  }, [open, wallets, currentWalletId, currentToWalletId, setValue]);

  useEffect(() => {
    if (txType === 'transfer') {
      if (currentCategory !== 'Transfer') setValue('category', 'Transfer');
      setValue('allocationGroup', 'savings');
    } else if (txType === 'income') {
      if (!PRESET_CATS.income.includes(currentCategory)) setValue('category', 'Gaji');
    } else if (txType === 'expense') {
      if (!PRESET_CATS.expense.includes(currentCategory)) setValue('category', 'Belanja Bulanan');
    }
  }, [txType, currentCategory, setValue]);

  const onInvalid = (formErrors) => {
    const firstErr = Object.values(formErrors).find((e) => e?.message);
    if (firstErr?.message) {
      toast(firstErr.message, 'error');
    }
  };

  const onSubmit = async (vals) => {
    const payload = {
      type: vals.type,
      book: vals.type === 'transfer' ? 'keluarga' : vals.book,
      walletId: vals.walletId,
      toWalletId: vals.type === 'transfer' ? vals.toWalletId : '',
      category: vals.category,
      allocationGroup: vals.allocationGroup,
      amount: Math.trunc(Number(vals.amount) || 0),
      note: (vals.note || '').trim(),
      date: vals.date || todayKey(),
      clientTxId: generateClientTxId(),
    };

    if (!isOnline) {
      enqueueOfflineTx(payload);
      refreshOfflineCount();
      toast('Sedang offline — transaksi disimpan di antrean & akan tersinkron otomatis.', 'info');
      reset({ ...vals, amount: 0, note: '', date: todayKey() });
      onClose();
      return;
    }

    try {
      await api.post(`/families/${familyId}/transactions`, payload);
      toast('Transaksi berhasil dicatat dan tersinkron!', 'success');
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
      reset({ ...vals, amount: 0, note: '', date: todayKey() });
      onClose();
    } catch (err) {
      if (!navigator.onLine) {
        enqueueOfflineTx(payload);
        refreshOfflineCount();
        toast('Koneksi terputus — transaksi masuk antrean offline.', 'info');
        onClose();
        return;
      }
      toast(err.message, 'error');
    }
  };

  const walletOptions = wallets.map((w) => ({ value: w.id, label: w.name }));
  const transferDisabled = txType === 'transfer' && wallets.length < 2;

  return (
    <BottomSheet open={open} onClose={onClose} title="Catat Cepat">
      <div className="flex gap-2 mb-4">
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate('/praktis?tab=ai');
          }}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-100 text-xs font-semibold min-h-[44px]"
        >
          <Sparkles className="w-4 h-4" /> Chat AI
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate('/praktis?tab=scan');
          }}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral text-xs font-semibold min-h-[44px]"
        >
          <Camera className="w-4 h-4" /> Scan Struk
        </button>
      </div>

      {!isOnline && (
        <div className="mb-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
          <WifiOff className="w-4 h-4 shrink-0" />
          Mode offline aktif — transaksi masuk antrean unik tanpa dobel.
        </div>
      )}

      {transferDisabled && (
        <div className="mb-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          Minimal butuh 2 wallet aktif untuk melakukan transfer.
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-3.5">
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
          {[
            { id: 'expense', label: 'Keluar' },
            { id: 'income', label: 'Masuk' },
            { id: 'transfer', label: 'Transfer' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setValue('type', t.id)}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition-all ${
                txType === t.id
                  ? 'bg-teal-deep text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <Controller
          name="amount"
          control={control}
          render={({ field }) => (
            <MoneyInput
              label="Nominal"
              value={field.value}
              onChange={field.onChange}
              error={errors.amount?.message}
            />
          )}
        />

        <div className="grid grid-cols-2 gap-3">
          <Controller
            name="walletId"
            control={control}
            render={({ field }) => (
              <Select
                label={txType === 'transfer' ? 'Dari Wallet' : 'Wallet'}
                value={field.value ?? ''}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={errors.walletId?.message}
                options={walletOptions}
              />
            )}
          />
          {txType === 'transfer' ? (
            <Controller
              name="toWalletId"
              control={control}
              render={({ field }) => (
                <Select
                  label="Ke Wallet"
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errors.toWalletId?.message}
                  options={walletOptions}
                />
              )}
            />
          ) : (
            <Controller
              name="book"
              control={control}
              render={({ field }) => (
                <Select
                  label="Buku"
                  value={field.value ?? 'keluarga'}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  options={[
                    { value: 'keluarga', label: 'Buku Keluarga' },
                    { value: 'usaha', label: 'Buku Usaha' },
                  ]}
                />
              )}
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Controller
            name="category"
            control={control}
            render={({ field }) => (
              <Select
                label="Kategori"
                value={field.value ?? ''}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={errors.category?.message}
                options={(PRESET_CATS[txType] || []).map((c) => ({ value: c, label: c }))}
              />
            )}
          />
          <Controller
            name="allocationGroup"
            control={control}
            render={({ field }) => (
              <Select
                label="Kelompok 50/30/20"
                value={field.value ?? 'needs'}
                onChange={field.onChange}
                onBlur={field.onBlur}
                options={[
                  { value: 'needs', label: 'Kebutuhan (50%)' },
                  { value: 'wants', label: 'Keinginan (30%)' },
                  { value: 'savings', label: 'Tabungan (20%)' },
                ]}
              />
            )}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Controller
            name="date"
            control={control}
            render={({ field }) => (
              <Input
                label="Tanggal"
                type="date"
                value={field.value ?? ''}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={errors.date?.message}
              />
            )}
          />
          <Controller
            name="note"
            control={control}
            render={({ field }) => (
              <Input
                label="Catatan"
                placeholder="Contoh: belanja sayur"
                value={field.value ?? ''}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
        </div>

        <Button type="submit" disabled={isSubmitting || transferDisabled} className="w-full">
          {isSubmitting ? 'Menyimpan...' : isOnline ? 'Simpan Transaksi' : 'Simpan ke Antrean Offline'}
        </Button>
      </form>
    </BottomSheet>
  );
}
