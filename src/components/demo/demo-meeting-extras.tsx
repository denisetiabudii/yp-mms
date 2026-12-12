"use client";

import * as React from "react";
import { Play, CheckCheck, KeyRound, Trash2 } from "lucide-react";

import { useDataSource } from "@/components/auth/data-source";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { addMeetingManager, advanceMeeting, assignNotetaker, grantMeetingAccess, removeMeetingManager, revokeMeetingAccess, setMeetingScopeNodes, transferMeetingManager } from "@/domain/commands/meetings";
import { MeetingScopeCard, type ScopeNodeOption } from "@/components/meetings/meeting-scope-card";
import { addActionNote } from "@/domain/commands/actions";
import { canCreateAction, canManageAccess, canManageMeeting, isEligibleManager, responsibleManagers } from "@/domain/policy";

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
  const [notetakerChoice, setNotetakerChoice] = React.useState("");
  const [noteText, setNoteText] = React.useState("");
  const [noteDecision, setNoteDecision] = React.useState("");
  const [successor, setSuccessor] = React.useState("");

  const meeting = db?.meetings.find((m) => m.id === meetingId);

  if (!db || !session || !meeting) return null;

  const KIND_LABEL: Record<string, string> = { unit: "Unit", departemen: "Departemen", divisi: "Divisi", grup: "Grup" };
  const scopeOptions: ScopeNodeOption[] = [];
  const walkScope = (parent: string, depth: number) =>
    db.orgNodes
      .filter((n) => n.parentId === parent && n.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((n) => {
        scopeOptions.push({ id: n.id, name: n.name, depth, kindLabel: KIND_LABEL[n.kind] ?? n.kind });
        walkScope(n.id, depth + 1);
      });

  walkScope(meeting.orgNodeId, 0);

  const manager = canManageMeeting(db, session.actor, meeting);
  const leader = meeting.leaderId === session.actor.id;
  const canAdvance = (manager || leader) && (meeting.status === "dijadwalkan" || meeting.status === "berlangsung");
  const grants = db.accessGrants.filter((g) => g.meetingId === meetingId);
  const accessManager = canManageAccess(db, session.actor, meeting);
  const responsible = responsibleManagers(db, meeting);
  const successors = db.profiles.filter((p) => !responsible.includes(p.id) && isEligibleManager(db, p.id, meeting));
  const nameOf = (id: string) => db.profiles.find((p) => p.id === id)?.fullName ?? id;
  // PRD §5 (sama dengan Produksi): Super Admin aktif dapat dipilih untuk MEMBACA rapat ini (bukan peserta).
  const admins = db.profiles.filter((p) => p.role === "super_admin" && p.isActive).map((p) => ({ id: p.id, name: `${p.fullName} (Super Admin, hanya baca)` }));
  const candidates = [...(source?.people ?? []), ...admins].filter((p) => !responsible.includes(p.id) && !grants.some((g) => g.userId === p.id));

  // Catatan tanpa penugasan: pihak yang boleh membuat tindak lanjut dari rapat ini (pimpinan, notulis, pengelola).
  const canNote = canCreateAction(db, session.actor, meeting);
  const notes = (db.actionNotes ?? []).filter((n) => n.meetingId === meetingId);
  const decisions = db.minutes.find((m) => m.meetingId === meetingId)?.content.decisions ?? [];

  if (!canAdvance && !manager && !canNote) return null;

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

      {canNote && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-700">Catatan tanpa penugasan ({notes.length})</p>
          <p className="text-xs text-slate-500">PRD 10: tugas dapat dinyatakan sebagai catatan tanpa PIC dan batas waktu. Catatan bukan tindak lanjut dan tidak masuk metrik.</p>
          {notes.length > 0 && (
            <ul className="space-y-1">
              {notes.map((n) => (
                <li key={n.id} className="rounded-md bg-white px-2.5 py-1.5 text-xs">
                  {n.text}
                  {n.decisionId ? ` · keputusan ${decisions.find((d) => d.id === n.decisionId)?.text ?? n.decisionId}` : ""}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <input aria-label="Isi catatan" value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Catatan…" maxLength={500} className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs" />
            <select aria-label="Keputusan terkait" value={noteDecision} onChange={(e) => setNoteDecision(e.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
              <option value="">Tidak terkait keputusan</option>
              {decisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.text.slice(0, 50) || d.id}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={noteText.trim().length < 3}
              className={`${small} btn-create`}
              onClick={() => {
                const result = act((d, a) => addActionNote(d, a, { meetingId, decisionId: noteDecision || null, text: noteText }), { success: "Catatan berhasil dicatat.", dedupeKey: `note:${meetingId}:${noteText}` });

                if (result.ok) {
                  setNoteText("");
                  setNoteDecision("");
                }
              }}
            >
              Tambah catatan
            </button>
          </div>
        </div>
      )}

      {manager && meeting.status !== "dibatalkan" && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-700">
            Notulis: {meeting.notetakerId ? nameOf(meeting.notetakerId) : "belum ditetapkan"}
          </p>
          <p className="text-xs text-slate-500">PRD: notulis dapat ditetapkan saat membuat rapat atau kemudian oleh pengelola, termasuk setelah rapat dimulai.</p>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Notulis rapat" value={notetakerChoice} onChange={(e) => setNotetakerChoice(e.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
              <option value="">Pilih notulis…</option>
              {(source?.people ?? []).filter((p) => p.id !== meeting.notetakerId).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!notetakerChoice}
              className={`${small} btn-create`}
              onClick={() => {
                const result = act((d, a) => assignNotetaker(d, a, meetingId, notetakerChoice), { success: "Notulis berhasil ditetapkan.", dedupeKey: `notetaker:${meetingId}:${notetakerChoice}` });

                if (result.ok) setNotetakerChoice("");
              }}
            >
              Tetapkan notulis
            </button>
          </div>
        </div>
      )}

      {accessManager && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-700">Penanggung jawab ({responsible.length})</p>
          <ul className="space-y-1">
            {responsible.map((id) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 text-xs">
                <span>{nameOf(id)}</span>
                <button type="button" aria-label={`Cabut tanggung jawab ${nameOf(id)}`} className={`${small} btn-danger`} onClick={() =>
                    confirm.ask({
                      title: "Cabut penanggung jawab rapat?",
                      itemLabel: `${nameOf(id)} pada rapat "${meeting.title}"`,
                      warning: "Pengguna ini tidak lagi dapat mengatur akses dan penanggung jawab rapat ini.",
                      confirmLabel: "Ya, cabut tanggung jawab",
                      execute: () => act((d, a) => removeMeetingManager(d, a, meetingId, id), { success: "Penanggung jawab berhasil dicabut.", dedupeKey: `unmanage:${meetingId}:${id}` }),
                    })
                  }>
                  Cabut
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Calon penanggung jawab" value={successor} onChange={(e) => setSuccessor(e.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
              <option value="">Pilih pengelola…</option>
              {successors.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>
            <button type="button" disabled={!successor} className={`${small} btn-create`} onClick={() => { if (act((d, a) => addMeetingManager(d, a, meetingId, successor), { success: "Penanggung jawab berhasil ditambahkan.", dedupeKey: `manage:${meetingId}:${successor}` }).ok) setSuccessor(""); }}>
              Tambah
            </button>
            <button type="button" disabled={!successor} className={`${small} btn-edit`} onClick={() => { if (act((d, a) => transferMeetingManager(d, a, meetingId, session.actor.id, successor), { success: "Tanggung jawab berhasil dialihkan.", dedupeKey: `transfer:${meetingId}:${successor}` }).ok) setSuccessor(""); }}>
              Alihkan dari saya
            </button>
          </div>
        </div>
      )}

      {accessManager && (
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
      {scopeOptions.length > 0 && manager && meeting.classification !== "rahasia" && (
        <MeetingScopeCard
          key={(meeting.scopeNodes ?? []).join(",")}
          ownerName={db.orgNodes.find((n) => n.id === meeting.orgNodeId)?.name ?? "node pemilik"}
          options={scopeOptions}
          selected={meeting.scopeNodes ?? []}
          onSave={async (ids) => {
            const result = act((d, a) => setMeetingScopeNodes(d, a, meetingId, ids), { success: "Cakupan rapat berhasil disimpan.", dedupeKey: `scope:${meetingId}` });

            return result.ok ? { ok: true } : { ok: false, error: result.error.message };
          }}
        />
      )}
    </div>
  );
}
