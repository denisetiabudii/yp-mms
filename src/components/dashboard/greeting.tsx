"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { Moon, Sparkles, Sun, Sunrise, Sunset } from "lucide-react";

import { firstName, greetingFor } from "@/lib/greeting";

const ICONS = { pagi: Sunrise, siang: Sun, sore: Sunset, malam: Moon } as const;

/** Jam perangkat pengguna, diperbarui tiap menit; saat dirender server dipakai jam WIB. */
const useHour = (serverHour: number) =>
  React.useSyncExternalStore(
    (notify) => {
      const timer = window.setInterval(notify, 60_000);

      return () => window.clearInterval(timer);
    },
    () => new Date().getHours(),
    () => serverHour,
  );

export function Greeting({ name, isNew, serverHour }: { name: string; isNew: boolean; serverHour: number }) {
  const greeting = greetingFor(useHour(serverHour));
  const Icon = isNew ? Sparkles : ICONS[greeting.icon];

  return (
    <section aria-label="Sapaan" className="flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-4">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-lg font-bold text-slate-900">
          {isNew ? `Selamat datang di YP-MMS, ${firstName(name)}!` : `${greeting.text}, ${firstName(name)}.`}
        </p>
        <p className="text-sm text-slate-600">
          {isNew ? (
            <>
              Senang Anda bergabung. Mulai dari <Link href="/bantuan" className="font-semibold text-blue-700 underline">halaman Bantuan</Link> untuk mengenal cara pakainya, lalu{" "}
              <Link href="/account" className="font-semibold text-blue-700 underline">lengkapi akun Anda</Link>.
            </>
          ) : (
            greeting.note
          )}
        </p>
      </div>
    </section>
  );
}
