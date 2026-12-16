# Jajanin

Lihat [panduan kirim update dan pemasangan otomatis di VM](deploy/README.md) untuk GitHub Actions, pengecekan rilis dan rollback.

Aplikasi web untuk UMKM makanan, penyedia jasa dan pembeli. React dan Vite menyusun tampilan. Server Node.js mendukung PostgreSQL dan SQLite, serta melayani aplikasi dari satu alamat. Pembeli membayar langsung ke lapak. Jajanin mencatat konfirmasi manual tanpa memindahkan uang.

## Menjalankan di Windows

Gunakan Node.js 24 LTS atau 26 dan jalankan perintah dari folder proyek. Versi yang diuji adalah 26.13.1.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Buka [Jajanin di komputer ini](http://127.0.0.1:4173). Untuk menjalankan ulang hasil build yang sudah tersedia cukup gunakan `npm.cmd start`. Jika port sedang dipakai Jajanin, langsung buka tautan tersebut. Gunakan Ctrl+C untuk menghentikan server yang berjalan di terminal. Setelah menyunting kode, jalankan `npm.cmd run dev` untuk membangun ulang dan menjalankan server.

## Coba dalam tiga menit

1. Pilih **Makanan** di Bandung, buka Ayam Geprek Sambal Bawang, tambah Es Teh Manis, lalu masuk atau pilih **Daftar pembeli** dan buat pesanan. Totalnya Rp23.000. Statusnya muncul di **Pesanan**.
2. Pesanan pembeli di lapak contoh otomatis selesai sebagai simulasi. Coba lihat **Struk** lalu keluar dari akun pembeli. Untuk simulasi pelapak, pilih **Masuk Mitra → Coba demo**, pilih Geprek Bu Tini lalu **Buka lapak contoh**. Simulasi pelapak memiliki catatan sendiri dan berakhir saat keluar.
3. Pilih **Catat pesanan**, pilih WhatsApp atau Instagram, lalu tekan **Pakai contoh chat** atau tempel pesan berikut.

```text
Nama: Rara
Kak, pesan dua ayam geprek dan 1 es teh
Catatan: Sambal terpisah
Ambil jam 12
```

Periksa jumlah dan total Rp41.000. Simpan setelah benar. Untuk pembeli yang datang langsung gunakan tab **Langsung**. Pencocokan memakai nama menu dan sebutan lain yang ditentukan pemilik. Angka, beberapa bilangan dalam huruf, nama, nomor WhatsApp dan instruksi berlabel bisa dikenali. Teks bebas, perubahan pesanan, negasi dan percakapan terpecah perlu diperiksa manual. Pesan tempel diproses di browser. Saat disimpan, data formulir dikirim ke server lokal.

4. Tekan **Proses** lalu **Selesaikan** dan cek omzet di **Laporan**. Buka **Kalkulator HPP**. Masukkan bahan Rp30.000, kemasan Rp5.000, biaya lain Rp5.000 dan hasil 10 porsi. HPP per porsi Rp4.000. Pada margin 30%, harga yang disarankan Rp6.000. Rumusnya HPP dibagi satu dikurangi margin, kemudian dibulatkan ke atas ke kelipatan Rp500. Hitungan tersimpan terpisah dari menu yang dijual. Keluar dari demo untuk mendaftar.
5. Untuk mencoba lapak sendiri, pilih **Masuk Mitra** lalu **Daftar**. Pilih jenis usaha, provinsi, kota atau kabupaten. Masukkan alamat dan nomor WhatsApp yang boleh diketahui pelanggan. Gunakan **Lokasi saya** di HTTPS atau localhost, atau tempel pasangan koordinat dari Google Maps ke kolom lintang. Periksa pin sebelum menyimpan. Pemilik lama bisa mengisi **Profil lapak**. Tambah foto, deskripsi, satuan harga, estimasi waktu dan sebutan lain di **Menu** atau **Layanan**. Untuk simulasi dua pengguna, buka browser lain pada komputer yang sama. Pesanan baru masuk ke dasbor dalam sekitar 12 detik. Tautan WhatsApp hanya muncul untuk lapak terdaftar. Pengambilan dan pembayaran disepakati langsung.

## Lokasi dan pembayaran

- Pemilik lapak terdaftar dapat membuka **Mitra -> Pesanan -> Atur pembayaran & layanan**. Unggah QRIS statis resmi dan uji pindai. Lengkapi nomor rekening dan nama penerima jika menerima transfer. Perubahan memerlukan kata sandi lapak. Pastikan pin lapak benar di **Profil lapak**. COD tersedia sejak awal. Aktifkan pengantaran atau kunjungan jika dilayani.
- Untuk pesanan sungguhan, pilih **Lanjut ke pembayaran** lalu izinkan lokasi presisi. Server menghitung jarak garis lurus maksimal 30 km, memeriksa umur titik (maksimal 60 detik), akurasi (maksimal 200 meter) dan lompatan posisi dalam 10 menit terakhir. Izin sekali pakai terikat pada akun, sesi dan lapak selama dua menit dari waktu pengukuran. Perbarui lokasi jika kedaluwarsa. Data posisi berasal dari browser dan masih bisa dipalsukan. Proses Node menyimpan pemeriksaan terakhir sementara di memori. Jika proses dimulai ulang, ulangi cek lokasi.
- Untuk pengantaran atau kunjungan, pin perangkat menjadi tujuan. Lengkapi alamat dan patokan. Lapak melihat pin dan alamat selama pesanan aktif. Saat pesanan selesai atau batal, kedua isian dihapus dari tabel transaksi aktif. Untuk ambil sendiri, hanya jarak yang dicatat. Sepakati biaya perjalanan dengan pelapak sebelum transfer. Harga item, laporan dan struk tidak memasukkan ongkos perjalanan.
- Pilih COD, QRIS atau transfer sesuai pengaturan lapak. Setelah konfirmasi pesanan, bayar melalui bank atau dompet digital ke tujuan yang muncul. Cocokkan nama penerima. Gunakan **Lanjut bayar** di Pesanan saya bila dialog ditutup. Pilih **Saya sudah bayar** dan lampirkan gambar bukti jika perlu. Hindari data pribadi. Bukti hanya tersedia bagi pemesan dan lapak terkait, dan dihapus dari pesanan setelah pengecekan.
- Lapak membuka **Cek pembayaran** dan mencocokkan transaksi di rekening atau aplikasi QRIS. Pilih **Belum masuk** untuk meminta pembeli memeriksa kembali, atau **Dana sudah masuk** untuk melanjutkan. Kode WhatsApp tetap berlaku untuk pesanan pertama. COD dikonfirmasi saat serah terima. Untuk pesanan yang sudah dibayar, koordinasikan masalah langsung dengan penjual. Tidak ada pengembalian dana otomatis.
- Simulasi di lapak contoh dan pencatatan manual pelapak tetap terpisah dari pemesanan GPS dan pembayaran pelanggan.

## Laporan dan struk

- Pembeli mengakses Jajanin di `/`. Pilih **Masuk Mitra** untuk masuk atau mendaftar di `/mitra`. Portal pelapak memiliki navigasi sendiri. Tautan lama `/lapak` dan subhalamannya otomatis mengarah ke halaman mitra yang sesuai.
- Buka **Laporan** di `/mitra/laporan`. Pilih **Omzet** atau **Item terjual**. Grafik harian dirinci per jam, mingguan (Senin sampai Minggu) dan bulanan per hari, serta tahunan per bulan. Pilih batang grafik untuk melihat omzet, jumlah item, dan jumlah transaksi pada waktu itu.
- Periode mengikuti waktu pesanan selesai di zona waktu provinsi lapak. Angka penjualan awal lapak contoh dan pesanan yang batal atau masih berjalan tidak masuk laporan. Di lapak demo, **Lihat contoh grafik** menampilkan data fiktif yang tidak disimpan, dicetak, atau diekspor.
- Pilih produk atau layanan di **Semua item** atau tekan namanya di **Item terlaris**. Ringkasan, grafik, rincian, dan CSV hanya menghitung item tersebut dengan harga saat dipesan. Peringkat tetap menampilkan seluruh lapak dan struk mencakup semua item dalam pesanan.
- **Ekspor CSV** mencakup seluruh halaman periode terpilih. Pilih **Per transaksi** untuk menjumlahkan total pesanan atau **Per produk** untuk menganalisis jumlah dan subtotal tiap produk. Data pembeli dan catatan tidak disertakan.
- Pembeli dan pelapak terkait dapat membuka **Struk** pada pesanan selesai lalu mencetak atau menyimpan PDF. Struk memakai harga saat pemesanan serta profil lapak saat pesanan selesai. Untuk transaksi lama tanpa salinan profil, struk memakai profil saat ini. Jajanin tidak memverifikasi pembayaran. Struk simulasi diberi tanda khusus.

## Notifikasi pesanan

- Setelah masuk, buka ikon **lonceng** di bagian atas Jajanin atau Jajanin Mitra. Ketuk notifikasi untuk menuju pesanan terkait atau pilih **Tandai semua dibaca**. Status baca tersimpan per akun untuk 50 pemberitahuan terakhir. Data contoh dan catatan kasir tidak menghasilkan notifikasi.
- Mitra mendapat kabar saat pesanan baru masuk, pembeli melaporkan pembayaran, atau pembeli membatalkan pesanan. Pembeli mendapat kabar saat pembayaran diterima atau perlu dicek ulang dan saat pesanan diproses, selesai, atau dibatalkan lapak.
- Untuk menerima pemberitahuan saat membuka tab lain, aktifkan **Notifikasi browser** lewat lonceng dan izinkan permintaan browser. Pilihan ini berlaku untuk akun dan browser tersebut, memerlukan HTTPS atau localhost serta dukungan notifikasi dan service worker. Biarkan tab terbuka. Jika tab ditutup atau ditangguhkan perangkat, cek riwayat setelah kembali. Tidak ada data kontak, rincian pembayaran, atau alamat pada notifikasi sistem.
- Notifikasi menggunakan koneksi yang sama dengan chat. Saat koneksi terputus, tab aktif memeriksa riwayat tiap 15 detik. Aplikasi memuat ulang riwayat saat tersambung kembali.

## Pemesanan dan chat

- Pembeli bisa menjelajah dan membuka WhatsApp sebelum mendaftar. Untuk memesan, buat akun dengan nama, nomor WhatsApp, dan kata sandi. Nomor diseragamkan ke format internasional. Satu sesi browser hanya boleh aktif sebagai pembeli atau pelapak, termasuk demo. Keluar sebelum ganti peran. Sesi lama dengan dua peran harus masuk ulang.
- Untuk pesanan pertama di lapak terdaftar, buka **Pesanan** lalu **Kirim kode via WhatsApp**. Pembeli sendiri yang mengirim pesan. Pemilik mencocokkan pengirim dengan nomor di pesanan lalu mengisi **Cek kode**. Jangan menerima kode melalui chat aplikasi. Setelah ada satu pesanan selesai, pembeli yang sama tidak perlu mengulang langkah ini di lapak tersebut.
- Ini konfirmasi manual per lapak, bukan autentikasi OTP saat pendaftaran. Nomor yang didaftarkan orang lain dapat tertahan. Belum ada pemulihan akun otomatis.
- **Buat pesanan** membuka ringkasan akhir. Pilih **Ya, pesan** untuk mengirim atau **Tidak, kembali** untuk mengubah isian. Pesanan berstatus **Baru** yang belum masuk tahap pemeriksaan atau penerimaan dana bisa dibatalkan di **Pesanan saya** dengan alasan yang terlihat oleh pembeli dan lapak terkait. Setelah 3 pembatalan oleh pembeli dalam satu jam di lapak yang sama, pembeli harus menunggu 15 menit sejak pembatalan terakhir sebelum memesan lagi di sana. Pembatalan oleh penjual tidak dihitung.
- Setiap akun pembeli boleh punya **satu pesanan aktif per lapak, maksimal dua lapak berbeda**. Pesanan **Baru** dan **Diproses** tetap dihitung ketika pembeli pindah perangkat atau masuk ulang. Setelah pesanan selesai atau dibatalkan, slotnya bebas. Simulasi dan catatan penjualan manual tidak memakai slot pembeli.
- Setiap formulir memiliki kunci transaksi (`requestId`). Kiriman ulang dari akun yang sama dengan kunci dan rincian yang sama mengembalikan nomor pesanan semula, termasuk setelah login ulang atau pembaruan GPS. Mengubah rincian pada kunci yang sudah dipakai akan ditolak. Pesanan baru tetap memerlukan tiket GPS yang valid. Tiket lama dan draf pesan WhatsApp atau Instagram yang sudah tercatat tidak bisa menghasilkan pesanan kedua.
- Saat respons terputus, aplikasi mencoba sekali lagi dengan kunci yang sama selama perangkat terhubung. Jika hasilnya masih belum jelas, periksa daftar pesanan sebelum mencoba lagi. Di HTTPS atau localhost dengan penyimpanan tab aktif, formulir yang diisi ulang dengan rincian identik di tab yang sama dapat memakai kembali kunci tertunda hingga 24 jam. Tab menyimpan kunci, waktu kedaluwarsa, dan hash rincian. Data kontak, alamat dan tiket GPS tidak ikut disimpan di tab.
- Jika kasir menyimpan formulir manual lain dengan rincian identik dalam 60 detik, pilih **Pakai transaksi sebelumnya** agar pencatatan tidak dobel. Pilih **Catat sebagai transaksi baru** hanya untuk penjualan berbeda. Pesanan batal tidak memicu peringatan. Batas waktu ini hanya untuk peringatan formulir berbeda. Kunci yang sudah tercatat di database tetap berlaku setelahnya.
- Chat per pesanan ada di **Pesanan** untuk pembeli serta **Pesanan** dan **Chat masuk** untuk pemilik. Pesan baru dan jumlah pesan belum dibaca diperbarui otomatis. Setelah pesanan selesai atau batal, riwayat masih bisa dibaca. Draf Meta terpisah dari chat ini.
- **Sedang mengetik** muncul di percakapan lawan bicara. Aplikasi hanya mengirim status sementara, peran, dan nomor pesanan. Draf tetap di perangkat. Indikator berhenti saat pesan dikirim, isian dikosongkan, kolom kehilangan fokus, atau setelah sekitar dua detik tanpa ketikan.
- Setiap tab aktif memakai satu koneksi Server-Sent Events ke `GET /api/chat/events` untuk akun yang masuk. Server mengirim pemberitahuan setelah transaksi berhasil. Isi pesan tetap diambil melalui API chat yang memeriksa akses ke pesanan. Setelah tersambung kembali, aplikasi mengambil pesan setelah ID terakhir. Jika koneksi peristiwa gagal, percakapan terbuka diperiksa tiap empat detik selama tab terlihat.
- Untuk pemasangan di balik reverse proxy, teruskan `text/event-stream` tanpa buffering. Server mengirim sinyal setiap 15 detik. Koneksi dibatasi per sesi, akun, dan IP. Pengiriman notifikasi sekarang berjalan di satu proses. Bila layanan dibagi ke beberapa proses, gunakan perantara pesan bersama.

### Batas aktivitas dan pembaruan data

- Server membatasi frekuensi pendaftaran, login, pesanan, kode, chat, pengambilan data, perubahan katalog, catatan kasir, unggahan, HPP dan webhook. Respons HTTP 429 menyertakan `Retry-After` dalam detik. Gunakan HTTPS dengan `SECURE_COOKIE=1` dan reverse proxy yang menimpa `X-Forwarded-For` seperti konfigurasi VM proyek.
- Katalog memuat foto unggahan melalui URL terpisah. Browser dapat menyimpan foto produk yang tersedia selama lima menit. Bukti pembayaran dan QRIS tetap melalui jalur pembayaran. Membuka katalog sebagai pengunjung tidak memerlukan pembuatan sesi.
- Saat pembaruan berkala, penanda versi yang masih sesuai menghasilkan respons singkat. Perubahan data terkait, restart atau pergantian interval lima menit memicu pengambilan ulang. API selalu memeriksa sesi lebih dahulu.
- Batas pesanan aktif dan catatan pengiriman ulang memakai database. Penghitung frekuensi, tiket lokasi yang belum dipakai, dan versi data ada di memori satu proses. Restart mengosongkan memori ini. Siapkan penyimpanan bersama untuk ketiganya sebelum menjalankan beberapa proses.

## Data dan ranking

- Nama, lokasi dan angka awal lapak contoh bersifat fiktif. Contoh tersedia untuk Bandung, Jakarta, Surabaya dan Bandar Lampung. Daftar pendaftaran mencakup 38 provinsi dan 514 kabupaten/kota dari [Cahya DSN](public/wilayah.txt). Kota lain muncul saat ada pendaftaran. Jangan gunakan data pribadi untuk demo.
- Angka awal ini tetap, ditambah porsi pesanan contoh yang diselesaikan selama tujuh hari terakhir dalam akun pembeli atau sesi demo yang sama. Omzet dihitung hanya dari transaksi selesai yang benar-benar dicatat.
- Untuk lapak terdaftar, jumlah porsi memakai pesanan selesai selama 168 jam terakhir. Daftar kota menampilkan menu yang tersedia dan mengurutkan lapak berdasarkan penjualan menu yang tersedia. Istilah viral berarti laris dalam periode tersebut. Belum ada verifikasi keaslian transaksi, pengukuran pertumbuhan atau sinyal dari media sosial.
- Untuk menonaktifkan katalog contoh, salin `.env.example` ke `.env`, setel `DEMO=0` lalu jalankan ulang server. Gunakan database terpisah untuk uji coba dan usaha sesungguhnya.
- Tanpa konfigurasi PostgreSQL, aplikasi memakai `data/jajanin.sqlite`. Ikuti [panduan migrasi PostgreSQL](deploy/README.md#migrasi-postgresql) untuk memindahkan data. Saat PostgreSQL dipilih, server berhenti jika koneksi atau versi skema salah. Cek mesin yang aktif melalui `GET /api/health`. Simpan cadangan eksternal yang terlindungi. Jangan unggah database atau `.env` ke repositori publik.
- Pesanan baru mengikuti akun pembeli. Cookie sesi berlaku 30 hari. Riwayat lama tetap terkait dengan sesi awal. Favorit dan kota disimpan di browser. Keranjang berlaku selama halaman tetap terbuka. Keluar dari akun penjual setelah menggunakan perangkat bersama. Kata sandi di-hash dengan scrypt. HPP dan detail pesanan penjual dibatasi menurut lapak, tetapi file SQLite di komputer tidak dienkripsi oleh aplikasi.

## Menerima pesan otomatis

Penerima webhook tersedia di `/api/meta`. Mode lokal belum terhubung ke akun Meta mana pun. Gunakan [WhatsApp Cloud API](https://developers.facebook.com/docs/whatsapp/cloud-api/) dan [Instagram Messaging](https://developers.facebook.com/docs/instagram-platform/) dengan akun bisnis atau profesional yang memenuhi persyaratan Meta. Aplikasi ini tidak mengakses chat pribadi maupun riwayat lama.

1. Daftar sebagai pemilik, tambahkan menu, lalu ambil ID lapak di tab **Chat masuk**.
2. Siapkan server dengan URL HTTPS yang dapat dijangkau Meta. Server Node mendengarkan di 127.0.0.1 dan dapat ditempatkan di belakang reverse proxy yang meneruskan header Host serta isi asli permintaan. Aktifkan `SECURE_COOKIE=1` untuk HTTPS.
3. Isi `META_APP_SECRET` dan `META_VERIFY_TOKEN` secara privat di server. Isi `META_ACCOUNTS` dengan objek JSON yang memetakan ID nomor WhatsApp Business dan ID akun Instagram ke ID lapak. Contoh format `{"123456789":"id-lapak-a","987654321":"id-lapak-b"}`. Hanya satu app secret didukung per server.
4. Jalankan ulang server. Daftarkan URL HTTPS dengan jalur `/api/meta` dan token verifikasi yang sama di Meta. Aktifkan langganan pesan untuk akun terkait, izin yang diperlukan, dan peninjauan aplikasi sesuai status akun.
5. Uji pesan teks dan cek draf di **Chat masuk**. Permintaan POST harus memiliki tanda tangan HMAC SHA-256 yang sesuai. ID pesan dipakai untuk menangani pengiriman berulang. Pesan yang memuat menu atau kata terkait pemesanan masuk sebagai draf. Selesaikan pemeriksaan sebelum menyimpan. Isi asli draf dihapus saat disimpan atau diabaikan.

Integrasi telah diuji dengan contoh payload lokal. Pengiriman dari akun Meta sungguhan tetap perlu diuji setelah penyiapan. Lampiran, pesan suara dan balasan otomatis belum didukung. Sebelum layanan dibuka untuk umum, siapkan verifikasi pemilik, pemulihan akun, pemantauan trafik, kebijakan retensi dan penghapusan data, persetujuan pelanggan, serta pemeriksaan manipulasi ranking. Biaya pihak ketiga mengikuti ketentuan masing-masing penyedia.

## Pengujian dan aset

Jalankan `npm.cmd test` untuk pengujian fungsi dan API menggunakan database sementara. Jalankan `npm.cmd run build` sebelum uji tampilan. Sumber foto, nama fotografer, perubahan dan lisensi tersedia di [kredit](public/credits.txt). Ikon kategori memakai [lisensi Microsoft Fluent Emoji](public/icons/license.txt). Ilustrasi gerobak dan logo berupa SVG lokal.
