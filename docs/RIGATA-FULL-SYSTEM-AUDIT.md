# Audit sistem RIGATA Multi-UP3

16 Desember 2026 WIB · Lokal · Audit selesai dengan temuan terbuka

Fungsi operasional yang diuji lulus pada lima UP3, MQTT broker, persistensi SQL dan InfluxDB, Grafana, serta offline sync. Rilis operasional masih memerlukan penutupan temuan identitas dan sesi, perlindungan snapshot offline, kebijakan histori lintas UP3, dan deduplikasi telemetri.

## Lingkup dan integritas pengujian

- Audit membaca konfigurasi Next.js, NestJS, MySQL, EMQX, Telegraf, InfluxDB, Grafana, dan Compose. Build produksi Next.js memakai salinan source terisolasi dari listener aktif. Shared package dan API juga berhasil dikompilasi.
- Integrasi dan browser menulis pada MySQL audit terpisah di loopback port 3311. Frontend fixture memakai 3107, API 4107. MySQL native 3308, dataset Registry, dan histori InfluxDB tidak diubah. Bukti stop/start berasal dari container yang sama dengan volume yang sama.
- Docker Linux lokal menjalankan image yang dipin. Container dan volume lama tidak dihapus. Tidak ada perubahan source aplikasi, aturan keamanan, credential produksi, atau deployment. Artefak fixture yang diabaikan Git disimpan lokal. Container fixture ditinggalkan terhenti untuk keterlacakan.

## Hasil lintas sistem

| ID | Risiko | Komponen dan status | Bukti | Dampak | Rekomendasi |
| --- | --- | --- | --- | --- | --- |
| SYS-01 | High | Build, API, dan browser · **PASS** | Build Next.js produksi, NestJS, dan shared lulus. Suite API fixture menghasilkan 8 PASS, termasuk unit dan integrasi MySQL. Suite unit MQTT menghasilkan 2 PASS. Delapan kelompok test Edge lulus. Health Registry native merespons ketika stack monitoring dihentikan. | Alur utama dapat diulang tanpa menjadikan monitoring syarat hidup bagi Registry. | Otomatiskan build dan suite fixture sebagai gate perubahan. |
| SYS-02 | High | Offline, sesi, dan replay · **PASS** | Edge memverifikasi dua konteks, reload offline, Pending Sync, respons 503 dan retry, perubahan lokal, serta konflik saat sesi kedua mengubah meter. Dalam uji fixture tambahan, API benar-benar dimulai ulang saat antrean pending. Setelah reconnect, replay key tidak menambah audit atau penempatan aktif. | Mutasi berbasis versi tidak menimpa versi server secara diam-diam pada skenario yang diuji. | Tambah uji konkurensi lintas tab dan timeout setelah commit dengan storage failure di browser. |
| SYS-03 | High | Docker, volume, dan histori · **PASS** | EMQX, Telegraf, InfluxDB, Grafana, dan bridge auth dihentikan serta dimulai kembali. Volume tetap sama. Enam nilai field historis pada jendela tetap menghasilkan hash yang identik sebelum dan sesudah. Native MySQL tetap sehat dan statistik inventaris tidak berubah. | Restart yang diuji mempertahankan histori. | Latih restore backup dan ukur target pemulihan pada lingkungan terpisah. |
| SYS-04 | Medium | Docker readiness, log, dan resource · **FAIL** | Lima layanan memakai image versi tetap dan restart `unless-stopped`. Inspect tidak menemukan healthcheck eksplisit pada lima container. Telegraf sempat restart karena broker belum siap. Capture sumber daya saat audit sekitar 13–235 MiB RAM per layanan pada engine dengan 7,36 GiB RAM. | Status container berjalan belum menjamin kesiapan ingest. Ketergantungan startup bisa membuat jeda monitoring. | Tambahkan readiness/liveness probe, startup dependency berbasis kesehatan, kurva backoff, alert ingest, dan batas resource setelah pengukuran. |
| SYS-05 | Medium | Jaringan Docker dan binding host · **PASS** | Compose dan inspect memverifikasi jaringan pipeline internal serta binding host `127.0.0.1` pada 1883, 8883, 18083, 8086, dan 3100. Worker auth dan Telegraf tidak memublikasikan port host. RIGATA Next.js, NestJS, dan MySQL native mendengarkan pada loopback 3000, 4000, dan 3308. | Akses yang ditinjau tetap terbatas pada host lokal. | Pertahankan binding eksplisit dan pantau inventaris socket sebelum rilis. |
| SYS-06 | Medium | Listener Windows tambahan · **NOT TESTED** | Ada proses Node lain yang mendengarkan wildcard pada port 3000. Pemeriksaan command line yang terbatas tidak mengaitkannya ke RIGATA. Listener RIGATA sendiri teramati pada `127.0.0.1:3000`. Akses dari jaringan eksternal tidak diuji. | Listener tambahan meningkatkan ambiguitas inventaris host dan perlu ditelusuri pemiliknya. | Identifikasi pemilik layanan secara terpisah serta konfirmasi batas jaringan sebelum lingkungan dianggap terisolasi. |

Rincian kontrol dan temuan ada di [audit keamanan](RIGATA-SECURITY-AUDIT.md), [audit data](RIGATA-DATA-CONSISTENCY-AUDIT.md), dan [evaluasi kesiapan produksi](RIGATA-PRODUCTION-READINESS.md).
