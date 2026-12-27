import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bike, Car, Gauge, Home, Mic, Plus, Trash2, Wrench } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { daysUntil, formatDate, formatRupiah, todayKey } from '../../lib/format';
import { parseVoiceMaintenance } from '../../lib/voiceTx';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/UI';
import { BottomSheet } from '../../components/BottomSheet';
import { Input, MoneyInput, Select, Textarea } from '../../components/FormFields';
import { VoiceCaptureBar } from '../../components/VoiceCaptureBar';

const TABS = [
  { id: 'kendaraan', label: 'Kendaraan' },
  { id: 'servis', label: 'Riwayat Servis' },
  { id: 'rumah', label: 'Rumah & Elektronik' },
];

function DueBadge({ label, dateStr }) {
  const days = daysUntil(dateStr);
  if (days === null) return null;
  const tone = days < 0 ? 'rose' : days <= 30 ? 'amber' : 'sage';
  const text = days < 0 ? `Lewat ${Math.abs(days)} hr` : days === 0 ? 'Hari ini' : `${days} hr lagi`;
  return (
    <Badge tone={tone}>
      {label}: {text}
    </Badge>
  );
}

export function MaintenancePage() {
  const [params, setParams] = useSearchParams();
  const initial = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'kendaraan';
  const [active, setActive] = useState(initial);
  const { familyId, toast, confirm, isOnline } = useApp();
  const queryClient = useQueryClient();

  const [sheet, setSheet] = useState(null);
  const [sheetAutoVoice, setSheetAutoVoice] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceMeta, setVoiceMeta] = useState(null);
  const [vehForm, setVehForm] = useState({ name: '', plateNumber: '', kind: 'mobil', odometerKm: 0, nextServiceKm: 0, nextServiceDate: '', taxDueDate: '', stnkDueDate: '' });
  const [logForm, setLogForm] = useState({ vehicleId: '', serviceDate: todayKey(), odometerKm: 0, description: '', costAmount: 0, workshop: '' });
  const [homeForm, setHomeForm] = useState({ name: '', category: 'elektronik', purchaseDate: '', warrantyUntil: '', nextMaintenanceDate: '', estimatedCost: 0, note: '' });
  const [kmEdit, setKmEdit] = useState(null);
  const [kmVal, setKmVal] = useState(0);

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

  const switchTab = (id) => {
    setActive(id);
    setParams({ tab: id }, { replace: true });
  };

  const { data: vehicles = [], isLoading: vLoad } = useQuery({
    queryKey: ['vehicles', familyId],
    queryFn: () => api.get(`/families/${familyId}/vehicles`),
    enabled: Boolean(familyId),
  });
  const { data: logs = [], isLoading: lLoad } = useQuery({
    queryKey: ['serviceLogs', familyId],
    queryFn: () => api.get(`/families/${familyId}/service-logs`),
    enabled: Boolean(familyId),
  });
  const { data: homes = [], isLoading: hLoad } = useQuery({
    queryKey: ['homeAssets', familyId],
    queryFn: () => api.get(`/families/${familyId}/home-assets`),
    enabled: Boolean(familyId),
  });

  const addVehicle = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/vehicles`, vehForm);
      toast('Kendaraan berhasil ditambahkan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['vehicles', familyId] });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveKm = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/families/${familyId}/vehicles/${kmEdit.id}`, { odometerKm: parseInt(kmVal || '0', 10) });
      toast('Odometer diperbarui!', 'success');
      queryClient.invalidateQueries({ queryKey: ['vehicles', familyId] });
      setKmEdit(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addLog = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/service-logs`, {
        ...logForm,
        vehicleId: logForm.vehicleId || vehicles[0]?.id || '',
      });
      toast('Riwayat servis tercatat!', 'success');
      queryClient.invalidateQueries({ queryKey: ['serviceLogs', familyId] });
      queryClient.invalidateQueries({ queryKey: ['vehicles', familyId] });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addHome = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/families/${familyId}/home-assets`, homeForm);
      toast('Aset rumah berhasil disimpan!', 'success');
      queryClient.invalidateQueries({ queryKey: ['homeAssets', familyId] });
      setSheet(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const delItem = async (col, qKey, id) => {
    const titleMap = {
      vehicles: 'Hapus Kendaraan?',
      'service-logs': 'Hapus Riwayat Servis?',
      'home-assets': 'Hapus Aset Rumah?',
    };
    const ok = await confirm({
      title: titleMap[col] || 'Hapus Data Maintenance?',
      message: 'Data akan dipindahkan ke Sampah dan dapat dipulihkan jika diperlukan.',
    });
    if (!ok) return;
    await api.del(`/families/${familyId}/${col}/${id}`);
    toast('Data dipindahkan ke sampah.', 'info');
    queryClient.invalidateQueries({ queryKey: [qKey, familyId] });
  };

  const applyMaintVoice = async (kind, transcript) => {
    const contextMap = {
      kendaraan: 'maintenance_kendaraan',
      servis: 'maintenance_servis',
      rumah: 'maintenance_rumah',
      km: 'maintenance_km',
    };
    setVoiceBusy(true);
    try {
      let res = null;
      if (isOnline && familyId) {
        try {
          res = await api.post(`/families/${familyId}/ai/voice-parse`, {
            transcript,
            context: contextMap[kind] || 'maintenance_servis',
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
        if (kind === 'kendaraan' && res.maintenanceVehicle) {
          setVehForm((f) => ({ ...f, ...res.maintenanceVehicle }));
        } else if (kind === 'servis' && res.maintenanceService) {
          setLogForm((f) => ({
            ...f,
            vehicleId: res.maintenanceService.vehicleId || f.vehicleId,
            serviceDate: res.maintenanceService.serviceDate || f.serviceDate,
            odometerKm: res.maintenanceService.odometerKm || f.odometerKm,
            description: res.maintenanceService.description || f.description,
            costAmount: res.maintenanceService.costAmount || 0,
            workshop: res.maintenanceService.workshop || f.workshop,
          }));
        } else if (kind === 'rumah' && res.maintenanceHome) {
          setHomeForm((f) => ({ ...f, ...res.maintenanceHome }));
        } else if (kind === 'km' && res.maintenanceKm?.odometerKm > 0) {
          setKmVal(res.maintenanceKm.odometerKm);
        } else {
          const parsed = parseVoiceMaintenance(kind, transcript, vehicles);
          if (kind === 'kendaraan') setVehForm((f) => ({ ...f, ...parsed }));
          else if (kind === 'servis') setLogForm((f) => ({ ...f, ...parsed }));
          else if (kind === 'rumah') setHomeForm((f) => ({ ...f, ...parsed }));
          else if (kind === 'km' && parsed.odometerKm > 0) setKmVal(parsed.odometerKm);
        }
        toast(
          res.extractionSource === 'gemini'
            ? 'Form terisi dari Gemini Pro! Periksa lalu simpan.'
            : 'Form terisi dari suara (lokal)! Periksa lalu simpan.',
          'success'
        );
      } else {
        const parsed = parseVoiceMaintenance(kind, transcript, vehicles);
        setVoiceMeta({ extractionSource: 'local', extractionModel: 'local-rules', reasoning: 'Diisi dengan parser lokal.' });
        if (kind === 'kendaraan') setVehForm((f) => ({ ...f, ...parsed }));
        else if (kind === 'servis') setLogForm((f) => ({ ...f, ...parsed }));
        else if (kind === 'rumah') setHomeForm((f) => ({ ...f, ...parsed }));
        else if (kind === 'km' && parsed.odometerKm > 0) setKmVal(parsed.odometerKm);
        toast('Form terisi dari suara! Periksa lalu simpan.', 'success');
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const totalServiceCost = logs.reduce((a, b) => a + (b.costAmount || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Maintenance</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Servis, pajak/STNK, rumah & elektronik</p>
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

      {active === 'kendaraan' && (
        <div className="space-y-3">
          {vLoad ? (
            <Skeleton className="h-36" />
          ) : vehicles.length === 0 ? (
            <EmptyState icon={Car} title="Belum ada kendaraan" description="Pantau kilometer servis, pajak tahunan, dan STNK 5-tahunan." />
          ) : (
            vehicles.map((v) => {
              const Icon = v.kind === 'motor' ? Bike : Car;
              const kmLeft = v.nextServiceKm > 0 ? v.nextServiceKm - v.odometerKm : null;
              return (
                <Card key={v.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-11 h-11 rounded-2xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-200 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{v.name}</p>
                        <p className="text-xs font-semibold text-slate-500">{v.plateNumber}</p>
                      </div>
                    </div>
                    <button onClick={() => delItem('vehicles', 'vehicles', v.id)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                      <p className="text-[10px] text-slate-500 flex items-center gap-1"><Gauge className="w-3 h-3" /> Odometer</p>
                      <p className="font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">{v.odometerKm.toLocaleString('id-ID')} km</p>
                    </div>
                    <div className="rounded-xl bg-cream dark:bg-dark-bg p-2.5">
                      <p className="text-[10px] text-slate-500">Servis Berikutnya</p>
                      <p className={`font-extrabold mt-0.5 ${kmLeft !== null && kmLeft <= 500 ? 'text-coral-dark dark:text-coral' : 'text-teal-deep dark:text-teal-300'}`}>
                        {kmLeft !== null ? `${Math.max(0, kmLeft).toLocaleString('id-ID')} km lagi` : formatDate(v.nextServiceDate)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <DueBadge label="Pajak" dateStr={v.taxDueDate} />
                    <DueBadge label="STNK" dateStr={v.stnkDueDate} />
                    <DueBadge label="Servis" dateStr={v.nextServiceDate} />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="soft"
                      className="text-xs"
                      onClick={() => {
                        setKmEdit(v);
                        setKmVal(v.odometerKm);
                      }}
                    >
                      Update KM
                    </Button>
                    <Button
                      variant="ghost"
                      className="text-xs border border-slate-200 dark:border-dark-border"
                      onClick={() => {
                        setLogForm({ vehicleId: v.id, serviceDate: todayKey(), odometerKm: v.odometerKm, description: '', costAmount: 0, workshop: '' });
                        setSheet('servis');
                      }}
                    >
                      Catat Servis
                    </Button>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {active === 'servis' && (
        <div className="space-y-3">
          <Card className="p-3.5 flex items-center justify-between bg-teal-soft/60 dark:bg-teal-deep/30">
            <span className="text-xs font-semibold text-teal-deep dark:text-teal-200">Total Biaya Servis Tercatat</span>
            <span className="text-sm font-extrabold text-teal-deep dark:text-white">{formatRupiah(totalServiceCost)}</span>
          </Card>
          {lLoad ? (
            <Skeleton className="h-28" />
          ) : logs.length === 0 ? (
            <EmptyState icon={Wrench} title="Belum ada riwayat servis" />
          ) : (
            logs.map((sl) => (
              <Card key={sl.id} className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{sl.vehicleName || 'Kendaraan'}</p>
                    <Badge tone="teal">{sl.odometerKm.toLocaleString('id-ID')} km</Badge>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 mt-1">{sl.description}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{formatDate(sl.serviceDate)} • {sl.workshop || 'Bengkel'}</p>
                </div>
                <div className="flex flex-col items-end shrink-0 gap-1">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">{formatRupiah(sl.costAmount)}</span>
                  <button onClick={() => delItem('service-logs', 'serviceLogs', sl.id)} className="text-slate-400 hover:text-rose-500 p-1">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {active === 'rumah' && (
        <div className="space-y-3">
          {hLoad ? (
            <Skeleton className="h-28" />
          ) : homes.length === 0 ? (
            <EmptyState icon={Home} title="Belum ada aset rumah" description="Catat AC, filter air, kulkas, atau jadwal perawatan rumah." />
          ) : (
            homes.map((ha) => (
              <Card key={ha.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{ha.name}</p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <Badge tone="teal">{ha.category}</Badge>
                      <DueBadge label="Rawat" dateStr={ha.nextMaintenanceDate} />
                    </div>
                  </div>
                  <button onClick={() => delItem('home-assets', 'homeAssets', ha.id)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{ha.note}</p>
                <div className="flex justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100 dark:border-dark-border">
                  <span>Garansi s/d: {ha.warrantyUntil ? formatDate(ha.warrantyUntil) : '-'}</span>
                  <span className="font-bold text-slate-800 dark:text-slate-100">Est. {formatRupiah(ha.estimatedCost)}</span>
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Sheets */}
      <BottomSheet open={sheet === 'kendaraan'} onClose={closeSheet} title="Tambah Kendaraan">
        <VoiceCaptureBar
          open={sheet === 'kendaraan'}
          autoStart={sheetAutoVoice}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "motor Vario B 1234 XYZ odometer 15000 km"'
          onTranscript={(txt) => applyMaintVoice('kendaraan', txt)}
        />
        <form onSubmit={addVehicle} className="space-y-3">
          <Input label="Nama Kendaraan" placeholder="Honda CR-V" value={vehForm.name} onChange={(e) => setVehForm({ ...vehForm, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Plat Nomor" value={vehForm.plateNumber} onChange={(e) => setVehForm({ ...vehForm, plateNumber: e.target.value })} />
            <Select label="Jenis" value={vehForm.kind} onChange={(e) => setVehForm({ ...vehForm, kind: e.target.value })} options={[{ value: 'mobil', label: 'Mobil' }, { value: 'motor', label: 'Motor' }]} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Odometer (km)" type="number" value={vehForm.odometerKm} onChange={(e) => setVehForm({ ...vehForm, odometerKm: parseInt(e.target.value || '0', 10) })} />
            <Input label="Servis di KM" type="number" value={vehForm.nextServiceKm} onChange={(e) => setVehForm({ ...vehForm, nextServiceKm: parseInt(e.target.value || '0', 10) })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Pajak Tahunan" type="date" value={vehForm.taxDueDate} onChange={(e) => setVehForm({ ...vehForm, taxDueDate: e.target.value })} />
            <Input label="STNK 5-Tahunan" type="date" value={vehForm.stnkDueDate} onChange={(e) => setVehForm({ ...vehForm, stnkDueDate: e.target.value })} />
          </div>
          <Button type="submit" className="w-full">Simpan Kendaraan</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={Boolean(kmEdit)} onClose={() => { setKmEdit(null); setVoiceMeta(null); setVoiceBusy(false); }} title={`Update KM ${kmEdit?.name || ''}`}>
        <VoiceCaptureBar
          open={Boolean(kmEdit)}
          autoStart={false}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "29500 kilometer" atau "dua puluh sembilan ribu km"'
          onTranscript={(txt) => applyMaintVoice('km', txt)}
        />
        <form onSubmit={saveKm} className="space-y-3">
          <Input label="Odometer Terbaru (km)" type="number" value={kmVal} onChange={(e) => setKmVal(e.target.value)} required />
          <Button type="submit" className="w-full">Simpan Odometer</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'servis'} onClose={closeSheet} title="Catat Riwayat Servis">
        <VoiceCaptureBar
          open={sheet === 'servis'}
          autoStart={sheetAutoVoice}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "servis HR-V ganti oli di bengkel Honda 850rb km 30000"'
          onTranscript={(txt) => applyMaintVoice('servis', txt)}
        />
        <form onSubmit={addLog} className="space-y-3">
          <Select label="Kendaraan" value={logForm.vehicleId} onChange={(e) => setLogForm({ ...logForm, vehicleId: e.target.value })} options={vehicles.map((v) => ({ value: v.id, label: v.name }))} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Tanggal" type="date" value={logForm.serviceDate} onChange={(e) => setLogForm({ ...logForm, serviceDate: e.target.value })} />
            <Input label="KM Saat Servis" type="number" value={logForm.odometerKm} onChange={(e) => setLogForm({ ...logForm, odometerKm: parseInt(e.target.value || '0', 10) })} />
          </div>
          <Textarea label="Pekerjaan Servis" value={logForm.description} onChange={(e) => setLogForm({ ...logForm, description: e.target.value })} required />
          <Input label="Bengkel" value={logForm.workshop} onChange={(e) => setLogForm({ ...logForm, workshop: e.target.value })} />
          <MoneyInput label="Biaya Servis" value={logForm.costAmount} onChange={(v) => setLogForm({ ...logForm, costAmount: v })} />
          <Button type="submit" className="w-full">Simpan Riwayat</Button>
        </form>
      </BottomSheet>

      <BottomSheet open={sheet === 'rumah'} onClose={closeSheet} title="Tambah Aset Rumah / Elektronik">
        <VoiceCaptureBar
          open={sheet === 'rumah'}
          autoStart={sheetAutoVoice}
          busy={voiceBusy}
          aiMeta={voiceMeta}
          exampleHint='Contoh: "cuci AC kamar minggu depan estimasi 150rb"'
          onTranscript={(txt) => applyMaintVoice('rumah', txt)}
        />
        <form onSubmit={addHome} className="space-y-3">
          <Input label="Nama Aset" value={homeForm.name} onChange={(e) => setHomeForm({ ...homeForm, name: e.target.value })} required />
          <Select label="Kategori" value={homeForm.category} onChange={(e) => setHomeForm({ ...homeForm, category: e.target.value })} options={[{ value: 'elektronik', label: 'Elektronik' }, { value: 'rumah', label: 'Rumah' }, { value: 'perabot', label: 'Perabot' }]} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Garansi Sampai" type="date" value={homeForm.warrantyUntil} onChange={(e) => setHomeForm({ ...homeForm, warrantyUntil: e.target.value })} />
            <Input label="Jadwal Perawatan" type="date" value={homeForm.nextMaintenanceDate} onChange={(e) => setHomeForm({ ...homeForm, nextMaintenanceDate: e.target.value })} />
          </div>
          <MoneyInput label="Estimasi Biaya Rawat" value={homeForm.estimatedCost} onChange={(v) => setHomeForm({ ...homeForm, estimatedCost: v })} />
          <Textarea label="Catatan" value={homeForm.note} onChange={(e) => setHomeForm({ ...homeForm, note: e.target.value })} />
          <Button type="submit" className="w-full">Simpan Aset</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
