/**
 * Cetak/PDF: isian formulir (textarea, input teks, pilihan) tidak dapat terbagi antarhalaman dan terpotong bila isinya
 * lebih panjang dari satu halaman atau satu baris. Menjelang cetak, setiap isian di dalam `root` diganti salinan teks biasa
 * yang mengalir dan terbagi normal antarhalaman; setelah cetak, semuanya dipulihkan. Nilai tidak pernah diubah.
 */
const CONTROLS = "textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=button]):not([type=submit]), select";
const FLAG = "data-print-hidden";

export function mirrorControlsForPrint(root: ParentNode): () => void {
  const added: HTMLElement[] = [];

  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(CONTROLS).forEach((control) => {
    if (control.hasAttribute(FLAG)) return;

    // Pilihan kosong (opsi pengisi seperti "Pilih orang...") dicetak sebagai "—", bukan sebagai nilai.
    const text = control instanceof HTMLSelectElement ? (control.value ? (control.selectedOptions[0]?.text ?? "") : "") : control.value;
    const mirror = document.createElement("div");

    mirror.className = "print-mirror";
    mirror.textContent = text.trim() ? text : "—";
    control.setAttribute(FLAG, "");
    control.after(mirror);
    added.push(mirror);
  });

  return () => {
    for (const mirror of added) mirror.remove();
    root.querySelectorAll(`[${FLAG}]`).forEach((control) => control.removeAttribute(FLAG));
  };
}
