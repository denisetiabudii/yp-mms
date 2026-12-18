import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { isPwnedPassword } from "@/lib/auth/pwned";

const suffixOf = (p: string) => createHash("sha1").update(p).digest("hex").toUpperCase().slice(5);

describe("pemeriksaan kata sandi bocor", () => {
  it("hanya mengirim 5 karakter pertama hash dan mengenali kata sandi yang bocor", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toMatch(/^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/);

      return new Response(`0000000000000000000000000000000000A:0\r\n${suffixOf("Password123")}:48151\r\n`);
    }) as unknown as typeof fetch;

    expect(await isPwnedPassword("Password123", fetcher)).toBe(true);
    expect(await isPwnedPassword("sandi-unik-yang-aman-7391", fetcher)).toBe(false);
  });

  it("baris padding berjumlah nol tidak dianggap bocor", async () => {
    const fetcher = (async () => new Response(`${suffixOf("kata-sandi-aman-482")}:0\r\n`)) as unknown as typeof fetch;

    expect(await isPwnedPassword("kata-sandi-aman-482", fetcher)).toBe(false);
  });

  it("gagal-buka: layanan mati atau galat tidak menolak kata sandi", async () => {
    expect(await isPwnedPassword("apa-saja-123", (async () => { throw new Error("jaringan"); }) as unknown as typeof fetch)).toBeNull();
    expect(await isPwnedPassword("apa-saja-123", (async () => new Response("", { status: 503 })) as unknown as typeof fetch)).toBeNull();
  });
});
