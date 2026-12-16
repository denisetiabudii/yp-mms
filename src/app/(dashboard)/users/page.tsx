import { MailPlus } from "lucide-react";
import { createButtonClass } from "@/components/ui/form-styles";
import type { PositionRole } from "@/lib/node-positions";
import Link from "@/components/plain-link";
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
import { UnitOverview } from "@/components/users/unit-overview";
import { UnitTreeLink } from "@/components/users/unit-tree-link";
import { ViewerPosition } from "@/components/users/viewer-position";
import { buildUnitOverview, scopeTitle, usersInScope, type OverviewInput } from "@/lib/users-overview";
import { setAuditorAction } from "./actions";

export const metadata = { title: "Pengguna dan Hak Akses | YP-MMS" };


export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; unit?: string | string[] }> }) {
  const me = await requireRole(ADMIN_ROLES);
  const groupAdmin = !me.adminScope; // Super Admin Unit: lingkup dan fitur terbatas
  const { q, unit } = await searchParams;
  const unitParam = typeof unit === "string" ? unit.slice(0, 64) : "";
  const initialSearch = typeof q === "string" ? q.slice(0, 100) : "";
  const session = await getSessionState();
  const supabase = await createClient();

  // admin_list_users() hanya mau dijalankan Super Admin (dicek di database); layout.tsx juga membatasi halaman ini.
  const [users, nodes, positions, assignments, nodePositions, adminScopes] = await Promise.all([
    supabase.rpc("admin_list_users"),
    supabase.from("org_nodes").select("id, parent_id, kind, name, code, is_active, sort_order"),
    supabase.from("positions").select("id, name, is_active").order("name"),
    supabase.from("user_assignments").select("user_id, org_node_id, position_id"),
    // Jabatan per node (Tahap A). Tabel belum ada (migrasi belum diterapkan): pilihan jabatan seperti sebelumnya.
    supabase.from("node_positions").select("org_node_id, position_id, app_role"),
    // Super Admin Unit per node (Tahap C); tabel belum ada = semua unit diurus Super Admin Grup.
    supabase.from("admin_scopes").select("user_id, org_node_id"),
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

  // Tampilan awal per unit: admin memilih satu unit, lalu daftar hanya memuat unit itu (tidak tercampur). Kartu dibangun dari data organisasi yang hidup.
  const overviewInput: OverviewInput = {
    nodes: ((nodes.data ?? []) as { id: string; parent_id: string | null; kind: OverviewInput["nodes"][number]["kind"]; name: string; code: string | null; is_active: boolean }[]).map((n) => ({ id: n.id, parentId: n.parent_id, kind: n.kind, name: n.name, code: n.code, isActive: n.is_active })),
    users: vm.map((u) => ({ id: u.id, name: u.name, role: u.role, status: u.status, assignments: u.assignments })),
    positionNames: positionName,
    scopes: adminScopes.error ? [] : ((adminScopes.data ?? []) as { user_id: string; org_node_id: string }[]).map((s) => ({ userId: s.user_id, nodeId: s.org_node_id })),
  };
  const cards = buildUnitOverview(overviewInput);
  // Super Admin Unit hanya melihat unitnya: bila hanya ada satu, langsung dibuka.
  const ownUnits = groupAdmin ? [] : cards.filter((c) => c.kind === "unit" && c.total > 0);
  const scopeKey = unitParam || (ownUnits.length === 1 ? ownUnits[0].key : "");
  const scopeName = scopeKey ? scopeTitle(overviewInput, scopeKey) : null;
  const canGoBack = groupAdmin || ownUnits.length !== 1;

  if (!scopeName && !initialSearch) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Pengguna &amp; Hak Akses</h1>
            <p className="text-sm text-muted-foreground">Klik sebuah unit pada pohon untuk melihat nama dan jabatan penggunanya. Daftar hanya memuat unit yang dipilih supaya tidak tercampur. {recentlyActive} akun aktif masuk dalam 30 hari terakhir.</p>
          </div>
          <Link href="/users/invite" className={createButtonClass}><MailPlus className="size-4" aria-hidden="true" />Undang Pengguna</Link>
        </div>
        <form action="/users" method="get" role="search" className="flex gap-2">
          <input name="q" type="search" aria-label="Cari pengguna di semua unit" placeholder="Cari nama, email, NOID di semua unit…" className="h-9 w-full max-w-md rounded-lg border border-slate-200 bg-white px-3 text-sm" />
          <button type="submit" className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium btn-primary">Cari</button>
        </form>
        {groupAdmin && <p className="text-sm"><Link href="/users/coordination" className="font-medium text-blue-700 hover:underline">Koordinasi Rapat (rapat tanpa penanggung jawab utama)</Link></p>}
        <ViewerPosition nodes={overviewInput.nodes} scopeNodeId={me.adminScope?.nodeId ?? null} unitAdmins={overviewInput.scopes.map((s) => s.nodeId)} />
        <UnitTreeLink input={overviewInput} viewerScope={me.adminScope?.nodeId ?? null} />
        <UnitOverview cards={cards.filter((c) => c.kind === "super_admin" || c.kind === "belum")} hrefFor={(card) => `/users?unit=${encodeURIComponent(card.key)}`} />
        {groupAdmin && !viewers.error && <AuditorPanel auditors={vm.filter((u) => auditorIds.has(u.id)).map((u) => ({ id: u.id, name: u.name }))} candidates={people} onSet={setAuditorAction} />}
      </div>
    );
  }

  const scopedIds = scopeName ? new Set(usersInScope(overviewInput, scopeKey).map((u) => u.id)) : null;
  const shown = scopedIds ? vm.filter((u) => scopedIds.has(u.id)) : vm;

  return (
    <>
    {/* Hanya Produksi (halaman ini tidak dipakai Mode Demo). */}
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {canGoBack ? <Link href="/users" className="font-medium text-blue-700 hover:underline">← Semua unit</Link> : <span />}
      {scopeName ? <span className="rounded-lg bg-slate-100 px-3 py-1 font-semibold text-slate-800">{scopeName} · {shown.length} akun</span> : <span className="text-slate-500">Hasil pencarian di semua unit</span>}
    </div>
    {!groupAdmin && <ViewerPosition nodes={overviewInput.nodes} scopeNodeId={me.adminScope?.nodeId ?? null} unitAdmins={overviewInput.scopes.map((s) => s.nodeId)} />}
    {groupAdmin && <p className="text-right text-sm"><Link href="/users/coordination" className="font-medium text-blue-700 hover:underline">Koordinasi Rapat (rapat tanpa penanggung jawab utama)</Link></p>}
    <UsersView
      recentlyActive={shown.filter((u) => u.status === "Aktif" && u.lastLogin && Date.parse(u.lastLogin) >= since).length}
      key={`${initialSearch}|${scopeKey}`}
      initialSearch={initialSearch}
      users={shown}
      scoped={!!scopeName}
      nodeOptions={buildNodeOptions((nodes.data ?? []) as OrgRow[])}
      positions={((positions.data ?? []) as { id: string; name: string; is_active: boolean }[]).map((p) => ({
        id: p.id,
        name: p.name,
        active: p.is_active,
      }))}
      nodePositions={nodePositions.error ? null : ((nodePositions.data ?? []) as { org_node_id: string; position_id: string; app_role: PositionRole }[]).map((r) => ({ nodeId: r.org_node_id, positionId: r.position_id, role: r.app_role }))}
      selfId={session.status === "ok" ? session.user.id : ""}
      adminScopes={Object.fromEntries(overviewInput.scopes.map((s) => [s.userId, s.nodeId]))}
      groupAdmin={groupAdmin}
    />
    {groupAdmin && !scopeName && !viewers.error && <AuditorPanel auditors={vm.filter((u) => auditorIds.has(u.id)).map((u) => ({ id: u.id, name: u.name }))} candidates={people} onSet={setAuditorAction} />}
    </>
  );
}
