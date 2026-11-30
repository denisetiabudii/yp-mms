import { describe, expect, it } from "vitest";

import { ACTION_ITEMS } from "@/lib/actions";
import { APP_ROLES, type AppRole } from "@/lib/auth/roles";
import { MEETINGS, type Meeting } from "@/lib/meetings";
import {
  prototypeCanManageMeeting,
  prototypeCanViewAction,
  prototypeCanViewMeeting,
  type Viewer,
} from "@/lib/prototype-access";

/**
 * Aturan penyaringan data dummy HARUS selaras dengan PRD 5.1/15.1 dan can_view_meeting()
 * (tests/db/meetings-rls.test.ts). Ini bukan tes otorisasi sungguhan; RLS-lah yang menegakkan.
 */

const viewer = (role: AppRole, name = "Orang Lain"): Viewer => ({ id: `id-${role}`, name, role });

const secret = MEETINGS.find((m) => m.classification === "Rahasia") as Meeting;
const internal = MEETINGS.find((m) => m.classification === "Internal") as Meeting;
const open = MEETINGS.find((m) => m.classification === "Umum") as Meeting;

describe("prototype access (dummy data filter) mirrors the PRD", () => {
  it("has fixtures for every classification", () => {
    expect(secret && internal && open).toBeTruthy();
  });

  it("no role opens a Rahasia meeting on its own, not even CEO or Super Admin (PRD 5.1)", () => {
    for (const role of APP_ROLES) {
      expect(prototypeCanViewMeeting(secret, viewer(role)), role).toBe(false);
    }
  });

  it("people directly involved can still see their Rahasia meeting", () => {
    expect(prototypeCanViewMeeting(secret, viewer("staff", secret.leader))).toBe(true);
    expect(prototypeCanViewMeeting(secret, viewer("staff", secret.notetaker))).toBe(true);
    expect(prototypeCanViewMeeting(secret, viewer("staff", secret.participants[0].name))).toBe(true);
  });

  it("Internal opens only for the managerial roles of can_view_meeting(); Super Admin and staff do not", () => {
    const allowed: AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi"];

    for (const role of APP_ROLES) {
      expect(prototypeCanViewMeeting(internal, viewer(role)), role).toBe(allowed.includes(role));
    }
  });

  it("Umum is visible", () => {
    for (const role of APP_ROLES) expect(prototypeCanViewMeeting(open, viewer(role))).toBe(true);
  });

  it("Super Admin and CEO get no management rights over meetings they do not run", () => {
    expect(prototypeCanManageMeeting(open, viewer("super_admin"))).toBe(false);
    expect(prototypeCanManageMeeting(open, viewer("ceo"))).toBe(false);
    expect(prototypeCanManageMeeting(open, viewer("staff"))).toBe(false);
  });

  it("management requires visibility: a unit director cannot manage a Rahasia meeting they cannot see", () => {
    expect(prototypeCanManageMeeting(secret, viewer("direktur_unit"))).toBe(false);
    expect(prototypeCanManageMeeting(open, viewer("direktur_unit"))).toBe(true);
    expect(prototypeCanManageMeeting(secret, viewer("staff", secret.leader))).toBe(true);
  });

  it("an action item from a Rahasia meeting is hidden from people who cannot see that meeting", () => {
    const item = ACTION_ITEMS.find((a) => a.meetingId === secret.id);

    expect(item).toBeDefined();
    expect(prototypeCanViewAction(item!, viewer("ceo"))).toBe(false);
    expect(prototypeCanViewAction(item!, viewer("super_admin"))).toBe(false);
    expect(prototypeCanViewAction(item!, viewer("staff", secret.leader))).toBe(true);
  });

  it("unknown meeting ids never resolve to a visible action item (fail closed)", () => {
    const orphan = { ...ACTION_ITEMS[0], meetingId: "mtg-tidak-ada" };

    expect(prototypeCanViewAction(orphan, viewer("ceo"))).toBe(false);
  });
});
