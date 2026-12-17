"use client";

import * as React from "react";
import { Loader2, ShieldCheck } from "lucide-react";

import { BrandLogo } from "@/components/brand-logo";
import { Input } from "@/components/ui/input";

import { cancelVerifyAction, verifyCodeAction, type VerifyState } from "./actions";

const initial: VerifyState = {};

export function VerifyForm({ next }: { next: string }) {
  const [state, action, pending] = React.useActionState(verifyCodeAction, initial);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#eaf3ff] px-4 py-6">
      <div className="w-full max-w-sm space-y-5 rounded-2xl border border-blue-200/70 bg-white p-6 shadow-lg">
        <BrandLogo className="h-12" />
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <ShieldCheck className="size-5 text-blue-600" />
            Verifikasi 2 langkah
          </h1>
          <p className="mt-1 text-sm text-slate-600">Masukkan 6 angka dari aplikasi authenticator di ponsel Anda.</p>
        </div>

        <form action={action} className="space-y-3" noValidate>
          <input type="hidden" name="next" value={next} />
          <label htmlFor="code" className="text-sm font-medium text-slate-700">Kode verifikasi</label>
          <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} autoFocus required aria-invalid={!!state.error} aria-describedby={state.error ? "code-error" : undefined} className="h-12 text-center text-lg tracking-[0.5em]" />
          {state.error && <p id="code-error" role="alert" data-form-error className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
          <button type="submit" disabled={pending} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold btn-primary disabled:opacity-60">
            {pending && <Loader2 className="size-4 animate-spin" />}
            Verifikasi
          </button>
        </form>

        <p className="text-xs text-slate-500">Ponsel hilang? Hubungi administrator untuk mengatur ulang verifikasi 2 langkah.</p>
        <form action={cancelVerifyAction}>
          <button type="submit" className="text-sm font-medium text-blue-700 hover:underline">Keluar dan masuk dengan akun lain</button>
        </form>
      </div>
    </main>
  );
}
