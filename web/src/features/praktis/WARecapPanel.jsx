import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  RotateCcw,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatRupiah, todayKey } from '../../lib/format';
import { Badge, Button, Card } from '../../components/UI';

const SAMPLE_RECAP = `PENGELUARAN:
2026-12-20 Beli popok bayi M 95,000
Kopi susu & roti 42,000
Listrik PLN 350,000
Subtotal Pengeluaran 487,000

PEMASUKAN:
Honor desain 1,250,000

PIUTANG:
Talangan bensin Budi 100,000

Bayar apa ya tadi lupa`;

const TYPE_OPTIONS = [
  { value: 'expense', label: 'Keluar' },
  { value: 'income', label: 'Masuk' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'receivable', label: 'Piutang' },
  { value: 'subtotal', label: 'Subtotal' },
  { value: 'unclear', label: 'Ambigu' },
];

const TYPE_TONE = {
  income: 'sage',
  expense: 'coral',
  transfer: 'teal',
  receivable: 'amber',
  subtotal: 'slate',
  unclear: 'rose',
};

export function WARecapPanel({ wallets = [], prefillText = '', onPrefillConsumed }) {
  const { familyId, aiVisionEnabled, geminiModel, toast } = useApp();
  const queryClient = useQueryClient();

  const [rawText, setRawText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const [rows, setRows] = useState([]);
  const [defaultWalletId, setDefaultWalletId] = useState('');
  const [defaultDate, setDefaultDate] = useState(() => todayKey());

  useEffect(() => {
    if (!defaultWalletId && wallets.length > 0) {
      setDefaultWalletId(wallets[0].id);
    }
  }, [wallets, defaultWalletId]);

  useEffect(() => {
    if (prefillText) {
      setRawText(prefillText);
      onPrefillConsumed?.();
    }
  }, [prefillText, onPrefillConsumed]);

  const { data: rulesData } = useQuery({
    queryKey: ['categoryRules', familyId],
    queryFn: () => api.get(`/families/${familyId}/ai/category-rules`),
    enabled: Boolean(familyId),
  });
  const rules = rulesData && typeof rulesData === 'object' ? rulesData : {};
  const ruleEntries = Object.entries(rules);

  const handlePasteClipboard = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        setRawText(txt);
        toast('Teks rekap WA berhasil ditempel!', 'success');
      } else {
        toast('Clipboard kosong.', 'info');
      }
    } catch {
      toast('Browser menolak akses clipboard — silakan tempel manual (Ctrl+V).', 'info');
    }
  };

  const handleAnalyze = async () => {
    if (!rawText.trim()) {
      toast('Tempel teks rekap WA terlebih dahulu.', 'error');
      return;
    }
    setParsing(true);
    try {
      const res = await api.post(`/families/${familyId}/ai/wa-recap/parse`, { text: rawText });
      setResult(res);
      const nextRows = (Array.isArray(res.items) ? res.items : []).map((it) => ({
        ...it,
        walletId: defaultWalletId || wallets[0]?.id || '',
        toWalletId: wallets.find((w) => w.id !== (defaultWalletId || wallets[0]?.id))?.id || '',
        learnKeyword: it.suggestedLearnKeyword || '',
      }));
      setRows(nextRows);
      if (res.rekapDuplicate) {
        toast('Rekap ini pernah diimpor — semua baris ditandai duplikat.', 'info');
      } else {
        toast(
          res.parserSource === 'gemini'
            ? `Analisis selesai dengan ${res.model}! Periksa tabel sebelum menyimpan.`
            : 'Analisis lokal selesai! Periksa tabel sebelum menyimpan.',
          'success'
        );
      }
    } catch (err) {
      toast(err.message || 'Gagal menganalisis rekap WA.', 'error');
    } finally {
      setParsing(false);
    }
  };

  const updateRow = (idx, patch) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const selectedRows = rows.filter((r) => r.selected);
  const invalidSelected = selectedRows.filter(
    (r) => r.type === 'unclear' || r.type === 'subtotal' || (Number(r.amount) || 0) <= 0
  );

  const handleConfirmSave = async () => {
    if (selectedRows.length === 0) {
      toast('Pilih minimal 1 baris untuk disimpan.', 'error');
      return;
    }
    if (invalidSelected.length > 0) {
      toast(
        `Ada ${invalidSelected.length} baris terpilih yang masih Ambigu/Subtotal/Rp 0. Rapikan atau hapus centang dulu.`,
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      const payload = {
        recapHash: result?.recapHash || '',
        defaultWalletId: defaultWalletId || wallets[0]?.id || '',
        defaultDate: defaultDate || todayKey(),
        items: selectedRows.map((r) => ({
          index: r.index,
          date: r.date || '',
          description: (r.description || '').trim(),
          amount: Math.trunc(Number(r.amount) || 0),
          type: r.type,
          category: (r.category || '').trim(),
          originalCategory: r.originalCategory || '',
          learnKeyword:
            r.category && r.originalCategory && r.category.trim().toLowerCase() !== r.originalCategory.trim().toLowerCase()
              ? (r.learnKeyword || '').trim()
              : '',
          section: r.section || '',
          note: r.note || '',
          walletId: r.walletId || defaultWalletId || wallets[0]?.id || '',
          toWalletId: r.type === 'transfer' ? r.toWalletId || '' : '',
        })),
      };
      const res = await api.post(`/families/${familyId}/ai/wa-recap/confirm`, payload);
      const learnedCount = Object.keys(res?.learnedRules || {}).length;
      toast(
        `Tersimpan ${res.savedTransactions} transaksi & ${res.savedReceivables} piutang!${
          learnedCount > 0 ? ` (${learnedCount} aturan kategori diingat)` : ''
        }`,
        'success'
      );
      setResult(null);
      setRows([]);
      setRawText('');
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['debts', familyId] });
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
      queryClient.invalidateQueries({ queryKey: ['categoryRules', familyId] });
    } catch (err) {
      toast(err.message || 'Gagal menyimpan rekap.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRule = async (kw) => {
    try {
      await api.del(`/families/${familyId}/ai/category-rules/${encodeURIComponent(kw)}`);
      queryClient.invalidateQueries({ queryKey: ['categoryRules', familyId] });
      toast(`Aturan "${kw}" dihapus.`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleReset = () => {
    setResult(null);
    setRows([]);
  };

  return (
    <div className="space-y-3.5">
      {/* Input Card */}
      <Card className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="space-y-0.5">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-coral" /> Tempel Rekap WhatsApp
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Koma dibaca sebagai ribuan, tidak mengarang tanggal/angka, cek subtotal & duplikat otomatis.
            </p>
          </div>
          <Badge tone={aiVisionEnabled ? 'teal' : 'slate'}>
            <Sparkles className="w-3 h-3 mr-1 inline" />
            {aiVisionEnabled ? geminiModel || 'gemini-2.5-pro' : 'Parser Lokal'}
          </Badge>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={6}
          placeholder={`Tempel rekap chat WA di sini...\nContoh:\nPENGELUARAN:\n2026-12-20 Beli popok M 95,000\nKopi susu 25,000\nTotal 120,000`}
          className="w-full rounded-2xl border border-slate-200 dark:border-dark-border bg-cream/60 dark:bg-dark-bg p-3 text-xs leading-relaxed font-mono focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
        />

        <div className="flex flex-wrap gap-2">
          <Button variant="soft" onClick={handlePasteClipboard} className="text-xs min-h-[38px]">
            <ClipboardPaste className="w-3.5 h-3.5" /> Tempel Clipboard
          </Button>
          <Button variant="soft" onClick={() => setRawText(SAMPLE_RECAP)} className="text-xs min-h-[38px]">
            Contoh Rekap
          </Button>
          <Button onClick={handleAnalyze} disabled={parsing || !rawText.trim()} className="flex-1 text-xs min-h-[38px]">
            <Sparkles className="w-3.5 h-3.5" />
            {parsing ? 'Menganalisis...' : 'Analisis Rekap'}
          </Button>
        </div>
      </Card>

      {/* Analysis Warnings, Duplicate Alert & Subtotal Checks */}
      {result && (
        <div className="space-y-2.5">
          {result.rekapDuplicate && (
            <Card className="p-3.5 border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-300 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-100 leading-snug">
                {result.rekapDuplicateMessage}
              </p>
            </Card>
          )}

          {Array.isArray(result.warnings) &&
            result.warnings
              .filter((w) => w !== result.rekapDuplicateMessage)
              .map((w, i) => (
                <Card key={i} className="p-3 border-amber-300/70 bg-amber-50/75 dark:bg-amber-950/30 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-100 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </Card>
              ))}

          {/* Summary chips */}
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="sage">Masuk: {formatRupiah(result.summary?.totalIncome || 0)}</Badge>
            <Badge tone="coral">Keluar: {formatRupiah(result.summary?.totalExpense || 0)}</Badge>
            {(result.summary?.totalTransfer || 0) > 0 && (
              <Badge tone="teal">Transfer: {formatRupiah(result.summary.totalTransfer)}</Badge>
            )}
            {(result.summary?.totalReceivable || 0) > 0 && (
              <Badge tone="amber">Piutang: {formatRupiah(result.summary.totalReceivable)}</Badge>
            )}
            {(result.summary?.unclearCount || 0) > 0 && (
              <Badge tone="rose">Ambigu: {result.summary.unclearCount}</Badge>
            )}
            {(result.summary?.duplicateCount || 0) > 0 && (
              <Badge tone="rose">Duplikat: {result.summary.duplicateCount}</Badge>
            )}
          </div>

          {/* Subtotal Reconciliation */}
          {Array.isArray(result.subtotalChecks) && result.subtotalChecks.length > 0 && (
            <Card className="p-3.5 space-y-2">
              <p className="text-xs font-extrabold">Cek Kecocokan Subtotal</p>
              <div className="space-y-1.5">
                {result.subtotalChecks.map((sc, i) => (
                  <div
                    key={i}
                    className={`rounded-xl px-3 py-2 text-[11px] flex items-center justify-between gap-2 flex-wrap border ${
                      sc.matched
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-100'
                        : 'bg-rose-50/80 border-rose-200 text-rose-900 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-100'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {sc.matched ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span className="font-bold truncate">{sc.label}</span>
                    </div>
                    <span className="font-mono text-[10px]">
                      WA: {formatRupiah(sc.expectedAmount)} • Hitung: {formatRupiah(sc.calculatedAmount)}
                      {!sc.matched ? ` (selisih ${formatRupiah(sc.difference)})` : ' ✓'}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Review Controls */}
          <Card className="p-3.5 space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[10px] font-bold text-slate-500">Wallet Default</span>
                <select
                  value={defaultWalletId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setDefaultWalletId(nextId);
                    setRows((prev) => prev.map((r) => ({ ...r, walletId: r.walletId || nextId })));
                  }}
                  className="w-full min-h-[38px] px-2.5 rounded-xl bg-cream dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-bold text-slate-500">Tanggal Default (bila kosong)</span>
                <input
                  type="date"
                  value={defaultDate}
                  onChange={(e) => setDefaultDate(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-xl bg-cream dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs"
                />
              </label>
            </div>
          </Card>

          {/* Editable Review Rows */}
          <div className="space-y-2">
            {rows.map((r, idx) => {
              const categoryChanged =
                r.category &&
                r.originalCategory &&
                r.category.trim().toLowerCase() !== r.originalCategory.trim().toLowerCase();
              return (
                <Card
                  key={`${r.index}-${idx}`}
                  className={`p-3 space-y-2 ${
                    r.type === 'subtotal'
                      ? 'bg-slate-50 dark:bg-dark-bg/70 opacity-75'
                      : r.type === 'unclear'
                        ? 'border-rose-300 bg-rose-50/35 dark:bg-rose-950/20'
                        : r.possibleDuplicate
                          ? 'border-amber-300 bg-amber-50/35 dark:bg-amber-950/20'
                          : ''
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(r.selected)}
                      disabled={r.type === 'subtotal'}
                      onChange={(e) => updateRow(idx, { selected: e.target.checked })}
                      className="w-4 h-4 mt-1 accent-teal-deep shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge tone={TYPE_TONE[r.type] || 'slate'}>
                          {TYPE_OPTIONS.find((o) => o.value === r.type)?.label || r.type}
                        </Badge>
                        {r.section && <Badge tone="slate">{r.section}</Badge>}
                        {r.categoryRuleApplied && (
                          <Badge tone="sage">Aturan: "{r.categoryRuleApplied}"</Badge>
                        )}
                        {r.possibleDuplicate && (
                          <Badge tone="amber">Mungkin Duplikat</Badge>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={r.description}
                          onChange={(e) => updateRow(idx, { description: e.target.value })}
                          placeholder="Deskripsi"
                          className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs font-semibold"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            value={r.amount}
                            onChange={(e) => updateRow(idx, { amount: parseInt(e.target.value || '0', 10) })}
                            placeholder="Nominal Rp"
                            className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs font-mono font-bold"
                          />
                          <select
                            value={r.type}
                            onChange={(e) => {
                              const nextType = e.target.value;
                              updateRow(idx, {
                                type: nextType,
                                selected:
                                  nextType !== 'subtotal' && nextType !== 'unclear' && Number(r.amount) > 0
                                    ? r.selected
                                    : false,
                              });
                            }}
                            className="min-h-[36px] px-2 rounded-lg bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs"
                          >
                            {TYPE_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        <input
                          type="date"
                          value={r.date || ''}
                          onChange={(e) => updateRow(idx, { date: e.target.value })}
                          className="min-h-[34px] px-2 rounded-lg bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-[11px]"
                          title="Kosong = pakai tanggal default saat disimpan"
                        />
                        <input
                          value={r.category}
                          onChange={(e) => updateRow(idx, { category: e.target.value })}
                          placeholder="Kategori"
                          className="min-h-[34px] px-2 rounded-lg bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-[11px]"
                        />
                        {r.type !== 'receivable' && r.type !== 'subtotal' && (
                          <select
                            value={r.walletId || defaultWalletId}
                            onChange={(e) => updateRow(idx, { walletId: e.target.value })}
                            className="min-h-[34px] px-2 rounded-lg bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-[11px] col-span-2 sm:col-span-1"
                          >
                            {wallets.map((w) => (
                              <option key={w.id} value={w.id}>{w.name}</option>
                            ))}
                          </select>
                        )}
                      </div>

                      {r.type === 'transfer' && (
                        <select
                          value={r.toWalletId || ''}
                          onChange={(e) => updateRow(idx, { toWalletId: e.target.value })}
                          className="w-full min-h-[34px] px-2 rounded-lg bg-white dark:bg-dark-bg border border-teal-deep/40 text-[11px]"
                        >
                          <option value="">-- Pilih Wallet Tujuan --</option>
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>Ke: {w.name}</option>
                          ))}
                        </select>
                      )}

                      {categoryChanged && r.type !== 'subtotal' && (
                        <div className="flex items-center gap-1.5 flex-wrap rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-[10px] text-emerald-800 dark:text-emerald-200">
                          <Tag className="w-3 h-3 shrink-0" />
                          <span>Akan diingat:</span>
                          <input
                            value={r.learnKeyword}
                            onChange={(e) => updateRow(idx, { learnKeyword: e.target.value })}
                            className="w-24 px-1.5 py-0.5 rounded bg-white dark:bg-dark-bg border border-emerald-300 dark:border-emerald-700 font-bold text-[10px]"
                          />
                          <span>→ <strong>{r.category}</strong></span>
                        </div>
                      )}

                      <input
                        value={r.note || ''}
                        onChange={(e) => updateRow(idx, { note: e.target.value })}
                        placeholder="Catatan (opsional)"
                        className="w-full min-h-[32px] px-2 rounded-lg bg-cream/60 dark:bg-dark-bg/50 border border-slate-200/70 dark:border-dark-border text-[10px]"
                      />

                      {(r.duplicateReason || (r.validationNotes && r.validationNotes.length > 0)) && (
                        <div className="space-y-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                          {r.duplicateReason && <p>• {r.duplicateReason}</p>}
                          {(r.validationNotes || []).map((vn, vi) => (
                            <p key={vi}>• {vn}</p>
                          ))}
                        </div>
                      )}

                      {r.sourceLine && (
                        <p className="text-[10px] text-slate-400 font-mono truncate" title={r.sourceLine}>
                          Asli: {r.sourceLine}
                        </p>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Sticky Confirm Action Bar */}
          <Card className="p-3.5 sticky bottom-20 z-20 border-teal-deep/40 bg-white/95 dark:bg-dark-card/95 backdrop-blur flex items-center gap-2 shadow-lg">
            <Button variant="soft" onClick={handleReset} className="text-xs min-h-[42px]">
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </Button>
            <Button
              onClick={handleConfirmSave}
              disabled={saving || selectedRows.length === 0}
              className="flex-1 text-xs min-h-[42px]"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Menyimpan...' : `Konfirmasi & Simpan (${selectedRows.length} item)`}
            </Button>
          </Card>
        </div>
      )}

      {/* Learned Category Rules */}
      {ruleEntries.length > 0 && (
        <Card className="p-3.5 space-y-2">
          <p className="text-xs font-extrabold flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-teal-deep dark:text-teal-300" />
            Aturan Kategori yang Diingat ({ruleEntries.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ruleEntries.map(([kw, cat]) => (
              <span
                key={kw}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-soft/70 dark:bg-teal-deep/35 text-teal-deep dark:text-teal-100 text-[10px] font-bold"
              >
                "{kw}" → {cat}
                <button
                  type="button"
                  onClick={() => handleDeleteRule(kw)}
                  aria-label={`Hapus aturan ${kw}`}
                  className="hover:text-rose-500 ml-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
