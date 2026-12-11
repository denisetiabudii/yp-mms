"use client";

import { ApprovalCenter } from "@/components/settings/approval-center";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { clockIso } from "@/domain/core";
import { decideAdminApproval, canApprove, requestAdminApproval } from "@/domain/commands/admin";
import { adminScopeNode, getProfile } from "@/domain/policy";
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
        canDecide={canApprove(db, me.id, null)}
        targets={targets}
        pending={approvals
          .filter((a) => a.status === "menunggu" && canApprove(db, me.id, a.requestedBy))
          .map((a) => ({ id: a.id, actionLabel: approvalActionLabel(a.action), targetName: name(a.targetUserId), requesterName: name(a.requestedBy), reason: a.reason, createdAt: a.createdAt }))}
        mine={approvals
          .filter((a) => a.requestedBy === me.id)
          .map((a) => ({ id: a.id, actionLabel: approvalActionLabel(a.action), targetName: name(a.targetUserId), reason: a.reason, status: a.status === "disetujui" && a.expiresAt && Date.parse(a.expiresAt) <= now ? "kedaluwarsa" : a.status, createdAt: a.createdAt, expiresAt: a.expiresAt, approverName: a.approverId ? name(a.approverId) : null }))
          .reverse()}
        onRequest={async (action, targetId, reason) => run((d, a) => requestAdminApproval(d, a, action, targetId, reason), "Permintaan diajukan.")}
        onDecide={async (id, approve, password) => (password.length === 0 ? { ok: false, error: "Kata sandi diperlukan." } : run((d, a) => decideAdminApproval(d, a, id, approve), approve ? "Permintaan disetujui." : "Permintaan ditolak."))}
      />
    </div>
  );
}
