# AyFa — Aplikasi Manajemen Keluarga (PWA)

PWA manajemen keluarga berbahasa Indonesia untuk suami dan istri: satu ruang keluarga, dua akun, data tersinkron real-time, plus ruang pribadi ber-PIN yang terenkripsi AES-256.

## Struktur Proyek

```text
ayfaApp/
├── api/          # Backend Golang (Gin, REST /api/v1, Dual-Mode Memory/Firestore)
├── web/          # Frontend React (JS, Vite, Tailwind, TanStack Query, RHF+Zod, Recharts, Framer Motion, PWA)
└── firebase/     # Firebase Hosting, Firestore rules & indexes, Storage rules
```

## Menjalankan Secara Lokal (Mode Dev — Tanpa Setup Firebase)

Aplikasi mendukung **dual-mode**:
- `APP_MODE=dev` (default): Data disimpan di memori + persisten opsional ke `api/data/ayfa-dev.json`, lengkap dengan akun demo **Fakih** (`fakih@ayfa.id` — Suami) dan **Intan** (`intan@ayfa.id` — Istri), serta sinkronisasi real-time via Server-Sent Events (SSE).
- `APP_MODE=firebase`: Menggunakan Firebase Auth, Cloud Firestore (read-only listener di frontend, write tetap lewat Go API), dan FCM.

### 1. Jalankan Backend Go
```powershell
cd d:\Belajar\ayfaApp\api
Copy-Item .env.example .env
go run ./cmd/server
```
API berjalan di `http://localhost:8080` (health check: `http://localhost:8080/api/v1/health`).

### 2. Jalankan Frontend React
```powershell
cd d:\Belajar\ayfaApp\web
Copy-Item .env.example .env
npm install
npm run dev
```
Buka `http://localhost:5173`.

## Cara Menguji Sinkronisasi Pasangan (2 Tab Tanpa Refresh)

1. Buka Tab 1 di `http://localhost:5173` — masuk sebagai **Fakih (Suami)**.
2. Buka Tab 2 di `http://localhost:5173` (atau incognito) — masuk sebagai **Intan (Istri)** lewat tombol **Ganti Akun** di header.
3. Di Tab 1 (Fakih), tekan tombol **(+)** dan catat transaksi baru.
4. Tab 2 (Intan) akan langsung memperbarui saldo, ringkasan bulan, dan feed **Aktivitas Pasangan** tanpa perlu refresh halaman.

## Cara Menguji Isolasi Ruang Pribadi

1. Di akun **Fakih**, buka tab **Berdua → Ruang Pribadi**, atur PIN 6 digit (contoh: `123456`), lalu simpan catatan/transaksi pribadi.
2. Ganti akun ke **Intan**, buka **Berdua → Ruang Pribadi** — data pribadi milik Fakih **tidak pernah muncul** di akun Intan maupun di Pencarian Global.

## Deployment Firebase & Cloud Run

1. Isi `api/.env` dengan `APP_MODE=firebase`, `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS`, `ENCRYPTION_KEY` (64 karakter hex / 32 byte), dan `PRIVATE_SESSION_SECRET`.
2. Deploy `api/Dockerfile` ke Google Cloud Run.
3. Sesuaikan `firebase/firebase.json` dengan `serviceId` dan `region` Cloud Run Anda.
4. Isi `web/.env` dengan konfigurasi `VITE_FIREBASE_*` dan `VITE_API_URL`.
5. Build frontend (`npm run build` di `web/`) lalu jalankan `firebase deploy` dari folder `firebase/`.

## Verifikasi

```powershell
# Backend
cd d:\Belajar\ayfaApp\api; go vet ./...; go test -v ./...

# Frontend
cd d:\Belajar\ayfaApp\web; npm run lint; npm run build
```
