"use client";

import * as React from "react";
import { Monitor, Moon, Sun } from "lucide-react";

import { parseTheme, resolveDark, THEME_STORAGE_KEY, type ThemePreference } from "@/lib/theme";

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Terang", Icon: Sun },
  { value: "dark", label: "Gelap", Icon: Moon },
  { value: "system", label: "Sistem", Icon: Monitor },
];

function read(): ThemePreference {
  try {
    return parseTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

function apply(preference: ThemePreference) {
  const dark = resolveDark(preference, window.matchMedia("(prefers-color-scheme: dark)").matches);

  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/**
 * Selalu terpasang (di layout akar): saat preferensi "Sistem", mengikuti perubahan mode terang/gelap sistem operasi secara
 * langsung tanpa muat ulang. Terpisah dari pemilih karena pemilih hanya ada selama menu profil terbuka.
 */
export function ThemeSync() {
  React.useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (read() === "system") apply("system");
    };

    // Cetak/PDF selalu terang (kertas putih, teks gelap) walau layar sedang mode gelap; dipulihkan setelah dialog cetak.
    let wasDark = false;
    const beforePrint = () => {
      wasDark = document.documentElement.classList.contains("dark");
      document.documentElement.classList.add("is-printing"); // matikan transisi agar warna terang langsung berlaku saat dicetak
      document.documentElement.classList.remove("dark");
    };
    const afterPrint = () => {
      if (wasDark) document.documentElement.classList.add("dark");
      document.documentElement.classList.remove("is-printing");
      wasDark = false;
    };

    query.addEventListener("change", onChange);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);

    return () => {
      query.removeEventListener("change", onChange);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);

  return null;
}

/** Pemilih tema yang dapat diakses (radiogroup, papan ketik). Preferensi bertahan antar halaman dan muat ulang. */
export function ThemeSwitcher() {
  const preference = React.useSyncExternalStore(subscribe, read, () => "system" as ThemePreference);

  function choose(value: ThemePreference) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, value);
    } catch {
      /* penyimpanan diblokir: tema tetap diterapkan untuk sesi ini */
    }

    apply(value);
    listeners.forEach((l) => l());
  }

  return (
    <div role="radiogroup" aria-label="Tema tampilan" className="px-1 py-1">
      <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Tampilan</p>
      <div className="grid grid-cols-3 gap-1">
        {OPTIONS.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={preference === value}
            onClick={() => choose(value)}
            className={`flex flex-col items-center gap-0.5 rounded-lg border px-1 py-1.5 text-[11px] font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              preference === value ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-slate-50 text-slate-700 hover:border-blue-500 hover:bg-blue-50"
            }`}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
