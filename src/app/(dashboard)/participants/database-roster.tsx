"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { setRosterAction } from "@/app/(dashboard)/meetings/actions";
import { DataSourceProvider, type DataSourceValue } from "@/components/auth/data-source";
import type { Meeting } from "@/lib/meeting-data/model";

import { ParticipantsPageView, type SaveRoster } from "./participants-view";

/**
 * Daftar peserta rapat DATABASE: layar yang SAMA dengan Mode Demo, dengan penyimpanan lewat `setRosterAction`
 * (fungsi `meeting_save_roster`, dengan versi yang diharapkan). Hanya petunjuk tampilan; hak ditegakkan database.
 *  - Pengelola: menambah/menghapus peserta (selama rapat Dijadwalkan) dan mengisi kehadiran.
 *  - Notulis: mengisi kehadiran semua peserta. Peserta: hanya barisnya sendiri.
 * Orang dicocokkan lewat label unik di layar, lalu dikirim sebagai ID.
 */
export function DatabaseRoster({
  meetings,
  selfName,
  people,
  userIds,
  managed,
  editable,
  roles,
  notesSupported,
  initialMeetingId,
  allowed,
}: {
  meetings: Meeting[];
  selfName: string;
  /** Calon peserta (hanya diisi untuk pengelola). */
  people: DataSourceValue["people"];
  /** Label di layar -> ID pengguna. */
  userIds: Record<string, string>;
  /** ID rapat yang boleh dikelola pengguna ini. */
  managed: string[];
  /** Per rapat: ID pengguna yang kehadirannya boleh diurus pengguna ini. */
  editable: Record<string, string[]>;
  /** Peran pengguna ini pada tiap rapat (untuk mengelompokkan daftar). */
  roles: Record<string, string>;
  notesSupported: boolean;
  initialMeetingId?: string;
  /** Nama yang boleh ditambahkan per rapat. */
  allowed?: Record<string, string[]>;
}) {
  const router = useRouter();
  // Versi saat isian dimuat; hanya penyimpanan sendiri yang memajukannya, sehingga perubahan orang lain tidak tertimpa.
  const versions = React.useRef(new Map(meetings.map((m) => [m.id, m.version])));
  const source = React.useMemo<DataSourceValue>(() => ({ meetings, minutes: [], actions: [], people, orgNodes: [] }), [meetings, people]);

  const onSave: SaveRoster = async (meetingId, rows) => {
    const version = versions.current.get(meetingId);
    const payload = rows.map((row) => ({ userId: userIds[row.name] ?? "", attendanceStatus: row.attendance, ...(notesSupported ? { absenceNote: row.note ?? "" } : {}) }));

    if (version === undefined || payload.some((r) => !r.userId)) return { ok: false, message: "Data peserta tidak lengkap. Muat ulang lalu coba lagi." };

    const result = await setRosterAction(meetingId, version, payload);

    // Sukses hanya ditampilkan setelah database mengonfirmasi penyimpanan.
    if (result.ok) {
      versions.current.set(meetingId, result.data.version);
      router.refresh();

      return { ok: true };
    }

    return { ok: false, message: result.error };
  };

  const meetingOf = (id: string) => meetings.find((m) => m.id === id);
  const access = {
    selfName,
    canManage: (id: string) => managed.includes(id) && meetingOf(id)?.status === "Dijadwalkan",
    canFillAttendance: (id: string) => (editable[id]?.length ?? 0) > 0,
    canEditAttendanceOf: (id: string, name: string) => editable[id]?.includes(userIds[name]) ?? false,
  };

  return (
    <DataSourceProvider value={source}>
      <ParticipantsPageView meetings={meetings} onSave={onSave} access={access} database={{ notesSupported, initialMeetingId, allowed, roles }} />
    </DataSourceProvider>
  );
}
