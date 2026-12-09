/**
 * Alur notulen (PRD 7, 8.1, 10, FR-007 dan FR-011). Aturan disalin dari editor notulen yang sudah ada
 * dan dipindahkan ke domain supaya dipakai bersama:
 *  - Notulis rapat menyusun draft dan mengajukan; pimpinan rapat menyetujui, meminta revisi, atau menolak.
 *  - Setiap pengajuan membuat versi baru (snapshot); notulen disetujui menjadi read-only.
 *  - Perubahan setelah disetujui hanya lewat amandemen (alasan wajib), yang menjaga riwayat versi.
 *  - Setiap keputusan yang memerlukan aksi wajib punya minimal satu tindak lanjut (PRD 10). Aturan ini DITANDAI
 *    (decisionsAwaitingFollowUp), tidak menahan persetujuan: PRD tidak menyebut aturan itu sebagai syarat persetujuan.
 */

import { audit, begin, fail, forbidden, nextId, notFound, notify, ok } from "@/domain/core";
import { MINUTE_STATUS_LABEL } from "@/domain/labels";
import { canEditMinute, canReviewMinute, canViewMeeting, getProfile } from "@/domain/policy";
import type { Actor, CommandResult, DemoDb, MeetingRec, MinuteContentRec, MinuteRec } from "@/domain/types";

export type SubmitFieldErrors = { agenda?: string; conclusion?: string; decisions?: string };

const byMeeting = (db: DemoDb, id: string) => db.meetings.find((m) => m.id === id);
const minuteOf = (db: DemoDb, meetingId: string) => db.minutes.find((m) => m.meetingId === meetingId);

/** Notulen kosong per agenda (template tunggal yang sudah ada di createBlankMinute). */
export function blankContent(db: DemoDb, meetingId: string): MinuteContentRec {
  return {
    agendaNotes: db.agendas
      .filter((a) => a.meetingId === meetingId)
      .sort((a, b) => a.position - b.position)
      .map((a) => ({ agendaOrder: a.position, discussion: "" })),
    conclusion: "",
    obstacles: "",
    recommendations: "",
    decisions: [],
  };
}

/** Validasi kelengkapan sebelum diajukan untuk review (sama dengan editor yang ada). */
export function validateMinuteForSubmit(content: MinuteContentRec): SubmitFieldErrors {
  const errors: SubmitFieldErrors = {};

  if (content.agendaNotes.some((n) => !n.discussion.trim())) errors.agenda = "Ringkasan pembahasan setiap agenda wajib diisi.";
  if (!content.conclusion.trim()) errors.conclusion = "Kesimpulan rapat wajib diisi.";
  if (content.decisions.some((d) => !d.text.trim())) errors.decisions = "Rumusan keputusan tidak boleh kosong. Isi atau hapus barisnya.";

  return errors;
}

function checkContentShape(db: DemoDb, content: MinuteContentRec) {
  // Atribut keputusan (PRD FR-008, 8.1): kategori teks bebas, penanggung jawab = pengguna aktif.
  for (const d of content.decisions) {
    if ((d.category ?? "").length > 60) return fail("invalid", "Kategori keputusan maksimal 60 karakter.", "decisions");
    if (d.ownerId && (!getProfile(db, d.ownerId)?.isActive || getProfile(db, d.ownerId)?.role === "super_admin")) return fail("invalid", "Penanggung jawab keputusan harus pengguna aktif.", "decisions");
  }

  if (content.agendaNotes.some((n) => [n.discussion, n.keyPoints, n.facts, n.inputs, n.issues].some((v) => (v ?? "").length > 5000))) return fail("invalid", "Isi pembahasan agenda terlalu panjang.", "agenda");

  const ids = content.decisions.map((d) => d.id);

  if (new Set(ids).size !== ids.length) return fail("invalid", "ID keputusan harus unik di dalam notulen.", "decisions");
  if (content.conclusion.length > 5000 || content.obstacles.length > 5000 || content.recommendations.length > 5000) return fail("invalid", "Isi notulen terlalu panjang.", "conclusion");
  if (content.decisions.some((d) => d.text.length > 1000 || d.basis.length > 1000)) return fail("invalid", "Keputusan terlalu panjang.", "decisions");

  return null;
}

function logEvent(work: ReturnType<typeof begin>, meetingId: string, actorId: string, action: string, note?: string | null) {
  work.db.minuteEvents.push({ id: nextId(work.db, "mev"), meetingId, at: work.now, actorId, action, note: note?.trim() || null });
}

function loadForEdit(db: DemoDb, actor: Actor, meetingId: string): { meeting: MeetingRec; minute: MinuteRec | undefined } | { error: ReturnType<typeof fail> } {
  const meeting = byMeeting(db, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return { error: notFound("Rapat") };
  if (meeting.status === "dibatalkan") return { error: fail("locked", "Rapat ini sudah dibatalkan.") };

  const minute = minuteOf(db, meetingId);

  if (!canEditMinute(db, actor, meeting, minute)) return { error: forbidden() };

  return { meeting, minute };
}

/** Simpan draft. Membuat notulen (status Draft) bila belum ada. */
export function saveMinuteDraft(db: DemoDb, actor: Actor, meetingId: string, content: MinuteContentRec): CommandResult<{ meetingId: string }> {
  const loaded = loadForEdit(db, actor, meetingId);

  if ("error" in loaded) return loaded.error;

  const shape = checkContentShape(db, content);

  if (shape) return shape;

  const work = begin(db);
  let minute = minuteOf(work.db, meetingId);
  const created = !minute || minute.status === "belum_dibuat";

  if (!minute) {
    minute = { meetingId, status: "draft", content, approvedById: null, approvedAt: null, updatedAt: work.now, updatedBy: actor.id };
    work.db.minutes.push(minute);
  }

  minute.content = content;
  minute.updatedAt = work.now;
  minute.updatedBy = actor.id;

  if (minute.status === "belum_dibuat") minute.status = "draft";

  if (created) {
    logEvent(work, meetingId, actor.id, "Notulen dibuat");
    audit(work, actor, { action: "Buat", objectType: "Notulen", objectId: meetingId, objectLabel: loaded.meeting.title, summary: "Draf notulen dibuat." });
  } else {
    audit(work, actor, { action: "Ubah", objectType: "Notulen", objectId: meetingId, objectLabel: loaded.meeting.title, summary: "Draf notulen diperbarui." });
  }

  return ok(work.db, { meetingId });
}

/** Ajukan untuk review: membuat versi baru dan memberi tahu pimpinan rapat. */
export function submitMinute(db: DemoDb, actor: Actor, meetingId: string, content: MinuteContentRec): CommandResult<{ meetingId: string; version: number }> {
  const loaded = loadForEdit(db, actor, meetingId);

  if ("error" in loaded) return loaded.error;

  const shape = checkContentShape(db, content);

  if (shape) return shape;

  const errors = validateMinuteForSubmit(content);
  const firstField = (["agenda", "conclusion", "decisions"] as const).find((key) => errors[key]);

  if (firstField) return fail("invalid", errors[firstField]!, firstField);

  const work = begin(db);
  let minute = minuteOf(work.db, meetingId);
  const wasBlank = !minute || minute.status === "belum_dibuat";
  const previousStatus = minute?.status ?? "belum_dibuat";
  const versionCount = work.db.minuteVersions.filter((v) => v.meetingId === meetingId).length;

  if (!minute) {
    minute = { meetingId, status: "draft", content, approvedById: null, approvedAt: null, updatedAt: work.now, updatedBy: actor.id };
    work.db.minutes.push(minute);
  }

  const reason = previousStatus === "revisi" || previousStatus === "ditolak" ? "Perbaikan setelah tinjauan" : versionCount > 0 ? "Amandemen diajukan ulang" : "Diajukan untuk tinjauan";
  const version = versionCount + 1;

  work.db.minuteVersions.push({ meetingId, version, savedAt: work.now, savedById: actor.id, reason, content });

  minute.content = content;
  minute.status = "menunggu_review";
  minute.updatedAt = work.now;
  minute.updatedBy = actor.id;

  if (wasBlank) logEvent(work, meetingId, actor.id, "Notulen dibuat");

  logEvent(work, meetingId, actor.id, "Diajukan untuk tinjauan", `Versi ${version}`);
  audit(work, actor, { action: "Ajukan", objectType: "Notulen", objectId: meetingId, objectLabel: loaded.meeting.title, summary: `Notulen versi ${version} diajukan untuk tinjauan.`, changes: [{ field: "Status", before: MINUTE_STATUS_LABEL[previousStatus], after: MINUTE_STATUS_LABEL.menunggu_review }] });
  notify(work, [loaded.meeting.leaderId], { kind: "notulen-review", entityType: "minute", entityId: meetingId, message: `Notulen "${loaded.meeting.title}" (versi ${version}) menunggu tinjauan Anda.` }, actor.id);

  return ok(work.db, { meetingId, version });
}

export type ReviewDecision = "approve" | "revise" | "reject";

/**
 * Keputusan "memerlukan tindak lanjut" yang belum punya satu pun tindak lanjut aktif (bukan dibatalkan).
 *
 * PRD 10 r6: "Setiap keputusan yang memerlukan aksi wajib memiliki minimal satu action item." Keputusan pemilik
 * 2026-12-07 (PD-1): aturan DITEGAKKAN saat persetujuan. Tindak lanjut dapat dibuat dari keputusan selama notulen
 * ditinjau, jadi alur tidak macet; bila keputusan sebenarnya tidak memerlukan aksi, pimpinan meminta revisi agar
 * penandanya diperbaiki. Sama dengan pemicu database meeting_minutes_follow_up_guard (20261223000000).
 * Catatan tanpa penugasan tidak dihitung (PD-3).
 */
export function decisionsAwaitingFollowUp(db: DemoDb, meetingId: string): { id: string; text: string }[] {
  const minute = minuteOf(db, meetingId);

  if (!minute) return [];

  return minute.content.decisions
    .filter((d) => d.needsAction && !db.actions.some((a) => a.meetingId === meetingId && a.decisionId === d.id && a.status !== "dibatalkan"))
    .map((d) => ({ id: d.id, text: d.text }));
}

/** Pimpinan rapat: setujui, minta revisi, atau tolak (revisi dan tolak wajib berkomentar). */
export function reviewMinute(db: DemoDb, actor: Actor, meetingId: string, decision: ReviewDecision, note: string): CommandResult<{ meetingId: string; status: string; awaitingFollowUp: number }> {
  const meeting = byMeeting(db, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");

  const minute = minuteOf(db, meetingId);

  if (!canReviewMinute(db, actor, meeting, minute)) return forbidden();

  if (decision !== "approve" && !note.trim()) {
    return fail("invalid", decision === "revise" ? "Komentar wajib diisi saat meminta revisi." : "Alasan penolakan wajib diisi.", "reviewNote");
  }

  if (note.length > 2000) return fail("invalid", "Komentar maksimal 2000 karakter.", "reviewNote");

  // PRD 10 r6: persetujuan ditahan selama ada keputusan "memerlukan tindak lanjut" tanpa tindak lanjut aktif.
  const awaiting = decision === "approve" ? decisionsAwaitingFollowUp(db, meetingId).length : 0;

  if (awaiting > 0) {
    return fail(
      "invalid",
      `${awaiting} keputusan yang memerlukan tindak lanjut belum memiliki tindak lanjut. Buat tindak lanjut (PIC dan batas waktu) untuk keputusan tersebut lebih dahulu lewat menu Keputusan, atau minta revisi bila keputusan itu tidak memerlukan tindak lanjut.`,
      "reviewNote",
    );
  }

  const work = begin(db);
  const target = minuteOf(work.db, meetingId)!;
  const map = { approve: { status: "disetujui", action: "Disetujui", audit: "Setujui" }, revise: { status: "revisi", action: "Revisi diminta", audit: "Minta revisi" }, reject: { status: "ditolak", action: "Ditolak", audit: "Minta revisi" } } as const;
  const chosen = map[decision];
  const before = target.status;

  target.status = chosen.status;
  target.updatedAt = work.now;
  target.updatedBy = actor.id;

  if (decision === "approve") {
    target.approvedById = actor.id;
    target.approvedAt = work.now;
  }

  logEvent(work, meetingId, actor.id, chosen.action, note);
  audit(work, actor, {
    action: chosen.audit,
    objectType: "Notulen",
    objectId: meetingId,
    objectLabel: meeting.title,
    summary:
      decision === "approve"
        ? `Notulen disetujui.${awaiting > 0 ? ` ${awaiting} keputusan memerlukan tindak lanjut dan belum memilikinya.` : ""}`
        : decision === "revise"
          ? `Revisi diminta. ${note.trim()}`
          : `Notulen ditolak. ${note.trim()}`,
    changes: [{ field: "Status", before: MINUTE_STATUS_LABEL[before], after: MINUTE_STATUS_LABEL[chosen.status] }],
  });

  const participants = work.db.participants.filter((p) => p.meetingId === meetingId).map((p) => p.userId);

  if (decision === "approve") {
    notify(work, [meeting.notetakerId, ...participants], { kind: "notulen-disetujui", entityType: "minute", entityId: meetingId, message: `Notulen "${meeting.title}" telah disetujui.` }, actor.id);
  } else {
    notify(work, [meeting.notetakerId], { kind: "notulen-revisi", entityType: "minute", entityId: meetingId, message: `Notulen "${meeting.title}" ${decision === "revise" ? "perlu direvisi" : "ditolak"}: ${note.trim()}` }, actor.id);
  }

  return ok(work.db, { meetingId, status: chosen.status, awaitingFollowUp: awaiting });
}

/** Amandemen setelah persetujuan: notulen kembali ke Draft, versi yang disetujui tetap tersimpan. */
export function startMinuteAmendment(db: DemoDb, actor: Actor, meetingId: string, reason: string): CommandResult<{ meetingId: string }> {
  const meeting = byMeeting(db, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");

  const minute = minuteOf(db, meetingId);

  if (!minute || minute.status !== "disetujui") return fail("invalid_transition", "Hanya notulen yang sudah disetujui yang dapat diamandemen.");
  if (meeting.notetakerId !== actor.id && meeting.leaderId !== actor.id) return forbidden();
  if (!reason.trim()) return fail("invalid", "Alasan amandemen wajib diisi.", "amendReason");

  const work = begin(db);
  const target = minuteOf(work.db, meetingId)!;

  target.status = "draft";
  target.approvedById = null;
  target.approvedAt = null;
  target.updatedAt = work.now;
  target.updatedBy = actor.id;

  logEvent(work, meetingId, actor.id, "Amandemen dimulai", reason);
  audit(work, actor, { action: "Ubah", objectType: "Notulen", objectId: meetingId, objectLabel: meeting.title, summary: `Amandemen notulen dimulai. Alasan: ${reason.trim()}`, changes: [{ field: "Status", before: "Disetujui", after: "Draf" }] });
  notify(work, [meeting.notetakerId, meeting.leaderId], { kind: "notulen-revisi", entityType: "minute", entityId: meetingId, message: `Amandemen notulen "${meeting.title}" dimulai: ${reason.trim()}` }, actor.id);

  return ok(work.db, { meetingId });
}

export function minuteActorName(db: DemoDb, userId: string) {
  return getProfile(db, userId)?.fullName ?? "Sistem";
}
