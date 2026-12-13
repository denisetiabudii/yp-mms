"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import type { SettingsResult } from "@/components/settings/workflow-settings";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

export type TeamRow = { id: string; name: string; description: string; isActive: boolean; memberIds: string[] };
type Person = { id: string; name: string };

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";

const teamForm = z.object({
  name: z.string().trim().min(3, "Nama tim minimal 3 karakter.").max(100, "Nama tim maksimal 100 karakter."),
  description: z.string().max(300, "Deskripsi maksimal 300 karakter."),
});
type TeamForm = z.infer<typeof teamForm>;

/**
 * Tim dan komite (PRD §6, opsional): kelompok orang lintas unit untuk mengundang peserta rapat sekaligus. Tim TIDAK memberi hak akses;
 * visibilitas rapat tetap dari unit, keterlibatan, dan izin. Hanya Super Admin yang mengelolanya; setiap perubahan diaudit.
 */
export function TeamSettings({ teams, people, onSaveTeam, onSetMembers }: {
  teams: TeamRow[];
  people: Person[];
  onSaveTeam: (team: { id: string | null; name: string; description: string; isActive: boolean }) => Promise<SettingsResult>;
  onSetMembers: (teamId: string, userIds: string[]) => Promise<SettingsResult>;
}) {
  const router = useRouter();
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();
  const [editing, setEditing] = React.useState<string | null>(null);
  const [members, setMembers] = React.useState<string[]>([]);
  const [filter, setFilter] = React.useState("");
  const form = useForm<TeamForm>({ resolver: zodResolver(teamForm), defaultValues: { name: "", description: "" } });

  const run = (job: () => Promise<SettingsResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await job();

      setMessage(r.ok ? { text: ok, error: false } : { text: r.error, error: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "(pengguna nonaktif)";
  const team = teams.find((t) => t.id === editing) ?? null;
  const shown = people.filter((p) => !filter.trim() || p.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <section aria-labelledby="team-title" className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 id="team-title" className="text-lg font-semibold text-slate-800">Tim dan Komite</h2>
        <p className="text-xs text-slate-600">
          Kelompok orang lintas unit (mis. komite atau kepanitiaan) untuk mengundang peserta rapat sekaligus. Tim tidak memberi hak melihat rapat.
        </p>
      </div>

      <form
        className="flex flex-wrap items-start gap-2"
        onSubmit={form.handleSubmit((v) => run(() => onSaveTeam({ id: null, name: v.name, description: v.description, isActive: true }), "Tim dibuat.", () => form.reset()))}
      >
        <div className="min-w-48 flex-1">
          <label htmlFor="team-name" className="sr-only">Nama tim baru</label>
          <input id="team-name" placeholder="Nama tim baru" className={field} aria-invalid={!!form.formState.errors.name} {...form.register("name")} />
          {form.formState.errors.name && <p role="alert" className="mt-1 text-xs text-red-700">{form.formState.errors.name.message}</p>}
        </div>
        <div className="min-w-48 flex-1">
          <label htmlFor="team-desc" className="sr-only">Deskripsi tim</label>
          <input id="team-desc" placeholder="Deskripsi (opsional)" className={field} {...form.register("description")} />
          {form.formState.errors.description && <p role="alert" className="mt-1 text-xs text-red-700">{form.formState.errors.description.message}</p>}
        </div>
        <button type="submit" disabled={pending} className={button}>Tambah tim</button>
      </form>

      {teams.length === 0 ? (
        <p className="text-sm text-slate-600">Belum ada tim.</p>
      ) : (
        <ul className="divide-y rounded-lg border border-slate-100">
          {teams.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{t.name} {!t.isActive && <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Nonaktif</span>}</p>
                <p className="text-xs text-slate-600">{t.memberIds.length} anggota{t.description ? ` · ${t.description}` : ""}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={pending} className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-3 text-xs font-medium" aria-expanded={editing === t.id}
                  onClick={() => { setEditing(editing === t.id ? null : t.id); setMembers(t.memberIds); setFilter(""); }}>
                  Atur anggota
                </button>
                <button type="button" disabled={pending} className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-3 text-xs font-medium"
                  onClick={() => run(() => onSaveTeam({ id: t.id, name: t.name, description: t.description, isActive: !t.isActive }), t.isActive ? "Tim dinonaktifkan." : "Tim diaktifkan.")}>
                  {t.isActive ? "Nonaktifkan" : "Aktifkan"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {team && (
        <div className="space-y-3 rounded-lg border border-slate-200 p-4">
          <h3 className="text-sm font-semibold">Anggota {team.name} ({members.length})</h3>
          {members.length > 0 && (
            <ul aria-label="Anggota terpilih" className="flex flex-wrap gap-2">
              {members.map((id) => (
                <li key={id} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 py-1 pl-2.5 pr-1 text-xs">
                  {nameOf(id)}
                  <button type="button" aria-label={`Keluarkan ${nameOf(id)}`} className="rounded-full px-1.5 hover:bg-slate-200" onClick={() => setMembers(members.filter((m) => m !== id))}>×</button>
                </li>
              ))}
            </ul>
          )}
          <label htmlFor="team-filter" className="sr-only">Cari pengguna</label>
          <input id="team-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Cari pengguna…" className={field} />
          <div role="group" aria-label="Pilih anggota" tabIndex={0} className="max-h-56 space-y-1 overflow-auto rounded border border-slate-100 p-2">
            {shown.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={members.includes(p.id)} onChange={(e) => setMembers(e.target.checked ? [...members, p.id] : members.filter((m) => m !== p.id))} />
                {p.name}
              </label>
            ))}
          </div>
          <button type="button" disabled={pending} className={button} onClick={() => run(() => onSetMembers(team.id, members), "Anggota tim disimpan.", () => setEditing(null))}>
            Simpan anggota
          </button>
        </div>
      )}

      {message && (isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-red-700" : "text-emerald-700"}`}>{message.text}</p>)}
    </section>
  );
}
