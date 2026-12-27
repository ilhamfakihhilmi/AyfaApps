import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  CheckSquare,
  Download,
  ExternalLink,
  Link2,
  MapPin,
  Mic,
  Plus,
  ShoppingCart,
  Square,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, formatRupiah, todayKey } from '../../lib/format';
import { parseVoiceCalendar } from '../../lib/voiceTx';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select, Textarea } from '../../components/FormFields';
import { VoiceCaptureBar } from '../../components/VoiceCaptureBar';

const TABS = [
  { id: 'agenda', label: 'Agenda' },
  { id: 'todo', label: 'To-Do' },
  { id: 'belanja', label: 'Daftar Belanja' },
  { id: 'link', label: 'Link Penting' },
];

export function KalenderPage() {
  const [params, setParams] = useSearchParams();
  const initial = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'agenda';
  const [active, setActive] = useState(initial);
  const { familyId, user, toast, confirm, isOnline } = useApp();
  const queryClient = useQueryClient();

  const [sheet, setSheet] = useState(null); // 'agenda' | 'todo' | 'belanja' | 'link'
  const [sheetAutoVoice, setSheetAutoVoice] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceMeta, setVoiceMeta] = useState(null);
  const [evForm, setEvForm] = useState({ title: '', startAt: '', endAt: '', location: '', description: '', budgetAmount: 0, spentAmount: 0 });
  const [taskForm, setTaskForm] = useState({ title: '', dueDate: '', assigneeName: user?.displayName || 'Fakih', priority: 'sedang' });
  const [shopForm, setShopForm] = useState({ name: '', quantity: '1', estimatedPrice: 0, category: 'Dapur' });
  const [linkForm, setLinkForm] = useState({ title: '', url: '', category: 'Dokumen', note: '' });

  const openSheet = (name, voice = false) => {
    setVoiceMeta(null);
    setSheetAutoVoice(voice);
    setSheet(name);
  };

  const closeSheet = () => {
    setSheetAutoVoice(false);
    setVoiceBusy(false);
    setVoiceMeta(null);
    setSheet(null);
  };

  const applyCalendarVoice = async (kind, transcript) => {
    const contextMap = {
      agenda: 'calendar_agenda',
      todo: 'calendar_todo',
      belanja: 'calendar_belanja',
      link: 'calendar_link',
    };
    const defaultAssignee = user?.displayName || 'Fakih';
    setVoiceBusy(true);
    try {
      let res = null;
      if (isOnline && familyId) {
        try {
          res = await api.post(`/families/${familyId}/ai/voice-parse`, {
            transcript,
            context: contextMap[kind] || 'calendar_agenda',
            defaultAssignee,
            clientDate: todayKey(),
          });
        } catch {
          // Fallback ke parser lokal
        }
      }
      if (res?.extractionSource) {
        setVoiceMeta({
          extractionSource: res.extractionSource,
          extractionModel: res.extractionModel,
          reasoning: res.reasoning,
        });
        if (kind === 'agenda' && res.calendarAgenda) {
          setEvForm((f) => ({ ...f, ...res.calendarAgenda }));
        } else if (kind === 'todo' && res.calendarTodo) {
          setTaskForm((f) => ({ ...f, ...res.calendarTodo }));
        } else if (kind === 'belanja' && res.calendarBelanja) {
          setShopForm((f) => ({ ...f, ...res.calendarBelanja }));
        } else if (kind === 'link' && res.calendarLink) {
          setLinkForm((f) => ({ ...f, ...res.calendarLink }));
        } else {
          const parsed = parseVoiceCalendar(kind, transcript, defaultAssignee);
          if (kind === 'agenda') setEvForm((f) => ({ ...f, ...parsed }));
          else if (kind === 'todo') setTaskForm((f) => ({ ...f, ...parsed }));
          else if (kind === 'belanja') setShopForm((f) => ({ ...f, ...parsed }));
          else if (kind === 'link') setLinkForm((f) => ({ ...f, ...parsed }));
        }
        toast(
          res.extractionSource === 'gemini'
            ? 'Form terisi dari Gemini Pro! Periksa lalu simpan.'
            : 'Form terisi dari suara (lokal)! Periksa lalu simpan.',
          'success'
        );
      } else {
        const parsed = parseVoiceCalendar(kind, transcript, defaultAssignee);
        setVoiceMeta({ extractionSource: 'local', extractionModel: 'local-rules', reasoning: 'Diisi dengan parser lokal.' });
        if (kind === 'agenda') setEvForm((f) => ({ ...f, ...parsed }));
        else if (kind === 'todo') setTaskForm((f) => ({ ...f, ...parsed }));
        else if (kind === 'belanja') setShopForm((f) => ({ ...f, ...parsed }));
        else if (kind === 'link') setLinkForm((f) => ({ ...f, ...parsed }));
        toast('Form terisi dari suara! Periksa lalu simpan.', 'success');
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const switchTab = (id) => {
    setActive(id);
    setParams({ tab: id }, { replace: true });
  };

  const { data: events = [], isLoading: evLoad, isError: evErr, refetch: evRef } = useQuery({
    queryKey: ['events', familyId],
    queryFn: () => api.get(`/families/${familyId}/events`),
    enabled: Boolean(familyId),
  });
  const { data: tasks = [], isLoading: tLoad } = useQuery({
    queryKey: ['tasks', familyId],
    queryFn: () => api.get(`/families/${familyId}/tasks`),
    enabled: Boolean(familyId),
  });
  const { data: shopping = [], isLoading: sLoad } = useQuery({
    queryKey: ['shopping', familyId],
    queryFn: () => api.get(`/families/${familyId}/shopping`),
    enabled: Boolean(familyId),
  });
  const { data: links = [], isLoading: lLoad } = useQuery({
    queryKey: ['links', familyId],
    queryFn: () => api.get(`/families/${familyId}/links`),
    enabled: Boolean(familyId),
  });

  const handleExportICS = async () => {
    try {
      await api.download(`/families/${familyId}/events.ics`, 'ayfa-kalender.ics');
      toast('File kalender .ics berhasil diunduh!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addEvent = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/events`, evForm);
      toast('Agenda ditambahkan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['events', familyId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      setEvForm({ title: '', startAt: '', endAt: '', location: '', description: '', budgetAmount: 0, spentAmount: 0 });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addTask = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/tasks`, taskForm);
      toast('To-Do ditambahkan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['tasks', familyId] });
      setTaskForm({ title: '', dueDate: '', assigneeName: user?.displayName || 'Fakih', priority: 'sedang' });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const toggleTask = async (t) => {
    await api.put(`/families/${familyId}/tasks/${t.id}`, { completed: !t.completed });
    queryClient.invalidateQueries({ queryKey: ['tasks', familyId] });
  };

  const addShop = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/shopping`, shopForm);
      toast('Item belanja ditambahkan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['shopping', familyId] });
      setShopForm({ name: '', quantity: '1', estimatedPrice: 0, category: 'Dapur' });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const toggleShop = async (it) => {
    await api.put(`/families/${familyId}/shopping/${it.id}`, { checked: !it.checked });
    queryClient.invalidateQueries({ queryKey: ['shopping', familyId] });
  };

  const addLink = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/links`, linkForm);
      toast('Link penting tersimpan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['links', familyId] });
      setLinkForm({ title: '', url: '', category: 'Dokumen', note: '' });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const delItem = async (col, qKey, id) => {
    const titleMap = {
      events: 'Hapus Agenda?',
      tasks: 'Hapus To-Do?',
      shopping: 'Hapus Item Belanja?',
      links: 'Hapus Link Penting?',
    };
    const ok = await confirm({
      title: titleMap[col] || 'Hapus Item?',
      message: 'Data yang dipilih akan dihapus dari daftar kalender & rencana.',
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

  const estShoppingTotal = shopping.filter((s) => !s.checked).reduce((a, b) => a + (b.estimatedPrice || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Kalender & Rencana</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Agenda, to-do, belanja & link keluarga</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button variant="soft" onClick={() => openSheet(active, true)} className="px-2.5 py-2 text-xs">
            <Mic className="w-4 h-4" /> Suara
          </Button>
          <Button onClick={() => openSheet(active, false)} className="px-3 py-2 text-xs">
            <Plus className="w-4 h-4" /> Tambah
          </Button>
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => switchTab(t.id)}
            className={`whitespace-nowrap shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-bold ${
              active === t.id
                ? 'bg-teal-deep text-white'
                : 'bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {active === 'agenda' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button variant="soft" onClick={handleExportICS} className="text-xs px-3 py-1.5">
              <Download className="w-4 h-4" /> Ekspor .ics
            </Button>
          </div>
          {evLoad ? (
            <Skeleton className="h-28" />
          ) : evErr ? (
            <ErrorState onRetry={evRef} />
          ) : events.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Belum ada agenda" description="Buat jadwal acara keluarga lengkap dengan budgetnya." />
          ) : (
            events.map((ev) => {
              const pct = ev.budgetAmount > 0 ? Math.min(100, Math.round((ev.spentAmount / ev.budgetAmount) * 100)) : 0;
              return (
                <Card key={ev.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{ev.title}</p>
                      <p className="text-[11px] text-teal-deep dark:text-teal-300 font-semibold mt-0.5">
                        {formatDate(ev.startAt.slice(0, 10))} {ev.startAt.includes('T') ? `• ${ev.startAt.slice(11, 16)}` : ''}
                      </p>
                      {ev.location && (
                        <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3" /> {ev.location}
                        </p>
                      )}
                    </div>
                    <button onClick={() => delItem('events', 'events', ev.id)} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {ev.description && <p className="text-xs text-slate-600 dark:text-slate-300">{ev.description}</p>}
                  {ev.budgetAmount > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-dark-border space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-500">Budget Acara</span>
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          {formatRupiah(ev.spentAmount)} / {formatRupiah(ev.budgetAmount)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-dark-bg overflow-hidden">
                        <div className="h-full rounded-full bg-coral" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {active === 'todo' && (
        <div className="space-y-2.5">
          {tLoad ? (
            <Skeleton className="h-24" />
          ) : tasks.length === 0 ? (
            <EmptyState icon={CheckSquare} title="Semua beres!" description="Tambahkan tugas harian untuk Suami & Istri." />
          ) : (
            <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
              {tasks.map((t) => (
                <div key={t.id} className="p-3.5 flex items-center gap-3">
                  <button
                    onClick={() => toggleTask(t)}
                    className="touch-target -ml-2 flex items-center justify-center text-teal-deep dark:text-teal-300"
                    aria-label="Tandai selesai"
                  >
                    {t.completed ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-slate-400" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold ${t.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-slate-100'}`}>
                      {t.title}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      <Badge tone={t.priority === 'tinggi' ? 'rose' : t.priority === 'rendah' ? 'slate' : 'amber'}>{t.priority}</Badge>
                      <span className="text-[11px] text-slate-500">{t.assigneeName} {t.dueDate ? `• ${formatDate(t.dueDate)}` : ''}</span>
                    </div>
                  </div>
                  <button onClick={() => delItem('tasks', 'tasks', t.id)} className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-rose-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      {active === 'belanja' && (
        <div className="space-y-3">
          <Card className="p-3.5 flex items-center justify-between bg-teal-soft/60 dark:bg-teal-deep/30">
            <span className="text-xs font-semibold text-teal-deep dark:text-teal-200">Estimasi Sisa Belanja</span>
            <span className="text-sm font-extrabold text-teal-deep dark:text-white">{formatRupiah(estShoppingTotal)}</span>
          </Card>
          {sLoad ? (
            <Skeleton className="h-24" />
          ) : shopping.length === 0 ? (
            <EmptyState icon={ShoppingCart} title="Daftar belanja kosong" description="Catat kebutuhan dapur dan rumah bersama pasangan." />
          ) : (
            <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
              {shopping.map((it) => (
                <div key={it.id} className="p-3.5 flex items-center gap-3">
                  <button onClick={() => toggleShop(it)} className="touch-target -ml-2 flex items-center justify-center text-teal-deep dark:text-teal-300">
                    {it.checked ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-slate-400" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold ${it.checked ? 'line-through text-slate-400' : 'text-slate-900 dark:text-slate-100'}`}>
                      {it.name} <span className="text-xs font-normal text-slate-500">({it.quantity})</span>
                    </p>
                    <p className="text-[11px] text-slate-500">{it.category} • {formatRupiah(it.estimatedPrice)}</p>
                  </div>
                  <button onClick={() => delItem('shopping', 'shopping', it.id)} className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-rose-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      {active === 'link' && (
        <div className="space-y-2.5">
          {lLoad ? (
            <Skeleton className="h-24" />
          ) : links.length === 0 ? (
            <EmptyState icon={Link2} title="Belum ada link penting" description="Simpan tautan sekolah, BPJS, atau dokumen Drive keluarga." />
          ) : (
            links.map((l) => (
              <Card key={l.id} className="p-3.5 flex items-center justify-between gap-3">
                <a href={l.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 group">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-teal-deep dark:text-teal-300 truncate group-hover:underline">{l.title}</p>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{l.category} • {l.note || l.url}</p>
                </a>
                <button onClick={() => delItem('links', 'links', l.id)} className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-rose-500">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Sheets */}
      <BottomSheet open={sheet === 'agenda'} onClose={closeSheet} title="Tambah Agenda">
        <VoiceCaptureBar
          open={sheet === 'agenda'}
          autoStart={sheetAutoVoice}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "makan malam besok jam 7 malam di Resto Selatan budget 500rb"'
          onTranscript={(txt) => applyCalendarVoice('agenda', txt)}
        />
        <form onSubmit={addEvent} className="space-y-3">
          <Input label="Judul Acara" value={evForm.title} onChange={(e) => setEvForm({ ...evForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Mulai" type="datetime-local" value={evForm.startAt} onChange={(e) => setEvForm({ ...evForm, startAt: e.target.value })} required />
            <Input label="Selesai" type="datetime-local" value={evForm.endAt} onChange={(e) => setEvForm({ ...evForm, endAt: e.target.value })} />
          </div>
          <Input label="Lokasi" value={evForm.location} onChange={(e) => setEvForm({ ...evForm, location: e.target.value })} />
          <MoneyInput label="Budget Acara" value={evForm.budgetAmount} onChange={(v) => setEvForm({ ...evForm, budgetAmount: v })} />
          <MoneyInput label="Sudah Terpakai" value={evForm.spentAmount} onChange={(v) => setEvForm({ ...evForm, spentAmount: v })} />
          <Textarea label="Catatan" value={evForm.description} onChange={(e) => setEvForm({ ...evForm, description: e.target.value })} />
          <Button type="submit" className="w-full">Simpan Agenda</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'todo'} onClose={closeSheet} title="Tambah To-Do">
        <VoiceCaptureBar
          open={sheet === 'todo'}
          autoStart={sheetAutoVoice}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "bayar listrik besok untuk Fakih penting"'
          onTranscript={(txt) => applyCalendarVoice('todo', txt)}
        />
        <form onSubmit={addTask} className="space-y-3">
          <Input label="Tugas" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Penanggung Jawab" value={taskForm.assigneeName} onChange={(e) => setTaskForm({ ...taskForm, assigneeName: e.target.value })} />
            <Select label="Prioritas" value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })} options={[{ value: 'rendah', label: 'Rendah' }, { value: 'sedang', label: 'Sedang' }, { value: 'tinggi', label: 'Tinggi' }]} />
          </div>
          <Input label="Tenggat" type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} />
          <Button type="submit" className="w-full">Simpan To-Do</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'belanja'} onClose={closeSheet} title="Tambah Item Belanja">
        <VoiceCaptureBar
          open={sheet === 'belanja'}
          autoStart={sheetAutoVoice}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "beli beras 5 kg 85rb" atau "minyak goreng 2 liter"'
          onTranscript={(txt) => applyCalendarVoice('belanja', txt)}
        />
        <form onSubmit={addShop} className="space-y-3">
          <Input label="Nama Barang" value={shopForm.name} onChange={(e) => setShopForm({ ...shopForm, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Jumlah" placeholder="2 kg" value={shopForm.quantity} onChange={(e) => setShopForm({ ...shopForm, quantity: e.target.value })} />
            <Input label="Kategori" value={shopForm.category} onChange={(e) => setShopForm({ ...shopForm, category: e.target.value })} />
          </div>
          <MoneyInput label="Estimasi Harga" value={shopForm.estimatedPrice} onChange={(v) => setShopForm({ ...shopForm, estimatedPrice: v })} />
          <Button type="submit" className="w-full">Simpan</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'link'} onClose={closeSheet} title="Tambah Link Penting">
        <VoiceCaptureBar
          open={sheet === 'link'}
          autoStart={sheetAutoVoice}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "Portal BPJS keluarga dokumen"'
          onTranscript={(txt) => applyCalendarVoice('link', txt)}
        />
        <form onSubmit={addLink} className="space-y-3">
          <Input label="Judul" value={linkForm.title} onChange={(e) => setLinkForm({ ...linkForm, title: e.target.value })} required />
          <Input label="URL" type="url" placeholder="https://..." value={linkForm.url} onChange={(e) => setLinkForm({ ...linkForm, url: e.target.value })} required />
          <Input label="Kategori" value={linkForm.category} onChange={(e) => setLinkForm({ ...linkForm, category: e.target.value })} />
          <Input label="Catatan" value={linkForm.note} onChange={(e) => setLinkForm({ ...linkForm, note: e.target.value })} />
          <Button type="submit" className="w-full">Simpan Link</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
