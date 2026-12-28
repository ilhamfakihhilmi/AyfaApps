import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Calendar, CheckCircle2, FileText, HandCoins, Pencil, Sparkles, Trash2, User, Wallet } from 'lucide-react';
import { BottomSheet } from '../../../components/BottomSheet';
import { Input, MoneyInput, Select } from '../../../components/FormFields';
import { Badge, Button } from '../../../components/UI';
import { api } from '../../../lib/api';
import { formatDate, formatRupiah, formatTxTime } from '../../../lib/format';
import { categoriesForType, extractLearnKeywordClient, getCategoryVisual } from '../../../lib/txCategories';
import { normalizeReimburseStatus } from '../../../lib/reimburseUtils';
import { useApp } from '../../../app/AppContext';

export function TransactionDetailSheet({ tx, wallets = [], onClose, onDelete, onSetReimburse }) {
  const { familyId, toast } = useApp();
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [learnCategory, setLearnCategory] = useState(true);
  const [customCat, setCustomCat] = useState('');
  const [form, setForm] = useState(null);

  useEffect(() => {
    if (!tx) {
      setEditing(false);
      setForm(null);
      setCustomCat('');
      return;
    }
    setEditing(false);
    setLearnCategory(true);
    setCustomCat('');
    setForm({
      type: tx.type || 'expense',
      book: tx.book || 'keluarga',
      walletId: tx.walletId || wallets[0]?.id || '',
      toWalletId: tx.toWalletId || '',
      category: tx.category || 'Makan & Minum',
      allocationGroup: tx.allocationGroup || 'needs',
      amount: Math.trunc(Number(tx.amount || tx.amountIdr) || 0),
      date: tx.date || '',
      time: formatTxTime(tx),
      reimburseStatus: normalizeReimburseStatus(tx.reimburseStatus),
      note: tx.note || '',
    });
  }, [tx, wallets]);

  const categoryOptions = useMemo(() => {
    if (!form) return [];
    const base = categoriesForType(form.type);
    const list = [...base];
    if (form.category && !list.includes(form.category)) list.unshift(form.category);
    return list.map((c) => ({ value: c, label: c }));
  }, [form]);

  if (!tx || !form) return null;

  const isOffline = Boolean(tx._offline);
  const isIncome = tx.type === 'income';
  const isTransfer = tx.type === 'transfer';
  const visual = getCategoryVisual(tx.category, tx.type);
  const Icon = visual.icon;
  const amountVal = tx.amountIdr || tx.amount || 0;
  const txTime = formatTxTime(tx);
  const finalCategory = customCat.trim() || form.category;
  const categoryChanged =
    form.type !== 'transfer' &&
    finalCategory.trim().toLowerCase() !== String(tx.category || '').trim().toLowerCase();
  const learnKw = extractLearnKeywordClient(form.note || tx.note);

  const handleSave = async (e) => {
    e.preventDefault();
    if (form.amount <= 0) {
      toast('Nominal harus lebih dari 0.', 'error');
      return;
    }
    if (form.type === 'transfer' && (!form.toWalletId || form.toWalletId === form.walletId)) {
      toast('Wallet tujuan harus berbeda dari wallet sumber.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.put(`/families/${familyId}/transactions/${tx.id}`, {
        ...form,
        category: finalCategory,
        learnCategory: Boolean(categoryChanged && learnCategory && learnKw.length >= 2),
        learnKeyword: learnKw,
      });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactionsPage', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
      queryClient.invalidateQueries({ queryKey: ['categoryRules', familyId] });
      toast(
        categoryChanged && learnCategory && learnKw.length >= 2
          ? `Transaksi diperbarui & kategori "${learnKw}" diingat!`
          : 'Transaksi berhasil diperbarui!',
        'success'
      );
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={Boolean(tx)}
      onClose={onClose}
      title={editing ? 'Edit Transaksi' : 'Detail Transaksi'}
    >
      {!editing ? (
        <div className="space-y-4">
          {/* Header summary */}
          <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-cream dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border">
            <span className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${visual.bg} ${visual.text}`}>
              <Icon className="w-6 h-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                {(tx.note || '').trim() || tx.category}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <Badge tone="teal">{tx.category}</Badge>
                <Badge tone={tx.book === 'usaha' ? 'amber' : 'slate'}>
                  {tx.book === 'usaha' ? 'Buku Usaha' : 'Buku Keluarga'}
                </Badge>
                {normalizeReimburseStatus(tx.reimburseStatus) === 'pending' && (
                  <Badge tone="amber">
                    <HandCoins className="w-3 h-3" /> Harus Diganti
                  </Badge>
                )}
                {normalizeReimburseStatus(tx.reimburseStatus) === 'reimbursed' && (
                  <Badge tone="sage">
                    <CheckCircle2 className="w-3 h-3" /> Sudah Diganti
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {/* Nominal */}
          <div className="text-center py-1">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {isIncome ? 'Pemasukan' : isTransfer ? 'Transfer Internal' : 'Pengeluaran'}
            </p>
            <p
              className={`text-2xl font-extrabold tabular-nums mt-0.5 ${
                isIncome
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : isTransfer
                    ? 'text-teal-deep dark:text-teal-200'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {isIncome ? '+' : isTransfer ? '' : '-'}
              {formatRupiah(amountVal)}
            </p>
          </div>

          {/* Metadata rows */}
          <div className="rounded-2xl border border-slate-200/70 dark:border-dark-border divide-y divide-slate-100 dark:divide-dark-border overflow-hidden text-xs">
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-slate-500 flex items-center gap-1.5">
                {isTransfer ? <ArrowLeftRight className="w-3.5 h-3.5" /> : <Wallet className="w-3.5 h-3.5" />}
                Wallet
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-100">
                {isTransfer ? `${tx.walletName} → ${tx.toWalletName}` : tx.walletName}
              </span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Tanggal &amp; Jam
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                {formatDate(tx.date)}{txTime ? ` • ${txTime}` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-slate-500 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" /> Pencatat
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-100">{tx.createdByName || '-'}</span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-slate-500 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Catatan
              </span>
              <span className="font-semibold text-slate-700 dark:text-slate-200 text-right max-w-[200px] truncate">
                {tx.note || 'Tidak ada catatan'}
              </span>
            </div>
          </div>

          {/* Teks Asli (suara / WA / struk) */}
          {(tx.rawText || tx.receiptRef) && (
            <div className="rounded-2xl bg-teal-soft/45 dark:bg-teal-deep/25 border border-teal-deep/15 p-3 space-y-1">
              <p className="text-[10px] font-bold text-teal-deep dark:text-teal-200 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Teks Asli Pencatatan
              </p>
              <p className="text-xs text-slate-700 dark:text-slate-200 italic leading-relaxed break-words">
                &ldquo;{tx.rawText || tx.receiptRef}&rdquo;
              </p>
            </div>
          )}

          {!isOffline && onSetReimburse && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Status Talangan / Reimburse</p>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
                {[
                  { id: '', label: 'Normal', activeClass: 'bg-teal-deep text-white shadow-sm' },
                  { id: 'pending', label: 'Harus Diganti', activeClass: 'bg-amber-500 text-white shadow-sm' },
                  { id: 'reimbursed', label: 'Sudah Diganti', activeClass: 'bg-emerald-600 text-white shadow-sm' },
                ].map((opt) => {
                  const cur = normalizeReimburseStatus(tx.reimburseStatus);
                  const active = cur === opt.id;
                  return (
                    <button
                      key={opt.id || 'normal'}
                      type="button"
                      onClick={() => onSetReimburse(tx, opt.id)}
                      className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-bold transition-all ${
                        active ? opt.activeClass : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-dark-card'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isOffline ? (
            <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 rounded-xl p-3 border border-amber-200 dark:border-amber-800">
              Transaksi ini masih berada di antrean offline dan akan otomatis tersinkron saat koneksi kembali.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                type="button"
                variant="danger"
                onClick={async () => {
                  const deleted = await onDelete?.(tx);
                  if (deleted) onClose();
                }}
              >
                <Trash2 className="w-4 h-4" /> Hapus
              </Button>
              <Button type="button" onClick={() => setEditing(true)}>
                <Pencil className="w-4 h-4" /> Edit
              </Button>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
            {[
              { id: 'expense', label: 'Keluar' },
              { id: 'income', label: 'Masuk' },
              { id: 'transfer', label: 'Transfer' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  const nextCats = categoriesForType(t.id);
                  setForm((f) => ({
                    ...f,
                    type: t.id,
                    category: nextCats.includes(f.category) ? f.category : nextCats[0],
                    allocationGroup: t.id === 'transfer' ? 'savings' : f.allocationGroup,
                  }));
                }}
                className={`min-h-[40px] rounded-lg text-xs font-bold transition-all ${
                  form.type === t.id ? 'bg-teal-deep text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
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

          <div className="grid grid-cols-2 gap-3">
            <Select
              label={form.type === 'transfer' ? 'Dari Wallet' : 'Wallet'}
              value={form.walletId}
              onChange={(e) => setForm((f) => ({ ...f, walletId: e.target.value }))}
              options={wallets.map((w) => ({ value: w.id, label: w.name }))}
            />
            {form.type === 'transfer' ? (
              <Select
                label="Ke Wallet"
                value={form.toWalletId}
                onChange={(e) => setForm((f) => ({ ...f, toWalletId: e.target.value }))}
                options={wallets.map((w) => ({ value: w.id, label: w.name }))}
              />
            ) : (
              <Select
                label="Buku"
                value={form.book}
                onChange={(e) => setForm((f) => ({ ...f, book: e.target.value }))}
                options={[
                  { value: 'keluarga', label: 'Buku Keluarga' },
                  { value: 'usaha', label: 'Buku Usaha' },
                ]}
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Kategori"
              value={form.category}
              onChange={(e) => {
                setCustomCat('');
                setForm((f) => ({ ...f, category: e.target.value }));
              }}
              options={categoryOptions}
            />
            <Input
              label="Atau Kategori Baru"
              placeholder="Mis. Jajan Berdua"
              value={customCat}
              onChange={(e) => setCustomCat(e.target.value)}
            />
          </div>

          {categoryChanged && learnKw.length >= 2 && (
            <label className="flex items-start gap-2 rounded-xl bg-teal-soft/60 dark:bg-teal-deep/30 border border-teal-deep/20 p-2.5 text-xs text-slate-800 dark:text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={learnCategory}
                onChange={(e) => setLearnCategory(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-teal-700"
              />
              <span>
                Ingat kategori <strong>{finalCategory}</strong> untuk kata{' '}
                <strong className="font-mono">&ldquo;{learnKw}&rdquo;</strong> pada transaksi berikutnya
              </span>
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Tanggal"
              type="date"
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              required
            />
            <Input
              label="Jam"
              type="time"
              value={form.time}
              onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))}
            />
          </div>

          <Select
            label="Kelompok 50/30/20"
            value={form.allocationGroup}
            onChange={(e) => setForm((f) => ({ ...f, allocationGroup: e.target.value }))}
            options={[
              { value: 'needs', label: 'Kebutuhan (50%)' },
              { value: 'wants', label: 'Keinginan (30%)' },
              { value: 'savings', label: 'Tabungan (20%)' },
            ]}
          />

          <Select
            label="Status Talangan / Reimburse"
            value={form.reimburseStatus || ''}
            onChange={(e) => setForm((f) => ({ ...f, reimburseStatus: e.target.value }))}
            options={[
              { value: '', label: 'Normal (Bukan Talangan)' },
              { value: 'pending', label: 'Ditalangin — Harus Diganti' },
              { value: 'reimbursed', label: 'Sudah Diganti (Lunas)' },
            ]}
          />

          <Input
            label="Catatan / Merchant"
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
          />

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Button type="button" variant="soft" onClick={() => setEditing(false)}>
              Batal
            </Button>
            <Button type="submit" loading={saving} loadingText="Menyimpan...">
              Simpan Perubahan
            </Button>
          </div>
        </form>
      )}
    </BottomSheet>
  );
}
