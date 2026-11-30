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

export const CAPABILITIES: readonly Capability[] = [
  {
    id: "admin",
    label: "Mengelola organisasi, pengguna, peran, dan penugasan",
    source: "PRD 5 (Super Admin Grup: seluruh master data, pengguna, peran)",
    enforcement: "Ditegakkan: Server Action (super_admin), fungsi database admin_*, RLS.",
    grants: only(["super_admin"]),
  },
  {
    id: "audit",
    label: "Melihat dan mengekspor Log Aktivitas (audit)",
    source: "PRD 5 dan 15; PRD 5 (audit termasuk kewenangan Super Admin)",
    enforcement: "Ditegakkan: RoleGate, route ekspor, RLS audit_logs.",
    grants: only(["super_admin"]),
  },
  {
    id: "meeting-manage",
    label: "Membuat dan mengelola rapat pada cakupannya",
    source: "PRD 5 (Direktur/Mudir Unit, Manager, Kepala Divisi mengelola rapat); CEO dan Super Admin tidak termasuk",
    enforcement: "Demo: perintah domain. Produksi: belum ditegakkan (menunggu keputusan bisnis; lihat laporan).",
    grants: only(["direktur_unit", "manager", "kepala_divisi"], "pada unit/departemen yang menjadi cakupannya"),
  },
  {
    id: "meeting-view",
    label: "Melihat rapat",
    source: "PRD 5.1 (hanya rapat sesuai unit, departemen, undangan, atau izin eksplisit)",
    enforcement: "Ditegakkan: can_view_meeting() di RLS; Demo meniru aturan yang sama (diuji).",
    grants: Object.fromEntries(
      (["super_admin", "ceo", "direktur_unit", "manager", "kepala_divisi", "notulis", "pimpinan_rapat", "staff"] as AppRole[]).map((r) => [r, { grant: "bersyarat" as Grant, note: "sesuai cakupan, undangan, atau izin eksplisit" }]),
    ) as Capability["grants"],
  },
  {
    id: "meeting-secret",
    label: "Membuka isi rapat Rahasia secara otomatis",
    source: "PRD 5.1 (Rahasia hanya untuk yang diberi izin eksplisit; CEO tidak otomatis)",
    enforcement: "Ditegakkan: can_view_meeting() di RLS.",
    grants: only([]),
  },
  {
    id: "dashboard-group",
    label: "Dasbor lintas unit dan laporan grup",
    source: "PRD 5 (CEO Grup)",
    enforcement: "Cakupan data per peran diterapkan di server melalui RLS (catatan di dasbor).",
    grants: only(["ceo"]),
  },
  {
    id: "minute-draft",
    label: "Menyusun dan mengirim draf notulen",
    source: "PRD 5 (Notulis: rapat yang ditugaskan)",
    enforcement: "Demo: perintah domain. Produksi: menunggu integrasi database notulen.",
    grants: only(["notulis"], "untuk rapat yang ditugaskan kepadanya"),
  },
  {
    id: "minute-approve",
    label: "Meninjau, menyetujui, atau meminta revisi notulen",
    source: "PRD 5 (Pimpinan Rapat; Direktur/Mudir Unit sesuai alur)",
    enforcement: "Demo: hanya pimpinan rapat tiap rapat. Alur persetujuan resmi belum diputuskan (PRD 20.2).",
    grants: only(["pimpinan_rapat", "direktur_unit"], "sesuai alur dan kewenangan rapat"),
  },
  {
    id: "action-progress",
    label: "Memperbarui progres tindak lanjut yang ditugaskan, mengisi kehadiran",
    source: "PRD 5 (Staff/Karyawan) dan PRD 10 (PIC memperbarui progres tugasnya)",
    enforcement: "Demo: perintah domain. Produksi: menunggu integrasi.",
    grants: only(["staff"], "tugas dan rapat miliknya"),
  },
  {
    id: "action-monitor",
    label: "Memantau tindak lanjut pada departemen/divisi",
    source: "PRD 5 (Manager: tindak lanjut departemen/unit; Kepala Divisi: tindak lanjut divisi)",
    enforcement: "Demo: perintah domain. Produksi: menunggu integrasi.",
    grants: only(["manager", "kepala_divisi"], "pada departemen/divisi tanggung jawabnya"),
  },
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
