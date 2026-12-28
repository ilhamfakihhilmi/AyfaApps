import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import {
  getSurahListOffline,
  getSurahOffline,
  listOfflineSurahNumbers,
  saveSurahListOffline,
  saveSurahOffline,
  deleteSurahOffline,
} from '../../lib/quranOfflineDb';

const LOCAL_QURAN_STATE_KEY = 'ayfa_quran_state_v1';

export const DEFAULT_QURAN_STATE = {
  fontSize: 28,
  showLatin: true,
  showTranslation: true,
  reciterId: '05',
  autoNextAudio: true,
  lastRead: null,
  bookmarks: [],
};

function loadLocalQuranState() {
  try {
    const raw = localStorage.getItem(LOCAL_QURAN_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...DEFAULT_QURAN_STATE, ...parsed } : null;
  } catch {
    return null;
  }
}

function saveLocalQuranState(st) {
  try {
    localStorage.setItem(LOCAL_QURAN_STATE_KEY, JSON.stringify(st));
  } catch {
    // ignore quota errors
  }
}

export function useQuranData() {
  const { user, familyId, isOnline, toast } = useApp();
  const queryClient = useQueryClient();
  const [offlineNumbers, setOfflineNumbers] = useState(() => new Set());
  const [downloadProgress, setDownloadProgress] = useState(null); // { done, total, label }
  const cancelDownloadRef = useRef(false);

  const refreshOfflineList = useCallback(async () => {
    const nums = await listOfflineSurahNumbers();
    setOfflineNumbers(new Set(nums));
  }, []);

  useEffect(() => {
    refreshOfflineList();
  }, [refreshOfflineList]);

  // 114 Surah List (cached in IndexedDB for offline)
  const { data: surahListPayload, isLoading: loadingSurahs } = useQuery({
    queryKey: ['quranSurahs'],
    queryFn: async () => {
      try {
        const res = await api.get('/ibadah/quran/surahs');
        if (res && Array.isArray(res.surahs) && res.surahs.length > 0) {
          await saveSurahListOffline(res);
          return res;
        }
      } catch {
        // Fallback to IndexedDB cache
      }
      const cached = await getSurahListOffline();
      if (cached) return { ...cached, offlineFallback: true };
      throw new Error('Daftar surah belum tersedia offline. Hubungkan internet sekali untuk mengunduh.');
    },
    staleTime: 1000 * 60 * 60 * 6,
    retry: 1,
  });

  // Per-user state (font, reciter, bookmarks, lastRead)
  const { data: stateData } = useQuery({
    queryKey: ['quranState', user?.uid || 'anon'],
    queryFn: async () => {
      if (!user) return loadLocalQuranState() || DEFAULT_QURAN_STATE;
      try {
        const remote = await api.get('/me/ibadah/quran');
        if (remote) {
          const merged = {
            ...DEFAULT_QURAN_STATE,
            ...remote,
            bookmarks: Array.isArray(remote.bookmarks) ? remote.bookmarks : [],
          };
          saveLocalQuranState(merged);
          return merged;
        }
      } catch {
        // Fallback offline
      }
      return loadLocalQuranState() || DEFAULT_QURAN_STATE;
    },
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const quranState = stateData || loadLocalQuranState() || DEFAULT_QURAN_STATE;

  const updateState = useCallback(
    async (patch) => {
      const next = {
        ...quranState,
        ...patch,
        bookmarks: Array.isArray(patch.bookmarks ?? quranState.bookmarks)
          ? (patch.bookmarks ?? quranState.bookmarks)
          : [],
      };
      saveLocalQuranState(next);
      queryClient.setQueryData(['quranState', user?.uid || 'anon'], next);

      if (user && isOnline) {
        try {
          const body = {};
          if (patch.fontSize !== undefined) body.fontSize = next.fontSize;
          if (patch.showLatin !== undefined) body.showLatin = next.showLatin;
          if (patch.showTranslation !== undefined) body.showTranslation = next.showTranslation;
          if (patch.reciterId !== undefined) body.reciterId = next.reciterId;
          if (patch.autoNextAudio !== undefined) body.autoNextAudio = next.autoNextAudio;
          if (patch.lastRead !== undefined) {
            if (patch.lastRead === null) body.clearLastRead = true;
            else body.lastRead = next.lastRead;
          }
          if (patch.bookmarks !== undefined) body.bookmarks = next.bookmarks;
          const saved = await api.put('/me/ibadah/quran', body);
          if (saved) {
            const norm = {
              ...DEFAULT_QURAN_STATE,
              ...saved,
              bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks : [],
            };
            saveLocalQuranState(norm);
            queryClient.setQueryData(['quranState', user?.uid || 'anon'], norm);
          }
        } catch {
          // Local copy already persisted
        }
      }
      return next;
    },
    [isOnline, quranState, queryClient, user]
  );

  const toggleBookmark = useCallback(
    async ({ surah, surahName, ayat }) => {
      const list = Array.isArray(quranState.bookmarks) ? [...quranState.bookmarks] : [];
      const idx = list.findIndex((b) => b.surah === surah && b.ayat === ayat);
      if (idx >= 0) {
        list.splice(idx, 1);
        await updateState({ bookmarks: list });
        toast(`Bookmark ${surahName} ayat ${ayat} dihapus.`, 'info');
        return false;
      }
      list.unshift({
        surah,
        surahName,
        ayat,
        createdAt: new Date().toISOString(),
      });
      await updateState({ bookmarks: list });
      toast(`Bookmark ${surahName} ayat ${ayat} disimpan.`, 'success');
      return true;
    },
    [quranState.bookmarks, toast, updateState]
  );

  const setLastRead = useCallback(
    async ({ surah, surahName, ayat, juz }) => {
      await updateState({
        lastRead: {
          surah,
          surahName,
          ayat,
          juz,
          updatedAt: new Date().toISOString(),
        },
      });
      toast(`Terakhir dibaca: ${surahName} ayat ${ayat}.`, 'success');
    },
    [toast, updateState]
  );

  const loadSurahDetail = useCallback(
    async (nomor, { preferOffline = false } = {}) => {
      const num = Number(nomor);
      if (preferOffline || !isOnline) {
        const cached = await getSurahOffline(num);
        if (cached) return { ...cached, fromOffline: true };
      }
      try {
        const detail = await api.get(`/ibadah/quran/surahs/${num}`);
        if (detail && detail.nomor) {
          await saveSurahOffline(detail);
          setOfflineNumbers((prev) => {
            if (prev.has(num)) return prev;
            const n = new Set(prev);
            n.add(num);
            return n;
          });
          return detail;
        }
      } catch (err) {
        const cached = await getSurahOffline(num);
        if (cached) return { ...cached, fromOffline: true };
        throw err;
      }
      throw new Error(`Gagal memuat surah ${num}.`);
    },
    [isOnline]
  );

  const downloadSurah = useCallback(
    async (nomor) => {
      const num = Number(nomor);
      const detail = await api.get(`/ibadah/quran/surahs/${num}`);
      if (detail && detail.nomor) {
        await saveSurahOffline(detail);
        setOfflineNumbers((prev) => {
          const n = new Set(prev);
          n.add(num);
          return n;
        });
      }
      return detail;
    },
    []
  );

  const removeOfflineSurah = useCallback(async (nomor) => {
    const num = Number(nomor);
    await deleteSurahOffline(num);
    setOfflineNumbers((prev) => {
      const n = new Set(prev);
      n.delete(num);
      return n;
    });
  }, []);

  const downloadBatch = useCallback(
    async (numbers, label = 'Mengunduh surah...') => {
      const queue = numbers.filter((n) => !offlineNumbers.has(Number(n)));
      if (queue.length === 0) {
        toast('Semua surah pada paket ini sudah tersimpan offline.', 'info');
        return;
      }
      cancelDownloadRef.current = false;
      setDownloadProgress({ done: 0, total: queue.length, label });
      let done = 0;
      let failed = 0;
      for (const n of queue) {
        if (cancelDownloadRef.current) break;
        try {
          await downloadSurah(n);
        } catch {
          failed += 1;
        }
        done += 1;
        setDownloadProgress({ done, total: queue.length, label });
      }
      const cancelled = cancelDownloadRef.current;
      setDownloadProgress(null);
      if (cancelled) {
        toast(`Unduhan dihentikan (${done - failed} surah tersimpan).`, 'info');
      } else if (failed > 0) {
        toast(`Selesai dengan ${failed} gagal. ${done - failed} surah tersimpan offline.`, 'info');
      } else {
        toast(`${done} surah berhasil disimpan untuk baca offline!`, 'success');
      }
    },
    [downloadSurah, offlineNumbers, toast]
  );

  const cancelDownload = useCallback(() => {
    cancelDownloadRef.current = true;
  }, []);

  // Family shared Khatam Bersama
  const {
    data: khatam,
    isLoading: loadingKhatam,
    refetch: refetchKhatam,
  } = useQuery({
    queryKey: ['khatamTarget', familyId || 'none'],
    queryFn: () => api.get(`/families/${familyId}/ibadah/khatam`),
    enabled: Boolean(user && familyId),
    staleTime: 1000 * 60 * 2,
  });

  const saveKhatam = useCallback(
    async (payload) => {
      if (!familyId) throw new Error('Masuk ke ruang keluarga untuk mengatur target khatam bersama.');
      const res = await api.put(`/families/${familyId}/ibadah/khatam`, payload);
      queryClient.setQueryData(['khatamTarget', familyId], res);
      toast('Target khatam bersama disimpan.', 'success');
      return res;
    },
    [familyId, queryClient, toast]
  );

  const toggleKhatamJuz = useCallback(
    async (juz, completed) => {
      if (!familyId) throw new Error('Masuk ke ruang keluarga terlebih dahulu.');
      const res = await api.post(`/families/${familyId}/ibadah/khatam/juz/${juz}`, { completed });
      queryClient.setQueryData(['khatamTarget', familyId], res);
      return res;
    },
    [familyId, queryClient]
  );

  return {
    surahs: Array.isArray(surahListPayload?.surahs) ? surahListPayload.surahs : [],
    surahSource: surahListPayload?.source || '',
    surahsOfflineFallback: Boolean(surahListPayload?.offlineFallback),
    loadingSurahs,
    quranState,
    updateState,
    toggleBookmark,
    setLastRead,
    offlineNumbers,
    downloadProgress,
    loadSurahDetail,
    downloadSurah,
    removeOfflineSurah,
    downloadBatch,
    cancelDownload,
    khatam: khatam || null,
    loadingKhatam,
    refetchKhatam,
    saveKhatam,
    toggleKhatamJuz,
  };
}
