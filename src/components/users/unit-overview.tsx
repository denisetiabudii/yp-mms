import * as React from "react";
import Link from "@/components/plain-link";
import { Building2, Network, ShieldCheck, UserX } from "lucide-react";

import type { OverviewCard } from "@/lib/users-overview";

const TONE: Record<OverviewCard["kind"], { box: string; tag: string; label: string; Icon: typeof Building2 }> = {
  grup: { box: "border-violet-300 bg-violet-50/60 hover:border-violet-500", tag: "bg-violet-100 text-violet-800", label: "Grup", Icon: Network },
  unit: { box: "border-blue-200 bg-white hover:border-blue-500", tag: "bg-blue-100 text-blue-800", label: "Unit", Icon: Building2 },
  super_admin: { box: "border-orange-200 bg-orange-50/50 hover:border-orange-500", tag: "bg-orange-100 text-orange-800", label: "Administrasi", Icon: ShieldCheck },
  belum: { box: "border-amber-200 bg-amber-50/50 hover:border-amber-500", tag: "bg-amber-100 text-amber-800", label: "Perlu perhatian", Icon: UserX },
};

/**
 * Tampilan awal Pengguna dan Hak Akses: satu kartu per unit (dan Grup, Super Admin, Belum ditugaskan). Kartu dibangun dari data organisasi yang hidup, jadi unit baru
 * otomatis muncul. Mengklik kartu membuka daftar pengguna HANYA untuk pilihan itu. `hrefFor` (Produksi, tautan) atau `onSelect` (Demo, state).
 */
export function UnitOverview({ cards, hrefFor, onSelect }: { cards: OverviewCard[]; hrefFor?: (card: OverviewCard) => string; onSelect?: (card: OverviewCard) => void }) {
  if (cards.length === 0) return <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Belum ada unit atau pengguna.</p>;

  return (
    <ul aria-label="Pilih unit" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((card) => {
        const tone = TONE[card.kind];
        const body = (
          <>
            <span className="flex items-center gap-2">
              <tone.Icon className="size-4 text-slate-500" aria-hidden="true" />
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${tone.tag}`}>{tone.label}{card.code ? ` · ${card.code}` : ""}</span>
              {!card.isActive && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600">Nonaktif</span>}
            </span>
            <span className="mt-2 block text-base font-semibold text-slate-900">{card.name}</span>
            <span className="mt-1 block text-sm text-slate-600">{card.total} akun · {card.active} aktif</span>
            {card.leaders.length > 0 && (
              <span className="mt-2 block space-y-0.5 text-xs text-slate-600">
                {card.leaders.map((l) => <span key={l.name} className="block truncate">{l.name}{l.position ? ` · ${l.position}` : ""}</span>)}
              </span>
            )}
            {card.kind === "unit" && <span className={`mt-2 block text-xs ${card.unitAdmin ? "text-emerald-700" : "text-slate-500"}`}>{card.unitAdmin ? `✓ Super Admin Unit: ${card.unitAdmin}` : "Diurus Super Admin Grup"}</span>}
            {card.warning && <span className="mt-2 block text-xs text-amber-800">⚠ {card.warning}</span>}
          </>
        );
        const cls = `block h-full rounded-xl border-2 p-4 text-left shadow-sm transition ${tone.box}`;

        return (
          <li key={card.key}>
            {hrefFor ? <Link href={hrefFor(card)} className={cls}>{body}</Link> : <button type="button" onClick={() => onSelect?.(card)} className={`${cls} w-full`}>{body}</button>}
          </li>
        );
      })}
    </ul>
  );
}
