/** Tautan "click to chat" WhatsApp (tanpa kredensial): pengguna memilih penerima sendiri di WhatsApp. */
/**
 * Teks undangan yang dibagikan. Tautannya tidak membawa akses apa pun: yang membukanya harus masuk dan memiliki hak lihat rapat itu (database).
 * Hanya rapat Umum yang judul dan lokasinya ikut tertulis; rapat Internal dan Rahasia memakai teks netral supaya isinya tidak keluar lewat pesan.
 */
export function meetingShareText(m: { classification: string; title: string; date: string; startTime: string; location?: string }, appUrl: string): string {
  if (m.classification !== "Umum") return `Undangan rapat: ${m.date} ${m.startTime} WIB. Rincian (perlu masuk dan memiliki akses): ${appUrl}`;

  return `Undangan rapat "${m.title}" — ${m.date} ${m.startTime} WIB${m.location ? `, ${m.location}` : ""}. Rincian: ${appUrl}`;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text.slice(0, 1000))}`;
}
