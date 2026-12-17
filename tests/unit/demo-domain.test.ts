import { describe, expect, it } from "vitest";

import { advanceMeeting, cancelMeeting, createMeeting, grantMeetingAccess, saveRoster, updateMeeting, type MeetingInput } from "@/domain/commands/meetings";
import { decisionsAwaitingFollowUp, reviewMinute, saveMinuteDraft, startMinuteAmendment, submitMinute } from "@/domain/commands/minutes";
import { cancelAction, createAction, reassignAction, updateActionProgress, verifyAction } from "@/domain/commands/actions";
import { canManageMeeting, canViewMeeting } from "@/domain/policy";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";
import { APP_ROLES } from "@/lib/auth/roles";
import { buildSeed, DEMO_ACCOUNTS } from "@/data/demo/seed";

const actorOf = (db: DemoDb, userId: string): Actor => ({ id: userId, role: db.profiles.find((p) => p.id === userId)!.role });

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

const seed = () => buildSeed();

const baseInput: MeetingInput = {
  title: "Rapat Koordinasi Uji",
  purpose: "Uji alur lengkap",
  meetingTypeId: "koordinasi",
  orgNodeId: "laz-program",
  classification: "internal",
  mode: "luring",
  location: "Ruang A",
  meetingUrl: "",
  date: "2026-11-16",
  startTime: "09:00",
  endTime: "10:00",
  leaderId: "demo-pimpinan",
  notetakerId: "demo-notulis",
  participantIds: ["demo-staff"],
  agenda: [{ topic: "Pembukaan dan evaluasi", ownerId: "demo-manager", durationMinutes: 30 }],
};

describe("seed", () => {
  it("is deterministic: building twice gives identical data", () => {
    expect(buildSeed()).toEqual(buildSeed());
  });

  it("keeps the legacy IDs and adds clearly labelled demo records", () => {
    const db = seed();

    expect(db.meetings.map((m) => m.id)).toEqual(expect.arrayContaining(["mtg-001", "mtg-002", "mtg-003", "mtg-004", "mtg-005", "mtg-101", "mtg-102", "mtg-103"]));
    expect(db.actions.map((a) => a.id)).toEqual(expect.arrayContaining(["act-001", "act-005", "act-101"]));
    expect(db.profiles.map((p) => p.id)).toEqual(expect.arrayContaining(["u1", "u10"]));
    expect(db.meetings.filter((m) => ["mtg-101", "mtg-102", "mtg-103"].includes(m.id)).every((m) => m.title.startsWith("[DEMO]"))).toBe(true);
  });

  it("has exactly eight synthetic accounts, one per role, on a non-routable domain", () => {
    const db = seed();
    const roles = DEMO_ACCOUNTS.map((a) => db.profiles.find((p) => p.id === a.userId)!.role).sort();

    expect(roles).toEqual([...APP_ROLES].sort());
    expect(DEMO_ACCOUNTS.every((a) => a.email.endsWith("@demo.invalid"))).toBe(true);
    expect(new Set(DEMO_ACCOUNTS.map((a) => a.email)).size).toBe(8);
  });

  it("gives legacy people no login and the lowest role (nothing inferred from names or titles)", () => {
    const db = seed();
    const legacy = db.profiles.filter((p) => /^u\d+$/.test(p.id));

    expect(legacy).toHaveLength(10);
    expect(legacy.every((p) => p.role === "staff")).toBe(true);
    expect(db.accounts.some((a) => legacy.some((p) => p.id === a.userId))).toBe(false);
  });

  it("has unique display names and fully resolvable references", () => {
    const db = seed();
    const names = db.profiles.map((p) => p.fullName);
    const user = (id: string | null) => id === null || db.profiles.some((p) => p.id === id);
    const meeting = (id: string | null) => id === null || db.meetings.some((m) => m.id === id);

    expect(new Set(names).size).toBe(names.length);
    expect(db.meetings.every((m) => user(m.leaderId) && user(m.notetakerId) && user(m.createdBy) && db.orgNodes.some((n) => n.id === m.orgNodeId) && db.meetingTypes.some((t) => t.id === m.meetingTypeId))).toBe(true);
    expect(db.participants.every((p) => meeting(p.meetingId) && user(p.userId))).toBe(true);
    expect(db.agendas.every((a) => meeting(a.meetingId) && user(a.ownerId))).toBe(true);
    expect(db.accessGrants.every((g) => meeting(g.meetingId) && user(g.userId) && user(g.grantedBy))).toBe(true);
    expect(db.minutes.every((m) => meeting(m.meetingId) && user(m.approvedById))).toBe(true);
    expect(db.minuteVersions.every((v) => meeting(v.meetingId) && user(v.savedById))).toBe(true);
    expect(db.actions.every((a) => meeting(a.meetingId) && user(a.picId) && user(a.verifierId) && a.supporterIds.every((s) => user(s)))).toBe(true);
    expect(db.actions.every((a) => !a.decisionId || db.minutes.find((m) => m.meetingId === a.meetingId)?.content.decisions.some((d) => d.id === a.decisionId))).toBe(true);
    expect(db.assignments.every((a) => user(a.userId) && db.orgNodes.some((n) => n.id === a.orgNodeId) && db.positions.some((p) => p.id === a.positionId))).toBe(true);
  });

  it("every participant of a meeting includes its leader and notetaker", () => {
    const db = seed();

    for (const m of db.meetings.filter((x) => x.id >= "mtg-101")) {
      const people = db.participants.filter((p) => p.meetingId === m.id).map((p) => p.userId);

      expect(people).toContain(m.leaderId);
      if (m.notetakerId) expect(people).toContain(m.notetakerId);
    }
  });

  it("counters start above every existing ID so new records never collide", () => {
    const db = seed();
    const created = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));

    expect(created.data.meetingId).toBe("mtg-222"); // di atas ID tertinggi data demo (mtg-221)
    expect(new Set(created.db.meetings.map((m) => m.id)).size).toBe(created.db.meetings.length);
  });
});

describe("visibility (port of can_view_meeting, documented rules)", () => {
  const db = seed();
  const sees = (userId: string, meetingId: string) => canViewMeeting(db, actorOf(db, userId), db.meetings.find((m) => m.id === meetingId)!);

  it("Rahasia opens only for involved people and explicit grants: not super admin, CEO without a grant, or managers", () => {
    expect(sees("demo-direktur", "mtg-103")).toBe(true); // leader
    expect(sees("demo-notulis", "mtg-103")).toBe(true); // notetaker
    expect(sees("demo-ceo", "mtg-103")).toBe(true); // explicit grant only
    for (const user of ["demo-super-admin", "demo-manager", "demo-kepala-divisi", "demo-staff", "demo-pimpinan"]) expect(sees(user, "mtg-103"), user).toBe(false);
  });

  it("CEO sees the Rahasia meeting with or without a grant (owner decision 2026-12-15); Super Admin still does not", () => {
    const stripped: DemoDb = { ...db, accessGrants: [] };

    expect(canViewMeeting(stripped, actorOf(db, "demo-ceo"), db.meetings.find((m) => m.id === "mtg-103")!)).toBe(true);
    expect(canViewMeeting(stripped, actorOf(db, "demo-super-admin"), db.meetings.find((m) => m.id === "mtg-103")!)).toBe(false);
  });

  it("Internal needs a managerial role AND scope (or involvement); staff and super admin do not see it", () => {
    expect(sees("demo-manager", "mtg-101")).toBe(true); // manager of Program, participant
    expect(sees("demo-direktur", "mtg-101")).toBe(true); // unit LAZ covers Program
    expect(sees("demo-ceo", "mtg-101")).toBe(true); // group covers all
    expect(sees("demo-kepala-divisi", "mtg-101")).toBe(false); // Fundraising scope, not Program
    expect(sees("demo-super-admin", "mtg-101")).toBe(false);
    expect(sees("demo-staff", "mtg-101")).toBe(true); // participant (involved)
  });

  it("Umum is visible to people of the same unit only", () => {
    expect(sees("demo-staff", "mtg-102")).toBe(true);
    expect(sees("demo-kepala-divisi", "mtg-102")).toBe(true);
    expect(sees("demo-ceo", "mtg-102")).toBe(true);
    expect(sees("demo-super-admin", "mtg-102")).toBe(false); // no assignment, no involvement
    expect(sees("u7", "mtg-102")).toBe(false); // other unit (Wakaf)
  });

  it("soft-deleted meetings and deactivated users see nothing", () => {
    const m = { ...db.meetings.find((x) => x.id === "mtg-102")!, deletedAt: "2026-11-10T09:00:00+07:00" };
    const inactive: DemoDb = { ...db, profiles: db.profiles.map((p) => (p.id === "demo-staff" ? { ...p, isActive: false } : p)) };

    expect(canViewMeeting(db, actorOf(db, "demo-pimpinan"), m)).toBe(false);
    expect(canViewMeeting(inactive, actorOf(db, "demo-staff"), db.meetings.find((x) => x.id === "mtg-102")!)).toBe(false);
  });

  it("management rights come only from the PRD manager roles with scope", () => {
    const manage = (userId: string, meetingId: string) => canManageMeeting(db, actorOf(db, userId), db.meetings.find((m) => m.id === meetingId)!);

    expect(manage("demo-manager", "mtg-101")).toBe(true);
    expect(manage("demo-direktur", "mtg-101")).toBe(false); // the meeting has its own primary manager (owner decision 2026-12-10)
    expect(manage("demo-ceo", "mtg-101")).toBe(false);
    expect(manage("demo-pimpinan", "mtg-101")).toBe(false); // leads, does not manage
    expect(manage("demo-notulis", "mtg-101")).toBe(false);
    expect(manage("demo-staff", "mtg-101")).toBe(false);
    expect(manage("demo-super-admin", "mtg-101")).toBe(false);
  });
});

describe("meeting commands", () => {
  it("only manager roles with scope may create; others are rejected and nothing changes", () => {
    const db = seed();

    for (const user of ["demo-super-admin", "demo-ceo", "demo-notulis", "demo-staff", "demo-pimpinan"]) {
      const result = createMeeting(db, actorOf(db, user), baseInput);

      expect(result.ok, user).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("forbidden");
    }

    // Manager of Program cannot create in Fundraising (outside scope).
    expect(createMeeting(db, actorOf(db, "demo-manager"), { ...baseInput, orgNodeId: "laz-fundraising" }).ok).toBe(false);
    expect(createMeeting(db, actorOf(db, "demo-kepala-divisi"), { ...baseInput, orgNodeId: "laz-fundraising" }).ok).toBe(true);
    expect(createMeeting(db, actorOf(db, "demo-direktur"), { ...baseInput, orgNodeId: "grup" }).ok).toBe(false);
  });

  it("validates PRD rules with Indonesian messages", () => {
    const db = seed();
    const actor = actorOf(db, "demo-manager");
    const run = (patch: Partial<MeetingInput>) => createMeeting(db, actor, { ...baseInput, ...patch });
    const message = (r: ReturnType<typeof run>) => (r.ok ? "" : r.error.message);

    expect(message(run({ title: "  " }))).toBe("Judul rapat wajib diisi.");
    expect(message(run({ endTime: "08:00" }))).toBe("Waktu selesai harus setelah waktu mulai.");
    expect(message(run({ location: "" }))).toBe("Lokasi wajib diisi untuk rapat luring/hibrida.");
    expect(message(run({ mode: "daring", meetingUrl: "" }))).toBe("Tautan rapat wajib diisi untuk rapat daring/hibrida.");
    expect(message(run({ mode: "daring", meetingUrl: "ftp://x" }))).toBe("Tautan harus diawali http:// atau https://.");
    expect(message(run({ agenda: [{ topic: " ", ownerId: null, durationMinutes: null }] }))).toBe("Minimal satu agenda harus diisi.");
    expect(message(run({ leaderId: "" }))).toBe("Pimpinan rapat wajib dipilih.");
    expect(message(run({ leaderId: "tidak-ada" }))).toBe("Pimpinan rapat harus pengguna aktif.");
  });

  it("creates number, participants (incl. leader and notetaker), agenda, one audit event and invitations", () => {
    const db = seed();
    const { db: next, data } = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));
    const meeting = next.meetings.find((m) => m.id === data.meetingId)!;

    expect(meeting.number).toBe("YP/LAZ/PRG/022/XI/2026"); // melanjutkan nomor urut unit LAZ tahun 2026
    expect(meeting.startsAt).toBe("2026-11-16T09:00:00+07:00");
    expect(next.participants.filter((p) => p.meetingId === meeting.id).map((p) => p.userId).sort()).toEqual(["demo-notulis", "demo-pimpinan", "demo-staff"]);
    expect(next.agendas.filter((a) => a.meetingId === meeting.id)).toHaveLength(1);
    expect(next.audit).toHaveLength(db.audit.length + 1);
    expect(next.audit.at(-1)).toMatchObject({ action: "Buat", objectType: "Rapat", actorId: "demo-manager", actorRole: "manager" });
    const invites = next.notifications.slice(db.notifications.length); // hanya yang dibuat oleh perintah ini

    expect(invites.map((n) => n.recipientId).sort()).toEqual(["demo-notulis", "demo-pimpinan", "demo-staff"]);
    expect(invites.every((n) => n.kind === "undangan" && n.readAt === null)).toBe(true);
    // the original data was not mutated
    expect(db.meetings).toHaveLength(29);
  });

  it("a rejected command does not advance the simulated clock or counters", () => {
    const db = seed();
    const before = JSON.stringify(db.counters);

    createMeeting(db, actorOf(db, "demo-staff"), baseInput);
    createMeeting(db, actorOf(db, "demo-manager"), { ...baseInput, title: "" });

    expect(JSON.stringify(db.counters)).toBe(before);
  });

  it("the creator of a Rahasia meeting is its responsible manager and keeps access without a grant or a seat", () => {
    const db = seed();
    const { db: next, data } = must(createMeeting(db, actorOf(db, "demo-direktur"), { ...baseInput, orgNodeId: "laz", classification: "rahasia", leaderId: "demo-pimpinan", notetakerId: null, participantIds: [] }));

    expect(next.meetingManagers.filter((m) => m.meetingId === data.meetingId).map((m) => m.userId)).toEqual(["demo-direktur"]);
    expect(next.accessGrants.some((g) => g.meetingId === data.meetingId)).toBe(false);
    expect(canViewMeeting(next, actorOf(next, "demo-direktur"), next.meetings.find((m) => m.id === data.meetingId)!)).toBe(true);
  });

  it("changing the schedule requires a reason, notifies participants, and keeps history", () => {
    const db = seed();
    const actor = actorOf(db, "demo-manager");
    const { db: created, data } = must(createMeeting(db, actor, baseInput));
    const edit = { ...baseInput, date: "2026-11-17" };

    const noReason = updateMeeting(created, actor, data.meetingId, edit);

    expect(noReason.ok).toBe(false);
    if (!noReason.ok) expect(noReason.error).toMatchObject({ field: "reason", message: "Alasan perubahan wajib diisi (minimal 5 karakter)." });

    const { db: changed } = must(updateMeeting(created, actor, data.meetingId, { ...edit, reason: "Bentrok dengan acara lain" }));

    expect(changed.meetings.find((m) => m.id === data.meetingId)!.startsAt).toBe("2026-11-17T09:00:00+07:00");
    expect(changed.meetingChanges).toHaveLength(seed().meetingChanges.length + 1);
    expect(changed.notifications.some((n) => n.kind === "pengingat" && n.recipientId === "demo-staff")).toBe(true);
    expect(changed.audit.at(-1)!.summary).toContain("Bentrok dengan acara lain");
  });

  it("only Dijadwalkan meetings can be edited or cancelled; cancelling needs a reason and notifies", () => {
    const db = seed();
    const manager = actorOf(db, "demo-manager");

    expect(updateMeeting(db, actorOf(db, "demo-direktur"), "mtg-102", { ...baseInput, orgNodeId: "laz" }).ok).toBe(false); // selesai
    expect(cancelMeeting(db, manager, "mtg-101", "abc").ok).toBe(false);

    const { db: next } = must(cancelMeeting(db, manager, "mtg-101", "Narasumber berhalangan hadir"));
    const meeting = next.meetings.find((m) => m.id === "mtg-101")!;

    expect(meeting).toMatchObject({ status: "dibatalkan", cancelReason: "Narasumber berhalangan hadir" });
    expect(meeting.cancelledAt).toBeTruthy();
    expect(next.notifications.filter((n) => n.kind === "dibatalkan").length).toBeGreaterThan(0);
    expect(cancelMeeting(next, manager, "mtg-101", "Alasan kedua").ok).toBe(false);
  });

  it("hides meetings from people who cannot see them: not found, not forbidden (no id probing)", () => {
    const db = seed();
    const result = cancelMeeting(db, actorOf(db, "demo-staff"), "mtg-103", "Percobaan tidak sah");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("not_found");
  });

  it("participants fill their own attendance; others cannot change theirs; leader and notetaker cannot be removed", () => {
    const db = seed();
    const rows = db.participants.filter((p) => p.meetingId === "mtg-101").map((p) => ({ userId: p.userId, attendanceStatus: p.attendanceStatus, absenceNote: p.absenceNote ?? "" }));
    const own = rows.map((r) => (r.userId === "demo-staff" ? { ...r, attendanceStatus: "Hadir" } : r));
    const others = rows.map((r) => (r.userId === "demo-manager" ? { ...r, attendanceStatus: "Sakit" } : r));

    must(saveRoster(db, actorOf(db, "demo-staff"), "mtg-101", own));
    expect(saveRoster(db, actorOf(db, "demo-staff"), "mtg-101", others).ok).toBe(false);
    expect(saveRoster(db, actorOf(db, "demo-staff"), "mtg-101", rows.filter((r) => r.userId !== "demo-manager")).ok).toBe(false);
    expect(saveRoster(db, actorOf(db, "demo-manager"), "mtg-101", rows.filter((r) => r.userId !== "demo-notulis")).ok).toBe(false);
    expect(saveRoster(db, actorOf(db, "demo-manager"), "mtg-101", [...rows, { userId: "u1", attendanceStatus: "Belum konfirmasi", absenceNote: "" }]).ok).toBe(true);
    expect(saveRoster(db, actorOf(db, "demo-manager"), "mtg-101", rows.map((r) => ({ ...r, attendanceStatus: "Tidak dikenal" }))).ok).toBe(false);
  });

  it("a staff member cannot grant access; a manager can, and it is audited", () => {
    const db = seed();

    expect(grantMeetingAccess(db, actorOf(db, "demo-staff"), "mtg-101", "demo-kepala-divisi", "").ok).toBe(false);

    // Kepala divisi Fundraising berada di luar unit rapat Program, sehingga tidak dapat diberi akses.
    expect(grantMeetingAccess(db, actorOf(db, "demo-manager"), "mtg-101", "demo-kepala-divisi", "").ok).toBe(false);

    const { db: next } = must(grantMeetingAccess(db, actorOf(db, "demo-manager"), "mtg-101", "demo-notulis", "Pemantau"));

    expect(canViewMeeting(next, actorOf(next, "demo-notulis"), next.meetings.find((m) => m.id === "mtg-101")!)).toBe(true);
    expect(next.audit.at(-1)).toMatchObject({ action: "Beri akses rapat", objectType: "Akses Rapat" });
  });

  it("meetings advance forward only, by the leader or a manager", () => {
    const db = seed();

    expect(advanceMeeting(db, actorOf(db, "demo-staff"), "mtg-101", "berlangsung").ok).toBe(false);
    expect(advanceMeeting(db, actorOf(db, "demo-pimpinan"), "mtg-101", "selesai").ok).toBe(false); // must start first

    const { db: started } = must(advanceMeeting(db, actorOf(db, "demo-pimpinan"), "mtg-101", "berlangsung"));

    expect(must(advanceMeeting(started, actorOf(started, "demo-pimpinan"), "mtg-101", "selesai")).db.meetings.find((m) => m.id === "mtg-101")!.status).toBe("selesai");
  });
});

describe("full lifecycle: meeting -> minutes -> decisions -> actions -> approval", () => {
  it("runs end to end with the right actors and consistent related data", () => {
    let db = seed();

    // 1-2. A Manager creates the meeting and assigns the Notulis and participants.
    const created = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));

    db = created.db;

    const meetingId = created.data.meetingId;

    db = must(advanceMeeting(db, actorOf(db, "demo-pimpinan"), meetingId, "berlangsung")).db;
    db = must(advanceMeeting(db, actorOf(db, "demo-pimpinan"), meetingId, "selesai")).db;

    // Only the assigned Notulis prepares the minutes.
    const content = {
      agendaNotes: [{ agendaOrder: 1, discussion: "Evaluasi dibahas dan disepakati." }],
      conclusion: "Evaluasi diterima.",
      obstacles: "",
      recommendations: "",
      decisions: [{ id: "d1", text: "Jadwal layanan diperbaiki", basis: "Keluhan peserta", needsAction: true }],
    };

    expect(saveMinuteDraft(db, actorOf(db, "demo-staff"), meetingId, content).ok).toBe(false);
    expect(saveMinuteDraft(db, actorOf(db, "demo-manager"), meetingId, content).ok).toBe(false);
    db = must(saveMinuteDraft(db, actorOf(db, "demo-notulis"), meetingId, content)).db;
    expect(db.minutes.find((m) => m.meetingId === meetingId)!.status).toBe("draft");

    // Incomplete minutes cannot be submitted.
    const incomplete = submitMinute(db, actorOf(db, "demo-notulis"), meetingId, { ...content, conclusion: "" });

    expect(incomplete.ok).toBe(false);

    const submitted = must(submitMinute(db, actorOf(db, "demo-notulis"), meetingId, content));

    db = submitted.db;
    expect(submitted.data.version).toBe(1);
    expect(db.notifications.some((n) => n.kind === "notulen-review" && n.recipientId === "demo-pimpinan")).toBe(true);

    // 5. Only the leader reviews. PRD 10 r6 (owner decision PD-1, 2026-12-07): approval is held until every decision that
    // needs action has an active follow-up; the follow-up can be created from the decision while the minute is in review.
    expect(reviewMinute(db, actorOf(db, "demo-manager"), meetingId, "approve", "").ok).toBe(false);
    expect(decisionsAwaitingFollowUp(db, meetingId).map((d) => d.id)).toEqual(["d1"]);
    expect(reviewMinute(db, actorOf(db, "demo-pimpinan"), meetingId, "approve", "").ok).toBe(false);

    // 6-7. The leader creates the follow-up from the decision, assigned to Staff, verified by the leader.
    const actionInput = { title: "Perbaiki jadwal layanan", meetingId, decisionId: "d1", picId: "demo-staff", supporterIds: [], deadline: "2026-11-20", deadlineTime: "17:00", priority: "normal" as const, expectedResult: "Jadwal baru berlaku", verifierId: "demo-pimpinan" };

    expect(createAction(db, actorOf(db, "demo-staff"), actionInput).ok).toBe(false); // PIC cannot create
    expect(createAction(db, actorOf(db, "demo-pimpinan"), { ...actionInput, verifierId: "demo-staff" }).ok).toBe(false); // verifier = PIC
    expect(createAction(db, actorOf(db, "demo-pimpinan"), { ...actionInput, deadline: "2026-11-01" }).ok).toBe(false); // before simulated now

    const action = must(createAction(db, actorOf(db, "demo-pimpinan"), actionInput));

    db = action.db;
    expect(db.actions.find((a) => a.id === action.data.actionId)).toMatchObject({ meetingId, decisionId: "d1", status: "belum_dimulai" });

    // Staff updates progress; the PIC cannot verify their own work.
    const actionId = action.data.actionId;
    const staff = actorOf(db, "demo-staff");

    expect(updateActionProgress(db, staff, actionId, { status: "menunggu_verifikasi", progress: 100, note: "", obstacle: "", evidence: "" }).ok).toBe(false); // needs note or evidence
    db = must(updateActionProgress(db, staff, actionId, { status: "berjalan", progress: 50, note: "Draft jadwal selesai", obstacle: "", evidence: "" })).db;
    db = must(updateActionProgress(db, staff, actionId, { status: "menunggu_verifikasi", progress: 100, note: "Selesai", obstacle: "", evidence: "https://contoh.test/bukti" })).db;
    expect(verifyAction(db, staff, actionId, "ok", "").ok).toBe(false);
    expect(verifyAction(db, actorOf(db, "demo-pimpinan"), actionId, "rework", "").ok).toBe(false); // comment required

    db = must(verifyAction(db, actorOf(db, "demo-pimpinan"), actionId, "ok", "Sesuai")).db;
    expect(db.actions.find((a) => a.id === actionId)).toMatchObject({ status: "selesai", progress: 100, completedAt: expect.stringMatching(/^2026-11-10T[0-9]{2}:[0-9]{2}/) });
    expect(db.notifications.some((n) => n.kind === "tugas-selesai" && n.recipientId === "demo-staff")).toBe(true);

    // 7. The leader approves; the approved minute is read-only until an amendment (with reason).
    db = must(reviewMinute(db, actorOf(db, "demo-pimpinan"), meetingId, "approve", "")).db;

    const minute = db.minutes.find((m) => m.meetingId === meetingId)!;

    expect(minute).toMatchObject({ status: "disetujui", approvedById: "demo-pimpinan" });
    expect(saveMinuteDraft(db, actorOf(db, "demo-notulis"), meetingId, content).ok).toBe(false);
    expect(startMinuteAmendment(db, actorOf(db, "demo-notulis"), meetingId, " ").ok).toBe(false);

    db = must(startMinuteAmendment(db, actorOf(db, "demo-notulis"), meetingId, "Koreksi penulisan")).db;
    expect(db.minutes.find((m) => m.meetingId === meetingId)!.status).toBe("draft");
    expect(db.minuteVersions.filter((v) => v.meetingId === meetingId)).toHaveLength(1); // approved version kept

    // 8. The audit log recorded each business step exactly once, with the real actors.
    const trail = db.audit.filter((a) => a.objectId === meetingId || a.objectId === actionId).map((a) => `${a.actorId}:${a.action}:${a.objectType}`);

    expect(trail).toEqual(expect.arrayContaining(["demo-manager:Buat:Rapat", "demo-notulis:Buat:Notulen", "demo-notulis:Ajukan:Notulen", "demo-pimpinan:Buat:Action item", "demo-staff:Ubah:Action item", "demo-staff:Ajukan:Action item", "demo-pimpinan:Verifikasi:Action item", "demo-pimpinan:Setujui:Notulen"]));
    expect(db.audit.every((a) => !/password|kata sandi|token/i.test(JSON.stringify(a)))).toBe(true);
    expect(new Set(db.audit.map((a) => a.id)).size).toBe(db.audit.length);
  });

  it("revision and rejection need a comment; resubmitting creates a new version", () => {
    let db = seed();
    const leader = actorOf(db, "demo-pimpinan");

    expect(reviewMinute(db, leader, "mtg-102", "revise", " ").ok).toBe(false);

    db = must(reviewMinute(db, leader, "mtg-102", "revise", "Lengkapi kesimpulan")).db;
    expect(db.minutes.find((m) => m.meetingId === "mtg-102")!.status).toBe("revisi");
    expect(db.notifications.some((n) => n.kind === "notulen-revisi" && n.recipientId === "demo-notulis")).toBe(true);

    const content = db.minutes.find((m) => m.meetingId === "mtg-102")!.content;
    const resubmitted = must(submitMinute(db, actorOf(db, "demo-notulis"), "mtg-102", content));

    expect(resubmitted.data.version).toBe(2);
    expect(resubmitted.db.minuteVersions.at(-1)!.reason).toBe("Perbaikan setelah tinjauan");
  });

  it("the seeded demo minute can be approved right away because its decision already has an action item", () => {
    const db = seed();

    expect(reviewMinute(db, actorOf(db, "demo-pimpinan"), "mtg-102", "approve", "").ok).toBe(true);
  });

  it("action reassignment and cancellation need a reason and the right authority", () => {
    const db = seed();

    expect(reassignAction(db, actorOf(db, "demo-staff"), "act-101", { deadline: "2026-11-25" }, "Butuh waktu").ok).toBe(false); // PIC is not a manager
    expect(reassignAction(db, actorOf(db, "demo-pimpinan"), "act-101", { deadline: "2026-11-25" }, " ").ok).toBe(false);
    expect(reassignAction(db, actorOf(db, "demo-pimpinan"), "act-101", {}, "Alasan cukup").ok).toBe(false);
    expect(reassignAction(db, actorOf(db, "demo-pimpinan"), "act-101", { picId: "demo-pimpinan" }, "Alasan cukup").ok).toBe(false); // verifier cannot be PIC

    const moved = must(reassignAction(db, actorOf(db, "demo-pimpinan"), "act-101", { deadline: "2026-11-25" }, "Butuh waktu tambahan"));

    expect(moved.db.actions.find((a) => a.id === "act-101")!.deadline).toBe("2026-11-25");
    expect(cancelAction(moved.db, actorOf(db, "demo-pimpinan"), "act-101", "").ok).toBe(false);
    expect(must(cancelAction(moved.db, actorOf(db, "demo-pimpinan"), "act-101", "Tidak diperlukan lagi")).db.actions.find((a) => a.id === "act-101")!.status).toBe("dibatalkan");
  });
});
