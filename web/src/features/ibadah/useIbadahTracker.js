import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';

const DOA_CACHE_KEY = 'ayfa_doa_cache_v1';

export const DEFAULT_IBADAH_TRACKER = {
  privateByDefault: true,
  ramadanMode: 'auto',
  favoriteDoaIds: [],
  customChecklistItems: [],
  dailyLogs: {},
};

function trackerStorageKey(uid) {
  return `ayfa_ibadah_tracker_${uid || 'anon'}`;
}

function loadCachedDoa() {
  try {
    const raw = localStorage.getItem(DOA_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.items) ? parsed : null;
  } catch {
    return null;
  }
}

function saveCachedDoa(payload) {
  try {
    localStorage.setItem(DOA_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

function loadLocalTracker(uid) {
  try {
    const raw = localStorage.getItem(trackerStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...DEFAULT_IBADAH_TRACKER,
      ...parsed,
      favoriteDoaIds: Array.isArray(parsed.favoriteDoaIds) ? parsed.favoriteDoaIds : [],
      customChecklistItems: Array.isArray(parsed.customChecklistItems) ? parsed.customChecklistItems : [],
      dailyLogs: parsed.dailyLogs && typeof parsed.dailyLogs === 'object' ? parsed.dailyLogs : {},
    };
  } catch {
    return null;
  }
}

function saveLocalTracker(uid, st) {
  try {
    localStorage.setItem(trackerStorageKey(uid), JSON.stringify(st));
  } catch {
    // ignore quota errors
  }
}

export function useIbadahTracker() {
  const { user, isOnline, toast } = useApp();
  const queryClient = useQueryClient();
  const uid = user?.uid || 'anon';

  const { data: doaPayload, isLoading: loadingDoas } = useQuery({
    queryKey: ['ibadahDoas'],
    queryFn: async () => {
      try {
        const res = await api.get('/ibadah/doa');
        if (res && Array.isArray(res.items) && res.items.length > 0) {
          saveCachedDoa(res);
          return res;
        }
      } catch {
        // Fallback to offline cache
      }
      const cached = loadCachedDoa();
      if (cached) return { ...cached, offlineFallback: true };
      throw new Error('Daftar doa belum tersedia offline. Hubungkan internet sekali untuk mengunduh.');
    },
    staleTime: 1000 * 60 * 60 * 12,
    retry: 1,
  });

  const { data: trackerData, isLoading: loadingTracker } = useQuery({
    queryKey: ['ibadahTracker', uid],
    queryFn: async () => {
      if (!user) return loadLocalTracker(uid) || DEFAULT_IBADAH_TRACKER;
      try {
        const remote = await api.get('/me/ibadah/tracker');
        if (remote) {
          const merged = {
            ...DEFAULT_IBADAH_TRACKER,
            ...remote,
            favoriteDoaIds: Array.isArray(remote.favoriteDoaIds) ? remote.favoriteDoaIds : [],
            customChecklistItems: Array.isArray(remote.customChecklistItems) ? remote.customChecklistItems : [],
            dailyLogs: remote.dailyLogs && typeof remote.dailyLogs === 'object' ? remote.dailyLogs : {},
          };
          saveLocalTracker(uid, merged);
          return merged;
        }
      } catch {
        // Offline fallback
      }
      return loadLocalTracker(uid) || DEFAULT_IBADAH_TRACKER;
    },
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const tracker = useMemo(
    () => trackerData || loadLocalTracker(uid) || DEFAULT_IBADAH_TRACKER,
    [trackerData, uid]
  );

  const updateTrackerSettings = useCallback(
    async (patch) => {
      const next = {
        ...tracker,
        ...patch,
        favoriteDoaIds: Array.isArray(patch.favoriteDoaIds ?? tracker.favoriteDoaIds)
          ? (patch.favoriteDoaIds ?? tracker.favoriteDoaIds)
          : [],
        customChecklistItems: Array.isArray(patch.customChecklistItems ?? tracker.customChecklistItems)
          ? (patch.customChecklistItems ?? tracker.customChecklistItems)
          : [],
      };
      saveLocalTracker(uid, next);
      queryClient.setQueryData(['ibadahTracker', uid], next);

      if (user && isOnline) {
        try {
          const body = {};
          if (patch.privateByDefault !== undefined) body.privateByDefault = next.privateByDefault;
          if (patch.ramadanMode !== undefined) body.ramadanMode = next.ramadanMode;
          if (patch.favoriteDoaIds !== undefined) body.favoriteDoaIds = next.favoriteDoaIds;
          if (patch.customChecklistItems !== undefined) body.customChecklistItems = next.customChecklistItems;
          const saved = await api.put('/me/ibadah/tracker', body);
          if (saved) {
            const norm = {
              ...DEFAULT_IBADAH_TRACKER,
              ...saved,
              favoriteDoaIds: Array.isArray(saved.favoriteDoaIds) ? saved.favoriteDoaIds : [],
              customChecklistItems: Array.isArray(saved.customChecklistItems) ? saved.customChecklistItems : [],
              dailyLogs: saved.dailyLogs && typeof saved.dailyLogs === 'object' ? saved.dailyLogs : {},
            };
            saveLocalTracker(uid, norm);
            queryClient.setQueryData(['ibadahTracker', uid], norm);
          }
        } catch {
          // Local copy already persisted for offline continuity
        }
      }
      return next;
    },
    [isOnline, queryClient, tracker, uid, user]
  );

  const toggleFavoriteDoa = useCallback(
    async (doaId) => {
      const id = Number(doaId);
      const list = Array.isArray(tracker.favoriteDoaIds) ? [...tracker.favoriteDoaIds] : [];
      const idx = list.indexOf(id);
      if (idx >= 0) {
        list.splice(idx, 1);
        await updateTrackerSettings({ favoriteDoaIds: list });
        toast('Doa dihapus dari favorit.', 'info');
        return false;
      }
      list.unshift(id);
      await updateTrackerSettings({ favoriteDoaIds: list });
      toast('Doa disimpan ke favorit pribadi.', 'success');
      return true;
    },
    [toast, tracker.favoriteDoaIds, updateTrackerSettings]
  );

  const saveDailyChecklist = useCallback(
    async (dateYMD, payload) => {
      const cleanEntry = {
        date: dateYMD,
        items: payload.items || {},
        fastingType: payload.fastingType || '',
        notes: payload.notes || '',
        updatedAt: new Date().toISOString(),
      };
      const nextLogs = {
        ...(tracker.dailyLogs || {}),
        [dateYMD]: cleanEntry,
      };
      const next = { ...tracker, dailyLogs: nextLogs };
      saveLocalTracker(uid, next);
      queryClient.setQueryData(['ibadahTracker', uid], next);

      if (user && isOnline) {
        try {
          const saved = await api.put(`/me/ibadah/checklist/${dateYMD}`, {
            items: cleanEntry.items,
            fastingType: cleanEntry.fastingType,
            notes: cleanEntry.notes,
          });
          if (saved) {
            const norm = {
              ...DEFAULT_IBADAH_TRACKER,
              ...saved,
              favoriteDoaIds: Array.isArray(saved.favoriteDoaIds) ? saved.favoriteDoaIds : [],
              customChecklistItems: Array.isArray(saved.customChecklistItems) ? saved.customChecklistItems : [],
              dailyLogs: saved.dailyLogs && typeof saved.dailyLogs === 'object' ? saved.dailyLogs : {},
            };
            saveLocalTracker(uid, norm);
            queryClient.setQueryData(['ibadahTracker', uid], norm);
          }
        } catch {
          // Local copy already persisted
        }
      }
      return next;
    },
    [isOnline, queryClient, tracker, uid, user]
  );

  return {
    doas: Array.isArray(doaPayload?.items) ? doaPayload.items : [],
    doaSource: doaPayload?.source || '',
    doaOfflineFallback: Boolean(doaPayload?.offlineFallback),
    loadingDoas,
    tracker,
    loadingTracker,
    updateTrackerSettings,
    toggleFavoriteDoa,
    saveDailyChecklist,
  };
}
