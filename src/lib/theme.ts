/**
 * Preferensi tema (Terang / Gelap / Sistem). Disimpan di localStorage peramban (hanya preferensi tampilan, bukan data
 * bisnis atau rahasia). Skrip awal di layout.tsx menerapkannya sebelum render pertama agar tidak berkedip.
 */
export type ThemePreference = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "yp-mms-theme";
export const THEME_PREFERENCES: readonly ThemePreference[] = ["light", "dark", "system"];

export function parseTheme(value: unknown): ThemePreference {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

export function resolveDark(preference: ThemePreference, systemPrefersDark: boolean): boolean {
  return preference === "dark" || (preference === "system" && systemPrefersDark);
}

/** Skrip sebaris (string) untuk <head>: harus identik logikanya dengan parseTheme dan resolveDark. */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t!=='light'&&t!=='dark')t='system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light'}catch(e){}})();`;
