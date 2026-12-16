"use client";

import * as React from "react";
import Link from "@/components/plain-link";

import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { inviteUser } from "@/domain/commands/admin";
import type { AppRole } from "@/domain/types";
import { APP_ROLES, ROLE_LABELS } from "@/lib/auth/roles";

const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

/**
 * Undang pengguna (demo): HANYA membuat catatan lokal berstatus Diundang. Tidak ada email yang dikirim,
 * tidak ada pengguna Supabase yang dibuat, dan tidak ada kata sandi.
 */
export default function DemoInvitePage() {
  const act = useDemoAction();
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [employeeNo, setEmployeeNo] = React.useState("");
  const [role, setRole] = React.useState<AppRole>("staff");
  const [error, setError] = React.useState<{ field?: string; message: string } | null>(null);
  const [done, setDone] = React.useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();

    const result = act((d, a) => inviteUser(d, a, { fullName, email, role, employeeNo }), { success: "Undangan lokal berhasil dibuat.", dedupeKey: `invite:${email.trim().toLowerCase()}` });

    if (!result.ok) {
      setError({ field: result.error.field, message: result.error.message });
      return;
    }

    setError(null);
    setDone(`Undangan lokal dibuat untuk ${fullName.trim()}. Tidak ada email yang dikirim dan tidak ada pengguna sungguhan yang dibuat.`);
    setFullName("");
    setEmail("");
    setEmployeeNo("");
  }

  const err = (f: string) => (error?.field === f ? <p role="alert" className="mt-1 text-xs text-red-600">{error.message}</p> : null);

  return (
    <DemoAdminOnly>
      <div className="mx-auto max-w-xl space-y-6">
        <div>
          <Link href="/demo/users" className="text-sm text-slate-500 hover:text-blue-700">← Kembali ke pengguna</Link>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Undang Pengguna</h1>
          <p className="text-sm text-muted-foreground">Mode Demo: undangan hanya tercatat lokal. Tidak ada email dikirim.</p>
        </div>

        {done && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{done}</p>}
        {error && !error.field && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error.message}</p>}

        <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-card-edge bg-card-body p-5 shadow-sm">
          <div><label htmlFor="inv-name" className="text-sm font-medium text-slate-700">Nama lengkap</label><input id="inv-name" className={input} value={fullName} onChange={(e) => { setFullName(e.target.value); setDone(""); }} />{err("fullName")}</div>
          <div><label htmlFor="inv-email" className="text-sm font-medium text-slate-700">Email</label><input id="inv-email" type="email" className={input} value={email} onChange={(e) => { setEmail(e.target.value); setDone(""); }} placeholder="nama@demo.invalid" />{err("email")}</div>
          <div><label htmlFor="inv-no" className="text-sm font-medium text-slate-700">NOID (opsional)</label><input id="inv-no" className={input} value={employeeNo} onChange={(e) => setEmployeeNo(e.target.value)} />{err("employeeNo")}</div>
          <div><label htmlFor="inv-role" className="text-sm font-medium text-slate-700">Peran</label><select id="inv-role" className={input} value={role} onChange={(e) => setRole(e.target.value as AppRole)}>{APP_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></div>
          <button type="submit" className="inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-create">Buat undangan lokal</button>
        </form>
      </div>
    </DemoAdminOnly>
  );
}
