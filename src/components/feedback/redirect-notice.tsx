"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useToast } from "@/components/feedback/toast-provider";

/** Alasan pengalihan halaman yang diberi tahu ke pengguna (kunci pendek di URL, teks tetap di sini). */
const NOTICES: Record<string, string> = {
  "tanpa-buat-rapat": "Akun Anda tidak memiliki kewenangan membuat rapat, jadi Anda dialihkan ke daftar rapat.",
  "tanpa-laporan": "Laporan hanya tersedia untuk peran tertentu, jadi Anda dialihkan ke Beranda.",
};

/** Menampilkan toast sekali dari ?info=<kunci>, lalu membersihkan parameter itu dari URL. */
export function RedirectNotice() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const key = params.get("info");

  React.useEffect(() => {
    if (!key || !(key in NOTICES)) return;
    toast.info(NOTICES[key]);

    const rest = new URLSearchParams(params.toString());

    rest.delete("info");
    router.replace(rest.size ? `${pathname}?${rest.toString()}` : pathname, { scroll: false });
  }, [key, params, pathname, router, toast]);

  return null;
}
