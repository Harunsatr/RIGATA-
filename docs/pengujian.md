# Laporan pengujian RIGATA Multi-UP3

Diuji pada 16 Desember 2026 WIB dengan Node.js 24 dan Microsoft Edge headless di Windows. Data berasal dari adapter mock.

| Pengujian | Hasil |
| --- | --- |
| Build dan startup lokal | `npm run build` berhasil. Dashboard Next.js dan API NestJS berjalan melalui loopback. Mode pengembangan juga mengembalikan snapshot operator dari proxy API dengan cakupan Semarang. |
| Dashboard dan Registry | Pencarian berdasarkan Device ID, pergantian halaman, serta filter UP3 menghasilkan jumlah perangkat yang sesuai. |
| PWA | Service Worker aktif. Pemeriksaan kesiapan instalasi Edge tidak menemukan kesalahan selain pembatasan mode incognito pada sesi pengujian. Instalasi melalui menu sistem operasi tidak dijalankan. |
| Muat ulang offline | Detail perangkat dan histori dibuka tanpa jaringan. Perpindahan gardu tersimpan saat offline, tampil sebagai Pending Sync, dan bertahan setelah halaman dimuat ulang lagi. |
| Sinkronisasi otomatis | Setelah jaringan pulih, antrean kosong. API mencatat tepat satu perpindahan dan satu penempatan aktif. |
| Gangguan sementara | Respons 503 pada pengiriman menjadwalkan percobaan ulang dengan backoff. Tombol Sinkronkan mengirim perubahan setelah gangguan dicabut. |
| Konflik versi | Perubahan dari sesi kedua menghasilkan konflik. Dialog menampilkan nilai lokal dan server. Memilih Pertahankan data server mengosongkan antrean dan menjaga nilai server. |
| Provisioning | Device ID dan token baru tampil sekali. Token tidak ditemukan di snapshot atau antrean IndexedDB. Cache Service Worker tidak memuat URL API. |
| Lokasi, akun, dan cakupan | Admin menambahkan UP3 dan viewer baru. Setelah berganti akun, data API dibatasi ke UP3 akun tersebut, dan tindakan admin serta provisioning hilang dari antarmuka. |
| Tampilan seluler | Pada lebar 390 piksel, navigasi berfungsi dan halaman telemetri tidak melebar di luar viewport. Tidak ada galat JavaScript yang teramati pada skenario Edge. |

`npm test` lulus 3 dari 3 pengujian aturan Registry. Cakupannya meliputi idempotensi, penolakan operasi lintas cakupan, penolakan versi dan generasi lama, keunikan penempatan aktif, serta pemisahan lokasi, kepemilikan, dan identitas tetap perangkat.

Pemeriksaan environment dan workspace tidak menemukan konfigurasi MySQL resmi. Perintah inspeksi melaporkan konfigurasi tidak tersedia. Konektivitas Hostinger dan pemeriksaan tabel belum dapat diuji.

## Ulangi pengujian

```powershell
npm ci
npm test
npm run build
npm start
```

Dari terminal terpisah, jalankan `npm run test:browser`. Mulai ulang proses lokal sebelum mengulangi uji browser agar dataset mock kembali ke kondisi awal. Gunakan `RIGATA_BROWSER_PATH` bila executable Edge atau Chromium berada di lokasi lain. Skrip melakukan perubahan pada dataset simulasi di memori.
