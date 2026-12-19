/**
 * Peran pengguna pada satu tindak lanjut (produksi). Satu sumber untuk lencana di daftar dan kotak peran di halaman detail.
 * Hanya petunjuk tampilan: hak sebenarnya ditegakkan database (can_manage_action, action_progress, action_verify, …).
 */
export type ActionRole = "pic" | "verifikator" | "pengelola" | "pendukung" | "pembuat";

/** Urutan menunjukkan peran yang paling menentukan lebih dulu. */
const ORDER: readonly ActionRole[] = ["pic", "verifikator", "pengelola", "pendukung", "pembuat"];

export type RoleFacts = { isPic: boolean; isVerifier: boolean; isManager: boolean; isSupporter: boolean; isCreator: boolean };

export function actionRoles(facts: RoleFacts): ActionRole[] {
  const has: Record<ActionRole, boolean> = { pic: facts.isPic, verifikator: facts.isVerifier, pengelola: facts.isManager, pendukung: facts.isSupporter, pembuat: facts.isCreator };

  return ORDER.filter((role) => has[role]);
}

export const ACTION_ROLE_LABEL: Record<ActionRole, string> = {
  pic: "PIC",
  verifikator: "Verifikator",
  pengelola: "Pengelola",
  pendukung: "Pendukung",
  pembuat: "Pembuat",
};

/** Satu kalimat per peran: apa yang boleh dilakukan. */
export const ACTION_ROLE_CAN: Record<ActionRole, string> = {
  pic: "memperbarui progres dan mengajukan selesai ke verifikator",
  verifikator: "memeriksa lalu menyetujui selesai atau meminta perbaikan (bukan untuk tugas yang PIC-nya Anda sendiri); juga mengubah batas waktu atau PIC dan membatalkan",
  pengelola: "memperbarui progres, mengubah batas waktu atau PIC, dan membatalkan; menyetujui selesai hanya bila Anda juga verifikatornya",
  pendukung: "melihat dan membantu PIC; tidak mengubah data",
  pembuat: "melihat tindak lanjut yang Anda buat; mengubah hanya bila Anda juga PIC, verifikator, atau pengelola",
};

/** Lencana di daftar: peran yang paling menentukan, atau "Hanya lihat". */
export function badgeFor(roles: readonly ActionRole[]): { label: string; viewOnly: boolean } {
  return roles.length > 0 ? { label: ACTION_ROLE_LABEL[roles[0]], viewOnly: false } : { label: "Hanya lihat", viewOnly: true };
}

export type ActionState = "Belum dimulai" | "Berjalan" | "Menunggu verifikasi" | "Selesai" | "Dibatalkan" | string;

/**
 * Apa yang bisa dilakukan pengguna SEKARANG pada tindak lanjut ini dan, bila tidak bisa, siapa yang melakukannya.
 * `canUpdate`, `canVerify`, `canManage` berasal dari hak sebenarnya (sudah memperhitungkan status).
 */
export function nextStep(input: { status: ActionState; isPic?: boolean; canUpdate: boolean; canVerify: boolean; canManage: boolean; pic: string; verifier: string }): string {
  const { status } = input;

  if (status === "Selesai") return "Tindak lanjut sudah selesai diverifikasi. Hanya bisa dilihat.";
  if (status === "Dibatalkan") return "Tindak lanjut dibatalkan. Hanya bisa dilihat.";
  if (status === "Menunggu verifikasi") return input.canVerify ? "Giliran Anda: periksa lalu verifikasi di panel Verifikasi." : `Menunggu verifikasi dari ${input.verifier}. Belum ada yang perlu Anda lakukan.`;
  // Giliran PIC. Pengelola atau verifikator boleh memperbarui atas nama PIC, tetapi itu bukan giliran mereka.
  if (input.canUpdate && input.isPic !== false) return "Giliran Anda: perbarui progres di bagian Perbarui Progres.";
  if (input.canUpdate) return `Menunggu ${input.pic} memperbarui progres. Anda juga boleh memperbaruinya atas nama PIC di bagian Perbarui Progres.${input.canManage ? " Penugasan dapat diubah di panel Ubah Penugasan." : ""}`;

  return `Menunggu ${input.pic} memperbarui progres.${input.canManage ? " Anda dapat mengubah batas waktu atau PIC, atau membatalkan, di panel Ubah Penugasan." : ""}`;
}
