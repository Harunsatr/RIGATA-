# Pemeriksaan MySQL Hostinger

16 Desember 2026 WIB · **Terblokir karena konfigurasi koneksi belum tersedia**

Pemeriksaan nama variabel di proses lokal serta scope User dan Machine Windows tidak menemukan konfigurasi MySQL/Hostinger yang dapat dipakai. Pencarian file konfigurasi di workspace proyek tidak menemukan file environment database. CLI inspeksi mengembalikan status `unconfigured`. Pemeriksaan berhenti sebelum koneksi atau SQL dikirim ke Hostinger.

Nama database aktual, versi, tabel, kolom, indeks, foreign key, dan keberadaan data **belum diketahui**. Status ini berlaku juga untuk kecocokan skema Hostinger terhadap dokumen referensi.

## Konfigurasi dan akses yang diperlukan

- Sediakan `MYSQL_URL` atau konfigurasi host, port, nama database, dan akun MySQL melalui environment lokal. Perintah saat ini menerima `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, serta alias `DB_*` seperti didokumentasikan dalam template infra. Simpan nilai rahasia di penyimpan rahasia atau file environment lokal yang dikecualikan dari repositori.
- Gunakan akun khusus discovery dengan hak baca terbatas pada database target. Pastikan endpoint MySQL memang diizinkan oleh Hostinger untuk asal koneksi yang disetujui dan sediakan CA tepercaya bila dibutuhkan. Simpan nilai credential di konfigurasi lokal yang disetujui.
- Inspector yang ada membaca kolom dalam transaksi read-only. Kolom `COLUMN_KEY` hanya ringkasan. Untuk pemeriksaan berikutnya, tambahkan inspeksi database/versi, tabel, indeks lengkap dan FK sebelum membuat kesimpulan pembandingan.

## Cakupan inspeksi berikutnya

| Informasi | Pemeriksaan read-only |
| --- | --- |
| Database dan versi | Ambil `DATABASE()` dan `VERSION()` setelah koneksi TLS berhasil. |
| Tabel dan kolom | Baca `information_schema.TABLES` dan `COLUMNS` untuk nama, tipe, nullability, default, ekspresi generated, engine, dan collation di schema terpilih. |
| Indeks dan foreign key | Baca `STATISTICS`, `KEY_COLUMN_USAGE`, dan `REFERENTIAL_CONSTRAINTS` untuk urutan kolom, uniqueness, target FK, serta aturan update/delete. |
| Keberadaan data | Pada tabel dasar Registry yang benar-benar ada dan dapat dibaca, gunakan pemeriksaan keberadaan satu baris. Catat kosong, berisi, atau tidak dapat diverifikasi per tabel. |
| Paritas | Bandingkan metadata aktual dengan dokumen dan catat perbedaan, termasuk hasil yang terbatas karena izin akun. |

## Acuan pembandingan

Dokumen referensi mendefinisikan tabel `up3`, `ulp`, `gardu`, `users`, `user_up3`, `devices`, dan `placements`. Periksa hierarki lokasi, PK gabungan pada `user_up3`, identitas publik unik `devices.device_id`, FK pemilik, dan relasi `devices.placement_aktif_id` serta `placements.device_pk`. Periksa kolom generated `placements.device_aktif` dengan indeks unik dan rangkaian query lokasi terkini dalam `v_device_sekarang` jika view tersedia. Pakai `device_pk` sebagai FK penempatan sesuai DDL di dokumen; identitas publik `device_id` tetap menjadi kunci telemetri.

Referensi: [Skema Database RIGATA Multi-UP3.docx](../Refrence/Skema%20Database%20RIGATA%20Multi-UP3.docx) · [Template konfigurasi](../infra/README.md)
