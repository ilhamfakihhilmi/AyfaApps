import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { nativeNotificationAdapter } from './nativeAdapter.js';
import { webNotificationAdapter } from './webAdapter.js';

function isCapacitorNative() {
  try {
    if (typeof Capacitor?.isNativePlatform === 'function') {
      return Boolean(Capacitor.isNativePlatform());
    }
  } catch {
    // ignore
  }
  try {
    return Boolean(typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export const NotificationService = {
  getAdapter() {
    return isCapacitorNative() ? nativeNotificationAdapter : webNotificationAdapter;
  },
  getPlatform() {
    return isCapacitorNative() ? 'capacitor' : 'web';
  },
  shouldSuppressServerPush() {
    return this.getAdapter().shouldSuppressServerPush();
  },
  checkPermission() {
    const adapter = this.getAdapter();
    if (typeof adapter.checkPermission === 'function') {
      return adapter.checkPermission();
    }
    return Promise.resolve(adapter.getPermissionState());
  },
  requestPermission() {
    return this.getAdapter().requestPermission();
  },
  getPermissionState() {
    return this.getAdapter().getPermissionState();
  },
  syncPrayerSchedule(days, prefs, callbacks) {
    return this.getAdapter().syncPrayerSchedule(days, prefs, callbacks);
  },
  clearPrayerSchedule() {
    return this.getAdapter().clearPrayerSchedule();
  },
  registerActionListener(onNavigate) {
    const adapter = this.getAdapter();
    if (typeof adapter.registerActionListener === 'function') {
      return adapter.registerActionListener(onNavigate);
    }
    return () => {};
  },
  registerResumeListener(onResume) {
    if (typeof onResume !== 'function') return () => {};
    if (isCapacitorNative() && CapApp?.addListener) {
      let handle = null;
      let disposed = false;
      Promise.resolve(
        CapApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) onResume();
        })
      )
        .then((h) => {
          if (disposed) h?.remove?.();
          else handle = h;
        })
        .catch(() => {});
      return () => {
        disposed = true;
        handle?.remove?.();
      };
    }
    if (typeof document === 'undefined') return () => {};
    const onVis = () => {
      if (document.visibilityState === 'visible') onResume();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  },
};
