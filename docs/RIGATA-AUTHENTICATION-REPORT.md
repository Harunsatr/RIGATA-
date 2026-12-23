# Autentikasi RIGATA Task 08

**PASS.** Login memakai email dan password. Password akun disimpan sebagai hash scrypt dengan salt acak. Cookie sesi memakai Secure, HttpOnly, dan SameSite Strict. MySQL menyimpan hash sesi dengan masa berlaku delapan jam. Logout mencabut sesi tersebut. Reset password dan perubahan status, peran, atau cakupan mencabut sesi target. Login dibatasi per email dan IP dalam proses API.

Jalankan `npm run auth:setup`, `npm run build`, dan `npm run db:init` dari root. Setup menulis password acak fixture dan kunci penandatangan ke `.env.auth.local`. Jangan bagikan file tersebut. Admin pengembangan memakai email `admin@rigata.test`. Seed akun simulasi hanya berjalan dalam mode development/test. Instalasi baru di luar mode tersebut dapat memakai `RIGATA_BOOTSTRAP_ADMIN_EMAIL` dan `RIGATA_BOOTSTRAP_ADMIN_PASSWORD` pada konfigurasi lokal. Admin mengatur ulang password lewat Manajemen Pengguna saat online.

Suite HTTP MySQL menguji login benar dan salah, akun nonaktif, expiry, logout, tiga peran dan lima UP3. Tes limiter menguji batas per email. Password fixture dan token provisioning tidak disimpan dalam snapshot browser. Rate limiting masih per proses dan kembali kosong saat API restart. [Rujukan OWASP untuk hashing password](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
