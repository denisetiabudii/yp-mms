"use client";

import * as React from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown, X } from "lucide-react";

export type ComboPerson = { id: string; name: string; position: string };
export type ComboGroup = { label: string; items: ComboPerson[] };

/**
 * Pilih satu orang: ketik untuk mencari (nama, jabatan, atau unit), daftar dikelompokkan per unit, tiap baris menampilkan nama dan
 * jabatan. Memakai Combobox Base UI (MIT) sehingga bisa dipakai dengan papan ketik dan pembaca layar.
 */
export function PersonCombobox({
  id,
  groups,
  value,
  onChange,
  placeholder,
  invalid,
  ariaLabel,
  fallbackName,
}: {
  id?: string;
  groups: ComboGroup[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  invalid?: boolean;
  ariaLabel?: string;
  /** Nama untuk orang yang tersimpan tetapi tidak lagi ada di daftar (akun nonaktif). */
  fallbackName?: string;
}) {
  const selected = React.useMemo(
    () => groups.flatMap((g) => g.items).find((p) => p.id === value) ?? (value ? { id: value, name: fallbackName || "Akun tidak tersedia", position: "" } : null),
    [groups, value, fallbackName],
  );
  const unitOf = React.useMemo(() => new Map(groups.flatMap((g) => g.items.map((p) => [p.id, g.label]))), [groups]);

  return (
    <Combobox.Root
      items={groups}
      value={selected}
      onValueChange={(person: ComboPerson | null) => onChange(person?.id ?? "")}
      itemToStringLabel={(person: ComboPerson) => person.name}
      isItemEqualToValue={(a: ComboPerson, b: ComboPerson) => a.id === b.id}
      filter={(person: ComboPerson, query: string) => `${person.name} ${person.position} ${unitOf.get(person.id) ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())}
    >
      <div className="relative">
        <Combobox.Input
          id={id}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          className="h-10 w-full truncate rounded-lg border border-slate-200 bg-white pr-16 pl-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-red-400"
        />
        <div className="absolute inset-y-0 right-1 flex items-center">
          <Combobox.Clear aria-label="Kosongkan pilihan" className="inline-flex size-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100">
            <X className="size-3.5" />
          </Combobox.Clear>
          <Combobox.Trigger aria-label="Buka daftar" className="inline-flex size-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100">
            <ChevronDown className="size-4" />
          </Combobox.Trigger>
        </div>
      </div>

      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} align="start" className="z-[90]">
          <Combobox.Popup className="max-h-[min(20rem,var(--available-height))] w-[max(var(--anchor-width),18rem)] max-w-[var(--available-width)] overflow-y-auto rounded-lg border border-slate-200 bg-white text-slate-800 shadow-xl">
            <Combobox.Empty className="px-3 py-3 text-sm text-slate-500 empty:hidden">Tidak ada yang cocok.</Combobox.Empty>
            <Combobox.List>
              {(group: ComboGroup) => (
                <Combobox.Group key={group.label} items={group.items} className="pb-1">
                  <Combobox.GroupLabel className="sticky top-0 z-10 border-y border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-700">{group.label}</Combobox.GroupLabel>
                  <Combobox.Collection>
                    {(person: ComboPerson) => (
                      <Combobox.Item key={person.id} value={person} className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-highlighted:bg-blue-50">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{person.name}</span>
                          <span className="block truncate text-xs text-slate-500">{person.position}</span>
                        </span>
                        <Combobox.ItemIndicator>
                          <Check className="size-4 text-blue-600" />
                        </Combobox.ItemIndicator>
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
