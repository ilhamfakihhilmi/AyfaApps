import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  FileText,
  Lock,
  Phone,
  Plus,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { formatDate, todayKey } from '../../lib/format';
import { compressImageToDataUrl } from '../../lib/homeCard';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, Select, Textarea } from '../../components/FormFields';

const HEALTH_KIND_META = {
  sakit: { label: 'Riwayat Sakit', tone: 'rose' },
  kunjungan_dokter: { label: 'Kunjungan Dokter', tone: 'teal' },
  alergi: { label: 'Alergi', tone: 'amber' },
  catatan: { label: 'Catatan', tone: 'slate' },
};

const DOC_TYPE_LABELS = {
  akta: 'Akta Lahir',
  kk: 'Kartu Keluarga (KK)',
  bpjs: 'BPJS Kesehatan',
  kia: 'Buku KIA',
  lainnya: 'Dokumen Lainnya',
};

export function HealthDocSection({ child, mode = 'kesehatan', nightMode = false }) {
  const { familyId, toast, confirm } = useApp();
  const queryClient = useQueryClient();

  // --- Kesehatan ---
  const [hrOpen, setHrOpen] = useState(false);
  const [ecOpen, setEcOpen] = useState(false);
  const [hrForm, setHrForm] = useState({
    kind: 'kunjungan_dokter',
    date: todayKey(),
    title: '',
    symptoms: '',
    providerName: '',
    clinic: '',
    notes: '',
    followUpDate: '',
  });
  const [ecForm, setEcForm] = useState({ name: '', role: 'Dokter Anak', phone: '', address: '', notes: '' });

  // --- Dokumen (PIN-gated when user has PIN configured) ---
  const [sessionToken, setSessionToken] = useState(() => sessionStorage.getItem('ayfa_private_session') || '');
  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const [docForm, setDocForm] = useState({
    docType: 'akta',
    title: '',
    docNumber: '',
    issuedDate: '',
    notes: '',
    fileImage: '',
  });
  const [imgBusy, setImgBusy] = useState(false);
  const [lightboxImg, setLightboxImg] = useState('');
  const docFileRef = useRef(null);

  const { data: health = [], isLoading: hrLoading } = useQuery({
    queryKey: ['childHealth', familyId, child.id],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/health-records`),
    enabled: Boolean(mode === 'kesehatan' && familyId && child.id),
  });

  const { data: pinStatus, isLoading: pinStLoading, refetch: refetchPinStatus } = useQuery({
    queryKey: ['privateStatus'],
    queryFn: () => api.get('/private/status'),
    enabled: mode === 'dokumen',
  });

  const canReadDocs = mode === 'dokumen' && pinStatus && (!pinStatus.hasPin || Boolean(sessionToken));

  const { data: docs = [], isLoading: docLoading, error: docError, refetch: refetchDocs } = useQuery({
    queryKey: ['childDocuments', familyId, child.id, sessionToken],
    queryFn: () => api.get(`/families/${familyId}/children/${child.id}/documents`),
    enabled: Boolean(canReadDocs && familyId && child.id),
    retry: false,
  });

  useEffect(() => {
    if (docError?.code === 'DOCUMENTS_LOCKED' || docError?.status === 403) {
      sessionStorage.removeItem('ayfa_private_session');
      setSessionToken('');
    }
  }, [docError]);

  const dimCard = nightMode ? 'bg-[#121619] border-amber-900/30 text-amber-100/90' : '';
  const dimText = nightMode ? 'text-amber-200/70' : 'text-slate-500 dark:text-slate-400';

  // --- Handlers: Kesehatan ---
  const handleSaveHealth = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/health-records`, hrForm);
      toast('Catatan kesehatan tersimpan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['childHealth', familyId] });
      setHrForm({ kind: 'kunjungan_dokter', date: todayKey(), title: '', symptoms: '', providerName: '', clinic: '', notes: '', followUpDate: '' });
      setHrOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteHealth = async (id) => {
    const ok = await confirm({
      title: 'Hapus Riwayat Kesehatan?',
      message: 'Catatan sakit atau kunjungan dokter ini akan dihapus.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/health-records/${id}`);
      toast('Riwayat kesehatan dihapus.', 'info');
      queryClient.invalidateQueries({ queryKey: ['childHealth', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleAddContact = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/emergency-contacts`, ecForm);
      toast('Kontak darurat ditambahkan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['children', familyId] });
      setEcForm({ name: '', role: 'Dokter Anak', phone: '', address: '', notes: '' });
      setEcOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteContact = async (contactId) => {
    const ok = await confirm({
      title: 'Hapus Kontak Darurat?',
      message: 'Kontak darurat ini akan dihapus dari profil Si Kecil.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/emergency-contacts/${contactId}`);
      toast('Kontak darurat dihapus.', 'info');
      queryClient.invalidateQueries({ queryKey: ['children', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // --- Handlers: Dokumen & PIN ---
  const handleUnlockPin = async (e) => {
    e.preventDefault();
    setPinBusy(true);
    try {
      const endpoint = pinStatus?.hasPin ? '/private/pin/verify' : '/private/pin/setup';
      const res = await api.post(endpoint, { pin: pinInput });
      if (res?.sessionToken) {
        sessionStorage.setItem('ayfa_private_session', res.sessionToken);
        setSessionToken(res.sessionToken);
        setPinInput('');
        toast(pinStatus?.hasPin ? 'Dokumen anak dibuka!' : 'PIN 6 angka dibuat & dokumen terkunci aman!', 'success');
        refetchPinStatus();
        refetchDocs();
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPinBusy(false);
    }
  };

  const lockDocs = () => {
    sessionStorage.removeItem('ayfa_private_session');
    setSessionToken('');
    toast('Dokumen sensitif anak dikunci kembali.', 'info');
  };

  const handlePickDocImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImgBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setDocForm((f) => ({ ...f, fileImage: dataUrl }));
      toast('Scan dokumen siap disimpan secara privat.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setImgBusy(false);
    }
  };

  const handleSaveDoc = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/children/${child.id}/documents`, docForm);
      toast('Dokumen privat anak tersimpan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['childDocuments', familyId] });
      setDocForm({ docType: 'akta', title: '', docNumber: '', issuedDate: '', notes: '', fileImage: '' });
      setDocOpen(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeleteDoc = async (id) => {
    const ok = await confirm({
      title: 'Hapus Dokumen Anak?',
      message: 'Scan dokumen privat ini akan dihapus dari daftar.',
    });
    if (!ok) return;
    try {
      await api.del(`/families/${familyId}/children/${child.id}/documents/${id}`);
      toast('Dokumen dihapus.', 'info');
      queryClient.invalidateQueries({ queryKey: ['childDocuments', familyId] });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (mode === 'kesehatan') {
    const contacts = child.emergencyContacts || [];
    return (
      <div className="space-y-4">
        {/* Emergency Contacts */}
        <Card className={`p-3.5 space-y-2.5 ${dimCard}`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-rose-500" /> Kontak Darurat Anak
              </p>
              <p className={`text-[10px] ${dimText}`}>Dokter anak, bidan, atau RS/IGD terdekat</p>
            </div>
            <Button variant="soft" onClick={() => setEcOpen(true)} className="text-[11px] px-2.5 py-1.5 min-h-[34px]">
              <Plus className="w-3.5 h-3.5" /> Kontak
            </Button>
          </div>
          {contacts.length === 0 ? (
            <p className={`text-[11px] ${dimText}`}>Belum ada kontak darurat tersimpan.</p>
          ) : (
            <div className="space-y-1.5">
              {contacts.map((ec) => (
                <div key={ec.id} className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      {ec.name} <span className={`font-normal ${dimText}`}>({ec.role})</span>
                    </p>
                    <p className={`text-[10px] truncate ${dimText}`}>{ec.phone}{ec.address ? ` • ${ec.address}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={`tel:${ec.phone.replace(/[^+\d]/g, '')}`}
                      className="min-h-[34px] px-2.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <Phone className="w-3 h-3" /> Telepon
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDeleteContact(ec.id)}
                      aria-label="Hapus kontak"
                      className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Health History */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-extrabold">Riwayat Sakit &amp; Dokter</p>
            <p className={`text-[11px] ${dimText}`}>Hanya mencatat &amp; mengingatkan, tidak mendiagnosis</p>
          </div>
          <Button onClick={() => setHrOpen(true)} className="text-xs px-3 py-2 shrink-0">
            <Plus className="w-4 h-4" /> Catat
          </Button>
        </div>

        {hrLoading ? (
          <Skeleton className="h-28" />
        ) : health.length === 0 ? (
          <EmptyState
            icon={Stethoscope}
            title="Belum ada riwayat kesehatan"
            description="Catat riwayat sakit, kunjungan dokter, atau alergi agar siap dibawa saat kontrol."
            action={
              <Button onClick={() => setHrOpen(true)} className="text-xs">
                <Plus className="w-4 h-4" /> Tambah Catatan
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            {health.map((hr) => {
              const meta = HEALTH_KIND_META[hr.kind] || HEALTH_KIND_META.catatan;
              return (
                <Card key={hr.id} className={`p-3.5 space-y-1.5 ${dimCard}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-extrabold">{hr.title}</p>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                      <p className={`text-[10px] ${dimText}`}>
                        {formatDate(hr.date)}
                        {hr.providerName ? ` • ${hr.providerName}` : ''}
                        {hr.clinic ? ` • ${hr.clinic}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteHealth(hr.id)}
                      aria-label="Hapus riwayat kesehatan"
                      className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {hr.symptoms && <p className={`text-[11px] ${dimText}`}>Gejala: {hr.symptoms}</p>}
                  {hr.notes && <p className={`text-[11px] ${dimText}`}>{hr.notes}</p>}
                  {hr.followUpDate && (
                    <Badge tone="amber">Kontrol ulang: {formatDate(hr.followUpDate)}</Badge>
                  )}
                </Card>
              );
            })}
          </div>
        )}

        <Card className={`p-3 text-[10px] ${dimCard}`}>
          <p className={dimText}>
            <strong>Disclaimer:</strong> AyFa hanya mencatat riwayat kesehatan dan jadwal kontrol. Aplikasi tidak mendiagnosis penyakit atau menyarankan dosis obat. Segera hubungi dokter/IGD bila kondisi anak darurat.
          </p>
        </Card>

        {/* Add Health Record Sheet */}
        <BottomSheet open={hrOpen} onClose={() => setHrOpen(false)} title="Catat Riwayat Kesehatan">
          <form onSubmit={handleSaveHealth} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Jenis"
                value={hrForm.kind}
                onChange={(e) => setHrForm({ ...hrForm, kind: e.target.value })}
                options={[
                  { value: 'kunjungan_dokter', label: 'Kunjungan Dokter' },
                  { value: 'sakit', label: 'Riwayat Sakit' },
                  { value: 'alergi', label: 'Alergi' },
                  { value: 'catatan', label: 'Catatan Umum' },
                ]}
              />
              <Input label="Tanggal" type="date" value={hrForm.date} onChange={(e) => setHrForm({ ...hrForm, date: e.target.value })} required />
            </div>
            <Input label="Judul" placeholder="Mis. Kontrol rutin 6 bulan" value={hrForm.title} onChange={(e) => setHrForm({ ...hrForm, title: e.target.value })} required />
            <Input label="Gejala (opsional)" placeholder="Mis. Batuk ringan, pilek" value={hrForm.symptoms} onChange={(e) => setHrForm({ ...hrForm, symptoms: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Nama Dokter / Bidan" value={hrForm.providerName} onChange={(e) => setHrForm({ ...hrForm, providerName: e.target.value })} />
              <Input label="Klinik / RS" value={hrForm.clinic} onChange={(e) => setHrForm({ ...hrForm, clinic: e.target.value })} />
            </div>
            <Input label="Jadwal Kontrol Ulang (opsional)" type="date" value={hrForm.followUpDate} onChange={(e) => setHrForm({ ...hrForm, followUpDate: e.target.value })} />
            <Textarea label="Catatan Dokter / Arahan" value={hrForm.notes} onChange={(e) => setHrForm({ ...hrForm, notes: e.target.value })} />
            <Button type="submit" className="w-full">Simpan Catatan</Button>
          </form>
        </BottomSheet>

        {/* Add Emergency Contact Sheet */}
        <BottomSheet open={ecOpen} onClose={() => setEcOpen(false)} title="Tambah Kontak Darurat">
          <form onSubmit={handleAddContact} className="space-y-3">
            <Input label="Nama Kontak" placeholder="Mis. dr. Dita Sp.A" value={ecForm.name} onChange={(e) => setEcForm({ ...ecForm, name: e.target.value })} required />
            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Peran"
                value={ecForm.role}
                onChange={(e) => setEcForm({ ...ecForm, role: e.target.value })}
                options={[
                  { value: 'Dokter Anak', label: 'Dokter Anak' },
                  { value: 'Bidan', label: 'Bidan' },
                  { value: 'RS / IGD', label: 'RS / IGD' },
                  { value: 'Lainnya', label: 'Lainnya' },
                ]}
              />
              <Input label="No. Telepon" placeholder="0812..." value={ecForm.phone} onChange={(e) => setEcForm({ ...ecForm, phone: e.target.value })} required />
            </div>
            <Input label="Alamat / Lokasi (opsional)" value={ecForm.address} onChange={(e) => setEcForm({ ...ecForm, address: e.target.value })} />
            <Button type="submit" className="w-full">Simpan Kontak Darurat</Button>
          </form>
        </BottomSheet>
      </div>
    );
  }

  // --- Mode: Dokumen Anak (Akses Dibatasi) ---
  if (pinStLoading) return <Skeleton className="h-44" />;

  if (pinStatus?.hasPin && !sessionToken) {
    return (
      <Card className={`p-5 space-y-4 text-center ${dimCard}`}>
        <div className="w-12 h-12 rounded-2xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div>
          <p className="text-sm font-extrabold">Dokumen Anak Terkunci</p>
          <p className={`text-xs mt-1 ${dimText}`}>
            Akta Lahir, KK, BPJS, dan Buku KIA dilindungi PIN 6 angka ruang pribadimu.
          </p>
        </div>
        <form onSubmit={handleUnlockPin} className="space-y-3 max-w-xs mx-auto">
          <Input
            label="Masukkan PIN 6 Angka"
            type="password"
            inputMode="numeric"
            maxLength={6}
            placeholder="••••••"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
          <Button type="submit" disabled={pinBusy || pinInput.length !== 6} className="w-full">
            <Unlock className="w-4 h-4" />
            {pinBusy ? 'Memverifikasi...' : 'Buka Dokumen'}
          </Button>
        </form>
      </Card>
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-teal-deep dark:text-teal-300" /> Dokumen Privat Anak
          </p>
          <p className={`text-[11px] ${dimText}`}>Akta, KK, BPJS &amp; KIA • tanpa link publik</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {pinStatus?.hasPin && (
            <button
              type="button"
              onClick={lockDocs}
              title="Kunci Dokumen"
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-dark-border flex items-center justify-center text-slate-600 dark:text-slate-300"
            >
              <Lock className="w-4 h-4" />
            </button>
          )}
          <Button onClick={() => setDocOpen(true)} className="text-xs px-3 py-2">
            <Plus className="w-4 h-4" /> Dokumen
          </Button>
        </div>
      </div>

      {!pinStatus?.hasPin && (
        <Card className="p-3 bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 space-y-2">
          <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
            Tips keamanan: Atur PIN 6 angka agar dokumen anak hanya bisa dibuka setelah verifikasi PIN.
          </p>
          <form onSubmit={handleUnlockPin} className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="PIN 6 angka"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="flex-1 min-h-[38px] px-3 rounded-xl bg-white dark:bg-dark-bg border border-amber-300 dark:border-amber-700 text-xs"
            />
            <Button type="submit" disabled={pinBusy || pinInput.length !== 6} className="text-xs px-3 min-h-[38px]">
              Atur PIN
            </Button>
          </form>
        </Card>
      )}

      {docLoading ? (
        <Skeleton className="h-28" />
      ) : docs.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Belum ada dokumen tersimpan"
          description="Simpan nomor dan foto scan Akta, KK, BPJS, atau Buku KIA secara privat tanpa link publik."
          action={
            <Button onClick={() => setDocOpen(true)} className="text-xs">
              <Plus className="w-4 h-4" /> Tambah Dokumen
            </Button>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {docs.map((d) => (
            <Card key={d.id} className={`p-3.5 space-y-2 ${dimCard}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-extrabold">{d.title}</p>
                    <Badge tone="teal">{DOC_TYPE_LABELS[d.docType] || d.docType}</Badge>
                  </div>
                  {d.docNumber && (
                    <p className={`text-[11px] font-mono ${dimText}`}>No: {d.docNumber}</p>
                  )}
                  {d.issuedDate && (
                    <p className={`text-[10px] ${dimText}`}>Terbit: {formatDate(d.issuedDate)}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteDoc(d.id)}
                  aria-label="Hapus dokumen"
                  className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {d.notes && <p className={`text-[11px] ${dimText}`}>{d.notes}</p>}
              {d.fileImage && (
                <button
                  type="button"
                  onClick={() => setLightboxImg(d.fileImage)}
                  className="w-full rounded-xl overflow-hidden border border-slate-200 dark:border-dark-border"
                >
                  <img src={d.fileImage} alt={d.title} className="w-full h-36 object-cover" />
                </button>
              )}
            </Card>
          ))}
        </div>
      )}

      <BottomSheet open={docOpen} onClose={() => setDocOpen(false)} title="Tambah Dokumen Privat Anak">
        <form onSubmit={handleSaveDoc} className="space-y-3">
          <Select
            label="Jenis Dokumen"
            value={docForm.docType}
            onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })}
            options={Object.entries(DOC_TYPE_LABELS).map(([v, l]) => ({ value: v, label: l }))}
          />
          <Input label="Nama Dokumen" placeholder="Mis. Akta Lahir" value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Nomor Dokumen" value={docForm.docNumber} onChange={(e) => setDocForm({ ...docForm, docNumber: e.target.value })} />
            <Input label="Tanggal Terbit" type="date" value={docForm.issuedDate} onChange={(e) => setDocForm({ ...docForm, issuedDate: e.target.value })} />
          </div>
          <Textarea label="Catatan (opsional)" value={docForm.notes} onChange={(e) => setDocForm({ ...docForm, notes: e.target.value })} />
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Foto / Scan Dokumen (Privat, tanpa link publik)
            </p>
            <input ref={docFileRef} type="file" accept="image/*" className="hidden" onChange={handlePickDocImage} />
            {docForm.fileImage ? (
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-dark-border">
                <img src={docForm.fileImage} alt="Preview dokumen" className="w-full h-36 object-cover" />
                <button
                  type="button"
                  onClick={() => setDocForm((f) => ({ ...f, fileImage: '' }))}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={imgBusy}
                onClick={() => docFileRef.current?.click()}
                className="w-full min-h-[46px] rounded-2xl border border-dashed border-slate-300 dark:border-dark-border text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                {imgBusy ? 'Memproses gambar...' : 'Unggah Scan Dokumen'}
              </button>
            )}
          </div>
          <Button type="submit" disabled={imgBusy} className="w-full">Simpan Dokumen</Button>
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
            alt="Scan dokumen privat"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
