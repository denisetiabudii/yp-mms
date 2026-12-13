/**
 * Tindakan terhadap sebuah akun Super Admin yang dapat diajukan manual dari halaman Persetujuan Administrasi (migrasi 20270109000000). Perubahan hak akses
 * lain (penugasan, role, jabatan per unit, Auditor, dan seterusnya) diajukan OTOMATIS saat Super Admin menyimpannya di halaman masing-masing.
 */
export const APPROVAL_ACTIONS = [
  { value: "cabut_super_admin", label: "Mencabut Super Admin" },
  { value: "nonaktifkan_akun", label: "Menonaktifkan akun Super Admin" },
  { value: "hapus_akun", label: "Menghapus akun Super Admin" },
] as const;

export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number]["value"];

/** Semua tindakan yang dapat memerlukan persetujuan (padanan action_label di database). */
const ALL_LABELS: Record<string, string> = {
  cabut_super_admin: "Mencabut Super Admin",
  nonaktifkan_akun: "Menonaktifkan akun",
  aktifkan_akun: "Mengaktifkan akun",
  hapus_akun: "Menghapus akun",
  ubah_cakupan_admin: "Mengubah cakupan Super Admin",
  tunjuk_admin: "Menunjuk Super Admin",
  ubah_penugasan: "Mengubah penugasan",
  ubah_role_akun: "Mengubah role akun",
  ubah_jabatan_node: "Mengubah jabatan di sebuah unit",
  selaraskan_role: "Menyelaraskan role akun dengan jabatan",
  ubah_kedalaman_admin: "Mengubah kedalaman Super Admin unit",
  atur_auditor: "Mengatur penugasan Auditor",
  akses_rapat_admin: "Memberi izin akses rapat",
  penanggung_jawab_rapat: "Menetapkan penanggung jawab rapat",
  mutasi_butuh: "Mengajukan kebutuhan personel antar unit",
  mutasi_lepas: "Melepas personel ke unit lain",
  mutasi_eksekusi_induk: "Melaksanakan perpindahan personel (pihak induk)",
  mutasi_eksekusi_tujuan: "Melaksanakan perpindahan personel (pihak unit tujuan)",
  tambah_node: "Menambah node organisasi",
  ubah_node: "Mengubah nama atau kode node organisasi",
  aktif_node: "Mengaktifkan atau menonaktifkan node organisasi",
  tambah_jabatan_master: "Menambah jabatan pada master jabatan",
  ubah_jabatan_master: "Mengubah jabatan pada master jabatan",
  hapus_jabatan_master: "Menghapus jabatan dari master jabatan",
  ubah_pengaturan: "Mengubah pengaturan sistem",
  simpan_jenis_rapat: "Menyimpan jenis rapat",
  simpan_tim: "Menyimpan tim atau komite",
  anggota_tim: "Mengubah anggota tim atau komite",
  ubah_profil_akun: "Mengubah nama atau NOID akun",
  undang_akun: "Mengundang akun baru",
};

export const approvalActionLabel = (action: string) => ALL_LABELS[action] ?? action;

export type ApprovalTarget = { id: string; name: string; scope: string };
export type PendingApproval = { id: string; actionLabel: string; targetName: string; requesterName: string; reason: string; createdAt: string; summary: string; unitNames?: string; fromUnit?: boolean };
export type MyApproval = { id: string; actionLabel: string; targetName: string; reason: string; status: string; createdAt: string; expiresAt: string | null; approverName: string | null; summary: string };
export type DelegateCandidate = { id: string; name: string; roleLabel: string; isDelegate: boolean };
