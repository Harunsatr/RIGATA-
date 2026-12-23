# Audit kode RIGATA Multi-UP3

16 Desember 2026 WIB · Prototype lokal

Prototype layak untuk simulasi offline lokal. Integrasi data operasional perlu didahului autentikasi, pengelolaan cache berdasarkan identitas, dan transaksi yang menyimpan mutasi bersama bukti idempotensinya.

## Implementasi yang diperiksa

| Area | Hasil |
| --- | --- |
| Struktur dan API | npm workspaces memisahkan Next.js, NestJS, dan kontrak TypeScript bersama. Next.js meneruskan `/api` ke NestJS. Registry mock menangani domain; kelas MySQL hanya menginspeksi metadata. |
| Offline | Service Worker menyimpan shell dan aset Next.js, mengecualikan `/api`. Dexie menyimpan snapshot serta antrean per profil. UI menerapkan perubahan pending secara optimistis dan mengirim ulang dengan backoff. |
| Idempotensi dan konflik | Kunci per aktor dan fingerprint mencegah eksekusi ulang selama proses mock hidup. Pemeriksaan versi objek mendeteksi perubahan bersamaan; generasi dataset mendeteksi restart mock. Konflik ditampilkan untuk ditinjau. |
| Multi-UP3 | Backend menyaring perangkat menurut UP3 pemilik, menyaring tujuan perpindahan, dan membatasi edit bagi admin/operator. Lokasi, histori dan audit juga disaring; jejak lintas UP3 dapat terpotong sesuai cakupan. |
| Token dan credential | Token perangkat dikembalikan saat provisioning, dipegang state dialog, dan disimpan sebagai hash scrypt bersalt di backend. Snapshot dan kontrak perintah antrean tidak memuat token atau credential database. Cookie sesi berada di penyimpanan cookie browser dengan `HttpOnly` dan `SameSite=Strict`. |
| Perpindahan dan histori | Backend memeriksa versi, gardu/induk aktif, akses tujuan, tujuan berbeda, dan panjang catatan. Operasi mock menutup penempatan aktif, membuka penempatan baru, dan mengganti pemilik hanya jika dipilih. |

## Temuan prioritas

| Prioritas | Temuan dan dampak | Rekomendasi |
| --- | --- | --- |
| P0 sebelum data operasional | Sesi demo mempercayai pemilihan profil dan memulihkan sesi dengan pemilihan yang sama. Filter backend benar hanya terhadap identitas yang diberikan oleh mode demo. Sesi dalam memori juga belum punya TTL. | Pisahkan bootstrap demo dari runtime MySQL; gunakan autentikasi yang memverifikasi identitas, sesi kedaluwarsa, logout/revokasi, dan cookie Secure di HTTPS. Turunkan aktor dari sesi terverifikasi. |
| P1 | Snapshot tersimpan per profil dalam satu origin, masih tersedia saat offline, dan tidak punya TTL atau alur logout/pembersihan akun. Snapshot berisi data operasional yang berpotensi sensitif, termasuk data akun pada profil admin. | Batasi proyeksi offline, atur masa berlaku, dan definisikan pembersihan saat logout atau pencabutan akses terdeteksi. Simpan antrean terisolasi per pengguna terverifikasi. |
| P1 | Mutasi, penempatan, audit, sesi, dan receipt bergantung pada memori proses. Idempotensi memakai JSON mentah, sehingga urutan properti yang berbeda dapat dianggap sebagai payload berbeda. | Gunakan fingerprint perintah tervalidasi yang kanonis. Simpan receipt, perubahan domain, dan audit dalam satu transaksi MySQL. |
| P1 | Provisioning berada di luar alur receipt. Respons yang hilang atau timeout memungkinkan percobaan ulang membuat registrasi kedua dan operator kehilangan token pertama. | Gunakan ID permintaan unik; pada retry kembalikan status/ID perangkat yang sudah dibuat. Tangani token yang tak diterima dengan rotasi terotorisasi dan teraudit. |
| P1 | Satu penempatan aktif dijaga oleh alur mock sinkron. Implementasi persisten memerlukan jaminan database saat dua proses memindahkan meter yang sama. | Kunci perangkat dalam transaksi, bandingkan versi, tambahkan indeks unik atas penanda penempatan aktif, dan uji rollback serta penulisan konkuren. |
| P2 | Setelah transfer, audit perpindahan disaring menurut pemilik baru; operator UP3 asal dapat kehilangan visibilitas atas tindakan yang semula berada dalam cakupannya. | Tetapkan kebijakan audit lintas transfer yang eksplisit. Rekam UP3 asal dan tujuan serta batasi detail yang dapat dilihat masing-masing pihak. |
| P2 | Koordinasi `busy` hanya berlaku dalam satu tab. Dua tab dapat mengirim operasi yang sama dan saling menulis snapshot; receipt melindungi mutasi mock, tetapi UI dapat menampilkan snapshot lama hingga polling berikutnya. Kegagalan membaca Dexie di blok `finally` juga bisa membuat `busy` tetap aktif. | Koordinasikan pengiriman lintas tab, gunakan cursor snapshot monoton, dan lepaskan kunci di `finally` terluar terlepas dari hasil IndexedDB. |
| P2 | Setiap polling lima detik mengambil snapshot penuh termasuk telemetri; pengiriman antrean meminta snapshot lagi per mutasi. Cache aset versi tetap juga bertambah ketika nama aset berubah. | Tambahkan cursor/delta, snapshot ulang hanya saat diperlukan, serta kebijakan retensi cache yang menjaga aset untuk shell offline yang aktif. |
| P2 | Validasi domain memakai pemeriksaan manual di beberapa cabang dan profil dibaca ulang melalui pola serupa di tiap endpoint. Kontrak TypeScript tidak memvalidasi JSON runtime. | Gunakan skema perintah terdiskriminasi pada batas API, guard sesi terpusat, dan pertahankan pemeriksaan domain di dalam transaksi. |

Referensi kode utama: `apps/api/src/main.ts`, `apps/api/src/registry.ts`, `apps/web/next.config.ts`, `apps/web/app/local.ts`, `apps/web/app/use-registry.ts`, `apps/web/app/rigata.tsx`, dan `apps/web/public/sw.js`.

`npm test` lulus 3/3 untuk validasi perpindahan, idempotensi, konflik, isolasi cakupan, dan serialisasi token. Laporan prototype sebelumnya mendokumentasikan pemeriksaan browser atas IndexedDB dan Cache Storage. Kesimpulan credential offline terbatas pada alur aplikasi dan proyeksi yang diperiksa.
