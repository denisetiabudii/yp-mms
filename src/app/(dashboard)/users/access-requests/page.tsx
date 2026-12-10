import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { listAccessRequests } from "@/lib/work-drafts/server";

import { loadOrphanMeetings } from "@/lib/meeting-data/orphans";

import { AccessRequestsView } from "./access-requests-view";
import { CoordinationView } from "./coordination-view";

export const metadata = { title: "Permintaan Akses Sementara | YP-MMS" };

/** Permintaan akses sementara (hanya Super Admin; dijaga proxy, guard ini, dan fungsi database). */
export default async function AccessRequestsPage() {
  await requireRole(ADMIN_ROLES);
  const [rows, orphans] = await Promise.all([listAccessRequests(), loadOrphanMeetings()]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-3">
        <Link href="/users" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700"><ArrowLeft className="size-4" />Kembali ke pengguna</Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Permintaan Akses Sementara</h1>
          <p className="text-sm text-muted-foreground">Akses hanya baca ke satu rapat yang menjadi pokok pekerjaan tertunda pemohon. Berakhir otomatis; setiap keputusan tercatat di audit. Judul dan isi rapat tidak ditampilkan di sini.</p>
        </div>
      </div>
      <AccessRequestsView rows={rows} />
      {orphans && <CoordinationView meetings={orphans} />}
    </div>
  );
}
