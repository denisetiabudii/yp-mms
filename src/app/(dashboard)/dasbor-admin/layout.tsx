import type { ReactNode } from "react";

import { RoleGate } from "@/components/auth/role-gate";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";

export default function AdminDashboardLayout({ children }: { children: ReactNode }) {
  return <RoleGate roles={ADMIN_ROLES}>{children}</RoleGate>;
}
