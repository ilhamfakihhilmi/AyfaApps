import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, AlertTriangle, Info } from 'lucide-react';
import { auth, isFirebaseConfigured } from '../lib/firebase';
import { api, setAuthTokenGetter } from '../lib/api';
import { flushOfflineQueue, getOfflineQueue } from '../lib/offlineQueue';
import { flushChildOfflineQueue } from '../lib/childOfflineQueue';
import { useFamilyRealtimeSync } from '../lib/sync';
import {
  loadSimpleModeConfig,
  resetSimpleModeConfig as resetSimpleModeConfigStorage,
  saveSimpleModeConfig,
} from '../lib/simpleModeConfig';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState(() => localStorage.getItem('ayfa_auth_token') || '');
  const tokenRef = useRef(token);
  const [user, setUser] = useState(null);
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  const [family, setFamily] = useState(null);
  const [mode, setMode] = useState('dev');
  const [storage, setStorage] = useState('memory');
  const [apiVersion, setApiVersion] = useState('');
  const [apiSpecVersion, setApiSpecVersion] = useState('v1');
  const [schemaVersion, setSchemaVersion] = useState(1);
  const [aiVisionEnabled, setAiVisionEnabled] = useState(false);
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [webPushEnabled, setWebPushEnabled] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState('');
  const [hasRegisteredUsers, setHasRegisteredUsers] = useState(() => localStorage.getItem('ayfa_has_account') === 'true');
  const [devAccounts, setDevAccounts] = useState([]);
  const [bootLoading, setBootLoading] = useState(true);
  const [theme, setTheme] = useState(() => localStorage.getItem('ayfa_theme') || 'light');
  const [simpleMode, setSimpleMode] = useState(() => localStorage.getItem('ayfa_simple_mode') === 'true');
  const [simpleModeConfig, setSimpleModeConfig] = useState(() => loadSimpleModeConfig(null));
  const [simpleConfigOpen, setSimpleConfigOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddAutoVoice, setQuickAddAutoVoice] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [pendingInviteCode, setPendingInviteCodeState] = useState(() => {
    try {
      const urlCode = new URLSearchParams(window.location.search).get('invite');
      if (urlCode) {
        const clean = urlCode.trim().toUpperCase();
        sessionStorage.setItem('ayfa_pending_invite', clean);
        const url = new URL(window.location.href);
        url.searchParams.delete('invite');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
        return clean;
      }
      return sessionStorage.getItem('ayfa_pending_invite') || '';
    } catch {
      return '';
    }
  });
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);

  const confirm = useCallback((options = {}) => {
    const opts = typeof options === 'string' ? { message: options } : options;
    return new Promise((resolve) => {
      setConfirmState({
        title: opts.title || 'Konfirmasi Hapus',
        message: opts.message || 'Apakah kamu yakin ingin menghapus data ini?',
        confirmLabel: opts.confirmLabel || 'Ya, Hapus',
        cancelLabel: opts.cancelLabel || 'Batal',
        tone: opts.tone || 'danger',
        resolve,
      });
    });
  }, []);

  const closeConfirm = useCallback((result) => {
    setConfirmState((prev) => {
      prev?.resolve(result);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!confirmState) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') closeConfirm(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmState, closeConfirm]);

  const setPendingInviteCode = useCallback((code) => {
    const clean = (code || '').trim().toUpperCase();
    setPendingInviteCodeState(clean);
    if (clean) sessionStorage.setItem('ayfa_pending_invite', clean);
    else sessionStorage.removeItem('ayfa_pending_invite');
  }, []);

  const clearPendingInvite = useCallback(() => {
    setPendingInviteCodeState('');
    sessionStorage.removeItem('ayfa_pending_invite');
  }, []);

  const refreshDevAccounts = useCallback(async () => {
    try {
      const accounts = await api.get('/auth/dev-accounts');
      setDevAccounts(accounts || []);
    } catch {
      // ignore in prod / offline
    }
  }, []);

  const openQuickAdd = useCallback(({ voice = false } = {}) => {
    setQuickAddAutoVoice(Boolean(voice));
    setQuickAddOpen(true);
  }, []);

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

  useEffect(() => {
    setSimpleModeConfig(loadSimpleModeConfig(user?.uid));
  }, [user?.uid]);

  // Configure API auth getter (reads mutable ref so account switches take effect synchronously)
  useEffect(() => {
    setAuthTokenGetter(async () => {
      if (isFirebaseConfigured && auth?.currentUser) {
        return auth.currentUser.getIdToken();
      }
      return tokenRef.current || localStorage.getItem('ayfa_auth_token') || '';
    });
  }, []);

  const clearApiCaches = useCallback(async () => {
    await queryClient.cancelQueries().catch(() => {});
    queryClient.clear();
    if (typeof caches !== 'undefined') {
      await caches.delete('ayfa-api-cache').catch(() => {});
    }
  }, [queryClient]);

  // Bootstrap health + dev accounts + session
  const loadMe = useCallback(async (activeToken) => {
    if (!activeToken && !(isFirebaseConfigured && auth?.currentUser)) {
      setUser(null);
      setFamily(null);
      setBootLoading(false);
      return;
    }
    try {
      const data = await api.get('/me', activeToken ? { token: activeToken } : undefined);
      setUser(data.user);
      setFamily(data.family || null);
      if (data.mode) setMode(data.mode);
      if (data.storage) setStorage(data.storage);
      if (
        data.user &&
        data.user.familyId !== 'fam-ayfa-demo' &&
        data.user.uid !== 'uid-fakih' &&
        data.user.uid !== 'uid-intan'
      ) {
        localStorage.setItem('ayfa_has_account', 'true');
        setHasRegisteredUsers(true);
      }
      if (data.user?.preferences?.theme) setTheme(data.user.preferences.theme);
      if (typeof data.user?.preferences?.simpleMode === 'boolean') {
        setSimpleMode(data.user.preferences.simpleMode);
      }
    } catch (err) {
      if (err?.status === 503 || err?.code === 'QUOTA_EXCEEDED' || err?.code === 'DB_UNAVAILABLE') {
        toast(err.message || 'Database sementara sibuk. Silakan coba lagi nanti.', 'error');
        return;
      }
      if (err?.status === 401 || !userRef.current) {
        setUser(null);
        setFamily(null);
      }
    } finally {
      setBootLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    let unsubAuth = null;
    async function init() {
      try {
        const health = await api.get('/health');
        if (!cancelled && health?.mode) setMode(health.mode);
        if (!cancelled && health?.storage) setStorage(health.storage);
        if (!cancelled && health?.version) setApiVersion(health.version);
        if (!cancelled && health?.apiVersion) setApiSpecVersion(health.apiVersion);
        if (!cancelled && health?.schemaVersion) setSchemaVersion(health.schemaVersion);
        if (!cancelled && typeof health?.aiVisionEnabled === 'boolean') {
          setAiVisionEnabled(health.aiVisionEnabled);
        }
        if (!cancelled && health?.geminiModel) {
          setGeminiModel(health.geminiModel);
        }
        if (!cancelled && typeof health?.webPushEnabled === 'boolean') {
          setWebPushEnabled(health.webPushEnabled);
        }
        if (!cancelled && health?.vapidPublicKey) {
          setVapidPublicKey(health.vapidPublicKey);
        }
        if (!cancelled && health?.hasRegisteredUsers) {
          localStorage.setItem('ayfa_has_account', 'true');
          setHasRegisteredUsers(true);
        }
        if (health?.mode === 'dev') {
          const accounts = await api.get('/auth/dev-accounts').catch(() => []);
          if (!cancelled) setDevAccounts(accounts || []);
        }
      } catch {
        // Offline or backend starting
      }

      if (isFirebaseConfigured && auth) {
        unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
          if (cancelled) return;
          if (fbUser) {
            const idTok = await fbUser.getIdToken();
            if (cancelled) return;
            tokenRef.current = idTok;
            localStorage.setItem('ayfa_auth_token', idTok);
            setToken(idTok);
            await loadMe(idTok);
          } else {
            const saved = localStorage.getItem('ayfa_auth_token') || '';
            if (saved.startsWith('dev:')) {
              tokenRef.current = saved;
              setToken(saved);
              await loadMe(saved);
            } else {
              tokenRef.current = '';
              setToken('');
              setUser(null);
              setFamily(null);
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
      unsubAuth?.();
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
          const cRes = await flushChildOfflineQueue(api, family.id);
          if (cRes.synced > 0) {
            toast(`${cRes.synced} catatan Si Kecil offline berhasil disinkronkan!`, 'success');
            queryClient.invalidateQueries({ queryKey: ['childActivities', family.id] });
            queryClient.invalidateQueries({ queryKey: ['childSummary', family.id] });
            queryClient.invalidateQueries({ queryKey: ['milkStock', family.id] });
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

  const onSettingsEvent = useCallback(() => {
    if (token || auth?.currentUser) {
      loadMe(token);
    }
  }, [loadMe, token]);

  useFamilyRealtimeSync({
    familyId: family?.id,
    authToken: token,
    currentUid: user?.uid,
    onPartnerEvent,
    onSettingsEvent,
    mode,
    storage,
  });

  const loginDev = useCallback(
    async (uid) => {
      const devTok = `dev:${uid}`;
      tokenRef.current = devTok;
      localStorage.setItem('ayfa_auth_token', devTok);
      sessionStorage.removeItem('ayfa_private_session'); // clear private session when switching user
      setToken(devTok);
      setBootLoading(true);
      await clearApiCaches();
      await loadMe(devTok);
    },
    [clearApiCaches, loadMe]
  );

  const loginWithToken = useCallback(
    async (newTok) => {
      tokenRef.current = newTok;
      localStorage.setItem('ayfa_auth_token', newTok);
      sessionStorage.removeItem('ayfa_private_session');
      setToken(newTok);
      setBootLoading(true);
      await clearApiCaches();
      await loadMe(newTok);
      refreshDevAccounts();
    },
    [clearApiCaches, loadMe, refreshDevAccounts]
  );

  const logout = useCallback(async () => {
    tokenRef.current = '';
    localStorage.removeItem('ayfa_auth_token');
    sessionStorage.removeItem('ayfa_private_session');
    setAccountSheetOpen(false);
    setBootLoading(false);
    setToken('');
    setUser(null);
    setFamily(null);
    await clearApiCaches();
    if (isFirebaseConfigured && auth?.currentUser) {
      await signOut(auth).catch(() => {});
    }
    if (mode === 'dev') {
      refreshDevAccounts();
    }
  }, [clearApiCaches, mode, refreshDevAccounts]);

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
    toast(next ? 'Mode Simpel aktif — bisa diatur di tombol Atur' : 'Mode Lengkap diaktifkan', 'info');
    if (user) {
      api.put('/me/preferences', { simpleMode: next }).catch(() => {});
    }
  }, [simpleMode, toast, user]);

  const updateSimpleModeConfig = useCallback(
    (updater) => {
      setSimpleModeConfig((prev) => {
        const nextRaw = typeof updater === 'function' ? updater(prev) : updater;
        return saveSimpleModeConfig(user?.uid, nextRaw);
      });
    },
    [user?.uid]
  );

  const resetSimpleModeConfig = useCallback(() => {
    setSimpleModeConfig(resetSimpleModeConfigStorage(user?.uid));
    toast('Menu Mode Simpel dikembalikan ke fokus transaksi.', 'info');
  }, [toast, user?.uid]);

  const hasRealAccount =
    hasRegisteredUsers ||
    devAccounts.some((a) => a.familyId !== 'fam-ayfa-demo' && a.uid !== 'uid-fakih' && a.uid !== 'uid-intan');

  const value = {
    token,
    user,
    family,
    familyId: family?.id || '',
    mode,
    storage,
    apiVersion,
    apiSpecVersion,
    schemaVersion,
    aiVisionEnabled,
    geminiModel,
    webPushEnabled,
    vapidPublicKey,
    hasRealAccount,
    devAccounts,
    bootLoading,
    theme,
    simpleMode,
    simpleModeConfig,
    updateSimpleModeConfig,
    resetSimpleModeConfig,
    simpleConfigOpen,
    setSimpleConfigOpen,
    isOnline,
    offlineCount,
    quickAddOpen,
    setQuickAddOpen,
    quickAddAutoVoice,
    setQuickAddAutoVoice,
    accountSheetOpen,
    setAccountSheetOpen,
    pendingInviteCode,
    setPendingInviteCode,
    clearPendingInvite,
    refreshDevAccounts,
    openQuickAdd,
    refreshOfflineCount,
    refreshMe: () => loadMe(tokenRef.current || token),
    loginDev,
    loginWithToken,
    logout,
    toggleTheme,
    toggleSimpleMode,
    toast,
    confirm,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
      {/* Global Confirmation Dialog */}
      <AnimatePresence>
        {confirmState && (
          <motion.div
            key="ayfa-confirm-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => closeConfirm(false)}
            className="fixed inset-0 z-[110] bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ayfa-confirm-title"
          >
            <motion.div
              key="ayfa-confirm-card"
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-dark-card border border-slate-200/80 dark:border-dark-border shadow-2xl p-5 space-y-4"
            >
              <div className="flex flex-col items-center text-center space-y-2.5">
                <span className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6" />
                </span>
                <h3
                  id="ayfa-confirm-title"
                  className="text-base font-extrabold text-slate-900 dark:text-slate-100"
                >
                  {confirmState.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {confirmState.message}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => closeConfirm(false)}
                  className="min-h-[46px] rounded-2xl bg-slate-100 hover:bg-slate-200/80 dark:bg-dark-bg dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                >
                  {confirmState.cancelLabel}
                </button>
                <button
                  type="button"
                  onClick={() => closeConfirm(true)}
                  className="min-h-[46px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition-colors"
                >
                  {confirmState.confirmLabel}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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
