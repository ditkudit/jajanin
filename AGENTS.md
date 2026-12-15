# Pengiriman update Jajanin

Untuk setiap update yang sudah selesai dan diminta pemilik, periksa diff dan jalankan `npm run ship -- "jenis: ringkasan perubahan" daftar-file` dari `main`. Di PowerShell gunakan `npm.cmd`. Perintah ini menguji aplikasi sebelum commit dan push ke `ditkudit/jajanin`. Jika hanya file tugas yang sudah di-stage, hilangkan daftar file. Ikuti instruksi terbaru pemilik jika pengiriman diminta ditunda.

Jaga satu commit per perubahan yang utuh. Jangan sertakan perubahan orang lain, data pelanggan, file rahasia, atau hasil build di main. Setelah push, periksa hasil GitHub Actions untuk commit tersebut. Laporkan status rilis GitHub dan status pemasangan VM secara terpisah.
