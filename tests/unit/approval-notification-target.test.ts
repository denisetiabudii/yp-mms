import { describe, expect, it } from "vitest";

import { buildNotificationFeed, forSharedReader, type StoredNotificationRow } from "@/lib/notification-data/model";

const row = (id: string, message: string): StoredNotificationRow => ({ id, kind: "permintaan", entity_type: "akses", meeting_id: null, message, created_at: "2026-12-13T08:00:00+07:00", read_at: null });
const hrefs = (messages: string[]) => {
  const feed = buildNotificationFeed("u", messages.map((m, i) => row(String(i), m)), [], [], "2026-12-13");

  return { feed, byId: Object.fromEntries(feed.items.map((n) => [n.id, n.href])) };
};

describe("approval notifications open the approvals page", () => {
  it("requests, decisions, and deputy designations go to Persetujuan Admin; a revocation and other access notices stay on the dashboard", () => {
    const { feed, byId } = hrefs([
      'Ada permintaan persetujuan yang menunggu keputusan Anda: Ubah node organisasi "A"',
      "Permintaan persetujuan disetujui (berlaku 30 menit): Ubah node A",
      "Permintaan persetujuan ditolak: Ubah node A",
      "Anda ditunjuk sebagai wakil penyetuju perubahan administrasi di Unit A (menu Persetujuan Admin).",
      "Penunjukan Anda sebagai wakil penyetuju di Unit A dicabut.",
      "Penyerahan draf Anda diterima oleh pengelola rapat.",
    ]);

    expect([byId["0"], byId["1"], byId["2"], byId["3"]]).toEqual(Array(4).fill("/persetujuan-admin"));
    expect([byId["4"], byId["5"]]).toEqual(["/dashboard", "/dashboard"]);
    expect(feed.targets["/persetujuan-admin"]).toMatchObject({ ok: true, typeLabel: "Persetujuan" });
    // A Super Admin's feed keeps the approvals page (only dashboard and meeting links are redirected for them).
    expect(forSharedReader(feed).targets["/persetujuan-admin"]).toMatchObject({ href: "/persetujuan-admin" });
  });
});

describe("notifikasi lama tanpa tombol tersimpan", () => {
  it("permintaan persetujuan tentang personel diarahkan ke Persetujuan, bukan halaman khusus admin", () => {
    const row: StoredNotificationRow = { id: "n1", kind: "permintaan", entity_type: "akses", meeting_id: null, message: "Ada permintaan persetujuan yang menunggu keputusan Anda: Kebutuhan personel: Manager untuk Unit B", created_at: "2026-12-13T10:00:00+07:00", read_at: null };

    expect(buildNotificationFeed("u1", [row], [], [], "2026-12-13").items[0].links).toEqual([{ label: "Buka Persetujuan", href: "/persetujuan-admin" }]);
  });
});
