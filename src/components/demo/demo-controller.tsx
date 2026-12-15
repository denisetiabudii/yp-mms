"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, History, KeyRound, LogOut, Power, RotateCcw, X } from "lucide-react";

import { DemoHydrate } from "@/components/demo/demo-gate";
import { FeedbackModal } from "@/components/feedback/feedback-modal";
import type { FeedbackItem } from "@/components/feedback/feedback-queue";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { DEMO_BASE_PATH } from "@/lib/demo/config";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { getDatasetInfo, useDemoStore } from "@/data/demo/store";
import { formatDate } from "@/lib/meetings";
import { auditTerm } from "@/lib/audit";

const AUDIT_PAGE = 20;

const button =
  "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} btn-primary`; // aktifkan/muat = tindakan utama
const secondary = `${button} btn-neutral`;
const danger = `${button} btn-danger`; // reset menghapus data demo

function formatStamp(iso: string) {
  return `${formatDate(iso.slice(0, 10), { day: "2-digit", month: "short" })} ${iso.slice(11, 16)}`;
}

/**
 * Kontrol Mode Demo (tombol melayang). Hanya dirender bila demo diaktifkan lewat env; tidak memanggil
 * Supabase, tidak menyentuh autentikasi produksi, dan hanya mengelola data demo lokal.
 */
export function DemoController() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState<"main" | "audit">("main");
  const [confirmReset, setConfirmReset] = React.useState(false);
  // Hasil aksi panel (aktifkan/reset/ganti akun) memakai modal umpan balik di tengah layar yang sama dengan halaman demo.
  const [feedback, setFeedback] = React.useState<FeedbackItem | null>(null);
  const nextFeedbackId = React.useRef(1);
  const [auditShown, setAuditShown] = React.useState(AUDIT_PAGE);
  const [auditAction, setAuditAction] = React.useState("all");

  const mode = useDemoStore((s) => s.mode);
  const datasets = useDemoStore((s) => s.datasets);
  const activeDatasetId = useDemoStore((s) => s.activeDatasetId);
  const hydrated = useDemoStore((s) => s.hydrated);
  const storageError = useDemoStore((s) => s.storageError);
  const recovered = useDemoStore((s) => s.recoveredFromCorruption);
  const activate = useDemoStore((s) => s.activate);
  const deactivate = useDemoStore((s) => s.deactivate);
  const reset = useDemoStore((s) => s.reset);
  const switchAccount = useDemoStore((s) => s.switchAccount);
  const logout = useDemoStore((s) => s.logout);
  const dismissStorageError = useDemoStore((s) => s.dismissStorageError);
  const db = useDemoDb();
  const session = useDemoSession();

  const info = getDatasetInfo({ datasets, mode, activeDatasetId });
  const on = mode === "on";

  function close() {
    setOpen(false);
    setView("main");
    setConfirmReset(false);
  }

  function handleActivate() {
    const result = activate();

    if (!result.ok) {
      setFeedback({ id: nextFeedbackId.current++, tone: "error", message: result.error });
      return;
    }

    close();
    router.push(`${DEMO_BASE_PATH}/login`);
  }

  function handleDeactivate() {
    deactivate();
    close();
    router.push("/login");
  }

  function handleReset() {
    reset();
    setConfirmReset(false);
    setView("main");
    setFeedback({ id: nextFeedbackId.current++, tone: "success", message: "Data demo berhasil dikembalikan ke kondisi awal. Mode Demo dimatikan; tekan Aktifkan Demo untuk memulai lagi." });
    router.push("/login");
  }

  function handleSwitch(userId: string) {
    const result = switchAccount(userId);

    if (!result.ok) {
      setFeedback({ id: nextFeedbackId.current++, tone: "error", message: result.error });
      return;
    }

    close();
    router.push(`${DEMO_BASE_PATH}/dashboard`);
  }

  const audit = React.useMemo(() => {
    const list = [...(db?.audit ?? [])].reverse();

    return auditAction === "all" ? list : list.filter((entry) => entry.action === auditAction);
  }, [db, auditAction]);

  const actions = React.useMemo(() => Array.from(new Set((db?.audit ?? []).map((entry) => entry.action))).sort(), [db]);

  return (
    <div className="print:hidden">
      <DemoHydrate />

      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls="demo-controller-panel"
        aria-label={on ? "Kontrol Mode Demo (aktif)" : "Kontrol Mode Demo"}
        className={`fixed bottom-20 right-4 lg:bottom-4 z-[90] inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-lg transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${on ? "bg-amber-500 text-white hover:bg-amber-600" : "bg-slate-800 text-white hover:bg-slate-900"}`}
      >
        <FlaskConical className="size-4" />
        <span className="hidden sm:inline">{on ? "Demo aktif" : "Mode Demo"}</span>
      </button>

      {open && (
        <section
          id="demo-controller-panel"
          role="dialog"
          aria-label="Kontrol Mode Demo"
          className="fixed bottom-36 right-4 lg:bottom-20 z-[90] flex max-h-[min(70vh,640px)] lg:max-h-[min(80vh,640px)] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <header className="flex items-center justify-between border-b bg-slate-50 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Mode Demo</h2>
              <p className="text-xs text-slate-500">Lingkungan uji lokal. Tanpa database dan tanpa Supabase.</p>
            </div>
            <button type="button" onClick={close} aria-label="Tutup" title="Tutup" className="rounded-lg p-1.5 btn-neutral">
              <X className="size-4" />
            </button>
          </header>

          <div className="space-y-4 overflow-y-auto p-4 text-sm">
            {!hydrated && <p className="text-slate-500">Memuat…</p>}

            {hydrated && storageError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {storageError}{" "}
                <button type="button" onClick={dismissStorageError} className="font-semibold underline">Tutup</button>
              </p>
            )}

            {hydrated && recovered && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Data demo tersimpan tidak dapat dibaca dan tidak dimuat. Salinannya disimpan di browser sebagai cadangan; data demo baru dapat dimulai.
              </p>
            )}


            {hydrated && view === "audit" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setView("main")} className="rounded-md px-2 py-1 text-xs btn-neutral">← Kembali</button>
                  <select aria-label="Saring aksi" value={auditAction} onChange={(e) => { setAuditAction(e.target.value); setAuditShown(AUDIT_PAGE); }} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
                    <option value="all">Semua aksi</option>
                    {actions.map((a) => <option key={a} value={a}>{auditTerm(a)}</option>)}
                  </select>
                </div>

                {audit.length === 0 && <p className="py-6 text-center text-xs text-slate-500">Belum ada aktivitas.</p>}

                <ol className="space-y-2">
                  {audit.slice(0, auditShown).map((entry) => (
                    <li key={entry.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                      <p className="text-xs font-semibold text-slate-700">{auditTerm(entry.action)} · {auditTerm(entry.objectType)}: {entry.objectLabel}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{entry.summary}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{entry.actorName}{entry.actorRole ? ` (${ROLE_LABELS[entry.actorRole]})` : ""} · {formatStamp(entry.at)} · {entry.outcome}</p>
                    </li>
                  ))}
                </ol>

                {audit.length > auditShown && (
                  <button type="button" onClick={() => setAuditShown((n) => n + AUDIT_PAGE)} className={secondary}>Tampilkan lebih banyak ({audit.length - auditShown})</button>
                )}
              </div>
            )}

            {hydrated && view === "main" && (
              <>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-800">{info.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{info.description}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">v{info.version}</span>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-medium">
                    <span className={`rounded-full px-2 py-0.5 ${info.initialized ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{info.initialized ? "Data Tersimpan" : "Belum Diinisialisasi"}</span>
                    <span className={`rounded-full px-2 py-0.5 ${info.active ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{info.active ? "Aktif" : "Tidak aktif"}</span>
                    {info.incompatible && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-700">Versi data berbeda</span>}
                  </div>

                  {db && on && <p className="mt-2 text-xs text-slate-500">Tanggal simulasi: <strong>{formatDate(db.settings.referenceDate, { day: "numeric", month: "long", year: "numeric" })}</strong> (bukan tanggal sistem)</p>}
                </div>

                {!on && (
                  <>
                    <p className="text-xs text-slate-500">
                      {info.initialized
                        ? "Data demo Anda masih tersimpan. Mengaktifkan kembali melanjutkan dari kondisi terakhir."
                        : "Belum ada data demo. Tekan tombol di bawah untuk memuat data demo ke browser ini."}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={handleActivate} className={primary}><Power className="size-4" />{info.initialized ? "Aktifkan Demo" : "Muat Data Demo"}</button>
                      {info.initialized && <button type="button" onClick={() => setConfirmReset(true)} className={danger}><RotateCcw className="size-4" />Reset Data Demo</button>}
                    </div>
                  </>
                )}

                {on && (
                  <>
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                      <p className="text-xs text-amber-800">Identitas simulasi saat ini</p>
                      {session ? (
                        <p className="mt-0.5 font-semibold text-amber-900">{session.profile.fullName} · {ROLE_LABELS[session.profile.role]}</p>
                      ) : (
                        <p className="mt-0.5 font-semibold text-amber-900">Belum masuk</p>
                      )}
                    </div>

                    <div>
                      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><KeyRound className="size-3.5" />Akun Demo</h3>
                      <ul className="space-y-2">
                        {db?.accounts.map((account) => {
                          const profile = db.profiles.find((p) => p.id === account.userId);
                          const current = session?.profile.id === account.userId;

                          return (
                            <li key={account.userId} className="rounded-lg border border-slate-200 p-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-slate-800">{profile?.fullName}</p>
                                  <p className="text-[11px] text-slate-500">{profile ? ROLE_LABELS[profile.role] : ""}</p>
                                </div>
                                <button type="button" disabled={current} onClick={() => handleSwitch(account.userId)} className={`${secondary} h-8 px-2 text-xs`}>{current ? "Aktif" : "Masuk sebagai"}</button>
                              </div>
                              <p className="mt-1.5 break-all font-mono text-[11px] text-slate-600">{account.email}</p>
                              <p className="break-all font-mono text-[11px] text-slate-600">{account.password}</p>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setView("audit")} className={secondary}><History className="size-4" />Riwayat Aktivitas Demo</button>
                      {session && <button type="button" onClick={() => { logout(); close(); router.push(`${DEMO_BASE_PATH}/login`); }} className={secondary}><LogOut className="size-4" />Keluar akun</button>}
                      <button type="button" onClick={handleDeactivate} className={secondary}><Power className="size-4" />Matikan Demo</button>
                      <button type="button" onClick={() => setConfirmReset(true)} className={danger}><RotateCcw className="size-4" />Reset Data Demo</button>
                    </div>

                    <p className="text-[11px] leading-relaxed text-slate-400">Data hanya tersimpan di browser dan alamat situs ini; tidak ikut ke perangkat atau browser lain. Kredensial demo bersifat publik dan tidak pernah dikirim ke Supabase.</p>
                  </>
                )}
              </>
            )}

            {hydrated && confirmReset && (
              <div role="alertdialog" aria-label="Konfirmasi reset" className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3">
                <p className="text-xs font-semibold text-red-800">Reset Data Demo?</p>
                <p className="text-xs text-red-700">Semua data demo dan riwayat aktivitas demo di browser ini akan dihapus dan dikembalikan ke data awal. Data produksi tidak terpengaruh. Mode Demo akan dimatikan.</p>
                <div className="flex gap-2">
                  <button type="button" onClick={handleReset} className={`${button} btn-danger`}>Ya, reset</button>
                  <button type="button" onClick={() => setConfirmReset(false)} className={secondary}>Batal</button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
      <FeedbackModal item={feedback} pending={0} onAcknowledge={() => setFeedback(null)} />
    </div>
  );
}
