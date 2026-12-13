import { notFound } from "next/navigation";

import Link from "@/components/app-link";
import { ApprovalDecision } from "@/components/settings/approval-decision";
import { requireApprover } from "@/lib/auth/guards";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

import { decideApprovalAction, executeApprovalAction } from "../actions";

export const metadata = { title: "Rincian Persetujuan | YP-MMS" };

const STATUS: Record<string, { label: string; style: string }> = {
  menunggu: { label: "Menunggu persetujuan", style: "bg-amber-100 text-amber-800" },
  disetujui: { label: "Disetujui", style: "bg-emerald-100 text-emerald-800" },
  ditolak: { label: "Ditolak", style: "bg-red-100 text-red-800" },
  dipakai: { label: "Sudah dilaksanakan", style: "bg-slate-100 text-slate-700" },
  kedaluwarsa: { label: "Kedaluwarsa", style: "bg-slate-100 text-slate-600" },
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "long", timeStyle: "short" }) : "—");

type Detail = {
  id: string; action_label: string; summary: string; reason: string; requester_name: string | null; created_at: string; status: string;
  decided_at: string | null; expires_at: string | null; approver_name: string | null; unit_names: string; for_admins: boolean; can_decide: boolean; can_execute: boolean;
};

/** Rincian satu permintaan persetujuan: tujuan tombol notifikasi dan baris daftar. Database menentukan siapa yang boleh melihatnya. */
export default async function ApprovalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireApprover();

  const { id } = await params;

  if (!UUID_PATTERN.test(id)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_approval_detail", { p_id: id });

  if (error && error.code !== "PGRST202" && error.code !== "42883") throw new Error(`Gagal memuat persetujuan: ${error.code}`);

  const d = ((data ?? []) as Detail[])[0];
  const back = <Link href="/persetujuan-admin" className="text-sm font-medium text-blue-700 hover:underline">← Semua persetujuan</Link>;

  if (!d) {
    return (
      <div className="space-y-4">
        {back}
        <p role="status" className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Permintaan ini tidak tersedia untuk akun Anda: mungkin sudah dihapus atau bukan wewenang Anda.</p>
      </div>
    );
  }

  const status = STATUS[d.status] ?? { label: d.status, style: "bg-slate-100 text-slate-700" };
  const action = d.action_label.charAt(0).toUpperCase() + d.action_label.slice(1);
  const rows: [string, string][] = [
    ["Unit terdampak", d.unit_names],
    [d.for_admins ? "Diusulkan oleh" : "Diajukan oleh", `${d.requester_name ?? "—"} · ${when(d.created_at)}`],
    ["Alasan", d.reason],
    ...(d.approver_name ? [["Diputuskan oleh", `${d.approver_name} · ${when(d.decided_at)}`] as [string, string]] : []),
    ...(d.status === "disetujui" ? [["Berlaku sampai", when(d.expires_at)] as [string, string]] : []),
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {back}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{d.for_admins ? "Usulan unit" : "Permintaan persetujuan"}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">{action} — {d.unit_names}</h1>
        <span className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${status.style}`}>{status.label}</span>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-800">Yang akan dilakukan</h2>
        <p className="mt-1 break-words text-base text-slate-900">{d.summary}</p>
        <dl className="mt-4 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-slate-500">{label}</dt>
              <dd className="break-words text-slate-800">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <ApprovalDecision id={d.id} summary={d.summary} canDecide={d.can_decide} canExecute={d.can_execute} onDecide={decideApprovalAction} onExecute={executeApprovalAction} />
      {d.status === "disetujui" && !d.for_admins && <p className="text-sm text-slate-600">Pemohon menjalankan perubahannya di halaman asal (misalnya Pengguna atau Organisasi) sebelum masa berlaku habis.</p>}
    </div>
  );
}
