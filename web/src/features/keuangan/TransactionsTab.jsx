import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeftRight,
  CheckCircle2,
  HandCoins,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatRupiah } from '../../lib/format';
import { getOfflineQueue } from '../../lib/offlineQueue';
import { currentMonthInTz } from '../../lib/txCategories';
import { getReimburseMeta, shouldShowReimburseRecap } from '../../lib/reimburseUtils';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { MonthSummary } from './components/MonthSummary';
import { FilterSheet } from './components/FilterSheet';
import { TransactionGroup } from './components/TransactionGroup';
import { TransactionDetailSheet } from './components/TransactionDetailSheet';

const EMPTY_FILTERS = {
  type: 'all',
  book: 'all',
  reimburse: 'all',
  category: '',
  walletId: '',
  createdBy: '',
};

const REIMBURSE_LABELS = {
  any: 'Semua Talangan',
  pending: 'Harus Diganti',
  reimbursed: 'Sudah Diganti',
  none: 'Bukan Talangan',
};

const TYPE_LABELS = {
  expense: 'Keluar',
  income: 'Masuk',
  transfer: 'Transfer',
};

const BOOK_LABELS = {
  keluarga: 'Buku Keluarga',
  usaha: 'Buku Usaha',
};

export function TransactionsTab({ compactHeader = false }) {
  const { familyId, family, toast, confirm, offlineCount, openQuickAdd } = useApp();
  const queryClient = useQueryClient();

  const familyTz = family?.timezone || 'Asia/Jakarta';
  const [month, setMonth] = useState(() => currentMonthInTz(familyTz));
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [searchRaw, setSearchRaw] = useState('');
  const [searchDebounced, setSearchDebounced] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);
  const [undoSnack, setUndoSnack] = useState(null); // { id, label }
  const undoTimerRef = useRef(null);
  const sentinelRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(searchRaw.trim()), 250);
    return () => clearTimeout(t);
  }, [searchRaw]);

  useEffect(() => () => clearTimeout(undoTimerRef.current), []);

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  const { data: familyInfo } = useQuery({
    queryKey: ['familyMeta', familyId],
    queryFn: () => api.get(`/families/${familyId}`),
    enabled: Boolean(familyId),
    staleTime: 60 * 1000,
  });

  const members = Array.isArray(familyInfo?.members) ? familyInfo.members : [];

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['transactionsPage', familyId, month, filters, searchDebounced],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const sp = new URLSearchParams({
        paginated: 'true',
        month,
        limit: '25',
      });
      if (filters.book && filters.book !== 'all') sp.set('book', filters.book);
      if (filters.type && filters.type !== 'all') sp.set('type', filters.type);
      if (filters.reimburse && filters.reimburse !== 'all') sp.set('reimburse', filters.reimburse);
      if (filters.category) sp.set('category', filters.category);
      if (filters.walletId) sp.set('walletId', filters.walletId);
      if (filters.createdBy) sp.set('createdBy', filters.createdBy);
      if (searchDebounced) sp.set('q', searchDebounced);
      if (pageParam) sp.set('cursor', pageParam);
      return api.get(`/families/${familyId}/transactions?${sp.toString()}`);
    },
    getNextPageParam: (lastPage) => (lastPage?.hasMore ? lastPage.nextCursor : undefined),
    enabled: Boolean(familyId),
  });

  // Infinite scroll sentinel via IntersectionObserver
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return undefined;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { rootMargin: '240px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const firstPage = data?.pages?.[0];
  const summary = firstPage?.summary || {
    totalIncome: 0,
    totalExpense: 0,
    netCashflow: 0,
    transferTotal: 0,
    transferCount: 0,
    reimbursePendingTotal: 0,
    reimbursePendingCount: 0,
    reimburseDoneTotal: 0,
    reimburseDoneCount: 0,
  };
  const reimbursePendingTotal = summary.reimbursePendingTotal || 0;
  const reimbursePendingCount = summary.reimbursePendingCount || 0;
  const reimburseDoneTotal = summary.reimburseDoneTotal || 0;
  const reimburseDoneCount = summary.reimburseDoneCount || 0;
  const reimburseGrandTotal = reimbursePendingTotal + reimburseDoneTotal;
  const reimburseDonePct =
    reimburseGrandTotal > 0 ? Math.min(100, Math.round((reimburseDoneTotal / reimburseGrandTotal) * 100)) : 0;
  const showReimburseCard =
    !isLoading &&
    !isError &&
    shouldShowReimburseRecap({ pendingCount: reimbursePendingCount, activeFilter: filters.reimburse });
  const dailyTotals = firstPage?.dailyTotals || {};
  const availableCategories = Array.isArray(firstPage?.availableCategories) ? firstPage.availableCategories : [];
  const totalCount = firstPage?.totalCount ?? 0;
  const activeTimezone = firstPage?.timezone || familyTz;

  const loadedTxs = useMemo(() => {
    const list = [];
    const seen = new Set();
    for (const page of data?.pages || []) {
      for (const tx of page?.items || []) {
        if (!seen.has(tx.id)) {
          seen.add(tx.id);
          list.push(tx);
        }
      }
    }
    return list;
  }, [data]);

  const offlineItems = useMemo(() => {
    if (offlineCount <= 0) return [];
    const wMap = new Map(wallets.map((w) => [w.id, w.name]));
    return getOfflineQueue()
      .filter((it) => !month || (it.date || '').startsWith(month))
      .map((it) => ({
        ...it,
        id: it.clientTxId,
        _offline: true,
        amountIdr: it.amount,
        walletName: wMap.get(it.walletId) || 'Wallet',
        toWalletName: it.toWalletId ? wMap.get(it.toWalletId) || 'Tujuan' : '',
        createdByName: 'Offline',
      }));
  }, [offlineCount, wallets, month]);

  const grouped = useMemo(() => {
    const map = new Map();
    const push = (tx) => {
      const d = (tx.date || '').slice(0, 10) || 'Tanpa Tanggal';
      if (!map.has(d)) map.set(d, []);
      map.get(d).push(tx);
    };
    offlineItems.forEach(push);
    loadedTxs.forEach(push);
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [offlineItems, loadedTxs]);

  const activeChips = useMemo(() => {
    const chips = [];
    if (filters.type !== 'all') {
      chips.push({ key: 'type', label: TYPE_LABELS[filters.type] || filters.type });
    }
    if (filters.book !== 'all') {
      chips.push({ key: 'book', label: BOOK_LABELS[filters.book] || filters.book });
    }
    if (filters.reimburse && filters.reimburse !== 'all') {
      chips.push({ key: 'reimburse', label: REIMBURSE_LABELS[filters.reimburse] || filters.reimburse });
    }
    if (filters.category) {
      chips.push({ key: 'category', label: filters.category });
    }
    if (filters.walletId) {
      const w = wallets.find((it) => it.id === filters.walletId);
      chips.push({ key: 'walletId', label: w?.name || 'Wallet' });
    }
    if (filters.createdBy) {
      const m = members.find((it) => it.uid === filters.createdBy);
      chips.push({ key: 'createdBy', label: m?.displayName || 'Pencatat' });
    }
    return chips;
  }, [filters, wallets, members]);

  const removeChip = (key) => {
    setFilters((prev) => ({
      ...prev,
      [key]: key === 'type' || key === 'book' || key === 'reimburse' ? 'all' : '',
    }));
  };

  const resetAllFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSearchRaw('');
    setSearchDebounced('');
  };

  const invalidateFinance = () => {
    queryClient.invalidateQueries({ queryKey: ['transactionsPage', familyId] });
    queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
    queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
    queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
  };

  const handleSetReimburse = async (tx, nextStatus) => {
    if (!tx?.id || tx._offline) return;
    const isLastPendingSettled =
      tx.reimburseStatus === 'pending' && nextStatus === 'reimbursed' && reimbursePendingCount <= 1;
    try {
      const updated = await api.patch(`/families/${familyId}/transactions/${tx.id}/reimburse`, {
        reimburseStatus: nextStatus,
      });
      if (selectedTx?.id === tx.id) {
        setSelectedTx((prev) => (prev ? { ...prev, ...updated } : prev));
      }
      if (isLastPendingSettled && filters.reimburse === 'pending') {
        setFilters((prev) => ({ ...prev, reimburse: 'all' }));
      }
      queryClient.invalidateQueries({ queryKey: ['transactionsPage', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      const meta = getReimburseMeta(nextStatus);
      toast(
        isLastPendingSettled ? 'Semua talangan bulan ini sudah diganti!' : meta.toastMessage,
        nextStatus === 'reimbursed' ? 'success' : 'info'
      );
    } catch (err) {
      toast(err.message || 'Gagal memperbarui status talangan.', 'error');
    }
  };

  const handleSoftDelete = async (tx) => {
    if (!tx?.id || tx._offline) return false;
    const label = (tx.note || '').trim() || tx.category || 'Transaksi';
    const typeLabel = tx.type === 'income' ? 'Pemasukan' : tx.type === 'transfer' ? 'Transfer' : 'Pengeluaran';
    const amountLabel = formatRupiah(tx.amountIdr || tx.amount || 0);
    const ok = await confirm({
      title: 'Hapus Transaksi?',
      message: `${typeLabel} "${label}" sebesar ${amountLabel} akan dipindahkan ke tab Sampah. Saldo wallet akan disesuaikan otomatis dan transaksi masih bisa dipulihkan.`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
    });
    if (!ok) return false;
    try {
      await api.del(`/families/${familyId}/transactions/${tx.id}`);
      invalidateFinance();

      clearTimeout(undoTimerRef.current);
      setUndoSnack({ id: tx.id, label });
      undoTimerRef.current = setTimeout(() => {
        setUndoSnack(null);
      }, 6500);
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    }
  };

  const handleUndoDelete = async () => {
    if (!undoSnack?.id) return;
    const id = undoSnack.id;
    clearTimeout(undoTimerRef.current);
    setUndoSnack(null);
    try {
      await api.post(`/families/${familyId}/trash/restore`, {
        collection: 'transactions',
        id,
      });
      invalidateFinance();
      toast('Transaksi berhasil dipulihkan!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const hasFilterOrSearch = activeChips.length > 0 || Boolean(searchDebounced);

  return (
    <div className="space-y-3.5 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      {/* 3. Month Selector & Summary Card */}
      <MonthSummary
        month={month}
        timezone={activeTimezone}
        summary={summary}
        isLoading={isLoading}
        onChangeMonth={setMonth}
      />

      {/* Reimburse / Talangan Compact Banner (auto-hides once all reimbursed) */}
      <AnimatePresence initial={false}>
        {showReimburseCard && (
          <motion.section
            key="reimburse-recap"
            initial={{ opacity: 0, height: 0, y: -6 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            aria-label="Kalkulasi transaksi talangan"
            className="overflow-hidden"
          >
            <div
              className={`rounded-2xl border shadow-soft px-3.5 py-3 space-y-2.5 ${
                reimbursePendingCount > 0
                  ? 'bg-amber-50/75 dark:bg-amber-950/25 border-amber-200/80 dark:border-amber-800/50'
                  : 'bg-emerald-50/75 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-800/50'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      reimbursePendingCount > 0
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                    aria-hidden="true"
                  >
                    {reimbursePendingCount > 0 ? (
                      <HandCoins className="w-5 h-5" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-[11px] font-bold truncate ${
                        reimbursePendingCount > 0
                          ? 'text-amber-900 dark:text-amber-200'
                          : 'text-emerald-900 dark:text-emerald-200'
                      }`}
                    >
                      {reimbursePendingCount > 0
                        ? `Perlu Dirembes • ${reimbursePendingCount} item`
                        : `Sudah Diganti • ${reimburseDoneCount} item`}
                    </p>
                    <p className="text-[15px] font-extrabold text-slate-900 dark:text-slate-100 tabular-nums leading-tight mt-0.5 truncate">
                      {formatRupiah(reimbursePendingCount > 0 ? reimbursePendingTotal : reimburseDoneTotal)}
                    </p>
                  </div>
                </div>

                {reimbursePendingCount > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({
                        ...prev,
                        reimburse: prev.reimburse === 'pending' ? 'all' : 'pending',
                      }))
                    }
                    aria-pressed={filters.reimburse === 'pending'}
                    className={`shrink-0 min-h-[40px] px-3.5 rounded-xl text-[11px] font-bold transition-all active:scale-95 ${
                      filters.reimburse === 'pending'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : 'bg-white dark:bg-dark-card text-amber-900 dark:text-amber-200 border border-amber-300/80 dark:border-amber-700/70'
                    }`}
                  >
                    {filters.reimburse === 'pending' ? 'Semua' : 'Filter'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, reimburse: 'all' }))}
                    className="shrink-0 min-h-[40px] px-3.5 rounded-xl text-[11px] font-bold bg-white dark:bg-dark-card text-emerald-800 dark:text-emerald-200 border border-emerald-300/80 dark:border-emerald-700/70 active:scale-95 transition-all"
                  >
                    Semua
                  </button>
                )}
              </div>

              {reimbursePendingCount > 0 && reimburseDoneCount > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-amber-200/60 dark:border-amber-800/40">
                  <div className="h-1.5 w-full rounded-full bg-amber-200/70 dark:bg-amber-900/50 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${reimburseDonePct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          reimburse: prev.reimburse === 'reimbursed' ? 'all' : 'reimbursed',
                        }))
                      }
                      className="text-emerald-800 dark:text-emerald-300 hover:underline truncate"
                    >
                      Diganti {formatRupiah(reimburseDoneTotal)} ({reimburseDoneCount})
                    </button>
                    <span className="text-slate-600 dark:text-slate-300 shrink-0">
                      Total {formatRupiah(reimburseGrandTotal)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* 4. Search, Filter Button & Active Filter Chips */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchRaw}
              onChange={(e) => setSearchRaw(e.target.value)}
              placeholder="Cari catatan, kategori, wallet..."
              aria-label="Cari transaksi"
              className="w-full min-h-[44px] pl-10 pr-9 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
            />
            {searchRaw && (
              <button
                type="button"
                onClick={() => setSearchRaw('')}
                aria-label="Bersihkan pencarian"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            aria-label={`Buka filter${activeChips.length ? ` (${activeChips.length} aktif)` : ''}`}
            className={`relative shrink-0 min-h-[44px] px-3.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 ${
              activeChips.length > 0
                ? 'bg-teal-deep text-white border-teal-deep shadow-sm'
                : 'bg-white dark:bg-dark-card text-slate-700 dark:text-slate-200 border-slate-200/70 dark:border-dark-border hover:border-teal-deep/40'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span>Filter</span>
            {activeChips.length > 0 && (
              <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-coral text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                {activeChips.length}
              </span>
            )}
          </button>
        </div>

        {/* Active Filter Chips */}
        {activeChips.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => removeChip(chip.key)}
                aria-label={`Hapus filter ${chip.label}`}
                className="whitespace-nowrap shrink-0 min-h-[34px] px-2.5 rounded-full bg-teal-soft dark:bg-teal-deep/45 text-teal-deep dark:text-teal-100 text-[11px] font-bold flex items-center gap-1 border border-teal-deep/15"
              >
                <span>{chip.label}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
            <button
              type="button"
              onClick={resetAllFilters}
              className="whitespace-nowrap shrink-0 min-h-[34px] px-2.5 rounded-full text-coral-dark dark:text-coral text-[11px] font-bold hover:underline"
            >
              Reset semua
            </button>
          </div>
        )}
      </div>

      {/* Offline Queue Banner */}
      {offlineItems.length > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span className="font-semibold">
            {offlineItems.length} transaksi offline belum tersinkron — tampil sementara di daftar.
          </span>
        </div>
      )}

      {/* Result Count Hint */}
      {!isLoading && !isError && totalCount > 0 && (
        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="truncate">
            <strong className="text-slate-700 dark:text-slate-200 tabular-nums">{loadedTxs.length}</strong>/
            <strong className="text-slate-700 dark:text-slate-200 tabular-nums">{totalCount}</strong> transaksi
          </span>
          <span className="shrink-0 text-[10px]">Geser kanan: talangan • kiri: hapus</span>
        </div>
      )}

      {/* 5. Date-Grouped List with Sticky Daily Totals */}
      {isLoading ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Skeleton className="h-9 rounded-xl" />
            <Skeleton className="h-[68px]" />
            <Skeleton className="h-[68px]" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-9 rounded-xl" />
            <Skeleton className="h-[68px]" />
          </div>
        </div>
      ) : isError ? (
        <ErrorState message={error?.message} onRetry={refetch} />
      ) : grouped.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={hasFilterOrSearch ? 'Tidak ada transaksi yang cocok' : 'Belum ada transaksi bulan ini'}
          description={
            hasFilterOrSearch
              ? 'Coba ubah kata kunci pencarian atau reset filter yang aktif.'
              : 'Ketuk tombol + di kanan bawah untuk mencatat pemasukan, pengeluaran, atau transfer.'
          }
          action={
            hasFilterOrSearch ? (
              <Button variant="soft" onClick={resetAllFilters}>
                <RotateCcw className="w-4 h-4" /> Reset Filter
              </Button>
            ) : (
              <Button onClick={() => openQuickAdd({ voice: false })}>
                Catat Transaksi
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-3.5">
          {grouped.map(([date, items]) => (
            <TransactionGroup
              key={date}
              date={date}
              items={items}
              dailyTotal={dailyTotals[date]}
              timezone={activeTimezone}
              showBookBadge={filters.book === 'all'}
              stickyTopClass={compactHeader ? 'top-[104px]' : 'top-[116px]'}
              onSelect={setSelectedTx}
              onDelete={handleSoftDelete}
              onCycleReimburse={handleSetReimburse}
            />
          ))}

          {/* Infinite Scroll Sentinel */}
          <div ref={sentinelRef} className="pt-1 flex justify-center">
            {isFetchingNextPage ? (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-xs font-semibold text-teal-deep dark:text-teal-200 shadow-soft">
                <Loader2 className="w-4 h-4 animate-spin" />
                Memuat transaksi berikutnya...
              </div>
            ) : hasNextPage ? (
              <Button variant="soft" onClick={() => fetchNextPage()} className="text-xs">
                Muat lebih banyak
              </Button>
            ) : (
              <p className="text-[11px] text-slate-400 dark:text-slate-500 py-2">
                Semua transaksi bulan ini sudah ditampilkan.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Filter Bottom Sheet */}
      <FilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        filters={filters}
        onApply={setFilters}
        categories={availableCategories}
        wallets={wallets}
        members={members}
      />

      {/* Transaction Detail & Edit Sheet */}
      <TransactionDetailSheet
        tx={selectedTx}
        wallets={wallets}
        onClose={() => setSelectedTx(null)}
        onDelete={handleSoftDelete}
        onSetReimburse={handleSetReimburse}
      />

      {/* Undo Delete Snackbar */}
      <div className="fixed inset-x-0 bottom-[calc(4.9rem+env(safe-area-inset-bottom))] z-50 flex justify-start sm:justify-center px-3.5 pr-20 sm:px-4 pointer-events-none">
        <AnimatePresence>
          {undoSnack && (
            <motion.div
              key={undoSnack.id}
              initial={{ opacity: 0, y: 18, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              role="status"
              aria-live="polite"
              className="pointer-events-auto w-full sm:w-auto sm:min-w-[320px] max-w-sm rounded-2xl bg-slate-900 dark:bg-slate-800 text-white shadow-2xl px-4 py-3 flex items-center justify-between gap-3 border border-white/10"
            >
            <p className="text-xs font-semibold truncate">
              <span className="font-bold">{undoSnack.label}</span> dihapus.
            </p>
            <button
              type="button"
              onClick={handleUndoDelete}
              className="shrink-0 min-h-[34px] px-3 rounded-xl bg-coral hover:bg-coral-dark text-white text-xs font-extrabold flex items-center gap-1 active:scale-95 transition-transform"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Urungkan
            </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
