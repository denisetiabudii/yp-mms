import { ChevronRight } from "lucide-react";

import Link from "@/components/app-link";
import { Greeting } from "@/components/dashboard/greeting";
import { loadAccessTreeInput } from "@/lib/access-tree-data";
import { nodesWithWarnings, summarizeAccounts } from "@/lib/admin-summary";
import { AUDIT_COLUMNS, hoursAgoIso, type AuditRow } from "@/lib/audit";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/dates";
import { loadGreeting } from "@/lib/greeting-data";
import { createClient } from "@/lib/supabase/server";
import type { UserRow } from "@/lib/users-db";

export const metadata = { title: "Dasbor Admin | YP-MMS" };

// Hanya catatan administrasi: judul rapat, notulen, dan tugas sengaja tidak ikut.
const ADMIN_OBJECTS = ["Akun", "Pengguna", "Organisasi", "Jenis Rapat", "Pengaturan"];
const card = "rounded-xl border border-slate-200 bg-white";

export default async function AdminDashboardPage() {
  const me = await requireRole(ADMIN_ROLES);
  const scopeNodeId = me.adminScope?.nodeId ?? null;
  const supabase = await createClient();

  const [greeting, users, tree, approvals, access, failedLogins, events] = await Promise.all([
    loadGreeting(),
    supabase.rpc("admin_list_users"),
    loadAccessTreeInput(supabase, scopeNodeId),
    supabase.rpc("admin_pending_approvals"),
    supabase.rpc("temp_access_pending"),
    supabase.from("audit_logs").select("id", { count: "exact", head: true }).eq("action", "Masuk gagal").gte("at", hoursAgoIso(24)),
    supabase.from("audit_logs").select(AUDIT_COLUMNS).in("object_type", ADMIN_OBJECTS).not("action", "in", '("Masuk","Keluar","Masuk gagal")').order("at", { ascending: false }).limit(6),
  ]);

  const accounts = users.error ? null : summarizeAccounts((users.data ?? []) as UserRow[], new Set(tree.assignments.map((a) => a.userId)));
  const problems = nodesWithWarnings(tree);
  const count = (value: { error: unknown; data: unknown }) => (value.error ? null : Array.isArray(value.data) ? value.data.length : Number(value.data ?? 0));

  const todo = [
    { label: "Persetujuan administrasi menunggu keputusan", value: count(approvals), href: "/persetujuan-admin" },
    { label: "Permintaan akses sementara", value: count(access), href: "/users/access-requests" },
    { label: "Unit dengan susunan hak akses bermasalah", value: problems.length, href: "/organization/access-tree" },
  ];
  const tiles = [
    { label: "Akun aktif", value: accounts?.active, href: "/users" },
    { label: "Undangan belum diterima", value: accounts?.invited, href: "/users" },
    { label: "Akun nonaktif", value: accounts?.inactive, href: "/users" },
    { label: "Belum punya penugasan", value: accounts?.unassigned, href: "/users" },
    { label: "Login gagal (24 jam)", value: failedLogins.error ? null : failedLogins.count ?? 0, href: "/audit-log?action=Masuk%20gagal&since=24" },
  ];
  const rows = events.error ? [] : ((events.data ?? []) as unknown as AuditRow[]);

  return (
    <div className="space-y-4">
      {greeting ? <Greeting name={greeting.name} isNew={greeting.isNew} serverHour={greeting.serverHour} /> : null}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Dasbor Admin</h1>
        <p className="text-sm text-muted-foreground">Akun, hak akses, dan keamanan{me.adminScope ? " pada cakupan Anda" : ""}. Isi rapat tidak ditampilkan di sini.</p>
      </div>

      <section aria-label="Perlu ditindaklanjuti" className={card}>
        <h2 className="border-b border-slate-200 px-4 py-3 font-semibold">Perlu ditindaklanjuti</h2>
        <ul className="divide-y divide-slate-100">
          {todo.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50">
                <span className={`inline-flex min-w-9 justify-center rounded-full px-2 py-0.5 font-semibold tabular-nums ${item.value ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{item.value ?? "–"}</span>
                <span className="flex-1">{item.label}</span>
                <ChevronRight className="size-4 text-slate-400" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Akun dan keamanan" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((tile) => (
          <Link key={tile.label} href={tile.href} className={`${card} p-4 hover:bg-slate-50`}>
            <span className="block text-2xl font-bold tabular-nums">{tile.value ?? "–"}</span>
            <span className="text-sm text-slate-600">{tile.label}</span>
          </Link>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-label="Unit yang perlu dibereskan" className={card}>
          <h2 className="border-b border-slate-200 px-4 py-3 font-semibold">Unit yang perlu dibereskan</h2>
          {problems.length === 0 ? <p className="px-4 py-3 text-sm text-slate-600">Semua unit sudah lengkap.</p> : (
            <ul className="divide-y divide-slate-100">
              {problems.slice(0, 5).map((node) => (
                <li key={node.id} className="px-4 py-2 text-sm">
                  <p className="font-medium">{node.name}</p>
                  <p className="text-slate-600">{node.warnings[0]}{node.warnings.length > 1 ? ` (+${node.warnings.length - 1} lainnya)` : ""}</p>
                </li>
              ))}
              {problems.length > 5 ? <li className="px-4 py-2 text-sm"><Link href="/organization/access-tree" className="font-medium text-blue-700 hover:underline">Lihat {problems.length - 5} unit lainnya</Link></li> : null}
            </ul>
          )}
        </section>

        <section aria-label="Aktivitas administrasi terbaru" className={card}>
          <h2 className="flex items-center justify-between border-b border-slate-200 px-4 py-3 font-semibold">Aktivitas administrasi terbaru<Link href="/audit-log" className="text-sm font-medium text-blue-700 hover:underline">Audit Log</Link></h2>
          {rows.length === 0 ? <p className="px-4 py-3 text-sm text-slate-600">Belum ada aktivitas.</p> : (
            <ul className="divide-y divide-slate-100">
              {rows.map((row) => (
                <li key={row.id} className="px-4 py-2 text-sm">
                  <p><span className="font-medium">{row.actor_name}</span> · {row.action} {row.object_type.toLowerCase()} <span className="text-slate-700">{row.object_label}</span></p>
                  <p className="text-xs text-slate-500">{formatDateTime(row.at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
