# Panduan Deploy Gratis 100% — AyFa (Firebase + Render + Vercel)

Arsitektur ini **Rp 0/bulan**, **tanpa kartu kredit**, dan membuat AyFa aktif 24 jam di HP tanpa menyalakan laptop:
- **Database & Login:** Firebase Spark Plan (Firestore + Firebase Auth)
- **Backend Go (`api/`):** Render.com (Free Docker Web Service)
- **Frontend PWA (`web/`):** Vercel (Gratis, HTTPS otomatis)

---

## Langkah 1 — Setup Firebase (Gratis / Spark Plan)

1. Buka [Firebase Console](https://console.firebase.google.com/) → **Add project** (mis. `ayfa-keluarga`). Google Analytics boleh dimatikan.
2. **Aktifkan Authentication:**
   - Buka **Build → Authentication → Get started**.
   - Aktifkan **Email/Password** dan (opsional) **Google**.
3. **Buat Firestore Database:**
   - Buka **Build → Firestore Database → Create database**.
   - Pilih **Start in production mode** dan lokasi **`asia-southeast2` (Jakarta)** atau `asia-southeast1` (Singapore).
   - Buka tab **Rules**, salin seluruh isi file `firebase/firestore.rules` dari repo ini, lalu tekan **Publish**.
4. **Ambil Konfigurasi Web (untuk Vercel):**
   - Buka ikon ⚙️ **Project settings → General → Your apps → Web (`</>`)**.
   - Daftar app (mis. `ayfa-web`), lalu salin 6 nilai `firebaseConfig`:
     - `apiKey` → `VITE_FIREBASE_API_KEY`
     - `authDomain` → `VITE_FIREBASE_AUTH_DOMAIN`
     - `projectId` → `VITE_FIREBASE_PROJECT_ID`
     - `storageBucket` → `VITE_FIREBASE_STORAGE_BUCKET`
     - `messagingSenderId` → `VITE_FIREBASE_MESSAGING_SENDER_ID`
     - `appId` → `VITE_FIREBASE_APP_ID`
5. **Ambil Service Account JSON (untuk Render):**
   - Buka **Project settings → Service accounts → Generate new private key**.
   - Simpan file `.json` tersebut secara rahasia (**jangan di-upload ke GitHub!**).
   - Isi seluruh teks file `.json` tersebut (atau versi base64-nya) nanti akan ditempel ke env `FIREBASE_CREDENTIALS_JSON` di Render.

---

## Langkah 2 — Deploy Backend Go ke Render.com

1. Buka [Render Dashboard](https://dashboard.render.com/) dan masuk dengan akun **GitHub**.
2. Klik **New + → Blueprint** (atau **Web Service** manual):
   - Pilih repo **`ilhamfakihhilmi/AyfaApps`**.
   - Jika memakai Web Service manual:
     - **Root Directory:** `api`
     - **Runtime / Language:** `Docker`
     - **Region:** `Singapore`
     - **Instance Type:** `Free`
     - **Health Check Path:** `/api/v1/health`
3. Isi **Environment Variables**:
   - `APP_MODE` = `firebase`
   - `PORT` = `8080`
   - `ENCRYPTION_KEY` = *(64 karakter hex acak — gunakan kunci yang sudah dibuat)*
   - `PRIVATE_SESSION_SECRET` = *(string acak rahasia)*
   - `FIREBASE_PROJECT_ID` = *(projectId Firebase kamu)*
   - `FIREBASE_CREDENTIALS_JSON` = *(tempel seluruh isi file service account JSON dari Langkah 1.5)*
   - `CORS_ORIGIN` = *(isi sementara `http://localhost:5173`, nanti diganti URL Vercel di Langkah 3)*
   - `GEMINI_API_KEY` = *(opsional, kosongkan jika tidak dipakai)*
4. Klik **Deploy** dan tunggu sampai status **Live**.
5. Salin URL backend kamu, contoh: `https://ayfa-api.onrender.com`.  
   Tes buka `https://ayfa-api.onrender.com/api/v1/health` — pastikan muncul `"status": "ok"`.

---

## Langkah 3 — Deploy Frontend PWA ke Vercel

1. Buka [Vercel](https://vercel.com/) → login dengan **GitHub** → **Add New… → Project**.
2. Import repo **`ilhamfakihhilmi/AyfaApps`**.
3. Pada **Root Directory**, klik *Edit* → pilih **`web`**.
4. Framework Preset otomatis terdeteksi **Vite**.
5. Buka **Environment Variables**, isi:
   - `VITE_API_URL` = `https://ayfa-api.onrender.com` *(tanpa garis miring di akhir)*
   - `VITE_FIREBASE_API_KEY` = *(dari Langkah 1.4)*
   - `VITE_FIREBASE_AUTH_DOMAIN` = *(dari Langkah 1.4)*
   - `VITE_FIREBASE_PROJECT_ID` = *(dari Langkah 1.4)*
   - `VITE_FIREBASE_STORAGE_BUCKET` = *(dari Langkah 1.4)*
   - `VITE_FIREBASE_MESSAGING_SENDER_ID` = *(dari Langkah 1.4)*
   - `VITE_FIREBASE_APP_ID` = *(dari Langkah 1.4)*
6. Klik **Deploy**. Setelah selesai, salin URL Vercel kamu (contoh: `https://ayfa-apps.vercel.app`).
7. **Finalisasi Koneksi (PENTING):**
   - Kembali ke **Render → Environment** → ubah `CORS_ORIGIN` menjadi URL Vercel kamu (`https://ayfa-apps.vercel.app`, tanpa `/` di akhir) → **Save & Redeploy**.
   - Kembali ke **Firebase Console → Authentication → Settings → Authorized domains** → tambahkan domain Vercel kamu (`ayfa-apps.vercel.app`).

---

## Langkah 4 (Opsional) — Agar Backend Render Tidak Tidur

Layanan gratis Render otomatis tidur setelah 15 menit tidak ada request (*cold start* ±30 detik saat pertama dibuka).  
Supaya selalu responsif:
1. Daftar gratis di [cron-job.org](https://cron-job.org/).
2. Buat 1 job ping **GET** ke `https://<backend-kamu>.onrender.com/api/v1/health` setiap **10 menit**.

---

## Selesai!
Buka URL Vercel kamu di Chrome (Android) atau Safari (iOS) → **Install / Tambah ke Layar Utama** → Daftar akun Suami & Istri dengan Email/Google → Buat Ruang Keluarga → Undang pasangan memakai link undangan otomatis!
