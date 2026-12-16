import { DatabaseZap } from "lucide-react";
import Link from "@/components/plain-link";

import { requireWorkflow } from "@/lib/auth/guards";

export const metadata = { title: "Modul belum tersedia | YP-MMS" };

/**
 * Produksi tidak pernah menampilkan data contoh. Bila tabel modul rapat belum ada di database ini (migrasi belum diterapkan),
 * pengguna dialihkan ke sini dengan penjelasan yang jelas. Halaman ini tidak membaca data apa pun.
 */
export default async function ModuleUnavailablePage() {
  await requireWorkflow();

  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
        <DatabaseZap className="size-7" aria-hidden />
      </div>
      <h1 className="text-xl font-bold text-slate-800">Modul belum tersedia</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        Modul rapat belum diaktifkan pada database ini, sehingga tidak ada data yang dapat ditampilkan. Aplikasi sengaja tidak memakai data contoh.
        Hubungi administrator untuk menerapkan migrasi database.
      </p>
      <Link href="/account" className="mt-6 inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium transition btn-neutral">Buka Akun Saya</Link>
    </div>
  );
}
