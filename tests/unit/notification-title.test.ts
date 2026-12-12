import { describe, expect, it } from "vitest";

import { busyMessage } from "@/lib/busy-label";
import { notificationTitle } from "@/lib/notifications";

describe("notification titles follow the message, not only the stored kind", () => {
  it.each([
    ["undangan", 'Anda diundang ke rapat "A" pada 2026-12-10.', "Undangan rapat"],
    ["undangan", 'Anda diberi akses ke rapat "A".', "Akses rapat diberikan"],
    ["undangan", 'Anda diberi akses edit ke rapat "A".', "Akses edit rapat diberikan"],
    ["undangan", 'Anda ditetapkan sebagai penanggung jawab utama rapat "A".', "Anda menjadi penanggung jawab utama"],
    ["undangan", 'Anda ditetapkan sebagai notulis rapat "A".', "Anda ditetapkan sebagai notulis"],
    ["permintaan", "Ada permintaan akses sementara yang menunggu keputusan Anda.", "Permintaan akses sementara"],
    ["permintaan", "Penanggung jawab utama Budi dinonaktifkan. 2 rapat perlu koordinasi agar aksesnya tidak hilang: A, B.", "Rapat perlu koordinasi akses"],
    ["permintaan", 'Ada permintaan persetujuan yang menunggu keputusan Anda: Ubah node organisasi "A" menjadi "B"', "Permintaan persetujuan menunggu Anda"],
    ["permintaan", "Permintaan persetujuan disetujui (berlaku 30 menit): Ubah node organisasi A", "Permintaan persetujuan disetujui"],
    ["permintaan", "Permintaan persetujuan ditolak: Ubah node organisasi A", "Permintaan persetujuan ditolak"],
    ["permintaan", "Anda ditunjuk sebagai wakil penyetuju perubahan administrasi di Unit A (menu Persetujuan Admin).", "Anda menjadi wakil penyetuju unit"],
    ["permintaan", "Penunjukan Anda sebagai wakil penyetuju di Unit A dicabut.", "Penunjukan wakil penyetuju dicabut"],
  ] as const)("%s: %s", (kind, message, title) => {
    expect(notificationTitle(kind, message)).toBe(title);
  });

  it("reads a confirmation button by its verb", () => {
    expect(busyMessage("Ya, alihkan")).toBe("Mengalihkan… mohon tunggu sampai selesai");
  });
});
