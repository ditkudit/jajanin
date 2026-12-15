# Kirim update Jajanin

Dari folder proyek di PowerShell, masukkan pesan dan daftar file yang ingin dikirim.

```powershell
npm.cmd run ship -- "fix: perbaiki pembulatan harga" src/domain.js tests/jajanin.test.js
```

Gunakan Git, Node.js 24 atau lebih baru, npm dan Chrome. Jalankan `npm ci` pada clone baru. Jika file sudah di-stage, periksa `git diff --cached` lalu jalankan perintah tanpa daftar file. Tes yang gagal menghentikan pengiriman. Kalau push gagal setelah commit, cek `git status` dan koneksi ke GitHub. Kirim ulang commit yang sama dengan `git push origin main` setelah memastikan tidak ada konflik. Jangan pakai force push.

[Actions](https://github.com/ditkudit/jajanin/actions) menjalankan instalasi bersih, tes fungsi, tes API, build dan tes Chrome. Hanya hasil main terbaru yang lolos dapat memperbarui branch deploy. Isinya hanya dist, server, src/domain.js dan package.json. Paket server menggunakan modul bawaan Node. Sesuaikan paket dan uji runtime jika menambah dependensi server. Perubahan yang tidak mengubah paket tidak memicu restart.

## Sambungkan VM sekali

Upload `deploy/jajanin-cd.cjs` lewat SSH ke home akun pemilik `jajanin.service`. Gunakan versi Node yang dipakai layanan tersebut.

```bash
nvm use 24
node ~/jajanin-cd.cjs install
```

Installer membuat pasangan kunci khusus jika belum ada. Jika akses GitHub belum aktif, proses berhenti sebelum mengubah layanan. Di [Deploy keys](https://github.com/ditkudit/jajanin/settings/keys) pilih Add deploy key. Gunakan judul `kudit-jajanin-read`, masukkan **hanya kunci publik** yang muncul dari `cat ~/.ssh/jajanin_read.pub`, dan biarkan Allow write access kosong. Jalankan ulang installer setelah kunci terdaftar. Kunci privat tetap di VM.

Installer memakai sudo untuk memasang git jika perlu dan mengatur systemd. Timer mengecek branch deploy kira-kira setiap menit melalui SSH keluar. Kunci host GitHub dipatok. Jika GitHub menggantinya, verifikasi dengan [daftar resmi](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints) sebelum memperbarui installer.

Rilis aktif ditunjuk oleh `~/.local/share/jajanin-cd/current`. Aplikasi tetap memakai `~/jajanin/data` dan `~/jajanin/.env`. Setiap rilis diuji dengan SQLite sementara sebelum restart singkat. Setelah restart, installer memeriksa proses, halaman dan API lokal. Jika gagal, installer mencoba versi sebelumnya dan menahan rilis gagal. Rollback kode tidak membatalkan migrasi database. Cadangkan SQLite sebelum perubahan skema.

## Periksa dan pulihkan

```bash
systemctl is-active jajanin jajanin-update.timer
readlink -f ~/.local/share/jajanin-cd/current
sudo journalctl -u jajanin-update -n 20 --no-pager
```

Cocokkan nama folder aktif dengan ID commit branch deploy. Actions hijau membuktikan paket tersedia di GitHub. Timer dan log menunjukkan apakah VM sudah menjalankannya.

Untuk kembali ke versi sebelumnya dan menjeda timer, gunakan `node ~/.local/share/jajanin-cd/update.cjs rollback`. Setelah masalah diperbaiki, jalankan `node ~/.local/share/jajanin-cd/update.cjs install`. Perintah `retry` mencoba ulang rilis yang sebelumnya gagal. Untuk memperbarui installer, unggah versi baru dan jalankan perintah install lagi.
