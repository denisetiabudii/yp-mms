/** Penjelasan layar tunggu menurut halaman tujuan (murni). Judul menyebut apa yang dibuka, rincian menyebut isinya. */
const PAGES: readonly [prefix: string, title: string, detail: string][] = [
  ["/dashboard", "Menyiapkan Dasbor…", "Menghitung rapat, notulen, dan tugas sesuai cakupan Anda."],
  ["/calendar", "Memuat Kalender Rapat…", "Mengambil jadwal rapat yang boleh Anda lihat."],
  ["/meetings", "Memuat Rapat…", "Mengambil daftar rapat, peserta, dan agendanya."],
  ["/pengajuan-rapat", "Memuat Pengajuan Rapat…", "Mengambil pengajuan rapat lintas unit dan statusnya."],
  ["/participants", "Memuat Peserta Rapat…", "Mengambil daftar peserta dan kehadiran."],
  ["/minutes", "Memuat Notulen…", "Mengambil isi notulen, keputusan, dan riwayat tinjauannya."],
  ["/decisions", "Memuat Keputusan…", "Mengumpulkan keputusan dari notulen yang boleh Anda lihat."],
  ["/action-items", "Memuat Tindak Lanjut…", "Mengambil tugas, tenggat, dan progresnya."],
  ["/approvals", "Memuat Persetujuan…", "Mencari notulen yang menunggu tinjauan Anda."],
  ["/persetujuan-admin", "Memuat Persetujuan Admin…", "Mengambil permintaan perubahan hak akses."],
  ["/archive", "Membuka Arsip…", "Mencari rapat lama; arsip yang besar perlu waktu sedikit lebih lama."],
  ["/reports", "Menyusun Laporan…", "Menghitung angka laporan untuk periode yang dipilih."],
  ["/dasbor-admin", "Menyiapkan Dasbor Admin…", "Menghitung akun, hak akses, dan catatan keamanan."],
  ["/organization", "Memuat Organisasi…", "Mengambil struktur unit, departemen, dan jabatan."],
  ["/users", "Memuat Pengguna…", "Mengambil akun, peran, dan penugasan."],
  ["/mutasi-personel", "Memuat Mutasi Personel…", "Mengambil permintaan perpindahan antar unit."],
  ["/audit-log", "Memuat Audit Log…", "Mengambil catatan tindakan sesuai saringan."],
  ["/shared-meetings", "Memuat Rapat Dibagikan…", "Mengambil rapat yang dibagikan kepada Anda."],
  ["/notifications", "Memuat Notifikasi…", "Mengambil pemberitahuan terbaru."],
  ["/account", "Memuat Akun Saya…", "Mengambil profil, keamanan, dan perangkat Anda."],
  ["/bantuan", "Memuat Bantuan…", "Menyiapkan panduan sesuai peran Anda."],
];

export function loadingText(pathname: string | null): { title: string; detail: string } {
  const hit = PAGES.find(([prefix]) => pathname === prefix || pathname?.startsWith(`${prefix}/`));

  return hit ? { title: hit[1], detail: hit[2] } : { title: "Memuat halaman…", detail: "Data sedang diambil dari server, mohon tunggu sebentar." };
}
