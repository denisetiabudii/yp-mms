import type { AppRole } from "@/lib/auth/roles";

/**
 * Panduan pemakaian YP-MMS: SATU-SATUNYA sumber pengetahuan halaman Bantuan dan asisten "Tanya cara pakai".
 * Asisten tidak membaca data rapat dan tidak tahu apa pun di luar teks ini. Bila sebuah fitur berubah, perbarui di sini.
 * `roles` kosong = untuk semua orang; bila diisi, bagian itu hanya ditampilkan dan dikirim untuk peran tersebut.
 */
export type GuideSection = { id: string; title: string; keywords: string; roles?: readonly AppRole[]; body: string };

const WORKFLOW: readonly AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi", "notulis", "staff", "pimpinan_rapat"];
const CREATORS: readonly AppRole[] = ["direktur_unit", "manager", "kepala_divisi"];

export const GUIDE: readonly GuideSection[] = [
  {
    id: "masuk",
    title: "Masuk, undangan, dan kata sandi",
    keywords: "masuk login daftar akun undangan email kata sandi password lupa reset google keluar terkunci",
    body: `- Akun tidak bisa didaftarkan sendiri. Administrator mengundang lewat email; buka tautan di email lalu buat kata sandi (minimal 10 karakter, huruf dan angka).
- Masuk dengan email dan kata sandi, atau tombol "Masuk dengan Google" memakai email yang sama dengan yang diundang. Akun baru harus membuat kata sandi dulu sebelum bisa memakai Google.
- Lupa kata sandi: di halaman masuk pilih "Lupa kata sandi?", lalu buka tautan di email.
- Setelah beberapa kali salah kata sandi, akun dikunci sementara sekitar 15 menit.
- Sesi berakhir sendiri setelah batas waktu yang diatur administrator (bawaan 8 jam), lalu masuk lagi.
- Keluar: menu akun (kanan atas di komputer; tombol "Akun" paling kanan di bawah pada ponsel) lalu "Keluar".`,
  },
  {
    id: "akun",
    title: "Akun Saya: profil, verifikasi 2 langkah, perangkat, notifikasi luar",
    keywords: "akun profil nama verifikasi langkah dua authenticator kode ponsel hilang perangkat sesi whatsapp email tema gelap terang",
    body: `- Buka "Akun Saya" untuk mengubah nama dan kata sandi. Email, peran, dan penugasan hanya diubah administrator.
- Verifikasi 2 langkah: tekan "Siapkan verifikasi 2 langkah", pindai kode QR dengan Google Authenticator atau sejenisnya, masukkan 6 angka, lalu "Aktifkan". Sesudahnya setiap masuk diminta kode. Mematikannya juga butuh kode.
- Ponsel hilang: hubungi administrator untuk mengatur ulang verifikasi 2 langkah.
- "Perangkat yang Sedang Masuk" menampilkan perangkat, peramban, lokasi perkiraan, dan waktu masuk. Tekan "Keluarkan" pada perangkat yang tidak dikenal, atau "Keluar dari perangkat lain".
- "Saluran notifikasi": salinan lewat email atau WhatsApp (WhatsApp butuh nomor dan persetujuan).
- Tema terang atau gelap: menu akun, bagian "Tampilan".`,
  },
  {
    id: "navigasi",
    title: "Menu, pencarian, dan notifikasi",
    keywords: "menu navigasi cari pencarian notifikasi lonceng dasbor kalender ponsel tablet tombol bawah pasang instal layar utama aplikasi",
    body: `- Di komputer dan tablet mendatar menu ada di sisi kiri. Di ponsel dan tablet tegak ada tombol di bagian bawah; menu lainnya ada di tombol "Akun".
- Memasang di layar utama ponsel atau tablet: di Android (Chrome) buka menu titik tiga lalu "Instal aplikasi" atau "Tambahkan ke layar utama"; di iPhone atau iPad (Safari) tekan tombol Bagikan lalu "Tambah ke Layar Utama". Tetap butuh internet.
- Pencarian ada di bagian atas (Ctrl K di komputer). Hasilnya hanya yang boleh Anda lihat.
- Lonceng menampilkan notifikasi terbaru; pilih satu untuk melihat rincian dan tombol tujuannya.`,
  },
  {
    id: "buat-rapat",
    title: "Membuat dan mengubah rapat",
    keywords: "buat membuat rapat baru jadwal undang peserta agenda pimpinan notulis klasifikasi rahasia internal umum ubah batalkan draf",
    roles: CREATORS,
    body: `- Menu "Rapat" lalu "Buat Rapat". Isi judul, jenis, klasifikasi, unit/departemen, tanggal dan jam, mode dan lokasi, pimpinan rapat, notulis, peserta, dan agenda, lalu "Simpan Rapat".
- Di rincian rapat, baris "Penanggung jawab rapat" menunjukkan siapa yang bertanggung jawab; hubungi mereka untuk izin akses atau perubahan.
- Klasifikasi: Umum dan Internal mengikuti cakupan unit; Rahasia hanya terlihat oleh yang terlibat atau diberi akses, kecuali CEO yang selalu melihat semua rapat.
- Di bagian "Pengelola dan Peserta", isi dulu "Wajib diundang dari ..." (orang dari SETIAP tingkat di atas penyelenggara sampai grup, masing-masing minimal 3 atau semua yang ada; CEO tidak perlu dipilih karena sudah melihat semua rapat; Anda yang memilih orang yang dipercaya); tombol "Pilihkan otomatis" memilihkannya. Lalu pilih "Peserta lain", yaitu orang di unit penyelenggara dan bagian di bawahnya. Rapat yang melibatkan unit lain diajukan ke tingkat grup.
- Isian tersimpan otomatis sebagai draf dan bisa dilanjutkan.
- Ubah tanggal, jam, lokasi, atau klasifikasi wajib menyertakan alasan.
- Hanya penanggung jawab utama rapat yang bisa membatalkan.`,
  },
  {
    id: "pengajuan-rapat",
    title: "Rapat dengan unit lain (pengajuan)",
    keywords: "pengajuan ajukan rapat unit lain lintas bersama grup jadwalkan tolak undang unit",
    roles: ["ceo", "direktur_unit", "manager", "kepala_divisi"],
    body: `- Rapat di dalam unit sendiri dibuat langsung lewat menu "Rapat".
- Rapat yang melibatkan unit lain: menu "Pengajuan Rapat", pilih unit yang diajak, isi judul dan alasan, lalu "Kirim pengajuan".
- Tingkat grup meninjau: yang berwenang membuat rapat menekan "Jadwalkan rapat"; CEO menekan "Teruskan ke pembuat rapat". Keduanya bisa "Tolak" dengan alasan. Pengaju diberi tahu lewat notifikasi.
- Pengaju dapat membatalkan selama belum diputuskan.`,
  },
  {
    id: "ikut-rapat",
    title: "Mengikuti rapat: kehadiran, kalender, berbagi",
    keywords: "rapat hadir kehadiran izin sakit kalender google calendar ics whatsapp bagikan mulai selesaikan",
    roles: WORKFLOW,
    body: `- Daftar rapat ada di menu "Rapat" dan "Kalender Rapat". Buka rapat untuk melihat rinciannya.
- Isi kehadiran di halaman rapat (mis. Hadir, Online, Terlambat, Izin, Sakit, Tidak hadir; yang tidak hadir menuliskan alasan), lalu simpan.
- Di halaman rapat ada tombol "Unduh .ics", "Tambah ke Google Calendar", dan "Bagikan via WhatsApp".
- Pengelola rapat memulai dan menyelesaikan rapat serta mengisi daftar hadir peserta lain.`,
  },
  {
    id: "notulen",
    title: "Notulen, keputusan, dan lampiran",
    keywords: "notulen menulis simpan draf kirim tinjauan setujui revisi tolak amandemen keputusan lampiran unggah berkas cetak pdf",
    roles: WORKFLOW,
    body: `- Notulis: menu "Notulen Rapat", buka rapatnya, isi pembahasan per agenda, kesimpulan, dan keputusan, lalu "Simpan draf". Setelah lengkap tekan "Kirim untuk tinjauan".
- Pimpinan rapat: tinjau lalu "Setujui", "Minta revisi" (wajib komentar), atau "Tolak". Notulen yang disetujui terkunci; perubahan lewat "Mulai amandemen" dengan alasan.
- Keputusan yang memerlukan tindak lanjut ditandai; buat tindak lanjutnya dari menu "Keputusan Rapat".
- Lampiran: "Pilih berkas", periksa pratinjau, lalu "Unggah berkas ini". Berkas program, berkas bermakro, atau yang isinya tidak sesuai namanya ditolak.
- "Cetak / simpan PDF" ada di halaman notulen.`,
  },
  {
    id: "tindak-lanjut",
    title: "Tindak lanjut (tugas)",
    keywords: "tindak lanjut tugas progres bukti selesai verifikasi tenggat terlambat pic penanggung jawab",
    roles: WORKFLOW,
    body: `- Menu "Tindak Lanjut", tab "Tugas saya". Buka tugas, "Perbarui Progres": pilih status, persen, catatan, lalu "Simpan progres".
- Bila selesai: unggah bukti bila diminta, lalu ajukan verifikasi. Verifikator menerima atau meminta perbaikan.
- Membuat tugas: "Buat Tindak Lanjut", isi judul, PIC, tenggat, prioritas, hasil yang diharapkan, dan verifikator (tidak boleh sama dengan PIC).`,
  },
  {
    id: "persetujuan",
    title: "Persetujuan",
    keywords: "persetujuan menunggu setujui tolak approve usulan ceo",
    roles: ["ceo", "direktur_unit", "manager", "kepala_divisi", "super_admin"],
    body: `- Menu "Persetujuan" berisi notulen yang menunggu tinjauan Anda sebagai pimpinan rapat.
- Perubahan hak akses diputuskan CEO (atau wakilnya) di "Persetujuan Admin", dengan kata sandi penyetuju. Direktur/Mudir mengajukan usulan unit ke CEO.
- Setelah disetujui, Super Admin menjalankan tindakannya.`,
  },
  {
    id: "laporan",
    title: "Dasbor, arsip, dan laporan",
    keywords: "dasbor arsip cari lama laporan ekspor statistik",
    roles: WORKFLOW,
    body: `- "Dasbor" diawali kartu "Hari Ini": rapat hari ini, tugas jatuh tempo, dan yang menunggu Anda. Tiap pukul 07.00 WIB ada notifikasi ringkasan bila ada yang perlu dikerjakan.
- "Dasbor" menampilkan ringkasan sesuai cakupan Anda dan pekerjaan yang belum selesai.
- "Arsip Rapat" untuk mencari rapat lama, termasuk kata di isi notulen.
- "Laporan" hanya untuk CEO, Direktur/Mudir, Manager, dan Kepala Divisi.`,
  },
  {
    id: "akses",
    title: "Tidak bisa melihat rapat atau halaman",
    keywords: "tidak bisa lihat akses ditolak hilang tidak ditemukan izin akses sementara rahasia",
    roles: WORKFLOW,
    body: `- Yang terlihat mengikuti peran, unit, dan keterlibatan Anda. Rapat Rahasia hanya untuk yang terlibat atau diberi akses oleh penanggung jawab rapat; CEO melihat semua rapat.
- Bila Anda kehilangan hak atas rapat yang pekerjaannya belum disimpan, buka Dasbor bagian "Pekerjaan belum selesai" lalu "Ajukan Akses".
- Selain itu, minta penanggung jawab rapat memberi akses.
- Membuat rapat hanya bisa dilakukan pengelola rapat (Direktur/Mudir, Manager, Kepala Divisi). Staff dan Notulis mengikuti rapat yang mengundang mereka; untuk meminta rapat baru, hubungi pengelola unit Anda.`,
  },
  {
    id: "admin-pengguna",
    title: "Administrator: pengguna dan undangan",
    keywords: "undang pengguna tambah akun nonaktifkan hapus peran penugasan jabatan reset verifikasi auditor",
    roles: ["super_admin"],
    body: `- "Pengguna & Hak Akses": pilih unit pada pohon, atau cari nama. "Undang Pengguna" mengirim email undangan.
- Hak akses mengikuti jabatan: ubah penugasan lewat tombol "Ubah".
- Perubahan hak akses perlu persetujuan CEO; permintaan diajukan otomatis, lalu jalankan lagi setelah disetujui.
- Nonaktifkan untuk menghentikan akses. Hapus akun yang masih punya pekerjaan akan ditolak sampai pekerjaannya diserahkan.
- Ponsel pengguna hilang: tekan "Ubah" pada akun itu lalu "Atur ulang verifikasi 2 langkah" (Super Admin Grup).`,
  },
  {
    id: "admin-organisasi",
    title: "Administrator: organisasi, audit, dan kesehatan sistem",
    keywords: "organisasi unit departemen divisi jabatan pohon hak akses audit log pengaturan jenis rapat lampiran sesi mutasi",
    roles: ["super_admin"],
    body: `- "Organisasi": tambah dan ubah unit, departemen, divisi, serta jabatan. "Pohon Hak Akses" menunjukkan siapa memegang peran apa.
- "Organisasi" bagian pengaturan: jenis rapat, batas waktu tinjauan notulen, ukuran dan jenis lampiran, batas umur sesi.
- "Mutasi Personel" untuk memindahkan orang antar unit.
- "Audit Log" mencatat tindakan penting dan bisa diunduh sebagai CSV.
- "Dasbor Admin" (halaman awal Super Admin): persetujuan dan permintaan akses yang menunggu, jumlah akun, login gagal 24 jam, unit yang hak aksesnya belum lengkap, dan aktivitas administrasi terbaru.
- Super Admin tidak membuat atau membaca isi rapat.`,
  },
];

/** Bagian panduan yang berlaku untuk sebuah peran. */
export const guideFor = (role: AppRole) => GUIDE.filter((s) => !s.roles || s.roles.includes(role));

/**
 * Bagian yang paling cocok dengan pertanyaan (kecocokan kata). Hanya beberapa bagian yang dikirim ke layanan AI supaya
 * hemat kuota; bila tidak ada kata yang cocok, dipakai bagian-bagian umum.
 */
export function relevantSections(question: string, role: AppRole, limit = 4): GuideSection[] {
  const words = question.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const scored = guideFor(role).map((section) => {
    const hay = `${section.title} ${section.keywords}`.toLowerCase();
    const body = section.body.toLowerCase();

    return { section, score: words.reduce((n, w) => n + (hay.includes(w) ? 3 : body.includes(w) ? 1 : 0), 0) };
  });
  const hits = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);

  return (hits.length ? hits : scored.slice(0, limit)).map((s) => s.section);
}
