# Verifikasi wajah berkala: bahan keputusan

Status: **belum dibuat** (ditunda 10 Desember 2026). Usulan: verifikasi wajah setiap 5 jam; bila tidak dilakukan dalam 30 menit, pengguna otomatis keluar.

## Pilihan

| | Biometrik perangkat (passkey) | Pengenalan wajah lewat kamera |
|---|---|---|
| Cara kerja | Face ID, Windows Hello, atau kunci wajah/sidik jari ponsel memeriksa pemilik perangkat | Kamera memotret, sistem mencocokkan dengan foto wajah terdaftar |
| Data wajah disimpan aplikasi | Tidak | Ya |
| Kewajiban hukum | Ringan | Data wajah adalah data pribadi spesifik (UU Pelindungan Data Pribadi): perlu persetujuan, penilaian dampak, aturan simpan dan hapus |
| Biaya layanan | Tidak ada biaya layanan tambahan | Umumnya berbayar agar tidak bisa diakali dengan foto atau video |
| Syarat perangkat | Perangkat punya kunci layar biometrik atau PIN | Wajib ada kamera |
| Catatan | Pada sebagian perangkat yang dipakai sidik jari atau PIN, bukan wajah | Bisa salah menolak (cahaya, masker, kacamata) |

## Saran

Bila tujuannya memastikan orang yang memakai akun memang pemiliknya, **biometrik perangkat** sudah memenuhi tanpa biaya layanan dan tanpa menyimpan data wajah. Pengenalan wajah lewat kamera hanya diperlukan bila klien mewajibkan *wajah* secara khusus.

## Yang perlu diputuskan klien

1. Apakah harus wajah, atau cukup "pemilik perangkat" (wajah, sidik jari, atau PIN)?
2. Perangkat tanpa biometrik: boleh memakai kata sandi sebagai cadangan?
3. Berlaku untuk semua peran, atau hanya yang memegang rapat Rahasia?
4. Apakah 5 jam dan 30 menit sudah tepat (misalnya, orang yang sedang mengetik notulen akan diminta memverifikasi di tengah pekerjaan)?
