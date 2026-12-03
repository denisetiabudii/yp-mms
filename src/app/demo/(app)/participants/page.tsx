"use client";

import { ParticipantsPageView, type RosterAccess, type SaveRoster } from "@/app/(dashboard)/participants/participants-view";
import { useDataSource } from "@/components/auth/data-source";
import { idByName } from "@/components/demo/demo-bridge";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { canManageMeeting } from "@/domain/policy";
import { saveRoster } from "@/domain/commands/meetings";

export default function DemoParticipantsPage() {
  const source = useDataSource();
  const act = useDemoAction();
  const db = useDemoDb();
  const session = useDemoSession();
  // Hanya pengelola rapat (policy yang ada) yang melihat tombol hapus/tambah peserta; peserta lain hanya mengubah kehadirannya sendiri.
  const access: RosterAccess | undefined =
    db && session
      ? { selfName: session.profile.fullName, canFillAttendance: (id) => db.meetings.find((m) => m.id === id)?.notetakerId === session.actor.id, canManage: (id) => { const rec = db.meetings.find((m) => m.id === id); return !!rec && canManageMeeting(db, session.actor, rec); } }
      : undefined;

  const onSave: SaveRoster = (meetingId, rows) => {
    const people = source?.people ?? [];
    const result = act(
      (db, actor) =>
      saveRoster(
        db,
        actor,
        meetingId,
        rows.map((row) => ({ userId: idByName(people, row.name) ?? "", attendanceStatus: row.attendance, absenceNote: row.note ?? "" })),
      ),
      { success: "Daftar peserta dan kehadiran berhasil disimpan.", dedupeKey: `roster:${meetingId}` },
    );

    return result.ok ? { ok: true } : { ok: false, message: result.error.message };
  };

  return <ParticipantsPageView meetings={source?.meetings ?? []} onSave={onSave} access={access} />;
}
