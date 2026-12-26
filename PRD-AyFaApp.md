# PRD: [NAMA_APP], Aplikasi Manajemen Keluarga

PWA untuk suami dan istri di Indonesia: satu ruang keluarga, dua akun, data tersinkron, plus ruang pribadi.
Referensi fitur: Seruma. Identitas visual, teks, dan ilustrasi dibuat orisinal.

## 1. Tech Stack
| Lapisan | Teknologi |
|---|---|
| Frontend | React (JavaScript), Vite, React Router, Tailwind CSS, TanStack Query, React Hook Form, Zod, Recharts, Framer Motion |
| PWA | vite-plugin-pwa (Workbox) |
| Backend | Golang, Gin, REST `/api/v1` (handler, service, repository) |
| Data | Firebase Auth, Firestore, Storage, Cloud Messaging |
| Deploy | Firebase Hosting (web), Cloud Run (API) |

## 2. Navigasi
Bottom nav: Beranda, Keuangan, Kalender, Maintenance, Berdua. Goal diakses dari Beranda dan Keuangan.
Tombol (+) untuk catat cepat.

## 3. Fitur
- **Onboarding:** daftar (email/Google), buat ruang keluarga, undang pasangan.
- **Beranda:** total saldo, uang bebas, ringkasan bulan, tagihan jatuh tempo, agenda, progres goal, aktivitas pasangan.
- **Keuangan:** transaksi (masuk, keluar, transfer), multi-wallet dan mata uang, anggaran, alokasi 50/30/20, laporan, neraca kekayaan, tagihan rutin, utang/piutang/cicilan/KPR, kartu kredit dan PayLater, aset dan investasi, buku keluarga/usaha.
- **Kalender:** agenda, to-do, daftar belanja, link penting, budget acara, ekspor .ics.
- **Maintenance:** kendaraan, servis per km/tanggal, riwayat dan biaya, pajak/STNK, rumah dan elektronik.
- **Berdua:** akun pribadi ber-PIN, conversation cards, love timeline, jurnal, refleksi harian, split biaya, persetujuan perubahan.
- **Goal:** tabungan, dana pendidikan, estimasi tercapai.
- **Praktis:** chat AI, scan struk, import CSV/Excel, ekspor Excel, sinkron Google Sheets, pencarian, pulihkan data, Mode Simpel, tema gelap.

## 4. Data (Firestore)
- `users/{uid}`
- `families/{familyId}` dengan subkoleksi: members, invites, wallets, transactions, budgets, bills, debts, goals, assets, events, tasks, shoppingItems, links, vehicles, serviceLogs, homeAssets, journals, timeline, approvals
- `users/{uid}/private/...` untuk data pribadi

## 5. Aturan Bisnis dan Keamanan
- Tulis data hanya lewat API Go; frontend boleh listen Firestore (read-only).
- Setiap request: verifikasi ID token dan keanggotaan keluarga.
- Uang disimpan sebagai integer dalam satuan terkecil.
- Perubahan saldo memakai Firestore transaction; transfer tidak dihitung sebagai pemasukan/pengeluaran.
- Uang bebas = saldo likuid - tagihan dan cicilan belum dibayar bulan ini - sisa alokasi tabungan.
- Soft delete. PIN di-hash (bcrypt/argon2) dan percobaannya dibatasi. Data sensitif dienkripsi AES-256.
- Hasil AI dan scan struk selalu dikonfirmasi user sebelum disimpan.

## 6. Desain
Hangat dan tenang: teal tua, aksen koral, latar krem, dark mode. Plus Jakarta Sans, card rounded-2xl,
ikon Lucide, bottom sheet, skeleton, empty state. Target sentuh minimal 44px.

## 7. PWA
Installable, cache app shell, antrean transaksi offline (pakai ID unik agar tidak tercatat dobel), push FCM.
Web Share Target hanya di platform yang mendukung; iOS memakai upload manual.
Push di iOS perlu dipasang ke Home Screen. Widget native tidak termasuk.

## 8. Tahapan
1. Setup, auth, ruang keluarga, undangan, security rules
2. Wallet, transaksi, Beranda
3. Anggaran, tagihan, utang, goal, laporan
4. Kalender dan Maintenance
5. Berdua
6. Offline, notifikasi, AI, scan, import/ekspor

## 9. Selesai Jika
- Pasangan melihat transaksi baru tanpa refresh.
- Anggota keluarga lain tidak bisa membaca data keluarga ini.
- Data pribadi tidak terbaca pasangan.
- Test perhitungan keuangan lulus.
- Aplikasi bisa dipasang di Android dan iOS.