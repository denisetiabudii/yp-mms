import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261225000000: e-mail/WhatsApp channels chosen by each user, and a claim-once outbox for the server sender.
 */
describe("notification channels and outbox", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "other", role: "staff", assignments: [[org.KEU, "Staff"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };
  const codeOf = async (q: Query, fn: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await fn();
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };
  const set = (q: Query, email: boolean, wa: string | null, consent: boolean) => q("select public.set_my_notification_channels($1, $2, $3)", [email, wa, consent]);

  it("each user sets only their own channels; numbers are normalised; consent needs a number; nothing private in the audit log", async () => {
    await t.as({ id: u.staff }, async (q) => {
      expect(await codeOf(q, () => set(q, true, "12345", true))).toBe("22023");
      expect(await codeOf(q, () => set(q, true, "", true))).toBe("22023");
      await set(q, false, "0812-3456-7890", true);
      expect(await q("select email_enabled, whatsapp_number, whatsapp_consent_at is not null as consent from public.notification_channels")).toEqual([{ email_enabled: false, whatsapp_number: "6281234567890", consent: true }]);
      expect(await codeOf(q, () => q("update public.notification_channels set email_enabled = true"))).not.toBe("ok");
      expect(await codeOf(q, () => q("insert into public.notification_channels (user_id) values ($1)", [u.other]))).not.toBe("ok");

      await become(q, u.other);
      expect(await q("select user_id from public.notification_channels")).toEqual([]);

      await q("reset role");
      const audit = await q<{ summary: string }>("select summary from public.audit_logs where summary like 'Saluran notifikasi%'");
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit)).not.toContain("6281234567890");
    });
  });

  it("the outbox is claimed once, only by the server role; confidential meetings are flagged; opted-out channels are reported", async () => {
    await t.as({ id: u.staff }, async (q) => {
      await set(q, false, "081234567890", true);
      await q("reset role");

      const type = (await q<{ id: string }>("select id from public.meeting_types limit 1"))[0].id;
      const meeting = async (cls: string) => (await q<{ id: string }>(
        `with m as (insert into public.meetings (title, meeting_type_id, org_node_id, classification, status, mode, location, starts_at, ends_at, leader_id, created_by)
                    values ('Rapat Kirim', $1, $2, $3::public.meeting_classification, 'dijadwalkan', 'luring', 'R', now() + interval '3 days', now() + interval '3 days 1 hour', $4, $4) returning id),
              x as (insert into public.meeting_managers (meeting_id, user_id) select id, $4::uuid from m where $3 = 'rahasia')
         select id from m`, [type, org.PRG, cls, u.mgr]))[0].id;
      const open = await meeting("umum");
      const secret = await meeting("rahasia");

      await q("insert into public.notifications (recipient_id, kind, meeting_id, message) values ($1, 'undangan', $2, 'Undangan rapat umum'), ($1, 'undangan', $3, 'Undangan rapat rahasia'), ($4, 'undangan', $2, 'Untuk lain')", [u.staff, open, secret, u.other]);
      await q("insert into public.notifications (recipient_id, kind, meeting_id, message, created_at) values ($1, 'undangan', $2, 'Usang', now() - interval '2 days')", [u.staff, open]);

      // Clients cannot claim.
      await become(q, u.staff);
      expect(await codeOf(q, () => q("select * from public.notification_outbox_claim(10)"))).toBe("42501");

      await q("reset role");
      await q("set local role service_role");
      const first = await q<{ message: string; confidential: boolean; email_enabled: boolean; whatsapp_number: string | null; email: string | null }>("select message, confidential, email_enabled, whatsapp_number, email from public.notification_outbox_claim(10) order by message");

      expect(first.map((r) => r.message)).toEqual(["Undangan rapat rahasia", "Undangan rapat umum", "Untuk lain"]);
      expect(first.find((r) => r.message === "Undangan rapat rahasia")!.confidential).toBe(true);
      expect(first.find((r) => r.message === "Undangan rapat umum")).toMatchObject({ confidential: false, email_enabled: false, whatsapp_number: "6281234567890" });
      // A user who never set channels: e-mail on by default, no WhatsApp.
      expect(first.find((r) => r.message === "Untuk lain")).toMatchObject({ email_enabled: true, whatsapp_number: null });
      expect(first.every((r) => r.email !== null)).toBe(true);
      // Claimed once: a second run returns nothing, and the stale one was never sent.
      expect(await q("select * from public.notification_outbox_claim(10)")).toEqual([]);
      await q("reset role");
      expect((await q<{ n: number }>("select count(*)::int as n from public.notifications where dispatched_at is null"))[0].n).toBe(0);
    });
  });
});
