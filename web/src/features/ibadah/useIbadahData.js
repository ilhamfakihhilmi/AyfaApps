import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import {
  DEFAULT_PRAYER_PREFS,
  buildLocationCacheKey,
  getNextPrayerInfo,
  getPrayerScheduleWithOfflineCache,
  loadLocalPrayerPrefs,
  saveLocalPrayerPrefs,
} from '../../lib/ibadahSchedule';
import { NotificationService } from '../../lib/notifications/notificationService';

export function useIbadahData({ syncTimers = false } = {}) {
  const { user, toast } = useApp();
  const queryClient = useQueryClient();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [syncMeta, setSyncMeta] = useState(null);
  const lastEvalKeyRef = useRef('');

  const { data: prefsData, isLoading: loadingPrefs } = useQuery({
    queryKey: ['ibadahPrefs', user?.uid || 'anon'],
    queryFn: async () => {
      if (!user) return loadLocalPrayerPrefs() || DEFAULT_PRAYER_PREFS;
      try {
        const remote = await api.get('/me/ibadah/prefs');
        if (remote) {
          saveLocalPrayerPrefs(remote);
          return remote;
        }
      } catch {
        // Fallback to offline saved prefs
      }
      return loadLocalPrayerPrefs() || DEFAULT_PRAYER_PREFS;
    },
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const prefs = prefsData || loadLocalPrayerPrefs() || DEFAULT_PRAYER_PREFS;
  const locKey = buildLocationCacheKey(prefs);

  const { data: schedule, isLoading: loadingSchedule, refetch: refetchSchedule } = useQuery({
    queryKey: ['ibadahSchedule', locKey, prefs.timezone || 'Asia/Jakarta'],
    queryFn: () => getPrayerScheduleWithOfflineCache(api, prefs),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  const days = useMemo(() => (Array.isArray(schedule?.days) ? schedule.days : []), [schedule?.days]);
  const timezone = schedule?.timezone || prefs.timezone || 'Asia/Jakarta';

  // Tick every second for smooth countdown
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Sync unified NotificationService (web timers or Capacitor local notifications) + auto-refresh on resume
  useEffect(() => {
    if (!syncTimers || days.length === 0) return undefined;
    let active = true;

    const runSync = () => {
      NotificationService.syncPrayerSchedule(days, prefs, {
        onTrigger: (trg) => {
          if (active && toast) {
            toast(trg.title, 'info');
          }
        },
      })
        .then((res) => {
          if (active) setSyncMeta(res);
        })
        .catch(() => {});
    };

    runSync();
    const stopResume = NotificationService.registerResumeListener(runSync);

  // Prevent duplicate FCM push when native Capacitor local notifications are active;
    // otherwise ask the server to enqueue exact-second Vercel Queue prayer jobs for the next 24h.
    if (user && NotificationService.shouldSuppressServerPush() && !prefs.nativeLocalActive) {
      api.put('/me/ibadah/prefs', { nativeLocalActive: true }).catch(() => {});
    } else if (user && !NotificationService.shouldSuppressServerPush() && prefs.pushEnabled) {
      const evalKey = `${user.uid}:${locKey}:${prefs.updatedAt || ''}:${prefs.pushEnabled}`;
      if (lastEvalKeyRef.current !== evalKey) {
        lastEvalKeyRef.current = evalKey;
        api.post('/me/ibadah/evaluate', {}).catch(() => {});
      }
    }

    return () => {
      active = false;
      stopResume();
    };
  }, [syncTimers, days, prefs, toast, user, locKey]);

  const info = useMemo(() => getNextPrayerInfo(days, timezone, nowMs), [days, timezone, nowMs]);

  const savePrefs = useCallback(
    async (patch) => {
      const next = {
        ...prefs,
        ...patch,
        prayers: {
          ...(prefs.prayers || DEFAULT_PRAYER_PREFS.prayers),
          ...(patch.prayers || {}),
        },
        nativeLocalActive: NotificationService.shouldSuppressServerPush(),
      };
      saveLocalPrayerPrefs(next);
      queryClient.setQueryData(['ibadahPrefs', user?.uid || 'anon'], next);

      if (user) {
        const saved = await api.put('/me/ibadah/prefs', {
          locationMode: next.locationMode,
          cityId: next.cityId,
          cityName: next.cityName,
          latitude: next.latitude,
          longitude: next.longitude,
          timezone: next.timezone,
          pushEnabled: next.pushEnabled,
          nativeLocalActive: next.nativeLocalActive,
          prayers: next.prayers,
        });
        if (saved) {
          saveLocalPrayerPrefs(saved);
          queryClient.setQueryData(['ibadahPrefs', user?.uid || 'anon'], saved);
        }
      }
      queryClient.invalidateQueries({ queryKey: ['ibadahSchedule'] });
      return next;
    },
    [prefs, queryClient, user]
  );

  return {
    prefs,
    schedule,
    days,
    timezone,
    todaySchedule: info.todaySchedule,
    currentPrayer: info.currentPrayer,
    nextPrayer: info.nextPrayer,
    isTomorrow: info.isTomorrow,
    loading: loadingPrefs || loadingSchedule,
    syncMeta,
    savePrefs,
    refetchSchedule,
  };
}
