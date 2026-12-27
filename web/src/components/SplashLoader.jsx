import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, Heart, Wallet, Wrench } from 'lucide-react';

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

export function SplashLoader({ visible = true }) {
  const [msgIdx, setMsgIdx] = useState(0);

  useEffect(() => {
    if (!visible) return undefined;
    const id = setInterval(() => {
      setMsgIdx((prev) => (prev + 1) % STATUS_MESSAGES.length);
    }, 650);
    return () => clearInterval(id);
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="ayfa-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center overflow-hidden bg-cream dark:bg-dark-bg px-6 select-none"
          aria-live="polite"
          aria-label="Memuat AyFa"
        >
          {/* Ambient drifting blobs */}
          <motion.div
            animate={{ x: [0, 26, -12, 0], y: [0, -22, 14, 0], scale: [1, 1.12, 0.96, 1] }}
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -top-24 -left-20 w-72 h-72 rounded-full bg-teal-deep/15 dark:bg-teal-mid/20 blur-3xl pointer-events-none"
          />
          <motion.div
            animate={{ x: [0, -28, 16, 0], y: [0, 20, -18, 0], scale: [1, 1.15, 0.95, 1] }}
            transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -bottom-24 -right-20 w-80 h-80 rounded-full bg-coral/20 dark:bg-coral/15 blur-3xl pointer-events-none"
          />
          <motion.div
            animate={{ x: [0, 18, -20, 0], y: [0, 16, -12, 0], scale: [0.95, 1.08, 0.98, 0.95] }}
            transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute top-1/3 right-1/4 w-48 h-48 rounded-full bg-sage/15 dark:bg-sage/10 blur-3xl pointer-events-none"
          />

          <div className="relative flex flex-col items-center">
            {/* Expanding ripple rings + choreographed logo */}
            <div className="relative flex items-center justify-center mb-5">
              <motion.span
                initial={{ scale: 0.78, opacity: 0.55 }}
                animate={{ scale: [0.85, 1.52], opacity: [0.5, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
                className="absolute w-24 h-24 rounded-[2rem] border-2 border-teal-deep/30 dark:border-teal-300/30 pointer-events-none"
              />
              <motion.span
                initial={{ scale: 0.78, opacity: 0.45 }}
                animate={{ scale: [0.85, 1.65], opacity: [0.42, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut', delay: 0.65 }}
                className="absolute w-24 h-24 rounded-[2rem] border-2 border-coral/35 dark:border-coral/30 pointer-events-none"
              />

              <motion.div
                initial={{ scale: 0.75, opacity: 0, rotate: -6 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                whileTap={{ scale: 0.9, rotate: 4 }}
                onClick={() => setMsgIdx((prev) => (prev + 1) % STATUS_MESSAGES.length)}
                transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                className="relative rounded-[1.85rem] shadow-2xl shadow-teal-deep/25 dark:shadow-black/50 cursor-pointer"
              >
                <svg width="92" height="92" viewBox="0 0 128 128" fill="none" aria-label="Logo AyFa">
                  {/* Teal base */}
                  <rect width="128" height="128" rx="32" fill="#0F4C5C" />

                  {/* Subtle warm diagonal sheen */}
                  <motion.rect
                    x="-40"
                    y="0"
                    width="34"
                    height="128"
                    rx="12"
                    fill="#FFFFFF"
                    fillOpacity="0.09"
                    transform="skewX(-20)"
                    animate={{ x: [-40, 170] }}
                    transition={{ duration: 2.4, repeat: Infinity, repeatDelay: 0.8, ease: 'easeInOut' }}
                  />

                  {/* Rising Coral Sun */}
                  <motion.circle
                    cx="88"
                    cy="36"
                    r="14"
                    fill="#E07A5F"
                    initial={{ y: 18, opacity: 0, scale: 0.6 }}
                    animate={{ y: 0, opacity: 0.95, scale: [0.95, 1.05, 0.95] }}
                    transition={{
                      y: { duration: 0.65, ease: [0.22, 1, 0.36, 1], delay: 0.15 },
                      opacity: { duration: 0.45, delay: 0.15 },
                      scale: { duration: 2.6, repeat: Infinity, ease: 'easeInOut', delay: 0.8 },
                    }}
                    style={{ transformOrigin: '88px 36px' }}
                  />

                  {/* House stroke draw + warm cream fill */}
                  <motion.path
                    d="M30 68L64 38L98 68V94C98 98.4183 94.4183 102 90 102H38C33.5817 102 30 98.4183 30 94V68Z"
                    stroke="#FBF8F3"
                    strokeWidth="4"
                    strokeLinejoin="round"
                    fill="#FBF8F3"
                    initial={{ pathLength: 0, fillOpacity: 0 }}
                    animate={{ pathLength: 1, fillOpacity: 1 }}
                    transition={{
                      pathLength: { duration: 0.68, ease: 'easeInOut', delay: 0.18 },
                      fillOpacity: { duration: 0.38, ease: 'easeOut', delay: 0.62 },
                    }}
                  />

                  {/* Coral Heart gentle heartbeat */}
                  <motion.path
                    d="M64 88C64 88 47 77.6 47 67.2C47 62.1 50.9 58 55.8 58C59.1 58 62.1 59.9 64 62.8C65.9 59.9 68.9 58 72.2 58C77.1 58 81 62.1 81 67.2C81 77.6 64 88 64 88Z"
                    fill="#E07A5F"
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: [1, 1.14, 1, 1.08, 1], opacity: 1 }}
                    transition={{
                      opacity: { duration: 0.28, delay: 0.72 },
                      scale: { duration: 1.5, repeat: Infinity, repeatDelay: 0.35, ease: 'easeInOut', delay: 0.75 },
                    }}
                    style={{ transformOrigin: '64px 72px' }}
                  />
                </svg>
              </motion.div>
            </div>

            {/* Brand Title */}
            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.3 }}
              className="text-3xl font-extrabold tracking-tight text-teal-deep dark:text-teal-100"
            >
              Ay<span className="text-coral">Fa</span>
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.42 }}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1"
            >
              Satu ruang tenang untuk berdua
            </motion.p>

            {/* Module wave pills */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.55 }}
              className="flex items-center gap-2.5 mt-6"
            >
              {FEATURE_PILLS.map(({ icon: Icon, tone }, idx) => (
                <motion.span
                  key={idx}
                  animate={{ y: [0, -6, 0] }}
                  transition={{
                    duration: 1.4,
                    repeat: Infinity,
                    ease: 'easeInOut',
                    delay: idx * 0.16,
                  }}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shadow-soft border border-white/60 dark:border-dark-border ${tone}`}
                >
                  <Icon className="w-4 h-4" />
                </motion.span>
              ))}
            </motion.div>

            {/* Smooth gradient progress bar */}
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
                  className="text-[11px] font-semibold text-teal-deep/80 dark:text-teal-200/85"
                >
                  {STATUS_MESSAGES[msgIdx]}
                </motion.p>
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
