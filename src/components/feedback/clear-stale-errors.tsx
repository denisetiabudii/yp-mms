"use client";

import * as React from "react";

/**
 * Pesan galat hasil pengiriman formulir (ditandai `data-form-error`) disembunyikan begitu pengguna mengubah isian di bagian yang
 * sama, supaya tidak tampak masih salah. Pesan muncul lagi bila saat dikirim ulang masih ditolak (penandanya dilepas saat tombol
 * ditekan). Peringatan tanpa penanda (kuorum, keamanan, hak akses) tidak disentuh. Galat per isian ditangani formulirnya sendiri.
 */
export function ClearStaleErrors() {
  React.useEffect(() => {
    const edited = (event: Event) => {
      const field = event.target;

      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return;
      if (field.type === "search") return;

      // Bagian terdekat yang punya pesan galat: formulirnya sendiri, atau kartu/bagian yang membungkus formulir.
      for (let node = field.parentElement; node && node !== document.body; node = node.parentElement) {
        const messages = node.querySelectorAll("[data-form-error]");

        if (messages.length === 0) continue;
        messages.forEach((m) => m.setAttribute("data-stale", ""));
        return;
      }
    };
    // Percobaan baru: semua pesan boleh tampil lagi (fase capture, sebelum penangan React).
    const retried = (event: Event) => {
      if (event.type === "click" && !(event.target instanceof Element && event.target.closest("button"))) return;
      document.querySelectorAll("[data-form-error][data-stale]").forEach((m) => m.removeAttribute("data-stale"));
    };

    document.addEventListener("input", edited, true);
    document.addEventListener("change", edited, true);
    document.addEventListener("submit", retried, true);
    document.addEventListener("click", retried, true);

    return () => {
      document.removeEventListener("input", edited, true);
      document.removeEventListener("change", edited, true);
      document.removeEventListener("submit", retried, true);
      document.removeEventListener("click", retried, true);
    };
  }, []);

  return null;
}
