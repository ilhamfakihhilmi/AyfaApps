import { useState } from 'react';
import { History, RefreshCw, Tag } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import {
  APP_VERSION,
  BUILD_TIME,
  RELEASE_NOTES,
  applyAppUpdate,
  checkForAppUpdate,
} from '../../lib/appVersion';
import { BottomSheet } from '../../components/BottomSheet';
import { Badge, Button, Card } from '../../components/UI';

const STORAGE_LABELS = {
  postgres: 'Neon Postgres',
  firestore: 'Firestore',
  memory: 'Dev Lokal',
};

function formatBuildTime(iso) {
  if (!iso) return 'Mode Pengembangan';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AppVersionCard() {
  const { apiVersion, apiSpecVersion, schemaVersion, storage, toast } = useApp();
  const [checking, setChecking] = useState(false);
  const [updateFound, setUpdateFound] = useState(null);
  const [changelogOpen, setChangelogOpen] = useState(false);

  const handleCheck = async () => {
    setChecking(true);
    try {
      const res = await checkForAppUpdate();
      if (!res.ok) {
        toast('Tidak dapat memeriksa pembaruan saat ini.', 'info');
        return;
      }
      if (res.hasUpdate) {
        setUpdateFound(res);
        toast(`Pembaruan v${res.latestVersion} tersedia!`, 'info');
      } else {
        setUpdateFound(null);
        toast(`AyFa sudah di versi terbaru (v${APP_VERSION}).`, 'success');
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <Card className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Tag className="w-4 h-4 text-teal-deep dark:text-teal-300" /> Versi &amp; Pembaruan
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Pantau versi aplikasi, API, dan skema database.
            </p>
          </div>
          <Badge tone="teal">v{APP_VERSION}</Badge>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2.5 border border-slate-200/70 dark:border-dark-border">
            <p className="text-slate-400">Aplikasi (PWA)</p>
            <p className="font-extrabold text-slate-800 dark:text-slate-100">v{APP_VERSION}</p>
          </div>
          <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2.5 border border-slate-200/70 dark:border-dark-border">
            <p className="text-slate-400">API Server</p>
            <p className="font-extrabold text-slate-800 dark:text-slate-100">
              v{apiVersion || APP_VERSION} • /api/{apiSpecVersion || 'v1'}
            </p>
          </div>
          <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2.5 border border-slate-200/70 dark:border-dark-border">
            <p className="text-slate-400">Database</p>
            <p className="font-extrabold text-slate-800 dark:text-slate-100 truncate">
              {STORAGE_LABELS[storage] || storage || 'Dev Lokal'}
            </p>
          </div>
          <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-2.5 border border-slate-200/70 dark:border-dark-border">
            <p className="text-slate-400">Skema DB</p>
            <p className="font-extrabold text-slate-800 dark:text-slate-100">v{schemaVersion || 1}</p>
          </div>
        </div>

        <p className="text-[10px] text-slate-400">
          Build: {formatBuildTime(BUILD_TIME)}
        </p>

        {updateFound ? (
          <Button variant="coral" onClick={applyAppUpdate} className="w-full text-xs min-h-[42px]">
            <RefreshCw className="w-3.5 h-3.5" /> Perbarui ke v{updateFound.latestVersion} Sekarang
          </Button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="soft" disabled={checking} onClick={handleCheck} className="text-xs min-h-[42px]">
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Memeriksa...' : 'Cek Pembaruan'}
            </Button>
            <Button variant="ghost" onClick={() => setChangelogOpen(true)} className="text-xs min-h-[42px]">
              <History className="w-3.5 h-3.5" /> Riwayat Versi
            </Button>
          </div>
        )}
      </Card>

      <BottomSheet
        open={changelogOpen}
        onClose={() => setChangelogOpen(false)}
        title="Riwayat Versi AyFa"
      >
        <div className="space-y-3">
          {RELEASE_NOTES.map((rel) => (
            <Card key={rel.version} className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  v{rel.version} — {rel.title}
                </p>
                <Badge tone={rel.version === APP_VERSION ? 'teal' : 'slate'}>
                  {rel.date}
                </Badge>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
                {rel.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </BottomSheet>
    </>
  );
}
