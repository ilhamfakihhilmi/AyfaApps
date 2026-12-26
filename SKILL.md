---
name: family-app-dev
description: Panduan membangun aplikasi manajemen keluarga (PWA React JS, Golang, Firebase). Gunakan setiap kali menambah, mengubah, me-review, atau memperbaiki fitur proyek ini, termasuk Beranda, Keuangan, Kalender, Maintenance, Berdua, Goal, security rules, atau PWA, walaupun user tidak menyebut skill.
---

# Family App Development

Spesifikasi lengkap ada di `references/PRD.md`. Baca bagian yang relevan sebelum menulis kode.

## Alur kerja

1. Tentukan tahap dan fitur yang diminta (PRD bagian 3 dan 8).
2. Periksa kode yang sudah ada dan ikuti polanya.
3. Tulis rencana singkat: file, endpoint, koleksi Firestore.
4. Kerjakan berurutan: schema, repository, service, handler, API client, UI.
5. Jalankan `go test ./...`, `npm run lint`, `npm run build`.
6. Laporkan perubahan dan cara mengetesnya, lalu berhenti untuk direview.

## Struktur

```
web/src/{app,features,components,lib}
api/{cmd,internal/{handler,service,repository,middleware}}
firebase/{firestore.rules,firestore.indexes.json,storage.rules}
```

## Konvensi

- Frontend JavaScript; satu folder per fitur di `features/`.
- Response API: `{ "data": ..., "error": { "code", "message" } }`.
- Teks UI berbahasa Indonesia; format Rupiah dengan `Intl.NumberFormat("id-ID")`.
- Zona waktu default `Asia/Jakarta`, bisa diubah per keluarga.

## Aturan yang tidak boleh dilanggar

- Uang selalu integer, karena float menimbulkan selisih pembulatan.
- Tulis data hanya lewat API, agar validasi ada di satu tempat.
- Setiap query dibatasi `familyId` yang keanggotaannya sudah diverifikasi.
- Data pribadi tidak boleh masuk respons untuk pasangan.
- Jangan commit service account atau secret; gunakan `.env`.
- Desain harus orisinal, tidak menyalin aset atau teks aplikasi lain.

## Checklist sebelum selesai

- [ ] Ada state loading, kosong, dan error
- [ ] Tampilan rapi di lebar 360px dan dark mode
- [ ] Security rules dan index diperbarui
- [ ] Ada test untuk logika keuangan yang berubah
