"use client";

import { Check } from "lucide-react";
import { cn } from "cn";
import * as React from "react";

import { nextActionState, type ActionOutcome, type ActionState } from "./action-button-state";

/**
 * Tombol aksi yang berubah bentuk: tombol awal, lalu lingkaran memuat, lalu tombol hijau "selesai" yang kembali sendiri. Umpan balik ada di tombolnya,
 * jadi aksi yang hasilnya langsung terlihat tidak perlu pesan tambahan.
 *
 * `onAction`: kembalikan janji (Promise) hasil `{ ok }` bila ada yang ditunggu; kembalikan `undefined` bila tidak (misalnya hanya membuka dialog),
 * dan tombol tetap pada keadaan awal. Gagal (`ok: false` atau galat) mengembalikan tombol ke awal; pemanggil menampilkan pesan galat.
 * Aksesibilitas: dinonaktifkan selama memuat dan setelah selesai (tanpa mengubah warna hijau), diumumkan lewat `role="status"`, animasi dimatikan
 * bagi yang memilih "kurangi gerakan".
 */
export function ActionButton({
  onAction,
  children,
  className,
  variant = "primary",
  successLabel = "Selesai",
  loadingLabel = "Memproses",
  resetAfterMs = 2000,
  disabled = false,
  type = "button",
  ...rest
}: {
  onAction: () => Promise<ActionOutcome> | ActionOutcome | void;
  children: React.ReactNode;
  /** Bentuk dan ukuran (bukan warna). Warna dari `variant`. */
  className?: string;
  /** Nama varian warna proyek: primary, create, edit, danger, neutral, info, export. */
  variant?: string;
  successLabel?: string;
  loadingLabel?: string;
  resetAfterMs?: number;
  disabled?: boolean;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "className" | "children" | "disabled">) {
  const [state, setState] = React.useState<ActionState>("idle");
  const [size, setSize] = React.useState<{ width: number; height: number } | null>(null);
  const ref = React.useRef<HTMLButtonElement>(null);
  const timer = React.useRef<number | undefined>(undefined);
  const alive = React.useRef(true);

  React.useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  // Ukuran tombol awal diukur supaya perubahan bentuk dapat dianimasikan (lebar berubah, tinggi tetap).
  React.useLayoutEffect(() => {
    if (state === "idle" && ref.current) setSize({ width: ref.current.offsetWidth, height: ref.current.offsetHeight });
  }, [state, children, className]);

  async function handle() {
    if (state !== "idle" || disabled) return;

    const pending = onAction();

    if (!pending || typeof (pending as Promise<ActionOutcome>).then !== "function") {
      // Hasil sinkron: tanpa menunggu. `ok: true` langsung menampilkan hijau; selain itu tidak ada perubahan.
      if ((pending as ActionOutcome)?.ok) finish(true);

      return;
    }

    setState((s) => nextActionState(s, { type: "start" }));

    let ok = false;

    try {
      const outcome = await (pending as Promise<ActionOutcome>);

      ok = outcome === undefined || outcome.ok;
    } catch {
      ok = false;
    }

    if (alive.current) finish(ok);
  }

  function finish(ok: boolean) {
    setState((s) => nextActionState(s === "idle" ? "loading" : s, { type: "finish", ok }));

    if (ok) {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => alive.current && setState((s) => nextActionState(s, { type: "reset" })), resetAfterMs);
    }
  }

  const circle = size ? size.height : undefined;
  const width = state === "loading" ? circle : state === "success" && size ? Math.max(size.width, 96) : undefined;

  return (
    <>
      <button
        ref={ref}
        type={type}
        {...rest}
        onClick={handle}
        disabled={disabled}
        aria-disabled={state !== "idle" || disabled || undefined}
        aria-busy={state === "loading" || undefined}
        className={cn(className, state === "success" ? "btn-success" : `btn-${variant}`, "relative overflow-hidden")}
        style={{
          width,
          borderRadius: state === "loading" ? 9999 : undefined,
          paddingInline: state === "loading" ? 0 : undefined,
          transition: "width 220ms ease, border-radius 220ms ease, padding 220ms ease, background-color 150ms ease, border-color 150ms ease",
          // Hijau selesai tidak boleh pudar oleh gaya "nonaktif" milik pemanggil.
          opacity: 1,
          cursor: state === "idle" ? undefined : "default",
          ...rest.style,
        }}
        data-state={state}
      >
        {state === "idle" && children}
        {state === "loading" && <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />}
        {state === "success" && (
          <span className="inline-flex items-center gap-1.5">
            <Check aria-hidden className="size-4" />
            {successLabel}
          </span>
        )}
      </button>
      <span role="status" className="sr-only">
        {state === "loading" ? loadingLabel : state === "success" ? successLabel : ""}
      </span>
    </>
  );
}
