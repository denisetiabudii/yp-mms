import type { ReactNode } from "react";
import { forbidden, redirect } from "next/navigation";

import type { AppRole } from "@/lib/auth/roles";
import { getSessionState } from "@/lib/auth/session";

/**
 * Pembatas akses sisi server untuk halaman administrasi (layout). Role lain menerima HTTP 403 tanpa isi halaman.
 * Setiap halaman terlindungi juga memeriksa sendiri lewat `requireRole` karena layout tidak dirender ulang pada navigasi
 * antarhalaman; data sensitif tetap dilindungi RLS dan pemeriksaan di Server Action.
 */
export async function RoleGate({ roles, children }: { roles: readonly AppRole[]; children: ReactNode }) {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");
  if (!roles.includes(session.user.role)) forbidden();

  return <>{children}</>;
}
