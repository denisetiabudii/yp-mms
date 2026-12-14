/**
 * Keterangan "sedang diproses" yang relevan dengan tombol yang ditekan, diambil dari tulisan tombolnya
 * (mis. "Simpan nama" -> "Menyimpan nama…"). Satu tempat, berlaku untuk semua aksi; tombol dapat menimpanya
 * dengan atribut data-busy-label.
 */

const VERBS: Record<string, string> = {
  simpan: "Menyimpan", kirim: "Mengirim", tambah: "Menambahkan", tambahkan: "Menambahkan", hapus: "Menghapus", setujui: "Menyetujui",
  tolak: "Menolak", batalkan: "Membatalkan", aktifkan: "Mengaktifkan", nonaktifkan: "Menonaktifkan", ubah: "Mengubah",
  buat: "Membuat", undang: "Mengundang", unggah: "Mengunggah", mulai: "Memulai", selesaikan: "Menyelesaikan", selesai: "Menyelesaikan",
  ajukan: "Mengajukan", publikasikan: "Mempublikasikan", tandai: "Menandai", alihkan: "Mengalihkan",
  keluar: "Keluar", masuk: "Masuk", verifikasi: "Memverifikasi", tinjau: "Meninjau", kembalikan: "Mengembalikan", ekspor: "Mengekspor",
  cabut: "Mencabut", jadikan: "Menjadikan", unduh: "Mengunduh", terima: "Menerima", beri: "Memberi", berikan: "Memberikan", tetapkan: "Menetapkan", kunci: "Mengunci", buka: "Membuka",
};

export function busyMessage(label: string | null | undefined): string {
  // Tombol konfirmasi ("Ya, alihkan") dibaca dari kata kerjanya.
  const text = (label ?? "").replace(/\s+/g, " ").trim().replace(/[….]+$/, "").replace(/^ya,\s*/i, "");

  if (!text || text.length > 60) return "Memproses permintaan Anda… mohon tunggu sampai selesai";

  const [first, ...rest] = text.split(" ");
  const verb = VERBS[first.toLowerCase()];
  const phrase = verb ? [verb, ...rest].join(" ") : `Memproses “${text}”`;

  return `${phrase}… mohon tunggu sampai selesai`;
}

/** Tulisan tombol yang diklik: data-busy-label bila ada, selain itu aria-label atau teksnya. */
export function labelOfControl(control: Element | null): string | null {
  const node = control?.closest("button, [role='button'], input[type='submit'], a[data-busy-label]") as HTMLElement | null;

  if (!node) return null;

  return node.dataset.busyLabel ?? node.getAttribute("aria-label") ?? (node instanceof HTMLInputElement ? node.value : node.textContent);
}

/** Jenis aksi menentukan animasi tombol selama menunggu: kirim meluncur, hapus bergoyang, simpan berdenyut, dan seterusnya. */
export type ActionKind = "simpan" | "kirim" | "hapus" | "tambah" | "setuju" | "tolak" | "unggah" | "unduh" | "masuk" | "keluar" | "proses";

const KINDS: [ActionKind, string[]][] = [
  ["simpan", ["simpan", "ubah", "tetapkan", "selaraskan"]],
  ["kirim", ["kirim", "ajukan", "bagikan", "publikasikan", "alihkan", "tanya", "serahkan", "minta"]],
  ["hapus", ["hapus", "cabut", "buang"]],
  ["tambah", ["tambah", "tambahkan", "buat", "undang", "tunjuk", "jadikan", "beri", "berikan", "siapkan"]],
  ["setuju", ["setujui", "aktifkan", "verifikasi", "selesai", "selesaikan", "terima", "tandai", "mengerti", "mulai", "laksanakan"]],
  ["tolak", ["tolak", "batalkan", "nonaktifkan", "matikan", "kembalikan"]],
  ["unggah", ["unggah", "pilih"]],
  ["unduh", ["unduh", "ekspor", "cetak"]],
  ["masuk", ["masuk", "cari", "buka", "lihat", "tinjau"]],
  ["keluar", ["keluar", "keluarkan"]],
];

export function actionKind(label: string | null | undefined): ActionKind {
  const first = (label ?? "").replace(/\s+/g, " ").trim().replace(/^ya,\s*/i, "").split(" ")[0].toLowerCase().replace(/[^a-z]/g, "");

  return KINDS.find(([, verbs]) => verbs.includes(first))?.[0] ?? "proses";
}
