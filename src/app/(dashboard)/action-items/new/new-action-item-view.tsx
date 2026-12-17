"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "@/components/app-link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PRIORITIES, todayJakarta, type Priority } from "@/lib/actions";
import type { Meeting } from "@/lib/meeting-data/model";
import { useMinuteLookup, useOrgNodes, usePeople } from "@/components/auth/data-source";
import { peopleInMeetingScope } from "@/lib/participant-scope";
import { primaryButton, secondaryButton, textareaClass } from "@/components/ui/form-styles";
import { Field } from "@/components/ui/form-field";

const controlClass =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-red-400 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";

type FormErrors = Partial<Record<"title" | "pic" | "deadline" | "verifier", string>>;

/**
 * Pembungkus: membaca ?meeting= dan ?decision= (dari tombol "Tindak lanjut"
 * di halaman Keputusan) untuk mengisi form. useSearchParams wajib di <Suspense>.
 */
/** Isi formulir yang dikirim ke penyimpan (Mode Demo). Nama hanya tampilan; penyimpan memetakannya ke ID. */
export type ActionFormPayload = {
  title: string;
  meetingId: string;
  decisionId: string;
  pic: string;
  supporters: string[];
  deadline: string;
  /** Jam batas "HH:mm" (WIB). PRD 8.2: deadline = tanggal dan waktu. */
  deadlineTime: string;
  priority: Priority;
  expectedResult: string;
  verifier: string;
};

export type ActionFormResult = { ok: true; actionId: string } | { ok: false; message: string; field?: string };

type Save = (payload: ActionFormPayload) => ActionFormResult | Promise<ActionFormResult>;
/** `savedNote`: keterangan pada layar berhasil (berbeda untuk Mode Demo dan database). */
type FormProps = { meetings: Meeting[]; onSave?: Save; savedNote?: string };

export function NewActionItemView({ meetings, onSave, savedNote }: FormProps) {
  return (
    <Suspense fallback={null}>
      <FormFromUrl meetings={meetings} onSave={onSave} savedNote={savedNote} />
    </Suspense>
  );
}

function FormFromUrl({ meetings, onSave, savedNote }: FormProps) {
  const params = useSearchParams();
  const meetingId = params.get("meeting") ?? "";
  const decisionId = params.get("decision") ?? "";

  return (
    <NewActionItemForm
      key={`${meetingId}:${decisionId}`}
      initialMeetingId={meetings.some((m) => m.id === meetingId) ? meetingId : ""}
      initialDecisionId={decisionId}
      meetings={meetings}
      onSave={onSave}
      savedNote={savedNote}
    />
  );
}

function NewActionItemForm({
  initialMeetingId,
  initialDecisionId,
  meetings: MEETINGS,
  onSave,
  savedNote = "Tersimpan di data demo; PIC dan pendukung menerima notifikasi, dan tugas terhubung ke rapat dan keputusan asal.",
}: {
  initialMeetingId: string;
  initialDecisionId: string;
  meetings: Meeting[];
  onSave?: Save;
  savedNote?: string;
}) {
  const everyone = usePeople();
  const orgNodes = useOrgNodes();
  const getMinute = useMinuteLookup();
  // Hanya rapat yang boleh dilihat pengguna yang dapat dipilih (data dummy; RLS menentukan nanti).
  const initialMeeting = initialMeetingId ? MEETINGS.find((m) => m.id === initialMeetingId) : undefined;
  const initialDecision = getMinute(initialMeetingId)?.content.decisions.find(
    (d) => d.id === initialDecisionId && d.needsAction,
  );

  const [title, setTitle] = React.useState(
    initialDecision ? `Menindaklanjuti: ${initialDecision.text}` : "",
  );
  const [meetingId, setMeetingId] = React.useState(initialMeetingId);
  const [decisionId, setDecisionId] = React.useState(initialDecision ? initialDecisionId : "");
  const [pic, setPic] = React.useState("");
  const [supporters, setSupporters] = React.useState<string[]>([]);
  const [deadline, setDeadline] = React.useState("");
  const [deadlineTime, setDeadlineTime] = React.useState("");
  const [priority, setPriority] = React.useState<Priority>("Normal");
  const [expectedResult, setExpectedResult] = React.useState("");
  const [verifier, setVerifier] = React.useState(initialMeeting?.leader ?? "");

  /** Galat saat terakhir dikirim; yang ditampilkan hanya yang masih berlaku (lihat `errors` di bawah). */
  const [attempted, setErrors] = React.useState<FormErrors>({});
  /** Isian saat server menolak sebuah kolom: galatnya hilang begitu isian diubah. */
  const [rejectedAt, setRejectedAt] = React.useState("");
  const [saved, setSaved] = React.useState(false);
  const [savedId, setSavedId] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState("");

  const today = todayJakarta();
  const decisions = (getMinute(meetingId)?.content.decisions ?? []).filter((d) => d.needsAction);

  function handleMeetingChange(value: string) {
    setMeetingId(value);
    setDecisionId(""); // keputusan milik rapat lama tidak berlaku lagi

    const leader = MEETINGS.find((m) => m.id === value)?.leader;
    if (leader && !verifier) setVerifier(leader);
  }

  function handleDecisionChange(value: string) {
    setDecisionId(value);

    const decision = decisions.find((d) => d.id === value);
    if (decision && !title.trim()) setTitle(`Menindaklanjuti: ${decision.text}`);
  }

  function toggleSupporter(name: string) {
    setSupporters((current) =>
      current.includes(name) ? current.filter((x) => x !== name) : [...current, name],
    );
  }

  /** Aturan PRD: tindak lanjut wajib punya judul, PIC, dan deadline. */
  function validate(): FormErrors {
    const next: FormErrors = {};

    if (!title.trim()) next.title = "Judul tindak lanjut wajib diisi.";
    if (!pic) next.pic = "PIC wajib dipilih.";
    if (!deadline) next.deadline = "Tanggal batas waktu wajib diisi.";
    else if (!deadlineTime) next.deadline = "Jam batas waktu wajib diisi.";
    else if (deadline < today) next.deadline = "Batas waktu tidak boleh sebelum hari ini.";
    if (!verifier) next.verifier = "Verifikator wajib dipilih.";

    return next;
  }

  // Pilihan orang dibatasi pada cakupan rapat asal; instruksi langsung (tanpa rapat) tidak punya cakupan.
  const PEOPLE = peopleInMeetingScope(everyone, orgNodes, MEETINGS.find((m) => m.id === meetingId)?.orgNodeId);
  const fieldsNow = JSON.stringify([title, pic, deadline, deadlineTime, verifier]);
  const stillWrong = validate();
  const errors: FormErrors = Object.fromEntries(
    Object.entries(attempted).flatMap(([key, message]) => {
      const current = stillWrong[key as keyof FormErrors];

      return current ? [[key, current]] : rejectedAt === fieldsNow ? [[key, message]] : [];
    }),
  );

  const sending = React.useRef(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const result = validate();
    setErrors(result);
    setRejectedAt("");

    if (Object.keys(result).length > 0) {
      document.getElementById(`field-${Object.keys(result)[0]}`)?.focus();
      return;
    }

    setSubmitError("");

    if (onSave) {
      // Mode Demo: perintah bisnis memvalidasi ulang, memeriksa kewenangan, membuat nomor, audit, dan notifikasi.
      if (sending.current) return;

      sending.current = true;
      let outcome: ActionFormResult;

      try {
        outcome = await onSave({ title, meetingId, decisionId, pic, supporters, deadline, deadlineTime, priority, expectedResult, verifier });
      } catch {
        outcome = { ok: false, message: "Tindak lanjut belum tersimpan. Periksa koneksi lalu coba lagi." };
      } finally {
        sending.current = false;
      }

      if (!outcome.ok) {
        if (outcome.field && ["title", "pic", "deadline", "verifier"].includes(outcome.field)) {
          setErrors({ [outcome.field]: outcome.message } as FormErrors);
          setRejectedAt(fieldsNow);
        }

        setSubmitError(outcome.message);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      setSavedId(outcome.actionId);
    }

    // Tanpa onSave (prototipe): TODO simpan lewat Server Action (validasi ulang di server, nomor AI-xxx
    // dibuat database, audit_logs, notifikasi ke PIC dan pendukung).
    setSaved(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (saved) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card className="border-emerald-200 shadow-sm">
          <CardContent className="space-y-4 p-8 text-center">
            <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
            <h1 className="text-xl font-bold">{savedId ? "Tindak lanjut berhasil dibuat" : "Data tindak lanjut lolos validasi"}</h1>
            <p className="text-sm text-muted-foreground">
              {savedId
                ? savedNote
                : "Form belum tersambung ke backend, jadi tindak lanjut ini belum benar-benar tersimpan."}
            </p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row">
              <Link href={savedId ? `/action-items/${savedId}` : "/action-items"} className={`${primaryButton} btn-neutral`}>{savedId ? "Lihat tindak lanjut" : "Kembali ke tindak lanjut"}</Link>
              {!savedId && <button type="button" onClick={() => setSaved(false)} className={`${secondaryButton} btn-neutral`}>Ubah lagi</button>}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-3">
        <Link href="/action-items" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700">
          <ArrowLeft className="size-4" />
          Kembali ke tindak lanjut
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Buat Tindak Lanjut</h1>
          <p className="text-sm text-muted-foreground">
            Kolom bertanda <span className="text-red-500">*</span> wajib diisi.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {errorCount > 0 && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Terdapat {errorCount} isian yang perlu diperbaiki.
          </div>
        )}

        {submitError && (
          <div role="alert" data-form-error className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {submitError}
          </div>
        )}

        <Card className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Sumber</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 p-5 sm:grid-cols-2">
            <Field id="field-meeting" label="Rapat" hint="Kosongkan untuk instruksi langsung.">
              <select
                id="field-meeting"
                value={meetingId}
                onChange={(e) => handleMeetingChange(e.target.value)}
                className={controlClass}
              >
                <option value="">Tanpa rapat (instruksi langsung)</option>
                {MEETINGS.map((m) => (
                  <option key={m.id} value={m.id}>{m.title}</option>
                ))}
              </select>
            </Field>

            <Field
              id="field-decision"
              label="Keputusan"
              hint={
                meetingId && decisions.length === 0
                  ? "Rapat ini belum memiliki keputusan yang perlu tindak lanjut."
                  : undefined
              }
            >
              <select
                id="field-decision"
                value={decisionId}
                onChange={(e) => handleDecisionChange(e.target.value)}
                disabled={!meetingId || decisions.length === 0}
                className={controlClass}
              >
                <option value="">{meetingId ? "Tidak terkait keputusan" : "Pilih rapat dahulu"}</option>
                {decisions.map((d) => (
                  <option key={d.id} value={d.id}>{d.text}</option>
                ))}
              </select>
            </Field>
          </CardContent>
        </Card>

        <Card className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Detail Tugas</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 p-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field id="field-title" label="Judul tugas" required error={errors.title}>
                <Input
                  id="field-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  aria-invalid={!!errors.title}
                  aria-describedby={errors.title ? "field-title-error" : undefined}
                  maxLength={200}
                  placeholder="Apa yang harus dikerjakan?"
                />
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Field id="field-expected" label="Hasil yang diharapkan">
                <textarea
                  id="field-expected"
                  value={expectedResult}
                  onChange={(e) => setExpectedResult(e.target.value)}
                  className={textareaClass}
                  maxLength={500}
                  placeholder="Bentuk hasil atau bukti yang dianggap selesai."
                />
              </Field>
            </div>

            <Field id="field-pic" label="PIC" required error={errors.pic}>
              <select
                id="field-pic"
                value={pic}
                onChange={(e) => setPic(e.target.value)}
                aria-invalid={!!errors.pic}
                aria-describedby={errors.pic ? "field-pic-error" : undefined}
                className={controlClass}
              >
                <option value="">Pilih PIC…</option>
                {PEOPLE.filter((p) => !p.isCeo).map((p) => (
                  <option key={p.id} value={p.name}>{p.name} — {p.position}</option>
                ))}
              </select>
            </Field>

            <Field id="field-deadline" label="Batas Waktu (tanggal dan jam, WIB)" required error={errors.deadline}>
              <div className="flex gap-2">
                <Input
                  id="field-deadline"
                  type="date"
                  min={today}
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  aria-invalid={!!errors.deadline}
                  aria-describedby={errors.deadline ? "field-deadline-error" : undefined}
                />
                <Input
                  id="field-deadline-time"
                  type="time"
                  aria-label="Jam batas waktu"
                  value={deadlineTime}
                  onChange={(e) => setDeadlineTime(e.target.value)}
                  aria-invalid={!!errors.deadline}
                  className="w-32"
                />
              </div>
            </Field>

            <Field id="field-priority" label="Prioritas">
              <select
                id="field-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className={controlClass}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Field>

            <Field
              id="field-verifier"
              label="Verifikator"
              required
              error={errors.verifier}
              hint="Yang memastikan tugas benar-benar selesai."
            >
              <select
                id="field-verifier"
                value={verifier}
                onChange={(e) => setVerifier(e.target.value)}
                aria-invalid={!!errors.verifier}
                aria-describedby={errors.verifier ? "field-verifier-error" : undefined}
                className={controlClass}
              >
                <option value="">Pilih verifikator…</option>
                {PEOPLE.map((p) => (
                  <option key={p.id} value={p.name}>{p.name} — {p.position}</option>
                ))}
              </select>
            </Field>

            <fieldset className="sm:col-span-2">
              <legend className="text-sm font-medium text-slate-700">
                Pendukung{" "}
                <span className="font-normal text-muted-foreground">({supporters.length} dipilih)</span>
              </legend>
              <div className="mt-2 grid max-h-48 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2">
                {PEOPLE.filter((p) => p.name !== pic).map((p) => {
                  const checked = supporters.includes(p.name);

                  return (
                    <label
                      key={p.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-sm transition hover:bg-blue-50 ${checked ? "bg-blue-50" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSupporter(p.name)}
                        className="mt-0.5 size-4 rounded border-slate-300 accent-blue-600"
                      />
                      <span>
                        <span className="block font-medium text-slate-800">{p.name}</span>
                        <span className="block text-xs text-muted-foreground">{p.position}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link href="/action-items" className={`${secondaryButton} btn-neutral`}>Batal</Link>
          <button type="submit" className={`${primaryButton} btn-primary`}>Simpan Tindak Lanjut</button>
        </div>
      </form>
    </div>
  );
}