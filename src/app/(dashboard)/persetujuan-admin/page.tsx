import Link from "@/components/app-link";
import { AdminGrantSettings } from "@/components/settings/admin-grant-settings";
import { ApprovalCenter } from "@/components/settings/approval-center";
import { ApprovalInbox } from "@/components/settings/approval-inbox";
import { UnitProposalForm } from "@/components/settings/unit-proposal-form";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import type { ProposalOptions, ProposalPerson } from "@/lib/unit-proposals";
import type { ApprovalTarget, DelegateCandidate, MyApproval, PendingApproval } from "@/lib/admin-approval";
import type { AdminGrant, GrantCandidate, GrantNode } from "@/lib/admin-grants";
import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";
import { requireApprover } from "@/lib/auth/guards";
import { UnitApproverSettings, type UnitApproverUnit } from "@/components/settings/unit-approver-settings";
import { createClient } from "@/lib/supabase/server";

import { createGrantAction, decideApprovalAction, decideApprovalsAction, requestApprovalAction, submitProposalsAction, revokeGrantAction, setApprovalDelegateAction, setUnitApproverAction } from "./actions";

export const metadata = { title: "Persetujuan Administrasi | YP-MMS" };

export default async function AdminApprovalsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  const user = await requireApprover();
  const supabase = await createClient();
  const isAdmin = user.role === "super_admin";

  const [pending, mine, admins, scopes, nodes, delegateRows, unitRows] = await Promise.all([
    supabase.rpc("admin_pending_approvals"),
    supabase.rpc("admin_my_approvals"),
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

  // Usulan unit (migrasi 20270125000000): pilihan hanya terisi bagi Direktur/Mudir dan wakil pengusul. Fungsi belum ada = bagian tidak ditampilkan.
  const [proposeNodes, proposePositions, proposePeople, queueRows] = await Promise.all([
    supabase.rpc("unit_propose_nodes"),
    supabase.rpc("unit_propose_positions"),
    supabase.rpc("unit_propose_people"),
    isAdmin ? supabase.rpc("admin_execution_queue") : Promise.resolve({ data: [], error: null }),
  ]);
  const people = new Map<string, ProposalPerson>();

  for (const r of (proposePeople.data ?? []) as { user_id: string; full_name: string; is_active: boolean; node_id: string | null; position_id: string | null; position_name: string | null; only_here: boolean }[]) {
    const person = people.get(r.user_id) ?? { id: r.user_id, name: r.full_name, isActive: r.is_active, onlyHere: r.only_here, assignments: [] };

    if (r.node_id && r.position_id) person.assignments.push({ nodeId: r.node_id, positionId: r.position_id, positionName: r.position_name ?? "—" });
    people.set(r.user_id, person);
  }

  const options: ProposalOptions = {
    nodes: ((proposeNodes.data ?? []) as { node_id: string; path: string }[]).map((n) => ({ id: n.node_id, path: n.path })),
    positions: ((proposePositions.data ?? []) as { node_id: string; position_id: string; position_name: string }[]).map((p) => ({ nodeId: p.node_id, positionId: p.position_id, name: p.position_name })),
    people: [...people.values()],
  };
  const queue = (queueRows.data ?? []) as { id: string; summary: string; requester_name: string | null; approver_name: string | null; expires_at: string; unit_names: string }[];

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
        <p className="text-sm text-muted-foreground">Semua persetujuan diputuskan CEO (atau wakilnya) dengan kata sandinya sendiri. Pimpinan unit mengusulkan perubahan untuk unitnya; yang disetujui dilaksanakan Super Admin. Perubahan atas akun CEO hanya dapat disetujui CEO itu sendiri.</p>
      </div>
      {queue.length > 0 && (
        <CollapsibleSection id="appr-execute" title="Disetujui CEO, menunggu Anda laksanakan" count={queue.length} open>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {queue.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium">{q.summary}</p>
                  <p className="text-xs text-slate-600">{q.unit_names} · diusulkan {q.requester_name ?? "—"} · disetujui {q.approver_name ?? "—"}</p>
                </div>
                <Link href={`/persetujuan-admin/${q.id}`} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-primary">Buka dan laksanakan</Link>
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      )}
      {(user.role === "ceo" || (pending.data ?? []).length > 0 || isAdmin) && (
        <ApprovalInbox
          pending={((pending.data ?? []) as { id: string; action_label: string; target_name: string; requester_name: string | null; reason: string; created_at: string; summary?: string; unit_names?: string; for_admins?: boolean }[]).map((p) => ({
            id: p.id, actionLabel: p.action_label.charAt(0).toUpperCase() + p.action_label.slice(1), targetName: p.target_name, requesterName: p.requester_name ?? "—", reason: p.reason, createdAt: p.created_at, summary: p.summary ?? "", unitNames: p.unit_names ?? "", fromUnit: p.for_admins === true,
          })) satisfies PendingApproval[]}
          onDecide={decideApprovalsAction}
        />
      )}
      {options.nodes.length > 0 && <UnitProposalForm options={options} open={tab === "usulan"} onSubmit={submitProposalsAction} />}
      <ApprovalCenter
        canRequest={isAdmin}
        showMine={isAdmin || options.nodes.length > 0 || (mine.data ?? []).length > 0}
        canDecide={false}
        targets={targets}
        pending={[]}
        mine={((mine.data ?? []) as { id: string; action_label: string; target_name: string; reason: string; status: string; created_at: string; expires_at: string | null; approver_name: string | null; summary?: string }[]).map((m) => ({
          id: m.id, actionLabel: m.action_label, targetName: m.target_name, reason: m.reason, status: m.status, createdAt: m.created_at, expiresAt: m.expires_at, approverName: m.approver_name, summary: m.summary ?? "",
        })) satisfies MyApproval[]}
        delegates={delegateRows.data ? (delegateRows.data as { id: string; full_name: string; role: AppRole; is_delegate: boolean }[]).map((d): DelegateCandidate => ({ id: d.id, name: d.full_name, roleLabel: ROLE_LABELS[d.role], isDelegate: d.is_delegate })) : undefined}
        onDelegate={setApprovalDelegateAction}
        onRequest={requestApprovalAction}
        onDecide={decideApprovalAction}
      />
      {(isCeo || isAdmin) && !grantRows.error && <AdminGrantSettings canGrant={isCeo} grants={grants} candidates={grantCandidates} nodes={grantNodes} onCreate={createGrantAction} onRevoke={revokeGrantAction} />}
      <UnitApproverSettings proposer units={[...unitMap.values()]} onSet={setUnitApproverAction} />
    </div>
  );
}
