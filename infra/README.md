# Template integrasi lokal

Registry mendukung MySQL lokal dan adapter mock dalam memori. Telemetri menggunakan generator terpisah.

## MySQL

Lihat [panduan MySQL lokal](../docs/RIGATA-LOCAL-MYSQL.md) dan [schema InnoDB](mysql/schema.sql). Adapter runtime hanya menerima koneksi loopback numerik.

## Telemetri

Generator saat ini mengembalikan sampel tegangan dan arus per `device_id`. Adapter InfluxDB lanjutan dapat memakai kontrak pembacaan ini dan mengembalikan sampel untuk perangkat yang sudah lolos pemeriksaan akses Registry. Topik MQTT menggunakan `rigata/data/<device_id>` dan tag identitas telemetri menggunakan `device_id`. Lokasi berasal dari periode penempatan Registry.
