import { ContentSettings } from "@/components/settings/content-settings";
import { NodePositionSettings, type MismatchView, type NodeOption, type NodePositionView } from "@/components/settings/node-position-settings";
import { ScopedAdminSettings, type ScopedAdminView, type UnitDepthView } from "@/components/settings/scoped-admin-settings";
import { SessionSettings } from "@/components/settings/session-settings";
import { TeamSettings } from "@/components/settings/team-settings";
import { WorkflowSettings } from "@/components/settings/workflow-settings";
import { parseTemplate } from "@/lib/minute-template";
import { loadAttachmentLimits } from "@/lib/attachments/server";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { buildOrgTree, computeMemberCounts, type OrgRow } from "@/lib/organization";
import { createClient } from "@/lib/supabase/server";
import { reviewSlaDays, type CompletionRule } from "@/lib/workflow-settings";

import { OrganizationView } from "./organization-view";
import type { AppRole } from "@/lib/auth/roles";
import type { PositionRole } from "@/lib/node-positions";
import { realignAccountRolesAction, removeNodeAdminAction, removeNodePositionAction, setAdminDepthAction, setNodeAdminAction, saveAttachmentLimitsAction, saveCompletionRuleAction, saveMeetingTypeAction, saveMinuteTemplateAction, saveNodePositionAction, saveReviewSlaAction, saveSessionMaxHoursAction, saveTeamAction, setTeamMembersAction } from "./settings-actions";

export const metadata = { title: "Organisasi | YP-MMS" };

export default async function OrganizationPage() {
  const me = await requireRole(ADMIN_ROLES);
  const scoped = me.adminScope ?? null; // Super Admin Unit/turunan; null = Super Admin Grup
  const supabase = await createClient();

  // RLS: semua pengguna login boleh membaca struktur; halaman ini dibatasi Super Admin oleh layout.tsx.
  // CATATAN: PostgREST membatasi 1000 baris per permintaan. Bila penugasan melebihi itu,
  // pindahkan penghitungan anggota ke SQL (view/fungsi) agar tetap akurat.
  const [nodes, positions, assignments, activeProfiles, types, sla, rules, templateRows, limits, teams, teamMembers, people, nodePositions, mismatchRows, sessionHours, scopeRows, depthRows] = await Promise.all([
    supabase.from("org_nodes").select("id, parent_id, kind, name, code, is_active, sort_order"),
    supabase.from("positions").select("id, name").order("name"),
    supabase.from("user_assignments").select("user_id, org_node_id, position_id"),
    supabase.from("profiles").select("id").eq("is_active", true),
    // Semua pembacaan dijalankan bersamaan: tiap panggilan ke database memakan waktu jaringan.
    supabase.from("meeting_types").select("id, code, name, is_active, sort_order").order("sort_order"),
    supabase.from("app_settings").select("value").eq("key", "minute_review_sla_days").maybeSingle(),
    supabase.from("unit_completion_rules").select("org_node_id, rule"),
    supabase.from("meeting_types").select("id, code, name, minute_template").eq("is_active", true).order("sort_order"),
    loadAttachmentLimits(),
    // Tim dan komite (PRD §6). Tabel belum ada (migrasi belum diterapkan): bagian ini tidak ditampilkan.
    supabase.from("teams").select("id, name, description, is_active").order("name"),
    supabase.from("team_members").select("team_id, user_id"),
    supabase.from("profiles").select("id, full_name").eq("is_active", true).neq("role", "super_admin").order("full_name"),
    // Jabatan per node (Tahap A). Tabel belum ada (migrasi belum diterapkan): bagian ini tidak ditampilkan.
    supabase.from("node_positions").select("org_node_id, position_id, app_role"),
    supabase.rpc("admin_assignment_mismatches"),
    supabase.from("app_settings").select("value").eq("key", "session_max_hours").maybeSingle(),
    // Super Admin bertingkat (Tahap C). Tabel/kolom belum ada (migrasi belum diterapkan): bagian ini tidak ditampilkan.
    supabase.from("admin_scopes").select("user_id, org_node_id"),
    supabase.from("org_nodes").select("id, admin_depth"),
  ]);

  const failed = [nodes, positions, assignments, activeProfiles].find((result) => result.error);

  // Dilempar ke error.tsx (pesan teknis tidak ditampilkan ke pengguna).
  if (failed?.error) throw new Error(`Gagal memuat organisasi: ${failed.error.code ?? failed.error.message}`);

  const allRows = (nodes.data ?? []) as OrgRow[];
  // Super Admin Unit melihat hanya node cakupannya dan turunannya.
  const inScope = new Set<string>(scoped ? [scoped.nodeId] : allRows.map((r) => r.id));

  if (scoped) {
    let grew = true;

    while (grew) {
      grew = false;
      for (const r of allRows) if (r.parent_id && inScope.has(r.parent_id) && !inScope.has(r.id)) { inScope.add(r.id); grew = true; }
    }
  }

  const rows = allRows.filter((r) => inScope.has(r.id));
  const tree = buildOrgTree(rows, scoped?.nodeId);

  if (!tree) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl font-bold text-slate-800">Data organisasi belum tersedia</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Struktur awal belum disemai. Jalankan migrasi <span className="font-mono">20261112000000_org_structure.sql</span> di
          Supabase.
        </p>
      </div>
    );
  }

  const assignmentRows = (assignments.data ?? []) as { user_id: string; org_node_id: string; position_id: string }[];
  const activeIds = new Set<string>((activeProfiles.data ?? []).map((p: { id: string }) => p.id));
  const memberCounts = computeMemberCounts(rows, assignmentRows, activeIds);

  const used = new Map<string, number>();

  assignmentRows.forEach((a) => used.set(a.position_id, (used.get(a.position_id) ?? 0) + 1));

  const positionRows = ((positions.data ?? []) as { id: string; name: string }[]).map((p) => ({
    id: p.id,
    name: p.name,
    used: used.get(p.id) ?? 0,
  }));

  const teamRows = teams.error ? null : ((teams.data ?? []) as { id: string; name: string; description: string | null; is_active: boolean }[]).map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description ?? "",
    isActive: t.is_active,
    memberIds: ((teamMembers.data ?? []) as { team_id: string; user_id: string }[]).filter((m) => m.team_id === t.id).map((m) => m.user_id),
  }));
  // Tabel aturan penyelesaian belum ada = pengaturan belum diaktifkan; galat lain tetap dilempar.
  const notEnabled = rules.error?.code === "PGRST205" || rules.error?.code === "42P01";
  const settingsError = types.error ?? sla.error ?? (notEnabled ? null : rules.error);

  if (settingsError) throw new Error(`Gagal memuat pengaturan: ${settingsError.code ?? settingsError.message}`);

  const nodeOptions: NodeOption[] = [];
  const walk = (parentId: string | null, depth: number) => {
    rows
      .filter((r) => r.parent_id === parentId)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "id"))
      .forEach((r) => {
        nodeOptions.push({ id: r.id, label: `${"— ".repeat(depth)}${r.name}`, kind: r.kind, isActive: r.is_active });
        walk(r.id, depth + 1);
      });
  };

  if (scoped) {
    const root = rows.find((r) => r.id === scoped.nodeId);

    if (root) nodeOptions.push({ id: root.id, label: root.name, kind: root.kind, isActive: root.is_active });
    walk(scoped.nodeId, 1);
  } else {
    walk(null, 0);
  }

  // Super Admin bertingkat: daftar penunjukan, calon, node yang dapat ditunjuk, dan kedalaman per unit.
  const depthOf = new Map(((depthRows.data ?? []) as { id: string; admin_depth: "unit" | "divisi" }[]).map((d) => [d.id, d.admin_depth]));
  const scopeEnabled = !scopeRows.error && !depthRows.error;
  const nameOf = new Map(allRows.map((r) => [r.id, r.name]));
  const personName = new Map(((people.data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const scopedAdmins: ScopedAdminView[] = scopeEnabled
    ? ((scopeRows.data ?? []) as { user_id: string; org_node_id: string }[]).filter((s) => s.user_id !== me.id).map((s) => ({ userId: s.user_id, name: personName.get(s.user_id) ?? "Super Admin", nodeId: s.org_node_id, nodeName: nameOf.get(s.org_node_id) ?? "—" }))
    : [];
  const myUnitDepth = scoped ? depthOf.get(scoped.nodeId) : undefined;
  const appointNodes = scoped
    ? myUnitDepth === "divisi" ? rows.filter((r) => r.is_active && (r.kind === "departemen" || r.kind === "divisi")).map((r) => ({ id: r.id, label: r.name })) : []
    : allRows.filter((r) => r.is_active && r.kind === "unit").map((r) => ({ id: r.id, label: r.name }));
  const unitDepths: UnitDepthView[] = scoped ? [] : allRows.filter((r) => r.kind === "unit" && r.is_active).map((r) => ({ id: r.id, name: r.name, depth: depthOf.get(r.id) ?? "unit" }));

  const heldBy = new Map<string, number>();

  assignmentRows.forEach((a) => heldBy.set(`${a.org_node_id}|${a.position_id}`, (heldBy.get(`${a.org_node_id}|${a.position_id}`) ?? 0) + 1));

  const nodePositionRows: NodePositionView[] | null = nodePositions.error
    ? null
    : ((nodePositions.data ?? []) as { org_node_id: string; position_id: string; app_role: PositionRole }[]).map((r) => ({
        nodeId: r.org_node_id,
        positionId: r.position_id,
        role: r.app_role,
        held: heldBy.get(`${r.org_node_id}|${r.position_id}`) ?? 0,
      }));
  const mismatches: MismatchView[] = ((mismatchRows.data ?? []) as { full_name: string; account_role: AppRole; node_name: string; position_name: string; position_role: AppRole }[]).map((m) => ({
    userName: m.full_name,
    accountRole: m.account_role,
    nodeName: m.node_name,
    positionName: m.position_name,
    positionRole: m.position_role,
  }));

  const ruleOf = new Map(((rules.data ?? []) as { org_node_id: string; rule: CompletionRule }[]).map((r) => [r.org_node_id, r.rule]));

  return (
    <div className="space-y-8">
      <p className="flex justify-end gap-4 text-sm"><a href="/organization/access-tree" className="font-medium text-blue-700 hover:underline">Pohon Hak Akses</a>{!scoped && <a href="/organization/health" className="font-medium text-blue-700 hover:underline">Kesehatan Sistem</a>}</p>
      <OrganizationView tree={tree} positions={positionRows} memberCounts={memberCounts} limited={!!scoped} />
      {nodePositionRows && (
        <NodePositionSettings
          nodes={nodeOptions}
          positions={positionRows.map((p) => ({ id: p.id, name: p.name }))}
          rows={nodePositionRows}
          mismatches={mismatches}
          onSave={saveNodePositionAction}
          onRemove={removeNodePositionAction}
          onRealign={realignAccountRolesAction}
        />
      )}
      {scopeEnabled && (!scoped || appointNodes.length > 0 || scopedAdmins.length > 0) && (
        <ScopedAdminSettings
          admins={scopedAdmins}
          candidates={((people.data ?? []) as { id: string; full_name: string }[]).map((p) => ({ id: p.id, name: p.full_name }))}
          nodes={appointNodes}
          units={unitDepths}
          approvalsHref="/persetujuan-admin"
          onAppoint={setNodeAdminAction}
          onRemove={removeNodeAdminAction}
          onDepth={setAdminDepthAction}
        />
      )}
      {scoped ? null : (<>
      {/* Batas umur sesi: baris pengaturan belum ada (migrasi belum diterapkan) = bagian ini tidak ditampilkan. */}
      {typeof sessionHours.data?.value === "number" && <SessionSettings hours={sessionHours.data.value} onSave={saveSessionMaxHoursAction} />}
      <ContentSettings
        maxMb={limits.maxMb}
        allowed={limits.allowed}
        templates={((templateRows.data ?? []) as { id: string; code: string; name: string; minute_template: unknown }[]).map((t) => { const p = parseTemplate(t.minute_template); return { id: t.id, code: t.code, name: t.name, hint: p.hint ?? "", outline: p.outline?.discussion ?? "" }; })}
        onSaveLimits={saveAttachmentLimitsAction}
        onSaveTemplate={saveMinuteTemplateAction}
      />
      {teamRows && (
        <TeamSettings
          teams={teamRows}
          people={((people.data ?? []) as { id: string; full_name: string }[]).map((p) => ({ id: p.id, name: p.full_name }))}
          onSaveTeam={saveTeamAction}
          onSetMembers={setTeamMembersAction}
        />
      )}
      {notEnabled ? (
        <p role="status" className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Pengaturan rapat dan tindak lanjut belum diaktifkan di database ini.</p>
      ) : (
        <WorkflowSettings
          types={((types.data ?? []) as { id: string; code: string; name: string; is_active: boolean; sort_order: number | null }[]).map((t) => ({ id: t.id, code: t.code, name: t.name, isActive: t.is_active, sortOrder: t.sort_order ?? 0 }))}
          reviewSlaDays={reviewSlaDays(sla.data?.value)}
          units={rows.filter((r) => r.kind === "unit" && r.is_active).map((r) => ({ id: r.id, name: r.name, rule: ruleOf.get(r.id) ?? "note_or_evidence" }))}
          onSaveType={saveMeetingTypeAction}
          onSaveSla={saveReviewSlaAction}
          onSaveRule={saveCompletionRuleAction}
        />
      )}
      </>)}
    </div>
  );
}
