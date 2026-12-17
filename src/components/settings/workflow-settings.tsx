"use client";

import * as React from "react";

import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { COMPLETION_RULES, DEFAULT_REVIEW_SLA_DAYS, meetingTypeCode, type CompletionRule, type MeetingTypeSetting } from "@/lib/workflow-settings";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

/**
 * Pengaturan alur kerja oleh Super Admin (PRD 13): jenis rapat, batas hari tinjauan notulen, dan aturan penyelesaian
 * tindak lanjut per unit. Dipakai Mode Demo dan Produksi; setiap simpan diotorisasi dan diaudit oleh pemanggil
 * (perintah domain atau fungsi database). Pengaturan ini tidak memberi Super Admin akses ke rapat atau tugas.
 */

export type SettingsResult = { ok: true } | { ok: false; error: string };

export type WorkflowSettingsProps = {
  types: MeetingTypeSetting[];
  reviewSlaDays: number;
  units: { id: string; name: string; rule: CompletionRule }[];
  onSaveType: (type: { id: string | null; code: string; name: string; isActive: boolean; sortOrder: number }) => Promise<SettingsResult> | SettingsResult;
  onSaveSla: (days: number) => Promise<SettingsResult> | SettingsResult;
  onSaveRule: (unitId: string, rule: CompletionRule) => Promise<SettingsResult> | SettingsResult;
};

const field = "h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60";

export function WorkflowSettings({ types, reviewSlaDays, units, onSaveType, onSaveSla, onSaveRule }: WorkflowSettingsProps) {
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, startTransition] = React.useTransition();
  const [newName, setNewName] = React.useState("");
  const [days, setDays] = React.useState(String(reviewSlaDays || DEFAULT_REVIEW_SLA_DAYS));

  function run(save: () => Promise<SettingsResult> | SettingsResult, success: string, after?: () => void) {
    startTransition(async () => {
      const result = await save();

      setMessage(result.ok ? { text: success, error: false } : { text: result.error, error: true });
      if (result.ok) after?.();
    });
  }

  const nextOrder = Math.max(0, ...types.map((t) => t.sortOrder)) + 1;

  return (
    <CollapsibleSection id="workflow" title="Pengaturan Rapat dan Tindak Lanjut">
      {pending && <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">Menyimpan… mohon tunggu sampai selesai sebelum mengubah yang lain.</p>}
      {!pending && message && (isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.error ? "alert" : "status"} data-form-error={message.error || undefined} className={`rounded-lg border p-3 text-sm ${message.error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{message.text}</p>)}

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header"><CardTitle className="text-base">Jenis rapat</CardTitle></CardHeader>
        <CardContent className="space-y-3 p-4">
          <ul className="space-y-2">
            {types.map((type) => (
              <TypeRow key={`${type.id}:${type.name}`} type={type} pending={pending} onSave={(next) => run(() => onSaveType(next), `Jenis rapat "${next.name}" tersimpan.`)} />
            ))}
          </ul>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const name = newName.trim();

              run(() => onSaveType({ id: null, code: meetingTypeCode(name, types.map((t) => t.code)), name, isActive: true, sortOrder: nextOrder }), `Jenis rapat "${name}" ditambahkan.`, () => setNewName(""));
            }}
          >
            <input aria-label="Nama jenis rapat baru" placeholder="Jenis rapat baru" className={`${field} flex-1`} value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} />
            <button type="submit" className={`${button} btn-create`} disabled={pending || newName.trim().length < 2}>Tambah jenis</button>
          </form>
        </CardContent>
      </Card>

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header"><CardTitle className="text-base">Batas waktu tinjauan notulen</CardTitle></CardHeader>
        <CardContent className="p-4">
          <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); run(() => onSaveSla(Number(days)), "Batas tinjauan tersimpan."); }}>
            <label htmlFor="review-sla" className="text-sm text-slate-700">Notulen terlambat ditinjau setelah (hari)</label>
            <input id="review-sla" type="number" min={1} max={30} className={`${field} w-24`} value={days} onChange={(e) => setDays(e.target.value)} />
            <button type="submit" className={`${button} btn-primary`} disabled={pending || !(Number(days) >= 1 && Number(days) <= 30)}>Simpan batas</button>
          </form>
        </CardContent>
      </Card>

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header"><CardTitle className="text-base">Aturan selesai tindak lanjut per unit</CardTitle></CardHeader>
        <CardContent className="space-y-2 p-4">
          {units.length === 0 && <p className="text-sm text-slate-500">Belum ada unit aktif.</p>}
          {units.map((unit) => (
            <label key={unit.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700">
              <span className="min-w-0 break-words">{unit.name}</span>
              <select aria-label={`Aturan selesai ${unit.name}`} className={field} value={unit.rule} disabled={pending} onChange={(e) => run(() => onSaveRule(unit.id, e.target.value as CompletionRule), `Aturan ${unit.name} tersimpan.`)}>
                {COMPLETION_RULES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </label>
          ))}
        </CardContent>
      </Card>
    </CollapsibleSection>
  );
}

function TypeRow({ type, pending, onSave }: { type: MeetingTypeSetting; pending: boolean; onSave: (next: { id: string; code: string; name: string; isActive: boolean; sortOrder: number }) => void }) {
  const [name, setName] = React.useState(type.name);

  return (
    <li className="flex flex-wrap items-center gap-2">
      <input aria-label={`Nama jenis ${type.name}`} className={`${field} flex-1`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <span className={`text-xs font-medium ${type.isActive ? "text-emerald-700" : "text-slate-500"}`}>{type.isActive ? "Aktif" : "Nonaktif"}</span>
      <button type="button" className={`${button} btn-edit`} disabled={pending || name.trim() === type.name || name.trim().length < 2} onClick={() => onSave({ ...type, name: name.trim() })}>Simpan nama</button>
      <button type="button" className={`${button} ${type.isActive ? "btn-danger" : "btn-success"}`} disabled={pending} onClick={() => onSave({ ...type, isActive: !type.isActive })}>{type.isActive ? "Nonaktifkan" : "Aktifkan"}</button>
    </li>
  );
}
