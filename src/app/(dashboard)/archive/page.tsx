import { requireWorkflow } from "@/lib/auth/guards";
import { loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { parseSearch, searchArchive } from "@/lib/meeting-data/search";
import { createClient } from "@/lib/supabase/server";

import { ArchiveServer } from "./archive-server";

export const metadata = { title: "Arsip Rapat | YP-MMS" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Arsip Produksi: pencarian terindeks, penyaring, dan halaman dijalankan di basis data (PRD FR-012, §9). Rapat Rahasia hanya muncul bagi yang berhak
 * (RLS pemanggil). Tanpa data contoh: modul yang belum ada dialihkan ke halaman penjelasan oleh getMeetingQueries.
 */
export default async function ArchivePage({ searchParams }: Props) {
  await requireWorkflow();

  const { filters, page } = parseSearch(await searchParams);
  const queries = await getMeetingQueries();
  const found = await searchArchive(filters, page);
  const [meetings, directory] = await Promise.all([queries.listByIds?.(found.ids) ?? Promise.resolve([]), loadMeetingDirectory((await createClient()) as unknown as DirectoryClient)]);

  return (
    <ArchiveServer
      filters={filters}
      page={page}
      total={found.total}
      meetings={meetings}
      matched={found.matched}
      directory={directory.ok ? directory.directory : { units: [], types: [], people: [] }}
    />
  );
}
