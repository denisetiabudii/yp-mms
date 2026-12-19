import { beforeAll, describe, expect, it } from "vitest";

import { saveRoster, updateMeeting, type MeetingInput, type RosterRow } from "@/domain/commands/meetings";
import { dateOfIso, timeOfIso } from "@/domain/core";
import { canManageMeeting } from "@/domain/policy";
import type { Actor, DemoDb, MeetingRec } from "@/domain/types";
import { buildSeed } from "@/data/demo/seed";

import { createTestDb, type Query, type TestDb } from "./harness";

/**
 * Kesetaraan perilaku: skenario yang sama dijalankan pada perintah Mode Demo (updateMeeting, saveRoster) dan pada fungsi
 * database (meeting_save, meeting_save_roster) dengan organisasi, pengguna, dan rapat yang sama. Yang dibandingkan:
 * diterima atau ditolak (dan jenis penolakannya) serta data hasilnya. Demo tidak diubah.
 *
 * Perbedaan yang disengaja/diketahui dan TIDAK dibandingkan: pemeriksaan versi (hanya database), notifikasi (belum ada di
 * database), catatan ketidakhadiran, teks audit, jam selesai terbuka, moderator wajib pada daftar peserta, dan daftar
 * peserta hanya dapat diubah saat rapat dijadwalkan.
 */
describe("parity: demo meeting edit and roster == database", () => {
  let t: TestDb;
  let demo: DemoDb;
  let meeting: MeetingRec;
  let meetingUuid = "";
  const userIds: Record<string, string> = {};
  const nodeIds: Record<string, string> = {};
  const who: Record<"manager" | "member" | "notetaker" | "outsider" | "inactive" | "addable", string> = {} as never;

  type Kind = "ok" | "forbidden" | "invalid" | "locked" | "not_found";
  const demoKind = (r: { ok: boolean; error?: { code: string } }): Kind =>
    r.ok ? "ok" : r.error!.code.startsWith("invalid") ? "invalid" : (r.error!.code as Kind);
  const SQLSTATE: Record<string, Kind> = { "42501": "forbidden", "22023": "invalid", "55000": "locked", P0002: "not_found" };
  const actor = (id: string): Actor => ({ id, role: demo.profiles.find((p) => p.id === id)!.role });

  beforeAll(async () => {
    t = await createTestDb();
    demo = buildSeed();

    const base = await t.orgNodes();

    for (const node of demo.orgNodes.filter((n) => n.kind === "divisi")) {
      const parent = demo.orgNodes.find((n) => n.id === node.parentId)!;

      await t.admin("insert into public.org_nodes (parent_id, kind, name) values ($1, 'divisi', $2)", [base[parent.code ?? parent.name], node.name]);
    }

    const org = await t.orgNodes();

    for (const node of demo.orgNodes) nodeIds[node.id] = node.kind === "grup" ? org.GRUP : org[node.code ?? node.name];

    const positionName = (id: string) => demo.positions.find((p) => p.id === id)!.name;

    Object.assign(userIds, await t.seedUsers(demo.profiles.map((p) => ({
      key: p.id, role: p.role, active: p.isActive, name: p.fullName,
      assignments: demo.assignments.filter((a) => a.userId === p.id).map((a) => [nodeIds[a.orgNodeId], positionName(a.positionId)] as [string, string]),
    }))));

    const members = (m: MeetingRec) => demo.participants.filter((p) => p.meetingId === m.id).map((p) => p.userId);
    const active = (id: string) => demo.profiles.find((p) => p.id === id)!.isActive;

    // Rapat Internal yang masih dijadwalkan, punya pengelola, notulis, dan satu peserta biasa.
    for (const m of demo.meetings) {
      if (m.status !== "dijadwalkan" || m.deletedAt || m.classification !== "internal" || !m.notetakerId || !m.endsAt) continue;

      const manager = demo.profiles.find((p) => p.isActive && canManageMeeting(demo, actor(p.id), m));
      const member = members(m).find((id) => id !== m.leaderId && id !== m.notetakerId && id !== m.moderatorId && id !== manager?.id && active(id) && !canManageMeeting(demo, actor(id), m));

      if (manager && member && members(m).every(active) && !canManageMeeting(demo, actor(m.notetakerId), m) && m.notetakerId !== m.leaderId) {
        meeting = m;
        who.manager = manager.id;
        who.member = member;
        who.notetaker = m.notetakerId;
        break;
      }
    }

    expect(meeting, "seed has a suitable meeting").toBeTruthy();
    who.addable = demo.profiles.find((p) => p.isActive && p.role !== "super_admin" && !members(meeting).includes(p.id) && p.id !== who.manager)!.id;
    who.outsider = demo.profiles.find((p) => p.isActive && p.role === "staff" && !members(meeting).includes(p.id) && p.id !== who.addable)!.id;
    who.inactive = demo.profiles.find((p) => !p.isActive)!.id;

    const type = await t.admin<{ id: string }>("select id from public.meeting_types where code = $1", [meeting.meetingTypeId]);

    meetingUuid = (await t.admin<{ id: string }>(
      `insert into public.meetings (title, purpose, meeting_type_id, org_node_id, classification, mode, location, meeting_url, starts_at, ends_at, leader_id, notetaker_id, moderator_id, created_by)
       values ($1, $2, $3, $4, $5::public.meeting_classification, $6::public.meeting_mode, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
      [meeting.title, meeting.purpose, type[0].id, nodeIds[meeting.orgNodeId], meeting.classification, meeting.mode, meeting.location, meeting.meetingUrl, meeting.startsAt, meeting.endsAt,
        userIds[meeting.leaderId], userIds[meeting.notetakerId!], meeting.moderatorId ? userIds[meeting.moderatorId] : null, userIds[meeting.createdBy]],
    ))[0].id;

    for (const mm of (demo.meetingManagers ?? []).filter((x) => x.meetingId === meeting.id)) {
      await t.admin("insert into public.meeting_managers (meeting_id, user_id, is_primary) values ($1, $2, $3) on conflict do nothing", [meetingUuid, userIds[mm.userId], !!mm.isPrimary]);
    }

    for (const p of demo.participants.filter((x) => x.meetingId === meeting.id)) {
      await t.admin("insert into public.meeting_participants (meeting_id, user_id, attendance_status) values ($1, $2, $3)", [meetingUuid, userIds[p.userId], p.attendanceStatus]);
    }

    for (const a of demo.agendas.filter((x) => x.meetingId === meeting.id)) {
      await t.admin("insert into public.meeting_agendas (meeting_id, position, topic, owner_id, duration_minutes) values ($1, $2, $3, $4, $5)", [meetingUuid, a.position, a.topic, a.ownerId ? userIds[a.ownerId] : null, a.durationMinutes]);
    }
  }, 120_000);

  const input = (over: Partial<MeetingInput> = {}): MeetingInput => ({
    title: meeting.title,
    purpose: meeting.purpose ?? "",
    meetingTypeId: meeting.meetingTypeId,
    orgNodeId: meeting.orgNodeId,
    classification: meeting.classification,
    mode: meeting.mode,
    location: meeting.location ?? "",
    meetingUrl: meeting.meetingUrl ?? "",
    date: dateOfIso(meeting.startsAt),
    startTime: timeOfIso(meeting.startsAt),
    endTime: timeOfIso(meeting.endsAt!),
    leaderId: meeting.leaderId,
    notetakerId: meeting.notetakerId,
    moderatorId: meeting.moderatorId ?? null,
    participantIds: demo.participants.filter((p) => p.meetingId === meeting.id).map((p) => p.userId),
    agenda: demo.agendas.filter((a) => a.meetingId === meeting.id).sort((a, b) => a.position - b.position).map((a) => ({ topic: a.topic, ownerId: a.ownerId, durationMinutes: a.durationMinutes })),
    ...over,
  });

  const wib = (date: string, time: string) => `${date}T${time}:00+07:00`;

  async function dbSave(q: Query, i: MeetingInput) {
    await q("select public.meeting_save($1::uuid, 1, $2, $3, $4, $5, $6::uuid, $7::public.meeting_classification, $8::public.meeting_mode, $9, $10, $11::timestamptz, $12::timestamptz, $13::uuid, $14::uuid, $15::uuid, $16::uuid[], $17::jsonb)", [
      meetingUuid, i.reason ?? null, i.title, i.purpose, i.meetingTypeId, nodeIds[i.orgNodeId], i.classification, i.mode, i.location, i.meetingUrl,
      wib(i.date, i.startTime), wib(i.date, i.endTime), userIds[i.leaderId], i.notetakerId ? userIds[i.notetakerId] : null, i.moderatorId ? userIds[i.moderatorId] : null,
      `{${i.participantIds.map((id) => userIds[id]).join(",")}}`,
      JSON.stringify(i.agenda.map((a) => ({ topic: a.topic, owner_id: a.ownerId ? userIds[a.ownerId] : null, duration_minutes: a.durationMinutes }))),
    ]);
  }

  const key = () => Object.fromEntries(Object.entries(userIds).map(([demoId, uuid]) => [uuid, demoId]));
  const sortRows = (rows: [string, string][]) => [...rows].sort((a, b) => a[0].localeCompare(b[0]));

  async function dbState(q: Query) {
    await q("reset role");
    const back = key();
    const m = (await q<{ title: string; location: string | null }>("select title, location from public.meetings where id = $1", [meetingUuid]))[0];
    const people = await q<{ user_id: string; attendance_status: string }>("select user_id, attendance_status from public.meeting_participants where meeting_id = $1", [meetingUuid]);
    const topics = await q<{ topic: string }>("select topic from public.meeting_agendas where meeting_id = $1 order by position", [meetingUuid]);
    const reasons = await q<{ reason: string }>("select reason from public.meeting_change_history where meeting_id = $1", [meetingUuid]);

    return { title: m.title, location: m.location ?? null, people: sortRows(people.map((p) => [back[p.user_id], p.attendance_status])), topics: topics.map((x) => x.topic), reasons: reasons.map((x) => x.reason) };
  }

  function demoState(db: DemoDb) {
    const m = db.meetings.find((x) => x.id === meeting.id)!;

    return {
      title: m.title,
      location: m.location ?? null,
      people: sortRows(db.participants.filter((p) => p.meetingId === m.id).map((p) => [p.userId, p.attendanceStatus])),
      topics: db.agendas.filter((a) => a.meetingId === m.id).sort((a, b) => a.position - b.position).map((a) => a.topic),
      reasons: db.meetingChanges.filter((c) => c.meetingId === m.id).map((c) => c.reason!),
    };
  }

  async function both(
    who_: string,
    runDemo: (db: DemoDb) => ReturnType<typeof updateMeeting> | ReturnType<typeof saveRoster>,
    runDb: (q: Query) => Promise<unknown>,
    prepare?: { demo: (db: DemoDb) => void; db: string },
  ) {
    const source = structuredClone(demo);

    prepare?.demo(source);
    const demoResult = runDemo(source);

    const database = await t.as({ id: userIds[who_] }, async (q) => {
      if (prepare) {
        await q("reset role");
        await q(prepare.db, [meetingUuid]);
        await q("set local role authenticated");
      }

      await q("savepoint s");
      try {
        await runDb(q);
      } catch (error) {
        const code = (error as { code?: string }).code ?? "?";

        await q("rollback to savepoint s");
        return { kind: SQLSTATE[code] ?? code, state: null };
      }

      return { kind: "ok" as Kind, state: await dbState(q) };
    });

    return { demo: { kind: demoKind(demoResult as never), state: demoResult.ok ? demoState(demoResult.db) : null }, database };
  }

  const edit = (who_: string, over: Partial<MeetingInput>, prepare?: { demo: (db: DemoDb) => void; db: string }) =>
    both(who_, (db) => updateMeeting(db, actor(who_), meeting.id, input(over)), (q) => dbSave(q, input(over)), prepare);

  const expectSame = (r: Awaited<ReturnType<typeof edit>>, kind: Kind) => {
    expect(r.demo.kind).toBe(kind);
    expect(r.database.kind).toBe(kind);
    if (kind === "ok") expect(r.database.state).toEqual(r.demo.state);
  };

  it("manager edits title, agenda and participants: same resulting data, attendance preserved", async () => {
    const current = input().participantIds;

    expectSame(await edit(who.manager, { title: "Judul hasil ubah", agenda: [{ topic: "Agenda hasil ubah", ownerId: null, durationMinutes: 20 }], participantIds: [...current.filter((id) => id !== who.member), who.addable] }), "ok");
  });

  it("schedule change: reason required, then recorded in change history", async () => {
    expectSame(await edit(who.manager, { location: "Ruang lain" }), "invalid");
    expectSame(await edit(who.manager, { location: "Ruang lain", reason: "Ruangan dipakai" }), "ok");
  });

  it("participants and the notetaker may not edit the meeting", async () => {
    expectSame(await edit(who.member, { title: "Tidak boleh" }), "forbidden");
    expectSame(await edit(who.notetaker, { title: "Tidak boleh" }), "forbidden");
  });

  it("someone who cannot see the meeting gets not found", async () => {
    expectSame(await edit(who.outsider, { title: "Tidak boleh" }), "not_found");
  });

  it("invalid input is refused by both", async () => {
    expectSame(await edit(who.manager, { title: "ab" }), "invalid");
    expectSame(await edit(who.manager, { participantIds: [...input().participantIds, who.inactive] }), "invalid");
    expectSame(await edit(who.manager, { agenda: [] }), "invalid");
  });

  it("a meeting that is no longer scheduled is locked", async () => {
    expectSame(
      await edit(who.manager, { title: "Tidak boleh" }, {
        demo: (db) => { db.meetings.find((m) => m.id === meeting.id)!.status = "selesai"; },
        db: "update public.meetings set status = 'selesai' where id = $1",
      }),
      "locked",
    );
  });

  // --- daftar peserta -----------------------------------------------------------------
  const currentRows = (): RosterRow[] => demo.participants.filter((p) => p.meetingId === meeting.id).map((p) => ({ userId: p.userId, attendanceStatus: p.attendanceStatus, absenceNote: p.absenceNote ?? "" }));
  const set = (rows: RosterRow[], userId: string, attendanceStatus: string) => rows.map((r) => (r.userId === userId ? { ...r, attendanceStatus } : r));
  const rosterBoth = async (who_: string, rows: RosterRow[]) => {
    const versionQuery = await t.admin<{ v: number }>("select row_version as v from public.meetings where id = $1", [meetingUuid]);

    return both(
      who_,
      (db) => saveRoster(db, actor(who_), meeting.id, rows),
      (q) => q("select public.meeting_save_roster($1::uuid, $2, $3::jsonb)", [meetingUuid, versionQuery[0].v, JSON.stringify(rows.map((r) => ({ user_id: userIds[r.userId], attendance_status: r.attendanceStatus, absence_note: r.absenceNote })))]),
    );
  };
  const other = (rows: RosterRow[]) => (rows.find((r) => r.userId === who.member)!.attendanceStatus === "Hadir" ? "Online" : "Hadir");

  it("roster: manager adds a participant; same data", async () => {
    expectSame(await rosterBoth(who.manager, [...currentRows(), { userId: who.addable, attendanceStatus: "Belum konfirmasi", absenceNote: "" }]), "ok");
  });

  it("roster: leader cannot be removed", async () => {
    expectSame(await rosterBoth(who.manager, currentRows().filter((r) => r.userId !== meeting.leaderId)), "invalid");
  });

  it("roster: the notetaker cannot record others' attendance (database; Mode Demo is not updated) nor add people", async () => {
    // Migrasi 20270227000000: hanya penanggung jawab atau moderator. Mode Demo sengaja tidak diperbarui (keputusan pemilik), jadi hanya database yang diperiksa.
    expect((await rosterBoth(who.notetaker, set(currentRows(), who.member, other(currentRows())))).database.kind).toBe("forbidden");
    expectSame(await rosterBoth(who.notetaker, [...currentRows(), { userId: who.addable, attendanceStatus: "Belum konfirmasi", absenceNote: "" }]), "forbidden");
  });

  it("roster: a participant changes only their own row, and only once (database)", async () => {
    const mine = (await t.admin<{ s: string }>("select attendance_status as s from public.meeting_participants where meeting_id = $1 and user_id = $2", [meetingUuid, userIds[who.member]]))[0].s;

    expect((await rosterBoth(who.member, set(currentRows(), who.member, other(currentRows())))).database.kind).toBe(mine === "Belum konfirmasi" ? "ok" : "forbidden");

    const leaderStatus = currentRows().find((r) => r.userId === meeting.leaderId)!.attendanceStatus === "Hadir" ? "Online" : "Hadir";

    expect(meeting.leaderId).not.toBe(who.member);
    expectSame(await rosterBoth(who.member, set(currentRows(), meeting.leaderId, leaderStatus)), "forbidden");
  });
});
