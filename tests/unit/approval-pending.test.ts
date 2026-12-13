import { describe, expect, it } from "vitest";

import { APPROVAL_ASKED, APPROVAL_STILL_PENDING, awaitingText, isAwaitingApproval } from "@/lib/approval-pending";

describe("pesan menunggu persetujuan", () => {
  it("mengenali permintaan yang baru diajukan maupun yang masih menunggu, termasuk dengan awalan tindakan", () => {
    for (const message of [APPROVAL_ASKED, APPROVAL_STILL_PENDING, `Akun Budi tidak dihapus. ${APPROVAL_ASKED}`, "Perubahan hak akses perlu persetujuan pihak berwenang. Permintaan diajukan; setelah disetujui, ulangi."]) {
      expect(isAwaitingApproval(message), message).toBe(true);
    }
  });

  it("kegagalan biasa tetap dianggap gagal", () => {
    for (const message of ["Anda tidak berwenang melakukan ini.", "Perubahan ini perlu persetujuan pihak berwenang.", "Selesaikan atau serahkan dulu: 3 tindak lanjut sebagai PIC."]) {
      expect(isAwaitingApproval(message), message).toBe(false);
    }
  });

  it("menyebut tindakannya 'belum', bukan 'tidak'", () => {
    expect(awaitingText(`Peran Budi tidak diubah. ${APPROVAL_ASKED}`)).toBe(`Peran Budi belum diubah. ${APPROVAL_ASKED}`);
    expect(awaitingText(APPROVAL_ASKED)).toBe(APPROVAL_ASKED);
  });
});
