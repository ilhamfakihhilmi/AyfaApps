import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Baby,
  CalendarClock,
  Camera,
  Check,
  CheckSquare,
  Heart,
  Plus,
  Square,
  Star,
  Stethoscope,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, formatRupiah, todayKey } from '../../lib/format';
import { compressImageToDataUrl } from '../../lib/homeCard';
import { parseVoiceDate } from '../../lib/voiceTx';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select, Textarea } from '../../components/FormFields';
import { VoiceCaptureBar } from '../../components/VoiceCaptureBar';
import { CHECKLIST_CATEGORIES, averageRating, computePregnancyStats } from './siKecilUtils';

const PREG_TABS = [
  { id: 'ringkasan', label: 'Ringkasan' },
  { id: 'kontrol', label: 'Kontrol & USG' },
  { id: 'checklist', label: 'Checklist' },
  { id: 'nama', label: 'Ide Nama' },
];

export function PregnancySection({ child, readOnly = false, onOpenBorn, onEditHPL }) {
  const { familyId, user, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('ringkasan');
  const [chkCat, setChkCat] = useState('all');

  // Visit sheet
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitForm, setVisitForm] = useState({
    visitDate: todayKey(),
    nextVisitDate: '',
    providerName: '',
    clinic: '',
    gestationalWeek: '',
    weightKg: '',
    bloodPressure: '',
    notes: '',
    usgImage: '',
  });
  const [usgBusy, setUsgBusy] = useState(false);
  const [lightboxImg, setLightboxImg] = useState('');
  const usgInputRef = useRef(null);

  // Checklist add sheet
  const [chkOpen, setChkOpen] = useState(false);
  const [chkForm, setChkForm] = useState({ category: 'tas_ibu', title: '' });

  // Name idea add sheet
  const [nameOpen, setNameOpen] = useState(false);
  const [nameForm, setNameForm] = useState({ name: '', gender: 'unisex', meaning: '', note: '' });

  // Delivery Goal sheets
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalMode, setGoalMode] = useState('create'); // create | link
  const [goalForm, setGoalForm] = useState({ name: `Dana Persalinan ${child.nickname || child.name}`, targetAmount: 20000000, monthlyTarget: 3000000 });
  const [selectedGoalId, setSelectedGoalId] = useState(child.pregnancy?.deliveryGoalId || '');
  const [contribOpen, setContribOpen] = useState(false);
  const [contribAmount, setContribAmount] = useState(0);
  const [contribWalletId, setContribWalletId] = useState('');

  const stats = computePregnancyStats(child.pregnancy);

  const { data: visits = [], isLoading: visLoad } = useQuery({
    queryKey: ['pregnancyVisits', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/pregnancy-visits`),
    enabled: Boolean(familyId && child.id),
  });

  const { data: goals = [] } = useQuery({
    queryKey: ['goals', familyId],
    queryFn: () => api.get(`/families/${familyId}/goals`),
    enabled: Boolean(familyId),
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', familyId],
    queryFn: () => api.get(`/families/${familyId}/wallets`),
    enabled: Boolean(familyId) && contribOpen,
  });

  const { data: members = [] } = useQuery({
    queryKey: ['members', familyId],
    queryFn: () => api.get(`/families/${familyId}/members`),
    enabled: Boolean(familyId),
  });

  const memberNameMap = Object.fromEntries(members.map((m) => [m.uid, m.displayName]));
  const linkedGoal = goals.find((g) => g.id === child.pregnancy?.deliveryGoalId) || null;
  const checklist = child.pregnancy?.checklist || [];
  const checkedCount = checklist.filter((it) => it.checked).length;
  const filteredChecklist = chkCat === 'all' ? checklist : checklist.filter((it) => it.category === chkCat);
  const nameIdeas = [...(child.pregnancy?.nameIdeas || [])].sort((a, b) => {
    if (a.chosen !== b.chosen) return a.chosen ? -1 : 1;
    return averageRating(b.ratings) - averageRating(a.ratings);
  });

  const nextVisit = visits
    .filter((v) => v.nextVisitDate && v.nextVisitDate >= todayKey())
    .sort((a, b) => a.nextVisitDate.localeCompare(b.nextVisitDate))[0];

  const refreshChild = () => queryClient.invalidateQueries({ queryKey: ['children', familyId] });

  // --- USG Photo Picker ---
  const handlePickUSG = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUsgBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setVisitForm((f) => ({ ...f, usgImage: dataUrl }));
      toast('Foto USG siap disimpan secara privat.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUsgBusy(false);
    }
  };

  const handleAddVisit = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/pregnancy-visits`, {
        ...visitForm,
        gestationalWeek: parseInt(visitForm.gestationalWeek || '0', 10) || (stats.weeks ?? 0),
        weightKg: parseFloat(visitForm.weightKg || '0') || 0,
      });
      toast('Catatan kontrol & USG tersimpan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['pregnancyVisits', familyId, child.id] });
      setVisitForm({
        visitDate: todayKey(),
        nextVisitDate: '',
        providerName: '',
        clinic: '',
        gestationalWeek: '',
        weightKg: '',
        bloodPressure: '',
        notes: '',
        usgImage: '',
      });
      setVisitOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteVisit = async (visitId) => {
    const ok = await confirm({
      title: 'Hapus Riwayat Kontrol & USG?',
      message: 'Catatan kontrol kehamilan beserta foto USG privat di dalamnya akan dihapus.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/children/${child.id}/pregnancy-visits/${visitId}`);
    toast('Catatan kontrol dihapus.', 'info');
    queryClient.invalidateQueries({ queryKey: ['pregnancyVisits', familyId, child.id] });
  };

  // --- Checklist ---
  const handleToggleChecklist = async (item) => {
    if (readOnly) return;
    await api.put(`/families/${familyId}/children/${child.id}/checklist/${item.id}`, { checked: !item.checked });
    refreshChild();
  };

  const handleAddChecklist = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/checklist`, chkForm);
      toast('Item checklist ditambahkan!', 'success');
      setChkForm({ category: chkForm.category, title: '' });
      setChkOpen(false);
      refreshChild();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteChecklist = async (itemId) => {
    const ok = await confirm({
      title: 'Hapus Item Checklist?',
      message: 'Item ini akan dihapus dari checklist persalinan.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/children/${child.id}/checklist/${itemId}`);
    refreshChild();
  };

  // --- Name Ideas ---
  const handleAddName = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/name-ideas`, nameForm);
      toast('Ide nama disimpan!', 'success');
      setNameForm({ name: '', gender: 'unisex', meaning: '', note: '' });
      setNameOpen(false);
      refreshChild();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleRateName = async (ideaId, rating) => {
    if (readOnly) return;
    try {
      await api.post(`/families/${familyId}/children/${child.id}/name-ideas/${ideaId}/rate`, { rating });
      refreshChild();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleChooseName = async (idea) => {
    if (readOnly) return;
    try {
      await api.post(`/families/${familyId}/children/${child.id}/name-ideas/${idea.id}/choose`, { chosen: !idea.chosen });
      toast(!idea.chosen ? `"${idea.name}" dipilih bersama!` : 'Pilihan nama dibatalkan.', 'success');
      refreshChild();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteName = async (ideaId) => {
    const ok = await confirm({
      title: 'Hapus Ide Nama?',
      message: 'Ide nama beserta rating dari pasangan akan dihapus.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/children/${child.id}/name-ideas/${ideaId}`);
    refreshChild();
  };

  // --- Delivery Goal ---
  const handleSaveDeliveryGoal = async (e) => {
    e.preventDefault();
    try {
      const payload =
        goalMode === 'create'
          ? {
              createNew: true,
              name: goalForm.name,
              targetAmount: goalForm.targetAmount,
              monthlyTarget: goalForm.monthlyTarget,
            }
          : { createNew: false, goalId: selectedGoalId };
      await api.post(`/families/${familyId}/children/${child.id}/delivery-goal`, payload);
      toast('Budget persalinan terhubung ke Goal!', 'success');
      queryClient.invalidateQueries({ queryKey: ['goals', familyId] });
      refreshChild();
      setGoalOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleContributeGoal = async (e) => {
    e.preventDefault();
    if (!linkedGoal) return;
    try {
      await api.post(`/families/${familyId}/goals/${linkedGoal.id}/contribute`, {
        walletId: contribWalletId || wallets[0]?.id || '',
        amount: contribAmount,
      });
      toast('Setoran dana persalinan berhasil dicatat!', 'success');
      queryClient.invalidateQueries({ queryKey: ['goals', familyId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      setContribAmount(0);
      setContribOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {PREG_TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`whitespace-nowrap shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-bold ${
              tab === t.id
                ? 'bg-teal-deep text-white'
                : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Ringkasan & Budget Persalinan */}
      {tab === 'ringkasan' && (
        <div className="space-y-3.5">
          {/* Pregnancy Hero Card */}
          <div className="rounded-3xl bg-gradient-to-br from-[#0F4C5C] via-[#1B6B7D] to-[#C96348] text-white p-5 shadow-soft relative overflow-hidden">
            <div className="absolute -right-8 -top-8 w-32 h-32 rounded-full bg-white/15 blur-2xl pointer-events-none" />
            <div className="relative space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-white/85 flex items-center gap-1">
                    <Baby className="w-3.5 h-3.5" /> {readOnly ? 'Riwayat Kehamilan' : 'Mode Kehamilan'}
                  </p>
                  <p className="text-2xl font-extrabold tracking-tight mt-0.5">
                    {stats.weeks !== null ? `${stats.weeks} Minggu ${stats.days} Hari` : child.name}
                  </p>
                </div>
                {stats.trimester && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/20 backdrop-blur-sm">
                    Trimester {stats.trimester}
                  </span>
                )}
              </div>

              {stats.hpl && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-white/90">
                    <span>HPL: <strong>{formatDate(stats.hpl)}</strong></span>
                    <span>
                      {readOnly
                        ? 'Selesai (Sudah Lahir)'
                        : stats.daysToHpl >= 0
                          ? `${stats.daysToHpl} hari lagi`
                          : `Lewat ${Math.abs(stats.daysToHpl)} hari`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/25 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white transition-all"
                      style={{ width: `${readOnly ? 100 : stats.progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {!readOnly && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onOpenBorn}
                    className="min-h-[40px] px-4 rounded-xl bg-white text-teal-deep text-xs font-extrabold flex items-center gap-1.5 shadow-sm active:scale-95 transition-transform"
                  >
                    <Heart className="w-4 h-4 text-coral" /> Sudah Lahir
                  </button>
                  <button
                    type="button"
                    onClick={onEditHPL}
                    className="min-h-[40px] px-3.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold backdrop-blur-sm"
                  >
                    Ubah HPL / Profil
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Quick Stats Row */}
          <div className="grid grid-cols-2 gap-3">
            <Card onClick={() => setTab('checklist')} className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Checklist Persalinan</p>
              <p className="text-lg font-extrabold text-teal-deep dark:text-teal-300 mt-0.5">
                {checkedCount}/{checklist.length}
              </p>
              <p className="text-[10px] text-slate-500">item siap</p>
            </Card>
            <Card onClick={() => setTab('nama')} className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Ide Nama Bayi</p>
              <p className="text-lg font-extrabold text-coral-dark dark:text-coral mt-0.5">
                {nameIdeas.length}
              </p>
              <p className="text-[10px] text-slate-500 truncate">
                {nameIdeas.find((n) => n.chosen)?.name || 'belum dipilih'}
              </p>
            </Card>
          </div>

          {/* Next Visit Reminder */}
          {!readOnly && nextVisit && (
            <Card onClick={() => setTab('kontrol')} className="p-3.5 flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center shrink-0">
                <CalendarClock className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">Jadwal Kontrol Berikutnya</p>
                <p className="text-[11px] text-slate-500 truncate">
                  {formatDate(nextVisit.nextVisitDate)} {nextVisit.providerName ? `• ${nextVisit.providerName}` : ''}
                </p>
              </div>
              <Badge tone="teal">Pengingat</Badge>
            </Card>
          )}

          {/* Budget Persalinan terhubung ke Goal */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-coral" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Budget Persalinan</h3>
              </div>
              <Badge tone={linkedGoal ? 'sage' : 'slate'}>{linkedGoal ? 'Terhubung Goal' : 'Belum terhubung'}</Badge>
            </div>

            {linkedGoal ? (
              <div className="space-y-2.5">
                <div className="flex justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-100">{linkedGoal.name}</span>
                  <span className="font-extrabold text-teal-deep dark:text-teal-300">{linkedGoal.progressPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-deep to-coral"
                    style={{ width: `${Math.min(100, linkedGoal.progressPct)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>{formatRupiah(linkedGoal.currentAmount)} / {formatRupiah(linkedGoal.targetAmount)}</span>
                  <span>
                    {linkedGoal.estimatedMonths === 0
                      ? 'Tercapai'
                      : linkedGoal.estimatedMonths > 0
                        ? `±${linkedGoal.estimatedMonths} bln lagi`
                        : ''}
                  </span>
                </div>
                {!readOnly && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <Button
                      variant="soft"
                      className="text-xs"
                      onClick={() => {
                        setContribWalletId(wallets[0]?.id || '');
                        setContribOpen(true);
                      }}
                    >
                      Setor ke Goal
                    </Button>
                    <Button
                      variant="ghost"
                      className="text-xs border border-slate-200 dark:border-dark-border"
                      onClick={() => {
                        setGoalMode('link');
                        setSelectedGoalId(linkedGoal.id);
                        setGoalOpen(true);
                      }}
                    >
                      Ganti Goal
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hubungkan dengan Goal tabungan agar dana persalinan langsung terpantau di Keuangan & Beranda.
                </p>
                {!readOnly && (
                  <Button
                    variant="soft"
                    className="w-full text-xs"
                    onClick={() => {
                      setGoalMode('create');
                      setGoalOpen(true);
                    }}
                  >
                    <Plus className="w-4 h-4" /> Buat / Hubungkan Goal Persalinan
                  </Button>
                )}
              </div>
            )}
          </Card>

          <p className="text-[10px] text-slate-400 dark:text-slate-500 text-center px-2 leading-relaxed">
            Catatan: AyFa hanya mencatat dan mengingatkan jadwal — bukan pengganti konsultasi dokter/bidan dan tidak memberikan diagnosis.
          </p>
        </div>
      )}

      {/* 2. Jadwal Kontrol & Hasil USG */}
      {tab === 'kontrol' && (
        <div className="space-y-3">
          {!readOnly && (
            <Button onClick={() => setVisitOpen(true)} className="w-full text-xs">
              <Plus className="w-4 h-4" /> Catat Kontrol / Hasil USG
            </Button>
          )}
          {visLoad ? (
            <Skeleton className="h-28" />
          ) : visits.length === 0 ? (
            <EmptyState
              icon={Stethoscope}
              title="Belum ada catatan kontrol"
              description="Simpan jadwal kontrol, catatan dokter/bidan, dan foto USG secara privat."
            />
          ) : (
            visits.map((v) => (
              <Card key={v.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{formatDate(v.visitDate)}</p>
                      {v.gestationalWeek > 0 && <Badge tone="teal">Minggu {v.gestationalWeek}</Badge>}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      {[v.providerName, v.clinic].filter(Boolean).join(' • ') || 'Pemeriksaan rutin'}
                    </p>
                  </div>
                  {!readOnly && (
                    <button onClick={() => handleDeleteVisit(v.id)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {(v.weightKg > 0 || v.bloodPressure) && (
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {v.weightKg > 0 && <Badge tone="slate">BB Ibu: {v.weightKg} kg</Badge>}
                    {v.bloodPressure && <Badge tone="slate">TD: {v.bloodPressure}</Badge>}
                  </div>
                )}

                {v.notes && <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{v.notes}</p>}

                {v.usgImage && (
                  <button
                    type="button"
                    onClick={() => setLightboxImg(v.usgImage)}
                    className="block w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-dark-border bg-black/5"
                  >
                    <img src={v.usgImage} alt="Foto USG privat" className="max-h-48 w-full object-cover" />
                  </button>
                )}

                {v.nextVisitDate && (
                  <p className="text-[11px] font-semibold text-teal-deep dark:text-teal-300 pt-1.5 border-t border-slate-100 dark:border-dark-border">
                    Kontrol berikutnya: {formatDate(v.nextVisitDate)}
                  </p>
                )}
              </Card>
            ))
          )}
        </div>
      )}

      {/* 3. Checklist Tas Persalinan & Perlengkapan */}
      {tab === 'checklist' && (
        <div className="space-y-3">
          <Card className="p-3.5 space-y-2 bg-teal-soft/50 dark:bg-teal-deep/25">
            <div className="flex justify-between text-xs font-bold text-teal-deep dark:text-teal-100">
              <span>Progres Persiapan</span>
              <span>{checkedCount}/{checklist.length} siap</span>
            </div>
            <div className="h-2 rounded-full bg-white/80 dark:bg-dark-bg overflow-hidden">
              <div
                className="h-full rounded-full bg-teal-deep dark:bg-teal-300 transition-all"
                style={{ width: `${checklist.length ? Math.round((checkedCount / checklist.length) * 100) : 0}%` }}
              />
            </div>
          </Card>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {CHECKLIST_CATEGORIES.map((c) => (
              <button
                key={c.id}
                onClick={() => setChkCat(c.id)}
                className={`whitespace-nowrap shrink-0 min-h-[36px] px-3 rounded-xl text-[11px] font-bold ${
                  chkCat === c.id
                    ? 'bg-coral text-white'
                    : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {!readOnly && (
            <Button variant="soft" onClick={() => setChkOpen(true)} className="w-full text-xs">
              <Plus className="w-4 h-4" /> Tambah Item Checklist
            </Button>
          )}

          <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
            {filteredChecklist.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">Belum ada item di kategori ini.</div>
            ) : (
              filteredChecklist.map((it) => (
                <div key={it.id} className="p-3 flex items-center gap-3">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => handleToggleChecklist(it)}
                    className="touch-target -ml-1.5 flex items-center justify-center text-teal-deep dark:text-teal-300 disabled:opacity-60"
                    aria-label="Tandai siap"
                  >
                    {it.checked ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-slate-400" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={`text-xs font-semibold ${it.checked ? 'line-through text-slate-400' : 'text-slate-900 dark:text-slate-100'}`}>
                      {it.title}
                    </p>
                  </div>
                  {!readOnly && (
                    <button onClick={() => handleDeleteChecklist(it.id)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {/* 4. Ide Nama Bayi */}
      {tab === 'nama' && (
        <div className="space-y-3">
          {!readOnly && (
            <Button onClick={() => setNameOpen(true)} className="w-full text-xs">
              <Plus className="w-4 h-4" /> Tambah Ide Nama Bayi
            </Button>
          )}
          {nameIdeas.length === 0 ? (
            <EmptyState
              icon={Heart}
              title="Belum ada ide nama"
              description="Simpan kandidat nama, beri rating berdua dengan pasangan, lalu pilih bersama."
            />
          ) : (
            nameIdeas.map((idea) => {
              const myRating = idea.ratings?.[user?.uid] || 0;
              const avg = averageRating(idea.ratings);
              const partnerEntries = Object.entries(idea.ratings || {}).filter(([uid]) => uid !== user?.uid);
              return (
                <Card
                  key={idea.id}
                  className={`p-4 space-y-2.5 ${idea.chosen ? 'border-coral/60 bg-coral-soft/35 dark:bg-coral/10' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">{idea.name}</p>
                        <Badge tone={idea.gender === 'P' ? 'coral' : idea.gender === 'L' ? 'teal' : 'slate'}>
                          {idea.gender === 'L' ? 'Laki-laki' : idea.gender === 'P' ? 'Perempuan' : 'Unisex'}
                        </Badge>
                        {idea.chosen && <Badge tone="sage"><Check className="w-3 h-3" /> Pilihan Berdua</Badge>}
                      </div>
                      {idea.meaning && <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">&ldquo;{idea.meaning}&rdquo;</p>}
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Diusulkan {idea.createdByName} {avg > 0 ? `• Rata-rata ${avg.toFixed(1)}/5` : ''}
                      </p>
                    </div>
                    {!readOnly && (
                      <button onClick={() => handleDeleteName(idea.id)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Rating Bintang */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-dark-border flex-wrap">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          disabled={readOnly}
                          onClick={() => handleRateName(idea.id, star)}
                          aria-label={`Beri rating ${star}`}
                          className="w-9 h-9 rounded-lg flex items-center justify-center active:scale-90 transition-transform disabled:opacity-70"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              star <= myRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => handleChooseName(idea)}
                        className={`min-h-[34px] px-3 rounded-xl text-[11px] font-bold ${
                          idea.chosen
                            ? 'bg-emerald-600 text-white'
                            : 'bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-100'
                        }`}
                      >
                        {idea.chosen ? 'Terpilih' : 'Pilih Nama'}
                      </button>
                    )}
                  </div>

                  {partnerEntries.length > 0 && (
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Rating pasangan:{' '}
                      {partnerEntries.map(([uid, val]) => `${memberNameMap[uid] || 'Pasangan'} ${val}/5`).join(', ')}
                    </p>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* --- Bottom Sheets --- */}
      <BottomSheet open={visitOpen} onClose={() => setVisitOpen(false)} title="Catat Kontrol & USG">
        <VoiceCaptureBar
          open={visitOpen}
          exampleHint='Contoh: "kontrol berikutnya tanggal 20 januari 2027"'
          onTranscript={(txt) => {
            const d = parseVoiceDate(txt);
            setVisitForm((f) => ({
              ...f,
              notes: f.notes ? `${f.notes}\n${txt}` : txt,
              nextVisitDate: d.found ? d.date : f.nextVisitDate,
            }));
          }}
        />
        <form onSubmit={handleAddVisit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Tanggal Kontrol" type="date" value={visitForm.visitDate} onChange={(e) => setVisitForm({ ...visitForm, visitDate: e.target.value })} required />
            <Input label="Jadwal Berikutnya" type="date" value={visitForm.nextVisitDate} onChange={(e) => setVisitForm({ ...visitForm, nextVisitDate: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Dokter / Bidan" placeholder="dr. Rina Sp.OG" value={visitForm.providerName} onChange={(e) => setVisitForm({ ...visitForm, providerName: e.target.value })} />
            <Input label="RS / Klinik / Puskesmas" value={visitForm.clinic} onChange={(e) => setVisitForm({ ...visitForm, clinic: e.target.value })} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Input label="Minggu" type="number" placeholder={String(stats.weeks ?? '')} value={visitForm.gestationalWeek} onChange={(e) => setVisitForm({ ...visitForm, gestationalWeek: e.target.value })} />
            <Input label="BB Ibu (kg)" type="number" step="0.1" value={visitForm.weightKg} onChange={(e) => setVisitForm({ ...visitForm, weightKg: e.target.value })} />
            <Input label="Tensi" placeholder="110/70" value={visitForm.bloodPressure} onChange={(e) => setVisitForm({ ...visitForm, bloodPressure: e.target.value })} />
          </div>
          <Textarea label="Catatan Dokter / Bidan" value={visitForm.notes} onChange={(e) => setVisitForm({ ...visitForm, notes: e.target.value })} />

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Foto USG (Privat — Tanpa Link Publik)</p>
            <div className="flex items-center gap-3">
              {visitForm.usgImage && (
                <img src={visitForm.usgImage} alt="Preview USG" className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-dark-border" />
              )}
              <Button type="button" variant="soft" disabled={usgBusy} onClick={() => usgInputRef.current?.click()} className="text-xs">
                <Camera className="w-4 h-4" /> {usgBusy ? 'Memproses...' : visitForm.usgImage ? 'Ganti Foto USG' : 'Unggah Foto USG'}
              </Button>
              {visitForm.usgImage && (
                <button type="button" onClick={() => setVisitForm((f) => ({ ...f, usgImage: '' }))} className="text-xs text-rose-500 font-semibold">
                  Hapus
                </button>
              )}
              <input ref={usgInputRef} type="file" accept="image/*" className="hidden" onChange={handlePickUSG} />
            </div>
          </div>

          <Button type="submit" className="w-full">Simpan Catatan Kontrol</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={chkOpen} onClose={() => setChkOpen(false)} title="Tambah Item Checklist">
        <form onSubmit={handleAddChecklist} className="space-y-3">
          <Select
            label="Kategori"
            value={chkForm.category}
            onChange={(e) => setChkForm({ ...chkForm, category: e.target.value })}
            options={CHECKLIST_CATEGORIES.filter((c) => c.id !== 'all').map((c) => ({ value: c.id, label: c.label }))}
          />
          <Input label="Nama Barang / Dokumen" value={chkForm.title} onChange={(e) => setChkForm({ ...chkForm, title: e.target.value })} required />
          <Button type="submit" className="w-full">Simpan Item</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={nameOpen} onClose={() => setNameOpen(false)} title="Tambah Ide Nama Bayi">
        <form onSubmit={handleAddName} className="space-y-3">
          <Input label="Nama" value={nameForm.name} onChange={(e) => setNameForm({ ...nameForm, name: e.target.value })} required />
          <Select
            label="Jenis Kelamin"
            value={nameForm.gender}
            onChange={(e) => setNameForm({ ...nameForm, gender: e.target.value })}
            options={[
              { value: 'unisex', label: 'Unisex' },
              { value: 'L', label: 'Laki-laki' },
              { value: 'P', label: 'Perempuan' },
            ]}
          />
          <Input label="Makna / Arti" value={nameForm.meaning} onChange={(e) => setNameForm({ ...nameForm, meaning: e.target.value })} />
          <Input label="Catatan" value={nameForm.note} onChange={(e) => setNameForm({ ...nameForm, note: e.target.value })} />
          <Button type="submit" className="w-full">Simpan Ide Nama</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={goalOpen} onClose={() => setGoalOpen(false)} title="Budget Persalinan (Goal)">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg mb-3">
          <button
            type="button"
            onClick={() => setGoalMode('create')}
            className={`min-h-[38px] rounded-lg text-xs font-bold ${goalMode === 'create' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'}`}
          >
            Buat Goal Baru
          </button>
          <button
            type="button"
            onClick={() => setGoalMode('link')}
            className={`min-h-[38px] rounded-lg text-xs font-bold ${goalMode === 'link' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'}`}
          >
            Pilih Goal Ada
          </button>
        </div>
        <form onSubmit={handleSaveDeliveryGoal} className="space-y-3">
          {goalMode === 'create' ? (
            <>
              <Input label="Nama Goal" value={goalForm.name} onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })} required />
              <MoneyInput label="Target Dana Persalinan" value={goalForm.targetAmount} onChange={(v) => setGoalForm({ ...goalForm, targetAmount: v })} />
              <MoneyInput label="Target Tabung / Bulan" value={goalForm.monthlyTarget} onChange={(v) => setGoalForm({ ...goalForm, monthlyTarget: v })} />
            </>
          ) : (
            <Select
              label="Pilih Goal"
              value={selectedGoalId}
              onChange={(e) => setSelectedGoalId(e.target.value)}
              options={[
                { value: '', label: '— Lepas hubungan —' },
                ...goals.map((g) => ({ value: g.id, label: `${g.name} (${formatRupiah(g.currentAmount)}/${formatRupiah(g.targetAmount)})` })),
              ]}
            />
          )}
          <Button type="submit" className="w-full">Simpan Koneksi Goal</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={contribOpen} onClose={() => setContribOpen(false)} title={`Setor ${linkedGoal?.name || 'Goal'}`}>
        <form onSubmit={handleContributeGoal} className="space-y-3">
          <MoneyInput label="Nominal Setoran" value={contribAmount} onChange={setContribAmount} />
          <Select
            label="Dari Wallet"
            value={contribWalletId}
            onChange={(e) => setContribWalletId(e.target.value)}
            options={wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatRupiah(w.balanceIdr)})` }))}
          />
          <Button type="submit" className="w-full">Konfirmasi Setoran</Button>
        </form>
      </BottomSheet>

      {/* Private USG Lightbox */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg('')}
          className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label="Tutup foto"
            onClick={() => setLightboxImg('')}
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img src={lightboxImg} alt="Foto USG privat" className="max-h-[85vh] max-w-full rounded-2xl object-contain" />
        </div>
      )}
    </div>
  );
}
