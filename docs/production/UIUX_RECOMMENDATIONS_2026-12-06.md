# Rekomendasi UI/UX — 2026-12-06 (item 10)

Dasar: pengamatan selama pengujian peramban 8 peran (desktop 1440, mobile 390). Belum ada tinjauan visual menyeluruh tablet/semua halaman; daftar ini belum lengkap.

## Sudah diimplementasikan (kecil)
| Elemen | Masalah | Perbaikan |
|---|---|---|
| Badge "Belum Konfirmasi" | Kontras rendah di header kartu | Pengecualian badge dari penimpaan warna header |
| Tombol pencarian mobile | Langsung berpindah halaman | Membuka panel pencarian |
| Formulir rapat | Galat tanpa fokus/pesan jelas | Fokus ke isian pertama yang salah, pesan per isian |
| Hapus jabatan | Tanpa konfirmasi | Dialog; penjelasan bila masih dipakai |
| Aksi notifikasi | Label generik | Label sesuai tipe/izin |
| Sesi diakhiri admin | Pengguna tidak diberi tahu | Dialog real-time akurat + pekerjaan tersimpan dapat dilanjutkan |
| Formulir rapat | Isian hilang bila sesi berakhir | Simpan otomatis di server + pilihan lanjut/buang |

## Belum diimplementasikan
| Prioritas | Halaman/elemen | Masalah | Rekomendasi | Lingkup | Dampak logika bisnis |
|---|---|---|---|---|---|
| High | Daftar rapat/notulen/arsip | Seluruh data dimuat di klien | Paginasi sisi server + filter | Besar | Tidak ada (perlu perubahan query) |
| High | Notulen cetak laporan | Tanpa logo/kop | Pakai `MinuteLetterhead` pada `buildPrintHtml` | Sedang | Tidak ada |
| Medium | Tablet (768–1024) | Belum ditinjau sistematis | Audit tata letak per halaman | Sedang | Tidak ada |
| Medium | Halaman `/akses-ditolak` | Hanya pesan | Tautan ke halaman beranda peran + cara mengajukan akses | Kecil | Perlu keputusan 12B |
| Low | Notulen/tindak lanjut | Belum ada draf server-side selain notulen | Perluas `work_drafts` | Sedang | Tidak ada |
| Medium | Beranda Super Admin | Tidak ada penanda permintaan akses baru | Lencana jumlah permintaan | Kecil | Tidak ada |

Perancangan ulang besar (navigasi, akses sementara, penyimpanan pekerjaan) memerlukan persetujuan Anda sebelum dikerjakan.
