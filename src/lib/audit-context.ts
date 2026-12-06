import "server-only";

import { headers } from "next/headers";
import { cache } from "react";

import { createAdminClient } from "@/lib/supabase/admin";
import { buildRequestContext, signRequestContext } from "@/lib/audit-context-core";

/**
 * Header `x-yp-context` untuk klien Supabase milik server: perangkat, peramban, dan lokasi perkiraan dari permintaan peramban,
 * ditandatangani dengan kunci yang hanya diketahui basis data dan server ini. Basis data mengabaikan konteks tanpa tanda tangan
 * sah, sehingga pengguna tidak dapat memalsukannya dengan memanggil API langsung.
 *
 * Gagal tertutup: tanpa kunci (migrasi belum diterapkan, kunci rahasia belum diatur) tidak ada header dan audit tetap tercatat
 * tanpa konteks, tidak pernah dengan konteks yang tidak diverifikasi.
 */
let secret: { value: string | null; at: number } | null = null;
const SECRET_TTL_MS = 5 * 60_000;

async function signingKey(): Promise<string | null> {
  if (secret && Date.now() - secret.at < SECRET_TTL_MS) return secret.value;

  let value: string | null = null;

  try {
    const admin = createAdminClient();
    const { data, error } = admin ? await admin.rpc("audit_context_secret") : { data: null, error: null };

    value = !error && typeof data === "string" && data.length >= 32 ? data : null;
  } catch {
    value = null;
  }

  secret = { value, at: Date.now() };

  return value;
}

/** Per permintaan: dihitung sekali walau klien Supabase dibuat berkali-kali. */
export const getAuditContextHeader = cache(async (): Promise<string | null> => {
  try {
    const key = await signingKey();

    if (!key) return null;

    const incoming = await headers();
    // Header geolokasi hanya dipercaya di platform yang menimpanya di tepi jaringan (Vercel menyetel VERCEL=1).
    const context = buildRequestContext((name) => incoming.get(name), process.env.VERCEL === "1");

    return signRequestContext(context, key);
  } catch {
    return null;
  }
});
