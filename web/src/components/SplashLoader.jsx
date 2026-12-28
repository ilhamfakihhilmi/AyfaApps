import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, Heart, Wallet, Wrench } from 'lucide-react';
import { APP_VERSION } from '../lib/appVersion';

const STATUS_MESSAGES = [
  'Menyiapkan ruang keluarga hangat...',
  'Menyinkronkan saldo & rencana berdua...',
  'Membuka beranda keluarga...',
];

const FEATURE_PILLS = [
  { icon: Wallet, tone: 'bg-teal-soft text-teal-deep dark:bg-teal-deep/45 dark:text-teal-200' },
  { icon: CalendarDays, tone: 'bg-coral-soft text-coral-dark dark:bg-coral/25 dark:text-coral' },
  { icon: Wrench, tone: 'bg-emerald-50 text-sage dark:bg-emerald-950/50 dark:text-emerald-300' },
  { icon: Heart, tone: 'bg-coral-soft text-coral dark:bg-coral/25 dark:text-coral' },
];

const SPARKLES = [
  { x: '16%', y: '22%', size: 6, delay: 0.1, dur: 3.4, color: 'bg-coral/60' },
  { x: '84%', y: '18%', size: 5, delay: 0.7, dur: 3.9, color: 'bg-teal-deep/45 dark:bg-teal-300/50' },
  { x: '12%', y: '68%', size: 5, delay: 0.4, dur: 3.2, color: 'bg-teal-mid/45 dark:bg-teal-300/45' },
  { x: '88%', y: '64%', size: 7, delay: 1.0, dur: 4.1, color: 'bg-coral/50' },
  { x: '28%', y: '80%', size: 4, delay: 0.25, dur: 3.6, color: 'bg-sage/60' },
  { x: '74%', y: '82%', size: 5, delay: 0.85, dur: 3.5, color: 'bg-teal-deep/40 dark:bg-teal-200/45' },
];

export function SplashLoader({ visible = true }) {
  const [msgIdx, setMsgIdx] = useState(0);
  const [burstKey, setBurstKey] = useState(0);

  useEffect(() => {
    if (!visible) return undefined;
    const id = setInterval(() => {
      setMsgIdx((prev) => (prev + 1) % STATUS_MESSAGES.length);
    }, 650);
    return () => clearInterval(id);
  }, [visible]);

  const handleLogoTap = () => {
    setMsgIdx((prev) => (prev + 1) % STATUS_MESSAGES.length);
    setBurstKey((prev) => prev + 1);
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="ayfa-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: 0.44, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[120] flex flex-col justify-between items-center overflow-hidden bg-cream dark:bg-dark-bg px-6 select-none"
          aria-live="polite"
          aria-label="Memuat AyFa"
        >
          {/* Ambient drifting aurora orbs */}
          <motion.div
            animate={{ x: [0, 30, -14, 0], y: [0, -24, 16, 0], scale: [1, 1.16, 0.94, 1] }}
            transition={{ duration: 8.5, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -top-24 -left-20 w-72 h-72 rounded-full bg-teal-deep/18 dark:bg-teal-mid/25 blur-3xl pointer-events-none"
          />
          <motion.div
            animate={{ x: [0, -30, 18, 0], y: [0, 22, -20, 0], scale: [1, 1.18, 0.94, 1] }}
            transition={{ duration: 9.8, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -bottom-24 -right-20 w-80 h-80 rounded-full bg-coral/22 dark:bg-coral/18 blur-3xl pointer-events-none"
          />
          <motion.div
            animate={{ x: [0, 20, -22, 0], y: [0, 16, -14, 0], scale: [0.95, 1.12, 0.96, 0.95] }}
            transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute top-1/3 right-1/4 w-52 h-52 rounded-full bg-sage/18 dark:bg-sage/12 blur-3xl pointer-events-none"
          />

          {/* Centered radial spotlight halo */}
          <motion.div
            animate={{ scale: [0.92, 1.08, 0.92], opacity: [0.5, 0.85, 0.5] }}
            transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[22rem] h-[22rem] rounded-full bg-[radial-gradient(circle,rgba(15,76,92,0.14)_0%,rgba(224,122,95,0.08)_45%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(56,189,248,0.12)_0%,rgba(224,122,95,0.08)_48%,transparent_74%)] pointer-events-none"
          />

          {/* Subtle floating sparkle particles */}
          {SPARKLES.map((s, idx) => (
            <motion.span
              key={idx}
              style={{ left: s.x, top: s.y, width: s.size, height: s.size }}
              animate={{ y: [0, -14, 0], opacity: [0.25, 0.9, 0.25], scale: [0.85, 1.25, 0.85] }}
              transition={{ duration: s.dur, repeat: Infinity, ease: 'easeInOut', delay: s.delay }}
              className={`absolute rounded-full pointer-events-none ${s.color}`}
            />
          ))}

          {/* Top safe spacer */}
          <div className="h-10 shrink-0" aria-hidden="true" />

          {/* Center hero stage */}
          <div className="flex-1 flex flex-col items-center justify-center w-full max-w-xs relative z-10">
            {/* Orbital rings + sonar ripples + logo squircle */}
            <div className="relative flex items-center justify-center w-48 h-48 mb-3">
              {/* Outer clockwise dashed orbital ring with coral glowing bead */}
              <motion.div
                initial={{ scale: 0.72, opacity: 0 }}
                animate={{ scale: 1, opacity: 1, rotate: 360 }}
                transition={{
                  scale: { duration: 0.7, ease: [0.22, 1, 0.36, 1] },
                  opacity: { duration: 0.55 },
                  rotate: { duration: 14, repeat: Infinity, ease: 'linear' },
                }}
                className="absolute w-44 h-44 rounded-full border border-dashed border-teal-deep/25 dark:border-teal-300/25 pointer-events-none"
              >
                <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-coral shadow-[0_0_12px_rgba(224,122,95,0.85)]" />
              </motion.div>

              {/* Inner counter-clockwise orbital ring with teal glowing bead */}
              <motion.div
                initial={{ scale: 0.68, opacity: 0 }}
                animate={{ scale: 1, opacity: 1, rotate: -360 }}
                transition={{
                  scale: { duration: 0.65, ease: [0.22, 1, 0.36, 1], delay: 0.08 },
                  opacity: { duration: 0.5, delay: 0.08 },
                  rotate: { duration: 10, repeat: Infinity, ease: 'linear' },
                }}
                className="absolute w-36 h-36 rounded-full border border-coral/25 dark:border-coral/30 pointer-events-none"
              >
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-teal-deep dark:bg-teal-300 shadow-[0_0_10px_rgba(15,76,92,0.55)] dark:shadow-[0_0_10px_rgba(94,234,212,0.7)]" />
              </motion.div>

              {/* Dual expanding sonar pulse rings */}
              <motion.span
                initial={{ scale: 0.85, opacity: 0.5 }}
                animate={{ scale: [0.88, 1.48], opacity: [0.45, 0] }}
                transition={{ duration: 2.3, repeat: Infinity, ease: 'easeOut' }}
                className="absolute w-36 h-24 rounded-[1.9rem] border-2 border-teal-deep/25 dark:border-teal-300/25 pointer-events-none"
              />
              <motion.span
                initial={{ scale: 0.85, opacity: 0.42 }}
                animate={{ scale: [0.88, 1.54], opacity: [0.4, 0] }}
                transition={{ duration: 2.3, repeat: Infinity, ease: 'easeOut', delay: 0.78 }}
                className="absolute w-36 h-24 rounded-[1.9rem] border-2 border-coral/30 dark:border-coral/30 pointer-events-none"
              />

              {/* Interactive tap burst ripple */}
              <AnimatePresence>
                {burstKey > 0 && (
                  <motion.span
                    key={`burst-${burstKey}`}
                    initial={{ scale: 0.9, opacity: 0.7 }}
                    animate={{ scale: 1.75, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.55, ease: 'easeOut' }}
                    className="absolute w-36 h-24 rounded-[2rem] border-2 border-coral pointer-events-none"
                  />
                )}
              </AnimatePresence>

              {/* Breathing float wrapper around interactive logo card */}
              <motion.div
                animate={{ y: [0, -5, 0] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut', delay: 0.5 }}
              >
                <motion.button
                  type="button"
                  onClick={handleLogoTap}
                  aria-label="Logo AyFa"
                  initial={{ scale: 0.62, opacity: 0, y: 18, rotate: -6 }}
                  animate={{ scale: 1, opacity: 1, y: 0, rotate: 0 }}
                  whileTap={{ scale: 0.9, rotate: 3 }}
                  transition={{ type: 'spring', stiffness: 250, damping: 18 }}
                  className="relative w-36 h-24 rounded-[1.85rem] bg-[#FBF8F3] border border-teal-deep/15 dark:border-white/25 shadow-[0_20px_50px_-12px_rgba(15,76,92,0.32)] dark:shadow-[0_24px_60px_-12px_rgba(0,0,0,0.65)] flex items-center justify-center p-4 overflow-hidden cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-coral/60"
                >
                  {/* Diagonal glass shimmer sweep */}
                  <motion.span
                    initial={{ x: '-140%' }}
                    animate={{ x: ['-140%', '220%'] }}
                    transition={{ duration: 1.25, repeat: Infinity, repeatDelay: 1.4, ease: [0.4, 0, 0.2, 1] }}
                    aria-hidden="true"
                    className="absolute inset-y-0 -left-1/2 w-1/2 -skew-x-[22deg] bg-gradient-to-r from-transparent via-white/75 to-transparent pointer-events-none"
                  />

                  <img
                    src="/logo.png"
                    alt="Logo AyFa"
                    draggable={false}
                    className="w-full h-full object-contain relative z-10 drop-shadow-[0_4px_10px_rgba(15,76,92,0.14)] pointer-events-none"
                  />
                </motion.button>
              </motion.div>
            </div>

            {/* Staggered wordmark reveal */}
            <motion.h1
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 22, delay: 0.22 }}
              className="text-3xl font-extrabold tracking-tight text-teal-deep dark:text-teal-100"
            >
              Ay<span className="text-coral">Fa</span>
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.34 }}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1 text-center"
            >
              Satu ruang tenang untuk berdua
            </motion.p>

            {/* Module wave pills */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.46 }}
              className="flex items-center gap-2.5 mt-6"
            >
              {FEATURE_PILLS.map(({ icon: Icon, tone }, idx) => (
                <motion.span
                  key={idx}
                  initial={{ scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1, y: [0, -6, 0] }}
                  transition={{
                    scale: { type: 'spring', stiffness: 280, damping: 18, delay: 0.46 + idx * 0.06 },
                    opacity: { duration: 0.3, delay: 0.46 + idx * 0.06 },
                    y: { duration: 1.5, repeat: Infinity, ease: 'easeInOut', delay: idx * 0.16 },
                  }}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shadow-soft border border-white/60 dark:border-dark-border ${tone}`}
                >
                  <Icon className="w-4 h-4" />
                </motion.span>
              ))}
            </motion.div>

            {/* Shimmer gradient progress bar */}
            <div className="w-48 h-1.5 rounded-full bg-teal-deep/10 dark:bg-white/10 overflow-hidden mt-6">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '220%' }}
                transition={{ duration: 1.35, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
                className="w-1/2 h-full rounded-full bg-gradient-to-r from-teal-deep via-teal-mid to-coral"
              />
            </div>

            {/* Rotating warm Indonesian caption */}
            <div className="h-5 mt-3.5 flex items-center justify-center overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.p
                  key={msgIdx}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24 }}
                  className="text-[11px] font-semibold text-teal-deep/80 dark:text-teal-200/85 text-center"
                >
                  {STATUS_MESSAGES[msgIdx]}
                </motion.p>
              </AnimatePresence>
            </div>
          </div>

          {/* Bottom version info footer */}
          <motion.footer
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.52 }}
            className="shrink-0 relative z-10 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-1"
          >
            <div className="rounded-full px-3 py-1 bg-white/75 dark:bg-dark-card/75 backdrop-blur-md border border-teal-deep/10 dark:border-dark-border shadow-soft flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
              <span className="text-[11px] font-bold tracking-wide text-teal-deep dark:text-teal-200 tabular-nums">
                Versi v{APP_VERSION}
              </span>
            </div>
            <p className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
              AyFa • Ruang Keluarga
            </p>
          </motion.footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
