"use client";

import type { ReactNode } from "react";
import { ShieldAlert } from "lucide-react";

import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { canReadAuditLog, isAdmin } from "@/domain/policy";

/**
 * Pembatas tampilan untuk halaman administrasi demo. Hanya petunjuk UI: setiap perintah administrasi tetap
 * menolak pelaku selain Super Admin aktif di lapisan domain.
 */
export function DemoAdminOnly({ children }: { children: ReactNode }) {
  const db = useDemoDb();
  const session = useDemoSession();

  if (!db || !session) return null;

  if (!isAdmin(db, session.actor)) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
          <ShieldAlert className="size-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-800">Akses ditolak</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Halaman ini hanya untuk Super Admin. Masuk dengan akun Super Admin demo untuk mencobanya.</p>
      </div>
    );
  }

  return <>{children}</>;
}

/** Audit Log (PRD §13): Super Admin atau penugasan Auditor, sama dengan Produksi (requireAuditReader). */
export function DemoAuditReaderOnly({ children }: { children: ReactNode }) {
  const db = useDemoDb();
  const session = useDemoSession();

  if (!db || !session) return null;
  if (canReadAuditLog(db, session.actor)) return <>{children}</>;

  return <DemoAdminOnly>{children}</DemoAdminOnly>;
}
