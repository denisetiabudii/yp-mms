import { describe, expect, it } from "vitest";

import { APP_ROLES, type AppRole } from "@/lib/auth/roles";
import { createDummyMeetingQueries } from "@/lib/meeting-data/dummy";
import { MEETINGS, PEOPLE } from "@/lib/meetings";
import { prototypeCanManageMeeting, prototypeCanViewMeeting, type Viewer } from "@/lib/prototype-access";

/**
 * Sumber data dummy untuk MeetingQueries harus berperilaku PERSIS seperti penyaringan yang selama ini
 * dilakukan hook useVisibleMeetings dan halaman detail. Tes ini adalah jaring pengaman perpindahan
 * penyaringan ke satu tempat; ini bukan tes otorisasi sungguhan (RLS yang menegakkan, tests/db).
 */

const NAMES = ["Orang Lain", ...PEOPLE.map((p) => p.name)];
const viewers: Viewer[] = APP_ROLES.flatMap((role) =>
  NAMES.map((name) => ({ id: `id-${role}-${name}`, name, role }) satisfies Viewer),
);

describe("dummy MeetingQueries parity with the existing prototype filter", () => {
  it("listVisible equals MEETINGS filtered by prototypeCanViewMeeting for every role and name", async () => {
    for (const viewer of viewers) {
      const expected = MEETINGS.filter((m) => prototypeCanViewMeeting(m, viewer)).map((m) => m.id);
      const actual = (await createDummyMeetingQueries(viewer).listVisible()).map((m) => m.id);

      expect(actual, `${viewer.role}/${viewer.name}`).toEqual(expected);
    }
  });

  it("getById returns the meeting only when it is visible, with canManage from the prototype rule", async () => {
    for (const viewer of viewers) {
      const queries = createDummyMeetingQueries(viewer);

      for (const meeting of MEETINGS) {
        const detail = await queries.getById(meeting.id);

        if (!prototypeCanViewMeeting(meeting, viewer)) {
          expect(detail, `${viewer.role}/${viewer.name}/${meeting.id}`).toBeNull();
        } else {
          expect(detail?.meeting.id).toBe(meeting.id);
          expect(detail?.canManage).toBe(prototypeCanManageMeeting(meeting, viewer));
        }
      }
    }
  });

  it("an unknown id and a forbidden id are indistinguishable (both null)", async () => {
    const secret = MEETINGS.find((m) => m.classification === "Rahasia")!;
    const outsider = createDummyMeetingQueries({ id: "x", name: "Orang Lain", role: "ceo" });

    expect(await outsider.getById(secret.id)).toBeNull();
    expect(await outsider.getById("mtg-tidak-ada")).toBeNull();
    expect(await outsider.getById("")).toBeNull();
  });
});

describe("canManage contract (dummy)", () => {
  it("never true for a meeting the viewer cannot see, for any role", async () => {
    const secret = MEETINGS.find((m) => m.classification === "Rahasia")!;

    for (const role of APP_ROLES satisfies readonly AppRole[]) {
      const detail = await createDummyMeetingQueries({ id: "x", name: "Orang Lain", role }).getById(secret.id);

      expect(detail, role).toBeNull();
    }
  });

  it("true for the leader and the notetaker by involvement, not for an unrelated staff member", async () => {
    const meeting = MEETINGS.find((m) => m.classification === "Umum")!;
    const as = (name: string, role: AppRole = "staff") => createDummyMeetingQueries({ id: "x", name, role });

    expect((await as(meeting.leader).getById(meeting.id))?.canManage).toBe(true);
    expect((await as(meeting.notetaker).getById(meeting.id))?.canManage).toBe(true);
    expect((await as("Orang Lain").getById(meeting.id))?.canManage).toBe(false);
    expect((await as("Orang Lain", "super_admin").getById(meeting.id))?.canManage).toBe(false);
  });

  it("does not encode the status lock: a finished meeting still reports management rights", async () => {
    const finished = MEETINGS.find((m) => m.status === "Selesai" && m.classification === "Umum");

    expect(finished, "fixture: a finished open meeting").toBeDefined();
    expect((await createDummyMeetingQueries({ id: "x", name: finished!.leader, role: "staff" }).getById(finished!.id))?.canManage).toBe(true);
  });
});
