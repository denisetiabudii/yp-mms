"use client";

import { ApprovalCenter } from "@/components/settings/approval-center";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { clockIso } from "@/domain/core";
import { decideAdminApproval, requestAdminApproval, setApprovalDelegate } from "@/domain/commands/admin";
import { canApproveFor, isApproverAccount, setUnitApprover, unitApproverOverview } from "@/domain/approvals";
import { UnitApproverSettings } from "@/components/settings/unit-approver-settings";
import { adminScopeNode, getProfile } from "@/domain/policy";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { approvalActionLabel, type ApprovalTarget } from "@/lib/admin-approval";

export default function DemoApprovalsPage() {
  const db = useDemoDb();
  const session = useDemoSession();
  const act = useDemoAction();

  if (!db || !session) return null;

  const me = session.actor;
  const isSuperAdmin = me.role === "super_admin";
  const name = (id: string | null | undefined) => (id ? getProfile(db, id)?.fullName ?? "—" : "—");
  const run = (command: Parameters<typeof act>[0], success: string): SettingsResult => {
    const result = act(command, { success });

    return result.ok ? { ok: true } : { ok: false, error: result.error.message };
  };

  const approvals = db.adminApprovals ?? [];
  const now = Date.parse(clockIso(db)); // jam deterministik Demo
  const targets: ApprovalTarget[] = db.profiles
    .filter((p) => p.role === "super_admin" && p.isActive && p.id !== me.id)
    .map((p) => ({ id: p.id, name: p.fullName, scope: adminScopeNode(db, p.id) ? `Super Admin ${db.orgNodes.find((n) => n.id === adminScopeNode(db, p.id))?.name ?? ""}` : "Super Admin Grup" }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Persetujuan Administrasi</h1>
        <p className="text-sm text-muted-foreground">Tindakan terhadap Super Admin memerlukan persetujuan CEO dengan kata sandinya sendiri (di Demo: kata sandi apa pun).</p>
      </div>
      <ApprovalCenter
        demo
        canRequest={isSuperAdmin}
        canDecide={isApproverAccount(db, me.id)}
        targets={targets}
        pending={approvals
          .filter((a) => a.status === "menunggu" && canApproveFor(db, me.id, a.requestedBy, a.scopeNodes, a.ceoOnly))
          .map((a) => ({ id: a.id, actionLabel: approvalActionLabel(a.action), targetName: name(a.targetUserId), requesterName: name(a.requestedBy), reason: a.reason, createdAt: a.createdAt, summary: a.summary ?? "" }))}
        mine={approvals
          .filter((a) => a.requestedBy === me.id)
          .map((a) => ({ id: a.id, actionLabel: approvalActionLabel(a.action), targetName: name(a.targetUserId), reason: a.reason, status: a.status === "disetujui" && a.expiresAt && Date.parse(a.expiresAt) <= now ? "kedaluwarsa" : a.status, createdAt: a.createdAt, expiresAt: a.expiresAt, approverName: a.approverId ? name(a.approverId) : null, summary: a.summary ?? "" }))
          .reverse()}
        delegates={me.role === "ceo" ? db.profiles.filter((p) => p.isActive && p.id !== me.id && ["ceo", "direktur_unit"].includes(p.role)).map((p) => ({ id: p.id, name: p.fullName, roleLabel: ROLE_LABELS[p.role], isDelegate: (db.approvalDelegates ?? []).includes(p.id) })) : undefined}
        onDelegate={async (userId, on) => run((d, a) => setApprovalDelegate(d, a, userId, on), on ? "Wakil ditunjuk." : "Wakil dicabut.")}
        onRequest={async (action, targetId, reason) => run((d, a) => requestAdminApproval(d, a, action, { user: targetId }, reason), "Permintaan diajukan.")}
        onDecide={async (id, approve, password) => (password.length === 0 ? { ok: false, error: "Kata sandi diperlukan." } : run((d, a) => decideAdminApproval(d, a, id, approve), approve ? "Permintaan disetujui." : "Permintaan ditolak."))}
      />
      <UnitApproverSettings units={unitApproverOverview(db, me)} onSet={async (unitId, userId, on) => run((d, a) => setUnitApprover(d, a, unitId, userId, on), on ? "Wakil penyetuju ditunjuk." : "Penunjukan wakil dicabut.")} />
    </div>
  );
}
