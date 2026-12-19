/** Tiga keadaan tombol aksi: awal, memuat (lingkaran), dan selesai (hijau). Fungsi murni supaya mudah diuji. */
export type ActionState = "idle" | "loading" | "success";

export type ActionEvent = { type: "start" } | { type: "finish"; ok: boolean } | { type: "reset" };

export function nextActionState(state: ActionState, event: ActionEvent): ActionState {
  switch (event.type) {
    // Hanya dari keadaan awal: klik saat memuat atau sudah selesai diabaikan, jadi aksi tidak terkirim dua kali.
    case "start":
      return state === "idle" ? "loading" : state;
    // Gagal kembali ke tombol awal (pesan galat ditampilkan pemanggil di dekat tombol, tidak hanya lewat warna).
    case "finish":
      return state === "loading" ? (event.ok ? "success" : "idle") : state;
    case "reset":
      return state === "success" ? "idle" : state;
  }
}

/** Hasil aksi. Pemanggil yang tidak menunggu apa pun (misalnya hanya membuka dialog) mengembalikan `undefined`. */
export type ActionOutcome = { ok: boolean } | undefined;
