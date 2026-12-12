import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

type DbErr = { code?: string; message?: string; details?: string };
type RpcResult = { data: unknown; error: DbErr | null };

/**
 * Memanggil fungsi administrasi yang mengubah hak akses. Semua perubahan hak akses oleh Super Admin wajib persetujuan pihak berwenang (migrasi
 * 20270109000000). Bila belum ada persetujuan, fungsi menolak dengan kode YP403 dan menyebut tindakan beserta argumennya; di sini permintaan persetujuan
 * yang tepat DIAJUKAN OTOMATIS, lalu pengguna diberi tahu untuk mengulang perubahan setelah disetujui (berlaku 30 menit, sekali pakai).
 */
/** Bila galat adalah permintaan persetujuan (YP403), ajukan permintaan yang tepat otomatis; selain itu kembalikan hasil asal. */
async function askApproval<T extends { data: unknown; error: DbErr | null }>(supabase: SupabaseClient, first: T): Promise<T | { data: null; error: DbErr }> {
  if (first.error?.code !== "YP403") return first;

  let need: { action: string; args: Record<string, unknown> } | null = null;

  try {
    need = JSON.parse(first.error.details ?? "") as { action: string; args: Record<string, unknown> };
  } catch {
    return first;
  }

  if (!need?.action) return first;

  const asked = await supabase.rpc("admin_request_approval", {
    p_action: need.action,
    p_args: need.args,
    p_reason: "Diajukan otomatis dari aplikasi; alasan dapat dilengkapi lewat Persetujuan Administrasi.",
  });

  if (asked.error && asked.error.code !== "23505") return first;

  return {
    data: null,
    error: {
      code: "YP403",
      message: asked.error
        ? "Perubahan ini sudah diajukan dan masih menunggu persetujuan pihak berwenang (lihat Persetujuan Administrasi). Setelah disetujui, ulangi perubahan ini dalam 30 menit."
        : "Perubahan ini perlu persetujuan pihak berwenang. Permintaan sudah diajukan; setelah disetujui (lihat Persetujuan Administrasi), ulangi perubahan ini dalam 30 menit.",
    },
  };
}

export async function rpcGated(supabase: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  return askApproval(supabase, (await supabase.rpc(fn, args)) as RpcResult);
}

/** Sama dengan rpcGated, untuk penulisan LANGSUNG ke tabel yang digerbang pemicu (organisasi dan master jabatan; migrasi 20270118000000). */
export async function writeGated<T extends { data: unknown; error: DbErr | null }>(supabase: SupabaseClient, run: () => PromiseLike<T>): Promise<T | { data: null; error: DbErr }> {
  return askApproval(supabase, await run());
}
