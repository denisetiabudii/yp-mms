import { roleKey, roleLabel } from "@/lib/role-identity";

/** Lencana role bersama: label role selalu tertulis (warna bukan satu-satunya penanda), dengan cadangan aman untuk role tak dikenal. */
export function RoleBadge({ role, className = "" }: { role: unknown; className?: string }) {
  return (
    <span
      data-role={roleKey(role)}
      className={`inline-flex items-center gap-1.5 rounded-full border border-(--role-edge) bg-(--role-soft) px-2.5 py-0.5 text-xs font-semibold text-(--role-text) ${className}`}
    >
      <span aria-hidden="true" className="size-2 rounded-full bg-(--role)" />
      {roleLabel(role)}
    </span>
  );
}
