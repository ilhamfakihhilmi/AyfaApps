import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, ChevronLeft, ChevronRight, FileText, Loader2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { currentMonthKey, formatMonthLabel, formatRupiah } from '../../lib/format';
import { Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { FinancialAdviceCard } from './FinancialAdviceCard';

const COLORS = ['#0F4C5C', '#E07A5F', '#5E8C6A', '#D9A05B', '#3B82A6', '#8B6D8D'];

function shiftMonthKey(ym, delta) {
  const [y, m] = String(ym || currentMonthKey()).split('-').map(Number);
  const d = new Date(y, (m || 1) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function ReportsTab() {
  const { familyId, toast } = useApp();
  const [month, setMonth] = useState(() => currentMonthKey());
  const [exportingPdf, setExportingPdf] = useState(false);

  const handleExportPdf = async () => {
    if (!familyId || exportingPdf) return;
    setExportingPdf(true);
    try {
      await api.download(
        `/families/${familyId}/reports/export.pdf?month=${month}`,
        `laporan-keuangan-${month}.pdf`
      );
      toast(`PDF Laporan ${formatMonthLabel(month)} diunduh`, 'success');
    } catch (err) {
      toast(err?.message || 'Gagal mengekspor PDF laporan', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const { data: report, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['reports', familyId, month],
    queryFn: () => api.get(`/families/${familyId}/reports?month=${month}`),
    enabled: Boolean(familyId),
  });

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-44" /><Skeleton className="h-56" /><Skeleton className="h-56" /></div>;
  if (isError) return <ErrorState message={error?.message} onRetry={refetch} />;
  if (!report) return null;

  const bookData = (report.byBook || []).map((b) => ({
    name: b.book === 'usaha' ? 'Buku Usaha' : 'Buku Keluarga',
    Pemasukan: b.income,
    Pengeluaran: b.expense,
  }));

  return (
    <div className="space-y-4">
      {/* Month Navigator */}
      <Card className="p-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMonth((m) => shiftMonthKey(m, -1))}
          className="min-w-[38px] min-h-[38px] rounded-xl bg-cream dark:bg-dark-bg flex items-center justify-center"
          aria-label="Bulan sebelumnya"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">{formatMonthLabel(month)}</p>
        <button
          type="button"
          onClick={() => setMonth((m) => shiftMonthKey(m, 1))}
          className="min-w-[38px] min-h-[38px] rounded-xl bg-cream dark:bg-dark-bg flex items-center justify-center"
          aria-label="Bulan berikutnya"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </Card>

      {/* Export Monthly Review PDF */}
      <Card className="p-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
            Ekspor PDF (Review Berdua)
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Ringkasan PDF • {formatMonthLabel(month)}
          </p>
        </div>
        <Button
          onClick={handleExportPdf}
          disabled={exportingPdf}
          className="shrink-0 min-h-[44px] px-3.5 text-xs"
        >
          {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
          {exportingPdf ? 'Membuat...' : 'Unduh PDF'}
        </Button>
      </Card>

      {/* Hybrid Financial Health Score & Gemini AI Advisor */}
      <FinancialAdviceCard month={month} />

      <Card className="p-4 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Pengeluaran per Kategori • {formatMonthLabel(month)}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Transfer tidak dimasukkan dalam grafik pengeluaran</p>
        </div>

        {report.byCategory?.length ? (
          <>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={report.byCategory}
                    dataKey="total"
                    nameKey="category"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {report.byCategory.map((entry, idx) => (
                      <Cell key={entry.category} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatRupiah(val)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1.5">
              {report.byCategory.map((c, idx) => (
                <div key={c.category} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                    {c.category}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">{formatRupiah(c.total)}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <EmptyState icon={BarChart3} title="Belum ada pengeluaran bulan ini" />
        )}
      </Card>

      <Card className="p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Perbandingan Buku Keluarga vs Usaha</h3>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bookData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `${Math.round(v / 1000000)}jt`} />
              <Tooltip formatter={(val) => formatRupiah(val)} />
              <Bar dataKey="Pemasukan" fill="#0F4C5C" radius={[6, 6, 0, 0]} />
              <Bar dataKey="Pengeluaran" fill="#E07A5F" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
