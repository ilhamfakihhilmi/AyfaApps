import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Info,
  ReceiptText,
  Sparkles,
  Target,
  Wrench,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { currentMonthKey, formatDate, formatMonthLabel, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, PageSkeleton, SectionTitle } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Select } from '../../components/FormFields';

export function BerandaPage() {
  const { familyId, simpleMode, toast } = useApp();
  const queryClient = useQueryClient();
  const month = currentMonthKey();
  const [showFormula, setShowFormula] = useState(false);
  const [payingBill, setPayingBill] = useState(null);
  const [payWalletId, setPayWalletId] = useState('');
  const [paying, setPaying] = useState(false);

  const { data: dash, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['dashboard', familyId, month],
    queryFn: () => api.get(`/families/${familyId}/dashboard?month=${month}`),
    enabled: Boolean(familyId),
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId),
  });

  const handleConfirmPayBill = async () => {
    if (!payingBill) return;
    setPaying(true);
    try {
      await api.post(`/families/${familyId}/bills/${payingBill.id}/pay`, {
        walletId: payWalletId || payingBill.walletId || wallets[0]?.id,
      });
      toast(`Tagihan ${payingBill.name} berhasil dibayar!`, 'success');
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['bills', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      setPayingBill(null);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPaying(false);
    }
  };

  if (isLoading) return <PageSkeleton />;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;
  if (!dash) return null;

  const freeCashNegative = dash.freeCash < 0;

  return (
    <div className="space-y-5">
      {/* Hero Card: Total Saldo & Uang Bebas */}
      <div className="rounded-3xl bg-gradient-to-br from-teal-deep via-[#145d6f] to-[#0b3945] text-white p-5 shadow-soft relative overflow-hidden">
        <div className="absolute -right-10 -top-10 w-36 h-36 rounded-full bg-coral/20 blur-2xl pointer-events-none" />
        <div className="relative space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-teal-100/90">Total Saldo Semua Wallet</p>
              <p className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-0.5">
                {formatRupiah(dash.totalBalance)}
              </p>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-sm">
              {formatMonthLabel(dash.month)}
            </span>
          </div>

          <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-teal-100 flex items-center gap-1">
                  Uang Bebas Bulan Ini
                  <Info className="w-3.5 h-3.5 opacity-80" />
                </p>
                <p className={`text-xl font-extrabold mt-0.5 ${freeCashNegative ? 'text-amber-300' : 'text-emerald-200'}`}>
                  {formatRupiah(dash.freeCash)}
                </p>
              </div>
              <button
                onClick={() => setShowFormula((v) => !v)}
                className="min-h-[38px] px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold flex items-center gap-1"
              >
                Rincian {showFormula ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {showFormula && (
              <div className="mt-3 pt-3 border-t border-white/15 space-y-1.5 text-xs">
                <div className="flex justify-between text-teal-100">
                  <span>Saldo Likuid</span>
                  <span className="font-semibold text-white">{formatRupiah(dash.liquidBalance)}</span>
                </div>
                <div className="flex justify-between text-teal-100">
                  <span>Tagihan Belum Dibayar</span>
                  <span className="font-semibold text-rose-200">- {formatRupiah(dash.unpaidBills)}</span>
                </div>
                <div className="flex justify-between text-teal-100">
                  <span>Cicilan Bulan Ini</span>
                  <span className="font-semibold text-rose-200">- {formatRupiah(dash.unpaidInstallments)}</span>
                </div>
                <div className="flex justify-between text-teal-100">
                  <span>Sisa Alokasi Tabungan</span>
                  <span className="font-semibold text-rose-200">- {formatRupiah(dash.remainingSavingsAllocation)}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Shortcuts */}
      <div className="grid grid-cols-4 gap-2">
        {[
          { to: '/goal', label: 'Goal', icon: Target, tone: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/40 dark:text-teal-200' },
          { to: '/praktis?tab=ai', label: 'Chat AI', icon: Sparkles, tone: 'bg-coral-soft text-coral-dark dark:bg-coral/20 dark:text-coral' },
          { to: '/praktis?tab=scan', label: 'Scan Struk', icon: Camera, tone: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' },
          { to: '/praktis?tab=ekspor', label: 'Praktis', icon: Wrench, tone: 'bg-slate-100 text-slate-700 dark:bg-dark-card dark:text-slate-200' },
        ].map(({ to, label, icon: Icon, tone }) => (
          <Link
            key={to}
            to={to}
            className="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border shadow-soft active:scale-[0.97] transition-transform"
          >
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${tone}`}>
              <Icon className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">{label}</span>
          </Link>
        ))}
      </div>

      {/* Ringkasan Bulan Ini */}
      <section>
        <SectionTitle
          title="Ringkasan Bulan Ini"
          subtitle="Transfer antar-wallet tidak dihitung sebagai masuk/keluar"
          action={
            <Link to="/keuangan?tab=laporan" className="text-xs font-bold text-teal-deep dark:text-teal-300 flex items-center">
              Laporan <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          }
        />
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-3.5">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 mb-1">
              <span className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
                <ArrowDownLeft className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-bold">Pemasukan</span>
            </div>
            <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
              {formatRupiah(dash.monthlySummary.totalIncome)}
            </p>
          </Card>

          <Card className="p-3.5">
            <div className="flex items-center gap-2 text-coral-dark dark:text-coral mb-1">
              <span className="w-7 h-7 rounded-lg bg-coral-soft dark:bg-coral/20 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-bold">Pengeluaran</span>
            </div>
            <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
              {formatRupiah(dash.monthlySummary.totalExpense)}
            </p>
          </Card>
        </div>
        <Card className="p-3.5 mt-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Arus Kas Bersih</span>
          <span className={`text-sm font-extrabold ${dash.monthlySummary.netCashflow >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
            {dash.monthlySummary.netCashflow >= 0 ? '+' : ''}
            {formatRupiah(dash.monthlySummary.netCashflow)}
          </span>
        </Card>
      </section>

      {/* Tagihan Jatuh Tempo */}
      <section>
        <SectionTitle
          title="Tagihan Jatuh Tempo"
          subtitle="Belum dibayar bulan ini"
          action={
            <Link to="/keuangan?tab=tagihan" className="text-xs font-bold text-teal-deep dark:text-teal-300 flex items-center">
              Semua <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          }
        />
        {dash.upcomingBills?.length ? (
          <div className="space-y-2.5">
            {dash.upcomingBills.map((bill) => (
              <Card key={bill.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral flex items-center justify-center shrink-0">
                    <ReceiptText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{bill.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tgl {bill.dueDay} • {formatRupiah(bill.amount)}
                    </p>
                  </div>
                </div>
                <Button
                  variant="soft"
                  className="px-3 py-1.5 text-xs shrink-0"
                  onClick={() => {
                    setPayingBill(bill);
                    setPayWalletId(bill.walletId || wallets[0]?.id || '');
                  }}
                >
                  Bayar
                </Button>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState icon={ReceiptText} title="Semua tagihan lunas!" description="Tidak ada tagihan yang menunggu pembayaran bulan ini." />
        )}
      </section>

      {/* Progres Goal */}
      <section>
        <SectionTitle
          title="Progres Goal"
          action={
            <Link to="/goal" className="text-xs font-bold text-teal-deep dark:text-teal-300 flex items-center">
              Kelola Goal <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          }
        />
        {dash.goals?.length ? (
          <div className="space-y-2.5">
            {dash.goals.slice(0, 3).map((g) => (
              <Link key={g.id} to="/goal" className="block">
                <Card className="p-3.5 hover:border-teal-deep/40 transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{g.name}</p>
                    <Badge tone="teal">{g.progressPct}%</Badge>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-teal-deep to-coral transition-all"
                      style={{ width: `${Math.min(100, g.progressPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {formatRupiah(g.currentAmount)} / {formatRupiah(g.targetAmount)}
                    </span>
                    <span>
                      {g.estimatedMonths === 0
                        ? 'Tercapai'
                        : g.estimatedMonths > 0
                          ? `±${g.estimatedMonths} bln lagi`
                          : 'Atur target bulanan'}
                    </span>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState icon={Target} title="Belum ada goal" description="Buat target tabungan atau dana pendidikan bersama." />
        )}
      </section>

      {/* Non-Simple Mode Sections: Agenda & Aktivitas Pasangan */}
      {!simpleMode && (
        <>
          <section>
            <SectionTitle
              title="Agenda Terdekat"
              action={
                <Link to="/kalender" className="text-xs font-bold text-teal-deep dark:text-teal-300 flex items-center">
                  Kalender <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              }
            />
            {dash.upcomingEvents?.length ? (
              <div className="space-y-2">
                {dash.upcomingEvents.map((ev) => (
                  <Card key={ev.id} className="p-3.5 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center shrink-0">
                      <CalendarClock className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{ev.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {formatDate(ev.startAt.slice(0, 10))} {ev.location ? `• ${ev.location}` : ''}
                      </p>
                    </div>
                    {ev.budgetAmount > 0 && <Badge tone="slate">{formatRupiah(ev.budgetAmount)}</Badge>}
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState icon={CalendarClock} title="Belum ada agenda dekat" description="Jadwalkan rencana keluarga atau date night di Kalender." />
            )}
          </section>

          <section>
            <SectionTitle
              title="Aktivitas Pasangan"
              subtitle="Diperbarui otomatis tanpa refresh"
              action={
                <Link to="/keuangan" className="text-xs font-bold text-teal-deep dark:text-teal-300 flex items-center">
                  Riwayat <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              }
            />
            {dash.recentActivities?.length ? (
              <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
                {dash.recentActivities.map((tx) => {
                  const isInc = tx.type === 'income';
                  const isTrf = tx.type === 'transfer';
                  return (
                    <div key={tx.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isInc
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : isTrf
                                ? 'bg-teal-soft text-teal-deep dark:bg-teal-deep/40 dark:text-teal-200'
                                : 'bg-coral-soft text-coral-dark dark:bg-coral/20 dark:text-coral'
                          }`}
                        >
                          {isInc ? <ArrowDownLeft className="w-4 h-4" /> : isTrf ? <ArrowLeftRight className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {tx.category}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {tx.createdByName} • {tx.note || tx.walletName}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-extrabold whitespace-nowrap ${
                          isInc
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : isTrf
                              ? 'text-teal-deep dark:text-teal-300'
                              : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {isInc ? '+' : isTrf ? '' : '-'}
                        {formatRupiah(tx.amountIdr)}
                      </span>
                    </div>
                  );
                })}
              </Card>
            ) : (
              <EmptyState icon={ArrowLeftRight} title="Belum ada aktivitas" description="Tekan tombol (+) untuk mencatat transaksi pertama." />
            )}
          </section>
        </>
      )}

      {/* Pay Bill Sheet */}
      <BottomSheet open={Boolean(payingBill)} onClose={() => setPayingBill(null)} title="Bayar Tagihan">
        {payingBill && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-teal-soft/70 dark:bg-teal-deep/30 p-4">
              <p className="text-xs text-slate-600 dark:text-slate-300">{payingBill.name}</p>
              <p className="text-xl font-extrabold text-teal-deep dark:text-teal-100 mt-1">
                {formatRupiah(payingBill.amount)}
              </p>
            </div>
            <Select
              label="Pilih Wallet Pembayaran"
              value={payWalletId}
              onChange={(e) => setPayWalletId(e.target.value)}
              options={wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatRupiah(w.balanceIdr)})` }))}
            />
            <Button onClick={handleConfirmPayBill} disabled={paying} className="w-full">
              {paying ? 'Memproses...' : 'Konfirmasi Pembayaran'}
            </Button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
