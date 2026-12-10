"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { useToast } from "@/components/feedback/toast-provider";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { pageTarget } from "@/lib/page-access-target";

/**
 * Pengawas akses di kerangka aplikasi (tetap terpasang walau halaman dimuat ulang atau berganti):
 *  1. Halaman rapat/notulen/tugas yang sedang dibuka dibekukan bila hak atas isinya hilang (isi disembunyikan, lalu pindah).
 *  2. Izin akses rapat yang dicabut selagi pengguna berada di halaman lain diberitahukan lewat toast.
 *  3. Penugasan Auditor yang dicabut membekukan halaman dan memuat ulang, sehingga menu Audit Log hilang; penugasan yang baru
 *     diberikan diberitahukan lewat toast dan menu Audit Log langsung muncul.
 * Setelah dipindahkan, toast menjelaskan alasannya. Judul rapat tidak pernah disebut (bisa jadi Rahasia).
 * Diperiksa berkala dengan sesi pengguna sendiri (RLS yang menentukan); galat jaringan diabaikan.
 */

type Lost = "meeting" | "action" | "auditor";

const EVERY_MS = 5000;
const AUTO_LEAVE_SECONDS = 8;
const FLASH_KEY = "yp-access-lost";

const TEXT: Record<Lost, { title: string; body: string; after: string }> = {
  meeting: { title: "Akses Anda ke rapat ini sudah dicabut", body: "Isi halaman disembunyikan. Hubungi penanggung jawab rapat bila Anda masih memerlukannya.", after: "Akses Anda ke rapat tadi sudah dicabut, jadi halamannya ditutup." },
  action: { title: "Akses Anda ke tugas ini sudah dicabut", body: "Isi halaman disembunyikan. Hubungi pemberi tugas bila Anda masih memerlukannya.", after: "Akses Anda ke tugas tadi sudah dicabut, jadi halamannya ditutup." },
  auditor: { title: "Penugasan Auditor Anda sudah dicabut", body: "Menu Audit Log tidak lagi tersedia untuk akun Anda. Halaman akan dimuat ulang.", after: "Penugasan Auditor Anda sudah dicabut. Menu Audit Log tidak lagi tersedia." },
};

export function AccessWatcher({ userId, auditor, canBeAuditor, home = "/dashboard" }: { userId: string; auditor: boolean; canBeAuditor: boolean; home?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const announced = React.useRef(false);
  const toast = useToast();
  const [lost, setLost] = React.useState<Lost | null>(null);
  const [seconds, setSeconds] = React.useState(AUTO_LEAVE_SECONDS);
  const button = React.useRef<HTMLButtonElement>(null);
  const toastRef = React.useRef(toast);
  const pathRef = React.useRef(pathname);
  /** Halaman yang sudah terbukti boleh dilihat: hanya "pernah boleh lalu tidak" yang dianggap dicabut. */
  const seen = React.useRef(new Set<string>());
  const grants = React.useRef<Set<string> | null>(null);

  React.useEffect(() => {
    toastRef.current = toast;
    pathRef.current = pathname;
  }, [toast, pathname]);

  // Setelah dipindahkan: jelaskan alasannya lewat toast.
  React.useEffect(() => {
    const kind = window.sessionStorage.getItem(FLASH_KEY) as Lost | null;

    if (!kind || !TEXT[kind]) return;

    const timer = window.setTimeout(() => {
      window.sessionStorage.removeItem(FLASH_KEY);
      toastRef.current.warning(TEXT[kind].after);
    }, 300);

    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    if (lost) return;

    const supabase = createBrowserSupabase();

    if (!supabase) return;

    let stopped = false;
    let running = false;

    async function check() {
      if (stopped || running || document.visibilityState === "hidden") return;

      running = true;

      try {
        // Tanpa sesi yang sudah dimuat, permintaan menjadi anonim dan hasil kosongnya tidak berarti apa-apa.
        const session = await supabase!.auth.getSession();

        if (!session.data.session) return;

        // Super Admin tidak pernah "Auditor" (aksesnya lewat role), jadi tidak ditanyakan.
        if (canBeAuditor) {
          const result = await supabase!.rpc("is_auditor");

          if (stopped) return;
          if (!result.error && result.data === false) {
            announced.current = false;
            if (auditor) return setLost("auditor");
          }
          if (!result.error && result.data === true && !auditor && !announced.current) {
            announced.current = true;
            toastRef.current.info("Anda ditugaskan sebagai Auditor. Menu Audit Log sekarang tersedia.");
            router.refresh(); // menu dibaca ulang dari server
          }
        }

        const target = pageTarget(pathRef.current);

        if (target) {
          const result = await supabase!.from(target.kind === "meeting" ? "meetings" : "action_items").select("id").eq("id", target.id).maybeSingle();
          const key = `${target.kind}:${target.id}`;

          if (stopped) return;
          if (!result.error && result.data) seen.current.add(key);
          else if (!result.error && seen.current.has(key)) return setLost(target.kind);
        }

        const own = await supabase!.from("meeting_access").select("meeting_id").eq("user_id", userId);

        if (stopped || own.error) return;

        const now = new Set(((own.data ?? []) as { meeting_id: string }[]).map((g) => g.meeting_id));
        const removed = [...(grants.current ?? [])].filter((meetingId) => !now.has(meetingId));

        grants.current = now;
        // Rapat yang sedang dibuka ditangani oleh pembekuan halaman di atas.
        if (removed.some((meetingId) => meetingId !== target?.id)) toastRef.current.warning("Izin akses Anda ke sebuah rapat sudah dicabut.");
      } finally {
        running = false;
      }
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
  }, [auditor, canBeAuditor, userId, lost, pathname, router]);

  const leave = React.useCallback(() => {
    if (lost) window.sessionStorage.setItem(FLASH_KEY, lost);
    // Muat ulang penuh (bukan navigasi di dalam aplikasi): cache halaman dan menu ikut dibersihkan.
    window.location.replace(home);
  }, [lost, home]);

  React.useEffect(() => {
    if (!lost) return;

    // Isi di belakang dibuang dari tampilan (juga dari pembaca layar dan cetak), bukan sekadar ditutupi.
    const main = document.querySelector("main");

    main?.setAttribute("inert", "");
    if (main) main.style.visibility = "hidden";
    button.current?.focus();

    const timeout = window.setTimeout(leave, AUTO_LEAVE_SECONDS * 1000);
    const tick = window.setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);

    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(tick);
    };
  }, [lost, leave]);

  if (!lost) return null;

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-100 p-4 print:hidden">
      <div role="alertdialog" aria-modal="true" aria-labelledby="access-lost-title" aria-describedby="access-lost-text" className="w-full max-w-md space-y-4 rounded-xl border border-amber-300 bg-white p-6 shadow-xl">
        <h2 id="access-lost-title" className="text-base font-semibold text-slate-900">{TEXT[lost].title}</h2>
        <p id="access-lost-text" className="text-sm leading-6 text-slate-700">{TEXT[lost].body}</p>
        <button ref={button} type="button" className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium btn-primary" onClick={leave}>
          Ke halaman utama ({seconds} dtk)
        </button>
      </div>
    </div>
  );
}
