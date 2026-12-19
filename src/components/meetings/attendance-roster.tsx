"use client";

import * as React from "react";

import { ActionButton } from "@/components/ui/action-button";
import { allowedStatuses, NEEDS_REASON, SHOWS_NOTE } from "@/lib/attendance";
import type { AttendanceStatus, Meeting } from "@/lib/meeting-data/model";

const small = "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-50";

export type RosterRow = { id: string; name: string; position: string; status: AttendanceStatus; note: string };
/** Hasil simpan: `queued` = orang yang perubahannya menunggu persetujuan (belum berlaku), sehingga isiannya dikembalikan ke status sebenarnya. */
export type RosterSaveResult = { ok: boolean; queued?: readonly string[] } | undefined;

export type RosterChange = { userId: string; name: string; status: AttendanceStatus; note: string };

/**
 * Mengisi kehadiran peserta langsung dari halaman detail rapat (penanggung jawab dan moderator), supaya satu rapat dapat
 * diselesaikan tanpa pindah halaman. Aturan sama dengan halaman Manajemen Peserta: alasan wajib untuk Izin/Sakit, "Terlambat"
 * baru ada setelah rapat dimulai. Hanya baris yang boleh diurus pengguna ini yang dikirim; database memeriksa ulang tiap baris.
 */
export function AttendanceRoster({ meeting, rows, pending, onSave }: { meeting: Meeting; rows: readonly RosterRow[]; pending: boolean; /** Hanya baris yang berubah; hasil `{ ok }` mengubah bentuk tombol. */ onSave: (changes: RosterChange[]) => Promise<RosterSaveResult> | RosterSaveResult }) {
  const fromServer = React.useMemo(() => Object.fromEntries(rows.map((r) => [r.id, { status: r.status, note: r.note }])), [rows]);
  const serverKey = JSON.stringify(fromServer);
  const [draft, setDraft] = React.useState<Record<string, { status: AttendanceStatus; note: string }>>(fromServer);
  const [seen, setSeen] = React.useState(serverKey);

  // Nilai baru dari server (setelah simpan atau muat ulang) menggantikan isian lokal; pola "sesuaikan saat render", bukan efek.
  if (seen !== serverKey) {
    setSeen(serverKey);
    setDraft(fromServer);
  }

  const statuses = allowedStatuses(meeting);
  const current = (r: RosterRow) => draft[r.id] ?? { status: r.status, note: r.note };
  const changed = rows.filter((r) => {
    const d = current(r);

    return d.status !== r.status || (SHOWS_NOTE.includes(d.status) && d.note.trim() !== r.note);
  });
  const missing = changed.filter((r) => NEEDS_REASON.includes(current(r).status) && !current(r).note.trim());
  const unfilled = rows.filter((r) => current(r).status === "Belum konfirmasi");

  const set = (id: string, patch: Partial<{ status: AttendanceStatus; note: string }>) => setDraft((d) => ({ ...d, [id]: { ...(d[id] ?? fromServer[id]), ...patch } }));

  return (
    <div className="space-y-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-700">Kehadiran peserta ({rows.length})</p>
        {unfilled.length > 0 && (
          <button type="button" disabled={pending} className={`${small} btn-neutral`} onClick={() => unfilled.forEach((r) => set(r.id, { status: "Hadir", note: "" }))}>
            Tandai {unfilled.length} yang belum diisi sebagai Hadir
          </button>
        )}
      </div>
      <p className="text-xs text-slate-500">Isi kehadiran di sini, lalu tekan Simpan. Halaman Manajemen Peserta Rapat hanya dipakai untuk merevisi atau mengelola daftar peserta.</p>
      <ul className="space-y-1">
        {rows.map((r) => {
          const d = current(r);
          const withNote = SHOWS_NOTE.includes(d.status);
          const lacksReason = NEEDS_REASON.includes(d.status) && !d.note.trim();

          return (
            <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">
              <span className="min-w-0 basis-40 flex-1 break-words">
                {r.name}
                {r.position && <span className="block text-xs text-slate-500">{r.position}</span>}
              </span>
              <select aria-label={`Kehadiran ${r.name}`} className="h-8 min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-xs" value={d.status} disabled={pending} onChange={(e) => set(r.id, { status: e.target.value as AttendanceStatus })}>
                {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {withNote && (
                <input
                  aria-label={`Alasan ${r.name}`}
                  aria-invalid={lacksReason}
                  value={d.note}
                  maxLength={500}
                  disabled={pending}
                  onChange={(e) => set(r.id, { note: e.target.value })}
                  placeholder={NEEDS_REASON.includes(d.status) ? "Alasan (wajib)" : "Alasan (opsional)"}
                  className="h-8 min-w-0 flex-1 basis-40 rounded-lg border border-slate-200 bg-white px-2 text-xs aria-[invalid=true]:border-red-400"
                />
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <ActionButton
          variant="primary"
          className={small}
          successLabel="Tersimpan"
          disabled={pending || changed.length === 0 || missing.length > 0}
          onAction={async () => {
            const out = await onSave(changed.map((r) => ({ userId: r.id, name: r.name, status: current(r).status, note: SHOWS_NOTE.includes(current(r).status) ? current(r).note.trim() : "" })));

            // Perubahan yang menunggu persetujuan belum berlaku: layar kembali menampilkan status sebenarnya.
            if (out?.queued?.length) setDraft((d) => ({ ...d, ...Object.fromEntries(out.queued!.map((id) => [id, fromServer[id]])) }));

            return out;
          }}
        >
          {changed.length > 0 ? `Simpan kehadiran (${changed.length})` : "Simpan kehadiran"}
        </ActionButton>
        {changed.length > 0 && <button type="button" disabled={pending} className={`${small} btn-neutral`} onClick={() => setDraft(fromServer)}>Batalkan perubahan</button>}
        {missing.length > 0 && <p role="alert" className="text-xs text-red-600">Alasan wajib diisi untuk {missing.map((r) => r.name).join(", ")}.</p>}
      </div>
    </div>
  );
}
