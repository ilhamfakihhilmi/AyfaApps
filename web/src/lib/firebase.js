import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(cfg.apiKey && cfg.projectId && cfg.appId);

let app = null;
let auth = null;
let db = null;
let googleProvider = null;

if (isFirebaseConfigured) {
  app = getApps().length ? getApps()[0] : initializeApp(cfg);
  auth = getAuth(app);
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
}

export { app, auth, db, googleProvider };

export async function requestPushNotificationPermission() {
  if (!('Notification' in window)) {
    return { granted: false, reason: 'Peramban ini belum mendukung notifikasi push.' };
  }
  const res = await Notification.requestPermission();
  if (res !== 'granted') {
    return { granted: false, reason: 'Izin notifikasi ditolak.' };
  }

  let fcmToken = '';
  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
  if (isFirebaseConfigured && app && vapidKey && 'serviceWorker' in navigator) {
    try {
      const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
      if (await isSupported()) {
        const reg = await navigator.serviceWorker.ready;
        const messaging = getMessaging(app);
        fcmToken = await getToken(messaging, { vapidKey, serviceWorkerRegistration: reg });
      }
    } catch {
      // Optional FCM token lookup failed; fallback device registration still works
    }
  }

  return {
    granted: true,
    fcmToken,
    reason: 'Notifikasi aktif! Di iOS, pastikan AyFa sudah dipasang ke Home Screen.',
  };
}
