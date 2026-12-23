# Rencana integrasi MySQL RIGATA

16 Desember 2026 WIB · Rancangan

Pertahankan adapter mock sebagai default untuk pengembangan lokal. Aktifkan adapter MySQL melalui pilihan konfigurasi eksplisit setelah discovery dan validasi lingkungan. Runtime MySQL berhenti saat konfigurasi invalid agar aplikasi operasional tidak diam-diam memakai data simulasi.

## Adapter dan konfigurasi

- Ubah kontrak Registry menjadi asinkron dan injeksikan via provider NestJS. Pertahankan kontrak API yang dipakai Web dan terapkan pengujian perilaku yang sama pada mock serta MySQL. Gunakan pool `mysql2/promise` dengan batas koneksi dan query berparameter.
- Pisahkan repository identitas/cakupan, lokasi, perangkat/penempatan, dan penyimpanan receipt/audit berdasarkan batas transaksi. Cakupan asal dan tujuan, versi sumber, status lokasi, dan role diperiksa di server menggunakan sesi terverifikasi. Pisahkan UP3 pemilik dari lokasi; kebijakan transfer dan visibilitas audit lintas UP3 perlu disepakati.
- Gunakan hak minimum dan akun berbeda untuk runtime, discovery, serta migrasi. Berikan credential melalui secret store/env lokal, terapkan validasi konfigurasi dan TLS dengan CA tepercaya, serta redaksi password, DSN, token, dan cookie dari log. Pertahankan respons provisioning `no-store` dan hash token bersalt.

## Transaksi dan sinkronisasi

1. Terima UUID operasi, versi entitas, dan identitas dataset persisten. Gunakan tenant atau ruang data bersama serta aktor terverifikasi untuk scope receipt. Simpan fingerprint perintah tervalidasi dalam bentuk kanonis.
2. Dalam satu transaksi, dapatkan/cek receipt dengan unique constraint. Jika cocok, berikan ulang status hasil yang aman. Jika payload berbeda, kembalikan konflik. Kunci baris perangkat dan validasi versi, cakupan sumber, status gardu tujuan dan induknya, serta akses tujuan.
3. Tutup penempatan lama dengan waktu server, buat penempatan baru, perbarui penunjuk aktif dan versi, serta ubah pemilik hanya pada transfer yang diizinkan. Pertahankan indeks unik untuk penempatan aktif sebagai jaminan tambahan. Tulis audit dan receipt sebelum commit.
4. Kembalikan hasil dan versi/cursor terbaru. Browser menyimpan hasil server dan menghapus entri antrean secara atomik. Jika permintaan timeout setelah commit atau API restart, kirim UUID yang sama. Kebijakan retensi receipt harus melampaui umur antrean yang didukung.
5. Saat versi lama terdeteksi, tampilkan nilai lokal dan server dalam cakupan pengguna. Operator dapat menerima data server atau membuat perintah baru dengan versi saat ini setelah meninjau. Untuk provisioning, simpan receipt tanpa token asli; permintaan ulang yang sudah selesai mengarah ke perangkat yang sama dan alur rotasi digunakan bila token pertama hilang.

Gunakan ID dataset yang stabil sepanjang restart normal; rotasi ID hanya saat baseline dipulihkan atau diganti sehingga antrean lama ditinjau ulang. Anggap kegagalan jaringan, 429 dan 5xx sebagai sementara, dengan backoff dan jitter. Bedakan validasi permanen, akses dicabut, konflik, dan sesi kedaluwarsa. Pertahankan antrean lokal saat API terputus dan jalankan ulang setelah sesi identitas yang sama terverifikasi. Batasi retensi dan cakupan snapshot offline serta tambahkan koordinasi lintas tab.

## Urutan migrasi dan pemulihan

1. Selesaikan discovery read-only dan susun baseline schema aktual. Periksa duplikasi penempatan aktif, enum/status, orphan, tipe ID, presisi waktu, dan konsistensi `placement_aktif_id`. Catat kebutuhan tambahan untuk versi entitas, audit, receipt, dan identitas dataset.
2. Uji konversi dan migrasi berversi pada database lokal atau staging dengan data sintetis. Tambahkan perubahan secara bertahap, validasi hasil backfill sebelum memberlakukan constraint, lalu uji rollback aplikasi dengan schema kompatibel. Jadwalkan setiap perubahan Hostinger sebagai pekerjaan terpisah setelah persetujuan.
3. Sebelum cutover mendatang, siapkan backup dan latih pemulihan di lingkungan terpisah. Uji perpindahan bersamaan, penolakan gardu lintas scope, kegagalan antara penutupan dan pembukaan penempatan, respons commit hilang, API restart, serta snapshot usang.
4. Jika koneksi putus di tengah transaksi, rollback pekerjaan yang belum commit dan ulangi perintah dengan UUID yang sama setelah koneksi pulih. Jika hasil commit belum diketahui, baca receipt sebelum mencoba ulang. Setelah pemulihan database dari backup, rotasi generasi dataset bila histori berubah, cocokkan audit/receipt dengan titik pemulihan, dan tinjau antrean yang berdampak sebelum replay.

Aktivasi MySQL bergantung pada pemetaan schema nyata, autentikasi terverifikasi, hasil uji isolasi/konkurensi, dan latihan pemulihan. Telemetri tetap simulasi selama tahap Registry ini.
