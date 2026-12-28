import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HeartHandshake,
  Info,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatMonthLabel, formatRupiah } from '../../lib/format';
import { Badge, Button, Card, Skeleton } from '../../components/UI';

function gradeTone(score) {
  if (score >= 80) return { badge: 'sage', bar: 'bg-emerald-500', text: 'text-emerald-300' };
  if (score >= 65) return { badge: 'teal', bar: 'bg-teal-300', text: 'text-teal-200' };
  if (score >= 45) return { badge: 'coral', bar: 'bg-amber-400', text: 'text-amber-200' };
  return { badge: 'coral', bar: 'bg-rose-400', text: 'text-rose-200' };
}

function severityStyle(severity) {
  if (severity === 'positive') {
    return {
      box: 'bg-emerald-50/75 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800',
      icon: CheckCircle2,
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    };
  }
  if (severity === 'danger') {
    return {
      box: 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800',
      icon: ShieldAlert,
      iconColor: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (severity === 'warning') {
    return {
      box: 'bg-amber-50/80 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800',
      icon: AlertTriangle,
      iconColor: 'text-amber-600 dark:text-amber-400',
    };
  }
  return {
    box: 'bg-teal-soft/50 dark:bg-teal-deep/25 border-teal-deep/20',
    icon: Info,
    iconColor: 'text-teal-deep dark:text-teal-300',
  };
}

function statusBarColor(status) {
  if (status === 'good') return 'bg-emerald-500';
  if (status === 'ok') return 'bg-teal-deep';
  if (status === 'warn') return 'bg-amber-500';
  return 'bg-rose-500';
}

export function FinancialAdviceCard({ month }) {
  const { familyId, toast } = useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [showPillars, setShowPillars] = useState(false);
  const [generatingAI, setGeneratingAI] = useState(false);

  const { data: advice, isLoading, isError } = useQuery({
    queryKey: ['financialAdvice', familyId, month],
    queryFn: () => api.get(`/families/${familyId}/reports/advice?month=${month}`),
    enabled: Boolean(familyId && month),
    staleTime: 60 * 1000,
  });

  const handleRequestAI = async (force = false) => {
    setGeneratingAI(true);
    try {
      const res = await api.post(`/families/${familyId}/ai/financial-advice`, {
        month,
        force,
      });
      queryClient.setQueryData(['financialAdvice', familyId, month], res);
      toast(
        res?.ai?.fallback
          ? 'Analisis aturan berhasil disusun (AI sedang tidak tersedia).'
          : res?.ai?.fromCache
            ? 'Menampilkan analisis AI terbaru (data belum berubah).'
            : 'Saran keuangan AI siap dibaca!',
        'success'
      );
    } catch (err) {
      toast(err.message || 'Gagal meminta saran AI.', 'error');
    } finally {
      setGeneratingAI(false);
    }
  };

  const handleDiscussInChat = () => {
    if (!advice?.metrics) return;
    const m = advice.metrics;
    const headline = advice.ai?.headline || `Skor kesehatan keuangan ${m.healthScore}/100 (${m.healthGrade})`;
    const prompt = `Berdasarkan laporan ${formatMonthLabel(month)} (${headline}, pemasukan ${formatRupiah(m.income)}, pengeluaran ${formatRupiah(m.expense)}, uang bebas ${formatRupiah(m.freeCash)}), pos mana yang paling realistis kami kurangi bulan depan?`;
    navigate(`/praktis?tab=ai&auto=1&prompt=${encodeURIComponent(prompt)}`);
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-44" />
        <Skeleton className="h-28" />
      </div>
    );
  }
  if (isError || !advice?.metrics) return null;

  const m = advice.metrics;
  const tone = gradeTone(m.healthScore);
  const rules = Array.isArray(advice.ruleInsights) ? advice.ruleInsights : [];
  const spikes = Array.isArray(m.topCategorySpikes) ? m.topCategorySpikes : [];
  const ai = advice.ai;

  return (
    <div className="space-y-3">
      {/* Lapisan A: Skor Kesehatan Keuangan */}
      <div className="rounded-3xl bg-gradient-to-br from-teal-deep via-[#145d6f] to-[#0b3945] text-white p-4 sm:p-5 shadow-soft space-y-3.5 relative overflow-hidden">
        <div className="absolute -right-8 -top-8 w-32 h-32 rounded-full bg-coral/25 blur-2xl pointer-events-none" />

        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold text-white/80">
              Skor Kesehatan Keuangan • {formatMonthLabel(month)}
            </p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-3xl font-extrabold tabular-nums">{m.healthScore}</span>
              <span className="text-sm font-bold text-white/70">/ 100</span>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white/15 border border-white/20 text-[11px] font-extrabold shrink-0">
            {m.healthGrade}
          </span>
        </div>

        <div className="relative h-2.5 rounded-full bg-black/25 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${tone.bar}`}
            style={{ width: `${Math.min(100, Math.max(0, m.healthScore))}%` }}
          />
        </div>

        <div className="relative grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-2xl bg-black/20 border border-white/15 px-3 py-2">
            <p className="text-[10px] text-white/70">Rasio Tabungan</p>
            <p className={`font-extrabold tabular-nums ${m.savingsRatePct >= 20 ? 'text-emerald-200' : m.savingsRatePct < 0 ? 'text-rose-200' : 'text-white'}`}>
              {m.income > 0 ? `${m.savingsRatePct.toFixed(1)}%` : '-'}
            </p>
          </div>
          <div className="rounded-2xl bg-black/20 border border-white/15 px-3 py-2">
            <p className="text-[10px] text-white/70">Dana Darurat</p>
            <p className={`font-extrabold tabular-nums ${m.emergencyMonths >= 3 ? 'text-emerald-200' : 'text-amber-200'}`}>
              {m.emergencyMonths > 0 ? `±${m.emergencyMonths.toFixed(1)} bln` : '-'}
            </p>
          </div>
          <div className="rounded-2xl bg-black/20 border border-white/15 px-3 py-2">
            <p className="text-[10px] text-white/70">Beban Tagihan &amp; Cicilan</p>
            <p className={`font-extrabold tabular-nums ${m.obligationRatioPct <= 30 ? 'text-emerald-200' : 'text-amber-200'}`}>
              {m.income > 0 ? `${m.obligationRatioPct.toFixed(1)}%` : '-'}
            </p>
          </div>
          <div className="rounded-2xl bg-black/20 border border-white/15 px-3 py-2">
            <p className="text-[10px] text-white/70">Proyeksi Keluar Bln Ini</p>
            <p className="font-extrabold tabular-nums truncate">
              {m.projectedMonthEndExpense > 0 ? formatRupiah(m.projectedMonthEndExpense) : '-'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowPillars((v) => !v)}
          className="relative w-full min-h-[36px] px-3 rounded-xl bg-white/15 hover:bg-white/20 border border-white/15 text-[11px] font-bold flex items-center justify-between"
        >
          <span>Lihat Rincian 5 Pilar Skor</span>
          {showPillars ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showPillars && (
          <div className="relative rounded-2xl bg-white dark:bg-dark-card text-slate-900 dark:text-slate-100 p-3 space-y-2.5">
            {(m.scoreBreakdown || []).map((p) => (
              <div key={p.key} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold">{p.label}</span>
                  <span className="font-extrabold tabular-nums text-teal-deep dark:text-teal-300">
                    {p.score}/{p.maxScore}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
                  <div
                    className={`h-full rounded-full ${statusBarColor(p.status)}`}
                    style={{ width: `${Math.round((p.score / Math.max(1, p.maxScore)) * 100)}%` }}
                  />
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">{p.summary}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Category Spikes vs Previous Month */}
      {spikes.length > 0 && (
        <Card className="p-3.5 space-y-2">
          <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-coral" /> Lonjakan vs {formatMonthLabel(m.prevMonth)}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {spikes.map((sp) => (
              <span
                key={sp.category}
                className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-coral-soft/75 dark:bg-coral/20 text-coral-dark dark:text-coral border border-coral/25 tabular-nums"
              >
                {sp.category}: +{formatRupiah(sp.delta)} (+{sp.deltaPct}%)
              </span>
            ))}
          </div>
        </Card>
      )}

      {/* Rule-Based Insights */}
      {rules.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100 px-0.5">
            Temuan Otomatis Bulan Ini
          </p>
          {rules.map((item, idx) => {
            const st = severityStyle(item.severity);
            const Icon = st.icon;
            return (
              <div key={`${item.title}-${idx}`} className={`rounded-2xl border p-3.5 flex items-start gap-2.5 ${st.box}`}>
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${st.iconColor}`} />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">{item.title}</p>
                  <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">{item.detail}</p>
                  {item.actionHint && (
                    <p className="text-[10px] font-semibold text-teal-deep dark:text-teal-300 pt-0.5">
                      Saran: {item.actionHint}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lapisan B: Penasihat AI Keuangan (Gemini) */}
      <Card className="p-4 space-y-3 border-teal-deep/25">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-coral" /> Saran AI Keuangan
              </h3>
              {ai && (
                <Badge tone={ai.fallback ? 'slate' : 'teal'}>
                  {ai.fallback ? 'Analisis Aturan' : 'Gemini AI'}
                  {ai.fromCache ? ' • Tersimpan' : ''}
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Dihitung akurat oleh sistem, dirangkum hangat khusus untuk pasangan.
            </p>
          </div>
          {ai && (
            <button
              type="button"
              disabled={generatingAI}
              onClick={() => handleRequestAI(true)}
              className="min-h-[34px] px-2.5 rounded-xl bg-cream dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-[10px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${generatingAI ? 'animate-spin' : ''}`} /> Ulang
            </button>
          )}
        </div>

        {!ai ? (
          <div className="space-y-2">
            <Button
              variant="coral"
              disabled={generatingAI}
              onClick={() => handleRequestAI(false)}
              className="w-full min-h-[44px] text-xs"
            >
              {generatingAI ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Menyusun saran keuangan...</>
              ) : (
                <><Sparkles className="w-4 h-4" /> Minta Saran AI Bulan Ini</>
              )}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-teal-soft/60 dark:bg-teal-deep/30 p-3 text-xs font-bold text-teal-deep dark:text-teal-100 leading-relaxed">
              {ai.headline}
            </div>

            {ai.strengths?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">Yang Sudah Bagus</p>
                <ul className="space-y-1">
                  {ai.strengths.map((s, i) => (
                    <li key={i} className="text-[11px] text-slate-700 dark:text-slate-200 flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {ai.warnings?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300">Perlu Diwaspadai</p>
                <ul className="space-y-1">
                  {ai.warnings.map((w, i) => (
                    <li key={i} className="text-[11px] text-slate-700 dark:text-slate-200 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {ai.actionPlan?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold text-teal-deep dark:text-teal-300">Langkah Konkret Bulan Depan</p>
                <ol className="space-y-1.5">
                  {ai.actionPlan.map((step, i) => (
                    <li key={i} className="text-[11px] text-slate-700 dark:text-slate-200 flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-teal-deep text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {ai.couplePrompt && (
              <div className="rounded-2xl bg-coral-soft/65 dark:bg-coral/15 border border-coral/25 p-3 flex items-start gap-2.5">
                <HeartHandshake className="w-4 h-4 text-coral mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold text-coral-dark dark:text-coral">Topik Obrolan Berdua</p>
                  <p className="text-[11px] text-slate-800 dark:text-slate-100 leading-snug mt-0.5">
                    {ai.couplePrompt}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        <Button
          variant="soft"
          onClick={handleDiscussInChat}
          className="w-full min-h-[40px] text-xs"
        >
          <MessageSquare className="w-4 h-4" /> Diskusikan di Chat AI
        </Button>

        <p className="text-[10px] text-slate-400 leading-relaxed">{advice.disclaimer}</p>
      </Card>
    </div>
  );
}
