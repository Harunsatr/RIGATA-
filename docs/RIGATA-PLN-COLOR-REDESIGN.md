# RIGATA Task 10 · Palet PLN

Palet diterapkan pada light theme RIGATA yang sudah ada. Sembilan nilai referensi dipusatkan di `apps/web/app/industrial.css`. Turunan warna dibuat dari token tersebut untuk menjaga kontras pada teks, panel dan status.

- Deep Teal membingkai sidebar, navigasi dan struktur. PLN Blue digunakan untuk tombol utama, dengan biru lebih gelap pada tautan dan ikon agar terbaca.
- Ice Blue menjadi dasar halaman, topbar frosted, panel, dan bidang inset. Silver Gray dipakai pada bingkai, pemisah, dan kontrol nonaktif.
- Turquoise dipakai pada grafik. Royal Blue memperjelas informasi sekunder. PLN Yellow menandai pilihan aktif dan KPI Total perangkat.
- Online tetap hijau. Pending Sync memakai turunan Orange. Offline dan Sync Failed memakai turunan Signal Red. Label status tetap ditampilkan.

Login, dashboard, Registry, detail dan histori, provisioning, master lokasi, telemetri, pengguna, audit, tabel, dialog, dan formulir memakai token yang sama. Konsep raised dan inset dari Task 09 tetap dipakai. Warna tema browser dan manifest PWA diselaraskan.

| Pemeriksaan | Hasil |
| --- | --- |
| Build produksi | PASS |
| Regresi mock | 9 PASS, 1 skip khusus MySQL |
| Regresi MySQL dengan schema fixture | 10 PASS |
| Suite monitoring | 3 PASS |
| Edge, desktop 1440 px, tablet 820 px, mobile 390 px | PASS |
| Kontras teks di atas PLN Blue | 5,82:1 |
| Kontras teks seleksi kuning | 7,55:1 |
| Filter, tabel, provisioning, status offline/pending, sinkronisasi, konflik dan retry | PASS |

Kedua rasio melewati ambang 4,5:1 yang dipakai pengujian teks normal. Tabel lebar tetap digulir di dalam panel pada layar kecil. Rendering diverifikasi pada Edge. Kontrol native mengikuti tampilan sistem operasi. Pengujian memakai fixture terpisah dan tidak membutuhkan perubahan business logic atau dependensi.
