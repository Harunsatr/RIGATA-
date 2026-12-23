# Deduplikasi MQTT RIGATA Task 08

**PASS.** Simulator menambahkan `event_id` dan `measured_at_ms` berupa waktu pengukuran sejak Unix epoch dalam milidetik UTC. Event ID dibuat sekali per pengukuran dan dipakai kembali pada retry. Payload ini khusus simulator.

EMQX dan Telegraf tetap menangani transport dan parsing. Telegraf meneruskan batch ke worker internal yang mencatat `(device_id,event_id)` dan data kejadian dalam ledger SQLite pada volume persisten. Worker mengirim event yang belum dikonfirmasi ke measurement `rigata_meter_event`. ID event dan waktu asli adalah field. `device_id` adalah satu-satunya tag. Dua event di milidetik sama mendapat slot nanodetik berbeda dalam milidetik tersebut. Replay setelah respons InfluxDB hilang menulis kembali ke kunci titik yang sama. Measurement lama tetap dibaca dan tidak ditulis ulang. [Identitas titik InfluxDB](https://docs.influxdata.com/influxdb/v2/write-data/best-practices/duplicate-points/)

Worker menerima sampel berusia maksimal tujuh hari, dengan toleransi dua menit ke depan. Receipt terkirim dipertahankan 31 hari. Outbox belum terkirim tidak ikut dihapus dan memiliki batas 200.000 event. Saat penuh, worker meminta retry. Batas sampel dan buffer Telegraf tetap membatasi durasi gangguan yang dapat ditoleransi sebelum suatu event tercatat pada ledger.

Tes unit membuktikan retry setelah kegagalan respons, reopen SQLite, konflik payload, dan dua event identik yang sah. Suite Docker membuktikan publish TCP/TLS, ACL, InfluxDB dan Grafana, broker reconnect, pengiriman ulang sebelum/sesudah restart worker, serta dua event sah dengan nilai dan waktu yang sama. Volume dan histori tetap tersedia.
