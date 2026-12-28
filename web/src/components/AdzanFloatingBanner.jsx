import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Play, Square, Volume2, VolumeX } from 'lucide-react';
import { playAdzan, stopAdzan, subscribeAdzanAudio } from '../lib/adzanAudio';

export function AdzanFloatingBanner() {
  const [audio, setAudio] = useState({ playing: false, blocked: false, label: '', blockedReason: '', pendingPrayer: null });

  useEffect(() => subscribeAdzanAudio(setAudio), []);

  const visible = audio.playing || audio.blocked;

  return (
    <div className="fixed top-16 inset-x-0 z-[90] flex justify-center px-3 pointer-events-none">
      <AnimatePresence>
        {visible && (
          <motion.div
            key="ayfa-adzan-banner"
            initial={{ opacity: 0, y: -18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -18 }}
            transition={{ duration: 0.2 }}
            className={`pointer-events-auto w-full max-w-sm rounded-2xl shadow-xl border px-3.5 py-2.5 flex items-center justify-between gap-2.5 ${
              audio.playing
                ? 'bg-teal-deep text-white border-teal-mid'
                : 'bg-amber-50 dark:bg-amber-950/90 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-700'
            }`}
            role="alert"
          >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                audio.playing ? 'bg-coral text-white animate-pulse' : 'bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100'
              }`}
            >
              {audio.playing ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold truncate">
                {audio.playing ? `Memutar ${audio.label}` : 'Suara adzan diblokir browser'}
              </p>
              <p className="text-[10px] opacity-85 truncate">
                {audio.playing ? 'Ketuk Stop untuk menghentikan audio' : 'Ketuk Putar untuk mengizinkan & memutar'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {audio.blocked && audio.pendingPrayer && (
              <button
                type="button"
                onClick={() => playAdzan(audio.pendingPrayer)}
                className="min-h-[34px] px-2.5 rounded-xl bg-teal-deep text-white text-[11px] font-bold flex items-center gap-1"
              >
                <Play className="w-3 h-3" /> Putar
              </button>
            )}
            <button
              type="button"
              onClick={stopAdzan}
              className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                audio.playing
                  ? 'bg-white/20 hover:bg-white/30 text-white'
                  : 'bg-amber-200/80 dark:bg-amber-800 text-amber-950 dark:text-amber-100'
              }`}
            >
              <Square className="w-3 h-3" /> Stop
            </button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
