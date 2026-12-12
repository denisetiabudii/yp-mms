import { describe, expect, it } from "vitest";

import { buildSeed as seedWithApprovals } from "@/data/demo/seed";

/** Uji ini memeriksa aturan perintahnya sendiri; penegakan persetujuan administrasi (M62) dimatikan dan diuji di demo-scoped-admin.test.ts. */
const buildSeed = (): ReturnType<typeof seedWithApprovals> => ({ ...seedWithApprovals(), approvalsOff: true });
import { deactivateWithReplacement, setUserActive, setUserAssignments, setUserRole } from "@/domain/commands/admin";
import { addMeetingManager, cancelMeeting, createMeeting, grantMeetingAccess, removeMeetingManager, revokeMeetingAccess, saveRoster, setPrimaryManager, transferMeetingManager } from "@/domain/commands/meetings";
import { canManageAccess, canManageMeeting, canViewMeeting, responsibleManagers } from "@/domain/policy";
import type { AppRole, CommandResult, DemoDb } from "@/domain/types";

import { CAST, CONFIDENTIAL, INTERNAL, RECOVERY, type Outcome, type Step, type Who } from "../parity/ownership-scenarios";

const PEOPLE: Record<Who, { role: AppRole; node: string | null }> = {
  creator: { role: "manager", node: "laz-program" },
  second: { role: "direktur_unit", node: "laz" },
  grantee: { role: "manager", node: "laz-program" },
  member: { role: "manager", node: "laz-program" },
  outsider: { role: "manager", node: "laz-keuangan" },
  leader: { role: "pimpinan_rapat", node: "laz-program" },
  staff: { role: "staff", node: "laz-program" },
  other: { role: "staff", node: "laz-program" },
  admin: { role: "super_admin", node: null },
  ceo: { role: "ceo", node: null },
};

const id = (who: Who) => `cast-${who}`;

function world(classification: "rahasia" | "internal") {
  let db: DemoDb = buildSeed();

  for (const who of CAST) {
    const { role, node } = PEOPLE[who];

    db.profiles.push({ ...db.profiles[0], id: id(who), fullName: `Pelaku ${who}`, role, isActive: true, employeeNo: null });
    if (node) db.assignments.push({ id: `asg-${who}`, userId: id(who), orgNodeId: node, positionId: db.positions[0].id });
  }

  const created = createMeeting(db, { id: id("creator"), role: "manager" }, {
    title: "Rapat Skenario", purpose: "", meetingTypeId: "koordinasi", orgNodeId: "laz-program", classification, mode: "luring", location: "R", meetingUrl: "",
    date: "2026-11-20", startTime: "09:00", endTime: "10:00", leaderId: id("leader"), notetakerId: null, participantIds: [id("member"), id("staff")],
    agenda: [{ topic: "Satu agenda", ownerId: id("leader"), durationMinutes: 30 }],
  });

  if (!created.ok) throw new Error(created.error.message);

  db = created.db;
  const meetingId = created.data.meetingId;
  const meeting = () => db.meetings.find((m) => m.id === meetingId)!;
  const actor = (who: Who) => ({ id: id(who), role: PEOPLE[who].role });
  const apply = (result: CommandResult<unknown>): Outcome => {
    if (result.ok) {
      db = result.db;

      return "ok";
    }

    return result.error.code === "duplicate" ? "invalid" : (result.error.code as Outcome);
  };

  const run = (step: Step): Outcome | boolean => {
    switch (step.do) {
      case "grant": return apply(grantMeetingAccess(db, actor(step.by), meetingId, id(step.target), ""));
      case "grantEdit": return apply(grantMeetingAccess(db, actor(step.by), meetingId, id(step.target), "", true));
      case "primary": return apply(setPrimaryManager(db, actor(step.by), meetingId, id(step.target)));
      case "revoke": return apply(revokeMeetingAccess(db, actor(step.by), meetingId, id(step.target)));
      case "add": return apply(addMeetingManager(db, actor(step.by), meetingId, id(step.target)));
      case "remove": return apply(removeMeetingManager(db, actor(step.by), meetingId, id(step.target)));
      case "transfer": return apply(transferMeetingManager(db, actor(step.by), meetingId, id(step.from), id(step.target)));
      case "cancel": return apply(cancelMeeting(db, actor(step.by), meetingId, "Alasan skenario"));
      case "removeParticipant": {
        const rows = db.participants.filter((p) => p.meetingId === meetingId && p.userId !== id("staff")).map((p) => ({ userId: p.userId, attendanceStatus: p.attendanceStatus, absenceNote: p.absenceNote ?? "" }));

        return apply(saveRoster(db, actor(step.by), meetingId, rows));
      }
      case "deactivate": return apply(setUserActive(db, actor("admin"), id(step.target), false));
      case "reactivate": return apply(setUserActive(db, actor("admin"), id(step.target), true));
      case "demote": return apply(setUserRole(db, actor("admin"), id(step.target), "staff"));
      case "unassign": return apply(setUserAssignments(db, actor("admin"), id(step.target), []));
      case "recover": return apply(deactivateWithReplacement(db, actor(step.by), id(step.target), step.replacement ? [{ meetingId, userId: id(step.replacement) }] : []));
      case "views": return canViewMeeting(db, actor(step.target), meeting());
      case "managesAccess": return canManageAccess(db, actor(step.target), meeting());
      case "manages": return canManageMeeting(db, actor(step.target), meeting());
    }
  };

  return { run, meeting, managers: () => responsibleManagers(db, meeting()) };
}

describe.each([
  ["rahasia", CONFIDENTIAL],
  ["internal", INTERNAL],
  ["rahasia", RECOVERY],
] as const)("Demo: wewenang akses dan penanggung jawab (%s)", (classification, steps) => {
  it("matches the shared scenarios step by step (" + steps.length + ") and never leaves the meeting unmanaged", () => {
    const w = world(classification);

    steps.forEach((step, index) => {
      expect(w.run(step), `step ${index + 1}: ${step.why}`).toBe(step.expect);
      expect(w.managers().length, `step ${index + 1} keeps a manager`).toBeGreaterThan(0);
    });
  });
});
