import "server-only";

import { createClient } from "@/lib/supabase/server";

export type SearchFilters = {
  q: string;
  org: string;
  type: string;
  classification: string;
  status: string;
  minute: string;
  participant: string;
  from: string;
  to: string;
};

export const EMPTY_SEARCH: SearchFilters = { q: "", org: "", type: "", classification: "", status: "", minute: "", participant: "", from: "", to: "" };
export const PAGE_SIZE = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLASSES = ["umum", "internal", "rahasia"];
const STATUSES = ["dijadwalkan", "berlangsung", "selesai", "dibatalkan"];
const MINUTES = ["tanpa", "draft", "menunggu_review", "revisi", "ditolak", "disetujui"];

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/** Parameter URL -> penyaring yang valid. Nilai tidak dikenal dibuang (tidak pernah dikirim ke basis data). */
export function parseSearch(params: Record<string, string | string[] | undefined>): { filters: SearchFilters; page: number } {
  const q = one(params.q).trim().slice(0, 100);
  const pick = (value: string, ok: (v: string) => boolean) => (ok(value) ? value : "");
  const filters: SearchFilters = {
    q,
    org: pick(one(params.org), (v) => UUID.test(v)),
    type: pick(one(params.type), (v) => /^[a-z0-9_]{1,40}$/.test(v)),
    classification: pick(one(params.class), (v) => CLASSES.includes(v)),
    status: pick(one(params.status), (v) => STATUSES.includes(v)),
    minute: pick(one(params.minute), (v) => MINUTES.includes(v)),
    participant: pick(one(params.participant), (v) => UUID.test(v)),
    from: pick(one(params.from), (v) => DATE.test(v)),
    to: pick(one(params.to), (v) => DATE.test(v)),
  };
  const page = Math.min(Math.max(Number.parseInt(one(params.page), 10) || 1, 1), 10_000);

  return { filters, page };
}

export type SearchPage = { ids: string[]; total: number; matched: Map<string, string | null> };

/** Pencarian terindeks + halaman di basis data (search_meetings). Berjalan dengan sesi pengguna: RLS menentukan barisnya. */
export async function searchArchive(filters: SearchFilters, page: number): Promise<SearchPage> {
  const { data, error } = await (await createClient()).rpc("search_meetings", {
    p_q: filters.q || null,
    p_org: filters.org || null,
    p_type: filters.type || null,
    p_class: filters.classification || null,
    p_status: filters.status || null,
    p_minute: filters.minute || null,
    p_participant: filters.participant || null,
    p_from: filters.from || null,
    p_to: filters.to || null,
    p_archived: true,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  });

  if (error) throw new Error(`Gagal mencari arsip: ${error.code ?? "?"}`);

  const rows = (data ?? []) as { meeting_id: string; total: number | string; matched_in: string | null }[];

  return { ids: rows.map((r) => r.meeting_id), total: rows.length ? Number(rows[0].total) : 0, matched: new Map(rows.map((r) => [r.meeting_id, r.matched_in])) };
}
