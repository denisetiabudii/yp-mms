import "server-only";

import { createClient as createServiceClient } from "@supabase/supabase-js";

import { inspectContent } from "./inspect";
import { contentTypeFor, extensionOf, QUARANTINE_BUCKET } from "./model";

export type Verification = { ok: true } | { ok: false; reason: string };

/**
 * Karantina lampiran (migrasi 20270101000000): berkas baru berada di bucket yang tidak dapat dibaca siapa pun. Server mengambilnya
 * dengan kunci layanan, memeriksa isinya, lalu memindahkan HANYA yang lulus ke bucket utama; yang ditolak dihapus. Pemanggil
 * WAJIB sudah memastikan pengguna boleh menambah lampiran pada sasaran path itu.
 * Sebelum migrasi diterapkan bucket karantina belum ada: berkas diperiksa di bucket utama.
 */
export async function verifyUploadedFile(path: string, name: string): Promise<Verification> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) return { ok: false, reason: "Pemeriksaan berkas belum dikonfigurasi di server. Hubungi administrator." };

  const service = createServiceClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // Berkas yang sudah terdaftar tidak diperiksa ulang dan tidak pernah dihapus lewat jalur ini.
  const registered = await service.from("attachments").select("id").eq("storage_path", path).limit(1);

  if (registered.data?.length) return { ok: false, reason: "Berkas ini sudah terdaftar." };

  let bucket = QUARANTINE_BUCKET;
  let file = await service.storage.from(bucket).download(path);

  if (file.error || !file.data) {
    bucket = "attachments";
    file = await service.storage.from(bucket).download(path);
  }

  if (file.error || !file.data) return { ok: false, reason: "Berkas belum ditemukan di penyimpanan. Coba unggah ulang." };

  const sameName = extensionOf(path) === extensionOf(name);
  const content = new Uint8Array(await file.data.arrayBuffer());
  const verdict = inspectContent(extensionOf(name), content);

  if (!verdict.ok || !sameName) {
    await service.storage.from(bucket).remove([path]);

    return { ok: false, reason: verdict.ok ? "Nama berkas tidak sesuai dengan berkas yang diunggah." : verdict.reason };
  }

  if (bucket === QUARANTINE_BUCKET) {
    // Disalin dengan jenis isi yang ditetapkan server (bukan kiriman peramban), lalu dihapus dari karantina.
    const stored = await service.storage.from("attachments").upload(path, content, { contentType: contentTypeFor(name), upsert: false });

    if (stored.error) return { ok: false, reason: "Berkas lulus pemeriksaan tetapi belum dapat disimpan. Coba lagi." };

    await service.storage.from(bucket).remove([path]);
  }

  return { ok: true };
}
