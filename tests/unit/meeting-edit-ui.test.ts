import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/** Pemeriksaan tingkat sumber (repo tidak punya perkakas render): wiring S0/S1 pada layar rapat database. */
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const editPage = read("src/app/(dashboard)/meetings/[id]/edit/page.tsx");
const form = read("src/app/(dashboard)/meetings/new/production-meeting-form.tsx");
const participantsPage = read("src/app/(dashboard)/participants/page.tsx");
const roster = read("src/app/(dashboard)/participants/database-roster.tsx");
const actions = read("src/app/(dashboard)/meetings/actions.ts");
const cancel = read("src/components/meetings/meeting-actions.tsx");

describe("database meetings never use a prototype save", () => {
  it("the edit page sends database meetings to the production form, only while scheduled and manageable", () => {
    const branch = editPage.slice(editPage.indexOf('if (meeting.source === "database") {'), editPage.indexOf("// key: formulir"));

    expect(branch).toContain("<ProductionMeetingForm");
    expect(branch).toContain('meeting.status !== "Dijadwalkan"');
    expect(branch).not.toContain("<NewMeetingForm");
    expect(editPage.indexOf("if (!canManage)")).toBeLessThan(editPage.indexOf("<ProductionMeetingForm key"));
  });

  it("the form reports success only after the server confirms, and never claims participants were notified", () => {
    expect(form).toContain("updateMeetingAction(meeting.id, loadedVersion,");
    expect(form).toContain("const [loadedVersion] = React.useState(meeting?.version ?? 0);");
    expect(form).toMatch(/if \(updated\.ok\) \{\s+finishDraft\(\);\s+setSaved\(true\);/); // success only after the server confirmed; the saved draft is closed first
    expect(form.match(/setSaved\(true\)/g)).toHaveLength(1);
    expect(form).not.toMatch(/diberi tahu|belum diberi tahu/); // pemberitahuan ditulis database; layar tidak mengklaim pengiriman
  });

  it("a save that reached the database moves the expected version forward; stale input never overwrites others", () => {
    expect(roster).toContain("const versions = React.useRef(new Map(meetings.map((m) => [m.id, m.version])));");
    expect(roster).toContain("versions.current.set(meetingId, result.data.version);");
  });

  it("an outdated version is answered before calling the database, because the API retries 40001 until it times out", () => {
    for (const rpc of ['"meeting_save"', '"meeting_save_roster"', '"meeting_cancel"']) {
      const call = actions.indexOf(`rpc(${rpc}`);
      const action = actions.slice(actions.lastIndexOf("export async function", call), call);

      expect(action, rpc).toContain("if (await isStale(ctx.supabase, meetingId, expectedVersion)) return fail(STALE);");
    }
  });

  it("starting and finishing are database writes: success only after the server confirms, and the message outlives the buttons", () => {
    const controls = read("src/app/(dashboard)/meetings/[id]/database-meeting-controls.tsx");

    expect(actions).toContain('rpc("meeting_advance", { p_meeting: meetingId, p_expected_version: expectedVersion, p_to: to })');
    expect(controls).toContain("advanceMeetingAction(meeting.id, meeting.version!, next.to)");
    expect(controls).toContain("if (result.ok) {");
    expect(controls).toContain("!message && !isParticipant && !next && !assignable");
    // Pembatalan memakai tombol dan dialog yang sama dengan Mode Demo, lewat fungsi database.
    expect(read("src/app/(dashboard)/meetings/[id]/database-meeting-detail.tsx")).toContain("cancelMeetingAction(meeting.id, meeting.version!, reason)");
    expect(controls).not.toMatch(/diberi tahu|menyusun notulen/);
    expect(roster).toContain('canManage: (id: string) => managed.includes(id) && meetingOf(id)?.status === "Dijadwalkan",');
  });

  it("the notetaker is assigned through its own function, offered to managers until cancelled, with no notification claim", () => {
    const controls = read("src/app/(dashboard)/meetings/[id]/database-meeting-controls.tsx");

    expect(actions).toContain('rpc("meeting_set_notetaker", { p_meeting: meetingId, p_expected_version: expectedVersion, p_notetaker: notetakerId })');
    expect(controls).toContain('const assignable = canManage && meeting.status !== "Dibatalkan";');
    expect(controls).toContain("setNotetakerAction(meeting.id, meeting.version!, notetakerChoice)");
    expect(controls).not.toMatch(/diberi tahu|undangan/);
  });

  it("the participants page uses the database roster when the module is enabled", () => {
    expect(participantsPage).toContain("getMeetingQueries");
    expect(participantsPage).toContain("<DatabaseRoster");
    expect(participantsPage).toContain('=== "not_enabled"');
    expect(roster).toContain("setRosterAction(meetingId, version, payload)");
    expect(roster).toContain("if (result.ok) {");
    expect(roster).not.toMatch(/unsavedNotice|@\/lib\/meetings"|@\/lib\/prototype/);
    expect(roster).not.toMatch(/diberi tahu\.|akan menerima/);
  });

  it("the prototype cancel button is hidden for database meetings but kept for Demo (which passes onCancel)", () => {
    expect(cancel).toContain('const prototypeCancel = !(meeting.source === "database" && !onCancel);');
    expect(cancel).toContain("{prototypeCancel && !open && (");
  });

  it("the actions call the atomic functions, not the revoked ones", () => {
    expect(actions).toContain('toSaveArgs(meetingId, expectedVersion, reason, input)');
    expect(actions).toContain('rpc("meeting_save", saveArgs)');
    expect(actions).toContain('toRosterArgs(meetingId, expectedVersion, rows)');
    expect(actions).toContain('rpc("meeting_save_roster", rosterArgs)');
    expect(actions).not.toMatch(/rpc\("meeting_update"|rpc\("meeting_set_roster"/);
  });

  it("Demo screens and shared prototype screens are not wired to the production write path", () => {
    for (const file of ["src/app/(dashboard)/meetings/new/new-meeting-form.tsx", "src/app/(dashboard)/participants/participants-view.tsx", "src/app/(dashboard)/meetings/[id]/meeting-detail-view.tsx"]) {
      expect(read(file), file).not.toMatch(/meetings\/actions|database-roster|production-meeting-form/);
    }
  });
});
