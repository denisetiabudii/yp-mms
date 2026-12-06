/**
 * Pelaku audit: pengguna yang sebenarnya (nama dan email SAAT peristiwa), peran saat itu sebagai konteks, target akun, dan
 * pemrakarsa. Peran tidak pernah menggantikan identitas pelaku. Baris yang dicatat sebelum kolom ini ada tidak memiliki email
 * atau peran saat itu; tampilan menyebutnya "tidak tercatat" dan tidak menebak dari data akun yang sekarang.
 */
import { isAppRole, ROLE_LABELS } from "@/lib/auth/roles";
import type { AuditRow } from "@/lib/audit";

export type ActorView = {
  name: string;
  email: string | null;
  /** Peran saat peristiwa, atau null bila tidak tercatat. */
  role: string | null;
  initiator: "user" | "system";
  /** Nama akun yang terkena peristiwa bila berbeda dari pelaku. */
  target: string | null;
};

export function describeActor(row: Pick<AuditRow, "actor_id" | "actor_name" | "actor_email" | "actor_role" | "initiator" | "target_user_id" | "object_label" | "object_type" | "entity_id">): ActorView {
  const system = row.initiator === "system" || (!row.initiator && !row.actor_id);
  const targetsAccount = ["Pengguna", "Akun"].includes(row.object_type) && (row.target_user_id ?? row.entity_id) && (row.target_user_id ?? row.entity_id) !== row.actor_id;

  return {
    name: row.actor_name,
    email: row.actor_email ?? null,
    role: isAppRole(row.actor_role) ? ROLE_LABELS[row.actor_role] : null,
    initiator: system ? "system" : "user",
    target: targetsAccount ? row.object_label : null,
  };
}

/** Teks satu sel untuk CSV. */
export function actorText(view: ActorView): string {
  return [view.name, view.email ? `<${view.email}>` : "", view.initiator === "system" ? "(sistem)" : ""].filter(Boolean).join(" ");
}
