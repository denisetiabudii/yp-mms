import type { PositionRole } from "@/lib/node-positions";
import type { OrgRow } from "@/lib/organization";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { isAdminClientConfigured } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { buildNodeOptions } from "@/lib/users-db";

import { InviteForm } from "./invite-form";

export const metadata = { title: "Undang Pengguna | YP-MMS" };

export default async function InviteUserPage() {
  await requireRole(ADMIN_ROLES);
  const supabase = await createClient();

  const [nodes, positions, nodePositions] = await Promise.all([
    supabase.from("org_nodes").select("id, parent_id, kind, name, code, is_active, sort_order"),
    supabase.from("positions").select("id, name, is_active").eq("is_active", true).order("name"),
    // Jabatan per node (Tahap A). Tabel belum ada (migrasi belum diterapkan): pilihan jabatan seperti sebelumnya.
    supabase.from("node_positions").select("org_node_id, position_id, app_role"),
  ]);

  const failed = [nodes, positions].find((result) => result.error);

  // Dilempar ke error.tsx (pesan teknis tidak ditampilkan ke pengguna).
  if (failed?.error) throw new Error(`Gagal memuat pilihan undangan: ${failed.error.code ?? failed.error.message}`);

  return (
    <InviteForm
      // Hanya node aktif yang boleh dipilih untuk penugasan baru.
      nodes={buildNodeOptions((nodes.data ?? []) as OrgRow[]).filter((n) => n.active)}
      positions={((positions.data ?? []) as { id: string; name: string }[]).map((p) => ({ id: p.id, name: p.name }))}
      nodePositions={nodePositions.error ? null : ((nodePositions.data ?? []) as { org_node_id: string; position_id: string; app_role: PositionRole }[]).map((r) => ({ nodeId: r.org_node_id, positionId: r.position_id, role: r.app_role }))}
      configured={isAdminClientConfigured()}
    />
  );
}
