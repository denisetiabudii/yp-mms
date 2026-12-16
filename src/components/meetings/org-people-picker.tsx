"use client";

import * as React from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";

import type { OrgGroup } from "@/domain/org-selection";

/**
 * Pemilih peserta berdasarkan struktur organisasi: satu akordeon per unit/departemen/divisi, berisi pengguna
 * yang boleh dipilih. Tampilan mengikuti identitas modul (var(--identity), var(--card-*)). Warna tidak menjadi
 * satu-satunya penanda: pilihan memakai kotak centang, ikon centang, dan huruf tebal.
 *
 * Penyaringan di sini hanya kenyamanan tampilan; perintah domain/Server Action memvalidasi ulang.
 */
export function OrgPeoplePicker({
  groups,
  selectedIds,
  onToggle,
  onSetMany,
  emptyMessage,
  idPrefix = "peserta",
  query = "",
  ownNodeIds,
}: {
  groups: readonly OrgGroup[];
  selectedIds: readonly string[];
  onToggle: (id: string) => void;
  /** Pilih atau kosongkan banyak orang sekaligus (tombol "Pilih semua"/"Kosongkan" per kelompok). */
  onSetMany: (ids: string[], selected: boolean) => void;
  emptyMessage: string;
  idPrefix?: string;
  /** Kata pencarian: bila diisi, hasilnya satu daftar rata (nama, jabatan, dan unitnya), bukan akordeon. */
  query?: string;
  /** Node milik unit penyelenggara. Bila diisi, orang di luar unit itu disembunyikan sampai diminta. */
  ownNodeIds?: ReadonlySet<string>;
}) {
  const [showOthers, setShowOthers] = React.useState(false);
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const selected = React.useMemo(() => new Set(selectedIds), [selectedIds]);

  // Kelompok pertama terbuka secara bawaan; kelompok yang berisi pilihan ikut terbuka saat pertama tampil.
  const isOpen = (group: OrgGroup, index: number) => open[group.nodeId] ?? (index === 0 || group.people.some((p) => selected.has(p.id)));

  const labelOf = React.useMemo(() => {
    const map = new Map<string, { name: string; group: string }>();

    groups.forEach((g) => g.people.forEach((p) => map.set(p.id, { name: p.name, group: g.label })));

    return map;
  }, [groups]);

  const needle = query.trim().toLowerCase();
  const found = needle ? groups.flatMap((g) => g.people.filter((p) => `${p.name} ${p.position} ${tidy(g.label)}`.toLowerCase().includes(needle)).map((p) => ({ person: p, group: tidy(g.label) }))) : [];
  const own = ownNodeIds ? groups.filter((g) => ownNodeIds.has(g.nodeId)) : [];
  const others = own.length ? groups.filter((g) => !ownNodeIds!.has(g.nodeId)) : [];
  // Orang dari unit lain yang sudah dipilih tetap terlihat.
  const othersOpen = showOthers || others.some((g) => g.people.some((p) => selected.has(p.id)));
  const visible = own.length ? (othersOpen ? groups : own) : groups;

  if (groups.length === 0) {
    return <p className="rounded-lg border border-dashed border-card-edge bg-card-body px-4 py-6 text-center text-sm text-muted-foreground">{emptyMessage}</p>;
  }

  return (
    <div className="space-y-3">
      {selectedIds.length > 0 && (
        <ul aria-label="Peserta terpilih" className="flex flex-wrap gap-2">
          {selectedIds.map((id) => {
            const info = labelOf.get(id);

            return (
              <li key={id} className="inline-flex items-center gap-1.5 rounded-full border border-(--identity) bg-(--identity-soft) py-1 pl-2.5 pr-1 text-xs font-medium text-(--identity-strong)">
                <Check className="size-3.5" aria-hidden="true" />
                <span>
                  {info?.name ?? id}
                  {info && <span className="font-normal opacity-80"> · {tidy(info.group)}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => onToggle(id)}
                  aria-label={`Hapus ${info?.name ?? "peserta"} dari peserta`}
                  title={`Hapus ${info?.name ?? "peserta"}`}
                  className="inline-flex size-5 items-center justify-center rounded-full btn-danger"
                >
                  <X className="size-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {needle ? (
        <ul aria-label="Hasil pencarian" className="grid gap-1 sm:grid-cols-2">
          {found.length === 0 && <li className="text-sm text-slate-500">Tidak ada yang cocok dengan “{query.trim()}”.</li>}
          {found.map(({ person, group }) => {
            const checked = selected.has(person.id);

            return (
              <li key={person.id}>
                <label className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-2 text-sm focus-within:outline-2 focus-within:outline-(--identity) ${checked ? "border-(--identity) bg-(--identity-soft)" : "border-slate-200 bg-white"}`}>
                  <input type="checkbox" checked={checked} onChange={() => onToggle(person.id)} className="mt-0.5 size-4 rounded" style={{ accentColor: "var(--identity)" }} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-800">{person.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{person.position} · {group}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
      <div className="space-y-2">
        {visible.map((group, index) => {
          const expanded = isOpen(group, index);
          const ids = group.people.map((p) => p.id);
          const count = ids.filter((id) => selected.has(id)).length;
          const panelId = `${idPrefix}-grup-${group.nodeId}`;

          return (
            <div key={group.nodeId} className="overflow-hidden rounded-lg border border-card-edge bg-card-body" style={{ marginLeft: Math.min(group.depth, 3) * 12 }}>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setOpen((current) => ({ ...current, [group.nodeId]: !expanded }))}
                className="flex w-full items-center gap-2 bg-(--identity-soft) px-3 py-2 text-left text-sm font-semibold text-(--identity-strong) transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--identity)"
              >
                <ChevronDown className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? "" : "-rotate-90"}`} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  {tidy(group.label)}
                  <span className="ml-2 text-xs font-normal opacity-80">{labelOfKind(group.kind)}</span>
                </span>
                <span className="shrink-0 rounded-full bg-white/25 dark:bg-black/25 px-2 py-0.5 text-xs font-medium">
                  {count}/{ids.length} dipilih
                </span>
              </button>

              {expanded && (
                <div id={panelId} className="space-y-2 p-2">
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => onSetMany(ids, true)} disabled={count === ids.length} className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs btn-create">
                      <Plus className="size-3.5" />
                      Pilih semua
                    </button>
                    <button type="button" onClick={() => onSetMany(ids, false)} disabled={count === 0} className="inline-flex h-7 items-center rounded-md px-2.5 text-xs btn-neutral">
                      Kosongkan
                    </button>
                  </div>

                  <div className="grid gap-1 sm:grid-cols-2">
                    {group.people.map((person) => {
                      const checked = selected.has(person.id);

                      return (
                        <label
                          key={person.id}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-2 text-sm transition focus-within:outline-2 focus-within:outline-(--identity) hover:bg-(--identity-soft) ${
                            checked ? "border-(--identity) bg-(--identity-soft)" : "border-transparent bg-white"
                          }`}
                        >
                          <input type="checkbox" checked={checked} onChange={() => onToggle(person.id)} className="mt-0.5 size-4 rounded" style={{ accentColor: "var(--identity)" }} />
                          <span className="min-w-0">
                            <span className={`block truncate ${checked ? "font-semibold" : "font-medium"} text-slate-800`}>{person.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{person.position}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {others.length > 0 && !othersOpen && (
          <button type="button" onClick={() => setShowOthers(true)} className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium btn-neutral">
            Tampilkan orang dari unit lain ({others.reduce((n, g) => n + g.people.length, 0)})
          </button>
        )}
      </div>
      )}
    </div>
  );
}

/** "Langsung di unit" membingungkan bagi pengguna: yang dimaksud penugasan di tingkat unit itu sendiri. */
const tidy = (label: string) => label.replace("Langsung di unit", "Tingkat unit");

function labelOfKind(kind: string) {
  return kind === "unit" ? "Unit" : kind === "departemen" ? "Departemen" : kind === "divisi" ? "Divisi" : "";
}
