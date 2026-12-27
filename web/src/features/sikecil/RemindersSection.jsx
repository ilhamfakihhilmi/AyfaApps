import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  Clock,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select, Textarea } from '../../components/FormFields';

const KIND_LABELS = {
  breastfeed: 'Menyusu',
  pumping: 'Pumping',
  diaper: 'Ganti Popok',
  medicine: 'Obat / Vitamin',
  custom: 'Custom',
  immunization: 'Imunisasi',
  checkup: 'Kontrol',
  growth: 'Timbang Bulanan',
};

const SCOPE_LABELS = {
  both: 'Keduanya',
  self: 'Saya',
  partner: 'Pasangan',
};

const PRESETS = [
  { kind: 'breastfeed', title: 'Menyusu tiap 3 jam', scheduleMode: 'interval', intervalMinutes: 180, recipientScope: 'both', important: false },
  { kind: 'pumping', title: 'Pumping tiap 3 jam', scheduleMode: 'interval', intervalMinutes: 180, recipientScope: 'self', important: false },
  { kind: 'diaper', title: 'Ganti Popok tiap 3 jam', scheduleMode: 'interval', intervalMinutes: 180, recipientScope: 'both', important: false },
  { kind: 'medicine', title: 'Obat / Vitamin (Tetap)', scheduleMode: 'fixed_times', fixedTimes: ['08:00', '20:00'], recipientScope: 'both', important: true },
  { kind: 'custom', title: 'Pengingat Custom', scheduleMode: 'one_time', intervalMinutes: 60, recipientScope: 'both', important: false },
];

function toLocalDateTimeInput(dateOrIso) {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatClock(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function RemindersSection({ child, nightMode = false }) {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [evaluating, setEvaluating] = useState(false);
  const [form, setForm] = useState({
    kind: 'breastfeed',
    title: '',
    scheduleMode: 'interval',
    intervalMinutes: 180,
    fixedTimesText: '08:00, 20:00',
    nextTriggerAt: '',
    recipientScope: 'both',
    important: false,
    notes: '',
  });

  const { data: remindersData, isLoading } = useQuery({
    queryKey: ['childReminders', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/reminders`),
    enabled: Boolean(familyId && child?.id),
  });
  const reminders = Array.isArray(remindersData) ? remindersData : [];

  const { data: refData } = useQuery({
    queryKey: ['siKecilReference'],
    queryFn: () => api.get('/reference/si-kecil'),
    staleTime: 1000 * 60 * 60,
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['childReminders', familyId, child.id] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const openCreateFromPreset = (preset) => {
    setEditing(null);
    const mode = preset?.scheduleMode || 'interval';
    setForm({
      kind: preset?.kind || 'breastfeed',
      title: preset?.title || '',
      scheduleMode: mode,
      intervalMinutes: preset?.intervalMinutes || 180,
      fixedTimesText: (preset?.fixedTimes || ['08:00', '20:00']).join(', '),
      nextTriggerAt: mode === 'one_time' ? toLocalDateTimeInput(new Date(Date.now() + 5 * 60 * 1000)) : '',
      recipientScope: preset?.recipientScope || 'both',
      important: Boolean(preset?.important),
      notes: '',
    });
    setSheetOpen(true);
  };

  const openEdit = (rem) => {
    setEditing(rem);
    setForm({
      kind: rem.kind || 'custom',
      title: rem.title || '',
      scheduleMode: rem.scheduleMode || 'interval',
      intervalMinutes: rem.intervalMinutes || 180,
      fixedTimesText: Array.isArray(rem.fixedTimes) && rem.fixedTimes.length > 0 ? rem.fixedTimes.join(', ') : '08:00, 20:00',
      nextTriggerAt: rem.nextTriggerAt ? toLocalDateTimeInput(rem.nextTriggerAt) : '',
      recipientScope: rem.recipientScope || 'both',
      important: Boolean(rem.important),
      notes: rem.notes || '',
    });
    setSheetOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const fixedTimes = form.fixedTimesText
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d{2}:\d{2}$/.test(s));

    const payload = {
      kind: form.kind,
      title: form.title.trim(),
      notes: form.notes.trim(),
      scheduleMode: form.kind === 'medicine' ? (form.scheduleMode === 'interval' ? 'fixed_times' : form.scheduleMode) : form.scheduleMode,
      intervalMinutes: parseInt(form.intervalMinutes || '180', 10) || 180,
      fixedTimes,
      nextTriggerAt: form.scheduleMode === 'one_time' && form.nextTriggerAt ? new Date(form.nextTriggerAt).toISOString() : '',
      recipientScope: form.recipientScope,
      important: form.important,
    };

    try {
      if (editing) {
        await api.put(`/families/${familyId}/children/${child.id}/reminders/${editing.id}`, payload);
        toast('Pengingat diperbarui!', 'success');
      } else {
        await api.post(`/families/${familyId}/children/${child.id}/reminders`, payload);
        toast('Pengingat berhasil dibuat!', 'success');
      }
      if (payload.nextTriggerAt && new Date(payload.nextTriggerAt).getTime() <= Date.now() + 5000) {
        await api.post(`/families/${familyId}/notifications/evaluate`, {}).catch(() => {});
        await queryClient.refetchQueries({ queryKey: ['notifications'] });
      }
      refreshAll();
      setSheetOpen(false);
    } catch (err) {
      toast(err.message || 'Gagal menyimpan pengingat.', 'error');
    }
  };

  const handleToggleEnabled = async (rem) => {
    try {
      await api.put(`/families/${familyId}/children/${child.id}/reminders/${rem.id}`, {
        kind: rem.kind,
        title: rem.title,
        notes: rem.notes || '',
        scheduleMode: rem.scheduleMode,
        intervalMinutes: rem.intervalMinutes || 180,
        fixedTimes: rem.fixedTimes || [],
        recipientScope: rem.recipientScope,
        important: rem.important,
        enabled: !rem.enabled,
      });
      toast(!rem.enabled ? 'Pengingat diaktifkan.' : 'Pengingat dijeda.', 'info');
      refreshAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleAction = async (rem, action) => {
    try {
      await api.post(`/families/${familyId}/children/${child.id}/reminders/${rem.id}/action`, {
        action,
        snoozeMinutes: 15,
      });
      toast(action === 'done' ? 'Ditandai sudah — jadwal berikutnya diperbarui!' : 'Pengingat ditunda 15 menit.', 'success');
      refreshAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (rem) => {
    const ok = await confirm({
      title: `Hapus Pengingat "${rem.title}"?`,
      message: 'Jadwal pengingat ini akan dihentikan untuk kamu dan pasangan.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/reminders/${rem.id}`);
      toast('Pengingat dihapus.', 'info');
      refreshAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleEvaluateNow = async () => {
    setEvaluating(true);
    try {
      const res = await api.post(`/families/${familyId}/notifications/evaluate`, {});
      refreshAll();
      await queryClient.refetchQueries({ queryKey: ['notifications'] });
      if (res?.created > 0) {
        const permOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
        toast(
          permOk
            ? `${res.created} pengingat baru dikirim ke bar notifikasi HP & Kotak Masuk!`
            : `${res.created} pengingat baru masuk ke Kotak Masuk. Aktifkan izin notifikasi perangkat agar muncul di bar HP.`,
          permOk ? 'success' : 'info'
        );
      } else {
        toast('Semua pengingat & stok sudah dicek — belum ada peringatan yang jatuh tempo.', 'info');
      }
    } catch (err) {
      toast(err.message || 'Gagal memeriksa pengingat.', 'error');
    } finally {
      setEvaluating(false);
    }
  };

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="space-y-3.5">
      {/* Reliability Disclaimer Banner */}
      <Card className={`p-3.5 border-amber-300/70 bg-amber-50/80 dark:bg-amber-950/35 dark:border-amber-800/60 flex items-start gap-2.5 ${nightMode ? 'opacity-90' : ''}`}>
        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
        <p className="text-[11px] leading-relaxed text-amber-900 dark:text-amber-100">
          <strong>Catatan penting:</strong> Notifikasi push bisa terlambat atau tidak sampai — jangan jadikan satu-satunya penanda jadwal obat/vitamin. Gunakan Pusat Notifikasi di dalam aplikasi sebagai cadangan.
        </p>
      </Card>

      {/* 1-Tap Presets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold px-0.5">Tambah Cepat Pengingat</p>
          <Button variant="soft" onClick={handleEvaluateNow} disabled={evaluating} className="text-[11px] min-h-[34px] px-2.5">
            <RefreshCw className={`w-3.5 h-3.5 ${evaluating ? 'animate-spin' : ''}`} />
            Periksa Pengingat & Stok Sekarang
          </Button>
        </div>
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {PRESETS.map((p) => (
            <button
              key={p.title}
              type="button"
              onClick={() => openCreateFromPreset(p)}
              className={`whitespace-nowrap shrink-0 min-h-[38px] px-3 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
                nightMode
                  ? 'bg-[#121619] border-amber-900/40 text-amber-100'
                  : 'bg-white dark:bg-dark-card border-slate-200/80 dark:border-dark-border text-slate-700 dark:text-slate-200 hover:border-teal-deep'
              }`}
            >
              <Plus className="w-3.5 h-3.5 text-coral" /> {p.title}
            </button>
          ))}
        </div>
      </div>

      {/* Reminders List */}
      {isLoading ? (
        <Skeleton className="h-28" />
      ) : reminders.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="Belum ada pengingat rutin"
          description="Tambahkan pengingat menyusu, pumping, ganti popok, atau jadwal obat tetap (tidak bergeser otomatis)."
          action={
            <Button onClick={() => openCreateFromPreset(PRESETS[0])}>
              <Plus className="w-4 h-4" /> Buat Pengingat
            </Button>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {reminders.map((rem) => {
            const effectiveNext = rem.snoozedUntil || rem.nextTriggerAt;
            return (
              <Card key={rem.id} className={`p-3.5 space-y-2.5 ${!rem.enabled ? 'opacity-65' : ''} ${dimCard}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-extrabold truncate">{rem.title}</p>
                      <Badge tone="teal">{KIND_LABELS[rem.kind] || rem.kind}</Badge>
                      {rem.important && <Badge tone="coral">Penting</Badge>}
                      {rem.kind === 'medicine' && (
                        <Badge tone="amber">
                          <Lock className="w-3 h-3 mr-0.5 inline" /> Jadwal Tetap
                        </Badge>
                      )}
                    </div>
                    <p className={`text-[11px] flex items-center gap-1 flex-wrap ${dimText}`}>
                      <Clock className="w-3 h-3 shrink-0" />
                      {rem.scheduleMode === 'interval'
                        ? `Tiap ${rem.intervalMinutes} menit`
                        : rem.scheduleMode === 'fixed_times'
                          ? `Jam tetap: ${(rem.fixedTimes || []).join(', ') || '-'}`
                          : 'Sekali waktu'}
                      <span>• Penerima: {SCOPE_LABELS[rem.recipientScope] || 'Keduanya'}</span>
                    </p>
                    <p className={`text-[11px] ${dimText}`}>
                      {rem.snoozedUntil
                        ? `Ditunda hingga: ${formatClock(rem.snoozedUntil)}`
                        : `Berikutnya: ${formatClock(effectiveNext)}`}
                      {rem.lastCompletedByName ? ` • Terakhir oleh ${rem.lastCompletedByName}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleEnabled(rem)}
                    aria-label={rem.enabled ? 'Nonaktifkan pengingat' : 'Aktifkan pengingat'}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      rem.enabled
                        ? 'bg-teal-soft text-teal-deep border-teal-deep/20 dark:bg-teal-deep/40 dark:text-teal-200'
                        : 'bg-slate-100 text-slate-400 border-slate-200 dark:bg-dark-bg dark:border-dark-border'
                    }`}
                  >
                    {rem.enabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                  </button>
                </div>

                {rem.notes && <p className={`text-[11px] ${dimText}`}>{rem.notes}</p>}

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    variant="primary"
                    onClick={() => handleAction(rem, 'done')}
                    className="flex-1 text-xs min-h-[38px]"
                  >
                    <Check className="w-3.5 h-3.5" /> Sudah
                  </Button>
                  <Button
                    variant="soft"
                    onClick={() => handleAction(rem, 'snooze')}
                    className="flex-1 text-xs min-h-[38px]"
                  >
                    <Clock className="w-3.5 h-3.5" /> Tunda 15m
                  </Button>
                  <button
                    type="button"
                    onClick={() => openEdit(rem)}
                    className="min-h-[38px] px-2.5 rounded-xl bg-slate-100 dark:bg-dark-bg text-[11px] font-bold text-slate-600 dark:text-slate-300"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(rem)}
                    aria-label="Hapus pengingat"
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Official ASIP Storage Limits Info Card */}
      {refData?.asipStorage && (
        <Card className={`p-3.5 space-y-2 ${dimCard}`}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold">Batas Simpan ASIP Resmi (Peringatan Otomatis)</p>
            <Badge tone="sage">{refData.asipStorage.version}</Badge>
          </div>
          <div className="space-y-1 text-[11px]">
            {(refData.asipStorage.locations || []).map((loc) => (
              <p key={loc.code} className={dimText}>
                • <strong>{loc.label}</strong> ({loc.temperature}): {loc.idealLabel}
              </p>
            ))}
          </div>
          <p className="text-[10px] text-slate-400">
            Sumber: {refData.asipStorage.source} (diverifikasi {refData.asipStorage.verifiedDate}).
          </p>
        </Card>
      )}

      {/* Create / Edit Reminder Sheet */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing ? 'Edit Pengingat' : 'Buat Pengingat Si Kecil'}
      >
        <form onSubmit={handleSave} className="space-y-3">
          <Select
            label="Jenis Pengingat"
            value={form.kind}
            onChange={(e) => {
              const kind = e.target.value;
              setForm((prev) => ({
                ...prev,
                kind,
                scheduleMode: kind === 'medicine' ? 'fixed_times' : prev.scheduleMode,
                important: kind === 'medicine' ? true : prev.important,
              }));
            }}
            options={Object.entries(KIND_LABELS).map(([v, l]) => ({ value: v, label: l }))}
          />
          <Input
            label="Judul Pengingat"
            placeholder="Mis. Menyusu / Vitamin D"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <Select
            label="Pola Jadwal"
            value={form.scheduleMode}
            onChange={(e) => setForm({ ...form, scheduleMode: e.target.value })}
            options={
              form.kind === 'medicine'
                ? [
                    { value: 'fixed_times', label: 'Jam Tetap Harian (tidak bergeser otomatis)' },
                    { value: 'one_time', label: 'Sekali Waktu' },
                  ]
                : [
                    { value: 'interval', label: 'Berulang per Interval (geser otomatis saat dicatat)' },
                    { value: 'fixed_times', label: 'Jam Tetap Harian' },
                    { value: 'one_time', label: 'Sekali Waktu' },
                  ]
            }
          />

          {form.scheduleMode === 'interval' && (
            <Input
              label="Interval (menit)"
              type="number"
              min="1"
              value={form.intervalMinutes}
              onChange={(e) => setForm({ ...form, intervalMinutes: e.target.value })}
              required
            />
          )}
          {form.scheduleMode === 'fixed_times' && (
            <Input
              label="Jam Tetap (pisahkan dengan koma, format HH:MM)"
              placeholder="08:00, 20:00"
              value={form.fixedTimesText}
              onChange={(e) => setForm({ ...form, fixedTimesText: e.target.value })}
              required
            />
          )}
          {form.scheduleMode === 'one_time' && (
            <Input
              label="Waktu Pengingat"
              type="datetime-local"
              value={form.nextTriggerAt}
              onChange={(e) => setForm({ ...form, nextTriggerAt: e.target.value })}
              required
            />
          )}

          <Select
            label="Penerima"
            value={form.recipientScope}
            onChange={(e) => setForm({ ...form, recipientScope: e.target.value })}
            options={[
              { value: 'both', label: 'Keduanya (Saya & Pasangan)' },
              { value: 'self', label: 'Saya saja' },
              { value: 'partner', label: 'Pasangan saja' },
            ]}
          />

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-cream/80 dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border cursor-pointer">
            <input
              type="checkbox"
              checked={form.important}
              onChange={(e) => setForm({ ...form, important: e.target.checked })}
              className="w-4 h-4 mt-0.5 accent-coral rounded"
            />
            <span className="text-xs leading-snug">
              <strong>Tandai Penting</strong> — tetap dikirim walau sedang jam tenang.
            </span>
          </label>

          {form.kind === 'medicine' && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-2">
              Jadwal obat/vitamin bersifat tetap dan <strong>tidak bergeser otomatis</strong> saat dicatat. AyFa tidak menyarankan dosis obat.
            </p>
          )}

          <Textarea
            label="Catatan (opsional)"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
          <Button type="submit" className="w-full">
            {editing ? 'Simpan Perubahan' : 'Simpan Pengingat'}
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
