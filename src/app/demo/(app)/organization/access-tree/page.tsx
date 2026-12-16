"use client";

import Link from "@/components/plain-link";

import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useDemoDb } from "@/components/demo/use-demo";
import { AccessTree } from "@/components/settings/access-tree";
import { nodePositionsOf } from "@/domain/node-positions";
import type { TreeInput } from "@/lib/access-tree";

export default function DemoAccessTreePage() {
  const db = useDemoDb();

  if (!db) return null;

  const input: TreeInput = {
    nodes: db.orgNodes.map((n) => ({ id: n.id, parentId: n.parentId, kind: n.kind, name: n.name, code: n.code, isActive: n.isActive, adminDepth: n.adminDepth })),
    positions: db.positions.map((p) => ({ id: p.id, name: p.name })),
    nodePositions: nodePositionsOf(db).map((r) => ({ nodeId: r.orgNodeId, positionId: r.positionId, role: r.role })),
    assignments: db.assignments.map((a) => ({ userId: a.userId, nodeId: a.orgNodeId, positionId: a.positionId })),
    people: db.profiles.map((p) => ({ id: p.id, name: p.fullName, role: p.role, isActive: p.isActive })),
    scopes: (db.adminScopes ?? []).map((s) => ({ userId: s.userId, nodeId: s.orgNodeId })),
  };

  return (
    <DemoAdminOnly>
      <div className="space-y-4">
        <div>
          <p className="text-sm"><Link href="/demo/organization" className="font-medium text-blue-700 hover:underline">← Kembali ke Organisasi</Link></p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Pohon Hak Akses</h1>
          <p className="text-sm text-muted-foreground">Klik sebuah node untuk melihat siapa bertugas di sana, siapa berwenang karena induknya, siapa yang dapat melihat dan mengelola rapat, pengurus administrasinya, dan penyetuju perubahan hak aksesnya.</p>
        </div>
        <AccessTree input={input} />
      </div>
    </DemoAdminOnly>
  );
}
