import Link from "@/components/plain-link";
import { ArrowLeft } from "lucide-react";

import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Role dan Izin | YP-MMS" };

/**
 * Kamus role dan izin (PRD §12, §13): HANYA-BACA. Penegakan sebenarnya ada di fungsi basis data dan kode; kewenangan per rapat
 * (pimpinan, notulis, PIC) bukan role. Super Admin sengaja hanya memegang izin administrasi.
 */
export default async function RolesPage() {
  await requireRole(ADMIN_ROLES);

  const supabase = await createClient();
  const [roles, permissions, links] = await Promise.all([
    supabase.from("roles").select("code, name, description, administrative_only").order("code"),
    supabase.from("permissions").select("code, area, description").order("area").order("code"),
    supabase.from("role_permissions").select("role_code, permission_code"),
  ]);

  if (roles.error || permissions.error || links.error) throw new Error("Gagal memuat kamus role.");

  const has = new Set((links.data ?? []).map((l) => `${l.role_code}:${l.permission_code}`));

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href="/users" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700"><ArrowLeft className="size-4" />Kembali ke pengguna</Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Role dan Izin</h1>
          <p className="text-sm text-muted-foreground">Kamus kewenangan tingkat peran (hanya-baca). Kewenangan per rapat seperti pimpinan, notulis, dan PIC mengikuti penugasan, bukan role. Role diubah di halaman Pengguna.</p>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" tabIndex={0} role="region" aria-label="Matriks role dan izin (dapat digulir)">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">Matriks role dan izin</caption>
          <thead className="bg-slate-50"><tr><th scope="col" className="p-3">Izin</th>{roles.data?.map((r) => <th key={r.code} scope="col" className="p-3 text-center font-medium" title={r.description}>{r.name}</th>)}</tr></thead>
          <tbody>
            {permissions.data?.map((p) => (
              <tr key={p.code} className="border-t">
                <th scope="row" className="p-3 font-normal"><span className="font-medium text-slate-800">{p.code}</span><span className="block text-slate-500">{p.description}</span></th>
                {roles.data?.map((r) => <td key={r.code} className="p-3 text-center">{has.has(`${r.code}:${p.code}`) ? <span aria-label="Diizinkan" className="font-bold text-emerald-700">✓</span> : <span aria-label="Tidak" className="text-slate-300">–</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
