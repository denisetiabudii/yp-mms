"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { cancelChangeAction, decideChangeAction } from "@/app/(dashboard)/meetings/actions";
import { ActionButton } from "@/components/ui/action-button";

export type ChangeRow = {
  id: string;
  summary: string;
  status: string;
  requestedBy: string;
  createdAt: string;
  decidedBy: string | null;
  note: string | null;
  mine: boolean;
  canDecide: boolean;
};

const STATUS_LABEL: Record<string, string> = {
  menunggu: "Menunggu persetujuan",
  dilaksanakan: "Disetujui dan dilaksanakan",
  ditolak: "Ditolak",
  digantikan: "Digantikan permintaan yang lebih baru",
  kedaluwarsa: "Kedaluwarsa",
  dibatalkan: "Dibatalkan pengaju",
};

const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
const small = "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-50";

/**
 * Permintaan perubahan rapat (migrasi 20270301000000). Penanggung jawab utama melihat semua dan memutuskan; pengaju melihat miliknya dan
 * dapat membatalkan yang masih menunggu. Hanya satu permintaan aktif per hal yang sama, jadi daftarnya tidak menumpuk.
 */
export function ChangeRequests({ meetingId, rows }: { meetingId: string; rows: readonly ChangeRow[] }) {
  const router = useRouter();
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const waiting = rows.filter((r) => r.status === "menunggu");
  const history = rows.filter((r) => r.status !== "menunggu");

  if (rows.length === 0) return null;

  async function decide(row: ChangeRow, approve: boolean): Promise<{ ok: boolean }> {
    setMessage(null);

    const result = await decideChangeAction(meetingId, row.id, approve, notes[row.id] ?? "");

    if (!result.ok) {
      setMessage({ tone: "error", text: result.error });
      router.refresh();

      return { ok: false };
    }

    const outcome = result.data.outcome;

    if (outcome === "kedaluwarsa") setMessage({ tone: "error", text: "Permintaan kedaluwarsa karena rapat sudah berubah sejak diajukan. Minta pengaju mengajukan ulang." });
    else setMessage({ tone: "ok", text: outcome === "ditolak" ? "Permintaan ditolak." : "Permintaan disetujui dan perubahannya dijalankan." });
    router.refresh();

    return { ok: outcome !== "kedaluwarsa" };
  }

  return (
    <section aria-label="Permintaan perubahan" className="space-y-3 rounded-lg border border-card-edge bg-card-body p-4 print:hidden">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Permintaan perubahan{waiting.length > 0 ? ` (${waiting.length} menunggu)` : ""}</p>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-lg p-2 text-sm ${message.tone === "error" ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {message.text}
        </p>
      )}

      {waiting.length > 0 && (
        <ul className="space-y-2">
          {waiting.map((r) => (
            <li key={r.id} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
              <p className="font-medium text-slate-800">{r.summary}</p>
              <p className="text-xs text-slate-600">Diajukan {r.mine ? "oleh Anda" : `oleh ${r.requestedBy}`} · {when(r.createdAt)}</p>
              {r.canDecide ? (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <input
                    aria-label={`Catatan untuk permintaan: ${r.summary}`}
                    value={notes[r.id] ?? ""}
                    maxLength={500}
                    onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                    placeholder="Catatan (wajib bila menolak)"
                    className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs"
                  />
                  <ActionButton variant="create" className={small} successLabel="Dilaksanakan" aria-label={`Setujui: ${r.summary}`} onAction={() => decide(r, true)}>
                    Setujui
                  </ActionButton>
                  <ActionButton variant="danger" className={small} successLabel="Ditolak" disabled={!(notes[r.id] ?? "").trim()} aria-label={`Tolak: ${r.summary}`} onAction={() => decide(r, false)}>
                    Tolak
                  </ActionButton>
                </div>
              ) : (
                r.mine && (
                  <ActionButton variant="neutral" className={small} successLabel="Dibatalkan" onAction={async () => {
                    const result = await cancelChangeAction(meetingId, r.id);

                    setMessage(result.ok ? { tone: "ok", text: "Permintaan dibatalkan." } : { tone: "error", text: result.error });
                    router.refresh();

                    return { ok: result.ok };
                  }}>
                    Batalkan permintaan
                  </ActionButton>
                )
              )}
            </li>
          ))}
        </ul>
      )}

      {history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-slate-600">Riwayat 7 hari terakhir ({history.length})</summary>
          <ul className="mt-2 space-y-1">
            {history.map((r) => (
              <li key={r.id} className="rounded-lg border border-slate-100 px-3 py-1.5 text-xs text-slate-700">
                <span className="font-medium">{r.summary}</span> · {STATUS_LABEL[r.status] ?? r.status}
                {r.decidedBy && r.status === "dilaksanakan" ? ` oleh ${r.decidedBy}` : ""}
                {r.note ? ` · "${r.note}"` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
