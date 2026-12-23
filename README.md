# RIGATA Multi-UP3

Prototype lokal untuk monitoring meter listrik, Registry perangkat, master lokasi, provisioning, riwayat penempatan, telemetri simulasi, pengelolaan pengguna, dan audit perubahan.

## Jalankan

Gunakan Node.js 20.12 atau lebih baru dan npm. Jalankan perintah dari root proyek `scRigata`. Siapkan database dari panduan MySQL lokal untuk menyimpan perubahan setelah restart.

```powershell
npm ci
npm run auth:setup
npm run build
npm run db:init
npm start
```

Buka **http://127.0.0.1:3000** dan masuk memakai email serta password akun lokal. Untuk fixture pengembangan, akun admin menggunakan email `admin@rigata.test` dan password yang dibuat di `.env.auth.local`. API NestJS berjalan pada port 4000 melalui proxy Next.js di `/api`. Untuk iterasi kode, gunakan `npm run dev`. Service Worker aktif pada build produksi lokal.

## Coba alur offline

1. Buka aplikasi saat online dan tunggu data Dashboard muncul serta Service Worker aktif. Jika browser menawarkan instalasi, gunakan **Instal aplikasi** atau menu instalasi browser.
2. Buka detail perangkat. Jadikan browser offline, muat ulang, lalu edit nama perangkat atau pindahkan gardunya. Data lokal tampil dan status berubah menjadi **Pending Sync**.
3. Kembalikan koneksi. Antrean terkirim otomatis. Tombol **Sinkronkan** juga memeriksa dan mengirim antrean. Gangguan sementara dijadwalkan ulang dengan backoff hingga enam percobaan. Operasi yang tetap gagal dapat dicoba kembali melalui dialog status.
4. Untuk konflik, ubah perangkat yang sama dari sesi browser lain setelah sesi pertama offline. Saat tersambung kembali, bandingkan data lokal dengan server di dialog status. Pilih **Pertahankan data server**, lalu buat perubahan baru dari versi terbaru bila diperlukan.

Provisioning berjalan saat API tersedia dan menampilkan token sekali. Browser menyimpan snapshot bertanda tangan dan antrean per profil di IndexedDB. Admin dapat mengatur password akun baru melalui Manajemen Pengguna saat online. Jalankan pada loopback untuk penggunaan pengembangan.

Jika `.env.mysql.local` tersedia, `npm start` memuat konfigurasi MySQL. Atur `RIGATA_STORAGE=mock` untuk pengembangan dengan penyimpanan di memori. Kepemilikan UP3 tetap saat perangkat pindah gardu kecuali admin memilih pengalihan. Riwayat lokasi di luar cakupan akun dibatasi oleh server.

## Struktur

- `apps/web` berisi Next.js, Tailwind CSS, komponen UI berbasis shadcn, Dexie, dan Service Worker.
- `apps/api` berisi NestJS, aturan Registry, adapter MySQL lokal dan mock, serta telemetri simulasi.
- `packages/shared` mendefinisikan kontrak data dan konstanta.
- `infra` memuat template integrasi.
- `docs` memuat laporan pengujian.
- `Refrence` memuat kedua dokumen sumber.

Jalankan pengujian aturan Registry dengan `npm test`. Untuk pengujian browser, jalankan `npm run test:browser` dari terminal terpisah setelah memulai build lokal dengan dataset mock baru. Skrip menggunakan Microsoft Edge di Windows. Atur `RIGATA_BROWSER_PATH` jika menggunakan lokasi executable Edge atau Chromium lain.

Lihat [panduan MySQL lokal](docs/RIGATA-LOCAL-MYSQL.md), [laporan pengujian MySQL](docs/RIGATA-LOCAL-MYSQL-REPORT.md), dan [demo operasional](docs/RIGATA-OPERATIONAL-DEMO.md).
