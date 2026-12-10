"use client";

import * as React from "react";

import { createBrowserSupabase } from "@/lib/supabase/client";

/**
 * Pengawas akses: halaman yang sedang terbuka segera dibekukan bila hak pengguna atas isinya dicabut (izin akses rapat dicabut,
 * dikeluarkan dari peserta, akses sementara berakhir, penugasan Auditor dicabut), sehingga isi yang tidak lagi boleh dilihat
 * tidak terus terpampang. Diperiksa berkala (dan saat tab kembali aktif) memakai sesi pengguna sendiri; RLS yang menentukan.
 * Hanya jawaban "tidak" yang pasti yang membekukan; galat jaringan diabaikan.
 */

export type AccessTarget = { kind: "meeting"; id: string } | { kind: "action"; id: string } | { kind: "auditor" };

const EVERY_MS = 5000;
const AUTO_LEAVE_SECONDS = 8;

const TEXT: Record<AccessTarget["kind"], { title: string; body: string }> = {
  meeting: { title: "Akses Anda ke rapat ini sudah dicabut", body: "Isi halaman disembunyikan. Hubungi penanggung jawab rapat bila Anda masih memerlukannya." },
  action: { title: "Akses Anda ke tugas ini sudah dicabut", body: "Isi halaman disembunyikan. Hubungi pemberi tugas bila Anda masih memerlukannya." },
  auditor: { title: "Penugasan Auditor Anda sudah dicabut", body: "Menu Audit Log tidak lagi tersedia untuk akun Anda. Halaman akan dimuat ulang." },
};

export function AccessWatcher({ target, home = "/dashboard" }: { target: AccessTarget; home?: string }) {
  const [lost, setLost] = React.useState(false);
  const [seconds, setSeconds] = React.useState(AUTO_LEAVE_SECONDS);
  const button = React.useRef<HTMLButtonElement>(null);
  const kind = target.kind;
  const id = target.kind === "auditor" ? "" : target.id;

  React.useEffect(() => {
    if (lost) return;

    const supabase = createBrowserSupabase();

    if (!supabase) return;

    let stopped = false;

    async function check() {
      if (stopped || document.visibilityState === "hidden") return;

      // Tanpa sesi yang sudah dimuat, permintaan menjadi anonim dan hasil kosongnya tidak berarti apa-apa.
      const session = await supabase!.auth.getSession();

      if (!session.data.session) return;

      const result = kind === "auditor"
        ? await supabase!.rpc("is_auditor")
        : await supabase!.from(kind === "meeting" ? "meetings" : "action_items").select("id").eq("id", id).maybeSingle();

      if (stopped || result.error) return;
      if (kind === "auditor" ? result.data === false : result.data === null) setLost(true);
    }

    const run = () => void check().catch(() => {});
    const timer = window.setInterval(run, EVERY_MS);

    run();
    document.addEventListener("visibilitychange", run);
    window.addEventListener("focus", run);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("focus", run);
    };
  }, [kind, id, lost]);

  React.useEffect(() => {
    if (!lost) return;

    // Isi di belakang dibuang dari tampilan (juga dari pembaca layar dan cetak), bukan sekadar ditutupi.
    const main = document.querySelector("main");

    main?.setAttribute("inert", "");
    if (main) main.style.visibility = "hidden";
    button.current?.focus();

    const leave = window.setTimeout(() => window.location.replace(home), AUTO_LEAVE_SECONDS * 1000);
    const tick = window.setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);

    return () => {
      window.clearTimeout(leave);
      window.clearInterval(tick);
    };
  }, [lost, home]);

  if (!lost) return null;

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-100 p-4 print:hidden">
      <div role="alertdialog" aria-modal="true" aria-labelledby="access-lost-title" aria-describedby="access-lost-text" className="w-full max-w-md space-y-4 rounded-xl border border-amber-300 bg-white p-6 shadow-xl">
        <h2 id="access-lost-title" className="text-base font-semibold text-slate-900">{TEXT[kind].title}</h2>
        <p id="access-lost-text" className="text-sm leading-6 text-slate-700">{TEXT[kind].body}</p>
        {/* Muat ulang penuh (bukan navigasi di dalam aplikasi): cache halaman dan menu ikut dibersihkan. */}
        <button ref={button} type="button" className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium btn-primary" onClick={() => window.location.replace(home)}>
          Ke halaman utama ({seconds} dtk)
        </button>
      </div>
    </div>
  );
}
