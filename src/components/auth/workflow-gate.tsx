import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Lock } from "lucide-react";

import { getFeatureAccess } from "@/lib/auth/workflow-access";

/**
 * Pembatas sisi server untuk halaman alur kerja rapat (akun tanpa alur kerja: Super Admin yang tidak terlibat). Dipasang
 * di layout.tsx tiap rute alur kerja, sehingga akses lewat alamat langsung juga ditolak. Teks sama dengan Mode Demo.
 */
export async function WorkflowGate({ children, landing = false }: { children: ReactNode; landing?: boolean }) {
  if ((await getFeatureAccess()).workflow) return <>{children}</>;

  // Halaman awal bagi akun tanpa alur kerja adalah administrasi, bukan dasbor kosong.
  if (landing) redirect("/organization");

  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
        <Lock className="size-7" />
      </div>
      <h1 className="text-xl font-bold text-slate-800">Halaman tidak tersedia</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">Akun Anda berfokus pada administrasi (organisasi, pengguna, dan log aktivitas). Alur kerja rapat tidak termasuk tanggung jawab akun ini.</p>
      <Link href="/organization" className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
        Ke Administrasi
      </Link>
    </div>
  );
}
