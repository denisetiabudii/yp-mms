import type { PositionRole } from "@/lib/node-positions";
import Link from "next/link";
import { accountLabel } from "@/lib/account-label";
import { hoursAgoIso } from "@/lib/audit";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { isAppRole, type AppRole } from "@/lib/auth/roles";
import { getSessionState } from "@/lib/auth/session";
import { wibDateTime } from "@/lib/meeting-data/database";
import type { OrgRow } from "@/lib/organization";
import { createClient } from "@/lib/supabase/server";
import { buildNodeOptions, deriveUserStatus, type UserRow } from "@/lib/users-db";

import { UsersView, type UserVM } from "./users-view";
import { AuditorPanel } from "@/components/users/auditor-panel";
import { setAuditorAction } from "./actions";

export const metadata = { title: "Pengguna dan Hak Akses | YP-MMS" };


export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const me = await requireRole(ADMIN_ROLES);
  const groupAdmin = !me.adminScope; // Super Admin Unit: lingkup dan fitur terbatas
  const { q } = await searchParams;
  const initialSearch = typeof q === "string" ? q.slice(0, 100) : "";
  const session = await getSessionState();
  const supabase = await createClient();

  // admin_list_users() hanya mau dijalankan Super Admin (dicek di database); layout.tsx juga membatasi halaman ini.
  const [users, nodes, positions, assignments, nodePositions] = await Promise.all([
    supabase.rpc("admin_list_users"),
    supabase.from("org_nodes").select("id, parent_id, kind, name, code, is_active, sort_order"),
    supabase.from("positions").select("id, name, is_active").order("name"),
    supabase.from("user_assignments").select("user_id, org_node_id, position_id"),
    // Jabatan per node (Tahap A). Tabel belum ada (migrasi belum diterapkan): pilihan jabatan seperti sebelumnya.
    supabase.from("node_positions").select("org_node_id, position_id, app_role"),
  ]);

  const failed = [users, nodes, positions, assignments].find((result) => result.error);

  // Dilempar ke error.tsx (pesan teknis tidak ditampilkan ke pengguna).
  if (failed?.error) throw new Error(`Gagal memuat pengguna: ${failed.error.code ?? failed.error.message}`);

  const byUser = new Map<string, { orgNodeId: string; positionId: string }[]>();

  ((assignments.data ?? []) as { user_id: string; org_node_id: string; position_id: string }[]).forEach((a) =>
    byUser.set(a.user_id, [...(byUser.get(a.user_id) ?? []), { orgNodeId: a.org_node_id, positionId: a.position_id }]),
  );

  // Riwayat penugasan (PRD 19). Tabel belum ada (migrasi belum diterapkan) = tanpa riwayat; bagian itu tidak ditampilkan.
  const history = await supabase.from("user_assignment_history").select("id, user_id, org_node_id, position_id, started_at, ended_at").order("id", { ascending: false });
  const historyRows = (history.data ?? []) as { id: number; user_id: string; org_node_id: string; position_id: string; started_at: string; ended_at: string | null }[];

  const rows = (users.data ?? []) as UserRow[];

  const vm: UserVM[] = rows.map((row) => ({
    id: row.id,
    name: row.full_name,
    email: row.email ?? "",
    employeeNo: row.employee_no ?? "",
    role: (isAppRole(row.role) ? row.role : "staff") as AppRole,
    status: deriveUserStatus(row),
    lastLogin: row.last_sign_in_at,
    assignments: byUser.get(row.id) ?? [],
    history: historyRows.filter((h) => h.user_id === row.id).map((h) => ({ id: String(h.id), orgNodeId: h.org_node_id, positionId: h.position_id, startedAt: wibDateTime(h.started_at).date, endedAt: h.ended_at ? wibDateTime(h.ended_at).date : null })),
  }));

  // Penugasan Auditor (PRD §13). Tabel belum ada (migrasi belum diterapkan): panel tidak ditampilkan.
  const viewers = await supabase.from("audit_viewers").select("user_id");
  const auditorIds = new Set(((viewers.data ?? []) as { user_id: string }[]).map((v) => v.user_id));
  const nodeName = new Map(((nodes.data ?? []) as { id: string; name: string }[]).map((n) => [n.id, n.name]));
  const positionName = new Map(((positions.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const placement = (u: UserVM) => (u.assignments[0] ? `${positionName.get(u.assignments[0].positionId) ?? ""} ${nodeName.get(u.assignments[0].orgNodeId) ?? ""}` : "");
  const people = vm.filter((u) => u.role !== "super_admin" && u.status === "Aktif").map((u) => ({ id: u.id, name: accountLabel(u.name, placement(u)) }));

  // Indikator adopsi (PRD 3): akun aktif yang masuk dalam 30 hari terakhir.
  const since = Date.parse(hoursAgoIso(24 * 30));
  const recentlyActive = vm.filter((u) => u.status === "Aktif" && u.lastLogin && Date.parse(u.lastLogin) >= since).length;

  return (
    <>
    {/* Hanya Produksi (halaman ini tidak dipakai Mode Demo). */}
    {groupAdmin && <p className="text-right text-sm"><Link href="/users/coordination" className="font-medium text-blue-700 hover:underline">Koordinasi Rapat (rapat tanpa penanggung jawab utama)</Link></p>}
    <UsersView
      recentlyActive={recentlyActive}
      key={initialSearch}
      initialSearch={initialSearch}
      users={vm}
      nodeOptions={buildNodeOptions((nodes.data ?? []) as OrgRow[])}
      positions={((positions.data ?? []) as { id: string; name: string; is_active: boolean }[]).map((p) => ({
        id: p.id,
        name: p.name,
        active: p.is_active,
      }))}
      nodePositions={nodePositions.error ? null : ((nodePositions.data ?? []) as { org_node_id: string; position_id: string; app_role: PositionRole }[]).map((r) => ({ nodeId: r.org_node_id, positionId: r.position_id, role: r.app_role }))}
      selfId={session.status === "ok" ? session.user.id : ""}
      groupAdmin={groupAdmin}
    />
    {groupAdmin && !viewers.error && <AuditorPanel auditors={vm.filter((u) => auditorIds.has(u.id)).map((u) => ({ id: u.id, name: u.name }))} candidates={people} onSet={setAuditorAction} />}
    </>
  );
}
