"use client";

import * as React from "react";
import { Play, CheckCheck, KeyRound, Trash2 } from "lucide-react";

import { useDataSource } from "@/components/auth/data-source";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { advanceMeeting, grantMeetingAccess, revokeMeetingAccess } from "@/domain/commands/meetings";
import { canManageMeeting } from "@/domain/policy";

const small =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";

/**
 * Kontrol Mode Demo pada halaman detail rapat: memulai/menyelesaikan rapat (pimpinan atau pengelola) dan
 * izin akses eksplisit (pengelola). Semua lewat perintah bisnis; hasil langsung terlihat di seluruh halaman.
 */
export function DemoMeetingExtras({ meetingId }: { meetingId: string }) {
  const db = useDemoDb();
  const session = useDemoSession();
  const act = useDemoAction();
  const confirm = useConfirmDialog();
  const source = useDataSource();
  const [grantee, setGrantee] = React.useState("");
  const [note, setNote] = React.useState("");

  const meeting = db?.meetings.find((m) => m.id === meetingId);

  if (!db || !session || !meeting) return null;

  const manager = canManageMeeting(db, session.actor, meeting);
  const leader = meeting.leaderId === session.actor.id;
  const canAdvance = (manager || leader) && (meeting.status === "dijadwalkan" || meeting.status === "berlangsung");
  const grants = db.accessGrants.filter((g) => g.meetingId === meetingId);
  const nameOf = (id: string) => db.profiles.find((p) => p.id === id)?.fullName ?? id;
  const candidates = (source?.people ?? []).filter((p) => !grants.some((g) => g.userId === p.id));

  if (!canAdvance && !manager) return null;

  return (
    <div className="space-y-3 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-4 print:hidden">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Kontrol Mode Demo</p>

      {canAdvance && (
        <div className="flex flex-wrap items-center gap-2">
          {meeting.status === "dijadwalkan" && (
            <button type="button" className={`${small} btn-primary`} onClick={() => act((d, a) => advanceMeeting(d, a, meetingId, "berlangsung"), { success: "Rapat berhasil dimulai.", dedupeKey: `start:${meetingId}` })}>
              <Play className="size-3.5" />
              Mulai rapat
            </button>
          )}
          {meeting.status === "berlangsung" && (
            <button type="button" className={`${small} btn-success`} onClick={() => act((d, a) => advanceMeeting(d, a, meetingId, "selesai"), { success: "Rapat berhasil diselesaikan. Notulis dapat menyusun notulen.", dedupeKey: `finish:${meetingId}` })}>
              <CheckCheck className="size-3.5" />
              Selesaikan rapat
            </button>
          )}
        </div>
      )}

      {manager && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
            <KeyRound className="size-3.5" />
            Izin akses eksplisit ({grants.length})
          </p>

          {grants.length > 0 && (
            <ul className="space-y-1">
              {grants.map((g) => (
                <li key={g.id} className="flex items-center justify-between rounded-md bg-white px-2.5 py-1.5 text-xs">
                  <span>
                    {nameOf(g.userId)}
                    {g.note ? ` · ${g.note}` : ""}
                  </span>
                  <button type="button" aria-label={`Cabut akses ${nameOf(g.userId)}`} title={`Cabut akses ${nameOf(g.userId)}`} className="btn-danger" onClick={() =>
                      confirm.ask({
                        title: "Cabut izin akses rapat?",
                        itemLabel: `${nameOf(g.userId)} pada rapat "${meeting.title}"`,
                        warning: "Pengguna ini tidak lagi dapat melihat rapat ini (kecuali ia terlibat langsung). Tindakan tercatat di Log Aktivitas dan dapat dibatalkan hanya dengan memberi izin lagi.",
                        confirmLabel: "Ya, cabut akses",
                        execute: () => act((d, a) => revokeMeetingAccess(d, a, meetingId, g.userId), { success: "Izin akses berhasil dicabut.", dedupeKey: `revoke:${meetingId}:${g.userId}` }),
                      })
                    }>
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            <select aria-label="Pengguna yang diberi akses" value={grantee} onChange={(e) => setGrantee(e.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
              <option value="">Pilih pengguna…</option>
              {candidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input aria-label="Catatan izin" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (opsional)" className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs" />
            <button
              type="button"
              disabled={!grantee}
              className={`${small} btn-create`}
              onClick={() => {
                const result = act((d, a) => grantMeetingAccess(d, a, meetingId, grantee, note), { success: "Izin akses berhasil diberikan.", dedupeKey: `grant:${meetingId}:${grantee}` });

                if (result.ok) {
                  setGrantee("");
                  setNote("");
                }
              }}
            >
              Beri akses
            </button>
          </div>
        </div>
      )}

      {confirm.dialog}
    </div>
  );
}
