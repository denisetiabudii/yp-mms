import "server-only";

import { cache } from "react";

import { ACTION_SELECT, type ActionRow } from "@/lib/action-data/model";
import { classifyDirectoryError } from "@/lib/meeting-data/directory";
import { createClient } from "@/lib/supabase/server";

export type PersonRow = { id: string; full_name: string; position_label: string | null };

/** Tugas yang boleh dilihat pengguna (RLS). `null` = modul tindak lanjut belum diterapkan di database. */
export const loadActionRows = cache(async (): Promise<ActionRow[] | null> => {
  const supabase = await createClient();
  const found = await supabase.from("action_items").select(ACTION_SELECT).order("deadline_at", { ascending: true });

  if (found.error) {
    if (classifyDirectoryError(found.error) === "not_enabled") return null;
    throw new Error(`Gagal membaca tindak lanjut: ${found.error.code ?? "?"}`);
  }

  return (found.data ?? []) as unknown as ActionRow[];
});

/** Nama pada tugas dan catatan yang boleh dilihat. */
export const loadActionPeople = cache(async (): Promise<PersonRow[]> => {
  const supabase = await createClient();
  const found = await supabase.rpc("action_visible_people");

  return found.error ? [] : ((found.data ?? []) as PersonRow[]);
});

/** Daftar pilihan orang untuk formulir; `null` = pengguna tidak berwenang (database menolak) atau modul belum ada. */
export const loadSelectablePeople = cache(async (): Promise<PersonRow[] | null> => {
  const supabase = await createClient();
  const found = await supabase.rpc("action_people");

  return found.error ? null : ((found.data ?? []) as PersonRow[]);
});
