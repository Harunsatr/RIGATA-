# Menjalankan MySQL lokal RIGATA

Jalankan perintah dari root `scRigata`. Node.js 20.12+ dan npm diperlukan. Database RIGATA hanya menerima koneksi dari alamat loopback.

## MySQL 8.4 melalui Docker Compose

Siapkan `.env.mysql.local` dari `.env.example`. Isi `RIGATA_MYSQL_PASSWORD` dan `RIGATA_MYSQL_ROOT_PASSWORD` dengan nilai lokal yang berbeda. File ini diabaikan Git.

```powershell
Copy-Item .env.example .env.mysql.local
docker compose --env-file .env.mysql.local up -d mysql
npm ci
npm run build
npm run db:init
npm start
```

Isi kata sandi sebelum menjalankan Compose. Tunggu MySQL siap sebelum `db:init`. Compose menerbitkan port hanya di `127.0.0.1:3308` dan menyimpan data pada volume bernama `rigata_mysql`. Gunakan `docker compose --env-file .env.mysql.local restart mysql` untuk menguji restart dengan volume yang sama. [Dokumentasi port Docker](https://docs.docker.com/engine/network/port-publishing/)

## MySQL native yang sudah terpasang di Windows

Skrip PowerShell 7 membuat instance khusus dengan direktori `.mysql-local/data` dan port 3308. Pada penyalaan pertama, skrip membuat konfigurasi lokal dan kata sandi acak. Pada penyalaan berikutnya, skrip memakai direktori data yang sama. Tentukan `-MySqlBase` jika MySQL terpasang di lokasi lain. [Dokumentasi inisialisasi MySQL](https://dev.mysql.com/doc/refman/8.4/en/data-directory-initialization.html)

```powershell
npm ci
./scripts/mysql-native.ps1 -Action start
npm run build
npm run db:init
npm start
```

Untuk restart database, jalankan skrip yang sama dengan `-Action stop`, lalu `-Action start`. Untuk instance native yang sudah dikonfigurasi, cukup jalankan langkah start yang diperlukan.

## Mode aplikasi

- `npm start` memuat `.env.mysql.local` jika tersedia. `npm run start:mysql` memilih adapter MySQL secara eksplisit. MySQL yang dipilih harus hidup dan sudah diinisialisasi sebelum API bisa melayani permintaan.
- Untuk mode mock, set `$env:RIGATA_STORAGE='mock'` sebelum `npm start` atau gunakan `npm run dev` tanpa konfigurasi mode MySQL di environment.
- Buka [frontend](http://127.0.0.1:3000) dan masuk sebagai Admin dengan kode fixture `rigata-demo:admin`. [Health API](http://127.0.0.1:4000/health) menampilkan adapter aktif bila siap.
- `db:init` membuat schema dan menanam fixture satu kali per database. Pengulangan mempertahankan data, versi, generasi, audit, dan receipt. Data mock lama berasal dari memori proses dan masing-masing punya generasi sendiri. Konflik dari antrean generasi mock ditinjau sebelum dikirim lagi sebagai perubahan baru ke MySQL.

## Jalankan pengujian

Gunakan schema verifikasi lokal khusus yang baru disiapkan. Berikan hak schema tersebut kepada akun MySQL aplikasi lewat administrator lokal. Suite HTTP mengharapkan fixture awal dan mengubah data pengujian.

```powershell
npm test
$env:RIGATA_MYSQL_DATABASE='rigata_verify'
npm run db:init
npm run test:mysql
Remove-Item Env:RIGATA_MYSQL_DATABASE
```

Untuk browser, jalankan server MySQL dengan schema fixture baru yang terpisah seperti `rigata_browser` lalu jalankan `npm run test:browser` dari terminal lain. Skrip menggunakan dua konteks Edge. Atur `RIGATA_TEST_URL` bila frontend pengujian memakai port lain.

Untuk uji restart end-to-end, jalankan API terhadap schema verifikasi dan buat checkpoint dengan `node --env-file=.env.mysql.local scripts/verify-mysql-restart.cjs prepare`. Restart MySQL dan proses API, lalu gunakan subperintah `verify`. Tetapkan `API_PORT` jika API verifikasi memakai port selain 4000. Checkpoint lokal hanya berisi perintah mutasi uji dan kunci idempotensinya.
