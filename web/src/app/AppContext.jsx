import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { auth, isFirebaseConfigured } from '../lib/firebase';
import { api, setAuthTokenGetter } from '../lib/api';
import { flushOfflineQueue, getOfflineQueue } from '../lib/offlineQueue';
import { useFamilyRealtimeSync } from '../lib/sync';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState(() => localStorage.getItem('ayfa_auth_token') || '');
  const [user, setUser] = useState(null);
  const [family, setFamily] = useState(null);
  const [mode, setMode] = useState('dev');
  const [devAccounts, setDevAccounts] = useState([]);
  const [bootLoading, setBootLoading] = useState(true);
  const [theme, setTheme] = useState(() => localStorage.getItem('ayfa_theme') || 'light');
  const [simpleMode, setSimpleMode] = useState(() => localStorage.getItem('ayfa_simple_mode') === 'true');
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((message, type = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const refreshOfflineCount = useCallback(() => {
    setOfflineCount(getOfflineQueue().length);
  }, []);

  // Apply dark mode class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('ayfa_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('ayfa_simple_mode', String(simpleMode));
  }, [simpleMode]);

  // Configure API auth getter
  useEffect(() => {
    setAuthTokenGetter(async () => {
      if (isFirebaseConfigured && auth?.currentUser) {
        return auth.currentUser.getIdToken();
      }
      return token || localStorage.getItem('ayfa_auth_token') || '';
    });
  }, [token]);

  // Bootstrap health + dev accounts + session
  const loadMe = useCallback(async (activeToken) => {
    if (!activeToken && !(isFirebaseConfigured && auth?.currentUser)) {
      setUser(null);
      setFamily(null);
      setBootLoading(false);
      return;
    }
    try {
      const data = await api.get('/me');
      setUser(data.user);
      setFamily(data.family || null);
      if (data.mode) setMode(data.mode);
      if (data.user?.preferences?.theme) setTheme(data.user.preferences.theme);
      if (typeof data.user?.preferences?.simpleMode === 'boolean') {
        setSimpleMode(data.user.preferences.simpleMode);
      }
    } catch {
      setUser(null);
      setFamily(null);
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const health = await api.get('/health');
        if (!cancelled && health?.mode) setMode(health.mode);
        if (health?.mode === 'dev') {
          const accounts = await api.get('/auth/dev-accounts').catch(() => []);
          if (!cancelled) setDevAccounts(accounts || []);
        }
      } catch {
        // Offline or backend starting
      }

      if (isFirebaseConfigured && auth) {
        onAuthStateChanged(auth, async (fbUser) => {
          if (fbUser) {
            const idTok = await fbUser.getIdToken();
            localStorage.setItem('ayfa_auth_token', idTok);
            setToken(idTok);
            await loadMe(idTok);
          } else {
            const saved = localStorage.getItem('ayfa_auth_token') || '';
            if (saved.startsWith('dev:')) {
              setToken(saved);
              await loadMe(saved);
            } else {
              setBootLoading(false);
            }
          }
        });
      } else {
        const saved = localStorage.getItem('ayfa_auth_token') || '';
        if (saved) {
          await loadMe(saved);
        } else {
          setBootLoading(false);
        }
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [loadMe]);

  // Online/offline listeners + auto-flush queue
  useEffect(() => {
    const onOnline = async () => {
      setIsOnline(true);
      if (family?.id) {
        try {
          const res = await flushOfflineQueue(api, family.id);
          refreshOfflineCount();
          if (res.synced > 0) {
            toast(`${res.synced} transaksi offline berhasil disinkronkan!`, 'success');
            queryClient.invalidateQueries({ queryKey: ['dashboard', family.id] });
            queryClient.invalidateQueries({ queryKey: ['transactions', family.id] });
            queryClient.invalidateQueries({ queryKey: ['wallets', family.id] });
          }
        } catch {
          // keep queue for next retry
        }
      }
    };
    const onOffline = () => {
      setIsOnline(false);
      toast('Koneksi terputus — masuk mode offline.', 'info');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [family?.id, queryClient, refreshOfflineCount, toast]);

  // Live partner sync (SSE in dev, Firestore onSnapshot in firebase mode)
  const onPartnerEvent = useCallback(
    (evt) => {
      toast(`${evt.actorName}: ${evt.summary}`, 'info');
    },
    [toast]
  );

  useFamilyRealtimeSync({
    familyId: family?.id,
    authToken: token,
    currentUid: user?.uid,
    onPartnerEvent,
    mode,
  });

  const loginDev = useCallback(
    async (uid) => {
      const devTok = `dev:${uid}`;
      localStorage.setItem('ayfa_auth_token', devTok);
      sessionStorage.removeItem('ayfa_private_session'); // clear private session when switching user
      setToken(devTok);
      setBootLoading(true);
      queryClient.clear();
      await loadMe(devTok);
    },
    [loadMe, queryClient]
  );

  const loginWithToken = useCallback(
    async (newTok) => {
      localStorage.setItem('ayfa_auth_token', newTok);
      sessionStorage.removeItem('ayfa_private_session');
      setToken(newTok);
      setBootLoading(true);
      queryClient.clear();
      await loadMe(newTok);
    },
    [loadMe, queryClient]
  );

  const logout = useCallback(async () => {
    localStorage.removeItem('ayfa_auth_token');
    sessionStorage.removeItem('ayfa_private_session');
    setToken('');
    setUser(null);
    setFamily(null);
    queryClient.clear();
    if (isFirebaseConfigured && auth?.currentUser) {
      await signOut(auth).catch(() => {});
    }
  }, [queryClient]);

  const toggleTheme = useCallback(async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (user) {
      api.put('/me/preferences', { theme: next }).catch(() => {});
    }
  }, [theme, user]);

  const toggleSimpleMode = useCallback(async () => {
    const next = !simpleMode;
    setSimpleMode(next);
    toast(next ? 'Mode Simpel diaktifkan' : 'Mode Lengkap diaktifkan', 'info');
    if (user) {
      api.put('/me/preferences', { simpleMode: next }).catch(() => {});
    }
  }, [simpleMode, toast, user]);

  const value = {
    token,
    user,
    family,
    familyId: family?.id || '',
    mode,
    devAccounts,
    bootLoading,
    theme,
    simpleMode,
    isOnline,
    offlineCount,
    quickAddOpen,
    setQuickAddOpen,
    refreshOfflineCount,
    refreshMe: () => loadMe(token),
    loginDev,
    loginWithToken,
    logout,
    toggleTheme,
    toggleSimpleMode,
    toast,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-24px)] max-w-sm space-y-2 pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.96 }}
              className={`pointer-events-auto rounded-2xl px-4 py-3 shadow-lg border flex items-center gap-2.5 text-xs font-semibold ${
                t.type === 'error'
                  ? 'bg-rose-600 text-white border-rose-500'
                  : t.type === 'info'
                    ? 'bg-teal-deep text-white border-teal-mid'
                    : 'bg-emerald-700 text-white border-emerald-600'
              }`}
            >
              {t.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : t.type === 'info' ? (
                <Info className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span className="leading-snug">{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
