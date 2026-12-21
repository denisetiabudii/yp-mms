"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { usePathname } from "next/navigation";
import { ShieldAlert, X } from "lucide-react";

const DISMISS_KEY = "yp-mms:pengingat-2-langkah";
const DISMISS_EVENT = "yp-mms:pengingat-2-langkah-ditutup";

/** Ditutup untuk sesi peramban ini oleh pengguna ini? Per pengguna, supaya akun lain di tab yang sama tetap diingatkan. Penyimpanan dimatikan = belum ditutup. */
function readDismissed(userId: string): boolean {
  try {
    return window.sessionStorage.getItem(`${DISMISS_KEY}:${userId}`) === "1";
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(DISMISS_EVENT, onChange);

  return () => window.removeEventListener(DISMISS_EVENT, onChange);
}

/**
 * Pengingat lembut untuk CEO dan Super Admin yang belum memasang verifikasi 2 langkah. Tidak mengunci apa pun dan tidak mengubah hak:
 * hanya mengajak memasangnya di Akun Saya. Dapat ditutup untuk sesi peramban ini; muncul lagi pada sesi berikutnya selama belum dipasang.
 * Tidak tampil di halaman Akun Saya (kartunya sudah ada di sana) dan tidak ikut tercetak.
 */
export function TwoStepReminder({ userId }: { userId: string }) {
  const pathname = usePathname();
  // Di server dianggap sudah ditutup (tidak ada kedipan); setelah dipasang di peramban mengikuti penyimpanan sesi.
  const dismissed = React.useSyncExternalStore(subscribe, () => readDismissed(userId), () => true);

  if (dismissed || pathname.startsWith("/account")) return null;

  return (
    <section aria-label="Pengingat keamanan akun" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 print:hidden">
      <ShieldAlert className="size-5 shrink-0 text-amber-700" aria-hidden />
      <p className="min-w-0 flex-1 basis-56">
        <strong>Amankan akun Anda.</strong> Akun dengan hak seluas ini sebaiknya memakai verifikasi dua langkah, karena kata sandi saja belum cukup bila bocor.
      </p>
      <Link href="/account" className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium btn-primary">Pasang sekarang</Link>
      <button
        type="button"
        aria-label="Tutup pengingat untuk sesi ini"
        className="inline-flex size-8 items-center justify-center rounded-lg text-amber-800 hover:bg-amber-100"
        onClick={() => {
          try {
            window.sessionStorage.setItem(`${DISMISS_KEY}:${userId}`, "1");
          } catch {
            // Penyimpanan peramban dimatikan: pengingat muncul lagi pada pemuatan berikutnya.
          }
          window.dispatchEvent(new Event(DISMISS_EVENT));
        }}
      >
        <X className="size-4" aria-hidden />
      </button>
    </section>
  );
}
