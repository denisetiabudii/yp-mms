import Link from "@/components/plain-link";

import { AccessTree } from "@/components/settings/access-tree";
import { ViewerPosition } from "@/components/users/viewer-position";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { loadAccessTreeInput } from "@/lib/access-tree-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Pohon Hak Akses | YP-MMS" };

export default async function AccessTreePage() {
  const me = await requireRole(ADMIN_ROLES);
  const scoped = me.adminScope ?? null;
  const supabase = await createClient();

  const input = await loadAccessTreeInput(supabase, scoped?.nodeId ?? null);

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
