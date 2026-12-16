import Link from "@/components/plain-link";
import { ArrowLeft } from "lucide-react";

import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { loadIdleDays, loadOrphanMeetings } from "@/lib/meeting-data/orphans";

import { CoordinationView } from "./coordination-view";
import { IdleDaysForm } from "./idle-days-form";

export const metadata = { title: "Koordinasi Rapat | YP-MMS" };

/** Rapat yang perlu dikoordinasikan (hanya Super Admin; dijaga proxy, guard ini, dan fungsi database). */
export default async function CoordinationPage() {
  await requireRole(ADMIN_ROLES);
  const [meetings, days] = await Promise.all([loadOrphanMeetings(), loadIdleDays()]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-3">
        <Link href="/users" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700"><ArrowLeft className="size-4" />Kembali ke pengguna</Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Koordinasi Rapat</h1>
          <p className="text-sm text-muted-foreground">Rapat tanpa penanggung jawab utama yang aktif. Setelah berkoordinasi dengan pihak terkait, tetapkan penanggung jawab baru atau beri akses. Judul dan isi rapat tidak ditampilkan; Anda tidak mendapat akses ke rapatnya.</p>
        </div>
      </div>
      {days !== null && <IdleDaysForm days={days} />}
      {meetings === null ? (
        <p role="status" className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Fitur koordinasi belum diaktifkan di database ini.</p>
      ) : (
        <CoordinationView meetings={meetings} />
      )}
    </div>
  );
}
