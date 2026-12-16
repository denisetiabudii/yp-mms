import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migrations 20270108000000 and 20270109000000: every change of access rights by a Super Admin needs an approval from the competent authority
 * (the unit's Director for changes inside the unit; the CEO or a delegate for the group level and for anything about Super Admins), confirmed with the
 * approver's own password. Here the approvals ARE enforced (the other suites switch the check off to test the functions themselves).
 */
describe("approval of access-right changes", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const pos: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb({ approvals: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "gsa2", role: "super_admin" },
      { key: "usa", role: "super_admin" },
      { key: "usa2", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirLaz", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "dirWkf", role: "direktur_unit", assignments: [[org.WKF, "Direktur"]] },
      { key: "dirMsj", role: "direktur_unit", assignments: [[org.MSJ, "Direktur"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "staff2", role: "staff", assignments: [[org.MSJ, "Staff"]] },
      { key: "cand", role: "staff" },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2), ($3, $4)", [u.usa, org.LAZ, u.usa2, org.WKF]);

    for (const r of await t.admin<{ id: string; name: string }>("select id, name from public.positions")) pos[r.name] = r.id;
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
  const codeOf = async (q: Query, sql: string, params: unknown[] = []) => {
    await q("savepoint s");
    try {
      await q(sql, params);
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };
  const items = (...rows: [string, string][]) => rows.map(([n, p]) => ({ org_node_id: n, position_id: pos[p] }));
  const ask = async (q: Query, who: string, action: string, args: Record<string, unknown>, reason = "Alasan perubahan uji") => {
    await become(q, who);

    return (await q<{ id: string }>("select public.admin_request_approval($1, $2::jsonb, $3) id", [action, JSON.stringify(args), reason]))[0].id;
  };
  const reauth = async (q: Query, who: string) => {
    await q("reset role");
    await q("select public.approval_record_reauth($1)", [who]);
  };
  const decide = async (q: Query, approver: string, id: string, approve = true) => {
    await reauth(q, approver);
    await become(q, approver);

    return codeOf(q, "select public.admin_decide_approval($1, $2, $3)", [id, approve, approve ? null : "Alasan uji penolakan"]);
  };
  /** Request, approve by the given approver (default CEO) and return the id. */
  const approved = async (q: Query, who: string, action: string, args: Record<string, unknown>, approver = u.ceo) => {
    const id = await ask(q, who, action, args);

    expect(await decide(q, approver, id)).toBe("ok");

    return id;
  };

  it("without approval each change of access rights is refused", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staff2, JSON.stringify(items([org.MSJ, "Manager"]))])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff2])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_delete_user($1)", [u.staff2])).toBe("YP403"); // akun yang belum pernah ditugaskan dikecualikan (M76)
      expect(await codeOf(q, "select public.admin_set_user_role($1, 'super_admin')", [u.cand])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_save_node_position($1, $2, 'staff')", [org.PRG, pos.Koordinator])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_remove_node_position($1, $2)", [org.PRG, pos.Koordinator])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_realign_account_roles()")).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.cand, org.MSJ])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.usa])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_unit_admin_depth($1, 'divisi')", [org.LAZ])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_auditor($1, true)", [u.staff])).toBe("YP403");
      // Saving without any change needs nothing.
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staff2, JSON.stringify(items([org.MSJ, "Staff"]))])).toBe("ok");
    });
  });

  it("requests are validated and limited to people who may ask", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const args = JSON.stringify({ user: u.usa });

      await become(q, u.staff);
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1::jsonb, 'alasan yang cukup')", [args])).toBe("42501");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_request_approval('lain', $1::jsonb, 'alasan yang cukup')", [args])).toBe("22023");
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1::jsonb, 'ok')", [args])).toBe("22023");
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1::jsonb, 'alasan yang cukup')", [JSON.stringify({ user: u.staff })])).toBe("22023"); // not a Super Admin
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1::jsonb, 'alasan yang cukup')", [JSON.stringify({ user: u.gsa })])).toBe("22023"); // itself
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1::jsonb, 'alasan yang cukup')", [args])).toBe("ok");
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1::jsonb, 'alasan yang cukup')", [args])).toBe("23505"); // already pending
      // A unit administrator may only ask about nodes inside its scope.
      await become(q, u.usa);
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1::jsonb, 'alasan yang cukup')", [JSON.stringify({ user: u.usa2 })])).toBe("42501");
      expect(await codeOf(q, "select public.admin_request_approval('ubah_penugasan', $1::jsonb, 'alasan yang cukup')", [JSON.stringify({ user: u.staff2, items: items([org.MSJ, "Staff"]) })])).toBe("42501");
    });
  });

  it("an approval covers exactly the change that was asked, once, and then expires", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await approved(q, u.gsa, "ubah_penugasan", { user: u.cand, items: items([org.MSJ, "Staff"]) });

      await become(q, u.gsa);
      // A different payload, another account, another requester: not covered.
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.cand, JSON.stringify(items([org.MSJ, "Manager"]))])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staff2, JSON.stringify(items([org.TKQ, "Staff"]))])).toBe("YP403");
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.cand, JSON.stringify(items([org.MSJ, "Staff"]))])).toBe("YP403");
      // The exact change works once.
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.cand, JSON.stringify(items([org.MSJ, "Staff"]))])).toBe("ok");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.cand, JSON.stringify(items())])).toBe("YP403"); // removing needs its own approval

      // Expiry.
      const id = await approved(q, u.gsa, "nonaktifkan_akun", { user: u.staff2 }, u.ceo);

      await q("reset role");
      await q("update public.admin_approvals set expires_at = now() - interval '1 minute' where id = $1", [id]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff2])).toBe("YP403");
      expect((await q<{ status: string }>("select status from public.admin_my_approvals() where id = $1", [id]))[0].status).toBe("kedaluwarsa");
    });
  });

  it("the approver is the CEO (or delegate), also inside a unit; a unit Director never decides", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      // Even a change inside the unit LAZ is the CEO's to decide.
      const inUnit = await ask(q, u.gsa, "ubah_penugasan", { user: u.cand, items: items([org.PRG, "Staff"]) });

      expect(await decide(q, u.dirWkf, inUnit)).toBe("42501");
      expect(await decide(q, u.dirLaz, inUnit)).toBe("42501");
      expect(await decide(q, u.ceo, inUnit)).toBe("ok");

      // Only the people who may decide see it in their list.
      const second = await ask(q, u.gsa, "ubah_penugasan", { user: u.cand, items: items([org.PRG, "Manager"]) });

      await become(q, u.ceo);
      expect((await q<{ id: string }>("select id from public.admin_pending_approvals()")).map((r) => r.id)).toContain(second);
      await become(q, u.dirWkf);
      expect((await q<{ id: string }>("select id from public.admin_pending_approvals()")).map((r) => r.id)).not.toContain(second);
      await become(q, u.gsa);
      expect((await q("select id from public.admin_pending_approvals()")).length).toBe(0); // never the requester

      // The group level and anything about Super Admins: only the CEO (or a delegate).
      const group = await ask(q, u.gsa, "ubah_penugasan", { user: u.cand, items: items([org.GRUP, "Staff"]) });

      expect(await decide(q, u.dirLaz, group)).toBe("42501");
      expect(await decide(q, u.ceo, group)).toBe("ok");

      const about = await ask(q, u.gsa, "atur_auditor", { user: u.staff, on: true });

      expect(await decide(q, u.dirLaz, about)).toBe("42501");
      expect(await decide(q, u.ceo, about)).toBe("ok");
      // Never by the requester, by another group administrator while a CEO exists, or by a unit administrator.
      const third = await ask(q, u.gsa, "atur_auditor", { user: u.staff2, on: true });

      expect(await decide(q, u.gsa, third)).toBe("42501");
      expect(await decide(q, u.gsa2, third)).toBe("42501");
      expect(await decide(q, u.usa, third)).toBe("42501");
    });
  });

  it("the audit log names the requester and the approver, on the decision and on the executed change", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await approved(q, u.gsa, "cabut_super_admin", { user: u.usa });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("ok");
      await q("reset role");

      const rows = await q<{ action: string; summary: string }>("select action, summary from public.audit_logs order by id desc limit 8");

      expect(rows.some((r) => r.action === "Setujui" && r.summary.includes("Pengaju: gsa") && r.summary.includes("Penyetuju: ceo"))).toBe(true);
      expect(rows.filter((r) => r.action !== "Setujui" && r.summary.includes("[Pengaju: gsa · Penyetuju: ceo (")).length).toBeGreaterThanOrEqual(2);
    });
  });

  it("rejecting needs a reason; the reason and the decider's name reach the requester", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await ask(q, u.gsa, "cabut_super_admin", { user: u.usa });

      await q("reset role");
      await q("select public.approval_record_reauth($1)", [u.ceo]);
      await become(q, u.ceo);
      // Without a reason (also through the old two-argument entry point) the rejection is refused.
      expect(await codeOf(q, "select public.admin_decide_approval($1, false, null)", [id])).toBe("22023");
      expect(await codeOf(q, "select public.admin_decide_approval($1, false, 'baik')", [id])).toBe("22023");
      expect(await codeOf(q, "select public.admin_decide_approval($1, false)", [id])).toBe("22023");
      expect(await codeOf(q, "select public.admin_decide_approval($1, false, 'Belum waktunya, tunggu bulan depan')", [id])).toBe("ok");

      await q("reset role");
      const [row] = await q<{ decision_note: string }>("select decision_note from public.admin_approvals where id = $1", [id]);
      const [note] = await q<{ message: string }>("select message from public.notifications where recipient_id = $1 and title like 'Ditolak%' order by created_at desc limit 1", [u.gsa]);

      expect(row.decision_note).toBe("Belum waktunya, tunggu bulan depan");
      expect(note.message).toContain("ditolak oleh");
      expect(note.message).toContain("Alasan: Belum waktunya, tunggu bulan depan");
    });
  });

  it("the password check comes first and is single use; a rejected request opens nothing", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await ask(q, u.gsa, "cabut_super_admin", { user: u.usa });

      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("YP401");
      expect(await decide(q, u.ceo, id, false)).toBe("ok");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("YP403");
      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).not.toBe("ok"); // already decided
    });
  });

  it("with the approval the actions work: withdraw a unit administrator, change a position, switch accounts, appoint, set the depth, grant Auditor", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await approved(q, u.gsa, "cabut_super_admin", { user: u.usa });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("ok");

      await approved(q, u.gsa, "ubah_jabatan_node", { node: org.PRG, position: pos.Koordinator, role: "staff" });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_save_node_position($1, $2, 'staff')", [org.PRG, pos.Koordinator])).toBe("ok");

      await approved(q, u.gsa, "nonaktifkan_akun", { user: u.staff2 });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff2])).toBe("ok");
      await approved(q, u.gsa, "aktifkan_akun", { user: u.staff2 });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, true)", [u.staff2])).toBe("ok");

      await approved(q, u.gsa, "tunjuk_admin", { user: u.cand, node: org.MSJ });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.cand, org.MSJ])).toBe("ok");

      await approved(q, u.gsa, "ubah_kedalaman_admin", { node: org.MSJ, depth: "divisi" });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_unit_admin_depth($1, 'divisi')", [org.MSJ])).toBe("ok");

      await approved(q, u.gsa, "atur_auditor", { user: u.staff, on: true });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_auditor($1, true)", [u.staff])).toBe("ok");

      await q("reset role");

      const actions = (await q<{ action: string }>("select action from public.audit_logs where object_type = 'Persetujuan'")).map((r) => r.action);

      expect(actions).toEqual(expect.arrayContaining(["Ajukan persetujuan", "Setujui", "Gunakan persetujuan"]));
    });
  });

  it("the CEO appoints delegates, who may approve what the CEO may; nobody else can appoint", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.dirLaz);
      expect(await codeOf(q, "select public.admin_set_approval_delegate($1, true)", [u.dirWkf])).toBe("42501");
      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_set_approval_delegate($1, true)", [u.staff])).toBe("22023"); // not a CEO/Director account
      expect(await codeOf(q, "select public.admin_set_approval_delegate($1, true)", [u.ceo])).toBe("22023");
      expect(await codeOf(q, "select public.admin_set_approval_delegate($1, true)", [u.dirWkf])).toBe("ok");
      expect((await q<{ n: number }>("select count(*)::int n from public.approval_delegate_candidates() where is_delegate"))[0].n).toBe(1);

      const about = await ask(q, u.gsa, "atur_auditor", { user: u.staff2, on: true });

      expect(await decide(q, u.dirWkf, about)).toBe("ok"); // the delegate approves a CEO-level item

      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_set_approval_delegate($1, false)", [u.dirWkf])).toBe("ok");
      await become(q, u.gsa);
      const again = await ask(q, u.gsa, "atur_auditor", { user: u.staff2, on: false });

      expect(await decide(q, u.dirWkf, again)).toBe("42501"); // no longer a delegate
    });
  });

  it("with no active CEO and no delegate another group administrator may approve (four eyes), never the requester", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.ceo]);

      const id = await ask(q, u.gsa, "cabut_super_admin", { user: u.usa }, "Tidak ada CEO aktif saat ini");

      expect(await decide(q, u.gsa, id)).toBe("42501");
      expect(await decide(q, u.usa2, id)).toBe("42501"); // unit administrators never approve
      expect(await decide(q, u.gsa2, id)).toBe("ok");
    });
  });
});
