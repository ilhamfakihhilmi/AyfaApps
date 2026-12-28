# Changelog AyFa

Semua perubahan penting pada aplikasi **AyFa** dicatat di dokumen ini menggunakan format **Semantic Versioning** (`MAJOR.MINOR.PATCH`).

## [v1.2.0] — 2026-12-28

### Ditambahkan
- **Modul "Ibadah" Lengkap (Tahap 1–4)** tanpa menambah item bottom nav:
  - **Tahap 1 — Jadwal Sholat & Adzan PWA**: jadwal Kemenag RI 30 hari offline (GPS atau 32+ kota), hitung mundur zona waktu lokasi (`WIB`/`WITA`/`WIT`), kartu Ibadah di Beranda + widget waktu sholat Hero, pilihan per waktu sholat (`Adzan`, `Notif Biasa`, `Mati`, pengingat sebelumnya), audio adzan singkat **CC0 1.0** (`14s` biasa & `16s` khusus Subuh) + tombol tes/stop & banner izin autoplay.
  - **Tahap 2 — Al-Qur'an**: 114 surah & 30 juz resmi verbatim **Kementerian Agama RI / LPMQ (EQuran.id API v2)**, tipografi Arab **Amiri**, kontrol ukuran huruf, toggle Latin/terjemahan, audio per ayat (6 qari + auto-lanjut), bookmark, lanjutkan bacaan, baca offline **IndexedDB** (Juz 30 / semua 114 surah), serta **Target Khatam Bersama** keluarga.
  - **Tahap 3 — Kiblat, Doa, Kalender Hijriah, Mode Ramadan & Checklist Privat**: kompas arah kiblat trigonometri bola + sensor orientasi & jarak ke Ka'bah, **227 doa harian verbatim Hisnul Muslim / Hadits Shahih**, kalender Hijriah Umm al-Qura + jadwal puasa sunnah (otomatis mengecualikan Idul Fitri/Adha/Tasyrik), Mode Ramadan (`Otomatis | Aktif | Mati`) dengan hitung mundur Imsak/Berbuka, serta **Checklist Ibadah Privat Default** per akun `uid`.
  - **Tahap 4 — Bungkus Capacitor & Adzan Bersuara**: konfigurasi `capacitor.config.json`, skrip sinkronisasi audio `scripts/sync-capacitor-audio.mjs`, panduan build Android/iOS (`CAPACITOR.md`), lapisan `NotificationService` terpadu dengan 3 channel Android (termasuk Subuh terpisah), kuota aman **50/64** notifikasi iOS (14 slot tersisa), refresh otomatis saat resume/ganti lokasi, dan pencegahan notifikasi dobel dengan push FCM.

## [v1.1.0] — 2026-12-28

### Ditambahkan
- **Versioning & Auto-Update PWA**:
  - Sumber versi terpadu (`VERSION`, `web/package.json`, `api/internal/version`).
  - File `/version.json` tanpa cache + banner pembaruan otomatis saat versi baru tersedia.
  - Kartu **Versi & Pembaruan** di **Fitur Praktis → Pengaturan** lengkap dengan tombol **Cek Pembaruan** dan **Riwayat Versi**.
  - Header versi `X-Ayfa-App-Version` & `X-Ayfa-API-Version`, field `apiVersion` & `schemaVersion` di `/api/v1/health`, serta tabel `schema_migrations` di Neon Postgres.
- **Migrasi Database ke Neon Postgres**:
  - Penyimpanan production berpindah ke Neon Postgres (`free_v3`) dengan transaksi ACID (`FOR UPDATE`) dan tanpa batas 50.000 read/hari.
  - Login pengguna tetap menggunakan **Firebase Auth**.
- **Hapus Massal Transaksi**:
  - Di **Fitur Praktis → Pengaturan**: hapus transaksi berdasarkan **Per Tanggal**, **Per Bulan**, **Per Tahun**, atau **Semua** (plus filter buku), lengkap dengan pratinjau dampak, rollback saldo otomatis, konfirmasi ketik `HAPUS`, dan masuk ke tab **Sampah**.
- **Penjadwalan Web Push Latar Belakang Otomatis**:
  - **Vercel Queues** (`ayfa-reminders`) untuk mengirim notifikasi pengingat **Si Kecil** tepat waktu walau aplikasi ditutup total.
  - **Vercel Schedules** (`*/15 * * * *`) sebagai *safety-net sweep* pengingat imunisasi, kontrol, batas ASIP, dan stok menipis.
- **Desain Ulang Tab Transaksi**:
  - Ringkasan bulanan (`Masuk`, `Keluar`, `Selisih`), filter bottom sheet, pengelompokan per tanggal dengan header sticky total harian, geser kiri untuk hapus + `Urungkan`, pagination cursor, dan kategorisasi otomatis (mis. makanan/minuman) yang belajar dari koreksi user.
- **Smart Voice AI (Gemini)**:
  - Catat cepat suara otomatis memilah **Transaksi**, **Kalender**, dan **Maintenance**.

### Diperbaiki
- Error palsu *"Anda bukan anggota ruang keluarga ini"* saat database mengalami batas kuota/gangguan sementara (sekarang mengembalikan `503` yang jelas).
- Penghematan drastis read/listener di mode Firestore serta penghapusan polling `/notifications/evaluate` tiap 25 detik.
- Serialisasi JSONB di `PostgresStore` (`SQLSTATE 22P02`) dan *advisory lock* pada migrasi skema awal.

## [v1.0.0] — 2026-12-26

### Rilis Awal
- **Beranda** keluarga dengan ringkasan cepat, kartu kustom, dan navigasi **Si Kecil**.
- **Keuangan**: wallet multi-mata uang, transaksi masuk/keluar/transfer, anggaran, tagihan, utang/piutang, goal, dan aset.
- **Kalender**: agenda, to-do, daftar belanja, dan tautan penting keluarga.
- **Maintenance**: kendaraan, riwayat servis, dan aset rumah.
- **Berdua**: jurnal refleksi, *love timeline*, persetujuan belanja, dan *split expense*.
- **Si Kecil**: profil anak, mode kehamilan, catat harian & stok ASIP FIFO, tumbuh kembang WHO, imunisasi IDAI/Kemenkes, MPASI, milestone, kesehatan, dokumen privat, pengingat, dan ekspor PDF.
- **Fitur Praktis**: Chat AI, Tempel Rekap WA, Scan Struk Vision, Import/Ekspor Excel/CSV, Pencarian, Sampah, dan PWA offline.
