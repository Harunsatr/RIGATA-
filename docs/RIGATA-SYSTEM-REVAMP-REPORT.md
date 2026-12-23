# RIGATA System Revamp

## Menjalankan lokal

Gunakan Node.js 24 untuk dukungan SQLite bawaan. Jalankan dari root `scRigata`. Jika MySQL native belum aktif, gunakan `./scripts/mysql-native.ps1 -Action start` untuk menjalankan instance lokal yang sudah ada di port 3308. Jalankan `npm run build`, `npm run db:init`, lalu `npm run start:mysql`. Buka [RIGATA lokal](http://127.0.0.1:3000). API tersedia di [health check](http://127.0.0.1:4000/health). Untuk simulasi tanpa MySQL, jalankan `$env:RIGATA_STORAGE='mock'; npm start` setelah build. Adapter mock menyimpan versi dan permohonan registrasi dalam memori selama API berjalan.

Schema lokal menambahkan peran Developer, UID, dan UP3 pada enum akun, serta tabel `revamp_state` untuk versi modul, receipt idempotensi, status sumber SQLite dan permohonan registrasi. Registry, audit lama, akun, dan histori penempatan tetap memakai tabel yang sudah ada. Pengujian MySQL menggunakan schema lokal terpisah. Adapter live telemetry dan konfigurasi EMQX, Telegraf, InfluxDB, serta Grafana tetap dipakai melalui jalur yang sudah ada.

## Akun dan cakupan

| Peran | Akses |
| --- | --- |
| Developer | Menu **Sumber include.db**, pemeriksaan struktur, sampel, pemetaan, aktivasi dan pemulihan versi. |
| Admin | Semua UP3, progres, pembacaan Monitor terbaru, manajemen akun, cakupan UID dan persetujuan UP3. |
| UID | Registry, modul, grafik dan progres read-only dalam daftar UP3 yang ditugaskan. Daftar tersebut menjadi definisi zona pada implementasi ini. |
| UP3 | Registry dan monitoring milik UP3 sendiri, preview dan publikasi unggahan seluruh modul untuk UP3 tersebut. |

Masuk memakai akun Admin lokal yang sudah dikonfigurasi. Di **Manajemen Pengguna**, buat akun Developer atau UID, simpan, lalu gunakan **Atur password**. Pilih cakupan UP3 untuk UID. Akun Developer dapat melihat daftar UP3 sebagai tujuan pemetaan. Developer tidak memperoleh akses Registry global melalui akun tersebut.

Untuk mendaftar sebagai UP3, buka **Daftar akun UP3**, masukkan kode resmi dari Admin, lalu minta Admin menyetujui permohonan di **Manajemen Pengguna**. Password registrasi hanya disimpan sebagai hash sampai persetujuan. Akun lama Operator dan Viewer tetap kompatibel dengan alur Registry semula. Dataset simulasi awal tetap mencakup 5 UP3, 15 ULP, 75 gardu, dan 226 perangkat.

## Modul dan sinkronisasi

Monitor, Settings, WiFi, Grafik, Data Log, Notifikasi, Kalibrasi dan OTA tersedia melalui menu **Modul UP3**. Setiap halaman memiliki template CSV draft, unggahan CSV atau array JSON, preview, status antrean, dan daftar versi. Template memakai `device_id` permanen dan `timestamp` ISO 8601 dengan zona waktu. Cakupan UP3 ditentukan di server berdasarkan akun dan kepemilikan perangkat. Batas simulasi per unggahan adalah 250 baris dan 512 KiB. XLSX belum didukung.

Monitor menampilkan 20 parameter draft, termasuk tegangan L-N dan L-L, lima terminal, arus, frekuensi, faktor daya, daya, tiga jenis energi, dua jenis THD, suhu, kelembapan, alarm, dan unbalance. Grafik memakai seri angka dan waktu pengukuran. WiFi memakai status dan RSSI draft. Kalibrasi memakai parameter dan angka draft. OTA merekam versi firmware dan status. Jangan masukkan password, token, atau kredensial jaringan ke dalam berkas modul.

Setiap unggahan valid membuat versi pada pasangan UP3 dan modul yang bersangkutan. Tampilan terkini menggabungkan catatan berdasarkan perangkat dan timestamp, dengan catatan terbaru untuk identitas yang sama. Versi lama tetap bisa dibuka melalui riwayat. Ketika sumber SQLite berganti, versi aliran terdampak ikut maju agar draf lama harus ditinjau kembali. Progres dashboard berasal dari data yang telah dipublikasikan dan memperlihatkan pembacaan Monitor terakhir. Bila modul belum memiliki bacaan, Monitor dan Grafik dapat menampilkan telemetri Registry yang sudah tersedia, termasuk fallback simulasi.

Untuk mencoba mode offline, buka modul ketika online agar versi dasarnya tersimpan. Putuskan koneksi, pilih file, lihat preview, lalu pilih **Simpan ke antrean**. Draf terantre terlihat sebagai **Pending Sync** setelah reload dengan sesi offline yang masih berlaku. Setelah koneksi pulih, antrean mengirim ulang dengan kunci yang sama. Respons sementara seperti HTTP 503 dicoba ulang. Konflik tampil sebagai **Sync Failed** dan memerlukan **Tinjau ulang** lalu konfirmasi versi server. Antrean IndexedDB menyimpan baris draft, kunci, versi, dan pemilik profil, dengan batas 16 item. Isi unggahan bersifat data lokal di browser sehingga gunakan profil browser yang sesuai. File SQLite tidak ikut antrean browser.

## Sumber include.db

1. Masuk sebagai Developer dan buka **Sumber include.db**.
2. Unggah file bernama `include.db` hingga 6 MiB. Backend memeriksa signature SQLite 3, menjalankan `integrity_check`, dan membaca struktur tabel biasa dalam mode read-only. Format lain menghasilkan pesan penolakan.
3. Pilih tabel, lihat daftar kolom dan hingga sepuluh baris sampel. Tentukan UP3, modul, dan pasangan kolom. Kolom perangkat dan waktu wajib dipetakan. Pilih tabel yang barisnya sesuai dengan UP3 tujuan.
4. Pilih **Validasi dan aktifkan**. Backend memeriksa tipe, batas baris, dan kepemilikan perangkat sebelum publikasi seluruh pemetaan dalam satu transaksi MySQL. Kegagalan mempertahankan sumber aktif sebelumnya.
5. Untuk rollback, pilih sumber yang pernah aktif dan tekan **Pulihkan versi ini**. Pergantian sumber tercatat dan mempertahankan riwayat versi serta unggahan manual.

File SQLite disimpan privat dalam `.include-local`, di luar pohon aset web dan dikecualikan dari Git. Versi sumber diidentifikasi dengan checksum isi. Unggahan ulang berkas identik menggunakan versi yang sama. Pemetaan versi yang pernah aktif dikunci. Gunakan backup lokal MySQL bersama direktori privat ini jika perlu memulihkan lingkungan. Metadata sumber persisten di MySQL, sedangkan isi SQLite tetap berada di file aslinya. Penyimpanan JSON transaksional di MySQL ditujukan untuk volume prototipe lokal. Impor besar, retensi jangka panjang, dan normalisasi tabel perlu dievaluasi setelah schema sumber tersedia.

## Verifikasi dan batas hasil

| Pengujian | Hasil |
| --- | --- |
| `npm run build` | PASS · kompilasi TypeScript, API NestJS, dan build produksi Next.js. |
| `npm test` | PASS · 12 lulus dalam mode mock. Satu tes khusus MySQL dilewati di mode ini. |
| `npm run test:mysql` | PASS · 13 lulus pada schema verifikasi localhost. Pengujian mencakup persetujuan UP3, isolasi, delapan unggahan independen, konflik, dan receipt setelah API restart. |
| `npm run test:monitoring` | PASS · 3 tes untuk akses MQTT simulasi dan outbox. |
| `npm run test:browser` | PASS · regresi Registry, PWA, offline, retry 503, konflik, idempotensi, provisioning, serta akses viewer. |
| `npm run test:browser:revamp` | PASS · sesi Edge terpisah pada desktop 1440 px dan mobile 390 px. Draf bertahan setelah reload, 503 dicoba ulang, perubahan dari sesi kedua memicu konflik, dan publikasi berhasil setelah konfirmasi versi. |
| `npm run db:init` | PASS · migrasi aditif berhasil pada database lokal aplikasi dengan histori dan versi yang dipertahankan. |

File `include.db` aktual serta screenshot acuan Monitor belum tersedia pada permintaan ini. Tampilan Monitor menggunakan desain Industrial Glass dengan palet PLN yang sudah ada. Uji fixture SQLite mencakup signature yang keliru, database rusak, introspeksi, sampel, pemetaan, aktivasi, rollback, serta konflik setelah pergantian sumber. Kompatibilitas schema aktual, satuan meter lapangan dan detail teknis konfigurasi, kalibrasi, serta OTA masih perlu dikonfirmasi dari artefak asli. Tidak ada kode dari berkas unggahan yang dieksekusi.

Tidak ada akses ke Hostinger, VPS, database eksternal, atau deployment. Stack monitoring langsung belum diuji ulang dari broker hingga Grafana dalam revamp ini. Suite unit monitoring lokal digunakan untuk pemeriksaan regresi ACL dan antrean.
