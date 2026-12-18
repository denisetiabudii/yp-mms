import { createHash } from "node:crypto";

/**
 * Pemeriksaan kata sandi yang pernah bocor (Have I Been Pwned, gratis, tanpa kunci). Hanya 5 karakter pertama dari hash SHA-1 yang dikirim
 * (k-anonymity): kata sandi dan akun tidak pernah meninggalkan server. Gagal-buka: bila layanannya tidak terjangkau, hasilnya `null`
 * dan kata sandi tidak ditolak, supaya gangguan layanan luar tidak mengunci pengguna.
 */
export async function isPwnedPassword(password: string, fetcher: typeof fetch = fetch): Promise<boolean | null> {
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);

  try {
    const res = await fetcher(`https://api.pwnedpasswords.com/range/${prefix}`, { headers: { "Add-Padding": "true" }, signal: AbortSignal.timeout(2500), cache: "no-store" });

    if (!res.ok) return null;

    return (await res.text()).split(/\r?\n/).some((line) => {
      const [h, count] = line.split(":");

      return h?.trim() === suffix && Number(count) > 0;
    });
  } catch {
    return null;
  }
}

export const PWNED_MESSAGE = "Kata sandi ini pernah bocor di internet. Pilih kata sandi lain yang belum pernah dipakai di tempat lain.";
