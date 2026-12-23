# Retensi offline RIGATA Task 08

Snapshot offline ditandatangani dengan ECDSA P-256 menggunakan kunci server. Bundle browser memuat kunci publik yang dipin. Tanda tangan mencakup seluruh snapshot beserta expiry, sehingga perubahan role, cakupan, atau masa berlaku di IndexedDB menyebabkan snapshot ditolak oleh aplikasi. Lease offline berlaku paling lama sampai sesi server berakhir. Snapshot dari build lama tanpa tanda tangan berhenti tersedia secara offline hingga login online.

| Variabel | Default |
| --- | --- |
| `RIGATA_OFFLINE_MINUTES` | 60 menit, maksimum 480 |
| `NEXT_PUBLIC_RIGATA_SNAPSHOT_MS` | 1 jam |
| `NEXT_PUBLIC_RIGATA_OFFLINE_BYTES` | 8 MiB untuk snapshot dan antrean |
| `NEXT_PUBLIC_RIGATA_SHELL_MS` | 7 hari |
| `NEXT_PUBLIC_RIGATA_SHELL_BYTES` | 16 MiB untuk shell |

Build ulang setelah mengubah variabel NEXT_PUBLIC. Snapshot dibersihkan saat startup dan secara berkala. Shell menggunakan masa berlaku dan batas ukuran terpisah. Indikator data offline memberi peringatan mulai 80%. Apabila penyimpanan penuh, mutasi baru ditolak dan antrean sebelumnya tetap utuh. Antrean dihapus setelah server mengonfirmasi dan snapshot terbaru berhasil diproses dalam transaksi lokal, atau setelah pengguna secara eksplisit membuang perubahan gagal/konflik.

Jika akses kedaluwarsa, sambungkan jaringan, masuk lagi sebagai akun yang sama, lalu sinkronkan dan tinjau konflik. Logout menghapus snapshot dan mempertahankan antrean. Hindari menghapus data situs apabila masih ada antrean. Browser dan perangkat bersama tetap memerlukan perlindungan profil sistem. Lease offline tidak dapat menerima revokasi hingga koneksi pulih atau lease berakhir. IndexedDB tidak dienkripsi oleh aplikasi.
