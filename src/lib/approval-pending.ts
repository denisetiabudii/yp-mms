/**
 * Pesan "perubahan menunggu persetujuan": permintaan sudah tercatat, jadi ini BUKAN kegagalan. Teksnya dibuat di lib/admin-rpc.ts (Produksi) dan Mode Demo;
 * semua tampilan mengenalinya lewat isAwaitingApproval() agar berjudul "Menunggu persetujuan".
 */
export const APPROVAL_ASKED =
  "Perubahan ini perlu persetujuan pihak berwenang. Permintaan sudah diajukan; setelah disetujui (lihat Persetujuan Administrasi), ulangi perubahan ini dalam 30 menit.";
export const APPROVAL_STILL_PENDING =
  "Perubahan ini sudah diajukan dan masih menunggu persetujuan pihak berwenang (lihat Persetujuan Administrasi). Setelah disetujui, ulangi perubahan ini dalam 30 menit.";

export const isAwaitingApproval = (message: string) => /Permintaan (sudah )?diajukan;|masih menunggu persetujuan/.test(message);

/** "Akun X tidak dihapus. …" menjadi "Akun X belum dihapus. …": tindakannya masih dapat dilakukan setelah disetujui. */
export const awaitingText = (message: string) => message.replace(/^([^.]*) tidak (di\w+)\./, "$1 belum $2.");
