# Infrastruktur monitoring lokal RIGATA

Registry MySQL tetap berjalan di Windows pada port 3308. Stack Docker menghubungkan simulator MQTT, EMQX, Telegraf, InfluxDB, dan Grafana. NestJS menggunakan Registry untuk cakupan akses dan membaca telemetri dari InfluxDB bila token baca tersedia. Bila kueri InfluxDB gagal, snapshot memakai telemetri simulasi lokal dengan label fallback.

## Docker Desktop

Di Windows, buka **Start → Docker Desktop** dan tunggu hingga engine aktif dalam mode Linux containers. Jika aplikasi belum terinstal, gunakan petunjuk resmi dan periksa persyaratan WSL 2 serta virtualisasi. Dari terminal proyek, verifikasi engine dan inventaris sebelum menjalankan Compose. [Panduan Docker Desktop untuk Windows](https://docs.docker.com/desktop/setup/install/windows-install/)

```powershell
docker version
docker compose version
docker info
docker ps -a
docker volume ls
```

## Jalankan dari root scRigata

```powershell
node scripts/monitoring.cjs setup
$compose = @('--context','desktop-linux','compose','--env-file','.monitoring-local/.env','-f','infra/docker-compose.yml')
docker @compose config --quiet
docker @compose up -d influxdb
node scripts/monitoring.cjs tokens
docker @compose up -d --wait influxdb registry-auth emqx telegraf grafana
```

Jika InfluxDB sedang menyelesaikan setup saat perintah `tokens` dijalankan, tunggu health endpoint di port 8086 berhasil dan jalankan ulang. Token baca digunakan Grafana dan NestJS. Token tulis digunakan Telegraf. Keduanya terbatas pada bucket `rigata`. Skrip setup memerlukan OpenSSL lokal. Atur `RIGATA_OPENSSL` jika executable berada di lokasi lain. File konfigurasi lokal, private key, dan hasil proyeksi berada di `.monitoring-local` yang diabaikan Git.

Jika CLI belum masuk PATH, tambahkan direktori Docker Desktop ke PATH terminal saat ini atau atur `RIGATA_DOCKER` ke path executable untuk skrip pengujian.

Jalankan ulang aplikasi dari root dengan konfigurasi monitoring, lalu jalankan mirror Registry di terminal lain. Tutup proses Next.js dan NestJS lama jika port sedang dipakai. MySQL native tetap berjalan.

```powershell
npm run build
node --env-file=.monitoring-local/api.env scripts/mysql-env.cjs auto
```

```powershell
node scripts/monitoring.cjs mirror
```

| Antarmuka | Host |
| --- | --- |
| Registry Next.js / NestJS | `127.0.0.1:3000` / `127.0.0.1:4000` |
| MySQL native | `127.0.0.1:3308` |
| EMQX MQTT TCP / TLS | `127.0.0.1:1883` / `127.0.0.1:8883` |
| EMQX Dashboard | `http://127.0.0.1:18083` |
| InfluxDB | `http://127.0.0.1:8086` |
| Grafana | `http://127.0.0.1:3100` |

EMQX, InfluxDB, dan Grafana memakai volume bernama milik proyek `rigata-monitoring`. Telegraf dan layanan otorisasi ada di jaringan internal. Port host yang dipublikasikan memakai loopback. Pakai user dashboard `admin` untuk EMQX/Grafana dengan kata sandi lokal masing-masing di `.monitoring-local/.env`. Grafana hanya untuk admin pengembangan. Login operator/viewer tetap di aplikasi Registry.

## Identitas dan payload simulasi

Perangkat simulator memakai Device ID sebagai username dan password yang diturunkan untuk laboratorium. Password simulator terpisah dari token perangkat saat provisioning. Mirror mengambil hanya ID dan status melalui endpoint NestJS dengan bearer key dan menjaga proyeksi berumur 15 detik. Jika mirror berhenti, broker menolak autentikasi atau publish perangkat saat proyeksi kedaluwarsa. ACL membatasi perangkat aktif ke `rigata/data/<device_id>`. Akun `rigata-telegraf` dan `rigata-consumer` hanya boleh subscribe `rigata/data/+`. MQTT TLS memakai CA lokal `.monitoring-local/tls/ca.crt` dan verifikasi hostname. [Autentikasi HTTP EMQX](https://docs.emqx.com/en/emqx/latest/guides/access-control/authn/http.html) · [Otorisasi HTTP EMQX](https://docs.emqx.com/en/emqx/latest/guides/access-control/authz/http.html)

Contoh payload di `rigata/data/RGT-7f3a9c2e`:

```json
{"voltage": 221.8, "current": 23.5}
```

| Field | Satuan | Rentang simulator |
| --- | --- | --- |
| `voltage` | volt (V) | 0–500 |
| `current` | ampere (A) | 0–2.000 |

Telegraf membaca kedua field sebagai float dan membuang sampel di luar rentang. Waktu pencatatan berasal dari penerimaan Telegraf. InfluxDB menyimpan measurement `rigata_meter` dengan tag identitas tunggal `device_id`. UP3, ULP, dan gardu diperoleh dari Registry. Payload ini khusus pengujian simulator.

## Verifikasi

Setelah mirror aktif, jalankan `node scripts/monitoring.cjs test`. Suite memeriksa MQTT TCP dan TLS, autentikasi/ACL, data InfluxDB dan Grafana, serta histori setelah restart container menggunakan volume yang sama. Suite hanya me-restart layanan monitoring yang didefinisikan oleh stack proyek. Jangan gunakan penghapusan volume untuk menguji restart.

Buka dashboard [RIGATA Telemetri MQTT Lokal](http://127.0.0.1:3100/d/rigata-mqtt) sesudah sampel masuk. Pilih meter dan periksa tegangan, arus, dan jumlah meter terlihat dalam dua menit. `node scripts/monitoring.cjs grafana-ui` menguji render grafik di Edge dan menyimpan tangkapan layar lokal. Variabel UP3/ULP tetap di aplikasi Registry karena dashboard Grafana menggunakan datasource telemetri tanpa join metadata. Alert contoh memakai ambang 250 V selama dua menit dan belum memiliki kanal notifikasi eksternal.
