"use server";

import type { SearchResult } from "@/lib/search/types";
import { createClient } from "@/lib/supabase/server";

const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 100;
const MAX_RESULTS = 5;

/** Maps meeting_status enum values to the labels shown to users. */
const STATUS_LABELS: Record<string, string> = {
  dijadwalkan: "Dijadwalkan",
  berlangsung: "Berlangsung",
  selesai: "Selesai",
  dibatalkan: "Dibatalkan",
};

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
}

/**
 * Header search over meetings.
 *
 * - Runs with the caller's session, so RLS applies: public.meetings is filtered by
 *   can_view_meeting(), and a "rahasia" meeting never appears for someone who may not open it.
 *   That is verified at database level in tests/db/meetings-rls.test.ts.
 * - Authorization comes from the session and the database, NEVER from arguments sent by the
 *   client. This function intentionally accepts only `query`; do not add role or unit parameters.
 * - Input is untrusted: control characters are stripped, the length is capped and LIKE
 *   wildcards are escaped. No .or() filter is built from user input.
 *
 * Scope note: this searches meeting titles. Searching minutes content arrives with the minutes
 * tables (Phase 3) and database-backed search (Phase 5).
 */
export async function searchMinutesAction(query: string): Promise<SearchResult[]> {
  if (typeof query !== "string") return [];

  const q = query
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY_LENGTH);

  if (q.length < MIN_QUERY_LENGTH) return [];

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return [];

  // Escape \, % and _ so they are read as plain text, not as wildcards.
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;

  const { data, error } = await supabase
    .from("meetings")
    .select("id, title, starts_at, status")
    .is("deleted_at", null)
    .ilike("title", pattern)
    .order("starts_at", { ascending: false })
    .limit(MAX_RESULTS);

  if (error) {
    console.error("[search-meetings] gagal mencari:", error.code ?? error.message);
    // Thrown so the header shows "Pencarian gagal" rather than a misleading "no results".
    throw new Error("Pencarian gagal");
  }

  return (data ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    date: formatDate(String(row.starts_at)),
    status: STATUS_LABELS[String(row.status)] ?? String(row.status),
    href: `/meetings/${row.id}`,
  }));
}
