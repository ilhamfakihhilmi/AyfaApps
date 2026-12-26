import { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Target, Wrench } from 'lucide-react';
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
  { id: 'utang', label: 'Utang & Cicilan' },
  { id: 'aset', label: 'Aset & Neraca' },
  { id: 'laporan', label: 'Laporan' },
];

export function KeuanganPage() {
  const [params, setParams] = useSearchParams();
  const initial = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'transaksi';
  const [active, setActive] = useState(initial);

  const switchTab = (id) => {
    setActive(id);
    setParams({ tab: id }, { replace: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Keuangan</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Buku Keluarga & Buku Usaha terintegrasi</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            to="/goal"
            className="min-h-[38px] px-2.5 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 text-xs font-bold flex items-center gap-1"
          >
            <Target className="w-3.5 h-3.5" /> Goal
          </Link>
          <Link
            to="/praktis?tab=ekspor"
            className="min-h-[38px] px-2.5 rounded-xl bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral text-xs font-bold flex items-center gap-1"
          >
            <Wrench className="w-3.5 h-3.5" /> Ekspor
          </Link>
        </div>
      </div>

      {/* Scrollable Pill Tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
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

      {active === 'transaksi' && <TransactionsTab />}
      {active === 'wallet' && <WalletsTab />}
      {active === 'anggaran' && <BudgetsTab />}
      {active === 'tagihan' && <BillsTab />}
      {active === 'utang' && <DebtsTab />}
      {active === 'aset' && <AssetsTab />}
      {active === 'laporan' && <ReportsTab />}
    </div>
  );
}
