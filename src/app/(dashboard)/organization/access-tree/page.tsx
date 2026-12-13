import Link from "next/link";

import { AccessTree } from "@/components/settings/access-tree";
import { ViewerPosition } from "@/components/users/viewer-position";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import type { AppRole } from "@/lib/auth/roles";
import type { TreeAssignment, TreeInput, TreeNode, TreeNodePosition, TreePerson, TreePosition, TreeScope } from "@/lib/access-tree";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Pohon Hak Akses | YP-MMS" };

export default async function AccessTreePage() {
  const me = await requireRole(ADMIN_ROLES);
  const scoped = me.adminScope ?? null;
  const supabase = await createClient();

  const [nodes, positions, nodePositions, assignments, profiles, scopes, depth] = await Promise.all([
    supabase.from("org_nodes").select("id, parent_id, kind, name, code, is_active"),
    supabase.from("positions").select("id, name"),
    supabase.from("node_positions").select("org_node_id, position_id, app_role"),
    supabase.from("user_assignments").select("user_id, org_node_id, position_id"),
    supabase.from("profiles").select("id, full_name, role, is_active"),
    supabase.from("admin_scopes").select("user_id, org_node_id"),
    supabase.from("org_nodes").select("id, admin_depth"),
  ]);

  const failed = [nodes, positions, assignments, profiles].find((r) => r.error);

  if (failed?.error) throw new Error(`Gagal memuat pohon hak akses: ${failed.error.code ?? failed.error.message}`);

  const depthOf = new Map(((depth.data ?? []) as { id: string; admin_depth: "unit" | "divisi" }[]).map((d) => [d.id, d.admin_depth]));
  let treeNodes: TreeNode[] = ((nodes.data ?? []) as { id: string; parent_id: string | null; kind: TreeNode["kind"]; name: string; code: string | null; is_active: boolean }[]).map((n) => ({
    id: n.id, parentId: n.parent_id, kind: n.kind, name: n.name, code: n.code, isActive: n.is_active, adminDepth: depthOf.get(n.id),
  }));

  // Super Admin Unit hanya melihat node cakupannya dan turunannya.
  if (scoped) {
    const keep = new Set<string>([scoped.nodeId]);
    let grew = true;

    while (grew) {
      grew = false;
      for (const n of treeNodes) if (n.parentId && keep.has(n.parentId) && !keep.has(n.id)) { keep.add(n.id); grew = true; }
    }

    treeNodes = treeNodes.filter((n) => keep.has(n.id));
  }

  const input: TreeInput = {
    nodes: treeNodes,
    positions: ((positions.data ?? []) as TreePosition[]),
    nodePositions: nodePositions.error ? [] : ((nodePositions.data ?? []) as { org_node_id: string; position_id: string; app_role: AppRole }[]).map((r): TreeNodePosition => ({ nodeId: r.org_node_id, positionId: r.position_id, role: r.app_role })),
    assignments: ((assignments.data ?? []) as { user_id: string; org_node_id: string; position_id: string }[]).map((a): TreeAssignment => ({ userId: a.user_id, nodeId: a.org_node_id, positionId: a.position_id })),
    people: ((profiles.data ?? []) as { id: string; full_name: string; role: AppRole; is_active: boolean }[]).map((p): TreePerson => ({ id: p.id, name: p.full_name, role: p.role, isActive: p.is_active })),
    scopes: scopes.error ? [] : ((scopes.data ?? []) as { user_id: string; org_node_id: string }[]).map((s): TreeScope => ({ userId: s.user_id, nodeId: s.org_node_id })),
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm"><Link href="/organization" className="font-medium text-blue-700 hover:underline">← Kembali ke Organisasi</Link></p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Pohon Hak Akses</h1>
        <p className="text-sm text-muted-foreground">Klik sebuah node untuk melihat siapa bertugas di sana, siapa berwenang karena induknya, siapa yang dapat melihat dan mengelola rapat, pengurus administrasinya, dan penyetuju perubahan hak aksesnya.</p>
      </div>
      <ViewerPosition nodes={input.nodes} scopeNodeId={scoped?.nodeId ?? null} unitAdmins={input.scopes.map((s) => s.nodeId)} />
      <AccessTree ceoDecides input={input} viewerScope={scoped?.nodeId ?? null} initialSelected={scoped?.nodeId} />
    </div>
  );
}
