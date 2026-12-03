# Matriks Uji per Role (Mode Demo)

Rangkuman perilaku yang **benar-benar diterapkan** untuk delapan role. Sumber: PRD bagian 5 dan 5.1, aturan di kode
(`src/domain/policy.ts`, `src/lib/auth/capabilities.ts`, perintah domain) yang diuji otomatis terhadap fungsi database
`can_view_meeting()`, dan pengamatan di browser pada data demo versi 2 (tanggal simulasi 10 Nov 2026).

> Mode Demo adalah **simulasi** otorisasi, bukan keamanan produksi. Keamanan produksi tetap autentikasi Supabase, RLS, dan
> pemeriksaan sisi server. Warna role hanya pengenal dan **tidak** berarti izin tambahan.
> Dua pengguna dengan role sama dapat melihat hal berbeda bila penugasan organisasinya berbeda (cakupan), jadi hasil di bawah
> berlaku untuk **akun demo yang disebut**.

## Akun dan penugasan

| Role | Email | Penugasan | Cakupan organisasi |
|---|---|---|---|
| super_admin | `super-admin@demo.invalid` | tidak ada | Administrasi: semua. Isi rapat: hanya yang terlibat/diberi izin (tidak ada) |
| ceo | `ceo@demo.invalid` | Yuk Peduli Grup | seluruh grup (node induk) |
| direktur_unit | `direktur-unit@demo.invalid` | LAZ Yuk Peduli | unit LAZ dan turunannya |
| manager | `manager@demo.invalid` | departemen Program | Program dan divisi di bawahnya |
| kepala_divisi | `kepala-divisi@demo.invalid` | departemen Fundraising | Fundraising dan divisinya |
| notulis | `notulis@demo.invalid` | LAZ (unit) | LAZ, tetapi rapat Internal hanya bila terlibat (bukan role pemegang kewenangan) |
| staff | `staff@demo.invalid` | departemen Program | Program; rapat Umum LAZ; rapat yang diikuti |
| pimpinan_rapat | `pimpinan-rapat@demo.invalid` | LAZ (Koordinator) | rapat Umum LAZ dan yang dipimpin/diikuti |

Kata sandi: lihat `docs/demo-mode/README.md` (pola `Demo-<slug>-2026`).

## Aturan keterlihatan rapat (berlaku untuk semua role)

1. **Terlibat** (pimpinan, notulis, peserta, atau pemegang izin eksplisit) → selalu melihat, termasuk Rahasia.
2. **Umum** → anggota unit rapat.
3. **Internal** → hanya role CEO / Direktur Unit / Manager / Kepala Divisi **dan** node rapat berada dalam cakupan penugasannya.
4. **Rahasia** → hanya jalur 1. Super Admin dan CEO **tidak** otomatis (keputusan interim D1).

## Ringkasan per role

Angka diamati di browser pada seed v2 (halaman Rapat/Notulen/Tindak Lanjut/Keputusan, "Menampilkan … dari …").

| | super_admin | ceo | direktur_unit | manager | kepala_divisi | notulis | pimpinan_rapat | staff |
|---|---|---|---|---|---|---|---|---|
| Item sidebar | **3** (hanya administrasi; 13 bila terlibat pada rekaman) | 10 | 10 | 10 | 10 | 10 | 10 | 10 |
| Organisasi, Pengguna & Hak Akses, Audit Log | **tampil** | tersembunyi | tersembunyi | tersembunyi | tersembunyi | tersembunyi | tersembunyi | tersembunyi |
| Rapat terlihat | 0 | 28 | 18 | 11 | 8 | 13 | 8 | 6 |
| Notulen terlihat | 0 | 13 | 7 | 5 | 3 | 6 | 5 | 3 |
| Tindak lanjut terlihat | 0 | 14 | 10 | 6 | 4 | 8 | 8 | 5 |
| Keputusan terlihat | 0 | 21 | 14 | 10 | 6 | 12 | 11 | 7 |
| Rapat hari ini (dasbor) | 0 | 3 | 3 | 2 | 2 | 2 | 0 | 1 |
| Tombol **Buat Rapat** dan halaman form (demo) | tidak | tidak | **ya** | **ya** | **ya** | tidak | tidak | tidak |
| Ubah/Batalkan/Kehadiran rapat | tidak | tidak | ya, rapat dalam cakupan | ya, dalam cakupan | ya, dalam cakupan | tidak | mulai/selesaikan rapat yang ia pimpin | kehadiran milik sendiri |
| Menyusun & kirim notulen | tidak | tidak | tidak | tidak | tidak | **ya**, rapat yang ditugaskan, status draft/revisi/ditolak | tidak | tidak |
| Setujui / Minta revisi / Tolak | tidak | tidak | tidak* | tidak | tidak | tidak | **ya**, hanya rapat yang ia pimpin, status Menunggu Tinjauan | tidak |
| Buat action item (tombol dan halaman hanya tampil bila berwenang) | tidak | hanya instruksi langsung (tanpa rapat)** | ya (dari rapat dalam cakupan; juga instruksi langsung) | ya | ya | ya (rapat yang ia notulisi) | ya (rapat yang ia pimpin) | tidak |
| Perbarui progres tugas | tidak | tidak | PIC/pengelola | PIC/pengelola | PIC/pengelola | PIC | PIC/verifikator | **PIC** |
| Verifikasi tugas | tidak | hanya bila ditetapkan verifikator | hanya bila verifikator | hanya bila verifikator | hanya bila verifikator | hanya bila verifikator | hanya bila verifikator (bukan PIC) | hanya bila verifikator |
| Kelola organisasi/pengguna/role/audit | **ya** | tidak | tidak | tidak | tidak | tidak | tidak | tidak |
| Pencarian global: pengguna | **ya** | tidak | tidak | tidak | tidak | tidak | tidak | tidak |
| Pencarian global: rapat/notulen/keputusan/tugas | tidak (0) | ya, dalam hak akses | idem | idem | idem | idem | idem | idem |
| Akses langsung ke `/demo/users`, `/demo/organization`, `/demo/audit-log` | ya | **Akses ditolak** | Akses ditolak | Akses ditolak | Akses ditolak | Akses ditolak | Akses ditolak | Akses ditolak |

\* PRD §5 menyebut Direktur/Mudir "menyetujui notulen sesuai alur", tetapi alur persetujuan resmi belum diputuskan (PRD 20.2); demo
hanya mengizinkan pimpinan rapat tiap rapat. \*\* Instruksi langsung tanpa rapat hanya untuk CEO dan Direktur Unit di kode; membuat dari rapat bergantung pada
keterlibatan/kewenangan atas rapat itu (pimpinan, notulis, atau pengelola rapat).

## Detail pengujian per role

### super_admin (`super-admin@demo.invalid`)
- **Modul tersedia:** hanya 3 item administrasi (menu alur kerja disembunyikan; rute alur kerja menampilkan "Halaman tidak tersedia"; halaman awal = Organisasi), kecuali ia terlibat pada suatu rapat lewat izin akses eksplisit; Organisasi, Pengguna & Hak Akses (termasuk matriks hak akses hanya-baca), Audit Log.
- **Hanya-baca / terbatas:** tidak melihat isi rapat apa pun (0 rapat) karena tidak terlibat dan tidak ada akses otomatis.
- **Aksi:** tambah/ubah/nonaktifkan node organisasi; undang pengguna (lokal, **tidak mengirim email**); ubah role, status, profil, penugasan; ekspor Log Aktivitas.
- **Uji penting:** (1) dasbor semua 0 — ini disengaja; (2) cari `rapat` → tanpa hasil rapat; (3) ubah role seorang pengguna lalu cek entri "Ubah role" (role pelaku saat aksi tersimpan); (4) tidak dapat menonaktifkan/menurunkan Super Admin terakhir.
- **URL langsung:** `/demo/meetings/mtg-103` → tidak ditemukan.

### ceo (`ceo@demo.invalid`)
- **Modul:** 10 item kerja. **Dasbor lintas unit** (rapat hari ini 3 pada seed). Notulen disetujui terkirim sebagai ringkasan notifikasi.
- **Hanya-baca:** tidak dapat membuat/mengubah rapat atau menyusun/menyetujui notulen.
- **Rahasia:** hanya `[DEMO] Rapat Rahasia Direksi LAZ` (izin eksplisit seed). Hapus izin (sebagai Direktur) → rapat itu hilang dari CEO.
- **URL langsung:** `/demo/users` → Akses ditolak.

### direktur_unit (`direktur-unit@demo.invalid`)
- **Modul:** 10 item; buat/kelola rapat di LAZ dan turunannya; beri/cabut izin akses rapat.
- **Tidak boleh:** membuat rapat di unit lain (mis. Wakaf) → ditolak walau form menampilkan pengguna Wakaf.
- **Uji penting:** rapat Internal Wakaf/TKQ/RTQ/Kemasjidan tidak terlihat (18 rapat = LAZ saja + yang diikuti).

### manager (`manager@demo.invalid`)
- **Modul:** buat/kelola rapat departemen Program; pantau tugas Program. Tidak melihat rapat Internal departemen lain di LAZ (mis. Fundraising).
- **Uji penting:** **Buat Rapat** tampil; menyetujui notulen **tidak** tersedia; dapat mengubah PIC/deadline tugas rapat dalam cakupan dengan alasan.

### kepala_divisi (`kepala-divisi@demo.invalid`)
- **Modul:** buat/kelola rapat Fundraising; pantau action item Fundraising.
- **Uji penting:** tidak melihat rapat Internal Program; melihat rapat Umum LAZ.

### notulis (`notulis@demo.invalid`)
- **Modul:** menyusun draft notulen hanya untuk rapat yang ditugaskan; mengirim untuk review.
- **Tidak boleh:** menyetujui; membuat rapat; melihat Internal LAZ yang tidak ia ikuti (role bukan pemegang kewenangan).
- **Uji penting:** notulen `Evaluasi Anggaran Triwulan III` (draft) dapat disunting; notulen disetujui terkunci.

### pimpinan_rapat (`pimpinan-rapat@demo.invalid`)
- **Modul:** menyetujui / meminta revisi / menolak notulen rapat yang ia pimpin (status Menunggu Tinjauan); memulai/menyelesaikan rapat yang ia pimpin.
- **Tidak boleh:** menyetujui notulen rapat yang tidak ia pimpin; membuat rapat.
- **Uji penting:** `[DEMO] Evaluasi Bulanan Unit LAZ` (Setujui); persetujuan tidak ditahan bila keputusan "perlu tindak lanjut" belum punya action item (hanya ditandai dan diberi pemberitahuan); Dasbor "rapat hari ini" 0 (ia tidak terlibat di rapat hari ini).

### staff (`staff@demo.invalid`)
- **Modul:** melihat rapat yang diikuti dan rapat Umum LAZ; mengisi kehadiran sendiri; memperbarui progres tugas yang ia PIC-i.
- **Tidak boleh:** Buat Rapat, Ubah/Batalkan rapat, menyetujui, memverifikasi tugasnya sendiri.
- **Uji penting:** 6 rapat; tidak melihat Rahasia; `/demo/meetings/mtg-103` → tidak ditemukan; tidak ada saran pengguna di pencarian global.

## Aturan yang belum terdokumentasi atau belum diputuskan (jangan dinilai sebagai cacat)

| # | Hal | Keadaan sekarang | Perlu keputusan |
|---|---|---|---|
| 1 | Siapa boleh **membuat rapat** di produksi | Demo: Direktur Unit/Manager/Kepala Divisi dalam cakupan (PRD §5). Produksi: tombol terlihat semua role; belum ada penulisan ke database | Ya |
| 2 | Halaman `/demo/meetings/new` dan `/demo/action-items/new` untuk role tanpa kewenangan | **Disembunyikan** ("Halaman tidak tersedia") berdasarkan policy yang ada; simpan tetap ditolak di perintah domain | Tidak (terselesaikan; hanya demo) |
| 3 | Siapa boleh **membuat action item** | Pimpinan, notulis, pengelola rapat; instruksi langsung: CEO/Direktur | Ya (PRD tidak merinci) |
| 4 | Alur persetujuan notulen (satu langkah/berjenjang) | Satu langkah oleh pimpinan rapat | PRD 20.2 |
| 5 | Pimpinan/notulis harus berrole tertentu? | Hanya syarat: ditugaskan pada unit rapat | Ya |
| 6 | Administrator unit/departemen terdelegasi | Tidak ada; semua administrasi hanya Super Admin | Ya, dengan aturan pewarisan |
| 7 | Akses CEO/Super Admin ke rapat Rahasia | Tidak otomatis (interim D1) | PRD 20.2 |
| 8 | Role `auditor` (disebut di PRD §13) | Tidak ada di daftar role; Audit Log hanya Super Admin | Ya |
| 9 | Pengguna dengan beberapa penugasan | Cakupan = gabungan semua penugasan | Konfirmasi |

## Urutan uji role yang disarankan

1. super_admin (D7, C1, B8 sisi admin) → 2. staff (C4, D5, K5, K8) → 3. manager (E-bagian) → 4. notulis (F) → 5. pimpinan_rapat (F, H) →
6. kepala_divisi, direktur_unit (D) → 7. ceo (D4, K6, J1).

## Catatan eksekusi

| Role | Tanggal uji | Lulus | Gagal | Catatan |
|---|---|---|---|---|
| super_admin | | | | |
| ceo | | | | |
| direktur_unit | | | | |
| manager | | | | |
| kepala_divisi | | | | |
| notulis | | | | |
| pimpinan_rapat | | | | |
| staff | | | | |
