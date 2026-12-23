# Laporan pengujian monitoring MQTT RIGATA

16 Desember 2026 WIB · Windows · **Pipeline Docker lulus**

Docker Desktop 4.96.0, Docker Engine 29.9.1, dan Compose 5.6.0 diverifikasi pada konteks `desktop-linux`. Engine melaporkan 16 CPU logis dan sekitar 7,4 GiB RAM. Host memiliki sekitar 141 GiB ruang kosong di D:. Sebelum startup, port 1883, 8883, 18083, 8086, dan 3100 tidak dipakai. Inventaris awal mencatat container `nova-n8n` dan lima volume yang sudah ada. Compose menggunakan proyek `rigata-monitoring` dan volume sendiri.

| Area | Hasil |
| --- | --- |
| Build Next.js, NestJS, dan paket bersama | PASS |
| Unit dan HTTP Registry dengan mock | PASS · 7 lulus, 1 tes khusus MySQL dilewati. |
| Regresi browser Registry dengan mock | PASS · 8 kelompok skenario, termasuk offline, dua sesi, konflik, retry, RBAC, dan idempotensi. |
| Unit layanan auth/ACL MQTT | PASS · 2 lulus. Perangkat aktif, perangkat tidak terdaftar/nonaktif, publish ke topik lain, akun baca, proyeksi kedaluwarsa, dan penolakan saat proyeksi hilang diperiksa pada aturan lokal. |
| Adapter InfluxDB NestJS | PASS pada tes kontrak · hanya Device ID dalam cakupan Registry yang masuk kueri/hasil. Respons 503 memicu fallback simulasi. |
| Sertifikat dan listener MQTT | PASS · OpenSSL memverifikasi hostname `emqx` dan loopback. MQTT 5 QoS 1 berhasil melalui listener TCP dan TLS. |
| Autentikasi dan ACL pada broker | PASS · perangkat tidak dikenal, perangkat nonaktif, kata sandi salah, publish ke topik meter lain, dan publish oleh consumer ditolak. Consumer yang berwenang menerima sampel. |
| Telegraf ke InfluxDB | PASS · kedua pembacaan simulator masuk ke bucket `rigata`. Sampel di luar rentang dan publish yang ditolak tidak menghasilkan data. |
| Grafana | PASS · dashboard terprovisi dan datasource mengembalikan sampel yang sama dari InfluxDB. Edge memverifikasi panel dan grafik yang terlihat. Alert contoh ditemukan melalui API provisioning. |
| Restart container | PASS · EMQX, Telegraf, InfluxDB, dan Grafana dimulai ulang tanpa menghapus volume. Data lama tetap terbaca melalui InfluxDB dan Grafana, serta broker kembali menerima publish TLS. |
| Registry dan MySQL native | PASS · proxy dan health API tetap merespons setelah restart stack. Snapshot read-only memuat 226 perangkat, menggabungkan telemetri MQTT, dan mempertahankan cakupan viewer. MySQL native masih mendengarkan di port 3308 pada proses yang sama. |
| Tag InfluxDB | PASS · inspeksi measurement memastikan tag perangkat hanya `device_id`. |

Percobaan publish pertama gagal karena Mosquitto 2.0.21 tidak mendukung opsi timeout publish yang dipakai skrip. Opsi itu diganti dengan timeout proses dan suite dijalankan ulang hingga lulus. Pengujian aplikasi dan monitoring tidak membuat, memindahkan, atau menghapus database native maupun volume Docker yang sudah ada.

Untuk mengulang pengujian gunakan `node scripts/monitoring.cjs test` setelah mirror Registry dan stack aktif. [Panduan infrastruktur lokal](RIGATA-LOCAL-INFRASTRUCTURE.md)
