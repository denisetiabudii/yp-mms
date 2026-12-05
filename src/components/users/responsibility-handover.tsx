"use client";

import * as React from "react";

export type HandoverBlocker = { meetingId: string; candidates: readonly { id: string; name: string }[] };

/**
 * Pemulihan oleh Super Admin (Mode Demo dan Produksi): akun penanggung jawab tunggal hanya dapat dinonaktifkan bersama
 * pengganti untuk setiap rapat Rahasianya. Rapat ditampilkan hanya dengan potongan ID: judul dan isinya tidak dibuka.
 */
export function ResponsibilityHandover({ userName, blockers, pending, onConfirm, onCancel }: {
  userName: string;
  blockers: readonly HandoverBlocker[];
  pending?: boolean;
  onConfirm: (replacements: { meetingId: string; userId: string }[]) => void;
  onCancel: () => void;
}) {
  const [chosen, setChosen] = React.useState<Record<string, string>>({});
  const complete = blockers.every((b) => chosen[b.meetingId]);

  return (
    <section aria-label={`Pengganti penanggung jawab untuk ${userName}`} className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-slate-900">{userName} adalah satu-satunya penanggung jawab {blockers.length} rapat Rahasia.</p>
      <p className="text-sm text-slate-700">Pilih pengganti untuk setiap rapat. Penonaktifan dan pengalihan terjadi sekaligus. Anda tidak memperoleh akses ke rapat tersebut.</p>
      <ul className="space-y-2">
        {blockers.map((b) => (
          <li key={b.meetingId} className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <span>Rapat Rahasia · ID {b.meetingId.slice(0, 8)}</span>
            <select aria-label={`Pengganti untuk rapat ${b.meetingId.slice(0, 8)}`} className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={chosen[b.meetingId] ?? ""} disabled={pending} onChange={(e) => setChosen((c) => ({ ...c, [b.meetingId]: e.target.value }))}>
              <option value="">Pilih pengganti…</option>
              {b.candidates.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {b.candidates.length === 0 && <span className="text-red-700">Belum ada pengelola yang layak. Tambahkan penugasan lebih dahulu.</span>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending || !complete} className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium btn-danger disabled:opacity-60" onClick={() => onConfirm(blockers.map((b) => ({ meetingId: b.meetingId, userId: chosen[b.meetingId] })))}>
          Nonaktifkan dan alihkan
        </button>
        <button type="button" disabled={pending} className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium btn-neutral" onClick={onCancel}>
          Batal
        </button>
      </div>
    </section>
  );
}
