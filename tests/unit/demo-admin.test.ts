import { describe, expect, it } from "vitest";

import { addOrgNode, inviteUser, renameOrgNode, setOrgNodeActive, setUserActive, setUserAssignments, setUserRole, updateOwnName, updateUserProfile } from "@/domain/commands/admin";
import { cancelMeeting, createMeeting, type MeetingInput } from "@/domain/commands/meetings";
import { setNotificationsRead } from "@/domain/commands/notifications";
import { reviewMinute } from "@/domain/commands/minutes";
import { selectNotifications } from "@/domain/notification-selectors";
import { buildSeed as seedWithApprovals } from "@/data/demo/seed";

/** Uji ini memeriksa aturan perintahnya sendiri; penegakan persetujuan administrasi (M62) dimatikan dan diuji di demo-scoped-admin.test.ts. */
const buildSeed = (): ReturnType<typeof seedWithApprovals> => ({ ...seedWithApprovals(), approvalsOff: true });
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const actorOf = (db: DemoDb, id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

const admin = "demo-super-admin";
const TODAY = "2026-11-10";

describe("admin commands: authorization", () => {
  it("only the active Super Admin may administer; every other role is rejected without changes", () => {
    const db = buildSeed();

    for (const user of ["demo-ceo", "demo-direktur", "demo-manager", "demo-kepala-divisi", "demo-notulis", "demo-staff", "demo-pimpinan"]) {
      const a = actorOf(db, user);

      expect(setUserRole(db, a, "demo-staff", "manager").ok, user).toBe(false);
      expect(setUserActive(db, a, "demo-staff", false).ok, user).toBe(false);
      expect(updateUserProfile(db, a, "demo-staff", { fullName: "Nama Baru", employeeNo: "" }).ok, user).toBe(false);
      expect(inviteUser(db, a, { fullName: "Orang Baru", email: "baru@demo.invalid", role: "staff" }).ok, user).toBe(false);
      expect(addOrgNode(db, a, { parentId: "laz", kind: "departemen", name: "Baru", code: "BRU" }).ok, user).toBe(false);
      expect(setOrgNodeActive(db, a, "laz-crm", false).ok, user).toBe(false);
      expect(setUserAssignments(db, a, "demo-staff", []).ok, user).toBe(false);
    }
  });
});

describe("users", () => {
  it("the last active Super Admin can be neither demoted nor deactivated; with a second one it can", () => {
    const db = buildSeed();
    const a = actorOf(db, admin);

    expect(setUserRole(db, a, admin, "staff").ok).toBe(false);
    expect(setUserActive(db, a, admin, false).ok).toBe(false); // own account

    const second = must(setUserRole(db, a, "demo-staff", "super_admin")).db;

    expect(setUserRole(second, a, admin, "staff").ok).toBe(true);
    expect(setUserActive(second, actorOf(second, "demo-staff"), admin, false).ok).toBe(true);
    // (Persetujuan CEO untuk tindakan terhadap Super Admin diuji di demo-scoped-admin.test.ts; di sini penegakannya dimatikan.)
  });

  it("role and status changes are audited once, with before and after", () => {
    const db = buildSeed();
    const { db: next } = must(setUserRole(db, actorOf(db, admin), "demo-staff", "super_admin"));

    expect(next.audit).toHaveLength(db.audit.length + 1);
    expect(next.audit.at(-1)).toMatchObject({ action: "Ubah role", objectType: "Pengguna", actorId: admin, changes: [{ field: "Peran", before: "Staff/Karyawan", after: "Super Admin Grup" }] });
    // The role follows the position: by hand only Super Admin can be granted or withdrawn.
    expect(setUserRole(db, actorOf(db, admin), "demo-staff", "manager").ok).toBe(false);
  });

  it("display names stay unique (names are only a UI label, ids are the identity)", () => {
    const db = buildSeed();
    const a = actorOf(db, admin);

    expect(updateUserProfile(db, a, "demo-staff", { fullName: "demo manager", employeeNo: "" }).ok).toBe(false);
    expect(updateUserProfile(db, a, "demo-staff", { fullName: "x", employeeNo: "" }).ok).toBe(false);
    expect(updateOwnName(db, actorOf(db, "demo-staff"), "Demo Manager").ok).toBe(false);
    expect(must(updateOwnName(db, actorOf(db, "demo-staff"), "Staf Uji Coba")).db.profiles.find((p) => p.id === "demo-staff")!.fullName).toBe("Staf Uji Coba");
  });

  it("an invitation is local only: a pending profile with no login and no password", () => {
    const db = buildSeed();
    const { db: next, data } = must(inviteUser(db, actorOf(db, admin), { fullName: "Orang Baru", email: "Baru@Demo.Invalid", role: "staff" }));
    const profile = next.profiles.find((p) => p.id === data.userId)!;

    expect(profile).toMatchObject({ accountStatus: "diundang", role: "staff" });
    expect(next.accounts.some((a) => a.userId === data.userId)).toBe(false);
    expect(next.pendingInvites).toEqual([{ userId: data.userId, email: "baru@demo.invalid", at: expect.any(String) }]);
    expect(next.audit.at(-1)).toMatchObject({ action: "Undang" });
    expect(inviteUser(next, actorOf(next, admin), { fullName: "Lain", email: "baru@demo.invalid", role: "staff" }).ok).toBe(false);
    expect(inviteUser(next, actorOf(next, admin), { fullName: "Lain", email: "manager@demo.invalid", role: "staff" }).ok).toBe(false);
    expect(inviteUser(next, actorOf(next, admin), { fullName: "Lain", email: "bukan-email", role: "staff" }).ok).toBe(false);
  });

  it("assignments need active nodes and positions, no duplicates, at most 20", () => {
    const db = buildSeed();
    const a = actorOf(db, admin);

    expect(setUserAssignments(db, a, "demo-staff", [{ orgNodeId: "laz", positionId: "pos-staff" }, { orgNodeId: "laz", positionId: "pos-staff" }]).ok).toBe(false);
    expect(setUserAssignments(db, a, "demo-staff", [{ orgNodeId: "tidak-ada", positionId: "pos-staff" }]).ok).toBe(false);

    const off = must(setOrgNodeActive(db, a, "laz-crm", false)).db;

    expect(setUserAssignments(off, actorOf(off, admin), "demo-staff", [{ orgNodeId: "laz-crm", positionId: "pos-staff" }]).ok).toBe(false);
    expect(must(setUserAssignments(db, a, "demo-staff", [{ orgNodeId: "laz-keuangan", positionId: "pos-staff" }])).db.assignments.filter((x) => x.userId === "demo-staff").map((x) => x.orgNodeId)).toEqual(["laz-keuangan"]);
  });

  it("changing a user's scope immediately changes what they can see", () => {
    const db = buildSeed();
    const staff = actorOf(db, "demo-staff");
    const before = db.meetings.filter((m) => m.id === "mtg-005").length;

    expect(before).toBe(1);

    const moved = must(setUserAssignments(db, actorOf(db, admin), "demo-manager", [{ orgNodeId: "laz-fundraising", positionId: "pos-manager" }])).db;
    const create = (d: DemoDb, org: string) => createMeeting(d, actorOf(d, "demo-manager"), { ...baseMeeting, orgNodeId: org }).ok;

    expect(create(db, "laz-program")).toBe(true);
    expect(create(moved, "laz-program")).toBe(false);
    expect(create(moved, "laz-fundraising")).toBe(true);
    expect(staff.role).toBe("staff");
  });
});

const baseMeeting: MeetingInput = {
  title: "Rapat Uji Admin",
  purpose: "",
  meetingTypeId: "koordinasi",
  orgNodeId: "laz-program",
  classification: "umum",
  mode: "luring",
  location: "Ruang A",
  meetingUrl: "",
  date: "2026-11-16",
  startTime: "09:00",
  endTime: "10:00",
  leaderId: "demo-pimpinan",
  notetakerId: "demo-notulis",
  participantIds: ["demo-staff"],
  agenda: [{ topic: "Pembukaan", ownerId: null, durationMinutes: null }],
};

describe("organization", () => {
  it("follows the org_nodes_guard rules: kind order, unique siblings, group stays active, no activating under an inactive parent", () => {
    const db = buildSeed();
    const a = actorOf(db, admin);

    expect(addOrgNode(db, a, { parentId: "grup", kind: "departemen", name: "Salah", code: "SLH" }).ok).toBe(false); // dept under group
    expect(addOrgNode(db, a, { parentId: "laz", kind: "departemen", name: "fundraising", code: "ZZ" }).ok).toBe(false); // duplicate name (case-insensitive)
    expect(addOrgNode(db, a, { parentId: "laz", kind: "departemen", name: "Baru", code: "FND" }).ok).toBe(false); // duplicate code
    expect(setOrgNodeActive(db, a, "grup", false).ok).toBe(false);

    const added = must(addOrgNode(db, a, { parentId: "laz-program", kind: "divisi", name: "Divisi Uji", code: "dvu" }));

    expect(added.db.orgNodes.find((n) => n.id === added.data.nodeId)).toMatchObject({ kind: "divisi", code: "DVU", isActive: true });
    expect(renameOrgNode(added.db, a, added.data.nodeId, { name: "Divisi Program", code: "DVP" }).ok).toBe(true);

    const cascaded = must(setOrgNodeActive(added.db, a, "laz-program", false)).db;

    expect(cascaded.orgNodes.find((n) => n.id === added.data.nodeId)!.isActive).toBe(false);
    expect(setOrgNodeActive(cascaded, a, added.data.nodeId, true).ok).toBe(false); // parent still inactive
    expect(must(setOrgNodeActive(cascaded, a, "laz-program", true)).db.orgNodes.find((n) => n.id === "laz-program")!.isActive).toBe(true);
  });

  it("a meeting cannot be created under a deactivated department", () => {
    const db = buildSeed();
    const off = must(setOrgNodeActive(db, actorOf(db, admin), "laz-program", false)).db;

    expect(createMeeting(off, actorOf(off, "demo-direktur"), baseMeeting).ok).toBe(false);
  });
});

describe("notifications", () => {
  it("stored events follow the commands and respect visibility; read state is per user and persistent", () => {
    const db = buildSeed();
    const { db: created, data } = must(createMeeting(db, actorOf(db, "demo-manager"), baseMeeting));
    const staff = actorOf(created, "demo-staff");
    const list = selectNotifications(created, staff, TODAY);
    const invite = list.find((n) => n.kind === "undangan" && n.href === `/meetings/${data.meetingId}`)!;

    expect(invite).toBeDefined();
    expect(invite.read).toBe(false);
    expect(selectNotifications(created, actorOf(created, "demo-kepala-divisi"), TODAY).some((n) => n.href === `/meetings/${data.meetingId}`)).toBe(false);

    const read = must(setNotificationsRead(created, staff, [invite.id], true)).db;

    expect(selectNotifications(read, staff, TODAY).find((n) => n.id === invite.id)!.read).toBe(true);
    expect(setNotificationsRead(read, actorOf(read, "demo-notulis"), [invite.id], true).ok).toBe(true); // other user's id: ignored
    expect(selectNotifications(read, actorOf(read, "demo-notulis"), TODAY).filter((n) => n.id === invite.id)).toHaveLength(0);
    expect(must(setNotificationsRead(read, staff, [invite.id], false)).db.notifications.find((n) => n.id === invite.id)!.readAt).toBeNull();
  });

  it("cancelling a meeting notifies participants but never someone who cannot see it", () => {
    const db = buildSeed();
    const { db: created, data } = must(createMeeting(db, actorOf(db, "demo-manager"), baseMeeting));
    const { db: cancelled } = must(cancelMeeting(created, actorOf(created, "demo-manager"), data.meetingId, "Narasumber berhalangan"));

    expect(selectNotifications(cancelled, actorOf(cancelled, "demo-staff"), TODAY).some((n) => n.kind === "dibatalkan")).toBe(true);
    expect(selectNotifications(cancelled, actorOf(cancelled, "u7"), TODAY)).toEqual([]);
  });

  it("derives pending work from the simulated clock: review requests, overdue tasks, today's meetings", () => {
    const db = buildSeed();
    const leader = selectNotifications(db, actorOf(db, "demo-pimpinan"), TODAY);
    const notulis = selectNotifications(db, actorOf(db, "demo-notulis"), "2026-11-12");
    const staffLate = selectNotifications(db, actorOf(db, "demo-staff"), "2026-11-25");

    expect(leader.some((n) => n.kind === "notulen-review" && n.href === "/minutes/mtg-102")).toBe(true);
    expect(notulis.some((n) => n.kind === "pengingat" && n.href === "/meetings/mtg-101")).toBe(true);
    expect(staffLate.some((n) => n.kind === "terlambat" && n.href === "/action-items/act-101")).toBe(true);
    expect(selectNotifications(db, actorOf(db, "demo-super-admin"), TODAY)).toEqual([]);
  });

  it("an approval replaces the pending review item with the stored approval event for the notetaker", () => {
    const db = buildSeed();
    const { db: approved } = must(reviewMinute(db, actorOf(db, "demo-pimpinan"), "mtg-102", "approve", ""));
    const notulis = selectNotifications(approved, actorOf(approved, "demo-notulis"), TODAY);

    expect(notulis.some((n) => n.kind === "notulen-disetujui")).toBe(true);
    expect(selectNotifications(approved, actorOf(approved, "demo-pimpinan"), TODAY).some((n) => n.kind === "notulen-review" && n.href === "/minutes/mtg-102")).toBe(false);
  });
});
