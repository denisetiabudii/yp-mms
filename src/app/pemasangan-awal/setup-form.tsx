"use client";

import { useActionState } from "react";

import { appointPendingAction, discardPendingAction, inviteCeoAction, type SetupState } from "./actions";

const field = "mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";
const button = "inline-flex h-10 w-full items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-60";

export function SetupForm({ pendingEmail }: { pendingEmail: string | null }) {
  const [invited, invite, inviting] = useActionState<SetupState, FormData>(inviteCeoAction, {});
  const [appointed, appoint, appointing] = useActionState<SetupState>(appointPendingAction, {});
  const [discarded, discard, discarding] = useActionState<SetupState>(discardPendingAction, {});
  const error = invited.error ?? appointed.error ?? discarded.error;
  const busy = inviting || appointing || discarding;

  return (
    <div className="space-y-4">
      {error ? <p role="alert" data-form-error className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}

      {pendingEmail ? (
        <div className="space-y-3">
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Akun <strong>{pendingEmail}</strong> sudah ada tetapi belum menjadi CEO. Pastikan alamatnya benar sebelum mengangkatnya.
          </p>
          <form action={appoint}><button type="submit" disabled={busy} className={`${button} btn-create`}>{appointing ? "Mengangkat…" : "Angkat sebagai CEO"}</button></form>
          <form action={discard}><button type="submit" disabled={busy} className={`${button} btn-neutral`}>{discarding ? "Menghapus…" : "Hapus akun ini dan isi ulang"}</button></form>
        </div>
      ) : (
        <form action={invite} className="space-y-3">
          <label className="block text-sm font-medium">Nama lengkap CEO<input name="fullName" required minLength={3} maxLength={120} autoComplete="off" className={field} /></label>
          <label className="block text-sm font-medium">Email CEO<input name="email" type="email" required maxLength={254} autoComplete="off" className={field} /></label>
          <label className="block text-sm font-medium">Ulangi email CEO<input name="emailRepeat" type="email" required maxLength={254} autoComplete="off" className={field} /></label>
          <button type="submit" disabled={busy} className={`${button} btn-create`}>{inviting ? "Mengundang…" : "Undang dan angkat sebagai CEO"}</button>
        </form>
      )}
    </div>
  );
}
