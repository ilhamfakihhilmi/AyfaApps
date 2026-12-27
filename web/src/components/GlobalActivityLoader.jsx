import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useIsFetching } from '@tanstack/react-query';
import {
  Baby,
  CalendarDays,
  CheckCircle2,
  Heart,
  Home,
  Receipt,
  Sparkles,
  Trash2,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { subscribeApiActivity } from '../lib/api';

const KIND_META = {
  transaction: {
    icon: Wallet,
    ring: 'border-emerald-400',
    bg: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  ai: {
    icon: Sparkles,
    ring: 'border-teal-400',
    bg: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/50 dark:text-teal-200',
  },
  scan: {
    icon: Receipt,
    ring: 'border-coral',
    bg: 'bg-coral-soft text-coral-dark dark:bg-coral/25 dark:text-coral',
  },
  calendar: {
    icon: CalendarDays,
    ring: 'border-sky-400',
    bg: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  maintenance: {
    icon: Wrench,
    ring: 'border-amber-400',
    bg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  finance: {
    icon: Wallet,
    ring: 'border-teal-500',
    bg: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/50 dark:text-teal-200',
  },
  baby: {
    icon: Baby,
    ring: 'border-pink-400',
    bg: 'bg-pink-50 text-pink-600 dark:bg-pink-950/60 dark:text-pink-300',
  },
  family: {
    icon: Home,
    ring: 'border-teal-400',
    bg: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/50 dark:text-teal-200',
  },
  love: {
    icon: Heart,
    ring: 'border-rose-400',
    bg: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300',
  },
  delete: {
    icon: Trash2,
    ring: 'border-rose-400',
    bg: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300',
  },
  default: {
    icon: Sparkles,
    ring: 'border-teal-400',
    bg: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/50 dark:text-teal-200',
  },
};

export function GlobalActivityLoader() {
  const rqFetching = useIsFetching();
  const [activity, setActivity] = useState({
    activeReads: 0,
    activeMutation: null,
    activeMutationCount: 0,
    lastCompletion: null,
  });

  const [showIsland, setShowIsland] = useState(false);
  const [dismissedId, setDismissedId] = useState(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [bounceCount, setBounceCount] = useState(0);
  const [doneBanner, setDoneBanner] = useState(null);

  const delayTimerRef = useRef(null);
  const doneTimerRef = useRef(null);
  const seenCompletionIdRef = useRef(null);
  const wasIslandShownForIdRef = useRef(null);

  useEffect(() => subscribeApiActivity(setActivity), []);

  const activeMut = activity.activeMutation;
  const activeMutId = activeMut?.id || null;

  // Delay island by 120ms so ultra-fast mutations do not flicker
  useEffect(() => {
    clearTimeout(delayTimerRef.current);
    if (!activeMutId) {
      setShowIsland(false);
      return undefined;
    }
    setStepIdx(0);
    delayTimerRef.current = setTimeout(() => {
      setShowIsland(true);
      wasIslandShownForIdRef.current = activeMutId;
    }, 120);
    return () => clearTimeout(delayTimerRef.current);
  }, [activeMutId]);

  // Rotate step messages smoothly for longer operations (AI / Struk / Sync)
  useEffect(() => {
    if (!showIsland || !activeMut?.labels?.length || activeMut.labels.length <= 1) return undefined;
    const id = setInterval(() => {
      setStepIdx((prev) => (prev + 1) % activeMut.labels.length);
    }, 1600);
    return () => clearInterval(id);
  }, [showIsland, activeMut]);

  // Show brief emerald completion burst when a visible mutation completes
  useEffect(() => {
    const comp = activity.lastCompletion;
    if (!comp || comp.id === seenCompletionIdRef.current) return undefined;
    seenCompletionIdRef.current = comp.id;
    if (wasIslandShownForIdRef.current !== comp.id || dismissedId === comp.id) return undefined;

    clearTimeout(doneTimerRef.current);
    setDoneBanner({ id: comp.id, label: comp.label || 'Tersimpan!' });
    doneTimerRef.current = setTimeout(() => {
      setDoneBanner(null);
    }, 850);
    return () => clearTimeout(doneTimerRef.current);
  }, [activity.lastCompletion, dismissedId]);

  useEffect(() => () => {
    clearTimeout(delayTimerRef.current);
    clearTimeout(doneTimerRef.current);
  }, []);

  const showTopRibbon = rqFetching > 0 || activity.activeReads > 0 || Boolean(activeMut);
  const visibleMut = showIsland && activeMut && dismissedId !== activeMut.id ? activeMut : null;
  const meta = KIND_META[visibleMut?.kind] || KIND_META.default;
  const Icon = meta.icon;
  const currentLabel = visibleMut?.labels?.[stepIdx % (visibleMut?.labels?.length || 1)] || 'Memproses...';

  return (
    <>
      {/* Top Ambient Gradient Progress Ribbon */}
      <AnimatePresence>
        {showTopRibbon && (
          <motion.div
            key="ayfa-top-ribbon"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed top-0 inset-x-0 z-[110] h-[3px] overflow-hidden bg-teal-deep/10 dark:bg-white/10 pointer-events-none"
            aria-hidden="true"
          >
            <motion.div
              initial={{ x: '-60%' }}
              animate={{ x: '220%' }}
              transition={{ duration: 1.15, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
              className="h-full w-2/5 rounded-full bg-gradient-to-r from-teal-deep via-emerald-400 to-coral shadow-[0_0_10px_rgba(224,122,95,0.65)]"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Interactive Floating Activity Island */}
      <div className="fixed top-[4.45rem] inset-x-0 z-[105] flex justify-center px-3 pointer-events-none">
        <AnimatePresence mode="wait">
          {visibleMut ? (
            <motion.div
              key={`mut-${visibleMut.id}`}
              initial={{ opacity: 0, y: -16, scale: 0.92 }}
              animate={{
                opacity: 1,
                y: 0,
                scale: bounceCount > 0 ? [1, 1.045, 0.985, 1] : 1,
              }}
              exit={{ opacity: 0, y: -12, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 360, damping: 26 }}
              onClick={() => setBounceCount((c) => c + 1)}
              role="status"
              aria-live="polite"
              className="pointer-events-auto cursor-pointer select-none max-w-[340px] w-fit flex items-center gap-2.5 pl-2.5 pr-2 py-2 rounded-2xl bg-white/95 dark:bg-dark-card/95 backdrop-blur-md border border-slate-200/80 dark:border-dark-border shadow-xl shadow-teal-deep/10 dark:shadow-black/40"
            >
              {/* Contextual Orbital Icon */}
              <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
                <motion.span
                  animate={{ rotate: 360 }}
                  transition={{ duration: 2.8, repeat: Infinity, ease: 'linear' }}
                  className={`absolute inset-0 rounded-full border-2 border-dashed ${meta.ring} opacity-80`}
                />
                <span className={`w-6 h-6 rounded-full flex items-center justify-center ${meta.bg}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>

              {/* Rotating Step Label */}
              <div className="min-w-[140px] max-w-[230px] overflow-hidden pr-1">
                <AnimatePresence mode="wait">
                  <motion.p
                    key={`${visibleMut.id}-${stepIdx}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2 }}
                    className="text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-tight truncate"
                  >
                    {currentLabel}
                  </motion.p>
                </AnimatePresence>
                <div className="mt-1 flex items-center gap-1">
                  <span className="ayfa-dot-wave text-teal-deep dark:text-teal-300" />
                  <span className="ayfa-dot-wave text-emerald-500" />
                  <span className="ayfa-dot-wave text-coral" />
                  <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 ml-1">
                    {activity.activeMutationCount > 1
                      ? `${activity.activeMutationCount} proses aktif`
                      : 'Mohon tunggu sebentar'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                aria-label="Sembunyikan indikator"
                onClick={(e) => {
                  e.stopPropagation();
                  setDismissedId(visibleMut.id);
                }}
                className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-dark-border shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ) : doneBanner ? (
            <motion.div
              key={`done-${doneBanner.id}`}
              initial={{ opacity: 0, y: -12, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 400, damping: 24 }}
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-emerald-600 text-white shadow-xl shadow-emerald-700/25"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-bold">{doneBanner.label}</span>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </>
  );
}
