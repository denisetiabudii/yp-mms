import type { ReactNode } from "react";

import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { RoleGate } from "@/components/auth/role-gate";

// Rapat yang dibagikan kepada Super Admin (PRD §5): hanya Super Admin; isi tetap disaring RLS (hanya rapat yang dibagikan).
export default function SharedMeetingsLayout({ children }: { children: ReactNode }) {
  return <RoleGate roles={ADMIN_ROLES}>{children}</RoleGate>;
}
