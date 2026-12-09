import type { ReactNode } from "react";

import { requireAuditReader } from "@/lib/auth/guards";

// PRD bagian 13: Audit Log untuk "Admin/auditor berwenang" — Super Admin, atau pengguna dengan penugasan Auditor (hanya baca).
export default async function AuditLayout({ children }: { children: ReactNode }) {
  await requireAuditReader();

  return <>{children}</>;
}
