import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  HardDriveUpload,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import {
  formatBackupTimestamp,
  formatBytes,
  isRestoreConfirmValid,
  summarizeTableCounts,
} from '../../lib/backupUtils';
import { BottomSheet } from '../../components/BottomSheet';
import { Badge, Button, Card } from '../../components/UI';
import { Input, Select } from '../../components/FormFields';

const RETENTION_OPTIONS = [
  { value: '7', label: '7 backup terakhir' },
  { value: '14', label: '14 backup terakhir' },
  { value: '30', label: '30 backup terakhir' },
  { value: '60', label: '60 backup terakhir' },
];

export function BackupDriveCard() {
  const { familyId, toast } = useApp();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const fileInputRef = useRef(null);

  const [setupOpen, setSetupOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const [autoEnabled, setAutoEnabled] = useState(true);
  const [retentionDays, setRetentionDays] = useState('14');
  const [cfgDirty, setCfgDirty] = useState(false);

  // Restore flow state
  const [inspectBusy, setInspectBusy] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState(null); // { source: 'drive'|'local', fileId?, file?, label, info }
  const [restoreMode, setRestoreMode] = useState('replace');
  const [confirmText, setConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);

  const { data: status, isLoading, refetch } = useQuery({
    queryKey: ['backupStatus', familyId],
    queryFn: () => api.get(`/families/${familyId}/backup/status`),
    enabled: Boolean(familyId),
    staleTime: 30 * 1000,
    retry: false,
  });

  // Sync local form state when status loads
  useEffect(() => {
    if (!status || cfgDirty) return;
    setAutoEnabled(Boolean(status.autoEnabled));
    setRetentionDays(String(status.retentionDays || 14));
  }, [status, cfgDirty]);

  // Handle OAuth callback redirect query params (?gdrive=connected|error)
  useEffect(() => {
    const gdriveState = params.get('gdrive');
    if (!gdriveState) return;
    const msg = params.get('msg');
    if (gdriveState === 'connected') {
      toast('Google Drive berhasil terhubung untuk backup otomatis!', 'success');
      queryClient.invalidateQueries({ queryKey: ['backupStatus', familyId] });
    } else if (gdriveState === 'error') {
      toast(msg || 'Gagal menghubungkan Google Drive.', 'error');
    }
    const next = new URLSearchParams(params);
    next.delete('gdrive');
    next.delete('msg');
    setParams(next, { replace: true });
  }, [params, setParams, toast, queryClient, familyId]);

  const handleConnectDrive = async () => {
    if (connecting) return;
    setConnecting(true);
    try {
      const res = await api.get(`/families/${familyId}/backup/gdrive/auth-url`);
      if (!res?.authUrl) throw new Error('URL otorisasi Google tidak tersedia.');
      window.location.href = res.authUrl;
    } catch (err) {
      toast(err.message || 'Gagal memulai koneksi Google Drive.', 'error');
      setConnecting(false);
    }
  };

  const handleRunBackup = async () => {
    if (backingUp) return;
    setBackingUp(true);
    try {
      const rec = await api.post(`/families/${familyId}/backup/run`, {});
      toast(
        `Backup tersimpan ke Drive (${formatBytes(rec?.sizeBytes || 0)}${rec?.prunedCount ? `, ${rec.prunedCount} file lama dibersihkan` : ''}).`,
        'success'
      );
      await refetch();
    } catch (err) {
      toast(err.message || 'Gagal menjalankan backup ke Google Drive.', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownloadLocal = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      await api.download(`/families/${familyId}/backup/download`, `ayfa-backup-${stamp}.ayfa.bak`);
      toast('File backup terenkripsi (.ayfa.bak) berhasil diunduh.', 'success');
      await refetch();
    } catch (err) {
      toast(err.message || 'Gagal mengunduh file backup.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleSaveConfig = async () => {
    if (savingCfg) return;
    setSavingCfg(true);
    try {
      await api.put(`/families/${familyId}/backup/config`, {
        autoEnabled,
        retentionDays: Number(retentionDays) || 14,
        folderName: status?.folderName || 'AyFa-Backups',
      });
      setCfgDirty(false);
      toast('Pengaturan backup otomatis disimpan.', 'success');
      await refetch();
    } catch (err) {
      toast(err.message || 'Gagal menyimpan pengaturan backup.', 'error');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleDisconnect = async () => {
    if (disconnecting) return;
    if (!window.confirm('Putuskan koneksi Google Drive? File backup lama di Drive tidak akan dihapus.')) return;
    setDisconnecting(true);
    try {
      await api.del(`/families/${familyId}/backup/gdrive/disconnect`);
      setCfgDirty(false);
      toast('Koneksi Google Drive diputuskan.', 'info');
      await refetch();
    } catch (err) {
      toast(err.message || 'Gagal memutuskan Google Drive.', 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleInspectDriveFile = async (file) => {
    if (inspectBusy || !file?.id) return;
    setInspectBusy(true);
    try {
      const info = await api.post(`/families/${familyId}/backup/inspect`, { fileId: file.id });
      setRestoreTarget({
        source: 'drive',
        fileId: file.id,
        label: file.name,
        info,
      });
      setRestoreMode('replace');
      setConfirmText('');
      setRestoreOpen(true);
    } catch (err) {
      toast(err.message || 'Gagal memverifikasi file backup di Drive.', 'error');
    } finally {
      setInspectBusy(false);
    }
  };

  const handleLocalFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setInspectBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const info = await api.upload(`/families/${familyId}/backup/inspect`, fd);
      setRestoreTarget({
        source: 'local',
        file,
        label: file.name,
        info,
      });
      setRestoreMode('replace');
      setConfirmText('');
      setRestoreOpen(true);
    } catch (err) {
      toast(err.message || 'File backup tidak valid atau kunci enkripsi tidak cocok.', 'error');
    } finally {
      setInspectBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget || !isRestoreConfirmValid(confirmText) || restoring) return;
    setRestoring(true);
    try {
      if (restoreTarget.source === 'drive') {
        await api.post(`/families/${familyId}/backup/restore/drive`, {
          fileId: restoreTarget.fileId,
          mode: restoreMode,
          confirmText: confirmText.trim(),
        });
      } else {
        const fd = new FormData();
        fd.append('file', restoreTarget.file);
        fd.append('mode', restoreMode);
        fd.append('confirmText', confirmText.trim());
        await api.upload(`/families/${familyId}/backup/restore/upload`, fd);
      }
      queryClient.clear();
      setRestoreOpen(false);
      setConfirmText('');
      toast('Database berhasil dipulihkan! Memuat ulang aplikasi...', 'success');
      setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      toast(err.message || 'Gagal memulihkan database.', 'error');
      setRestoring(false);
    }
  };

  const copyRedirectUri = () => {
    const uri = status?.redirectUri || 'https://ayfa-api.vercel.app/api/v1/backup/gdrive/callback';
    navigator.clipboard?.writeText(uri);
    toast('Redirect URI disalin!', 'success');
  };

  const connected = Boolean(status?.connected);
  const oauthConfigured = Boolean(status?.oauthConfigured);
  const lastRun = status?.lastRun || null;
  const driveFiles = Array.isArray(status?.driveFiles) ? status.driveFiles : [];
  const tableSummary = summarizeTableCounts(restoreTarget?.info?.tableCounts);
  const canConfirmRestore = isRestoreConfirmValid(confirmText);

  return (
    <>
      <Card className="p-4 space-y-3 border-teal-deep/20 dark:border-teal-700/40">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Cloud className="w-4 h-4 text-teal-deep dark:text-teal-300 shrink-0" />
              Backup Database & Google Drive
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              Snapshot terenkripsi AES-256 otomatis setiap hari pukul <strong>02:00 WIB</strong> ke folder{' '}
              <strong>{status?.folderName || 'AyFa-Backups'}</strong>.
            </p>
          </div>
          <Badge tone={connected ? 'sage' : oauthConfigured ? 'amber' : 'slate'}>
            {isLoading ? 'Memuat...' : connected ? 'Terhubung' : oauthConfigured ? 'Belum Terhubung' : 'Backup Lokal'}
          </Badge>
        </div>

        {/* Status summary strip */}
        <div className="rounded-xl bg-cream/90 dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border p-3 space-y-2 text-[11px]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 font-semibold text-teal-deep dark:text-teal-200">
              <ShieldCheck className="w-3.5 h-3.5" />
              Enkripsi AES-256-GCM • Kompresi Gzip
            </span>
            {connected && status?.accountEmail && (
              <span className="text-slate-500 dark:text-slate-400 truncate max-w-[190px]">
                {status.accountEmail}
              </span>
            )}
          </div>

          {lastRun ? (
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 dark:border-dark-border text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                {lastRun.status === 'success' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                )}
                <span className="truncate">
                  Terakhir: <strong>{formatBackupTimestamp(lastRun.createdAt)}</strong>
                </span>
              </span>
              <span className="font-bold tabular-nums shrink-0 text-slate-700 dark:text-slate-200">
                {lastRun.status === 'success' ? `${formatBytes(lastRun.sizeBytes)} • ${lastRun.totalRows || 0} baris` : 'Gagal'}
              </span>
            </div>
          ) : (
            <p className="text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-200/60 dark:border-dark-border">
              Belum ada riwayat backup. Kamu bisa mengunduh backup lokal kapan saja atau menghubungkan Google Drive.
            </p>
          )}
          {lastRun?.status === 'failed' && lastRun.errorMessage && (
            <p className="text-rose-600 dark:text-rose-400 leading-snug">{lastRun.errorMessage}</p>
          )}
        </div>

        {/* Primary Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {connected ? (
            <Button
              onClick={handleRunBackup}
              loading={backingUp}
              loadingText="Mencadangkan..."
              className="min-h-[44px] text-xs"
            >
              <HardDriveUpload className="w-4 h-4" /> Backup ke Drive
            </Button>
          ) : oauthConfigured ? (
            <Button
              onClick={handleConnectDrive}
              loading={connecting}
              loadingText="Membuka Google..."
              className="min-h-[44px] text-xs"
            >
              <Cloud className="w-4 h-4" /> Hubungkan Google Drive
            </Button>
          ) : (
            <Button
              variant="soft"
              onClick={() => setSetupOpen((v) => !v)}
              className="min-h-[44px] text-xs"
            >
              <CloudOff className="w-4 h-4" />
              Panduan Hubungkan Drive
              {setupOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </Button>
          )}

          <Button
            variant={connected ? 'soft' : 'primary'}
            onClick={handleDownloadLocal}
            loading={downloading}
            loadingText="Menyiapkan..."
            className="min-h-[44px] text-xs"
          >
            <Download className="w-4 h-4" /> Unduh Backup Lokal (.bak)
          </Button>
        </div>

        {/* Setup guide when Google OAuth env vars are not yet configured */}
        {!connected && !oauthConfigured && setupOpen && (
          <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 p-3 space-y-2 text-[11px] text-amber-950 dark:text-amber-100 leading-relaxed">
            <p className="font-bold">3 Langkah Aktifkan Auto-Backup Google Drive:</p>
            <ol className="list-decimal list-inside space-y-1.5">
              <li>
                Di <strong>Google Cloud Console</strong>, aktifkan <strong>Google Drive API</strong> lalu buat <em>OAuth Client ID (Web application)</em>.
              </li>
              <li>
                Tambahkan <strong>Authorized Redirect URI</strong> ini:
                <div className="mt-1 flex items-center gap-1.5 bg-white/80 dark:bg-dark-card rounded-lg border border-amber-200 dark:border-amber-700 px-2 py-1.5">
                  <code className="text-[10px] break-all flex-1 text-slate-800 dark:text-slate-100">
                    {status?.redirectUri || 'https://ayfa-api.vercel.app/api/v1/backup/gdrive/callback'}
                  </code>
                  <button
                    type="button"
                    onClick={copyRedirectUri}
                    aria-label="Salin Redirect URI"
                    className="p-1.5 rounded-md hover:bg-amber-100 dark:hover:bg-dark-border text-teal-deep dark:text-teal-300 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
              <li>
                Simpan <code className="font-semibold">GDRIVE_CLIENT_ID</code> dan{' '}
                <code className="font-semibold">GDRIVE_CLIENT_SECRET</code> di environment backend Vercel (<code>ayfa-api</code>), lalu tombol <strong>Hubungkan Google Drive</strong> akan otomatis muncul.
              </li>
            </ol>
          </div>
        )}

        {/* Auto-backup settings (when connected) */}
        {connected && (
          <div className="rounded-xl bg-white/70 dark:bg-dark-card border border-slate-200/70 dark:border-dark-border p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Jadwal Otomatis Harian</p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {status?.scheduleLabel || 'Setiap hari pukul 02:00 WIB'} • + 1 arsip bulanan (6 bulan)
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoEnabled}
                onClick={() => {
                  setAutoEnabled((v) => !v);
                  setCfgDirty(true);
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  autoEnabled ? 'bg-teal-deep' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    autoEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
              <Select
                label="Retensi Harian"
                value={retentionDays}
                onChange={(e) => {
                  setRetentionDays(e.target.value);
                  setCfgDirty(true);
                }}
                options={RETENTION_OPTIONS}
              />
              <Button
                variant="soft"
                onClick={handleSaveConfig}
                disabled={!cfgDirty || savingCfg}
                loading={savingCfg}
                className="min-h-[44px] text-xs px-4"
              >
                Simpan
              </Button>
            </div>

            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-dark-border text-[11px]">
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex items-center gap-1 font-semibold text-teal-deep dark:text-teal-300 hover:underline"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Muat ulang daftar
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400 hover:underline"
              >
                <Unplug className="w-3.5 h-3.5" /> Putuskan Drive
              </button>
            </div>
          </div>
        )}

        {/* Drive Files List */}
        {connected && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-teal-deep dark:text-teal-300" />
                Arsip di Google Drive ({driveFiles.length})
              </p>
            </div>

            {status?.driveListWarning && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-2.5 py-2 border border-amber-200 dark:border-amber-800">
                {status.driveListWarning}
              </p>
            )}

            {driveFiles.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 py-2">
                Belum ada file backup di folder Drive. Tekan <strong>Backup ke Drive</strong> untuk membuat snapshot pertama.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                {driveFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-cream/70 dark:bg-dark-bg border border-slate-200/70 dark:border-dark-border px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                        {f.name}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatBackupTimestamp(f.createdTime)} • {formatBytes(f.size)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {f.webViewLink && (
                        <a
                          href={f.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Buka di Google Drive"
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-teal-deep dark:hover:text-teal-300 hover:bg-white dark:hover:bg-dark-card"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={inspectBusy}
                        onClick={() => handleInspectDriveFile(f)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-coral-soft dark:bg-coral/20 text-coral-dark dark:text-coral text-[11px] font-bold flex items-center gap-1 hover:opacity-90 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" /> Pulihkan
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Local File Restore */}
        <div className="pt-2 border-t border-slate-200/60 dark:border-dark-border flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Punya file <code>.ayfa.bak</code> lokal?
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".bak,.json,application/octet-stream"
            className="hidden"
            onChange={handleLocalFileChange}
          />
          <Button
            variant="ghost"
            disabled={inspectBusy}
            loading={inspectBusy}
            loadingText="Memverifikasi..."
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[40px] text-xs px-3 text-teal-deep dark:text-teal-300"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Pulihkan dari File Lokal
          </Button>
        </div>
      </Card>

      {/* Verified Restore Confirmation Bottom Sheet */}
      <BottomSheet
        open={restoreOpen}
        onClose={() => {
          if (!restoring) setRestoreOpen(false);
        }}
        title="Konfirmasi Pemulihan Database"
      >
        <div className="space-y-3.5">
          <div className="rounded-xl bg-teal-soft/70 dark:bg-teal-deep/30 border border-teal-deep/15 dark:border-teal-700/50 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-teal-deep dark:text-teal-100 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Backup Terverifikasi (SHA-256)
              </span>
              <Badge tone="teal">v{restoreTarget?.info?.appVersion || '1.0.0'}</Badge>
            </div>
            <p className="text-[11px] text-slate-700 dark:text-slate-200 truncate">
              File: <strong>{restoreTarget?.label}</strong>
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
              Waktu: <strong>{formatBackupTimestamp(restoreTarget?.info?.createdAt)}</strong> • Total:{' '}
              <strong>{restoreTarget?.info?.totalRows || 0} baris</strong>
            </p>

            {tableSummary.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {tableSummary.slice(0, 6).map((t) => (
                  <span
                    key={t.key}
                    className="rounded-full bg-white/85 dark:bg-dark-card border border-slate-200/70 dark:border-dark-border px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums"
                  >
                    {t.label}: {t.count}
                  </span>
                ))}
              </div>
            )}
          </div>

          <Select
            label="Mode Pemulihan"
            value={restoreMode}
            onChange={(e) => setRestoreMode(e.target.value)}
            options={[
              { value: 'replace', label: 'Ganti Penuh (Kembalikan Persis Seperti Backup)' },
              { value: 'merge', label: 'Gabungkan (Upsert tanpa menghapus data baru)' },
            ]}
          />

          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-100">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {restoreMode === 'replace'
                ? 'Seluruh data keluarga saat ini akan diganti sesuai isi snapshot backup ini dalam 1 transaksi atomik. Pengaturan koneksi Google Drive tetap aman.'
                : 'Data dari snapshot akan ditambahkan atau diperbarui berdasarkan ID tanpa menghapus data baru yang dibuat setelah backup.'}
            </span>
          </div>

          <Input
            label='Ketik "PULIHKAN" untuk mengonfirmasi'
            placeholder="PULIHKAN"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoComplete="off"
          />

          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="ghost"
              disabled={restoring}
              onClick={() => setRestoreOpen(false)}
              className="min-h-[44px]"
            >
              Batal
            </Button>
            <Button
              variant={restoreMode === 'replace' ? 'danger' : 'primary'}
              disabled={!canConfirmRestore || restoring}
              loading={restoring}
              loadingText="Memulihkan..."
              onClick={handleConfirmRestore}
              className="min-h-[44px]"
            >
              Pulihkan Sekarang
            </Button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
