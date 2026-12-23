# Laporan persistensi MySQL lokal RIGATA

16 Desember 2026 WIB · Windows · MySQL 8.4.3 · Edge headless

Registry lokal sekarang memakai MySQL di `127.0.0.1:3308`. Docker Desktop tidak ditemukan. Pengujian memakai binary MySQL yang sudah terpasang, direktori data persisten khusus RIGATA, dan schema terpisah untuk pengujian. Compose MySQL 8.4 tersedia untuk lingkungan yang memiliki Docker. Pengujian dilakukan pada instance native.

## Implementasi

- Schema InnoDB meliputi `up3`, `ulp`, `gardu`, `devices`, `placements`, `users`, `user_up3`, `audit_logs`, `sync_operations`, sesi demo, dan metadata generasi. Relasi penempatan memakai `placements.device_pk → devices.id`. Identitas publik perangkat tetap pada `devices.device_id`. Indeks unik generated membatasi satu penempatan aktif.
- Adapter mock dan MySQL memakai aturan Registry yang sama. Adapter MySQL membaca snapshot konsisten dan menulis perubahan relasional dalam transaksi. Untuk skala lokal ini, penulisan Registry diserialisasi dengan penguncian baris metadata. Histori, versi, audit, dan receipt dikomit bersama. [Dokumentasi locking reads MySQL](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)
- Token provisioning dikembalikan sekali. Hanya hash scrypt bersalt yang disimpan. Kode login demo diverifikasi oleh API, dan MySQL menyimpan hash kunci sesi dengan masa berlaku. IndexedDB tetap menyimpan snapshot dan antrean per profil, tanpa token perangkat.
- Seed pertama membuat 5 UP3, 15 ULP, 75 gardu, 226 perangkat, dan 12 akun. Seed ulang mempertahankan generasi serta perubahan yang sudah tersimpan. Master yang dinonaktifkan tetap tercatat sesuai aturan Registry.

## Hasil

| Skenario | Hasil |
| --- | --- |
| Build produksi Next.js, NestJS, dan paket bersama | PASS |
| Suite mock dan unit Registry | PASS |
| `npm run test:mysql` | PASS · 6 tes, terdiri dari 3 unit dan 3 integrasi HTTP. |
| Master UP3, ULP, gardu, dan akun | PASS · dibuat, dibaca, diperbarui, dan dinonaktifkan. |
| Autentikasi demo, provisioning, penyimpanan hash token, dan isolasi lima UP3 | PASS |
| Perpindahan, konflik versi, riwayat, pencabutan ke gudang, pemasangan kembali, dan audit | PASS |
| Indeks unik penempatan aktif | PASS · MySQL menolak penempatan aktif kedua untuk perangkat yang sama. |
| Browser MySQL, dua konteks Edge | PASS · 8 kelompok skenario, termasuk reload offline, Pending Sync, sinkron otomatis, retry, konflik dua sesi, dan replay tanpa audit ganda. |
| Stop dan start MySQL | PASS · API mengembalikan 503 saat MySQL berhenti. Setelah tersambung kembali, seed ulang mempertahankan data. |
| Restart proses NestJS dan MySQL, lalu replay UUID | PASS · Device ID, versi, generasi, histori, audit, dan receipt tetap ada. Pengiriman dengan UUID sama sukses tanpa duplikasi. UUID baru dengan versi usang menghasilkan 409. |

Runtime aplikasi dan pengujian menggunakan alamat loopback. Integrasi ini tidak memakai Hostinger, VPS, atau database eksternal. Telemetri tetap simulasi. [Panduan menjalankan MySQL lokal](RIGATA-LOCAL-MYSQL.md)
