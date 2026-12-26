import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Camera,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Syringe,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, todayKey } from '../../lib/format';
import { compressImageToDataUrl } from '../../lib/homeCard';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select, Textarea } from '../../components/FormFields';

const CATEGORY_META = {
  wajib_kemenkes: { label: 'Wajib Kemenkes', tone: 'teal' },
  rekomendasi_idai: { label: 'Rekomendasi IDAI', tone: 'coral' },
  khusus: { label: 'Khusus / Endemis', tone: 'amber' },
  custom: { label: 'Tambahan', tone: 'slate' },
};

function addDaysStr(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ImmunizationSection({ child, nightMode = false }) {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const today = todayKey();
  const soonCutoff = addDaysStr(today, 30);

  const [filter, setFilter] = useState('all'); // all | pending | done
  const [busyInit, setBusyInit] = useState(false);
  const [busySave, setBusySave] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [lightboxImg, setLightboxImg] = useState('');

  // Edit / Mark Done sheet
  const [editItem, setEditItem] = useState(null);
  const [editForm, setEditForm] = useState({
    status: 'done',
    givenDate: today,
    dueDate: '',
    provider: '',
    batchNumber: '',
    notes: '',
    proofImage: '',
  });
  const proofInputRef = useRef(null);

  // Manual Add sheet
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    vaccineName: '',
    doseLabel: 'Dosis 1',
    recommendedAgeMonths: '0',
    dueDate: '',
    notes: '',
  });

  const { data: refData } = useQuery({
    queryKey: ['siKecilRef'],
    queryFn: () => api.get('/reference/si-kecil'),
    staleTime: Infinity,
  });

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['childImmunizations', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/immunizations`),
    enabled: Boolean(familyId && child.id),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['childImmunizations', familyId] });

  const doneCount = items.filter((i) => i.status === 'done').length;
  const pct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  const reminders = useMemo(() => {
    return items.filter(
      (i) => i.status === 'pending' && i.dueDate && i.dueDate <= soonCutoff
    );
  }, [items, soonCutoff]);

  const filtered = useMemo(() => {
    if (filter === 'pending') return items.filter((i) => i.status === 'pending');
    if (filter === 'done') return items.filter((i) => i.status === 'done');
    return items;
  }, [items, filter]);

  const handleInitSchedule = async () => {
    setBusyInit(true);
    try {
      const res = await api.post(`/families/${familyId}/children/${child.id}/immunizations/init`);
      const added = res?.addedCount || 0;
      toast(
        added > 0
          ? `${added} jadwal imunisasi resmi IDAI & Kemenkes ditambahkan!`
          : 'Semua jadwal resmi IDAI & Kemenkes sudah termuat.',
        'success'
      );
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyInit(false);
    }
  };

  const openMarkDone = (item, defaultStatus = 'done') => {
    setEditItem(item);
    setEditForm({
      status: defaultStatus,
      givenDate: item.givenDate || today,
      dueDate: item.dueDate || '',
      provider: item.provider || '',
      batchNumber: item.batchNumber || '',
      notes: item.notes || '',
      proofImage: item.proofImage || '',
    });
  };

  const handlePickProof = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImgBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setEditForm((f) => ({ ...f, proofImage: dataUrl }));
      toast('Foto bukti siap disimpan secara privat.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setImgBusy(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editItem) return;
    setBusySave(true);
    try {
      await api.put(`/families/${familyId}/children/${child.id}/immunizations/${editItem.id}`, editForm);
      toast(
        editForm.status === 'done'
          ? `Imunisasi ${editItem.vaccineName} ditandai selesai!`
          : 'Data imunisasi diperbarui.',
        'success'
      );
      refresh();
      setEditItem(null);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusySave(false);
    }
  };

  const handleAddManual = async (e) => {
    e.preventDefault();
    setBusySave(true);
    try {
      await api.post(`/families/${familyId}/children/${child.id}/immunizations`, {
        vaccineName: addForm.vaccineName,
        doseLabel: addForm.doseLabel,
        recommendedAgeMonths: parseInt(addForm.recommendedAgeMonths || '0', 10) || 0,
        category: 'custom',
        dueDate: addForm.dueDate,
        status: 'pending',
        notes: addForm.notes,
      });
      toast('Jadwal imunisasi tambahan tersimpan!', 'success');
      refresh();
      setAddForm({ vaccineName: '', doseLabel: 'Dosis 1', recommendedAgeMonths: '0', dueDate: '', notes: '' });
      setAddOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusySave(false);
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Jadwal Imunisasi?',
      message: 'Catatan jadwal/riwayat imunisasi beserta foto bukti privatnya akan dihapus.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/immunizations/${id}`);
      toast('Jadwal imunisasi dihapus.', 'info');
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold">Imunisasi (IDAI / Kemenkes)</p>
          <p className={`text-[11px] ${dimText}`}>Jadwal, pengingat & foto bukti privat</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {items.length > 0 && (
            <button
              type="button"
              disabled={busyInit}
              onClick={handleInitSchedule}
              title="Sinkron Jadwal Resmi"
              aria-label="Sinkron Jadwal Resmi"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                nightMode ? 'bg-[#121619] border-amber-900/40 text-amber-200' : 'bg-white dark:bg-dark-card border-slate-200/70 dark:border-dark-border text-teal-deep dark:text-teal-200'
              }`}
            >
              <RefreshCw className={`w-4 h-4 ${busyInit ? 'animate-spin' : ''}`} />
            </button>
          )}
          <Button onClick={() => setAddOpen(true)} className="text-xs px-3 py-2">
            <Plus className="w-4 h-4" /> Tambah
          </Button>
        </div>
      </div>

      {/* Progress Summary */}
      {items.length > 0 && (
        <Card className={`p-3.5 space-y-2.5 ${dimCard}`}>
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-deep dark:text-teal-300" />
              Progres Imunisasi
            </p>
            <span className="text-xs font-extrabold text-teal-deep dark:text-teal-200">
              {doneCount} / {items.length} selesai ({pct}%)
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
            <div className="h-full rounded-full bg-teal-deep transition-all" style={{ width: `${pct}%` }} />
          </div>
        </Card>
      )}

      {/* Reminder Banner (overdue or due within 30 days) */}
      {reminders.length > 0 && (
        <Card className="p-3.5 bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 space-y-2">
          <p className="text-xs font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-amber-600 dark:text-amber-300" />
            Pengingat Terdekat / Terlewat ({reminders.length})
          </p>
          <div className="space-y-1.5">
            {reminders.slice(0, 3).map((r) => {
              const overdue = r.dueDate < today;
              return (
                <div key={r.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-amber-950 dark:text-amber-100 truncate">
                    {r.vaccineName} ({r.doseLabel || `${r.recommendedAgeMonths} bln`})
                  </span>
                  <Badge tone={overdue ? 'rose' : 'amber'}>
                    {overdue ? 'Terlewat' : 'Segera'} • {formatDate(r.dueDate)}
                  </Badge>
                </div>
              );
            })}
            {reminders.length > 3 && (
              <p className="text-[10px] text-amber-700 dark:text-amber-300">
                +{reminders.length - 3} jadwal lainnya menunggu.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Filter Pills */}
      {items.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
          {[
            { id: 'all', label: `Semua (${items.length})` },
            { id: 'pending', label: `Belum (${items.filter((i) => i.status === 'pending').length})` },
            { id: 'done', label: `Selesai (${doneCount})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`min-h-[36px] rounded-lg text-[11px] font-bold ${
                filter === f.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* List */}
      {isLoading ? (
        <Skeleton className="h-36" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Syringe}
          title="Jadwal imunisasi belum dimuat"
          description="Muat otomatis 30 jadwal resmi IDAI (2023/2024) & Kemenkes RI dengan tanggal perkiraan dari tanggal lahir Si Kecil."
          action={
            <Button onClick={handleInitSchedule} disabled={busyInit}>
              <ShieldCheck className="w-4 h-4" />
              {busyInit ? 'Memuat...' : 'Muat Jadwal Resmi IDAI & Kemenkes'}
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <Card className={`p-5 text-center text-xs ${dimCard}`}>
          Tidak ada imunisasi pada filter ini.
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const cat = CATEGORY_META[item.category] || CATEGORY_META.custom;
            const isDone = item.status === 'done';
            const isSkipped = item.status === 'skipped';
            const overdue = item.status === 'pending' && item.dueDate && item.dueDate < today;
            const soon = item.status === 'pending' && item.dueDate && item.dueDate >= today && item.dueDate <= soonCutoff;
            return (
              <Card
                key={item.id}
                className={`p-3.5 space-y-2.5 ${
                  overdue
                    ? 'border-rose-300 dark:border-rose-800/80'
                    : isDone
                      ? nightMode
                        ? 'bg-[#111816] border-emerald-900/40'
                        : 'bg-emerald-50/35 dark:bg-emerald-950/15 border-emerald-200/70 dark:border-emerald-900/40'
                      : dimCard
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-xs font-extrabold">{item.vaccineName}</p>
                      {item.doseLabel && <Badge tone="slate">{item.doseLabel}</Badge>}
                      <Badge tone={cat.tone}>{cat.label}</Badge>
                    </div>
                    <p className={`text-[11px] ${dimText}`}>
                      Usia anjuran: {item.recommendedAgeMonths === 0 ? 'Lahir' : `${item.recommendedAgeMonths} bln`}
                      {item.dueDate ? ` • Jadwal: ${formatDate(item.dueDate)}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {isDone ? (
                      <Badge tone="sage">Selesai</Badge>
                    ) : isSkipped ? (
                      <Badge tone="slate">Dilewati</Badge>
                    ) : overdue ? (
                      <Badge tone="rose">Terlewat</Badge>
                    ) : soon ? (
                      <Badge tone="amber">Segera</Badge>
                    ) : (
                      <Badge tone="slate">Belum</Badge>
                    )}
                  </div>
                </div>

                {(item.givenDate || item.provider || item.batchNumber || item.notes) && (
                  <p className={`text-[10px] leading-relaxed ${dimText}`}>
                    {[
                      item.givenDate ? `Diberikan: ${formatDate(item.givenDate)}` : '',
                      item.provider,
                      item.batchNumber ? `Batch: ${item.batchNumber}` : '',
                      item.notes,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2">
                    {item.proofImage && (
                      <button
                        type="button"
                        onClick={() => setLightboxImg(item.proofImage)}
                        className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200 dark:border-dark-border shrink-0"
                        title="Lihat foto bukti privat"
                      >
                        <img src={item.proofImage} alt={`Bukti ${item.vaccineName}`} className="w-full h-full object-cover" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openMarkDone(item, isDone ? 'done' : 'done')}
                      className={`min-h-[34px] px-3 rounded-xl text-[11px] font-bold flex items-center gap-1.5 ${
                        isDone
                          ? 'bg-slate-100 dark:bg-dark-bg text-slate-700 dark:text-slate-200'
                          : 'bg-teal-deep text-white'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {isDone ? 'Edit Bukti' : 'Tandai Selesai'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    aria-label="Hapus imunisasi"
                    className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Official Source & Disclaimer */}
      {refData?.immunization && (
        <Card className={`p-3.5 text-[10px] space-y-1 ${dimCard}`}>
          <p className="font-bold">Sumber Jadwal Imunisasi</p>
          <p className={dimText}>
            {refData.immunization.source} • Diverifikasi: {formatDate(refData.immunization.verifiedDate)}
          </p>
          <p className="text-slate-400 leading-relaxed">{refData.immunization.disclaimer}</p>
        </Card>
      )}

      {/* Mark Done / Edit Immunization Sheet */}
      <BottomSheet
        open={Boolean(editItem)}
        onClose={() => setEditItem(null)}
        title={editItem ? `Catat: ${editItem.vaccineName}` : 'Catat Imunisasi'}
      >
        <form onSubmit={handleSaveEdit} className="space-y-3">
          <Select
            label="Status"
            value={editForm.status}
            onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
            options={[
              { value: 'done', label: 'Sudah Diberikan (Selesai)' },
              { value: 'pending', label: 'Belum Diberikan' },
              { value: 'skipped', label: 'Dilewati / Ditunda' },
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Tanggal Pemberian"
              type="date"
              value={editForm.givenDate}
              onChange={(e) => setEditForm({ ...editForm, givenDate: e.target.value })}
            />
            <Input
              label="Jadwal Perkiraan"
              type="date"
              value={editForm.dueDate}
              onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Dokter / Klinik / Posyandu"
              placeholder="Mis. RSIA Harapan"
              value={editForm.provider}
              onChange={(e) => setEditForm({ ...editForm, provider: e.target.value })}
            />
            <Input
              label="No. Batch (opsional)"
              placeholder="Mis. A1234"
              value={editForm.batchNumber}
              onChange={(e) => setEditForm({ ...editForm, batchNumber: e.target.value })}
            />
          </div>
          <Textarea
            label="Catatan (opsional)"
            value={editForm.notes}
            onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
          />

          {/* Private Proof Photo */}
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Foto Bukti Imunisasi (Privat, tanpa link publik)
            </p>
            <input
              ref={proofInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePickProof}
            />
            {editForm.proofImage ? (
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-dark-border">
                <img src={editForm.proofImage} alt="Preview bukti" className="w-full h-36 object-cover" />
                <button
                  type="button"
                  onClick={() => setEditForm((f) => ({ ...f, proofImage: '' }))}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={imgBusy}
                onClick={() => proofInputRef.current?.click()}
                className="w-full min-h-[46px] rounded-2xl border border-dashed border-slate-300 dark:border-dark-border text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                {imgBusy ? 'Memproses foto...' : 'Unggah Foto Buku KIA / Stiker Vaksin'}
              </button>
            )}
          </div>

          <Button type="submit" disabled={busySave || imgBusy} className="w-full">
            Simpan Status Imunisasi
          </Button>
        </form>
      </BottomSheet>

      {/* Add Manual Vaccine Sheet */}
      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} title="Tambah Imunisasi">
        <form onSubmit={handleAddManual} className="space-y-3">
          <Input
            label="Nama Vaksin"
            placeholder="Mis. Dengue / Meningokokus"
            value={addForm.vaccineName}
            onChange={(e) => setAddForm({ ...addForm, vaccineName: e.target.value })}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Label Dosis"
              placeholder="Mis. Dosis 1"
              value={addForm.doseLabel}
              onChange={(e) => setAddForm({ ...addForm, doseLabel: e.target.value })}
            />
            <Input
              label="Usia Anjuran (bln)"
              type="number"
              value={addForm.recommendedAgeMonths}
              onChange={(e) => setAddForm({ ...addForm, recommendedAgeMonths: e.target.value })}
            />
          </div>
          <Input
            label="Tanggal Jadwal (opsional)"
            type="date"
            value={addForm.dueDate}
            onChange={(e) => setAddForm({ ...addForm, dueDate: e.target.value })}
          />
          <Textarea
            label="Catatan (opsional)"
            value={addForm.notes}
            onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })}
          />
          <Button type="submit" disabled={busySave} className="w-full">
            Simpan Jadwal
          </Button>
        </form>
      </BottomSheet>

      {/* Lightbox for Private Proof Image */}
      {lightboxImg && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxImg('')}
        >
          <button
            type="button"
            onClick={() => setLightboxImg('')}
            className="absolute top-5 right-5 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImg}
            alt="Foto bukti imunisasi privat"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
