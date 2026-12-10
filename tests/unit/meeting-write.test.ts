import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { mapMeetingDbError, toCreateArgs, toRosterArgs, toSaveArgs, toUpdateArgs, toWibIso, validateMeetingWrite, validateRosterWrite, type MeetingWrite } from "@/lib/meeting-data/write";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const base: MeetingWrite = {
  title: "Rapat Koordinasi Program",
  purpose: "Tujuan",
  typeCode: "koordinasi",
  orgNodeId: U(1),
  classification: "internal",
  mode: "luring",
  location: "Ruang A",
  meetingUrl: null,
  startsAt: toWibIso("2026-12-10", "09:00"),
  endsAt: toWibIso("2026-12-10", "11:00"),
  leaderId: U(2),
  notetakerId: U(3),
  moderatorId: null,
  participantIds: [U(4), U(4)],
  agenda: [{ topic: "Pembukaan", durationMinutes: 10 }, { topic: "Pembahasan", ownerId: U(5) }],
};

describe("meeting write helpers (production, pure)", () => {
  it("accepts a valid input and rejects each malformed field with an Indonesian message", () => {
    expect(validateMeetingWrite(base)).toBeNull();

    const bad: [Partial<MeetingWrite>, RegExp][] = [
      [{ title: "ab" }, /Judul/],
      [{ typeCode: "Bad Code" }, /Jenis/],
      [{ orgNodeId: "bukan-uuid" }, /unit/],
      [{ classification: "rahasia-banget" as never }, /Klasifikasi/],
      [{ mode: "campur" as never }, /Mode/],
      [{ startsAt: "2026-12-10 09:00" }, /Waktu rapat tidak valid/], // zona waktu tidak eksplisit
      [{ endsAt: toWibIso("2026-12-10", "08:00") }, /setelah waktu mulai/],
      [{ leaderId: "" }, /Pimpinan/],
      [{ participantIds: ["x"] }, /peserta/],
      [{ agenda: [] }, /agenda/],
      [{ agenda: [{ topic: "x" }] }, /Topik agenda/],
      [{ agenda: [{ topic: "Valid", durationMinutes: 0 }] }, /Durasi/],
      [{ purpose: "x".repeat(2001) }, /Tujuan/],
    ];

    for (const [over, re] of bad) expect(validateMeetingWrite({ ...base, ...over }), JSON.stringify(over)).toMatch(re);
  });

  it("toWibIso always carries an explicit +07:00 zone (never the device zone)", () => {
    expect(toWibIso("2026-12-10", "09:00")).toBe("2026-12-10T09:00:00+07:00");
    expect(Date.parse(toWibIso("2026-12-10", "09:00"))).toBe(Date.parse("2026-12-10T02:00:00Z"));
  });

  it("builds RPC args that exactly match the database function parameters", () => {
    const sql = read("supabase/modules/05-meetings/migrations/20261117000000_meeting_mutations.sql");
    const params = (name: string) => {
      const m = new RegExp(`create or replace function public\\.${name}\\(([\\s\\S]*?)\\)\\s*returns`).exec(sql)!;

      return m[1].split(",").map((p) => p.trim().split(/\s+/)[0]).filter(Boolean);
    };

    expect(Object.keys(toCreateArgs("r", base)).sort()).toEqual(params("meeting_create").sort());
    expect(Object.keys(toUpdateArgs(U(9), 1, "alasan", base)).sort()).toEqual(params("meeting_update").sort());

    const create = toCreateArgs("req", base);

    expect(create.p_participants).toEqual([U(4)]); // de-duplicated
    expect(create.p_notetaker).toBe(U(3));
    expect(create.p_moderator).toBeNull();
    expect(create.p_agendas).toEqual([{ topic: "Pembukaan", owner_id: null, duration_minutes: 10 }, { topic: "Pembahasan", owner_id: U(5), duration_minutes: null }]);
  });

  it("builds save and roster args that match migration 20261120000000", () => {
    const sql = read("supabase/modules/05-meetings/migrations/20261120000000_meeting_edit_roster.sql");
    const params = (name: string) => {
      const m = new RegExp(`create or replace function public\\.${name}\\(([\\s\\S]*?)\\)\\s*returns`).exec(sql)!;

      return m[1].split(",").map((p) => p.trim().split(/\s+/)[0]).filter(Boolean);
    };
    const save = toSaveArgs(U(9), 3, "alasan", base);

    expect(Object.keys(save).sort()).toEqual(params("meeting_save").sort());
    expect(save.p_participants).toEqual([U(4)]);
    expect(save.p_agendas).toHaveLength(2);
    expect(Object.keys(toRosterArgs(U(9), 3, [])).sort()).toEqual(params("meeting_save_roster").sort());
    expect(toRosterArgs(U(9), 3, [{ userId: U(4), attendanceStatus: "Hadir" }]).p_rows).toEqual([{ user_id: U(4), attendance_status: "Hadir" }]);
  });

  it("rejects malformed or duplicated roster rows", () => {
    expect(validateRosterWrite([{ userId: U(4), attendanceStatus: "Hadir" }])).toBeNull();
    expect(validateRosterWrite([])).toMatch(/tidak valid/);
    expect(validateRosterWrite([{ userId: "x", attendanceStatus: "Hadir" }])).toMatch(/tidak valid/);
    expect(validateRosterWrite([{ userId: U(4), attendanceStatus: "" }])).toMatch(/tidak valid/);
    expect(validateRosterWrite([{ userId: U(4), attendanceStatus: "Hadir" }, { userId: U(4), attendanceStatus: "Izin" }])).toMatch(/ganda/);
  });

  it("maps database errors to safe messages; only our own validation/lock messages pass through", () => {
    expect(mapMeetingDbError({ code: "42501", message: "Tidak berwenang." })).toBe("Anda tidak berwenang melakukan ini.");
    expect(mapMeetingDbError({ code: "P0002" })).toBe("Rapat tidak ditemukan.");
    expect(mapMeetingDbError({ code: "YP001", message: "teks database" })).toBe("Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.");
    expect(mapMeetingDbError({ code: "40001" })).toBe(mapMeetingDbError({ code: "YP001" })); // database sebelum 20261121000000
    expect(mapMeetingDbError({ code: "22023", message: "Minimal satu agenda harus diisi." })).toBe("Minimal satu agenda harus diisi.");
    expect(mapMeetingDbError({ code: "55000", message: "Hanya rapat yang masih dijadwalkan yang dapat diubah." })).toMatch(/dijadwalkan/);
    expect(mapMeetingDbError({ code: "42883" })).toMatch(/belum diaktifkan/);
    expect(mapMeetingDbError({ code: "PGRST202" })).toMatch(/belum diaktifkan/);
    // detail internal tidak bocor
    expect(mapMeetingDbError({ code: "XX000", message: 'relation "public.meetings" does not exist' })).toBe("Terjadi kesalahan. Coba lagi.");
    expect(mapMeetingDbError(null)).toBe("Terjadi kesalahan. Coba lagi.");
  });
});

describe("production write path: security and Demo Mode independence", () => {
  const actions = read("src/app/(dashboard)/meetings/actions.ts");
  const write = read("src/lib/meeting-data/write.ts");
  const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("server actions authenticate via the session and never accept the actor's identity or role from the client", () => {
    expect(actions.startsWith('"use server"')).toBe(true);
    expect(actions).toContain("getSessionState()");
    for (const sig of actions.match(/export async function \w+\(([^)]*)\)/g) ?? []) expect(sig, sig).not.toMatch(/actorId|userRole|role:|createdBy|\bname\b/i);
    // identitas pelaku bukan argumen RPC; hanya `p_user` pada kehadiran (target), diotorisasi database
    expect(code(actions)).not.toMatch(/p_actor|p_created_by|auth\.uid/);
  });

  it("every action validates input before the RPC and maps database errors", () => {
    const fns = actions.split("export async function ").slice(1);

    expect(fns).toHaveLength(13);
    for (const f of fns) {
      expect(f, f.slice(0, 40)).toContain("await context()");
      expect(f, f.slice(0, 40)).toContain("mapMeetingDbError");
      expect(f.indexOf("fail(")).toBeLessThan(f.indexOf(".rpc("));
    }
  });

  it("production write modules do not import Mode Demo, the domain layer, dummy data, or LocalStorage", () => {
    for (const text of [code(actions), code(write)]) {
      expect(text).not.toMatch(/@\/domain\/|@\/data\/demo|@\/components\/demo|@\/lib\/demo|meeting-data\/dummy|localStorage|zustand/);
    }
  });

  it("Mode Demo code does not import the production write path or Supabase", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const full = join(dir, f);

        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(f)) files.push(full);
      }
    };

    for (const d of ["src/app/demo", "src/components/demo", "src/data/demo", "src/lib/demo", "src/domain"]) walk(join(process.cwd(), d));

    for (const f of files) {
      const text = code(readFileSync(f, "utf8"));

      expect(text, f).not.toMatch(/meeting-data\/write|\(dashboard\)\/meetings\/actions|from\s+["'][^"']*supabase/);
    }
  });

  it("the migration is prepared only: file exists, header states it is not applied, and it declares no direct write grants on meeting tables", () => {
    const raw = read("supabase/modules/05-meetings/migrations/20261117000000_meeting_mutations.sql");
    const sql = raw.replace(/--.*$/gm, "");

    expect(raw).toMatch(/BELUM DITERAPKAN/);
    expect(sql).not.toMatch(/grant\s+(insert|update|delete)[^;]*public\.meetings/i);
    expect(sql).not.toMatch(/disable row level security|force row level security|to anon/i);
    // setiap fungsi SECURITY DEFINER menetapkan search_path kosong
    const definers = sql.match(/security definer\s+set search_path = ''/gi) ?? [];
    const count = (sql.match(/security definer/gi) ?? []).length;

    expect(definers.length).toBe(count);
  });
});
