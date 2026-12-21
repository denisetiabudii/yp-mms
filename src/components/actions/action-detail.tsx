"use client";

import { SideRail } from "@/components/layout/side-rail";
import * as React from "react";
import Link from "@/components/app-link";
import { useToast } from "@/components/feedback/toast-provider";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Send,
  UserRound,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  actionStatusStyles,
  isOpen,
  isOverdue,
  priorityStyles,
  todayJakarta,
  type ActionItem,
  type ActionStatus,
  type ActionUpdate,
} from "@/lib/actions";
import { useMeetingLookup, useOrgNodes, usePeople } from "@/components/auth/data-source";
import { peopleInMeetingScope } from "@/lib/participant-scope";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { formatDate } from "@/lib/meetings";
import { formatDateTime } from "@/lib/minutes";
import { unsavedNotice } from "@/lib/prototype";
import { actionButton as btn, actionPrimaryButton as btnPrimary, actionSuccessButton as btnSuccess } from "@/components/ui/form-styles";

const textareaClass =
  "min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-red-400 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";
const selectClass =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";
const btnWarning = `${btn} bg-amber-500 text-white hover:bg-amber-600`;
const btnDanger = `${btn} bg-red-600 text-white hover:bg-red-700`;

import { ACTION_ROLE_CAN, ACTION_ROLE_LABEL, nextStep, type ActionRole } from "@/lib/action-roles";

type Role = "pic" | "verifikator";

type DemoOutcome = { ok: true } | { ok: false; message: string };
type Outcome = DemoOutcome | Promise<DemoOutcome>;

/**
 * Mode Demo: hak dan penyimpan berasal dari domain (identitas demo + kebijakan), bukan tombol simulasi peran.
 * Nama (PIC baru) hanya tampilan; penyimpan memetakannya ke ID.
 */
export type ActionDemoBinding = {
  isPic: boolean;
  canUpdate: boolean;
  canVerify: boolean;
  canManage: boolean;
  onUpdate: (input: { status: ActionStatus; progress: number; note: string; obstacle: string; evidence: string }) => Outcome;
  onVerify: (decision: "ok" | "rework", note: string) => Outcome;
  onReassign: (change: { deadline?: string; deadlineTime?: string; picName?: string }, reason: string) => Outcome;
  onCancel: (reason: string) => Outcome;
  /** Hanya produksi: peran pengguna pada tugas ini (kotak "Peran Anda"); form yang tidak boleh dipakai dimatikan sebagai hanya-lihat. */
  roles?: ActionRole[];
};

/** `demo` = Mode Demo; `database` = produksi. Bentuk ikatannya sama: hak dan penyimpanan dari sumber, bukan simulasi peran. */
export function ActionDetail({ initialItem, demo: demoBinding, database }: { initialItem: ActionItem; demo?: ActionDemoBinding; database?: ActionDemoBinding }) {
  const demo = demoBinding ?? database;
  const toast = useToast();
  const busy = React.useRef(false);

  /** Satu perintah pada satu waktu; klik ganda tidak menjalankannya dua kali. */
  async function once(command: () => Outcome): Promise<DemoOutcome | null> {
    if (busy.current) return null;

    busy.current = true;

    try {
      return await command();
    } catch {
      return { ok: false, message: "Perubahan belum tersimpan. Periksa koneksi lalu coba lagi." };
    } finally {
      busy.current = false;
    }
  }
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const everyone = usePeople();
  const orgNodes = useOrgNodes();
  const getMeeting = useMeetingLookup();
  /*
    SIMULASI PERAN: ganti dengan peran dari sesi masuk dan tegakkan juga
    di server (Server Action + RLS). PIC hanya boleh memperbarui tugasnya;
    verifikator/pimpinan yang memverifikasi, mengubah penugasan, atau membatalkan.
  */
  const [role, setRole] = React.useState<Role>("pic");

  const [item, setItem] = React.useState(initialItem);
  const [notice, setNotice] = React.useState("");

  // form pembaruan progres (PIC)
  const [nextStatus, setNextStatus] = React.useState<ActionStatus>("Berjalan");
  const [progress, setProgress] = React.useState(String(initialItem.progress));
  const [note, setNote] = React.useState("");
  const [obstacle, setObstacle] = React.useState("");
  const [evidence, setEvidence] = React.useState("");
  const [attemptedUpdate, setUpdateErrors] = React.useState<{ progress?: string; note?: string; evidence?: string }>({});

  // verifikasi
  const [verifyNote, setVerifyNote] = React.useState("");
  const [verifyError, setVerifyError] = React.useState("");

  // ubah penugasan / batalkan
  const [newDeadline, setNewDeadline] = React.useState("");
  const [newDeadlineTime, setNewDeadlineTime] = React.useState("");
  const [newPic, setNewPic] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [reasonError, setReasonError] = React.useState("");

  const today = todayJakarta();
  const meeting = item.meetingId ? getMeeting(item.meetingId) : undefined;
  const overdue = isOverdue(item, today);
  const actor = role === "pic" ? item.pic : item.verifier;

  const asPic = demo ? demo.isPic : role === "pic";
  const canUpdate = (demo ? demo.canUpdate : role === "pic") && (item.status === "Belum dimulai" || item.status === "Berjalan");
  const canVerify = (demo ? demo.canVerify : role === "verifikator") && item.status === "Menunggu verifikasi";
  const canManage = (demo ? demo.canManage : role === "verifikator") && isOpen(item.status);
  // Produksi: form yang tidak boleh dipakai tetap tampil tetapi dimatikan (hanya lihat), lengkap dengan alasannya.
  const isDb = !!database;
  const inProgress = item.status === "Belum dimulai" || item.status === "Berjalan";
  const showProgress = canUpdate || (isDb && inProgress);
  const showVerify = canVerify || (isDb && item.status === "Menunggu verifikasi");
  const showManage = canManage || (isDb && isOpen(item.status));
  const viewOnlyNote = "mb-3 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-700";

  function apply(
    patch: Partial<ActionItem>,
    entry: Omit<ActionUpdate, "id" | "at" | "actor" | "status" | "progress"> & {
      status?: ActionStatus;
      progress?: number;
    },
  ) {
    const now = new Date().toISOString();
    const status = entry.status ?? patch.status ?? item.status;
    const progressValue = entry.progress ?? patch.progress ?? item.progress;

    setItem((current) => ({
      ...current,
      ...patch,
      status,
      progress: progressValue,
      updates: [
        { ...entry, id: `${now}-${current.updates.length}`, at: now, actor, status, progress: progressValue },
        ...current.updates,
      ],
    }));
  }

  /** Syarat pembaruan progres; dipakai saat menyimpan dan untuk menghapus galat begitu isiannya sudah benar. */
  function checkUpdate() {
    const errors: typeof updateErrors = {};
    const value = Number(progress);

    if (progress.trim() === "" || Number.isNaN(value) || value < 0 || value > 100) {
      errors.progress = "Progres harus berupa angka 0–100.";
    }

    if (nextStatus === "Menunggu verifikasi") {
      // Aturan PRD: status selesai wajib disertai catatan atau bukti.
      if (!note.trim() && !evidence.trim()) {
        errors.note = "Isi catatan atau bukti penyelesaian sebelum diajukan.";
      }
    } else if (!note.trim()) {
      errors.note = "Catatan progres wajib diisi.";
    }

    if (evidence.trim() && !/^https?:\/\/\S+$/i.test(evidence.trim()) && evidence.trim().length < 5) {
      errors.evidence = "Isi tautan (https://…) atau uraian bukti yang jelas.";
    }

    return errors;
  }

  // Galat yang ditampilkan hanya yang masih berlaku untuk isian saat ini.
  const wrongNow = Object.keys(attemptedUpdate).length ? checkUpdate() : {};
  const updateErrors: typeof attemptedUpdate = Object.fromEntries(Object.entries(wrongNow).filter(([key]) => key in attemptedUpdate));

  async function submitUpdate() {
    const errors = checkUpdate();

    const value = Number(progress);

    setUpdateErrors(errors);
    setNotice("");
    if (Object.keys(errors).length > 0) return;

    const done = nextStatus === "Menunggu verifikasi";

    if (demo) {
      const outcome = await once(() => demo.onUpdate({ status: nextStatus, progress: value, note, obstacle, evidence }));

      if (!outcome) return;

      if (!outcome.ok) {
        toast.error(outcome.message);
        return;
      }

      setNote("");
      setObstacle("");
      setEvidence("");
      toast.success(done ? `Diajukan ke ${item.verifier} untuk verifikasi.` : "Progres diperbarui.");
      return;
    }

    apply(
      { status: nextStatus, progress: done ? 100 : value },
      {
        action: done ? "Diajukan untuk verifikasi" : "Progres diperbarui",
        note: note.trim() || undefined,
        obstacle: obstacle.trim() || undefined,
        evidence: evidence.trim() || undefined,
      },
    );

    setNote("");
    setObstacle("");
    setEvidence("");
    setNotice(unsavedNotice(done ? `Diajukan ke ${item.verifier} untuk verifikasi.` : "Progres diperbarui."));
    // TODO: server — simpan ke action_item_updates + audit_logs, notifikasi verifikator.
  }

  async function verify(decision: "ok" | "rework") {
    if (decision === "rework" && !verifyNote.trim()) {
      setVerifyError("Komentar wajib diisi saat meminta perbaikan.");
      return;
    }

    setVerifyError("");

    if (demo) {
      const outcome = await once(() => demo.onVerify(decision, verifyNote));

      if (!outcome) return;

      if (!outcome.ok) {
        setVerifyError(outcome.message);
        toast.error(outcome.message);
        return;
      }

      setVerifyNote("");
      toast.success(decision === "ok" ? "Tindak lanjut diverifikasi dan ditandai selesai." : "Dikembalikan ke PIC untuk diperbaiki.");
      return;
    }

    if (decision === "ok") {
      apply(
        { status: "Selesai", progress: 100, completedAt: today },
        { action: "Diverifikasi selesai", note: verifyNote.trim() || undefined },
      );
      setNotice(unsavedNotice("Tindak lanjut diverifikasi dan ditandai selesai."));
    } else {
      apply(
        { status: "Berjalan", progress: Math.min(item.progress, 90), completedAt: undefined },
        { action: "Perbaikan diminta", note: verifyNote.trim() },
      );
      setNotice(unsavedNotice("Dikembalikan ke PIC untuk diperbaiki."));
    }

    setVerifyNote("");
  }

  async function changeAssignment() {
    // Batas waktu = tanggal DAN jam (PRD 8.2). Salah satunya yang berubah sudah dihitung sebagai perubahan batas waktu.
    const deadlineChanged = (!!newDeadline && newDeadline !== item.deadline) || (!!newDeadlineTime && newDeadlineTime !== (item.deadlineTime ?? "23:59"));
    const picChanged = !!newPic && newPic !== item.pic;

    if (!deadlineChanged && !picChanged) {
      setReasonError("Pilih batas waktu atau PIC baru yang berbeda dari saat ini.");
      return;
    }
    if (!reason.trim()) {
      // Aturan PRD: perubahan PIC/deadline wajib mencatat alasan dan pelaku.
      setReasonError("Alasan perubahan wajib diisi.");
      return;
    }

    if (demo) {
      const outcome = await once(() => demo.onReassign({ deadline: newDeadline || undefined, deadlineTime: newDeadlineTime || undefined, picName: picChanged ? newPic : undefined }, reason));

      if (!outcome) return;

      if (!outcome.ok) {
        setReasonError(outcome.message);
        toast.error(outcome.message);
        return;
      }

      setNewDeadline("");
      setNewDeadlineTime("");
      setNewPic("");
      setReason("");
      setReasonError("");
      toast.success("Penugasan diubah dan dicatat di riwayat.");
      return;
    }

    const parts: string[] = [];
    if (deadlineChanged) parts.push(`Batas Waktu ${formatDate(item.deadline)} → ${formatDate(newDeadline)}`);
    if (picChanged) parts.push(`PIC ${item.pic} → ${newPic}`);

    apply(
      { deadline: deadlineChanged ? newDeadline : item.deadline, pic: picChanged ? newPic : item.pic },
      { action: "Penugasan diubah", note: `${parts.join("; ")}. Alasan: ${reason.trim()}` },
    );

    setNewDeadline("");
    setNewPic("");
    setReason("");
    setReasonError("");
    setNotice(unsavedNotice("Penugasan diubah dan dicatat di riwayat."));
  }

  async function runDemoCancel() {
    if (!demo) return;

    setConfirmCancel(false); // tutup dulu: konfirmasi ganda tidak menjalankan pembatalan dua kali

    const outcome = await once(() => demo.onCancel(reason));

    if (!outcome) return;

    if (!outcome.ok) {
      setReasonError(outcome.message);
      toast.error(outcome.message);
      return;
    }

    setReason("");
    setReasonError("");
    toast.success("Tindak Lanjut berhasil dibatalkan.");
  }

  function cancelAction() {
    if (!reason.trim()) {
      setReasonError("Alasan pembatalan wajib diisi.");
      return;
    }

    if (demo) {
      // Mode Demo: pembatalan meminta konfirmasi; tidak ada yang berubah sebelum dikonfirmasi.
      setConfirmCancel(true);
      return;
    }

    apply({ status: "Dibatalkan" }, { action: "Dibatalkan", note: reason.trim() });
    setReason("");
    setReasonError("");
    setNotice(unsavedNotice("Tindak lanjut dibatalkan."));
  }

  return (
    <div className="space-y-6 xl:pr-[364px]">
      {/* HEADER */}
      <div className="space-y-3">
        <Link href="/action-items" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700">
          <ArrowLeft className="size-4" />
          Kembali ke tindak lanjut
        </Link>

        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
          <div className="min-w-0">
            <p className="font-mono text-xs text-muted-foreground">{item.number}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">{item.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {meeting ? (
                <>
                  Dari rapat{" "}
                  <Link href={`/meetings/${meeting.id}`} className="text-blue-600 hover:underline">
                    {meeting.title}
                  </Link>
                </>
              ) : (
                "Instruksi langsung"
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={actionStatusStyles[item.status]}>{item.status}</Badge>
            <Badge variant="outline" className={priorityStyles[item.priority]}>{item.priority}</Badge>
            {overdue && (
              <Badge variant="outline" className="border-red-200 bg-red-100 text-red-700">
                <AlertTriangle className="mr-1 size-3" />
                Terlambat
              </Badge>
            )}
          </div>
        </div>

        {/* SIMULASI PERAN (hanya prototipe produksi; Mode Demo memakai identitas akun demo) */}
        {!demo && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-4 py-2.5 text-sm">
          <span className="font-medium text-amber-800">Simulasi peran:</span>
          <div className="inline-flex rounded-lg border border-amber-200 bg-white p-0.5">
            {(
              [
                ["pic", `PIC (${item.pic})`],
                ["verifikator", `Verifikator (${item.verifier})`],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={role === value}
                onClick={() => setRole(value)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  role === value ? "bg-amber-500 text-white" : "text-amber-800 hover:bg-amber-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs text-amber-700">Hanya untuk uji alur; akan diganti hak akses dari sesi masuk.</span>
        </div>
        )}
      </div>

      {database?.roles && (
        <section aria-label="Peran Anda" className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
          <p className="font-semibold text-slate-800">Peran Anda: {database.roles.length > 0 ? database.roles.map((r) => ACTION_ROLE_LABEL[r]).join(", ") : "Hanya melihat"}</p>
          {database.roles.length === 0 ? (
            <p className="text-slate-700">Anda dapat melihat tindak lanjut ini, tetapi tidak dapat mengubahnya. Form di bawah dimatikan.</p>
          ) : (
            <ul className="list-disc space-y-0.5 pl-5 text-slate-700">
              {database.roles.map((r) => <li key={r}><strong>{ACTION_ROLE_LABEL[r]}:</strong> {ACTION_ROLE_CAN[r]}.</li>)}
            </ul>
          )}
          <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-800">{nextStep({ status: item.status, isPic: asPic, canUpdate, canVerify, canManage, pic: item.pic, verifier: item.verifier })}</p>
          <p className="text-xs text-slate-600">Pembagian tugas: PIC <strong>{item.pic}</strong> memperbarui progres · Verifikator <strong>{item.verifier}</strong> menyetujui selesai · Pengelola rapat mengubah penugasan atau membatalkan.</p>
        </section>
      )}

      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6">
        <div className="space-y-6">
          {/* RINGKASAN */}
          <Card className="border-card-edge shadow-sm">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="text-base">Ringkasan</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-5 p-5 sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">Hasil yang diharapkan</p>
                <p className="mt-1 text-sm text-slate-800">{item.expectedResult || "—"}</p>
              </div>

              <div>
                <p className="text-xs text-muted-foreground">Progres</p>
                <div className="mt-2 flex items-center gap-3">
                  <div
                    role="progressbar"
                    aria-valuenow={item.progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Progres"
                    className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200"
                  >
                    <div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${item.progress}%` }} />
                  </div>
                  <span className="text-sm font-semibold text-slate-700">{item.progress}%</span>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <UserRound className="mt-0.5 size-4 text-blue-500" />
                <div>
                  <p className="text-xs text-muted-foreground">PIC</p>
                  <p className="text-sm font-medium text-slate-800">{item.pic}</p>
                  {item.supporters.length > 0 && (
                    <p className="text-xs text-muted-foreground">Pendukung: {item.supporters.join(", ")}</p>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-3">
                <CalendarDays className={`mt-0.5 size-4 ${overdue ? "text-red-500" : "text-blue-500"}`} />
                <div>
                  <p className="text-xs text-muted-foreground">Batas Waktu</p>
                  <p className={`text-sm font-medium ${overdue ? "text-red-600" : "text-slate-800"}`}>
                    {formatDate(item.deadline, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                    {item.deadlineTime ? `, pukul ${item.deadlineTime} WIB` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">Verifikator: {item.verifier}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* FORM PROGRES (PIC) */}
          {showProgress && (
            <Card className={`shadow-sm ${canUpdate ? "border-blue-200" : "border-card-edge"}`}>
              <CardHeader className="border-b bg-card-header">
                <CardTitle className="text-base">Perbarui Progres{!canUpdate && <span className="ml-2 text-xs font-normal text-slate-600">(hanya lihat)</span>}</CardTitle>
              </CardHeader>
              <CardContent className="p-5">
                {!canUpdate && <p className={viewOnlyNote}>Hanya lihat. Yang dapat memperbarui progres: PIC ({item.pic}) dan pengelola rapat.</p>}
                <fieldset disabled={!canUpdate} className="m-0 min-w-0 space-y-4 border-0 p-0">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="next-status" className="text-sm font-medium text-slate-700">Status</label>
                    <select
                      id="next-status"
                      value={nextStatus}
                      onChange={(e) => {
                        const value = e.target.value as ActionStatus;
                        setNextStatus(value);
                        if (value === "Menunggu verifikasi") setProgress("100");
                      }}
                      className={selectClass}
                    >
                      <option value="Berjalan">Berjalan</option>
                      <option value="Menunggu verifikasi">Selesai — ajukan verifikasi</option>
                    </select>
                    <p className="text-xs text-slate-600">
                      {nextStatus === "Menunggu verifikasi" ? "Tugas dikirim ke verifikator. Tombol di bawah berubah menjadi \"Ajukan verifikasi\"." : "Pilih \"Selesai — ajukan verifikasi\" bila pekerjaan sudah beres dan siap diperiksa."}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="progress" className="text-sm font-medium text-slate-700">Progres (%)</label>
                    <Input
                      id="progress"
                      type="number"
                      min={0}
                      max={100}
                      value={progress}
                      readOnly={nextStatus === "Menunggu verifikasi"}
                      onChange={(e) => setProgress(e.target.value)}
                      aria-invalid={!!updateErrors.progress}
                    />
                    {updateErrors.progress && <p role="alert" className="text-xs text-red-600">{updateErrors.progress}</p>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="note" className="text-sm font-medium text-slate-700">
                    Catatan {nextStatus !== "Menunggu verifikasi" && <span className="text-red-500">*</span>}
                  </label>
                  <textarea
                    id="note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    aria-invalid={!!updateErrors.note}
                    placeholder="Apa yang sudah dikerjakan?"
                    className={textareaClass}
                  />
                  {updateErrors.note && <p role="alert" className="text-xs text-red-600">{updateErrors.note}</p>}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="obstacle" className="text-sm font-medium text-slate-700">Kendala</label>
                    <Input id="obstacle" value={obstacle} onChange={(e) => setObstacle(e.target.value)} maxLength={200} />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="evidence" className="text-sm font-medium text-slate-700">Bukti (tautan / uraian)</label>
                    <Input
                      id="evidence"
                      value={evidence}
                      onChange={(e) => setEvidence(e.target.value)}
                      aria-invalid={!!updateErrors.evidence}
                      placeholder="https://…"
                    />
                    {updateErrors.evidence && <p role="alert" className="text-xs text-red-600">{updateErrors.evidence}</p>}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button type="button" onClick={submitUpdate} className={`${btnPrimary} btn-primary`}>
                    <Send className="size-4" />
                    {nextStatus === "Menunggu verifikasi" ? "Ajukan verifikasi" : "Simpan progres"}
                  </button>
                </div>
                </fieldset>
              </CardContent>
            </Card>
          )}

          {asPic && item.status === "Menunggu verifikasi" && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Menunggu verifikasi dari {item.verifier}.{database ? "" : " Ganti ke peran Verifikator untuk mencoba."}
            </p>
          )}

          {/* RIWAYAT */}
          <Card className="border-card-edge shadow-sm">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="text-base">Riwayat</CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <ol className="relative space-y-5 border-l border-slate-200 pl-5">
                {item.updates.map((update) => (
                  <li key={update.id} className="relative">
                    <span className="absolute -left-[26px] top-1.5 size-2.5 rounded-full border-2 border-white bg-blue-500" />
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-slate-800">{update.action}</p>
                      <Badge variant="outline" className={actionStatusStyles[update.status]}>{update.status}</Badge>
                      <span className="text-xs text-slate-500">{update.progress}%</span>
                    </div>
                    <p className="text-xs text-muted-foreground">{update.actor} · {formatDateTime(update.at)}</p>
                    {update.note && <p className="mt-1 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">{update.note}</p>}
                    {update.obstacle && <p className="mt-1 text-xs text-orange-700">Kendala: {update.obstacle}</p>}
                    {update.evidence && (
                      /^https?:\/\//i.test(update.evidence) ? (
                        <a
                          href={update.evidence}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                        >
                          <ExternalLink className="size-3" />
                          Bukti
                        </a>
                      ) : (
                        <p className="mt-1 text-xs text-slate-600">Bukti: {update.evidence}</p>
                      )
                    )}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        {/* PANEL SAMPING */}
        <SideRail>
          {showVerify && (
            <Card className={`shadow-sm ${canVerify ? "border-amber-200" : "border-card-edge"}`}>
              <CardHeader className="border-b bg-card-header">
                <CardTitle className="text-base">Verifikasi{!canVerify && <span className="ml-2 text-xs font-normal text-slate-600">(hanya lihat)</span>}</CardTitle>
              </CardHeader>
              <CardContent className="p-5">
                {!canVerify && <p className={viewOnlyNote}>Hanya lihat. Yang dapat memverifikasi: {item.verifier} (dan bukan PIC-nya sendiri).</p>}
                <fieldset disabled={!canVerify} className="m-0 min-w-0 space-y-3 border-0 p-0">
                <label htmlFor="verify-note" className="text-sm font-medium text-slate-700">Komentar verifikator <span className="font-normal text-slate-600">(wajib bila meminta perbaikan)</span></label>
                <textarea
                  id="verify-note"
                  value={verifyNote}
                  onChange={(e) => {
                    setVerifyNote(e.target.value);
                    setVerifyError("");
                  }}
                  aria-invalid={!!verifyError}
                  placeholder="Wajib diisi bila meminta perbaikan."
                  className={textareaClass}
                />
                {verifyError && <p role="alert" className="text-xs text-red-600">{verifyError}</p>}
                <div className="grid gap-2">
                  <button type="button" onClick={() => verify("ok")} className={`${btnSuccess} btn-success`}>
                    <CheckCircle2 className="size-4" />
                    Verifikasi selesai
                  </button>
                  <button type="button" onClick={() => verify("rework")} className={`${btnWarning} btn-edit`}>
                    <RotateCcw className="size-4" />
                    Minta perbaikan
                  </button>
                </div>
                </fieldset>
              </CardContent>
            </Card>
          )}

          {showManage && (
            <Card className="border-card-edge shadow-sm">
              <CardHeader className="border-b bg-card-header">
                <CardTitle className="text-base">Ubah Penugasan{!canManage && <span className="ml-2 text-xs font-normal text-slate-600">(hanya lihat)</span>}</CardTitle>
              </CardHeader>
              <CardContent className="p-5">
                {!canManage && <p className={viewOnlyNote}>Hanya lihat. Yang dapat mengubah penugasan atau membatalkan: pengelola rapat dan verifikator.</p>}
                <fieldset disabled={!canManage} className="m-0 min-w-0 space-y-3 border-0 p-0">
                <div className="space-y-1.5">
                  <label htmlFor="new-deadline" className="text-sm font-medium text-slate-700">Batas waktu baru</label>
                  <div className="flex gap-2">
                    <Input id="new-deadline" type="date" value={newDeadline} onChange={(e) => { setNewDeadline(e.target.value); setReasonError(""); }} />
                    <Input id="new-deadline-time" type="time" aria-label="Jam batas waktu baru" value={newDeadlineTime} onChange={(e) => { setNewDeadlineTime(e.target.value); setReasonError(""); }} className="w-32" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="new-pic" className="text-sm font-medium text-slate-700">PIC baru</label>
                  <select id="new-pic" value={newPic} onChange={(e) => { setNewPic(e.target.value); setReasonError(""); }} className={selectClass}>
                    <option value="">Tidak diubah</option>
                    {peopleInMeetingScope(everyone, orgNodes, getMeeting(item.meetingId)?.orgNodeId).filter((p) => p.name !== item.pic && !p.isCeo).map((p) => (
                      <option key={p.id} value={p.name}>{p.name} — {p.position}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reason" className="text-sm font-medium text-slate-700">
                    Alasan perubahan penugasan <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    id="reason"
                    value={reason}
                    onChange={(e) => { setReason(e.target.value); setReasonError(""); }}
                    aria-invalid={!!reasonError}
                    className={textareaClass}
                  />
                  {reasonError && <p role="alert" className="text-xs text-red-600">{reasonError}</p>}
                </div>

                <div className="grid gap-2">
                  <button type="button" onClick={changeAssignment} className={`${btnPrimary} btn-primary`}>Simpan perubahan</button>
                  <button type="button" onClick={cancelAction} className={`${btnDanger} btn-danger`}>
                    <XCircle className="size-4" />
                    Batalkan tindak lanjut
                  </button>
                  {demo && (
                    <ConfirmDialog
                      open={confirmCancel}
                      title="Batalkan tindak lanjut ini?"
                      itemLabel={`${item.number} — ${item.title}`}
                      warning="Tindak lanjut berstatus Dibatalkan dan tidak dihitung pada statistik. Alasan dicatat di riwayat dan Log Aktivitas. Tindakan ini tidak dapat diurungkan dari halaman ini."
                      confirmLabel="Ya, batalkan tindak lanjut"
                      onCancel={() => setConfirmCancel(false)}
                      onConfirm={runDemoCancel}
                    />
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Perubahan PIC/batas waktu dan pembatalan wajib beralasan dan tercatat di riwayat.
                </p>
                </fieldset>
              </CardContent>
            </Card>
          )}
        </SideRail>
      </div>
    </div>
  );
}