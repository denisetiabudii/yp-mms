import { describe, expect, it } from "vitest";

import { saveTeam, setAuditor, setTeamMembers } from "@/domain/commands/admin";
import { saveMinuteDraft } from "@/domain/commands/minutes";
import { grantMeetingAccess, revokeMeetingAccess } from "@/domain/commands/meetings";
import { canReadAuditLog, canReadSharedMeeting, canViewMeeting, isAuditor, responsibleManagers } from "@/domain/policy";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";
import { buildSeed as seedWithApprovals } from "@/data/demo/seed";

/** Uji ini memeriksa aturan perintahnya sendiri; penegakan persetujuan administrasi (M62) dimatikan dan diuji di demo-scoped-admin.test.ts. */
const buildSeed = (): ReturnType<typeof seedWithApprovals> => ({ ...seedWithApprovals(), approvalsOff: true });

/**
 * Mode Demo mengikuti keputusan pemilik 2026-12-07 (M45, M46) agar Demo tetap menjadi acuan bisnis yang sama dengan Produksi:
 * Super Admin membaca rapat yang dibagikan (hanya baca), penugasan Auditor, dan tim/komite tanpa hak akses.
 */
const actorOf = (db: DemoDb, id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return result;
}

const ADMIN = "demo-super-admin";

describe("Super Admin reads meetings shared by a manager (PRD §5)", () => {
  it("only a meeting manager can share; Super Admin reads it, cannot write, and loses it on revoke", () => {
    const db = buildSeed();
    const meeting = db.meetings.find((m) => !m.deletedAt && responsibleManagers(db, m).length > 0 && m.status !== "dibatalkan")!;
    const manager = responsibleManagers(db, meeting)[0]!;
    const admin = actorOf(db, ADMIN);

    expect(canReadSharedMeeting(db, admin, meeting)).toBe(false);
    // Super Admin cannot share with themself (not a meeting manager).
    expect(grantMeetingAccess(db, admin, meeting.id, ADMIN, "").ok).toBe(false);

    const shared = must(grantMeetingAccess(db, actorOf(db, manager), meeting.id, ADMIN, "Pemeriksaan")).db;
    const after = shared.meetings.find((m) => m.id === meeting.id)!;

    expect(canReadSharedMeeting(shared, admin, after)).toBe(true);
    // Read-only: no workflow visibility, no writes.
    expect(canViewMeeting(shared, admin, after)).toBe(false);
    expect(saveMinuteDraft(shared, admin, meeting.id, { agendaNotes: [], conclusion: "", obstacles: "", recommendations: "", decisions: [] }).ok).toBe(false);
    expect(shared.audit.at(-1)!.action).toBe("Beri akses rapat");

    const revoked = must(revokeMeetingAccess(shared, actorOf(shared, manager), meeting.id, ADMIN)).db;

    expect(canReadSharedMeeting(revoked, admin, revoked.meetings.find((m) => m.id === meeting.id)!)).toBe(false);
  });
});

describe("Auditor designation (PRD §13)", () => {
  it("only Super Admin assigns it; the auditor reads the Audit Log; revoking closes it; both are audited", () => {
    const db = buildSeed();
    const staff = actorOf(db, "demo-staff");

    expect(canReadAuditLog(db, staff)).toBe(false);
    expect(setAuditor(db, actorOf(db, "demo-manager"), "demo-staff", true).ok).toBe(false);
    expect(setAuditor(db, actorOf(db, ADMIN), ADMIN, true).ok).toBe(false);

    const on = must(setAuditor(db, actorOf(db, ADMIN), "demo-staff", true)).db;

    expect(isAuditor(on, staff)).toBe(true);
    expect(canReadAuditLog(on, staff)).toBe(true);
    expect(on.audit.at(-1)!.action).toBe("Beri akses auditor");
    // Role unchanged.
    expect(on.profiles.find((p) => p.id === "demo-staff")!.role).toBe("staff");

    const off = must(setAuditor(on, actorOf(on, ADMIN), "demo-staff", false)).db;

    expect(canReadAuditLog(off, staff)).toBe(false);
    expect(off.audit.at(-1)!.action).toBe("Cabut akses auditor");
  });
});

describe("Teams and committees (PRD §6)", () => {
  it("Super Admin manages them; names are unique; members must be active non-admins; changes are audited", () => {
    const db = buildSeed();
    const admin = actorOf(db, ADMIN);

    expect(saveTeam(db, actorOf(db, "demo-manager"), { id: null, name: "Komite Audit", description: "", isActive: true }).ok).toBe(false);
    expect(saveTeam(db, admin, { id: null, name: " x ", description: "", isActive: true }).ok).toBe(false);

    const created = must(saveTeam(db, admin, { id: null, name: "Komite Audit", description: "Lintas unit", isActive: true }));
    const teamId = created.data.teamId;

    expect(saveTeam(created.db, admin, { id: null, name: "komite audit", description: "", isActive: true }).ok).toBe(false);
    expect(setTeamMembers(created.db, admin, teamId, [ADMIN]).ok).toBe(false);

    const members = must(setTeamMembers(created.db, admin, teamId, ["demo-staff", "demo-notulis", "demo-staff"])).db;

    expect(members.teams!.find((t) => t.id === teamId)!.memberIds).toEqual(["demo-staff", "demo-notulis"]);
    expect(members.audit.at(-1)!.summary).toContain("2 ditambahkan");

    const off = must(saveTeam(members, admin, { id: teamId, name: "Komite Audit", description: "Lintas unit", isActive: false })).db;

    expect(off.audit.at(-1)!.action).toBe("Nonaktifkan");
  });

  it("a team grants no meeting visibility", () => {
    const db = buildSeed();
    const admin = actorOf(db, ADMIN);
    const staff = actorOf(db, "demo-staff");
    const before = db.meetings.filter((m) => canViewMeeting(db, staff, m)).length;
    const created = must(saveTeam(db, admin, { id: null, name: "Tim Ramadan", description: "", isActive: true }));
    const after = must(setTeamMembers(created.db, admin, created.data.teamId, ["demo-staff", "demo-ceo", "demo-direktur"])).db;

    expect(after.meetings.filter((m) => canViewMeeting(after, staff, m)).length).toBe(before);
  });
});
