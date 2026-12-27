import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Baby,
  Bell,
  ChevronLeft,
  FileDown,
  History,
  MoonStar,
  Plus,
  SunMedium,
  Trash2,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, todayKey } from '../../lib/format';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select, Textarea } from '../../components/FormFields';
import { PregnancySection } from './PregnancySection';
import { BabyDailySection } from './BabyDailySection';
import { GrowthSection } from './GrowthSection';
import { ImmunizationSection } from './ImmunizationSection';
import { MpasiSection } from './MpasiSection';
import { MilestoneSection } from './MilestoneSection';
import { HealthDocSection } from './HealthDocSection';
import { ChildNeedsSection } from './ChildNeedsSection';
import { RemindersSection } from './RemindersSection';
import { NotificationCenterSheet } from './NotificationCenterSheet';
import { computeChildAgeLabel, computeHPLFromHPHT, computePregnancyStats } from './siKecilUtils';

export function SiKecilPage() {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: children = [], isLoading } = useQuery({
    queryKey: ['children', familyId],
    queryFn: () => api.get(`/families/${familyId}/children`),
    enabled: Boolean(familyId),
  });

  const { data: notifSummary } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get('/notifications?limit=20'),
    enabled: Boolean(familyId),
  });
  const unreadNotifCount = notifSummary?.unreadCount || 0;

  const [selectedId, setSelectedId] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [editChildOpen, setEditChildOpen] = useState(false);
  const [bornOpen, setBornOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [highlightNotifId, setHighlightNotifId] = useState('');
  const [pregTab, setPregTab] = useState('kehamilan'); // 'kehamilan' | 'pengingat'
  const [babyTab, setBabyTab] = useState('harian'); // 'harian' | 'asip' | 'pengingat' | 'tumbuh' | 'imunisasi' | 'mpasi' | 'momen' | 'kesehatan' | 'dokumen' | 'kebutuhan'
  const [pdfBusy, setPdfBusy] = useState(false);

  // Auto-open notification confirmation screen or run OS notification action button (Sudah / Tunda 15m)
  useEffect(() => {
    const openNotif = searchParams.get('openNotif');
    const nid = searchParams.get('notifId');
    const action = searchParams.get('action');

    if (openNotif === '1') {
      setNotifOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('openNotif');
      setSearchParams(next, { replace: true });
      return;
    }

    if (nid) {
      const next = new URLSearchParams(searchParams);
      next.delete('notifId');
      next.delete('action');
      setSearchParams(next, { replace: true });

      if (action === 'done' || action === 'snooze') {
        api
          .post(`/notifications/${nid}/action`, { action, snoozeMinutes: 15 })
          .then(() => {
            queryClient.invalidateQueries({ queryKey: ['notifications'] });
            queryClient.invalidateQueries({ queryKey: ['childReminders', familyId] });
            toast(
              action === 'done' ? 'Pengingat ditandai sudah!' : 'Pengingat ditunda 15 menit.',
              'success'
            );
          })
          .catch((err) => {
            setHighlightNotifId(nid);
            setNotifOpen(true);
            toast(err.message || 'Buka layar konfirmasi untuk melanjutkan.', 'info');
          });
      } else {
        setHighlightNotifId(nid);
        setNotifOpen(true);
      }
    }
  }, [searchParams, setSearchParams, queryClient, familyId, toast]);

  // Throttled smart alert evaluation on Si Kecil mount (every 5 minutes)
  useEffect(() => {
    if (!familyId) return;
    const key = `ayfa_eval_alerts_${familyId}`;
    const last = parseInt(sessionStorage.getItem(key) || '0', 10);
    if (Date.now() - last < 5 * 60 * 1000) return;
    sessionStorage.setItem(key, String(Date.now()));
    api.post(`/families/${familyId}/notifications/evaluate`, {})
      .then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }))
      .catch(() => {});
  }, [familyId, queryClient]);

  const handleExportPDF = async () => {
    if (!activeChild) return;
    setPdfBusy(true);
    try {
      const slug = (activeChild.name || activeChild.id).toLowerCase().replace(/\s+/g, '-');
      await api.download(`/families/${familyId}/children/${activeChild.id}/export.pdf`, `ringkasan-dokter-${slug}.pdf`);
      toast('Ringkasan PDF untuk dokter berhasil diunduh!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPdfBusy(false);
    }
  };
  const [nightMode, setNightMode] = useState(() => localStorage.getItem('ayfa_sikecil_night_mode') === 'true');

  const toggleNightMode = () => {
    setNightMode((prev) => {
      const next = !prev;
      localStorage.setItem('ayfa_sikecil_night_mode', String(next));
      toast(next ? 'Mode Malam Redup aktif — nyaman untuk catat tengah malam.' : 'Mode Malam Redup nonaktif.', 'info');
      return next;
    });
  };

  const [newForm, setNewForm] = useState({
    name: '',
    nickname: '',
    mode: 'pregnancy',
    gender: 'unknown',
    hpht: '',
    hpl: '',
    birthDate: todayKey(),
    birthWeightGrams: '',
    birthLengthCm: '',
  });

  const [editForm, setEditForm] = useState({
    name: '',
    nickname: '',
    gender: 'unknown',
    hpht: '',
    hpl: '',
    birthDate: '',
  });

  const [bornForm, setBornForm] = useState({
    name: '',
    nickname: '',
    gender: 'L',
    birthDate: todayKey(),
    birthWeightGrams: '',
    birthLengthCm: '',
    birthNotes: '',
  });

  useEffect(() => {
    if (children.length > 0 && !children.some((c) => c.id === selectedId)) {
      setSelectedId(children[0].id);
    }
  }, [children, selectedId]);

  const activeChild = children.find((c) => c.id === selectedId) || children[0] || null;
  const refreshChildren = () => queryClient.invalidateQueries({ queryKey: ['children', familyId] });

  const handleCreateChild = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...newForm,
        birthWeightGrams: parseInt(newForm.birthWeightGrams || '0', 10) || 0,
        birthLengthCm: parseFloat(newForm.birthLengthCm || '0') || 0,
      };
      const created = await api.post(`/families/${familyId}/children`, payload);
      toast('Profil Si Kecil berhasil dibuat!', 'success');
      refreshChildren();
      if (created?.id) setSelectedId(created.id);
      setNewForm({
        name: '',
        nickname: '',
        mode: 'pregnancy',
        gender: 'unknown',
        hpht: '',
        hpl: '',
        birthDate: todayKey(),
        birthWeightGrams: '',
        birthLengthCm: '',
      });
      setAddOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const openEdit = () => {
    if (!activeChild) return;
    setEditForm({
      name: activeChild.name || '',
      nickname: activeChild.nickname || '',
      gender: activeChild.gender || 'unknown',
      hpht: activeChild.pregnancy?.hpht || '',
      hpl: activeChild.pregnancy?.hpl || '',
      birthDate: activeChild.birthDate || '',
    });
    setEditChildOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!activeChild) return;
    try {
      await api.put(`/families/${familyId}/children/${activeChild.id}`, editForm);
      toast('Profil diperbarui!', 'success');
      refreshChildren();
      setEditChildOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const openBorn = () => {
    if (!activeChild) return;
    const chosenIdea = activeChild.pregnancy?.nameIdeas?.find((n) => n.chosen);
    setBornForm({
      name: chosenIdea?.name || activeChild.name || '',
      nickname: activeChild.nickname || '',
      gender: chosenIdea?.gender === 'L' || chosenIdea?.gender === 'P' ? chosenIdea.gender : activeChild.gender === 'L' || activeChild.gender === 'P' ? activeChild.gender : 'L',
      birthDate: todayKey(),
      birthWeightGrams: '',
      birthLengthCm: '',
      birthNotes: '',
    });
    setBornOpen(true);
  };

  const handleMarkBorn = async (e) => {
    e.preventDefault();
    if (!activeChild) return;
    try {
      await api.post(`/families/${familyId}/children/${activeChild.id}/born`, {
        ...bornForm,
        birthWeightGrams: parseInt(bornForm.birthWeightGrams || '0', 10) || 0,
        birthLengthCm: parseFloat(bornForm.birthLengthCm || '0') || 0,
      });
      toast('Selamat atas kelahiran Si Kecil! Riwayat kehamilan tetap tersimpan.', 'success');
      refreshChildren();
      setBornOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteChild = async () => {
    if (!activeChild) return;
    const ok = await confirm({
      title: `Hapus Profil ${activeChild.nickname || activeChild.name}?`,
      message: 'Profil anak akan dihapus dari daftar aktif. Pastikan kamu benar-benar ingin menghapusnya.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/children/${activeChild.id}`);
    toast('Profil anak dihapus.', 'info');
    setSelectedId('');
    refreshChildren();
    setEditChildOpen(false);
  };

  const previewStats = computePregnancyStats({ hpht: newForm.hpht, hpl: newForm.hpl });

  return (
    <div
      className={`space-y-4 transition-all ${
        nightMode
          ? 'bg-[#090B0D] text-amber-100/90 -mx-3.5 sm:-mx-5 -mt-4 px-3.5 sm:px-5 pt-4 pb-8 min-h-[calc(100vh-4rem)] brightness-[0.88]'
          : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to="/"
            className="w-10 h-10 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"
            aria-label="Kembali ke Beranda"
          >
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className={`text-lg font-extrabold truncate ${nightMode ? 'text-amber-100' : 'text-slate-900 dark:text-slate-100'}`}>
              Si Kecil
            </h1>
            <p className={`text-[11px] truncate ${nightMode ? 'text-amber-200/60' : 'text-slate-500 dark:text-slate-400'}`}>
              {nightMode ? 'Mode Malam Redup aktif' : 'Kehamilan & tumbuh kembang buah hati'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setNotifOpen(true)}
            title="Pusat Notifikasi"
            aria-label="Pusat Notifikasi"
            className={`relative w-10 h-10 rounded-xl flex items-center justify-center border transition-colors ${
              nightMode
                ? 'bg-amber-900/30 border-amber-700/50 text-amber-200'
                : 'bg-white dark:bg-dark-card border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            <Bell className="w-4 h-4" />
            {unreadNotifCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-coral text-white text-[10px] font-extrabold flex items-center justify-center shadow">
                {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={toggleNightMode}
            title="Mode Malam Redup"
            aria-label="Mode Malam Redup"
            className={`w-10 h-10 rounded-xl flex items-center justify-center border transition-colors ${
              nightMode
                ? 'bg-amber-900/50 border-amber-700/60 text-amber-200'
                : 'bg-white dark:bg-dark-card border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            {nightMode ? <SunMedium className="w-4 h-4" /> : <MoonStar className="w-4 h-4" />}
          </button>
          <Button onClick={() => setAddOpen(true)} className="px-3 py-2 text-xs shrink-0">
            <Plus className="w-4 h-4" /> Anak
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-44" />
      ) : children.length === 0 ? (
        <EmptyState
          icon={Baby}
          title="Belum ada profil Si Kecil"
          description="Mulai pantau kehamilan (HPL, kontrol/USG, checklist, ide nama & budget) atau tambahkan profil bayi/balita."
          action={
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4" /> Tambah Si Kecil
            </Button>
          }
        />
      ) : (
        <>
          {/* Multi-child Switcher */}
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {children.map((ch) => (
              <button
                key={ch.id}
                onClick={() => setSelectedId(ch.id)}
                className={`whitespace-nowrap shrink-0 min-h-[42px] px-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 transition-all border ${
                  activeChild?.id === ch.id
                    ? 'bg-coral text-white border-coral shadow-sm'
                    : 'bg-white dark:bg-dark-card text-slate-700 dark:text-slate-200 border-slate-200/70 dark:border-dark-border'
                }`}
              >
                <Baby className="w-4 h-4" />
                <span>{ch.nickname || ch.name}</span>
                <span className="text-[10px] opacity-85">
                  {ch.mode === 'pregnancy' ? '• Hamil' : '• Bayi/Balita'}
                </span>
              </button>
            ))}
          </div>

          {activeChild?.mode === 'pregnancy' ? (
            <div className="space-y-3.5">
              <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${nightMode ? 'bg-[#121619] border-amber-900/30' : 'bg-white dark:bg-dark-card border-slate-200/70 dark:border-dark-border'}`}>
                {[
                  { id: 'kehamilan', label: 'Kehamilan' },
                  { id: 'pengingat', label: 'Pengingat' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPregTab(t.id)}
                    className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                      pregTab === t.id ? 'bg-teal-deep text-white' : nightMode ? 'text-amber-200/75' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {pregTab === 'pengingat' ? (
                <RemindersSection child={activeChild} nightMode={nightMode} />
              ) : (
                <PregnancySection
                  child={activeChild}
                  onOpenBorn={openBorn}
                  onEditHPL={openEdit}
                />
              )}
            </div>
          ) : activeChild ? (
            <div className="space-y-4">
              {/* Baby/Toddler Profile Header */}
              <div className="rounded-3xl bg-gradient-to-br from-teal-deep via-[#145d6f] to-[#0b3945] text-white p-5 shadow-soft space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge tone="coral">Bayi / Balita</Badge>
                    <h2 className="text-xl font-extrabold mt-2">{activeChild.name}</h2>
                    <p className="text-xs text-teal-100 mt-0.5">
                      Usia: {computeChildAgeLabel(activeChild.birthDate)}
                      {activeChild.birthDate ? ` • Lahir ${formatDate(activeChild.birthDate)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openEdit}
                    className="min-h-[36px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold"
                  >
                    Edit
                  </button>
                </div>

                {(activeChild.birthWeightGrams > 0 || activeChild.birthLengthCm > 0) && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {activeChild.birthWeightGrams > 0 && (
                      <span className="px-2.5 py-1 rounded-xl bg-white/15 font-semibold">
                        BB Lahir: {(activeChild.birthWeightGrams / 1000).toFixed(2)} kg
                      </span>
                    )}
                    {activeChild.birthLengthCm > 0 && (
                      <span className="px-2.5 py-1 rounded-xl bg-white/15 font-semibold">
                        PB Lahir: {activeChild.birthLengthCm} cm
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {activeChild.pregnancy && (
                    <button
                      type="button"
                      onClick={() => setHistoryOpen(true)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <History className="w-4 h-4" /> Riwayat Kehamilan
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={handleExportPDF}
                    className="min-h-[40px] px-3.5 rounded-xl bg-coral hover:bg-coral-dark text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <FileDown className="w-4 h-4" /> {pdfBusy ? 'Menyiapkan...' : 'Ekspor PDF Dokter'}
                  </button>
                </div>
              </div>

              {/* Bayi/Balita scrollable 10-tab navigation */}
              <div className={`flex gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-xl border ${nightMode ? 'bg-[#121619] border-amber-900/30' : 'bg-white dark:bg-dark-card border-slate-200/70 dark:border-dark-border'}`}>
                {[
                  { id: 'harian', label: 'Harian' },
                  { id: 'asip', label: 'ASIP' },
                  { id: 'pengingat', label: 'Pengingat' },
                  { id: 'tumbuh', label: 'Tumbuh' },
                  { id: 'imunisasi', label: 'Imunisasi' },
                  { id: 'mpasi', label: 'MPASI' },
                  { id: 'momen', label: 'Momen' },
                  { id: 'kesehatan', label: 'Kesehatan' },
                  { id: 'dokumen', label: 'Dokumen' },
                  { id: 'kebutuhan', label: 'Kebutuhan' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBabyTab(t.id)}
                    className={`whitespace-nowrap shrink-0 min-h-[38px] px-3 rounded-lg text-[11px] font-bold transition-colors ${
                      babyTab === t.id ? 'bg-teal-deep text-white' : nightMode ? 'text-amber-200/75' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Active Baby Section */}
              {(babyTab === 'harian' || babyTab === 'asip') && (
                <BabyDailySection child={activeChild} nightMode={nightMode} activeSection={babyTab} />
              )}
              {babyTab === 'pengingat' && (
                <RemindersSection child={activeChild} nightMode={nightMode} />
              )}
              {babyTab === 'tumbuh' && (
                <GrowthSection child={activeChild} nightMode={nightMode} />
              )}
              {babyTab === 'imunisasi' && (
                <ImmunizationSection child={activeChild} nightMode={nightMode} />
              )}
              {babyTab === 'mpasi' && (
                <MpasiSection child={activeChild} nightMode={nightMode} />
              )}
              {babyTab === 'momen' && (
                <MilestoneSection child={activeChild} nightMode={nightMode} />
              )}
              {(babyTab === 'kesehatan' || babyTab === 'dokumen') && (
                <HealthDocSection child={activeChild} mode={babyTab} nightMode={nightMode} />
              )}
              {babyTab === 'kebutuhan' && (
                <ChildNeedsSection child={activeChild} nightMode={nightMode} />
              )}
            </div>
          ) : null}
        </>
      )}

      {/* Add Child Bottom Sheet */}
      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} title="Tambah Si Kecil">
        <form onSubmit={handleCreateChild} className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
            {[
              { id: 'pregnancy', label: 'Mode Kehamilan' },
              { id: 'baby', label: 'Bayi / Balita' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setNewForm({ ...newForm, mode: m.id })}
                className={`min-h-[40px] rounded-lg text-xs font-bold ${
                  newForm.mode === m.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <Input
            label={newForm.mode === 'pregnancy' ? 'Nama Panggilan / Calon Si Kecil' : 'Nama Lengkap Anak'}
            placeholder={newForm.mode === 'pregnancy' ? 'Mis. Calon Adik' : 'Mis. Aisha Hana'}
            value={newForm.name}
            onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
            required={newForm.mode === 'baby'}
          />

          <Select
            label="Jenis Kelamin"
            value={newForm.gender}
            onChange={(e) => setNewForm({ ...newForm, gender: e.target.value })}
            options={[
              { value: 'unknown', label: 'Belum diketahui' },
              { value: 'L', label: 'Laki-laki' },
              { value: 'P', label: 'Perempuan' },
            ]}
          />

          {newForm.mode === 'pregnancy' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="HPHT (opsional)"
                  type="date"
                  value={newForm.hpht}
                  onChange={(e) => {
                    const hpht = e.target.value;
                    setNewForm({ ...newForm, hpht, hpl: hpht ? computeHPLFromHPHT(hpht) : newForm.hpl });
                  }}
                />
                <Input
                  label="HPL (Perkiraan Lahir)"
                  type="date"
                  value={newForm.hpl}
                  onChange={(e) => setNewForm({ ...newForm, hpl: e.target.value })}
                />
              </div>
              {previewStats.weeks !== null && (
                <p className="text-xs font-semibold text-teal-deep dark:text-teal-300 bg-teal-soft/60 dark:bg-teal-deep/25 rounded-xl px-3 py-2">
                  Perkiraan usia kehamilan: {previewStats.weeks} minggu {previewStats.days} hari (Trimester {previewStats.trimester})
                </p>
              )}
            </>
          ) : (
            <>
              <Input label="Tanggal Lahir" type="date" value={newForm.birthDate} onChange={(e) => setNewForm({ ...newForm, birthDate: e.target.value })} required />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Berat Lahir (gram)" type="number" placeholder="3200" value={newForm.birthWeightGrams} onChange={(e) => setNewForm({ ...newForm, birthWeightGrams: e.target.value })} />
                <Input label="Panjang Lahir (cm)" type="number" step="0.1" placeholder="49.5" value={newForm.birthLengthCm} onChange={(e) => setNewForm({ ...newForm, birthLengthCm: e.target.value })} />
              </div>
            </>
          )}

          <Button type="submit" className="w-full">Simpan Profil</Button>
        </form>
      </BottomSheet>

      {/* Edit Child Bottom Sheet */}
      <BottomSheet open={editChildOpen} onClose={() => setEditChildOpen(false)} title="Edit Profil Si Kecil">
        <form onSubmit={handleSaveEdit} className="space-y-3">
          <Input label="Nama" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required />
          <Input label="Panggilan" value={editForm.nickname} onChange={(e) => setEditForm({ ...editForm, nickname: e.target.value })} />
          <Select
            label="Jenis Kelamin"
            value={editForm.gender}
            onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
            options={[
              { value: 'unknown', label: 'Belum diketahui' },
              { value: 'L', label: 'Laki-laki' },
              { value: 'P', label: 'Perempuan' },
            ]}
          />
          {activeChild?.mode === 'pregnancy' ? (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="HPHT"
                type="date"
                value={editForm.hpht}
                onChange={(e) => {
                  const hpht = e.target.value;
                  setEditForm({ ...editForm, hpht, hpl: hpht ? computeHPLFromHPHT(hpht) : editForm.hpl });
                }}
              />
              <Input label="HPL" type="date" value={editForm.hpl} onChange={(e) => setEditForm({ ...editForm, hpl: e.target.value })} />
            </div>
          ) : (
            <Input label="Tanggal Lahir" type="date" value={editForm.birthDate} onChange={(e) => setEditForm({ ...editForm, birthDate: e.target.value })} />
          )}
          <div className="flex gap-2 pt-1">
            <Button type="button" variant="danger" onClick={handleDeleteChild} className="px-3">
              <Trash2 className="w-4 h-4" />
            </Button>
            <Button type="submit" className="flex-1">Simpan Perubahan</Button>
          </div>
        </form>
      </BottomSheet>

      {/* Mark Born Bottom Sheet */}
      <BottomSheet open={bornOpen} onClose={() => setBornOpen(false)} title="Selamat! Si Kecil Sudah Lahir">
        <form onSubmit={handleMarkBorn} className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Seluruh data kehamilan (HPL, jadwal kontrol, foto USG, checklist, dan ide nama) akan tetap tersimpan sebagai riwayat.
          </p>
          <Input label="Nama Lengkap Bayi" value={bornForm.name} onChange={(e) => setBornForm({ ...bornForm, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Tanggal Lahir" type="date" value={bornForm.birthDate} onChange={(e) => setBornForm({ ...bornForm, birthDate: e.target.value })} required />
            <Select
              label="Jenis Kelamin"
              value={bornForm.gender}
              onChange={(e) => setBornForm({ ...bornForm, gender: e.target.value })}
              options={[
                { value: 'L', label: 'Laki-laki' },
                { value: 'P', label: 'Perempuan' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Berat Lahir (gram)" type="number" placeholder="3200" value={bornForm.birthWeightGrams} onChange={(e) => setBornForm({ ...bornForm, birthWeightGrams: e.target.value })} />
            <Input label="Panjang Lahir (cm)" type="number" step="0.1" placeholder="49.5" value={bornForm.birthLengthCm} onChange={(e) => setBornForm({ ...bornForm, birthLengthCm: e.target.value })} />
          </div>
          <Textarea label="Catatan Kelahiran" value={bornForm.birthNotes} onChange={(e) => setBornForm({ ...bornForm, birthNotes: e.target.value })} />
          <Button type="submit" variant="coral" className="w-full">Simpan & Aktifkan Mode Bayi</Button>
        </form>
      </BottomSheet>

      {/* Pregnancy History Archive Sheet (when already born) */}
      <BottomSheet open={historyOpen} onClose={() => setHistoryOpen(false)} title="Riwayat Kehamilan">
        {activeChild?.pregnancy && (
          <PregnancySection child={activeChild} readOnly />
        )}
      </BottomSheet>

      <NotificationCenterSheet
        open={notifOpen}
        onClose={() => {
          setNotifOpen(false);
          setHighlightNotifId('');
        }}
        highlightNotifId={highlightNotifId}
      />
    </div>
  );
}
