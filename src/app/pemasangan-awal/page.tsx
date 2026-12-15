import { redirect } from "next/navigation";

import { signOutAction } from "@/lib/auth/actions";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { loadInitialSetup } from "@/lib/initial-setup";

import { SetupForm } from "./setup-form";

export const metadata = { title: "Pemasangan Awal | YP-MMS" };

export default async function InitialSetupPage() {
  await requireRole(ADMIN_ROLES);

  const setup = await loadInitialSetup();

  if (!setup.required) redirect("/dasbor-admin");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-4">
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
        <div>
          <p className="text-sm font-medium text-blue-700">YP-MMS · Pemasangan awal</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Angkat CEO pertama</h1>
          <p className="mt-1 text-sm text-slate-600">
            CEO menjadi penyetuju perubahan hak akses, jadi harus ada sebelum aplikasi dipakai. Langkah ini hanya sekali: sesudahnya semua perubahan memerlukan persetujuan, dan tercatat di Audit Log.
          </p>
        </div>
        <SetupForm pendingEmail={setup.pendingEmail} />
      </div>
      <form action={signOutAction} className="text-center"><button type="submit" className="text-sm font-medium text-slate-600 hover:underline">Keluar</button></form>
    </main>
  );
}
