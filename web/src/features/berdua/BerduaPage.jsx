import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookHeart,
  Check,
  Heart,
  MessageCircleHeart,
  Plus,
  Shuffle,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, formatRupiah, todayKey } from '../../lib/format';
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

const CARD_CATS = ['Semua', 'Keuangan', 'Impian', 'Apresiasi', 'Refleksi', 'Seru'];

export function BerduaPage() {
  const [params, setParams] = useSearchParams();
  const initial = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'pribadi';
  const [active, setActive] = useState(initial);
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();

  const [cardCat, setCardCat] = useState('Semua');
  const [cardIdx, setCardIdx] = useState(0);
  const [sheet, setSheet] = useState(null);

  const [jrnForm, setJrnForm] = useState({ title: '', content: '', mood: 'hangat', date: todayKey(), reflectionPrompt: 'Hal kecil apa dari pasangan yang paling kamu syukuri hari ini?' });
  const [tmlForm, setTmlForm] = useState({ title: '', date: todayKey(), story: '', milestoneType: 'kenangan' });
  const [splForm, setSplForm] = useState({ title: '', totalAmount: 0, husbandPct: 50, date: todayKey() });
  const [aprForm, setAprForm] = useState({ title: '', description: '', amount: 0, category: 'Rumah Tangga' });

  const switchTab = (id) => {
    setActive(id);
    setParams({ tab: id }, { replace: true });
  };

  const { data: cards = [] } = useQuery({
    queryKey: ['cards', familyId, cardCat],
    queryFn: () => api.get(`/families/${familyId}/conversation-cards?category=${cardCat}`),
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

  const activeCard = cards.length > 0 ? cards[cardIdx % cards.length] : null;

  const submitForm = async (e, path, body, qKey, msg) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/${path}`, body);
      toast(msg, 'success');
      queryClient.invalidateQueries({ queryKey: [qKey, familyId] });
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
    await api.post(`/families/${familyId}/splits/${id}/settle`, {});
    toast('Split biaya ditandai lunas!', 'success');
    queryClient.invalidateQueries({ queryKey: ['splits', familyId] });
  };

  const delItem = async (col, qKey, id) => {
    const titleMap = {
      journals: 'Hapus Jurnal?',
      timeline: 'Hapus Momen Timeline?',
    };
    const ok = await confirm({
      title: titleMap[col] || 'Hapus Item?',
      message: 'Riwayat yang dihapus tidak lagi tampil di ruang Berdua.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/${col}/${id}`);
    toast('Item dihapus.', 'info');
    queryClient.invalidateQueries({ queryKey: [qKey, familyId] });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Berdua</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Ruang pribadi aman & kebersamaan pasangan</p>
        </div>
        {['timeline', 'jurnal', 'split', 'persetujuan'].includes(active) && (
          <Button onClick={() => setSheet(active)} className="px-3 py-2 text-xs">
            <Plus className="w-4 h-4" /> Tambah
          </Button>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => switchTab(t.id)}
            className={`whitespace-nowrap shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-bold ${
              active === t.id
                ? 'bg-coral text-white'
                : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {active === 'pribadi' && <PrivateSpacePanel />}

      {active === 'kartu' && (
        <div className="space-y-4">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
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

          <AnimatePresence mode="wait">
            {activeCard && (
              <motion.div
                key={activeCard.id}
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, scale: 0.97 }}
                transition={{ duration: 0.2 }}
                className="rounded-3xl bg-gradient-to-br from-coral via-[#d96d51] to-teal-deep text-white p-6 min-h-[220px] flex flex-col justify-between shadow-soft"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/20">
                    {activeCard.category}
                  </span>
                  <MessageCircleHeart className="w-5 h-5 opacity-90" />
                </div>
                <p className="text-lg font-extrabold leading-snug my-4">{activeCard.question}</p>
                <p className="text-xs text-white/85 bg-black/15 rounded-xl p-3">
                  Tip: {activeCard.tip}
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="soft" onClick={() => setCardIdx((i) => (i + 1) % Math.max(1, cards.length))}>
              Kartu Berikutnya
            </Button>
            <Button onClick={() => setCardIdx(Math.floor(Math.random() * Math.max(1, cards.length)))}>
              <Shuffle className="w-4 h-4" /> Acak Kartu
            </Button>
          </div>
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
                      <div>
                        <p className="text-[11px] font-bold text-coral-dark dark:text-coral">{formatDate(m.date)}</p>
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{m.title}</p>
                      </div>
                      <button onClick={() => delItem('timeline', 'timeline', m.id)} className="text-slate-400 hover:text-rose-500 p-1">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{m.story}</p>
                  </Card>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {active === 'jurnal' && (
        <div className="space-y-3">
          <Card className="p-4 bg-coral-soft/60 dark:bg-coral/15 border-coral/25">
            <p className="text-[11px] font-bold text-coral-dark dark:text-coral">Refleksi Harian</p>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
              "Hal kecil apa dari pasangan yang paling kamu syukuri hari ini?"
            </p>
          </Card>
          {jLoad ? (
            <Skeleton className="h-28" />
          ) : journals.length === 0 ? (
            <EmptyState icon={BookHeart} title="Belum ada jurnal" description="Tulis syukur atau refleksi harian untuk dibaca berdua." />
          ) : (
            journals.map((j) => (
              <Card key={j.id} className="p-4 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{j.title}</p>
                      <Badge tone="coral">{j.mood}</Badge>
                    </div>
                    <p className="text-[11px] text-slate-500">{j.authorName} • {formatDate(j.date)}</p>
                  </div>
                  <button onClick={() => delItem('journals', 'journals', j.id)} className="text-slate-400 hover:text-rose-500 p-1">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{j.content}</p>
              </Card>
            ))
          )}
        </div>
      )}

      {active === 'split' && (
        <div className="space-y-3">
          {sLoad ? (
            <Skeleton className="h-28" />
          ) : splits.length === 0 ? (
            <EmptyState icon={Split} title="Belum ada split biaya" description="Hitung pembagian adil suami & istri tanpa selisih pembulatan." />
          ) : (
            splits.map((sp) => (
              <Card key={sp.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{sp.title}</p>
                      <Badge tone={sp.settled ? 'sage' : 'amber'}>{sp.settled ? 'Lunas' : 'Belum Selesai'}</Badge>
                    </div>
                    <p className="text-[11px] text-slate-500">Dibayar dulu oleh {sp.paidByName} • {formatDate(sp.date)}</p>
                  </div>
                  <p className="text-sm font-extrabold text-teal-deep dark:text-teal-200">{formatRupiah(sp.totalAmount)}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                    <p className="text-[10px] text-slate-500">Porsi Suami</p>
                    <p className="font-bold">{formatRupiah(sp.husbandShare)}</p>
                  </div>
                  <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                    <p className="text-[10px] text-slate-500">Porsi Istri</p>
                    <p className="font-bold">{formatRupiah(sp.wifeShare)}</p>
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
            approvals.map((a) => (
              <Card key={a.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{a.title}</p>
                      <Badge tone={a.status === 'approved' ? 'sage' : a.status === 'rejected' ? 'rose' : 'amber'}>
                        {a.status === 'approved' ? 'Disetujui' : a.status === 'rejected' ? 'Ditolak' : 'Menunggu'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500">Diajukan {a.requestedByName} • {a.category}</p>
                  </div>
                  {a.amount > 0 && <span className="text-sm font-extrabold text-teal-deep dark:text-teal-200">{formatRupiah(a.amount)}</span>}
                </div>
                {a.description && <p className="text-xs text-slate-600 dark:text-slate-300">{a.description}</p>}
                {a.status === 'pending' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="soft" onClick={() => decideApproval(a.id, 'approved')} className="text-xs">
                      <Check className="w-4 h-4" /> Setujui
                    </Button>
                    <Button variant="danger" onClick={() => decideApproval(a.id, 'rejected')} className="text-xs">
                      <X className="w-4 h-4" /> Tolak
                    </Button>
                  </div>
                )}
              </Card>
            ))
          )}
        </div>
      )}

      {/* Sheets */}
      <BottomSheet open={sheet === 'jurnal'} onClose={() => setSheet(null)} title="Tulis Jurnal Bersama">
        <form onSubmit={(e) => submitForm(e, 'journals', jrnForm, 'journals', 'Jurnal tersimpan!')} className="space-y-3">
          <Input label="Judul" value={jrnForm.title} onChange={(e) => setJrnForm({ ...jrnForm, title: e.target.value })} required />
          <Select label="Suasana Hati" value={jrnForm.mood} onChange={(e) => setJrnForm({ ...jrnForm, mood: e.target.value })} options={[{ value: 'hangat', label: 'Hangat' }, { value: 'bersyukur', label: 'Bersyukur' }, { value: 'tenang', label: 'Tenang' }, { value: 'rindu', label: 'Rindu' }, { value: 'lelah', label: 'Lelah' }]} />
          <Textarea label="Cerita / Refleksi" value={jrnForm.content} onChange={(e) => setJrnForm({ ...jrnForm, content: e.target.value })} required />
          <Button type="submit" className="w-full">Simpan Jurnal</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'timeline'} onClose={() => setSheet(null)} title="Tambah Momen Timeline">
        <form onSubmit={(e) => submitForm(e, 'timeline', tmlForm, 'timeline', 'Momen ditambahkan!')} className="space-y-3">
          <Input label="Judul Momen" value={tmlForm.title} onChange={(e) => setTmlForm({ ...tmlForm, title: e.target.value })} required />
          <Input label="Tanggal" type="date" value={tmlForm.date} onChange={(e) => setTmlForm({ ...tmlForm, date: e.target.value })} />
          <Textarea label="Cerita Singkat" value={tmlForm.story} onChange={(e) => setTmlForm({ ...tmlForm, story: e.target.value })} required />
          <Button type="submit" className="w-full">Simpan Momen</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'split'} onClose={() => setSheet(null)} title="Buat Split Biaya">
        <form onSubmit={(e) => submitForm(e, 'splits', splForm, 'splits', 'Split biaya tersimpan!')} className="space-y-3">
          <Input label="Keperluan" value={splForm.title} onChange={(e) => setSplForm({ ...splForm, title: e.target.value })} required />
          <MoneyInput label="Total Biaya" value={splForm.totalAmount} onChange={(v) => setSplForm({ ...splForm, totalAmount: v })} />
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Porsi Suami: {splForm.husbandPct}% • Porsi Istri: {100 - splForm.husbandPct}%
            </label>
            <input type="range" min={0} max={100} value={splForm.husbandPct} onChange={(e) => setSplForm({ ...splForm, husbandPct: parseInt(e.target.value, 10) })} className="w-full accent-teal-deep" />
          </div>
          <Button type="submit" className="w-full">Simpan Split</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'persetujuan'} onClose={() => setSheet(null)} title="Ajukan Persetujuan Pasangan">
        <form onSubmit={(e) => submitForm(e, 'approvals', aprForm, 'approvals', 'Pengajuan dikirim ke pasangan!')} className="space-y-3">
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
