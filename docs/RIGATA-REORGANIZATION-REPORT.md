# Laporan reorganisasi RIGATA

16 Desember 2026 WIB · Windows · Root proyek `D:\1. Kerja\Website\RIGATA\scRigata`

`scRigata` sekarang memuat workspace Next.js, NestJS, paket bersama, aset PWA, skrip, konfigurasi, dokumentasi, dan referensi. Kedua dokumen sumber berada di `scRigata/Refrence` dengan nama semula.

- 45 file disalin dan diverifikasi dengan SHA-256. Duplikat sumber lama dibersihkan setelah validasi.
- npm memasang dependensi menurut lockfile dari root baru. Tautan npm workspace dan resolusi Next.js menunjuk ke `scRigata`. Path relatif aplikasi, skrip, dan referensi tetap berlaku. Panduan menjalankan proyek dan demo sekarang menyebut root baru.
- `.npm-cache` tetap di direktori induk. Output build dan dependensi lama dipisahkan sebagai artefak lokal di cache tersebut. Inventaris akhir tidak menemukan file proyek di luar `scRigata` setelah mengecualikan cache. Direktori kosong lama bisa tetap terlihat jika sedang dikunci proses Windows.
- Pemeriksaan Git pada root lama dan `scRigata` melaporkan bahwa keduanya berada di luar repositori. Logika bisnis, data simulasi, dan desain aplikasi dipertahankan. Adapter runtime tetap mock sesuai batasan reorganisasi.

## Hasil validasi

| Langkah | Hasil |
| --- | --- |
| `npm ci --offline --cache ../.npm-cache --no-audit` | PASS · 192 paket terpasang dari lockfile. npm melaporkan peringatan kebijakan skrip instalasi esbuild. |
| `npm test` | PASS · 3 tes unit dan 2 tes integrasi HTTP. |
| `npm run build` | PASS · build produksi shared, NestJS, dan Next.js. |
| `npm start` | PASS · frontend HTTP 200 pada `127.0.0.1:3000`, health API OK pada `127.0.0.1:4000`, dan proxy `/api/health` OK. |
| `npm run test:browser` | PASS · delapan kelompok skenario Edge termasuk UI Multi-UP3, reload offline, replay UUID, konflik dua sesi, retry 503, dan provisioning. |
| Referensi dan batas workspace | PASS · HTML dan DOCX cocok dengan checksum sumber. Inventaris di luar root baru hanya mencakup cache dan direktori kosong. |

Seluruh pengujian aplikasi menggunakan adapter mock pada loopback. Pekerjaan ini dibatasi pada source code lokal dan reorganisasi.
