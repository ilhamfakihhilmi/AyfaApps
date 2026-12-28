import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Target, Wrench } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { TransactionsTab } from './TransactionsTab';
import { WalletsTab } from './WalletsTab';
import { BudgetsTab } from './BudgetsTab';
import { BillsTab } from './BillsTab';
import { DebtsTab } from './DebtsTab';
import { AssetsTab } from './AssetsTab';
import { ReportsTab } from './ReportsTab';

const TABS = [
  { id: 'transaksi', label: 'Transaksi' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'anggaran', label: 'Anggaran' },
  { id: 'tagihan', label: 'Tagihan' },
  { id: 'utang', label: 'Utang' },
  { id: 'aset', label: 'Aset' },
  { id: 'laporan', label: 'Laporan' },
];

export function KeuanganPage() {
  const { simpleMode, simpleModeConfig } = useApp();
  const [params, setParams] = useSearchParams();
  const visibleTabs = simpleMode ? TABS.filter((t) => Boolean(simpleModeConfig?.keuanganTabs?.[t.id])) : TABS;
  const initial = visibleTabs.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'transaksi';
  const [active, setActive] = useState(initial);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (simpleMode && !simpleModeConfig?.keuanganTabs?.[active]) {
      setActive('transaksi');
      setParams({ tab: 'transaksi' }, { replace: true });
    }
  }, [simpleMode, simpleModeConfig, active, setParams]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const switchTab = (id) => {
    setActive(id);
    setParams({ tab: id }, { replace: true });
  };

  return (
    <div className="space-y-3">
      {/* 1 & 2. Compact Sticky Header + Scrollable Tabs (shrinks on scroll) */}
      <div
        className={`sticky top-16 z-20 -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 bg-cream/95 dark:bg-dark-bg/95 backdrop-blur-md transition-all duration-200 border-b ${
          scrolled
            ? 'pt-1.5 pb-1.5 border-slate-200/70 dark:border-dark-border shadow-sm'
            : 'pt-0.5 pb-2 border-transparent'
        }`}
      >
        <div
          className={`flex items-center justify-between gap-2 transition-all duration-200 ${
            scrolled ? 'mb-1.5' : 'mb-2.5'
          }`}
        >
          <div className="min-w-0">
            <h1
              className={`font-extrabold text-slate-900 dark:text-slate-100 leading-tight transition-all duration-200 ${
                scrolled ? 'text-base' : 'text-lg'
              }`}
            >
              Keuangan
            </h1>
            {!scrolled && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {simpleMode ? 'Fokus pencatatan & saldo transaksi' : 'Buku Keluarga & Buku Usaha terintegrasi'}
              </p>
            )}
          </div>
          {(!simpleMode || simpleModeConfig?.berandaSections?.goals) && (
          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to="/goal"
              className="min-h-[36px] px-2.5 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 text-xs font-bold flex items-center gap-1"
            >
              <Target className="w-3.5 h-3.5" /> Goal
            </Link>
            {!simpleMode && (
            <Link
              to="/praktis?tab=ekspor"
              className="min-h-[36px] px-2.5 rounded-xl bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral text-xs font-bold flex items-center gap-1"
            >
              <Wrench className="w-3.5 h-3.5" /> Ekspor
            </Link>
            )}
          </div>
          )}
        </div>

        {/* Scrollable Pill Tabs */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5" role="tablist" aria-label="Menu Keuangan">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={active === t.id}
              onClick={() => switchTab(t.id)}
              className={`whitespace-nowrap shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-bold transition-all ${
                active === t.id
                  ? 'bg-teal-deep text-white shadow-sm'
                  : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {active === 'transaksi' && <TransactionsTab compactHeader={scrolled} />}
      {active === 'wallet' && <WalletsTab />}
      {active === 'anggaran' && <BudgetsTab />}
      {active === 'tagihan' && <BillsTab />}
      {active === 'utang' && <DebtsTab />}
      {active === 'aset' && <AssetsTab />}
      {active === 'laporan' && <ReportsTab />}
    </div>
  );
}
