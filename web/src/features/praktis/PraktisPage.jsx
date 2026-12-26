import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Camera,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  LogOut,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { requestPushNotificationPermission } from '../../lib/firebase';
import { formatDate, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { Input, MoneyInput, Select } from '../../components/FormFields';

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
  const { family, familyId, user, theme, toggleTheme, simpleMode, toggleSimpleMode, refreshMe, logout, toast } = useApp();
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

  // --- AI Chat ---
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Halo! Tanyakan ringkasan seperti "berapa uang bebas bulan ini?" atau tulis transaksi seperti "beli kopi 45rb gopay". Semua draf wajib kamu konfirmasi dulu sebelum disimpan.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [aiDraft, setAiDraft] = useState(null);

  const sendChat = async (e) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    setMessages((m) => [...m, { role: 'user', text }]);
    setChatInput('');
    setChatBusy(true);
    try {
      const res = await api.post(`/families/${familyId}/ai/chat`, { message: text });
      setMessages((m) => [...m, { role: 'assistant', text: res.reply }]);
      if (res.draftTransaction) setAiDraft(res.draftTransaction);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setChatBusy(false);
    }
  };

  const confirmDraft = async (draft, clearFn) => {
    try {
      await api.post(`/families/${familyId}/transactions`, {
        type: draft.type,
        book: draft.book,
        walletId: draft.walletId || wallets[0]?.id,
        toWalletId: draft.toWalletId || '',
        category: draft.category,
        allocationGroup: draft.allocationGroup,
        amount: draft.amount,
        note: draft.note,
        date: draft.date,
      });
      toast('Transaksi dikonfirmasi & berhasil disimpan!', 'success');
      clearFn(null);
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // --- Scan Struk (supports Web Share Target query params) ---
  const [scanHint, setScanHint] = useState(() => params.get('shared_text') || params.get('shared_title') || '');
  const [scanFile, setScanFile] = useState(null);
  const [scanDraft, setScanDraft] = useState(null);
  const [scanBusy, setScanBusy] = useState(false);

  const handleScan = async (e) => {
    e.preventDefault();
    setScanBusy(true);
    try {
      const fd = new FormData();
      if (scanFile) fd.append('file', scanFile);
      fd.append('textHint', scanHint);
      const res = await api.upload(`/families/${familyId}/tools/scan-receipt`, fd);
      setScanDraft(res.draftTransaction);
      toast(res.message, 'info');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setScanBusy(false);
    }
  };

  // --- Import / Export / Sheets ---
  const [importRes, setImportRes] = useState(null);
  const [sheetsPreview, setSheetsPreview] = useState(null);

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
                  {m.text}
                </div>
              </div>
            ))}
          </Card>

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

          <form onSubmit={sendChat} className="flex gap-2">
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
        </div>
      )}

      {/* Scan Struk */}
      {active === 'scan' && (
        <div className="space-y-3">
          <Card className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Camera className="w-5 h-5 text-coral" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Scan Struk Belanja</h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Unggah foto struk untuk menyiapkan draf transaksi otomatis. Hasil scan selalu wajib kamu konfirmasi sebelum disimpan.
              <br />
              <span className="font-semibold text-teal-deep dark:text-teal-300">Catatan iOS:</span> Gunakan unggah manual foto struk di bawah ini (Web Share Target tidak didukung penuh di Safari iOS).
            </p>
            <form onSubmit={handleScan} className="space-y-3">
              <label className="flex flex-col items-center justify-center min-h-[100px] rounded-2xl border-2 border-dashed border-slate-300 dark:border-dark-border cursor-pointer hover:border-teal-deep p-4 text-center">
                <Upload className="w-6 h-6 text-teal-deep dark:text-teal-300 mb-1" />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {scanFile ? scanFile.name : 'Pilih foto struk / ambil dari kamera'}
                </span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => setScanFile(e.target.files?.[0] || null)} />
              </label>
              <Input
                label="Teks / Petunjuk Nominal (Opsional)"
                placeholder="Contoh: Indomaret 125rb"
                value={scanHint}
                onChange={(e) => setScanHint(e.target.value)}
              />
              <Button type="submit" disabled={scanBusy} className="w-full">
                {scanBusy ? 'Membaca struk...' : 'Baca Struk & Siapkan Draf'}
              </Button>
            </form>
          </Card>

          {scanDraft && (
            <Card className="p-4 border-coral/50 bg-coral-soft/40 dark:bg-coral/10 space-y-3">
              <p className="text-xs font-bold text-coral-dark dark:text-coral">Konfirmasi Hasil Scan (Belum Tersimpan)</p>
              <MoneyInput label="Nominal" value={scanDraft.amount} onChange={(v) => setScanDraft({ ...scanDraft, amount: v })} />
              <div className="grid grid-cols-2 gap-2">
                <Input label="Kategori" value={scanDraft.category} onChange={(e) => setScanDraft({ ...scanDraft, category: e.target.value })} />
                <Select label="Wallet" value={scanDraft.walletId} onChange={(e) => setScanDraft({ ...scanDraft, walletId: e.target.value })} options={wallets.map((w) => ({ value: w.id, label: w.name }))} />
              </div>
              <Input label="Catatan" value={scanDraft.note} onChange={(e) => setScanDraft({ ...scanDraft, note: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => setScanDraft(null)}>Batal</Button>
                <Button onClick={() => confirmDraft(scanDraft, setScanDraft)}>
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
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Undang Pasangan</h3>
            {invite ? (
              <div className="rounded-xl bg-teal-soft dark:bg-teal-deep/40 p-3 text-center space-y-2">
                <p className="text-lg font-extrabold tracking-widest text-teal-deep dark:text-white">{invite.code}</p>
                <Button variant="soft" className="w-full text-xs" onClick={() => { navigator.clipboard?.writeText(invite.code); toast('Kode disalin!', 'success'); }}>
                  <Copy className="w-4 h-4" /> Salin Kode
                </Button>
              </div>
            ) : (
              <Button variant="soft" onClick={makeInvite} className="w-full text-xs">
                <UserPlus className="w-4 h-4" /> Buat Kode Undangan
              </Button>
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

          <Card className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{user?.displayName} ({user?.role})</p>
              <p className="text-[11px] text-slate-500">{user?.email}</p>
            </div>
            <Button variant="danger" onClick={logout} className="text-xs px-3">
              <LogOut className="w-4 h-4" /> Keluar
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}
