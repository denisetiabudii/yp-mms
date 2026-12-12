import * as React from "react";

import type { OrgGroup } from "@/domain/org-selection";

/**
 * Pilihan orang pada dropdown (pimpinan, notulis, moderator, pemilik agenda) yang dikelompokkan per node organisasi, supaya pilihan tidak
 * membingungkan: orang di unit penyelenggara tampil lebih dulu, lalu unit lain, lalu yang tanpa penempatan. Tiap orang muncul sekali.
 * Semua orang tetap dapat dipilih (lintas unit diperbolehkan; PRD 7). `all` adalah daftar lengkap pilihan; `option` membentuk satu <option>.
 */
export function PersonOptions<T extends { id: string }>({ groups, all, option }: { groups: readonly OrgGroup[]; all: readonly T[]; option: (person: T) => React.ReactNode }) {
  const byId = new Map(all.map((p) => [p.id, p]));
  const placed = new Set<string>();
  const sections: { key: string; label: string; people: T[] }[] = [];

  for (const g of groups) {
    const people = g.people.map((p) => byId.get(p.id)).filter((p): p is T => !!p && !placed.has(p.id));

    people.forEach((p) => placed.add(p.id));
    if (people.length > 0) sections.push({ key: g.nodeId, label: g.label, people });
  }

  const rest = all.filter((p) => !placed.has(p.id));

  if (rest.length > 0) sections.push({ key: "tanpa-penempatan", label: "Tanpa penempatan", people: [...rest] });

  // Satu kelompok saja: tanpa judul kelompok (daftar pendek tidak perlu dikelompokkan).
  if (sections.length <= 1) return <>{sections.flatMap((s) => s.people).map((p) => <React.Fragment key={p.id}>{option(p)}</React.Fragment>)}</>;

  return (
    <>
      {sections.map((s) => (
        <optgroup key={s.key} label={s.label}>
          {s.people.map((p) => <React.Fragment key={p.id}>{option(p)}</React.Fragment>)}
        </optgroup>
      ))}
    </>
  );
}
