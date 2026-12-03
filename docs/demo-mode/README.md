# Mode Demo YP-MMS

Lingkungan uji lokal yang berjalan sepenuhnya di browser: **tanpa database, tanpa Supabase, tanpa email**. Data disimpan
di LocalStorage (Zustand `persist`), hanya untuk browser dan alamat situs yang sama (tidak ikut ke perangkat lain).
Tujuan: menguji seluruh alur aplikasi dan aturan bisnis sebelum integrasi database.

Bukan bukti keamanan produksi: kewenangan di sini adalah simulasi. Keamanan sebenarnya tetap autentikasi Supabase,
RLS, dan pemeriksaan sisi server.

## Mengaktifkan

1. Di `.env.local`: `NEXT_PUBLIC_DEMO_MODE_ENABLED=true` (hanya nilai persis `true`). Nilai dibakukan saat **build**.
2. `npm run dev`. Tombol **Mode Demo** tampil di pojok kanan bawah (juga di halaman login produksi).
3. **Muat Data Demo** → dialihkan ke `/demo/login`.

Tanpa flag, `/demo/*` tidak tersedia (dialihkan ke login seperti rute terlindungi lainnya), tombol tidak tampil, dan kode demo
tidak ikut ke bundel halaman produksi.

## Akun demo (sintetis, publik, hanya lokal)

| Role | Email | Kata sandi |
|---|---|---|
| super_admin | `super-admin@demo.invalid` | `Demo-super-admin-2026` |
| ceo | `ceo@demo.invalid` | `Demo-ceo-2026` |
| direktur_unit | `direktur-unit@demo.invalid` | `Demo-direktur-unit-2026` |
| manager | `manager@demo.invalid` | `Demo-manager-2026` |
| kepala_divisi | `kepala-divisi@demo.invalid` | `Demo-kepala-divisi-2026` |
| notulis | `notulis@demo.invalid` | `Demo-notulis-2026` |
| staff | `staff@demo.invalid` | `Demo-staff-2026` |
| pimpinan_rapat | `pimpinan-rapat@demo.invalid` | `Demo-pimpinan-rapat-2026` |

Panduan uji manual lengkap: `docs/testing/` (MANUAL_UAT_CHECKLIST, ROLE_TEST_MATRIX, END_TO_END_SCENARIOS; menggantikan `manual-test-matrix.md`).

Penugasan, aturan akses, dan asumsi: `feature-inventory.md`. Skenario uji: `manual-test-matrix.md`.

## Isi data demo (versi 2)

Satu dataset bersama (`src/data/demo/seed.ts` + `seed-rich.ts`), fiktif dan deterministik, dengan tanggal simulasi 10 Nov 2026:
29 rapat (hari ini, mendatang, lampau, berlangsung, dibatalkan; ada yang "Sampai Selesai"), 14 notulen (draft, menunggu review,
disetujui, revisi, ditolak), 23 keputusan, 17 tindak lanjut (semua status, termasuk terlambat, dialihkan, dibatalkan), 5 unit dengan
departemen dan divisi, 39 pengguna di 8 role (termasuk nonaktif dan diundang), 60 notifikasi tersimpan (ditambah pengingat turunan), dan 90 riwayat aktivitas dengan
role pelaku saat aksi. Semua halaman membaca data ini; tidak ada data per halaman.

**Data tersimpan dari versi lama:** aktivasi ditolak dengan pesan versi tidak cocok. Tekan **Reset Data Demo** sekali untuk memakai
data baru (data lama tidak dihapus otomatis).

## Siklus hidup

* **Awal**: OFF, tidak ada data.
* **Aktifkan**: pertama kali membuat data dari seed; selanjutnya memakai data tersimpan (tidak pernah menimpa).
* **Matikan**: keluar dari identitas demo; data, riwayat, dan versi tetap.
* **Reset** (dengan konfirmasi): data kembali ke seed, riwayat kosong (tanpa peristiwa reset), sesi dibersihkan, demo OFF.
* Versi data tersimpan berbeda dari versi aplikasi: aktivasi ditolak dengan pesan; data tidak dihapus otomatis.

## Arsitektur singkat

```
src/domain/            aturan bisnis adapter-netral: tipe (bentuk database), policy, validasi, perintah, selektor
src/data/demo/         seed deterministik, store Zustand + penyimpanan, autentikasi lokal
src/lib/demo/          flag (config.ts) dan jam simulasi (clock.ts)
src/components/demo/   Kontrol (tombol melayang), spanduk, hook, jembatan formulir -> perintah
src/app/demo/          pohon rute /demo (klien saja; tanpa sesi, Supabase, atau data server)
src/proxy.ts           satu pengecualian: persis /demo atau /demo/... dan hanya bila flag aktif
```

Layar yang sama dipakai produksi dan demo (awalan `/demo` lewat `AppLink`/`AppPathProvider`; data lewat props atau
`DataSourceProvider`). Perintah (`src/domain/commands/*`) adalah fungsi murni: otorisasi, validasi, perubahan, satu
peristiwa audit, notifikasi. Integrasi database nanti memakai ulang aturan, validasi, dan tipe ini; hanya penyimpanan
yang diganti.

## Keterbatasan yang diketahui

* LocalStorage: per browser dan origin, sekitar 5 MB, hilang bila data situs dihapus; tab lain diselaraskan lewat event `storage`.
* Lampiran: hanya tautan/catatan (tidak ada unggah berkas). Template notulen: satu template per agenda (belum per jenis rapat).
* Sebagian layar masih memakai data prototipe lama pada rute produksi (lihat laporan akhir); data lama dihapus pada tahap pembersihan.
* Pengujian tampilan di browser belum dijalankan otomatis (belum ada Playwright); gunakan `manual-test-matrix.md`.

## Simulasi Keamanan (Super Admin)

Menu **Simulasi Keamanan** (`/demo/security`) menyediakan 30 skenario ancaman tersimulasi, kampanye 7 tahap, dan konsol pemantauan. Ini simulasi lokal, bukan uji penetrasi dan bukan pemantauan nyata. Lihat [SECURITY_ATTACK_SIMULATION_REPORT.md](SECURITY_ATTACK_SIMULATION_REPORT.md).
