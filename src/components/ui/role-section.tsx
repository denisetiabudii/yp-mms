"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { roleKey, roleLabel } from "@/lib/role-identity";

/** Header akordeon berwarna role (tombol asli, aria-expanded/aria-controls). Dipakai di kartu maupun di baris tabel. */
export function RoleHeader({
  role,
  count,
  countLabel = "pengguna",
  open,
  onToggle,
  id,
  controls = true,
}: {
  role: unknown;
  count: number;
  countLabel?: string;
  open: boolean;
  onToggle: () => void;
  id: string;
  /** false bila tidak ada panel dengan id `${id}-panel` (mis. di baris tabel): aria-controls ke id yang tidak ada tidak valid. */
  controls?: boolean;
}) {
  return (
    <button
      type="button"
      id={id}
      data-role={roleKey(role)}
      aria-expanded={open}
      aria-controls={controls ? `${id}-panel` : undefined}
      onClick={onToggle}
      className="flex w-full items-center gap-2 bg-(--role) px-4 py-2.5 text-left text-sm font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
    >
      <ChevronDown className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{roleLabel(role)}</span>
      <span className="shrink-0 rounded-full bg-black/20 px-2.5 py-0.5 text-xs font-medium">
        {count} {countLabel}
      </span>
    </button>
  );
}

/** Bagian akordeon per role: header berwarna role (gelap), badan terang. Dipakai oleh Hak Akses dan Log Aktivitas. */
export function RoleSection({
  role,
  count,
  countLabel = "pengguna",
  open,
  onToggle,
  id,
  children,
}: {
  role: unknown;
  count: number;
  countLabel?: string;
  open: boolean;
  onToggle: () => void;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <section data-role={roleKey(role)} aria-label={roleLabel(role)} className="overflow-hidden rounded-xl border border-(--role-edge) bg-(--role-soft)">
      <h3>
        <RoleHeader role={role} count={count} countLabel={countLabel} open={open} onToggle={onToggle} id={id} />
      </h3>

      {open && (
        <div id={`${id}-panel`} role="region" aria-labelledby={id} className="bg-white/70">
          {children}
        </div>
      )}
    </section>
  );
}

/** Keadaan buka/tutup per role. Bawaan: role yang berisi data terbuka. */
export function useOpenSections(initial: (key: string) => boolean) {
  const [state, setState] = React.useState<Record<string, boolean>>({});

  return {
    isOpen: (key: string) => state[key] ?? initial(key),
    toggle: (key: string) => setState((current) => ({ ...current, [key]: !(current[key] ?? initial(key)) })),
    setAll: (keys: string[], open: boolean) => setState(Object.fromEntries(keys.map((k) => [k, open]))),
  };
}
