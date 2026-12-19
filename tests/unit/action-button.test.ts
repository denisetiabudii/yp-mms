import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ActionButton } from "@/components/ui/action-button";
import { nextActionState } from "@/components/ui/action-button-state";

describe("tombol aksi berubah bentuk: keadaan", () => {
  it("awal, memuat, selesai, lalu kembali", () => {
    const loading = nextActionState("idle", { type: "start" });
    const success = nextActionState(loading, { type: "finish", ok: true });

    expect(loading).toBe("loading");
    expect(success).toBe("success");
    expect(nextActionState(success, { type: "reset" })).toBe("idle");
  });

  it("gagal kembali ke tombol awal, bukan hijau", () => {
    expect(nextActionState("loading", { type: "finish", ok: false })).toBe("idle");
  });

  it("klik saat memuat atau sudah selesai diabaikan, sehingga aksi tidak terkirim dua kali", () => {
    expect(nextActionState("loading", { type: "start" })).toBe("loading");
    expect(nextActionState("success", { type: "start" })).toBe("success");
  });

  it("peristiwa di luar urutan tidak mengubah keadaan", () => {
    expect(nextActionState("idle", { type: "finish", ok: true })).toBe("idle");
    expect(nextActionState("idle", { type: "reset" })).toBe("idle");
    expect(nextActionState("loading", { type: "reset" })).toBe("loading");
  });
});

describe("tombol aksi berubah bentuk: tampilan awal", () => {
  const html = renderToStaticMarkup(createElement(ActionButton as ComponentType<Record<string, unknown>>, { onAction: () => undefined, variant: "create", className: "h-8 px-3" }, "Simpan kehadiran"));

  it("memuat tombol dengan warna varian dan label, tanpa lingkaran atau tanda selesai", () => {
    expect(html).toContain("Simpan kehadiran");
    expect(html).toContain("btn-create");
    expect(html).not.toContain("animate-spin");
    expect(html).not.toContain("btn-success");
  });

  it("menyediakan wilayah pengumuman untuk pembaca layar dan jenis tombol bukan pengirim formulir", () => {
    expect(html).toContain('role="status"');
    expect(html).toContain('type="button"');
    expect(html).toContain('data-state="idle"');
  });
});
