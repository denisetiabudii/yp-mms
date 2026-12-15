/** Sapaan menurut jam (murni). Jam 0-23 menurut perangkat pengguna. */
export function greetingFor(hour: number): { text: string; note: string; icon: "pagi" | "siang" | "sore" | "malam" } {
  if (hour >= 4 && hour < 11) return { text: "Selamat pagi", note: "Semoga harinya lancar. Ini yang perlu diperhatikan hari ini.", icon: "pagi" };
  if (hour >= 11 && hour < 15) return { text: "Selamat siang", note: "Jangan lupa istirahat. Berikut yang masih menunggu.", icon: "siang" };
  if (hour >= 15 && hour < 19) return { text: "Selamat sore", note: "Cek yang belum beres sebelum hari selesai.", icon: "sore" };

  return { text: "Selamat malam", note: "Terima kasih atas kerja hari ini. Ini yang bisa dilanjutkan besok.", icon: "malam" };
}

/** Akun yang dibuat dalam tiga hari terakhir disapa sebagai pengguna baru. */
export const isNewAccount = (createdAt: string | null | undefined, now = Date.now()) => !!createdAt && now - Date.parse(createdAt) < 3 * 24 * 60 * 60 * 1000;

export const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] || fullName;
