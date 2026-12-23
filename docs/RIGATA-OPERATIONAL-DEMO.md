# Demo operasional lokal RIGATA

Jalankan `npm ci`, `npm run build`, lalu `npm start` dari root proyek `scRigata`. Buka [RIGATA lokal](http://127.0.0.1:3000). Build diperlukan untuk Service Worker. Data mock kembali ke kondisi awal ketika API dimulai ulang.

## Akun simulasi

Pilih akun pada layar **Masuk akun simulasi**. Kode fixture bawaan adalah `rigata-demo:<id>`. Contohnya, admin memakai `rigata-demo:admin`. Kode hanya digunakan untuk login fixture lokal. Browser menyimpan cookie sesi HttpOnly dan metadata profil. Kode login tidak masuk IndexedDB, Cache Storage, atau antrean.

| UP3 | ID operator | ID viewer |
| --- | --- | --- |
| Semarang | `operator` | `viewer-smg` |
| Salatiga | `operator-slt` | `viewer` |
| Kudus | `operator-kds` | `viewer-kds` |
| Pekalongan | `operator-pkt` | `viewer-pkt` |
| Tegal | `operator-tgl` | `viewer-tgl` |

Akun `admin` melihat seluruh UP3. `operator-regional` menangani Semarang dan Salatiga. Pindah akun melalui pemilih di kanan atas dan masukkan kode profil tujuan. Akun tambahan yang dibuat admin memakai ID pengguna sebagai bagian kode fixture. Jika laboratorium menetapkan `RIGATA_DEMO_LOGIN_SECRET`, kode akun adalah HMAC-SHA256 dari ID dengan secret lokal tersebut dalam format base64url. Jalankan server dan test runner dengan environment lab yang sama.

## Alur Registry

1. Masuk sebagai admin dan lihat 5 UP3, 15 ULP, 75 gardu, dan 226 perangkat. Ubah filter UP3 → ULP → Gardu atau cari nama/Device ID. Buka detail untuk melihat data telemetri dan riwayat penempatan.
2. Klik **Provisioning**, pilih gardu awal dan masukkan nama serta rasio CT. Catat Device ID dan token yang muncul sekali. Buka detail dan lihat status **Baru**. Gunakan **Edit perangkat** untuk mencoba **Aktif** dan melihat telemetri simulasi, lalu coba **Rusak** atau **Nonaktif**.
3. Klik **Pindah gardu** dan pilih gardu pada ULP lain di UP3 yang sama. Periksa bahwa Device ID dan topik MQTT tetap sama. Histori lama memiliki waktu selesai.
4. Masuk sebagai `operator-regional` dan pindahkan perangkat milik Semarang ke gardu Salatiga. Detail admin menunjukkan **UP3 pemilik** Semarang dan **UP3 lokasi fisik** Salatiga. Admin dapat memilih **Alihkan kepemilikan ke UP3 tujuan** saat pindah. Setelah dialihkan, snapshot dan detail perangkat mengikuti UP3 pemilik baru.
5. Klik **Cabut ke gudang**, isi alasan, dan simpan. Status menjadi **Nonaktif**, catatan alasan muncul pada penempatan yang ditutup, dan inventaris tetap memuat perangkat. Gunakan **Pindah gardu** untuk memasang kembali perangkat yang sama. Admin dapat meninjau operasi di **Riwayat Aktivitas**.
6. Coba akun viewer dari UP3 pemilik dan akun dari UP3 lain. Viewer sendiri dapat membaca tanpa mengubah. URL detail dari akun luar cakupan menampilkan pesan perangkat tidak tersedia.

## Offline dengan dua sesi

1. Buka dua profil browser yang terpisah atau dua browser dan masuk ke akun yang berhak pada perangkat yang sama. Tunggu detail termuat di kedua sesi. Pada sesi A, pilih **Offline** di Edge/Chrome DevTools → Network.
2. Di sesi A, pilih **Pindah gardu** atau **Cabut ke gudang**. Setelah disimpan, periksa **Pending Sync**. Muat ulang saat masih offline untuk memeriksa perubahan dan antrean.
3. Aktifkan kembali jaringan sesi A. Perubahan tersinkron otomatis dan status kembali **Online**. Periksa histori dan audit untuk memastikan satu perubahan tercatat.
4. Untuk konflik, ulangi dengan sesi A offline. Ubah meter yang sama dan tunggu sinkron di sesi B sebelum menyambungkan kembali sesi A. Buka **Sync Failed**, bandingkan nilai lokal dan server, lalu pilih **Pertahankan data server** atau buat perubahan baru setelah meninjau versi terbaru.
5. `npm run test:browser` menguji respons 503 yang disimulasikan, backoff, tombol **Sinkronkan**, dan replay UUID tanpa duplikasi audit. Jalankan terhadap API lokal yang baru dimulai dengan fixture awal.
