/**
 * Fokus ke isian yang salah (logika bersama formulir Demo dan Produksi).
 * Urutan mengikuti urutan logis formulir, bukan urutan galat ditemukan. Bagian yang tertutup (<details>) dibuka lebih dulu,
 * lalu isian digulir ke tengah layar dan difokuskan. Mengembalikan false bila elemennya tidak ada.
 */

/** Kunci galat pertama menurut `order`; kunci di luar urutan tidak pernah dipilih. */
export function firstInvalid<K extends string>(order: readonly K[], errors: Partial<Record<K, string | undefined>>): K | null {
  for (const key of order) if (errors[key]) return key;

  return null;
}

export function focusField(id: string, root: Document = document): boolean {
  const element = root.getElementById(id);

  if (!element) return false;

  // Buka bagian yang tertutup agar isian dapat difokuskan.
  for (let node: Element | null = element.parentElement; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement && !node.open) node.open = true;
  }

  element.scrollIntoView({ block: "center", behavior: "smooth" });
  (element as HTMLElement).focus({ preventScroll: true });

  return true;
}

/**
 * Pesan galat dari server/basis data → isian yang dimaksud. Pesan yang tidak dikenal mengembalikan null (ditampilkan sebagai
 * pesan umum, bukan ditempelkan pada isian yang salah).
 */
export function meetingErrorField(message: string): "title" | "unitId" | "date" | "startTime" | "endTime" | "location" | "link" | "leader" | "notetaker" | "moderator" | "participants" | "agenda" | "reason" | "purpose" | "typeId" | null {
  const m = message.toLowerCase();
  const rules: [RegExp, ReturnType<typeof meetingErrorField>][] = [
    [/^alasan perubahan|^alasan wajib/, "reason"],
    [/^judul/, "title"],
    [/^tujuan/, "purpose"],
    [/^jenis rapat/, "typeId"],
    [/unit\/departemen|^pilih unit|bukan grup|unit penyelenggara/, "unitId"],
    [/^waktu selesai/, "endTime"],
    [/^waktu rapat|^waktu mulai|^tanggal/, "startTime"],
    [/^lokasi/, "location"],
    [/^tautan/, "link"],
    [/^pimpinan rapat/, "leader"],
    [/^notulis/, "notetaker"],
    [/^moderator/, "moderator"],
    [/topik agenda|durasi agenda|pemilik agenda|minimal satu agenda|^agenda/, "agenda"],
    [/^peserta|^daftar peserta|super admin tidak dapat dilibatkan|data peserta/, "participants"],
  ];

  for (const [re, field] of rules) if (re.test(m)) return field;

  return null;
}
