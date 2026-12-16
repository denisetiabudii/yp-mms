import Link from "@/components/plain-link";
import { ArrowLeft, CheckCircle2, CircleAlert, XCircle } from "lucide-react";

import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { evaluateHealth, type DbReport, type EnvReport } from "@/lib/system-health";

export const metadata = { title: "Kesehatan Sistem | YP-MMS" };

/** Kesehatan sistem (Super Admin): konfigurasi server dan keadaan basis data. Hanya "terpasang / belum"; tidak pernah menampilkan nilai rahasia. */
export default async function SystemHealthPage() {
  await requireRole(ADMIN_ROLES);

  const env: EnvReport = {
    url: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: isAdminClientConfigured(),
    signingKeyReadable: await signingKeyReadable(),
    onVercel: process.env.VERCEL === "1",
    demoEnabled: process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED === "true",
  };
  const { data, error } = await (await createClient()).rpc("system_health");
  const checks = evaluateHealth(env, error ? null : (data as DbReport));
  const icon = { ok: <CheckCircle2 className="size-5 text-emerald-600" aria-label="Baik" />, warn: <CircleAlert className="size-5 text-amber-600" aria-label="Perlu perhatian" />, fail: <XCircle className="size-5 text-red-600" aria-label="Bermasalah" /> };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-3">
        <Link href="/organization" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700"><ArrowLeft className="size-4" />Kembali ke organisasi</Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Kesehatan Sistem</h1>
          <p className="text-sm text-muted-foreground">Periksa setelah setiap penerapan di lingkungan baru (mis. Vercel). Halaman ini hanya menunjukkan apakah sesuatu terpasang, tidak pernah nilainya.</p>
        </div>
      </div>
      <ul className="divide-y rounded-xl border border-slate-200 bg-white">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-3 p-4">
            {icon[c.status]}
            <div className="min-w-0"><p className="text-sm font-medium text-slate-800">{c.label}</p><p className="text-xs text-slate-600">{c.detail}</p></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function signingKeyReadable() {
  try {
    const admin = createAdminClient();
    const { data, error } = admin ? await admin.rpc("audit_context_secret") : { data: null, error: null };

    return !error && typeof data === "string" && data.length >= 32;
  } catch {
    return false;
  }
}
