# RIGATA Task 11 — Verifikasi Modul

Tes HTTP memublikasikan data untuk masing-masing modul dan membaca kembali versi dan perangkat dengan akun yang berhak. Browser membuka setiap halaman pada kedua viewport serta memeriksa nama dan isi kedua template yang dibuat UI.

| Modul | CSV/JSON | Publikasi dan versi |
| --- | --- | --- |
| Monitor | PASS | PASS |
| Settings | PASS | PASS |
| WiFi | PASS | PASS |
| Grafik | PASS | PASS |
| Data Log | PASS | PASS |
| Notifikasi | PASS | PASS |
| Kalibrasi | PASS | PASS |
| OTA | PASS | PASS |

- **PASS — Isolasi.** Uji HTTP memeriksa role UID/UP3 dan permintaan lintas UP3. UP3 asing dan perangkat milik UP3 lain ditolak. Tujuh publikasi modul lain berlangsung setelah Monitor dan tidak menaikkan versi Monitor.
- **PASS — Identitas dan validasi.** Fixture menguji normalisasi timestamp ke UTC, penolakan kolom luar template, angka yang tidak valid, kredensial WiFi sebagai kolom, serta duplikasi perangkat dan waktu dalam unggahan. Versi yang sudah dipublikasikan tetap bisa dibaca dari riwayat.
- **PASS — Preview dan status di browser.** Alur Monitor menguji preview draf, Pending Sync, reload, retry 503, Sync Failed karena versi basi dan publikasi setelah konfirmasi. Tujuh modul lain menggunakan komponen preview dan antrean yang sama. Jalur publikasi backend diuji pada semua modul.
- **PASS — Perbaikan template.** Setiap modul kini menyediakan draf JSON di samping CSV. Draf JSON memuat kolom modul dan contoh identitas perangkat dari UP3 yang dipilih jika tersedia. Nilai pengukuran perlu diisi pengguna.

XLSX tidak menjadi kebutuhan Task 11. Seluruh template tetap draft. Kecocokan dengan schema lapangan menunggu database sumber aktual.
