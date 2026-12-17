"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { SettingsResult } from "@/components/settings/workflow-settings";
import { CollapsibleSection } from "@/components/ui/collapsible-section";

export type UnitApproverUnit = {
  id: string;
  name: string;
  candidates: { id: string; name: string; roleLabel: string; position: string; isApprover: boolean }[];
};

const small = "inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium";

/**
 * Wakil penyetuju per unit (keputusan #12). Direktur/Mudir sebuah unit (atau CEO untuk unit mana pun) menunjuk pengelola di unit itu yang dapat menyetujui perubahan
 * administrasi yang SELURUHNYA berada di dalam unit tersebut, saat pimpinan berhalangan. Tidak berlaku untuk tingkat grup, tindakan terhadap Super Admin, atau pengaturan global.
 * Dipakai Produksi dan Demo.
 */
export function UnitApproverSettings({ units, onSet, proposer = false }: { units: UnitApproverUnit[]; onSet: (unitId: string, userId: string, on: boolean) => Promise<SettingsResult>; proposer?: boolean }) {
  // Produksi sejak 20270125000000: wakil MENGUSULKAN ke CEO. Demo masih memakai aturan lama (wakil menyetujui).
  const noun = proposer ? "pengusul" : "penyetuju";
  const router = useRouter();
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();

  if (units.length === 0) return null;

  const toggle = (unitId: string, userId: string, on: boolean) =>
    start(async () => {
      const r = await onSet(unitId, userId, on);

      setMessage(r.ok ? { text: on ? `Wakil ${noun} ditunjuk.` : `Penunjukan wakil ${noun} dicabut.`, error: false } : { text: r.error, error: true });
      if (r.ok) router.refresh();
    });

  return (
    <CollapsibleSection
      id="unit-approver"
      title={`Wakil ${noun} unit`}
      count={units.reduce((n, u) => n + u.candidates.filter((c) => c.isApprover).length, 0)}
      hint={proposer
        ? "Tunjuk pengelola di unit Anda yang dapat mengusulkan perubahan administrasi unit itu ke CEO, saat pimpinan berhalangan. Keputusan tetap di CEO. Berhenti otomatis bila akunnya nonaktif, rolenya berubah, atau tidak lagi bertugas di unit."
        : "Tunjuk pengelola di unit Anda yang dapat menyetujui perubahan administrasi yang seluruhnya berada di dalam unit itu, supaya persetujuan tidak menunggu CEO. Wakil tidak menyetujui perubahan tingkat grup, tindakan terhadap Super Admin, atau pengaturan global, dan tidak pernah menyetujui permintaannya sendiri. Berhenti otomatis bila akunnya nonaktif, rolenya berubah, atau tidak lagi bertugas di unit."}
    >

      {message && <p role={message.error ? "alert" : "status"} data-form-error={message.error || undefined} className={`rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      {units.map((unit) => (
        <div key={unit.id} className="space-y-1">
          <h3 className="text-sm font-semibold text-slate-700">{unit.name}</h3>
          {unit.candidates.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada Direktur/Mudir, Manager, atau Kepala Divisi lain yang bertugas di unit ini.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {unit.candidates.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <span className="font-medium text-slate-800">{c.name}</span>
                    <span className="ml-2 text-xs text-slate-500">{c.roleLabel}{c.position ? ` · ${c.position}` : ""}</span>
                    {c.isApprover && <span className="ml-2 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">Wakil {noun}</span>}
                  </span>
                  <button type="button" className={`${small} ${c.isApprover ? "btn-danger" : "btn-info"}`} disabled={pending} onClick={() => toggle(unit.id, c.id, !c.isApprover)}>
                    {c.isApprover ? "Cabut" : "Tunjuk sebagai wakil"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </CollapsibleSection>
  );
}
