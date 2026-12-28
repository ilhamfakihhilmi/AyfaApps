import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import {
  APP_VERSION,
  BUILD_ID,
  applyAppUpdate,
  checkForAppUpdate,
  clearJustUpdatedBuildIfMatched,
  getDismissedUpdateBuild,
  getJustUpdatedBuild,
  markUpdateBuildDismissed,
  shouldShowUpdateBanner,
} from '../lib/appVersion';

const CHECK_THROTTLE_MS = 5 * 60 * 1000;

export function UpdateBanner() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [applying, setApplying] = useState(false);
  const lastCheckRef = useRef(0);
  const applyingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    clearJustUpdatedBuildIfMatched();

    const runCheck = async (force = false) => {
      if (applyingRef.current) return;
      const now = Date.now();
      if (!force && now - lastCheckRef.current < CHECK_THROTTLE_MS) return;
      lastCheckRef.current = now;
      const res = await checkForAppUpdate();
      if (cancelled || applyingRef.current) return;
      if (
        res.ok &&
        shouldShowUpdateBanner({
          currentBuildId: BUILD_ID,
          currentVersion: APP_VERSION,
          latestBuildId: res.latestBuildId,
          latestVersion: res.latestVersion,
          dismissedBuildId: getDismissedUpdateBuild(),
          justUpdatedBuildId: getJustUpdatedBuild(),
        })
      ) {
        setUpdateInfo(res);
        setDismissed(false);
      } else if (res.ok) {
        setUpdateInfo(null);
      }
    };

    const initialTimer = setTimeout(() => {
      runCheck(true);
    }, 4000);

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        runCheck(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    const onControllerChange = () => {
      if (!cancelled && !applyingRef.current) {
        runCheck(true);
      }
    };
    navigator.serviceWorker?.addEventListener?.('controllerchange', onControllerChange);

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', onVis);
      navigator.serviceWorker?.removeEventListener?.('controllerchange', onControllerChange);
    };
  }, []);

  const handleApply = async () => {
    applyingRef.current = true;
    setApplying(true);
    await applyAppUpdate(updateInfo?.latestBuildId || '');
  };

  const handleDismiss = () => {
    markUpdateBuildDismissed(updateInfo?.latestBuildId || '');
    setDismissed(true);
  };

  return (
    <div className="fixed bottom-24 inset-x-0 z-[95] flex justify-center px-3 pointer-events-none">
      <AnimatePresence>
        {updateInfo && !dismissed && (
          <motion.div
            key="ayfa-update-banner"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className="pointer-events-auto w-full max-w-sm rounded-2xl bg-teal-deep text-white shadow-2xl border border-teal-mid/60 px-3.5 py-3 flex items-center justify-between gap-2.5"
            role="status"
          >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-coral/90 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-white" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold leading-tight truncate">
                Pembaruan AyFa v{updateInfo.latestVersion}
              </p>
              <p className="text-[11px] text-white/80 leading-tight">
                Versi terbaru sudah siap dipakai
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={applying}
              onClick={handleApply}
              className="min-h-[34px] px-3 rounded-xl bg-white text-teal-deep text-[11px] font-extrabold flex items-center gap-1 hover:bg-cream transition-colors disabled:opacity-70"
            >
              <RefreshCw className={`w-3 h-3 ${applying ? 'animate-spin' : ''}`} />
              {applying ? 'Memperbarui...' : 'Perbarui'}
            </button>
            <button
              type="button"
              aria-label="Tutup pemberitahuan update"
              onClick={handleDismiss}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-white/75 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
