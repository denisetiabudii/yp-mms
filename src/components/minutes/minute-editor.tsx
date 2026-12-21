"use client";

import * as React from "react";
import Link from "@/components/app-link";
import { usePeople } from "@/components/auth/data-source";
import { useVisibleActions } from "@/components/auth/viewer-provider";
import { MinuteLetterhead, MinutePrintSections } from "@/components/minutes/minute-print";
import { mirrorControlsForPrint } from "@/lib/print-mirror";
import { useToast } from "@/components/feedback/toast-provider";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  History,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { unsavedNotice } from "@/lib/prototype";
import {
  classificationStyles,
  formatDate,
  formatTimeRange,
  minuteStatusStyles,
  type Meeting,
  type MinuteStatus,
  meetingTypeName,
} from "@/lib/meetings";
import { unitNameOf } from "@/lib/meeting-units";
import {
  formatDateTime,
  type Minute,
  type MinuteContent,
  type MinuteDecision,
  type MinuteEvent,
  type MinuteVersion,
  NOTE_DETAILS,
  type NoteDetailKey,
} from "@/lib/minutes";
import type { MinuteTemplate } from "@/lib/minute-template";
import { actionButton as btn, actionPrimaryButton as btnPrimary, actionSuccessButton as btnSuccess } from "@/components/ui/form-styles";

/* ----------------------------- Gaya bersama ----------------------------- */

const textareaClass =
  "min-h-24 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 read-only:bg-slate-50 read-only:text-slate-700 aria-[invalid=true]:border-red-400";

const btnSecondary = `${btn} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const btnWarning = `${btn} bg-amber-500 text-white hover:bg-amber-600`;
const btnDanger = `${btn} bg-red-600 text-white hover:bg-red-700`;

/** Status yang masih boleh disunting notulis. */
const EDITABLE: MinuteStatus[] = ["Belum dibuat", "Draf", "Revisi", "Ditolak"];

type Role = "notulis" | "pimpinan";

type DemoOutcome = { ok: true; version?: number; notice?: string } | { ok: false; message: string };

/**
 * Mode Demo: hak dan penyimpan berasal dari domain (identitas demo + kebijakan), bukan dari tombol simulasi peran.
 * Perintah memvalidasi ulang dan mencatat versi, peristiwa, audit, dan notifikasi di data yang sama.
 */
export type MinuteDemoBinding = {
  canEdit: boolean;
  canReview: boolean;
  canAmend: boolean;
  onSaveDraft: (content: MinuteContent) => DemoOutcome;
  onSubmit: (content: MinuteContent) => DemoOutcome;
  onReview: (decision: "approve" | "revise" | "reject", note: string) => DemoOutcome;
  onAmend: (reason: string) => DemoOutcome;
};

/**
 * Rapat database (produksi). `workflow` ada bila database mendukung pengajuan, tinjauan, dan amandemen; tanpanya hanya
 * draf yang tersimpan dan tombol alur tidak ditampilkan. Berhasil hanya dinyatakan setelah database mengonfirmasi.
 */
export type MinuteDatabaseBinding = {
  canEdit: boolean;
  /** Rapat terkunci (20270228000000): tidak ada yang dapat mengubah notulen, termasuk penanggung jawab utama. */
  locked?: boolean;
  /** Versi tersimpan (0 = belum ada) yang sesuai dengan isi awal editor. */
  version: number;
  people: readonly { id: string; name: string; label?: string; group?: string }[];
  onSave: (content: MinuteContent, expectedVersion: number) => Promise<{ ok: true; version: number } | { ok: false; message: string }>;
  workflow?: {
    canReview: boolean;
    canAmend: boolean;
    onSubmit: (content: MinuteContent, expectedVersion: number) => Promise<DemoOutcome>;
    onReview: (decision: "approve" | "revise" | "reject", note: string, expectedVersion: number) => Promise<DemoOutcome>;
    onAmend: (reason: string, expectedVersion: number) => Promise<DemoOutcome>;
  };
};

type SubmitErrors = {
  agenda?: string;
  conclusion?: string;
  decisions?: string;
};

export function MinuteEditor({
  meeting,
  initialMinute,
  demo,
  database,
  template,
  below,
}: {
  meeting: Meeting;
  initialMinute: Minute;
  demo?: MinuteDemoBinding;
  database?: MinuteDatabaseBinding;
  /** Template per jenis rapat (FR-019): petunjuk dan teks isian; tidak pernah mengubah isi notulen. */
  template?: MinuteTemplate;
  /** Bagian tambahan (lampiran, asisten AI) di kolom isi, tepat di bawah keputusan: sejajar dan tanpa ruang kosong. */
  below?: React.ReactNode;
}) {
  const toast = useToast();
  const listedPeople = usePeople();
  const people: readonly { id: string; name: string; label?: string; group?: string }[] = database?.people ?? listedPeople;
  const [savedVersion, setSavedVersion] = React.useState(database?.version ?? 0);
  const [saving, setSaving] = React.useState(false);
  const meetingActions = useVisibleActions().filter((a) => a.meetingId === meeting.id);
  const [saveError, setSaveError] = React.useState("");
  /*
    SIMULASI PERAN: sampai autentikasi Supabase tersedia, peran dipilih
    manual. Ganti dengan peran/hak akses dari sesi pengguna, dan tegakkan
    juga di server (Server Action + RLS), bukan hanya di UI.
  */
  const [role, setRole] = React.useState<Role>("notulis");

  const [status, setStatus] = React.useState<MinuteStatus>(initialMinute.status);
  const [content, setContent] = React.useState<MinuteContent>(initialMinute.content);
  const [versions, setVersions] = React.useState<MinuteVersion[]>(initialMinute.versions);
  const [localEvents, setEvents] = React.useState<MinuteEvent[]>(initialMinute.events);
  const events = database ? initialMinute.events : localEvents;
  const [approvedBy, setApprovedBy] = React.useState(initialMinute.approvedBy);
  const [approvedAt, setApprovedAt] = React.useState(initialMinute.approvedAt);

  const [viewVersion, setViewVersion] = React.useState<number | null>(null);
  const [attempted, setErrors] = React.useState<SubmitErrors>({});
  const [notice, setNotice] = React.useState("");
  const [reviewNote, setReviewNote] = React.useState("");
  const [reviewError, setReviewError] = React.useState("");
  const [amendOpen, setAmendOpen] = React.useState(false);
  const [amendReason, setAmendReason] = React.useState("");
  const [amendError, setAmendError] = React.useState("");

  const decisionKey = React.useRef(100);

  const actorName = role === "notulis" ? meeting.notetaker || "Notulis" : meeting.leader;
  const snapshot = viewVersion
    ? versions.find((version) => version.version === viewVersion)
    : undefined;
  const shown = snapshot ? snapshot.content : content;

  const canEdit = (database ? database.canEdit : demo ? demo.canEdit : role === "notulis") && EDITABLE.includes(status) && !snapshot;
  // Alasan "hanya baca" yang ditampilkan, dari yang paling menentukan.
  const readOnlyReason = database?.locked
    ? "rapat ini terkunci. Tidak ada yang dapat mengubah notulen, termasuk penanggung jawab utama."
    : snapshot
    ? "Anda sedang melihat versi lama. Tutup versi ini untuk kembali ke notulen terbaru."
    : meeting.status === "Dibatalkan"
      ? "rapat ini dibatalkan, jadi notulennya tidak dapat disusun. Pilih rapat lain."
      : status === "Disetujui"
        ? "notulen sudah disetujui dan terkunci. Perubahan hanya lewat amandemen oleh notulis atau pimpinan rapat."
        : !EDITABLE.includes(status)
          ? "notulen sedang menunggu tinjauan pimpinan rapat. Isinya terbuka lagi bila pimpinan meminta revisi."
          : database
            ? `hanya notulis yang ditunjuk (${meeting.notetaker || "belum ditetapkan"})${meeting.classification === "Umum" ? " atau peserta berjabatan Notulis" : ""} yang sudah tercatat hadir dan divalidasi penanggung jawab rapat yang dapat menyusunnya. Bila Anda notulisnya, isi kehadiran Anda di detail rapat, lalu minta penanggung jawab memvalidasinya.`
            : `hanya notulis rapat ini (${meeting.notetaker || "belum ditetapkan"}) yang dapat menyusunnya.`;
  const canSubmit = canEdit;
  const workflow = database?.workflow;
  const canReview = (database ? !!workflow?.canReview : demo ? demo.canReview : role === "pimpinan") && status === "Menunggu Tinjauan" && !snapshot;
  const canAmend = (database ? !!workflow?.canAmend : demo ? demo.canAmend : true) && status === "Disetujui" && !snapshot;

  const latestVersion = versions.length;
  const draftVersion = latestVersion + 1;

  /* ------------------------------ Util ------------------------------ */

  function logEvent(action: string, note?: string) {
    const now = new Date().toISOString();

    setEvents((current) => [
      { id: `${now}-${current.length}`, at: now, actor: actorName, action, note },
      ...current,
    ]);
  }

  function clearFeedback() {
    setNotice("");
    setErrors({});
  }

  /* ------------------------- Perubahan isi ------------------------- */

  function updateField(
    field: "conclusion" | "obstacles" | "recommendations",
    value: string,
  ) {
    setContent((current) => ({ ...current, [field]: value }));
    clearFeedback();
  }

  function updateNote(order: number, value: string, field: "discussion" | NoteDetailKey = "discussion") {
    setContent((current) => ({
      ...current,
      agendaNotes: current.agendaNotes.map((item) =>
        item.agendaOrder === order ? { ...item, [field]: value } : item,
      ),
    }));
    clearFeedback();
  }

  function addDecision() {
    // Database: ID unik antarsimpanan (nomor urut lokal akan bentrok setelah halaman dimuat ulang).
    const id = database ? crypto.randomUUID() : `d${decisionKey.current++}`;

    setContent((current) => ({
      ...current,
      decisions: [
        ...current.decisions,
        { id, text: "", basis: "", needsAction: true, category: "", ownerId: "" },
      ],
    }));
    clearFeedback();
  }

  function updateDecision(id: string, patch: Partial<MinuteDecision>) {
    setContent((current) => ({
      ...current,
      decisions: current.decisions.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
    clearFeedback();
  }

  function removeDecision(id: string) {
    setContent((current) => ({
      ...current,
      decisions: current.decisions.filter((item) => item.id !== id),
    }));
    clearFeedback();
  }

  /* ----------------------------- Alur kerja ----------------------------- */

  async function saveToDatabase(binding: MinuteDatabaseBinding) {
    setSaving(true);
    setSaveError("");

    try {
      const outcome = await binding.onSave(content, savedVersion);

      if (!outcome.ok) {
        setSaveError(outcome.message);
        toast.error(outcome.message);
        return;
      }

      setSavedVersion(outcome.version);
      setStatus((current) => (current === "Belum dibuat" ? "Draf" : current));
      toast.success("Draf notulen tersimpan.");
    } catch {
      const message = "Draf belum tersimpan. Periksa koneksi lalu coba lagi.";

      setSaveError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  /** Satu perintah alur pada satu waktu; hasil dinyatakan hanya setelah database menjawab. */
  async function runWorkflow(command: () => Promise<DemoOutcome>, onOk: (outcome: Extract<DemoOutcome, { ok: true }>) => void, onFail?: (message: string) => void) {
    if (saving) return;

    setSaving(true);
    setSaveError("");

    try {
      const outcome = await command();

      if (!outcome.ok) {
        onFail?.(outcome.message);
        toast.error(outcome.message);
        return;
      }

      onOk(outcome);
    } catch {
      toast.error("Perubahan belum tersimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  function saveDraft() {
    if (database) {
      setErrors({});
      void saveToDatabase(database);
      return;
    }

    if (demo) {
      const outcome = demo.onSaveDraft(content);

      setErrors({});

      if (!outcome.ok) {
        toast.error(outcome.message);
        return;
      }

      toast.success("Draf notulen tersimpan.");
      return;
    }

    if (status === "Belum dibuat") {
      setStatus("Draf");
      logEvent("Notulen dibuat");
    }

    // TODO: simpan ke Supabase lewat Server Action.
    setNotice(unsavedNotice("Draf diperbarui."));
    setErrors({});
  }

  /** Syarat pengajuan notulen; dipakai saat mengajukan dan untuk menghapus galat begitu isiannya sudah benar. */
  function checkSubmit(): SubmitErrors {
    const next: SubmitErrors = {};

    if (content.agendaNotes.some((item) => !item.discussion.trim())) {
      next.agenda = "Ringkasan pembahasan setiap agenda wajib diisi.";
    }
    if (!content.conclusion.trim()) {
      next.conclusion = "Kesimpulan rapat wajib diisi.";
    }
    if (content.decisions.some((item) => !item.text.trim())) {
      next.decisions = "Rumusan keputusan tidak boleh kosong. Isi atau hapus barisnya.";
    }

    return next;
  }

  // Galat yang ditampilkan hanya yang masih berlaku untuk isian saat ini.
  const wrongNow: SubmitErrors = Object.keys(attempted).length ? checkSubmit() : {};
  const errors: SubmitErrors = Object.fromEntries(Object.entries(wrongNow).filter(([key]) => key in attempted));

  function submitForReview() {
    const next = checkSubmit();

    setErrors(next);
    setNotice("");

    if (Object.keys(next).length > 0) return;

    if (workflow) {
      void runWorkflow(() => workflow.onSubmit(content, savedVersion), (o) => toast.success(`Versi ${o.version ?? draftVersion} diajukan dan menunggu tinjauan pimpinan rapat.`));
      return;
    }

    if (demo) {
      const outcome = demo.onSubmit(content);

      if (!outcome.ok) {
        toast.error(outcome.message);
        return;
      }

      toast.success(`Versi ${outcome.version ?? draftVersion} diajukan dan menunggu tinjauan pimpinan rapat.`);
      return;
    }

    const now = new Date().toISOString();
    const reason =
      status === "Revisi" || status === "Ditolak"
        ? "Perbaikan setelah tinjauan"
        : latestVersion > 0
          ? "Amandemen diajukan ulang"
          : "Diajukan untuk tinjauan";

    setVersions((current) => [
      ...current,
      {
        version: current.length + 1,
        savedAt: now,
        savedBy: actorName,
        reason,
        content,
      },
    ]);

    if (status === "Belum dibuat") logEvent("Notulen dibuat");

    setStatus("Menunggu Tinjauan");
    logEvent("Diajukan untuk tinjauan", `Versi ${draftVersion}`);
    setNotice(unsavedNotice(`Versi ${draftVersion} diajukan dan menunggu tinjauan pimpinan rapat.`));
    // TODO: server — kunci versi, kirim notifikasi ke pimpinan rapat.
  }

  function review(decision: "approve" | "revise" | "reject") {
    if (decision !== "approve" && !reviewNote.trim()) {
      setReviewError(
        decision === "revise"
          ? "Komentar wajib diisi saat meminta revisi."
          : "Alasan penolakan wajib diisi.",
      );
      return;
    }

    setReviewError("");

    if (workflow) {
      void runWorkflow(
        () => workflow.onReview(decision, reviewNote, savedVersion),
        (o) => {
          setReviewNote("");
          if (o.notice) toast.info(o.notice);
          toast.success(decision === "approve" ? "Notulen disetujui." : decision === "revise" ? "Revisi diminta; notulis diberi tahu." : "Notulen ditolak; notulis diberi tahu.");
        },
        setReviewError,
      );
      return;
    }

    if (demo) {
      const outcome = demo.onReview(decision, reviewNote);

      if (!outcome.ok) {
        setReviewError(outcome.message);
        toast.error(outcome.message);
        return;
      }

      setReviewNote("");
      if (outcome.notice) toast.info(outcome.notice);
      toast.success(decision === "approve" ? "Notulen disetujui." : decision === "revise" ? "Revisi diminta; notulis diberi tahu." : "Notulen ditolak; notulis diberi tahu.");
      return;
    }

    const labels = {
      approve: { status: "Disetujui", action: "Disetujui" },
      revise: { status: "Revisi", action: "Revisi diminta" },
      reject: { status: "Ditolak", action: "Ditolak" },
    } as const;

    const { status: nextStatus, action } = labels[decision];

    setStatus(nextStatus);
    logEvent(action, reviewNote.trim() || undefined);

    if (decision === "approve") {
      setApprovedBy(actorName);
      setApprovedAt(new Date().toISOString());
    }

    setReviewNote("");
    setNotice(unsavedNotice(`Notulen ${nextStatus.toLowerCase()}.`));
    // TODO: server — simpan ke tabel approvals + audit_logs, notifikasi notulis.
  }

  function startAmendment() {
    if (!amendReason.trim()) {
      setAmendError("Alasan amandemen wajib diisi.");
      return;
    }

    setAmendError("");

    if (workflow) {
      void runWorkflow(
        () => workflow.onAmend(amendReason, savedVersion),
        () => {
          setAmendReason("");
          setAmendOpen(false);
          toast.success("Amandemen dimulai. Versi yang disetujui tetap tersimpan di riwayat.");
        },
        setAmendError,
      );
      return;
    }

    if (demo) {
      const outcome = demo.onAmend(amendReason);

      if (!outcome.ok) {
        setAmendError(outcome.message);
        toast.error(outcome.message);
        return;
      }

      setAmendReason("");
      setAmendOpen(false);
      toast.success("Amandemen dimulai. Versi yang disetujui tetap tersimpan di riwayat.");
      return;
    }

    setStatus("Draf");
    setApprovedBy(undefined);
    setApprovedAt(undefined);
    logEvent("Amandemen dimulai", amendReason.trim());
    setAmendReason("");
    setAmendOpen(false);
    setNotice(
      `Amandemen dimulai. Versi ${latestVersion} yang disetujui tetap tersimpan di riwayat.`,
    );
  }

  // Cetak/PDF: isian diganti teks yang mengalir antarhalaman (tidak terpotong); dipulihkan setelah cetak.
  const printRoot = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let restore: (() => void) | null = null;
    const before = () => {
      // beforeprint dapat terpicu dua kali; pulihkan dulu agar salinan sebelumnya tidak tertinggal.
      restore?.();
      restore = printRoot.current ? mirrorControlsForPrint(printRoot.current) : null;
    };
    const after = () => {
      restore?.();
      restore = null;
    };

    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);

    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
      after();
    };
  }, []);

  /* ------------------------------- Tampilan ------------------------------- */

  return (
    <div ref={printRoot} className="space-y-6 xl:pr-[364px]" data-readonly={canEdit ? undefined : true}>
      <MinuteLetterhead />
      {/* HEADER */}
      <div className="space-y-3 print:space-y-1">
        <Link
          href="/minutes"
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700 print:hidden"
        >
          <ArrowLeft className="size-4" />
          Kembali ke daftar notulen
        </Link>

        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
          <div className="min-w-0">
            <p className="font-mono text-xs text-muted-foreground">{meeting.number}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              Notulen: {meeting.title}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {meetingTypeName(meeting)} · {unitNameOf(meeting)} ·{" "}
              {formatDate(meeting.date)}, {formatTimeRange(meeting.startTime, meeting.endTime)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={minuteStatusStyles[status]}>
              {status}
            </Badge>
            <Badge variant="outline" className="border-slate-200 bg-white text-slate-600">
              {latestVersion > 0 ? `Versi ${latestVersion}` : "Belum ada versi"}
              {EDITABLE.includes(status) && latestVersion > 0 ? ` · draf v${draftVersion}` : ""}
            </Badge>
            <Badge variant="outline" className={classificationStyles[meeting.classification]}>
              {meeting.classification === "Rahasia" && <Lock className="mr-1 size-3" />}
              {meeting.classification}
            </Badge>
          </div>
        </div>

        {/* SIMULASI PERAN (hanya prototipe produksi; Mode Demo memakai identitas akun demo) */}
        {!demo && !database && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-4 py-2.5 text-sm print:hidden">
          <span className="font-medium text-amber-800">Simulasi peran:</span>
          <div className="inline-flex rounded-lg border border-amber-200 bg-white p-0.5">
            {(
              [
                ["notulis", `Notulis (${meeting.notetaker || "—"})`],
                ["pimpinan", `Pimpinan rapat (${meeting.leader})`],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={role === value}
                onClick={() => setRole(value)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  role === value
                    ? "bg-amber-500 text-white"
                    : "text-amber-800 hover:bg-amber-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs text-amber-700">
            Hanya untuk uji alur; akan diganti hak akses dari sesi masuk.
          </span>
        </div>
        )}
      </div>

      {/* BANNER KONDISI */}
      {snapshot && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 print:hidden"
        >
          <span>
            Menampilkan <strong>versi {snapshot.version}</strong> (hanya baca), disimpan{" "}
            {formatDateTime(snapshot.savedAt)} oleh {snapshot.savedBy}.
          </span>
          <button type="button" onClick={() => setViewVersion(null)} className={`${btnSecondary} btn-neutral`}>
            Kembali ke versi aktif
          </button>
        </div>
      )}

      {status === "Disetujui" && !snapshot && (
        <div role="status" data-print-keep className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <span>
            Notulen disetujui oleh <strong>{approvedBy}</strong>
            {approvedAt ? ` pada ${formatDateTime(approvedAt)}` : ""} dan terkunci (hanya baca).
            Perubahan hanya lewat amandemen yang tercatat di riwayat.
          </span>
        </div>
      )}

      {(status === "Revisi" || status === "Ditolak") && !snapshot && (
        <div role="status" className="rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800">
          <strong>{status === "Revisi" ? "Revisi diminta." : "Notulen ditolak."}</strong>{" "}
          {events.find((e) => e.action === "Revisi diminta" || e.action === "Ditolak")?.note}
        </div>
      )}


      {saveError && (
        <p role="alert" data-form-error className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 print:hidden">
          {saveError}
        </p>
      )}

      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 print:hidden">
          {notice}
        </div>
      )}

      <p className={`flex flex-wrap items-center gap-2 rounded-lg border px-4 py-3 text-sm print:hidden ${canEdit ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-slate-300 bg-slate-100 text-slate-700"}`}>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${canEdit ? "bg-emerald-600 text-white" : "bg-slate-600 text-white"}`}>{canEdit ? "Bisa diisi" : "Hanya baca"}</span>
        {canEdit
          ? "Kolom berbingkai putih dapat Anda ketik. Tekan Simpan draf agar tidak hilang."
          : `Tidak dapat diubah karena ${readOnlyReason}`}
      </p>

      <div className="grid grid-cols-1 gap-6">
        {/* ============================ ISI ============================ */}
        <div className="space-y-6">
          <MinutePrintSections part="header" meeting={meeting} actions={meetingActions} />

          {/* PEMBAHASAN PER AGENDA */}
          <Card className="border-card-edge shadow-sm">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="text-base">Pembahasan per Agenda</CardTitle>
              {template?.hint && <p className="text-xs text-muted-foreground print:hidden">{template.hint}</p>}
              {errors.agenda && (
                <p role="alert" className="text-xs text-red-600">{errors.agenda}</p>
              )}
            </CardHeader>
            <CardContent className="space-y-5 p-5">
              {meeting.agenda.map((agenda) => {
                const note = shown.agendaNotes.find((n) => n.agendaOrder === agenda.order);
                const missing = !!errors.agenda && !note?.discussion.trim();
                const id = `agenda-${agenda.order}`;

                return (
                  <div key={agenda.order} className="space-y-1.5">
                    <label htmlFor={id} className="flex items-start gap-3 text-sm font-medium text-slate-800">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-blue-700">
                        {agenda.order}
                      </span>
                      <span>
                        {agenda.topic}
                        <span className="block text-xs font-normal text-muted-foreground">
                          Pemilik agenda: {agenda.owner || "—"}
                        </span>
                      </span>
                    </label>
                    <textarea
                      id={id}
                      value={note?.discussion ?? ""}
                      readOnly={!canEdit}
                      aria-invalid={missing}
                      onChange={(e) => updateNote(agenda.order, e.target.value)}
                      placeholder={canEdit ? template?.placeholders?.discussion ?? "Ringkasan diskusi, data yang dibahas, dan masukan peserta." : "Tidak diisi"}
                      className={textareaClass}
                    />
                    <details open={NOTE_DETAILS.some(([key]) => !!note?.[key]) || undefined} className={NOTE_DETAILS.some(([key]) => !!note?.[key]) ? "" : "print:hidden"}>
                      <summary className="cursor-pointer text-xs font-medium text-blue-700 print:hidden">Rincian pembahasan (opsional)</summary>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2 print:grid-cols-1">
                        {NOTE_DETAILS.map(([key, label]) => (
                          <label key={key} className={`space-y-1 text-xs font-medium text-slate-600 ${note?.[key] ? "" : "print:hidden"}`}>
                            {label}
                            <textarea
                              value={note?.[key] ?? ""}
                              readOnly={!canEdit}
                              maxLength={5000}
                              placeholder={canEdit ? template?.placeholders?.[key] : "Tidak diisi"}
                              aria-label={`${label} agenda ${agenda.order}`}
                              onChange={(e) => updateNote(agenda.order, e.target.value, key)}
                              className={textareaClass}
                            />
                          </label>
                        ))}
                      </div>
                    </details>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* KESIMPULAN, KENDALA, REKOMENDASI */}
          <Card className="border-card-edge shadow-sm">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="text-base">Kesimpulan, Kendala, dan Rekomendasi</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5 p-5">
              <div className="space-y-1.5">
                <label htmlFor="conclusion" className="text-sm font-medium text-slate-700">
                  Kesimpulan <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="conclusion"
                  value={shown.conclusion}
                  readOnly={!canEdit}
                  aria-invalid={!!errors.conclusion}
                  onChange={(e) => updateField("conclusion", e.target.value)}
                  placeholder={canEdit ? template?.placeholders?.conclusion ?? "Hasil pembahasan yang disepakati." : "Tidak diisi"}
                  className={textareaClass}
                />
                {errors.conclusion && (
                  <p role="alert" className="text-xs text-red-600">{errors.conclusion}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="obstacles" className="text-sm font-medium text-slate-700">
                  Kendala / isu
                </label>
                <textarea
                  id="obstacles"
                  value={shown.obstacles}
                  readOnly={!canEdit}
                  placeholder={canEdit ? template?.placeholders?.obstacles : "Tidak diisi"}
                  onChange={(e) => updateField("obstacles", e.target.value)}
                  className={`${textareaClass} min-h-20`}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="recommendations" className="text-sm font-medium text-slate-700">
                  Rekomendasi
                </label>
                <textarea
                  id="recommendations"
                  value={shown.recommendations}
                  readOnly={!canEdit}
                  placeholder={canEdit ? template?.placeholders?.recommendations : "Tidak diisi"}
                  onChange={(e) => updateField("recommendations", e.target.value)}
                  className={`${textareaClass} min-h-20`}
                />
              </div>
            </CardContent>
          </Card>

          {/* KEPUTUSAN */}
          <Card className="border-card-edge shadow-sm">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="text-base">Keputusan Rapat ({shown.decisions.length})</CardTitle>
              <p className="text-xs text-muted-foreground">
                Keputusan yang membutuhkan tindak lanjut perlu dibuatkan tindak lanjut (PIC dan batas waktu) di modul
                Tindak Lanjut. Notulen baru dapat disetujui setelah setiap keputusan yang membutuhkan tindak lanjut memilikinya.
                {database && " Penanggung jawab keputusan dipilih dari peserta rapat dan orang di lingkup unit rapat (rapat Rahasia: hanya peserta)."}
              </p>
              {errors.decisions && (
                <p role="alert" className="text-xs text-red-600">{errors.decisions}</p>
              )}
            </CardHeader>
            <CardContent className="space-y-4 p-5">
              {shown.decisions.length === 0 && (
                <p className="text-sm text-muted-foreground">Belum ada keputusan dicatat.</p>
              )}

              {shown.decisions.map((decision, index) => (
                <div key={decision.id} className="space-y-3 rounded-lg border border-slate-200 p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-purple-50 text-xs font-semibold text-purple-700">
                      {index + 1}
                    </span>

                    <div className="min-w-0 flex-1 space-y-3">
                      <Input
                        aria-label={`Rumusan keputusan ${index + 1}`}
                        placeholder={canEdit ? "Rumusan keputusan" : "Tidak diisi"}
                        value={decision.text}
                        readOnly={!canEdit}
                        onChange={(e) => updateDecision(decision.id, { text: e.target.value })}
                        maxLength={300}
                      />
                      <Input
                        aria-label={`Dasar atau pertimbangan keputusan ${index + 1}`}
                        placeholder={canEdit ? "Dasar / pertimbangan" : "Tidak diisi"}
                        value={decision.basis}
                        readOnly={!canEdit}
                        onChange={(e) => updateDecision(decision.id, { basis: e.target.value })}
                        maxLength={300}
                      />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          aria-label={`Kategori keputusan ${index + 1}`}
                          placeholder={canEdit ? "Kategori (opsional)" : "Tidak diisi"}
                          value={decision.category ?? ""}
                          readOnly={!canEdit}
                          onChange={(e) => updateDecision(decision.id, { category: e.target.value })}
                          maxLength={60}
                        />
                        <select
                          aria-label={`Penanggung jawab keputusan ${index + 1}`}
                          value={decision.ownerId ?? ""}
                          disabled={!canEdit}
                          onChange={(e) => updateDecision(decision.id, { ownerId: e.target.value })}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 disabled:bg-slate-50"
                        >
                          <option value="">Penanggung jawab keputusan (opsional)</option>
                          {/* Produksi: dikelompokkan (peserta, lingkup unit); Demo: daftar datar seperti sebelumnya. */}
                          {people.some((p) => p.group)
                            ? [...new Set(people.map((p) => p.group ?? ""))].map((group) => (
                                <optgroup key={group} label={group}>
                                  {people.filter((p) => (p.group ?? "") === group).map((p) => <option key={p.id} value={p.id}>{p.label ?? p.name}</option>)}
                                </optgroup>
                              ))
                            : people.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label ?? p.name}
                                </option>
                              ))}
                        </select>
                      </div>
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={decision.needsAction}
                          disabled={!canEdit}
                          onChange={(e) =>
                            updateDecision(decision.id, { needsAction: e.target.checked })
                          }
                          className="size-4 rounded border-slate-300 accent-blue-600"
                        />
                        Memerlukan tindak lanjut <span className="font-normal text-slate-600">(perlu dibuatkan tugas sebelum notulen disetujui)</span>
                      </label>
                    </div>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => removeDecision(decision.id)}
                        aria-label={`Hapus keputusan ${index + 1}`} title={`Hapus keputusan ${index + 1}`}
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg transition btn-danger"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {canEdit && (
                <button type="button" onClick={addDecision} className={`${btnSecondary} btn-create`}>
                  <Plus className="size-4" />
                  Tambah keputusan
                </button>
              )}
            </CardContent>
          </Card>

          <MinutePrintSections part="actions" meeting={meeting} actions={meetingActions} versions={versions} />

          {/* AKSI NOTULIS */}
          {canSubmit && (
            <div className="flex flex-col gap-3 sm:flex-row sm:justify-end print:hidden">
              {database && (saving || !workflow) && <p role="status" className="self-center text-xs text-muted-foreground">{saving ? "Menyimpan…" : "Pengajuan untuk tinjauan belum tersedia."}</p>}
              <button type="button" onClick={saveDraft} disabled={saving} className={`${btnSecondary} btn-primary`}>
                Simpan draf
              </button>
              {(!database || workflow) && (
                <button type="button" onClick={submitForReview} disabled={saving} className={`${btnPrimary} btn-primary`}>
                  <Send className="size-4" />
                  Kirim untuk tinjauan (v{draftVersion})
                </button>
              )}
            </div>
          )}
          {below}
        </div>

        {/* ======================== PANEL SAMPING ========================
            Layar lebar (xl): panel tetap di sisi kanan seperti sidebar kiri; tidak ikut bergeser saat halaman digulir (isinya
            menggulir sendiri bila panjang) dan tombol cetak selalu terlihat di dasarnya. Seluruh isi halaman diberi ruang di kanan
            (xl:pr-[364px]) agar judul dan banner tidak tertutup. Layar sempit: panel mengalir biasa dan hanya tombol cetak yang melayang.
            (sticky tidak dipakai: penggulir halaman ini adalah <main>.) */}
        <div className="space-y-6 xl:contents">
        <div className="flex flex-col gap-3 xl:fixed xl:bottom-6 xl:right-6 xl:top-[5.5rem] xl:w-[340px]">
        <div className="min-w-0 space-y-6 xl:flex-1 xl:overflow-y-auto xl:pb-1 xl:pl-1 xl:pr-2">
          {/* REVIEW PIMPINAN */}
          {canReview && (
            <Card className="border-amber-200 shadow-sm print:hidden">
              <CardHeader className="border-b bg-card-header">
                <CardTitle className="text-base">Tinjauan Pimpinan Rapat</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-5">
                <label htmlFor="review-note" className="text-sm font-medium text-slate-700">
                  Komentar
                </label>
                <textarea
                  id="review-note"
                  value={reviewNote}
                  onChange={(e) => {
                    setReviewNote(e.target.value);
                    setReviewError("");
                  }}
                  aria-invalid={!!reviewError}
                  placeholder="Wajib diisi untuk revisi atau penolakan."
                  className={textareaClass}
                />
                {reviewError && (
                  <p role="alert" className="text-xs text-red-600">{reviewError}</p>
                )}

                <div className="grid gap-2">
                  <button type="button" onClick={() => review("approve")} className={`${btnSuccess} btn-success`}>
                    <CheckCircle2 className="size-4" />
                    Setujui
                  </button>
                  <button type="button" onClick={() => review("revise")} className={`${btnWarning} btn-edit`}>
                    <RotateCcw className="size-4" />
                    Minta revisi
                  </button>
                  <button type="button" onClick={() => review("reject")} className={`${btnDanger} btn-danger`}>
                    <XCircle className="size-4" />
                    Tolak
                  </button>
                </div>
              </CardContent>
            </Card>
          )}

          {!database && role === "pimpinan" && status === "Menunggu Tinjauan" && snapshot && (
            <p className="text-xs text-muted-foreground print:hidden">
              Kembali ke versi aktif untuk melakukan tinjauan.
            </p>
          )}

          {/* AMANDEMEN */}
          {canAmend && (
            <Card className="border-card-edge shadow-sm print:hidden">
              <CardHeader className="border-b bg-card-header">
                <CardTitle className="text-base">Amandemen</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-5">
                {!amendOpen ? (
                  <>
                    <p className="text-sm text-muted-foreground">
                      Notulen yang disetujui tidak dapat diubah langsung. Ajukan
                      amandemen untuk membuat versi baru.
                    </p>
                    <button type="button" onClick={() => setAmendOpen(true)} className={`${btnSecondary} btn-edit`}>
                      Ajukan amandemen
                    </button>
                  </>
                ) : (
                  <>
                    <label htmlFor="amend-reason" className="text-sm font-medium text-slate-700">
                      Alasan amandemen <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      id="amend-reason"
                      value={amendReason}
                      onChange={(e) => {
                        setAmendReason(e.target.value);
                        setAmendError("");
                      }}
                      aria-invalid={!!amendError}
                      className={textareaClass}
                    />
                    {amendError && (
                      <p role="alert" className="text-xs text-red-600">{amendError}</p>
                    )}
                    <div className="flex gap-2">
                      <button type="button" onClick={startAmendment} className={`${btnPrimary} btn-edit`}>
                        Mulai amandemen
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAmendOpen(false);
                          setAmendError("");
                        }}
                        className={`${btnSecondary} btn-neutral`}
                      >
                        Batal
                      </button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* RIWAYAT VERSI */}
          <Card className="border-card-edge shadow-sm print:hidden">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="size-4 text-blue-600" />
                Versi
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {versions.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">
                  Versi pertama dibuat saat notulen dikirim untuk tinjauan.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {[...versions].reverse().map((version) => (
                    <li key={version.version} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800">
                          Versi {version.version}
                          {version.version === latestVersion && (
                            <span className="ml-2 text-xs font-normal text-emerald-600">terbaru</span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {version.reason} · {version.savedBy}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateTime(version.savedAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewVersion(version.version)}
                        aria-label={`Lihat versi ${version.version}`} title={`Lihat versi ${version.version}`}
                        aria-pressed={viewVersion === version.version}
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition btn-info"
                      >
                        <Eye className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* RIWAYAT AKTIVITAS */}
          <Card className="border-card-edge shadow-sm print:hidden">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="text-base">Riwayat Aktivitas</CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              {events.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada aktivitas.</p>
              ) : (
                <ol className="relative space-y-4 border-l border-slate-200 pl-5">
                  {events.map((event) => (
                    <li key={event.id} className="relative">
                      <span className="absolute -left-[26px] top-1.5 size-2.5 rounded-full border-2 border-white bg-blue-500" />
                      <p className="text-sm font-medium text-slate-800">{event.action}</p>
                      <p className="text-xs text-muted-foreground">
                        {event.actor} · {formatDateTime(event.at)}
                      </p>
                      {event.note && (
                        <p className="mt-1 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                          {event.note}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          </div>

          <div className="print:hidden fixed bottom-20 right-6 z-30 xl:static xl:z-auto xl:shrink-0 xl:self-start">
            <button type="button" onClick={() => window.print()} className={`${btnSecondary} btn-export shadow-lg xl:shadow-sm`}>
              <Printer className="size-4" />
              Cetak / simpan PDF
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}