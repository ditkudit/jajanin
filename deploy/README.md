# Kirim update Jajanin

Dari folder proyek di PowerShell, masukkan pesan dan daftar file yang ingin dikirim.

```powershell
npm.cmd run ship -- "fix: perbaiki pembulatan harga" src/domain.js tests/jajanin.test.js
```

Gunakan Git, Node.js 24 atau lebih baru, npm dan Chrome. Jalankan `npm ci` pada clone baru. Jika file sudah di-stage, periksa `git diff --cached` lalu jalankan perintah tanpa daftar file. Tes yang gagal menghentikan pengiriman. Kalau push gagal setelah commit, cek `git status` dan koneksi ke GitHub. Kirim ulang commit yang sama dengan `git push origin main` setelah memastikan tidak ada konflik. Jangan pakai force push.

[Actions](https://github.com/ditkudit/jajanin/actions) menjalankan instalasi bersih, tes fungsi, tes API, build dan tes Chrome untuk SQLite dan PostgreSQL. Hanya hasil main terbaru yang lolos dapat memperbarui branch deploy. Isinya hanya dist, server, src/domain.js dan package.json. Driver PostgreSQL ikut dalam paket server. Perubahan yang tidak mengubah paket tidak memicu restart.

## Sambungkan VM sekali

Upload `deploy/jajanin-cd.cjs` lewat SSH ke home akun pemilik `jajanin.service`. Gunakan versi Node yang dipakai layanan tersebut.

```bash
nvm use 24
node ~/jajanin-cd.cjs install
```

Installer membuat pasangan kunci khusus jika belum ada. Jika akses GitHub belum aktif, proses berhenti sebelum mengubah layanan. Di [Deploy keys](https://github.com/ditkudit/jajanin/settings/keys) pilih Add deploy key. Gunakan judul `kudit-jajanin-read`, masukkan **hanya kunci publik** yang muncul dari `cat ~/.ssh/jajanin_read.pub`, dan biarkan Allow write access kosong. Jalankan ulang installer setelah kunci terdaftar. Kunci privat tetap di VM.

Installer memakai sudo untuk memasang git jika perlu dan mengatur systemd. Timer mengecek branch deploy kira-kira setiap menit melalui SSH keluar. Kunci host GitHub dipatok. Jika GitHub menggantinya, verifikasi dengan [daftar resmi](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints) sebelum memperbarui installer.

Rilis aktif ditunjuk oleh `~/.local/share/jajanin-cd/current`. Aplikasi tetap memakai `~/jajanin/data` dan `~/jajanin/.env`. Setiap rilis diuji dengan SQLite sementara sebelum restart singkat. Setelah restart, installer memeriksa proses, halaman dan API lokal. Jika gagal, installer mencoba versi sebelumnya dan menahan rilis gagal. Rollback kode tidak membatalkan migrasi database. Cadangkan SQLite sebelum perubahan skema.

## Migrasi PostgreSQL

Rilis kode tetap memakai SQLite sampai migrasi dijalankan. Pada VM Ubuntu dengan updater di atas, jalankan perintah berikut sebagai pemilik layanan di waktu sepi. Gunakan Node 24 LTS terbaru atau 26. Akun perlu akses sudo noninteraktif untuk paket PostgreSQL dan systemd.

```bash
cd ~/.local/share/jajanin-cd/current && node server/migrate-vm.js
```

Skrip mengecek file SQLite yang sedang dibuka layanan, ruang disk, akun dan rilis aktif. Timer dijeda selama migrasi. Jika belum tersedia, PostgreSQL dipasang dari paket Ubuntu. Koneksi memakai socket lokal dengan autentikasi peer, port bawaan 5432 dan role sesuai akun layanan tanpa hak superuser. Skrip menolak role milik pihak lain dan server yang mendengarkan di alamat nonlokal.

Saat penyalinan, aplikasi berhenti menerima pesanan. Folder privat `~/jajanin/data/backup-<waktu>/` menyimpan `before.sqlite` termasuk data WAL dan `before.env` saat impor sukses. File SQLite asli tetap ada. Impor membuat skema baru dalam satu transaksi, mencocokkan isi dan jumlah baris tiap tabel, lalu melanjutkan nomor pesan dan urutan resep. Setelah berhasil, skrip mengganti konfigurasi dan menguji PostgreSQL sebelum membuka akses. Nilai `DB_FILE=data` mencegah rilis lama membuka database SQLite setelah perpindahan.

Jika impor atau pemeriksaan awal gagal, skrip mencoba menjalankan SQLite lagi sebelum membuka akses. Jika sesi SSH terputus, periksa `systemctl status jajanin`, `data/.pg-migrating`, `~/.local/share/jajanin-cd/migrate.lock`, mesin aktif dan log sebelum melanjutkan. Jangan melepas penanda pemeliharaan saat migrasi masih berjalan. Database tujuan yang gagal tidak dihapus otomatis.

Setelah akses dibuka, jadwalkan `pg_dump -Fc` dengan nama database dari `PGDATABASE` ke lokasi privat di luar VM dan uji pemulihan. Rollback kode hanya ke versi yang mendukung PostgreSQL. Untuk pemulihan sebelum ada transaksi baru, hentikan layanan dan timer, pulihkan `before.env` ke `~/jajanin/.env` dengan izin 600 dan pastikan SQLite asli masih utuh. Jalankan lagi layanan dan periksa `/api/health` sebelum mengaktifkan timer. Jika sudah ada transaksi baru, cadangkan PostgreSQL dan rekonsiliasi perubahan dahulu agar pesanan setelah migrasi tidak hilang.

### Impor manual dan pengujian

Untuk server lain, hentikan seluruh penulis SQLite. Siapkan database PostgreSQL kosong dengan izin membuat skema dan isi `DB_FILE` serta `DATABASE_URL` atau variabel `PGHOST`, `PGUSER`, `PGDATABASE` dan `PGPORT` di konfigurasi privat. Jalankan `node --env-file=.env server/migrate.js`. Skrip menolak skema `jajanin` yang sudah ada. Setelah berhasil, set `DB_DRIVER=postgres` dan jalankan aplikasi. Lindungi koneksi jarak jauh dengan TLS yang memverifikasi sertifikat.

Gunakan `TEST_DATABASE_URL` hanya untuk database uji terpisah dan jalankan `npm run check`. Setiap tes membuat skema sementara sendiri dan membersihkannya setelah selesai.

## Periksa dan pulihkan

```bash
systemctl is-active jajanin jajanin-update.timer
readlink -f ~/.local/share/jajanin-cd/current
sudo journalctl -u jajanin-update -n 20 --no-pager
```

Cocokkan nama folder aktif dengan ID commit branch deploy. Actions hijau membuktikan paket tersedia di GitHub. Timer dan log menunjukkan apakah VM sudah menjalankannya.

Untuk kembali ke versi sebelumnya dan menjeda timer, gunakan `node ~/.local/share/jajanin-cd/update.cjs rollback`. Setelah masalah diperbaiki, jalankan `node ~/.local/share/jajanin-cd/update.cjs install`. Perintah `retry` mencoba ulang rilis yang sebelumnya gagal. Untuk memperbarui installer, unggah versi baru dan jalankan perintah install lagi.
