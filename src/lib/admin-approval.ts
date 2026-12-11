/** Jenis tindakan terhadap Super Admin yang memerlukan persetujuan (migrasi 20270108000000). Harus sama dengan batasan di database. */
export const APPROVAL_ACTIONS = [
  { value: "cabut_super_admin", label: "Mencabut Super Admin" },
  { value: "nonaktifkan_akun", label: "Menonaktifkan akun Super Admin" },
  { value: "hapus_akun", label: "Menghapus akun Super Admin" },
  { value: "ubah_cakupan_admin", label: "Mengubah cakupan Super Admin" },
] as const;

export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number]["value"];

export const approvalActionLabel = (action: string) => APPROVAL_ACTIONS.find((a) => a.value === action)?.label ?? action;

export type ApprovalTarget = { id: string; name: string; scope: string };
export type PendingApproval = { id: string; actionLabel: string; targetName: string; requesterName: string; reason: string; createdAt: string };
export type MyApproval = { id: string; actionLabel: string; targetName: string; reason: string; status: string; createdAt: string; expiresAt: string | null; approverName: string | null };
