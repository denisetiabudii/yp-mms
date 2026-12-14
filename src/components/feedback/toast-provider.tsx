"use client";

import * as React from "react";
import { toast, Toaster } from "sonner";

import { useDark } from "@/components/theme/use-dark";
import { useIsMobile } from "@/hooks/use-mobile";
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

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const dark = useDark();
  // Ponsel dan tablet tegak punya navigasi bawah: toast diletakkan di atasnya.
  const compact = useIsMobile();

  return (
    <>
      {children}
      <Toaster
        theme={dark ? "dark" : "light"}
        position="bottom-right"
        mobileOffset={{ bottom: 88 }}
        offset={compact ? { bottom: 88 } : undefined}
        richColors
        closeButton
        visibleToasts={4}
        containerAriaLabel="Notifikasi"
        toastOptions={{ className: "print:hidden" }}
      />
    </>
  );
}
