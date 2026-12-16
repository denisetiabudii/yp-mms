import Link from "@/components/plain-link";
import { Lock } from "lucide-react";

import { getSessionState } from "@/lib/auth/session";

/**
 * Tampilan HTTP 403 untuk halaman yang tidak boleh dibuka akun ini. Tidak memuat data halaman yang ditolak, hanya penjelasan
 * umum. Akun administrasi diarahkan ke Administrasi; akun lain ke Dasbor.
 */
export default async function Forbidden() {
  const session = await getSessionState();
  const admin = session.status === "ok" && session.user.role === "super_admin";

  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
        <Lock className="size-7" aria-hidden="true" />
      </div>
      <h1 className="text-xl font-bold text-slate-800">Akses ditolak</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        {admin
          ? "Akun Anda berfokus pada administrasi (organisasi, pengguna, dan log aktivitas). Alur kerja rapat tidak termasuk tanggung jawab akun ini."
          : "Halaman ini hanya untuk administrator. Hubungi administrator bila Anda memerlukan akses."}
      </p>
      <Link href={admin ? "/organization" : "/dashboard"} className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
        {admin ? "Ke Administrasi" : "Ke Dasbor"}
      </Link>
    </div>
  );
}
