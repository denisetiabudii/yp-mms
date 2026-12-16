"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { createBrowserSupabase } from "@/lib/supabase/client";
import { pageTarget } from "@/lib/page-access-target";

/**
 * Pengawas akses di kerangka aplikasi (tetap terpasang walau halaman dimuat ulang atau berganti):
 *  1. Halaman rapat/notulen/tugas yang sedang dibuka dibekukan bila hak atas isinya hilang (isi disembunyikan, lalu pindah).
 *  2. Izin akses rapat yang dicabut selagi pengguna berada di halaman lain diberitahukan lewat toast.
 *  3. Penugasan Auditor yang dicabut: bila sedang di Audit Log, halaman dibekukan lalu kembali ke halaman terakhir sebelumnya
 *     (halaman utama bila tidak ada); bila di halaman lain, pengguna tetap di situ, diberi toast, dan menu Audit Log hilang; penugasan yang baru
 *     diberikan diberitahukan lewat toast dan menu Audit Log langsung muncul.
 * Hak yang dicabut selagi pengguna di halaman lain: layar dibekukan dengan "Memperbarui hak akses…" sementara data dan menu
 * dibaca ulang OTOMATIS (router.refresh, isian yang sedang diketik tetap ada), sehingga menu atau halaman lama tidak sempat
 * dipakai. Penugasan baru juga disegarkan otomatis, tanpa membekukan. Setelah itu kartu kecil di pojok menjelaskan apa yang
 * terjadi (tidak memblokir, tidak mengambil fokus). Judul rapat tidak pernah disebut (bisa jadi Rahasia).
 * Diperiksa berkala dengan sesi pengguna sendiri (RLS yang menentukan).
 *
 * Beban database dijaga kecil: tiap 5 detik hanya halaman rapat/notulen/tugas yang sedang dibuka (satu query; di Audit Log
 * ditambah status Auditor). Pemeriksaan lainnya (penanggung jawab, izin akses, Auditor di halaman lain) tiap 30 detik, dan
 * langsung penuh begitu tab dibuka lagi, fokus kembali, atau jaringan pulih. Tab tersembunyi tidak bertanya ke server; isi
 * Rahasia di tab itu tetap gagal-tertutup (disembunyikan setelah MAX_UNVERIFIED_MS tanpa konfirmasi) dan dikonfirmasi ulang
 * seketika saat tab dibuka lagi.
 *
 * Rapat RAHASIA (dan tugasnya) gagal-tertutup: bila peramban offline, atau hak akses tidak dapat dikonfirmasi selama beberapa
 * detik, isi disembunyikan sampai server mengonfirmasi lagi (isian tidak hilang). Tanpa ini, memutus jaringan akan membuat
 * isi tetap terbaca setelah haknya dicabut. Halaman rapat non-Rahasia tidak disembunyikan hanya karena jaringan.
 * Batasnya: ini melindungi layar biasa, bukan orang yang sudah memotret, menyalin, atau mengutak-atik peramban.
 */

type Lost = "meeting" | "action" | "auditor";

const EVERY_MS = 5000;
/** Pemeriksaan yang tidak terkait halaman yang sedang dibuka (penanggung jawab, izin akses, Auditor di halaman lain). */
const SLOW_EVERY_MS = 30000;
const AUTO_LEAVE_SECONDS = 8;
/** Lama maksimum isi Rahasia tetap tampil tanpa konfirmasi dari server. */
const MAX_UNVERIFIED_MS = 12000;
const FLASH_KEY = "yp-access-lost";
/** Halaman terakhir di luar Audit Log: tujuan kembali bila penugasan Auditor dicabut selagi membaca Audit Log. */
const LAST_PAGE_KEY = "yp-last-page";
const inAuditLog = (path: string) => path === "/audit-log" || path.startsWith("/audit-log/");

const TEXT: Record<Lost, { title: string; body: string; after: string }> = {
  meeting: { title: "Akses Anda ke rapat ini sudah dicabut", body: "Isi halaman disembunyikan. Hubungi penanggung jawab rapat bila Anda masih memerlukannya.", after: "Akses Anda ke rapat tadi sudah dicabut, jadi halamannya ditutup." },
  action: { title: "Akses Anda ke tugas ini sudah dicabut", body: "Isi halaman disembunyikan. Hubungi pemberi tugas bila Anda masih memerlukannya.", after: "Akses Anda ke tugas tadi sudah dicabut, jadi halamannya ditutup." },
  auditor: { title: "Penugasan Auditor Anda sudah dicabut", body: "Menu Audit Log tidak lagi tersedia untuk akun Anda. Halaman akan dimuat ulang.", after: "Penugasan Auditor Anda sudah dicabut. Menu Audit Log tidak lagi tersedia." },
};

export function AccessWatcher({ userId, auditor, canBeAuditor, home = "/dashboard" }: { userId: string; auditor: boolean; canBeAuditor: boolean; home?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const announced = React.useRef(false);
  const revoked = React.useRef(false);
  const [notices, setNotices] = React.useState<{ id: number; text: string }[]>([]);
  const [refreshing, startRefresh] = React.useTransition();
  /** Penyegaran yang sedang berjalan akibat PENCABUTAN: layar dibekukan sampai selesai. */
  const [blocking, setBlocking] = React.useState(false);
  const frozen = blocking && refreshing;
  const nextNotice = React.useRef(1);
  const notify = React.useCallback((text: string) => {
    const id = nextNotice.current++;

    setNotices((current) => [...current.filter((n) => n.text !== text).slice(-2), { id, text }]);
  }, []);
  /** Beri tahu lalu segarkan otomatis; `block` = akibat pencabutan, jadi layar dibekukan selama penyegaran. */
  const changed = React.useCallback((text: string, block: boolean) => {
    notify(text);
    setBlocking(block);
    startRefresh(() => router.refresh());
  }, [notify, router]);
  const dismiss = (id: number) => setNotices((current) => current.filter((n) => n.id !== id));
  const [lost, setLost] = React.useState<Lost | null>(null);
  const [seconds, setSeconds] = React.useState(AUTO_LEAVE_SECONDS);
  const button = React.useRef<HTMLButtonElement>(null);
  const pathRef = React.useRef(pathname);
  /** Halaman yang sudah terbukti boleh dilihat: hanya "pernah boleh lalu tidak" yang dianggap dicabut. */
  const seen = React.useRef(new Set<string>());
  const grants = React.useRef<Set<string> | null>(null);
  /** Rapat yang saya tanggung jawabi: id -> apakah saya yang utama. */
  const duties = React.useRef<Map<string, boolean> | null>(null);
  const [unverified, setUnverified] = React.useState(false);
  /** Halaman yang sedang dibuka: Rahasia atau bukan (belum diketahui = dianggap Rahasia) dan kapan terakhir dikonfirmasi. */
  const guard = React.useRef<{ key: string; confidential: boolean; okAt: number }>({ key: "", confidential: true, okAt: 0 });
  /** Kapan pemeriksaan penuh terakhir dimulai (0 = belum pernah, jadi yang pertama selalu penuh). */
  const lastFull = React.useRef(0);

  React.useEffect(() => {
    pathRef.current = pathname;
    if (!inAuditLog(pathname)) window.sessionStorage.setItem(LAST_PAGE_KEY, pathname);
  }, [pathname]);

  // Catat bahwa pengguna membuka aplikasi (paling sering sekali per jam di database): dasar penanda "tidak aktif".
  React.useEffect(() => {
    const supabase = createBrowserSupabase();

    if (!supabase) return;

    const touch = () => void supabase.auth.getSession().then(({ data }) => (data.session ? supabase.rpc("touch_last_seen") : null)).then(() => {}, () => {});
    const timer = window.setInterval(touch, 60 * 60 * 1000);

    touch();

    return () => window.clearInterval(timer);
  }, [userId]);

  // Setelah dipindahkan: jelaskan alasannya lewat toast.
  React.useEffect(() => {
    const kind = window.sessionStorage.getItem(FLASH_KEY) as Lost | null;

    if (!kind || !TEXT[kind]) return;

    const timer = window.setTimeout(() => {
      window.sessionStorage.removeItem(FLASH_KEY);
      notify(TEXT[kind].after);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [notify]);

  React.useEffect(() => {
    if (lost) return;

    const supabase = createBrowserSupabase();

    if (!supabase) return;

    let stopped = false;
    let running = false;

    /** `full` = termasuk pemeriksaan yang tidak terkait halaman yang dibuka; jika tidak, hanya sasaran halaman (dan Auditor di Audit Log). */
    async function check(full: boolean) {
      if (stopped || running) return;

      running = true;
      if (full) lastFull.current = Date.now();

      try {
        // Tanpa sesi yang sudah dimuat, permintaan menjadi anonim dan hasil kosongnya tidak berarti apa-apa.
        const session = await supabase!.auth.getSession();

        if (!session.data.session) return;

        // Super Admin tidak pernah "Auditor" (aksesnya lewat role), jadi tidak ditanyakan.
        if (canBeAuditor && (full || inAuditLog(pathRef.current))) {
          const result = await supabase!.rpc("is_auditor");

          if (stopped) return;
          if (!result.error && result.data === false) {
            announced.current = false;
            if (auditor && !revoked.current) {
              if (inAuditLog(pathRef.current)) return setLost("auditor");
              revoked.current = true;
              changed("Penugasan Auditor Anda sudah dicabut. Menu Audit Log tidak lagi tersedia.", true);
            }
          }
          if (!result.error && result.data === true) revoked.current = false;
          if (!result.error && result.data === true && !auditor && !announced.current) {
            announced.current = true;
            changed("Anda ditugaskan sebagai Auditor. Menu Audit Log sekarang tersedia.", false);
          }
        }

        const target = pageTarget(pathRef.current);

        if (target) {
          const result = await supabase!.from(target.kind === "meeting" ? "meetings" : "action_items").select(target.kind === "meeting" ? "id, classification" : "id, meetings(classification)").eq("id", target.id).maybeSingle();
          const key = `${target.kind}:${target.id}`;

          if (stopped) return;
          if (!result.error && result.data) {
            const row = result.data as unknown as { classification?: string; meetings?: { classification?: string } | null };

            seen.current.add(key);
            guard.current = { key, confidential: (row.classification ?? row.meetings?.classification) === "rahasia", okAt: Date.now() };
            setUnverified(false);
          } else if (!result.error && seen.current.has(key)) return setLost(target.kind);
        }

        if (!full) return;

        // Peran penanggung jawab saya: dicabut atau tidak lagi utama -> beri tahu dan segarkan otomatis (kontrolnya berubah).
        const mine = await supabase!.from("meeting_managers").select("meeting_id, is_primary").eq("user_id", userId);

        if (stopped) return;
        if (!mine.error) {
          const next = new Map(((mine.data ?? []) as { meeting_id: string; is_primary: boolean }[]).map((r) => [r.meeting_id, r.is_primary]));
          const before = duties.current;

          duties.current = next;
          if (before) {
            if ([...before.keys()].some((meetingId) => !next.has(meetingId))) changed("Anda tidak lagi menjadi penanggung jawab sebuah rapat.", true);
            else if ([...before].some(([meetingId, primary]) => primary && next.get(meetingId) === false)) changed("Anda tidak lagi menjadi penanggung jawab utama sebuah rapat.", true);
            else {
              const promoted = [...next].some(([meetingId, primary]) => before.has(meetingId) && primary && before.get(meetingId) === false);
              const added = [...next.keys()].filter((meetingId) => !before.has(meetingId));
              let fromOthers = promoted;

              // Rapat yang baru saya buat sendiri tidak perlu diberitahukan sebagai "tanggung jawab baru".
              if (!fromOthers && added.length) {
                const made = await supabase!.from("meetings").select("id").in("id", added).eq("created_by", userId);

                if (stopped) return;
                fromOthers = made.error ? true : added.length > (made.data?.length ?? 0);
              }
              if (fromOthers) changed("Anda mendapat tanggung jawab baru atas sebuah rapat.", false);
            }
          }
        }

        const own = await supabase!.from("meeting_access").select("meeting_id").eq("user_id", userId);

        if (stopped || own.error) return;

        const now = new Set(((own.data ?? []) as { meeting_id: string }[]).map((g) => g.meeting_id));
        const removed = [...(grants.current ?? [])].filter((meetingId) => !now.has(meetingId));

        grants.current = now;
        // Rapat yang sedang dibuka ditangani oleh pembekuan halaman di atas.
        if (removed.some((meetingId) => meetingId !== target?.id)) changed("Izin akses Anda ke sebuah rapat sudah dicabut.", true);
      } finally {
        running = false;
      }
    }

    // Halaman berganti: mulai dari "belum diketahui" untuk sasaran baru.
    const current = pageTarget(pathRef.current);
    const key = current ? `${current.kind}:${current.id}` : "";

    if (guard.current.key !== key) guard.current = { key, confidential: true, okAt: Date.now() };

    /** Sembunyikan isi Rahasia bila offline atau sudah terlalu lama tidak dikonfirmasi (tidak menunggu permintaan yang menggantung). */
    function failClosed() {
      const g = guard.current;

      if (!g.key || !g.confidential) return setUnverified(false);
      if (!navigator.onLine || Date.now() - g.okAt > MAX_UNVERIFIED_MS) setUnverified(true);
    }

    /** `force` = pemeriksaan penuh sekarang (tab dibuka lagi, fokus kembali, jaringan pulih). Tab tersembunyi tidak bertanya ke server. */
    const run = (force: boolean) => {
      failClosed();
      if (document.hidden) return;
      void check(force || Date.now() - lastFull.current >= SLOW_EVERY_MS).catch(() => {});
    };
    const tick = () => run(false);
    const wake = () => run(true);
    const timer = window.setInterval(tick, EVERY_MS);

    run(false);
    window.addEventListener("offline", failClosed);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("offline", failClosed);
      window.removeEventListener("online", wake);
    };
  }, [auditor, canBeAuditor, userId, lost, pathname, changed]);

  // Selama membeku, kerangka aplikasi (header, menu, isi) tidak dapat diklik maupun dijangkau papan ketik.
  React.useEffect(() => {
    if (!frozen && !lost) return;

    const shell = document.querySelector('[data-slot="sidebar-wrapper"]');
    const focused = document.activeElement as HTMLElement | null;

    shell?.setAttribute("inert", "");

    return () => {
      shell?.removeAttribute("inert");
      // Kembalikan kursor ke isian yang tadi sedang dikerjakan.
      if (focused?.isConnected) focused.focus();
    };
  }, [frozen, lost]);

  // Isi Rahasia yang belum dapat dikonfirmasi dibuang dari tampilan (dan dari cetak), lalu dipulihkan utuh.
  React.useEffect(() => {
    if (!unverified || lost) return;

    const main = document.querySelector("main");
    const shell = document.querySelector('[data-slot="sidebar-wrapper"]');

    if (main) main.style.visibility = "hidden";
    shell?.setAttribute("inert", "");

    return () => {
      if (main) main.style.visibility = "";
      shell?.removeAttribute("inert");
    };
  }, [unverified, lost]);

  const leave = React.useCallback(() => {
    if (lost) window.sessionStorage.setItem(FLASH_KEY, lost);
    // Muat ulang penuh (bukan navigasi di dalam aplikasi): cache halaman dan menu ikut dibersihkan.
    window.location.replace(lost === "auditor" ? (window.sessionStorage.getItem(LAST_PAGE_KEY) ?? home) : home);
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

  if (!lost) {
    return (
      <>
      {unverified && (
        <div role="alertdialog" aria-modal="true" aria-label="Koneksi terputus" className="fixed inset-0 z-[255] flex items-center justify-center bg-slate-100 p-4 print:hidden">
          <div className="w-full max-w-md space-y-2 rounded-xl border border-amber-300 bg-white p-6 text-sm shadow-xl">
            <p className="text-base font-semibold text-slate-900">Koneksi terputus, isi Rahasia disembunyikan</p>
            <p className="leading-6 text-slate-700">Hak akses Anda belum dapat diperiksa. Halaman tampil kembali otomatis begitu koneksi pulih; isian Anda tidak hilang.</p>
          </div>
        </div>
      )}
      {frozen && (
        <div role="alertdialog" aria-modal="true" aria-busy="true" aria-label="Memperbarui hak akses" className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm print:hidden">
          <div className="flex items-center gap-3 rounded-xl bg-white px-5 py-4 text-sm font-medium text-slate-800 shadow-xl">
            <span className="size-5 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600" aria-hidden />
            Memperbarui hak akses… mohon tunggu
          </div>
        </div>
      )}
      <div aria-live="polite" className="pointer-events-none fixed right-4 top-20 z-[220] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 print:hidden">
        {notices.map((n) => (
          <div key={n.id} role="status" className="pointer-events-auto space-y-2 rounded-xl border border-amber-300 bg-white p-3 text-sm text-slate-800 shadow-lg">
            <p>{n.text}</p>
            <button type="button" className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-neutral" onClick={() => dismiss(n.id)}>Tutup</button>
          </div>
        ))}
      </div>
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-100 p-4 print:hidden">
      <div role="alertdialog" aria-modal="true" aria-labelledby="access-lost-title" aria-describedby="access-lost-text" className="w-full max-w-md space-y-4 rounded-xl border border-amber-300 bg-white p-6 shadow-xl">
        <h2 id="access-lost-title" className="text-base font-semibold text-slate-900">{TEXT[lost].title}</h2>
        <p id="access-lost-text" className="text-sm leading-6 text-slate-700">{TEXT[lost].body}</p>
        <button ref={button} type="button" className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium btn-primary" onClick={leave}>
          {lost === "auditor" ? "Kembali" : "Ke halaman utama"} ({seconds} dtk)
        </button>
      </div>
    </div>
  );
}
