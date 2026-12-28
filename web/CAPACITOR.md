# Panduan Bungkus Capacitor & Adzan Bersuara (Android / iOS)

AyFa sudah dilengkapi konfigurasi **Capacitor** ([capacitor.config.json](./capacitor.config.json)), **NotificationService** terpadu (`web` + `capacitor`), skrip sinkronisasi audio pendek (**CC0 1.0**, di bawah 30 detik), serta pencegahan notifikasi dobel antara push FCM dan notifikasi lokal.

## Audio Adzan Tersedia
Disalin otomatis oleh `npm run cap:audio` ke:
- `native-assets/android/res/raw/adzan_short.wav` (14 detik, sholat Dzuhur/Ashar/Maghrib/Isya)
- `native-assets/android/res/raw/adzan_subuh.wav` (16 detik, khusus Subuh)
- `native-assets/ios/sounds/adzan_short.wav` & `adzan_subuh.wav`

*(Jika folder `android/` atau `ios/` sudah dibuat, skrip otomatis menyalin ke `res/raw/` dan bundle iOS.)*

## Batas Notifikasi iOS & Pencegahan Dobel
- **Batas iOS:** maksimal **64** notifikasi lokal pending.
- **Alokasi AyFa:** maksimal **50 slot** untuk waktu sholat + pengingat sebelumnya, dan **14 slot** disisakan untuk pengingat lain (seperti **Si Kecil**).
- **Refresh otomatis:** jadwal disinkronkan ulang saat aplikasi dibuka kembali (*resume*) atau lokasi berubah.
- **Anti-dobel:** saat berjalan di Capacitor native, flag `nativeLocalActive: true` dikirim ke backend Go sehingga push FCM waktu sholat otomatis ditekan agar tidak berbunyi dua kali.

## Channel Notifikasi Android
Didaftarkan otomatis oleh `nativeAdapter.js`:
1. `ayfa_prayer_regular` — suara `adzan_short` (`res/raw/adzan_short.wav`), importance `5`.
2. `ayfa_prayer_subuh` — suara `adzan_subuh` (`res/raw/adzan_subuh.wav`), importance `5`.
3. `ayfa_prayer_notify` — notifikasi pengingat biasa / sebelum waktu sholat (tanpa suara adzan), importance `4`.

## Langkah Build Android (APK / AAB)
```powershell
Set-Location d:\Belajar\ayfaApp\web
npx cap add android
npm run cap:sync
npm run cap:android
```
Di **Android Studio**:
- Pastikan file `android/app/src/main/res/raw/adzan_short.wav` dan `adzan_subuh.wav` ada.
- Pastikan `AndroidManifest.xml` memiliki izin `POST_NOTIFICATIONS` (Android 13+) dan `SCHEDULE_EXACT_ALARM` (opsional untuk ketepatan detik).
- Build APK/AAB melalui **Build → Build Bundle(s) / APK(s)**.

## Langkah Build iOS (macOS + Xcode)
```bash
cd web
npx cap add ios
npm run cap:sync
npm run cap:ios
```
Di **Xcode**:
- Tambahkan `adzan_short.wav` dan `adzan_subuh.wav` ke target **App → Build Phases → Copy Bundle Resources**.
- Aktifkan capability **Push Notifications** & pastikan izin `NSLocationWhenInUseUsageDescription` ditambahkan di `Info.plist` untuk GPS jadwal sholat & kiblat.
