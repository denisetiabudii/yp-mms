import { describe, expect, it } from "vitest";

import { eligiblePeople } from "@/domain/org-selection";
import { canCreateMeetingAt } from "@/domain/policy";
import { selectVisibleActions, selectVisibleMeetings, selectVisibleMinutes } from "@/domain/selectors";
import { selectNotifications } from "@/domain/notification-selectors";
import type { Actor, DemoDb } from "@/domain/types";
import { buildSeed, DEMO_ACCOUNTS, DEMO_REFERENCE_DATE } from "@/data/demo/seed";
import { roleAt } from "@/data/demo/seed-rich";
import { APP_ROLES } from "@/lib/auth/roles";

const db: DemoDb = buildSeed();
const ids = <T extends { id: string }>(list: readonly T[]) => list.map((x) => x.id);
const actorOf = (id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
const has = <T extends { id: string }>(list: readonly T[], id: string | null | undefined) => !!id && list.some((x) => x.id === id);

describe("demo seed: referential integrity", () => {
  it("has no duplicate IDs in any collection", () => {
    for (const [name, list] of Object.entries({
      profiles: db.profiles, orgNodes: db.orgNodes, assignments: db.assignments, meetings: db.meetings, participants: db.participants, agendas: db.agendas,
      actions: db.actions, actionUpdates: db.actionUpdates, notifications: db.notifications, audit: db.audit, minuteEvents: db.minuteEvents, meetingChanges: db.meetingChanges,
    })) {
      expect(new Set(ids(list as readonly { id: string }[])).size, name).toBe(list.length);
    }

    expect(new Set(db.minutes.map((m) => m.meetingId)).size).toBe(db.minutes.length);
    expect(new Set(db.actions.map((a) => a.number)).size).toBe(db.actions.length);
    expect(new Set(db.meetings.map((m) => m.number)).size).toBe(db.meetings.length);
    expect(new Set(db.profiles.map((p) => p.fullName)).size).toBe(db.profiles.length); // names are unique (UI matches by name)
  });

  it("every reference points to an existing record", () => {
    for (const m of db.meetings) {
      expect(has(db.orgNodes, m.orgNodeId), `${m.id} org`).toBe(true);
      expect(has(db.profiles, m.leaderId), `${m.id} leader`).toBe(true);
      expect(!m.notetakerId || has(db.profiles, m.notetakerId), `${m.id} notetaker`).toBe(true);
      expect(has(db.profiles, m.createdBy), `${m.id} creator`).toBe(true);
      expect(db.meetingTypes.some((t) => t.id === m.meetingTypeId), `${m.id} type`).toBe(true);
    }

    for (const p of db.participants) expect(has(db.meetings, p.meetingId) && has(db.profiles, p.userId), p.id).toBe(true);
    for (const a of db.agendas) expect(has(db.meetings, a.meetingId) && (a.ownerId === null || has(db.profiles, a.ownerId)), a.id).toBe(true);
    for (const a of db.assignments) expect(has(db.profiles, a.userId) && has(db.orgNodes, a.orgNodeId) && has(db.positions, a.positionId), a.id).toBe(true);
    for (const n of db.orgNodes) expect(n.parentId === null || has(db.orgNodes, n.parentId), n.id).toBe(true);
    for (const mn of db.minutes) expect(has(db.meetings, mn.meetingId), mn.meetingId).toBe(true);
    for (const e of db.minuteEvents) expect(has(db.meetings, e.meetingId) && has(db.profiles, e.actorId), e.id).toBe(true);
    for (const v of db.minuteVersions) expect(has(db.meetings, v.meetingId) && has(db.profiles, v.savedById), `${v.meetingId} v${v.version}`).toBe(true);

    for (const a of db.actions) {
      expect(has(db.profiles, a.picId) && has(db.profiles, a.verifierId), a.id).toBe(true);
      expect(a.supporterIds.every((s) => has(db.profiles, s)), `${a.id} supporters`).toBe(true);
      expect(a.verifierId, `${a.id} verifier differs from PIC`).not.toBe(a.picId);

      if (a.meetingId && /^act-(1|2)\d\d$/.test(a.id)) {
        expect(has(db.meetings, a.meetingId), `${a.id} meeting`).toBe(true);
        expect(db.minutes.find((m) => m.meetingId === a.meetingId)?.content.decisions.some((d) => d.id === a.decisionId), `${a.id} decision`).toBe(true);
      }
    }

    for (const u of db.actionUpdates) expect(has(db.actions, u.actionId) && has(db.profiles, u.actorId), u.id).toBe(true);

    for (const n of db.notifications) {
      expect(has(db.profiles, n.recipientId), n.id).toBe(true);
      expect(n.entityType === "action" ? has(db.actions, n.entityId) : has(db.meetings, n.entityId), `${n.id} entity`).toBe(true);
    }

    for (const e of db.audit) expect(has(db.profiles, e.actorId), `${e.id} actor`).toBe(true);
  });

  it("every decision that needs action in an approved minute has at least one non-cancelled action item", () => {
    for (const mn of db.minutes.filter((m) => m.status === "disetujui")) {
      for (const d of mn.content.decisions.filter((x) => x.needsAction)) {
        expect(db.actions.some((a) => a.meetingId === mn.meetingId && a.decisionId === d.id && a.status !== "dibatalkan"), `${mn.meetingId}/${d.id}`).toBe(true);
      }
    }
  });
});

describe("demo seed: business rules", () => {
  const rich = db.meetings.filter((m) => /^mtg-2\d\d$/.test(m.id));

  it("meeting leader, notetaker, agenda owners and participants belong to the meeting's unit", () => {
    const directory = db.profiles.map((p) => ({ id: p.id, name: p.fullName, position: "", orgNodeIds: db.assignments.filter((a) => a.userId === p.id).map((a) => a.orgNodeId) }));

    for (const m of rich) {
      let node = db.orgNodes.find((n) => n.id === m.orgNodeId)!;

      while (node.kind !== "unit") node = db.orgNodes.find((n) => n.id === node.parentId)!;

      const pool = new Set(eligiblePeople(db.orgNodes, directory, node.id).map((p) => p.id));
      const involved = [m.leaderId, m.notetakerId, ...db.participants.filter((p) => p.meetingId === m.id).map((p) => p.userId), ...db.agendas.filter((a) => a.meetingId === m.id).map((a) => a.ownerId)].filter(Boolean) as string[];

      expect(involved.filter((id) => !pool.has(id)), m.id).toEqual([]);
      expect(involved.includes(m.leaderId) && db.participants.some((p) => p.meetingId === m.id && p.userId === m.leaderId), `${m.id} leader is a participant`).toBe(true);
    }
  });

  it("meetings are created by roles that may manage meetings in that scope, and participants are active", () => {
    for (const m of rich) {
      expect(canCreateMeetingAt(db, actorOf(m.createdBy), m.orgNodeId), `${m.id} creator`).toBe(true);
      expect(db.participants.filter((p) => p.meetingId === m.id).every((p) => db.profiles.find((x) => x.id === p.userId)!.isActive), `${m.id} active participants`).toBe(true);
    }
  });

  it("audit history records the role held at the time (snapshot), not the current role", () => {
    const hendraOct6 = db.audit.find((e) => e.actorId === "usr-01" && e.at.startsWith("2026-10-06"))!;
    const hendraLater = db.audit.find((e) => e.actorId === "usr-01" && e.at >= "2026-10-15T09:00");

    expect(db.profiles.find((p) => p.id === "usr-01")!.role).toBe("kepala_divisi");
    expect(hendraOct6.actorRole).toBe("manager");
    expect(hendraLater?.actorRole ?? "kepala_divisi").toBe("kepala_divisi");
    expect(roleAt(db.profiles, "usr-01", "2026-09-01T00:00")).toBe("manager");
    expect(db.audit.every((e, i, all) => i === 0 || all[i - 1].at <= e.at)).toBe(true); // chronological
    expect(db.audit.every((e) => !/password|kata sandi|token/i.test(JSON.stringify(e)))).toBe(true);
  });

  it("keeps the eight demo accounts, their credentials and their roles unchanged", () => {
    expect(DEMO_ACCOUNTS.map((a) => a.email).sort()).toEqual(["ceo", "direktur-unit", "kepala-divisi", "manager", "notulis", "pimpinan-rapat", "staff", "super-admin"].map((s) => `${s}@demo.invalid`).sort());
    expect(DEMO_ACCOUNTS.every((a) => a.password === `Demo-${a.email.split("@")[0]}-2026`)).toBe(true);
    expect(DEMO_ACCOUNTS.map((a) => db.profiles.find((p) => p.id === a.userId)!.role).sort()).toEqual([...APP_ROLES].sort());
  });
});

describe("demo seed: volume and variety", () => {
  it("covers every workflow state the pages need to demonstrate", () => {
    expect(new Set(db.meetings.map((m) => m.status))).toEqual(new Set(["dijadwalkan", "berlangsung", "selesai", "dibatalkan"]));
    expect(new Set(db.minutes.map((m) => m.status))).toEqual(new Set(["draft", "menunggu_review", "revisi", "disetujui", "ditolak"]));
    expect(db.meetings.some((m) => m.status === "selesai" && !db.minutes.some((x) => x.meetingId === m.id))).toBe(true); // minutes not yet created
    expect(new Set(db.actions.map((a) => a.status))).toEqual(new Set(["belum_dimulai", "berjalan", "menunggu_verifikasi", "selesai", "dibatalkan"]));
    expect(db.actions.some((a) => ["belum_dimulai", "berjalan"].includes(a.status) && a.deadline < DEMO_REFERENCE_DATE)).toBe(true); // overdue
    expect(db.actions.some((a) => a.status === "selesai" && a.completedAt! > a.deadline)).toBe(true); // late completion
    expect(db.actions.some((a) => a.status === "selesai" && a.completedAt! <= a.deadline)).toBe(true); // on time
    expect(db.actionUpdates.some((u) => u.action === "Penugasan diubah")).toBe(true); // reassigned
    expect(db.meetings.some((m) => m.endMode === "open" && m.endsAt === null)).toBe(true);
    expect(db.meetings.some((m) => m.startsAt.startsWith(DEMO_REFERENCE_DATE))).toBe(true); // today (simulated clock)
    expect(new Set(db.participants.map((p) => p.attendanceStatus)).size).toBeGreaterThanOrEqual(6);
    expect(new Set(db.meetings.map((m) => m.meetingTypeId)).size).toBe(5);
    expect(new Set(db.meetings.map((m) => m.orgNodeId.split("-")[0])).size).toBeGreaterThanOrEqual(5);
  });

  it("is large enough for filters and charts without being excessive", () => {
    const decisions = db.minutes.reduce((n, m) => n + m.content.decisions.length, 0);

    expect(db.meetings.length).toBeGreaterThanOrEqual(25);
    expect(db.minutes.length).toBeGreaterThanOrEqual(10);
    expect(decisions).toBeGreaterThanOrEqual(15);
    expect(db.actions.length).toBeGreaterThanOrEqual(15);
    expect(db.audit.length).toBeGreaterThanOrEqual(40);
    expect(db.profiles.filter((p) => p.role === "staff").length).toBeGreaterThan(5);

    for (const role of APP_ROLES.filter((r) => r !== "ceo" && r !== "super_admin")) expect(db.profiles.filter((p) => p.role === role).length, role).toBeGreaterThanOrEqual(2);

    expect(db.profiles.some((p) => !p.isActive)).toBe(true);
    expect(db.profiles.some((p) => p.accountStatus === "diundang")).toBe(true);
    expect(db.orgNodes.some((n) => n.kind === "divisi")).toBe(true);
  });

  it("every login account sees useful content under the existing visibility rules (Super Admin sees no meeting content by design)", () => {
    for (const account of DEMO_ACCOUNTS) {
      const actor = actorOf(account.userId);
      const meetings = selectVisibleMeetings(db, actor);

      if (actor.role === "super_admin") expect(meetings, "super admin").toHaveLength(0);
      else {
        expect(meetings.length, account.userId).toBeGreaterThanOrEqual(3);
        expect(selectNotifications(db, actor, DEMO_REFERENCE_DATE).length, `${account.userId} notifications`).toBeGreaterThan(0);
      }
    }

    // Restricted records stay restricted: Rahasia only for people involved or explicitly granted.
    expect(selectVisibleMeetings(db, actorOf("demo-staff")).some((m) => m.classification === "Rahasia")).toBe(false);
    expect(selectVisibleMeetings(db, actorOf("demo-ceo")).some((m) => m.id === "mtg-103")).toBe(true);
  });

  it("pages are fed by the same dataset: the Staff sees only tasks and minutes consistent with the visible meetings", () => {
    const actor = actorOf("demo-staff");
    const meetings = new Set(selectVisibleMeetings(db, actor).map((m) => m.id));

    expect(selectVisibleMinutes(db, actor).every((m) => meetings.has(m.meetingId))).toBe(true);
    expect(selectVisibleActions(db, actor).filter((a) => a.meetingId).length).toBeGreaterThan(0);
  });
});
