import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  Camera,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Wallet,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { Input, MoneyInput, Select, Textarea } from './FormFields';
import { Button } from './UI';
import { api } from '../lib/api';
import { enqueueOfflineTx, generateClientTxId } from '../lib/offlineQueue';
import { parseVoiceAutoLocal } from '../lib/voiceTx';
import { useSmartVoice } from '../hooks/useSmartVoice';
import { VoiceAssistPanel } from './VoiceAssistPanel';
import { extractLearnKeywordClient, suggestCategoryFromNote } from '../lib/txCategories';
import { currentTimeKey, todayKey } from '../lib/format';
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
    time: z.string().optional(),
    reimburseStatus: z.enum(['', 'pending', 'reimbursed']).optional(),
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
  expense: [
    'Makan & Minum',
    'Belanja Bulanan',
    'Transportasi',
    'Tagihan Utilitas',
    'Kebutuhan Bayi',
    'Kesehatan',
    'Anak & Sekolah',
    'Belanja Online',
    'Bahan Baku',
    'Hiburan Keluarga',
    'Pengeluaran Lainnya',
  ],
  income: ['Gaji', 'Bonus', 'Penjualan', 'Hasil Investasi', 'Pemasukan Lainnya'],
  transfer: ['Transfer'],
};

const INTENT_LABELS = {
  transaction: 'Transaksi Keuangan',
  calendar_agenda: 'Agenda Kalender',
  calendar_todo: 'To-Do Keluarga',
  calendar_belanja: 'Daftar Belanja',
  calendar_link: 'Link Penting',
  maintenance_servis: 'Servis Kendaraan',
  maintenance_kendaraan: 'Kendaraan',
  maintenance_rumah: 'Perawatan Rumah',
  maintenance_km: 'Update Odometer',
};

function aiModelLabel(aiResult) {
  if (!aiResult) return '';
  if (aiResult.extractionSource === 'gemini') {
    const m = String(aiResult.extractionModel || '').toLowerCase();
    if (m.includes('pro')) return 'Gemini Pro';
    if (m.includes('flash')) return 'Gemini Flash';
    return 'Gemini AI';
  }
  return 'Mode Lokal';
}

function emptyEvForm() {
  return { title: '', startAt: '', endAt: '', location: '', description: '', budgetAmount: 0, spentAmount: 0 };
}

function emptyTaskForm(defaultAssignee = '') {
  return { title: '', dueDate: '', assigneeName: defaultAssignee, priority: 'sedang' };
}

function emptyShopForm() {
  return { name: '', quantity: '1', estimatedPrice: 0, category: 'Dapur' };
}

function emptyLogForm(defaultVehicleId = '') {
  return { vehicleId: defaultVehicleId, serviceDate: todayKey(), odometerKm: 0, description: '', costAmount: 0, workshop: '' };
}

function emptyHomeForm() {
  return { name: '', category: 'elektronik', purchaseDate: '', warrantyUntil: '', nextMaintenanceDate: '', estimatedCost: 0, note: '' };
}

export function QuickAddSheet({ open, autoVoice = false, onClose }) {
  const { familyId, user, simpleMode, simpleModeConfig, toast, isOnline, refreshOfflineCount } = useApp();
  const lockTransactionOnly = Boolean(simpleMode && !simpleModeConfig?.extras?.quickAddMultiDest);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const autoVoiceStartedRef = useRef(false);

  const [destMode, setDestMode] = useState('transaction'); // transaction | calendar | maintenance
  const [calSub, setCalSub] = useState('agenda'); // agenda | todo | belanja
  const [maintSub, setMaintSub] = useState('servis'); // servis | rumah

  useEffect(() => {
    if (lockTransactionOnly && destMode !== 'transaction') {
      setDestMode('transaction');
    }
  }, [lockTransactionOnly, destMode]);

  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceText, setVoiceText] = useState('');
  const [voiceApplied, setVoiceApplied] = useState('');
  const [aiResult, setAiResult] = useState(null);

  const [evForm, setEvForm] = useState(emptyEvForm);
  const [taskForm, setTaskForm] = useState(() => emptyTaskForm(user?.displayName || ''));
  const [shopForm, setShopForm] = useState(emptyShopForm);
  const [logForm, setLogForm] = useState(() => emptyLogForm(''));
  const [homeForm, setHomeForm] = useState(emptyHomeForm);
  const [alsoRecordFinance, setAlsoRecordFinance] = useState(false);
  const [serviceWalletId, setServiceWalletId] = useState('');
  const [submittingExtra, setSubmittingExtra] = useState(false);

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId) && open,
  });

  const { data: vehicles = [] } = useQuery({
    queryKey: ['vehicles', familyId],
    queryFn: () => api.get(`/families/${familyId}/vehicles`),
    enabled: Boolean(familyId) && open,
  });

  const { data: categoryRules = {} } = useQuery({
    queryKey: ['categoryRules', familyId],
    queryFn: () => api.get(`/families/${familyId}/ai/category-rules`),
    enabled: Boolean(familyId) && open,
    staleTime: 60 * 1000,
  });

  const [manualCategoryPicked, setManualCategoryPicked] = useState(false);
  const [rememberRule, setRememberRule] = useState(false);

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
      category: 'Makan & Minum',
      allocationGroup: 'wants',
      amount: 0,
      note: '',
      date: todayKey(),
      time: currentTimeKey(),
      reimburseStatus: '',
    },
  });

  const txType = watch('type');
  const currentWalletId = watch('walletId');
  const currentToWalletId = watch('toWalletId');
  const currentCategory = watch('category');
  const currentNote = watch('note');

  // Auto-categorize from learned rules & Indonesian food/drink keywords when typing note
  useEffect(() => {
    if (!open || manualCategoryPicked || txType === 'transfer' || !currentNote || currentNote.trim().length < 3) {
      return;
    }
    const suggestion = suggestCategoryFromNote(currentNote, categoryRules, txType);
    if (suggestion?.category && suggestion.category !== currentCategory) {
      setValue('category', suggestion.category, { shouldValidate: true });
      if (suggestion.allocationGroup) {
        setValue('allocationGroup', suggestion.allocationGroup);
      }
    }
  }, [open, manualCategoryPicked, txType, currentNote, categoryRules, currentCategory, setValue]);

  const applyDraftToForm = useCallback(
    (draft, transcript) => {
      if (!draft) return;
      const nextType = draft.type === 'income' || draft.type === 'transfer' ? draft.type : 'expense';
      const fallbackCat = (PRESET_CATS[nextType] || PRESET_CATS.expense)[0];
      const nextCat = String(draft.category || '').trim() || fallbackCat;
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
      if (draft.amount > 0) {
        setValue('amount', Math.trunc(Number(draft.amount) || 0), { shouldValidate: true });
      }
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
      if (draft.time && /^\d{2}:\d{2}$/.test(draft.time)) {
        setValue('time', draft.time, { shouldValidate: true });
      } else {
        setValue('time', currentTimeKey(), { shouldValidate: true });
      }
      setValue('note', (draft.note || transcript || '').trim());
    },
    [setValue, wallets]
  );

  const applyParsedVoiceResult = useCallback(
    (res, transcript) => {
      if (!res) return;
      const intent = res.intent || 'transaction';
      const group = res.group || 'transaction';
      const modelTxt = res.extractionSource === 'gemini' ? aiModelLabel(res) : 'Mode Lokal';
      const destLabel = INTENT_LABELS[intent] || 'Transaksi Keuangan';

      setAiResult({
        intent,
        group,
        extractionSource: res.extractionSource || 'local',
        extractionModel: res.extractionModel || 'local-rules',
        confidence: res.confidence || 'medium',
        reasoning: res.reasoning || '',
      });
      setVoiceApplied(transcript);

      if (!lockTransactionOnly && group === 'calendar') {
        setDestMode('calendar');
        if (intent === 'calendar_todo' && res.calendarTodo) {
          setCalSub('todo');
          setTaskForm((prev) => ({
            ...prev,
            title: res.calendarTodo.title || transcript,
            dueDate: res.calendarTodo.dueDate || '',
            assigneeName: res.calendarTodo.assigneeName || user?.displayName || '',
            priority: res.calendarTodo.priority || 'sedang',
          }));
        } else if (intent === 'calendar_belanja' && res.calendarBelanja) {
          setCalSub('belanja');
          setShopForm((prev) => ({
            ...prev,
            name: res.calendarBelanja.name || transcript,
            quantity: res.calendarBelanja.quantity || '1',
            estimatedPrice: Math.trunc(Number(res.calendarBelanja.estimatedPrice) || 0),
            category: res.calendarBelanja.category || 'Dapur',
          }));
        } else if (res.calendarAgenda) {
          setCalSub('agenda');
          setEvForm((prev) => ({
            ...prev,
            title: res.calendarAgenda.title || transcript,
            startAt: res.calendarAgenda.startAt || '',
            endAt: res.calendarAgenda.endAt || '',
            location: res.calendarAgenda.location || '',
            description: res.calendarAgenda.description || transcript,
            budgetAmount: Math.trunc(Number(res.calendarAgenda.budgetAmount) || 0),
          }));
        }
        toast(`${modelTxt} mendeteksi ${destLabel} — periksa lalu simpan.`, 'success');
        return;
      }

      if (!lockTransactionOnly && group === 'maintenance') {
        setDestMode('maintenance');
        if (intent === 'maintenance_rumah' && res.maintenanceHome) {
          setMaintSub('rumah');
          setHomeForm((prev) => ({
            ...prev,
            name: res.maintenanceHome.name || transcript,
            category: res.maintenanceHome.category || 'elektronik',
            warrantyUntil: res.maintenanceHome.warrantyUntil || '',
            nextMaintenanceDate: res.maintenanceHome.nextMaintenanceDate || '',
            estimatedCost: Math.trunc(Number(res.maintenanceHome.estimatedCost) || 0),
            note: res.maintenanceHome.note || transcript,
          }));
        } else {
          setMaintSub('servis');
          const sl = res.maintenanceService;
          const vehId =
            sl?.vehicleId && vehicles.some((v) => v.id === sl.vehicleId)
              ? sl.vehicleId
              : vehicles[0]?.id || '';
          const cost = Math.trunc(Number(sl?.costAmount) || 0);
          const wId =
            (res.transaction?.walletId && wallets.some((w) => w.id === res.transaction.walletId) && res.transaction.walletId) ||
            (sl?.walletId && wallets.some((w) => w.id === sl.walletId) && sl.walletId) ||
            wallets[0]?.id ||
            '';
          setLogForm({
            vehicleId: vehId,
            serviceDate: sl?.serviceDate || todayKey(),
            odometerKm: Math.trunc(Number(sl?.odometerKm) || 0),
            description: sl?.description || transcript,
            costAmount: cost,
            workshop: sl?.workshop || '',
          });
          setServiceWalletId(wId);
          setAlsoRecordFinance(cost > 0 && Boolean(wId));
        }
        toast(`${modelTxt} mendeteksi ${destLabel} — periksa lalu simpan.`, 'success');
        return;
      }

      // Default: transaction
      setDestMode('transaction');
      if (!res.transaction || !res.transaction.amount || res.transaction.amount <= 0) {
        applyDraftToForm(res.transaction || { type: 'expense', note: transcript, date: todayKey() }, transcript);
        toast('Nominal belum terbaca dari suara. Lengkapi nominal lalu simpan.', 'info');
        return;
      }
      applyDraftToForm(res.transaction, transcript);
      toast(`${modelTxt} mendeteksi ${destLabel} — periksa lalu simpan.`, 'success');
    },
    [applyDraftToForm, lockTransactionOnly, toast, user?.displayName, vehicles, wallets]
  );

  const processVoiceTranscript = useCallback(
    async (rawText) => {
      const transcript = String(rawText || '').trim();
      if (!transcript) return;
      setVoiceBusy(true);
      setVoiceText(transcript);
      try {
        let parsed = null;
        if (isOnline && familyId) {
          try {
            parsed = await api.post(`/families/${familyId}/ai/voice-parse`, {
              transcript,
              context: lockTransactionOnly ? 'transaction' : 'auto',
              defaultAssignee: user?.displayName || '',
              clientDate: todayKey(),
            });
          } catch {
            // Fallback ke parser lokal bila jaringan/server gagal
          }
        }
        if (!parsed) {
          parsed = parseVoiceAutoLocal(transcript, wallets, vehicles, user?.displayName || '');
        }
        applyParsedVoiceResult(parsed, transcript);
      } finally {
        setVoiceBusy(false);
      }
    },
    [applyParsedVoiceResult, familyId, isOnline, lockTransactionOnly, user?.displayName, vehicles, wallets]
  );

  const smartVoice = useSmartVoice({
    familyId,
    isOnline,
    onInterim: (txt) => setVoiceText(txt),
    onTranscript: (txt) => {
      setVoiceText(txt);
      processVoiceTranscript(txt);
    },
    toast,
  });
  const listening = smartVoice.isListening;
  const recording = smartVoice.isRecording;
  const voiceSpecialPhase =
    smartVoice.phase === 'preprompt' ||
    smartVoice.phase === 'recording' ||
    smartVoice.phase === 'transcribing' ||
    smartVoice.phase === 'fallback-choice' ||
    smartVoice.phase === 'blocked';

  const startListening = useCallback(() => {
    setVoiceOpen(true);
    setVoiceApplied('');
    setVoiceText('');
    setAiResult(null);
    smartVoice.requestStart();
  }, [smartVoice.requestStart]);

  // Reset voice state on close & trigger autoVoice once per open
  useEffect(() => {
    if (!open) {
      smartVoice.cancel();
      autoVoiceStartedRef.current = false;
      setVoiceOpen(false);
      setVoiceText('');
      setVoiceApplied('');
      setAiResult(null);
      setDestMode('transaction');
      setAlsoRecordFinance(false);
      setManualCategoryPicked(false);
      setRememberRule(false);
      return;
    }
    setValue('date', todayKey(), { shouldValidate: false });
    setValue('time', currentTimeKey(), { shouldValidate: false });
    if (autoVoice && !autoVoiceStartedRef.current) {
      autoVoiceStartedRef.current = true;
      const timer = setTimeout(() => {
        startListening();
      }, 220);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [open, autoVoice, startListening, smartVoice.cancel]);

  useEffect(() => () => smartVoice.cancel(), [smartVoice.cancel]);

  useEffect(() => {
    if (!open || wallets.length === 0) return;
    const validWalletId = wallets.some((w) => w.id === currentWalletId) ? currentWalletId : wallets[0].id;
    if (currentWalletId !== validWalletId) {
      setValue('walletId', validWalletId, { shouldValidate: true });
    }
    if (!serviceWalletId || !wallets.some((w) => w.id === serviceWalletId)) {
      setServiceWalletId(wallets[0].id);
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
  }, [open, wallets, currentWalletId, currentToWalletId, serviceWalletId, setValue]);

  useEffect(() => {
    if (open && vehicles.length > 0 && !logForm.vehicleId) {
      setLogForm((prev) => ({ ...prev, vehicleId: vehicles[0].id }));
    }
  }, [open, vehicles, logForm.vehicleId]);

  useEffect(() => {
    if (txType === 'transfer') {
      if (currentCategory !== 'Transfer') setValue('category', 'Transfer');
      setValue('allocationGroup', 'savings');
      return;
    }
    // Preserve learned/custom categories that do not belong to another preset bucket
    const belongsToOtherBucket =
      txType === 'income'
        ? currentCategory === 'Transfer' || PRESET_CATS.expense.includes(currentCategory)
        : currentCategory === 'Transfer' || PRESET_CATS.income.includes(currentCategory);
    if (!currentCategory || belongsToOtherBucket) {
      setValue('category', PRESET_CATS[txType][0]);
    }
  }, [txType, currentCategory, setValue]);

  const categoryOptions = useMemo(() => {
    const base = PRESET_CATS[txType] || [];
    if (currentCategory && !base.includes(currentCategory)) {
      return [
        { value: currentCategory, label: `${currentCategory} (Kustom)` },
        ...base.map((c) => ({ value: c, label: c })),
      ];
    }
    return base.map((c) => ({ value: c, label: c }));
  }, [txType, currentCategory]);

  const onInvalid = (formErrors) => {
    const firstErr = Object.values(formErrors).find((e) => e?.message);
    if (firstErr?.message) {
      toast(firstErr.message, 'error');
    }
  };

  const onSubmit = async (vals) => {
    smartVoice.cancel();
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
      time: vals.time || currentTimeKey(),
      reimburseStatus: vals.type === 'expense' ? vals.reimburseStatus || '' : '',
      rawText: voiceApplied || '',
      clientTxId: generateClientTxId(),
    };

    if (!isOnline) {
      enqueueOfflineTx(payload);
      refreshOfflineCount();
      toast('Sedang offline — transaksi disimpan di antrean & akan tersinkron otomatis.', 'info');
      reset({ ...vals, amount: 0, note: '', date: todayKey(), time: currentTimeKey(), reimburseStatus: '' });
      onClose();
      return;
    }

    try {
      await api.post(`/families/${familyId}/transactions`, payload);
      const learnKw = extractLearnKeywordClient(payload.note);
      if (rememberRule && vals.type !== 'transfer' && learnKw.length >= 2) {
        api
          .post(`/families/${familyId}/ai/category-rules`, {
            keyword: learnKw,
            category: vals.category,
          })
          .then(() => queryClient.invalidateQueries({ queryKey: ['categoryRules', familyId] }))
          .catch(() => {});
      }
      toast('Transaksi berhasil dicatat dan tersinkron!', 'success');
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactionsPage', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
      reset({ ...vals, amount: 0, note: '', date: todayKey(), time: currentTimeKey(), reimburseStatus: '' });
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

  const handleSubmitCalendar = async (e) => {
    e.preventDefault();
    if (!isOnline) {
      toast('Fitur kalender membutuhkan koneksi internet.', 'info');
      return;
    }
    setSubmittingExtra(true);
    try {
      if (calSub === 'agenda') {
        await api.post(`/families/${familyId}/events`, evForm);
        queryClient.invalidateQueries({ queryKey: ['events', familyId] });
        queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
        setEvForm(emptyEvForm());
        toast('Agenda berhasil ditambahkan ke Kalender!', 'success');
      } else if (calSub === 'todo') {
        await api.post(`/families/${familyId}/tasks`, taskForm);
        queryClient.invalidateQueries({ queryKey: ['tasks', familyId] });
        setTaskForm(emptyTaskForm(user?.displayName || ''));
        toast('To-Do berhasil ditambahkan!', 'success');
      } else {
        await api.post(`/families/${familyId}/shopping`, shopForm);
        queryClient.invalidateQueries({ queryKey: ['shopping', familyId] });
        setShopForm(emptyShopForm());
        toast('Item masuk ke Daftar Belanja!', 'success');
      }
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSubmittingExtra(false);
    }
  };

  const handleSubmitMaintenance = async (e) => {
    e.preventDefault();
    if (!isOnline) {
      toast('Fitur maintenance membutuhkan koneksi internet.', 'info');
      return;
    }
    setSubmittingExtra(true);
    try {
      if (maintSub === 'servis') {
        const chosenVehId = logForm.vehicleId || vehicles[0]?.id || '';
        const chosenVeh = vehicles.find((v) => v.id === chosenVehId);
        await api.post(`/families/${familyId}/service-logs`, {
          ...logForm,
          vehicleId: chosenVehId,
        });
        queryClient.invalidateQueries({ queryKey: ['serviceLogs', familyId] });
        queryClient.invalidateQueries({ queryKey: ['vehicles', familyId] });

        if (alsoRecordFinance && logForm.costAmount > 0 && serviceWalletId) {
          const noteText = chosenVeh
            ? `Servis ${chosenVeh.name}: ${logForm.description}`
            : `Servis kendaraan: ${logForm.description}`;
          await api.post(`/families/${familyId}/transactions`, {
            type: 'expense',
            book: 'keluarga',
            walletId: serviceWalletId,
            category: 'Transportasi',
            allocationGroup: 'needs',
            amount: Math.trunc(Number(logForm.costAmount) || 0),
            note: noteText.trim(),
            date: logForm.serviceDate || todayKey(),
            clientTxId: generateClientTxId(),
          });
          queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
          queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
          queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
          queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
          toast('Riwayat servis & pengeluaran Keuangan tersimpan!', 'success');
        } else {
          toast('Riwayat servis berhasil dicatat!', 'success');
        }
        setLogForm(emptyLogForm(vehicles[0]?.id || ''));
        setAlsoRecordFinance(false);
      } else {
        await api.post(`/families/${familyId}/home-assets`, homeForm);
        queryClient.invalidateQueries({ queryKey: ['homeAssets', familyId] });
        setHomeForm(emptyHomeForm());
        toast('Perawatan / aset rumah berhasil disimpan!', 'success');
      }
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSubmittingExtra(false);
    }
  };

  const walletOptions = wallets.map((w) => ({ value: w.id, label: w.name }));
  const transferDisabled = txType === 'transfer' && wallets.length < 2;

  return (
    <BottomSheet open={open} onClose={onClose} title="Catat Cepat">
      <div className="grid grid-cols-3 gap-2 mb-3">
        <button
          type="button"
          onClick={() => (listening || recording ? smartVoice.stop() : startListening())}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-[11px] font-bold min-h-[44px] transition-all ${
            listening || recording
              ? 'bg-rose-600 text-white animate-pulse'
              : 'bg-teal-deep text-white hover:opacity-95'
          }`}
        >
          {listening || recording ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
          <span className="truncate">{listening || recording ? 'Stop' : 'Suara AI'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate('/praktis?tab=ai&mode=wa');
          }}
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-100 text-[11px] font-semibold min-h-[44px]"
        >
          <Sparkles className="w-4 h-4 shrink-0" /> <span className="truncate">Rekap WA</span>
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

      {/* Interactive Voice Panel with Pre-Prompt, Gemini Audio Fallback & Auto-Detection */}
      {voiceSpecialPhase ? (
        <div className="mb-3">
          <VoiceAssistPanel
            voice={smartVoice}
            exampleHint='Mis. "servis Avanza 650rb" atau "besok jam 9 imunisasi"'
          />
        </div>
      ) : (voiceOpen || listening || voiceApplied || voiceBusy) && (
        <div
          className={`mb-3 rounded-2xl border p-3 space-y-2 transition-colors ${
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
                <p className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <span className="inline-flex items-end gap-[2px] h-4" aria-hidden="true">
                    <span className="ayfa-eq-bar h-3 bg-rose-500" />
                    <span className="ayfa-eq-bar h-4 bg-rose-500" />
                    <span className="ayfa-eq-bar h-2.5 bg-coral" />
                    <span className="ayfa-eq-bar h-4 bg-rose-500" />
                    <span className="ayfa-eq-bar h-3 bg-rose-400" />
                  </span>
                  Mendengarkan (Bahasa Indonesia)...
                </p>
                <button
                  type="button"
                  onClick={() => smartVoice.stop()}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-600 text-white"
                >
                  Selesai
                </button>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200 italic min-h-[20px]">
                {voiceText
                  ? `"${voiceText}"`
                  : 'Bebas ucapkan transaksi, agenda/belanja kalender, atau servis/perawatan rumah!'}
              </p>
            </div>
          ) : voiceBusy ? (
            <div className="flex items-center gap-2.5 py-0.5">
              <span className="inline-flex items-end gap-[2px] h-4 shrink-0" aria-hidden="true">
                <span className="ayfa-eq-bar h-2.5 bg-teal-deep dark:bg-teal-300" />
                <span className="ayfa-eq-bar h-4 bg-teal-mid dark:bg-teal-200" />
                <span className="ayfa-eq-bar h-3 bg-coral" />
                <span className="ayfa-eq-bar h-4 bg-teal-mid dark:bg-teal-200" />
                <span className="ayfa-eq-bar h-2.5 bg-teal-deep dark:bg-teal-300" />
              </span>
              <span className="text-xs font-semibold text-teal-deep dark:text-teal-200">
                Gemini AI sedang memilah maksud suara...
              </span>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-coral ml-auto shrink-0" />
            </div>
          ) : voiceApplied ? (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-1.5 leading-snug">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Suara terbaca: <strong>&ldquo;{voiceApplied}&rdquo;</strong>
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
              {aiResult && (
                <div className="flex flex-wrap items-center gap-1.5 pl-5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      aiResult.extractionSource === 'gemini'
                        ? 'bg-teal-deep text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    {aiModelLabel(aiResult)}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/90 dark:bg-dark-card text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-700">
                    {INTENT_LABELS[aiResult.intent] || 'Transaksi'}
                  </span>
                  {aiResult.reasoning && (
                    <span className="text-[10px] text-emerald-900/80 dark:text-emerald-200/80 leading-tight w-full">
                      {aiResult.reasoning}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
                {lockTransactionOnly ? (
                  <>Catat transaksi cepat lewat suara dengan <strong>Gemini AI</strong> (mis. &ldquo;beli kopi 25rb gopay&rdquo;).</>
                ) : (
                  <>Otomatis bedakan <strong>Transaksi</strong>, <strong>Kalender</strong> &amp; <strong>Maintenance</strong> dengan Gemini AI.</>
                )}
              </p>
              <button
                type="button"
                onClick={startListening}
                className="shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-teal-deep text-white flex items-center gap-1"
              >
                <Mic className="w-3 h-3" /> Bicara
              </button>
            </div>
          )}
        </div>
      )}

      {/* Destination Picker (auto-switched by Gemini Pro, hidden when locked to transactions) */}
      {!lockTransactionOnly && (
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg mb-3.5">
        {[
          { id: 'transaction', label: 'Transaksi', icon: Wallet },
          { id: 'calendar', label: 'Kalender', icon: CalendarDays },
          { id: 'maintenance', label: 'Maintenance', icon: Wrench },
        ].map((item) => {
          const Icon = item.icon;
          const active = destMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setDestMode(item.id)}
              className={`min-h-[38px] px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all ${
                active
                  ? 'bg-white dark:bg-dark-card text-teal-deep dark:text-teal-200 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
      )}

      {/* === TRANSACTION FORM === */}
      {destMode === 'transaction' && (
        <>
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
                    onChange={(e) => {
                      field.onChange(e);
                      setManualCategoryPicked(true);
                      if (txType !== 'transfer' && extractLearnKeywordClient(currentNote).length >= 2) {
                        setRememberRule(true);
                      }
                    }}
                    onBlur={field.onBlur}
                    error={errors.category?.message}
                    options={categoryOptions}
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
                name="time"
                control={control}
                render={({ field }) => (
                  <Input
                    label="Jam"
                    type="time"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                )}
              />
            </div>

            <Controller
              name="note"
              control={control}
              render={({ field }) => (
                <Input
                  label="Catatan"
                  placeholder="Mis. seblak, kopi..."
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                />
              )}
            />

            {txType === 'expense' && (
              <Controller
                name="reimburseStatus"
                control={control}
                render={({ field }) => (
                  <label className="flex items-center gap-2.5 rounded-xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 px-3 py-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={field.value === 'pending'}
                      onChange={(e) => field.onChange(e.target.checked ? 'pending' : '')}
                      className="w-4 h-4 accent-amber-500 shrink-0"
                    />
                    <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Ditalangin dulu (Harus diganti / Reimburse)
                    </span>
                  </label>
                )}
              />
            )}

            {manualCategoryPicked && txType !== 'transfer' && extractLearnKeywordClient(currentNote).length >= 2 && (
              <label className="flex items-center gap-2 rounded-xl bg-teal-soft/50 dark:bg-teal-deep/25 border border-teal-deep/15 px-3 py-2 text-[11px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberRule}
                  onChange={(e) => setRememberRule(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>
                  Ingat <strong>{currentCategory}</strong> untuk{' '}
                  <strong className="font-mono">&ldquo;{extractLearnKeywordClient(currentNote)}&rdquo;</strong>
                </span>
              </label>
            )}

            <Button
              type="submit"
              disabled={transferDisabled}
              loading={isSubmitting}
              loadingText="Menyimpan transaksi..."
              className="w-full"
            >
              {isOnline ? 'Simpan Transaksi' : 'Simpan ke Antrean Offline'}
            </Button>
          </form>
        </>
      )}

      {/* === CALENDAR FORM === */}
      {destMode === 'calendar' && (
        <form onSubmit={handleSubmitCalendar} className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
            {[
              { id: 'agenda', label: 'Agenda' },
              { id: 'todo', label: 'To-Do' },
              { id: 'belanja', label: 'Belanja' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCalSub(t.id)}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-all ${
                  calSub === t.id ? 'bg-teal-deep text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {calSub === 'agenda' && (
            <>
              <Input
                label="Judul Acara"
                value={evForm.title}
                onChange={(e) => setEvForm({ ...evForm, title: e.target.value })}
                required
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Mulai"
                  type="datetime-local"
                  value={evForm.startAt}
                  onChange={(e) => setEvForm({ ...evForm, startAt: e.target.value })}
                  required
                />
                <Input
                  label="Selesai"
                  type="datetime-local"
                  value={evForm.endAt}
                  onChange={(e) => setEvForm({ ...evForm, endAt: e.target.value })}
                />
              </div>
              <Input
                label="Lokasi"
                value={evForm.location}
                onChange={(e) => setEvForm({ ...evForm, location: e.target.value })}
              />
              <MoneyInput
                label="Budget Acara"
                value={evForm.budgetAmount}
                onChange={(v) => setEvForm({ ...evForm, budgetAmount: v })}
              />
              <Textarea
                label="Catatan"
                value={evForm.description}
                onChange={(e) => setEvForm({ ...evForm, description: e.target.value })}
              />
              <Button type="submit" loading={submittingExtra} loadingText="Menyimpan agenda..." className="w-full">
                Simpan Agenda
              </Button>
            </>
          )}

          {calSub === 'todo' && (
            <>
              <Input
                label="Tugas"
                value={taskForm.title}
                onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                required
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Penanggung Jawab"
                  value={taskForm.assigneeName}
                  onChange={(e) => setTaskForm({ ...taskForm, assigneeName: e.target.value })}
                />
                <Select
                  label="Prioritas"
                  value={taskForm.priority}
                  onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                  options={[
                    { value: 'rendah', label: 'Rendah' },
                    { value: 'sedang', label: 'Sedang' },
                    { value: 'tinggi', label: 'Tinggi' },
                  ]}
                />
              </div>
              <Input
                label="Tenggat"
                type="date"
                value={taskForm.dueDate}
                onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
              />
              <Button type="submit" loading={submittingExtra} loadingText="Menyimpan To-Do..." className="w-full">
                Simpan To-Do
              </Button>
            </>
          )}

          {calSub === 'belanja' && (
            <>
              <Input
                label="Nama Barang"
                value={shopForm.name}
                onChange={(e) => setShopForm({ ...shopForm, name: e.target.value })}
                required
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Jumlah"
                  placeholder="2 kg"
                  value={shopForm.quantity}
                  onChange={(e) => setShopForm({ ...shopForm, quantity: e.target.value })}
                />
                <Input
                  label="Kategori"
                  value={shopForm.category}
                  onChange={(e) => setShopForm({ ...shopForm, category: e.target.value })}
                />
              </div>
              <MoneyInput
                label="Estimasi Harga"
                value={shopForm.estimatedPrice}
                onChange={(v) => setShopForm({ ...shopForm, estimatedPrice: v })}
              />
              <Button type="submit" loading={submittingExtra} loadingText="Menyimpan belanja..." className="w-full">
                Simpan ke Daftar Belanja
              </Button>
            </>
          )}
        </form>
      )}

      {/* === MAINTENANCE FORM === */}
      {destMode === 'maintenance' && (
        <form onSubmit={handleSubmitMaintenance} className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
            {[
              { id: 'servis', label: 'Servis Kendaraan' },
              { id: 'rumah', label: 'Perawatan Rumah' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMaintSub(t.id)}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-all ${
                  maintSub === t.id ? 'bg-teal-deep text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {maintSub === 'servis' && (
            <>
              {vehicles.length > 0 ? (
                <Select
                  label="Kendaraan"
                  value={logForm.vehicleId}
                  onChange={(e) => setLogForm({ ...logForm, vehicleId: e.target.value })}
                  options={vehicles.map((v) => ({ value: v.id, label: v.name }))}
                />
              ) : (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-2 border border-amber-200 dark:border-amber-800">
                  Belum ada kendaraan terdaftar — riwayat tetap bisa disimpan atau tambah kendaraan dulu di menu Maintenance.
                </p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Tanggal"
                  type="date"
                  value={logForm.serviceDate}
                  onChange={(e) => setLogForm({ ...logForm, serviceDate: e.target.value })}
                />
                <Input
                  label="KM Saat Servis"
                  type="number"
                  value={logForm.odometerKm}
                  onChange={(e) => setLogForm({ ...logForm, odometerKm: parseInt(e.target.value || '0', 10) })}
                />
              </div>
              <Textarea
                label="Pekerjaan Servis"
                value={logForm.description}
                onChange={(e) => setLogForm({ ...logForm, description: e.target.value })}
                required
              />
              <Input
                label="Bengkel"
                value={logForm.workshop}
                onChange={(e) => setLogForm({ ...logForm, workshop: e.target.value })}
              />
              <MoneyInput
                label="Biaya Servis"
                value={logForm.costAmount}
                onChange={(v) => {
                  setLogForm({ ...logForm, costAmount: v });
                  if (v > 0 && !alsoRecordFinance && wallets.length > 0) {
                    setAlsoRecordFinance(true);
                  }
                }}
              />
              {logForm.costAmount > 0 && wallets.length > 0 && (
                <div className="rounded-xl bg-teal-soft/50 dark:bg-teal-deep/25 border border-teal-deep/15 p-3 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={alsoRecordFinance}
                      onChange={(e) => setAlsoRecordFinance(e.target.checked)}
                      className="w-4 h-4 accent-teal-700"
                    />
                    Sekalian catat pengeluaran ke Keuangan
                  </label>
                  {alsoRecordFinance && (
                    <Select
                      label="Bayar dari Wallet"
                      value={serviceWalletId}
                      onChange={(e) => setServiceWalletId(e.target.value)}
                      options={walletOptions}
                    />
                  )}
                </div>
              )}
              <Button type="submit" loading={submittingExtra} loadingText="Menyimpan servis..." className="w-full">
                {alsoRecordFinance && logForm.costAmount > 0
                  ? 'Simpan Servis & Pengeluaran'
                  : 'Simpan Riwayat Servis'}
              </Button>
            </>
          )}

          {maintSub === 'rumah' && (
            <>
              <Input
                label="Nama Aset / Perawatan"
                value={homeForm.name}
                onChange={(e) => setHomeForm({ ...homeForm, name: e.target.value })}
                required
              />
              <Select
                label="Kategori"
                value={homeForm.category}
                onChange={(e) => setHomeForm({ ...homeForm, category: e.target.value })}
                options={[
                  { value: 'elektronik', label: 'Elektronik' },
                  { value: 'rumah', label: 'Rumah' },
                  { value: 'perabot', label: 'Perabot' },
                ]}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Garansi Sampai"
                  type="date"
                  value={homeForm.warrantyUntil}
                  onChange={(e) => setHomeForm({ ...homeForm, warrantyUntil: e.target.value })}
                />
                <Input
                  label="Jadwal Perawatan"
                  type="date"
                  value={homeForm.nextMaintenanceDate}
                  onChange={(e) => setHomeForm({ ...homeForm, nextMaintenanceDate: e.target.value })}
                />
              </div>
              <MoneyInput
                label="Estimasi Biaya Rawat"
                value={homeForm.estimatedCost}
                onChange={(v) => setHomeForm({ ...homeForm, estimatedCost: v })}
              />
              <Textarea
                label="Catatan"
                value={homeForm.note}
                onChange={(e) => setHomeForm({ ...homeForm, note: e.target.value })}
              />
              <Button type="submit" loading={submittingExtra} loadingText="Menyimpan perawatan..." className="w-full">
                Simpan Perawatan Rumah
              </Button>
            </>
          )}
        </form>
      )}
    </BottomSheet>
  );
}
