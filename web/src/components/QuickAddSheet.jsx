import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Camera, CheckCircle2, Mic, MicOff, RotateCcw, Sparkles, WifiOff } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { Input, MoneyInput, Select } from './FormFields';
import { Button } from './UI';
import { api } from '../lib/api';
import { enqueueOfflineTx, generateClientTxId } from '../lib/offlineQueue';
import { createSpeechSession, isSpeechRecognitionSupported, parseVoiceTransactionLocal } from '../lib/voiceTx';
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

export function QuickAddSheet({ open, autoVoice = false, onClose }) {
  const { familyId, toast, isOnline, refreshOfflineCount } = useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const speechSupported = isSpeechRecognitionSupported();
  const speechRef = useRef(null);
  const autoVoiceStartedRef = useRef(false);

  const [voiceOpen, setVoiceOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceText, setVoiceText] = useState('');
  const [voiceApplied, setVoiceApplied] = useState('');
  const [manualVoiceText, setManualVoiceText] = useState('');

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

  const stopSpeech = useCallback(() => {
    speechRef.current?.abort();
    speechRef.current = null;
    setListening(false);
  }, []);

  const applyDraftToForm = useCallback(
    (draft, transcript) => {
      if (!draft || !draft.amount || draft.amount <= 0) {
        toast('Nominal belum terbaca dari suara. Coba ucapkan mis. "beli kopi 45 ribu gopay".', 'info');
        return;
      }
      const nextType = draft.type === 'income' || draft.type === 'transfer' ? draft.type : 'expense';
      const allowedCats = PRESET_CATS[nextType] || PRESET_CATS.expense;
      const nextCat = allowedCats.includes(draft.category) ? draft.category : allowedCats[0];
      const nextWalletId = wallets.some((w) => w.id === draft.walletId)
        ? draft.walletId
        : wallets[0]?.id || '';
      let nextToWalletId = '';
      if (nextType === 'transfer' && wallets.length > 1) {
        nextToWalletId =
          draft.toWalletId && draft.toWalletId !== nextWalletId && wallets.some((w) => w.id === draft.toWalletId)
            ? draft.toWalletId
            : wallets.find((w) => w.id !== nextWalletId)?.id || '';
      }

      setValue('type', nextType, { shouldValidate: true });
      setValue('amount', Math.trunc(Number(draft.amount) || 0), { shouldValidate: true });
      if (nextWalletId) setValue('walletId', nextWalletId, { shouldValidate: true });
      if (nextType === 'transfer') {
        setValue('toWalletId', nextToWalletId, { shouldValidate: true });
        setValue('book', 'keluarga');
      } else {
        setValue('book', draft.book === 'usaha' ? 'usaha' : 'keluarga');
      }
      setValue('category', nextCat, { shouldValidate: true });
      setValue(
        'allocationGroup',
        draft.allocationGroup === 'wants' || draft.allocationGroup === 'savings' ? draft.allocationGroup : 'needs'
      );
      setValue('date', draft.date || todayKey(), { shouldValidate: true });
      setValue('note', (draft.note || transcript || '').trim());
      setVoiceApplied(transcript);
      toast('Form terisi dari suara! Periksa lalu tekan Simpan Transaksi.', 'success');
    },
    [setValue, toast, wallets]
  );

  const processVoiceTranscript = useCallback(
    async (rawText) => {
      const transcript = String(rawText || '').trim();
      if (!transcript) return;
      setVoiceBusy(true);
      setVoiceText(transcript);
      try {
        let draft = null;
        if (isOnline && familyId) {
          try {
            const res = await api.post(`/families/${familyId}/ai/chat`, { message: transcript });
            if (res?.draftTransaction?.amount > 0) {
              draft = res.draftTransaction;
            }
          } catch {
            // Fallback ke parser lokal bila jaringan/server gagal
          }
        }
        if (!draft) {
          draft = parseVoiceTransactionLocal(transcript, wallets);
        }
        applyDraftToForm(draft, transcript);
      } finally {
        setVoiceBusy(false);
      }
    },
    [applyDraftToForm, familyId, isOnline, wallets]
  );

  const startListening = useCallback(() => {
    setVoiceOpen(true);
    setVoiceApplied('');
    setVoiceText('');
    if (!speechSupported) {
      return;
    }
    stopSpeech();
    const session = createSpeechSession({
      lang: 'id-ID',
      onInterim: (txt) => setVoiceText(txt),
      onFinal: (txt) => {
        setVoiceText(txt);
        processVoiceTranscript(txt);
      },
      onError: (msg) => {
        toast(msg, 'error');
        setListening(false);
      },
      onEnd: () => {
        setListening(false);
        speechRef.current = null;
      },
    });
    if (!session) return;
    speechRef.current = session;
    try {
      session.start();
      setListening(true);
    } catch {
      setListening(false);
      toast('Gagal memulai mikrofon. Coba tekan Catat Suara lagi.', 'error');
    }
  }, [processVoiceTranscript, speechSupported, stopSpeech, toast]);

  // Reset voice state on close & trigger autoVoice once per open
  useEffect(() => {
    if (!open) {
      stopSpeech();
      autoVoiceStartedRef.current = false;
      setVoiceOpen(false);
      setVoiceText('');
      setVoiceApplied('');
      setManualVoiceText('');
      return;
    }
    if (autoVoice && !autoVoiceStartedRef.current) {
      autoVoiceStartedRef.current = true;
      const timer = setTimeout(() => {
        startListening();
      }, 220);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [open, autoVoice, startListening, stopSpeech]);

  useEffect(() => () => stopSpeech(), [stopSpeech]);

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
    stopSpeech();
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
      <div className="grid grid-cols-3 gap-2 mb-3.5">
        <button
          type="button"
          onClick={() => (listening ? speechRef.current?.stop() : startListening())}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-[11px] font-bold min-h-[44px] transition-all ${
            listening
              ? 'bg-rose-600 text-white animate-pulse'
              : 'bg-teal-deep text-white hover:opacity-95'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
          <span className="truncate">{listening ? 'Stop' : 'Suara'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate('/praktis?tab=ai');
          }}
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-100 text-[11px] font-semibold min-h-[44px]"
        >
          <Sparkles className="w-4 h-4 shrink-0" /> <span className="truncate">Chat AI</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate('/praktis?tab=scan');
          }}
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral text-[11px] font-semibold min-h-[44px]"
        >
          <Camera className="w-4 h-4 shrink-0" /> <span className="truncate">Struk</span>
        </button>
      </div>

      {/* Interactive Voice Panel */}
      {(voiceOpen || listening || voiceApplied) && (
        <div
          className={`mb-3.5 rounded-2xl border p-3 space-y-2 transition-colors ${
            listening
              ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800'
              : voiceApplied
                ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800'
                : 'bg-teal-soft/60 dark:bg-teal-deep/25 border-teal-deep/20'
          }`}
        >
          {listening ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping inline-block" />
                  Mendengarkan (Bahasa Indonesia)...
                </p>
                <button
                  type="button"
                  onClick={() => speechRef.current?.stop()}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-600 text-white"
                >
                  Selesai
                </button>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200 italic min-h-[20px]">
                {voiceText ? `"${voiceText}"` : 'Contoh: "beli kopi lima puluh ribu gopay" atau "transfer 200rb bca ke tabungan"'}
              </p>
            </div>
          ) : voiceBusy ? (
            <p className="text-xs font-semibold text-teal-deep dark:text-teal-200">
              Membaca kalimat suara & mengisi form...
            </p>
          ) : voiceApplied ? (
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-1.5 leading-snug">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Suara terbaca: <strong>&ldquo;{voiceApplied}&rdquo;</strong> — periksa lalu tekan <strong>Simpan Transaksi</strong>.
                </span>
              </p>
              <button
                type="button"
                onClick={startListening}
                className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-lg bg-white dark:bg-dark-card border border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Ulangi
              </button>
            </div>
          ) : !speechSupported ? (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
                Browser ini belum mendukung mikrofon langsung. Gunakan tombol <strong>mikrofon di keyboard HP</strong> Anda pada kolom di bawah:
              </p>
              <div className="flex gap-2">
                <input
                  value={manualVoiceText}
                  onChange={(e) => setManualVoiceText(e.target.value)}
                  placeholder='Mis. "beli bensin 50rb bca"'
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs"
                />
                <Button
                  type="button"
                  onClick={() => processVoiceTranscript(manualVoiceText)}
                  className="text-xs px-3 min-h-[40px]"
                >
                  Isi Form
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-slate-700 dark:text-slate-200">
                Ucapkan transaksi seperti: <em>&ldquo;beli makan 45rb gopay kemarin&rdquo;</em>
              </p>
              <button
                type="button"
                onClick={startListening}
                className="shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-teal-deep text-white flex items-center gap-1"
              >
                <Mic className="w-3 h-3" /> Bicara
              </button>
            </div>
          )}
        </div>
      )}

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
