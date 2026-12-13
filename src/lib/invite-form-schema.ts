import { z } from "zod";

import type { AppRole } from "@/lib/auth/roles";
import { validateInviteFields, type InviteField } from "@/lib/users-db";

/**
 * Formulir undangan pengguna (React Hook Form + Zod, PRD §11). Aturan tidak ditulis ulang: skema memakai validateInviteFields
 * (aturan yang sama dengan Server Action) dan menambah aturan baris penugasan yang belum lengkap.
 */
export type InviteRow = { key: number; orgNodeId: string; positionId: string };
export type InviteFormValues = { name: string; email: string; employeeNo: string; role: AppRole; rows: InviteRow[] };

export function inviteInput(v: InviteFormValues) {
  return {
    email: v.email,
    fullName: v.name,
    employeeNo: v.employeeNo,
    role: v.role,
    // Super Admin tidak memegang jabatan: baris penugasan di formulir diabaikan.
    items: v.role === "super_admin" ? [] : v.rows.filter((r) => r.orgNodeId && r.positionId).map((r) => ({ org_node_id: r.orgNodeId, position_id: r.positionId })),
  };
}

export function inviteFieldErrors(v: InviteFormValues): Partial<Record<InviteField, string>> {
  const found = validateInviteFields(inviteInput(v));

  // Baris penugasan yang belum lengkap dilaporkan terpisah dari "tidak ada penugasan".
  if (v.role !== "super_admin" && v.rows.some((r) => !r.orgNodeId || !r.positionId) && !found.items) {
    found.items = "Lengkapi unit dan jabatan di setiap baris penugasan, atau hapus baris yang kosong.";
  }

  return found;
}

export const inviteFormSchema = z.custom<InviteFormValues>((value) => typeof value === "object" && value !== null).superRefine((v, ctx) => {
  for (const [key, message] of Object.entries(inviteFieldErrors(v))) {
    if (message) ctx.addIssue({ code: "custom", path: [key], message });
  }
});
