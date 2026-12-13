import { AdminGrantSettings } from "@/components/settings/admin-grant-settings";
import { ApprovalCenter } from "@/components/settings/approval-center";
import type { ApprovalTarget, DelegateCandidate, MyApproval, PendingApproval } from "@/lib/admin-approval";
import type { AdminGrant, GrantCandidate, GrantNode } from "@/lib/admin-grants";
import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";
import { requireApprover } from "@/lib/auth/guards";
import { UnitApproverSettings, type UnitApproverUnit } from "@/components/settings/unit-approver-settings";
import { createClient } from "@/lib/supabase/server";

import { createGrantAction, decideApprovalAction, requestApprovalAction, revokeGrantAction, setApprovalDelegateAction, setUnitApproverAction } from "./actions";

export const metadata = { title: "Persetujuan Administrasi | YP-MMS" };

export default async function AdminApprovalsPage() {
  const user = await requireApprover();
  const supabase = await createClient();
  const isAdmin = user.role === "super_admin";

  const [pending, mine, admins, scopes, nodes, delegateRows, unitRows] = await Promise.all([
    supabase.rpc("admin_pending_approvals"),
    isAdmin ? supabase.rpc("admin_my_approvals") : Promise.resolve({ data: [], error: null }),
    isAdmin ? supabase.from("profiles").select("id, full_name").eq("role", "super_admin").eq("is_active", true).order("full_name") : Promise.resolve({ data: [], error: null }),
    isAdmin ? supabase.from("admin_scopes").select("user_id, org_node_id") : Promise.resolve({ data: [], error: null }),
    isAdmin ? supabase.from("org_nodes").select("id, name") : Promise.resolve({ data: [], error: null }),
    user.role === "ceo" ? supabase.rpc("approval_delegate_candidates") : Promise.resolve({ data: null, error: null }),
    user.role === "ceo" || user.role === "direktur_unit" ? supabase.rpc("unit_approver_candidates") : Promise.resolve({ data: [], error: null }),
  ]);

  const isCeo = user.role === "ceo";
  const [grantRows, candidateRows, orgRows] = await Promise.all([
    isAdmin || isCeo ? supabase.rpc("admin_list_grants") : Promise.resolve({ data: [], error: null }),
    isCeo ? supabase.rpc("admin_grant_candidates") : Promise.resolve({ data: [], error: null }),
    isCeo ? supabase.from("org_nodes").select("id, name, parent_id").eq("is_active", true).order("name") : Promise.resolve({ data: [], error: null }),
  ]);
  const grants: AdminGrant[] = ((grantRows.data ?? []) as { id: string; grantee_name: string; categories: string[]; node_name: string | null; include_children: boolean; note: string; expires_at: string; granted_by_name: string | null }[])
    .map((g) => ({ id: g.id, granteeName: g.grantee_name, categories: g.categories, nodeName: g.node_name, includeChildren: g.include_children, note: g.note, expiresAt: g.expires_at, grantedByName: g.granted_by_name ?? "CEO" }));
  const grantCandidates: GrantCandidate[] = ((candidateRows.data ?? []) as { id: string; full_name: string; scope_name: string | null }[])
    .map((c) => ({ id: c.id, name: c.full_name, scope: c.scope_name ? `Super Admin ${c.scope_name}` : "Super Admin Grup" }));
  const orgList = (orgRows.data ?? []) as { id: string; name: string; parent_id: string | null }[];
  const byId = new Map(orgList.map((n) => [n.id, n]));
  const pathOf = (id: string): string => {
    const node = byId.get(id);

    return node ? (node.parent_id && byId.has(node.parent_id) ? `${pathOf(node.parent_id)} › ${node.name}` : node.name) : "";
  };
  const grantNodes: GrantNode[] = orgList.map((n) => ({ id: n.id, label: pathOf(n.id) })).sort((a, b) => a.label.localeCompare(b.label, "id"));

  // Fungsi belum dipasang (migrasi belum diterapkan): halaman menampilkan keterangan, bukan galat.
  if (pending.error && (pending.error.code === "42883" || pending.error.code === "PGRST202")) {
    return <p role="status" className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Fitur persetujuan belum diaktifkan di database ini.</p>;
  }

  const unitMap = new Map<string, UnitApproverUnit>();

  for (const r of (unitRows.error ? [] : unitRows.data ?? []) as { unit_id: string; unit_name: string; user_id: string; full_name: string; role_label: string; position_name: string | null; is_approver: boolean }[]) {
    const unit = unitMap.get(r.unit_id) ?? { id: r.unit_id, name: r.unit_name, candidates: [] };

    unit.candidates.push({ id: r.user_id, name: r.full_name, roleLabel: r.role_label, position: r.position_name ?? "", isApprover: r.is_approver });
    unitMap.set(r.unit_id, unit);
  }

  const nodeName = new Map(((nodes.data ?? []) as { id: string; name: string }[]).map((n) => [n.id, n.name]));
  const scopeOf = new Map(((scopes.data ?? []) as { user_id: string; org_node_id: string }[]).map((s) => [s.user_id, nodeName.get(s.org_node_id) ?? "—"]));
  const targets: ApprovalTarget[] = ((admins.data ?? []) as { id: string; full_name: string }[])
    .filter((p) => p.id !== user.id)
    .map((p) => ({ id: p.id, name: p.full_name, scope: scopeOf.get(p.id) ? `Super Admin ${scopeOf.get(p.id)}` : "Super Admin Grup" }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Persetujuan Administrasi</h1>
        <p className="text-sm text-muted-foreground">Setiap tindakan Super Admin memerlukan persetujuan pihak berwenang (Direktur/Mudir unit, wakil penyetuju unit, atau CEO/wakilnya) dengan kata sandinya sendiri. Perubahan atas akun CEO hanya dapat disetujui CEO itu sendiri.</p>
      </div>
      <ApprovalCenter
        canRequest={isAdmin}
        canDecide
        targets={targets}
        pending={((pending.data ?? []) as { id: string; action_label: string; target_name: string; requester_name: string | null; reason: string; created_at: string; summary?: string }[]).map((p) => ({
          id: p.id, actionLabel: p.action_label, targetName: p.target_name, requesterName: p.requester_name ?? "—", reason: p.reason, createdAt: p.created_at, summary: p.summary ?? "",
        })) satisfies PendingApproval[]}
        mine={((mine.data ?? []) as { id: string; action_label: string; target_name: string; reason: string; status: string; created_at: string; expires_at: string | null; approver_name: string | null; summary?: string }[]).map((m) => ({
          id: m.id, actionLabel: m.action_label, targetName: m.target_name, reason: m.reason, status: m.status, createdAt: m.created_at, expiresAt: m.expires_at, approverName: m.approver_name, summary: m.summary ?? "",
        })) satisfies MyApproval[]}
        delegates={delegateRows.data ? (delegateRows.data as { id: string; full_name: string; role: AppRole; is_delegate: boolean }[]).map((d): DelegateCandidate => ({ id: d.id, name: d.full_name, roleLabel: ROLE_LABELS[d.role], isDelegate: d.is_delegate })) : undefined}
        onDelegate={setApprovalDelegateAction}
        onRequest={requestApprovalAction}
        onDecide={decideApprovalAction}
      />
      {(isCeo || isAdmin) && !grantRows.error && <AdminGrantSettings canGrant={isCeo} grants={grants} candidates={grantCandidates} nodes={grantNodes} onCreate={createGrantAction} onRevoke={revokeGrantAction} />}
      <UnitApproverSettings units={[...unitMap.values()]} onSet={setUnitApproverAction} />
    </div>
  );
}
