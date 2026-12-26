import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ComposedChart,
  Line,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Info, Plus, Ruler, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, todayKey } from '../../lib/format';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Textarea } from '../../components/FormFields';

const METRICS = [
  { id: 'weightKg', label: 'Berat (kg)', short: 'Berat', unit: 'kg', birthField: (c) => (c.birthWeightGrams > 0 ? +(c.birthWeightGrams / 1000).toFixed(2) : null) },
  { id: 'heightCm', label: 'Tinggi / Panjang (cm)', short: 'Tinggi', unit: 'cm', birthField: (c) => (c.birthLengthCm > 0 ? c.birthLengthCm : null) },
  { id: 'headCircumferenceCm', label: 'Lingkar Kepala (cm)', short: 'L. Kepala', unit: 'cm', birthField: () => null },
];

const RANGES = [12, 24, 60];

function interpolateWHO(curve, ageMonths) {
  if (!curve || curve.length === 0) return null;
  if (ageMonths <= curve[0].ageMonths) return curve[0];
  if (ageMonths >= curve[curve.length - 1].ageMonths) return curve[curve.length - 1];
  for (let i = 0; i < curve.length - 1; i++) {
    const a = curve[i];
    const b = curve[i + 1];
    if (ageMonths >= a.ageMonths && ageMonths <= b.ageMonths) {
      const t = (ageMonths - a.ageMonths) / (b.ageMonths - a.ageMonths);
      return {
        ageMonths,
        sdMinus2: +(a.sdMinus2 + (b.sdMinus2 - a.sdMinus2) * t).toFixed(2),
        median: +(a.median + (b.median - a.median) * t).toFixed(2),
        sdPlus2: +(a.sdPlus2 + (b.sdPlus2 - a.sdPlus2) * t).toFixed(2),
      };
    }
  }
  return null;
}

function estimateChildAgeMonths(birthDate) {
  if (!birthDate || birthDate.length < 10) return 0;
  const dob = new Date(`${birthDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(dob.getTime())) return 0;
  const days = (Date.now() - dob.getTime()) / (1000 * 60 * 60 * 24);
  return Math.max(0, days / 30.4375);
}

export function GrowthSection({ child, nightMode = false }) {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();

  const defaultRange = useMemo(() => {
    const age = estimateChildAgeMonths(child.birthDate);
    if (age <= 11) return 12;
    if (age <= 23) return 24;
    return 60;
  }, [child.birthDate]);

  const [metricId, setMetricId] = useState('weightKg');
  const [maxMonth, setMaxMonth] = useState(defaultRange);
  const [fallbackGender, setFallbackGender] = useState('L');
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    measuredAt: todayKey(),
    weightKg: '',
    heightCm: '',
    headCircumferenceCm: '',
    notes: '',
  });

  const { data: refData } = useQuery({
    queryKey: ['siKecilRef'],
    queryFn: () => api.get('/reference/si-kecil'),
    staleTime: Infinity,
  });

  const { data: records = [], isLoading } = useQuery({
    queryKey: ['childGrowth', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/growth`),
    enabled: Boolean(familyId && child.id),
  });

  const metric = METRICS.find((m) => m.id === metricId) || METRICS[0];
  const effectiveGender = child.gender === 'L' || child.gender === 'P' ? child.gender : fallbackGender;
  const curveGroup = refData?.whoGrowth?.[metricId];
  const rawCurve = effectiveGender === 'P' ? curveGroup?.girls || [] : curveGroup?.boys || [];

  const birthVal = metric.birthField(child);
  const hasMonthZeroRecord = records.some((r) => r.ageMonths <= 0.1 && Number(r[metricId]) > 0);

  const chartPoints = useMemo(() => {
    const map = new Map();
    const put = (age, patch) => {
      const key = +Number(age).toFixed(2);
      const prev = map.get(key) || { ageMonths: key };
      map.set(key, { ...prev, ...patch });
    };

    rawCurve
      .filter((pt) => pt.ageMonths <= maxMonth)
      .forEach((pt) => {
        put(pt.ageMonths, {
          sdMinus2: pt.sdMinus2,
          median: pt.median,
          sdPlus2: pt.sdPlus2,
        });
      });

    if (birthVal !== null && !hasMonthZeroRecord) {
      put(0, { childValue: birthVal, isBirthPoint: true });
    }

    records.forEach((r) => {
      const val = Number(r[metricId]);
      if (val > 0 && r.ageMonths <= maxMonth) {
        const refAtAge = interpolateWHO(rawCurve, r.ageMonths);
        put(r.ageMonths, {
          childValue: val,
          measuredAt: r.measuredAt,
          ...(refAtAge ? { sdMinus2: refAtAge.sdMinus2, median: refAtAge.median, sdPlus2: refAtAge.sdPlus2 } : {}),
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.ageMonths - b.ageMonths);
  }, [rawCurve, maxMonth, records, metricId, birthVal, hasMonthZeroRecord]);

  const latestMetricRecord = useMemo(() => {
    const matching = records.filter((r) => Number(r[metricId]) > 0);
    if (matching.length > 0) {
      const last = matching[matching.length - 1];
      return { value: Number(last[metricId]), ageMonths: last.ageMonths, date: last.measuredAt, isBirth: false };
    }
    if (birthVal !== null) {
      return { value: birthVal, ageMonths: 0, date: child.birthDate, isBirth: true };
    }
    return null;
  }, [records, metricId, birthVal, child.birthDate]);

  const latestRef = latestMetricRecord ? interpolateWHO(rawCurve, latestMetricRecord.ageMonths) : null;
  const inRange =
    latestMetricRecord && latestRef
      ? latestMetricRecord.value >= latestRef.sdMinus2 && latestMetricRecord.value <= latestRef.sdPlus2
      : null;

  const yDomain = useMemo(() => {
    const vals = [];
    chartPoints.forEach((p) => {
      if (typeof p.sdMinus2 === 'number') vals.push(p.sdMinus2);
      if (typeof p.sdPlus2 === 'number') vals.push(p.sdPlus2);
      if (typeof p.childValue === 'number') vals.push(p.childValue);
    });
    if (vals.length === 0) return [0, 10];
    const min = Math.floor(Math.min(...vals) - 1);
    const max = Math.ceil(Math.max(...vals) + 1);
    return [Math.max(0, min), max];
  }, [chartPoints]);

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/families/${familyId}/children/${child.id}/growth`, {
        measuredAt: form.measuredAt,
        weightKg: parseFloat(form.weightKg || '0') || 0,
        heightCm: parseFloat(form.heightCm || '0') || 0,
        headCircumferenceCm: parseFloat(form.headCircumferenceCm || '0') || 0,
        notes: form.notes,
      });
      toast('Pengukuran tumbuh kembang tersimpan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['childGrowth', familyId] });
      setForm({ measuredAt: todayKey(), weightKg: '', heightCm: '', headCircumferenceCm: '', notes: '' });
      setAddOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Riwayat Pengukuran?',
      message: 'Catatan berat, tinggi, atau lingkar kepala ini akan dihapus dari grafik tumbuh kembang.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/growth/${id}`);
      toast('Catatan pengukuran dihapus.', 'info');
      queryClient.invalidateQueries({ queryKey: ['childGrowth', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  const reversedRecords = [...records].reverse();

  return (
    <div className="space-y-3.5">
      {/* Header & Action */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold">Tumbuh Kembang (WHO)</p>
          <p className={`text-[11px] ${dimText}`}>
            Kurva referensi {effectiveGender === 'P' ? 'Perempuan' : 'Laki-laki'} • 0–{maxMonth} bln
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} className="text-xs px-3 py-2 shrink-0">
          <Plus className="w-4 h-4" /> Catat
        </Button>
      </div>

      {/* Fallback gender selector if unknown */}
      {child.gender !== 'L' && child.gender !== 'P' && (
        <Card className={`p-3 flex items-center justify-between gap-2 ${dimCard}`}>
          <span className={`text-[11px] ${dimText}`}>Kurva referensi (jenis kelamin belum diatur):</span>
          <div className="flex gap-1 shrink-0">
            {[
              { id: 'L', label: 'Laki-laki' },
              { id: 'P', label: 'Perempuan' },
            ].map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setFallbackGender(g.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                  fallbackGender === g.id
                    ? 'bg-teal-deep text-white border-teal-deep'
                    : 'bg-white dark:bg-dark-bg border-slate-200 dark:border-dark-border'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* Metric Tabs */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
        {METRICS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMetricId(m.id)}
            className={`min-h-[38px] rounded-lg text-[11px] font-bold transition-colors ${
              metricId === m.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {m.short}
          </button>
        ))}
      </div>

      {/* Latest Value & Non-Diagnostic Position Badge */}
      {latestMetricRecord && (
        <Card className={`p-3.5 space-y-2 ${dimCard}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className={`text-[11px] font-semibold ${dimText}`}>
                {latestMetricRecord.isBirth ? `${metric.label} saat lahir` : `${metric.label} terakhir`}
              </p>
              <p className="text-2xl font-extrabold text-teal-deep dark:text-teal-200">
                {latestMetricRecord.value} <span className="text-sm font-bold">{metric.unit}</span>
              </p>
            </div>
            <div className="text-right">
              <p className={`text-[11px] font-bold ${dimText}`}>Usia {latestMetricRecord.ageMonths.toFixed(1)} bln</p>
              {latestMetricRecord.date && (
                <p className={`text-[10px] ${dimText}`}>{formatDate(latestMetricRecord.date)}</p>
              )}
            </div>
          </div>
          {inRange !== null && (
            <div
              className={`rounded-xl px-3 py-2 text-[11px] font-semibold flex items-start gap-2 ${
                inRange
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
              }`}
            >
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {inRange
                  ? 'Berada dalam rentang -2 SD s/d +2 SD WHO.'
                  : 'Di luar rentang -2 SD s/d +2 SD — diskusikan saat kontrol ke dokter/posyandu.'}
              </span>
            </div>
          )}
        </Card>
      )}

      {/* Chart Card */}
      <Card className={`p-3.5 space-y-3 ${dimCard}`}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-coral" /> Grafik {metric.label}
          </p>
          <div className="flex gap-1">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setMaxMonth(r)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                  maxMonth === r
                    ? 'bg-coral text-white border-coral'
                    : 'bg-slate-50 dark:bg-dark-bg border-slate-200 dark:border-dark-border text-slate-600 dark:text-slate-300'
                }`}
              >
                0–{r}b
              </button>
            ))}
          </div>
        </div>

        <div className="h-60 w-full">
          {!refData ? (
            <Skeleton className="h-full" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartPoints} margin={{ top: 8, right: 10, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={nightMode ? '#2b2a24' : '#e2e8f0'} />
                <XAxis
                  dataKey="ageMonths"
                  type="number"
                  domain={[0, maxMonth]}
                  tickFormatter={(v) => `${v}b`}
                  tick={{ fontSize: 10, fill: nightMode ? '#d6c3a5' : '#64748b' }}
                />
                <YAxis
                  domain={yDomain}
                  tick={{ fontSize: 10, fill: nightMode ? '#d6c3a5' : '#64748b' }}
                />
                <Tooltip
                  labelFormatter={(v) => `Usia ${Number(v).toFixed(1)} bulan`}
                  formatter={(value, name) => {
                    const labels = {
                      sdPlus2: '+2 SD WHO',
                      median: 'Median WHO (0 SD)',
                      sdMinus2: '-2 SD WHO',
                      childValue: child.nickname || child.name,
                    };
                    return [`${value} ${metric.unit}`, labels[name] || name];
                  }}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid #e2e8f0',
                    fontSize: 11,
                    background: nightMode ? '#181c20' : '#ffffff',
                    color: nightMode ? '#fef3c7' : '#0f172a',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="sdPlus2"
                  stroke="#e07a5f"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="median"
                  stroke="#0f4c5c"
                  strokeWidth={1.8}
                  strokeDasharray="5 3"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="sdMinus2"
                  stroke="#e07a5f"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="childValue"
                  stroke="#ea580c"
                  strokeWidth={3}
                  dot={{ r: 4.5, fill: '#ea580c', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 6 }}
                  connectNulls
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="flex flex-wrap gap-3 justify-center text-[10px] font-semibold">
          <span className="flex items-center gap-1">
            <span className="w-3 h-0.5 bg-orange-600 inline-block" /> Si Kecil
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 border-t-2 border-dashed border-teal-deep inline-block" /> Median WHO
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 border-t-2 border-dashed border-coral inline-block" /> -2 SD / +2 SD
          </span>
        </div>
      </Card>

      {/* Measurement History */}
      <div className="space-y-2">
        <p className="text-xs font-bold px-0.5">Riwayat Pengukuran</p>
        {isLoading ? (
          <Skeleton className="h-24" />
        ) : reversedRecords.length === 0 ? (
          <EmptyState
            icon={Ruler}
            title="Belum ada pengukuran"
            description="Catat berat badan, tinggi/panjang, atau lingkar kepala untuk melihat perkembangan di grafik WHO."
            action={
              <Button onClick={() => setAddOpen(true)} className="text-xs">
                <Plus className="w-4 h-4" /> Catat Pengukuran Pertama
              </Button>
            }
          />
        ) : (
          <Card className={`divide-y divide-slate-100 dark:divide-dark-border overflow-hidden ${dimCard}`}>
            {reversedRecords.map((r) => (
              <div key={r.id} className="p-3 flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-extrabold">{formatDate(r.measuredAt)}</p>
                    <Badge tone="teal">{Number(r.ageMonths || 0).toFixed(1)} bln</Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    {r.weightKg > 0 && <Badge tone="coral">BB: {r.weightKg} kg</Badge>}
                    {r.heightCm > 0 && <Badge tone="sage">TB/PB: {r.heightCm} cm</Badge>}
                    {r.headCircumferenceCm > 0 && <Badge tone="amber">LK: {r.headCircumferenceCm} cm</Badge>}
                  </div>
                  {(r.notes || r.createdByName) && (
                    <p className={`text-[10px] ${dimText}`}>
                      {[r.notes, r.createdByName].filter(Boolean).join(' • ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  aria-label="Hapus pengukuran"
                  className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* Official Source & Disclaimer */}
      {refData?.whoGrowth && (
        <Card className={`p-3.5 text-[10px] space-y-1 ${dimCard}`}>
          <p className="font-bold">Sumber Standar Pertumbuhan</p>
          <p className={dimText}>
            {refData.whoGrowth.source} • Diverifikasi: {formatDate(refData.whoGrowth.verifiedDate)}
          </p>
          <p className="text-slate-400 leading-relaxed">{refData.whoGrowth.disclaimer}</p>
        </Card>
      )}

      {/* Add Measurement Sheet */}
      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} title="Catat Tumbuh Kembang">
        <form onSubmit={handleSave} className="space-y-3">
          <Input
            label="Tanggal Ukur"
            type="date"
            value={form.measuredAt}
            onChange={(e) => setForm({ ...form, measuredAt: e.target.value })}
            required
          />
          <div className="grid grid-cols-3 gap-2">
            <Input
              label="Berat (kg)"
              type="number"
              step="0.01"
              placeholder="6.2"
              value={form.weightKg}
              onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
            />
            <Input
              label="Tinggi (cm)"
              type="number"
              step="0.1"
              placeholder="62.5"
              value={form.heightCm}
              onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
            />
            <Input
              label="L. Kepala (cm)"
              type="number"
              step="0.1"
              placeholder="40.5"
              value={form.headCircumferenceCm}
              onChange={(e) => setForm({ ...form, headCircumferenceCm: e.target.value })}
            />
          </div>
          <Textarea
            label="Catatan (opsional)"
            placeholder="Mis. Kontrol posyandu / dokter anak"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
          <p className="text-[10px] text-slate-400">
            Isi minimal satu ukuran. Usia dalam bulan dihitung otomatis dari tanggal lahir anak.
          </p>
          <Button type="submit" disabled={busy} className="w-full">
            Simpan Pengukuran
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
