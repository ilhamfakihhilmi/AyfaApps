import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, Heart, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, todayKey } from '../../lib/format';
import { compressImageToDataUrl } from '../../lib/homeCard';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select, Textarea } from '../../components/FormFields';

const CAT_LABELS = {
  motorik: { label: 'Motorik', tone: 'teal' },
  bahasa: { label: 'Bahasa', tone: 'coral' },
  sosial: { label: 'Sosial', tone: 'amber' },
  momen: { label: 'Momen', tone: 'sage' },
};

export function MilestoneSection({ child, nightMode = false }) {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [lightboxImg, setLightboxImg] = useState('');
  const fileRef = useRef(null);

  const [form, setForm] = useState({
    title: '',
    date: todayKey(),
    category: 'motorik',
    story: '',
    photoImage: '',
  });

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['childMilestones', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/milestones`),
    enabled: Boolean(familyId && child.id),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['childMilestones', familyId] });

  const handlePickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImgBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setForm((f) => ({ ...f, photoImage: dataUrl }));
      toast('Foto momen siap disimpan secara privat.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setImgBusy(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/families/${familyId}/children/${child.id}/milestones`, form);
      toast('Milestone & momen berhasil disimpan!', 'success');
      refresh();
      setForm({ title: '', date: todayKey(), category: 'motorik', story: '', photoImage: '' });
      setAddOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePromote = async (ms) => {
    try {
      await api.post(`/families/${familyId}/children/${child.id}/milestones/${ms.id}/to-timeline`);
      toast(`"${ms.title}" ditambahkan ke Love Timeline!`, 'success');
      refresh();
      queryClient.invalidateQueries({ queryKey: ['timeline', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Milestone & Momen?',
      message: 'Foto dan cerita momen ini akan dihapus dari album Si Kecil.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/milestones/${id}`);
      toast('Momen dihapus.', 'info');
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold">Milestone &amp; Album Momen</p>
          <p className={`text-[11px] ${dimText}`}>Foto privat • bisa dikirim ke Love Timeline</p>
        </div>
        <Button onClick={() => setAddOpen(true)} className="text-xs px-3 py-2 shrink-0">
          <Plus className="w-4 h-4" /> Momen
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-36" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="Belum ada milestone tercatat"
          description="Abadikan senyum pertama, tengkurap, kata pertama, dan momen berharga Si Kecil."
          action={
            <Button onClick={() => setAddOpen(true)} className="text-xs">
              <Plus className="w-4 h-4" /> Tambah Momen Pertama
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((ms) => {
            const cat = CAT_LABELS[ms.category] || CAT_LABELS.momen;
            return (
              <Card key={ms.id} className={`overflow-hidden ${dimCard}`}>
                {ms.photoImage && (
                  <button
                    type="button"
                    onClick={() => setLightboxImg(ms.photoImage)}
                    className="w-full block"
                  >
                    <img
                      src={ms.photoImage}
                      alt={ms.title}
                      className="w-full h-48 object-cover"
                    />
                  </button>
                )}
                <div className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-extrabold">{ms.title}</p>
                        <Badge tone={cat.tone}>{cat.label}</Badge>
                      </div>
                      <p className={`text-[11px] ${dimText}`}>
                        {formatDate(ms.date)} • {ms.createdByName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(ms.id)}
                      aria-label="Hapus momen"
                      className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {ms.story && <p className={`text-xs leading-relaxed ${dimText}`}>{ms.story}</p>}
                  <div className="pt-1">
                    {ms.timelineItemId ? (
                      <Badge tone="coral">
                        <Check className="w-3 h-3 inline mr-1" /> Tersimpan di Love Timeline
                      </Badge>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handlePromote(ms)}
                        className="min-h-[34px] px-3 rounded-xl bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral text-[11px] font-bold flex items-center gap-1.5"
                      >
                        <Heart className="w-3.5 h-3.5" /> Kirim ke Love Timeline
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} title="Tambah Milestone / Momen">
        <form onSubmit={handleSave} className="space-y-3">
          <Input
            label="Judul Momen / Milestone"
            placeholder="Mis. Pertama kali duduk sendiri"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Tanggal"
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              required
            />
            <Select
              label="Kategori"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              options={[
                { value: 'motorik', label: 'Motorik' },
                { value: 'bahasa', label: 'Bahasa' },
                { value: 'sosial', label: 'Sosial' },
                { value: 'momen', label: 'Momen Spesial' },
              ]}
            />
          </div>
          <Textarea
            label="Cerita Singkat (opsional)"
            value={form.story}
            onChange={(e) => setForm({ ...form, story: e.target.value })}
          />
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Foto Momen (Privat, tanpa link publik)
            </p>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePickPhoto} />
            {form.photoImage ? (
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-dark-border">
                <img src={form.photoImage} alt="Preview momen" className="w-full h-40 object-cover" />
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, photoImage: '' }))}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={imgBusy}
                onClick={() => fileRef.current?.click()}
                className="w-full min-h-[46px] rounded-2xl border border-dashed border-slate-300 dark:border-dark-border text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                {imgBusy ? 'Memproses foto...' : 'Pilih Foto dari Galeri'}
              </button>
            )}
          </div>
          <Button type="submit" disabled={busy || imgBusy} className="w-full">
            Simpan Momen
          </Button>
        </form>
      </BottomSheet>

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
            alt="Foto momen privat"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
