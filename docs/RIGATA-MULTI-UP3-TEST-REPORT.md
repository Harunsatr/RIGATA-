# Laporan pengujian operasional Multi-UP3

16 Desember 2026 WIB · Windows · Node.js 24 · Edge headless · Adapter mock

**Hasil akhir:** build lulus, 3 tes unit dan 2 tes integrasi HTTP lulus, serta 8 kelompok skenario browser lulus. NestJS diuji melalui HTTP pada loopback. Pengujian PWA menggunakan build produksi lokal dan dua konteks browser terpisah.

## Data awal

| Entitas | Jumlah |
| --- | ---: |
| UP3 | 5 |
| ULP | 15, masing-masing 3 per UP3 |
| Gardu | 75, masing-masing 5 per ULP |
| Perangkat | 226, masing-masing 3 di setiap gardu dan 1 cadangan |
| Penempatan | 226, terdiri dari 225 aktif dan 1 historis |
| Akun | 12, terdiri dari 1 admin, 6 operator termasuk 1 regional, dan 5 viewer |

Nama UP3 dan lokasi menyerupai wilayah pelayanan. Kode, meter, penempatan, akun, aktivitas, dan pengukuran merupakan data simulasi. Data awal terdiri dari 173 perangkat berstatus Aktif, 14 Baru, 22 Nonaktif, dan 17 Rusak. Pada startup, Dashboard menampilkan 130 Online dan 57 Offline. Kategori Offline di Dashboard mengelompokkan meter baru dan meter aktif tanpa sinyal. Nonaktif dan Rusak dihitung terpisah.

## Skenario dan hasil

| Skenario | Lapisan | Hasil |
| --- | --- | --- |
| Build shared, NestJS, dan Next.js | Build | PASS |
| Admin melihat seluruh 5 UP3; masing-masing operator dan viewer melihat perangkat, lokasi, dan telemetri UP3 sendiri | HTTP | PASS |
| GET langsung tanpa login ditolak. GET dan mutasi perangkat asing ditolak. Header profil yang tidak cocok dan perpindahan sesi tanpa kode ditolak | HTTP | PASS |
| Viewer gagal mengedit dan provisioning; operator gagal mengubah master UP3 atau mengangkat peran pengguna | HTTP | PASS |
| Penghitungan Dashboard cocok dengan snapshot dan Registry; filter UP3, ULP, gardu, pencarian ID, pagination, dan tampilan seluler | Edge | PASS |
| Provisioning menghasilkan Device ID dan token, status Baru, respons no-store, dan token tidak masuk penyimpanan offline; aktivasi menghasilkan telemetri, status Rusak dan Nonaktif diterapkan | Unit, HTTP, Edge | PASS |
| Pindah gardu dan lintas ULP mempertahankan Device ID. Perpindahan fisik lintas UP3 memerlukan cakupan asal dan tujuan. Transfer kepemilikan dibatasi ke admin | Unit, HTTP | PASS |
| Pencabutan mengakhiri penempatan dan menyimpan alasan, status menjadi Nonaktif, pemasangan kembali mempertahankan ID, audit terbentuk | HTTP, Edge | PASS |
| Perpindahan dan pencabutan offline bertahan setelah reload, tampil sebagai Pending Sync, lalu tersinkron otomatis | Edge | PASS |
| Sesi kedua melakukan edit dari UI saat sesi pertama offline. Sesi kedua juga membuka detail setelah reload offline. Ketika sesi pertama online kembali, layar konflik menampilkan nilai lokal dan server | Edge | PASS |
| Respons 503 menjadwalkan backoff dan tombol Sinkronkan berhasil mengirim perubahan setelah API pulih | Edge | PASS |
| Replay UUID serentak atau setelah reconnect menghasilkan satu perubahan, satu penempatan aktif, dan satu audit. Versi usang atau UUID yang dipakai ulang dengan payload berbeda ditolak | Unit, HTTP, Edge | PASS |
| Viewer yang membuka URL detail perangkat di luar cakupan melihat pesan perangkat tidak tersedia; endpoint NestJS mengembalikan 404 | Edge, HTTP | PASS |

## Bug dan kekurangan yang ditemukan

| Temuan | Perbaikan dan verifikasi |
| --- | --- |
| Penetapan sesi demo hanya berdasarkan ID akun | Tambah verifikasi kode fixture, hentikan pemulihan sesi otomatis hanya dari ID, dan uji penolakan permintaan sesi admin tanpa kode. |
| Lokasi yang disembunyikan oleh cakupan diperlakukan seperti perangkat tanpa penempatan | Server memproyeksikan penempatan terpasang, gudang, atau terbatas. Operator dengan akses ke pemilik saja ditolak saat mencoba memindahkan atau mencabut perangkat dari gardu asal di luar cakupan. |
| Status baru yang diubah ke Aktif pada perangkat provisioning belum menghasilkan telemetri | Aktivasi menandai meter hidup di simulasi. Tes HTTP memeriksa sampel telemetri setelah transisi. |
| Pembacaan Dexie yang gagal saat finalisasi dapat menahan status sinkronisasi sibuk | Pelepasan kunci diletakkan dalam blok finalisasi yang tetap berjalan ketika pembacaan antrean gagal. Uji browser memverifikasi pemulihan antrean normal dan dari respons 503. |
| Percobaan awal uji browser berhenti pada selector label persis di login | Perbaiki locator runner menjadi selector kontrol formulir. Jalankan ulang seluruh delapan kelompok skenario dengan hasil PASS. |

Kesiapan instalasi PWA diperiksa di Edge headless. Pemasangan melalui menu OS tidak dijalankan. Sesi, receipt, audit, dan perubahan server berada di memori, sehingga restart mengembalikan data awal. Kode fixture bawaan sengaja dapat dibaca di panduan demo lokal. Hostinger, VPS, database eksternal, dan deployment berada di luar pengujian ini.

Ulangi dengan `npm test`, `npm run build`, dan `npm start`, lalu jalankan `npm run test:browser` dari terminal kedua. Gunakan dataset baru untuk setiap pengulangan tes browser.
