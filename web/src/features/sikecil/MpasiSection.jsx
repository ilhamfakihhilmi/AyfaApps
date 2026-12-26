import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, ChefHat, Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, todayKey } from '../../lib/format';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select, Textarea } from '../../components/FormFields';

const SLOT_LABELS = {
  pagi: 'Pagi',
  siang: 'Siang',
  sore: 'Sore',
  selingan: 'Selingan',
  resep: 'Resep',
};

const ALLERGY_META = {
  none: { label: 'Aman / Tidak ada', tone: 'sage' },
  mild: { label: 'Reaksi Ringan', tone: 'amber' },
  moderate: { label: 'Reaksi Sedang', tone: 'coral' },
  severe: { label: 'Reaksi Berat', tone: 'rose' },
};

export function MpasiSection({ child, nightMode = false }) {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState('menu'); // menu | resep | panduan
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    date: todayKey(),
    mealSlot: 'pagi',
    title: '',
    ingredients: '',
    recipeSteps: '',
    texture: 'Lumat halus / bubur kental',
    isNewFood: false,
    newFoodName: '',
    allergyReaction: 'none',
    allergyNotes: '',
    isRecipeTemplate: false,
    notes: '',
  });

  const { data: meals = [], isLoading } = useQuery({
    queryKey: ['childMeals', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/meals`),
    enabled: Boolean(familyId && child.id),
  });

  const { data: refData } = useQuery({
    queryKey: ['siKecilRef'],
    queryFn: () => api.get('/reference/si-kecil'),
    staleTime: Infinity,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['childMeals', familyId] });

  const openAdd = (isRecipe = false) => {
    setForm({
      date: todayKey(),
      mealSlot: isRecipe ? 'resep' : 'pagi',
      title: '',
      ingredients: '',
      recipeSteps: '',
      texture: 'Lumat halus / bubur kental',
      isNewFood: false,
      newFoodName: '',
      allergyReaction: 'none',
      allergyNotes: '',
      isRecipeTemplate: isRecipe,
      notes: '',
    });
    setAddOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/families/${familyId}/children/${child.id}/meals`, form);
      toast(form.isRecipeTemplate ? 'Resep MPASI tersimpan!' : 'Menu MPASI tercatat!', 'success');
      refresh();
      setAddOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Hapus Catatan MPASI?',
      message: 'Menu/resep MPASI yang dipilih akan dihapus.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/meals/${id}`);
      toast('Catatan MPASI dihapus.', 'info');
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const menuLogs = meals.filter((m) => !m.isRecipeTemplate && m.mealSlot !== 'resep');
  const recipes = meals.filter((m) => m.isRecipeTemplate || m.mealSlot === 'resep');
  const reactions = meals.filter((m) => m.allergyReaction && m.allergyReaction !== 'none');

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold">MPASI &amp; Makanan Baru</p>
          <p className={`text-[11px] ${dimText}`}>Menu harian, resep, alergi &amp; panduan resmi</p>
        </div>
        {subTab !== 'panduan' && (
          <Button onClick={() => openAdd(subTab === 'resep')} className="text-xs px-3 py-2 shrink-0">
            <Plus className="w-4 h-4" /> {subTab === 'resep' ? 'Resep' : 'Menu'}
          </Button>
        )}
      </div>

      {/* Sub-tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
        {[
          { id: 'menu', label: `Menu (${menuLogs.length})` },
          { id: 'resep', label: `Resep (${recipes.length})` },
          { id: 'panduan', label: 'Panduan Resmi' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`min-h-[38px] rounded-lg text-[11px] font-bold ${
              subTab === t.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Allergy Reaction Highlight */}
      {subTab === 'menu' && reactions.length > 0 && (
        <Card className="p-3.5 bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 space-y-1.5">
          <p className="text-xs font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300" />
            Catatan Reaksi Makanan ({reactions.length})
          </p>
          {reactions.slice(0, 4).map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold truncate text-amber-950 dark:text-amber-100">
                {r.newFoodName || r.title} {r.allergyNotes ? `— ${r.allergyNotes}` : ''}
              </span>
              <Badge tone={ALLERGY_META[r.allergyReaction]?.tone || 'amber'}>
                {ALLERGY_META[r.allergyReaction]?.label}
              </Badge>
            </div>
          ))}
          <p className="text-[10px] text-amber-800/80 dark:text-amber-200/80 pt-0.5">
            Bukan diagnosis medis — bila muncul reaksi, hentikan sementara dan konsultasikan ke dokter anak.
          </p>
        </Card>
      )}

      {subTab === 'menu' && (
        isLoading ? (
          <Skeleton className="h-28" />
        ) : menuLogs.length === 0 ? (
          <EmptyState
            icon={UtensilsCrossed}
            title="Belum ada menu MPASI"
            description="Catat menu harian, bahan makanan baru, dan reaksi alergi agar mudah ditunjukkan saat kontrol dokter."
            action={
              <Button onClick={() => openAdd(false)} className="text-xs">
                <Plus className="w-4 h-4" /> Catat Menu Pertama
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            {menuLogs.map((m) => (
              <Card key={m.id} className={`p-3.5 space-y-1.5 ${dimCard}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-xs font-extrabold">{m.title}</p>
                      <Badge tone="teal">{SLOT_LABELS[m.mealSlot] || m.mealSlot}</Badge>
                      {m.isNewFood && <Badge tone="coral">Baru: {m.newFoodName || 'Ya'}</Badge>}
                      {m.allergyReaction && m.allergyReaction !== 'none' && (
                        <Badge tone={ALLERGY_META[m.allergyReaction]?.tone || 'amber'}>
                          {ALLERGY_META[m.allergyReaction]?.label}
                        </Badge>
                      )}
                    </div>
                    <p className={`text-[10px] ${dimText}`}>
                      {formatDate(m.date)} {m.texture ? `• ${m.texture}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(m.id)}
                    aria-label="Hapus menu MPASI"
                    className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {m.ingredients && <p className={`text-[11px] ${dimText}`}>Bahan: {m.ingredients}</p>}
                {m.allergyNotes && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    Catatan reaksi: {m.allergyNotes}
                  </p>
                )}
                {m.notes && <p className={`text-[10px] ${dimText}`}>{m.notes}</p>}
              </Card>
            ))}
          </div>
        )
      )}

      {subTab === 'resep' && (
        recipes.length === 0 ? (
          <EmptyState
            icon={ChefHat}
            title="Belum ada resep favorit"
            description="Simpan resep MPASI andalan keluarga agar mudah dipakai ulang."
            action={
              <Button onClick={() => openAdd(true)} className="text-xs">
                <Plus className="w-4 h-4" /> Tambah Resep
              </Button>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {recipes.map((r) => (
              <Card key={r.id} className={`p-3.5 space-y-2 ${dimCard}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold">{r.title}</p>
                    {r.texture && <p className={`text-[10px] ${dimText}`}>Tekstur: {r.texture}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(r.id)}
                    aria-label="Hapus resep"
                    className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {r.ingredients && <p className={`text-[11px] ${dimText}`}><strong>Bahan:</strong> {r.ingredients}</p>}
                {r.recipeSteps && <p className={`text-[11px] whitespace-pre-line ${dimText}`}><strong>Cara buat:</strong> {r.recipeSteps}</p>}
              </Card>
            ))}
          </div>
        )
      )}

      {subTab === 'panduan' && (
        !refData?.mpasi ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="space-y-3">
            {refData.mpasi.stages.map((st) => (
              <Card key={st.ageRange} className={`p-3.5 space-y-1.5 ${dimCard}`}>
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-teal-deep dark:text-teal-300" />
                  <p className="text-xs font-extrabold">Usia {st.ageRange}</p>
                </div>
                <p className={`text-[11px] ${dimText}`}><strong>Tekstur:</strong> {st.texture}</p>
                <p className={`text-[11px] ${dimText}`}><strong>Frekuensi:</strong> {st.frequency}</p>
                <p className={`text-[11px] ${dimText}`}><strong>Porsi:</strong> {st.portion}</p>
              </Card>
            ))}
            <Card className={`p-3.5 space-y-1.5 ${dimCard}`}>
              <p className="text-xs font-extrabold">Prinsip Utama MPASI</p>
              <ul className={`text-[11px] space-y-1 list-disc pl-4 ${dimText}`}>
                {refData.mpasi.principles.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </Card>
            <Card className={`p-3 text-[10px] space-y-1 ${dimCard}`}>
              <p className="font-bold">Sumber Panduan Resmi</p>
              <p className={dimText}>
                {refData.mpasi.source} • Diverifikasi: {formatDate(refData.mpasi.verifiedDate)}
              </p>
              <p className="text-slate-400">{refData.mpasi.disclaimer}</p>
            </Card>
          </div>
        )
      )}

      <BottomSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={form.isRecipeTemplate ? 'Tambah Resep MPASI' : 'Catat Menu MPASI'}
      >
        <form onSubmit={handleSave} className="space-y-3">
          {!form.isRecipeTemplate && (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Tanggal"
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                required
              />
              <Select
                label="Waktu Makan"
                value={form.mealSlot}
                onChange={(e) => setForm({ ...form, mealSlot: e.target.value })}
                options={[
                  { value: 'pagi', label: 'Pagi' },
                  { value: 'siang', label: 'Siang' },
                  { value: 'sore', label: 'Sore' },
                  { value: 'selingan', label: 'Selingan' },
                ]}
              />
            </div>
          )}
          <Input
            label={form.isRecipeTemplate ? 'Nama Resep' : 'Nama Menu'}
            placeholder="Mis. Bubur Hati Ayam Wortel"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
          />
          <Input
            label="Tekstur"
            placeholder="Mis. Lumat halus / cincang kasar"
            value={form.texture}
            onChange={(e) => setForm({ ...form, texture: e.target.value })}
          />
          <Textarea
            label="Bahan-bahan"
            placeholder="Beras, hati ayam, wortel, minyak ayam..."
            value={form.ingredients}
            onChange={(e) => setForm({ ...form, ingredients: e.target.value })}
          />
          {form.isRecipeTemplate ? (
            <Textarea
              label="Langkah Memasak"
              value={form.recipeSteps}
              onChange={(e) => setForm({ ...form, recipeSteps: e.target.value })}
            />
          ) : (
            <>
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isNewFood}
                  onChange={(e) => setForm({ ...form, isNewFood: e.target.checked })}
                  className="w-4 h-4 accent-teal-deep rounded"
                />
                <span>Ada bahan makanan baru yang dikenalkan</span>
              </label>
              {form.isNewFood && (
                <Input
                  label="Nama Bahan Makanan Baru"
                  placeholder="Mis. Telur ayam / ikan kembung"
                  value={form.newFoodName}
                  onChange={(e) => setForm({ ...form, newFoodName: e.target.value })}
                />
              )}
              <Select
                label="Catatan Reaksi Alergi"
                value={form.allergyReaction}
                onChange={(e) => setForm({ ...form, allergyReaction: e.target.value })}
                options={[
                  { value: 'none', label: 'Tidak ada reaksi' },
                  { value: 'mild', label: 'Ringan (mis. bintik/kemerahan kecil)' },
                  { value: 'moderate', label: 'Sedang (mis. ruam meluas/muntah)' },
                  { value: 'severe', label: 'Berat (segera ke dokter/IGD)' },
                ]}
              />
              {form.allergyReaction !== 'none' && (
                <Textarea
                  label="Detail Reaksi (opsional)"
                  placeholder="Gejala & berapa lama setelah makan"
                  value={form.allergyNotes}
                  onChange={(e) => setForm({ ...form, allergyNotes: e.target.value })}
                />
              )}
            </>
          )}
          <Button type="submit" disabled={busy} className="w-full">
            {form.isRecipeTemplate ? 'Simpan Resep' : 'Simpan Menu'}
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
