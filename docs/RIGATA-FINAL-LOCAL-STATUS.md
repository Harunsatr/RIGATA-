# RIGATA Task 11 — Status Lokal

- Frontend [RIGATA](http://127.0.0.1:3000), [health API](http://127.0.0.1:4000/health), dan MySQL native `127.0.0.1:3308`.
- [Dashboard Grafana lokal](http://127.0.0.1:3100/d/rigata-mqtt) menampilkan grafik dari InfluxDB. Pipeline TCP/TLS, akses MQTT, deduplikasi, dan histori setelah restart lulus. Bukti render tersedia di `.monitoring-local/grafana-dashboard.png`.
- Schema verifikasi terpisah dibuat di instance lokal dan dipertahankan. Browser memakai adapter mock agar tes mutasi tidak menulis ke Registry aplikasi.
- `include.db` aktual dan screenshot lapangan belum tersedia. Fixture SQLite dan placeholder tetap dipakai.
- Tidak ada deployment, koneksi Hostinger/VPS/database eksternal, reset data, atau penghapusan volume Docker.
