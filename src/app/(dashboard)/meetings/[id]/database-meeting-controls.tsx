"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { addManagerAction, advanceMeetingAction, confirmAttendanceAction, grantAccessAction, removeManagerAction, replaceAbsentLeaderAction, revokeAccessAction, setAttendanceAction, setNotetakerAction, setPrimaryAction, transferManagerAction } from "@/app/(dashboard)/meetings/actions";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { OwnAttendance } from "@/components/meetings/own-attendance";
import type { Meeting } from "@/lib/meeting-data/model";

const small = "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-50";

/**
 * Kontrol untuk rapat yang dibaca dari DATABASE (meeting.source === "database"): mulai/selesaikan rapat, isi kehadiran sendiri,
 * tetapkan notulis, penanggung jawab, dan izin akses. Pembatalan ada pada tombol di atas halaman.
 * Hanya petunjuk tampilan: setiap aksi diotorisasi ulang di server dan oleh fungsi database. Tidak dipakai Mode Demo.
 */
export function DatabaseMeetingControls({ ceoIds = [], meeting, canManage, currentUserId, people, sharePeople = [], access, canManageAccess, managers, isPrimary = false, eligibleGrantees = [], editGrants = false, managerCandidates }: { /** CEO sudah otomatis melihat semua rapat, jadi tidak ditawarkan pada pemberian izin akses. */ ceoIds?: readonly string[]; meeting: Meeting; canManage: boolean; currentUserId: string; people: readonly { id: string; label: string }[]; sharePeople?: readonly { id: string; label: string }[]; access: readonly { userId: string; name: string; note: string | null; canEdit?: boolean }[]; canManageAccess: boolean; managers: readonly { userId: string; name: string; isPrimary?: boolean }[]; /** Penanggung jawab utama: mengatur penanggung jawab dan mengalihkan peran utama. */ isPrimary?: boolean; eligibleGrantees?: readonly string[]; /** Aturan utama dan izin edit tersedia di database. */ editGrants?: boolean; /** Hanya yang layak menjadi penanggung jawab. */ managerCandidates?: readonly { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [notetakerChoice, setNotetakerChoice] = React.useState("");
  const [grantee, setGrantee] = React.useState("");
  const [leaderChoice, setLeaderChoice] = React.useState("");
  const [grantNote, setGrantNote] = React.useState("");
  const [successor, setSuccessor] = React.useState("");
  const [grantEdit, setGrantEdit] = React.useState(false);
  const confirm = useConfirmDialog();

  const isParticipant = meeting.participantIds?.includes(currentUserId) ?? false;
  const myIndex = meeting.participantIds?.indexOf(currentUserId) ?? -1;
  const myStatus = myIndex >= 0 ? meeting.participants[myIndex]?.attendance : undefined;
  const myNote = (myIndex >= 0 ? meeting.participants[myIndex]?.note : "") ?? "";
  // Sama dengan database dan Mode Demo: pimpinan rapat atau pengelola, satu arah.
  const mayAdvance = canManage || meeting.leaderId === currentUserId;
  const next = !mayAdvance ? null : meeting.status === "Dijadwalkan" ? ({ to: "berlangsung", label: "Mulai rapat", done: "Rapat berhasil dimulai." } as const) : meeting.status === "Berlangsung" ? ({ to: "selesai", label: "Selesaikan rapat", done: "Rapat berhasil diselesaikan." } as const) : null;

  // Sama dengan database dan Mode Demo: hanya pengelola, kapan pun selama rapat belum dibatalkan.
  const assignable = canManage && meeting.status !== "Dibatalkan";
  // CEO pengendali, bukan pelaksana: tidak ditawarkan sebagai notulis.
  // Internal dan Rahasia: notulis hanya dari yang sudah diundang.
  const invited = meeting.classification === "Umum" ? null : new Set(meeting.participantIds ?? []);
  const candidates = people.filter((p) => p.id !== meeting.notetakerId && !ceoIds.includes(p.id) && (!invited || invited.has(p.id)));

  // Rapat Rahasia: pimpinan yang tercatat tidak hadir diganti sebelum notulen disetujui.
  const attendanceOf = (userId: string) => meeting.participants[meeting.participantIds?.indexOf(userId) ?? -1]?.attendance ?? "";
  const leaderAbsent = canManage && meeting.classification === "Rahasia" && meeting.status !== "Dibatalkan" && ["Izin", "Sakit", "Tidak hadir"].includes(attendanceOf(meeting.leaderId ?? ""));
  const stand = leaderAbsent ? (meeting.participantIds ?? []).map((id, i) => ({ id, name: meeting.participants[i]?.name ?? "", status: meeting.participants[i]?.attendance ?? "" })).filter((p) => ["Hadir", "Online", "Terlambat"].includes(p.status) && !ceoIds.includes(p.id)) : [];

  // Kehadiran yang diisi sendiri menunggu validasi penanggung jawab (tidak berlaku bagi penanggung jawab sendiri).
  const attended = ["Hadir", "Online", "Terlambat"];
  const pendingValidation = (meeting.participantIds ?? []).flatMap((id, i) => {
    const p = meeting.participants[i];

    return p && attended.includes(p.attendance) && p.confirmed === false ? [{ id, name: p.name, status: p.attendance }] : [];
  });
  const myPending = pendingValidation.some((p) => p.id === currentUserId);

  /** Konfirmasi sebelum mengalihkan peran utama: setelahnya hanya yang baru yang mengatur penanggung jawab. */
  const askPrimary = (userId: string, name: string) =>
    confirm.ask({
      title: "Alihkan penanggung jawab utama?",
      itemLabel: `${name} pada rapat "${meeting.title}"`,
      warning: "Setelah dialihkan, hanya pengguna ini yang dapat menambah atau mencabut penanggung jawab. Anda tetap penanggung jawab biasa.",
      confirmLabel: "Ya, alihkan",
      execute: () => run(() => setPrimaryAction(meeting.id, userId), "Penanggung jawab utama berhasil dialihkan."),
    });
  const smallButton = "inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60";

  function run(task: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await task();

      if (result.ok) {
        setMessage({ tone: "ok", text: success });
        setNotetakerChoice("");
        setGrantee("");
        setLeaderChoice("");
        setGrantNote("");
        setSuccessor("");
      } else {
        setMessage({ tone: "error", text: result.error });
        router.refresh(); // tampilkan keadaan terbaru, sehingga percobaan berikutnya tidak memakai versi usang
      }
    });
  }

  // Pesan tetap ditampilkan walaupun setelah aksi tidak ada kontrol lagi untuk pengguna ini.
  if (meeting.version === undefined || (!message && !isParticipant && !next && !assignable && !canManageAccess)) return null;

  return (
    <section aria-label="Tindakan rapat (database)" className="space-y-3 rounded-lg border border-card-edge bg-card-body p-4 print:hidden">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Kontrol rapat</p>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} data-form-error={message.tone === "error" || undefined} className={`rounded-lg p-2 text-sm ${message.tone === "error" ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {message.text}
        </p>
      )}

      {next && (
        <button
          type="button"
          disabled={pending}
          className={`${small} ${next.to === "selesai" ? "btn-success" : "btn-primary"}`}
          onClick={() => run(() => advanceMeetingAction(meeting.id, meeting.version!, next.to), next.done)}
        >
          {pending ? "Memproses…" : next.label}
        </button>
      )}

      {assignable && candidates.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">Notulis: {meeting.notetaker || "belum ditetapkan"}</p>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select aria-label="Notulis rapat" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={notetakerChoice} disabled={pending} onChange={(e) => setNotetakerChoice(e.target.value)}>
              <option value="">Pilih notulis…</option>
              {candidates.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={pending || !notetakerChoice}
              className={`${small} btn-create`}
              onClick={() => run(() => setNotetakerAction(meeting.id, meeting.version!, notetakerChoice), "Notulis berhasil ditetapkan.")}
            >
              Tetapkan notulis
            </button>
          </div>
        </div>
      )}

      {leaderAbsent && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">Pimpinan rapat tercatat tidak hadir</p>
          <p className="text-xs text-slate-500">Ganti dengan peserta yang hadir agar notulen dapat disetujui. Pimpinan lama tetap dapat membaca notulen.</p>
          {stand.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada peserta yang tercatat hadir.</p>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <select aria-label="Pimpinan pengganti" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={leaderChoice} disabled={pending} onChange={(e) => setLeaderChoice(e.target.value)}>
                <option value="">Pilih pimpinan pengganti…</option>
                {stand.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <button type="button" disabled={pending || !leaderChoice} className={`${small} btn-create`} onClick={() => run(() => replaceAbsentLeaderAction(meeting.id, meeting.version!, leaderChoice), "Pimpinan rapat berhasil diganti.")}>
                Ganti pimpinan
              </button>
            </div>
          )}
        </div>
      )}

      {canManageAccess && pendingValidation.length > 0 && meeting.status !== "Dibatalkan" && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">Kehadiran menunggu validasi ({pendingValidation.length})</p>
          <p className="text-xs text-slate-500">Peserta mengisi kehadirannya sendiri. Kehadiran baru dihitung (membaca notulen Rahasia, menulis notulen) setelah Anda memvalidasi.</p>
          <ul className="space-y-1">
            {pendingValidation.map((p) => (
              <li key={p.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">
                <span className="min-w-0 break-words">{p.name} · {p.status}</span>
                <button type="button" disabled={pending} aria-label={`Validasi kehadiran ${p.name}`} className={`${smallButton} btn-create`} onClick={() => run(() => confirmAttendanceAction(meeting.id, p.id), "Kehadiran divalidasi.")}>Validasi</button>
              </li>
            ))}
          </ul>
          {pendingValidation.length > 1 && (
            <button type="button" disabled={pending} className={`${small} btn-create`} onClick={() => run(() => confirmAttendanceAction(meeting.id, null), "Semua kehadiran divalidasi.")}>Validasi semua</button>
          )}
        </div>
      )}

      {myPending && !canManageAccess && <p className="text-xs text-amber-700">Kehadiran Anda menunggu validasi penanggung jawab rapat.</p>}

      {isParticipant && meeting.status !== "Dibatalkan" && (
        <OwnAttendance key={`${myStatus}:${myNote}`} meeting={meeting} status={myStatus ?? "Belum konfirmasi"} note={myNote} pending={pending} onSave={(status, note) => run(() => setAttendanceAction(meeting.id, currentUserId, status, note), "Kehadiran berhasil disimpan.")} />
      )}

      {canManageAccess && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Penanggung jawab ({managers.length})</p>
          <ul className="space-y-1">
            {managers.map((m) => (
              <li key={m.userId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">
                <span className="min-w-0 break-words">{m.name}{m.userId === currentUserId && <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">Anda</span>}{m.isPrimary && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">Utama</span>}</span>
                <span className="flex flex-wrap gap-2">
                  {editGrants && isPrimary && !m.isPrimary && (
                    <button type="button" disabled={pending} className={`${smallButton} btn-edit`} onClick={() => askPrimary(m.userId, m.name)}>Jadikan utama</button>
                  )}
                  {/* Yang utama tidak dapat dicabut, tak seorang pun mencabut dirinya sendiri, dan hanya yang utama yang mencabut. */}
                  {(!editGrants || (isPrimary && !m.isPrimary && m.userId !== currentUserId)) && (
                    <button type="button" disabled={pending} aria-label={`Cabut tanggung jawab ${m.name}`} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-danger disabled:opacity-60" onClick={() =>
                        confirm.ask({
                          title: "Cabut penanggung jawab rapat?",
                          itemLabel: `${m.name} pada rapat "${meeting.title}"`,
                          warning: "Pengguna ini tidak lagi dapat mengatur akses dan penanggung jawab rapat ini.",
                          confirmLabel: "Ya, cabut tanggung jawab",
                          execute: () => run(() => removeManagerAction(meeting.id, m.userId), "Penanggung jawab berhasil dicabut."),
                        })
                      }>
                      Cabut
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {isPrimary ? (
            <div className="flex min-w-0 flex-wrap gap-2">
              <select aria-label="Calon penanggung jawab" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={successor} disabled={pending} onChange={(e) => setSuccessor(e.target.value)}>
                <option value="">Pilih pengelola…</option>
                {(managerCandidates ?? people).filter((p) => !managers.some((m) => m.userId === p.id)).map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <button type="button" disabled={pending || !successor} className={`${small} btn-create`} onClick={() => run(() => addManagerAction(meeting.id, successor), "Penanggung jawab berhasil ditambahkan.")}>
                Tambah
              </button>
              {!editGrants && (
                <button type="button" disabled={pending || !successor} className={`${small} btn-edit`} onClick={() => run(() => transferManagerAction(meeting.id, currentUserId, successor), "Tanggung jawab berhasil dialihkan.")}>
                  Alihkan dari saya
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">Hanya penanggung jawab utama yang dapat menambah atau mencabut penanggung jawab.</p>
          )}
        </div>
      )}

      {canManageAccess && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Izin akses eksplisit ({access.length})</p>
          {access.length > 0 && (
            <ul className="space-y-1">
              {access.map((g) => (
                <li key={g.userId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">
                  <span className="min-w-0 break-words">{g.name}{g.userId === currentUserId && " (Anda)"}{g.note ? ` · ${g.note}` : ""}{editGrants && <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${g.canEdit ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>{g.canEdit ? "Boleh edit" : "Lihat saja"}</span>}</span>
                  <span className="flex flex-wrap gap-2">
                  {isPrimary && eligibleGrantees.includes(g.userId) && (
                    <button type="button" disabled={pending} className={`${smallButton} btn-edit`} onClick={() => askPrimary(g.userId, g.name)}>Jadikan penanggung jawab utama</button>
                  )}
                  <button type="button" disabled={pending} aria-label={`Cabut akses ${g.name}`} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-danger disabled:opacity-60" onClick={() =>
                    // Sama dengan Mode Demo: pencabutan hanya berjalan setelah dikonfirmasi.
                    confirm.ask({
                      title: "Cabut izin akses rapat?",
                      itemLabel: `${g.name} pada rapat "${meeting.title}"`,
                      warning: "Pengguna ini tidak lagi dapat melihat rapat ini (kecuali ia terlibat langsung). Tindakan tercatat di Log Aktivitas dan dapat dibatalkan hanya dengan memberi izin lagi.",
                      confirmLabel: "Ya, cabut akses",
                      execute: () => run(() => revokeAccessAction(meeting.id, g.userId), "Izin akses berhasil dicabut."),
                    })
                  }>
                    Cabut
                  </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex min-w-0 flex-wrap gap-2">
            <select aria-label="Pengguna yang diberi akses" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={grantee} disabled={pending} onChange={(e) => setGrantee(e.target.value)}>
              <option value="">Pilih pengguna…</option>
              {/* Hanya yang masih ada gunanya diberi akses: belum punya izin, bukan penanggung jawab, dan (untuk lihat saja) belum terlibat. */}
              {[...people, ...sharePeople].filter((p) => !ceoIds.includes(p.id) && !access.some((g) => g.userId === p.id) && !managers.some((m) => m.userId === p.id) && (grantEdit ? !sharePeople.some((x) => x.id === p.id) : !meeting.participantIds?.includes(p.id))).map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <input aria-label="Catatan izin" value={grantNote} onChange={(e) => setGrantNote(e.target.value)} placeholder="Catatan (opsional)" maxLength={300} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm" />
            {editGrants && (
              <select aria-label="Jenis izin" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={grantEdit ? "edit" : "view"} disabled={pending || sharePeople.some((p) => p.id === grantee)} onChange={(e) => setGrantEdit(e.target.value === "edit")}>
                <option value="view">Lihat saja</option>
                <option value="edit">Boleh edit</option>
              </select>
            )}
            <button type="button" disabled={pending || !grantee} className={`${small} btn-create`} onClick={() => run(() => grantAccessAction(meeting.id, grantee, grantNote, grantEdit && !sharePeople.some((p) => p.id === grantee)), "Izin akses berhasil diberikan.")}>
              Beri akses
            </button>
          </div>
        </div>
      )}

      {confirm.dialog}
    </section>
  );
}
