import Link from "@/components/plain-link";
import { ArrowLeft, FolderLock } from "lucide-react";

import { Badge } from "@/components/ui/badge";

/**
 * Tampilan hanya-baca rapat yang dibagikan kepada Super Admin (PRD §5). Dipakai Produksi (data basis data, RLS) dan Mode Demo
 * (data simulasi) agar keduanya identik. Tidak ada tombol tulis apa pun.
 */

export type SharedMeetingListItem = { id: string; title: string; number: string | null; when: string; classification: string; status: string };

export function SharedMeetingList({ items, hrefOf, failed = false }: { items: SharedMeetingListItem[]; hrefOf: (id: string) => string; failed?: boolean }) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Rapat Dibagikan</h1>
        <p className="text-sm text-muted-foreground">
          Rapat yang dibagikan kepada Anda oleh pengelola rapat untuk dibaca (misalnya pemeriksaan). Hanya baca: Super Admin tidak menjadi
          peserta dan tidak mengubah rapat, notulen, atau tindak lanjut. Akses berakhir saat pengelola mencabutnya; setiap pemberian dan
          pencabutan tercatat di Audit Log.
        </p>
      </div>

      {failed ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">Daftar rapat belum dapat dimuat. Coba lagi.</p>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 p-8 text-center">
          <FolderLock className="size-8 text-slate-400" aria-hidden />
          <p className="text-sm text-slate-600">Belum ada rapat yang dibagikan kepada Anda.</p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border border-slate-200 bg-white">
          {items.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link href={hrefOf(m.id)} className="font-medium text-blue-700 underline-offset-2 hover:underline">
                  {m.title}
                </Link>
                <p className="text-xs text-slate-600">
                  {m.number ?? "Tanpa nomor"} · {m.when}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge variant="outline">{m.classification}</Badge>
                <Badge variant="outline">{m.status}</Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type SharedMeetingDetail = {
  title: string;
  number: string | null;
  classification: string;
  status: string;
  info: [string, string][];
  participants: { id: string; name: string; attendance: string }[];
  minute: null | {
    status: string;
    agenda: { topic: string; discussion: string }[];
    sections: [string, string][];
    decisions: { id: string; text: string; basis: string; needsAction: boolean }[];
  };
};

export function SharedMeetingDetailView({ meeting, backHref }: { meeting: SharedMeetingDetail; backHref: string }) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-3">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-blue-700"><ArrowLeft className="size-4" />Kembali ke Rapat Dibagikan</Link>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-600">Hanya baca · dibagikan oleh pengelola rapat</p>
          <h1 className="text-2xl font-bold tracking-tight">{meeting.title}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline">{meeting.number ?? "Tanpa nomor"}</Badge>
            <Badge variant="outline">{meeting.classification}</Badge>
            <Badge variant="outline">{meeting.status}</Badge>
          </div>
        </div>
      </div>

      <section aria-labelledby="info" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 id="info" className="mb-3 text-base font-semibold">Informasi rapat</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {meeting.info.map(([k, v]) => (
            <div key={k}><dt className="text-xs text-slate-600">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="peserta" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 id="peserta" className="mb-3 text-base font-semibold">Peserta ({meeting.participants.length})</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {meeting.participants.map((p) => (
            <li key={p.id}>{p.name} <span className="text-slate-600">· {p.attendance}</span></li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="notulen" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <h2 id="notulen" className="text-base font-semibold">
          Notulen {meeting.minute ? <Badge variant="outline" className="ml-2">{meeting.minute.status}</Badge> : null}
        </h2>
        {!meeting.minute ? (
          <p className="text-sm text-slate-600">Notulen belum dibuat.</p>
        ) : (
          <>
            {meeting.minute.agenda.map((n, i) => (
              <div key={i}>
                <h3 className="text-sm font-semibold">{n.topic}</h3>
                <p className="whitespace-pre-line text-sm">{n.discussion || "—"}</p>
              </div>
            ))}
            {meeting.minute.sections.map(([k, v]) => (
              <div key={k}><h3 className="text-sm font-semibold">{k}</h3><p className="whitespace-pre-line text-sm">{v}</p></div>
            ))}
            <div>
              <h3 className="text-sm font-semibold">Keputusan ({meeting.minute.decisions.length})</h3>
              <ol className="ml-5 list-decimal space-y-1 text-sm">
                {meeting.minute.decisions.map((d) => (
                  <li key={d.id}>
                    {d.text}
                    {d.basis ? <span className="text-slate-600"> — {d.basis}</span> : null}
                    {d.needsAction ? <span className="ml-1 text-xs text-slate-600">(memerlukan tindak lanjut)</span> : null}
                  </li>
                ))}
              </ol>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
