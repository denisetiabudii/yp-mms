import { ApprovalCenter } from "@/components/settings/approval-center";
import type { ApprovalTarget, DelegateCandidate, MyApproval, PendingApproval } from "@/lib/admin-approval";
import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";
import { APPROVAL_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

import { decideApprovalAction, requestApprovalAction, setApprovalDelegateAction } from "./actions";

export const metadata = { title: "Persetujuan Administrasi | YP-MMS" };

export default async function AdminApprovalsPage() {
  const user = await requireRole(APPROVAL_ROLES);
  const supabase = await createClient();
  const isAdmin = user.role === "super_admin";

  const [pending, mine, admins, scopes, nodes, delegateRows] = await Promise.all([
    supabase.rpc("admin_pending_approvals"),
    isAdmin ? supabase.rpc("admin_my_approvals") : Promise.resolve({ data: [], error: null }),
    isAdmin ? supabase.from("profiles").select("id, full_name").eq("role", "super_admin").eq("is_active", true).order("full_name") : Promise.resolve({ data: [], error: null }),
    isAdmin ? supabase.from("admin_scopes").select("user_id, org_node_id") : Promise.resolve({ data: [], error: null }),
    isAdmin ? supabase.from("org_nodes").select("id, name") : Promise.resolve({ data: [], error: null }),
    user.role === "ceo" ? supabase.rpc("approval_delegate_candidates") : Promise.resolve({ data: null, error: null }),
  ]);

  // Fungsi belum dipasang (migrasi belum diterapkan): halaman menampilkan keterangan, bukan galat.
  if (pending.error && (pending.error.code === "42883" || pending.error.code === "PGRST202")) {
    return <p role="status" className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Fitur persetujuan belum diaktifkan di database ini.</p>;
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
        <p className="text-sm text-muted-foreground">Tindakan terhadap Super Admin memerlukan persetujuan CEO dengan kata sandinya sendiri.</p>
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
    </div>
  );
}
