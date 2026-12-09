import Link from "next/link";
import { FolderLock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CLASSIFICATION_LABEL, MEETING_STATUS_LABEL } from "@/domain/labels";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Rapat Dibagikan | YP-MMS" };

type Row = { id: string; meeting_number: string | null; title: string; classification: keyof typeof CLASSIFICATION_LABEL; status: keyof typeof MEETING_STATUS_LABEL; starts_at: string };

/**
 * PRD §5 Super Admin: "Akses isi rapat tetap mengikuti kebijakan dan penugasan khusus." Daftar ini hanya berisi rapat yang
 * SECARA EKSPLISIT dibagikan kepada Super Admin oleh pengelola rapat (izin akses rapat). RLS basis data yang menyaringnya;
 * Super Admin tidak dapat membagikan rapat kepada dirinya sendiri, dan tidak dapat menulis apa pun di alur kerja.
 */
export default async function SharedMeetingsPage() {
  await requireRole(ADMIN_ROLES);

  const { data, error } = await (await createClient())
    .from("meetings")
    .select("id, meeting_number, title, classification, status, starts_at")
    .order("starts_at", { ascending: false })
    .limit(200);
  const rows = (data ?? []) as Row[];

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

      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">Daftar rapat belum dapat dimuat. Coba lagi.</p>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 p-8 text-center">
          <FolderLock className="size-8 text-slate-400" aria-hidden />
          <p className="text-sm text-slate-600">Belum ada rapat yang dibagikan kepada Anda.</p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border border-slate-200 bg-white">
          {rows.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link href={`/shared-meetings/${m.id}`} className="font-medium text-blue-700 underline-offset-2 hover:underline">
                  {m.title}
                </Link>
                <p className="text-xs text-slate-600">
                  {m.meeting_number ?? "Tanpa nomor"} · {formatDateTime(m.starts_at)}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge variant="outline">{CLASSIFICATION_LABEL[m.classification] ?? m.classification}</Badge>
                <Badge variant="outline">{MEETING_STATUS_LABEL[m.status] ?? m.status}</Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
