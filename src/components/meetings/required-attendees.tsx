"use client";

import { CheckCircle2, UsersRound } from "lucide-react";

/**
 * Undangan wajib dari tingkat di atas penyelenggara (Tahap F: minimal tiga orang, atau semua bila kurang). Dipisahkan dari
 * daftar peserta lain supaya jelas siapa yang harus dipilih dan mengapa. Hanya bantuan tampilan; database yang menegakkan.
 */
export function RequiredAttendees({
  step = 1,
  organizerName,
  parentName,
  members,
  required,
  selectedIds,
  roleOf,
  onToggle,
  onFill,
  creatorNote,
}: {
  /** Nomor bagian, karena ada satu bagian untuk tiap tingkat di atas penyelenggara. */
  step?: number;
  organizerName: string;
  parentName: string;
  members: readonly { id: string; name: string; position: string }[];
  required: number;
  selectedIds: readonly string[];
  /** Orang yang sudah ikut karena perannya (pimpinan, notulis, moderator): terhitung dan tidak bisa dilepas di sini. */
  roleOf: (id: string) => string | undefined;
  onToggle: (id: string) => void;
  onFill: () => void;
  /** Pembuat rapat duduk di tingkat ini: sudah dihitung otomatis dan tidak ditampilkan sebagai pilihan. */
  creatorNote?: string;
}) {
  const selected = new Set(selectedIds);
  const included = members.filter((m) => selected.has(m.id) || roleOf(m.id)).length;
  const done = included >= required;
  const noneLeft = required <= 0;

  return (
    <fieldset className={`min-w-0 space-y-3 rounded-xl border-2 p-3 ${done ? "border-emerald-300" : "border-amber-400"}`}>
      <legend className="flex items-center gap-1.5 px-1.5 text-sm font-semibold text-slate-800">
        <UsersRound className="size-4" aria-hidden="true" />
        {step}. Wajib diundang dari {parentName}
      </legend>

      {!noneLeft && (
        <p className="text-sm text-slate-600">
          <strong>{organizerName}</strong> berada di bawah <strong>{parentName}</strong>. Karena itu setiap rapat {organizerName} harus mengundang minimal{" "}
          <strong>{required} orang</strong> dari {parentName}. Pilih orang yang Anda percaya: merekalah yang ikut mengetahui rapat ini dari tingkat itu.
        </p>
      )}
      {creatorNote && <p role="note" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">{creatorNote}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${done ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
          {done && <CheckCircle2 className="size-3.5" aria-hidden="true" />}
          {done ? `Sudah cukup: ${included} orang` : `Baru ${included} dari ${required}, kurang ${required - included} orang`}
        </p>
        {!done && (
          <button type="button" onClick={onFill} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-create">
            Pilihkan otomatis
          </button>
        )}
      </div>

      <div className="grid gap-1.5 sm:grid-cols-2">
        {members.map((person) => {
          const role = roleOf(person.id);
          const checked = selected.has(person.id) || !!role;

          return (
            <label key={person.id} className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm focus-within:outline-2 focus-within:outline-blue-600 ${checked ? "border-emerald-400 bg-emerald-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
              <input type="checkbox" checked={checked} disabled={!!role} onChange={() => onToggle(person.id)} className="mt-0.5 size-4" />
              <span className="min-w-0">
                <span className="block truncate font-medium text-slate-800">{person.name}</span>
                <span className="block truncate text-xs text-slate-500">{role ? `Sudah ikut sebagai ${role}` : person.position}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
