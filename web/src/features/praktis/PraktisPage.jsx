import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Camera,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  LogOut,
  Mic,
  MicOff,
  RotateCcw,
  Search,
  Send,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { requestPushNotificationPermission } from '../../lib/firebase';
import { currentMonthKey, currentTimeKey, formatDate, formatMonthLabel, formatRupiah, todayKey } from '../../lib/format';
import { consumeSharedReceipt, extractTextWithOCR } from '../../lib/shareTarget';
import { useSmartVoice } from '../../hooks/useSmartVoice';
import { VoiceAssistPanel } from '../../components/VoiceAssistPanel';
import {
  clearChatMessages,
  getFollowUpSuggestions,
  loadChatMessages,
  saveChatMessages,
} from '../../lib/chatStorage';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { Input, MoneyInput, Select } from '../../components/FormFields';
import { WARecapPanel } from './WARecapPanel';
import { AutoCaptureCard } from './AutoCaptureCard';
import { BackupDriveCard } from './BackupDriveCard';
import { ClearTransactionsCard } from './ClearTransactionsCard';
import { AppVersionCard } from './AppVersionCard';

const TABS = [
  { id: 'ai', label: 'Chat AI' },
  { id: 'scan', label: 'Scan Struk' },
  { id: 'ekspor', label: 'Import/Ekspor' },
  { id: 'cari', label: 'Cari' },
  { id: 'sampah', label: 'Sampah' },
  { id: 'pengaturan', label: 'Pengaturan' },
];

export function PraktisPage() {
  const [params, setParams] = useSearchParams();
  const initial = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'ai';
  const [active, setActive] = useState(initial);
  const { family, familyId, user, isOnline, aiVisionEnabled, geminiModel, theme, toggleTheme, simpleMode, toggleSimpleMode, setSimpleConfigOpen, refreshMe, setAccountSheetOpen, logout, toast } = useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const switchTab = (id) => {
    setActive(id);
    setParams({ tab: id }, { replace: true });
  };

  // --- Shared Wallets ---
  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  // --- AI Chat (Persisted per family + user) ---
  const [messages, setMessages] = useState(() => loadChatMessages(familyId, user?.uid));
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [aiDraft, setAiDraft] = useState(null);
  const [aiSubTab, setAiSubTab] = useState(() => (params.get('mode') === 'wa' ? 'wa' : 'chat'));
  const [waPrefill, setWaPrefill] = useState('');
  const autoPromptSentRef = useRef('');
  const chatEndRef = useRef(null);
  const chatIdentityRef = useRef(`${familyId}:${user?.uid || ''}`);

  useEffect(() => {
    const id = `${familyId}:${user?.uid || ''}`;
    if (chatIdentityRef.current !== id) {
      chatIdentityRef.current = id;
      setMessages(loadChatMessages(familyId, user?.uid));
    }
  }, [familyId, user?.uid]);

  useEffect(() => {
    saveChatMessages(familyId, user?.uid, messages);
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, chatBusy, familyId, user?.uid]);

  const handleResetChat = () => {
    setMessages(clearChatMessages(familyId, user?.uid));
    setAiDraft(null);
    setChatInput('');
    toast('Riwayat obrolan dibersihkan.', 'info');
  };

  const followUpSuggestions = getFollowUpSuggestions(messages);

  const looksLikeWARecap = (() => {
    const lines = chatInput.split('\n').map((l) => l.trim()).filter(Boolean);
    const numLines = lines.filter((l) => /\d[\d.,]{2,}/.test(l)).length;
    return lines.length >= 2 && numLines >= 2;
  })();

  const submitChatText = useCallback(
    async (rawText) => {
      const text = String(rawText || '').trim();
      if (!text || !familyId) return;
      const history = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
      setMessages((m) => [...m, { role: 'user', text }]);
      setChatInput('');
      setChatBusy(true);
      try {
        const res = await api.post(`/families/${familyId}/ai/chat`, { message: text, history });
        setMessages((m) => [...m, { role: 'assistant', text: res.reply, model: res.model || '' }]);
        if (res.draftTransaction) {
          setAiDraft({
            ...res.draftTransaction,
            time: res.draftTransaction.time || currentTimeKey(),
          });
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        setChatBusy(false);
      }
    },
    [familyId, messages, toast]
  );

  useEffect(() => {
    const prefill = params.get('prompt');
    if (!prefill) return;
    if (autoPromptSentRef.current === prefill) return;
    const autoSend = params.get('auto') === '1';
    setActive('ai');
    setAiSubTab('chat');
    if (autoSend) {
      if (!familyId) return;
      autoPromptSentRef.current = prefill;
      setChatInput('');
      const next = new URLSearchParams(params);
      next.delete('prompt');
      next.delete('auto');
      setParams(next, { replace: true });
      submitChatText(prefill);
    } else {
      autoPromptSentRef.current = prefill;
      const next = new URLSearchParams(params);
      next.delete('prompt');
      next.delete('auto');
      setParams(next, { replace: true });
      setChatInput(prefill);
    }
  }, [params, setParams, familyId, submitChatText]);

  const chatVoice = useSmartVoice({
    familyId,
    isOnline,
    onInterim: (txt) => setChatInput(txt),
    onTranscript: (txt) => setChatInput(txt),
    toast,
  });
  const chatListening = chatVoice.isActive;

  const toggleChatVoice = () => {
    if (chatListening) {
      chatVoice.stop();
      return;
    }
    chatVoice.requestStart();
  };

  const sendChat = async (e) => {
    e.preventDefault();
    await submitChatText(chatInput);
  };

  const confirmDraft = async (draft, clearFn, { redirectToTransactions = false } = {}) => {
    const amount = Math.trunc(Number(draft.amount) || 0);
    if (amount <= 0) {
      toast('Nominal transaksi harus lebih dari 0.', 'error');
      return;
    }
    const walletId = draft.walletId || wallets[0]?.id;
    if (!walletId) {
      toast('Pilih wallet terlebih dahulu.', 'error');
      return;
    }
    if (draft.type === 'transfer' && (!draft.toWalletId || draft.toWalletId === walletId)) {
      toast('Pilih wallet tujuan yang berbeda dari wallet sumber.', 'error');
      return;
    }
    try {
      await api.post(`/families/${familyId}/transactions`, {
        type: draft.type,
        book: draft.type === 'transfer' ? 'keluarga' : draft.book || 'keluarga',
        walletId,
        toWalletId: draft.type === 'transfer' ? draft.toWalletId : '',
        category: draft.category || (draft.type === 'transfer' ? 'Transfer' : 'Belanja Bulanan'),
        allocationGroup: draft.allocationGroup || (draft.type === 'transfer' ? 'savings' : 'needs'),
        amount,
        note: (draft.note || '').trim(),
        date: draft.date || todayKey(),
        time: draft.time || currentTimeKey(),
      });
      toast('Transaksi dikonfirmasi & berhasil disimpan!', 'success');
      clearFn(null);
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactionsPage', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
      if (redirectToTransactions) {
        setScanFile(null);
        setScanHint('');
        navigate('/keuangan?tab=transaksi');
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // --- Scan Struk / Share Target Bukti Transfer m-Banking ---
  const [scanHint, setScanHint] = useState(() => params.get('shared_text') || params.get('shared_title') || '');
  const [scanFile, setScanFile] = useState(null);
  const [scanPreviewUrl, setScanPreviewUrl] = useState('');
  const [scanDraft, setScanDraft] = useState(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const sharedHandledRef = useRef(false);

  useEffect(() => {
    if (!scanFile) {
      setScanPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(scanFile);
    setScanPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [scanFile]);

  const compressReceiptIfLarge = async (file) => {
    if (!file || !file.type?.startsWith('image/') || file.size <= 2_400_000) return file;
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 1600;
          const scale = Math.min(1, maxW / (img.width || maxW));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((img.width || maxW) * scale));
          canvas.height = Math.max(1, Math.round((img.height || maxW) * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => {
              if (!blob) resolve(file);
              else resolve(new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }));
            },
            'image/jpeg',
            0.85
          );
        };
        img.onerror = () => resolve(file);
        img.src = reader.result;
      };
      reader.onerror = () => resolve(file);
      reader.readAsDataURL(file);
    });
  };

  const runScan = useCallback(
    async (fileToScan, hintToUse) => {
      if (!familyId) return;
      setScanBusy(true);
      setScanStatus('');
      try {
        let ocrText = '';
        let uploadFile = fileToScan;
        if (fileToScan && !aiVisionEnabled) {
          setScanStatus('Membaca teks bukti transfer (0%)...');
          try {
            ocrText = await extractTextWithOCR(fileToScan, (pct) => {
              setScanStatus(`Membaca teks bukti transfer (${pct}%)...`);
            });
          } catch {
            // Lanjut kirim ke server bila OCR lokal gagal
          }
        } else if (fileToScan && aiVisionEnabled) {
          setScanStatus(`Menganalisis bukti dengan ${geminiModel || 'Gemini Pro'} Vision...`);
          uploadFile = await compressReceiptIfLarge(fileToScan);
        }

        setScanStatus('Menyiapkan draf transaksi...');
        const fd = new FormData();
        if (uploadFile) fd.append('file', uploadFile);
        fd.append('textHint', hintToUse || '');
        if (ocrText) fd.append('ocrText', ocrText);

        const res = await api.upload(`/families/${familyId}/tools/scan-receipt`, fd);
        setScanDraft({
          ...res.draftTransaction,
          time: res.draftTransaction?.time || currentTimeKey(),
        });
        toast(res.message, res.draftTransaction?.amount > 0 ? 'success' : 'info');
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        setScanBusy(false);
        setScanStatus('');
      }
    },
    [familyId, aiVisionEnabled, geminiModel, toast]
  );

  // Tangkap gambar / teks yang di-share dari m-banking (Android Web Share Target)
  const isSharedRedirect = params.get('shared') === '1';
  useEffect(() => {
    if (!familyId || sharedHandledRef.current) return;
    if (!isSharedRedirect && active !== 'scan') return;

    let cancelled = false;
    (async () => {
      const shared = await consumeSharedReceipt();
      if (!shared || cancelled) return;
      sharedHandledRef.current = true;
      setActive('scan');
      const hint = [shared.title, shared.text].filter(Boolean).join(' ').trim();
      if (shared.file) setScanFile(shared.file);
      if (hint) setScanHint(hint);
      setParams({ tab: 'scan' }, { replace: true });
      await runScan(shared.file, hint);
    })();
    return () => {
      cancelled = true;
    };
  }, [familyId, isSharedRedirect, active, setParams, runScan]);

  const handleScan = async (e) => {
    e.preventDefault();
    await runScan(scanFile, scanHint);
  };

  // --- Import / Export / Sheets ---
  const [importRes, setImportRes] = useState(null);
  const [sheetsPreview, setSheetsPreview] = useState(null);
  const [pdfMonth, setPdfMonth] = useState(() => currentMonthKey());
  const [exportingPdf, setExportingPdf] = useState(false);

  const handleExportMonthlyPdf = async () => {
    if (!familyId || exportingPdf || !pdfMonth) return;
    setExportingPdf(true);
    try {
      await api.download(
        `/families/${familyId}/reports/export.pdf?month=${pdfMonth}`,
        `laporan-keuangan-${pdfMonth}.pdf`
      );
      toast(`PDF Laporan ${formatMonthLabel(pdfMonth)} diunduh`, 'success');
    } catch (err) {
      toast(err?.message || 'Gagal mengekspor PDF laporan', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.upload(`/families/${familyId}/tools/import`, fd);
      setImportRes(res);
      toast(`Impor selesai: ${res.imported} transaksi ditambahkan.`, 'success');
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const loadSheets = async () => {
    try {
      const res = await api.get(`/families/${familyId}/tools/google-sheets`);
      setSheetsPreview(res);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // --- Search ---
  const [searchQ, setSearchQ] = useState('');
  const { data: searchResults = [], isFetching: searching } = useQuery({
    queryKey: ['search', familyId, searchQ],
    queryFn: () => api.get(`/families/${familyId}/search?q=${encodeURIComponent(searchQ)}`),
    enabled: Boolean(familyId) && active === 'cari' && searchQ.trim().length > 0,
  });

  // --- Trash ---
  const { data: trash = [], isLoading: trashLoading, refetch: refetchTrash } = useQuery({
    queryKey: ['trash', familyId],
    queryFn: () => api.get(`/families/${familyId}/trash`),
    enabled: Boolean(familyId) && active === 'sampah',
  });

  const handleRestore = async (entry) => {
    try {
      await api.post(`/families/${familyId}/trash/restore`, { collection: entry.collection, id: entry.id });
      toast('Data berhasil dipulihkan!', 'success');
      refetchTrash();
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // --- Settings & PWA ---
  const [setForm, setSetForm] = useState({
    name: family?.name || '',
    timezone: family?.timezone || 'Asia/Jakarta',
    allocationNeedsPct: family?.allocationNeedsPct ?? 50,
    allocationWantsPct: family?.allocationWantsPct ?? 30,
    allocationSavingsPct: family?.allocationSavingsPct ?? 20,
  });
  const [invite, setInvite] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/families/${familyId}/settings`, {
        ...setForm,
        allocationNeedsPct: parseInt(setForm.allocationNeedsPct, 10),
        allocationWantsPct: parseInt(setForm.allocationWantsPct, 10),
        allocationSavingsPct: parseInt(setForm.allocationSavingsPct, 10),
      });
      await refreshMe();
      toast('Pengaturan keluarga disimpan!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const makeInvite = async () => {
    const inv = await api.post(`/families/${familyId}/invites`, {});
    setInvite(inv);
    toast('Kode undangan baru siap dibagikan!', 'success');
  };

  const handleInstallPWA = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleEnablePush = async () => {
    const res = await requestPushNotificationPermission();
    toast(res.reason, res.granted ? 'success' : 'info');
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Fitur Praktis</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Asisten AI, scan struk, ekspor, pencarian & pengaturan</p>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => switchTab(t.id)}
            className={`whitespace-nowrap shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-bold ${
              active === t.id
                ? 'bg-teal-deep text-white'
                : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Chat AI */}
      {active === 'ai' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
            {[
              { id: 'chat', label: 'Chat Cepat' },
              { id: 'wa', label: 'Tempel Rekap WA' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setAiSubTab(m.id)}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                  aiSubTab === m.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {aiSubTab === 'wa' ? (
            <WARecapPanel
              wallets={wallets}
              prefillText={waPrefill}
              onPrefillConsumed={() => setWaPrefill('')}
            />
          ) : (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Riwayat obrolan tersimpan di perangkat
                </span>
                {messages.length > 1 && (
                  <button
                    type="button"
                    onClick={handleResetChat}
                    className="text-[10px] font-bold text-coral hover:underline flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> Obrolan Baru
                  </button>
                )}
              </div>

              <Card className="p-4 space-y-3 max-h-[380px] overflow-y-auto">
                {messages.map((m, idx) => (
                  <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                        m.role === 'user'
                          ? 'bg-teal-deep text-white'
                          : 'bg-cream dark:bg-dark-bg text-slate-800 dark:text-slate-100 border border-slate-200/60 dark:border-dark-border'
                      }`}
                    >
                      <p>{m.text}</p>
                      {m.role === 'assistant' && m.model && (
                        <p className="text-[9px] font-bold text-teal-deep/70 dark:text-teal-300/70 mt-1.5">
                          {m.model.includes('pro')
                            ? '✨ Gemini 2.5 Pro'
                            : m.model.includes('gemini')
                              ? `✨ ${m.model}`
                              : 'Analisis Aturan'}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
                {chatBusy && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl px-3.5 py-2.5 bg-cream dark:bg-dark-bg border border-slate-200/60 dark:border-dark-border text-[11px] font-semibold text-teal-deep dark:text-teal-300 flex items-center gap-2">
                      <span>Asisten AI sedang menganalisis</span>
                      <span className="inline-flex gap-1" aria-hidden="true">
                        <span className="ayfa-dot-wave" />
                        <span className="ayfa-dot-wave" />
                        <span className="ayfa-dot-wave" />
                      </span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </Card>

              {/* Follow-up Suggestion Chips */}
              {!chatBusy && followUpSuggestions.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {followUpSuggestions.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => submitChatText(chip)}
                      className="whitespace-nowrap shrink-0 min-h-[34px] px-3 rounded-full bg-white dark:bg-dark-card border border-teal-deep/25 text-[11px] font-semibold text-teal-deep dark:text-teal-200 hover:bg-teal-soft/50 transition-colors"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}

              {looksLikeWARecap && (
                <Card className="p-3 border-coral/50 bg-coral-soft/45 dark:bg-coral/15 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-coral-dark dark:text-coral">
                    Terdeteksi rekap WA multi-baris!
                  </p>
                  <Button
                    variant="coral"
                    onClick={() => {
                      setWaPrefill(chatInput);
                      setChatInput('');
                      setAiSubTab('wa');
                    }}
                    className="text-[11px] min-h-[34px] px-3"
                  >
                    Buka di Tabel Review
                  </Button>
                </Card>
              )}

              {aiDraft && (
                <Card className="p-4 border-coral/50 bg-coral-soft/40 dark:bg-coral/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-coral-dark dark:text-coral flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4" /> Konfirmasi Draf AI (Belum Tersimpan)
                    </p>
                    <Badge tone="coral">{aiDraft.type}</Badge>
                  </div>
                  <MoneyInput label="Nominal" value={aiDraft.amount} onChange={(v) => setAiDraft({ ...aiDraft, amount: v })} />
                  <div className="grid grid-cols-2 gap-2">
                    <Input label="Tanggal" type="date" value={aiDraft.date || todayKey()} onChange={(e) => setAiDraft({ ...aiDraft, date: e.target.value })} />
                    <Input label="Jam" type="time" value={aiDraft.time || currentTimeKey()} onChange={(e) => setAiDraft({ ...aiDraft, time: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input label="Kategori" value={aiDraft.category} onChange={(e) => setAiDraft({ ...aiDraft, category: e.target.value })} />
                    <Select label="Wallet" value={aiDraft.walletId} onChange={(e) => setAiDraft({ ...aiDraft, walletId: e.target.value })} options={wallets.map((w) => ({ value: w.id, label: w.name }))} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="ghost" onClick={() => setAiDraft(null)}>Batal</Button>
                    <Button onClick={() => confirmDraft(aiDraft, setAiDraft)}>
                      <Check className="w-4 h-4" /> Konfirmasi & Simpan
                    </Button>
                  </div>
                </Card>
              )}

              {chatVoice.phase !== 'idle' && chatVoice.phase !== 'listening' && (
                <VoiceAssistPanel
                  voice={chatVoice}
                  exampleHint='Mis. "beli kopi 45rb gopay" atau "berapa uang bebas bulan ini?"'
                  compact
                />
              )}

              <form onSubmit={sendChat} className="flex gap-2">
                <button
                  type="button"
                  onClick={toggleChatVoice}
                  aria-label="Dikte suara"
                  className={`min-h-[46px] min-w-[46px] rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    chatListening
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200'
                  }`}
                >
                  {chatListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder='Mis. "beli kopi 45rb gopay"...'
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
                />
                <Button type="submit" disabled={chatBusy} className="px-4">
                  <Send className="w-4 h-4" />
                </Button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Scan Struk / Bukti Transfer */}
      {active === 'scan' && (
        <div className="space-y-3">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="w-5 h-5 text-coral" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Scan Struk / Bukti Transfer</h3>
              </div>
              <Badge tone={aiVisionEnabled ? 'teal' : 'slate'}>
                <Sparkles className="w-3 h-3 mr-1 inline" />
                {aiVisionEnabled ? `${geminiModel || 'gemini-2.5-pro'} Vision` : 'OCR Lokal'}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Unggah foto struk atau screenshot bukti transfer m-banking untuk dibaca otomatis menjadi draf transaksi. Semua draf selalu wajib kamu konfirmasi sebelum disimpan.
              <br />
              <span className="font-semibold text-teal-deep dark:text-teal-300">Android:</span> Bisa langsung tekan <strong>Bagikan (Share)</strong> dari aplikasi m-banking lalu pilih <strong>AyFa</strong>.
              <br />
              <span className="font-semibold text-teal-deep dark:text-teal-300">iPhone (iOS):</span> Safari belum mendukung menu Share untuk PWA, silakan unggah manual screenshot bukti transfer di bawah ini (OCR otomatis tetap berjalan).
            </p>
            <form onSubmit={handleScan} className="space-y-3">
              <label className="flex flex-col items-center justify-center min-h-[110px] rounded-2xl border-2 border-dashed border-slate-300 dark:border-dark-border cursor-pointer hover:border-teal-deep p-3 text-center overflow-hidden">
                {scanPreviewUrl ? (
                  <div className="w-full space-y-2">
                    <img src={scanPreviewUrl} alt="Pratinjau bukti" className="max-h-48 mx-auto rounded-xl object-contain" />
                    <span className="block text-[11px] font-semibold text-teal-deep dark:text-teal-300 truncate">{scanFile?.name}</span>
                  </div>
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-teal-deep dark:text-teal-300 mb-1" />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Pilih screenshot bukti transfer / foto struk
                    </span>
                  </>
                )}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => setScanFile(e.target.files?.[0] || null)} />
              </label>
              <Input
                label="Teks / Petunjuk Nominal (Opsional)"
                placeholder="Contoh: Transfer BCA 175rb ke Bu Siti"
                value={scanHint}
                onChange={(e) => setScanHint(e.target.value)}
              />
              <Button type="submit" disabled={scanBusy} className="w-full">
                {scanBusy ? scanStatus || 'Membaca bukti...' : 'Baca Bukti & Siapkan Draf'}
              </Button>
            </form>
          </Card>

          {scanDraft && (
            <Card className="p-4 border-coral/50 bg-coral-soft/40 dark:bg-coral/10 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-bold text-coral-dark dark:text-coral">Konfirmasi Hasil Scan (Belum Tersimpan)</p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {scanDraft.confidence && (
                    <Badge tone={scanDraft.confidence === 'high' ? 'sage' : scanDraft.confidence === 'low' ? 'rose' : 'amber'}>
                      Akurasi: {scanDraft.confidence === 'high' ? 'Tinggi' : scanDraft.confidence === 'low' ? 'Perlu Cek' : 'Sedang'}
                    </Badge>
                  )}
                  <Badge tone={scanDraft.extractionSource === 'gemini' || scanDraft.extractionSource === 'ocr' ? 'teal' : 'amber'}>
                    {scanDraft.extractionSource === 'gemini'
                      ? scanDraft.extractionModel || 'Gemini Vision'
                      : scanDraft.extractionSource === 'ocr'
                        ? 'OCR Otomatis'
                        : scanDraft.extractionSource === 'hint'
                          ? 'Dari Petunjuk'
                          : 'Isi Manual'}
                  </Badge>
                </div>
              </div>
              {scanDraft.reasoning && (
                <p className="text-[11px] text-teal-deep dark:text-teal-200 bg-teal-soft/55 dark:bg-teal-deep/30 rounded-xl px-3 py-2 leading-snug">
                  <strong>Analisis AI:</strong> {scanDraft.reasoning}
                </p>
              )}
              {Array.isArray(scanDraft.items) && scanDraft.items.length > 0 && (
                <div className="rounded-xl bg-white/85 dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border p-3 space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Rincian Item Struk ({scanDraft.items.length})
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-dark-border text-[11px]">
                    {scanDraft.items.map((it, idx) => (
                      <div key={idx} className="py-1 flex items-center justify-between gap-2">
                        <span className="truncate text-slate-700 dark:text-slate-200">
                          {it.qty > 1 ? `${it.qty}x ` : ''}{it.name}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                          {formatRupiah(it.price || 0)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-white/80 dark:bg-dark-bg">
                {[
                  { id: 'expense', label: 'Keluar' },
                  { id: 'income', label: 'Masuk' },
                  { id: 'transfer', label: 'Transfer' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setScanDraft((d) => ({
                        ...d,
                        type: t.id,
                        category: t.id === 'transfer' ? 'Transfer' : t.id === 'income' ? 'Pemasukan Lainnya' : d.category === 'Transfer' ? 'Belanja Bulanan' : d.category,
                        allocationGroup: t.id === 'transfer' ? 'savings' : d.allocationGroup || 'needs',
                        toWalletId:
                          t.id === 'transfer'
                            ? d.toWalletId && d.toWalletId !== d.walletId
                              ? d.toWalletId
                              : wallets.find((w) => w.id !== d.walletId)?.id || ''
                            : '',
                      }))
                    }
                    className={`min-h-[36px] rounded-lg text-xs font-bold ${
                      scanDraft.type === t.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <MoneyInput label="Nominal" value={scanDraft.amount} onChange={(v) => setScanDraft({ ...scanDraft, amount: v })} />
              <div className="grid grid-cols-2 gap-2">
                <Select
                  label={scanDraft.type === 'transfer' ? 'Dari Wallet' : 'Wallet'}
                  value={scanDraft.walletId}
                  onChange={(e) => setScanDraft({ ...scanDraft, walletId: e.target.value })}
                  options={wallets.map((w) => ({ value: w.id, label: w.name }))}
                />
                {scanDraft.type === 'transfer' ? (
                  <Select
                    label="Ke Wallet"
                    value={scanDraft.toWalletId || ''}
                    onChange={(e) => setScanDraft({ ...scanDraft, toWalletId: e.target.value })}
                    options={wallets.map((w) => ({ value: w.id, label: w.name }))}
                  />
                ) : (
                  <Select
                    label="Buku"
                    value={scanDraft.book || 'keluarga'}
                    onChange={(e) => setScanDraft({ ...scanDraft, book: e.target.value })}
                    options={[
                      { value: 'keluarga', label: 'Buku Keluarga' },
                      { value: 'usaha', label: 'Buku Usaha' },
                    ]}
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input label="Tanggal" type="date" value={scanDraft.date || todayKey()} onChange={(e) => setScanDraft({ ...scanDraft, date: e.target.value })} />
                <Input label="Jam" type="time" value={scanDraft.time || currentTimeKey()} onChange={(e) => setScanDraft({ ...scanDraft, time: e.target.value })} />
              </div>
              <Input label="Kategori" value={scanDraft.category} onChange={(e) => setScanDraft({ ...scanDraft, category: e.target.value })} />
              <Input label="Catatan" value={scanDraft.note} onChange={(e) => setScanDraft({ ...scanDraft, note: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => setScanDraft(null)}>Batal</Button>
                <Button onClick={() => confirmDraft(scanDraft, setScanDraft, { redirectToTransactions: true })}>
                  <Check className="w-4 h-4" /> Konfirmasi & Simpan
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Import / Export & Google Sheets */}
      {active === 'ekspor' && (
        <div className="space-y-3">
          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Download className="w-4 h-4 text-teal-deep dark:text-teal-300" /> Ekspor Laporan Keuangan
            </h3>
            <div className="p-3 rounded-xl bg-cream/70 dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border space-y-2.5">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">Laporan Bulanan PDF (Review Berdua)</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Arus kas, skor kesehatan, perbandingan buku, kategori, goal & catatan evaluasi berdua.
                </p>
              </div>
              <input
                type="month"
                value={pdfMonth}
                onChange={(e) => setPdfMonth(e.target.value)}
                aria-label="Pilih bulan laporan PDF"
                className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border text-xs font-semibold text-slate-900 dark:text-slate-100"
              />
              <Button
                onClick={handleExportMonthlyPdf}
                disabled={exportingPdf || !pdfMonth}
                className="w-full min-h-[44px]"
              >
                {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                {exportingPdf ? 'Membuat PDF...' : 'Unduh PDF Laporan Bulanan'}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Button onClick={() => api.download(`/families/${familyId}/tools/export.xlsx`, 'ayfa-keuangan.xlsx')}>
                <FileSpreadsheet className="w-4 h-4" /> Excel (.xlsx)
              </Button>
              <Button variant="soft" onClick={() => api.download(`/families/${familyId}/tools/export.csv`, 'ayfa-keuangan.csv')}>
                <Download className="w-4 h-4" /> CSV (.csv)
              </Button>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Upload className="w-4 h-4 text-coral" /> Import CSV / Excel
            </h3>
            <p className="text-xs text-slate-500">Format kolom: Tanggal, Tipe, Buku, Wallet, Kategori, Alokasi, NominalIDR, Catatan.</p>
            <label className="flex items-center justify-center min-h-[48px] rounded-xl bg-cream dark:bg-dark-bg border border-dashed border-slate-300 dark:border-dark-border cursor-pointer text-xs font-bold text-teal-deep dark:text-teal-300">
              Pilih File .csv atau .xlsx
              <input type="file" accept=".csv,.xlsx" className="hidden" onChange={handleImport} />
            </label>
            {importRes && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Berhasil impor: {importRes.imported} baris • Dilewati: {importRes.skipped}
              </p>
            )}
          </Card>

          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Sinkron Google Sheets</h3>
            <p className="text-xs text-slate-500">Siapkan payload TSV/JSON untuk ditempel ke Google Sheets atau Apps Script Webhook.</p>
            <Button variant="soft" onClick={loadSheets} className="w-full text-xs">
              Muat Data Sinkron ({sheetsPreview ? `${sheetsPreview.rowCount} baris` : 'Pratinjau'})
            </Button>
            {sheetsPreview && (
              <div className="space-y-2">
                <textarea readOnly rows={4} value={sheetsPreview.tsv} className="w-full p-2.5 rounded-xl bg-cream dark:bg-dark-bg text-[10px] font-mono border border-slate-200 dark:border-dark-border" />
                <Button
                  className="w-full text-xs"
                  onClick={() => {
                    navigator.clipboard?.writeText(sheetsPreview.tsv);
                    toast('TSV disalin! Tempel langsung di Google Sheets.', 'success');
                  }}
                >
                  <Copy className="w-4 h-4" /> Salin TSV untuk Google Sheets
                </Button>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Global Search */}
      {active === 'cari' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              autoFocus
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Cari transaksi, tagihan, goal, agenda, kendaraan..."
              className="w-full min-h-[46px] pl-10 pr-4 rounded-2xl bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
            />
          </div>
          <p className="text-[11px] text-slate-400 px-1">Catatan di Ruang Pribadi tidak pernah muncul dalam pencarian keluarga.</p>
          {searching ? (
            <Skeleton className="h-24" />
          ) : searchQ.trim() && searchResults.length === 0 ? (
            <EmptyState icon={Search} title="Tidak ditemukan" description={`Tidak ada data keluarga yang cocok dengan "${searchQ}".`} />
          ) : (
            <div className="space-y-2">
              {searchResults.map((r) => (
                <Card key={`${r.kind}-${r.id}`} onClick={() => navigate(r.route)} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Badge tone="teal">{r.kind}</Badge>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{r.title}</p>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{r.subtitle}</p>
                  </div>
                  {r.amount > 0 && <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">{formatRupiah(r.amount)}</span>}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Trash / Restore */}
      {active === 'sampah' && (
        <div className="space-y-3">
          {trashLoading ? (
            <Skeleton className="h-24" />
          ) : trash.length === 0 ? (
            <EmptyState icon={Trash2} title="Sampah bersih" description="Data yang dihapus menggunakan soft delete akan muncul di sini dan bisa dipulihkan." />
          ) : (
            trash.map((entry) => (
              <Card key={`${entry.collection}-${entry.id}`} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Badge tone="slate">{entry.collection}</Badge>
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{entry.label}</p>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Dihapus {formatDate(entry.deletedAt)} {entry.amount > 0 ? `• ${formatRupiah(entry.amount)}` : ''}
                  </p>
                </div>
                <Button variant="soft" className="text-xs px-3 py-1.5 shrink-0" onClick={() => handleRestore(entry)}>
                  <RotateCcw className="w-3.5 h-3.5" /> Pulihkan
                </Button>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Settings & PWA */}
      {active === 'pengaturan' && (
        <div className="space-y-3">
          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Ruang Keluarga & Alokasi</h3>
            <form onSubmit={saveSettings} className="space-y-3">
              <Input label="Nama Ruang Keluarga" value={setForm.name} onChange={(e) => setSetForm({ ...setForm, name: e.target.value })} />
              <Select
                label="Zona Waktu"
                value={setForm.timezone}
                onChange={(e) => setSetForm({ ...setForm, timezone: e.target.value })}
                options={[
                  { value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)' },
                  { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)' },
                  { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)' },
                ]}
              />
              <div className="grid grid-cols-3 gap-2">
                <Input label="Kebutuhan %" type="number" value={setForm.allocationNeedsPct} onChange={(e) => setSetForm({ ...setForm, allocationNeedsPct: e.target.value })} />
                <Input label="Keinginan %" type="number" value={setForm.allocationWantsPct} onChange={(e) => setSetForm({ ...setForm, allocationWantsPct: e.target.value })} />
                <Input label="Tabungan %" type="number" value={setForm.allocationSavingsPct} onChange={(e) => setSetForm({ ...setForm, allocationSavingsPct: e.target.value })} />
              </div>
              <Button type="submit" className="w-full">Simpan Pengaturan</Button>
            </form>
          </Card>

          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Undang Pasangan &amp; Anggota</h3>
              <button
                type="button"
                onClick={() => setAccountSheetOpen(true)}
                className="text-xs font-bold text-teal-deep dark:text-teal-300 flex items-center gap-1"
              >
                <Users className="w-3.5 h-3.5" /> Kelola
              </button>
            </div>
            {invite ? (
              <div className="rounded-xl bg-teal-soft dark:bg-teal-deep/40 p-3 text-center space-y-2">
                <p className="text-lg font-extrabold font-mono tracking-widest text-teal-deep dark:text-white">{invite.code}</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="coral"
                    className="text-xs"
                    onClick={async () => {
                      const link = `${window.location.origin}/?invite=${encodeURIComponent(invite.code)}`;
                      const text = `Yuk gabung ke "${family?.name || 'AyFa'}" di AyFa!\nLink: ${link}\nKode: ${invite.code}`;
                      if (navigator.share) {
                        try {
                          await navigator.share({ title: `Undangan ${family?.name || 'AyFa'}`, text, url: link });
                          return;
                        } catch (err) {
                          if (err?.name === 'AbortError') return;
                        }
                      }
                      navigator.clipboard?.writeText(text);
                      toast('Link & pesan undangan disalin!', 'success');
                    }}
                  >
                    <Share2 className="w-4 h-4" /> Bagikan Link
                  </Button>
                  <Button variant="soft" className="text-xs" onClick={() => { navigator.clipboard?.writeText(invite.code); toast('Kode disalin!', 'success'); }}>
                    <Copy className="w-4 h-4" /> Salin Kode
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="soft" onClick={makeInvite} className="text-xs">
                  <UserPlus className="w-4 h-4" /> Buat Kode
                </Button>
                <Button onClick={() => setAccountSheetOpen(true)} className="text-xs">
                  <Users className="w-4 h-4" /> Akun &amp; Anggota
                </Button>
              </div>
            )}
          </Card>

          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Tampilan & PWA</h3>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="soft" onClick={toggleTheme} className="text-xs">
                Tema: {theme === 'dark' ? 'Gelap' : 'Terang'}
              </Button>
              <Button variant="soft" onClick={toggleSimpleMode} className="text-xs">
                Simpel: {simpleMode ? 'Aktif' : 'Nonaktif'}
              </Button>
            </div>
            <Button variant="soft" onClick={() => setSimpleConfigOpen(true)} className="w-full text-xs">
              <SlidersHorizontal className="w-4 h-4" /> Atur Menu Mode Simpel
            </Button>
            {installPrompt && (
              <Button onClick={handleInstallPWA} className="w-full text-xs">
                <Smartphone className="w-4 h-4" /> Pasang Aplikasi AyFa
              </Button>
            )}
            <Button variant="soft" onClick={handleEnablePush} className="w-full text-xs">
              <Bell className="w-4 h-4" /> Aktifkan Notifikasi Push
            </Button>
            <p className="text-[11px] text-slate-500">
              Panduan pasang di iOS: buka di Safari → tombol Bagikan → <strong>Tambah ke Layar Utama</strong> agar notifikasi & mode layar penuh aktif.
            </p>
          </Card>

          <AutoCaptureCard />

          <BackupDriveCard />

          <ClearTransactionsCard />

          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{user?.displayName} ({user?.role})</p>
                <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button variant="soft" onClick={() => setAccountSheetOpen(true)} className="text-xs px-3">
                  Ganti
                </Button>
                <Button variant="danger" onClick={logout} className="text-xs px-3">
                  <LogOut className="w-4 h-4" /> Keluar
                </Button>
              </div>
            </div>
          </Card>

          <AppVersionCard />
        </div>
      )}
    </div>
  );
}
