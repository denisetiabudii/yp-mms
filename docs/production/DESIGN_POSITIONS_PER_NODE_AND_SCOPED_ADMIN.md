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

### 3.6 Anak tidak mengakses data induk (keputusan pemilik 2026-12-11)
- Akun di node anak (unit, departemen, divisi) tidak dapat melihat atau mengakses data node induknya, untuk semua role, kecuali diberi izin akses oleh pihak induk yang berwenang. Arah akses bawaan hanya ke bawah (induk ke anak), tidak pernah ke atas.
- Konsekuensi pada aturan sekarang yang perlu dikoreksi: rapat Umum yang saat ini terlihat oleh seluruh anggota unit (termasuk rapat yang dibuat di node induk unit itu) harus dibatasi menurut node tempat orang itu ditugaskan dan turunannya.

### 3.7 Cakupan rapat per node (keputusan pemilik 2026-12-11)
- Rapat memilih sendiri node yang disertakan, berurutan ke bawah: rapat tingkat grup dapat menyertakan semua unit atau sebagian unit beserta departemen dan divisinya; rapat tingkat unit memilih departemen dan divisinya sendiri; dan seterusnya sampai divisi.
- Data: tabel cakupan rapat (meeting_nodes: rapat, node) yang menggantikan satu kolom org_node_id sebagai dasar siapa yang boleh melihat dan dipilih sebagai peserta; org_node_id tetap sebagai node pemilik rapat.

### 3.8 Wajib menyertakan minimal tiga pengguna dari induk (keputusan pemilik 2026-12-11)
- Wewenang induk atas informasi rapat tidak otomatis. Karena itu setiap rapat (Rahasia, Internal, maupun Umum) wajib menyertakan paling sedikit tiga pengguna dari node induk node pemilik rapat, supaya induk tidak kehilangan otoritas. Rapat tingkat grup (tanpa induk) dikecualikan.
- Penegakan di database (meeting_save dan perubahan peserta) dan di formulir; penghapusan peserta induk yang membuat jumlahnya kurang dari tiga ditolak.
- **Perlu diputuskan (lihat 7, #8 dan #9):** apakah "induk" berarti induk langsung saja atau seluruh rantai ke atas, apakah ketiga pengguna itu juga mendapat hak lihat dan hak edit atas rapat, dan bagaimana bila node induk memiliki kurang dari tiga pengguna aktif.

### 3.9 Super Admin induk dan Super Admin anak: lihat boleh, ubah perlu persetujuan CEO (keputusan pemilik 2026-12-11)
- Super Admin induk dapat **melihat** semua pengguna di cakupannya. Ia **tidak dapat mengedit** akun yang berada di bawah pengurusan Super Admin anak (unit yang punya Super Admin Unit): pengelolaan sehari-hari akun itu hanya oleh Super Admin anaknya.
- Tindakan Super Admin induk atas **Super Admin di bawahnya** (menghapus, menonaktifkan, mencabut jabatan, mengubah role) tidak boleh sewenang-wenang: wajib disertai **bukti persetujuan CEO** (atau pihak berwenang yang ditetapkan).
- Usul pemilik: memasukkan kata sandi CEO sebagai bukti. **Catatan keamanan:** kata sandi CEO tidak boleh diketik oleh orang lain. Itu berbagi kredensial, tidak membuktikan CEO yang menyetujui, dan membuat Super Admin mampu menyamar sebagai CEO. Usulan pengganti (lebih kuat, tujuannya sama):
  1. **Persetujuan CEO di dalam aplikasi (disarankan).** Super Admin mengajukan permintaan (tindakan, sasaran, alasan). CEO menerima notifikasi, membuka permintaan, lalu menyetujui dengan **memasukkan kata sandinya sendiri di sesinya sendiri** (verifikasi ulang). Persetujuan terikat pada satu tindakan dan satu sasaran, berlaku singkat (misal 30 menit), sekali pakai, dan dicatat di audit beserta alasan.
  2. **Kode sekali pakai ke CEO.** Sistem mengirim kode ke e-mail atau WhatsApp CEO; Super Admin menerima kode itu dari CEO secara lisan dan memasukkannya. Sederhana, tetapi kode dapat disalin dan CEO tidak melihat konteks tindakan.
  3. **Dua persetujuan.** Selain CEO, satu Super Admin Grup lain menyetujui (prinsip empat mata) untuk tindakan tanpa CEO.
- Berlaku juga untuk: Super Admin Grup lain (tidak ada yang dapat menghapus Super Admin Grup sendirian). CEO yang dinonaktifkan atau tidak tersedia: persetujuan beralih ke pihak berwenang cadangan yang ditetapkan (keputusan #11).
- Audit: setiap tindakan yang memakai persetujuan mencatat pengaju, penyetuju, tindakan, sasaran, dan waktu; tanpa menyimpan kata sandi apa pun.

### 3.10 Perpindahan personel antar unit lewat permintaan berjenjang (keputusan pemilik 2026-12-11)
Skenario contoh: Unit B kekurangan Manager, Unit A kelebihan Manager, keduanya di bawah Grup. Tidak ada Super Admin yang memindahkan orang sepihak; setiap langkah memerlukan persetujuan pihak berwenang di tingkatnya.

1. **Permintaan kebutuhan.** Super Admin Unit B mengajukan permintaan ke Super Admin Grup (jabatan dan jumlah yang dibutuhkan, alasan), dengan persetujuan pihak berwenang Unit B (mis. Direktur/Mudir Unit B).
2. **Pencarian kandidat.** Super Admin Grup melihat daftar pengguna lintas unit (hak lihat, bukan ubah; lihat 3.9) dan memilih unit yang kelebihan, misalnya Unit A.
3. **Permintaan ke unit sumber.** Super Admin Grup mengirim permintaan ke Super Admin Unit A (siapa, jabatan apa, untuk unit mana).
4. **Keputusan unit sumber.** Super Admin Unit A menyetujui atau menolak, dengan persetujuan pihak berwenang Unit A (mis. Direktur/Mudir Unit A) dan alasan tercatat. Penolakan mengakhiri permintaan dan memberi tahu semua pihak.
5. **Izin pemindahan.** Bila disetujui, Unit A memberi izin pemindahan atas persetujuan pihak berwenang yang terkait; izin berlaku terbatas waktu dan untuk satu orang dan satu tujuan.
6. **Eksekusi.** Super Admin Grup melaksanakan pemindahan (penugasan lama berakhir di Unit A, penugasan baru dibuat di Unit B) dengan persetujuan pihak induk (CEO atau yang berwenang) dan pihak Unit B. Orang yang dipindahkan diberi tahu dan sesinya diakhiri, seperti perubahan penugasan sekarang.
7. **Jejak.** Seluruh rantai (pengaju, penyetuju tiap tingkat, waktu, alasan) tersimpan sebagai satu catatan permintaan dan di audit log. Rapat dan tugas yang menjadi tanggung jawab orang itu di Unit A diserahkan lebih dulu (mekanisme penggantian penanggung jawab yang sudah ada); pemindahan ditolak bila akan membuat rapat Rahasia tanpa pengelola.

Bentuk persetujuan pihak berwenang memakai mekanisme 3.9 (persetujuan di aplikasi dengan verifikasi ulang kata sandi penyetuju sendiri). Tabel baru: permintaan perpindahan (staff_transfer_requests) berstatus bertahap beserta persetujuan per tingkat.

**Akun uji untuk skenario ini** (dibuat setelah Tahap H siap, di database dev dan Demo): Super Admin Grup, Super Admin Unit A, Super Admin Unit B, CEO, Direktur/Mudir Unit A, Direktur/Mudir Unit B, beberapa Manager di Unit A, tidak ada Manager di Unit B, dan staf biasa pembanding. Panduan uji ditambah bagian skenario ini lengkap dengan langkah dan hasil yang diharapkan.

### 3.2a Status pelaksanaan Tahap B (2026-12-11)
- **B1 (M57, `20270104000000_role_follows_position`):** role akun diturunkan dari jabatan tertinggi yang dipegang (fungsi `derived_account_role`, pemicu `user_assignments_sync_role`). Role tidak lagi diatur manual selain Super Admin (diberikan atau dicabut). Mengubah role sebuah jabatan menyelaraskan semua pemegangnya. `admin_realign_account_roles()` menyelaraskan akun lama yang rolenya belum mengikuti jabatan (tombol di kartu Jabatan per Unit). Akun lama berrole Notulis atau Pimpinan Rapat pada jabatan setara Staff dibiarkan; akun baru tidak diberi role itu.
- **Sesi (M58, `20270105000000_session_max_age`):** permintaan pemilik 2026-12-11. Sesi hanya berlaku 8 jam sejak masuk (dapat diubah Super Admin, 1-72 jam); sesudahnya `is_session_valid()` menolak semua permintaan sehingga pengguna wajib masuk lagi. Kata sandi tersimpan sebagai hash bcrypt dengan salt acak di Supabase Auth; aplikasi tidak menyimpan atau mencatat kata sandi.
- **B2 (M59, `20270106000000_role_scope_per_assignment`):** hak berbasis role memakai cakupan dari penugasan yang jabatannya memberi role itu (`user_assignment_roles`, `user_role_scope`, `my_role_scope`). Manager di departemen A dan Staff di departemen B berhak Manager hanya di A. Berlaku untuk: melihat rapat Internal, membuat rapat, menjadi penanggung jawab yang layak, dan instruksi langsung/tugas tanpa rapat (CEO dan Direktur). Cakupan rapat Umum (unit) tidak berubah. Akun yang rolenya belum selaras dengan jabatan (data lama) tetap diperlakukan seperti sebelumnya sampai diselaraskan.

### 3.3c Status pelaksanaan Tahap C dan G (2026-12-11)
- **C (M60, `20270107000000_scoped_super_admin`):** tabel `admin_scopes` (Super Admin Unit/turunan = super_admin dengan baris cakupan; Super Admin Grup = tanpa baris), kolom `org_nodes.admin_depth`. **Gagal-tertutup:** `is_super_admin()` kini berarti Super Admin Grup; semua fungsi dan kebijakan yang tidak sengaja dibuka otomatis tertutup bagi Super Admin Unit (pengaturan global, jenis rapat, audit, kesehatan sistem, dan seterusnya). Dibuka dengan pemeriksaan cakupan: daftar dan ubah pengguna, status aktif, penugasan, struktur organisasi di bawah unit, jabatan per node, undangan. Super Admin Grup melihat semua akun tetapi tidak mengubah akun di unit yang punya Super Admin aktif (3.9); bila Super Admin Unit dinonaktifkan atau kehilangan role, unit kembali diurus langsung oleh grup (3.3b). Minimal satu Super Admin GRUP aktif wajib ada. Penunjukan: `admin_set_node_admin`, `admin_remove_node_admin`, `admin_set_unit_admin_depth` (Super Admin turunan hanya pada unit berkedalaman "divisi", ditunjuk Super Admin unitnya).
- **G (M61, `20270108000000_admin_approvals`):** `admin_approvals`; mencabut Super Admin, menonaktifkan atau menghapus akun Super Admin, mengubah cakupannya, dan mencabut role dari Super Admin wajib persetujuan CEO (30 menit, sekali pakai, terikat satu tindakan/sasaran/pemohon). CEO menyetujui dengan kata sandinya SENDIRI: server memverifikasi lewat klien tanpa sesi dan mencatatnya dengan kunci rahasia (`approval_record_reauth`, hanya service_role); keputusan hanya sah bila verifikasi baru (5 menit) dan tidak oleh pemohon. Tanpa CEO aktif, Super Admin Grup lain (bukan pemohon) menyetujui. Halaman: Persetujuan Admin (Produksi dan Demo).
- **Belum:** audit log per unit (audit_logs belum memuat node; Super Admin Unit belum membaca audit), pemberitahuan khusus Super Admin Grup untuk peringatan global (rapat tanpa penanggung jawab), dan penyetuju per unit selain CEO (keputusan #12; diselesaikan di 3.8f).

### 3.9a Perluasan (keputusan pemilik 2026-12-12): SEMUA perubahan hak akses perlu persetujuan, penyetuju menurut kewenangan
- **Cakupan (M62, `20270109000000`):** penugasan (jabatan), aktivasi/nonaktif/hapus akun, role akun, jabatan per node, penyelarasan role, penunjukan dan pencabutan Super Admin, kedalaman Super Admin, penugasan Auditor, izin akses rapat dan penanggung jawab rapat oleh Super Admin. Menyimpan tanpa perubahan tidak memerlukan persetujuan.
- **Terikat pada isi perubahan:** persetujuan hanya berlaku untuk tindakan dan argumen yang sama persis (mis. penugasan yang sama), untuk pemohon itu, 30 menit, sekali pakai. Saat Super Admin menyimpan sebuah perubahan tanpa persetujuan, aplikasi **mengajukan permintaan yang tepat secara otomatis** dan memberi tahu; setelah disetujui, ia mengulang perubahan yang sama.
- **Penyetuju menurut kewenangan, bukan selalu CEO:** perubahan di dalam sebuah unit disetujui Direktur/Mudir unit itu (yang cakupannya meliputi semua node terdampak); tingkat grup, tindakan terhadap Super Admin, penugasan Auditor, penyelarasan role, dan koordinasi rapat disetujui CEO. **Wakil CEO** (akun CEO atau Direktur/Mudir yang ditunjuk CEO) dapat menyetujui hal-hal milik CEO saat CEO tidak online. Tanpa CEO dan wakil aktif, Super Admin Grup lain (bukan pemohon) menyetujui. Kata sandi penyetuju diverifikasi seperti M61.
- **Pohon Hak Akses** (halaman Organisasi → Pohon Hak Akses): visual yang dapat diklik per node (grup sampai divisi): jabatan dan pemegangnya, wewenang turunan dari induk, siapa dapat melihat dan mengelola rapat, pengurus administrasi, dan penyetuju perubahan di node itu.
- **Jabatan Notulis** (M63): tersedia lagi di setiap node (hak akses Staff). Penunjukan notulis rapat tetap per rapat.

### 3.10a Status pelaksanaan Tahap H (2026-12-12)
- **M65 (`20270112000000_staff_transfers`):** tabel `staff_transfers` dan fungsi `transfer_open`, `transfer_nominate`, `transfer_source_decide`, `transfer_execute`, `transfer_cancel`, `transfer_list`, `transfer_candidates`. Empat persetujuan memakai mekanisme persetujuan yang sama (kata sandi penyetuju sendiri, 30 menit, sekali pakai): kebutuhan (Direktur unit tujuan), pelepasan (Direktur unit sumber), pelaksanaan oleh pihak induk (CEO atau wakil) dan oleh pihak unit tujuan (Direktur unit tujuan). Unit tanpa Super Admin aktif sendiri diurus Super Admin Grup. Pelaksanaan menolak bila akun adalah penanggung jawab tunggal rapat Rahasia.
- **Aplikasi:** halaman Mutasi Personel (Produksi dan Demo); setiap langkah yang belum disetujui mengajukan permintaan persetujuan otomatis.
- **Akun uji (dev):** unit "[UJI-H] Unit A" dan "[UJI-H] Unit B", Super Admin Unit A dan B, Direktur A dan B, tiga Manager di Unit A, staf di Unit B (tanpa Manager); kata sandi di `.local/TEST_ACCOUNTS.local.md` (tidak masuk Git).

### 3.6a Status pelaksanaan Tahap E (2026-12-12, M66 `20270113000000_meeting_scope_nodes`)
- **Hak turun ke anak, tidak naik ke induk.** Rapat Umum kini terlihat menurut CAKUPAN PENUGASAN (node penugasan dan turunannya), bukan seluruh unit. Staf departemen tidak lagi melihat rapat Umum milik unit (induknya) maupun departemen saudara; staf di node unit melihat rapat departemen di bawahnya. Rapat Internal tetap menurut cakupan role (sudah turun ke anak). Rapat Rahasia tidak berubah.
- **Cakupan rapat per node (3.7):** kolom `meetings.scope_nodes` berisi node turunan dari node pemilik yang disertakan rapat; pengelola mengaturnya lewat kartu "Cakupan rapat" di halaman detail rapat (`meeting_set_scope_nodes`). Yang bertugas di node yang disertakan ikut melihat rapat (Umum dan Internal sesuai aturan masing-masing). Rapat Rahasia tidak memakai cakupan node. Kosong = hanya node pemilik. Rapat di tingkat grup belum didukung (pembuatan rapat dibatasi unit/departemen/divisi karena penomoran rapat memerlukan unit).
- **Dampak yang perlu diketahui:** rapat Umum milik unit yang sebelumnya terlihat seluruh unit kini hanya terlihat yang bertugas di node unit itu atau di node yang disertakan; peserta yang diundang tetap melihatnya.
- **Belum:** pilihan orang pada formulir rapat (penanggung jawab, notulis, peserta) yang dibatasi per node (menunggu keputusan #5 rapat lintas unit), dan pemilihan cakupan langsung di formulir pembuatan rapat (sekarang setelah rapat dibuat).

### 3.8a Status pelaksanaan Tahap F (2026-12-12, M67 `20270114000000_parent_quorum`)
Keputusan #8 dan #9 diputuskan dengan saran di dokumen ini (pemilik meminta lanjut tanpa jawaban terpisah); dapat dikoreksi:
- **Induk = induk langsung** node pemilik rapat (departemen → unit, unit → grup, divisi → departemen). Rapat tingkat grup dikecualikan (pembuatan rapat memang dibatasi unit/departemen/divisi).
- **"Pengguna dari induk"** = akun aktif bukan Super Admin yang bertugas langsung di node induk. Yang dihitung disertakan: peserta, pimpinan, notulis, moderator. Hak mereka hanya sebagai peserta (melihat); tidak ada hak ubah. Pada rapat Rahasia mereka ikut terlihat karena mereka terlibat.
- **Bila induk punya kurang dari tiga pengguna aktif**, yang wajib adalah SEMUA yang ada; bila tidak ada, tidak ada kewajiban. (Contoh dev: grup punya dua CEO, jadi rapat tingkat unit wajib menyertakan keduanya.)
- **Penegakan:** di database lewat pemicu kendala tertunda (diperiksa di akhir transaksi) pada rapat berstatus "dijadwalkan"; berlaku saat rapat dibuat atau diubah (peserta, pimpinan, notulis, moderator, node). Rapat yang sudah berjalan, selesai, atau dibatalkan tidak diperiksa; rapat lama tidak diubah. Mengubah hanya kehadiran peserta tidak memicu pemeriksaan.
- **Formulir rapat** menampilkan kewajiban dan tombol "Tambahkan yang kurang"; Demo memakai aturan yang sama.

### 3.8b Audit log per unit (2026-12-12, M68 `20270115000000_audit_per_unit`)
- Kolom `audit_logs.scope_nodes` mencatat node yang disentuh kejadian SAAT kejadian (penugasan pelaku, penugasan akun sasaran, node pemilik rapat sasaran, node sasaran); tidak berubah bila orang dipindahkan. Baris lama tidak diubah (audit hanya-tambah), jadi hanya terlihat oleh Super Admin Grup dan Auditor.
- **Super Admin Unit** membaca baris yang node-nya beririsan dengan node yang ia kelola (cakupan beserta turunannya) dan boleh mengekspor CSV (hanya baris yang boleh ia baca; ekspor tetap dicatat). **Super Admin Grup dan Auditor** membaca semuanya. Akun lain tidak membaca apa pun.
- Disengaja: kejadian tanpa pelaku atau sasaran bernode (pengaturan global, aksi sistem) hanya terlihat oleh Super Admin Grup dan Auditor. Tindakan Super Admin Grup terhadap akun di sebuah unit TERLIHAT oleh Super Admin Unit itu (lewat akun sasaran).

### 3.8c Peringatan global hanya untuk Super Admin Grup (2026-12-12, M69 `20270116000000_global_alerts_group_admins`)
Tiga pemberitahuan yang selama ini dikirim ke SEMUA akun super_admin kini hanya ke Super Admin Grup (`group_admin_ids()`), karena hanya Super Admin Grup yang berwenang menindaklanjutinya sejak M60: permintaan akses sementara yang menunggu keputusan; penanggung jawab utama dinonaktifkan atau tidak lagi berperan pengelola; penanggung jawab utama tidak membuka aplikasi lebih dari batas hari. Pemberitahuan yang sudah terkirim tidak diubah. Mode Demo tidak memiliki ketiga pemberitahuan ini.

### 3.8d Rapat tingkat grup (2026-12-12, M70 `20270117000000_group_level_meetings`)
- Grup induk dapat memiliki rapat (sebelumnya ditolak). **Hak membuat tidak berubah:** role pengelola (Direktur/Mudir, Manager, Kepala Divisi/Koordinator) yang BERTUGAS di grup, dengan node grup dalam cakupan role-nya. CEO tidak otomatis boleh (sama seperti di unit); manajer unit tidak naik ke grup.
- Nomor rapat memakai kode "GRP". Rapat Umum dilihat yang bertugas di grup; unit, departemen, dan divisi di bawahnya melihat bila dipilih pada **cakupan rapat** (rapat tingkat grup menyertakan semua unit atau sebagian unit beserta turunannya). Kewajiban tiga pengguna induk tidak berlaku (grup tidak punya induk).
- UI: pilihan "[Grup] (tingkat grup)" pada isian unit penyelenggara hanya muncul bagi yang berwenang (Produksi: `can_create_meeting_at`; Demo: `canCreateMeetingAt`). Orang yang bertugas langsung di grup tampil pada kelompok "Di luar unit (mis. pimpinan grup)".

### 3.8e Tahap I: persetujuan untuk SEMUA tindakan Super Admin (2026-12-12, M71 `20270118000000_approval_all_admin_actions`)
Keputusan pemilik: Super Admin tidak boleh terlalu kuat, jadi bukan hanya hak akses yang digerbang (M62), melainkan semua tindakan, termasuk organisasi. Ditambahkan 11 jenis tindakan; penyetuju tetap menurut kewenangan:
| Tindakan | Penyetuju |
|---|---|
| Tambah, ubah nama/kode, aktif/nonaktif node organisasi | Di dalam satu unit: Direktur/Mudir unit itu. Menyentuh unit itu sendiri (menyentuh grup): CEO atau wakil. |
| Tambah, ubah, hapus jabatan pada master jabatan | CEO atau wakil |
| Pengaturan sistem (batas sesi, tinjauan notulen, hari idle, batas lampiran, aturan penyelesaian, template notulen), jenis rapat | CEO atau wakil |
| Simpan tim/komite, ubah anggota tim | CEO atau wakil |
| Ubah nama/NOID akun | Penyetuju akun itu (Direktur/Mudir unitnya); akun yang baru dibuat lewat undangan (<= 5 menit) dilengkapi tanpa persetujuan |
- Tulis langsung ke `org_nodes` dan `positions` digerbang pemicu yang berjalan sebagai pemanggil (hanya penulisan langsung oleh Super Admin; penulisan di dalam fungsi definer dan penurunan berantai tidak ikut). Non-admin tetap mendapat penolakan RLS biasa. Kebijakan tulis langsung pada `app_settings` dan `meeting_types` dicabut (hanya lewat fungsi yang digerbang).
- Tidak digerbang (disengaja): keputusan akses sementara (alur permintaan sendiri) dan pembuatan undangan akun (tanpa hak sampai penugasan, yang digerbang).
- Gambar ringkasan struktur dan jalur persetujuan: `docs/diagram/POHON_STRUKTUR_DAN_PERSETUJUAN.svg` (dan .png).

### 3.8f Penyetuju per unit (2026-12-12, M73 `20270120000000_unit_approvers`, keputusan #12)
Perubahan di dalam sebuah unit disetujui Direktur/Mudir unit itu, tetapi unit tanpa Direktur/Mudir atau yang pimpinannya berhalangan harus menunggu CEO. Kini sebuah unit dapat menunjuk **wakil penyetuju unit**:
- **Menunjuk/mencabut:** Direktur/Mudir unit itu (cakupan role-nya meliputi unit) atau CEO/wakil CEO untuk unit mana pun. Bukan Super Admin, bukan wakil lain. Penunjukan dicatat di audit dan diberitahukan kepada yang bersangkutan; tidak digerbang (pendelegasian oleh pihak berwenang, sama seperti wakil CEO).
- **Yang boleh ditunjuk:** pengguna aktif, bukan Super Admin, berole Direktur/Mudir, Manager, atau Kepala Divisi yang bertugas di unit itu atau di bawahnya.
- **Wewenang:** menyetujui permintaan yang SELURUH node terdampaknya berada di dalam unit itu dan yang tidak khusus CEO (tidak menyentuh grup, tidak terhadap Super Admin, bukan pengaturan global); tidak pernah menyetujui permintaannya sendiri. Berhenti otomatis bila akunnya nonaktif, rolenya berubah, atau tidak lagi bertugas di unit.
- **UI:** kartu "Wakil penyetuju unit" di Persetujuan Admin (Direktur/Mudir dan CEO). Manager/Kepala Divisi yang ditunjuk mendapat menu Persetujuan Admin (halaman memeriksa penunjukan lewat `is_unit_approver`).

### 3.8g Pohon struktur sebagai tampilan awal dan daftar per unit (2026-12-12)
- **Tampilan awal Pengguna & Hak Akses** kini pohon struktur yang HIDUP (grup, unit, departemen, divisi), dibangun dari data organisasi saat halaman dibuka: unit atau departemen baru otomatis muncul (tata letak dihitung dari data; induk di tengah anak-anaknya). Mengklik sebuah node membuka daftar pengguna HANYA untuk node itu (unit beserta turunannya; grup hanya yang bertugas langsung di grup), jadi isi unit tidak tercampur. Kartu "Super Admin" dan "Belum ditugaskan" melengkapi. Pencarian tetap lintas unit. Super Admin Unit langsung masuk ke unitnya.
- **Pohon Hak Akses** (Organisasi) mendapat tab **Diagram** yang sama-sama hidup, dengan rincian wewenang node yang diklik dan ringkasan jalur persetujuan. Gambar statis ringkasan: `docs/diagram/POHON_STRUKTUR_DAN_PERSETUJUAN.svg`.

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

## 6. Tahapan yang diusulkan (Tahap E dan F ditambahkan 2026-12-11) (masing-masing migrasi dan tes terpisah, disetujui satu per satu)

1. **Tahap A** — `node_positions` + penugasan memilih jabatan per node + validasi tingkat. Role akun masih diisi manual tetapi diperiksa selaras dengan jabatan.
2. **Tahap B** — role akun dihitung dari penugasan; migrasi data lama dan laporan ketidakselarasan. B1 (M57) dan B2 (M59) dikerjakan; lihat 3.2a.
3. **Tahap C** — `my_admin_scope()`, Super Admin Unit, pembatasan semua fungsi `admin_*` dan audit per unit.
4. **Tahap D** — Demo, UI, panduan uji, dokumen PRD addendum.
5. **Tahap E** — anak tidak mengakses data induk (3.6) dan cakupan rapat per node (3.7): pembatasan visibilitas, tabel cakupan rapat, formulir pemilihan node.
6. **Tahap F** — aturan minimal tiga pengguna dari induk (3.8).
7. **Tahap G** — persetujuan CEO untuk tindakan atas Super Admin bawahan (3.9); dikerjakan bersama Tahap C.
8. **Tahap H** — permintaan perpindahan personel antar unit berjenjang (3.10) beserta akun uji dan panduan uji skenarionya.

## 7. Keputusan yang masih terbuka

| # | Pertanyaan | Saran |
|---|---|---|
| 1 | Akun dengan beberapa penugasan: role tertinggi atau per penugasan | Per penugasan |
| 2 | Notulis dan Pimpinan Rapat tidak lagi role akun | Setuju (3.4) |
| 3 | Data lama dipetakan otomatis atau diatur ulang manual | Otomatis + laporan |
| 5 | Rapat lintas unit: peserta dari unit lain boleh lewat "Tambah dari unit lain" | Boleh, berlabel unit asal |
| 6 | ~~Jabatan tingkat grup melihat rapat Internal seluruh unit~~ | **Diputuskan (butir 7): tidak otomatis** |
| 7 | ~~Tafsiran kedalaman Super Admin (3.3a)~~ | **Dikonfirmasi pemilik** |
| 8 | ~~"Induk" pada aturan tiga pengguna~~ | **Diputuskan: induk langsung** |
| 9 | ~~Hak tiga pengguna induk; induk kurang dari tiga~~ | **Diputuskan: hak lihat sebagai peserta; kurang dari tiga = semua yang ada** |
| 10 | Bentuk bukti persetujuan CEO untuk tindakan atas Super Admin bawahan | Opsi 1: persetujuan di aplikasi dengan verifikasi ulang kata sandi CEO sendiri |
| 11 | Penyetuju cadangan bila CEO tidak tersedia | Super Admin Grup lain yang ditetapkan CEO, dengan dua persetujuan |
| 12 | Persetujuan "pihak berwenang" di tiap tingkat pada perpindahan personel: siapa saja yang ditunjuk (mis. Direktur/Mudir unit terkait dan CEO untuk induk) | Direktur/Mudir unit terkait; CEO untuk grup |
| 4 | Pemberitahuan ke klien karena menyimpang dari PRD | Ya, sebelum diterapkan di produksi |

## 8. Risiko

- Perubahan menyentuh inti otorisasi; kesalahan dapat membuka atau menutup akses secara tidak sengaja. Mitigasi: tes kesetaraan sebelum dan sesudah, tahap kecil, uji 8 akun seperti migrasi sebelumnya.
- Kehilangan akses admin bila pemetaan Super Admin salah. Mitigasi: migrasi menolak berjalan bila tidak ada Super Admin Grup aktif sesudahnya.
