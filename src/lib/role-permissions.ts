import type { AppRole } from "@/lib/auth/roles";
import { canAdminister, canCreateMeeting } from "@/lib/auth/capabilities";

/**
 * Matriks hak akses per role, HANYA-BACA: rangkuman terdokumentasi (PRD bagian 5 dan 5.1) dan aturan yang sudah
 * ada di kode (src/lib/auth/capabilities.ts, src/domain/policy.ts, pemeriksaan Server Action). Ini BUKAN sistem
 * izin baru, tidak mengubah apa pun, dan tidak menjadi penegak: penegakan tetap di server, RLS, dan fungsi database.
 *
 * Prinsip "terdokumentasi atau ditolak": hanya kemampuan yang disebut PRD/kode yang dicantumkan; sel tanpa dasar
 * dinyatakan "Tidak". Setiap baris menyebut dasarnya. Warna role hanyalah pengenal dan tidak menyiratkan izin.
 */
export type Grant = "ya" | "tidak" | "bersyarat";

export type Capability = {
  id: string;
  label: string;
  /** Dasar dokumentasi/kode. */
  source: string;
  /** Catatan penegakan yang jujur (apa yang benar-benar menegakkan aturan ini sekarang). */
  enforcement: string;
  grants: Record<AppRole, { grant: Grant; note?: string }>;
};

const only = (roles: readonly AppRole[], note?: string): Capability["grants"] => {
  const all: AppRole[] = ["super_admin", "ceo", "direktur_unit", "manager", "kepala_divisi", "notulis", "pimpinan_rapat", "staff"];

  return Object.fromEntries(all.map((r) => [r, roles.includes(r) ? { grant: "ya" as Grant, note } : { grant: "tidak" as Grant }])) as Capability["grants"];
};

const ALL: readonly AppRole[] = ["super_admin", "ceo", "direktur_unit", "manager", "kepala_divisi", "notulis", "pimpinan_rapat", "staff"];
/** Semua role alur kerja: Super Admin selalu di luar rapat, notulen, dan tindak lanjut. */
const WORKFLOW: readonly AppRole[] = ALL.filter((r) => r !== "super_admin");
const conditional = (roles: readonly AppRole[], note: string): Capability["grants"] =>
  Object.fromEntries(ALL.map((r) => [r, roles.includes(r) ? { grant: "bersyarat" as Grant, note } : { grant: "tidak" as Grant }])) as Capability["grants"];

const ENFORCED = "Ditegakkan database (RLS dan fungsi) dan diperiksa ulang di server; Mode Demo memakai aturan yang sama.";

export const CAPABILITIES: readonly Capability[] = [
  { id: "admin", label: "Mengelola organisasi, pengguna, peran, penugasan, jenis rapat, dan pengaturan", source: "PRD 5 dan 13", enforcement: "Ditegakkan: Server Action dan fungsi database admin_* (hanya Super Admin).", grants: only(["super_admin"]) },
  { id: "audit", label: "Melihat dan mengekspor Log Aktivitas", source: "PRD 5 dan 15", enforcement: "Ditegakkan: RLS audit_logs dan rute ekspor.", grants: only(["super_admin"]) },
  { id: "recovery", label: "Menonaktifkan penanggung jawab tunggal rapat Rahasia dengan pengganti", source: "Keputusan pemilik proyek", enforcement: "Ditegakkan database; tanpa akses ke isi atau judul rapat.", grants: only(["super_admin"]) },
  { id: "meeting-manage", label: "Membuat rapat dan mengelola rapat Umum/Internal pada cakupannya", source: "PRD 5", enforcement: ENFORCED, grants: only(["direktur_unit", "manager", "kepala_divisi"], "pada unit/departemen cakupannya") },
  { id: "meeting-view", label: "Melihat rapat", source: "PRD 5.1 dan 15.1", enforcement: ENFORCED, grants: conditional(WORKFLOW, "terlibat, diberi izin, atau (Umum/Internal) sesuai unit dan cakupan") },
  { id: "meeting-secret", label: "Membuka rapat Rahasia hanya karena perannya", source: "PRD 5.1", enforcement: ENFORCED, grants: only([]) },
  { id: "access-manage", label: "Mengatur izin akses dan penanggung jawab rapat", source: "Keputusan pemilik proyek", enforcement: ENFORCED, grants: conditional(["direktur_unit", "manager", "kepala_divisi"], "hanya sebagai penanggung jawab rapat itu") },
  { id: "meeting-run", label: "Memulai dan menyelesaikan rapat", source: "Alur Mode Demo", enforcement: ENFORCED, grants: conditional(WORKFLOW, "pimpinan rapat itu, atau pengelolanya") },
  { id: "attendance", label: "Mengisi kehadiran", source: "PRD 5 dan 7", enforcement: ENFORCED, grants: conditional(WORKFLOW, "baris sendiri; notulis semua peserta; pengelola juga anggota. Terkunci setelah notulen disetujui") },
  { id: "minute-draft", label: "Menyusun dan mengajukan notulen", source: "PRD 5 dan 10", enforcement: ENFORCED, grants: conditional(WORKFLOW, "hanya notulis yang ditugaskan pada rapat itu, apa pun perannya") },
  { id: "minute-approve", label: "Menyetujui, meminta revisi, atau menolak notulen", source: "PRD 7 dan FR-011", enforcement: ENFORCED, grants: conditional(WORKFLOW, "hanya pimpinan rapat itu, apa pun perannya (satu langkah)") },
  { id: "action-direct", label: "Memberi instruksi langsung (tanpa rapat)", source: "PRD 8.2", enforcement: ENFORCED, grants: only(["ceo", "direktur_unit"], "PIC dalam cakupan organisasinya") },
  { id: "action-meeting", label: "Membuat tindak lanjut dari rapat", source: "PRD 7 dan FR-009", enforcement: ENFORCED, grants: conditional(WORKFLOW, "pimpinan, notulis, atau pengelola rapat itu") },
  { id: "action-progress", label: "Memperbarui progres", source: "PRD 10", enforcement: ENFORCED, grants: conditional(WORKFLOW, "PIC, atau pengelola tugas") },
  { id: "action-monitor", label: "Mengubah PIC/batas waktu atau membatalkan tugas", source: "PRD 10", enforcement: ENFORCED, grants: conditional(WORKFLOW, "verifikator, pengelola rapat asal, atau CEO/Direktur untuk instruksi langsung dalam cakupan") },
  { id: "action-verify", label: "Memverifikasi penyelesaian", source: "PRD 7", enforcement: ENFORCED, grants: conditional(WORKFLOW, "hanya verifikator tugas itu, bukan PIC") },
  { id: "reports", label: "Membuka Laporan", source: "PRD 13 (pimpinan sesuai scope)", enforcement: "Menu dan halaman dibatasi; datanya dibatasi RLS.", grants: only(["ceo", "direktur_unit", "manager", "kepala_divisi"], "sesuai cakupan") },
];

/** Jumlah izin yang berlaku (ya atau bersyarat) untuk sebuah role. */
export function grantedCount(role: AppRole) {
  return CAPABILITIES.filter((c) => c.grants[role].grant !== "tidak").length;
}

/**
 * Sel yang dapat diperiksa terhadap kode penegak yang nyata. Dipakai tes agar matriks tidak menyimpang dari
 * kemampuan UI/server yang ada (canCreateMeeting, canAdminister).
 */
export function verifiableCells(role: AppRole) {
  return {
    admin: canAdminister(role),
    "meeting-manage": canCreateMeeting(role),
  } as const;
}
