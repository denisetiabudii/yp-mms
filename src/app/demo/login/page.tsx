"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FlaskConical } from "lucide-react";

import { WhenDemoHydrated } from "@/components/demo/demo-gate";
import { useDemoDb, useDemoMode, useDemoSession } from "@/components/demo/use-demo";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { useDemoStore } from "@/data/demo/store";

const field =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

function DemoLoginInner() {
  const router = useRouter();
  const mode = useDemoMode();
  const db = useDemoDb();
  const session = useDemoSession();
  const activate = useDemoStore((s) => s.activate);
  const login = useDemoStore((s) => s.login);
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (session) router.replace("/demo/dashboard");
  }, [session, router]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const result = login(email, password);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    router.replace("/demo/dashboard");
  }

  if (mode !== "on" || !db) {
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-2xl border bg-white p-8 text-center shadow-sm">
        <FlaskConical className="mx-auto size-10 text-amber-500" />
        <h1 className="text-xl font-bold">Mode Demo belum aktif</h1>
        <p className="text-sm text-slate-600">Aktifkan Mode Demo untuk memuat data demo di browser ini. Tidak memerlukan database maupun akun Supabase.</p>
        <button type="button" onClick={() => activate()} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-primary">Aktifkan Demo</button>
        <p className="text-xs text-slate-400">Anda juga dapat memakai tombol Mode Demo di pojok kanan bawah.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6 md:grid-cols-2">
      <form onSubmit={submit} noValidate className="space-y-4 rounded-2xl border bg-white p-6 shadow-sm">
        <div>
          <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800"><FlaskConical className="size-3.5" />MODE DEMO</p>
          <h1 className="mt-3 text-xl font-bold">Masuk ke lingkungan demo</h1>
          <p className="mt-1 text-sm text-slate-600">Akun dan data di sini hanya ada di browser ini. Kredensial demo tidak pernah dikirim ke Supabase.</p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="demo-email" className="text-sm font-medium text-slate-700">Email demo</label>
          <input id="demo-email" type="email" autoComplete="off" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} className={field} placeholder="mis. manager@demo.invalid" />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="demo-password" className="text-sm font-medium text-slate-700">Kata sandi demo</label>
          <input id="demo-password" type="text" autoComplete="off" value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} className={field} />
        </div>

        {error && <p role="alert" data-form-error className="text-sm text-red-600">{error}</p>}

        <button type="submit" className="inline-flex h-10 w-full items-center justify-center rounded-lg text-sm font-medium btn-primary">Masuk</button>
      </form>

      <section className="rounded-2xl border bg-white p-6 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800">Akun Demo</h2>
        <p className="mt-1 text-xs text-slate-500">Satu akun per peran. Pilih untuk mengisi formulir.</p>
        <ul className="mt-3 space-y-2">
          {db.accounts.map((account) => {
            const profile = db.profiles.find((p) => p.id === account.userId);

            return (
              <li key={account.userId}>
                <button type="button" onClick={() => { setEmail(account.email); setPassword(account.password); setError(""); }} className="w-full rounded-lg border border-slate-200 p-2.5 text-left hover:bg-slate-50">
                  <p className="text-sm font-semibold text-slate-800">{profile?.fullName} <span className="font-normal text-slate-500">· {profile ? ROLE_LABELS[profile.role] : ""}</span></p>
                  <p className="mt-0.5 text-xs text-slate-500">{account.description}</p>
                  <p className="mt-1 break-all font-mono text-[11px] text-slate-600">{account.email} / {account.password}</p>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export default function DemoLoginPage() {
  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-50 p-4">
      <WhenDemoHydrated>
        <DemoLoginInner />
      </WhenDemoHydrated>
    </main>
  );
}
