"use client";

import * as React from "react";
import { toast, Toaster } from "sonner";

import { awaitingText, isAwaitingApproval } from "@/lib/approval-pending";

/**
 * Toast untuk hasil aksi, memakai Sonner (MIT). Muncul di pojok kanan bawah (di ponsel di atas navigasi bawah) dan tidak
 * menghalangi halaman.
 * - Berhasil dan informasi: hilang sendiri setelah 6 detik.
 * - Gagal, peringatan, dan menunggu persetujuan: tetap tampil sampai ditutup, supaya tidak terlewat.
 */
type ToastApi = { success: (message: string) => void; error: (message: string) => void; warning: (message: string) => void; info: (message: string) => void; waiting: (message: string) => void };

const SUCCESS_MS = 6000;

const sticky = { duration: Number.POSITIVE_INFINITY };
const passing = { duration: SUCCESS_MS };

const api: ToastApi = {
  success: (message) => void toast.success("Berhasil", { ...passing, description: message }),
  info: (message) => void toast.info("Informasi", { ...passing, description: message }),
  warning: (message) => void toast.warning("Perlu perhatian", { ...sticky, description: message }),
  waiting: (message) => void toast.info("Menunggu persetujuan", { ...sticky, description: message }),
  // Permintaan persetujuan yang sudah diajukan bukan kegagalan.
  error: (message) => (isAwaitingApproval(message) ? api.waiting(awaitingText(message)) : void toast.error("Tidak berhasil", { ...sticky, description: message })),
};

export function useToast(): ToastApi {
  return api;
}

/** Tema aplikasi (kelas `dark` pada <html>), diikuti saat diganti. */
const useDark = () =>
  React.useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);

      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

      return () => observer.disconnect();
    },
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const dark = useDark();

  return (
    <>
      {children}
      <Toaster
        theme={dark ? "dark" : "light"}
        position="bottom-right"
        mobileOffset={{ bottom: 88 }}
        richColors
        closeButton
        visibleToasts={4}
        containerAriaLabel="Notifikasi"
        toastOptions={{ className: "print:hidden" }}
      />
    </>
  );
}
