# Lokasi historis telemetri RIGATA Task 08

**PASS.** Resolver membuat indeks interval per perangkat dari satu snapshot MySQL yang telah dibatasi oleh hak akses. Tiap titik memakai pencarian biner dengan aturan `mulai <= T < selesai`, dengan akhir terbuka untuk penempatan aktif. Resolusi mengikuti gardu, ULP, dan UP3. Penempatan dan pengukuran dibandingkan sebagai UTC. Grafik menampilkan lokasi titik yang dipilih.

Admin melihat titik di luar penempatan dengan lokasi kosong. Operator/viewer memerlukan perangkat dalam cakupan pemilik saat ini dan interval lokasi dalam cakupan fisik yang diberikan server. Setelah transfer, pemilik baru tidak melihat pengukuran dari interval fisik UP3 lama. Kebijakan konservatif ini juga menyembunyikan titik tanpa penempatan bagi nonadmin. Grafana tetap khusus admin dan menyajikan seri berdasarkan Device ID.

Tes mencakup pengukuran sebelum perpindahan, batas tepat perpindahan gardu dan ULP, transfer lintas UP3, serta input UTC dan WIB yang mewakili instan yang sama. Query adapter dan hasil diperiksa terhadap cakupan. Snapshot MySQL lokal mengembalikan telemetri MQTT dari InfluxDB. Data historis tidak ditulis ulang. Nama lokasi mengikuti master data yang tersedia saat ini.
