"use server";

import { revalidatePath } from "next/cache";

import type { Candidate } from "@/components/settings/transfer-board";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { rpcGated } from "@/lib/admin-rpc";
import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

const fail = (error: string): SettingsResult => ({ ok: false, error });

function mapError(error: { code?: string; message?: string }): string {
  if (error.code === "YP403") return error.message || "Perubahan ini perlu persetujuan pihak berwenang. Lihat Persetujuan Administrasi.";
  if (error.code === "42501") return "Anda tidak berwenang melakukan ini.";
  if (error.code === "22023" || error.code === "P0002") return error.message || "Data tidak valid.";

  console.error("[mutasi] gagal:", error.code ?? "tanpa kode");

  return "Belum berhasil. Coba lagi.";
}

async function call(fn: string, args: Record<string, unknown>): Promise<SettingsResult> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return fail("Anda tidak berwenang melakukan ini.");

  const { error } = await rpcGated(await createClient(), fn, args);

  if (error) return fail(mapError(error));

  revalidatePath("/mutasi-personel");
  revalidatePath("/users");

  return { ok: true };
}

const ids = (...values: string[]) => values.every((v) => UUID_PATTERN.test(v));

export async function openTransferAction(destId: string, positionId: string, note: string): Promise<SettingsResult> {
  if (!ids(destId, positionId)) return fail("Data tidak valid.");

  return call("transfer_open", { p_dest: destId, p_position: positionId, p_note: note });
}

export async function nominateTransferAction(transferId: string, userId: string, sourceId: string, note: string): Promise<SettingsResult> {
  if (!ids(transferId, userId, sourceId)) return fail("Data tidak valid.");

  return call("transfer_nominate", { p_transfer: transferId, p_user: userId, p_source: sourceId, p_note: note });
}

export async function decideTransferSourceAction(transferId: string, accept: boolean, note: string): Promise<SettingsResult> {
  if (!ids(transferId) || typeof accept !== "boolean") return fail("Data tidak valid.");

  return call("transfer_source_decide", { p_transfer: transferId, p_accept: accept, p_note: note });
}

export async function executeTransferAction(transferId: string): Promise<SettingsResult> {
  if (!ids(transferId)) return fail("Data tidak valid.");

  return call("transfer_execute", { p_transfer: transferId });
}

export async function cancelTransferAction(transferId: string): Promise<SettingsResult> {
  if (!ids(transferId)) return fail("Data tidak valid.");

  return call("transfer_cancel", { p_transfer: transferId });
}

/** Calon dari sebuah unit sumber (hanya Super Admin Grup; fungsi database memeriksa). */
export async function loadTransferCandidatesAction(sourceId: string): Promise<Candidate[]> {
  if (!ids(sourceId)) return [];

  const { data } = await (await createClient()).rpc("transfer_candidates", { p_source: sourceId });

  return ((data ?? []) as { id: string; full_name: string; position_label: string | null }[]).map((c) => ({ id: c.id, name: c.full_name, label: c.position_label ?? "—" }));
}
