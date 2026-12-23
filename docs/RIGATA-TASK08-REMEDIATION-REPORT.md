# RIGATA Task 08 · Laporan remediasi

16 Desember 2026 WIB · Lingkungan lokal

| Temuan Task 07 | Status | Bukti |
| --- | --- | --- |
| SEC-01, autentikasi fixture | PASS | Login email/password, cookie aman, expiry dan logout diverifikasi pada MySQL fixture. Akun nonaktif ditolak dan suite menguji tiga peran dengan lima UP3. |
| SEC-04, retensi offline | PASS | Edge menguji reload offline, batas penyimpanan, expiry, preservasi antrean, sinkron dan konflik dua sesi. |
| DATA-04, atribusi lokasi | PASS | Uji interval UTC lintas gardu, ULP dan UP3. Adapter memakai snapshot Registry yang sudah disaring dan tidak mengubah InfluxDB lama. |
| DATA-05, deduplikasi MQTT | PASS | Pipeline Docker menguji TCP/TLS, retry sebelum dan sesudah restart, broker reconnect, serta dua event berbeda dengan nilai dan waktu sumber sama. |

Build produksi lulus. Suite API mock menghasilkan 9 PASS dan 1 skip khusus MySQL. Suite MySQL menghasilkan 10 PASS. Suite monitoring menghasilkan 3 PASS. Edge menjalankan 9 kelompok skenario dan seluruhnya lulus. Uji browser ulang memakai schema fixture baru yang terpisah. Pemeriksaan live MySQL mencatat 226 perangkat, sesi bertanda tangan dan telemetri MQTT.

Schema sesi ditambahkan secara aditif. Inisialisasi password fixture hanya mengisi akun yang sebelumnya masih memiliki penanda tanpa password. Pengujian tidak mereset dataset dan tidak menulis ulang histori. Worker dedup memakai volume baru dan measurement aditif.

Batas yang masih berlaku mencakup rate limit per proses, revokasi offline yang baru dapat diketahui setelah koneksi kembali atau lease berakhir, dan keterbatasan buffer MQTT sebelum penyerahan ke ledger. Temuan Task 07 di luar empat fokus tetap mengikuti status audit sebelumnya. Task ini tidak menetapkan kontrak firmware atau kesiapan produksi.

- [Autentikasi](RIGATA-AUTHENTICATION-REPORT.md)
- [Retensi offline](RIGATA-OFFLINE-RETENTION-REPORT.md)
- [Telemetri historis](RIGATA-HISTORICAL-TELEMETRY-REPORT.md)
- [Deduplikasi MQTT](RIGATA-MQTT-DEDUP-REPORT.md)
