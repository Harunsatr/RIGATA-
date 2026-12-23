# RIGATA Task 09 · Industrial Glass Interface

Redesain diterapkan pada aplikasi Next.js yang ada. Token warna, material, tipografi, radius, bayangan, fokus dan status berada di `apps/web/app/industrial.css`. Komponen tombol shadcn, Tailwind, layout, dan kontrol yang sudah ada dipakai kembali.

- **Login dan navigasi** memakai panel login khusus, sidebar graphite, dan topbar frosted yang mempertahankan akses ke status koneksi.
- **Dashboard dan telemetri** memakai panel statistik timbul, layar grafik inset, angka tabular, indikator UP3 serta status dengan label dan warna. Online hijau, Offline/Sync Failed merah, dan Pending Sync amber.
- **Registry, detail, histori, lokasi, pengguna, serta audit** berbagi permukaan tabel, heading, lencana, field inset dan tombol tactile. Dialog provisioning dan pengelolaan memakai panel yang bisa digulir, backdrop lembut, dan fokus yang terlihat. Animasi dinonaktifkan untuk prefers-reduced-motion.

| Validasi | Hasil |
| --- | --- |
| Build produksi Next.js, NestJS dan shared | PASS |
| Unit dan HTTP dengan mock | 9 PASS, 1 skip khusus MySQL |
| Suite MySQL fixture terpisah | 10 PASS |
| Regresi Edge pada desktop 1440 px, tablet 820 px, mobile 390 px | PASS, 9 kelompok skenario |
| Form login, provisioning dan pengguna, Registry, detail dan histori, master UP3/ULP/gardu, audit log, grafik, filter, pagination, navigasi | PASS |
| Reload offline, indikator Offline dan Pending Sync, sinkronisasi, konflik dua sesi, retry, idempotensi, dan retensi | PASS |

Regresi awal menemukan tabel dashboard memperlebar halaman pada 390 px. Kontainer tabel kini menjadi batas posisi bagi label aksesibilitas di header. Pengulangan lulus tanpa overflow halaman. Tabel lebar tetap dapat digulir horizontal di dalam panel untuk mempertahankan seluruh kolom. Validasi visual menggunakan Edge, dengan kontrol pilihan native yang tampil mengikuti sistem operasi.

Perubahan source terbatas pada presentasi web dan pengujian browser. Pengujian menggunakan backend mock serta schema MySQL fixture terpisah. Tidak ada dependency baru, perubahan API/schema, atau deployment.
