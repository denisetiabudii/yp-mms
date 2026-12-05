import { redirect } from "next/navigation";

import { getFeatureAccess } from "@/lib/auth/workflow-access";
import { loadMeetingDirectory, DIRECTORY_FAILURE_MESSAGE, type DirectoryClient } from "@/lib/meeting-data/directory";
import { detectMeetingModule, type ProbeClient } from "@/lib/meeting-data/availability";
import { createClient } from "@/lib/supabase/server";

import { NewMeetingForm } from "./new-meeting-form";
import { ProductionMeetingForm } from "./production-meeting-form";

type Props = {
  // Next.js 15+: searchParams berupa Promise.
  searchParams: Promise<{ date?: string | string[] }>;
};

/** Hanya terima tanggal nyata berformat YYYY-MM-DD (mis. dari kalender); selain itu diabaikan. */
function validDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";

  const parsed = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : "";
}

export default async function NewMeetingPage({ searchParams }: Props) {
  const { date } = await searchParams;
  const initialDate = validDate(date);
  // Role tanpa kewenangan membuat rapat tidak mendapat halaman ini (database tetap memeriksa ulang saat menyimpan).
  if (!(await getFeatureAccess()).createMeeting) redirect("/meetings");

  const supabase = await createClient();

  // Modul rapat database belum diterapkan: perilaku lama (formulir prototipe) tidak berubah.
  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) === "not_enabled") {
    // key: bila pengguna kembali ke kalender lalu memilih tanggal lain, formulir dibuat ulang.
    return <NewMeetingForm key={initialDate} initialDate={initialDate} />;
  }

  const result = await loadMeetingDirectory(supabase as unknown as DirectoryClient);

  if (!result.ok) {
    return (
      <p role="alert" className="mx-auto max-w-3xl rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {DIRECTORY_FAILURE_MESSAGE[result.reason]}
      </p>
    );
  }

  return <ProductionMeetingForm key={initialDate} directory={result.directory} initialDate={initialDate} />;
}
