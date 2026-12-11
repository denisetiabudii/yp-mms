# Rancangan: jabatan per node organisasi, role terikat jabatan, Super Admin bertingkat

Status: **RANCANGAN, belum disetujui, belum ada yang dikerjakan.** Dibuat 2026-12-11 atas usul pemilik. Menyimpang dari PRD v1.0 bagian 5 dan 6 ("Jabatan tidak sama dengan role aplikasi"), jadi sebaiknya klien diberi tahu sebelum diterapkan di produksi.

## 1. Masalah yang ditemukan

- `profiles.role` (enum `app_role`) menentukan seluruh hak akses; `user_assignments` hanya menaruh akun di node organisasi dengan `position_id`; `positions` hanya berisi nama. Jabatan tidak punya kaitan dengan role.
- Akibatnya akun berrole Staff dapat diberi jabatan "CEO", dan akun berrole Manager sudah ada yang berjabatan "CEO" di data dev. Label di layar menyesatkan.
- Role dan jabatan memakai nama yang sama (Direktur, Manager, Kepala Divisi, Staff), padahal bobotnya beda.
- Super Admin bersifat global (32 fungsi dan 19 kebijakan RLS memeriksa `is_super_admin`), tidak mengenal unit.

## 2. Keputusan pemilik (2026-12-11)

1. Jabatan bertingkat mengikuti struktur: grup induk dan setiap unit, departemen, dan divisi punya daftar jabatannya sendiri.
2. Role aplikasi dipilih dari daftar aplikasi dan terikat pada jabatan.
3. Ada Super Admin Grup dan Super Admin Unit.
4. Hanya Super Admin Grup yang mengangkat dan memberhentikan Super Admin Unit.
5. Super Admin Unit boleh melihat audit log kejadian di unitnya saja.
6. Rancangan tertulis disetujui dulu sebelum dikerjakan.
7. Jabatan tingkat grup TIDAK otomatis melihat rapat Internal unit. Melihat Internal lintas unit hanya untuk CEO dan jabatan grup yang secara tegas ditetapkan; jabatan grup lain diperlakukan seperti jabatan unit biasa (melihat rapat yang diundang atau diberi akses).
8. Kedalaman Super Admin dapat diatur per unit sesuai kesediaan unit (lihat 3.3a). Tafsiran dikonfirmasi pemilik 2026-12-11.
9. Pengaturan administrasi bertingkat tetapi tidak dipaksakan: unit tidak wajib punya Super Admin sendiri, karena fasilitas tiap unit berbeda. Unit tanpa Super Admin Unit diurus langsung oleh Super Admin Grup (lihat 3.3b).

## 3. Model yang diusulkan

### 3.1 Jabatan per node
- Tabel baru `node_positions (id, org_node_id, name, app_role, is_active, sort_order)`; nama unik per node.
- `app_role` diambil dari daftar yang boleh dipegang lewat jabatan: `ceo`, `direktur_unit`, `manager`, `kepala_divisi`, `staff`, dan `super_admin` (lihat 3.3).
- **Setiap tingkat, termasuk grup induk, memiliki struktur jabatan lengkap**: semua role aplikasi (selain Notulis dan Pimpinan Rapat, lihat 3.4) dapat dipasang sebagai jabatan di node mana pun. Grup punya jabatannya sendiri (contoh: CEO, Direktur Eksekutif, Manager Grup, Kepala Divisi Grup, Staff Grup) sehingga dapat mengoordinasi antar unit; unit, departemen, dan divisi memiliki jabatan masing-masing. Aturan "jabatan apa boleh di tingkat apa" disimpan sebagai data (daftar kombinasi yang diizinkan, dapat disesuaikan), bukan ditanam di kode.
- **Cakupan menurun:** jabatan di sebuah node berlaku untuk node itu dan seluruh turunannya. Jabatan tingkat grup mencakup semua unit di bawahnya; jabatan tingkat unit hanya unit itu dan turunannya. Ini yang memungkinkan grup mengatur antar unit.
- Batas yang tidak berubah: rapat Rahasia tetap hanya untuk yang diberi izin eksplisit (PRD 5.1: CEO tidak otomatis membuka rapat rahasia), dan hak mengedit tetap dari pemilik rapat.
- `user_assignments.position_id` diganti menjadi `node_position_id` (wajib); node penugasan harus sama dengan node jabatan (kendala basis data).

### 3.2 Role akun dihitung dari penugasan
- `profiles.role` tidak lagi diisi manual. Role efektif dihitung per penugasan: hak di sebuah node hanya dari jabatan di node itu (dan turunan sesuai cakupan role seperti sekarang).
- Fungsi `my_role()` dipertahankan untuk kompatibilitas dengan mengembalikan role tertinggi dari penugasan aktif; fungsi yang butuh cakupan memakai `my_org_scope()` per role.
- **Keputusan terbuka:** role tertinggi atau per penugasan untuk akun dengan beberapa penugasan. Saran: per penugasan.

### 3.3 Super Admin bertingkat
- **Super Admin Grup:** jabatan `super_admin` di node `grup`. Mengelola seluruh struktur, membuat dan menonaktifkan unit, mengangkat Super Admin Unit, melihat audit lintas unit, pengaturan sistem. Satu Super Admin Grup aktif wajib ada.
- **Super Admin Unit:** jabatan `super_admin` di node `unit`. Mengelola departemen dan divisi di bawah unitnya, akun dan penugasan di unitnya, serta melihat audit kejadian di unitnya. Tidak dapat: membuat atau menonaktifkan unit, mengangkat atau memberhentikan Super Admin (termasuk di unitnya), melihat unit lain, mengubah pengaturan sistem.
- Keduanya tetap tanpa wewenang atas isi rapat, notulen, dan tugas (aturan lama, tidak berubah): tidak dapat menjadi pimpinan, notulis, peserta, penanggung jawab, dan seterusnya.
- Fungsi baru `my_admin_scope()`: himpunan node yang dikelola pemanggil (seluruh pohon untuk Super Admin Grup; subpohon unit untuk Super Admin Unit). Semua fungsi `admin_*` dan kebijakan RLS administratif memeriksa node sasaran terhadap himpunan itu, bukan lagi sekadar `is_super_admin()`.

### 3.3a Kedalaman Super Admin per unit (usul pemilik, tafsiran perlu dikonfirmasi)
- Setiap unit punya pengaturan `admin_depth`: **"unit"** (hanya satu tingkat Super Admin di unit itu; seluruh departemen dan divisi dikelola Super Admin Unit) atau **"divisi"** (Super Admin Unit boleh mendelegasikan Super Admin tingkat departemen atau divisi, masing-masing hanya untuk subpohonnya).
- Nilai awal "unit". Yang mengubahnya adalah Super Admin Grup, atas kesediaan unit; perubahan dicatat di audit.
- Super Admin tingkat departemen atau divisi memiliki batas yang sama seperti Super Admin Unit tetapi hanya untuk subpohonnya, dan tidak dapat mengangkat Super Admin lain. Pengangkatan Super Admin turunan dilakukan Super Admin Unit pada unit yang berkedalaman "divisi".
- Menurunkan kedalaman dari "divisi" ke "unit" mencabut Super Admin turunan yang ada (dengan pemberitahuan dan audit).

### 3.3b Unit tanpa Super Admin sendiri (tidak dipaksakan)
- Super Admin Unit bersifat opsional. Unit yang tidak punya (atau belum punya) Super Admin Unit otomatis diurus langsung oleh Super Admin Grup: pengguna, penugasan, jabatan, struktur turunan, audit unit itu, dan koordinasi rapatnya.
- Tidak ada "lubang" kewenangan: cakupan administrasi sebuah node = Super Admin terdekat ke atas di pohon; bila tidak ada sampai unit, jatuh ke Super Admin Grup. `my_admin_scope()` dihitung dengan aturan ini.
- Bila Super Admin Unit terakhir dinonaktifkan atau dihapus, pengurusannya otomatis kembali ke Super Admin Grup, dengan pemberitahuan dan catatan audit, tanpa pemblokiran penonaktifan (berbeda dari Super Admin Grup yang wajib minimal satu).
- Unit tetap dapat memilih kedalaman (3.3a) hanya bila punya Super Admin Unit; unit tanpa Super Admin Unit tidak memiliki Super Admin turunan.

### 3.4 Notulis dan Pimpinan Rapat
- Keduanya peran per rapat, bukan jabatan. Dikeluarkan dari daftar role akun; penunjukannya tetap lewat rapat (kolom `notetaker_id`, `leader_id`). Dampak ke data lama: akun berrole `notulis` atau `pimpinan_rapat` dipetakan ke jabatan `staff` di node penugasannya. **Keputusan terbuka**, perlu persetujuan.

### 3.5 Pilihan orang di formulir rapat (manfaat bagi pengguna)
- Dropdown penanggung jawab, pimpinan, notulis, dan peserta menampilkan orang yang ditugaskan di unit rapat dan turunannya, berlabel "Jabatan · Node" (contoh: "Manager · Departemen Program"). Rapat tingkat grup memakai seluruh grup.
- Penanggung jawab rapat hanya yang layak di node rapat (aturan sekarang tidak berubah).
- Rapat lintas unit: pimpinan, notulis, dan peserta dari unit lain ditambah lewat pilihan tegas "Tambah dari unit lain" dan diberi label unit asal. **Keputusan terbuka (#5):** apakah itu dibolehkan atau dibatasi ketat per unit.

## 4. Migrasi data lama (usulan)

1. Buat `node_positions` dari pasangan (node penugasan, jabatan) yang sudah ada; role diisi dari `profiles.role` akun yang memegangnya.
2. Akun yang tidak konsisten (contoh: role Manager berjabatan CEO) dicatat di laporan; role dipertahankan, jabatan dipindah ke jabatan yang selaras; daftar laporan diserahkan ke pemilik untuk dikoreksi.
3. Super Admin yang ada menjadi Super Admin Grup. Super Admin Unit dibuat setelah itu oleh Super Admin Grup.
4. Pemeriksaan sebelum dan sesudah: jumlah akun, cakupan lihat, dan hak kelola setiap akun harus sama (tes kesetaraan seperti `visibility-equivalence`).

## 5. Dampak

- Basis data: tabel dan kendala baru, perubahan `user_assignments`, `my_role`, `my_org_scope`, `is_eligible_manager`, 32 fungsi dan 19 kebijakan yang menyebut Super Admin, fungsi `admin_*`.
- Aplikasi: halaman Organisasi (kelola jabatan per node), Pengguna (pilih jabatan dari node, bukan ketik role), Audit Log (filter cakupan), Koordinasi Rapat (per unit), ±35 berkas yang menyebut `super_admin`.
- Mode Demo: kebijakan domain, data awal, dan halaman yang sama harus disamakan (kewajiban Demo = Produksi).
- Uji: tes RLS dan paritas diperluas; uji lintas unit untuk Super Admin Unit (tidak boleh melihat atau mengubah unit lain).
- Panduan uji dan PRD addendum diperbarui.

## 6. Tahapan yang diusulkan (masing-masing migrasi dan tes terpisah, disetujui satu per satu)

1. **Tahap A** — `node_positions` + penugasan memilih jabatan per node + validasi tingkat. Role akun masih diisi manual tetapi diperiksa selaras dengan jabatan.
2. **Tahap B** — role akun dihitung dari penugasan; migrasi data lama dan laporan ketidakselarasan.
3. **Tahap C** — `my_admin_scope()`, Super Admin Unit, pembatasan semua fungsi `admin_*` dan audit per unit.
4. **Tahap D** — Demo, UI, panduan uji, dokumen PRD addendum.

## 7. Keputusan yang masih terbuka

| # | Pertanyaan | Saran |
|---|---|---|
| 1 | Akun dengan beberapa penugasan: role tertinggi atau per penugasan | Per penugasan |
| 2 | Notulis dan Pimpinan Rapat tidak lagi role akun | Setuju (3.4) |
| 3 | Data lama dipetakan otomatis atau diatur ulang manual | Otomatis + laporan |
| 5 | Rapat lintas unit: peserta dari unit lain boleh lewat "Tambah dari unit lain" | Boleh, berlabel unit asal |
| 6 | ~~Jabatan tingkat grup melihat rapat Internal seluruh unit~~ | **Diputuskan (butir 7): tidak otomatis** |
| 7 | ~~Tafsiran kedalaman Super Admin (3.3a)~~ | **Dikonfirmasi pemilik** |
| 4 | Pemberitahuan ke klien karena menyimpang dari PRD | Ya, sebelum diterapkan di produksi |

## 8. Risiko

- Perubahan menyentuh inti otorisasi; kesalahan dapat membuka atau menutup akses secara tidak sengaja. Mitigasi: tes kesetaraan sebelum dan sesudah, tahap kecil, uji 8 akun seperti migrasi sebelumnya.
- Kehilangan akses admin bila pemetaan Super Admin salah. Mitigasi: migrasi menolak berjalan bila tidak ada Super Admin Grup aktif sesudahnya.
