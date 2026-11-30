"use client";

import { Check, Minus, X } from "lucide-react";

import { RoleSection, useOpenSections } from "@/components/ui/role-section";
import { CAPABILITIES, grantedCount, type Grant } from "@/lib/role-permissions";
import { ROLE_DISPLAY_ORDER } from "@/lib/role-identity";

const GRANT_UI: Record<Grant, { label: string; Icon: typeof Check; cls: string }> = {
  ya: { label: "Diizinkan", Icon: Check, cls: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  bersyarat: { label: "Bersyarat", Icon: Minus, cls: "border-amber-300 bg-amber-50 text-amber-900" },
  tidak: { label: "Tidak diizinkan", Icon: X, cls: "border-slate-300 bg-slate-100 text-slate-600" },
};

/**
 * Hak akses per role (HANYA-BACA), dikelompokkan dalam akordeon berwarna role. Rangkuman terdokumentasi, bukan
 * pengatur izin: tidak ada tombol ubah dan tidak ada efek ke otorisasi. Status ditulis dengan teks dan ikon
 * (tidak hanya warna). Warna role hanyalah pengenal.
 */
export function PermissionMatrix() {
  const sections = useOpenSections(() => false);

  return (
    <div className="space-y-3">
      <p className="rounded-lg border border-dashed border-card-edge bg-card-body px-4 py-3 text-xs text-slate-600">
        Ringkasan hanya-baca dari PRD bagian 5 dan aturan yang sudah ada di aplikasi. Penegakan sebenarnya tetap di server, RLS, dan fungsi database.
        Warna peran hanya pengenal dan tidak berarti izin tambahan. Perubahan izin belum didukung oleh arsitektur yang ada.
      </p>

      <div className="flex gap-2">
        <button type="button" onClick={() => sections.setAll([...ROLE_DISPLAY_ORDER], true)} className="inline-flex h-8 items-center rounded-lg px-3 text-xs btn-neutral">
          Buka semua
        </button>
        <button type="button" onClick={() => sections.setAll([...ROLE_DISPLAY_ORDER], false)} className="inline-flex h-8 items-center rounded-lg px-3 text-xs btn-neutral">
          Tutup semua
        </button>
      </div>

      {ROLE_DISPLAY_ORDER.map((role) => (
        <RoleSection key={role} id={`perm-${role}`} role={role} count={grantedCount(role)} countLabel="izin" open={sections.isOpen(role)} onToggle={() => sections.toggle(role)}>
          <ul className="divide-y divide-slate-100">
            {CAPABILITIES.map((capability) => {
              const cell = capability.grants[role];
              const ui = GRANT_UI[cell.grant];

              return (
                <li key={capability.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <span className={`inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold sm:w-36 sm:justify-center ${ui.cls}`}>
                    <ui.Icon className="size-3.5" aria-hidden="true" />
                    {ui.label}
                  </span>
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-slate-800">{capability.label}</p>
                    {cell.note && <p className="text-xs text-slate-600">{cell.note}</p>}
                    <p className="mt-0.5 text-[11px] text-slate-500">Dasar: {capability.source}</p>
                    <p className="text-[11px] text-slate-500">{capability.enforcement}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </RoleSection>
      ))}
    </div>
  );
}
