import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Baby,
  CalendarClock,
  Camera,
  ChevronRight,
  Mic,
  MoonStar,
  Plus,
  ReceiptText,
  SlidersHorizontal,
  Sparkles,
  Target,
  Wrench,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { currentMonthKey, formatDate, formatRupiah, formatTxTime } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, PageSkeleton, SectionTitle } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Select } from '../../components/FormFields';
import { HomeHeroCard } from './HomeHeroCard';
import { computeChildAgeLabel, computePregnancyStats } from '../sikecil/siKecilUtils';
import { useIbadahData } from '../ibadah/useIbadahData';
import { getTimezoneAbbr } from '../../lib/ibadahSchedule';
import {
  BERANDA_SECTION_CATALOG,
  DEFAULT_BERANDA_PREFS,
  getSectionItemCounts,
  loadBerandaPrefs,
  saveBerandaPrefs,
  shouldShowBerandaSection,
} from '../../lib/berandaLayout';

export function BerandaPage() {
  const { user, familyId, simpleMode, simpleModeConfig, setSimpleConfigOpen, setQuickAddOpen, setQuickAddAutoVoice, toast } = useApp();
  const queryClient = useQueryClient();
  const month = currentMonthKey();
  const [payingBill, setPayingBill] = useState(null);
  const [payWalletId, setPayWalletId] = useState('');
  const [paying, setPaying] = useState(false);
  const [layoutPrefs, setLayoutPrefs] = useState(() => loadBerandaPrefs(user?.uid));
  const [layoutSheetOpen, setLayoutSheetOpen] = useState(false);

  useEffect(() => {
    setLayoutPrefs(loadBerandaPrefs(user?.uid));
  }, [user?.uid]);

  const updateLayoutPrefs = (next) => {
    setLayoutPrefs(saveBerandaPrefs(user?.uid, next));
  };

  const toggleSection = (id) => {
    updateLayoutPrefs({
      ...layoutPrefs,
      visible: {
        ...layoutPrefs.visible,
        [id]: !layoutPrefs.visible[id],
      },
    });
  };

  const toggleHideEmpty = () => {
    updateLayoutPrefs({
      ...layoutPrefs,
      hideEmpty: !layoutPrefs.hideEmpty,
    });
  };

  const resetLayout = () => {
    updateLayoutPrefs(DEFAULT_BERANDA_PREFS);
    toast('Tampilan Beranda dikembalikan ke default.', 'info');
  };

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

  const { data: children = [] } = useQuery({
    queryKey: ['children', familyId],
    queryFn: () => api.get(`/families/${familyId}/children`),
    enabled: Boolean(familyId),
  });

  const ibadah = useIbadahData({ syncTimers: false });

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

  const counts = getSectionItemCounts(dash);
  const show = (id) => shouldShowBerandaSection(id, layoutPrefs, counts, simpleMode, simpleModeConfig);
  const hiddenCount = BERANDA_SECTION_CATALOG.filter((s) => !show(s.id)).length;

  return (
    <div className="space-y-5">
      {/* Customizable Hero Card: Photo, Weather & Chosen Financial Widgets */}
      <HomeHeroCard dash={dash} />

      {/* Simple Mode Quick Transaction Actions */}
      {simpleMode && (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setQuickAddAutoVoice(false);
              setQuickAddOpen(true);
            }}
            className="min-h-[48px] px-3 rounded-2xl bg-teal-deep text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-soft active:scale-[0.98] transition-transform"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" /> Catat Transaksi
          </button>
          <button
            type="button"
            onClick={() => {
              setQuickAddAutoVoice(true);
              setQuickAddOpen(true);
            }}
            className="min-h-[48px] px-3 rounded-2xl bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral border border-coral/25 text-xs font-extrabold flex items-center justify-center gap-2 shadow-soft active:scale-[0.98] transition-transform"
          >
            <Mic className="w-4 h-4" /> Catat Suara AI
          </button>
        </div>
      )}

      {/* Shortcuts */}
      {show('shortcuts') && (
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
      )}

      {/* Si Kecil Card */}
      {show('siKecil') && (
      <Link to="/si-kecil" className="block">
        <Card className="p-4 bg-gradient-to-r from-coral-soft/75 via-white to-teal-soft/65 dark:from-coral/15 dark:via-dark-card dark:to-teal-deep/30 border-coral/25 hover:border-coral/50 transition-colors">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-coral text-white flex items-center justify-center shrink-0 shadow-sm">
                <Baby className="w-6 h-6" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">Si Kecil</p>
                  <Badge tone="coral">{children.length > 0 ? `${children.length} anak` : 'Baru'}</Badge>
                </div>
                {children.length === 0 ? (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                    Pantau kehamilan, jadwal kontrol, checklist & ide nama bersama
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {children.slice(0, 2).map((ch) => {
                      const stats = ch.mode === 'pregnancy' ? computePregnancyStats(ch.pregnancy) : null;
                      const summary =
                        ch.mode === 'pregnancy'
                          ? stats?.weeks !== null
                            ? `${stats.weeks} mgg ${stats.days} hr`
                            : 'Kehamilan'
                          : computeChildAgeLabel(ch.birthDate);
                      return (
                        <span
                          key={ch.id}
                          className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/85 dark:bg-dark-bg/80 text-teal-deep dark:text-teal-200 border border-slate-200/60 dark:border-dark-border"
                        >
                          {ch.nickname || ch.name} • {summary}
                        </span>
                      );
                    })}
                    {children.length > 2 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/80 dark:bg-dark-bg/70 text-slate-600 dark:text-slate-300">
                        +{children.length - 2} lagi
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-teal-deep dark:text-teal-300 shrink-0" />
          </div>
        </Card>
      </Link>
      )}

      {/* Ibadah Card */}
      {show('ibadah') && (
      <Link to="/ibadah" className="block">
        <Card className="p-4 bg-gradient-to-r from-teal-soft/80 via-white to-cream dark:from-teal-deep/35 dark:via-dark-card dark:to-dark-bg border-teal-deep/20 hover:border-teal-deep/50 transition-colors">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-teal-deep text-white flex items-center justify-center shrink-0 shadow-sm">
                <MoonStar className="w-6 h-6" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">Ibadah</p>
                  {ibadah.nextPrayer && (
                    <Badge tone="teal">
                      {ibadah.nextPrayer.label} {ibadah.nextPrayer.time} {getTimezoneAbbr(ibadah.timezone)}
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5 tabular-nums">
                  {ibadah.nextPrayer
                    ? `${ibadah.isTomorrow ? 'Besok • ' : ''}${ibadah.nextPrayer.hhmmss} lagi (${ibadah.nextPrayer.human}) • ${ibadah.prefs.cityName || 'Jakarta'}`
                    : 'Jadwal sholat Kemenag 30 hari offline & adzan singkat'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-teal-deep dark:text-teal-300 shrink-0" />
          </div>
        </Card>
      </Link>
      )}

      {/* Ringkasan Bulan Ini */}
      {show('monthlySummary') && (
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
      )}

      {/* Tagihan Jatuh Tempo */}
      {show('upcomingBills') && (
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
      )}

      {/* Progres Goal */}
      {show('goals') && (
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
      )}

      {/* Agenda Terdekat */}
      {show('upcomingEvents') && (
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
      )}

      {/* Aktivitas Pasangan */}
      {show('recentActivities') && (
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
                const txTime = formatTxTime(tx);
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
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                          {tx.createdByName}{txTime ? ` • ${txTime}` : ''} • {tx.note || tx.walletName}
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
      )}

      {/* Beranda / Simple Mode Visibility Settings Trigger */}
      <div className="flex justify-center pt-1 pb-2">
        {simpleMode ? (
          <button
            type="button"
            onClick={() => setSimpleConfigOpen(true)}
            className="min-h-[38px] px-4 rounded-full bg-white dark:bg-dark-card border border-coral/35 text-[11px] font-bold text-coral-dark dark:text-coral shadow-soft flex items-center gap-1.5 active:scale-95 transition-transform"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Atur menu Mode Simpel
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setLayoutSheetOpen(true)}
            className="min-h-[38px] px-4 rounded-full bg-white dark:bg-dark-card border border-slate-200/80 dark:border-dark-border text-[11px] font-bold text-slate-700 dark:text-slate-200 shadow-soft flex items-center gap-1.5 active:scale-95 transition-transform"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-teal-deep dark:text-teal-300" />
            Atur tampilan Beranda
            {hiddenCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 text-[10px]">
                {hiddenCount} disembunyikan
              </span>
            )}
          </button>
        )}
      </div>

      {/* Beranda Visibility Settings Sheet */}
      <BottomSheet open={layoutSheetOpen} onClose={() => setLayoutSheetOpen(false)} title="Atur Tampilan Beranda">
        <div className="space-y-3">
          <label className="rounded-2xl border border-teal-deep/25 bg-teal-soft/50 dark:bg-teal-deep/25 p-3.5 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(layoutPrefs.hideEmpty)}
              onChange={toggleHideEmpty}
              className="w-4 h-4 mt-0.5 accent-teal-deep rounded shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Sembunyikan otomatis jika kosong
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug mt-0.5">
                Tagihan, goal, agenda, atau ringkasan yang belum ada nilainya otomatis tidak tampil agar Beranda tetap bersih.
              </p>
            </div>
          </label>

          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Bagian yang Ditampilkan</p>
            {BERANDA_SECTION_CATALOG.map((item) => {
              const checked = Boolean(layoutPrefs.visible[item.id]);
              const count = item.autoHideIfEmpty ? Number(counts[item.id] || 0) : null;
              const simpleBlocked = simpleMode && (item.id === 'upcomingEvents' || item.id === 'recentActivities');
              return (
                <label
                  key={item.id}
                  className={`rounded-2xl border p-3 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                    checked && !simpleBlocked
                      ? 'bg-white dark:bg-dark-card border-slate-200/80 dark:border-dark-border'
                      : 'bg-cream/60 dark:bg-dark-bg/60 border-slate-200/50 dark:border-dark-border/60 opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSection(item.id)}
                      className="w-4 h-4 accent-teal-deep rounded shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{item.label}</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {simpleBlocked ? 'Disembunyikan oleh Mode Simpel' : item.desc}
                      </p>
                    </div>
                  </div>
                  {count !== null && (
                    <Badge tone={count > 0 ? 'teal' : 'slate'}>
                      {count === 0 ? 'Kosong' : item.id === 'monthlySummary' ? 'Ada data' : `${count} item`}
                    </Badge>
                  )}
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button type="button" variant="soft" onClick={resetLayout} className="text-xs">
              Reset Default
            </Button>
            <Button type="button" onClick={() => setLayoutSheetOpen(false)} className="text-xs">
              Selesai
            </Button>
          </div>
        </div>
      </BottomSheet>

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
