/**
 * Izin di muka dari CEO kepada Super Admin (migrasi 20270123000000). Jenis tindakan di sini sama dengan approval_category() di database; urusan Super Admin,
 * akun CEO, dan pengangkatan CEO tidak pernah tercakup.
 */
export const GRANT_CATEGORIES = [
  { value: "tambah", label: "Tambah", hint: "undang akun, tambah unit, jabatan, tim, jenis rapat" },
  { value: "ubah", label: "Ubah", hint: "nama unit, data akun, jabatan di unit, pengaturan sistem" },
  { value: "penugasan", label: "Penugasan", hint: "tugaskan atau pindahkan orang" },
  { value: "status", label: "Nonaktifkan / aktifkan", hint: "akun dan unit" },
  { value: "hapus", label: "Hapus", hint: "akun dan master jabatan" },
] as const;

export const GRANT_DURATIONS = [
  { hours: 1, label: "1 jam" },
  { hours: 8, label: "8 jam" },
  { hours: 24, label: "1 hari" },
  { hours: 168, label: "7 hari" },
  { hours: 720, label: "30 hari" },
  { hours: 2160, label: "90 hari" },
] as const;

export type AdminGrant = { id: string; granteeName: string; categories: string[]; nodeName: string | null; includeChildren: boolean; note: string; expiresAt: string; grantedByName: string };
export type GrantCandidate = { id: string; name: string; scope: string };
export type GrantNode = { id: string; label: string };

export const grantCategoryLabel = (value: string) => GRANT_CATEGORIES.find((c) => c.value === value)?.label ?? value;

export const grantWhere = (grant: Pick<AdminGrant, "nodeName" | "includeChildren">) =>
  grant.nodeName ? `${grant.nodeName}${grant.includeChildren ? " dan turunannya" : " saja"}` : "Seluruh organisasi";
