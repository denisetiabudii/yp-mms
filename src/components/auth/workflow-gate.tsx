import type { ReactNode } from "react";
import { forbidden, redirect } from "next/navigation";

import { getFeatureAccess } from "@/lib/auth/workflow-access";

/**
 * Pembatas sisi server untuk halaman alur kerja rapat (akun tanpa alur kerja: Super Admin). Dipasang di layout.tsx tiap rute
 * alur kerja; halamannya juga memeriksa sendiri lewat `requireWorkflow`. Hasilnya HTTP 403, bukan halaman kosong.
 */
export async function WorkflowGate({ children, landing = false }: { children: ReactNode; landing?: boolean }) {
  if ((await getFeatureAccess()).workflow) return <>{children}</>;

  // Halaman awal bagi akun tanpa alur kerja adalah administrasi, bukan dasbor kosong.
  if (landing) redirect("/organization");

  forbidden();
}
