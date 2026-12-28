import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookHeart,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  MessageCircleHeart,
  Pencil,
  Plus,
  Share2,
  Shuffle,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, formatRupiah, todayKey } from '../../lib/format';
import {
  computeSplitPreview,
  getDailyReflectionPrompt,
  loadDiscussedCardIds,
  pickNextRandomCardIndex,
  toggleDiscussedCard,
} from '../../lib/berduaUtils';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select, Textarea } from '../../components/FormFields';
import { PrivateSpacePanel } from './PrivateSpacePanel';

const TABS = [
  { id: 'pribadi', label: 'Ruang Pribadi' },
  { id: 'kartu', label: 'Kartu Obrolan' },
  { id: 'timeline', label: 'Love Timeline' },
  { id: 'jurnal', label: 'Jurnal' },
  { id: 'split', label: 'Split Biaya' },
  { id: 'persetujuan', label: 'Persetujuan' },
];

const CARD_CATS = ['Semua', 'Keuangan', 'Impian', 'Apresiasi', 'Refleksi', 'Seru', 'Keluarga'];
const MOOD_FILTERS = ['Semua', 'hangat', 'bersyukur', 'tenang', 'rindu', 'lelah'];
const MILESTONE_OPTIONS = [
  { value: 'kenangan', label: 'Kenangan' },
  { value: 'pernikahan', label: 'Pernikahan' },
  { value: 'lamaran', label: 'Lamaran' },
  { value: 'liburan', label: 'Liburan' },
  { value: 'rumah', label: 'Rumah' },
  { value: 'sikecil', label: 'Si Kecil' },
];
const MILESTONE_LABELS = Object.fromEntries(MILESTONE_OPTIONS.map((m) => [m.value, m.label]));
const SPLIT_PRESETS = [
  { label: '50/50', val: 50 },
  { label: '60/40', val: 60 },
  { label: '70/30', val: 70 },
  { label: '100/0', val: 100 },
  { label: '0/100', val: 0 },
];

function emptyJournalForm(prompt = '') {
  return {
    title: '',
    content: '',
    mood: 'hangat',
    date: todayKey(),
    reflectionPrompt: prompt || getDailyReflectionPrompt(),
  };
}

function emptyTimelineForm() {
  return { title: '', date: todayKey(), story: '', milestoneType: 'kenangan' };
}

function emptySplitForm() {
  return { title: '', totalAmount: 0, husbandPct: 50, date: todayKey() };
}

function emptyApprovalForm() {
  return { title: '', description: '', amount: 0, category: 'Rumah Tangga' };
}

export function BerduaPage() {
  const [params, setParams] = useSearchParams();
  const urlTab = params.get('tab');
  const initial = TABS.some((t) => t.id === urlTab) ? urlTab : 'pribadi';
  const [active, setActive] = useState(initial);
  const { familyId, user, toast, confirm } = useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (urlTab && TABS.some((t) => t.id === urlTab) && urlTab !== active) {
      setActive(urlTab);
    }
  }, [urlTab, active]);

  const [cardCat, setCardCat] = useState('Semua');
  const [onlyUndiscussed, setOnlyUndiscussed] = useState(false);
  const [cardIdx, setCardIdx] = useState(0);
  const [discussedIds, setDiscussedIds] = useState(() => loadDiscussedCardIds(familyId));

  useEffect(() => {
    setDiscussedIds(loadDiscussedCardIds(familyId));
  }, [familyId]);

  const [moodFilter, setMoodFilter] = useState('Semua');
  const [sheet, setSheet] = useState(null);
  const [editingJournalId, setEditingJournalId] = useState('');
  const [editingTimelineId, setEditingTimelineId] = useState('');

  const dailyPrompt = useMemo(() => getDailyReflectionPrompt(), []);
  const [jrnForm, setJrnForm] = useState(() => emptyJournalForm(dailyPrompt));
  const [tmlForm, setTmlForm] = useState(emptyTimelineForm);
  const [splForm, setSplForm] = useState(emptySplitForm);
  const [aprForm, setAprForm] = useState(emptyApprovalForm);

  const switchTab = (id) => {
    setActive(id);
    setParams({ tab: id }, { replace: true });
  };

  const { data: cards = [] } = useQuery({
    queryKey: ['cards', familyId, cardCat],
    queryFn: () => api.get(`/families/${familyId}/conversation-cards?category=${encodeURIComponent(cardCat)}`),
    enabled: Boolean(familyId),
  });
  const { data: journals = [], isLoading: jLoad } = useQuery({
    queryKey: ['journals', familyId],
    queryFn: () => api.get(`/families/${familyId}/journals`),
    enabled: Boolean(familyId),
  });
  const { data: timeline = [], isLoading: tLoad } = useQuery({
    queryKey: ['timeline', familyId],
    queryFn: () => api.get(`/families/${familyId}/timeline`),
    enabled: Boolean(familyId),
  });
  const { data: splits = [], isLoading: sLoad } = useQuery({
    queryKey: ['splits', familyId],
    queryFn: () => api.get(`/families/${familyId}/splits`),
    enabled: Boolean(familyId),
  });
  const { data: approvals = [], isLoading: aLoad } = useQuery({
    queryKey: ['approvals', familyId],
    queryFn: () => api.get(`/families/${familyId}/approvals`),
    enabled: Boolean(familyId),
  });

  const visibleCards = useMemo(() => {
    if (!onlyUndiscussed) return cards;
    return cards.filter((c) => !discussedIds.includes(c.id));
  }, [cards, onlyUndiscussed, discussedIds]);

  const safeCardIdx = visibleCards.length > 0 ? cardIdx % visibleCards.length : 0;
  const activeCard = visibleCards.length > 0 ? visibleCards[safeCardIdx] : null;
  const discussedInCat = useMemo(
    () => cards.filter((c) => discussedIds.includes(c.id)).length,
    [cards, discussedIds]
  );

  const filteredJournals = useMemo(() => {
    if (moodFilter === 'Semua') return journals;
    return journals.filter((j) => String(j.mood || '').toLowerCase() === moodFilter);
  }, [journals, moodFilter]);

  const pendingApprovalsCount = useMemo(
    () => approvals.filter((a) => a.status === 'pending').length,
    [approvals]
  );

  const unsettledSplitTotal = useMemo(
    () => splits.reduce((sum, sp) => sum + (!sp.settled ? Number(sp.totalAmount || 0) : 0), 0),
    [splits]
  );

  const splitPreview = useMemo(
    () => computeSplitPreview(splForm.totalAmount, splForm.husbandPct),
    [splForm.totalAmount, splForm.husbandPct]
  );

  const openAddSheet = (tab) => {
    if (tab === 'jurnal') {
      setEditingJournalId('');
      setJrnForm(emptyJournalForm(dailyPrompt));
    } else if (tab === 'timeline') {
      setEditingTimelineId('');
      setTmlForm(emptyTimelineForm());
    } else if (tab === 'split') {
      setSplForm(emptySplitForm());
    } else if (tab === 'persetujuan') {
      setAprForm(emptyApprovalForm());
    }
    setSheet(tab);
  };

  const handleToggleDiscussed = (cardId) => {
    const next = toggleDiscussedCard(familyId, cardId);
    setDiscussedIds(next);
    if (onlyUndiscussed && next.includes(cardId)) {
      setCardIdx(0);
    }
  };

  const handleShareCard = async (card) => {
    const text = `Kartu Obrolan AyFa (${card.category}):\n"${card.question}"\n\nTip: ${card.tip}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Kartu Obrolan AyFa', text });
      } else {
        await navigator.clipboard?.writeText(text);
        toast('Pertanyaan disalin ke clipboard!', 'success');
      }
    } catch {
      try {
        await navigator.clipboard?.writeText(text);
        toast('Pertanyaan disalin ke clipboard!', 'success');
      } catch {
        // user cancelled share
      }
    }
  };

  const handleCardToJournal = (card) => {
    setEditingJournalId('');
    setJrnForm({
      title: `Obrolan: ${card.category}`,
      content: `${card.question}\n\nJawaban / catatan kami:\n`,
      mood: 'hangat',
      date: todayKey(),
      reflectionPrompt: card.question,
    });
    setSheet('jurnal');
  };

  const handleSaveJournal = async (e) => {
    e.preventDefault();
    try {
      if (editingJournalId) {
        await api.put(`/families/${familyId}/journals/${editingJournalId}`, jrnForm);
        toast('Jurnal diperbarui!', 'success');
      } else {
        await api.post(`/families/${familyId}/journals`, jrnForm);
        toast('Jurnal tersimpan!', 'success');
      }
      setEditingJournalId('');
      setJrnForm(emptyJournalForm(dailyPrompt));
      queryClient.invalidateQueries({ queryKey: ['journals', familyId] });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleSaveTimeline = async (e) => {
    e.preventDefault();
    try {
      if (editingTimelineId) {
        await api.put(`/families/${familyId}/timeline/${editingTimelineId}`, tmlForm);
        toast('Momen diperbarui!', 'success');
      } else {
        await api.post(`/families/${familyId}/timeline`, tmlForm);
        toast('Momen ditambahkan!', 'success');
      }
      setEditingTimelineId('');
      setTmlForm(emptyTimelineForm());
      queryClient.invalidateQueries({ queryKey: ['timeline', familyId] });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleSaveSplit = async (e) => {
    e.preventDefault();
    if (!splForm.totalAmount || splForm.totalAmount <= 0) {
      toast('Total biaya harus lebih dari 0.', 'error');
      return;
    }
    try {
      await api.post(`/families/${familyId}/splits`, splForm);
      toast('Split biaya tersimpan!', 'success');
      setSplForm(emptySplitForm());
      queryClient.invalidateQueries({ queryKey: ['splits', familyId] });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleSaveApproval = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/approvals`, aprForm);
      toast('Pengajuan dikirim ke pasangan!', 'success');
      setAprForm(emptyApprovalForm());
      queryClient.invalidateQueries({ queryKey: ['approvals', familyId] });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const decideApproval = async (id, status) => {
    try {
      await api.post(`/families/${familyId}/approvals/${id}/decide`, { status });
      toast(status === 'approved' ? 'Pengajuan disetujui!' : 'Pengajuan ditolak.', 'info');
      queryClient.invalidateQueries({ queryKey: ['approvals', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const settleSplit = async (id) => {
    try {
      await api.post(`/families/${familyId}/splits/${id}/settle`, {});
      toast('Split biaya ditandai lunas!', 'success');
      queryClient.invalidateQueries({ queryKey: ['splits', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const delItem = async (col, qKey, id) => {
    const titleMap = {
      journals: 'Hapus Jurnal?',
      timeline: 'Hapus Momen Timeline?',
      splits: 'Hapus Split Biaya?',
      approvals: 'Hapus Pengajuan?',
    };
    const ok = await confirm({
      title: titleMap[col] || 'Hapus Item?',
      message: 'Riwayat yang dihapus tidak lagi tampil di ruang Berdua.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/${col}/${id}`);
      toast('Item dihapus.', 'info');
      queryClient.invalidateQueries({ queryKey: [qKey, familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Berdua</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Ruang pribadi aman & kebersamaan pasangan</p>
        </div>
        {['timeline', 'jurnal', 'split', 'persetujuan'].includes(active) && (
          <Button onClick={() => openAddSheet(active)} className="px-3 py-2 text-xs">
            <Plus className="w-4 h-4" /> Tambah
          </Button>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => switchTab(t.id)}
            className={`whitespace-nowrap shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              active === t.id
                ? 'bg-coral text-white'
                : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>{t.label}</span>
            {t.id === 'persetujuan' && pendingApprovalsCount > 0 && (
              <span
                className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
                  active === t.id ? 'bg-white text-coral-dark' : 'bg-coral text-white'
                }`}
              >
                {pendingApprovalsCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {active === 'pribadi' && <PrivateSpacePanel />}

      {active === 'kartu' && (
        <div className="space-y-3.5">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {CARD_CATS.map((cat) => (
              <button
                key={cat}
                onClick={() => {
                  setCardCat(cat);
                  setCardIdx(0);
                }}
                className={`whitespace-nowrap shrink-0 min-h-[36px] px-3 rounded-full text-[11px] font-bold ${
                  cardCat === cat
                    ? 'bg-teal-deep text-white'
                    : 'bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              Progress: <strong>{discussedInCat}/{cards.length}</strong> kartu dibahas
            </span>
            <button
              type="button"
              onClick={() => {
                setOnlyUndiscussed((v) => !v);
                setCardIdx(0);
              }}
              className={`min-h-[32px] px-2.5 rounded-full font-bold border transition-colors ${
                onlyUndiscussed
                  ? 'bg-coral text-white border-coral'
                  : 'bg-white dark:bg-dark-card border-slate-200 dark:border-dark-border text-slate-600 dark:text-slate-300'
              }`}
            >
              {onlyUndiscussed ? 'Menampilkan Belum Dibahas' : 'Filter Belum Dibahas'}
            </button>
          </div>

          <AnimatePresence mode="wait">
            {activeCard ? (
              <motion.div
                key={activeCard.id}
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, scale: 0.97 }}
                transition={{ duration: 0.2 }}
                className="rounded-3xl bg-gradient-to-br from-coral via-[#d96d51] to-teal-deep text-white p-6 min-h-[240px] flex flex-col justify-between shadow-soft"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/20">
                      {activeCard.category}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/20 tabular-nums">
                      {safeCardIdx + 1} / {visibleCards.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {discussedIds.includes(activeCard.id) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/85 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Dibahas
                      </span>
                    )}
                    <MessageCircleHeart className="w-5 h-5 opacity-90" />
                  </div>
                </div>
                <p className="text-lg font-extrabold leading-snug my-4">{activeCard.question}</p>
                <div className="space-y-3">
                  <p className="text-xs text-white/90 bg-black/15 rounded-xl p-3">
                    Tip: {activeCard.tip}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleDiscussed(activeCard.id)}
                      className="min-h-[36px] px-3 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {discussedIds.includes(activeCard.id) ? 'Batalkan Tanda' : 'Tandai Dibahas'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCardToJournal(activeCard)}
                      className="min-h-[36px] px-3 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold flex items-center gap-1.5"
                    >
                      <BookHeart className="w-3.5 h-3.5" /> Tulis ke Jurnal
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShareCard(activeCard)}
                      className="min-h-[36px] px-3 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold flex items-center gap-1.5"
                    >
                      <Share2 className="w-3.5 h-3.5" /> Salin
                    </button>
                  </div>
                </div>
              </motion.div>
            ) : (
              <EmptyState
                icon={MessageCircleHeart}
                title={onlyUndiscussed ? 'Semua kartu di kategori ini sudah dibahas!' : 'Belum ada kartu'}
                description="Pilih kategori lain atau matikan filter Belum Dibahas untuk mengulang."
              />
            )}
          </AnimatePresence>

          {visibleCards.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              <Button
                variant="soft"
                onClick={() => setCardIdx((i) => (i - 1 + visibleCards.length) % visibleCards.length)}
                className="text-xs px-2"
              >
                <ChevronLeft className="w-4 h-4" /> Sebelumnya
              </Button>
              <Button
                onClick={() => setCardIdx(pickNextRandomCardIndex(visibleCards.length, safeCardIdx))}
                className="text-xs px-2"
              >
                <Shuffle className="w-4 h-4" /> Acak
              </Button>
              <Button
                variant="soft"
                onClick={() => setCardIdx((i) => (i + 1) % visibleCards.length)}
                className="text-xs px-2"
              >
                Berikutnya <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>
      )}

      {active === 'timeline' && (
        <div className="space-y-3">
          {tLoad ? (
            <Skeleton className="h-32" />
          ) : timeline.length === 0 ? (
            <EmptyState icon={Heart} title="Love Timeline masih kosong" description="Abadikan tonggak perjalanan indah kalian berdua." />
          ) : (
            <div className="border-l-2 border-coral/40 pl-4 space-y-4 ml-2">
              {timeline.map((m) => (
                <div key={m.id} className="relative">
                  <span className="w-3 h-3 rounded-full bg-coral absolute -left-[23px] top-4 ring-4 ring-cream dark:ring-dark-bg" />
                  <Card className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-[11px] font-bold text-coral-dark dark:text-coral">{formatDate(m.date)}</p>
                          <Badge tone="teal">{MILESTONE_LABELS[m.milestoneType] || m.milestoneType || 'Kenangan'}</Badge>
                        </div>
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">{m.title}</p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTimelineId(m.id);
                            setTmlForm({
                              title: m.title || '',
                              date: m.date || todayKey(),
                              story: m.story || '',
                              milestoneType: m.milestoneType || 'kenangan',
                            });
                            setSheet('timeline');
                          }}
                          aria-label="Edit momen"
                          className="text-slate-400 hover:text-teal-deep p-1"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => delItem('timeline', 'timeline', m.id)}
                          aria-label="Hapus momen"
                          className="text-slate-400 hover:text-rose-500 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">{m.story}</p>
                  </Card>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {active === 'jurnal' && (
        <div className="space-y-3">
          <Card className="p-4 bg-coral-soft/60 dark:bg-coral/15 border-coral/25 space-y-2">
            <div>
              <p className="text-[11px] font-bold text-coral-dark dark:text-coral">Refleksi Hari Ini</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                &ldquo;{dailyPrompt}&rdquo;
              </p>
            </div>
            <Button
              variant="soft"
              onClick={() => {
                setEditingJournalId('');
                setJrnForm({
                  title: 'Refleksi Harian',
                  content: '',
                  mood: 'bersyukur',
                  date: todayKey(),
                  reflectionPrompt: dailyPrompt,
                });
                setSheet('jurnal');
              }}
              className="text-xs min-h-[38px] px-3"
            >
              <BookHeart className="w-3.5 h-3.5" /> Jawab Ini
            </Button>
          </Card>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {MOOD_FILTERS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMoodFilter(m)}
                className={`whitespace-nowrap shrink-0 min-h-[34px] px-3 rounded-full text-[11px] font-bold capitalize ${
                  moodFilter === m
                    ? 'bg-teal-deep text-white'
                    : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {jLoad ? (
            <Skeleton className="h-28" />
          ) : filteredJournals.length === 0 ? (
            <EmptyState
              icon={BookHeart}
              title={journals.length === 0 ? 'Belum ada jurnal' : 'Belum ada jurnal dengan suasana hati ini'}
              description="Tulis syukur atau refleksi harian untuk dibaca berdua."
            />
          ) : (
            filteredJournals.map((j) => (
              <Card key={j.id} className="p-4 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{j.title}</p>
                      <Badge tone="coral">{j.mood}</Badge>
                    </div>
                    <p className="text-[11px] text-slate-500">{j.authorName} • {formatDate(j.date)}</p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingJournalId(j.id);
                        setJrnForm({
                          title: j.title || '',
                          content: j.content || '',
                          mood: j.mood || 'hangat',
                          date: j.date || todayKey(),
                          reflectionPrompt: j.reflectionPrompt || dailyPrompt,
                        });
                        setSheet('jurnal');
                      }}
                      aria-label="Edit jurnal"
                      className="text-slate-400 hover:text-teal-deep p-1"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => delItem('journals', 'journals', j.id)}
                      aria-label="Hapus jurnal"
                      className="text-slate-400 hover:text-rose-500 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{j.content}</p>
              </Card>
            ))
          )}
        </div>
      )}

      {active === 'split' && (
        <div className="space-y-3">
          {unsettledSplitTotal > 0 && (
            <Card className="p-3.5 bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">Total Belum Lunas</span>
              <span className="text-sm font-extrabold text-amber-900 dark:text-amber-100 tabular-nums">
                {formatRupiah(unsettledSplitTotal)}
              </span>
            </Card>
          )}
          {sLoad ? (
            <Skeleton className="h-28" />
          ) : splits.length === 0 ? (
            <EmptyState icon={Split} title="Belum ada split biaya" description="Hitung pembagian adil suami & istri tanpa selisih pembulatan." />
          ) : (
            splits.map((sp) => (
              <Card key={sp.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{sp.title}</p>
                      <Badge tone={sp.settled ? 'sage' : 'amber'}>{sp.settled ? 'Lunas' : 'Belum Selesai'}</Badge>
                    </div>
                    <p className="text-[11px] text-slate-500">Dibayar dulu oleh {sp.paidByName} • {formatDate(sp.date)}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <p className="text-sm font-extrabold text-teal-deep dark:text-teal-200 tabular-nums">{formatRupiah(sp.totalAmount)}</p>
                    <button
                      type="button"
                      onClick={() => delItem('splits', 'splits', sp.id)}
                      aria-label="Hapus split biaya"
                      className="text-slate-400 hover:text-rose-500 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                    <p className="text-[10px] text-slate-500">Porsi Suami</p>
                    <p className="font-bold tabular-nums">{formatRupiah(sp.husbandShare)}</p>
                  </div>
                  <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                    <p className="text-[10px] text-slate-500">Porsi Istri</p>
                    <p className="font-bold tabular-nums">{formatRupiah(sp.wifeShare)}</p>
                  </div>
                </div>
                {!sp.settled && (
                  <Button variant="soft" onClick={() => settleSplit(sp.id)} className="w-full text-xs">
                    <Check className="w-4 h-4" /> Tandai Sudah Diselesaikan
                  </Button>
                )}
              </Card>
            ))
          )}
        </div>
      )}

      {active === 'persetujuan' && (
        <div className="space-y-3">
          {aLoad ? (
            <Skeleton className="h-28" />
          ) : approvals.length === 0 ? (
            <EmptyState icon={Check} title="Belum ada pengajuan" description="Gunakan untuk menyepakati pembelian besar atau perubahan rencana bersama." />
          ) : (
            approvals.map((a) => {
              const isOwn = Boolean(user?.uid && a.requestedBy === user.uid);
              return (
                <Card key={a.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{a.title}</p>
                        <Badge tone={a.status === 'approved' ? 'sage' : a.status === 'rejected' ? 'rose' : 'amber'}>
                          {a.status === 'approved' ? 'Disetujui' : a.status === 'rejected' ? 'Ditolak' : 'Menunggu'}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Diajukan {a.requestedByName} • {a.category}
                      </p>
                      {a.decidedByName && (
                        <p className="text-[10px] text-slate-400">
                          {a.status === 'approved' ? 'Disetujui' : 'Ditolak'} oleh {a.decidedByName}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {a.amount > 0 && (
                        <span className="text-sm font-extrabold text-teal-deep dark:text-teal-200 tabular-nums">
                          {formatRupiah(a.amount)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => delItem('approvals', 'approvals', a.id)}
                        aria-label="Hapus pengajuan"
                        className="text-slate-400 hover:text-rose-500 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {a.description && <p className="text-xs text-slate-600 dark:text-slate-300">{a.description}</p>}
                  {a.status === 'pending' && (
                    <div className="space-y-1.5">
                      {isOwn && (
                        <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          Menunggu keputusan pasangan (atau putuskan sendiri jika sudah sepakat).
                        </p>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <Button variant="soft" onClick={() => decideApproval(a.id, 'approved')} className="text-xs">
                          <Check className="w-4 h-4" /> {isOwn ? 'Setujui Sendiri' : 'Setujui'}
                        </Button>
                        <Button variant="danger" onClick={() => decideApproval(a.id, 'rejected')} className="text-xs">
                          <X className="w-4 h-4" /> Tolak
                        </Button>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Sheets */}
      <BottomSheet
        open={sheet === 'jurnal'}
        onClose={() => {
          setSheet(null);
          setEditingJournalId('');
        }}
        title={editingJournalId ? 'Edit Jurnal Bersama' : 'Tulis Jurnal Bersama'}
      >
        <form onSubmit={handleSaveJournal} className="space-y-3">
          <Input label="Judul" value={jrnForm.title} onChange={(e) => setJrnForm({ ...jrnForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-2">
            <Input label="Tanggal" type="date" value={jrnForm.date} onChange={(e) => setJrnForm({ ...jrnForm, date: e.target.value })} />
            <Select
              label="Suasana Hati"
              value={jrnForm.mood}
              onChange={(e) => setJrnForm({ ...jrnForm, mood: e.target.value })}
              options={[
                { value: 'hangat', label: 'Hangat' },
                { value: 'bersyukur', label: 'Bersyukur' },
                { value: 'tenang', label: 'Tenang' },
                { value: 'rindu', label: 'Rindu' },
                { value: 'lelah', label: 'Lelah' },
              ]}
            />
          </div>
          <Textarea label="Cerita / Refleksi" value={jrnForm.content} onChange={(e) => setJrnForm({ ...jrnForm, content: e.target.value })} required />
          <Button type="submit" className="w-full">{editingJournalId ? 'Simpan Perubahan' : 'Simpan Jurnal'}</Button>
        </form>
      </BottomSheet>

      <BottomSheet
        open={sheet === 'timeline'}
        onClose={() => {
          setSheet(null);
          setEditingTimelineId('');
        }}
        title={editingTimelineId ? 'Edit Momen Timeline' : 'Tambah Momen Timeline'}
      >
        <form onSubmit={handleSaveTimeline} className="space-y-3">
          <Input label="Judul Momen" value={tmlForm.title} onChange={(e) => setTmlForm({ ...tmlForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-2">
            <Input label="Tanggal" type="date" value={tmlForm.date} onChange={(e) => setTmlForm({ ...tmlForm, date: e.target.value })} />
            <Select
              label="Jenis Momen"
              value={tmlForm.milestoneType}
              onChange={(e) => setTmlForm({ ...tmlForm, milestoneType: e.target.value })}
              options={MILESTONE_OPTIONS}
            />
          </div>
          <Textarea label="Cerita Singkat" value={tmlForm.story} onChange={(e) => setTmlForm({ ...tmlForm, story: e.target.value })} required />
          <Button type="submit" className="w-full">{editingTimelineId ? 'Simpan Perubahan' : 'Simpan Momen'}</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'split'} onClose={() => setSheet(null)} title="Buat Split Biaya">
        <form onSubmit={handleSaveSplit} className="space-y-3">
          <Input label="Keperluan" value={splForm.title} onChange={(e) => setSplForm({ ...splForm, title: e.target.value })} required />
          <MoneyInput label="Total Biaya" value={splForm.totalAmount} onChange={(v) => setSplForm({ ...splForm, totalAmount: v })} />
          <Input label="Tanggal" type="date" value={splForm.date} onChange={(e) => setSplForm({ ...splForm, date: e.target.value })} />
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Porsi Suami: {splitPreview.husbandPct}% • Porsi Istri: {splitPreview.wifePct}%
            </label>
            <div className="flex flex-wrap gap-1.5">
              {SPLIT_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setSplForm({ ...splForm, husbandPct: p.val })}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold border ${
                    splForm.husbandPct === p.val
                      ? 'bg-teal-deep text-white border-teal-deep'
                      : 'bg-white dark:bg-dark-bg border-slate-200 dark:border-dark-border text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={splForm.husbandPct}
              onChange={(e) => setSplForm({ ...splForm, husbandPct: parseInt(e.target.value, 10) })}
              className="w-full accent-teal-deep"
            />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                <p className="text-[10px] text-slate-500">Suami ({splitPreview.husbandPct}%)</p>
                <p className="font-extrabold tabular-nums">{formatRupiah(splitPreview.husbandShare)}</p>
              </div>
              <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                <p className="text-[10px] text-slate-500">Istri ({splitPreview.wifePct}%)</p>
                <p className="font-extrabold tabular-nums">{formatRupiah(splitPreview.wifeShare)}</p>
              </div>
            </div>
          </div>
          <Button type="submit" className="w-full">Simpan Split</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'persetujuan'} onClose={() => setSheet(null)} title="Ajukan Persetujuan Pasangan">
        <form onSubmit={handleSaveApproval} className="space-y-3">
          <Input label="Judul Pengajuan" value={aprForm.title} onChange={(e) => setAprForm({ ...aprForm, title: e.target.value })} required />
          <MoneyInput label="Perkiraan Biaya" value={aprForm.amount} onChange={(v) => setAprForm({ ...aprForm, amount: v })} />
          <Input label="Kategori" value={aprForm.category} onChange={(e) => setAprForm({ ...aprForm, category: e.target.value })} />
          <Textarea label="Alasan / Keterangan" value={aprForm.description} onChange={(e) => setAprForm({ ...aprForm, description: e.target.value })} />
          <Button type="submit" className="w-full">Kirim Pengajuan</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
